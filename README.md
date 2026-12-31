# Business Process Hub

**Version 3.32.0** — see [CHANGELOG.md](CHANGELOG.md).

**Business Process Hub — Business Process Index & Governance for Al-Ayuni.** One governed place for the company's
business processes: the **Process Index**, the **Process Repository** with approved **As-Is** and
**To-Be** models, **multi-level approvals**, **access by function / sub-function**, plus the
**reference data** and **system settings** the whole application uses.

| Area | What you get |
|---|---|
| **Overview** | Dashboard built around the process journey: *my work*, profiles complete / detailing started / approved To-Be, the journey (index → profile complete → detailing → in review → approved To-Be), coverage by function (table with bars, in pages), profile completeness, activity and process automation, and approvals. |
| **Lists** | Every list in columns sorts by its heads (all rows, not only the page) and has borders that can be moved, remembered per list in the browser; lists shown as cards have *Sort by*. |
| **Process tabs** | A process opens on **Process Details** (the process profile and where its detailing stands), then **Quality** and **Versions**. **Start detailing (L4 & L5)** — in the Process Details, the header or next to the process in the tree — creates the To-Be v1.0 draft with an initial model (trigger → first activity in its swimlane → outcome) and the first task, and adds the **Activities (L4) & Tasks (L5)** tab (roles / swimlanes, activities, tasks) and the **Model** tab. |
| **Business Process Index** | The Al-Ayuni index: **20 L1 functions** (numbered) and **99 L2 sub-functions** with the job family that executes each. Filterable list of every L3 process you can see: function › sub-function, owner and SME, applicable entities, **prioritization score**, approved As-Is and To-Be versions, open drafts / reviews, activity and task counts, profile completeness. Search, sort and eight filters in one card (function, sub-function, job family, sub-job family, entity, models, profile, stage), with what is chosen in sight. CSV export. |
| **Models from the TO-BE activities** | *Generate model* draws the L4 / L5 To-Be draft of a process from its list, as listed, enhanced or both to compare; *Generate models* does it for a function or sub-function (`GET/POST …/nodes/{code}/model-from-list/`). An open draft is kept as an earlier version. The 82 processes of Supply Chain Management start with a v1.0 (as listed) and a v1.1 (enhanced, `fixtures/reference/designs/scm.txt`). |
| **Data quality check** | *Check data quality* on every function, sub-function and process: 23 checks for completeness, validity, relevance, uniqueness, consistency and integrity; whether TO-BE activities, process details, model and tasks belong together; percentages per function and sub-function with a ranking chart (`nodes/data-quality/`), and an Excel report (`…/data-quality/`, `…/data-quality/excel/`). It changes nothing. |
| **SOP templates** | *Full SOP*, *Short procedure*, *Work instruction*, and uploaded Word templates of the organization with placeholders (`/processes/templates/`). |
| **SOP generator** | *Generate SOP* on any process: a Standard Operating Procedure in Word, laid out as ISO 10013 advises for documented procedures: cover with approvals, document control, revision history, contents, purpose, scope, definitions, references, responsibility and authority, overview with the diagram, procedure (each step says who, where, what to check and what comes next), controls and risks, exceptions, measures, records, review, task diagrams. *DRAFT* on every page until the model is approved; open points are marked *To be completed* and listed beforehand (`POST /processes/nodes/{code}/sop/`, `GET …/sop-check/`). |
| **Copy process** | Full copy of an L3 process as a new one to adapt: profile, roles, To-Be model, every activity with its details and tasks, and optionally the As-Is model, KPIs / SLAs, risks, documents and links; the copy's models are v1.0 drafts (`POST /processes/nodes/{code}/copy/`). |
| **Model ⇄ activities sync** | The To-Be draft model and the L4 activities / L5 tasks are kept in step both ways: diagram edits update the activity details and tasks; Activities-tab, Details-panel, Excel and model-builder edits are written into the BPMN (documentation + `hub:*` metadata, gateway question, data objects, swimlane names). Saving a stale diagram never undoes details edited meanwhile (`base_xml`). |
| **Two views of the model** | The switch above every BPMN model: **Activities (L4)** — each activity is a box or a sub-process that opens its tasks — or **Tasks (L5)** — the activities are hidden and replaced by their own tasks in one continuous flow, each in the swimlane of its performer. In colour, a frame with number and name stands around the tasks of each activity. The Tasks view is derived from the model (`POST /api/v1/processes/versions/task-view/`), so there is one model to maintain. Both can be exported and used in the SOP. |
| **Organization Structure** | Interactive chart of business units → (domains, on / off) → functions → sub-functions → processes, drawn live from the library: animated opening, drag and zoom, search, details panel, one part only, filters by function, sub-function and onshore / offshore, offshore work in its own colour, top to bottom or left to right, full screen and image export. Filters for location, business unit, model state, function, sub-function, job family and sub-job family in sight beside the chart, with live counts; colours by location or model status; overview map; thousands of cards without delay. Everybody sees only what they have access to. |
| **Enterprise KPI Library** | Library of the KPIs of the company, functions, sub-functions and processes (those on the process profiles are linked, not copied). Target and actual per month, quarter, half-year or year; longer periods are rolled up by average, total or latest figure. One table with target, actuals and status, a page per KPI with chart and figures, Excel template and import, audit trail, API (`/api/v1/kpis/`). No figures are delivered. |
| **Process Repository** | L1 function → L2 sub-function → L3 process → L4 activities → L5 tasks (no domain level — domains are an L3 attribute). Tree with search and inline *add*, and a border that can be moved (drag, double-click to fit the names, keyboard, push to hide); main data with an *As-Is / To-Be at a glance* card; BPMN 2.0 modeler and viewer (bpmn-js) with import / export, compare and *new version*; activities and tasks with their roles / swimlanes (HCM sub job families), quality checklist, versions and history; functions and sub-functions have an **Access** tab showing who can model, approve and view them. |
| **Process Data Bank** | The trusted source of the library comes with the application: 20 functions, 99 sub-functions and 1,212 processes with their job family, sub-job family, applicable entities and domains, max level, applicability in projects, onshore / offshore and TO-BE activities. Applied once per edition; after that the library belongs to its users. A newer workbook: `python manage.py load_process_bank file.xlsx --dry-run`, then without `--dry-run`. *Start detailing* turns the TO-BE activities into the first draft model. |
| **Process profile** | 42 attributes, required / recommended, in eight blocks: Identity (Process ID, name, function, sub-function, description, scope & exclusion), Boundaries (trigger, outcome, previous / next), Ownership (Process SME, Process Owner, job family, sub-job family), Performance (KPIs, SLA, frequency, volume), Applicability (entities HLD / ISB / EQP / PRD, domains, applicable in projects, offshore / onshore, policies), Systems (executing systems, automation level), **Prioritization** (ten 1–5 criteria of the *Scoring Criteria* sheet, weighted score) and Governance (state, version, status, last status date — calculated from the model versions). No L4 detailing until every required field is filled. Previous / next process, executing systems, applicable domains and entities are compact multi-select drop-downs with search. |
| **Modelling standard (L3 · L4 · L5)** | Al-Ayuni *Corporate Process Modelling Standard* built in: the process profile with KPIs and SLAs and linked previous / next processes; **L4 activities** with the ten attributes (sequence, name, role, system, description, input, output, SLA, control point, decision point + exits, hand-off link); **L5 tasks** with the ten attributes (sequence NN.MM, description, performer, system screen, transaction, form, validation rules, evidence retained, escalation rule, frequency). The L3 / L4 / L5 tests and "top checks before you submit" run on every process (Quality tab, Process Index) and block submission while a required check fails. Lifecycle stage per process (Identify → Define L3 → Model L4 → Detail L5 → Review and approve → Publish → Execute and monitor → Improve). |
| **Process register (Excel)** | Download the register — *Read Me, Processes, L4 Activities, L5 Tasks, L3 Checklist, Reference, Scoring Criteria, Lists, Dictionary* — filled with your processes (live score formula, dropdowns), complete it offline and import it back: rows update processes or **create new ones** under their sub-function (validated row by row, all-or-nothing, *Check only* dry run). |
| **Process packs** | `fixtures/reference/processes/*.json` — ready processes with their process profile data, roles, L4 activities, L5 tasks and a BPMN model description. v3.0 ships *Finance · Accounting Management · Accounts payable* (8 processes, standard BPMN models with swimlanes, approval steps and message flows to the supplier / subcontractor, generated on load; every quality check passes). `manage.py load_process_index --refresh-packs` rebuilds pack processes never submitted. |
| **Approvals** | Every As-Is / To-Be version passes an **approval workflow**: named steps decided by the approver of the sub-function, function or library, or by named people (one or all), with days allowed. Administrators keep the workflows; the submitter chooses among those that fit the change class and the place of the process, and sees who will decide. Step timeline, *Waiting for me* queue, ageing and overdue flags, version diff and quality checks, approve / reject with notes, withdraw. Maker-checker enforced on the server. |
| **Users & Access** | Roles **Modeler**, **Approver**, **Viewer** granted on the **whole library** (every function), an L1 **function** or an L2 **sub-function** — any number of grants per user. Ready-made profiles: *Global viewer / modeler / approver*, *Process excellence lead*, *Function lead* (model + approve on the functions you tick), and grants on several functions at once. Grants flow down the tree, so new functions, sub-functions and processes are covered automatically. Users list and an *access by scope* matrix to grant / revoke in one click. |
| **Adoption & usage** | Administrators see who uses the app and how: adoption rate, active users (7 / 30 / 90 / 180 days), daily page views, sign-ins and changes, most used pages, active users by role, what people changed, content adoption (profile complete → detailing → submitted → approved), activity by function, most active and inactive users, API calls per account; CSV export. Counts per person and day, no screen content. |
| **API access** | API accounts for other systems: username + password + access (role × scope), and a secure generated token `xct_…` shown once (only its SHA-256 digest is stored), with expiry, rotation, revocation and *disable*. Calls use `Authorization: Bearer <token>`; `POST /api/v1/auth/token/` exchanges the account's username and password for a new 90-day token; `GET /api/v1/auth/token/info/` and `POST /api/v1/auth/token/revoke/` inspect and revoke the token in use. API accounts never sign in to the browser. Every endpoint is described (summary, group, who can call it) in `/api/v1/docs/`, `/api/v1/schema/` and the user guide chapter *API for other systems* (live reference, examples in curl, PowerShell, Python and Power BI). |
| **Reference data** | Administrator-maintained lists used and validated across the app: executing systems, applicable domains, document types, control types, external parties, task frequencies, and the job architecture (entities / business units, job families, sub job families, jobs). |
| **System settings** | Organization identity, the approval workflows and their rules, SOP templates, modelling rules (complete main data before submit, As-Is before To-Be, who may delete), code formats per level with a live tester, and system information. |
| **Process builder** | Build a process **from lists or on the BPMN diagram — both stay in step**. *Activities & tasks*: add roles (swimlanes), add / insert / rename / reorder / remove L4 activities, pick each activity's role and type from dropdowns, add L5 tasks with a performer dropdown — every change is drawn in the model of the working draft at once (bpmn-js). *Model*: draw, then *Save model* — the activity list and the roles follow. |
| **Model builder** | For people who do not model in BPMN: a step-by-step wizard (start & finish → roles → activities with decisions → tasks → details → preview) or a per-process **Excel template** (Process · Roles · Activities · Tasks, with dropdowns; *Check only* reports problems by sheet / row / column). The Process Hub **generates the BPMN model** — one swimlane per role, activities in order, a gateway per decision — and fills the roles, activities, details and L5 tasks. |
| **BPMN 2.0 notation** | The model builder (wizard and Excel template) generates the full notation: user, service, manual, script, business-rule, send and receive tasks, call activities, collapsed sub-processes; loop and multi-instance markers; start (none / message / timer / signal / conditional), intermediate (timer, message, signal, conditional, escalation, compensation, milestone), boundary (interrupting or not) and end events (message, error, escalation, signal, terminate, compensation); exclusive, inclusive, parallel, event-based and complex gateways with joins; data objects with associations; text annotations; external partner pools with message flows. Saved models read back into the builder. *Model → BPMN 2.0 notation* shows every element and its meaning. |
| **Visio import** | *Import BPMN / Visio* reads a Visio drawing (.vsdx, .vsdm): flowcharts, cross-functional flowcharts (swimlanes, also vertical), the BPMN template and BPMN add-ins. It becomes a BPMN 2.0 model that keeps the arrangement of the drawing, with a preview, a page picker and a list of what to check (`POST /api/v1/processes/versions/convert-visio/`). |
| **BPMN import** | Reads BPMN 2.0 files of any tool and encoding, with a preview and notes before saving; lays out files that hold no diagram; explains files it cannot use (`POST /api/v1/processes/versions/read-file/`). |
| **BPMN import → lists** | A To-Be import fills the lists: tasks → activities (flow order), lanes → roles (auto-mapped to a sub job family of the same name; suppliers / clients external), documentation or text annotations → descriptions, data objects in / out → input / output, a named gateway after an activity → decision and exits; files exported *with details* bring every detail and the L5 tasks. |
| **Roles & swimlanes** | Each role is a swimlane: add, rename (activities, task performers and the HCM mapping follow), map to a sub job family, mark as external party, remove when unused; activity and task counts per role. |
| **User guide** | Built-in guide for every role (*Help → User guide*): step-by-step instructions for every screen, field tables for processes, activities and tasks, modelling and naming rules, approvals, administration, the API for other systems, a **BPMN 2.0 reference** (event matrix, activities, task types, markers, gateways, flows, data, pools and lanes, common mistakes and a rendered example), FAQ and glossary — filterable by role, searchable, printable; *Guide* buttons on every page open the matching section. Content lives in `frontend/src/pages/guide/content.ts`. |
| **Audit trail & sign-in** | Immutable audit of every change and decision; session cookie + CSRF, lockout after repeated failures. |

