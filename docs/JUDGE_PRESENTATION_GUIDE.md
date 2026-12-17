# Verify Ops — Technical Architecture & Judge Presentation Guide

---

## 1. Technical Problem Statement
1. **Cascading Symptom Misattribution:** In distributed services, downstream HTTP `5xx` errors and P95 latency spikes breach thresholds *before* upstream dependency error counters (`catalog_errors`, `redis_errors`). Blaming the earliest anomalous metric yields only **17.4% (4/23)** root-cause accuracy.
2. **LLM Hallucination & Unsafe Execution:** Passing raw JSONL logs saturates context windows, zero-shot LLMs misclassify load spikes (`44–58%` in *ICCS 2025*), and unconstrained agents risk executing destructive shell commands.
3. **False-Positive Recovery Declarations:** Exit code `0` on `docker compose restart` or a drop in HTTP `5xx` rate does not guarantee functional recovery (e.g., Redis fallback or wrong item payloads still return HTTP `200`, causing **2/5** false recoveries).

---

## 2. Technical Architecture & Data Flow
- **Containerized Stack (`compose.yaml`):** Five services on a shared Docker bridge network:
  1. **`api` (`main.py`, FastAPI + Uvicorn on `8002:8000`):** Exposes `POST /items`, `GET /items/{item_id}` (ETag `304`), `/ready` (Redis ping), `/metrics` (Prometheus ASGI), `/incidents`, and `/api/*` control-centre routes.
  2. **`redis` (`redis:7-alpine`, `6379`):** Caches `item:<id>` keys with fallback on `RedisError`.
  3. **`prometheus` (`prom/prometheus`, `9090`):** Scrapes `api:8000/metrics/` every `5s` and evaluates 4 alert rules (`observability/alerts.yml`).
  4. **`grafana` (`grafana/grafana`, `3000`):** Pre-provisioned telemetry dashboards (`observability/dashboard.json`).
  5. **`locust` (`locustio/locust`, `8089`):** Generates continuous `POST`/`GET` traffic (`chaos/locustfile.py`).
- **Unified Frontend (`frontend/src/`):** React 19 + TypeScript + Vite + Tailwind CSS + Recharts + React Flow (`@xyflow/react`), built into static assets served by FastAPI at `/`.

---

## 3. Core Technical Pipeline

### A. OpenTelemetry Tracing & Dynamic Topology (`observability/telemetry.py`)
- `TracerProvider` + `InMemoryTopologyExporter` instruments `/items`, `redis.get`/`redis.set`, and `check_catalog()`.
- Captures `trace_id`, `span_id`, `source.service`, `peer.service`, `duration_ms`, and `StatusCode.ERROR` (`GET /api/traces`, `GET /api/topology`).
- `get_metric_dependencies()` maps observed service edges into metric-level causal priors.

### B. Non-Parametric Detection & Causal Ranking (`analysis/statistical_detection.py`)
- **Detection (`detect`):** Uses a rolling 12-sample healthy reference window (`min 6`) to compute `center = median(reference)`, `mad = median(|x - center|)`, `scale = max(mad / 0.6745, MIN_SCALE[metric])`, and `deviation = (x - center) / scale`. Flags an anomaly after 3 consecutive samples with `|deviation| > 3.5` (or `CUSUM > 6` for `memory`, `value == 0` for `availability`). **0** baseline false alerts.
- **Causal Ranking (`rank_signals`):** Scores each anomalous metric using `0.50 * dependency_prior + 0.35 * max_lagged_pearson_corr(lags 0..4) + 0.15 * normalized_onset_timing`, merging static `DEPENDENCIES` with live OTel `custom_dependencies` -> **95.7% (22/23)** accuracy.

### C. Evidence-Grounded LangGraph Investigation (`agent/diagnose.py`)
- `StateGraph(Diagnosis)` with nodes `collect -> diagnose -> expand`.
- `collect` computes baseline vs. incident medians and trends, compresses logs via `compress_logs()` into `(event, endpoint -> status) x count`, pulls `git log -n 3` via `collect_git_context()`, and loads `logs/deployments.jsonl` + `*-recovery.jsonl`.
- `diagnose` computes `confidence`, `hypotheses`, `blast_radius`, and counterfactual refutation (`_build_counterfactual`), queries Groq (`openai/gpt-oss-20b`), validates every cited metric against `evidence["metrics"]` (`0%` hallucination), and falls back to `statistical` on error.

### D. Cryptographic Human Gate & SLA Verification (`remediation/runbook.py`, `verification/recovery.py`)
- Dry-run writes a 10-minute expiring `.approval` JSON bound to `report_sha256`, whitelisted action (`restart` or `flush-cache`), and live container ID; execution (`--approve --plan`) creates a single-use `.used` lock.
- `verify_recovery()` executes `POST /items` (`201`) -> `GET /items/{id}` (`200`) payload equality -> `/ready` (`200`) -> fresh `up{job="verify-ops"} == 1` scrape -> `evaluate_sla_invariants()` (`http_5xx_rate <= 0.05/s`, `p95_latency_ms <= 250ms`), returning `sla_score` and `escalate_to` on failure (**0/5** false recoveries vs. **2/5** for error-rate-only baselines).

### E. AWS Cloud Path (`cloud/`)
- `deploy-ec2.sh`, `cloudwatch-agent.json`, `preflight.py`, `fetch_evidence.py`, and `restart.py` support EC2 hosting, CloudWatch Logs (`/verify-ops/application`) ingestion, Bedrock (`bedrock-runtime.converse`), and SSM `AWS-RunShellScript` restarts followed by `verify_recovery()`.

