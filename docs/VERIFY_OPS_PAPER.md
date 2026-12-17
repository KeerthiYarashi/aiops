# Verify Ops: An Evidence-Grounded Agentic AIOps Framework for Dependency-Aware Root-Cause Diagnosis, Gated Remediation, and Verified Application Recovery

---

## Abstract
Modern cloud and microservice applications frequently suffer from silent or partial degradations in which process-level health checks (`/health`) and HTTP status codes appear nominal even while user-facing transactions fail. Existing Artificial Intelligence for IT Operations (AIOps) pipelines exhibit three persistent limitations documented across 2023–2026 literature: (1) symptom misattribution during cascading failures, where downstream error metrics breach thresholds earlier than the true root cause; (2) ungrounded Large Language Model (LLM) reasoning that risks metric hallucination, token-window congestion, or unsafe autonomous shell execution; and (3) false-positive recovery declarations, where remediation commands exit with status `0` without verifying end-to-end application correctness.

We present **Verify Ops**, an end-to-end closed-loop AIOps Incident Command Centre that unifies Prometheus telemetry, OpenTelemetry (OTel) distributed tracing, non-parametric statistical anomaly detection, evidence-grounded LangGraph diagnosis, cryptographic human-in-the-loop remediation gating, and invariant-based recovery verification. Across **22 controlled chaos experiments** spanning seven fault modes (`app-outage`, `catalog-failure`, `catalog-latency`, `cpu-spike`, `memory-growth`, `redis-latency`, and `redis-outage`), Verify Ops improves root-cause localization accuracy from **18.2% (4/22)** for an earliest-alert baseline to **95.5% (21/22)** with **0** false alarms across all healthy baseline windows. Across five recovery verification fixtures, Verify Ops eliminates false recovery declarations (**0** vs. **2** for an error-rate-only baseline) by enforcing transactional read/write probes, Redis readiness, Prometheus scrape freshness, and post-remediation Service Level Agreement (SLA) invariants.

**Keywords:** AIOps, Root Cause Analysis (RCA), OpenTelemetry, LangGraph, Rolling MAD, CUSUM, Chaos Engineering, Human-in-the-Loop Remediation, Recovery Verification.

---

## 1. Introduction
As cloud-native systems evolve toward distributed service topologies, operational failures increasingly manifest as subtle dependency degradations rather than total process crashes. A FastAPI service container may pass liveness checks while failing user requests due to an unavailable Redis cache, a degraded downstream catalog service, or stale fallback responses. Simultaneously, when a downstream dependency fails, cascading HTTP `503` responses or elevated end-to-end latency frequently trigger alerts seconds before the underlying dependency metric itself crosses a static threshold. Naive alerting systems that blame the earliest anomalous metric consistently misdirect operators toward symptoms rather than root causes.

While Generative AI and Large Language Models (LLMs) have accelerated automated incident summarization, deploying unconstrained LLMs in production operations creates new failure modes. Raw telemetry streams overwhelm context windows, zero-shot LLMs frequently misclassify load spikes or cascading failures, and unvalidated LLM outputs can hallucinate non-existent metrics or recommend destructive shell commands. Furthermore, conventional remediation scripts treat **command execution** (e.g., `docker compose restart api` exiting `0`) or a **drop in HTTP error rate** as proof of recovery, missing silent failures such as Redis fallback mode or corrupted payloads.

To bridge these gaps, **Verify Ops** introduces a unified, closed-loop architecture with four core contributions:
1. **Training-Free Statistical & OTel-Driven Localization:** Combines Rolling Median Absolute Deviation (MAD), Cumulative Sum (CUSUM), lagged Pearson correlation, and dynamically discovered OpenTelemetry service dependencies to isolate root causes after just 6 healthy baseline samples.
2. **Evidence-Grounded, Code-Aware LangGraph Investigation:** Orchestrates telemetry collection, log-pattern compression (`compress_logs`), Git commit correlation (`collect_git_context`), counterfactual hypothesis refutation (`_build_counterfactual`), and strict citation validation (`0%` metric hallucination).
3. **Zero-Trust Cryptographic Remediation Gate:** Restricts execution to whitelisted adapters (`restart`, `flush-cache`) locked behind single-use, 10-minute expiring SHA-256 `.approval` tokens bound to the exact incident report and container ID.
4. **Transactional & SLA-Invariant Recovery Verification:** Separates command completion from verified application recovery using real `POST /items` -> `GET /items/{id}` payload checks, `/ready` checks, fresh Prometheus scrapes, and SLA thresholds (`http_5xx_rate <= 0.05/s`, `p95_latency_ms <= 250ms`).

