"""Unit and regression tests for Graph-Guided Active Incident Investigation."""

import json
from pathlib import Path
import time
import unittest

from agent.diagnose import graph as legacy_diagnosis_graph
from agent.evidence_graph import IncidentEvidenceGraph
from agent.investigation import run_active_investigation, score_probe_utility
from agent.probes import DiagnosticProbe, PROBE_REGISTRY, execute_registered_probe
from verification.recovery import recovery_verdict


SAMPLE_REPORT = {
    "fault": "redis-outage",
    "expected_metric": "redis_errors",
    "baseline_start": 1700000000,
    "injected_at": 1700000040,
    "cleared_at": 1700000070,
    "step_seconds": 5,
    "candidates": [
        {"metric": "redis_errors", "onset_sample": 11, "score": 0.677},
        {"metric": "redis_latency", "onset_sample": 10, "score": 0.647},
        {"metric": "cpu", "onset_sample": 11, "score": 0.167},
    ],
    "samples": {
        "redis_errors": [0.0] * 8 + [0.3, 0.4, 0.5],
        "redis_latency": [0.001] * 8 + [1.2, 2.0, 2.5],
        "cpu": [0.2] * 8 + [0.15, 0.12, 0.1],
    },
}


class TestActiveInvestigation(unittest.TestCase):
    def test_probe_registry_and_read_only_defaults(self) -> None:
        self.assertIn("probe_redis_readiness", PROBE_REGISTRY)
        self.assertIn("probe_api_health", PROBE_REGISTRY)
        self.assertTrue(PROBE_REGISTRY["probe_redis_readiness"].read_only)
        self.assertFalse(PROBE_REGISTRY["probe_item_roundtrip"].read_only)

    def test_probe_execution_and_timeout(self) -> None:
        def slow_probe(_ctx: dict) -> dict:
            time.sleep(0.6)
            return {"status": "ok", "latency_ms": 600, "supports": [], "contradicts": [], "evidence_summary": "late"}

        registry = {
            "slow": DiagnosticProbe(
                probe_id="slow",
                description="Slow test probe",
                target_service="api",
                input_requirements=(),
                execute_fn=slow_probe,
                timeout_seconds=0.1,
                distinguishes=("redis_errors",),
            )
        }
        res = execute_registered_probe("slow", {}, registry=registry)
        self.assertEqual(res["status"], "unavailable")
        self.assertIn("timed out", res["evidence_summary"])

    def test_probe_selection_utility_prefers_informative_low_cost(self) -> None:
        hypotheses = [
            {"metric": "redis_errors", "status": "unresolved"},
            {"metric": "catalog_errors", "status": "unresolved"},
            {"metric": "cpu", "status": "unresolved"},
        ]
        p_good = DiagnosticProbe("p_good", "", "redis", (), lambda _: {}, execution_cost=0.1, operational_risk=0.0, distinguishes=("redis_errors",))
        p_costly = DiagnosticProbe("p_costly", "", "redis", (), lambda _: {}, execution_cost=0.8, operational_risk=0.5, distinguishes=("redis_errors",))
        self.assertGreater(score_probe_utility(p_good, hypotheses)["utility"], score_probe_utility(p_costly, hypotheses)["utility"])

    def test_hypothesis_updating_duplicate_prevention_and_max_iterations(self) -> None:
        calls: list[str] = []

        def p_redis(_ctx: dict) -> dict:
            calls.append("p_redis")
            return {
                "status": "error",
                "latency_ms": 4.2,
                "supports": ["redis_errors"],
                "contradicts": ["cpu"],
                "evidence_summary": "Redis PING failed.",
            }

        def p_health(_ctx: dict) -> dict:
            calls.append("p_health")
            return {
                "status": "ok",
                "latency_ms": 1.1,
                "supports": [],
                "contradicts": ["availability"],
                "evidence_summary": "API alive.",
            }

        registry = {
            "p_redis": DiagnosticProbe("p_redis", "", "redis", (), p_redis, execution_cost=0.1, distinguishes=("redis_errors", "cpu")),
            "p_health": DiagnosticProbe("p_health", "", "api", (), p_health, execution_cost=0.1, distinguishes=("redis_latency",)),
        }
        result = run_active_investigation(SAMPLE_REPORT, max_probes=1, probe_registry=registry)
        self.assertEqual(len(calls), 1)
        self.assertEqual(len(set(calls)), len(calls))
        self.assertEqual(result["final_diagnosis"]["probes_executed"], 1)
        self.assertEqual(result["final_diagnosis"]["root"], "redis_errors")
        self.assertEqual(result["final_diagnosis"]["status"], "supported")
        self.assertGreaterEqual(len(result["graph_snapshots"]), 2)

    def test_insufficient_evidence_and_llm_fallback(self) -> None:
        def p_unavail(_ctx: dict) -> dict:
            return {"status": "unavailable", "latency_ms": 0.5, "supports": [], "contradicts": [], "evidence_summary": "No telemetry"}

        registry = {
            "p_unavail": DiagnosticProbe("p_unavail", "", "api", (), p_unavail, distinguishes=("redis_errors",)),
        }
        result = run_active_investigation(SAMPLE_REPORT, max_probes=2, probe_registry=registry)
        self.assertEqual(result["initial_diagnosis"]["source"], "statistical")
        self.assertEqual(result["final_diagnosis"]["probes_executed"], 1)
        self.assertTrue(any(h["status"] == "insufficient_evidence" for h in result["hypotheses"]))

    def test_evidence_graph_structure(self) -> None:
        g = IncidentEvidenceGraph()
        g.seed_from_context(SAMPLE_REPORT, {"metrics": {"redis_errors": {"baseline_median": 0.0, "incident_median": 0.4, "incident_trend": "rising"}}})
        data = g.to_dict()
        node_types = {n["node_type"] for n in data["nodes"]}
        relations = {e["relation"] for e in data["edges"]}
        self.assertIn("service", node_types)
        self.assertIn("hypothesis", node_types)
        self.assertIn("DEPENDS_ON", relations)
        self.assertIn("SUPPORTS", relations)

    def test_existing_diagnosis_and_recovery_regression(self) -> None:
        report_path = Path("evaluation/catalog-failure-c0792f6a.json")
        if report_path.is_file():
            report = json.loads(report_path.read_text(encoding="utf-8"))
            res = legacy_diagnosis_graph.invoke({"report": report})["result"]
            self.assertEqual(res["root"], "catalog_errors")
        self.assertEqual(recovery_verdict(201, 200, True, 200, True), "recovered")
        self.assertEqual(recovery_verdict(201, 200, True, 503, True), "still degraded")
        self.assertEqual(recovery_verdict(201, 200, False, 200, True), "still degraded")


if __name__ == "__main__":
    unittest.main()
