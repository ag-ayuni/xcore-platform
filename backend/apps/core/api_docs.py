"""
The API reference: every endpoint gets a plain summary, the group it belongs to and who may call it.

``describe`` runs as a drf-spectacular post-processing hook, so the OpenAPI schema (``/api/v1/schema/``), the
interactive docs (``/api/v1/docs/``) and the *API reference* of the user guide all read the same text.
"""

from __future__ import annotations

import re

AUTH = "Authentication & tokens"
INDEX = "Process Index & Repository"
MODELS = "Models & versions"
DETAIL = "Activities (L4) & tasks (L5)"
PROFILE = "Roles, KPIs, risks & documents"
KPI = "Enterprise KPI Library"
GOV = "Approvals & audit"
REF = "Reference data & HCM"
ADMIN = "Administration"
APP = "Browser application"

TAGS: list[tuple[str, str]] = [
    (AUTH, "Get, inspect and revoke API tokens; API access accounts; users and access grants."),
    (INDEX, "Functions (L1), sub-functions (L2) and processes (L3): the index, the tree, the process profile, quality."),
    (MODELS, "BPMN 2.0 models: As-Is / To-Be versions, drafts, submit, compare, export; model builder and generator."),
    (DETAIL, "L4 activities and L5 tasks of a process."),
    (PROFILE, "Swimlanes (roles), KPIs and SLAs, risks and documents of a process."),
    (KPI, "The KPI library: definitions, targets and actuals per period, roll-up to quarters, half-years and years, Excel."),
    (GOV, "Approval requests and decisions; the audit trail."),
    (REF, "Reference lists (systems, domains, entities …) and the HCM data (job families, jobs, employees)."),
    (ADMIN, "System settings, backups, adoption & usage, system information."),
    (APP, "Used by the browser application itself (sign-in, page tracking). Not needed by other systems."),
]

ANY = "Everyone signed in (within their access)"
READ = "Everyone signed in reads (within their access); modelers of the scope change"
MODELER = "Modelers of the process scope"
APPROVER = "Approvers of the step"
ADMINS = "Administrators"

