# Verify Ops — Verified Results & Benchmark Reconciliation

All numbers below were reproduced read-only on `d:\HACK\college\semp\AI\VerifiOps` using `.\.venv\Scripts\python.exe`.

---

## 1. Reconciling Benchmark Counts (12 vs. 22 vs. 23)

| Dataset Milestone | Where Mentioned | Count | Scope & Explanation |
| --- | --- | :---: | --- |
| **Initial Archive** | `docs/methodology.md` | **12** | Earlier snapshot of 12 runs (`earliest=2/12`, `statistical=12/12`, `Ollama qwen3:8b=12/12`). |
| **Pre-Presentation Archive** | Earlier session output | **22** | After adding 10 more runs including `catalog-failure-4f16f83f.json` (`earliest=4/22 = 18.2%`, `ranked=21/22 = 95.5%`). |
| **Current Disk Archive (Verified Now)** | `evaluation/*.json` | **23** | After adding `catalog-failure-9118c4af.json` (`earliest=4/23 = 17.4%`, `ranked=22/23 = 95.7%`). |

---

## 2. Per-Scenario Detection & Ranking (`evaluation.summarize`)

Reproduced across all **23** saved experiment reports (`40s` healthy baseline + `30s` fault window, `5s` step):

| Fault Scenario | Runs | Expected Root Metric | Earliest-Alert Correct | Verify Ops Ranked Correct | Recorded Detection Delays |
| --- | :---: | --- | :---: | :---: | --- |
| `app-outage` | 2 | `availability` | 2 / 2 | **2 / 2** | `14.59s` |
| `catalog-failure` | 10 | `catalog_errors` | 0 / 10 (`http_errors`) | **10 / 10** | `19.21s – 19.88s` |
| `catalog-latency` | 2 | `catalog_latency` | 0 / 2 (`latency`) | **2 / 2** | `14.13s` |
| `cpu-spike` | 2 | `cpu` | 0 / 2 (`latency`) | **2 / 2** | `18.89s` |
| `memory-growth` | 2 | `memory` | 2 / 2 | **2 / 2** | `14.60s – 19.16s` |
| `redis-latency` | 2 | `redis_latency` | 0 / 2 (`latency`) | **2 / 2** | `19.91s` |
| `redis-outage` | 3 | `redis_errors` | 0 / 3 (`redis_latency`) | **2 / 3** | `19.43s – 19.62s` |
| **Total** | **23** | — | **4 / 23 (17.4%)** | **22 / 23 (95.7%)** | **14.13s – 19.91s** |

- **Any Signal Detected:** `23 / 23` (both Rolling MAD and Forecast Residual).
- **Expected Signal Detected:** `22 / 23` (1 `redis-outage` run ranked `redis_latency` ahead of `redis_errors`).
- **Healthy Baseline Window Alerts:** `{'rolling_mad': 0, 'forecast_residual': 0}` across all 23 captured `40s` baseline windows. *(Scope note: This proves 0 false alerts on these 23 controlled baselines, not a universal guarantee for all production traffic.)*

---

## 3. Statistical Ranking vs. LLM Diagnosis (`evaluation.ablation` & `evaluate_diagnosis`)

| Method / Configuration | Dataset Scope | Correct / Total | Accuracy | Verification Status |
| --- | --- | :---: | :---: | --- |
| **Earliest-Alert Baseline** | 23 saved reports | 4 / 23 | **17.4%** | **BENCHMARKED** |
| **Rolling MAD + CUSUM + Dependency Prior** | 23 saved reports | 22 / 23 | **95.7%** | **BENCHMARKED** |
| **LangGraph Statistical Fallback** (`evaluate_diagnosis.py` without LLM env vars) | 23 saved reports | 22 / 23 | **95.7%** | **BENCHMARKED** (`model_responses: 0`) |
| **Ollama `qwen3:8b`** (`docs/methodology.md`) | Earlier 12-run archive | 12 / 12 | **100%** (12/12) | **ARCHIVED BENCHMARK** (not re-run in this session) |
| **Groq `openai/gpt-oss-20b`** | Live single-report check (`catalog-failure-4f16f83f.json`) | 1 / 1 | — | **TESTED LIVE** (not benchmarked across all 23 reports) |
| **AWS Bedrock** | `agent/diagnose.py` | — | — | **NOT VERIFIED** |

> **Important Audit Note on `0% Hallucination`:** `diagnose.py` enforces **0% invalid metric citations** by rejecting any LLM output whose `root` is not in `candidates` or whose `evidence` cites metrics absent from `evidence["metrics"]`. It does **not** semantically verify every word in the LLM's free-text `"reason"` string.

---

## 4. Recovery Verification Replay (`evaluation.replay_recovery`)

| Fixture Case | Error-Rate-Only Baseline | Verify Ops `recovery_verdict()` | Assessment |
| --- | --- | --- | --- |
| `working application` | `recovered` (`0.001 ms`) | `recovered` (`0.001 ms`) | Accurate |
| `catalog failure` | `still degraded` (`0.001 ms`) | `still degraded` (`0.001 ms`) | Accurate |
| `Redis fallback` | `recovered` (`0.000 ms`) | `still degraded` (`0.001 ms`) | **False recovery caught** |
| `missing metrics` | `insufficient evidence` (`0.000 ms`) | `insufficient evidence` (`0.001 ms`) | Accurate |
| `wrong item returned` | `recovered` (`0.000 ms`) | `still degraded` (`0.000 ms`) | **False recovery caught** |

- **Total False Recovery Declarations:** Error-rate-only baseline = **2 / 5**; Verify Ops verifier = **0 / 5**.

---

## 5. Active Investigation Ablation & Unit Tests (`evaluation.ablation_investigation`, `tests/test_active_investigation.py`)

| Method | Top-1 Accuracy | Top-3 Accuracy | False Conclusions | Avg Probes / Incident | Avg Duration | Avg Uncertainty Reduction |
| --- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Statistical Ranking** | 22 / 23 (95.7%) | 22 / 23 (95.7%) | 1 | 0 | — | — |
| **Statistical + Graph Context** | 22 / 23 (95.7%) | 22 / 23 (95.7%) | 1 | 0 | — | — |
| **Graph-Guided Active Investigation (Archived Replay)** | 22 / 23 (95.7%) | 22 / 23 (95.7%) | 1 | 1.26 | 1735.86 ms | 0.0246 |

- **Unit & Regression Tests (`.\.venv\Scripts\python.exe -m unittest discover -s tests -v`):** **7 / 7 passed** (`7.711s`) covering probe registry, probe timeouts, utility selection, hypothesis updates, duplicate-probe prevention, max-iteration bounds, LLM fallback, insufficient evidence, Evidence Graph schema, and existing diagnosis + recovery verification regressions.

---

## 6. Reproduction Commands
```powershell
cd d:\HACK\college\semp\AI\VerifiOps
.\.venv\Scripts\python.exe -B -m evaluation.summarize
.\.venv\Scripts\python.exe -B -m evaluation.evaluate_diagnosis
.\.venv\Scripts\python.exe -B -m evaluation.ablation
.\.venv\Scripts\python.exe -B -m evaluation.ablation_investigation
.\.venv\Scripts\python.exe -B -m evaluation.replay_recovery
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
```
*(To benchmark Groq across all 23 reports, set `$env:VERIFY_OPS_LLM="groq"` and `$env:GROQ_API_KEY="..."` before running `evaluate_diagnosis`; note that `evaluate_diagnosis.py` line 40 currently filters `model_results` for `{"ollama", "bedrock"}`.)*
