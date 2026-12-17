export type PageId =
  | "overview"
  | "topology"
  | "monitoring"
  | "incidents"
  | "diagnosis"
  | "remediation"
  | "recovery"
  | "settings";

export type TimeRangeKey = "5m" | "15m" | "1h";

export type ServiceHealthStatus = "healthy" | "degraded" | "down";

export interface ServiceStatusItem {
  id: string;
  name: string;
  status: ServiceHealthStatus;
}

export interface OverviewResponse {
  backend_status: string;
  redis_ready: boolean;
  detector_status: string;
  active_incidents: number;
  evaluation_count: number;
  services: ServiceStatusItem[];
  summary: {
    total: number;
    healthy: number;
    degraded: number;
    down: number;
    availability: number;
  };
}

export interface IncidentCandidate {
  dependency: string;
  new_errors: number;
}

export interface LiveIncident {
  detected_at: string;
  candidates: IncidentCandidate[];
}

export interface IncidentsResponse {
  detector_status: string;
  incidents: LiveIncident[];
}

export interface DiagnosisHypothesis {
  metric: string;
  score: number;
  status: "leading" | "alternative" | "unlikely";
  supporting_evidence: string;
  downstream_impact: string[];
}

export interface GitCommitInfo {
  commit: string;
  timestamp: string;
  subject: string;
  files: string[];
}

export interface LogPattern {
  pattern: string;
  count: number;
}

export interface DiagnosisResult {
  source: string;
  root: string | null;
  reason: string;
  evidence: string[];
  model_error?: string;
  confidence?: number;
  hypotheses?: DiagnosisHypothesis[];
  blast_radius?: string[];
  recommended_action?: string | null;
  counterfactual?: string | null;
  log_patterns?: LogPattern[];
  git_changes?: GitCommitInfo[];
}

export interface EvidenceGraphNode {
  id: string;
  node_type:
    | "service"
    | "metric"
    | "anomaly"
    | "trace_span"
    | "deployment_event"
    | "hypothesis"
    | "diagnostic_probe"
    | "probe_result";
  label: string;
  timestamp: string;
  provenance: string;
  status?: string;
  score?: number;
  summary?: string;
  latency_ms?: number;
  utility?: number;
  initial_rank?: number;
  updated_rank?: number;
}

export interface EvidenceGraphEdge {
  source: string;
  target: string;
  relation: string;
  summary?: string;
}

export interface EvidenceGraphSnapshot {
  step: number;
  label: string;
  entropy: number;
  nodes: EvidenceGraphNode[];
  edges: EvidenceGraphEdge[];
}

export interface InvestigationHypothesis {
  hypothesis_id: string;
  metric: string;
  target_service: string;
  initial_rank: number;
  updated_rank: number;
  score: number;
  supporting_evidence: string[];
  contradicting_evidence: string[];
  related_traces: string[];
  related_probes: string[];
  upstream: string[];
  downstream: string[];
  status: "supported" | "contradicted" | "unresolved" | "insufficient_evidence";
}

export interface InvestigationStepLog {
  step: number;
  probe_id: string;
  selection_reason: string;
  info_gain: number;
  cost_penalty: number;
  risk_penalty: number;
  utility: number;
  status: string;
  latency_ms: number;
  evidence_summary: string;
  supports: string[];
  contradicts: string[];
  timestamp: string;
}

export interface ActiveInvestigationResponse {
  report: string;
  initial_diagnosis: DiagnosisResult;
  final_diagnosis: {
    root: string | null;
    initial_root: string | null;
    source: string;
    reason: string;
    status: string;
    probes_executed: number;
    duration_ms: number;
    uncertainty_before: number;
    uncertainty_after: number;
    uncertainty_reduction: number;
    stop_reason: string;
    uncertainty_note: string;
    timestamp: string;
  };
  hypotheses: InvestigationHypothesis[];
  investigation_log: InvestigationStepLog[];
  graph_snapshots: EvidenceGraphSnapshot[];
}

