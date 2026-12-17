# Verify Ops — Cloud, Observability & SRE Fundamentals Guide (For AI/Python Developers)

This guide teaches every Cloud, Docker, Observability, and SRE concept from first principles using **exact Verify Ops files and examples**.

---

## Part 1: Complete Request & Incident Lifecycles

### A. Normal Request Lifecycle (Healthy System)
1. **Locust** (`chaos/locustfile.py`) sends `POST /items` -> FastAPI (`main.py`) stores the item in memory (`items[id]`) and caches it in **Redis** (`item:<id>`).
2. Locust sends `GET /items/{item_id}` -> FastAPI reads from Redis (`redis.get`), calls `check_catalog()`, computes an `ETag`, and returns `200 OK`.
3. Every `/items` request emits:
   - **Prometheus metrics** (`http_request_total`, `http_request_duration_seconds`, `redis_request_duration_seconds`, `downstream_calls_total`) exposed at `/metrics/`.
   - **Structured JSON log** lines written to `logs/app.jsonl`.
   - **OpenTelemetry spans** (`http.request`, `redis.get`, `catalog.check`) stored in `InMemoryTopologyExporter` (`observability/telemetry.py`).
4. **Prometheus** (`:9090`) scrapes `http://api:8000/metrics/` every `5s`. **Grafana** (`:3000`) and the **React UI** (`:8002`) query Prometheus for charts.

### B. Incident Lifecycle (Fault to Verified Recovery)
1. **Fault Injection:** `chaos/run_experiments.py` records a `40s` baseline, then triggers a fault (`PUT /chaos/catalog`, `docker compose stop redis`, etc.) for `~30s`.
2. **Live Detection:** `LiveDetector` (`analysis/incident_detector.py`) sees counter increases every `5s` -> `/incidents` updates -> **React Overview** turns the affected node amber/red and highlights `api` as `blast radius`.
3. **Statistical Ranking:** `detect()` (Rolling MAD/CUSUM) finds anomalous metrics; `rank_signals()` ranks candidates (`0.50 prior + 0.35 lag_corr + 0.15 timing`) and saves `evaluation/<fault>-<id>.json`.
4. **LangGraph & Active Investigation:** `POST /api/diagnose/<report>` runs `collect -> diagnose -> expand` (`agent/diagnose.py`). `POST /api/investigate/<report>` runs `collect -> diagnose_initial -> generate_hypotheses -> plan_probe -> execute_probe -> update_evidence -> final_diagnosis` (`agent/investigation.py`, `agent/evidence_graph.py`, `agent/probes.py`), updating the NetworkX Evidence Graph and hypothesis entropy after each read-only probe.
5. **Human-Gated Remediation:** `remediation/runbook.py` generates a 10-min `.approval` file; operator runs `--approve --plan <file>` to execute `restart` or `flush-cache`.
6. **Verified Recovery:** `verify_recovery()` (`verification/recovery.py`) writes + reads an item, checks `/ready`, waits for a fresh Prometheus scrape, and checks SLA invariants (`5xx <= 0.05/s`, `P95 <= 250ms`).

---

## Part 2: Health vs. Readiness vs. Telemetry vs. Functional Verification

