# Verify Ops — Core Technical Documentation (Implementation-Verified)

---

## A. Corrected Technical Problem Statement

1. **Cascading Symptom Misattribution:** In distributed request paths, downstream HTTP `5xx` errors and P95 latency spikes frequently breach alerting thresholds earlier than the underlying dependency error counter (`catalog_errors` or `redis_errors`). Across our 23 controlled chaos experiments, blaming the earliest anomalous metric identifies the true root cause in only **4 / 23 (17.4%)** runs.
2. **Unconstrained LLM Risks & Token Bloat:** Passing raw JSONL logs to an LLM consumes excessive context tokens, while unvalidated LLM outputs can cite non-existent metrics or recommend unsafe shell actions. Zero-shot LLMs also struggle under chaos conditions without statistical grounding.
3. **False-Positive Recovery Declarations ("Command Completion ≠ Application Recovery"):** Traditional health checks and error-rate monitors mark an incident resolved when `docker compose restart` exits `0` or when HTTP `5xx` error rates drop. In our 5-case replay benchmark (`evaluation/replay_recovery.py`), error-rate-only monitoring falsely declared recovery in **2 / 5** degraded cases (`Redis fallback` and `wrong item returned`), because HTTP `200` responses continued despite broken cache readiness or corrupted payloads.

---

## B. Project Abstract & Proposed Solution

### Abstract
**Verify Ops** is a closed-loop, evidence-grounded AIOps Incident Command Centre designed to detect dependency failures, separate root causes from cascading symptoms, guide human-approved remediation, and independently verify application-level recovery. The local Docker Compose stack orchestrates a FastAPI service (`main.py`), Redis cache (`redis:7-alpine`), Prometheus (`5s` scrape), Grafana, and Locust traffic (`chaos/locustfile.py`), instrumented with OpenTelemetry SDK (`observability/telemetry.py`). Non-parametric anomaly detection (**Rolling MAD** and **CUSUM** in `analysis/statistical_detection.py`) paired with dependency-aware causal ranking (`50%` dependency prior, `35%` lagged correlation, `15%` onset timing) improves root-cause localization from **17.4% (4/23)** to **95.7% (22/23)** with **0** alerts across all 23 captured healthy baseline windows. A LangGraph state machine (`agent/diagnose.py`) aggregates compressed log patterns, Git commit history, and past recovery records, enforcing strict metric-citation validation against collected telemetry. Execution is gated by `remediation/runbook.py` using whitelisted adapters (`restart`, `flush-cache`) and a single-use, 10-minute expiring `.approval` file bound to the report SHA-256 hash and container ID. Finally, `verification/recovery.py` verifies recovery using a transactional `POST /items` -> `GET /items/{id}` payload-equality probe, `/ready` check, fresh Prometheus scrape, and post-remediation SLA invariants (`0` false recoveries across 5 replay fixtures).

---

## C. Implementation-Verified Technical Architecture

### Local Docker Evaluation Path vs. Grafana vs. React UI vs. AWS Path