---

## Quick start (Docker)

Requirements: Docker 24+ with Compose v2.

```bash
git clone https://github.com/<your-org>/business-process-hub.git
cd business-process-hub
cp .env.example .env
# edit .env: set DJANGO_SECRET_KEY, POSTGRES_PASSWORD, XCORE_ADMIN_PASSWORD and (for a demo) XCORE_DEMO_PASSWORD
docker compose build
docker compose up -d
docker compose ps          # wait until db, backend and frontend are "healthy"
```

Open **http://localhost:8080** and sign in as `admin` (or a demo user). To open it from other machines,
add the server name / IP to `DJANGO_ALLOWED_HOSTS` and `http://<server>:8080` to
`DJANGO_CSRF_TRUSTED_ORIGINS` in `.env`, then `docker compose up -d` again.

### Troubleshooting the build

| Symptom | Fix |
|---|---|
| `failed to resolve source metadata for docker.io/docker/dockerfile:1.7 … EOF` | Fixed in v1.4.1 — the Dockerfiles no longer download a BuildKit syntax image. |
| `failed to resolve source metadata for docker.io/library/python…` (or node / nginx / postgres) with `EOF`, `timeout`, `TLS handshake` or `Forbidden` | Your network cannot reach Docker Hub. Set `BASE_REGISTRY=public.ecr.aws/docker/library/` (or `mirror.gcr.io/library/`) in `.env` — the same official images from a mirror — and run `docker compose build` again. |
| Behind a corporate proxy | Configure the proxy in Docker Desktop (Settings → Resources → Proxies) or `~/.docker/config.json` so the build can reach Docker Hub / the mirror, PyPI and npm. |
| `docker compose build` works but the page shows *Bad Request (400)* | Add the host name you browse with to `DJANGO_ALLOWED_HOSTS`. |
| Sign-in returns *CSRF verification failed* | Add the exact browser origin (scheme, host, port) to `DJANGO_CSRF_TRUSTED_ORIGINS`. |