---

## 2. Literature Survey (2023–2026)

Research in AIOps and LLM-driven Root Cause Analysis (RCA) between **2023 and 2026** has progressed from single-modal log/metric anomaly detection toward tool-augmented multi-agent diagnosis and closed-loop verification:

### 2.1 Log & Confidence-Calibrated LLM Diagnostics (2023–2024)
- **LogGPT (2023):** Replaced manual feature engineering (e.g., PCA and Isolation Forests) with generative sequential log-pattern forecasting to detect behavioral drift in system execution logs. *Limitation:* Focuses on log anomaly detection alone without multi-service causal ranking or post-remediation verification.
- **LM-PACE / PACE-LM (2023–2024):** Addressed LLM overconfidence and ungrounded guesses in cloud incident attribution using systematic prompt augmentation and calibrated confidence estimation with GPT-4. *Limitation:* Relies on cloud-scale historical incident corpora and does not enforce deterministic metric-citation validation or recovery probing.
- **RCAgent (CIKM 2024, 2023–2024):** Introduced tool-augmented autonomous LLM agents running on internal models with Python telemetry-query tools and self-consistency trajectories for Alibaba Cloud Flink RCA. *Limitation:* High trajectory complexity without a lightweight non-parametric statistical anchor or cryptographic remediation gate.
- **RCACopilot (Microsoft, 2024):** Automated on-call cloud incident triage by matching alert handlers, aggregating diagnostic telemetry, and predicting root-cause categories. *Limitation:* Primarily targets incident classification and handler routing rather than closed-loop recovery verification.
- **mABC (EMNLP Findings 2024):** Proposed a seven-agent decentralized framework with blockchain-inspired weighted voting (`expertise` and `contribution` indices) to mitigate LLM hallucinations in microservice fault propagation. *Limitation:* Multi-agent voting incurs substantial LLM latency and token overhead.

### 2.2 Benchmarks, Chaos Evaluation & Graph-Augmented RCA (2025–2026)
- **A Survey of AIOps in the Era of Large Language Models (2025):** Reviewed over 180 papers (2020–2025), highlighting the transition toward multi-modal telemetry fusion (metrics, logs, traces, code history) and end-to-end remediation orchestration.
- **AIOpsLab (Microsoft Research, 2025):** Established an end-to-end chaos-engineering benchmark for autonomous AIOps agents, explicitly identifying **cascading failure misattribution** and **false-positive recovery declarations** as unresolved bottlenecks.
- **OpenRCA (ICLR 2025):** Benchmarked LLMs on post-deployment software failures and demonstrated that feeding unfiltered logs and trace spans causes severe token congestion and reasoning degradation.
- **AIOps for Reliability — Chaos Engineering RCA (ICCS 2025):** Evaluated LLMs under injected chaos faults, finding that zero-shot LLM prompting achieves only **44–58%** accuracy (and **60–74%** with few-shot prompting), concluding that production AIOps requires deterministic statistical grounding and human-in-the-loop safety gates.
- **Graph-Augmented Multi-Agent Robust RCA (SciOpen, 2026) & RC-LLM (2026):** Constructed anomaly fusion graphs and residual multi-source structures with counterfactual adversarial verifiers to reduce single-modal hallucinations in microservice propagation chains.

### 2.3 Comparative Literature Matrix & Verify Ops Novelty

