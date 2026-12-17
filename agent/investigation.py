"""Graph-Guided Active Incident Investigation Engine integrated with LangGraph."""

from copy import deepcopy
from datetime import datetime, timezone
from math import log2
from time import perf_counter
from typing import Any, TypedDict

from langgraph.graph import END, START, StateGraph

from agent.diagnose import collect, diagnose as run_initial_diagnose
from agent.evidence_graph import IncidentEvidenceGraph, METRIC_TO_SERVICE
from agent.probes import DiagnosticProbe, PROBE_REGISTRY, execute_registered_probe


class InvestigationState(TypedDict, total=False):
    report: dict
    evidence: dict
    topology: dict | None
    traces: list[dict]
    api_base_url: str
    prometheus_url: str
    max_probes: int
    allow_non_readonly: bool
    probe_registry: dict[str, DiagnosticProbe]
    initial_diagnosis: dict
    hypotheses: list[dict]
    evidence_graph: IncidentEvidenceGraph
    graph_snapshots: list[dict]
    executed_probes: list[str]
    selected_probe: dict | None
    last_probe_result: dict | None
    investigation_log: list[dict]
    uncertainty_before: float
    uncertainty_after: float
    stop_reason: str
    final_diagnosis: dict
    started_at: float


def normalized_entropy(weights: list[float]) -> float:
    """Compute normalized Shannon entropy in [0, 1] over hypothesis weights."""
    positives = [max(0.0, w) for w in weights]
    total = sum(positives)
    if total <= 0 or len(positives) <= 1:
        return 0.0
    probs = [w / total for w in positives if w > 0]
    if len(probs) <= 1:
        return 0.0
    raw = -sum(p * log2(p) for p in probs)
    return round(raw / log2(len(positives)), 4)


def score_probe_utility(
    probe: DiagnosticProbe,
    hypotheses: list[dict],
) -> dict[str, float]:
    """Compute transparent Probe Utility = 0.60*InfoGain - 0.25*Cost - 0.15*Risk."""
    unresolved = [h for h in hypotheses if h["status"] in {"unresolved", "supported"}]
    if len(unresolved) <= 1:
        return {"utility": 0.0, "info_gain": 0.0, "cost_penalty": probe.execution_cost, "risk_penalty": probe.operational_risk}

    distinguishable = sum(1 for h in unresolved if h["metric"] in probe.distinguishes)
    if distinguishable == 0 or distinguishable == len(unresolved):
        info_gain = 0.35 if distinguishable > 0 else 0.0
    else:
        # Splitting unresolved hypotheses near 50/50 maximizes information gain
        ratio = distinguishable / len(unresolved)
        info_gain = round(-(ratio * log2(ratio) + (1 - ratio) * log2(1 - ratio)), 4)

    utility = round(0.60 * info_gain - 0.25 * probe.execution_cost - 0.15 * probe.operational_risk, 4)
    return {
        "utility": utility,
        "info_gain": info_gain,
        "cost_penalty": probe.execution_cost,
        "risk_penalty": probe.operational_risk,
    }


def node_collect(state: InvestigationState) -> dict:
    collected = collect({"report": state["report"]})
    return {**collected, "started_at": state.get("started_at") or perf_counter()}


def node_diagnose_initial(state: InvestigationState) -> dict:
    diag = run_initial_diagnose({"report": state["report"], "evidence": state["evidence"]})["result"]
    return {"initial_diagnosis": diag}