On every start `load_process_index` adds what is missing of the **Business Process Index** (20 functions,
99 sub-functions, 6 domains, 4 entities, 20 job families, 70 sub job families) and of the **process packs**
(the 8 Accounts payable processes, each with a To-Be v1.0 draft model) — it never overwrites changes. The **Process Data Bank** (1,212 processes) is applied
once, on the first start with a new edition: missing processes are added, and the fields the bank holds are corrected on
existing ones; models, activities, tasks, KPIs and every other field stay.

With `XCORE_LOAD_DEMO=true` the procurement demo is added on first start (2 processes with 5 BPMN versions,
11 access grants, 1 pending approval). If `XCORE_DEMO_PASSWORD` is set, eleven demo sign-ins are created
with that password:

| Username | Access | What they do |
|---|---|---|
| `hub.admin` | **Administrator** | everything, plus Users & Access, Reference Data and System Settings |
| `process.lead` | Modeler + Approver · **whole library** | maintains any part of the repository, adds functions, approves any step |
| `global.viewer` | Viewer · **whole library** | reads everything |
| `modeler.procurement` | Modeler · sub-function **PRO** | adds and maintains processes in Procurement Operations; submits versions |
| `approver.procurement` | Approver · sub-function **PRO** | step 1 of the standard workflow for PRO processes |
| `approver.scm` | Approver · function **SCM** | step 2 of the standard workflow for every SCM process |
| `viewer.scm` | Viewer · function **SCM** | reads Supply Chain Management |
| `modeler.construction` | Modeler · function **CCL** | maintains Construction Control and its sub-functions |
| `approver.construction` | Approver · function **CCL** | decides Construction Control submissions (the empty sub-function step is skipped) |
| `modeler.accounting` | Modeler · sub-function **ACM** | maintains the Accounts payable processes |
| `approver.finance` | Approver · function **FIN** | decides Finance submissions |