# (method or "*", path regex after /api/v1, tag, summary, who)
RULES: list[tuple[str, str, str, str, str]] = [
    # ---- authentication & tokens
    ("POST", r"auth/token/$", AUTH, "Get a token with the API account's username and password (valid 90 days)", "API access accounts"),
    ("GET", r"auth/token/info/$", AUTH, "The account, token and access grants of the token in use", "API access accounts"),
    ("POST", r"auth/token/revoke/$", AUTH, "Revoke the token in use", "API access accounts"),
    ("GET", r"auth/api-clients/$", AUTH, "List the API access accounts and their tokens", ADMINS),
    ("POST", r"auth/api-clients/$", AUTH, "Create an API access account (username, password, grants) and its first token", ADMINS),
    ("GET", r"auth/api-clients/\{id\}/$", AUTH, "One API access account", ADMINS),
    ("PATCH", r"auth/api-clients/\{id\}/$", AUTH, "Change an API access account (name, password, grants, disable)", ADMINS),
    ("DELETE", r"auth/api-clients/\{id\}/$", AUTH, "Delete an API access account and its tokens", ADMINS),
    ("POST", r"auth/api-clients/\{id\}/tokens/$", AUTH, "Generate a new token for an API access account (shown once)", ADMINS),
    ("POST", r"auth/api-clients/.*/revoke/$", AUTH, "Revoke one token of an API access account", ADMINS),
    ("GET", r"auth/users/$", AUTH, "List users with their access grants", ADMINS),
    ("POST", r"auth/users/$", AUTH, "Create a user with access grants", ADMINS),
    ("GET", r"auth/users/\{id\}/$", AUTH, "One user with access grants", ADMINS),
    ("PATCH", r"auth/users/\{id\}/$", AUTH, "Change a user (grants, administrator, active)", ADMINS),
    ("POST", r"auth/grants/$", AUTH, "Grant a role (viewer, modeler, approver) on a function, sub-function or process", ADMINS),
    ("DELETE", r"auth/grants/\{id\}/$", AUTH, "Remove an access grant", ADMINS),
    ("GET", r"auth/me/$", APP, "The signed-in user, role and permissions", ANY),
    ("GET", r"auth/csrf/$", APP, "Set the CSRF cookie for the sign-in form", "Anyone"),
    ("POST", r"auth/login/$", APP, "Sign in to the browser application", "People (not API accounts)"),
    ("POST", r"auth/logout/$", APP, "Sign out of the browser application", ANY),
    # ---- index & repository
    (
        "GET",
        r"processes/nodes/organization/$",
        INDEX,
        "Business units, domains, functions, sub-functions and processes for the organization chart",
        ANY,
    ),
    ("GET", r"processes/nodes/index/$", INDEX, "The Business Process Index: every L3 process you can see with its profile and status", ANY),
    ("GET", r"processes/nodes/tree/$", INDEX, "Functions, sub-functions and processes as a flat list (nest by parent)", ANY),
    (
        "GET",
        r"processes/nodes/l3-template/$",
        INDEX,
        "The process profile: attributes, definitions, required / recommended, scoring criteria",
        ANY,
    ),
    ("GET", r"processes/nodes/$", INDEX, "List functions, sub-functions and processes (filters: level, parent__code, status, search)", ANY),
    ("POST", r"processes/nodes/$", INDEX, "Add a function, sub-function or process", MODELER),
    ("GET", r"processes/nodes/\{code\}/$", INDEX, "One node by code, with its process profile", ANY),
    ("PUT", r"processes/nodes/\{code\}/$", INDEX, "Replace the profile of a node", MODELER),
    ("PATCH", r"processes/nodes/\{code\}/$", INDEX, "Change fields of the profile of a node", MODELER),
    ("DELETE", r"processes/nodes/\{code\}/$", INDEX, "Delete a node without children and versions", MODELER),
    ("GET", r"processes/nodes/\{code\}/access/$", INDEX, "Who can model, approve and view a node", ANY),
    ("GET", r"processes/nodes/\{code\}/history/$", INDEX, "The change history of a node", ANY),
    ("GET", r"processes/nodes/data-quality/$", INDEX, "The data quality percentage of every function and sub-function", ANY),
    (
        "GET",
        r"processes/nodes/\{code\}/data-quality/$",
        INDEX,
        "Data quality check of a process, or of all processes of a function or sub-function",
        ANY,
    ),
    ("GET", r"processes/nodes/\{code\}/data-quality/excel/$", INDEX, "The data quality check as an Excel report", ANY),
    ("GET", r"processes/nodes/\{code\}/quality/$", INDEX, "The quality checks of a process (L3, L4, L5, model)", ANY),
    ("GET", r"processes/nodes/\{code\}/sod/$", INDEX, "Segregation-of-duties check of a process", ANY),
    ("GET", r"processes/templates/choices/$", INDEX, "The SOP templates to choose from, and the placeholders of a Word template", ANY),
    ("GET", r"processes/templates/starter/$", INDEX, "A Word template to adapt, with every placeholder", ADMINS),
    ("GET", r"processes/templates/\{id\}/download/$", INDEX, "An uploaded Word template", ADMINS),
    ("GET", r"processes/templates/", INDEX, "The uploaded Word templates for SOPs", ANY),
    ("*", r"processes/templates/", INDEX, "Maintain the Word templates for SOPs", ADMINS),
    ("GET", r"processes/nodes/\{code\}/sop-check/$", INDEX, "What the SOP of a process would leave open", ANY),
    (
        "POST",
        r"processes/nodes/\{code\}/sop/$",
        INDEX,
        "Generate the Standard Operating Procedure (Word) of a process; optional diagram image",
        ANY,
    ),
    (
        "POST",
        r"processes/nodes/\{code\}/copy/$",
        INDEX,
        "Copy a process as a new one (profile, roles, model, activities, tasks …)",
        MODELER,
    ),
    (
        "GET",
        r"processes/nodes/\{code\}/model-from-list/$",
        MODELS,
        "The model that the TO-BE activities give (?style=listed or enhanced), without saving",
        ANY,
    ),
    (
        "POST",
        r"processes/nodes/\{code\}/model-from-list/$",
        MODELS,
        "Generate a To-Be draft from the TO-BE activities: listed, enhanced or both; an open draft is kept as an earlier version",
        MODELER,
    ),
    (
        "POST",
        r"processes/nodes/\{code\}/start-detailing/$",
        DETAIL,
        "Start the L4 / L5 detailing: To-Be v1.0 draft with the first role, activity and task",
        MODELER,
    ),
    ("GET", r"processes/search/$", INDEX, "Search the library (?q=)", ANY),
    ("GET", r"processes/workbook/$", INDEX, "Download the process register (Excel) with the processes you can see", ANY),
    (
        "POST",
        r"processes/workbook/$",
        INDEX,
        "Import the process register (Excel); ?dry_run=1 checks without saving, X-Progress: 1 tells the progress",
        MODELER,
    ),
    # ---- enterprise KPIs
    ("GET", r"kpis/board/$", KPI, "Actual, target and attainment of the KPIs per month, quarter, half-year or year", ANY),
    ("GET", r"kpis/workbook/$", KPI, "Download the KPI library with its figures (Excel)", ANY),
    ("POST", r"kpis/workbook/$", KPI, "Import KPIs and figures (Excel); ?dry_run=1 checks without saving", MODELER),
    ("DELETE", r"kpis/sample/$", KPI, "Remove the marked sample figures of an earlier version", ADMINS),
    ("GET", r"kpis/\{code\}/figures/$", KPI, "The recorded targets and actuals of a KPI", ANY),
    ("PUT", r"kpis/\{code\}/figures/$", KPI, "Write targets and actuals of some periods; other periods stay as they are", MODELER),
    ("GET", r"kpis/$", KPI, "List the KPIs you can see (company KPIs: access to the whole library)", ANY),
    ("POST", r"kpis/$", KPI, "Add a KPI for the company, a function, a sub-function or a process", MODELER),
    ("GET", r"kpis/\{code\}/$", KPI, "One KPI by code", ANY),
    ("*", r"kpis/\{code\}/$", KPI, "Change or delete a KPI; a KPI of a process changes on its profile too", MODELER),
    # ---- models & versions
    ("GET", r"processes/versions/$", MODELS, "List model versions (filters: process__code, kind, status)", ANY),
    ("POST", r"processes/versions/$", MODELS, "Add a model version (As-Is or To-Be draft) with its BPMN XML", MODELER),
    ("GET", r"processes/versions/\{id\}/$", MODELS, "One model version with its BPMN XML", ANY),
    ("DELETE", r"processes/versions/\{id\}/$", MODELS, "Delete a draft", MODELER),
    ("PUT", r"processes/versions/\{id\}/model/$", MODELS, "Save the BPMN XML of a draft", MODELER),
    (
        "POST",
        r"processes/versions/\{id\}/new-draft/$",
        MODELS,
        "Start a new draft from a version; an open draft is kept as an earlier version",
        MODELER,
    ),
    ("POST", r"processes/versions/\{id\}/submit/$", MODELS, "Submit a draft for approval", MODELER),
    (
        "GET",
        r"processes/versions/\{id\}/export/$",
        MODELS,
        "Download the BPMN 2.0 file (?metadata=1 embeds the activity and task details)",
        ANY,
    ),
    ("GET", r"processes/versions/\{id\}/parsed/$", MODELS, "Activities and lanes found in a model", ANY),
    (
        "POST",
        r"processes/versions/task-view/$",
        MODELS,
        "The Tasks (L5) view of a model: tasks in place of activities (nothing is saved)",
        ANY,
    ),
    (
        "POST",
        r"processes/versions/read-file/$",
        MODELS,
        "Read a model file of any tool (BPMN 2.0 or Visio) and report what to check (nothing is saved)",
        MODELER,
    ),
    (
        "POST",
        r"processes/versions/convert-visio/$",
        MODELS,
        "Read a Visio drawing (.vsdx) as BPMN 2.0, page by page (nothing is saved; save it as a model version)",
        MODELER,
    ),
    ("GET", r"processes/versions/compare/$", MODELS, "Compare two versions of a process (?a=&b=)", ANY),
    ("GET", r"processes/nodes/\{code\}/model-spec/$", MODELS, "The process as roles, activities and tasks (model builder input)", ANY),
    (
        "POST",
        r"processes/nodes/\{code\}/generate-model/$",
        MODELS,
        "Generate the BPMN model from roles, activities and tasks (?check_only=1 previews)",
        MODELER,
    ),
    ("GET", r"processes/nodes/\{code\}/builder-template/$", MODELS, "Download the model builder template (Excel) of a process", ANY),
    ("POST", r"processes/nodes/\{code\}/builder-import/$", MODELS, "Import the model builder template and generate the model", MODELER),
    # ---- activities & tasks
    ("GET", r"processes/activities/$", DETAIL, "List L4 activities (filters: process__code, lane, in_current_model)", ANY),
    ("GET", r"processes/activities/heatmap/$", DETAIL, "Automation and traceability of the activities", ANY),
    ("GET", r"processes/activities/\{id\}/$", DETAIL, "One L4 activity with its details", ANY),
    ("PUT", r"processes/activities/\{id\}/$", DETAIL, "Replace the details of an activity (names come from the model)", MODELER),
    ("PATCH", r"processes/activities/\{id\}/$", DETAIL, "Change details of an activity", MODELER),
    ("GET", r"processes/tasks/$", DETAIL, "List L5 tasks (filter: activity)", ANY),
    ("POST", r"processes/tasks/$", DETAIL, "Add an L5 task to an activity", MODELER),
    ("POST", r"processes/tasks/reorder/$", DETAIL, "Reorder the tasks of an activity", MODELER),
    ("GET", r"processes/tasks/\{id\}/$", DETAIL, "One L5 task", ANY),
    ("PUT", r"processes/tasks/\{id\}/$", DETAIL, "Replace an L5 task", MODELER),
    ("PATCH", r"processes/tasks/\{id\}/$", DETAIL, "Change an L5 task", MODELER),
    ("DELETE", r"processes/tasks/\{id\}/$", DETAIL, "Delete an L5 task", MODELER),
    # ---- roles, KPIs, risks, documents
    ("*", r"processes/lanes/", PROFILE, "Swimlanes (roles) of a process and their sub job family", READ),
    ("*", r"processes/measures/", PROFILE, "KPIs and SLAs of a process", READ),
    ("*", r"processes/risks/", PROFILE, "Risks and controls of a process", READ),
    ("*", r"processes/documents/", PROFILE, "Documents and links of a process", READ),
    # ---- governance
    ("GET", r"governance/approvals/$", GOV, "Approval requests you can see (?for_me=1: waiting for you)", ANY),
    ("GET", r"governance/approvals/stats/$", GOV, "Counts of approval requests by status", ANY),
    ("GET", r"governance/approvals/\{id\}/$", GOV, "One approval request with its steps", ANY),
    ("GET", r"governance/approvals/\{id\}/context/$", GOV, "What changed against the live model, and the quality checks", ANY),
    ("POST", r"governance/approvals/\{id\}/approve/$", GOV, "Approve the current step (with a comment)", APPROVER),
    ("POST", r"governance/approvals/\{id\}/reject/$", GOV, "Reject the current step (comment required)", APPROVER),
    ("POST", r"governance/approvals/\{id\}/withdraw/$", GOV, "Withdraw a request you submitted", "The submitter"),
    ("GET", r"governance/workflows/$", GOV, "The approval workflows with their steps", ANY),
    (
        "GET",
        r"governance/workflows/options/$",
        GOV,
        "Workflows a version can be submitted with, and who decides",
        "Modelers of the process",
    ),
    ("GET", r"governance/workflows/people/$", GOV, "Users who can be named in a step", ADMINS),
    ("POST", r"governance/workflows/preview/$", GOV, "Try steps on a process without saving", ADMINS),
    ("GET", r"governance/workflows/\{id\}/$", GOV, "One approval workflow", ANY),
    ("*", r"governance/workflows/", GOV, "Maintain approval workflows", ADMINS),
    ("GET", r"governance/audit/", GOV, "The audit trail (who changed what, when)", ADMINS),
    # ---- reference & HCM
    ("GET", r"reference/items/", REF, "Reference lists (?category=system|domain|entity|…)", ANY),
    ("*", r"reference/items/", REF, "Maintain reference lists", ADMINS),
    ("GET", r"reference-categories/$", REF, "The reference list categories", ANY),
    ("GET", r"hcm/", REF, "HCM data: business units, job families, sub job families, jobs, employees (IDs only)", ANY),
    ("*", r"hcm/", REF, "Maintain HCM data", ADMINS),
    # ---- administration
    ("GET", r"settings/$", ADMIN, "System settings (code rules, modelling standard, approvals)", ANY),
    ("PUT", r"settings/$", ADMIN, "Change the system settings", ADMINS),
    ("GET", r"notifications/email/$", ADMIN, "The e-mail settings (never the password)", ADMINS),
    ("PUT", r"notifications/email/$", ADMIN, "Change the e-mail settings", ADMINS),
    ("POST", r"notifications/email/test/$", ADMIN, "Try the e-mail settings and report every step", ADMINS),
    ("GET", r"notifications/email/log/$", ADMIN, "The last notification e-mails with their result", ADMINS),
    ("POST", r"notifications/email/log/.*/again/$", ADMIN, "Send one failed notification e-mail again", ADMINS),
    ("GET", r"system-info/$", ADMIN, "Version, database and environment facts", ADMINS),
    ("*", r"system/backups/", ADMIN, "Backups: create, download, upload and restore (X-Progress: 1 tells the progress)", ADMINS),
    ("GET", r"usage/analytics/$", ADMIN, "Adoption & usage analytics (?days=7|30|90|180)", ADMINS),
    ("POST", r"usage/track/$", APP, "Count a page view of the signed-in person", ANY),
    ("GET", r"overview/$", INDEX, "Landing-page figures for what you can see", ANY),
    ("GET", r"health/$", ADMIN, "Health check for load balancers (no sign-in)", "Anyone"),
]

