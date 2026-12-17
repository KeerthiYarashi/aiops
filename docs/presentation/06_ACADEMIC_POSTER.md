# Verify Ops — Final Poster-Ready Academic Content

> **Instructions for Designer / Print:** Use the two-column academic poster layout below. Place the **Proposed Architecture** diagram as the visual centerpiece spanning or anchoring the center-left, keep all tables compact, and replace the `[PLACEHOLDER]` fields in the header and bottom strip with your actual college, department, coordinator, HOD, and team member details before printing.

---

## HEADER (FULL WIDTH)

- **Institution:** `[COLLEGE NAME PLACEHOLDER]`
- **Department:** `[DEPARTMENT NAME PLACEHOLDER]`
- **Project Title:** **VERIFY OPS: Evidence-Based Incident Investigation, Active Diagnostics, and Verified Recovery Platform**
- **Subtitle:** *Combining Statistical Anomaly Detection, NetworkX Evidence Graphs, Deterministic Probe Planning, LangGraph AI Reasoning, and Functional Recovery Verification*

---

## LEFT COLUMN

### 1. ABSTRACT
Modern cloud applications often emit cascading alerts during failures, making it difficult for engineers to separate root causes from downstream symptoms. Traditional monitoring dashboards report threshold breaches but lack structured hypothesis validation and independent functional recovery checks. **Verify Ops** is an evidence-based incident investigation and recovery verification platform built around a containerized FastAPI and Redis workload monitored by Prometheus, Grafana, Locust, and in-memory OpenTelemetry tracing. It detects sustained anomalies using rolling Median Absolute Deviation (MAD) and Cumulative Sum (CUSUM) control charts, ranks candidate root causes using a dependency prior, lagged correlation, and onset timing, and structures telemetry into a directed NetworkX Incident Evidence Graph. An Active Investigation Engine deterministically selects safe, read-only diagnostic probes using an information-gain, cost, and risk utility function to gather evidence and reduce hypothesis uncertainty. A LangGraph workflow synthesizes evidence-grounded explanations via Large Language Model (LLM) adapters with citation validation and deterministic statistical fallback, while risky remediation actions remain strictly human-gated through SHA-256-bound, expiring, single-use CLI approval tokens. Finally, independent recovery verification validates item write/read payload equality, Redis readiness, fresh Prometheus scrapes, and Service Level Agreement (SLA) invariants before declaring recovery.

### 2. PROBLEM STATEMENT
- **Symptom–Cause Confusion:** Traditional alerts fire on visible symptoms (such as HTTP 5xx errors) without distinguishing whether the root cause lies in the API process or a downstream dependency.
- **Fragmented Incident Telemetry:** Correlating time-series metrics, structured logs, in-memory OpenTelemetry trace spans, and service dependencies manually delays incident triage.
- **Unvalidated Root-Cause Hypotheses:** Statistical ranking or LLM explanations alone do not actively test competing hypotheses against live system state.
- **False Recovery Declarations:** Declaring an incident resolved solely because HTTP error rates drop or a restart command exits cleanly can miss silent data mismatches or degraded dependencies.

### 3. OBJECTIVES
1. **Detect Sustained Anomalies:** Identify abnormal metric behavior without fixed static thresholds using rolling MAD, CUSUM (for memory growth), and consecutive-sample rules (`analysis/statistical_detection.py`).
2. **Rank Root-Cause Candidates:** Prioritize likely root causes over downstream symptoms using dependency priors, lagged correlation, and onset timing (`rank_signals`).
3. **Structure Evidence in a Graph:** Represent services, metrics, anomalies, trace spans, hypotheses, probes, and results with provenance in a typed NetworkX graph (`agent/evidence_graph.py`).
4. **Execute Controlled Active Diagnostics:** Select and run read-only diagnostic probes deterministically using information gain, execution cost, and operational risk (`agent/investigation.py`, `agent/probes.py`).
5. **Provide Grounded AI Explanations & Safe Remediation:** Generate citation-validated incident explanations via LangGraph (`agent/diagnose.py`) while enforcing human-approved, single-use CLI execution for state-changing actions (`remediation/runbook.py`).
6. **Verify Functional & Operational Recovery:** Confirm recovery through end-to-end item write/read equality, readiness checks, fresh Prometheus scrapes, and SLA thresholds (`verification/recovery.py`).

