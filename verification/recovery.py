"""Check recovery with an item write and read, plus Prometheus availability."""

from time import monotonic, sleep, time

from analysis.incident_detector import query
from chaos.run_catalog_demo import api


def recovery_verdict(write_status: int, read_status: int, matches: bool,
                     readiness_status: int, metrics_available: bool) -> str:
    if write_status != 201 or read_status != 200 or not matches or readiness_status != 200:
        return "still degraded"
    return "recovered" if metrics_available else "insufficient evidence"


def evaluate_sla_invariants() -> dict:
    """Check post-remediation HTTP error rate and P95 latency against SLA thresholds."""
    invariants: dict[str, dict] = {}
    passed = 0
    total = 2
    try:
        err_vals = query('sum(rate(http_request_total{job="verify-ops",http_status=~"5.."}[30s])) or vector(0)')
        err_rate = round(err_vals[0], 4) if err_vals else 0.0
        err_ok = err_rate <= 0.05
        invariants["http_5xx_rate"] = {"value": err_rate, "threshold": "<= 0.05/s", "passed": err_ok}
        if err_ok:
            passed += 1
    except (OSError, ValueError, RuntimeError):
        invariants["http_5xx_rate"] = {"value": None, "threshold": "<= 0.05/s", "passed": False}

    try:
        p95_vals = query(
            'histogram_quantile(0.95, sum(rate(http_request_duration_seconds_bucket{job="verify-ops",endpoint="/items/{item_id}"}[30s])) by (le))'
        )
        p95_ms = round(p95_vals[0] * 1000, 2) if p95_vals else 0.0
        p95_ok = p95_ms <= 250.0
        invariants["p95_latency_ms"] = {"value": p95_ms, "threshold": "<= 250ms", "passed": p95_ok}
        if p95_ok:
            passed += 1
    except (OSError, ValueError, RuntimeError):
        invariants["p95_latency_ms"] = {"value": None, "threshold": "<= 250ms", "passed": False}

    return {"sla_score": round((passed / total) * 100), "invariants": invariants}


def verify_recovery() -> dict:
    try:
        write_status, item = api("/items", "POST", {"name": "Verify Ops recovery probe"})
        if write_status != 201:
            return {
                "verdict": "still degraded",
                "write_status": write_status,
                "sla_score": 0,
                "escalate_to": "restart",
            }
        read_status, returned = api(f"/items/{item['id']}")
        readiness_status, _ = api("/ready")
    except (OSError, ValueError, KeyError) as error:
        return {"verdict": "insufficient evidence", "probe_error": type(error).__name__, "sla_score": 0}
    statuses = {"write_status": write_status, "read_status": read_status, "readiness_status": readiness_status}
    verdict = recovery_verdict(write_status, read_status, item == returned, readiness_status, False)
    if verdict == "still degraded":
        escalate = "flush-cache" if readiness_status != 200 else "rollback / manual inspection"
        return {"verdict": verdict, **statuses, "sla_score": 25, "escalate_to": escalate}
    probe_completed = time()
    deadline = monotonic() + 15
    metrics_error = "No fresh scrape after the item probe"
    while monotonic() < deadline:
        try:
            stamps = query('timestamp(up{job="verify-ops"} == 1)')
            if len(stamps) == 1 and stamps[0] >= probe_completed:
                sla = evaluate_sla_invariants()
                return {"verdict": "recovered", **statuses, **sla}
        except (OSError, ValueError, RuntimeError) as error:
            metrics_error = type(error).__name__
        sleep(1)
    return {"verdict": verdict, **statuses, "metrics_error": metrics_error, "sla_score": 50}