export interface AblationMethodRow {
  method: string;
  correct: number;
  total: number;
  accuracy_pct: number;
  false_baseline_alerts: number;
  notes: string;
}

export interface AblationResponse {
  total_reports: number;
  fault_types: number;
  methods: AblationMethodRow[];
}

export interface LiveDiagnosisResponse {
  report: string;
  expanded: boolean;
  diagnosis: DiagnosisResult;
  evidence: Record<string, unknown>;
}

export interface TopologyEdgeStat {
  id: string;
  source: string;
  target: string;
  label: string;
  calls: number;
  errors: number;
  avg_ms: number;
}

export interface TopologyResponse {
  discovery_mode: "opentelemetry" | "configured";
  services: string[];
  edges: TopologyEdgeStat[];
}

export interface TraceSpan {
  trace_id: string;
  span_id: string;
  parent_span_id: string | null;
  name: string;
  source: string;
  target: string | null;
  duration_ms: number;
  status: "ok" | "error";
  timestamp: number;
}

export interface VerificationResult {
  verdict: string;
  write_status?: number;
  read_status?: number;
  readiness_status?: number;
  probe_error?: string;
  metrics_error?: string;
  sla_score?: number;
  escalate_to?: string;
}

export interface RecoveryActionRecord {
  time: string;
  diagnosis: DiagnosisResult;
  action: string | null;
  operator?: string;
  recommended_action?: string | null;
  execution: string;
  execution_error?: string;
  target_version?: string;
  plan?: string;
  verification: VerificationResult;
  command_only_recovery?: boolean;
}

export interface EvaluationSummary {
  report: string;
  fault: string;
  expected: string;
  earliest: string | null;
  top_ranked: string | null;
  actions: RecoveryActionRecord[];
}

export interface EvaluationCandidate {
  metric: string;
  score: number;
  prior?: number;
  correlation?: number;
  onset?: number;
}

export interface ApprovalRecord {
  file: string;
  used: boolean;
  report_sha256: string;
  action: string;
  target_version: string;
  expires_at: number;
}

export interface EvaluationDetail {
  report: string;
  fault: string;
  expected_metric: string;
  earliest_signal: string | null;
  baseline_start: number;
  injected_at: number;
  cleared_at: number;
  step_seconds: number;
  candidates: EvaluationCandidate[];
  samples: Record<string, (number | null)[]>;
  actions: RecoveryActionRecord[];
  approvals: ApprovalRecord[];
}

export interface PrometheusMatrixResult {
  metric: Record<string, string>;
  values: [number, string][];
}

export interface PrometheusVectorResult {
  metric: Record<string, string>;
  value: [number, string];
}

export interface PrometheusResponse<T = PrometheusMatrixResult> {
  status: "success" | "unavailable" | "error";
  error?: string;
  data?: {
    resultType?: string;
    result?: T[];
  };
}

export interface PrometheusAlert {
  labels: Record<string, string>;
  annotations: Record<string, string>;
  state: string;
  activeAt?: string;
}

export interface PrometheusTarget {
  labels: Record<string, string>;
  scrapeUrl: string;
  health: string;
  lastScrape?: string;
  lastScrapeDuration?: number;
}

export interface LogEntry {
  timestamp: string;
  event: string;
  method?: string;
  endpoint?: string;
  status?: number;
  duration_ms?: number;
  outcome?: string;
  operation?: string;
  item_id?: string;
}

export interface DeploymentEntry {
  timestamp: string;
  service: string;
  revision: string;
}

export interface ReplayCase {
  name: string;
  error_rate_baseline: string;
  verified_verdict: string;
  false_positive: boolean;
}

export interface ReplayResponse {
  cases: ReplayCase[];
  baseline_false_recoveries: number;
  verified_false_recoveries: number;
}