---

## CENTERPIECE — PROPOSED ARCHITECTURE

Verify Ops separates **deterministic telemetry & probe execution**, **AI-assisted explanation**, and **human-gated remediation** across five Docker Compose services (`api`, `redis`, `prometheus`, `grafana`, `locust`):
- **Workload & Services:** Locust generates `POST/GET /items` traffic against FastAPI; `redis:7-alpine` runs as a separate cache container, while `catalog-service` is simulated in-process inside `main.py` (`catalog_fault`, `check_catalog()`).
- **Telemetry (Deterministic):** Prometheus scrapes `/metrics/` every 5 s; OpenTelemetry spans are collected via an in-memory exporter (`InMemoryTopologyExporter`, not Jaeger/Tempo) for topology discovery; the React UI polls FastAPI REST endpoints.
- **Detection & Active Investigation (Deterministic):** Rolling MAD/CUSUM detectors and dependency-aware ranking identify candidates; `IncidentEvidenceGraph` (NetworkX) and `investigation_graph` (LangGraph) select and execute read-only probes via `ThreadPoolExecutor` with timeouts to update hypothesis support and entropy.
- **AI Reasoning (LLM-Assisted):** `agent/diagnose.py` invokes configured LLM providers (`groq`, `gemini`, `ollama`, `bedrock`) with strict JSON and metric-citation validation, falling back to deterministic statistical output when unavailable.
- **Governance & Verification (Human + Deterministic):** `remediation/runbook.py` enforces whitelisted CLI actions (`restart`, `flush-cache`) with SHA-256 report binding, container ID checks, 10-minute expiry, and single-use locks; `verification/recovery.py` verifies functional read/write equality and SLA invariants.

