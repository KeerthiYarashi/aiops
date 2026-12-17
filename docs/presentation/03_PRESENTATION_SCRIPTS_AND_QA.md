# Verify Ops — Presentation Scripts & 32-Question Technical Q&A

---

## F. Three-Minute Judge Presentation Script (Exact Demo Actions)

**Pre-Demo Setup:**
```powershell
cd d:\HACK\college\semp\AI\VerifiOps
docker compose --profile traffic up -d
```
Open **http://127.0.0.1:8002/** in full screen (focusing on **3 primary tabs** out of the 8 available UI tabs: `Overview`, `AI Diagnosis`, `Recovery & Evaluation`).

### 0:00 – 0:45 | Tab 1: Overview (Problem + Live Architecture)
- **On Screen:** Stay on **Overview** (`http://127.0.0.1:8002/`). Point at the **6 KPI cards** and the **Service Dependency Map** in the center.
- **Say:**
  > *"In cloud systems, a container can pass `/health` and return HTTP 200 while user transactions fail—for example, when Redis falls back or returns stale data. And when a downstream dependency fails, HTTP 503s spike before the dependency's own error counter, misleading engineers. **Verify Ops** is a closed-loop AIOps Control Centre. Here on Overview, our FastAPI service, Redis cache, and simulated Catalog dependency are instrumented with OpenTelemetry SDK and scraped every 5 seconds by Prometheus. OpenTelemetry discovers the service edges and call latencies dynamically, and feeds them into our causal ranker."*

### 0:45 – 1:55 | Tab 2: AI Diagnosis (LangGraph + Groq + Active Investigation Graph)
- **Action:** Click **AI Diagnosis** in the left sidebar → select `catalog-failure-9118c4af.json` → click **`Run LangGraph Diagnosis`** (shows **`source: groq`**, `Counterfactual Refutation`, `Compressed Log Patterns`, `Hypothesis Comparison`), then click **`Run Active Investigation`**.
- **Point at:** `Diagnosed Root Cause: catalog_errors`, `source: groq`, **Probe Selection & Execution Timeline**, **Updated Hypothesis Table**, and the **Incident Evidence Graph (Step 0 → Step 1)** below.
- **Say:**
  > *"Notice `http_errors` fired first, so a naive monitor blames the API. Our Rolling MAD/CUSUM + OTel dependency ranker (`0.50 prior + 0.35 lag correlation + 0.15 timing`) ranks `catalog_errors` #1. LangGraph runs `collect -> diagnose -> expand`: it compresses 90 raw error logs into 2 patterns, refutes `cpu`, and uses Groq (`openai/gpt-oss-20b`) to explain the failure while rejecting invalid metric citations. Then Active Investigation builds a NetworkX Evidence Graph, scores read-only probes by Information Gain minus Cost and Risk, executes them safely with timeouts, and updates hypothesis support and entropy step-by-step."*

### 1:55 – 3:00 | Tab 3: Recovery & Evaluation (Proof & Safety Gate)
- **Action:** Click **Recovery & Evaluation** in the left sidebar.
- **Point at:** **Recovery Verification Replay** table and **Root-Cause Ablation Benchmark** table.
- **Say:**
  > *"Before fixing anything, `remediation/runbook.py` restricts actions to whitelisted `restart` or `flush-cache` commands locked behind a single-use, 10-minute expiring SHA-256 `.approval` token. Afterward, Verify Ops runs a real `POST /items` -> `GET /items/{id}` payload-equality probe, `/ready` check, fresh Prometheus scrape, and SLA check. Across 5 replay fixtures, an error-rate-only monitor made **2 false recovery declarations** (`Redis fallback` and `wrong item returned`), while Verify Ops made **0**. And across **23 chaos experiments** spanning 7 fault types, blaming the earliest alert only got **17.4% (4/23)**, whereas Verify Ops achieved **95.7% (22/23)** with **0** baseline false alerts."*

---

## G. Ten-Minute Technical Deep-Dive Script (For Senior / Technical Judging Rounds)