def node_generate_hypotheses(state: InvestigationState) -> dict:
    report = state["report"]
    evidence = state["evidence"]
    candidates = report.get("candidates", [])

    graph_model = IncidentEvidenceGraph()
    graph_model.seed_from_context(
        report=report,
        evidence=evidence,
        topology=state.get("topology"),
        traces=state.get("traces"),
    )

    hypotheses: list[dict] = []
    for idx, cand in enumerate(candidates[:5], start=1):
        metric = cand["metric"]
        svc = METRIC_TO_SERVICE.get(metric, "api")
        deps = graph_model.get_upstream_downstream(svc)
        hypotheses.append({
            "hypothesis_id": f"hyp:{metric}",
            "metric": metric,
            "target_service": svc,
            "initial_rank": idx,
            "updated_rank": idx,
            "score": round(float(cand.get("score", 0.0)), 3),
            "supporting_evidence": [f"Statistical anomaly onset={cand.get('onset_sample')}, score={cand.get('score')}"],
            "contradicting_evidence": [],
            "related_traces": [
                t.get("span_id") for t in (state.get("traces") or [])[:5]
                if t.get("target") == svc or t.get("source") == svc
            ],
            "related_probes": [],
            "upstream": deps["upstream"],
            "downstream": deps["downstream"],
            "status": "unresolved",
        })

    entropy = normalized_entropy([h["score"] + 0.05 for h in hypotheses])
    snapshot = {
        "step": 0,
        "label": "Initial Evidence Graph",
        "entropy": entropy,
        **graph_model.to_dict(),
    }
    return {
        "hypotheses": hypotheses,
        "evidence_graph": graph_model,
        "graph_snapshots": [snapshot],
        "executed_probes": [],
        "investigation_log": [],
        "uncertainty_before": entropy,
        "uncertainty_after": entropy,
    }


def node_plan_probe(state: InvestigationState) -> dict:
    hypotheses = state.get("hypotheses", [])
    executed = set(state.get("executed_probes", []))
    max_probes = state.get("max_probes", 3)
    allow_non_readonly = state.get("allow_non_readonly", False)
    registry = state.get("probe_registry") or PROBE_REGISTRY

    if len(executed) >= max_probes:
        return {"selected_probe": None, "stop_reason": "probe_budget_exhausted"}

    supported_count = sum(1 for h in hypotheses if h["status"] == "supported")
    unresolved_count = sum(1 for h in hypotheses if h["status"] == "unresolved")
    if supported_count >= 1 and unresolved_count == 0:
        return {"selected_probe": None, "stop_reason": "sufficient_evidence"}
    if len(hypotheses) <= 1 and len(executed) >= 1:
        return {"selected_probe": None, "stop_reason": "single_hypothesis_tested"}

    scored: list[tuple[float, dict]] = []
    for probe_id, probe in registry.items():
        if probe_id in executed:
            continue
        if not allow_non_readonly and not probe.read_only:
            continue
        metrics = score_probe_utility(probe, hypotheses)
        if metrics["info_gain"] <= 0:
            continue
        scored.append((
            metrics["utility"],
            {
                "probe_id": probe_id,
                "description": probe.description,
                "target_service": probe.target_service,
                "distinguishes": list(probe.distinguishes),
                "reason": (
                    f"Selected {probe_id}: utility={metrics['utility']} "
                    f"(info_gain={metrics['info_gain']}, cost={metrics['cost_penalty']}, risk={metrics['risk_penalty']})."
                ),
                **metrics,
            },
        ))

    if not scored:
        return {"selected_probe": None, "stop_reason": "no_safe_informative_probe"}

    top_metric = hypotheses[0]["metric"] if hypotheses else None
    scored.sort(key=lambda item: (
        -item[0],
        0 if top_metric and top_metric in item[1]["distinguishes"] else 1,
        item[1]["probe_id"],
    ))
    return {"selected_probe": scored[0][1], "stop_reason": ""}


def node_execute_probe(state: InvestigationState) -> dict:
    selected = state.get("selected_probe")
    if not selected:
        return {"last_probe_result": None}
    registry = state.get("probe_registry") or PROBE_REGISTRY
    result = execute_registered_probe(
        selected["probe_id"],
        {
            "report": state["report"],
            "traces": state.get("traces"),
            "api_base_url": state.get("api_base_url", "http://127.0.0.1:8002"),
            "prometheus_url": state.get("prometheus_url", "http://127.0.0.1:9090"),
        },
        registry=registry,
    )
    return {
        "last_probe_result": result,
        "executed_probes": [*state.get("executed_probes", []), selected["probe_id"]],
    }