```mermaid
flowchart LR
    Locust["Locust Traffic Generator (Container)"] -->|"HTTP POST/GET /items"| API["FastAPI Service + In-Process Simulated Catalog (Container)"]
    API -->|"Cache Read/Write"| Redis["Redis Cache redis:7-alpine (Separate Container)"]
    Prom["Prometheus Scraper 5s & Alert Rules (Container)"] -->|"Scrapes /metrics/"| API
    API -->|"In-Memory Spans"| OTel["In-Memory OpenTelemetry Exporter"]
    Prom -->|"PromQL /api/prometheus/*"| UI["Grafana & React Control Centre (REST Polling)"]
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

*Figure 1: Implemented architecture of Verify Ops showing deterministic telemetry collection, statistical detection, NetworkX graph-guided read-only probing, citation-validated LangGraph AI explanation, SHA-256 human-gated CLI remediation, and independent functional recovery verification.*

---

## RIGHT COLUMN

### 4. METHODOLOGY
1. **Workload & Telemetry Collection:** Locust drives HTTP item requests to FastAPI (`main.py`), which interacts with the separate `redis:7-alpine` container and the in-process simulated `catalog-service`, emitting Prometheus metrics, JSON logs, and in-memory OpenTelemetry spans.
2. **Statistical Anomaly Detection:** `detect()` maintains a 12-sample rolling reference window (minimum 6 samples), computes MAD-scaled deviations (`> 3.5` for general metrics, CUSUM `> 6` for memory, `0` for availability), and triggers on 3 consecutive anomalous samples.
3. **Dependency-Aware Root-Cause Ranking:** `rank_signals()` scores each anomalous metric using `0.50 × dependency_prior + 0.35 × lag_correlation + 0.15 × timing`, combining static priors with OpenTelemetry-discovered edges.
4. **Evidence Graph Construction:** `IncidentEvidenceGraph` seeds a directed NetworkX graph linking services, metrics, anomalies, trace spans, and competing hypotheses with timestamps and provenance.
5. **Deterministic Probe Planning:** `score_probe_utility()` evaluates registered read-only probes using `0.60 × InfoGain − 0.25 × Cost − 0.15 × Risk` to select the most informative safe test (deterministic selection, not autonomous LLM execution).
6. **Probe Execution & Evidence Update:** `execute_registered_probe()` runs the selected probe with timeout protection, records a `probe_result` node, updates `SUPPORTS`/`CONTRADICTS` edges, and recalculates normalized Shannon entropy until convergence or probe budget exhaustion.
7. **LangGraph Diagnosis & Explanation:** `agent/diagnose.py` (`collect → diagnose → expand`) enriches evidence with compressed log patterns and recent Git commits, optionally queries an LLM for structured JSON reasoning, and validates all cited metrics (falling back to statistical output on error).
8. **Human-Gated Remediation & Recovery Verification:** Operators preview and approve whitelisted CLI actions via SHA-256-bound `.approval` files; `verify_recovery()` then validates `POST`/`GET` payload equality, `/ready`, a fresh Prometheus scrape, and SLA thresholds (`5xx ≤ 0.05/s`, `P95 ≤ 250 ms`).

### 5. RESULTS & OUTPUT

**Headline Verified Metrics**
- **95.7% (22 / 23)** — **Statistical Root-Cause Top-1 Accuracy** (`rank_signals()` and statistical fallback) across 23 archived reports (7 fault categories).
- **17.4% (4 / 23)** — **Earliest-Alert Baseline Top-1 Accuracy** on the same 23 archived reports.
- **0 / 5 vs. 2 / 5** — **False Recovery Declarations** across **5 controlled recovery fixtures** (`evaluation/replay_recovery.py`).
- **1.26 probes/incident** — Average read-only probes executed per archived investigation (`1935.68 ms` avg duration; `0.0246` avg entropy reduction).
- **7 / 7 Passed** — Unit & regression tests in `tests/test_active_investigation.py` (`6.958 s`).

| Evaluation Method (`evaluation/ablation.py`) | Correct / Total | Top-1 Accuracy | Baseline False Alerts |
| --- | :---: | :---: | :---: |
| Earliest-Alert Baseline | 4 / 23 | 17.4% | 0 |
| Statistical Ranking (`rank_signals`: MAD + CUSUM + Prior) | 22 / 23 | 95.7% | 0 |
| LangGraph Diagnosis (Statistical Fallback Mode) | 22 / 23 | 95.7% | 0 |

| Controlled Recovery Fixture (`evaluation/replay_recovery.py`) | Error-Rate-Only Baseline | Verify Ops Probe Verdict | Expected |
| --- | :---: | :---: | :---: |
| Working application | recovered | recovered | recovered |
| Catalog failure | still degraded | still degraded | still degraded |
| Redis fallback (cache down, 200 OK) | **recovered (False +)** | **still degraded** | still degraded |
| Missing metrics | insufficient evidence | insufficient evidence | insufficient evidence |
| Wrong item returned (200 OK, bad payload) | **recovered (False +)** | **still degraded** | still degraded |

> **Scope & Honesty Note:** The 22/23 (95.7%) score measures deterministic statistical ranking and validated statistical fallback on 23 archived reports — it does **not** claim 95.7% independent LLM accuracy. Graph-Guided Active Investigation also scored 22/23 (95.7%) in archived replay (`evaluation/ablation_investigation.py`); its contribution is structured evidence gathering, probe validation, and uncertainty reduction rather than higher top-1 accuracy.

---

## BOTTOM STRIP (FULL WIDTH)

- **Project Coordinator:** Prof. Shashank S
- **Head of Department (HOD):** Dr. Annapurna D
- **Team Members:**
  - Prathiksha I S (`1DS24IC043`)
  - Asra Khanum S (`1DS24IC011`)
  - Keerthi Yarashi (`1DS24IC026`)
  - G B Soumya (`1DS24IC018`)
