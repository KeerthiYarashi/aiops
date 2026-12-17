"""Typed, read-only Diagnostic Probe Registry for Active Incident Investigation."""

from concurrent.futures import ThreadPoolExecutor, TimeoutError as FuturesTimeoutError
from dataclasses import dataclass, field
from datetime import datetime, timezone
import json
import os
from pathlib import Path
from time import perf_counter
from typing import Any, Callable
from urllib.error import URLError
from urllib.request import Request, urlopen


@dataclass(frozen=True)
class DiagnosticProbe:
    probe_id: str
    description: str
    target_service: str
    input_requirements: tuple[str, ...]
    execute_fn: Callable[[dict[str, Any]], dict[str, Any]]
    expected_output_schema: tuple[str, ...] = ("status", "latency_ms", "supports", "contradicts", "evidence_summary")
    timeout_seconds: float = 4.0
    operational_risk: float = 0.0
    execution_cost: float = 0.15
    read_only: bool = True
    distinguishes: tuple[str, ...] = field(default_factory=tuple)


def _http_json(url: str, method: str = "GET", payload: dict | None = None, timeout: float = 3.0) -> tuple[int, Any, float]:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Content-Type": "application/json"} if payload is not None else {}
    req = Request(url, data=data, headers=headers, method=method)
    start = perf_counter()
    try:
        with urlopen(req, timeout=timeout) as resp:
            elapsed = round((perf_counter() - start) * 1000, 2)
            body = json.loads(resp.read().decode("utf-8"))
            return resp.status, body, elapsed
    except URLError as exc:
        elapsed = round((perf_counter() - start) * 1000, 2)
        code = getattr(exc, "code", 0) or 0
        return int(code), {"error": str(exc)}, elapsed


def _probe_api_health(ctx: dict[str, Any]) -> dict[str, Any]:
    base_url = ctx.get("api_base_url", "http://127.0.0.1:8002").rstrip("/")
    status, body, ms = _http_json(f"{base_url}/health", timeout=ctx.get("timeout", 3.0))
    if status == 200 and isinstance(body, dict) and body.get("status") == "ok":
        return {
            "status": "ok",
            "latency_ms": ms,
            "supports": [],
            "contradicts": ["availability"],
            "evidence_summary": f"GET /health returned 200 OK in {ms} ms; API process is alive.",
            "raw": body,
        }
    if status == 0:
        return {
            "status": "unavailable",
            "latency_ms": ms,
            "supports": ["availability"],
            "contradicts": [],
            "evidence_summary": f"GET /health unreachable ({body.get('error', 'connection failed')}).",
            "raw": body,
        }
    return {
        "status": "error",
        "latency_ms": ms,
        "supports": ["availability"],
        "contradicts": [],
        "evidence_summary": f"GET /health returned HTTP {status}.",
        "raw": body,
    }


def _probe_redis_readiness(ctx: dict[str, Any]) -> dict[str, Any]:
    base_url = ctx.get("api_base_url", "http://127.0.0.1:8002").rstrip("/")
    status, body, ms = _http_json(f"{base_url}/ready", timeout=ctx.get("timeout", 3.0))
    if status == 200:
        if ms > 100:
            return {
                "status": "degraded",
                "latency_ms": ms,
                "supports": ["redis_latency"],
                "contradicts": ["redis_errors", "availability"],
                "evidence_summary": f"GET /ready succeeded in {ms} ms (elevated Redis ping latency).",
                "raw": body,
            }
        return {
            "status": "ok",
            "latency_ms": ms,
            "supports": [],
            "contradicts": ["redis_errors", "redis_latency"],
            "evidence_summary": f"GET /ready returned 200 OK in {ms} ms; Redis PING is healthy.",
            "raw": body,
        }
    if status == 503:
        return {
            "status": "error",
            "latency_ms": ms,
            "supports": ["redis_errors"],
            "contradicts": ["catalog_errors", "cpu"],
            "evidence_summary": f"GET /ready returned HTTP 503 (Redis PING failed in {ms} ms).",
            "raw": body,
        }
    return {
        "status": "unavailable",
        "latency_ms": ms,
        "supports": [],
        "contradicts": [],
        "evidence_summary": f"GET /ready unreachable or unexpected HTTP {status}.",
        "raw": body,
    }