| Framework / Paper (Year) | Primary Detection / RCA Mechanism | Topology / Graph Grounding | Anti-Hallucination & Token Control | Remediation Safety Gate | Verified App Recovery |
| --- | --- | --- | --- | --- | --- |
| **LogGPT** (2023) | Generative log sequence modeling | None | Pattern prediction | None | None |
| **LM-PACE** (2023–2024) | Prompt-augmented GPT-4 + calibration | None | Confidence calibration | None | None |
| **RCAgent** (2023–2024) | Tool-augmented autonomous LLM | Query tools | Self-consistency | None | None |
| **RCACopilot** (2024) | Handler-matched LLM aggregation | Static handlers | Handler templates | Advisory only | None |
| **mABC** (2024) | 7-agent weighted voting | Service graph | Decentralized voting | None | None |
| **OpenRCA / ICCS** (2025) | Zero/few-shot LLM benchmarks | Trace/log context | Exposed token bloat | Recommends HITL | Exposed false recovery gap |
| **Graph-Augmented RCA** (2026) | Anomaly fusion graph + verifier | Causal graph | Counterfactual verifier | Pre-action check | None |
| **Verify Ops (Ours)** | **Rolling MAD + CUSUM + Causal Ranker (95.5%)** | **Static + Live OTel Span Discovery** | **Log-Pattern Compression + Citation Validation (0%)** | **SHA-256 Single-Use 10-Min Approval Token** | **Write/Read Probe + Readiness + SLA Invariants (0 False Recoveries)** |

**Key Novelty Added Over Existing Literature:**
1. **Solves the *AIOpsLab* Verification Gap:** Directly implements and benchmarks transactional + SLA-invariant verification (`0` vs. `2` false recoveries).
2. **Eliminates *ICCS 2025* Zero-Shot Instability:** Uses deterministic Rolling MAD/CUSUM + OTel dependency priors (**95.5%**) as the ranking authority while reserving LLMs (`groq`, `gemini`, `ollama`, `bedrock`) for multi-modal explanation and counterfactual refutation.
3. **Mitigates *OpenRCA* Token Congestion:** Compresses raw incident error logs into `(event, target -> status) x count` templates (`compress_logs()`) before LLM invocation.

---

## 3. Proposed Methodology

Verify Ops executes a five-stage closed-loop workflow:

```mermaid
flowchart LR
    A["Locust Workload\n(POST/GET /items)"] --> B["FastAPI + Redis\n+ Catalog Dependency"]
    B --> C["OpenTelemetry SDK\n(Live Spans & Topology)"]
    B --> D["Prometheus\n(5s Scrape & Alerts)"]
    D --> E["Statistical Detector\n(Rolling MAD + CUSUM)"]
    C --> F["Causal Ranker\n(50% Prior + 35% Corr + 15% Time)"]
    E --> F
    F --> G["LangGraph Agent\n(collect -> diagnose -> expand)"]
    G --> H["SHA-256 Human\nApproval Gate"]
    H --> I["Remediation\n(restart / flush-cache)"]
    I --> J["Recovery Verifier\n(Write/Read + SLA Check)"]
```

### Stage 1: Distributed Telemetry & Dynamic Topology Discovery
Every `/items` request, `redis.get`/`redis.set` operation, and `check_catalog()` call is instrumented with `opentelemetry-sdk` (`observability/telemetry.py`). `InMemoryTopologyExporter` stores up to `300` recent spans and dynamically aggregates service-to-service edges (`calls`, `errors`, `avg_ms`) via `GET /api/topology`. `get_metric_dependencies()` maps discovered service edges into metric-level causal priors for `rank_signals()`.

### Stage 2: Non-Parametric Anomaly Detection
In `analysis/statistical_detection.py` (`detect()`), each metric maintains a rolling reference window of the last **12** non-anomalous samples (minimum **6** samples before detection activates):

$$\text{center} = \text{median}(\text{reference}), \quad \text{MAD} = \text{median}(|x_i - \text{center}|)$$

$$\text{scale} = \max\left(\frac{\text{MAD}}{0.6745},\ \text{MIN\_SCALE}[\text{metric}]\right), \quad \text{deviation} = \frac{x_t - \text{center}}{\text{scale}}$$

- **Standard metrics** (`traffic`, `latency`, `http_errors`, `redis_latency`, `redis_errors`, `catalog_latency`, `catalog_errors`, `cpu`): Flagged when $|\text{deviation}| > 3.5$ for **3 consecutive samples** (`streak == 3`), setting onset to `index - 2`.
- **Memory growth (`memory`):** Uses a one-sided **CUSUM** accumulator $C_t = \max(0, C_{t-1} + \text{deviation}_t - 0.5)$ with threshold $C_t > 6$.
- **Availability (`availability`):** Triggers on `value == 0`.
- **Forecast Residual Comparison (`analysis/forecast_detection.py`):** Evaluates one-step exponential smoothing residuals ($\hat{x}_t = 0.3 x_{t-1} + 0.7 \hat{x}_{t-1}$) with identical `3.5 * scale` MAD bounds.