| Concept | What It Checks in Verify Ops | File / Endpoint | What It Misses Alone |
| --- | --- | --- | --- |
| **Health Check (Liveness)** | Is the FastAPI Python process alive? | `GET /health` (`{"status":"ok"}`) | Passes even when Redis and Catalog are completely broken. |
| **Readiness Check** | Can FastAPI reach Redis (`redis_client.ping()`)? | `GET /ready` (`200` or `503`) | Passes even if `catalog-service` is failing or `/items` returns wrong data. |
| **Metrics** | Aggregated numbers over time (rates, latencies, CPU, memory) | `/metrics/` -> Prometheus | Shows *that* errors happened, not individual request paths. |
| **Logs** | Timestamped discrete JSON event records | `logs/app.jsonl` (`log_event()`) | High volume; hard to correlate across services without metrics/traces. |
| **Traces & Spans** | End-to-end execution tree of *one* request (`trace_id`, `parent_span_id`) | `observability/telemetry.py` -> `/api/traces` | Shows topology & latency per call, not long-term aggregate trends. |
| **Alerts** | Rule evaluation over metrics (`increase(...[30s]) > 0`) | `observability/alerts.yml` | Alerts fire on symptoms (`http_errors`) before root causes. |
| **Functional Verification** | End-to-end business contract (`POST` -> `GET` payload equality + `/ready` + scrape + SLA) | `verification/recovery.py` | Requires active probing, so used post-remediation rather than every 100ms. |

---

## Part 3: Core Cloud, Observability & AIOps Concepts (Using Verify Ops Examples)

For every concept: **Analogy** -> **Technical Definition** -> **Verify Ops Implementation**.

1. **Docker & Containers**
   - *Analogy:* Separate shipping containers on one truck—each has its own tools and doesn't clash with others.
   - *Technical:* Lightweight OS-level isolated processes packaging code + runtime dependencies (`Dockerfile`).
   - *Verify Ops:* `Dockerfile` packages `main.py`, `agent/`, `analysis/`, `observability/`, `evaluation/ablation.py`, and `frontend/dist` on `python:3.12-slim`. Runs `uvicorn main:app`.

2. **Docker Compose, Networks & Ports**
   - *Analogy:* An apartment building (`compose.yaml`) where rooms talk by room name (`redis`, `api`) over an internal intercom, and only specific doors open to the street (`127.0.0.1:8002`).
   - *Technical:* Multi-container orchestrator creating a shared virtual bridge network with DNS service discovery and host-to-container port mapping.
   - *Verify Ops:* `compose.yaml` connects `api:8000` (mapped to `127.0.0.1:8002`), `redis:6379`, `prometheus:9090`, `grafana:3000`, `locust:8089`. Inside Docker, `api` reaches Redis at `redis://redis:6379/0`. If `redis` fails healthcheck, `api` won't start (`depends_on: condition: service_healthy`).

3. **Scraping, Metrics & Latency (P95)**
   - *Analogy:* A nurse checking your pulse every 5 seconds (scraping) and recording the slowest 5% of your lap times (P95 latency).
   - *Technical:* **Scraping** is pull-based HTTP polling of `/metrics/`. **Metrics** are counters/histograms/gauges. **P95 latency** is the 95th percentile response time (95% of requests are faster than this).
   - *Verify Ops:* `observability/prometheus.yml` scrapes `api:8000/metrics/` every `5s`. `histogram_quantile(0.95, ...)` computes P95 `/items/{item_id}` latency.

4. **Prometheus & Grafana**
   - *Analogy:* Prometheus is the flight data recorder (database + rules); Grafana is the cockpit screen.
   - *Technical:* Prometheus is a time-series database + alerting engine; Grafana is a dashboarding UI querying Prometheus via PromQL.
   - *Verify Ops:* `prometheus` (`:9090`) evaluates 4 rules in `observability/alerts.yml`. `grafana` (`:3000`) renders `observability/dashboard.json`. Meanwhile, React (`:8002`) proxies Prometheus through `/api/prometheus/*`.

5. **OpenTelemetry, Traces & Spans**
   - *Analogy:* A package tracking receipt showing every warehouse stop (`span`) along one delivery (`trace`).
   - *Technical:* OpenTelemetry (OTel) is a vendor-neutral tracing SDK. A **Trace** (`trace_id`) is one full request; a **Span** (`span_id`, `parent_span_id`) is one timed operation inside it.
   - *Verify Ops:* `observability/telemetry.py` captures `http.request` -> `redis.get` / `catalog.check` spans in memory (`InMemoryTopologyExporter`), feeding `/api/topology`, `/api/traces`, and `get_metric_dependencies()`.