def _probe_prometheus_targets(ctx: dict[str, Any]) -> dict[str, Any]:
    prom_url = ctx.get("prometheus_url", os.getenv("PROMETHEUS_URL", "http://127.0.0.1:9090")).rstrip("/")
    status, body, ms = _http_json(f"{prom_url}/api/v1/targets", timeout=ctx.get("timeout", 4.0))
    if status != 200 or not isinstance(body, dict):
        return {
            "status": "unavailable",
            "latency_ms": ms,
            "supports": [],
            "contradicts": [],
            "evidence_summary": f"Prometheus targets endpoint unavailable (HTTP {status}).",
            "raw": body,
        }
    targets = body.get("data", {}).get("activeTargets", [])
    verify_ops = [t for t in targets if t.get("labels", {}).get("job") == "verify-ops"]
    if verify_ops and verify_ops[0].get("health") == "up":
        return {
            "status": "ok",
            "latency_ms": ms,
            "supports": [],
            "contradicts": ["availability"],
            "evidence_summary": f"Prometheus target verify-ops is UP (checked in {ms} ms).",
            "raw": {"health": "up"},
        }
    return {
        "status": "error",
        "latency_ms": ms,
        "supports": ["availability"],
        "contradicts": [],
        "evidence_summary": "Prometheus target verify-ops is DOWN or missing.",
        "raw": {"targets": len(verify_ops)},
    }


def _probe_otel_traces(ctx: dict[str, Any]) -> dict[str, Any]:
    start = perf_counter()
    traces = ctx.get("traces")
    if traces is None:
        try:
            from observability.telemetry import exporter
            traces = exporter.get_recent_traces(limit=60)
        except Exception:
            traces = []
    if not traces:
        base_url = ctx.get("api_base_url", "http://127.0.0.1:8002").rstrip("/")
        status, body, ms = _http_json(f"{base_url}/api/traces?limit=60", timeout=ctx.get("timeout", 3.0))
        if status == 200 and isinstance(body, dict):
            traces = body.get("traces", [])
    ms = round((perf_counter() - start) * 1000, 2)
    if not traces:
        return {
            "status": "unavailable",
            "latency_ms": ms,
            "supports": [],
            "contradicts": [],
            "evidence_summary": "No OpenTelemetry spans available for inspection.",
            "raw": {},
        }
    error_counts: dict[str, int] = {}
    for span in traces:
        if span.get("status") == "error":
            target = span.get("target") or span.get("source") or "api"
            error_counts[target] = error_counts.get(target, 0) + 1
    supports: list[str] = []
    contradicts: list[str] = []
    if error_counts.get("catalog-service", 0) > 0:
        supports.append("catalog_errors")
    else:
        contradicts.append("catalog_errors")
    if error_counts.get("redis", 0) > 0:
        supports.append("redis_errors")
    return {
        "status": "degraded" if error_counts else "ok",
        "latency_ms": ms,
        "supports": supports,
        "contradicts": contradicts,
        "evidence_summary": (
            f"OTel span inspection ({len(traces)} spans): errors={error_counts or 'none'}."
        ),
        "raw": {"span_count": len(traces), "error_counts": error_counts},
    }