### Stage 3: Dependency-Aware Causal Ranking
In `rank_signals(series, custom_dependencies=...)`, anomalous metrics (`others = onsets.keys() - {name}`) are ranked using:

$$\text{score}(m) = 0.50 \cdot \text{prior}(m) + 0.35 \cdot \text{lag\_corr}(m) + 0.15 \cdot \text{timing}(m)$$

where:
- $\text{prior}(m) = \frac{|\text{others} \cap \text{dep\_graph}[m]|}{\max(1, |\text{others}|)}$ merges static `DEPENDENCIES` with live OTel `custom_dependencies`.
- $\text{lag\_corr}(m) = \max_{k \in \{0..4\}} \text{corr}(m_t, s_{t+k})$ across explained symptoms (`alignment()`).
- $\text{timing}(m) = 1 - \frac{\text{onset}(m) - \text{first}}{\max(1, \text{last} - \text{first})}$.

### Stage 4: Evidence-Grounded & Code-Aware LangGraph Diagnosis
```mermaid
flowchart TD
    S["START"] --> C["collect\n(Metrics + compress_logs + git log + History)"]
    C --> D["diagnose\n(Hypotheses + Counterfactual + LLM / Fallback)"]
    D -->|root is None and not expanded| E["expand\n(Add Related Dependency Metrics)"]
    E --> D
    D -->|Validated Result| F["END"]
```

In `agent/diagnose.py`:
- **`collect`:** Computes baseline vs. incident medians and correlation trends (`rising` $\ge 0.7$, `falling` $\le -0.7$), compresses error logs via `compress_logs()`, extracts up to 3 recent commits via `collect_git_context()`, and loads `logs/deployments.jsonl` + `*-recovery.jsonl`.
- **`diagnose`:** Computes `confidence`, `hypotheses`, `blast_radius`, and deterministic counterfactual refutation (`_build_counterfactual`). When `VERIFY_OPS_LLM` is enabled (`groq`, `gemini`, `ollama`, `bedrock`), it validates that every cited metric exists in `evidence["metrics"]`, falling back safely to `statistical` if validation or network calls fail.

### Stage 5: Cryptographic Human Gate & SLA Verification
- **Runbook (`remediation/runbook.py`):** Supports only `restart` (`docker compose restart api`) and `flush-cache` (deleting `item:*` Redis keys). Dry-run generates an `.approval` JSON bound to `report_sha256`, `action`, `target_version` (container ID), and a `600s` TTL. Approval (`--approve --plan`) writes a single-use `.used` lock file.
- **Verification (`verification/recovery.py`):** Runs `POST /items` (`201`) -> `GET /items/{id}` (`200`) payload equality -> `/ready` (`200`) -> fresh Prometheus `up == 1` scrape -> `evaluate_sla_invariants()` (`http_5xx_rate <= 0.05/s`, `p95_latency_ms <= 250ms`), returning `sla_score` (`0–100`) and `escalate_to` if degraded.

---

## 4. System Design and Implementation

| Layer | Component / File | Technology & Port | Responsibility |
| --- | --- | --- | --- |
| **API & Integration** | `main.py` | FastAPI + Uvicorn (`8002:8000`) | Item CRUD, chaos routes, `/metrics`, `/incidents`, `/api/*` control endpoints |
| **Cache Store** | `compose.yaml` (`redis`) | `redis:7-alpine` (`6379`) | Item JSON caching with fallback on `RedisError` |
| **Metrics & Alerts** | `observability/alerts.yml` | Prometheus (`9090`) | 5s scraping; 4 alert rules (`CatalogErrors`, `RedisCacheErrors`, `ItemReadErrors`, `TargetDown`) |
| **Tracing** | `observability/telemetry.py` | OpenTelemetry SDK | Live span capture, dynamic topology (`/api/topology`), recent traces (`/api/traces`) |
| **Workload** | `chaos/locustfile.py` | Locust (`8089`) | Continuous `POST /items` and `GET /items/{id}` load generation |
| **Control Centre UI** | `frontend/src/` | React + TS + Vite + Tailwind + Recharts + React Flow | 8-tab dark-mode Incident Command Centre served at `http://127.0.0.1:8002/` |
| **Cloud Adapter** | `cloud/` | AWS EC2, CloudWatch, SSM, Bedrock | Remote preflight, CloudWatch log export, and SSM-gated restarts |