The demo starts with **To-Be v3.1 of PRO-SCM-15-030** waiting for
`approver.procurement`, then `approver.scm`.

### Access model

| Role | Can |
|---|---|
| **Viewer** | read the repository, index, approvals and audit trail within the scope |
| **Modeler** | create and change nodes below the scope, main data, BPMN models, activities, lanes, risks, documents; submit versions for approval; delete empty nodes (if allowed in settings) |
| **Approver** | decide approval steps at the level where the grant sits (never their own submission); read the scope |
| **Administrator** | a user flag, not a grant: acts with every role and manages users, reference data and settings |

**Scope** is the *whole library* or one function (L1) or sub-function (L2). A grant covers the node and
everything below it; users also see the path above their scope (read-only) for context. Only Modelers on
the whole library and administrators add new L1 functions.

**Approval workflows.** `ApprovalWorkflow` rows hold ordered steps `{level, name, people, rule, due_days}`. On submit the
steps of the chosen workflow are worked out for the process and copied into `ApprovalStep` rows, so later changes never touch a
request under way. `chain.plan()` checks before anything is saved that somebody other than the submitter can decide each step,
and, when nobody may approve twice, that there are enough different people. Workflows set for a process, sub-function or
function replace the general ones there. The chains of earlier versions become workflows during the upgrade.

