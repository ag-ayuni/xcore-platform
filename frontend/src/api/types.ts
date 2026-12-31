export type GrantRole = 'modeler' | 'approver' | 'viewer';
export type ScopeLevel = 'all' | 'function' | 'sub_function';

export interface Grant {
  id: number;
  role: GrantRole;
  role_label: string;
  scope: string | null;
  scope_name: string;
  scope_level: ScopeLevel;
  path: string;
  note: string;
}

export interface Me {
  id: number;
  username: string;
  display_name: string;
  email: string;
  job_title: string;
  business_unit: string;
  is_admin: boolean;
  grants: Grant[];
  can_model: boolean;
  can_approve: boolean;
  sees_all: boolean;
}

export interface UserAccount {
  id: number;
  username: string;
  display_name: string;
  email: string;
  job_title: string;
  business_unit: string;
  is_admin: boolean;
  is_active: boolean;
  last_login: string | null;
  date_joined: string;
  grants: Grant[];
}

export interface NodeAccessRow {
  user: string;
  display_name: string;
  scope: string;
  inherited: boolean;
  level: number;
}
export type NodeAccess = Record<GrantRole, NodeAccessRow[]>;

export interface ReferenceItem {
  id: number;
  category: string;
  category_label: string;
  code: string;
  name: string;
  description: string;
  is_active: boolean;
  order: number;
  updated_at: string;
}

export interface ReferenceCategory {
  id: string;
  label: string;
  count: number;
}

export type ChangeClass = 'editorial' | 'minor' | 'major' | 'structural';

export type WorkflowLevel = 'sub_function' | 'function' | 'all' | 'any' | 'people';

export interface WorkflowStep {
  level: WorkflowLevel;
  name: string;
  people: number[];
  rule: 'one' | 'all';
  due_days: number | null;
}

export interface Workflow {
  id: number;
  name: string;
  description: string;
  steps: WorkflowStep[];
  change_classes: ChangeClass[];
  kinds: ('As-Is' | 'To-Be')[];
  nodes: string[];
  is_active: boolean;
  is_default: boolean;
  order: number;
  pending: number;
}

export interface WorkflowPerson {
  id: number;
  name: string;
  scope: string;
}

/** A step of a workflow worked out for one process. */
export interface PlannedStep {
  order: number;
  level: WorkflowLevel;
  name: string;
  scope_label: string;
  rule: 'one' | 'all';
  due_days: number | null;
  skipped: boolean;
  people: string[];
  problem: string;
  hint: string;
}

export interface WorkflowOptions {
  options: { id: number; name: string; description: string; steps: PlannedStep[]; blocked: string }[];
  may_choose: boolean;
}

export type SopLayout = 'full' | 'short' | 'work_instruction';

export interface SopChoices {
  templates: { id: string; name: string; hint: string; sections: string[]; uploaded: boolean }[];
  default: string;
  fields: { key: string; text: string }[];
  sections: { key: string; text: string }[];
}

export interface WordTemplate {
  id: number;
  name: string;
  description: string;
  file_name: string;
  size: number;
  placeholders: string[];
  notes: string[];
  is_active: boolean;
  updated_at: string;
}

export type ProjectStage =
  | 'development'
  | 'testing'
  | 'uat'
  | 'preproduction'
  | 'pilot'
  | 'hypercare'
  | 'live'
  | 'maintenance';

export interface SystemSettings {
  organization: {
    name: string;
    short_name: string;
    platform_name: string;
    tagline: string;
    support_email: string;
    stage: ProjectStage;
  };
  approvals: {
    submitter_may_choose: boolean;
    skip_levels_without_approver: boolean;
    distinct_approver_per_step: boolean;
    global_approvers_can_act_on_any_step: boolean;
    overdue_after_days: number;
    require_comment_on_approval: boolean;
    default_change_class: ChangeClass;
  };
  modelling: {
    require_as_is_before_to_be: boolean;
    require_complete_main_data_to_submit: boolean;
    default_review_months: number;
    allow_modelers_to_delete: boolean;
  };
  documents: {
    sop_enabled: boolean;
    sop_layouts: SopLayout[];
    sop_default: string;
  };
  codes: Record<string, string>;
  standard: {
    enforce_on_submit: boolean;
    l3_name_min_words: number;
    l3_name_max_words: number;
    activities_min: number;
    activities_max: number;
    tasks_max_per_activity: number;
    task_max_words: number;
    require_kpi: boolean;
    require_sla: boolean;
    require_tasks_for_every_activity: boolean;
    approved_verbs: string;
    forbidden_task_starts: string;
  };
}

