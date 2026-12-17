"""OpenTelemetry tracing and dynamic service dependency discovery for Verify Ops."""

from collections import defaultdict, deque
from threading import Lock
from time import time

from opentelemetry import trace
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import ReadableSpan, TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor, SpanExporter, SpanExportResult


class InMemoryTopologyExporter(SpanExporter):
    """Collect OpenTelemetry spans to dynamically discover service edges and recent traces."""

    def __init__(self, max_spans: int = 300) -> None:
        self._lock = Lock()
        self._spans: deque[dict] = deque(maxlen=max_spans)
        self._edges: dict[tuple[str, str], dict] = defaultdict(
            lambda: {"calls": 0, "errors": 0, "total_ms": 0.0, "last_seen": 0.0, "label": "calls"}
        )
        self._services: set[str] = {"api"}

    def export(self, spans: list[ReadableSpan]) -> SpanExportResult:
        with self._lock:
            for span in spans:
                attrs = dict(span.attributes or {})
                source = str(attrs.get("source.service", "api"))
                target = str(attrs.get("peer.service", ""))
                duration_ms = round((span.end_time - span.start_time) / 1_000_000, 2) if span.end_time and span.start_time else 0.0
                is_error = span.status.status_code.name == "ERROR" or bool(attrs.get("error", False))
                self._services.add(source)
                if target:
                    self._services.add(target)
                    edge = self._edges[(source, target)]
                    edge["calls"] += 1
                    if is_error:
                        edge["errors"] += 1
                    edge["total_ms"] += duration_ms
                    edge["last_seen"] = time()
                    if attrs.get("edge.label"):
                        edge["label"] = str(attrs["edge.label"])

                self._spans.appendleft({
                    "trace_id": format(span.context.trace_id, "032x"),
                    "span_id": format(span.context.span_id, "016x"),
                    "parent_span_id": format(span.parent.span_id, "016x") if span.parent else None,
                    "name": span.name,
                    "source": source,
                    "target": target or None,
                    "duration_ms": duration_ms,
                    "status": "error" if is_error else "ok",
                    "timestamp": round(span.end_time / 1_000_000_000, 3) if span.end_time else time(),
                    "attributes": {k: str(v) for k, v in attrs.items()},
                })
        return SpanExportResult.SUCCESS

    def shutdown(self) -> None:
        return None

    def get_recent_traces(self, limit: int = 40) -> list[dict]:
        with self._lock:
            return list(self._spans)[:limit]

    def get_topology(self) -> dict:
        with self._lock:
            edges = []
            for (source, target), stats in self._edges.items():
                avg_ms = round(stats["total_ms"] / stats["calls"], 2) if stats["calls"] else 0.0
                edges.append({
                    "id": f"{source}->{target}",
                    "source": source,
                    "target": target,
                    "label": stats["label"],
                    "calls": stats["calls"],
                    "errors": stats["errors"],
                    "avg_ms": avg_ms,
                })
            return {"services": sorted(self._services), "edges": edges}

    def get_metric_dependencies(self) -> dict[str, set[str]]:
        """Map discovered OpenTelemetry service edges into metric-level causal priors."""
        service_to_metrics = {
            "catalog-service": ("catalog_errors", "catalog_latency"),
            "redis": ("redis_errors", "redis_latency"),
            "api": ("http_errors", "latency", "traffic"),
        }
        discovered: dict[str, set[str]] = {}
        with self._lock:
            for (source, target) in self._edges:
                target_metrics = service_to_metrics.get(target, ())
                source_metrics = service_to_metrics.get(source, ())
                for tm in target_metrics:
                    discovered.setdefault(tm, set()).update(source_metrics)
        return discovered


exporter = InMemoryTopologyExporter()
_provider = TracerProvider(resource=Resource.create({"service.name": "verify-ops-api"}))
_provider.add_span_processor(SimpleSpanProcessor(exporter))
trace.set_tracer_provider(_provider)
tracer = trace.get_tracer("verify-ops")