```mermaid
flowchart LR
    subgraph LocalDocker["Local Docker Compose Network (compose.yaml)"]
        L["Locust Load Generator\n(chaos/locustfile.py · :8089)"] -->|"POST/GET /items"| API["FastAPI Service (main.py · :8002->8000)\n[Includes SIMULATED check_catalog()]"]
        API -->|"GET/SET item:*"| R["Redis 7 Cache\n(redis:7-alpine · :6379)"]
        API -->|"In-Memory Spans"| OTEL["OpenTelemetry SDK\n(observability/telemetry.py)"]
        P["Prometheus (:9090)\n5s Scrape + 4 Alert Rules"] -->|"GET /metrics/"| API
    end

    subgraph ControlLayer["Verify Ops Control & Analysis Layer"]
        P -->|"query_range"| STAT["Rolling MAD + CUSUM\n+ rank_signals()"]
        OTEL -->|"get_metric_dependencies()"| STAT
        STAT --> LG["LangGraph (agent/diagnose.py)\ncollect -> diagnose -> expand"]
        LG -->|"Optional LLM: Groq / Gemini / Ollama"| LLM["External or Local LLM"]
        LG --> GATE["CLI Approval Gate\n(remediation/runbook.py)"]
        GATE -->|"restart / flush-cache"| API
        GATE --> VER["Recovery Verifier\n(verification/recovery.py)"]
        VER -->|"POST/GET /items + /ready"| API
        VER -->|"up == 1 + SLA queries"| P
    end

    subgraph UIs["Separate Visualization & Operator Interfaces"]
        G["Grafana (:3000)\nStandalone Telemetry UI"] -->|"PromQL"| P
        UI["Unified React UI (:8002/)\n8 Tabs · Control Centre"] -->|"REST Proxy /api/*"| API
    end

    subgraph AWSPath["Optional AWS Path (cloud/ · Separate from Local Docker)"]
        EC2["EC2 + Docker Compose\n(deploy-ec2.sh)"] -->|"App Logs"| CW["CloudWatch Logs\n(/verify-ops/application)"]
        CW -->|"fetch_evidence.py"| BR["Bedrock Converse\n(NOT VERIFIED live)"]
        SSM["AWS Systems Manager\n(restart.py)"] -->|"AWS-RunShellScript"| EC2
    end
```

### Key Architectural Truths
1. **Simulated Dependency vs. Real Containers:** `api`, `redis`, `prometheus`, `grafana`, and `locust` run as **5 separate Docker containers**. `catalog-service` (`check_catalog()` in `main.py`) is **SIMULATED** inside the `api` container via configurable `delay_ms` and `failure_rate`.
2. **React UI vs. Grafana:** Grafana (`http://localhost:3000`) is a standalone telemetry dashboard. The React Control Centre (`http://127.0.0.1:8002/`, `frontend/src/`) is served by FastAPI and consumes `/api/*`, `/incidents`, and `/evaluations` so operators do not need to switch tools.
3. **OpenTelemetry Scope:** `InMemoryTopologyExporter` (`observability/telemetry.py`) stores up to 300 spans in memory inside `api` (resets on restart) and dynamically exposes `/api/topology` and `/api/traces`. There is **no** external Jaeger/Tempo/OTLP collector container in `compose.yaml`.
4. **AWS Path Scope:** `cloud/` scripts (`deploy-ec2.sh`, `preflight.py`, `fetch_evidence.py`, `restart.py`, `prepare_bedrock_request.py`) are **IMPLEMENTED** for AWS EC2/CloudWatch/SSM/Bedrock, but were **NOT VERIFIED** in this local evaluation session (live Bedrock invocation is explicitly marked **NOT VERIFIED** in `README.md`).

---

## D. Detailed Methodology

### Stage 1: Workload & Telemetry Collection (`chaos/locustfile.py`, `main.py`)
- Locust (`ItemUser`) sends `POST /items` (weight 2, storing up to the last `50` item IDs) and `GET /items/{item_id}` (weight 8, reusing stored IDs).
- `main.py` middleware (`observe_request`) records `http_request_total` and `http_request_duration_seconds`, logs structured JSONL events to `logs/app.jsonl`, and creates OpenTelemetry spans for `/items*`, `redis.get`, `redis.set`, and `catalog.check`.
- `LiveDetector` (`analysis/incident_detector.py`) polls Prometheus every `5s` for deltas in `catalog-service` and `redis` error counters and exposes them at `GET /incidents`.

### Stage 2: Non-Parametric Anomaly Detection (`analysis/statistical_detection.py`)
For each of the 10 Prometheus queries in `chaos/run_experiments.py` (`QUERIES`), `detect(series, metric)` maintains a rolling window `reference` of the last **12** non-anomalous samples (activating once `len(reference) >= 6`):
- `center = median(reference)`
- `mad = median(|sample - center| for sample in reference)`
- `scale = max(mad / 0.6745, MIN_SCALE[metric])` (the `0.6745` factor normalizes MAD to Gaussian standard deviation; `MIN_SCALE` prevents division by zero on flat baselines)
- `deviation = (value - center) / scale`
- **Standard metrics:** Anomalous if `abs(deviation) > 3.5` for **3 consecutive samples** (`streak == 3`), returning onset `index - 2`.
- **Memory (`memory`):** One-sided CUSUM `cumulative = max(0, cumulative + deviation - 0.5)`, anomalous if `cumulative > 6` for `streak == 3`.
- **Availability (`availability`):** Anomalous if `value == 0` for `streak == 3`.