export interface SystemInfo {
  version: string;
  django: string;
  database: string;
  debug: boolean;
  session_hours: number;
  password_min_length: number | null;
  lockout: { failures: number; cool_off_minutes: number };
  counts: Record<string, number>;
}

export interface ModelRef {
  id: number;
  version: string;
  status: string;
  approved_at: string | null;
}
export interface ModelSummary {
  as_is: ModelRef | null;
  to_be: ModelRef | null;
  open: (ModelRef & { kind: 'As-Is' | 'To-Be' })[];
}

export interface Priority {
  /** the final score: only when all criteria are scored */
  percent: number | null;
  /** what the scored criteria give already; null without a single score */
  so_far: number | null;
  scored: number;
  total: number;
}
export interface Governance {
  state: string;
  version: string;
  status: string;
  status_date: string | null;
  version_id: number | null;
}

export interface IndexRow {
  code: string;
  name: string;
  status: string;
  function: { code: string; name: string; number: number | null } | null;
  sub_function: { code: string; name: string } | null;
  owner: string;
  sme: string;
  job_family: string;
  sub_job_family: string;
  entities: string[];
  domains: string[];
  in_projects: boolean | null;
  delivery_location: string;
  systems: string;
  automation_level: string;
  frequency: string;
  volume: string;
  priority: Priority;
  state: string;
  version: string;
  doc_status: string;
  status_date: string | null;
  models: ModelSummary;
  activities: number;
  risks: number;
  documents: number;
  main_data_complete: number;
  missing: string[];
  tasks: number;
  kpis: number;
  stage: Stage;
  checks_failing: number;
  checks_total: number;
  updated_at: string;
}

export interface BusinessUnit {
  code: string;
  name: string;
}

export interface Job {
  code: string;
  title: string;
  grade: number | null;
  sub_job_family: string;
}

export interface TreeNode {
  id: number;
  code: string;
  level: 1 | 2 | 3;
  parent: number | null;
  name: string;
  status: string;
  order: number;
  number?: number | null;
  owner: string;
  child_count?: number;
  activity_count?: number;
  /** L3: the L4 / L5 detailing has started (a model version exists) */
  detailed?: boolean;
  can_edit?: boolean;
}

export interface ProcessNode extends TreeNode {
  parent_code: string | null;
  path: { code: string; name: string; level: number }[];
  description: string;
  can_edit: boolean;
  can_delete: boolean;
  models: ModelSummary | null;
  number: number | null;
  // process profile
  scope_exclusion: string;
  start_trigger: string;
  outcome: string;
  next_processes: string[];
  previous_processes: string[];
  previous_note: string;
  next_note: string;
  links: { previous: { code: string; name: string }[]; next: { code: string; name: string }[] } | null;
  sme: string;
  job_family: string;
  sub_job_family: string;
  entities: string[];
  domains: string[];
  max_level: string;
  in_projects: boolean | null;
  delivery_location: '' | 'Onshore' | 'Offshore';
  /** one step per line, optionally under headings */
  to_be_activities: string;
  /** the same as numbered steps, under their headings */
  to_be_outline: StepGroup[];
  /** the name as the Process Data Bank gives it */
  source_name: string;
  policies: string;
  systems: string;
  automation_level: '' | 'Manual' | 'Partially Automated' | 'Fully Automated';
  frequency: string;
  volume: string;
  scores: Record<string, number>;
  priority: Priority | null;
  governance: Governance | null;
  profile: L3Profile | null;
  stage: Stage | null;
  counts: Record<string, number>;
  updated_at: string;
}

export interface StepGroup {
  title: string;
  /** number of the first step, as written */
  from: number;
  steps: string[];
}

