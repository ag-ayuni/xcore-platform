# Architecture

## 1. Context

```
            ┌──────────── browser (React SPA) ─────────────┐
            │  same origin: https://xcore.example.com       │
            └──────────────┬────────────────────────────────┘
                           │  HTTPS (TLS at load balancer / ingress)
                  ┌────────▼────────┐
                  │  nginx (web)    │  static SPA · CSP & security headers · /api proxy · login rate limit
                  └────────┬────────┘
                           │ http (internal network)
                  ┌────────▼────────┐
                  │ Django + DRF    │  gunicorn · session auth + CSRF · RBAC · audit · OpenAPI
                  └────────┬────────┘
                           │
                  ┌────────▼────────┐        nightly sync (future connector)
                  │ PostgreSQL 16   │ ◄──────────────────────────── Oracle Fusion HCM
                  └─────────────────┘
```

The SPA and the API share one origin, so the session cookie can stay `HttpOnly` + `SameSite=Lax` and no
CORS is needed. Containers run as non-root, read-only, with all Linux capabilities dropped.

### Deployment variants

| Variant | Files | Topology |
|---|---|---|
| Docker Compose (on-premises / VM) | `docker-compose.yml`, `backend/Dockerfile`, `frontend/Dockerfile` | nginx (SPA + security headers + `/api` proxy) → gunicorn/Django → PostgreSQL |
| Render (PaaS, native runtimes: `ayn-xcore-bpmn-platform` + `ayn-xcore-bpmn-db`) | `render.yaml`, `render-build.sh`, `render-start.sh` | Render edge (TLS) → native Python web service: gunicorn/Django serving the API **and** the built SPA (WhiteNoise) → Render PostgreSQL |

## 2. Backend modules (Django apps)

| App | Responsibility | Key objects |
|---|---|---|
| `core` | Cross-cutting: audit trail, permissions, error envelope, request id, health, overview, **reference data**, **system settings**, demo loader | `AuditEntry`, `ReferenceItem`, `SystemSetting`, `config.get_settings()`, `DomainError` |
| `accounts` | Login identity, administrator flag, grants API | `User(role = member/admin)` |
| `hcm` | Job architecture lists (admin-maintained until the Fusion HCM sync) | `BusinessUnit`, `JobFamily`, `SubJobFamily`, `Job`, `Employee` |
| `processes` | Process Repository and Index, **access model** | `ProcessNode` (L1–L3, process profile attributes), `scoring.py`, `process_index.py`, `ProcessVersion` (BPMN XML), `Activity` (L4), `Lane`, `Risk`, `ProcessDocument`, `AccessGrant`, `access.py` |
| `governance` | Multi-step approvals, audit API | `ApprovalRequest`, `ApprovalStep`, `chain.py`, `services.decide` |

Dependency direction: `core ← accounts, hcm ← processes ← governance`.
Views are thin; business rules live in `services.py` / `access.py` / `chain.py` so they are unit-testable
and reusable from management commands or a future message consumer.

## 3. Domain rules implemented

**Process hierarchy.** L1 function → L2 sub-function → L3 process → L4 activity → L5 task (v3.0: the domain
level is gone; domains are an L3 attribute). The serializer enforces that an L*n* node sits under an L*n-1* node
and that L1 nodes are roots. Codes follow System settings → Codes (process: SubFunction-Function-NN-NNN). The
initial index (20 functions, 99 sub-functions, the job architecture, domains and entities) and the process packs
come from `fixtures/reference/` and are loaded by `load_process_index` (idempotent, run on start).

**Process profile and prioritization.** `standard.PROFILE` lists the 40 attributes of the process profile with their
Mandatory / Recommended flag, definition, format and example; calculated columns (function, sub-function,
prioritization score, state, version, status, last status date) are derived. `scoring.py` holds the ten
criteria and weights: score = Σ(score × weight) / (5 × Σ weight); processes are ranked by it.

**Versions.** Each L3 process has As-Is and To-Be BPMN 2.0 models. Life cycle: Draft → In review →
Approved → Retired. Only one open draft per kind. Only drafts can be edited or discarded. Approving a
version retires the previously approved version of the same kind; approving a To-Be re-syncs the L4
activities (new tasks are added, names/lanes/types refreshed, removed tasks flagged `in_current_model =
false`, enrichment kept).

**Activities.** Identity (id, name, BPMN type, lane, sub-process) comes from the model. System,
automation, traceability, steps and data are maintained in X-Core. BPMN `serviceTask`, `scriptTask`
and `businessRuleTask` are always *Automated*; `manualTask` is always *Manual*.

**Lanes = sub job families.** Every lane maps to an Oracle Fusion HCM sub job family (or is an external
party). Every employee carries a mandatory sub job family, which belongs by default to its job family —
so activities and tasks cascade to people without jobs or positions. The accountable process owner
is a job (`owner_job`).