SUMMARY_VERB = {"GET": "Read", "POST": "Add", "PUT": "Replace", "PATCH": "Change", "DELETE": "Delete"}


def lookup(method: str, path: str) -> tuple[str, str, str] | None:
    """(tag, summary, who) of an endpoint; ``path`` like /api/v1/processes/nodes/{code}/."""
    rel = path.split("/api/v1/", 1)[-1]
    for m, rx, tag, summary, who in RULES:
        if m in (method, "*") and re.match(rx, rel):
            if m == "*" and method != "GET" and who == READ:
                who = MODELER
            if m == "*" and method != "GET":
                summary = f"{SUMMARY_VERB.get(method, method)} — {summary[0].lower()}{summary[1:]}"
            return tag, summary, who
    return None


def describe(result, generator, request, public):
    """drf-spectacular post-processing hook: summaries, groups and 'who can call it' on every operation."""
    for path, ops in result.get("paths", {}).items():
        for method, op in ops.items():
            if not isinstance(op, dict) or method.upper() not in SUMMARY_VERB:
                continue
            found = lookup(method.upper(), path)
            if not found:
                continue
            tag, summary, who = found
            op["tags"] = [tag]
            op["summary"] = summary
            op["description"] = f"{summary}.\n\n**Who can call it:** {who}."
            op["x-who"] = who
    result["tags"] = [{"name": n, "description": d} for n, d in TAGS]
    return result