export type L3Block = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H';
export interface L3Attr {
  key: string;
  label: string;
  block: L3Block;
  required: boolean;
  derived: boolean;
  filled: boolean;
}
export interface L3Profile {
  attributes: L3Attr[];
  blocks: { id: L3Block; title: string; filled: number; total: number }[];
  filled: number;
  total: number;
  percent: number;
  missing_required: string[];
  governance: Governance;
  priority: Priority;
}
export interface ScoreCriterion {
  key: string;
  label: string;
  weight: number;
  levels: string[];
  guidance: string;
}
export interface L3Template {
  attributes: {
    key: string;
    label: string;
    block: L3Block;
    required: boolean;
    definition: string;
    format: string;
    example: string;
    derived: boolean;
  }[];
  blocks: { id: L3Block; title: string }[];
  criteria: ScoreCriterion[];
  frequency_score: Record<string, number>;
  choices: { delivery_location: string[]; automation_level: string[]; frequency: string[]; max_level: string[] };
}
export interface Stage {
  index: number;
  name: string;
  stages: string[];
}

export interface Measure {
  id: number;
  process: number;
  process_code: string;
  /** its code in the Enterprise KPI library (KPIs only) */
  kpi: string;
  kind: 'KPI' | 'SLA';
  name: string;
  target: string;
  unit: string;
  data_source: string;
  frequency: string;
  order: number;
  updated_at: string;
}

export interface Task {
  id: number;
  activity: number;
  activity_task_id: string;
  process_code: string;
  order: number;
  sequence: string;
  description: string;
  performer: string;
  system_screen: string;
  transaction: string;
  form_used: string;
  validation_rules: string;
  evidence_retained: string;
  escalation_rule: string;
  frequency: string;
  is_control: boolean;
  may_wait: boolean;
  /** how the task is drawn (userTask, serviceTask …); empty = like its activity */
  bpmn_type: string;
  /** its box in the L5 diagram of the activity */
  element_id: string;
  updated_at: string;
}

/** Superseded: an earlier draft, kept to be compared */
export type VersionStatus = 'Draft' | 'In review' | 'Approved' | 'Retired' | 'Superseded';

export interface ProcessVersion {
  id: number;
  process: number;
  process_code: string;
  kind: 'As-Is' | 'To-Be';
  version: string;
  status: VersionStatus;
  note: string;
  based_on: number | null;
  based_on_label: string | null;
  approved_by: string;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
  bpmn_xml?: string;
}

export type Automation = 'Manual' | 'Workflow' | 'Assisted' | 'Automated';

export interface Activity {
  id: number;
  process: number;
  process_code: string;
  task_id: string;
  name: string;
  bpmn_type: string;
  lane: string;
  parent_task: string;
  parent_name: string;
  order: number;
  system: string;
  automation: Automation;
  automation_locked: boolean;
  traceable: boolean;
  steps: string;
  data_in: string;
  data_out: string;
  in_current_model: boolean;
  sequence: string;
  description: string;
  sla: string;
  control_point: string;
  decision_point: string;
  decision_exits: string;
  handoff_to: string | null;
  task_count: number;
}

export interface Lane {
  id: number;
  process: number;
  name: string;
  sub_job_family: string | null;
  sub_job_family_name: string | null;
  job_family: string | null;
  job_family_name: string | null;
  is_external: boolean;
  order: number;
  in_model: boolean;
  activity_count: number;
  task_count: number;
}

export interface Risk {
  id: number;
  process: number;
  risk_id: string;
  title: string;
  step: string;
  owner: string;
  likelihood: number;
  impact: number;
  rating: number;
  control: string;
  control_type: string;
  status: string;
}

export interface ProcessDocument {
  id: number;
  process: number;
  doc_id: string;
  title: string;
  doc_type: string;
  version: string;
  url: string;
  step: string;
  owner: string;
}

export interface QualityCheck {
  id: string;
  level?: 'L3' | 'L4' | 'L5' | 'Model';
  label: string;
  ok: boolean;
  detail: string;
  required?: boolean;
}

export interface SodRow {
  rule: string;
  why: string;
  a: { task_id: string; name: string; lane: string; sub_job_family: string | null };
  b: { task_id: string; name: string; lane: string; sub_job_family: string | null };
  conflict: boolean;
}

export interface HistoryRow {
  at: string;
  by: string;
  action: string;
  what: string;
}

export type StepStatus = 'waiting' | 'pending' | 'approved' | 'rejected' | 'skipped' | 'cancelled';

export interface ApprovalStep {
  id: number;
  order: number;
  level: WorkflowLevel;
  level_label: string;
  name: string;
  scope_label: string;
  rule: 'one' | 'all';
  due_days: number | null;
  started_at: string | null;
  votes: { label: string; at: string; comment: string }[];
  status: StepStatus;
  decided_label: string;
  decided_at: string | null;
  comment: string;
}

