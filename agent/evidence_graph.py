"""Dynamic directed, typed Incident Evidence Graph backed by NetworkX."""

from copy import deepcopy
from datetime import datetime, timezone
import networkx as nx

from analysis.statistical_detection import DEPENDENCIES


NODE_TYPES = {
    "service",
    "metric",
    "anomaly",
    "trace_span",
    "deployment_event",
    "hypothesis",
    "diagnostic_probe",
    "probe_result",
}

RELATIONSHIP_TYPES = {
    "DEPENDS_ON",
    "OBSERVED_IN",
    "CAUSED_BY",
    "ASSOCIATED_WITH",
    "MODIFIED_BY",
    "SUPPORTS",
    "CONTRADICTS",
    "TESTED_BY",
    "PRODUCED",
}

SERVICE_TO_METRICS = {
    "api": ("http_errors", "latency", "traffic", "cpu", "memory", "availability"),
    "redis": ("redis_errors", "redis_latency"),
    "catalog-service": ("catalog_errors", "catalog_latency"),
}

METRIC_TO_SERVICE = {
    metric: service
    for service, metrics in SERVICE_TO_METRICS.items()
    for metric in metrics
}


class IncidentEvidenceGraph:
    """Directed, typed NetworkX graph tracking telemetry, hypotheses, probes, and provenance."""

    def __init__(self) -> None:
        self.graph = nx.DiGraph()

    def add_node(self, node_id: str, node_type: str, label: str, **attrs) -> None:
        if node_type not in NODE_TYPES:
            raise ValueError(f"Unsupported node_type: {node_type}")
        self.graph.add_node(
            node_id,
            id=node_id,
            node_type=node_type,
            label=label,
            timestamp=attrs.pop("timestamp", datetime.now(timezone.utc).isoformat()),
            provenance=attrs.pop("provenance", "verify-ops"),
            **attrs,
        )

    def add_edge(self, source: str, target: str, relation: str, **attrs) -> None:
        if relation not in RELATIONSHIP_TYPES:
            raise ValueError(f"Unsupported relationship_type: {relation}")
        self.graph.add_edge(source, target, relation=relation, **attrs)

    def update_node(self, node_id: str, **attrs) -> None:
        if node_id in self.graph:
            self.graph.nodes[node_id].update(attrs)

    def seed_from_context(
        self,
        report: dict,
        evidence: dict,
        topology: dict | None = None,
        traces: list[dict] | None = None,
    ) -> None:
        """Populate initial services, metrics, anomalies, traces, deployments, and hypotheses."""
        # 1. Seed services & DEPENDS_ON edges from OTel topology (or configured fallback)
        base_services = ["locust", "api", "redis", "catalog-service"]
        discovered_services = (topology or {}).get("services") or []
        for svc in sorted(set(base_services) | set(discovered_services)):
            self.add_node(f"svc:{svc}", "service", svc, status="healthy", provenance="topology")

        edges = (topology or {}).get("edges") or [
            {"source": "locust", "target": "api", "label": "HTTP /items", "errors": 0},
            {"source": "api", "target": "redis", "label": "GET / SET item:*", "errors": 0},
            {"source": "api", "target": "catalog-service", "label": "check_catalog()", "errors": 0},
        ]
        for edge in edges:
            src, tgt = edge.get("source"), edge.get("target")
            if src and tgt:
                self.add_edge(
                    f"svc:{src}",
                    f"svc:{tgt}",
                    "DEPENDS_ON",
                    calls=edge.get("calls", 0),
                    errors=edge.get("errors", 0),
                    avg_ms=edge.get("avg_ms", 0.0),
                )
                if (edge.get("errors") or 0) > 0:
                    self.update_node(f"svc:{tgt}", status="degraded")

        # 2. Seed metrics, anomalies, and OBSERVED_IN edges
        metrics_info = evidence.get("metrics", {})
        candidates = report.get("candidates", [])
        candidate_map = {c["metric"]: c for c in candidates}

        for metric_name, summary in metrics_info.items():
            m_id = f"metric:{metric_name}"
            svc = METRIC_TO_SERVICE.get(metric_name, "api")
            self.add_node(
                m_id,
                "metric",
                metric_name,
                baseline_median=summary.get("baseline_median"),
                incident_median=summary.get("incident_median"),
                trend=summary.get("incident_trend"),
                provenance="prometheus",
            )
            self.add_edge(m_id, f"svc:{svc}", "OBSERVED_IN")

            if metric_name in candidate_map:
                cand = candidate_map[metric_name]
                a_id = f"anomaly:{metric_name}"
                self.add_node(
                    a_id,
                    "anomaly",
                    f"{metric_name} anomaly",
                    onset_sample=cand.get("onset_sample"),
                    score=cand.get("score"),
                    provenance="statistical_detection",
                )
                self.add_edge(a_id, m_id, "OBSERVED_IN")
                self.add_edge(a_id, f"svc:{svc}", "ASSOCIATED_WITH")
                if self.graph.nodes[f"svc:{svc}"].get("status") == "healthy":
                    self.update_node(f"svc:{svc}", status="degraded")

        # 3. Seed recent OTel trace spans (error spans or latest few)
        for idx, span in enumerate((traces or [])[:8]):
            t_id = f"trace:{span.get('span_id', idx)}"
            target = span.get("target") or span.get("source") or "api"
            self.add_node(
                t_id,
                "trace_span",
                f"{span.get('name', 'span')} ({span.get('status', 'ok')})",
                duration_ms=span.get("duration_ms"),
                status=span.get("status", "ok"),
                trace_id=span.get("trace_id"),
                timestamp=str(span.get("timestamp", "")),
                provenance="opentelemetry",
            )
            if f"svc:{target}" in self.graph:
                self.add_edge(t_id, f"svc:{target}", "OBSERVED_IN")

        # 4. Seed deployment & git events
        for idx, dep in enumerate(evidence.get("deployments", [])[:3]):
            d_id = f"deploy:{idx}"
            svc = dep.get("service", "api")
            self.add_node(
                d_id,
                "deployment_event",
                f"Deploy {svc}@{dep.get('revision', '?')}",
                timestamp=dep.get("timestamp", ""),
                provenance="deployments.jsonl",
            )
            if f"svc:{svc}" in self.graph:
                self.add_edge(f"svc:{svc}", d_id, "MODIFIED_BY")

        for idx, commit in enumerate(evidence.get("git_changes", [])[:2]):
            g_id = f"git:{commit.get('commit', idx)}"
            self.add_node(
                g_id,
                "deployment_event",
                f"Commit {commit.get('commit', '')}: {commit.get('subject', '')[:40]}",
                files=commit.get("files", []),
                timestamp=commit.get("timestamp", ""),
                provenance="git",
            )
            self.add_edge("svc:api", g_id, "MODIFIED_BY")

        # 5. Seed initial root-cause hypotheses
        for rank, cand in enumerate(candidates[:5], start=1):
            metric = cand["metric"]
            h_id = f"hyp:{metric}"
            svc = METRIC_TO_SERVICE.get(metric, "api")
            if f"anomaly:{metric}" not in self.graph:
                if f"metric:{metric}" not in self.graph:
                    self.add_node(f"metric:{metric}", "metric", metric, provenance="rank_signals")
                    self.add_edge(f"metric:{metric}", f"svc:{svc}", "OBSERVED_IN")
                self.add_node(
                    f"anomaly:{metric}",
                    "anomaly",
                    f"{metric} anomaly",
                    onset_sample=cand.get("onset_sample"),
                    score=cand.get("score"),
                    provenance="statistical_detection",
                )
                self.add_edge(f"anomaly:{metric}", f"metric:{metric}", "OBSERVED_IN")
            self.add_node(
                h_id,
                "hypothesis",
                f"Hypothesis: {metric}",
                metric=metric,
                target_service=svc,
                initial_rank=rank,
                updated_rank=rank,
                initial_score=round(float(cand.get("score", 0.0)), 3),
                status="unresolved",
                provenance="rank_signals",
            )
            self.add_edge(f"anomaly:{metric}", h_id, "SUPPORTS", reason="Initial statistical anomaly")
            self.add_edge(h_id, f"svc:{svc}", "ASSOCIATED_WITH")

    def get_upstream_downstream(self, service: str) -> dict[str, list[str]]:
        node = f"svc:{service}"
        if node not in self.graph:
            return {"upstream": [], "downstream": []}
        upstream = [
            u.removeprefix("svc:")
            for u, _, d in self.graph.in_edges(node, data=True)
            if d.get("relation") == "DEPENDS_ON"
        ]
        downstream = [
            v.removeprefix("svc:")
            for _, v, d in self.graph.out_edges(node, data=True)
            if d.get("relation") == "DEPENDS_ON"
        ]
        return {"upstream": sorted(upstream), "downstream": sorted(downstream)}

    def to_dict(self) -> dict:
        nodes = [deepcopy(data) for _, data in self.graph.nodes(data=True)]
        edges = [
            {"source": u, "target": v, **deepcopy(data)}
            for u, v, data in self.graph.edges(data=True)
        ]
        return {"nodes": nodes, "edges": edges}
