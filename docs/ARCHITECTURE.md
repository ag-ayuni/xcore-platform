# Architecture

## 1. Context

```
            ┌──────────── browser (React SPA) ─────────────┐
            │  same origin: https://processhub.example.com       │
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
| `governance` | Multi-step approvals, audit API | `ApprovalWorkflow`, `ApprovalRequest`, `ApprovalStep`, `workflows.py` (which one), `chain.py` (who decides), `services.decide` |

Dependency direction: `core ← accounts, hcm ← processes ← governance`.
Views are thin; business rules live in `services.py` / `access.py` / `chain.py` so they are unit-testable
and reusable from management commands or a future message consumer.

## 3. Domain rules implemented

**Process hierarchy.** L1 function → L2 sub-function → L3 process → L4 activity → L5 task (v3.0: the domain
level is gone; domains are an L3 attribute). The serializer enforces that an L*n* node sits under an L*n-1* node
and that L1 nodes are roots. Codes follow System settings → Codes (process: SubFunction-Function-NN-NNN). The
initial index (20 functions, 99 sub-functions, the job architecture, domains and entities) and the process packs
come from `fixtures/reference/` and are loaded by `load_process_index` (idempotent, run on start).

**Process Data Bank.** `fixtures/reference/process_bank.json` holds the 1,212 processes of the trusted workbook.
`processes/process_bank.py` applies an edition once (`LibrarySource` keeps its checksum) with bulk writes, in under a second, and
decides only about the fields in `FIELDS`. The data is that
of the workbook, cell by cell; texts are stored as written and read as steps by `activity_list.py`, which *Start detailing* uses too.
Where the workbook uses a code twice (PDM), the function has the key `PDM~1` and is shown as PDM (`shown_code`, `lib/codes.ts`).

**Process profile and prioritization.** `standard.PROFILE` lists the 42 attributes of the process profile with their
Mandatory / Recommended flag, definition, format and example; calculated columns (function, sub-function,
prioritization score, state, version, status, last status date) are derived. `scoring.py` holds the ten
criteria and weights: score = Σ(score × weight) / (5 × Σ weight); processes are ranked by it.

**Versions.** Each L3 process has As-Is and To-Be BPMN 2.0 models. Life cycle: Draft → In review →
Approved → Retired. Only one open draft per kind. Only drafts can be edited or discarded. Approving a
version retires the previously approved version of the same kind; approving a To-Be re-syncs the L4
activities (new tasks are added, names/lanes/types refreshed, removed tasks flagged `in_current_model =
false`, enrichment kept).

**Activities.** Identity (id, name, BPMN type, lane, sub-process) comes from the model. System,
automation, traceability, steps and data are maintained in the Process Hub. BPMN `serviceTask`, `scriptTask`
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

**Maker-checker with approval workflows.** A Modeler submits a draft As-Is / To-Be version (status
*In review*). `governance/chain.py` copies the steps of the chosen `ApprovalWorkflow` into `ApprovalStep` rows; the approver of a
step holds an Approver grant exactly on that ancestor (global approvers may act on any step when allowed).
Levels without an approver are skipped; if all are, a single *any approver* step is used. The submitter can
never decide; by default each step needs a different person. Rejection needs a reason, cancels the
remaining steps and returns the version to Draft. Exactly one pending request per version.

**Reference data and settings.** `ReferenceItem` lists (systems, criticality, document types, process
categories, control types, external parties) validate the matching fields when a list is non-empty.
`SystemSetting` is a JSON singleton merged over `config.DEFAULTS`, read once per request.

## 4. API conventions

- Base path `/api/v1/`; OpenAPI schema at `/api/v1/schema/`, Swagger UI at `/api/v1/docs/` (signed-in only).
- JSON only. Lists are unpaginated unless `?page=` is passed (`page_size` ≤ 500).
- Filtering with query parameters (`?process__code=15-030&automation=Automated`), `?search=` on text.
- Natural keys in URLs where users think in codes: `/processes/nodes/15-030/`.
- Errors always use one envelope: `{"error": {"code": "...", "message": "...", "details": {...}}}`.
  Validation → 400, unauthenticated → 403/401, business-rule conflict (`DomainError`) → 409.

**Progress of long actions.** `POST system/backups/`, `system/backups/{id}/restore/` and `processes/workbook/` answer line by line
(NDJSON) when the request has the header `X-Progress: 1`: `{"step", "done", "total", "percent"}` while they work, then `{"result": …}` or
`{"error": …}`. The work is a generator of `Step`s (`core/progress.py`); commands and other API clients run the same code to its end with
`drain`. The answer itself carries the progress, because a restore locks the tables: a second request for a status would wait as well. When
the browser goes away the work is still finished.

Main endpoints:

| Area | Endpoints |
|---|---|
| Auth | `GET auth/csrf/` · `POST auth/login/` · `POST auth/logout/` · `GET auth/me/` |
| Library | `processes/nodes/` (POST creates a child; a new L3 gets a To-Be v1.0 starter draft) (+ `tree/`, `index/`, `{code}/access/`, `quality/`, `sod/`, `history/`) · `processes/versions/` (+ `compare/?a=&b=`, `new-draft/`, `model/`, `submit/`, `export/`, `parsed/`) · `processes/activities/` (+ `heatmap/`) · `processes/lanes/` · `processes/risks/` · `processes/documents/` · `processes/search/` |
| Organization | `processes/nodes/organization/` — units, domains, functions, sub-functions and processes in use, limited to what the person can see |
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
- Routes are lazy-loaded; bpmn-js is split into its own chunk.
- Waiting has one design, `components/Loading.tsx` with `styles/loading.css`: `Loading` (outline of a page, by shape), `Spinner`,
  `JobProgress`, `ActivityBar`, `Splash` (its look is in `index.html`, before any script). A button at work has `aria-busy`. New pages use
  `Loading` with the shape of their content and `ErrorBox` with `onRetry`.
- `components/FilterPanel.tsx` is the card for a list with many filters (search, order, columns of filters, what is chosen); a list with
  two or three filters keeps the plain `toolbar`. `components/Pager.tsx` pages any list.
- Guided Journeys (`pages/journeys/`): a step is a picture drawn from the second it has reached. The screens come from `kit.tsx`, which uses
  the parts and styles of the application itself; `styles/journeyScreens.css` only gives them a fixed place. Use those parts for new scenes.
- Every list in columns is a `DataTable` with `useTable(id, rows, columns)` (`lib/useTable.ts`, order in `lib/sorting.ts`): sort first, then
  `usePaged(table.rows, n, table.key)`. A column with `sort` sorts by its head. With `remote` the server sorts (`?ordering=`, audit trail).
  Widths are kept in `localStorage`, the order in `sessionStorage`, both by the id. `test/tables.test.tsx` refuses a plain `<table>` in a page.
- The user guide is `pages/guide/content.ts`. `test/guide.test.ts` fails when *What is new* lacks the version, or a link or section is missing.
- Four global themes (Classic light, Desert gold, Azure sky, Dark) as CSS custom properties on `<html data-theme>`.
- No `dangerouslySetInnerHTML` (lint rule). BPMN XML is rendered by bpmn-js as SVG.

## 6. Integration points (next steps)

- **Oracle Fusion HCM**: replace the demo snapshot with a scheduled import (HCM Extracts or REST) into the
  `hcm` app; the tables are already read-only through the API.
- **SSO**: add `mozilla-django-oidc` (Entra ID / Okta) next to session auth; grants from IdP groups.

**Figures of the library.** The overview, the index and the analytics need the quality checks of every process.
`processes/facts.py` keeps the result per process in memory next to a fingerprint of the rows it came from, and works out only
what changed. Rule: a queryset `update()` on process data must set `updated_at`; `tests/test_performance.py` guards this.

**Kept answers.** The tree, the index, the organization, the overview and the data quality check go through `core/answers.py`. One query
reads the *state* of the tables they come from (row counts and the sum of `xmin`, the version number PostgreSQL gives every row); the
answer made for that state and for the access of the person is sent from memory, already compressed. The state is also the `ETag`, so a
browser that has the answer gets `304` without content. There is no expiry and nothing to invalidate, and it holds with any number of
server processes. An answer that depends on something else has to name it (`also`, `personal`).

**Start of a server process.** `gunicorn.conf.py` calls `core/warmup.py` before a new process takes requests: views, settings and the
figures of all processes are ready then.

**Files of the web app.** The build writes a `.br` and a `.gz` beside every script and stylesheet; WhiteNoise and nginx send those. Each
page is a file of its own (`src/routes.ts`), loaded when the pointer reaches its link, and so is the data it shows first.

**Organization structure.** `processes/organization.py` returns flat lists; the tree is built in the browser
(`pages/organization/structure.ts`, without React and tested on its own), because switching the domain level or showing one part
needs no request. A process stands under every business unit and domain it applies to. `OrgChart.tsx` moves cards, lines and view in
one animation loop. With more than 220 cards it draws only those near the visible part; from far away it draws one path for each colour
instead of the cards, so 3,000 cards cost as much as ten. Long lists are set in columns, so that the whole chart has the shape of a
screen.

The filters (location, business unit, function, sub-function, model state) reduce the data before the tree is built (`filterData`), so tiles, search and
image follow by themselves. They live in the page address.

**Enterprise KPI Library.** App `kpis`. `Kpi` is the definition, `KpiFigure` the target and actual of one recorded period. Everything longer is
worked out on request by `rollup.py` (average, total or latest; the target over the same periods as the actual), so nothing has to be
recalculated when a figure changes. `periods.py` knows the calendar. A KPI of a process is a `ProcessMeasure` on the profile and a `Kpi`
in the library; `links.py` keeps the two in step with a signal in one direction and `write_back` in the other. When a KPI leaves the
profile its figures stay, and it is found again by its name. Company KPIs are visible to people with a role on the whole library.

**Models from the TO-BE activities.** `processes/list_model.py` turns a list into the description the model builder uses, and
`generator.py` draws it. *Listed* is one activity per step. *Enhanced* takes the design in `fixtures/reference/designs/scm.txt` while
the list is unchanged from the Process Data Bank, else rules. A new draft never overwrites: the open one becomes *Superseded*.
`services.new_draft` and `services.discard` move the activities and tasks to the version that is worked on (`exact=True`).
`routing.box_size` makes a box as wide and high as its name needs; `roomy.py` does the same for models that are already drawn. `routing.py` gives lines that would run through a shape, a label or another line a better route; the rest of the drawing stays.

**Data quality.** `processes/data_quality.py` holds the checks; `Corpus` keeps the words of the library with their rarity in memory next
to a fingerprint of the processes. A step is related when enough of its weighted words occur in its process, sub-function or sister
processes. A list counts as misplaced when many lists of the sub-function read like those of others, or two are swapped. `Corpus.fit`
compares the details, model activities and tasks the same way; `_context` puts them together. `overview` gives the percentages of
functions and sub-functions. It reads only.

**Several server processes.** Nothing that must be consistent is kept in the memory of one process: settings are read once per
request, sessions and lock-outs are in the database. Rate limits are counted per server process.