export interface ApprovalRequest {
  id: number;
  entity_type: 'process_version';
  entity_pk: number;
  entity_label: string;
  process_code: string;
  title: string;
  summary: string;
  status: 'pending' | 'approved' | 'rejected' | 'withdrawn';
  submitted_label: string;
  submitted_at: string;
  submit_comment: string;
  change_class: ChangeClass;
  workflow_name: string;
  decided_label: string;
  decided_at: string | null;
  decision_comment: string;
  steps: ApprovalStep[];
  current_step: number | null;
  waiting_for: string[];
  can_decide: boolean;
  decide_hint: string;
  is_mine: boolean;
}

export interface AuditEntry {
  id: number;
  at: string;
  actor_label: string;
  action: string;
  entity_type: string;
  entity_id: string;
  process_code: string;
  summary: string;
}

export interface SubJobFamily {
  code: string;
  name: string;
  job_family: string;
  job_family_name: string;
  employee_count: number;
}

export interface Overview {
  sees_all: boolean;
  nodes: Record<string, number>;
  versions: Record<string, number>;
  versions_by_kind: Record<string, number>;
  activities: number;
  main_data: { complete: number; total: number; fields: number };
  functions: {
    code: string;
    name: string;
    processes: number;
    complete: number;
    detailed: number;
    as_is: number;
    to_be: number;
  }[];
  journey: { name: string; count: number }[];
  approvals: { pending: number; for_me: number; mine: number };
  stages: { name: string; count: number }[];
  ready: number;
  automation_levels: Record<string, number>;
  profile_buckets: Record<string, number>;
  automation: Record<string, number>;
  tasks: number;
  approvals_by_status: Record<string, number>;
  my_drafts: number;
}

export interface DiffTask {
  task_id: string;
  name: string;
  bpmn_type: string;
  lane: string;
  parent_name: string;
}

interface DiffSide {
  id: number;
  label: string;
  status: string;
  note: string;
  tasks: number;
  lanes: number;
  gateways: number;
  l5_tasks: number;
}
export interface VersionDiff {
  base: DiffSide;
  target: DiffSide;
  added: DiffTask[];
  removed: DiffTask[];
  changed: {
    task_id: string;
    name: string;
    fields: string[];
    before: Record<string, string>;
    after: Record<string, string>;
  }[];
  unchanged: number;
  lanes_added: string[];
  lanes_removed: string[];
}

export interface ApprovalContext {
  entity_type: ApprovalRequest['entity_type'];
  version?: { id: number; label: string; status: string; note: string; kind: string };
  live?: { id: number; label: string } | null;
  diff?: VersionDiff | null;
  quality?: QualityCheck[];
}

export interface ApprovalStats {
  by_status: Record<string, number>;
  pending_by_process: Record<string, number>;
  for_me: number;
  mine_pending: number;
  oldest_pending_days: number;
  avg_pending_days: number;
  overdue: number;
  overdue_after_days: number;
}

// ---------------------------------------------------------------- organization structure
export interface OrganizationProcess {
  code: string;
  name: string;
  /** sub-function */
  parent: string;
  units: string[];
  domains: string[];
  owner: string;
  sme: string;
  /** As-Is or To-Be, its version and its status; empty without a model */
  state: string;
  version: string;
  status: string;
  approved: boolean;
  stage: string;
  /** where the work is done; empty when it is not stated */
  delivery: 'Onshore' | 'Offshore' | '';
  /** who executes the process, from the job architecture */
  job_family: string;
  sub_job_family: string;
}

export interface OrganizationData {
  organization: { name: string; short_name: string };
  units: { code: string; name: string }[];
  domains: { code: string; name: string }[];
  functions: { code: string; name: string; number: number | null }[];
  sub_functions: { code: string; name: string; parent: string }[];
  processes: OrganizationProcess[];
}