def _probe_log_errors(ctx: dict[str, Any]) -> dict[str, Any]:
    start = perf_counter()
    report = ctx.get("report", {})
    log_path = Path(os.getenv("VERIFY_OPS_EVIDENCE_LOG", "logs/app.jsonl"))
    if not log_path.is_file():
        return {
            "status": "unavailable",
            "latency_ms": round((perf_counter() - start) * 1000, 2),
            "supports": [],
            "contradicts": [],
            "evidence_summary": f"Log file {log_path} not found.",
            "raw": {},
        }
    injected = report.get("injected_at")
    cleared = report.get("cleared_at")
    counts = {"catalog_call": 0, "redis_cache": 0, "http_5xx": 0}
    try:
        for line in log_path.read_text(encoding="utf-8").splitlines()[-500:]:
            try:
                entry = json.loads(line)
            except ValueError:
                continue
            if injected is not None and cleared is not None:
                try:
                    ts = datetime.fromisoformat(entry["timestamp"]).timestamp()
                except (KeyError, ValueError, TypeError):
                    continue
                if not (injected <= ts <= cleared):
                    continue
            if entry.get("event") == "catalog_call" and entry.get("outcome") == "error":
                counts["catalog_call"] += 1
            elif entry.get("event") == "redis_cache" and entry.get("outcome") == "error":
                counts["redis_cache"] += 1
            elif (entry.get("status") or 0) >= 500:
                counts["http_5xx"] += 1
    except OSError:
        pass
    ms = round((perf_counter() - start) * 1000, 2)
    supports: list[str] = []
    contradicts: list[str] = []
    if counts["catalog_call"] > 0:
        supports.append("catalog_errors")
    elif counts["redis_cache"] > 0:
        supports.append("redis_errors")
        contradicts.append("catalog_errors")
    elif sum(counts.values()) == 0:
        contradicts.extend(["catalog_errors", "redis_errors"])
    return {
        "status": "degraded" if sum(counts.values()) > 0 else "ok",
        "latency_ms": ms,
        "supports": supports,
        "contradicts": contradicts,
        "evidence_summary": f"Log error breakdown: {counts}.",
        "raw": counts,
    }


def _probe_item_roundtrip(ctx: dict[str, Any]) -> dict[str, Any]:
    base_url = ctx.get("api_base_url", "http://127.0.0.1:8002").rstrip("/")
    timeout = ctx.get("timeout", 4.0)
    w_status, w_body, w_ms = _http_json(f"{base_url}/items", method="POST", payload={"name": "diag-probe"}, timeout=timeout)
    if w_status != 201 or not isinstance(w_body, dict) or "id" not in w_body:
        return {
            "status": "unavailable" if w_status == 0 else "error",
            "latency_ms": w_ms,
            "supports": ["availability"] if w_status == 0 else ["http_errors"],
            "contradicts": [],
            "evidence_summary": f"Probe POST /items returned HTTP {w_status} in {w_ms} ms.",
            "raw": w_body,
        }
    r_status, r_body, r_ms = _http_json(f"{base_url}/items/{w_body['id']}", timeout=timeout)
    total_ms = round(w_ms + r_ms, 2)
    if r_status == 503:
        return {
            "status": "error",
            "latency_ms": total_ms,
            "supports": ["catalog_errors", "http_errors"],
            "contradicts": ["availability", "redis_errors"],
            "evidence_summary": f"GET /items/{w_body['id']} failed with HTTP 503 (Catalog unavailable) in {r_ms} ms.",
            "raw": r_body,
        }
    if r_status == 200 and total_ms > 250:
        return {
            "status": "degraded",
            "latency_ms": total_ms,
            "supports": ["catalog_latency", "redis_latency", "latency"],
            "contradicts": ["catalog_errors", "availability"],
            "evidence_summary": f"Item roundtrip succeeded with elevated latency ({total_ms} ms).",
            "raw": {"read_ms": r_ms},
        }
    return {
        "status": "ok",
        "latency_ms": total_ms,
        "supports": [],
        "contradicts": ["catalog_errors", "http_errors", "availability"],
        "evidence_summary": f"Item write/read roundtrip succeeded in {total_ms} ms.",
        "raw": {"read_ms": r_ms},
    }