**Change control.** When submitting, the modeler picks the change class from the standard — *Editorial*
(process SME), *Minor* (process owner), *Major* (owner and SME) or *Structural* (group leader / head of
department). Administrators decide in System settings → Approvals which workflows each class can use (defaults: editorial and
minor → sub-function approver; major → sub-function then function; structural → sub-function, function,
global approver).

### Modelling standard checks

| Level | Required checks (block submission) | Advice |
|---|---|---|
| L3 | every required profile attribute; Process Owner and SME named and different; all ten prioritization criteria scored; KPIs have a target; every high risk (L×I ≥ 10) has a control | name starts with an approved verb; previous and next confirmed; SLA (can be made required) |
| L4 | 5–15 activities; one role per activity; control points read "Control: …"; decisions are questions with exits; controls linked to risks | names are verb + object (no "Step 3", "Click"); description / input / output / system filled; input matches previous output |
| L5 | ≤ 15 tasks per activity; one performer and one system; ≤ 25 words, not starting with click / scroll; evidence for control tasks; escalation where someone can wait | every activity detailed (can be made required); approved imperative verb; each rule stated once |

All thresholds, the verb list and the switches live in System settings → Modelling standard. The demo
process PRO-SCM-15-028 passes every required check; PRO-SCM-15-030 deliberately shows findings (19 activities,
a decision without exits).

**Upgrading from v2.x to v3.0.** `migrate` removes the domain level: L1 functions become the roots, each
process keeps its former domain as *Applicable Domain*, business units become entity codes, outputs become the
outcome, regulatory requirements become *Policies and Regulations*; the attributes that are not in the Final
L3 template are dropped; NN-NNN Process IDs are renumbered SubFunction-Function-NN-NNN (history follows); grants
on a domain are removed (grant the function or the whole library instead); pending domain approval steps move
to the global level. Then `load_process_index` (run on start) adds the index and the Accounts payable pack.

**Upgrading from v1.x / v2.0.** `migrate` converts the old roles automatically: Data Modeler branches →
Modeler grants on the same nodes; Viewer → Viewer on all domains; Editor → Modeler on all domains;
Approver → Approver + Modeler on all domains; Administrators stay administrators. Pending requests get a
single "any approver" step; KPI-target and service requests are withdrawn and the KPI / catalog tables
are dropped.

