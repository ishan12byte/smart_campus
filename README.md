# Smart Campus — Incident Management & Decision Intelligence Platform

Unified, self-contained workspace for the **Smart Campus** full-stack application, combining:

- **`backend/`** — FastAPI + SQLAlchemy backend with Alembic migrations, RBAC (`STUDENT`, `STAFF`, `DEPARTMENT_HEAD`, `SUPER_ADMIN`), integrated hardened `decision_engine/`, integrated `ai/` advisory pipeline (TF-IDF + context-aware candidate ranking, semantic recurrence, evidence fusion, and human authorization), notifications, analytics, and `195` automated pytest tests.
- **`frontend/`** — 10-page React 19 + Vite 8 web UI with role-scoped dashboards, incident reporting & evidence upload, incident lifecycle & assignment workflows, analytics, and browser E2E tests (`tests/assignmentE2E.test.mjs`).
- **`ai-intelligence/`** — Standalone AI & Decision Engine package (`ai/` 16-component advisory library, `ai/data/` synthetic datasets & evaluation scripts, `ai/tests/` with `155` tests, and `decision_engine/tests/` with `119` tests).
- **`Smart_Campus_Technical_Audit_Corrections_and_Walkthrough.md`** — Technical audit companion and architectural notes.

---

## Project Structure

```text
smart_campus_final/
├── .gitignore
├── README.md
├── Smart_Campus_Technical_Audit_Corrections_and_Walkthrough.md
├── backend/
│   ├── .env.example
│   ├── alembic.ini
│   ├── requirements.txt
│   ├── alembic/                 # Database migrations (SQLite & PostgreSQL compatible)
│   ├── app/                     # FastAPI app, ORM models, RBAC, routes, seed, services
│   ├── ai/                      # Integrated AI advisory pipeline
│   ├── decision_engine/         # Hardened deterministic priority/assignment/escalation engine
│   └── tests/                   # Backend API, security, AI, and decision engine tests
├── frontend/
│   ├── .env.example
│   ├── eslint.config.js
│   ├── index.html
│   ├── package.json
│   ├── package-lock.json
│   ├── public/
│   ├── src/                     # React pages, components, services, and unit tests
│   ├── tests/                   # CDP browser E2E test suite (assignmentE2E.test.mjs)
│   └── vite.config.js
└── ai-intelligence/
    ├── LICENSE
    ├── README.md                # Full AI & Decision Engine specification
    ├── requirements.txt
    ├── ai/                      # Advisory pipeline, synthetic datasets (ai/data/), and tests
    └── decision_engine/         # Standalone hardened Decision Engine & tests
```

---

## Prerequisites

- **Python** `3.11+` (verified on Python `3.13.4`)
- **Node.js** `20+` and **npm** (verified on Node `v22.14.0`, npm `10.9.2`)
- **Database**: SQLite works out-of-the-box with zero external services; PostgreSQL is supported via `DATABASE_URL` in `backend/.env`.
- **Browser (for E2E tests only)**: Microsoft Edge or Google Chrome installed locally (or set `E2E_BROWSER_PATH`).

---

## Quick Start (Local Development)

### 1. Backend Setup & Run

#### PowerShell (Windows)
```powershell
cd backend
Copy-Item .env.example .env
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt

# Run migrations and seed roles, departments, and demo accounts
.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\python.exe -m app.seed

# Start FastAPI server on http://localhost:8000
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

> **Note:** For production or shared environments, replace `JWT_SECRET_KEY` in `backend/.env` with a strong 32+ character secret.

### 2. Frontend Setup & Run

In a second terminal:

#### PowerShell (Windows)
```powershell
cd frontend
Copy-Item .env.example .env
npm ci
npm run dev
```

#### Bash (macOS / Linux)
```bash
cd frontend
cp .env.example .env
npm ci
npm run dev
```

The UI runs at `http://localhost:5173` and connects to the backend at `VITE_API_BASE_URL` (`http://localhost:8000` by default).

---

## Demo Accounts (Created by `python -m app.seed`)

All seeded accounts share the demo password **`password123`**:

| Role | Email | Department |
|---|---|---|
| `STUDENT` | `student@campus.edu` | `IT` |
| `STAFF` | `staff@campus.edu` | `MAINTENANCE` |
| `STAFF` | `it.staff@campus.edu` | `IT` |
| `STAFF` | `exam.staff@campus.edu` | `EXAMINATION` |
| `DEPARTMENT_HEAD` | `head@campus.edu` | `MAINTENANCE` |
| `DEPARTMENT_HEAD` | `exam.head@campus.edu` | `EXAMINATION` |
| `DEPARTMENT_HEAD` | `it.head@campus.edu` | `IT` |
| `SUPER_ADMIN` | `admin@campus.edu` | `ADMINISTRATION` |

Additional department staff and head accounts (`security.*`, `sanitation.*`, `academic.*`, `admin.*`) are defined in `backend/app/seed.py`.

---

## Verification & Test Commands

### 1. Backend Migrations, Seeding & Pytest Suite (`195` tests)

```powershell
cd backend
.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\python.exe -m app.seed
.\.venv\Scripts\python.exe -B -m pytest -p no:cacheprovider -q
```

### 2. AI Intelligence & Decision Engine Package (`119` + `155` tests)

Install the AI dependencies (`pytest`, `scikit-learn`, `sentence-transformers`) into a Python environment (note: embedding tests use HuggingFace `sentence-transformers/all-MiniLM-L6-v2`):

```powershell
cd ai-intelligence
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -B -m pytest -p no:cacheprovider -q decision_engine/tests
.\.venv\Scripts\python.exe -B -m pytest -p no:cacheprovider -q ai/tests
```

*(On macOS/Linux, use `./.venv/bin/python` instead of `.\.venv\Scripts\python.exe`, or run `python -B -m pytest ...` in an active Python environment that already has `requirements.txt` installed.)*

Optional dataset validation & demo scripts (from inside `ai-intelligence/`):

```powershell
python ai/data/validate_dataset.py
python ai/data/run_candidate_demo.py
python ai/data/run_recurrence_demo.py
python ai/data/evaluate_semantic_matcher.py
python ai/data/compare_matchers.py
```

### 3. Frontend Lint, Unit Tests, Build & Browser E2E

Ensure `backend/.venv` and `frontend/node_modules` are installed, then from `frontend/`:

```powershell
cd frontend
npm run lint
npm run build
node --test src/utils/assignmentHelpers.test.js
node --test tests/assignmentE2E.test.mjs
```

`tests/assignmentE2E.test.mjs` automatically spawns a temporary SQLite-backed FastAPI server (`../backend`), a Vite dev server, and headless Edge/Chrome via CDP to verify end-to-end Super Admin, Admin, Department Head, Staff, and `IncidentDetails` assignment workflows.
