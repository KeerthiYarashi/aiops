# Verify Ops — Evidence-Based Implementation Audit & Reconciliation Report

**Audit Scope:** Complete static and runtime-evaluation audit of `d:\HACK\college\semp\AI\VerifiOps` without modifying production code, configurations, or experiment data.

---

## 1. Component-by-Component Implementation Status

| # | Component | Primary Files & Functions | Status | Verified Facts & Limitations |
| --- | --- | --- | --- | --- |
| 1 | **Docker Compose Stack** | `compose.yaml` (`api`, `redis`, `prometheus`, `grafana`, `locust`) | **IMPLEMENTED & TESTED** | 5 containers on default Compose bridge network. `api` maps `127.0.0.1:8002->8000` and depends on `redis` (`service_healthy`). `locust` uses `profiles: ["traffic"]`. `./evaluation` is mounted `:ro`; `./logs` is read-write. |
| 2 | **FastAPI Service** | `main.py` (`create_item`, `get_item`, `health`, `readiness`, `/api/*`) | **IMPLEMENTED & TESTED** | `POST /items` (`201`) and `GET /items/{item_id}` (ETag `304`, `404`, `503`). `items` is an in-memory `dict` (cleared on restart). `RedisError` falls back to `items` on `GET` and logs error. `/health` is static `{"status":"ok"}`; `/ready` runs `redis_client.ping()`. |
| 3 | **Catalog Dependency** | `main.py` (`check_catalog`, `configure_catalog_fault`) | **SIMULATED** | Runs **inside** `main.py` (`sleep((5 + delay_ms)/1000)` + `random() < failure_rate` -> `503`), **not** as an independent microservice container. |
| 4 | **Locust Workload** | `chaos/locustfile.py` (`ItemUser`) | **IMPLEMENTED & TESTED** | `wait_time = between(0.5, 2)`. `on_start` creates 1 item; `@task(2) create_item` keeps last `50` IDs; `@task(8) read_item` reuses `choice(self.item_ids)`. |
| 5 | **Prometheus & Alerts** | `observability/prometheus.yml`, `observability/alerts.yml` | **IMPLEMENTED & TESTED** | Scrapes `api:8000/metrics/` every `5s`. Evaluates 4 rules every `5s`: `VerifyOpsCatalogErrors`, `VerifyOpsRedisCacheErrors`, `VerifyOpsItemReadErrors`, `VerifyOpsMetricsTargetDown`. |
| 6 | **Grafana Dashboards** | `observability/grafana/*`, `observability/dashboard.json` | **IMPLEMENTED & TESTED** | Provisioned datasource `http://prometheus:9090` and `Verify Ops Monitoring` dashboard on port `3000`. Separate from the React UI on port `8002`. |
| 7 | **OpenTelemetry Tracing** | `observability/telemetry.py` (`InMemoryTopologyExporter`), `main.py` | **IMPLEMENTED & TESTED** | Uses `TracerProvider` + `SimpleSpanProcessor`. Records `http_request` (`/items*`), `catalog.check`, `redis.get`, `redis.set` spans (`max_spans=300`). In-memory only (resets on `api` restart; no external OTLP/Jaeger export). `get_metric_dependencies()` feeds OTel priors into `POST /api/diagnose/{report}`, while `chaos/run_experiments.py` uses static `DEPENDENCIES`. |
| 8 | **Statistical Detection** | `analysis/statistical_detection.py` (`detect`), `analysis/forecast_detection.py` | **IMPLEMENTED & BENCHMARKED** | Rolling 12-sample non-anomalous `reference` (`min 6`), `center = median`, `mad = median(|x - center|)`, `scale = max(mad / 0.6745, MIN_SCALE)`, `|deviation| > 3.5` for `streak == 3`. `memory` uses CUSUM (`C > 6`); `availability` checks `value == 0`. Forecast detector uses `0.3 * x + 0.7 * forecast`. |
| 9 | **Root-Cause Ranking** | `analysis/statistical_detection.py` (`rank_signals`, `alignment`) | **IMPLEMENTED & BENCHMARKED** | `score = 0.50 * prior + 0.35 * lag_corr + 0.15 * timing` (lags `0..4`). `availability` short-circuits to `score = 1.0`. Single anomalous metric gets `score = 1.0`. |
| 10 | **LangGraph Diagnosis** | `agent/diagnose.py` (`collect`, `diagnose`, `expand`) | **IMPLEMENTED & BENCHMARKED** | `StateGraph(Diagnosis)`. `collect` runs `compress_logs()`, `collect_git_context()` (`git log -n 3`, returns `[]` inside Docker since `.git` is not copied), `logs/deployments.jsonl`, and `*-recovery.jsonl`. `confidence` is a heuristic score-margin (`0.65 + gap`), not calibrated probability. |
| 11 | **LLM Providers & Guard** | `agent/diagnose.py` (`ask_model`, `diagnose`) | **PARTIALLY BENCHMARKED** | Supports `groq` (`openai/gpt-oss-20b`), `gemini` (`gemini-2.5-flash`), `ollama`, `bedrock`, and `statistical` fallback. Rejects citations not in `evidence["metrics"]` (`0%` invalid metric citation), which prevents invalid metric names but does **not** guarantee zero prose hallucination in `reason`. |
| 12 | **Remediation Security** | `remediation/runbook.py` (`approve_plan`, `target_version`, `execute`) | **IMPLEMENTED & TESTED** | Whitelisted `restart` and `flush-cache`. Binds `sha256(report_bytes)`, `action`, and container ID (`target_version`) with `600s` expiry and atomic `.used` file (`open("x")`). **Note:** SHA-256 is an integrity hash, **not** encryption or a digital signature; enforces local CLI workflow gating against accidental/stale runs, not multi-tenant cryptographic auth. |
| 13 | **Recovery Verification** | `verification/recovery.py` (`verify_recovery`, `evaluate_sla_invariants`) | **IMPLEMENTED & BENCHMARKED** | `POST /items` (`201`) -> `GET /items/{id}` (`200`) payload match -> `/ready` (`200`) -> fresh `up == 1` scrape (`15s` timeout) -> SLA checks (`5xx <= 0.05/s`, `P95 <= 250ms`), returning `sla_score` and `escalate_to`. |
| 14 | **AWS Cloud Path** | `cloud/deploy-ec2.sh`, `preflight.py`, `fetch_evidence.py`, `restart.py`, `prepare_bedrock_request.py` | **IMPLEMENTED / NOT VERIFIED IN SESSION** | EC2/CloudWatch/SSM scripts are implemented and documented as exercised previously in `README.md`, but **NOT VERIFIED** in this local session. Live **Bedrock** invocation is explicitly **NOT VERIFIED**. |
| 15 | **Unified React UI** | `frontend/src/` (8 pages + `EvidenceGraphView.tsx`) | **IMPLEMENTED & TESTED** | Built with React 19, TypeScript, Vite, Tailwind, Recharts, React Flow. Consumes `/api/*`, `/incidents`, `/evaluations` via controlled polling (`5s` / `10s`). `/api/events` SSE exists on backend, not yet subscribed by frontend. |
| 16 | **Active Investigation Engine** | `agent/evidence_graph.py`, `agent/probes.py`, `agent/investigation.py`, `POST /api/investigate/{report}` | **IMPLEMENTED, TESTED & BENCHMARKED** | NetworkX `IncidentEvidenceGraph`, 6 registered probes (`ThreadPoolExecutor` timeouts), entropy-based `score_probe_utility()`, LangGraph `StateGraph` (`collect -> diagnose_initial -> generate_hypotheses -> plan_probe -> execute_probe -> update_evidence -> final_diagnosis`). `7/7` unit/regression tests pass; `evaluation.ablation_investigation` benchmarked across 23 archived reports (`1.26` avg probes, `1735.86 ms`). |