### Getting Al-Ayuni's content in — first day

1. Sign in as the administrator → **System settings**: check the organization name, the approval workflows
   (default sub-function → function) and the code formats.
2. **Reference data**: check the executing systems, applicable domains, document types and the job
   architecture loaded from the Reference sheet.
3. **Process Repository**: the 20 functions, 99 sub-functions and 1,212 processes are there; add more with *+ Function* and the
   inline *+*.
4. **Users & Access**: create one user per team; give Modelers their sub-function (or function), Approvers
   the sub-function and function heads, Viewers their area — or the *whole library* for executives and the
   process-excellence team. New nodes added later are covered automatically.
5. Modelers add their processes, complete the **process profile**
   (eight blocks, KPIs and SLAs, the ten prioritization scores), click **Start detailing (L4 & L5)**, draw or import the As-Is and To-Be BPMN (its tasks become the L4 activities), fill
   the L4 attributes and the **L5 tasks** — on screen or in the **Process register (Excel)** from the Process Index —
   check the Quality tab, and submit with a change class. Approvers decide from **Approvals → Waiting for me**.
6. Track progress in the **Process Index** (approved As-Is / To-Be per process) and export it to Excel.

For a real environment leave `XCORE_DEMO_PASSWORD` empty and create an administrator:

```bash
docker compose exec backend python manage.py createsuperuser
```

Useful commands (`make help` lists them all): `make up`, `make logs`, `make demo` (reload demo data),
`make superuser`, `make clean` (removes the database volume).

API documentation (OpenAPI / Swagger UI, signed-in users only) is served at **http://localhost:8080/api/v1/docs/** — it is no longer linked from the app header.

## Deploy to Render (Blueprint, native runtimes — no Docker)