1. **Minute 1–2 (Architecture & Containers):** Walk through `compose.yaml` (`api`, `redis`, `prometheus`, `grafana`, `locust`). Be upfront that `catalog-service` (`check_catalog()`) is a simulated dependency inside `main.py`, while `redis` is a real separate container. Explain why `api` serves the React UI on `8002` and proxies Prometheus queries via `/api/prometheus/*` so operators use one control plane while Grafana (`3000`) stays available for deep-dive dashboards.
2. **Minute 3–4 (OpenTelemetry & Prometheus):** Explain the difference between Prometheus (5s time-series polling via `/metrics/`) and OpenTelemetry (`observability/telemetry.py`, per-request `trace_id`/`span_id` parent-child trees stored in `InMemoryTopologyExporter`). Show how `get_metric_dependencies()` converts live edges (`api -> catalog-service`, `api -> redis`) into metric priors.
3. **Minute 5–6 (Rolling MAD, CUSUM & Causal Ranking):** Walk through `detect()` (`median`, `mad / 0.6745`, `MIN_SCALE`, `|z| > 3.5`, 3-sample streak, CUSUM for `memory`) and `rank_signals()` (`0.50 prior + 0.35 lag_corr + 0.15 timing`). Explain *why* `redis_errors` (`0.677`) beat `redis_latency` (`0.647`) in `redis-outage-5fb3dc15.json` even though latency fired 1 sample earlier.
4. **Minute 7–8 (LangGraph & Anti-Hallucination):** Walk through `StateGraph(Diagnosis)` (`collect -> diagnose -> expand`), `compress_logs()`, `collect_git_context()`, `_build_counterfactual()`, and the strict validation gate (`chosen in candidates`, `cited in evidence["metrics"]`) with automatic `statistical` fallback.
5. **Minute 9–10 (Security Gate, Recovery Verification & Benchmarks):** Explain `.approval` SHA-256 report binding + container ID check + atomic `.used` file (`open("x")`), then `verify_recovery()` (`POST` -> `GET` -> payload equality -> `/ready` -> `up == 1` -> SLA invariants). Present the **23-experiment** results (`17.4%` vs `95.7%`), the **5-fixture replay** (`2` vs `0` false recoveries), and honest scope (Ollama `12/12` on earlier 12-run archive, Groq verified live on single report, AWS Bedrock unverified).

---

## H. Technical Q&A Cheat Sheet (32 Likely Judge Questions)

1. **Q: What problem does Verify Ops solve that Prometheus and Grafana don't?**
   **A:** Prometheus and Grafana visualize metrics and fire threshold alerts, but they don't separate cascading symptoms (`http_errors`) from root causes (`catalog_errors`), don't correlate logs/deployments with LLMs, and don't verify end-to-end transactional recovery after a restart.
2. **Q: Why does `http_errors` fire before `catalog_errors`?**
   **A:** Each metric has its own baseline variance (`MIN_SCALE`) and PromQL rate window (`[20s]`). HTTP 5xx rates often cross `3.5 * scale` for 3 consecutive samples earlier than downstream counters.
3. **Q: Why use Rolling Median and MAD instead of Mean and Standard Deviation?**
   **A:** Mean and standard deviation are distorted by outliers during an incident. Median and MAD are non-parametric and robust, requiring no Gaussian assumption and only 6 healthy samples to start.
4. **Q: What is the `0.6745` constant in `mad / 0.6745`?**
   **A:** It is the standard scaling factor that makes MAD a consistent estimator of standard deviation ($\sigma$) for normally distributed data.
5. **Q: Why do you have `MIN_SCALE` in `statistical_detection.py`?**
   **A:** On healthy baselines, error counters are constantly `0.0`, making `mad = 0.0`. `MIN_SCALE` provides a minimum denominator floor so tiny noise doesn't cause division by zero or false spikes.