---

## 4. 3-Tab Judge Demo Flow (`http://127.0.0.1:8002/`)

1. **Overview Tab:**
   - Show the 6 live KPI cards, OpenTelemetry Service Dependency Map (`Locust -> API -> Redis & Catalog` with live call counts and latency), and Incident Timeline.
2. **AI Diagnosis Tab:**
   - Select `catalog-failure-9118c4af.json` -> click **`Run LangGraph Diagnosis`**.
   - Highlight **`source: groq`**, `Confidence`, `Blast Radius`, **Counterfactual Refutation**, **Compressed Log Patterns**, **Hypothesis Comparison**, and **OpenTelemetry Trace Spans**.
3. **Recovery & Evaluation Tab:**
   - Highlight the **Recovery Verification Replay** table (**0** vs. **2** false recoveries) and the **Root-Cause Ablation Benchmark** (**95.7% (`22/23`)** vs. **17.4% (`4/23`)**, **0** baseline false alerts).

---

## 5. Step-by-Step Speaking Script for Judges (3 Minutes)

### Opening Hook (30 sec)
> *"In distributed microservices, liveness checks (`/health`) and HTTP error rates frequently mislead operators. Downstream HTTP 503s fire earlier than the true dependency failure, and `docker restart` exiting `0` does not prove the application actually recovered. **Verify Ops** is a closed-loop AIOps Incident Command Centre that unifies OpenTelemetry tracing, statistical causal ranking, evidence-grounded LangGraph diagnosis, SHA-256 human-gated remediation, and transactional recovery verification."*

### Minute 1 — Overview Tab (`http://127.0.0.1:8002/`)
- **Point at:** KPI strip + **Service Dependency Map** (`OTel Discovered` badge).
- **Say:**
  > *"Our FastAPI service, Redis cache, and downstream catalog dependency are instrumented with OpenTelemetry SDK and scraped every 5 seconds by Prometheus. OTel dynamically discovers service-to-service edges, call counts, and latency, and feeds those causal priors directly into our anomaly ranker. When a fault hits Catalog, the map highlights Catalog as degraded and FastAPI as the downstream blast radius."*

### Minute 2 — AI Diagnosis Tab
- **Action:** Select `catalog-failure-9118c4af.json` -> click **`Run LangGraph Diagnosis`**.
- **Point at:** `source: groq`, `Diagnosed Root Cause: catalog_errors`, `Counterfactual Refutation`, `Compressed Log Patterns`, and `Hypothesis Comparison`.
- **Say:**
  > *"Although `http_errors` fired first, our Rolling MAD/CUSUM + OTel dependency ranker (`0.50 prior + 0.35 lag correlation + 0.15 timing`) ranks `catalog_errors` #1. LangGraph then runs `collect -> diagnose -> expand`: it compresses 90 raw error logs into 2 compact patterns to prevent token bloat, correlates recent Git commits, refutes the runner-up (`cpu`, whose trend is falling), and uses Groq (`openai/gpt-oss-20b`) to generate an explanation—while rejecting any metric citation not present in the collected telemetry (`0%` hallucination)."*

### Minute 3 — Recovery & Evaluation Tab (Proof)
- **Point at:** **Recovery Verification Replay** and **Root-Cause Ablation Benchmark**.
- **Say:**
  > *"Any remediation (`restart` or `flush-cache`) is locked behind a single-use, 10-minute expiring SHA-256 `.approval` token. Afterward, Verify Ops runs a real `POST /items` -> `GET /items/{id}` payload-equality probe, `/ready` check, fresh Prometheus scrape, and SLA check (`5xx <= 0.05/s`, `P95 <= 250ms`). Across 5 replay fixtures, an error-rate-only baseline made **2 false recovery declarations** (`Redis fallback` and `wrong item returned`), while Verify Ops made **0**. Across 23 chaos experiments spanning 7 fault modes, blaming the earliest alert achieved **17.4% (4/23)**, whereas Verify Ops achieved **95.7% (22/23)** with **0** baseline false alerts."*

---

## 6. Technical Q&A Cheat Sheet

- **Q: Why Rolling MAD + CUSUM instead of a trained ML model (e.g., Isolation Forest / LSTM)?**
  > *"Trained ML models require large labeled historical outage datasets (cold-start problem) and act as black boxes. Rolling MAD adapts to live traffic in 6 healthy samples (~30 seconds), is 100% explainable, and achieves 95.7% accuracy with 0 baseline false alerts."*
- **Q: What happens if Groq / the LLM is offline or hallucinates a metric?**
  > *"`diagnose()` validates that every metric in the LLM's `evidence` list exists in `evidence['metrics']` and that `root` is in `candidates`. If validation fails or the API is unreachable, it deterministically falls back to the statistical ranker."*
- **Q: Why not let the AI execute `docker compose restart` automatically?**
  > *"To prevent autonomous restart loops or unsafe commands, execution is decoupled from diagnosis via `remediation/runbook.py`, which enforces whitelisted actions and a single-use `.approval` file bound to `report_sha256` and the live container ID."*
- **Q: How does this scale beyond local Docker?**
  > *"`cloud/` implements the AWS path using EC2, CloudWatch Logs (`/verify-ops/application`), Bedrock (`bedrock-runtime`), and AWS Systems Manager (`AWS-RunShellScript`) with the exact same `verify_recovery()` probe."*