### Stage 3: Dependency-Aware Causal Ranking (`rank_signals`)
1. If `availability` is anomalous, `rank_signals` immediately returns `[availability, score=1.0]`.
2. Otherwise, for each anomalous metric `name` against `others = onsets.keys() - {name}`:
   - `prior = len(others & dep_graph[name]) / max(1, len(others))` (merging static `DEPENDENCIES` with live OTel `custom_dependencies` when supplied).
   - `lag_score = max(alignment(source, series[symptom]) for symptom in explains)` using `statistics.correlation` across lags `0..4`.
   - `timing = 1 - (onset - first) / max(1, last - first)`.
   - `score = 1.0 if not others else 0.5 * prior + 0.35 * lag_score + 0.15 * timing`.
3. Candidates are sorted by `(-score, onset_sample)`.

### Stage 4: Evidence-Grounded LangGraph & Graph-Guided Active Investigation (`agent/diagnose.py`, `agent/evidence_graph.py`, `agent/probes.py`, `agent/investigation.py`)
1. **Standard Diagnosis (`agent/diagnose.py`):** `StateGraph(Diagnosis)` (`collect -> diagnose -> expand`) computes baseline vs. incident medians and correlation trends (`rising >= 0.7`, `falling <= -0.7`), compresses incident error logs via `compress_logs()`, reads up to 3 recent commits via `collect_git_context()`, computes counterfactual refutation (`_build_counterfactual`), and validates LLM citations against `evidence["metrics"]` with `statistical` fallback.
2. **Graph-Guided Active Investigation (`agent/investigation.py`):** Extends the pipeline with a bounded LangGraph `StateGraph(InvestigationState)` (`collect -> diagnose_initial -> generate_hypotheses -> plan_probe -> execute_probe -> update_evidence -> should_continue -> final_diagnosis`):
   - **Dynamic Evidence Graph (`agent/evidence_graph.py`):** Directed, typed NetworkX `DiGraph` with nodes (`service`, `metric`, `anomaly`, `trace_span`, `deployment_event`, `hypothesis`, `diagnostic_probe`, `probe_result`) and edges (`DEPENDS_ON`, `OBSERVED_IN`, `CAUSED_BY`, `ASSOCIATED_WITH`, `MODIFIED_BY`, `SUPPORTS`, `CONTRADICTS`, `TESTED_BY`, `PRODUCED`).
   - **Probe Registry & Utility Planner (`agent/probes.py`):** Executes only registered, timeout-bounded probes (`probe_api_health`, `probe_redis_readiness`, `probe_prometheus_targets`, `probe_otel_traces`, `probe_log_errors`, and non-readonly `probe_item_roundtrip` disabled by default) scored by `Utility = 0.60 * InfoGain - 0.25 * Cost - 0.15 * Risk`, preventing duplicate probes and enforcing `max_probes`.

### Stage 5: Gated Remediation & Recovery Verification (`remediation/runbook.py`, `verification/recovery.py`)
- **Approval Gate:** Only `restart` (`docker compose restart api`) and `flush-cache` (`item:*` Redis key deletion) are permitted. Dry-run generates an `.approval` JSON file containing `sha256(report_bytes)`, `action`, `target_version` (container ID from `docker compose ps -q`), and `expires_at = time() + 600`. Executing `--approve --plan <path>` verifies all three bindings, checks expiration, and atomically creates a `.used` marker (`open("x")`) to prevent replay.
- **Recovery Verification:** `verify_recovery()` executes `POST /items` (`201`) -> `GET /items/{id}` (`200`) -> `item == returned` -> `GET /ready` (`200`) -> waits up to `15s` for `timestamp(up{job="verify-ops"} == 1) >= probe_completed` -> runs `evaluate_sla_invariants()` (`http_5xx_rate <= 0.05/s`, `p95_latency_ms <= 250ms`), returning `sla_score` and `escalate_to` on degradation.