6. **Q: Why does `detect()` require 3 consecutive anomalous samples (`streak == 3`)?**
   **A:** It filters out single-sample transient jitter, keeping false alerts on all 23 captured `40s` healthy baselines at `0`.
7. **Q: Why does `memory` use CUSUM instead of the `3.5 * scale` threshold?**
   **A:** Memory leaks grow gradually rather than spiking instantaneously. CUSUM (`cumulative = max(0, cumulative + deviation - 0.5)`) accumulates small sustained upward shifts until `cumulative > 6`.
8. **Q: Why did `1` out of `23` experiments fail (`redis-outage-7ca1b3f5.json`)?**
   **A:** In that specific `redis-outage` run, `redis_latency` outscored `redis_errors` because latency spiked earlier and had high correlation with downstream latency, showing a real boundary case of our weighting.
9. **Q: Does correlation in `alignment()` prove causation?**
   **A:** No—lagged Pearson correlation only measures temporal co-movement across lags `0..4`. We combine it with domain/OTel dependency priors (`0.50`) as a heuristic causal ranking score, not mathematical proof of causation.
10. **Q: Why not use Isolation Forest, LSTM, or XGBoost?**
    **A:** Supervised/deep models need large labeled outage datasets (cold-start problem) and act as black boxes. Rolling MAD works in ~30 seconds with zero training data and produces auditable scores.
11. **Q: Is `catalog-service` a real separate microservice?**
    **A:** No—to be transparent, `check_catalog()` is a **simulated** downstream dependency inside `main.py`, whereas `redis` is a real separate Docker container.
12. **Q: How does OpenTelemetry differ from Prometheus here?**
    **A:** Prometheus scrapes aggregated numeric counters/histograms every 5s. OpenTelemetry traces individual request execution paths (`Locust -> API -> Redis/Catalog`) with `trace_id` and `span_id` to dynamically discover service edges.
13. **Q: Where are OpenTelemetry spans stored?**
    **A:** In `InMemoryTopologyExporter` (`max_spans=300`) inside the `api` process. It resets when the `api` container restarts; there is no external Jaeger/Tempo container in `compose.yaml`.
14. **Q: Does `chaos/run_experiments.py` use OpenTelemetry dependencies when saving reports?**
    **A:** `run_experiments.py` calls `rank_signals(series)` with static `DEPENDENCIES`. Live OTel edges (`get_metric_dependencies()`) are merged when `POST /api/diagnose/{report_name}` runs.
15. **Q: What does LangGraph actually do that a single Python function couldn't?**
    **A:** `StateGraph(Diagnosis)` models investigation as a stateful loop (`collect -> diagnose -> expand`): if the LLM returns `root: None`, it conditionally expands metric evidence to related dependencies once and re-diagnoses, with deterministic fallback.
16. **Q: What does `compress_logs()` do and why?**
    **A:** It aggregates repeated error log entries into `(event, endpoint/operation -> status/outcome) x count` templates, preventing raw log streams from bloating the LLM prompt (as highlighted in *OpenRCA*).
17. **Q: What is Counterfactual Refutation (`_build_counterfactual`)?**
    **A:** Inspired by 2026 graph-augmented RCA research, it explicitly explains why the #2 candidate is *not* the root cause (e.g., falling incident trend or downstream symptom of #1).
18. **Q: Does Verify Ops prevent *all* LLM hallucinations?**
    **A:** No—it guarantees **0% invalid metric citations** by rejecting any LLM output that cites metrics absent from `evidence["metrics"]` or a `root` outside `candidates`. It does not verify every English word inside `"reason"`.
19. **Q: How is the `confidence` percentage calculated?**
    **A:** Deterministically via `_compute_confidence()` (`min(0.98, max(0.55, 0.65 + (top - runner_up)))`). It is a heuristic score-margin indicator, not a calibrated statistical probability.
20. **Q: Which LLM providers are supported and which are verified?**
    **A:** `groq`, `gemini`, `ollama`, and `bedrock` (plus `statistical` fallback). Ollama `qwen3:8b` achieved `12/12` on an earlier 12-run archive (`docs/methodology.md`); Groq (`openai/gpt-oss-20b`) was tested live on `catalog-failure-4f16f83f.json`; Bedrock is **NOT VERIFIED**.