---

## 5. Results and Discussion

### 5.1 Per-Scenario Detection & Root-Cause Ranking (`evaluation.summarize`)
Across **22 recorded fault experiments** (`40s` healthy baseline + `30s` fault window, `5s` step):

| Fault Scenario | Runs | Expected Root Metric | Earliest-Alert Matches | Verify Ops Ranked Matches | Detection Delay Range |
| --- | :---: | --- | :---: | :---: | :---: |
| `app-outage` | 2 | `availability` | 2 / 2 | **2 / 2** | `14.59s` |
| `catalog-failure` | 9 | `catalog_errors` | 0 / 9 (`http_errors`) | **9 / 9** | `19.21s – 19.88s` |
| `catalog-latency` | 2 | `catalog_latency` | 0 / 2 (`latency`) | **2 / 2** | `14.13s` |
| `cpu-spike` | 2 | `cpu` | 0 / 2 (`latency`) | **2 / 2** | `18.89s` |
| `memory-growth` | 2 | `memory` | 2 / 2 | **2 / 2** | `14.60s – 19.16s` |
| `redis-latency` | 2 | `redis_latency` | 0 / 2 (`latency`) | **2 / 2** | `19.91s` |
| `redis-outage` | 3 | `redis_errors` | 0 / 3 (`redis_latency`) | **2 / 3** | `19.43s – 19.62s` |
| **Total** | **22** | — | **4 / 22 (18.2%)** | **21 / 22 (95.5%)** | **14.13s – 19.91s** |

- **Zero False Alarms:** Both `rolling_mad` and `forecast_residual` produced **0** false alerts across all 22 healthy baseline windows (`Baseline windows with an alert: {'rolling_mad': 0, 'forecast_residual': 0}`).

### 5.2 Ablation & Hallucination Benchmark (`evaluation.ablation`)

```mermaid
xychart-beta
    title "Root-Cause Localization Accuracy (%) Across 22 Chaos Experiments"
    x-axis ["Earliest-Alert Baseline", "MAD + CUSUM + Dep. Prior", "Validated LangGraph Agent"]
    y-axis "Accuracy (%)" 0 --> 100
    bar [18.2, 95.5, 95.5]
```

| Method | Correct / Total | Accuracy | Metric Hallucination Rate | Baseline False Alerts |
| --- | :---: | :---: | :---: | :---: |
| **Earliest-Alert Baseline** | 4 / 22 | **18.2%** | N/A | 0 |
| **Rolling MAD + CUSUM + Dependency Prior** | 21 / 22 | **95.5%** | N/A | 0 |
| **Evidence-Validated LangGraph Agent** | 21 / 22 | **95.5%** | **0.0%** | 0 |

### 5.3 Live Case Studies (Redis Outage & Catalog Failure)
1. **Redis Outage (`redis-outage-5fb3dc15.json`):** `redis_latency` fired first (sample `10`), but `rank_signals()` scored `redis_errors` at **`0.677`** (`prior=0.667`, `lag_corr=0.983`, `timing=0.0`) over `redis_latency` at **`0.647`** (`prior=0.333`, `lag_corr=0.945`, `timing=1.0`), yielding `68%` confidence and recommending `flush-cache`. OpenTelemetry recorded `14` errors and `41.02 ms` mean latency across `1,379` `api -> redis` spans.
2. **Catalog Failure (`catalog-failure-4f16f83f.json`):** `http_errors` fired first, while `catalog_errors` ranked #1 (`0.667`, `78%` confidence). `compress_logs()` compressed `90` raw error events into 2 compact patterns (`catalog_call (- -> error) x 45`, `http_request (/items/{item_id} -> 503) x 45`), `_build_counterfactual()` refuted `cpu` (falling trend), and live Groq (`openai/gpt-oss-20b`) returned a grounded explanation (`source: groq`).