PROBE_REGISTRY: dict[str, DiagnosticProbe] = {
    "probe_api_health": DiagnosticProbe(
        probe_id="probe_api_health",
        description="Check FastAPI process liveness via GET /health.",
        target_service="api",
        input_requirements=("api_base_url",),
        execute_fn=_probe_api_health,
        timeout_seconds=3.0,
        operational_risk=0.0,
        execution_cost=0.10,
        read_only=True,
        distinguishes=("availability", "http_errors", "cpu", "memory"),
    ),
    "probe_redis_readiness": DiagnosticProbe(
        probe_id="probe_redis_readiness",
        description="Check Redis PING connectivity and latency via GET /ready.",
        target_service="redis",
        input_requirements=("api_base_url",),
        execute_fn=_probe_redis_readiness,
        timeout_seconds=3.0,
        operational_risk=0.0,
        execution_cost=0.15,
        read_only=True,
        distinguishes=("redis_errors", "redis_latency", "catalog_errors", "cpu"),
    ),
    "probe_prometheus_targets": DiagnosticProbe(
        probe_id="probe_prometheus_targets",
        description="Check Prometheus scrape target health for job=verify-ops.",
        target_service="prometheus",
        input_requirements=("prometheus_url",),
        execute_fn=_probe_prometheus_targets,
        timeout_seconds=4.0,
        operational_risk=0.0,
        execution_cost=0.20,
        read_only=True,
        distinguishes=("availability", "http_errors"),
    ),
    "probe_otel_traces": DiagnosticProbe(
        probe_id="probe_otel_traces",
        description="Inspect recent OpenTelemetry spans for error spans on catalog-service or redis.",
        target_service="api",
        input_requirements=(),
        execute_fn=_probe_otel_traces,
        timeout_seconds=3.0,
        operational_risk=0.0,
        execution_cost=0.15,
        read_only=True,
        distinguishes=("catalog_errors", "redis_errors", "catalog_latency", "redis_latency"),
    ),
    "probe_log_errors": DiagnosticProbe(
        probe_id="probe_log_errors",
        description="Inspect structured application logs in logs/app.jsonl for dependency errors.",
        target_service="api",
        input_requirements=("report",),
        execute_fn=_probe_log_errors,
        timeout_seconds=3.0,
        operational_risk=0.0,
        execution_cost=0.15,
        read_only=True,
        distinguishes=("catalog_errors", "redis_errors", "http_errors"),
    ),
    "probe_item_roundtrip": DiagnosticProbe(
        probe_id="probe_item_roundtrip",
        description="Non-destructive canary POST /items + GET /items/{id} check covering API, Redis, and Catalog.",
        target_service="catalog-service",
        input_requirements=("api_base_url",),
        execute_fn=_probe_item_roundtrip,
        timeout_seconds=5.0,
        operational_risk=0.05,
        execution_cost=0.35,
        read_only=False,
        distinguishes=("catalog_errors", "catalog_latency", "http_errors", "latency", "availability"),
    ),
}


def execute_registered_probe(
    probe_id: str,
    context: dict[str, Any],
    registry: dict[str, DiagnosticProbe] | None = None,
) -> dict[str, Any]:
    """Execute one registered probe safely with strict timeout enforcement."""
    reg = registry or PROBE_REGISTRY
    if probe_id not in reg:
        raise ValueError(f"Unregistered probe: {probe_id}")
    probe = reg[probe_id]
    started = perf_counter()
    exec_ctx = {**context, "timeout": probe.timeout_seconds}
    with ThreadPoolExecutor(max_workers=1) as pool:
        future = pool.submit(probe.execute_fn, exec_ctx)
        try:
            result = future.result(timeout=probe.timeout_seconds)
        except FuturesTimeoutError:
            result = {
                "status": "unavailable",
                "latency_ms": round((perf_counter() - started) * 1000, 2),
                "supports": [],
                "contradicts": [],
                "evidence_summary": f"Probe {probe_id} timed out after {probe.timeout_seconds}s.",
                "raw": {"timeout": True},
            }
        except Exception as error:
            result = {
                "status": "unavailable",
                "latency_ms": round((perf_counter() - started) * 1000, 2),
                "supports": [],
                "contradicts": [],
                "evidence_summary": f"Probe {probe_id} failed safely: {type(error).__name__}.",
                "raw": {"error": str(error)},
            }
    return {
        "probe_id": probe_id,
        "target_service": probe.target_service,
        "read_only": probe.read_only,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        **result,
    }
