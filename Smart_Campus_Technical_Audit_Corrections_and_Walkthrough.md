# Smart Campus Project — Technical Audit Corrections, Bug/Integration Report, Score & Verified Walkthrough

**Target Workspace:** `c:\Users\ishan\OneDrive\Desktop\smart_campus-feature-integration-foundation`  
**Audit Companion Date:** `2026-12-09` (UTC)  
**Documents Corrected / Referenced:**
- `Smart_Campus_Technical_Audit_and_Remaining_Work.pdf` (4 pages, `101,990` bytes, generated `2026-11-09T18:09:20Z`)
- `smart_campus-feature-integration-foundation/work_done/INTEGRATION_LOG.md` (`138` original lines + `2026-12-09` Audit Errata)
- `ai-intelligence/README.md` (`1,022` lines after §25 correction)
- `Smart_Campus_Project_Synopsis.pdf` (`0` bytes — empty file on disk)

---

## Executive Summary

This document is the file:line-verified technical companion correcting `Smart_Campus_Technical_Audit_and_Remaining_Work.pdf` and `work_done/INTEGRATION_LOG.md`, separating **blocking fixes applied & verified** from **remaining non-blocking bugs & cross-module mismatches** and **proposed follow-up improvements**, scoring the project out of **10**, and providing a verified PowerShell checkout and local walkthrough guide.

### High-Level Assessment Snapshot

| Component / Artifact | Source Branch / Snapshot | Current State (Post-2026-12-09 Blocking Fixes) | Latest Verified Check |
|---|---|---|---|
| `Smart_Campus_Project_Synopsis.pdf` | Workspace root | **0 bytes (empty)**; no other synopsis file exists in workspace or Desktop | `Get-Item` length = `0` |
| `Smart_Campus_Technical_Audit_and_Remaining_Work.pdf` | Workspace root (2026-11-09) | **Stale** relative to Nov 6 `backend` & Nov 9 `frontend`; contains factual inaccuracies corrected in §2 below | Inspected pages 1–4 + LibreOffice metadata |
| `smart_campus-feature-integration-foundation/` | No `.git` (matches `origin/feature/integration-foundation` `2398724`, Oct 1, prior to 2026-12-09 fixes) | Oct 1 integrated prototype (4-page React UI + FastAPI + v1 Decision Engine); **blocking build/migration/CORS/TZ/category bugs fixed**, but retains Oct 1 non-blocking security gaps | `112 passed` (`decision_engine/tests`), `test_integration.py` passed, Alembic clean SQLite cycle passed, `npm run lint` & `build` exited `0` |
| `backend/` (`backend/backend/`) | `feature/backend-foundation` (`7bd19e2`, Nov 6) | Hardened FastAPI/SQLAlchemy backend with RBAC, `IncidentReport`, `IncidentActionHistory`, transactions, & v1 Decision Engine; **Alembic, SQLite, `/auth/me`, `/incidents/categories`, empty-body action, `STAFF`-only filter & positive temp ID fixes applied**; disconnected from `ai/` | `159 passed` (`47` API/unit + `112` Decision Engine), Alembic clean SQLite cycle + `app.seed` passed |
| `frontend/` (`frontend/frontend/`) | `feature/frontend-foundation` (`76907b0`, Nov 9) | Expanded 10-page React 19 + Vite 8 UI; **ESLint, `VITE_API_BASE_URL`, safe error parsing, & `/roles` fallback login fixes applied**; still has `SCOPE_CONFIRMED = false` flags, placeholder dashboards, & `ReportIncident` schema mismatch | `npm run lint` exited `0`; `npm run build` exited `0` (`47 modules`) |
| `ai-intelligence/` | `feature/ai-intelligence` (`c52b6a4`, Oct 6, orphan history) | Hardened Decision Engine + 16-component `ai/` advisory pipeline + orchestrator + synthetic CSVs; **`requirements.txt` added & `README.md` §25 fixed**; standalone library not wired to backend | `119 passed` (`decision_engine/tests`), `155 passed` (`ai/tests` incl. embedding tests) |

**Overall Current-State Score:** **5.8 / 10** (see §4 for full rubric and evidence breakdown).

---

## 1. Deep Audit & Synopsis Alignment (R1)

### 1.1 Synopsis Availability & Alignment Assessment

1. **Direct Synopsis Status (`0` bytes):**  
   `c:\Users\ishan\OneDrive\Desktop\smart_campus-feature-integration-foundation\Smart_Campus_Project_Synopsis.pdf` exists on disk with an exact NTFS `:$DATA` stream length of **`0` bytes** (checked via `Get-Item` and `read_file`). Recursive inspection of `c:\Users\ishan\OneDrive\Desktop` confirmed **no other Smart Campus synopsis PDF, DOCX, or Markdown document** exists in the workspace or on the Desktop.
2. **Alignment Conclusion:**  
   Formal synopsis alignment (verifying problem statement, objectives, module scope, ER diagrams, timeline, and cover-page fields against an official university synopsis) **cannot be verified directly** until a valid, non-empty `Smart_Campus_Project_Synopsis.pdf` is provided.
3. **Secondary Inferred Scope & Submission Metadata:**  
   - `Smart_Campus_Technical_Audit_and_Remaining_Work.pdf` metadata (`/Subject: Major Project Synopsis`, `/Author: Department of Computer Science and Engineering`) and §2/§8 describe a 4-student B.Tech CSE Major Project using an official university synopsis format, naming **Ishan Gupta** and noting missing names/roll numbers/guide details for the other three teammates.
   - Git commit authors across `backend/.git`, `frontend/.git`, and `ai-intelligence/.git` actually identify all four contributors (`ishan12byte` / Ishan Gupta, **Viyati Jain**, **Ishika Vig**, **Himanshu Saini**), while University Roll Numbers, Class Roll Numbers, academic session, and project supervisor/guide name remain absent from repository files.
   - `frontend/frontend/public/images/mmec-campus.webp` (`0` bytes) suggests the target institution context (`MMEC`), though the asset itself is empty and unreferenced in `src/`.
   - Functional scope inferred from `ai-intelligence/README.md` (1,022 lines) and `smart_campus-feature-integration-foundation/work_done/INTEGRATION_LOG.md` covers: role-based campus incident reporting (Student, Staff, Department Head, Super Admin), deterministic prioritization/recurrence/workload assignment/escalation (`decision_engine`), advisory semantic/evidence matching with human authorization (`ai-intelligence/ai/`), and full lifecycle tracking with audit history.

### 1.2 Workspace Component & Git Commit Topology

All three `.git` repositories in the workspace point to the shared remote `https://github.com/ishan12byte/smart_campus.git` (`is-shallow = false`):

