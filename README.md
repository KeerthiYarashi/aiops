# Verify Ops

An agentic AI Ops framework for reliable cloud incident diagnosis and recovery.

## What we are solving

An API process can be running while requests fail because Redis is unavailable. Verify Ops will detect that failure, collect evidence, suggest a permitted action, and verify recovery with a real application request. A completed restart and a recovered application are recorded separately.

## Project structure

| Path | What belongs there |
| --- | --- |
| `main.py` | Current FastAPI entry point with process health and Redis readiness routes. |
| `requirements.txt` | Python dependencies for the API image. |
| `Dockerfile` and `compose.yaml` | Build the API image and run the local API and Redis services on a shared network. |
| `observability/` | Application metrics, structured logs, Prometheus scrape configuration and Grafana dashboard provisioning. |
| `chaos/` | Locust traffic and controlled fault scenarios with cleanup and ground truth. |
| `analysis/` | Healthy and incident windows, anomaly detection and root-cause ranking. |
| `agent/` | LangGraph diagnosis (`diagnose.py`), NetworkX Incident Evidence Graph (`evidence_graph.py`), read-only probe registry (`probes.py`), and Active Investigation Engine (`investigation.py`) with Groq, Gemini, Ollama, and Bedrock adapters. |
| `remediation/` | Action policy, approval, dry-run and execution adapters. |
| `verification/` | User-facing recovery probes, SLA invariants, and verdicts. |
| `frontend/` | Unified React + TypeScript + Vite + Tailwind + React Flow Incident Command Centre (served by FastAPI at `/`). |
| `evaluation/` | Repeatable incident fixtures, ablation benchmarks (`ablation.py`, `ablation_investigation.py`), and recovery replay (`replay_recovery.py`). |
| `tests/` | Unit and regression tests for Active Investigation, probe safety, and evidence graph behavior (`test_active_investigation.py`). |
| `cloud/` | EC2 workload configuration, CloudWatch collection, IAM and Systems Manager setup. |

Runtime logs and generated evaluation reports are written locally by the demo and experiment commands.

## How the pieces connect

```text
Locust → FastAPI item request → Redis (container) & simulated Catalog (in-process)
FastAPI metrics + in-memory OpenTelemetry spans → Prometheus + Topology Discovery → React Control Centre & Grafana
Rolling MAD + CUSUM + Dependency Prior → Active Investigation Engine (NetworkX Evidence Graph + read-only probes)
Grounded evidence + logs + Git commits → LangGraph → Groq / Gemini / Ollama / Bedrock (with citation validation & statistical fallback)
Diagnosis → human CLI approval (.approval SHA-256 token) → permitted action (restart / flush-cache)
Verification probes → POST/GET /items + /ready + fresh Prometheus scrape + SLA invariants → recovery verdict
```

Inside Compose, the API reaches Redis through `REDIS_URL=redis://redis:6379/0`. Here `redis` is the service name, which Compose resolves on its network. On Windows you reach the API at `http://127.0.0.1:8002`. To use another host port, set `$env:VERIFY_OPS_PORT` in the PowerShell session that runs Compose and the experiment. Prometheus and Locust use `api:8000` inside Compose. Grafana uses `http://prometheus:9090` as its data source.

## Live Grafana demo

![Verify Ops Grafana live monitoring dashboard showing App availability, Catalog call latency, Catalog error rate, API process CPU, resident memory, item request and HTTP response rates, Redis operation latency, cache hits, and item-read p95 latency](docs/verify-ops-grafana-live.png)

![Verify Ops Grafana dashboard showing HTTP 503 responses and catalog errors rising together during the controlled fault, then clearing while Prometheus availability remains at one](docs/verify-ops-grafana-live.jpg)

The screenshot shows our own catalog-failure experiment under Locust traffic. Item reads returned HTTP 503 while Prometheus continued to scrape the API. Catalog errors rose during that interval. After the fault was cleared, HTTP 200 responses returned and catalog errors fell. The dashboard also shows request throughput, item-read p95 latency, cache outcomes, catalog and Redis latency, process CPU and resident memory.

```powershell
docker compose --profile traffic up -d --build
python -B -m chaos.run_experiments catalog-failure
```

Open Grafana at <http://localhost:3000> and search for **Verify Ops Monitoring**. Set the time range to the last five minutes. Prometheus target status is at <http://localhost:9090/targets>, and alert rules are at <http://localhost:9090/alerts>. Open <http://localhost:8002/> for live findings and saved experiment results. Finish with `docker compose --profile traffic stop locust`.