**Segregation of duties.** Rules in `settings.XCORE["SOD_RULES"]`, e.g. *Release PO* (T-030-02) and
*3-way match* (T-030-16) must not sit in the same sub job family.

**Modelling standard (L3 / L4 / L5).** `processes/standard.py` holds the L3 profile definition (27
attributes + steward, blocks A–E, required flags), the L3 / L4 / L5 checks and the lifecycle stage.
L4 activities are the tasks of the BPMN model (identity from the model, the ten attributes maintained
here); L5 `Task` rows belong to an activity; `ProcessMeasure` holds KPIs and SLAs. Thresholds come from
`settings.standard`. `processes/workbook.py` exports / imports the standard's Excel template through the
same serializers, so the rules are identical on screen and in Excel.

**Access.** `AccessGrant(user, role, node)` with role Modeler / Approver / Viewer and node = null (the
whole library) or an L1–L2 node. A grant covers the node's subtree; read visibility adds the ancestors.
Administrators (`User.role = admin` or superuser) act with every role. All checks are in
`processes/access.py` and cached per request.

**Maker-checker with an approval chain.** A Modeler submits a draft As-Is / To-Be version (status
*In review*). `governance/chain.py` builds one `ApprovalStep` per level in `approvals.chain`; the approver of a
step holds an Approver grant exactly on that ancestor (global approvers may act on any step when allowed).
Levels without an approver are skipped; if all are, a single *any approver* step is used. The submitter can
never decide; by default each step needs a different person. Rejection needs a reason, cancels the
remaining steps and returns the version to Draft. Exactly one pending request per version.

**Reference data and settings.** `ReferenceItem` lists (systems, criticality, document types, process
categories, control types, external parties) validate the matching fields when a list is non-empty.
`SystemSetting` is a JSON singleton merged over `config.DEFAULTS` and cached for 60 s.

## 4. API conventions

- Base path `/api/v1/`; OpenAPI schema at `/api/v1/schema/`, Swagger UI at `/api/v1/docs/` (signed-in only).
- JSON only. Lists are unpaginated unless `?page=` is passed (`page_size` ≤ 500).
- Filtering with query parameters (`?process__code=15-030&automation=Automated`), `?search=` on text.
- Natural keys in URLs where users think in codes: `/processes/nodes/15-030/`.
- Errors always use one envelope: `{"error": {"code": "...", "message": "...", "details": {...}}}`.
  Validation → 400, unauthenticated → 403/401, business-rule conflict (`DomainError`) → 409.

Main endpoints:

| Area | Endpoints |
|---|---|
| Auth | `GET auth/csrf/` · `POST auth/login/` · `POST auth/logout/` · `GET auth/me/` |
| Library | `processes/nodes/` (POST creates a child; a new L3 gets a To-Be v1.0 starter draft) (+ `tree/`, `index/`, `{code}/access/`, `quality/`, `sod/`, `history/`) · `processes/versions/` (+ `compare/?a=&b=`, `new-draft/`, `model/`, `submit/`, `export/`, `parsed/`) · `processes/activities/` (+ `heatmap/`) · `processes/lanes/` · `processes/risks/` · `processes/documents/` · `processes/search/` |
| Standard | `processes/tasks/` (+ `reorder/`) · `processes/measures/` · `processes/workbook/` (GET export, POST import, `?dry_run=1`) · `processes/nodes/{code}/quality/` |
| Index & access | `processes/nodes/index/` · `processes/nodes/{code}/access/` · `auth/users/` (with `grants_input`) · `auth/grants/` |
| Governance | `governance/approvals/` (`?for_me=1`; + `stats/`, `{id}/context/`, `approve/`, `reject/`, `withdraw/`) · `governance/audit/` |
| Reference & settings | `reference/items/?category=` · `reference-categories/` · `settings/` (GET all, PUT admins) · `system-info/` |
| HCM | `hcm/business-units/` · `hcm/job-families/` · `hcm/sub-job-families/` · `hcm/jobs/` · `hcm/employees/` |
| Ops | `health/` (public) · `overview/` |

## 5. Frontend

- React 18 + TypeScript (strict) + Vite; React Router; TanStack Query for server state (no global store).
- `src/api/client.ts` is the only place that talks HTTP: same-origin, CSRF header on unsafe methods,
  normalised errors. Pages use typed hooks from `src/api/hooks.ts`.
- Routes are lazy-loaded; bpmn-js and React Flow are split into their own chunks.
- Four global themes (Classic light, Desert gold, Azure sky, Dark) as CSS custom properties on `<html data-theme>`.
- No `dangerouslySetInnerHTML` (lint rule). BPMN XML is rendered by bpmn-js as SVG.

## 6. Integration points (next steps)

- **Oracle Fusion HCM**: replace the demo snapshot with a scheduled import (HCM Extracts or REST) into the
  `hcm` app; the tables are already read-only through the API.
- **SSO**: add `mozilla-django-oidc` (Entra ID / Okta) next to session auth; grants from IdP groups.