def node_update_evidence(state: InvestigationState) -> dict:
    selected = state.get("selected_probe")
    result = state.get("last_probe_result")
    if not selected or not result:
        return {}

    graph_model = state["evidence_graph"]
    hypotheses = deepcopy(state["hypotheses"])
    step = len(state.get("executed_probes", []))

    probe_node_id = f"probe:{result['probe_id']}"
    result_node_id = f"result:{result['probe_id']}:{step}"
    graph_model.add_node(
        probe_node_id,
        "diagnostic_probe",
        result["probe_id"],
        target_service=result["target_service"],
        read_only=result["read_only"],
        utility=selected["utility"],
        provenance="probe_planner",
    )
    graph_model.add_node(
        result_node_id,
        "probe_result",
        f"{result['probe_id']}: {result['status']}",
        status=result["status"],
        latency_ms=result["latency_ms"],
        summary=result["evidence_summary"],
        timestamp=result["timestamp"],
        provenance="probe_executor",
    )
    graph_model.add_edge(probe_node_id, result_node_id, "PRODUCED")
    graph_model.add_edge(f"svc:{result['target_service']}", probe_node_id, "TESTED_BY")

    supports = set(result.get("supports", []))
    contradicts = set(result.get("contradicts", []))

    for hyp in hypotheses:
        metric = hyp["metric"]
        h_id = hyp["hypothesis_id"]
        hyp["related_probes"].append(result["probe_id"])
        if metric in supports:
            hyp["supporting_evidence"].append(result["evidence_summary"])
            hyp["score"] = round(min(1.0, hyp["score"] + 0.2), 3)
            hyp["status"] = "supported"
            graph_model.add_edge(result_node_id, h_id, "SUPPORTS", summary=result["evidence_summary"])
        elif metric in contradicts:
            hyp["contradicting_evidence"].append(result["evidence_summary"])
            hyp["score"] = round(max(0.0, hyp["score"] - 0.25), 3)
            hyp["status"] = "contradicted"
            graph_model.add_edge(result_node_id, h_id, "CONTRADICTS", summary=result["evidence_summary"])
        elif result["status"] == "unavailable" and hyp["status"] == "unresolved":
            hyp["status"] = "insufficient_evidence"

        graph_model.update_node(h_id, status=hyp["status"], score=hyp["score"])

    hypotheses.sort(key=lambda h: (
        0 if h["status"] == "supported" else (1 if h["status"] == "unresolved" else 2),
        -h["score"],
        h["initial_rank"],
    ))
    for rank, hyp in enumerate(hypotheses, start=1):
        hyp["updated_rank"] = rank
        graph_model.update_node(hyp["hypothesis_id"], updated_rank=rank)

    entropy = normalized_entropy([h["score"] + 0.05 for h in hypotheses if h["status"] != "contradicted"])
    snapshot = {
        "step": step,
        "label": f"After {result['probe_id']} ({result['status']})",
        "entropy": entropy,
        **graph_model.to_dict(),
    }
    log_entry = {
        "step": step,
        "probe_id": result["probe_id"],
        "selection_reason": selected["reason"],
        "info_gain": selected["info_gain"],
        "cost_penalty": selected["cost_penalty"],
        "risk_penalty": selected["risk_penalty"],
        "utility": selected["utility"],
        "status": result["status"],
        "latency_ms": result["latency_ms"],
        "evidence_summary": result["evidence_summary"],
        "supports": result.get("supports", []),
        "contradicts": result.get("contradicts", []),
        "timestamp": result["timestamp"],
    }
    return {
        "hypotheses": hypotheses,
        "graph_snapshots": [*state.get("graph_snapshots", []), snapshot],
        "investigation_log": [*state.get("investigation_log", []), log_entry],
        "uncertainty_after": entropy,
    }