## Verify Ops workflow and architecture

| Stage | Verify Ops implementation |
| --- | --- |
| Run and instrument a workload | FastAPI, Redis (`redis:7-alpine`), in-process simulated `catalog-service`, Compose, Prometheus metrics, structured JSON logs, in-memory OpenTelemetry spans (`InMemoryTopologyExporter`), Grafana, and Locust |
| Inject controlled faults | Seven scenarios covering Redis and catalog latency and failure, API outage, CPU spike and memory growth |
| Detect and rank | Live dependency counter polling, Prometheus alerts, and rolling MAD + CUSUM + dependency-aware ranking (`50%` prior + `35%` lag correlation + `15%` timing) |
| Investigate & build evidence graph | NetworkX Incident Evidence Graph + deterministic Active Investigation Engine (`0.60 × InfoGain − 0.25 × Cost − 0.15 × Risk`) executing read-only probes |
| Diagnose (AI reasoning) | LangGraph collects metrics, compressed log patterns, Git commits, and incident/deployment history; validates Groq, Gemini, Ollama, or Bedrock JSON responses and falls back to statistical output on error |
| Remediate (Human-gated) | Whitelisted CLI actions (`restart`, `flush-cache`) requiring expiring (`10 min`), single-use `.approval` tokens bound to report SHA-256 and container ID |
| Evaluate | Ablation benchmarks (`22/23 = 95.7%` statistical top-1 vs. `4/23 = 17.4%` earliest-alert; `1.26` avg probes/incident) and `0/5` vs. `2/5` false recovery declarations across 5 controlled recovery fixtures |
| Verify recovery | Write and read an item (`POST`/`GET /items`), compare payload equality, check Redis readiness (`/ready`), wait for a fresh Prometheus scrape, and evaluate SLA invariants (`5xx ≤ 0.05/s`, `P95 ≤ 250 ms`) |
| Deploy on AWS | EC2 deployment script, CloudWatch Logs agent config (`/verify-ops/application`), and Systems Manager restart adapter in `cloud/` |

Verify Ops uses an expiring, single-use CLI approval file bound to the incident, action and container, and currently supports local API restart, scoped cache flush, and EC2 Systems Manager restart. The Bedrock adapter in Verify Ops still needs a live invocation check. See [methodology and metrics](docs/methodology.md) for evaluation boundaries and reproduction commands.

## Build checklist

### Run a statistical fault experiment

From this folder, run `docker compose --profile traffic up -d --build` to start Verify Ops and Locust. Then run `python -B -m chaos.run_experiments catalog-failure`. The runner records a 40-second baseline, applies the fault for about 30 seconds, clears it, and writes an evaluation JSON file under `evaluation/`. The report records the injected fault, the earliest signal, and ranked candidates from Prometheus measurements.

The scenario names are `redis-latency`, `redis-outage`, `catalog-latency`, `catalog-failure`, `app-outage`, `cpu-spike`, and `memory-growth`. Run one at a time. Clear any manually enabled faults before starting. Stop the traffic generator with `docker compose --profile traffic stop locust`.

Use `python -B -m chaos.run_experiments all` to run the seven scenarios sequentially and report how many top-ranked causes match. The full suite takes about 11 minutes.

Prometheus evaluates the configured alert rules as metrics arrive. The experiment report evaluates the captured time series with rolling MAD, CUSUM for memory, and dependency-aware ranking. The live `/incidents` endpoint currently reports changes in dependency error counters.

### Diagnose and verify a saved experiment

Run `python -m pip install langgraph` on the machine that runs the operator commands. For Bedrock or Systems Manager, also install `boto3`. Run these commands from the project folder after completing a catalog-failure experiment. The first line selects the most recent catalog-failure report.

```powershell
.\.venv\Scripts\Activate.ps1
$report = Get-ChildItem evaluation/catalog-failure-*.json |
    Where-Object Name -NotLike '*.bedrock-request.json' |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First 1 -ExpandProperty FullName
python -B -m remediation.runbook $report --action restart
python -B -m evaluation.ablation
python -B -m evaluation.ablation_investigation
python -B -m evaluation.replay_recovery
python -m unittest discover -s tests -v
```