| Workspace Folder | `.git`? | Checked-Out Branch | HEAD Hash & Date | Author | Relationship to Other Branches |
|---|---|---|---|---|---|
| `frontend/` | Yes | `feature/frontend-foundation` | `76907b0` (`2026-11-09 16:54:45 +0530`) | Ishika Vig | Descends from `main`/`develop` (`377e53e`, Aug 19). **4 commits ahead** of the `88844b0` (Sep 26) state merged into `integration-foundation` |
| `backend/` | Yes | `feature/backend-foundation` | `7bd19e2` (`2026-11-06 18:05:25 +0530`) | Viyati Jain | Descends from `377e53e`. **1 major commit ahead** of the `d4a9383` (Sep 26) state merged into `integration-foundation` |
| `ai-intelligence/` | Yes | `feature/ai-intelligence` | `c52b6a4` (`2026-10-06 14:25:32 +0530`) | `ishan12byte` | **Orphan root commit** (`477c237`, no parent in `main`/`develop`). Houses hardened `decision_engine/` + `ai/` |
| `smart_campus-feature-integration-foundation/` | **No** | N/A (snapshot of `origin/feature/integration-foundation`) | Matches `2398724` (`2026-10-01 20:09:08 +0530`) prior to 2026-12-09 fixes | Himanshu Saini | Merged `backend` (`d4a9383`, Sep 26), `frontend` (`88844b0`, Sep 26), and `decision-engine-foundation` (`81bab5f`, Sep 20) |

#### Complete Branch Timeline Across Remote `origin`

1. **`main` & `develop` (`377e53e`, `2026-08-19`, `ishan12byte`)** — `Initial commit` only (`LICENSE`, `README.md`: `# smart_campus`).
2. **`feature/decision-engine-foundation` (`81bab5f`, `2026-09-20`, `ishan12byte`)** — `feat: finalize decision engine v1` (11 modules + 10 test files = `112` tests).
3. **`feature/integration-foundation` (`2398724`, `2026-10-01`, Himanshu Saini)** — Merged `feature/backend-foundation` (`d4a9383`, Sep 26), `feature/frontend-foundation` (`88844b0`, Sep 26), and `feature/decision-engine-foundation` (`81bab5f`, Sep 20), adding `decision_service.py`, `test_integration.py`, wired 4-page frontend, and `work_done/INTEGRATION_LOG.md`.
4. **`feature/ai-intelligence` (`477c237` -> `c52b6a4`, `2026-10-06`, `ishan12byte`)** — Created on an orphan root commit with hardened `decision_engine/` (10 files modified + `tests/test_hardening.py` = `119` tests) and 16-component `ai/` advisory layer (`155` tests). Commits `4a90109` & `c27ef0b` deleted `AI_ARCHITECTURE.md` and `IMPLEMENTATION_NOTES.md`, consolidating docs into `README.md` (`c52b6a4`).
5. **`feature/backend-foundation` (`7bd19e2`, `2026-11-06`, Viyati Jain)** — Overhauled security, RBAC, transaction boundaries, and persistence (`IncidentReport`, `IncidentActionHistory`, `decision_engine_adapter.py`, migrations `0d99930dbdf1` & `5b150e3da1db`, 43 tests), **without** merging `integration-foundation` or `ai-intelligence` (still embeds v1 `decision_engine/`).
6. **`feature/frontend-foundation` (`82b9114` -> `76907b0`, `2026-10-04` to `2026-11-09`, Ishika Vig)** — Expanded UI from 4 pages (23 files) to 10 pages + per-page CSS (40 files), **without** merging `integration-foundation`'s working `api.js`/`auth.js`/`incidents.js` services or matching `backend/backend/` schemas.

### 1.3 Architectural Comparison Across the Four Components

- **Decision Engine (`decision_engine/`)**:
  - `backend/backend/decision_engine/` and `smart_campus-feature-integration-foundation/decision_engine/` are **identical v1 snapshots** (23 files, 10 test files, `112` tests).
  - `ai-intelligence/decision_engine/` is a **hardened v2 snapshot** (24 files, 11 test files incl. `tests/test_hardening.py`, `119` tests) with changes across 9 modules (`assignment.py`, `categories.py`, `engine.py`, `escalation.py`, `lifecycle.py`, `models.py`, `recurrence.py`, `responsibility.py`, `workload.py`) — notably strict positive integer ID validation (`type(value) is int and value > 0` in `models.py:20-23`), which crashes `backend/backend`'s former `-1` sentinel pattern.
- **Backend (`backend/backend/` vs `smart_campus-feature-integration-foundation/backend/`)**:
  - `backend/backend/` has **6 ORM models** (`Role`, `Department`, `User`, `Incident`, `IncidentReport`, `IncidentActionHistory`), strict RBAC (`app/rbac.py`), `SUPER_ADMIN`-only user/department administration, Student-only public registration, `with_for_update()` transactions, `decision_engine_adapter.py` (`1.0h` workload default), and `tests/` (`47` tests post-fix).
  - `smart_campus-feature-integration-foundation/backend/` has **4 ORM models** (`Role`, `Department`, `User`, `Incident`), `decision_service.py` (`1.5h` workload default), `test_integration.py` script, demo user seeding (`seed.py:69-73`), and `GET /incidents/categories` (originally absent in `backend/backend/`).
- **Frontend (`frontend/frontend/` vs `smart_campus-feature-integration-foundation/frontend/`)**:
  - `smart_campus-feature-integration-foundation/frontend/` has 4 wired pages (`Login`, `StudentDashboard`, `StaffDashboard`, `AdminDashboard`) using `smart_campus_token` / `smart_campus_user`, `getRoles()`, `/incidents/categories`, and lifecycle actions.
  - `frontend/frontend/` has 10 styled pages (`Login`, `StudentDashboard`, `StaffDashboard`, `DepartmentHeadDashboard`, `AdminDashboard`, `SuperAdminDashboard`, `ReportIncident`, `MyIncidents`, `IncidentDetails`, `AnalyticsDashboard`) using `token`, `getIncidents`/`createIncident` only, `SCOPE_CONFIRMED = false` guards, and placeholder dashboards.
- **AI Intelligence (`ai-intelligence/`)**:
  - Pure Python advisory library (`ai/orchestrator.py:60` `CampusAIOrchestrator.run(...) -> AIOrchestrationTrace`) with TF-IDF and `sentence-transformers/all-MiniLM-L6-v2` matching, context scoring, candidate ranking, recurrence, evidence evaluation/fusion, decision fusion, deterministic validation, and in-memory human review/authorization/feedback. Zero HTTP endpoints or DB integration.

---

## 2. Audit & Documentation Corrections (Before / After Evidence) (R2)

### 2.1 Corrections to `Smart_Campus_Technical_Audit_and_Remaining_Work.pdf`

**Root Cause of Audit PDF Stale Claims:** `Smart_Campus_Technical_Audit_and_Remaining_Work.pdf` (exported `2026-11-09T18:09:20Z`) explicitly states on Page 1: *"Review of supplied feature-integration ZIP and separate AI decision package"*. Consequently, it evaluated the **Oct 1** `integration-foundation` snapshot (`2398724`) and **Oct 6** `ai-intelligence` package (`c52b6a4`), while **missing** the **Nov 6** `feature/backend-foundation` (`7bd19e2`) and **Nov 9** `feature/frontend-foundation` (`76907b0`) branch commits.

