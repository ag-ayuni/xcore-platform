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

export type ApprovalLevel = 'sub_function' | 'function' | 'all';

export interface SystemSettings {
  organization: { name: string; short_name: string; platform_name: string; tagline: string; support_email: string };
  approvals: {
    chain: ApprovalLevel[];
    skip_levels_without_approver: boolean;
    distinct_approver_per_step: boolean;
    global_approvers_can_act_on_any_step: boolean;
    overdue_after_days: number;
    require_comment_on_approval: boolean;
    class_chains: Record<ChangeClass, ApprovalLevel[]>;
    default_change_class: ChangeClass;
  };
  modelling: {
    require_as_is_before_to_be: boolean;
    require_complete_main_data_to_submit: boolean;
    default_review_months: number;
    allow_modelers_to_delete: boolean;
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
  percent: number | null;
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
  in_projects: boolean | null;
  delivery_location: '' | 'Onshore' | 'Offshore';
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
  choices: { delivery_location: string[]; automation_level: string[]; frequency: string[] };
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
  updated_at: string;
}

export type VersionStatus = 'Draft' | 'In review' | 'Approved' | 'Retired';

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
  level: ApprovalLevel | 'any';
  level_label: string;
  scope_label: string;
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
  decided_label: string;
  decided_at: string | null;
  decision_comment: string;
  steps: ApprovalStep[];
  current_step: number | null;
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
  recent: { at: string; actor_label: string; summary: string; process_code: string }[];
}

export interface DiffTask {
  task_id: string;
  name: string;
  bpmn_type: string;
  lane: string;
  parent_name: string;
}

export interface VersionDiff {
  base: { id: number; label: string; status: string; tasks: number; lanes: number };
  target: { id: number; label: string; status: string; tasks: number; lanes: number };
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
