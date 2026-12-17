# VERIFY OPS: Poster Content (A1 / A0 Layout)

**Title:** Verify Ops: Evidence-Grounded Agentic AIOps for Root-Cause Diagnosis, Gated Remediation, and Verified Recovery  
**Tagline:** *Closing the gap between "Command Succeeded" and "Application Actually Recovered"*

---

## 1. Abstract
Cloud services often fail silently—containers stay up and return HTTP `200` while caches fall back or payloads break. Existing AIOps tools blame the earliest symptom alert, risk LLM metric hallucinations, and declare recovery solely because a restart command exited `0`. **Verify Ops** integrates Prometheus, OpenTelemetry tracing, Rolling MAD/CUSUM anomaly detection, evidence-grounded LangGraph diagnosis, SHA-256 human-gated remediation, and transactional SLA verification into one Incident Command Centre. Across **22 chaos experiments (7 fault types)**, Verify Ops lifts root-cause accuracy from **18.2% to 95.5%** with **0** baseline false alarms and **0** false recovery declarations (vs. **2** for error-rate-only baselines).

---

## 2. Problem Statement
1. **Symptom Misattribution:** Downstream metrics (`http_errors`, `latency`) spike before upstream root causes (`catalog_errors`, `redis_errors`), causing naive earliest-alert monitors to fail **18/22** times.
2. **Unverified Recovery ("Command ≠ Recovered"):** Standard checks mark an incident resolved when `restart` exits `0` or error rates drop—missing silent failures like Redis fallback or wrong item payloads (**2/5** false recoveries).
3. **Unsafe & Bloated GenAI:** Raw logs overwhelm LLM context windows, and unconstrained LLMs risk hallucinating metrics or executing unsafe shell commands.

---

## 3. Proposed Architecture

```mermaid
flowchart LR
    A["Locust Traffic\n(POST/GET /items)"] --> B["FastAPI + Redis\n+ Catalog"]
    B --> C["OpenTelemetry SDK\n(Live Spans & Topology)"]
    B --> D["Prometheus\n(5s Scrape & Alerts)"]
    C --> E["Rolling MAD / CUSUM\n+ Causal Ranker"]
    D --> E
    E --> F["LangGraph Agent\n(collect -> diagnose -> expand)"]
    F --> G["SHA-256 Human\nApproval Gate"]
    G --> H["Remediation\n(restart / flush-cache)"]
    H --> I["Recovery Verifier\n(Write/Read + SLA Probe)"]
```

- **Unified Stack:** FastAPI (`8002`), Redis (`6379`), Prometheus (`9090`), Grafana (`3000`), Locust (`8089`), OpenTelemetry SDK, LangGraph (Groq / Gemini / Ollama / Bedrock), and a React + TypeScript + React Flow Control Centre.

---

## 4. Proposed Methodology
1. **Dynamic OTel Topology & Non-Parametric Detection:**
   - Captures live service spans (`api`, `redis`, `catalog-service`) and maps edges to metric priors.
   - Evaluates rolling 12-sample baselines via **Median + MAD** (`|z| > 3.5` for 3 samples) and **CUSUM** (`C > 6` for memory leaks)—requiring **0 training data**.
2. **Dependency-Aware Causal Ranking:**
   - $\text{Score} = 0.50 \times \text{Dependency Prior} + 0.35 \times \text{Lagged Correlation} + 0.15 \times \text{Onset Timing}$
3. **Evidence-Grounded LangGraph Investigation:**
   - **`collect`:** Compresses error logs (`compress_logs`), correlates Git commits (`git log`), and gathers deployment/incident history.
   - **`diagnose` & `expand`:** Generates counterfactual refutations (`_build_counterfactual`) and validates all LLM citations against real telemetry (`0%` hallucination).
4. **Zero-Trust Approval & SLA Recovery Verification:**
   - Locks `restart` / `flush-cache` behind a single-use, 10-minute expiring SHA-256 `.approval` token.
   - Verifies recovery via `POST /items` -> `GET /items/{id}` payload match -> `/ready` -> fresh Prometheus scrape -> SLA check (`5xx <= 0.05/s`, `P95 <= 250ms`).

---

## 5. Results

### Root-Cause Ablation (22 Chaos Experiments · 7 Fault Types)
| Method | Correct / Total | Accuracy | Baseline False Alerts |
| --- | :---: | :---: | :---: |
| Earliest-Alert Baseline | 4 / 22 | **18.2%** | 0 |
| **Verify Ops (MAD + CUSUM + OTel Prior)** | **21 / 22** | **95.5%** | **0** |
| **Verify Ops + LangGraph (Groq)** | **21 / 22** | **95.5%** | **0** |

### Recovery Verification Replay (5 Fixtures)
| Metric | Error-Rate Baseline | **Verify Ops Verifier** |
| --- | :---: | :---: |
| **False Recovery Declarations** | **2 / 5** (`Redis fallback`, `wrong payload`) | **0 / 5** |

- **Detection Speed:** `14.13s – 19.91s` across `app-outage`, `catalog-failure`, `catalog-latency`, `cpu-spike`, `memory-growth`, `redis-latency`, and `redis-outage`.

---

## 6. Conclusion
**Verify Ops** delivers a complete, zero-trust AIOps loop—from OpenTelemetry-grounded detection (**95.5%** RCA accuracy) and log-compressed counterfactual LangGraph diagnosis (**0%** metric hallucination) to SHA-256 human-approved remediation and transactional SLA verification (**0** false recoveries)—all unified inside a single Incident Command Centre.