| # | Audit PDF Location & Claim (Before) | Verified Repository Reality (After / Evidence) |
|---|---|---|
| 1 | **p. 1 §1–§2 & p. 2 §4:** Treats the "Current Integrated ZIP" (`integration-foundation`, Oct 1) as the state of backend & frontend. | **Stale branch scope:** `backend/` (`feature/backend-foundation` `7bd19e2`, Nov 6) and `frontend/` (`feature/frontend-foundation` `76907b0`, Nov 9) both evolved independently after Oct 1. Neither was audited by the PDF. |
| 2 | **p. 2 §4 (`Critical - Registration privilege control`):** *"The public registration path accepts a role identifier."* | **Fixed in `backend/backend/` (Nov 6):** True in `integration/backend/app/auth.py:83`, but **false** in `backend/backend/app/auth.py:101-124` & `app/schemas.py:11-15`, which omit `role_id` from `RegisterRequest` and hardcode `Role.name == "STUDENT"` (verified by `test_registration_assigns_student_role` in `tests/test_api_integration.py`). |
| 3 | **p. 2 §4 (`Critical - Lifecycle authorisation`):** *"Incident action routes pass the authenticated user into the service but do not enforce role, ownership, assignee, or reviewer permissions for each transition."* | **Fixed in `backend/backend/` (Nov 6):** True in `integration/backend/app/routes/incidents.py:143-164`, but **false** in `backend/backend/app/routes/incidents.py:113-179`, which enforces `SUPER_ADMIN`, `DEPARTMENT_HEAD` (matching dept), `STAFF` (assigned or claiming unassigned dept incident), and reporting `STUDENT` (`verify`/`reopen`). |
| 4 | **p. 2 §4 (`High - User data exposure`):** *"User listing/detail endpoints do not enforce authentication/authorisation in the inspected route definitions."* | **Fixed in `backend/backend/` (Nov 6):** True in `integration/backend/app/routes/users.py:14-29`, but **false** in `backend/backend/app/routes/users.py:17-48`, which enforces `Depends(require_roles("SUPER_ADMIN"))` on both `GET /users/` and `GET /users/{user_id}`. |
| 5 | **p. 2 §4 (`High - Department administration`):** *"Department create/update endpoints are available to authenticated users without a sufficiently narrow administrator permission check."* | **Fixed in `backend/backend/` (Nov 6):** True in `integration/backend/app/routes/departments.py:64-115`, but **false** in `backend/backend/app/routes/departments.py:66,113`, which enforce `Depends(require_roles("SUPER_ADMIN"))` on `POST` and `PUT`. |
| 6 | **p. 2 §4 (`High - Incomplete workflow persistence`):** *"Current ORM models include Role, Department, User, and Incident."* | **Partially resolved in `backend/backend/` (Nov 6):** `backend/backend/app/models/incident.py` and migration `0d99930dbdf1` added `IncidentReport` (`incident_reports`) and `IncidentActionHistory` (`incident_action_history`). Escalation events, notifications, human-review, and general audit-log tables remain unimplemented. |
| 7 | **p. 2 §4 (`Medium - Resource model simplification`):** *"The current service estimates active work as 1.5 hours per incident and uses a fixed 8-hour capacity."* | **Divergent constant:** `1.5` applies to `integration/backend/app/services/decision_service.py:103,181`, whereas `backend/backend/app/services/decision_engine_adapter.py:33-34,199,237` uses `DEFAULT_CAPACITY_HOURS = 8.0` and `DEFAULT_REQUIRED_HOURS = 1.0`. |
| 8 | **p. 2 §4 (`Medium - Concurrency and transaction boundaries`):** *"The next incident identifier is derived from the current maximum ID in application logic."* | **Fixed in `backend/backend/` (Nov 6):** True in `integration/backend/app/services/decision_service.py:142-143`, but **false** in `backend/backend/app/routes/incidents.py:286-360`, which uses DB autoincrement (`db.flush()`), row locking (`with_for_update()`), and atomic `db.commit()` spanning `Incident` + `IncidentReport`. |
| 9 | **p. 2 §4 (`Medium - CORS and schema startup`):** *"CORS combines wildcard origins with credentials... Base.metadata.create_all at startup should be reconciled with Alembic."* | **Fixed in `backend/backend/` (Nov 6) & `integration/` (Dec 9):** `backend/backend/app/main.py:28-39` already used explicit localhost origins and removed `create_all`. `integration/backend/app/main.py:31-42` had `"*"` removed on 2026-12-09 (while retaining `create_all` at line 44 alongside `test_integration.py`). |
| 10 | **p. 1 §3 & p. 3 §5 (`AI tests excluding model-dependent suites: 128 passed` / `AI embedding/model tests: Not run`):** | **Full suite runnable & higher test count:** `ai-intelligence/README.md:962-964` records `113` non-embedding core/new tests and **155** AI test functions total (not `128`). In the local environment (`sentence-transformers==5.1.0`, `torch==2.8.0`), **all `155 passed`** (`ai/tests`) plus `119 passed` (`decision_engine/tests`). |
| 11 | **p. 1 §3 (`Backend test collection: Blocked`):** Blocked by missing `DATABASE_URL` and `pwdlib`. | **Unblocked & verified:** With `.venv` provisioned and `tests/conftest.py` SQLite default (`DATABASE_URL=sqlite://`), `backend/backend` runs **`159 passed`** (`47` API/unit + `112` Decision Engine) and `integration/backend` passes `test_integration.py` + `112` Decision Engine tests. |
| 12 | **p. 3 §7 (`Exact Verification Commands`):** Instructs running `alembic upgrade head` in `backend/` assuming it works out-of-the-box. | **Broken before 2026-12-09 fix:** Both backends lacked an initial base-table migration (`784e10db15af` had `down_revision = None` and immediately altered `incidents`), used PostgreSQL-only `now()` & non-batch DDL, and `integration/` lacked a migration for 12 `Incident` columns. Fixed on 2026-12-09 (`0f4034700000` + SQLite/PG-portable DDL + `c1d2e3f4a5b6`). |
| 13 | **p. 4 §7 (`AI package: install its pinned requirements`):** | **Missing file before 2026-12-09:** `ai-intelligence/` had **no `requirements.txt`** or `pyproject.toml`. Added `ai-intelligence/requirements.txt` on 2026-12-09 (`pytest>=8.4.1`, `scikit-learn>=1.6.1`, `sentence-transformers>=5.1.0`). |
| 14 | **p. 1 §2 & p. 4 §8 (`Synopsis` cover-page fields & *"identifies Ishan Gupta, but lacks the other three students' complete names"*):** | **Empty synopsis PDF & git authors:** `Smart_Campus_Project_Synopsis.pdf` is **0 bytes** in the workspace. All 4 contributor names are visible in git commit history (`ishan12byte`/Ishan Gupta, Viyati Jain, Ishika Vig, Himanshu Saini), though roll numbers and guide name are indeed absent. |

### 2.2 Corrections to `smart_campus-feature-integration-foundation/work_done/INTEGRATION_LOG.md`

