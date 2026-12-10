# Smart Campus — Incident Management & Decision Intelligence Platform

A unified full-stack campus operations platform combining a **10-page React 19 UI**, a **role-scoped FastAPI backend**, a **hardened deterministic Decision Engine**, and an **advisory AI Orchestrator** with human-in-the-loop review and authorization.

---

## Key Capabilities

- **Role-Based Access Control (RBAC) & Separation of Duties:** Enforced server-side across `STUDENT`, `STAFF`, `DEPARTMENT_HEAD`, and `SUPER_ADMIN` roles with JWT authentication (`PyJWT` + `pwdlib` Argon2 password hashing) and strict department scoping.
- **Privacy-Safe Campus Search & Co-Reporting:** Reporters can search existing campus incidents (`GET /incidents/search`) before filing without exposing reporter or staff PII, and duplicate/session reports automatically attach as co-reports (`IncidentReport`) with unified resolution notifications.
- **Hardened Deterministic Decision Engine (`decision_engine/`):**
  - Routes across **7 campus categories & departments**: `EXAMINATION`, `ACADEMIC_ADMINISTRATION`, `MAINTENANCE`, `SANITATION`, `IT`, `SECURITY`, `ADMINISTRATION`.
  - Computes weighted priority scores (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`) plus immediate **emergency overrides** (`FIRE`, `MEDICAL_EMERGENCY`, `IMMEDIATE_SECURITY_THREAT`, `MAJOR_ELECTRICAL_HAZARD`, `CRITICAL_CYBER_INCIDENT`, `CRITICAL_INFRASTRUCTURE`).
  - Performs workload-aware staff assignment (`8.0h` default capacity, `1.0h` per active incident), recurrence matching, SLA deadline tracking, and multi-tier escalation (`NONE` → `DEPARTMENT_HEAD` → `SUPER_ADMIN`).
- **Advisory AI Pipeline & Human Authorization Gate (`ai/`):**
  - Runs `CampusAIOrchestrator` (`TF-IDF` + `ContextAwareScorer` fallback in backend; optional `sentence-transformers/all-MiniLM-L6-v2` in `ai-intelligence/`) to rank similar candidates, evaluate semantic recurrence, and fuse `SERVICE_RECORD` + `HUMAN_FEEDBACK` evidence.
  - Department Heads and Super Admins review candidate matches (`CONFIRM_DUPLICATE`, `RELATED_EVENT`, `SEPARATE_INCIDENT`, `FALSE_MATCH`) and authorize/amend/reject AI recommendations (`HumanAuthorizationRecord`), feeding live `FeedbackEvaluator` precision/recall/F1 metrics into `/analytics/summary`.
- **Full Audit Trail, Evidence & Notifications:** Tracks every assignment, status transition, and AI decision in `IncidentActionHistory`, supports 10 MB PDF/image evidence attachments, and delivers persistent assignment, escalation, resolution, and campus announcement notifications.

---

## Architecture

```mermaid
flowchart LR
    UI["React 19 + Vite 8 UI<br/>(10 Role-Scoped Pages)"] -->|REST + JWT| API["FastAPI Backend<br/>(RBAC, Routes, Alembic ORM)"]
    API -->|Priority, Routing,<br/>Workload, Escalation| DE["Hardened Decision Engine<br/>(decision_engine/)"]
    API -->|Advisory Ranking,<br/>Evidence Fusion| AI["CampusAIOrchestrator<br/>(ai/)"]
    AI -->|Human Review Gate| HR["Department Head /<br/>Super Admin Authorization"]
    HR --> DB[("SQLite / PostgreSQL<br/>(12 Tables)")]
    API --> DB
```

---

## Role & Lifecycle Matrix

| Role | Primary Capabilities |
|---|---|
| **`STUDENT`** | Privacy-safe campus search, report incidents with evidence (`PDF/PNG/JPEG/WEBP/GIF`), track `My Incidents`, verify or reopen resolved own reports, view notifications & announcements. |
| **`STAFF`** | View assigned tasks & department complaints, claim unassigned department incidents, execute `acknowledge` → `start` → `resolve`, upload evidence, and track personal cross-department reports. |
| **`DEPARTMENT_HEAD`** | Scoped department overview, assign/reassign incidents to active department staff, review AI candidates & confirm/amend/reject AI recommendations, monitor priorities/escalations, verify resolutions, access analytics. |
| **`SUPER_ADMIN`** | Campus-wide monitoring & cross-department assignment, user & role provisioning (`PATCH /users/{id}` with self-lockout protection), department management, campus announcements, and full analytics + AI evaluation metrics. |

**Incident Lifecycle:** `REPORTED` → `ACKNOWLEDGED` → `IN_PROGRESS` → `RESOLVED` → `VERIFIED` (or `REOPENED` → `IN_PROGRESS`)

---

## Project Structure

```text
smart_campus/
├── .gitignore
├── LICENSE                                  # MIT License
├── README.md
├── backend/
│   ├── .env.example                         # SQLite (default) or PostgreSQL + JWT settings
│   ├── alembic.ini
│   ├── requirements.txt                     # FastAPI 0.141, SQLAlchemy 2.0, Alembic 1.20, Pydantic 2.13
│   ├── alembic/versions/                    # Dialect-portable migrations (0f4034700000 -> f1a2b3c4d5e6)
│   ├── app/
│   │   ├── main.py                          # FastAPI entrypoint & CORS configuration
│   │   ├── auth.py                          # Registration, login, /auth/me, public departments
│   │   ├── rbac.py                          # Role guards & visibility scoping
│   │   ├── schemas.py                       # Strict Pydantic v2 request/response schemas
│   │   ├── seed.py                          # Idempotent seeding for 4 roles, 7 departments & demo users
│   │   ├── models/                          # User, Role, Department, Incident*, Notification, Announcement
│   │   ├── routes/                          # incidents, users, departments, roles, notifications, analytics
│   │   └── services/                        # decision_engine_adapter.py & ai_service.py
│   ├── ai/                                  # Integrated AI advisory pipeline
│   ├── decision_engine/                     # Hardened deterministic priority/assignment/escalation engine
│   └── tests/                               # 195 pytest tests (API, RBAC, AI, assignment & full scenarios)
├── frontend/
│   ├── .env.example                         # VITE_API_BASE_URL=http://localhost:8000
│   ├── eslint.config.js
│   ├── index.html
│   ├── package.json                         # React 19, React Router 7, Vite 8, ESLint 10
│   ├── public/
│   ├── src/
│   │   ├── App.jsx                          # Role-protected routes & live /auth/me session sync
│   │   ├── pages/                           # Login + 9 role/incident/analytics pages
│   │   ├── services/                        # api.js, auth.js, incidents.js
│   │   └── utils/                           # assignmentHelpers.js + unit tests
│   ├── tests/
│   │   └── assignmentE2E.test.mjs           # Headless Edge/Chrome CDP full-stack E2E suite
│   └── vite.config.js
└── ai-intelligence/
    ├── LICENSE
    ├── README.md                            # Complete AI & Decision Engine design specification
    ├── requirements.txt                     # pytest, scikit-learn, sentence-transformers
    ├── ai/                                  # 16-component advisory pipeline, synthetic CSVs & 155 tests
    └── decision_engine/                     # Standalone hardened Decision Engine & 119 tests
```

---

## Prerequisites

- **Python** `3.11+` (verified on `3.13.4`)
- **Node.js** `20+` and **npm** (verified on Node `v22.14.0`, npm `10.9.2`)
- **Database:** SQLite works out-of-the-box with zero external setup; PostgreSQL (`psycopg2-binary` included) is supported via `DATABASE_URL` in `backend/.env`.
- **Browser (E2E test only):** Microsoft Edge or Google Chrome (or set `E2E_BROWSER_PATH`).

---

## Quick Start (Local Development)

### 1. Backend Setup & Launch (`http://localhost:8000`)

#### PowerShell (Windows)
```powershell
cd backend
Copy-Item .env.example .env
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt

# Apply migrations and seed roles, departments, and demo accounts
.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\python.exe -m app.seed

# Start FastAPI server (Swagger UI at http://127.0.0.1:8000/docs)
.\.venv\Scripts\uvicorn.exe app.main:app --reload --host 127.0.0.1 --port 8000
```

#### Bash (macOS / Linux)
```bash
cd backend
cp .env.example .env
python3 -m venv .venv
./.venv/bin/pip install -r requirements.txt

./.venv/bin/alembic upgrade head
./.venv/bin/python -m app.seed

./.venv/bin/uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

> **Security Note:** Replace `JWT_SECRET_KEY=replace-with-secure-secret` in `backend/.env` with a strong 32+ character secret before deploying beyond localhost.

### 2. Frontend Setup & Launch (`http://localhost:5173`)

In a second terminal:

```powershell
# PowerShell (Windows) — use `cp .env.example .env` on macOS/Linux
cd frontend
Copy-Item .env.example .env
npm ci
npm run dev
```

Open **`http://localhost:5173/login`** in your browser.

---

## Seeded Demo Accounts

Running `python -m app.seed` creates accounts across all 4 roles and 7 departments (all sharing password **`password123`**), accessible via the Quick-Fill buttons and dropdown on `/login`:

| Role | Email | Department |
|---|---|---|
| `STUDENT` | `student@campus.edu` | Information Technology (`IT`) |
| `STAFF` | `staff@campus.edu` | Maintenance (`MAINTENANCE`) |
| `STAFF` | `it.staff@campus.edu` | Information Technology (`IT`) |
| `STAFF` | `exam.staff@campus.edu` | Examination (`EXAMINATION`) |
| `DEPARTMENT_HEAD` | `head@campus.edu` | Maintenance (`MAINTENANCE`) |
| `DEPARTMENT_HEAD` | `exam.head@campus.edu` | Examination (`EXAMINATION`) |
| `DEPARTMENT_HEAD` | `it.head@campus.edu` | Information Technology (`IT`) |
| `DEPARTMENT_HEAD` | `security.head@campus.edu` | Security (`SECURITY`) |
| `SUPER_ADMIN` | `admin@campus.edu` | Administration (`ADMINISTRATION`) |

*(Additional seeded accounts for Sanitation, Academic Administration, Administration, and Security staff/heads are defined in `backend/app/seed.py`.)*

---

## API Endpoints Overview

| Group | Endpoints |
|---|---|
| **Auth** | `POST /auth/register`, `POST /auth/login`, `GET /auth/me`, `GET /auth/departments` |
| **Incidents & Lifecycle** | `GET /incidents/categories`, `GET /incidents/search`, `GET /incidents/staff-workload`, `POST /incidents`, `GET /incidents`, `GET /incidents/{id}`, `GET /incidents/{id}/reports`, `GET /incidents/{id}/history`, `POST /incidents/{id}/assign`, `POST /incidents/{id}/action/{action}` |
| **Evidence** | `POST /incidents/{id}/evidence`, `GET /incidents/{id}/evidence`, `GET /incidents/{id}/evidence/{evidence_id}` |
| **AI & Human Review** | `GET /incidents/{id}/ai`, `POST /incidents/{id}/ai/analyze`, `POST /incidents/{id}/ai/candidates/review`, `POST /incidents/{id}/ai/authorize` |
| **Admin, Users & Alerts** | `GET/POST /users/`, `GET/PATCH /users/{id}`, `GET/POST /departments`, `PUT /departments/{id}`, `GET /roles`, `GET /analytics/summary`, `GET /notifications`, `POST /notifications/{id}/read`, `GET/POST /announcements` |

---

## Verification & Test Suites

### 1. Backend Suite (`195` tests)
```powershell
cd backend
.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\python.exe -m app.seed
.\.venv\Scripts\python.exe -B -m pytest -p no:cacheprovider -q
```

### 2. Standalone AI Intelligence & Decision Engine (`119` + `155` tests)
```powershell
cd ai-intelligence
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -B -m pytest -p no:cacheprovider -q decision_engine/tests
.\.venv\Scripts\python.exe -B -m pytest -p no:cacheprovider -q ai/tests
```
*(Use `./.venv/bin/python` on macOS/Linux. Optional dataset & matcher CLI scripts under `ai/data/`: `validate_dataset.py`, `run_candidate_demo.py`, `run_recurrence_demo.py`, `evaluate_semantic_matcher.py`, and `compare_matchers.py`.)*

### 3. Frontend Lint, Unit Tests, Build & Browser E2E
```powershell
cd frontend
npm run lint
npm run build
node --test src/utils/assignmentHelpers.test.js
node --test tests/assignmentE2E.test.mjs
```
`tests/assignmentE2E.test.mjs` launches an isolated temporary SQLite FastAPI server (`../backend`), a Vite dev server, and headless Edge/Chrome over CDP to verify login, assignment, reassignment, `Quick` modal error handling, department scoping, and staff task visibility end-to-end.

---

## Contributors & License

- **Contributors:** Ishan Gupta (`ishan12byte`), Viyati Jain, Ishika Vig, Himanshu Saini
- **License:** [MIT License](LICENSE)