Open [saved evaluations](http://127.0.0.1:8002/evaluations) to see the expected, earliest, and top-ranked signals and any recorded actions. The live detector findings are available at [incidents](http://127.0.0.1:8002/incidents).

The runbook gathers ranked metrics, compressed log patterns, Git commits, and deployment/incident history. It defaults to statistical diagnosis. For Groq, set `VERIFY_OPS_LLM=groq` and `GROQ_API_KEY` (e.g., `GROQ_MODEL=openai/gpt-oss-20b`). For Gemini, set `VERIFY_OPS_LLM=gemini` and `GEMINI_API_KEY`. For Ollama, set `VERIFY_OPS_LLM=ollama` and `OLLAMA_MODEL`. For Bedrock, set `VERIFY_OPS_LLM=bedrock` and `BEDROCK_MODEL_ID`. Model failures or ungrounded citations fall back to the statistical result.

The runbook defaults to dry-run and prints an approval file. Pass `--reject` to record rejection or `--approve --plan PATH` to execute the same action against the same container within ten minutes. The file can be used once. Restart clears the API's in-memory backing store. Cache flush removes Redis keys with the `item:` prefix. The runbook writes diagnosis, action outcome, and the item write/read verification result to a sibling `-recovery.jsonl` file. Replay compares five cases against an error-rate-only baseline.

Open the [operator page](http://127.0.0.1:8002/) to review live findings and saved results. Local approval runs through the CLI. For deployment history, write JSONL records with `timestamp` (ISO 8601), `service`, and `revision` to `logs/deployments.jsonl`. Diagnosis also reads matching earlier runbook records and expands the metric evidence once if the model asks for more evidence.

### Exercise the AWS path

On a test EC2 instance managed by Systems Manager, place the project at `/opt/verify-ops` and start Compose with the traffic profile. Configure the CloudWatch agent with `cloud/cloudwatch-agent.json` and grant the instance role access to publish logs. Run `python -B -m cloud.preflight INSTANCE_ID --profile PROFILE --region REGION` to check authentication, managed instance status and access to the CloudWatch log stream. Use SSM tunnels to forward ports 8002 and 9090 to the operator machine for the API and Prometheus. Run the catalog experiment through those tunnels to save a report.

Run `python -B -m cloud.fetch_evidence REPORT INSTANCE_ID` after the logs arrive. Set `VERIFY_OPS_EVIDENCE_LOG` to the exported file and run the diagnosis with Bedrock. The operator credentials need CloudWatch Logs read access, access to the chosen Bedrock model, and scoped Systems Manager permissions on the test instance. Run `python -B -m cloud.restart INSTANCE_ID` to preview the target. With operator approval, pass `--approve` to request the restart, observe its command status, and run the recovery probes through the same tunnels.

- [x] **1. Local stack.** Verified health and Redis readiness during startup, outage, and restoration.
- [x] **2. Demo workload.** Verified item creation and reads, cache refill, Redis fallback, catalog failure, and conditional reads.
- [x] **3. Monitoring.** Verified Prometheus scraping and alert rules, Grafana provisioning, and structured application logs.
- [x] **4. Fault experiments and ranking.** Ran 23 archived experiments across 7 fault types (`22/23 = 95.7%` statistical top-1 accuracy vs. `4/23 = 17.4%` earliest-alert baseline).
- [x] **5. Diagnosis, active investigation, and remediation.** Verified Groq live diagnosis, statistical fallback, NetworkX Incident Evidence Graph, deterministic read-only probe planner (`1.26` avg probes/incident), `7/7` unit tests, local restart, and scoped cache flush. (Live Bedrock inference remains unverified without AWS Bedrock access.)
- [x] **6. Verified recovery and unified UI.** Verified `0/5` vs. `2/5` false recovery declarations on controlled fixtures, SLA invariants, the Light-Theme React Incident Command Centre (`http://127.0.0.1:8002/`), and AWS EC2/CloudWatch/SSM adapters in `cloud/`.

## What you set up manually

**Now:** Start Docker Desktop. Use PowerShell in this folder and open the API in your browser or use `curl.exe -i http://127.0.0.1:8002/ready` to see the HTTP status. Redis runs as a Compose service.

**During observability:** We will write the Prometheus target and Grafana data source in configuration. Compose starts the services. You open Prometheus to verify the target and Grafana to inspect the dashboard. Redis and Prometheus connections are established by the app and configuration.

**During AI and AWS integration:** Select a model and set up access in the AWS account, including the workload region, IAM permissions and Systems Manager access to the test instance. For Ollama, install it and pull the chosen model before using the local adapter. Keep credentials outside the project files.

For each implementation step, record the files changed, the expected output, the exact command or test, and the observed result before ticking the checklist.