6. **SLI, SLA & Anomaly Detection (Rolling MAD & CUSUM)**
   - *Analogy:* SLI is your actual speed; SLA is the speed limit promise. MAD measures normal variation without letting one huge spike ruin the average.
   - *Technical:* **SLI** (Service Level Indicator) is a measured metric (`http_5xx_rate`, `p95_latency_ms`). **SLA** is the target threshold (`<= 0.05/s`, `<= 250ms`). **Rolling MAD** uses median and median absolute deviation (`|x - median| / (MAD / 0.6745) > 3.5`); **CUSUM** accumulates small upward shifts for memory leaks.
   - *Verify Ops:* `analysis/statistical_detection.py` (`detect()`) and `verification/recovery.py` (`evaluate_sla_invariants()`).

7. **Causal Ranking & Blast Radius**
   - *Analogy:* If a power substation fails, 10 streetlights go dark. Ranking finds the substation; blast radius lists which 10 streets went dark.
   - *Technical:* Scoring anomalous signals by dependency graph priors (`0.50`), lagged correlation (`0.35`), and onset timing (`0.15`), then traversing downstream dependents.
   - *Verify Ops:* `rank_signals()` in `analysis/statistical_detection.py` + `blast_radius` in `agent/diagnose.py` + `ServiceTopologyGraph.tsx`.

8. **Remediation, Verification & AWS (EC2, CloudWatch, SSM, Bedrock)**
   - *Analogy:* A doctor can't perform surgery without a signed consent form (approval gate), and must test if the patient can walk afterward (verification).
   - *Technical:* **EC2** = virtual cloud server (`cloud/deploy-ec2.sh`); **CloudWatch** = AWS log storage (`cloudwatch-agent.json`, `fetch_evidence.py`); **SSM** = AWS Systems Manager running remote commands without SSH (`restart.py`); **Bedrock** = AWS managed LLM API (`diagnose.py`, **NOT VERIFIED** live).

---

## J. One-Page Architecture & Data-Flow Revision Sheet

```text
[Locust :8089] --(POST/GET /items)--> [FastAPI :8002->8000] --(GET/SET)--> [Redis :6379]
                                              |      \
                                   (OTel Spans)       (check_catalog() SIMULATED)
                                              v
[Prometheus :9090] <--(5s scrape /metrics/)-- [InMemoryTopologyExporter]
       |                                              |
       +--> [Grafana :3000] (Standalone Charts)       |
       +--> [statistical_detection.py] <--------------+ (OTel metric priors)
                 | (detect: Rolling MAD > 3.5, CUSUM > 6; rank: 0.50 prior + 0.35 corr + 0.15 time)
                 v
            [LangGraph: agent/diagnose.py] (collect -> diagnose -> expand)
                 | (compress_logs + git log + Groq/Ollama/Gemini/statistical fallback + citation check)
                 v
            [remediation/runbook.py] (SHA-256 report + container ID + 600s .approval + .used lock)
                 | (docker compose restart api  OR  redis item:* flush)
                 v
            [verification/recovery.py] (POST/GET payload match + /ready + up==1 + SLA score)
```

**Numbers to Remember:**
- **Experiments:** `23` saved runs across `7` fault types (`evaluation/*.json`).
- **Root-Cause Accuracy:** Earliest-Alert = **`17.4% (4/23)`** vs. Verify Ops = **`95.7% (22/23)`** (`0` baseline false alerts).
- **Recovery Replay:** Error-rate baseline = **`2/5` false recoveries** vs. Verify Ops = **`0/5` false recoveries**.
- **LLM Status:** Statistical fallback = `22/23`; Ollama `qwen3:8b` = `12/12` on earlier 12-run archive; Groq `openai/gpt-oss-20b` = verified live on single report; AWS Bedrock = **NOT VERIFIED**.