21. **Q: Can the LLM execute shell commands?**
    **A:** Never. `remediation/runbook.py` only permits two hardcoded actions (`restart` and `flush-cache`) via `subprocess.run(["docker", "compose", ...])`.
22. **Q: Is the `.approval` file encryption or a digital signature?**
    **A:** Neither—it uses a **SHA-256 integrity hash** of the report bytes, bound to the action, live container ID (`target_version`), and a `600s` expiry, plus an atomic `.used` lock file (`open("x")`) to prevent replay.
23. **Q: What is the security limitation of the `.approval` mechanism?**
    **A:** Because it relies on local filesystem JSON files without asymmetric signatures, any user with write access to the local `evaluation/` folder could craft or modify files. It enforces operator workflow discipline, not multi-tenant cryptographic auth.
24. **Q: Why does `verify_recovery()` run `POST /items` and `GET /items/{id}` instead of just checking `/health`?**
    **A:** `/health` only checks if FastAPI is alive (`{"status":"ok"}`). Writing and reading back an item and comparing `item == returned` proves end-to-end functional correctness, catching silent payload corruption or Redis fallback.
25. **Q: What happens in `replay_recovery.py` during `Redis fallback` and `wrong item returned`?**
    **A:** HTTP error rate is `0.0`, so an error-rate-only monitor falsely says `"recovered"` (`2/5` false recoveries). Verify Ops checks `readiness_status == 200` and `item == returned`, catching both as `"still degraded"` (`0/5` false recoveries).
26. **Q: What are the SLA invariants in `evaluate_sla_invariants()`?**
    **A:** Post-remediation Prometheus queries check `http_5xx_rate <= 0.05/s` and `p95_latency_ms <= 250ms`, returning an `sla_score` (`0–100`) and `escalate_to` recommendation if degraded.
27. **Q: Why do `ablation.py` and `methodology.md` mention 12, 22, and 23 experiments?**
    **A:** `methodology.md` recorded the original 12-run archive; subsequent runs grew `evaluation/` to 22 and then 23 reports (`catalog-failure-9118c4af.json`). Current reproducible count on disk is **23** (`17.4%` vs `95.7%`).
28. **Q: Why did `evaluate_diagnosis.py` print `model_responses: 0`?**
    **A:** It was run without LLM env vars (`statistical` fallback), and line 40 of `evaluate_diagnosis.py` only counts `{"ollama", "bedrock"}` in `model_responses` (excluding `groq` and `gemini`).
29. **Q: What is the difference between Grafana (`:3000`) and the React UI (`:8002`)?**
    **A:** Grafana is a standalone PromQL visualization tool. The React UI is Verify Ops's unified Incident Command Centre integrating Prometheus proxies, OTel topology, LangGraph diagnosis, remediation audit, and recovery evaluation in one app.
30. **Q: Does the frontend use Server-Sent Events (SSE) or polling?**
    **A:** Backend exposes `GET /api/events` (SSE), while the frontend (`useVerifyOpsData.ts`) currently uses controlled polling (`5s` core APIs, `10s` Prometheus).
31. **Q: What happens to in-memory items when `docker compose restart api` runs?**
    **A:** `main.py` stores `items` in a Python `dict` and Redis caches `item:<id>`. Restarting `api` clears the in-memory `items` dict (though `verify_recovery()` creates a fresh probe item afterward).
32. **Q: How does the AWS path in `cloud/` work?**
    **A:** `deploy-ec2.sh` sets up Docker + CloudWatch agent on EC2, `fetch_evidence.py` pulls logs from `/verify-ops/application`, `restart.py` runs `docker compose restart api` via SSM `AWS-RunShellScript`, and `verify_recovery()` probes via SSM tunnels. Live Bedrock remains **NOT VERIFIED**.