The original Oct 1 log (`lines 1-138`) was preserved verbatim and annotated on `2026-12-09` with `## Audit Errata & Corrections (2026-12-09)` (`lines 142-165`):

| Log Section & Line | Original Claim (Before) | Verified Correction (After) |
|---|---|---|
| §1 (`line 43`), §2 (`line 90`), §3 (`line 138`) | `"Remaining Issues: None."` | **False:** Snapshot had 2 Critical / 6 High / 5 Medium Audit PDF flaws plus blocking Alembic, missing `httpx`/`.env.example`, `ACADEMIC_ADMIN` mismatch, tz-aware `lifecycle.py` `TypeError`, `PYTHONPATH` import dependency, and frontend `eslint` errors. |
| §1 (`line 22`) | `"Configured SQLite fallback in backend/app/database.py"` | **False:** `database.py:9-12` raises `RuntimeError("DATABASE_URL is not set")` with no default fallback; it only adds `check_same_thread: False` when `DATABASE_URL` starts with `"sqlite"`. |
| §1 (`line 21`) | `"Added CORSMiddleware in backend/app/main.py allowing frontend origins (...)"` | **Incomplete:** `main.py` also included `"*"` alongside `allow_credentials=True` (invalid CORS spec; `"*"` removed 2026-12-09). |
| §1 (`line 30`) | Lists `.env` under `Files Changed` | **Omitted from snapshot:** `.env` is gitignored and absent; `backend/.env.example` and `frontend/.env.example` were added 2026-12-09. |
| §1 (`line 20`) & §3 (`lines 134-135`) | `"Ran npm install"`, `"Executed npm run build (0 errors)"`, `"All API endpoint signatures verified"` | `node_modules/` and `dist/` are absent from repo; `npm run lint` was omitted and failed on `StudentDashboard.jsx:26` (`setSafety` unused) + `react-hooks/set-state-in-effect` until fixed 2026-12-09. |

### 2.3 Correction to `ai-intelligence/README.md` §25

- **Before:** §25 Project Structure listed `AI_ARCHITECTURE.md` and `IMPLEMENTATION_NOTES.md` (which had been deleted in commits `4a90109` and `c27ef0b` on `2026-10-06`) and did not list `requirements.txt`.
- **After (`ai-intelligence/README.md:943-949`):** Updated tree lists `requirements.txt`, removes the deleted markdown entries, and notes that `AI_ARCHITECTURE.md` and `IMPLEMENTATION_NOTES.md` were consolidated into `README.md`.

---

## 3. Comprehensive Bug, Integration, and Improvement Report (R3)

Findings are strictly separated into **(A) Blocking Fixes Applied & Verified**, **(B) Remaining Non-Blocking Bugs & Cross-Module Mismatches**, and **(C) Proposed Improvements for Follow-Up Discussion**.

### (A) Blocking Fixes Applied & Verified

#### A1. `backend/backend/` (`feature/backend-foundation`)
1. **Repaired broken Alembic migration chain & SQLite/PG dual compatibility:**
   - Created `backend/backend/alembic/versions/0f4034700000_create_base_tables.py` (`down_revision = None`) creating `roles`, `departments`, `users`, and `incidents` matching `git show 0f40347` using dialect-neutral `sa.text("CURRENT_TIMESTAMP")` and `sa.true()`.
   - Updated `784e10db15af_add_incident_subcategory.py:16` (`down_revision = '0f4034700000'`).
   - Updated `be2219294355_update_department_schema.py:39,49,71-106` (`CURRENT_TIMESTAMP` + `op.batch_alter_table("departments")`).
   - Updated `0d99930dbdf1_add_enriched_incident_tables.py:10-254` (removed `postgresql` dialect import, replaced `now()`/`postgresql.TIMESTAMP` with `CURRENT_TIMESTAMP`/`sa.DateTime(timezone=True)`, used `sa.false()`, wrapped `alter_column`/FK/check constraints in `op.batch_alter_table("incidents")`).
   - Updated `5b150e3da1db_add_responsible_department_to_incidents.py:24-39` (wrapped column/FK ops in `op.batch_alter_table("incidents")`).
2. **Added SQLite thread safety & env configuration:**
   - `backend/backend/app/database.py:14-20`: added `connect_args = {"check_same_thread": False}` when `DATABASE_URL.startswith("sqlite")`.
   - Created `backend/backend/.env.example` (`DATABASE_URL`, `JWT_SECRET_KEY`, `JWT_ALGORITHM`, `ACCESS_TOKEN_EXPIRE_MINUTES`).
   - Updated `backend/.gitignore:3-8` to ignore `.venv/` and `*.db`.
3. **Resolved missing dependencies & test collection blocker:**
   - `backend/backend/requirements.txt:29-31`: added `pytest>=8.0.0` and `httpx>=0.27.0`; provisioned `backend/backend/.venv`.
   - `backend/backend/tests/conftest.py:4`: added `os.environ.setdefault("DATABASE_URL", "sqlite://")` so `pytest` runs cleanly without shell pre-configuration.
4. **Fixed frontend integration & hardened-engine compatibility blockers:**
   - `backend/backend/app/auth.py:190-208`: `GET /auth/me` now injects `db: Session` and returns `"role": role.name if role else None`.
   - `backend/backend/app/routes/incidents.py:40-43`: added `GET /incidents/categories` (placed **before** `GET /{incident_id}`) returning `CATEGORIES`.
   - `backend/backend/app/routes/incidents.py:76-84`: defaulted `action_data` to `Body(default_factory=IncidentActionRequest)` so empty-body lifecycle POSTs succeed alongside `{note: ...}`.
   - `backend/backend/app/services/decision_engine_adapter.py:169-178`: joined `Role` and filtered `Role.name == "STAFF"` so `STUDENT`/`DEPARTMENT_HEAD` users are not auto-assigned incidents.
   - `backend/backend/app/services/decision_engine_adapter.py:204-223`: replaced `id=-1` and `new_incident_id=-1` with positive `max(...) + 1` temporary IDs compatible with hardened `ai-intelligence/decision_engine` validation.
   - Added `backend/backend/tests/test_blocking_fixes.py:1-106` (4 regression tests).
   - **Verified outputs:**
     - Alembic `upgrade head` -> `Base.metadata` parity check (0 column diffs across all 6 tables) -> `downgrade base` -> `upgrade head` -> `python -m app.seed` -> FastAPI app import (`11` routes, `17` OpenAPI paths): **exit 0**.
     - `backend\backend\.venv\Scripts\python.exe -B -m pytest -p no:cacheprovider -q`: **`159 passed, 2 warnings in 11.47s`** (`47` tests in `tests/` + `112` in `decision_engine/tests/`).

#### A2. `ai-intelligence/` (`feature/ai-intelligence`)
1. Created `ai-intelligence/requirements.txt:1-3` (`pytest>=8.4.1`, `scikit-learn>=1.6.1`, `sentence-transformers>=5.1.0`).
2. Updated `ai-intelligence/README.md:943-949` (§25 Project Structure) to list `requirements.txt` and document the deletion/consolidation of `AI_ARCHITECTURE.md` and `IMPLEMENTATION_NOTES.md`.
3. **Verified outputs:**
   - `python -B -m pytest -p no:cacheprovider -q decision_engine/tests`: **`119 passed in 0.19s`**.
   - `python -B -m pytest -p no:cacheprovider -q ai/tests`: **`155 passed in 15.63s`**.