// ----------------------------------------------------------------------------------------- enterprise KPIs
export type PeriodLength = 'month' | 'quarter' | 'half' | 'year';
export type KpiStatus = 'good' | 'near' | 'off' | '';
export interface Kpi {
  id: number;
  code: string;
  name: string;
  description: string;
  formula: string;
  /** code of the function, sub-function or process; null for the whole company */
  node: string | null;
  level: 'enterprise' | 'function' | 'sub_function' | 'process';
  function: { code: string; name: string } | null;
  sub_function: { code: string; name: string } | null;
  process: { code: string; name: string } | null;
  unit: string;
  direction: 'higher' | 'lower';
  interval: PeriodLength;
  rollup: 'average' | 'total' | 'last';
  target: number | null;
  target_text: string;
  tolerance: number;
  owner: string;
  data_source: string;
  is_active: boolean;
  is_sample: boolean;
  /** recorded periods */
  figures: number;
  off_profile: boolean;
  can_edit: boolean;
  updated_at: string;
}
export interface KpiCell {
  period: string;
  actual: number | null;
  target: number | null;
  attainment: number | null;
  status: KpiStatus;
  /** recorded figures in this period, and how many it takes */
  have: number;
  of: number;
  sample: boolean;
}
export interface KpiBoard {
  by: PeriodLength;
  periods: { key: string; label: string; closed: boolean }[];
  /** first and last year with figures */
  years: [number, number] | [];
  today: string;
  samples: boolean;
  /** null: the KPI is recorded less often than this */
  rows: { code: string; cells: (KpiCell | null)[] }[];
}
export interface KpiFigure {
  period: string;
  label: string;
  actual: number | null;
  target: number | null;
  note: string;
  is_sample: boolean;
  updated_at: string;
  updated_by: string;
}

// ----------------------------------------------------------------------------------------- models from the TO-BE activities
export type ListStyle = 'listed' | 'enhanced';
export interface ListModel {
  style: ListStyle;
  /** designed by hand for this process, not read by rules */
  designed: boolean;
  summary: string;
  steps: string[];
  spec: {
    roles: { name: string }[];
    activities: { name: string; tasks: unknown[]; exits?: unknown[]; steps: number[] }[];
  };
  bpmn_xml: string;
  problems: { where: string; message: string }[];
}

// ----------------------------------------------------------------------------------------- data quality check
export type Severity = 'high' | 'medium' | 'low';
export interface QualityFinding {
  code: string;
  process: string;
  check: string;
  area: string;
  severity: Severity;
  label: string;
  step: number | null;
  text: string;
  detail: string;
}
export interface QualityProcess {
  code: string;
  name: string;
  sub_function: { code: string; name: string };
  score: number;
  grade: 'Good' | 'Fair' | 'Needs attention';
  steps: number;
  to_check: number;
  match: number | null;
  high: number;
  medium: number;
  low: number;
  modelled: boolean;
}
export type QualityGrade = QualityProcess['grade'];
export type QualityFit = 'related' | 'general' | 'check';
/** The data quality percentage of a part of the library. */
export interface QualityShare {
  percent: number;
  grade: QualityGrade | '';
  areas: { area: string; percent: number }[];
  size: { processes: number; good: number; fair: number; attention: number; high: number };
}
export interface QualityGroup extends QualityShare {
  code: string;
  shown: string;
  name: string;
  /** of a function: its sub-functions */
  groups?: QualityGroup[];
}
export interface QualityOverview extends QualityShare {
  checked_at: string;
  match: number | null;
  groups: QualityGroup[];
}
interface Fit {
  text: string;
  status: QualityFit;
  /** share of its main words that stand around the process, % */
  match: number;
  closer: string;
}
/** Do the details, the TO-BE activities, the model and its tasks speak of the same work? */
export interface QualityContext {
  match: number | null;
  parts: { name: string; compared: number; related: number; general: number; check: number; match: number | null }[];
  details: (Fit & { field: string })[];
  model: (Fit & { activity: string })[];
  tasks: (Fit & { activity: string; at: number; no: number })[];
}
export interface DataQuality extends QualityShare {
  node: { code: string; shown: string; name: string; level: 1 | 2 | 3 };
  checked_at: string;
  match: number | null;
  /** of a function: its sub-functions, best first */
  groups: QualityGroup[];
  totals: Record<
    | 'processes'
    | 'without_list'
    | 'steps'
    | 'related'
    | 'general'
    | 'check'
    | 'high'
    | 'medium'
    | 'low'
    | 'good'
    | 'fair'
    | 'attention',
    number
  >;
  alerts: string[];
  checks: { id: string; area: string; severity: Severity; label: string; checked: number; passed: number }[];
  processes: QualityProcess[];
  findings: QualityFinding[];
  /** a single process only */
  activities?: (Fit & { no: number })[];
  context?: QualityContext;
}
