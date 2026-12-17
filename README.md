# Verify Ops

**Evidence-Based Incident Investigation, Active Diagnostics, and Verified Recovery Platform**

[![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![React](https://img.shields.io/badge/React-TypeScript-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![LangGraph](https://img.shields.io/badge/LangGraph-Orchestration-1C3C3C)](https://langchain-ai.github.io/langgraph/)
[![Prometheus](https://img.shields.io/badge/Prometheus-Grafana-E6522C?logo=prometheus&logoColor=white)](https://prometheus.io/)
[![Docker Compose](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](https://docs.docker.com/compose/)

Verify Ops is an AIOps incident investigation and recovery verification platform. Rather than trusting raw threshold alerts or assuming a restarted container has recovered, Verify Ops separates **deterministic telemetry & probe execution**, **citation-validated LLM reasoning**, and **human-gated CLI remediation**, followed by independent **functional and SLA recovery verification**.

---

## Why Verify Ops?

- **Symptoms are not root causes:** An API process can return `HTTP 503` even while its process health check passes—because a downstream dependency (`redis` or `catalog-service`) is failing or slow.
- **Unvalidated hypotheses lead to wrong fixes:** Statistical ranking alone or ungrounded LLM summaries should not trigger blind restarts.
- **Command success is not application recovery:** A container restart or drop in error rate does not guarantee that writes, reads, payload integrity, cache readiness, and SLA latency actually recovered.

---

## Core Capabilities

| Layer | Role | Implementation |
| --- | --- | --- |
| **Workload & Services** | Target application & dependencies | FastAPI service (`main.py`), separate `redis:7-alpine` cache container, in-process simulated `catalog-service`, and Locust load generator (`chaos/locustfile.py`). |
| **Observability** | Metrics, logs & traces | Prometheus (`5s` scrape & alert evaluation), Grafana dashboards, structured JSON logs (`logs/app.jsonl`), and in-memory OpenTelemetry spans (`InMemoryTopologyExporter` in `observability/telemetry.py`). |
| **Anomaly Detection** | Sustained, threshold-free detection | Rolling 12-sample Median Absolute Deviation (`|deviation| > 3.5` for 3 consecutive samples), CUSUM for gradual memory growth, and availability checks (`analysis/statistical_detection.py`). |
| **Root-Cause Ranking** | Dependency-aware prioritization | Weighted ranking: `0.50 × Dependency Prior + 0.35 × Lag Correlation + 0.15 × Timing` (`rank_signals`). |
| **Active Investigation** | Graph-guided read-only probing | NetworkX `IncidentEvidenceGraph` (8 node types, 9 edge types) + deterministic probe planner (`0.60 × InfoGain − 0.25 × Cost − 0.15 × Risk`) executing read-only checks (`agent/investigation.py`, `agent/probes.py`). |
| **AI Reasoning** | Grounded explanation & refutation | LangGraph `StateGraph` (`agent/diagnose.py`) supporting Groq, Gemini, Ollama, and Bedrock with JSON/metric-citation validation and deterministic statistical fallback. |
| **Remediation Gate** | Human-in-the-loop execution | Whitelisted CLI actions (`restart`, `flush-cache`) requiring a 10-minute, single-use `.approval` token bound to report SHA-256 and live container ID (`remediation/runbook.py`). |
| **Recovery Verification** | Functional + SLA proof | Independent `POST /items`, `GET /items/{id}`, payload equality check, `GET /ready`, fresh Prometheus scrape wait, and SLA invariants (`5xx ≤ 0.05/s`, `P95 ≤ 250 ms`) (`verification/recovery.py`). |
| **Control Centre UI** | Unified operator frontend | Light-theme React + TypeScript + Tailwind + React Flow dashboard served at `http://127.0.0.1:8002/` (`frontend/`), polling FastAPI REST endpoints. |

---

## Architecture

```mermaid
flowchart LR
    Locust["Locust Traffic Generator (Container)"] -->|"HTTP POST/GET /items"| API["FastAPI Service + Simulated Catalog (Container)"]
    API -->|"Cache Read/Write"| Redis["Redis Cache redis:7-alpine (Container)"]
    Prom["Prometheus Scraper 5s & Alert Rules (Container)"] -->|"Scrapes /metrics/"| API
    API -->|"In-Memory Spans"| OTel["In-Memory OpenTelemetry Exporter"]
    Prom -->|"PromQL /api/prometheus/*"| UI["React Control Centre & Grafana"]
    Prom -->|"Time-Series Samples"| Detect["MAD + CUSUM Detector & Signal Ranker (Deterministic)"]
    OTel -->|"Discovered Service Edges"| Detect
    Detect -->|"Ranked Candidates"| Inv["Active Investigation & NetworkX Evidence Graph (Deterministic)"]
    Inv -->|"Read-Only Diagnostic Probes"| API
    Inv -->|"Read-Only Telemetry Probes"| Prom
    Inv -->|"Grounded Evidence, Logs & Git Context"| LLM["LangGraph Diagnosis & LLM Reasoning (Citation-Validated)"]
    LLM -->|"Recommended Action"| Gate["Human-Gated CLI Runbook (.approval SHA-256 Token)"]
    Gate -->|"Whitelisted restart / flush-cache"| API
    Gate -->|"Triggers Verification"| Verify["Recovery Verification & SLA Evaluator (Deterministic)"]
```

> **Architectural Transparency:** `redis` runs as a separate Docker container, whereas `catalog-service` is simulated in-process inside `main.py` (`catalog_fault` / `check_catalog()`). OpenTelemetry spans are collected via an in-memory exporter (`InMemoryTopologyExporter`) rather than an external Jaeger/Tempo backend, and the React frontend polls FastAPI REST endpoints.

---

## Live Observability & Fault Demo

![Verify Ops Grafana live monitoring dashboard showing App availability, Catalog call latency, Catalog error rate, API process CPU, resident memory, item request and HTTP response rates, Redis operation latency, cache hits, and item-read p95 latency](docs/verify-ops-grafana-live.png)

![Verify Ops Grafana dashboard showing HTTP 503 responses and catalog errors rising together during the controlled fault, then clearing while Prometheus availability remains at one](docs/verify-ops-grafana-live.jpg)

During a controlled `catalog-failure` under Locust traffic, item reads return `HTTP 503` and `catalog_errors` spike while Prometheus availability stays at `1`. Once remediated and verified, `HTTP 200` responses, item-read P95 latency, and cache hit rates return to normal.

---

## Verified Benchmarks

All benchmarks below are reproducible from the repository evaluation scripts:

| Benchmark | Method / Scope | Result | Source |
| --- | --- | --- | --- |
| **Root-Cause Ranking (Top-1)** | Rolling MAD + CUSUM + Dependency Prior across 23 archived reports (7 fault types) | **95.7% (22 / 23)** · `0` baseline false alerts | `python -B -m evaluation.ablation` |
| **Baseline Comparison (Top-1)** | Earliest-Alert Baseline on the same 23 archived reports | **17.4% (4 / 23)** | `python -B -m evaluation.ablation` |
| **Active Investigation Replay** | NetworkX Evidence Graph + deterministic read-only probes across 23 archived reports | **95.7% (22 / 23)** · **1.26** avg probes/incident · **0.0246** avg entropy reduction | `python -B -m evaluation.ablation_investigation` |
| **Recovery Verification** | 5 controlled recovery fixtures (`working`, `catalog failure`, `Redis fallback`, `missing metrics`, `wrong item returned`) | **0 / 5** false recoveries (vs. **2 / 5** for error-rate-only baseline) | `python -B -m evaluation.replay_recovery` |
| **Unit & Regression Tests** | Evidence graph schema, probe registry, utility scoring, timeouts, fallback | **7 / 7 passed** | `python -m unittest discover -s tests -v` |

> **Scope Note:** The `22/23 (95.7%)` benchmark reflects deterministic statistical ranking and validated statistical fallback on 23 archived fault reports. Graph-Guided Active Investigation contributes structured probe evidence, hypothesis updates, and entropy reduction rather than higher top-1 accuracy over statistical ranking.

---

## Quick Start

### 1. Start the Local Stack
```powershell
docker compose --profile traffic up -d --build
curl.exe -s http://127.0.0.1:8002/ready
```

| Service | Local URL | Purpose |
| --- | --- | --- |
| **Verify Ops Command Centre** | `http://127.0.0.1:8002/` | Unified React UI (Overview, Topology, Monitoring, Incidents, AI Diagnosis, Remediation, Recovery) |
| **Grafana** | `http://localhost:3000` | Provisioned **Verify Ops Monitoring** dashboards |
| **Prometheus** | `http://localhost:9090` | Scrape targets (`/targets`) and alert rules (`/alerts`) |
| **Locust** | `http://localhost:8089` | Traffic generator UI |

### 2. Set Up the Python Virtual Environment
```powershell
.\.venv\Scripts\Activate.ps1
```
*(Optional LLM configuration via `.env` or environment variables: `VERIFY_OPS_LLM=groq` with `GROQ_API_KEY` & `GROQ_MODEL=openai/gpt-oss-20b`, or `gemini`, `ollama`, `bedrock`. Unconfigured or failing models fall back cleanly to deterministic statistical diagnosis.)*

---

## Running a Full Incident Lifecycle Demo

### Option A: Automated Baseline + Fault + Report
```powershell
python -B -m chaos.run_experiments catalog-failure
```
Available fault scenarios: `redis-latency`, `redis-outage`, `catalog-latency`, `catalog-failure`, `app-outage`, `cpu-spike`, `memory-growth` (or `all` to run all seven sequentially).

### Option B: Persistent Live Fault for Interactive UI Walkthrough
```powershell
# 1. Keep catalog failing at 50% until remediated
Invoke-RestMethod -Method Put http://127.0.0.1:8002/chaos/catalog -ContentType "application/json" -Body '{"failure_rate": 0.5, "delay_ms": 0}'
```
2. Open **`http://127.0.0.1:8002/`** → **AI Diagnosis**, select the latest report, click **Run LangGraph Diagnosis**, then **Run Active Investigation**, and click **`Action: restart`** to copy the remediation commands.
3. Run the 2-step human-gated remediation in PowerShell:
```powershell
# Dry-run preview (creates a 10-minute, single-use .approval file)
python -B -m remediation.runbook evaluation\<report>.json --action restart

# Approve, restart API, and run independent recovery verification
python -B -m remediation.runbook evaluation\<report>.json --action restart --approve --plan evaluation\<approval-file>.approval
```

### Reproducing Evaluations & Tests
```powershell
python -B -m evaluation.ablation
python -B -m evaluation.ablation_investigation
python -B -m evaluation.replay_recovery
python -m unittest discover -s tests -v
```

---

## AWS Integration (`cloud/`)

Verify Ops includes `boto3` integration scripts for EC2, CloudWatch Logs, AWS Systems Manager (SSM), and Amazon Bedrock:
- [cloud/deploy-ec2.sh](cloud/deploy-ec2.sh) & [cloud/cloudwatch-agent.json](cloud/cloudwatch-agent.json) — Amazon Linux 2023 deployment and CloudWatch shipping (`/verify-ops/application`)
- [cloud/preflight.py](cloud/preflight.py) — Checks AWS STS identity, SSM online status, and CloudWatch log stream
- [cloud/fetch_evidence.py](cloud/fetch_evidence.py) & [cloud/restart.py](cloud/restart.py) — CloudWatch evidence retrieval and human-approved SSM `AWS-RunShellScript` restart + recovery verification
- [cloud/prepare_bedrock_request.py](cloud/prepare_bedrock_request.py) — Bedrock inference adapter

---

## Project Structure

| Path | Description |
| --- | --- |
| `main.py` | FastAPI application, `/items`, `/ready`, `/metrics`, `/chaos/*`, and `/api/*` control-centre routes |
| `observability/` | Prometheus scrape/alert configs, Grafana provisioning, and `InMemoryTopologyExporter` (`telemetry.py`) |
| `chaos/` | Locust workload (`locustfile.py`) and controlled fault runner (`run_experiments.py`) |
| `analysis/` | Rolling MAD, CUSUM, and dependency-aware signal ranking (`statistical_detection.py`, `incident_detector.py`) |
| `agent/` | LangGraph diagnosis (`diagnose.py`), NetworkX Evidence Graph (`evidence_graph.py`), probe registry (`probes.py`), and Active Investigation (`investigation.py`) |
| `remediation/` | SHA-256-bound, expiring, single-use CLI approval runbook (`runbook.py`) |
| `verification/` | Independent functional read/write, readiness, Prometheus freshness, and SLA checks (`recovery.py`) |
| `frontend/` | React + TypeScript + Vite + Tailwind + React Flow Incident Command Centre |
| `evaluation/` | Archived experiment reports, ablation scripts, and recovery replay fixtures |
| `tests/` | Unit and regression test suite (`test_active_investigation.py`) |
| `cloud/` | EC2, CloudWatch, SSM, and Bedrock integration scripts |
| `docs/` | Technical paper, methodology, presentation scripts, and academic poster (`docs/presentation/06_ACADEMIC_POSTER.md`) |

---

## Project Team & Guidance

- **Project Coordinator:** Prof. Shashank S
- **Head of Department:** Dr. Annapurna D
- **Team Members:** Prathiksha I S (`1DS24IC043`) · Asra Khanum S (`1DS24IC011`) · Keerthi Yarashi (`1DS24IC026`) · G B Soumya (`1DS24IC018`)
