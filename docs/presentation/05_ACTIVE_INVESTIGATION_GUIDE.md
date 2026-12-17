# Verify Ops — Graph-Guided Active Incident Investigation Guide

---

## 1. Architecture & Data Flow

```mermaid
flowchart TD
    A["START"] --> B["collect\n(Metrics + Compressed Logs + Git + History)"]
    B --> C["diagnose_initial\n(Statistical Ranker / Optional LLM)"]
    C --> D["generate_hypotheses\n(Seed NetworkX Evidence Graph from OTel + Metrics + Traces)"]
    D --> E["plan_probe\n(Utility = 0.60*InfoGain - 0.25*Cost - 0.15*Risk)"]
    E -->|Selected safe unread probe| F["execute_probe\n(Read-only Registry with Timeouts)"]
    F --> G["update_evidence\n(Add Probe & Result Nodes, SUPPORTS/CONTRADICTS, Entropy)"]
    G --> E
    E -->|Sufficient evidence / Budget exhausted / No safe probe| H["final_diagnosis\n(Final Root, Uncertainty, Graph Snapshots)"]
```

---

## 2. Probe-Selection Algorithm (`agent/investigation.py`)

For every registered, unexecuted, read-only probe $p$:
1. **Information Gain ($\text{IG}$):** Over currently `unresolved` or `supported` hypotheses $H_u$, let $r = \frac{|\{h \in H_u : h.\text{metric} \in p.\text{distinguishes}\}|}{|H_u|}$:
   $$\text{IG}(p) = -(r \log_2 r + (1 - r) \log_2 (1 - r))$$
   (Splitting competing hypotheses near 50/50 maximizes $\text{IG} \le 1.0$; if $r = 1$ with $>1$ candidate, $\text{IG} = 0.35$; if $r = 0$, $\text{IG} = 0$.)
2. **Utility Score:**
   $$\text{Utility}(p) = 0.60 \cdot \text{IG}(p) - 0.25 \cdot \text{Cost}(p) - 0.15 \cdot \text{Risk}(p)$$
   Ties break in favor of probes covering the highest-ranked hypothesis, then `probe_id`.
3. **Stopping Conditions:** Terminates safely when `executed >= max_probes` (`3`), `unresolved == 0` with at least one `supported` hypothesis, or no safe informative probe remains.

---

## 3. Registered Diagnostic Probes (`agent/probes.py`)

| Probe ID | Target | Read-Only | Timeout | Distinguishes |
| --- | --- | :---: | :---: | --- |
| `probe_api_health` | `api` (`GET /health`) | Yes | 3.0s | `availability`, `http_errors`, `cpu`, `memory` |
| `probe_redis_readiness` | `redis` (`GET /ready`) | Yes | 3.0s | `redis_errors`, `redis_latency`, `catalog_errors`, `cpu` |
| `probe_prometheus_targets` | `prometheus` (`/api/v1/targets`) | Yes | 4.0s | `availability`, `http_errors` |
| `probe_otel_traces` | `api` (OTel spans) | Yes | 3.0s | `catalog_errors`, `redis_errors`, `catalog_latency`, `redis_latency` |
| `probe_log_errors` | `api` (`logs/app.jsonl`) | Yes | 3.0s | `catalog_errors`, `redis_errors`, `http_errors` |
| `probe_item_roundtrip` | `catalog-service` (`POST`+`GET`) | No (disabled by default) | 5.0s | `catalog_errors`, `catalog_latency`, `http_errors`, `latency`, `availability` |

---

## 4. Known Limitations
- **Archived Reports vs. Live State:** Running Active Investigation on an *old* archived report executes live probes (`/ready`, `/health`, OTel spans) against the *current* running system state—which may already be recovered (`ok`) unless run during an active fault.
- **Entropy Is Heuristic:** `normalized_entropy` measures score dispersion across competing hypotheses, not a calibrated Bayesian posterior probability.
- **Static vs. Live Dependency Discovery:** `catalog-service` remains a simulated dependency inside `main.py`, so `probe_item_roundtrip` (`read_only=False`) is excluded unless `allow_non_readonly=True` is explicitly passed.

---

## 5. Updated Judge Demo Instructions (`AI Diagnosis` Tab)
1. Open **http://127.0.0.1:8002/** → **AI Diagnosis**.
2. Select `catalog-failure-9118c4af.json` → click **`Run LangGraph Diagnosis`** (shows initial diagnosis + Groq explanation + Counterfactual Refutation).
3. Click **`Run Active Investigation`** right next to it → show:
   - **Probe Selection & Execution Timeline** (why each probe was chosen via Information Gain, Cost, Risk, and Utility).
   - **Updated Hypothesis Table** (`Initial Rank -> Updated Rank`, Supporting vs. Contradicting evidence).
   - **Incident Evidence Graph (NetworkX + React Flow)** — click **`Step 0`**, **`Step 1`**, **`Step 2`** to show the graph growing live, and click any node to inspect its timestamps and provenance!

---

## 6. Verified Test & Ablation Results

- **Unit & Regression Tests (`unittest discover -s tests -v`):** **7 / 7 passed** (`7.711s`) covering probe registry, probe timeouts, utility selection, hypothesis updating, duplicate prevention, max-iteration bounds, LLM fallback, insufficient evidence, Evidence Graph schema, and existing diagnosis + recovery verification regressions.
- **Frontend Production Build (`tsc -b && vite build`):** Passed (`0` errors, built in `20.50s`).
- **Ablation Comparison (`evaluation.ablation_investigation` across 23 archived reports):**

| Method | Top-1 Accuracy | Top-3 Accuracy | False Conclusions | Avg Probes / Incident | Avg Duration | Avg Uncertainty Reduction |
| --- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Statistical Ranking** | 22/23 (95.7%) | 22/23 (95.7%) | 1 | 0 | — | — |
| **Statistical + Graph Context** | 22/23 (95.7%) | 22/23 (95.7%) | 1 | 0 | — | — |
| **Graph-Guided Active Investigation (Archived Replay)** | 22/23 (95.7%) | 22/23 (95.7%) | 1 | 1.26 | 1735.86 ms | 0.0246 |