#### A3. `frontend/frontend/` (`feature/frontend-foundation`)
1. Provisioned dependencies via `npm ci`.
2. Created `frontend/frontend/.env.example` (`VITE_API_BASE_URL=http://localhost:8000`) and updated `src/services/api.js:1-44` to use `import.meta.env.VITE_API_BASE_URL || "http://localhost:8000"` and safe `response.text()` -> `JSON.parse()` error handling.
3. Fixed `Login` role resolution in `src/services/auth.js:23-52` and `src/pages/Login.jsx:3,70-90` (reads `user.role`/`user_role`/`userType` first, falls back to `GET /roles` by `user.role_id`).
4. Removed unused `React` import in `src/pages/SuperAdminDashboard.jsx:2`, removed duplicate `import "./index.css"` in `src/main.jsx`, and converted `useEffect` initial loads in `src/pages/MyIncidents.jsx` and `src/pages/StaffDashboard.jsx` to effect-local async loaders with `isMounted` guard (fixing `react-hooks/set-state-in-effect`).
5. **Verified outputs:** `npm run lint` -> **exit 0** (0 errors, 0 warnings); `npm run build` -> **exit 0** (`✓ 47 modules transformed`, `dist/assets/index-*.js` built in `353ms`).

#### A4. `smart_campus-feature-integration-foundation/` (Oct 1 Snapshot)
1. **Frontend:** Ran `npm ci`; removed unused `setSafety` setter in `frontend/src/pages/StudentDashboard.jsx:26`; added `frontend/.env.example` and `VITE_API_BASE_URL` in `frontend/src/services/api.js:1`; fixed `react-hooks/set-state-in-effect` in `AdminDashboard.jsx`, `StaffDashboard.jsx`, and `StudentDashboard.jsx` via `isMounted` async effect loaders.
2. **Backend, Alembic & Decision Engine:**
   - Added `httpx` to `backend/requirements.txt`, created `backend/.env.example`, updated `.gitignore`, and provisioned `backend/.venv`.
   - Fixed Alembic chain (`0f4034700000_create_base_tables.py`, `784e10db15af`, SQLite-safe `be2219294355`, and new `c1d2e3f4a5b6_add_decision_engine_incident_columns.py` adding all 12 `Incident` columns).
   - Added `PROJECT_ROOT` `sys.path` setup in `backend/app/main.py:6-8`, `backend/app/services/decision_service.py:7-9`, and `backend/test_integration.py` (no manual `PYTHONPATH=..` required).
   - Removed wildcard `"*"` from `allow_origins` in `backend/app/main.py:33-39`.
   - Fixed `ACADEMIC_ADMIN` <-> `ACADEMIC_ADMINISTRATION` mapping in `backend/app/services/decision_service.py:59-67,85,110` and `backend/app/routes/incidents.py:79-87` (also removing the cross-department `assigned_to_id == None` visibility leak).
   - Fixed naive vs. tz-aware `datetime` comparison `TypeError` in `decision_engine/lifecycle.py:35-40,62-67` (`mark_resolved`, `verify_resolution`).
   - Appended `## Audit Errata & Corrections (2026-12-09)` to `work_done/INTEGRATION_LOG.md:142-165`.
3. **Verified outputs:**
   - `smart_campus-feature-integration-foundation\frontend`: `npm run lint` -> **exit 0**; `npm run build` -> **exit 0** (`✓ 31 modules transformed`, `308ms`).
   - `smart_campus-feature-integration-foundation\backend`: Alembic `upgrade head` -> `downgrade base` -> `upgrade head` (0 column diffs); `pytest ../decision_engine/tests -q` -> **`112 passed, 1 warning in 0.17s`**; `python test_integration.py` -> **`ALL BACKEND INTEGRATION TESTS PASSED!`**; behavioral verification confirmed CORS origins, tz-aware `CLOSED` lifecycle transitions, and `ACADEMIC_ADMIN` staff assignment & visibility.

---

### (B) Remaining Non-Blocking Bugs & Cross-Module Integration Mismatches

#### B1. Cross-Module Integration Mismatches
1. **Unmerged 4-way branch divergence:** The canonical web backend (`feature/backend-foundation`, Nov 6), expanded UI (`feature/frontend-foundation`, Nov 9), hardened Decision Engine + AI (`feature/ai-intelligence`, Oct 6), and Oct 1 integrated prototype (`smart_campus-feature-integration-foundation/`) live in 4 separate trees/histories.
2. **`frontend/frontend` `ReportIncident.jsx` fails `POST /incidents` (`422`):**
   - `frontend/frontend/src/pages/ReportIncident.jsx:227-237` sends `date` and `time`, whereas `backend/backend/app/schemas.py:28-58` (`IncidentCreate`) sets `extra="forbid"`, rejecting extra fields with HTTP `422 Unprocessable Entity`.
   - `ReportIncident.jsx:21-81` also uses human-readable categories/subcategories (`"Electrical"` / `"Power Outage"`, `"Water Supply"`, `"Other"`) instead of Decision Engine enum keys (`"MAINTENANCE"` / `"ELECTRICAL"`, etc.), and omits `impact`, `urgency`, `safety`, `deadline`, `recurrence`. Line `666` notes `"File upload is not connected to the API yet."`.
3. **`frontend/frontend` `IncidentDetails.jsx` & `AdminDashboard.jsx` response field mismatches:**
   - `IncidentDetails.jsx:272-285` reads `priority`, `assigned_department`/`department`, `assigned_to`/`assigned_staff`, and fetches full `GET /incidents` to filter client-side instead of calling `GET /incidents/{id}` and `GET /incidents/{id}/history`. Backend returns `priority_level`, `priority_score`, `category`, `assigned_to_id`, `assigned_resource_name`, `responsible_department_id`.
   - `AdminDashboard.jsx:60-158` similarly checks `priority`/`severity`, `department`, `assigned_to`, `due_date`, `is_recurring` instead of `priority_level`, `category`, `assigned_resource_name`, `sla_deadline`, `reopened_count`.
4. **`backend/backend` vs `decision_engine` lifecycle status & reopen mismatch:**
   - `backend/backend/app/routes/incidents.py:90-96` transitions `IN_PROGRESS -> RESOLVED -> VERIFIED` and allows `reopen` from both `RESOLVED` and `VERIFIED`.
   - `decision_engine/lifecycle.py:46,75,80-83` (and `smart_campus-feature-integration-foundation`) transitions `IN_PROGRESS -> VERIFICATION_PENDING -> CLOSED` and rejects `reopen` once `CLOSED`.