`render.yaml` is a [Render Blueprint](https://render.com/docs/blueprint-spec) that uses Render's native
services only:

| Resource | Render service | What it does |
|---|---|---|
| `ayn-xcore-bpmn-db` | Render Postgres 16, plan `basic-256mb` (Frankfurt, private network only) | the database |
| `ayn-xcore-bpmn-platform` | Native **Python** web service, plan `starter` (Frankfurt) | `render-build.sh` builds the React app (Node is preinstalled in Render's native runtimes), installs the Django API and collects static files; `render-start.sh` migrates the database, creates the administrator, loads the demo library once, loads the Business Process Index and the process packs, and starts gunicorn. Django serves the API **and** the React app from the same HTTPS address, health-checked on `/api/v1/health/`. Public address: **https://ayn-xcore-bpmn-platform.onrender.com** |

Why one web service rather than a separate static site: sign-in uses a secure, HttpOnly session cookie with
CSRF protection, which works best when the app and the API share one origin. A separate static site would
need cross-site cookies or token auth.

Steps:

1. Push this repository to GitHub, GitLab or Bitbucket (see *Publishing to GitHub* below).
2. In Render: **New → Blueprint**, connect the repository, keep the Blueprint path `render.yaml`.
   The Blueprint name can be `ayn-xcore-bpmn-platform`.
3. Render asks for two secrets:
   - `XCORE_ADMIN_PASSWORD` — the password of the `admin` account (12+ characters, not common, not all digits).
   - `XCORE_DEMO_PASSWORD` — fill it to create the demo sign-ins (`hub.admin`, `process.lead`, modelers,
     approvers and viewers per area); leave it empty for production.
4. Click **Deploy Blueprint**. The first deploy takes about 5 minutes. Then open
   **https://ayn-xcore-bpmn-platform.onrender.com** and sign in as `admin`.

Good to know:

- Python 3.15.3 and Node 26.15.1 (LTS) are pinned with `PYTHON_VERSION` / `NODE_VERSION` in `render.yaml`.
- `DJANGO_SECRET_KEY` is generated by Render; the database URL is wired automatically over the private network.
- The service redeploys on every push to the connected branch that changes the application (`autoDeploy` with a
  `buildFilter`: changes to documentation and tests do not redeploy).
- Plans default to the smallest paid instances. For a short trial set both `plan:` values to `free`
  (free web services sleep when idle; free databases expire after 30 days). The start script runs the
  migrations, so no pre-deploy command (a paid feature) is needed.
- For production set `XCORE_LOAD_DEMO` to `false` and leave `XCORE_DEMO_PASSWORD` empty — the Business Process
  Index (20 functions, 99 sub-functions, 1,212 processes) and the Accounts payable pack are still loaded.
- Custom domain: add it in Render, then to `DJANGO_ALLOWED_HOSTS` and `DJANGO_CSRF_TRUSTED_ORIGINS` (`https://…`).
- Django admin is at `/manage-hub/` (set by `DJANGO_ADMIN_URL`); API docs at `/api/v1/docs/`.
- Security headers that nginx adds in the Compose setup (CSP, frame and referrer policies) are added by
  Django in this mode, and hashed frontend assets are cached for a year.
- The Docker / Compose files are **not** used by Render; they remain only for on-premises or local
  container runs.
- Checked before release: the Blueprint's build and start scripts were run on a clean copy with Python 3.15 and
  production settings against an empty Postgres database — migrations, administrator, demo and index load,
  health check, sign-in with secure cookies, the overview, the SOP generator and the API docs all work.

## Local development without Docker

```bash
# backend (Python 3.15)
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
export DJANGO_SETTINGS_MODULE=config.settings.dev DB_ENGINE=sqlite XCORE_DEMO_PASSWORD='Choose-A-Demo-Passw0rd'
python manage.py migrate && python manage.py load_demo_data   # load_process_index runs inside
python manage.py runserver          # http://localhost:8000

# frontend (Node 22.12+, 26 LTS recommended), in a second terminal
cd frontend
npm ci
npm run dev                          # http://localhost:5173 (proxies /api to :8000)
```

Or run both with live reload in containers: `make dev`.

## Tests & quality gates

```bash
make test         # ruff + pytest (backend) · tsc + eslint + vitest (frontend)
```

GitHub Actions (`.github/workflows/ci.yml`) runs on every push and PR: lint and format checks, migrations
check, tests on PostgreSQL 16, `manage.py check --deploy` against production settings, `pip-audit` and
`npm audit`, the production build, then builds both images and smoke-tests the composed stack.
Dependabot keeps pip, npm, Docker base images and Actions up to date.

## Repository layout

```
backend/                Django 6.1 + Django REST Framework API
  config/settings/      base · dev · prod · test
  apps/core/            audit trail, permissions, reference data, system settings (config.py), overview, demo loader
  apps/accounts/        users, administrator flag, access grants API, session sign-in / sign-out
  apps/hcm/             job architecture lists (IDs only; admin-maintained until the HCM sync)
  apps/processes/       repository, process index, access model (access.py), BPMN, versions, activities, risks, docs
  apps/notifications/   e-mail: settings, step-by-step test, transport (SMTP, Microsoft Graph), messages by role
  apps/kpis/            Enterprise KPI library: definitions, figures per period, roll-up, Excel
  apps/governance/      approval workflows (workflows.py, chain.py), multi-step maker-checker approvals, audit API
  fixtures/demo/        the prototype library (process data + HCM sync snapshot)
  tests/                pytest suite
frontend/               React 18 + TypeScript + Vite SPA
  src/api/              typed client (CSRF, error envelope) + React Query hooks
  src/auth/ src/theme/  session context, four global themes
  src/components/       app shell, shared UI
  src/pages/            sign-in, overview, index, library, approvals, audit, admin (access, reference, settings)
  nginx/                hardened nginx config (CSP, security headers, /api proxy)
docs/                   architecture, API notes
docker-compose.yml      PostgreSQL + API + web (production-like)
docker-compose.dev.yml  live-reload overrides
```

## Publishing to GitHub

```bash
cd business-process-hub
git init -b main            # skip if the folder already has a .git directory
git add . && git commit -m "Initial import of the Business Process Hub"
gh repo create <your-org>/business-process-hub --private --source . --push
# or: git remote add origin git@github.com:<your-org>/business-process-hub.git && git push -u origin main
```

Then in the repository settings: protect `main` (require the CI checks and one review), enable
Dependabot security updates, secret scanning and push protection.

## Further reading

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — domain model, rules, request flow, decisions
- [SECURITY.md](SECURITY.md) — controls in place and the production checklist
- [CONTRIBUTING.md](CONTRIBUTING.md) — coding standards, branching, commit and review rules