def should_continue(state: InvestigationState) -> str:
    if state.get("selected_probe") is None:
        return "final_diagnosis"
    return "execute_probe"


def node_final_diagnosis(state: InvestigationState) -> dict:
    hypotheses = state.get("hypotheses", [])
    initial = state.get("initial_diagnosis", {})
    top = hypotheses[0] if hypotheses else None
    duration_ms = round((perf_counter() - state.get("started_at", perf_counter())) * 1000, 2)
    stop_reason = state.get("stop_reason") or "investigation_complete"
    before = state.get("uncertainty_before", 0.0)
    after = state.get("uncertainty_after", 0.0)

    final_root = top["metric"] if top else initial.get("root")
    uncertainty_note = (
        "Confirmed by active probe evidence."
        if top and top["status"] == "supported"
        else "Remaining uncertainty: live probe could not conclusively separate all candidates."
    )
    return {
        "final_diagnosis": {
            "root": final_root,
            "initial_root": initial.get("root"),
            "source": initial.get("source", "statistical"),
            "reason": initial.get("reason", "Highest-ranked observed signal."),
            "status": top["status"] if top else "insufficient_evidence",
            "probes_executed": len(state.get("executed_probes", [])),
            "duration_ms": duration_ms,
            "uncertainty_before": before,
            "uncertainty_after": after,
            "uncertainty_reduction": round(max(0.0, before - after), 4),
            "stop_reason": stop_reason,
            "uncertainty_note": uncertainty_note,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
    }


inv_workflow = StateGraph(InvestigationState)
inv_workflow.add_node("collect", node_collect)
inv_workflow.add_node("diagnose_initial", node_diagnose_initial)
inv_workflow.add_node("generate_hypotheses", node_generate_hypotheses)
inv_workflow.add_node("plan_probe", node_plan_probe)
inv_workflow.add_node("execute_probe", node_execute_probe)
inv_workflow.add_node("update_evidence", node_update_evidence)
inv_workflow.add_node("final_diagnosis", node_final_diagnosis)

inv_workflow.add_edge(START, "collect")
inv_workflow.add_edge("collect", "diagnose_initial")
inv_workflow.add_edge("diagnose_initial", "generate_hypotheses")
inv_workflow.add_edge("generate_hypotheses", "plan_probe")
inv_workflow.add_conditional_edges(
    "plan_probe",
    should_continue,
    {"execute_probe": "execute_probe", "final_diagnosis": "final_diagnosis"},
)
inv_workflow.add_edge("execute_probe", "update_evidence")
inv_workflow.add_edge("update_evidence", "plan_probe")
inv_workflow.add_edge("final_diagnosis", END)

investigation_graph = inv_workflow.compile()


def run_active_investigation(
    report: dict,
    topology: dict | None = None,
    traces: list[dict] | None = None,
    max_probes: int = 3,
    allow_non_readonly: bool = False,
    api_base_url: str = "http://127.0.0.1:8002",
    prometheus_url: str = "http://127.0.0.1:9090",
    probe_registry: dict[str, DiagnosticProbe] | None = None,
) -> dict[str, Any]:
    """Execute bounded Graph-Guided Active Incident Investigation on a report."""
    final_state = investigation_graph.invoke({
        "report": report,
        "topology": topology,
        "traces": traces or [],
        "max_probes": max_probes,
        "allow_non_readonly": allow_non_readonly,
        "api_base_url": api_base_url,
        "prometheus_url": prometheus_url,
        "probe_registry": probe_registry or PROBE_REGISTRY,
    })
    return {
        "initial_diagnosis": final_state.get("initial_diagnosis", {}),
        "final_diagnosis": final_state.get("final_diagnosis", {}),
        "hypotheses": final_state.get("hypotheses", []),
        "investigation_log": final_state.get("investigation_log", []),
        "graph_snapshots": final_state.get("graph_snapshots", []),
    }
