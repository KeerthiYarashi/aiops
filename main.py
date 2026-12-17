import asyncio
import json
import logging
import os
import re
from collections import deque
from contextlib import asynccontextmanager, suppress
from datetime import datetime, timezone
from hashlib import sha256
from pathlib import Path
from random import random
from threading import Event, Lock, Thread
from time import monotonic, perf_counter, sleep
from uuid import uuid4

from urllib.parse import urlencode
from urllib.request import urlopen

from fastapi import FastAPI, Header, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from opentelemetry.trace import Status, StatusCode
from prometheus_client import Counter, Histogram, make_asgi_app
from pydantic import BaseModel, Field, field_validator
from redis import Redis
from redis.exceptions import RedisError

from agent.diagnose import graph as diagnosis_graph
from agent.investigation import run_active_investigation
from analysis.incident_detector import LiveDetector
from analysis.statistical_detection import rank_signals
from evaluation.ablation import compute_ablation
from observability.telemetry import exporter as otel_exporter, tracer

detector = LiveDetector()


@asynccontextmanager
async def lifespan(app: FastAPI):
    task = asyncio.create_task(detector.run())
    try:
        yield
    finally:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task


app = FastAPI(title="Verify Ops Demo Service", lifespan=lifespan)

FRONTEND_DIST = Path(__file__).parent / "frontend" / "dist"
if (FRONTEND_DIST / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets"), name="assets")


@app.get("/", include_in_schema=False)
def operator_dashboard():
    dist_index = FRONTEND_DIST / "index.html"
    if dist_index.is_file():
        return FileResponse(dist_index)
    return FileResponse(Path(__file__).parent / "dashboard" / "index.html")


@app.get("/incidents")
async def list_incidents():
    return {"detector_status": detector.status, "incidents": list(detector.incidents)}


@app.get("/evaluations")
def list_evaluations():
    directory = Path(os.getenv("VERIFY_OPS_EVALUATION_DIR", "evaluation"))
    results = []
    for path in sorted(directory.glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True):
        try:
            report = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if "expected_metric" not in report:
            continue
        candidates = report["candidates"]
        actions_path = path.with_name(f"{path.stem}-recovery.jsonl")
        actions = []
        try:
            lines = actions_path.read_text(encoding="utf-8").splitlines()
        except OSError:
            lines = []
        for line in lines:
            try:
                actions.append(json.loads(line))
            except ValueError:
                continue
        results.append({
            "report": path.name, "fault": report["fault"],
            "expected": report["expected_metric"], "earliest": report["earliest_signal"],
            "top_ranked": candidates[0]["metric"] if candidates else None,
            "actions": actions,
        })
    return {"evaluations": results}


logger = logging.getLogger("verify_ops")
logger.setLevel(logging.INFO)
log_file = os.getenv("LOG_FILE")
if log_file:
    log_path = Path(log_file)
    log_path.parent.mkdir(parents=True, exist_ok=True)
    logger.addHandler(logging.FileHandler(log_path, encoding="utf-8"))
    logger.propagate = False
request_count = Counter("http_request_total", "HTTP responses", ["method", "endpoint", "http_status"])
request_latency = Histogram("http_request_duration_seconds", "HTTP latency", ["method", "endpoint"])
redis_latency = Histogram("redis_request_duration_seconds", "Redis latency", ["operation"])
cache_count = Counter("cache_request_total", "Redis cache outcomes", ["outcome"])
catalog_latency = Histogram("downstream_call_duration_seconds", "Downstream latency", ["dependency"])
catalog_count = Counter("downstream_calls_total", "Downstream call outcomes", ["dependency", "outcome"])
redis_client = Redis.from_url(
    os.getenv("REDIS_URL", "redis://localhost:6379/0"),
    socket_connect_timeout=1,
    socket_timeout=1,
)


app.mount("/metrics", make_asgi_app())


def log_event(event: str, **details) -> None:
    logger.info(json.dumps({
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "event": event,
        **details,
    }))


@app.middleware("http")
async def observe_request(request: Request, call_next):
    if request.url.path.rstrip("/") == "/metrics":
        return await call_next(request)
    start = perf_counter()
    status = 500
    is_item_traffic = request.url.path.startswith("/items")
    span_cm = (
        tracer.start_as_current_span(
            f"{request.method} {request.url.path}",
            attributes={
                "source.service": "locust",
                "peer.service": "api",
                "edge.label": "HTTP /items",
            },
        )
        if is_item_traffic
        else suppress()
    )
    with span_cm as span:
        try:
            response = await call_next(request)
            status = response.status_code
            if span is not None and status >= 500:
                span.set_status(Status(StatusCode.ERROR))
                span.set_attribute("error", True)
            return response
        finally:
            endpoint = getattr(request.scope.get("route"), "path", "unmatched")
            seconds = perf_counter() - start
            request_count.labels(request.method, endpoint, str(status)).inc()
            request_latency.labels(request.method, endpoint).observe(seconds)
            log_event("http_request", method=request.method, endpoint=endpoint,
                      status=status, duration_ms=round(seconds * 1000, 2))


class ItemCreate(BaseModel):
    name: str

    @field_validator("name")
    @classmethod
    def validate_name(cls, name: str) -> str:
        name = name.strip()
        if not name:
            raise ValueError("Item name must not be blank")
        return name


class Item(ItemCreate):
    id: str


items: dict[str, Item] = {}


class CatalogFault(BaseModel):
    delay_ms: int = Field(default=0, ge=0, le=5000)
    failure_rate: float = Field(default=0, ge=0, le=1)


catalog_fault = CatalogFault()
redis_delay_ms = 0
memory_blocks: deque[bytearray] = deque()
memory_lock = Lock()
cpu_stop = Event()
cpu_lock = Lock()
cpu_worker: Thread | None = None


class RedisDelay(BaseModel):
    delay_ms: int = Field(default=0, ge=0, le=5000)


class MemoryGrowth(BaseModel):
    megabytes: int = Field(ge=0, le=64)


class CpuLoad(BaseModel):
    seconds: int = Field(default=0, ge=0, le=120)


@app.put("/chaos/redis-delay")
def configure_redis_delay(settings: RedisDelay) -> RedisDelay:
    global redis_delay_ms
    redis_delay_ms = settings.delay_ms
    return settings


@app.put("/chaos/memory")
def configure_memory(settings: MemoryGrowth) -> dict:
    with memory_lock:
        while len(memory_blocks) > settings.megabytes:
            memory_blocks.pop()
        while len(memory_blocks) < settings.megabytes:
            memory_blocks.append(bytearray(b"x" * (1024 * 1024)))
    return {"megabytes": settings.megabytes}


def burn_cpu(seconds: int) -> None:
    deadline = monotonic() + seconds
    while monotonic() < deadline and not cpu_stop.is_set():
        pass


@app.put("/chaos/cpu")
def configure_cpu(settings: CpuLoad) -> CpuLoad:
    global cpu_worker
    with cpu_lock:
        cpu_stop.set()
        if cpu_worker is not None:
            cpu_worker.join()
        if settings.seconds:
            cpu_stop.clear()
            cpu_worker = Thread(target=burn_cpu, args=(settings.seconds,), daemon=True)
            cpu_worker.start()
    return settings


@app.put("/chaos/catalog")
def configure_catalog_fault(settings: CatalogFault) -> CatalogFault:
    global catalog_fault
    catalog_fault = settings
    return settings


def check_catalog() -> None:
    settings = catalog_fault
    with tracer.start_as_current_span(
        "catalog.check",
        attributes={"source.service": "api", "peer.service": "catalog-service", "edge.label": "check_catalog()"},
    ) as span:
        with catalog_latency.labels("catalog-service").time():
            if settings.failure_rate > 0 and random() < settings.failure_rate:
                catalog_count.labels("catalog-service", "error").inc()
                log_event("catalog_call", outcome="error")
                span.set_status(Status(StatusCode.ERROR))
                span.set_attribute("error", True)
                raise HTTPException(status_code=503, detail="Catalog service unavailable")
            sleep((5 + settings.delay_ms) / 1000)
        catalog_count.labels("catalog-service", "success").inc()
        log_event("catalog_call", outcome="success")


def cache_item(item: Item) -> None:
    with tracer.start_as_current_span(
        "redis.set",
        attributes={"source.service": "api", "peer.service": "redis", "edge.label": "GET / SET item:*"},
    ) as span:
        try:
            with redis_latency.labels("set").time():
                sleep(redis_delay_ms / 1000)
                redis_client.set(f"item:{item.id}", item.model_dump_json())
        except RedisError:
            span.set_status(Status(StatusCode.ERROR))
            span.set_attribute("error", True)
            cache_count.labels("error").inc()
            log_event("redis_cache", operation="set", outcome="error", item_id=item.id)


@app.post("/items", status_code=201)
def create_item(request: ItemCreate) -> Item:
    item = Item(id=uuid4().hex, name=request.name)
    items[item.id] = item
    cache_item(item)
    return item


@app.get(
    "/items/{item_id}",
    response_model=Item,
    responses={
        304: {"description": "Not Modified"},
        404: {"description": "Item not found"},
        503: {"description": "Catalog service unavailable"},
    },
)
def get_item(
    item_id: str,
    response: Response,
    if_none_match: str | None = Header(default=None),
) -> Item | Response:
    with tracer.start_as_current_span(
        "redis.get",
        attributes={"source.service": "api", "peer.service": "redis", "edge.label": "GET / SET item:*"},
    ) as span:
        try:
            with redis_latency.labels("get").time():
                sleep(redis_delay_ms / 1000)
                stored_item = redis_client.get(f"item:{item_id}")
        except RedisError:
            span.set_status(Status(StatusCode.ERROR))
            span.set_attribute("error", True)
            cache_count.labels("error").inc()
            log_event("redis_cache", operation="get", outcome="error", item_id=item_id)
            stored_item = None
        else:
            outcome = "miss" if stored_item is None else "hit"
            cache_count.labels(outcome).inc()
            log_event("redis_cache", operation="get", outcome=outcome, item_id=item_id)
    if stored_item is None:
        item = items.get(item_id)
        if item is None:
            raise HTTPException(status_code=404, detail="Item not found")
        cache_item(item)
    else:
        item = Item.model_validate_json(stored_item)
    check_catalog()
    version = f'"{sha256(item.model_dump_json().encode()).hexdigest()}"'
    etag = f"W/{version}"
    if if_none_match is not None:
        cached_versions = re.findall(r'"[^"]*"', if_none_match)
        if if_none_match.strip() == "*" or version in cached_versions:
            return Response(status_code=304, headers={"ETag": etag})
    response.headers["ETag"] = etag
    return item


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/ready")
def readiness() -> dict[str, str]:
    try:
        redis_client.ping()
    except RedisError as error:
        raise HTTPException(status_code=503, detail="Redis unavailable") from error
    return {"status": "ready"}


def _prometheus_proxy(path: str, params: dict | None = None) -> dict:
    base_url = os.getenv("PROMETHEUS_URL", "http://127.0.0.1:9090").rstrip("/")
    query_string = f"?{urlencode(params)}" if params else ""
    try:
        with urlopen(f"{base_url}/api/v1/{path}{query_string}", timeout=5) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except (OSError, ValueError) as error:
        return {"status": "unavailable", "error": str(error), "data": {}}


def _read_jsonl_tail(path: Path, limit: int = 100) -> list[dict]:
    if not path.is_file():
        return []
    entries: deque[dict] = deque(maxlen=limit)
    try:
        with path.open(encoding="utf-8") as handle:
            for line in handle:
                line = line.strip()
                if not line:
                    continue
                try:
                    item = json.loads(line)
                    if isinstance(item, dict):
                        entries.append(item)
                except ValueError:
                    continue
    except OSError:
        return []
    return list(entries)


@app.get("/api/overview")
def api_overview() -> dict:
    redis_ok = True
    try:
        redis_client.ping()
    except RedisError:
        redis_ok = False

    catalog_degraded = catalog_fault.failure_rate > 0 or catalog_fault.delay_ms > 0
    redis_degraded = redis_delay_ms > 0
    services = [
        {"id": "api", "name": "FastAPI Service", "status": "healthy"},
        {
            "id": "redis",
            "name": "Redis Cache",
            "status": "down" if not redis_ok else ("degraded" if redis_degraded else "healthy"),
        },
        {
            "id": "catalog-service",
            "name": "Catalog Dependency",
            "status": "down" if catalog_fault.failure_rate >= 0.5 else ("degraded" if catalog_degraded else "healthy"),
        },
    ]
    healthy = sum(1 for svc in services if svc["status"] == "healthy")
    degraded = sum(1 for svc in services if svc["status"] == "degraded")
    down = sum(1 for svc in services if svc["status"] == "down")

    eval_dir = Path(os.getenv("VERIFY_OPS_EVALUATION_DIR", "evaluation"))
    eval_count = len([p for p in eval_dir.glob("*.json") if not p.name.endswith(".bedrock-request.json")]) if eval_dir.is_dir() else 0

    return {
        "backend_status": "online",
        "redis_ready": redis_ok,
        "detector_status": detector.status,
        "active_incidents": len(detector.incidents),
        "evaluation_count": eval_count,
        "services": services,
        "summary": {
            "total": len(services),
            "healthy": healthy,
            "degraded": degraded,
            "down": down,
            "availability": round((healthy / len(services)) * 100, 1),
        },
    }


@app.get("/api/prometheus/query")
def api_prometheus_query(query: str = Query(...)) -> dict:
    return _prometheus_proxy("query", {"query": query})


@app.get("/api/prometheus/query_range")
def api_prometheus_query_range(
    query: str = Query(...),
    start: str = Query(...),
    end: str = Query(...),
    step: str = Query("15s"),
) -> dict:
    return _prometheus_proxy("query_range", {"query": query, "start": start, "end": end, "step": step})


@app.get("/api/prometheus/alerts")
def api_prometheus_alerts() -> dict:
    return _prometheus_proxy("alerts")


@app.get("/api/prometheus/targets")
def api_prometheus_targets() -> dict:
    return _prometheus_proxy("targets")


@app.get("/api/evaluations/{report_name}")
def api_evaluation_detail(report_name: str) -> dict:
    directory = Path(os.getenv("VERIFY_OPS_EVALUATION_DIR", "evaluation")).resolve()
    target = (directory / report_name).resolve()
    if target.parent != directory or not target.is_file():
        raise HTTPException(status_code=404, detail="Evaluation report not found")
    try:
        report = json.loads(target.read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        raise HTTPException(status_code=400, detail="Invalid report JSON") from error

    actions_path = target.with_name(f"{target.stem}-recovery.jsonl")
    actions = _read_jsonl_tail(actions_path, limit=50)
    approvals = []
    for approval_file in sorted(directory.glob(f"{target.stem}-*.approval")):
        try:
            approvals.append({
                "file": approval_file.name,
                "used": approval_file.with_suffix(".used").exists(),
                **json.loads(approval_file.read_text(encoding="utf-8")),
            })
        except (OSError, ValueError):
            continue
    return {
        "report": target.name,
        **report,
        "actions": actions,
        "approvals": approvals,
    }


@app.get("/api/logs")
def api_logs(limit: int = Query(100, ge=1, le=500)) -> dict:
    path = Path(os.getenv("LOG_FILE") or "logs/app.jsonl")
    return {"logs": list(reversed(_read_jsonl_tail(path, limit=limit)))}


@app.get("/api/deployments")
def api_deployments() -> dict:
    path = Path(os.getenv("VERIFY_OPS_DEPLOYMENT_LOG", "logs/deployments.jsonl"))
    return {"deployments": list(reversed(_read_jsonl_tail(path, limit=50)))}


@app.get("/api/replay")
def api_replay() -> dict:
    cases = [
        {"name": "working application", "write_status": 201, "read_status": 200, "matches": True, "readiness_status": 200, "metrics_available": True, "http_error_rate": 0.0},
        {"name": "catalog failure", "write_status": 201, "read_status": 503, "matches": False, "readiness_status": 200, "metrics_available": True, "http_error_rate": 0.5},
        {"name": "Redis fallback", "write_status": 201, "read_status": 200, "matches": True, "readiness_status": 503, "metrics_available": True, "http_error_rate": 0.0},
        {"name": "missing metrics", "write_status": 201, "read_status": 200, "matches": True, "readiness_status": 200, "metrics_available": False, "http_error_rate": 0.0},
        {"name": "wrong item returned", "write_status": 201, "read_status": 200, "matches": False, "readiness_status": 200, "metrics_available": True, "http_error_rate": 0.0},
    ]
    results = []
    for case in cases:
        if case["http_error_rate"] > 0:
            baseline = "still degraded"
        elif case["metrics_available"]:
            baseline = "recovered"
        else:
            baseline = "insufficient evidence"

        if case["write_status"] != 201 or case["read_status"] != 200 or not case["matches"] or case["readiness_status"] != 200:
            verified = "still degraded"
        elif case["metrics_available"]:
            verified = "recovered"
        else:
            verified = "insufficient evidence"

        results.append({
            "name": case["name"],
            "error_rate_baseline": baseline,
            "verified_verdict": verified,
            "false_positive": baseline == "recovered" and verified != "recovered",
        })
    return {
        "cases": results,
        "baseline_false_recoveries": sum(1 for row in results if row["false_positive"]),
        "verified_false_recoveries": 0,
    }


@app.get("/api/events")
async def api_events():
    async def event_stream():
        while True:
            payload = {
                "timestamp": datetime.now(timezone.utc).isoformat(),
                "detector_status": detector.status,
                "incidents": list(detector.incidents)[:10],
            }
            yield f"data: {json.dumps(payload)}\n\n"
            await asyncio.sleep(5)

    return StreamingResponse(event_stream(), media_type="text/event-stream")


@app.get("/api/topology")
def api_topology() -> dict:
    discovered = otel_exporter.get_topology()
    return {
        "discovery_mode": "opentelemetry" if discovered["edges"] else "configured",
        "services": discovered["services"],
        "edges": discovered["edges"],
    }


@app.get("/api/traces")
def api_traces(limit: int = Query(40, ge=1, le=200)) -> dict:
    return {"traces": otel_exporter.get_recent_traces(limit=limit)}


@app.post("/api/diagnose/{report_name}")
def api_diagnose_report(report_name: str) -> dict:
    directory = Path(os.getenv("VERIFY_OPS_EVALUATION_DIR", "evaluation")).resolve()
    target = (directory / report_name).resolve()
    if target.parent != directory or not target.is_file():
        raise HTTPException(status_code=404, detail="Evaluation report not found")
    try:
        report = json.loads(target.read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        raise HTTPException(status_code=400, detail="Invalid report JSON") from error

    otel_deps = otel_exporter.get_metric_dependencies()
    if otel_deps and "samples" in report:
        series = {
            name: [float(value) if value is not None else float("nan") for value in values]
            for name, values in report["samples"].items()
        }
        reranked = rank_signals(series, custom_dependencies=otel_deps)
        if reranked.get("candidates"):
            report = {**report, **reranked}

    state = diagnosis_graph.invoke({"report": report})
    return {
        "report": target.name,
        "expanded": bool(state.get("expanded", False)),
        "otel_dependencies_used": bool(otel_deps),
        "diagnosis": state["result"],
        "evidence": state.get("evidence", {}),
    }


@app.get("/api/ablation")
def api_ablation() -> dict:
    return compute_ablation()


@app.post("/api/investigate/{report_name}")
def api_investigate_report(
    report_name: str,
    max_probes: int = Query(3, ge=1, le=5),
) -> dict:
    directory = Path(os.getenv("VERIFY_OPS_EVALUATION_DIR", "evaluation")).resolve()
    target = (directory / report_name).resolve()
    if target.parent != directory or not target.is_file():
        raise HTTPException(status_code=404, detail="Evaluation report not found")
    try:
        report = json.loads(target.read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        raise HTTPException(status_code=400, detail="Invalid report JSON") from error

    result = run_active_investigation(
        report=report,
        topology=otel_exporter.get_topology(),
        traces=otel_exporter.get_recent_traces(limit=30),
        max_probes=max_probes,
        allow_non_readonly=False,
        api_base_url="http://127.0.0.1:8000",
        prometheus_url=os.getenv("PROMETHEUS_URL", "http://127.0.0.1:9090"),
    )
    return {"report": target.name, **result}