5. **Zero `ai-intelligence/ai/` ↔ `backend/` integration:** Neither `backend/backend/` nor `smart_campus-feature-integration-foundation/` imports `ai/`, invokes `CampusAIOrchestrator`, or exposes candidate/evidence/human-review endpoints.
6. **`localStorage` key & service divergence across frontends:** `frontend/frontend` uses `localStorage.getItem("token")` (`api.js:5`, `auth.js:21`) and omits `logout`/`register`/`getIncidentById`/`getCategories`/`performIncidentAction`, whereas `integration/frontend` uses `smart_campus_token` & `smart_campus_user`.

#### B2. Remaining Bugs & Security/Feature Gaps by Component
1. **`frontend/frontend/` (`76907b0`):**
   - `StudentDashboard.jsx:9` (`const STUDENT_SCOPE_CONFIRMED = false;`) and `StaffDashboard.jsx:16` (`const DEPARTMENT_SCOPE_CONFIRMED = false;`) hide fetched incident lists behind confirmation notices (even though `backend/backend/app/rbac.py:93-117` already scopes both roles).
   - `AnalyticsDashboard.jsx:12-90` and `SuperAdminDashboard.jsx:28-92` make **0 API calls**, render `"AWAITING INTEGRATION"` / `"—"` cards, and store announcements only in React component state.
   - `StaffDashboard.jsx` (`MyTasks`, `DepartmentComplaints`, `Workload`, `Notifications`) and `DepartmentHeadDashboard.jsx` (`Assignments`, `StaffWorkload`, `Notifications`) have notice-only placeholder sub-views and no lifecycle action buttons.
   - `public/images/mmec-campus.webp` is **0 bytes** and unreferenced in `src/`.
2. **`backend/backend/` (`7bd19e2`):**
   - `app/routes/incidents.py:225-230`: `reopen` increments `incident.reopened_count += 1` without calling `determine_escalation()`, so repeated reopens (`>= 2`) do not escalate to `DEPARTMENT_HEAD`.
   - `app/services/decision_engine_adapter.py:238`: `sla_deadline` is evaluated only at submission time; no background scheduler or on-read/on-action check escalates active incidents when `now > sla_deadline`.
   - `app/services/decision_engine_adapter.py:33-34`: fixed `DEFAULT_CAPACITY_HOURS = 8.0` and `DEFAULT_REQUIRED_HOURS = 1.0` without staff skills/availability/shifts.
   - `app/incidents.py`: unmounted legacy router without RBAC remains in the codebase.
   - `app/routes/admin.py:16`: references `"ADMIN"` alongside `"SUPER_ADMIN"`, though `app/seed.py:11-16` only seeds `STUDENT`, `STAFF`, `DEPARTMENT_HEAD`, `SUPER_ADMIN` (and seeds no demo/bootstrap `SUPER_ADMIN` user).
   - Embeds v1 `decision_engine/` (missing `tests/test_hardening.py` and 9 hardened modules from `ai-intelligence/decision_engine/`).
   - Missing persistence/APIs for `ai_recommendations`, `human_authorizations`, `notifications`, and `escalation_events`.
3. **`smart_campus-feature-integration-foundation/` (Oct 1 Snapshot — Unfixed Non-Blocking / Design Gaps):**
   - Retains the Oct 1 security gaps noted in Audit PDF §4: `auth.py:83` allows self-selecting `role_id` on `/auth/register`; `routes/incidents.py:143-164` & `decision_service.py:261-305` lack actor role/ownership/assignee checks on lifecycle actions; `routes/users.py:14-30` lacks auth; `routes/departments.py:64-115` lacks `SUPER_ADMIN` check; `decision_service.py:142-143` uses `max_id + 1` and lacks `IncidentReport`/`IncidentActionHistory` tables; `decision_service.py:108` skips virtual resources for other categories once 1 `MAINTENANCE` staff exists in `seed.py:71`; `main.py:44` still calls `Base.metadata.create_all`.
   - `frontend/src/App.jsx:14-18`: root `/` redirects all logged-in users to `/student`, no route-level role guards, `StudentDashboard.jsx:26` hardcodes `safety = 3`, `deadline: 3`, `recurrence: 1`.
4. **`ai-intelligence/` (`c52b6a4`):**
   - `ai/data/semantic_pairs.csv` contains 23 data rows, of which only **20** binary rows (`4 MATCH`, `16 NO_MATCH`; 3 `REVIEW` rows excluded) are evaluated in `ai/data/matcher_comparison.csv` — too small and synthetic for real-world accuracy claims.

---

### (C) Proposed Improvements for Follow-Up Discussion

1. **Unified Branch Integration Strategy:** Merge `feature/backend-foundation` (`7bd19e2`) + `ai-intelligence/decision_engine/` (hardened v2) + `ai-intelligence/ai/` + the 10-page UI from `feature/frontend-foundation` (`76907b0`) onto a single `develop`/`main` branch, retiring the stale `smart_campus-feature-integration-foundation/` snapshot. Standardize status enums (`VERIFICATION_PENDING`/`CLOSED` vs `RESOLVED`/`VERIFIED`) and `ACADEMIC_ADMIN` vs `ACADEMIC_ADMINISTRATION`.
2. **Advisory AI + Human Authorization Persistence & UI:** Add DB tables (`ai_recommendations`, `ai_candidates`, `human_authorizations`, `feedback_records`), async/timeout service calls to `CampusAIOrchestrator`, and Department Head / Super Admin review screens (confirm, reject, amend, defer) enforcing human authorization before persistence.
3. **Staff Skill/Capacity & SLA Escalation Engine:** Replace flat `1.0h`/`1.5h` and `8.0h` defaults with staff skills, shift capacity, availability, and timed/on-read SLA breach escalation + reopen escalation (`reopened_count >= 2`).
4. **Production Infrastructure:** Add `Dockerfile` / `docker-compose.yml` with PostgreSQL 16, CI checks for `alembic upgrade head`, secrets management, rate limiting, and pagination/filtering on `/incidents`.
5. **Automated E2E & Frontend Testing + Dataset Expansion:** Add Vitest + React Testing Library tests, Playwright browser E2E flows across all 4 roles, and expand `semantic_pairs.csv` with anonymized real campus tickets split by cluster and time.
6. **Official Synopsis & Team Submission Details:** Populate `Smart_Campus_Project_Synopsis.pdf` with approved title, academic session, all 4 student names (Ishan Gupta, Viyati Jain, Ishika Vig, Himanshu Saini) + University/Class Roll Numbers, and project supervisor/guide name; replace 0-byte `mmec-campus.webp` or remove if unused.

---

## 4. Current-State Project Score (Out of 10) (R4)