---

## 2. Discrepancies & Conflicting Claims Reconciled

| Discrepancy | Exact Explanation from Code & Disk Evidence |
| --- | --- |
| **12 vs. 22 vs. 23 experiments** | `docs/methodology.md` (written earlier) documented **12** archived experiments. Subsequent chaos runs grew `evaluation/` to **22** reports (`catalog-failure-4f16f83f.json`), and a later live run (`catalog-failure-9118c4af.json`) brought the current disk archive to **23** unique reports across **7** fault types. |
| **`95.5% (21/22)` vs. `95.7% (22/23)` and `18.2% (4/22)` vs. `17.4% (4/23)`** | Both pairs are exact arithmetic on their respective archive sizes (`21/22 = 95.45% -> 95.5%`, `4/22 = 18.18% -> 18.2%`; after adding the 23rd report which ranked correctly, `22/23 = 95.65% -> 95.7%`, `4/23 = 17.39% -> 17.4%`). Current reproducible denominator on disk is **23**. |
| **Statistical vs. LLM accuracy (`evaluation/ablation.py` vs. `evaluate_diagnosis.py`)** | `ablation.py` reports `22/23 (95.7%)` for `Evidence-Validated LangGraph Agent`, which reflects the deterministic statistical/fallback path when no LLM is invoked. `evaluate_diagnosis.py` (line 40) currently filters `model_results` only for `{"ollama", "bedrock"}` (excluding `groq` and `gemini`) and reported `model_responses: 0` in the offline run. Earlier `12/12` `qwen3:8b` (Ollama) results in `methodology.md` came from the 12-run archive; **Groq (`openai/gpt-oss-20b`)** was verified live on `catalog-failure-4f16f83f.json`; **Bedrock** is **NOT VERIFIED**. |
| **"0% Hallucination" claim** | `diagnose.py` rejects any LLM output whose `root` is not in `candidates` or whose `evidence` cites metrics absent from `evidence["metrics"]`. Thus **0% invalid metric citations** is enforced, **not** 0% possibility of inaccurate prose in `"reason"`. |
| **3 demo tabs vs. 8 frontend tabs** | The React UI implements **8** navigation tabs (`App.tsx`); the judge script focuses on **3** primary tabs (`Overview`, `AI Diagnosis`, `Recovery & Evaluation`) to fit a 3-minute demo. |
| **Catalog microservice vs. simulated dependency** | `catalog-service` is **SIMULATED** inside `main.py` (`check_catalog()`), not a separate container/network service. |
| **Zero baseline false alerts** | `0` false alerts were observed across all **23** captured healthy baseline windows (`40s` each) in `evaluation/summarize.py` (`{'rolling_mad': 0, 'forecast_residual': 0}`), **not** a universal guarantee for all production traffic. |

---

## 3. Recommended Corrections Applied in New Presentation Docs
1. Report **23** as the current reproducible experiment count (**17.4% (4/23)** earliest vs. **95.7% (22/23)** Verify Ops) while explaining the earlier **12** and **22** milestones.
2. Explicitly separate **statistical ranking accuracy (22/23)** from **live LLM verification (Groq verified on single-case invocation; Ollama `12/12` on earlier 12-run archive; Bedrock NOT VERIFIED)**.
3. Describe `catalog-service` accurately as a **simulated downstream dependency** inside `main.py`.
4. Describe `.approval` SHA-256 binding as **tamper-evident integrity binding**, never as encryption or a digital signature.
5. Describe metric citation checking accurately as **0% invalid metric citation** rather than claiming all LLM hallucinations are impossible.