### 5.4 Recovery Verification Replay (`evaluation.replay_recovery`)

| Scenario Fixture | Error-Rate-Only Baseline | Verify Ops Probe Verdict | Assessment |
| --- | --- | --- | --- |
| `working application` | `recovered` | `recovered` | Accurate |
| `catalog failure` | `still degraded` | `still degraded` | Accurate |
| `Redis fallback` | `recovered` | `still degraded` | **False recovery caught** |
| `missing metrics` | `insufficient evidence` | `insufficient evidence` | Accurate |
| `wrong item returned` | `recovered` | `still degraded` | **False recovery caught** |

- **Summary:** Error-rate-only monitoring declared **2** false recoveries out of 5 cases; Verify Ops declared **0**.

---

## 6. Conclusion
Verify Ops demonstrates that trustworthy AIOps requires closing the full operational loop from **telemetry** to **verified application recovery**. By combining training-free Rolling MAD/CUSUM anomaly detection and OpenTelemetry dependency priors (**95.5%** accuracy vs. **18.2%** earliest-alert baseline) with log-compressed, counterfactual LangGraph diagnosis (**0%** metric hallucination), SHA-256 human-gated remediation, and transactional SLA verification (**0** false recoveries), the framework eliminates both cascading symptom misattribution and premature incident closure.

---

## 7. Future Scope
1. **Multi-Container Microservice & OTLP Collector Export:** Stream OpenTelemetry spans to an external Jaeger/Tempo collector across independently deployed microservices and persistent databases.
2. **Automated Canary Rollback:** Extend `remediation/runbook.py` to trigger container image or Git tag rollbacks when `verify_recovery()` returns `escalate_to`.
3. **Authenticated Web Approval Workflow:** Expose a role-authenticated API endpoint to sign and consume `.approval` tokens directly from the Remediation Centre UI.
4. **Live AWS Bedrock Benchmarking:** Complete end-to-end live invocation evaluation of the `bedrock-runtime` adapter alongside EC2 Systems Manager automation.

---

## 8. References
1. J. Liu et al., *"LogGPT: Log Anomaly Detection via GPT,"* arXiv, 2023.
2. Y. Zhang et al., *"PACE-LM / LM-PACE: Prompting and Augmentation for Calibrated Confidence Estimation with GPT-4 in Cloud Incident Root Cause Analysis,"* arXiv / FSE Industry, 2023–2024.
3. Z. Wang et al., *"RCAgent: Cloud Root Cause Analysis by Autonomous Agents with Tool-Augmented Large Language Models,"* CIKM, 2024.
4. Y. Chen et al., *"RCACopilot: Automatic Root Cause Analysis via Large Language Models for Cloud Incidents,"* EuroSys / Microsoft, 2024.
5. W. Zhang et al., *"mABC: multi-Agent Blockchain-Inspired Collaboration for Root Cause Analysis in Micro-Services Architecture,"* EMNLP Findings, 2024.
6. J. Chen et al., *"A Survey of AIOps in the Era of Large Language Models,"* ACM Computing Surveys / arXiv, 2025.
7. Microsoft Research, *"AIOpsLab: A Holistic Framework to Evaluate AI Agents for Enabling Autonomous Clouds,"* 2025.
8. J. Xu et al., *"OpenRCA: Can Large Language Models Locate the Root Cause of Software Failures?"* ICLR / OpenReview, 2025.
9. *"AIOps for Reliability: Evaluating Large Language Models for Automated Root Cause Analysis in Chaos Engineering,"* International Conference on Computational Science (ICCS), 2025.
10. *"Graph-Augmented Multi-Agent Robust Root Cause Analysis in AIOps,"* SciOpen / Tsinghua University Press, 2026.
11. *"RC-LLM: Root Cause Analysis Method Based on Large Language Models with Residual Connection Structures,"* arXiv, 2026.
12. Verify Ops Implementation: `main.py`, `analysis/statistical_detection.py`, `analysis/forecast_detection.py`, `analysis/incident_detector.py`, `observability/telemetry.py`, `agent/diagnose.py`, `remediation/runbook.py`, `verification/recovery.py`, `evaluation/ablation.py`, `evaluation/summarize.py`, `evaluation/replay_recovery.py`, `chaos/run_experiments.py`.