| Criterion | Weight / Max | Score | Observed Evidence & Justification |
|---|---|---|---|
| **1. Synopsis Alignment & Documentation Completeness** | **1.5** | **0.5** | `Smart_Campus_Project_Synopsis.pdf` is **0 bytes** (direct alignment cannot be verified). `Smart_Campus_Technical_Audit_and_Remaining_Work.pdf` was stale against Nov 6/9 work; `INTEGRATION_LOG.md` had false `"Remaining Issues: None."` claims (now errata-annotated). Positive credit for `ai-intelligence/README.md` (1,022 lines) and newly added `.env.example` / `requirements.txt` / this corrected audit. |
| **2. Module Completeness (`decision_engine`, `ai-intelligence`, `backend`, `frontend`)** | **3.5** | **2.6** | • `decision_engine` (hardened in `ai-intelligence`, v1 in `backend`): **0.95 / 1.0** — clean, modular, `119`/`112` passing unit tests.<br>• `ai-intelligence/ai/`: **0.85 / 1.0** — complete 16-component advisory & human-gate pipeline (`155` passing tests), docked slightly for 20-pair synthetic evaluation & no HTTP/DB layer.<br>• `backend/backend/`: **0.55 / 0.85** — RBAC, `IncidentReport`, `IncidentActionHistory`, transactions, & Alembic fixed, docked for missing SLA checker, reopen escalation, & AI tables.<br>• `frontend/frontend/`: **0.25 / 0.65** — 10 styled pages, but `SCOPE_CONFIRMED = false` flags, `0`-API placeholders, & broken `ReportIncident` payload. |
| **3. Cross-Module Integration Status** | **3.0** | **1.1** | `backend/backend` ↔ `decision_engine` v1 is integrated (`decision_engine_adapter.py`), and `integration/` provides a partial 4-page `frontend ↔ backend ↔ decision_engine` loop. However, the 4 components remain split across 4 unmerged branches/folders, `backend` ↔ `ai-intelligence/ai/` integration is **0%**, `frontend/frontend` (`76907b0`) triggers `422` on `POST /incidents`, and `backend` vs `decision_engine` lifecycle enums diverge (`RESOLVED`/`VERIFIED` vs `VERIFICATION_PENDING`/`CLOSED`). |
| **4. Runnability & Verification Status** | **2.0** | **1.6** | Post-2026-12-09 blocking fixes, every local automated suite & build passes: `backend/backend` (`159 passed`), `ai-intelligence` (`119 + 155 passed`), `integration` (`112 passed` + `test_integration.py`), Alembic clean SQLite `upgrade/downgrade/upgrade` (0 diffs), and both frontends `npm run lint` + `npm run build` (0 errors). Docked `0.4` because PostgreSQL server execution and a full live browser E2E run across the latest `frontend/` + `backend/` were not executed. |
| **TOTAL** | **10.0** | **5.8 / 10** | **5.8 / 10** — Strong algorithmic core and hardened backend foundation, held back by unmerged branch divergence, 0% AI-to-backend wiring, incomplete latest frontend wiring, and an empty `0`-byte synopsis PDF. |

---

## 5. Verified Step-by-Step Checkout & Full-Project Walkthrough Guide (R5)

### 5.1 Directory & Branch Layout

All commands below assume PowerShell starting from:
```powershell
Set-Location "c:\Users\ishan\OneDrive\Desktop\smart_campus-feature-integration-foundation"
```
Inside this container folder:
- `backend\` — Git clone on `feature/backend-foundation` (`7bd19e2` + 2026-12-09 fixes); app root is `backend\backend\`.
- `frontend\` — Git clone on `feature/frontend-foundation` (`76907b0` + 2026-12-09 fixes); app root is `frontend\frontend\`.
- `ai-intelligence\` — Git clone on `feature/ai-intelligence` (`c52b6a4` + 2026-12-09 fixes); flat root with `ai/` & `decision_engine/`.
- `smart_campus-feature-integration-foundation\` — Non-git integrated prototype (originally `origin/feature/integration-foundation` `2398724` + 2026-12-09 fixes); contains `backend\`, `decision_engine\`, `frontend\`, `work_done\INTEGRATION_LOG.md`.

### 5.2 Inspecting Git Commits & Cross-Branch Diffs

```powershell
# 1. Inspect working tree changes (2026-12-09 blocking fixes) and commit history per repo
git -C backend status -s
git -C backend log --oneline --decorate -n 10

git -C frontend status -s
git -C frontend log --oneline --decorate -n 12

git -C ai-intelligence status -s
git -C ai-intelligence log --oneline --decorate -n 10

# 2. Compare branch heads on origin (read-only)
git -C backend log --oneline --graph --decorate main develop feature/backend-foundation origin/feature/integration-foundation origin/feature/frontend-foundation origin/feature/decision-engine-foundation -n 25
git -C backend diff --stat origin/feature/integration-foundation..feature/backend-foundation
git -C frontend diff --stat origin/feature/integration-foundation..feature/frontend-foundation
```

### 5.3 Prerequisites & Environment Configuration

- **Verified local toolchain:** `Python 3.13.4`, `Node.js v22.14.0`, `npm 10.9.2`.
- **Database prerequisite:** Local SQLite works out-of-the-box with zero external services. If you target **PostgreSQL** instead, you must have a running PostgreSQL instance (`psql` / PostgreSQL server is **not** pre-installed/running in this environment), create database `smart_campus`, and switch `DATABASE_URL` in `.env` to `postgresql+psycopg2://postgres:<password>@localhost:5432/smart_campus`.

Configure `.env` files from the provided `.env.example` templates (PowerShell):
```powershell
# Backend (Nov 6 foundation)
Copy-Item "backend\backend\.env.example" "backend\backend\.env" -Force

# Frontend (Nov 9 UI)
Copy-Item "frontend\frontend\.env.example" "frontend\frontend\.env" -Force

# Integration Snapshot (Oct 1 integrated prototype)
Copy-Item "smart_campus-feature-integration-foundation\backend\.env.example" "smart_campus-feature-integration-foundation\backend\.env" -Force
Copy-Item "smart_campus-feature-integration-foundation\frontend\.env.example" "smart_campus-feature-integration-foundation\frontend\.env" -Force
```
*(Tip: Replace `JWT_SECRET_KEY=replace-with-secure-secret` in `.env` with a 32+ character random string to avoid RFC 7518 HMAC key-length warnings.)*

### 5.4 Verified Test, Migration, Lint & Build Commands

#### A. Hardened Backend (`backend/backend/`)
If setting up `.venv` on a fresh machine:
```powershell
Push-Location "backend\backend"
python -m venv .venv
.\.venv\Scripts\pip.exe install -r requirements.txt
Pop-Location
```
Run migrations, seed roles/departments, and run all `159` tests (verified passing):
```powershell
Push-Location "backend\backend"
# Load .env into current PowerShell session (or ensure DATABASE_URL and JWT_SECRET_KEY are set)
Get-Content .env | Where-Object { $_ -and $_ -notmatch '^#' } | ForEach-Object {
    $k, $v = $_ -split '=', 2
    [Environment]::SetEnvironmentVariable($k.Trim(), $v.Trim(), "Process")
}
.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\python.exe -m app.seed
.\.venv\Scripts\python.exe -B -m pytest -p no:cacheprovider -q
Pop-Location
```
- **Observed verified test output:** `159 passed, 2 warnings in 11.47s` (`47` API/unit tests + `112` Decision Engine tests).

#### B. AI Intelligence Package (`ai-intelligence/`)
Install dependencies (`requirements.txt`, plus note embedding tests download/use cached HuggingFace `sentence-transformers/all-MiniLM-L6-v2`) and run suites (verified passing):
```powershell
Push-Location "ai-intelligence"
# Optional in a fresh venv: pip install -r requirements.txt
python -B -m pytest -p no:cacheprovider -q decision_engine/tests
python -B -m pytest -p no:cacheprovider -q ai/tests
Pop-Location
```
- **Observed verified outputs:** `119 passed in 0.19s` (`decision_engine/tests`) and `155 passed in 15.63s` (`ai/tests`).
- Optional standalone evaluation/demo scripts (inspect data & matchers):
  ```powershell
  Push-Location "ai-intelligence"
  python ai/data/validate_dataset.py
  python ai/data/run_candidate_demo.py
  python ai/data/run_recurrence_demo.py
  Pop-Location
  ```
  *(Note: `validate_dataset.py`, `run_candidate_demo.py`, `run_recurrence_demo.py` were not separately executed during this audit; `compare_matchers.py` and `evaluate_semantic_matcher.py` are covered via `ai/tests/test_evaluation.py`.)*

#### C. Integration Snapshot (`smart_campus-feature-integration-foundation/`)
```powershell
# Backend & Decision Engine
Push-Location "smart_campus-feature-integration-foundation\backend"
# On a fresh machine: python -m venv .venv; .\.venv\Scripts\pip.exe install -r requirements.txt
Get-Content .env | Where-Object { $_ -and $_ -notmatch '^#' } | ForEach-Object {
    $k, $v = $_ -split '=', 2
    [Environment]::SetEnvironmentVariable($k.Trim(), $v.Trim(), "Process")
}
.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\python.exe -m app.seed
.\.venv\Scripts\python.exe -B -m pytest -p no:cacheprovider -q ../decision_engine/tests
.\.venv\Scripts\python.exe -B test_integration.py
Pop-Location

# Integration Frontend
Push-Location "smart_campus-feature-integration-foundation\frontend"
npm ci
npm run lint
npm run build
Pop-Location
```
- **Observed verified outputs:** `112 passed, 1 warning in 0.17s`; `Seed data inserted successfully!` + `ALL BACKEND INTEGRATION TESTS PASSED!`; `npm run lint` (0 errors) + `npm run build` (`✓ 31 modules transformed`, `308ms`).

#### D. Expanded Frontend (`frontend/frontend/`)
```powershell
Push-Location "frontend\frontend"
npm ci
npm run lint
npm run build
Pop-Location
```
- **Observed verified outputs:** `npm run lint` (0 errors) + `npm run build` (`✓ 47 modules transformed`, `353ms`).

---

### 5.5 Launching & Viewing the Application Locally

Because both backends bind port **`8000`** and both frontends bind Vite port **`5173`**, run **one** pair at a time:

#### Option 1 — Live End-to-End Working Loop (`smart_campus-feature-integration-foundation/`)
Use this option to sign in through the browser UI, submit incidents, view prioritized assignments, and click `acknowledge` -> `start` -> `resolve` -> `verify` / `reopen` end-to-end. *(Caveat: retains Oct 1 non-blocking RBAC gaps; run on `localhost` only.)*

- **Terminal 1 (Backend on `http://127.0.0.1:8000`):**
  ```powershell
  Set-Location "c:\Users\ishan\OneDrive\Desktop\smart_campus-feature-integration-foundation\smart_campus-feature-integration-foundation\backend"
  Get-Content .env | Where-Object { $_ -and $_ -notmatch '^#' } | ForEach-Object { $k, $v = $_ -split '=', 2; [Environment]::SetEnvironmentVariable($k.Trim(), $v.Trim(), "Process") }
  .\.venv\Scripts\alembic.exe upgrade head
  .\.venv\Scripts\python.exe -m app.seed
  .\.venv\Scripts\uvicorn.exe app.main:app --reload --host 127.0.0.1 --port 8000
  ```
- **Terminal 2 (Frontend on `http://localhost:5173`):**
  ```powershell
  Set-Location "c:\Users\ishan\OneDrive\Desktop\smart_campus-feature-integration-foundation\smart_campus-feature-integration-foundation\frontend"
  npm run dev
  ```
- **URLs & Seeded Demo Credentials** (from `smart_campus-feature-integration-foundation/backend/app/seed.py:69-73`):
  - **Web App:** `http://localhost:5173` (Quick-login buttons are on the `/login` page)
  - **Swagger / OpenAPI Docs:** `http://127.0.0.1:8000/docs`
  - **Student:** `student@campus.edu` / `password123` -> `/student`
  - **Staff (`MAINTENANCE`):** `staff@campus.edu` / `password123` -> `/staff`
  - **Super Admin:** `admin@campus.edu` / `password123` -> `/admin`

#### Option 2 — Hardened Backend (`backend/backend/`) + Expanded 10-Page UI (`frontend/frontend/`)
Use this option to inspect the hardened Nov 6 API (`IncidentReport`, `IncidentActionHistory`, strict RBAC) via Swagger `/docs` and preview the Nov 9 10-page UI. *(Caveat: live browser `uvicorn` + `vite` E2E was not executed in this audit; `backend/backend/app/seed.py` seeds only roles/departments without demo users, `StudentDashboard` & `StaffDashboard` hide incident tables while `*_SCOPE_CONFIRMED = false`, `AnalyticsDashboard` & `SuperAdminDashboard` are static placeholders, and `ReportIncident` triggers `422` due to `date`/`time` + `extra="forbid"`.)*

- **Terminal 1 (Hardened Backend on `http://127.0.0.1:8000`):**
  ```powershell
  Set-Location "c:\Users\ishan\OneDrive\Desktop\smart_campus-feature-integration-foundation\backend\backend"
  Get-Content .env | Where-Object { $_ -and $_ -notmatch '^#' } | ForEach-Object { $k, $v = $_ -split '=', 2; [Environment]::SetEnvironmentVariable($k.Trim(), $v.Trim(), "Process") }
  .\.venv\Scripts\alembic.exe upgrade head
  .\.venv\Scripts\python.exe -m app.seed
  .\.venv\Scripts\uvicorn.exe app.main:app --reload --host 127.0.0.1 --port 8000
  ```
- **Terminal 2 (Expanded Frontend on `http://localhost:5173`):**
  ```powershell
  Set-Location "c:\Users\ishan\OneDrive\Desktop\smart_campus-feature-integration-foundation\frontend\frontend"
  npm run dev
  ```
- **URLs & User Provisioning:**
  - **Swagger / OpenAPI Docs:** `http://127.0.0.1:8000/docs` (use `POST /auth/register` to create a `STUDENT` account, or insert `STAFF`/`DEPARTMENT_HEAD`/`SUPER_ADMIN` accounts in Python using `app.security.hash_password`).
  - **Web App:** `http://localhost:5173/login` (routes to `/student`, `/staff`, `/department`, `/admin`, `/super-admin`, `/report-incident`, `/my-incidents`, `/incident/:incidentId`, `/analytics`).
