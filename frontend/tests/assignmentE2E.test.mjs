import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_DIR = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(FRONTEND_DIR, "..");
const BACKEND_DIR = path.join(REPO_ROOT, "backend");
const PYTHON_EXE = [
  process.env.E2E_PYTHON_PATH,
  path.join(BACKEND_DIR, ".venv", "Scripts", "python.exe"),
  path.join(BACKEND_DIR, ".venv", "bin", "python"),
].find((p) => p && fs.existsSync(p)) || path.join(BACKEND_DIR, ".venv", "Scripts", "python.exe");
const VITE_BIN = path.join(FRONTEND_DIR, "node_modules", "vite", "bin", "vite.js");

function findBrowserExecutable() {
  const candidates = [
    process.env.E2E_BROWSER_PATH,
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function waitForHttp(url, timeoutMs = 20000) {
  const start = Date.now();
  let lastErr;
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok || res.status < 500) return;
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${url}: ${lastErr?.message || "no response"}`);
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.eventListeners = new Map();
  }

  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
    this.ws.addEventListener("message", (evt) => {
      const msg = JSON.parse(String(evt.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) {
          reject(new Error(`CDP ${msg.error.message || JSON.stringify(msg.error)}`));
        } else {
          resolve(msg.result);
        }
      } else if (msg.method) {
        const listeners = this.eventListeners.get(msg.method) || [];
        for (const fn of listeners) fn(msg.params, msg.sessionId);
      }
    });
  }

  on(method, fn) {
    const list = this.eventListeners.get(method) || [];
    list.push(fn);
    this.eventListeners.set(method, list);
  }

  send(method, params = {}, sessionId = undefined) {
    const id = this.nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
    });
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}

async function createPageHelper(cdp, pageErrors) {
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.send("Target.attachToTarget", {
    targetId,
    flatten: true,
  });

  cdp.on("Runtime.exceptionThrown", (params, sid) => {
    if (sid === sessionId) {
      pageErrors.push(
        params.exceptionDetails?.exception?.description ||
          params.exceptionDetails?.text ||
          "Uncaught exception"
      );
    }
  });

  await cdp.send("Page.enable", {}, sessionId);
  await cdp.send("Runtime.enable", {}, sessionId);

  const evalExpr = async (expression) => {
    const res = await cdp.send(
      "Runtime.evaluate",
      {
        expression,
        awaitPromise: true,
        returnByValue: true,
      },
      sessionId
    );
    if (res.exceptionDetails) {
      throw new Error(
        res.exceptionDetails.exception?.description ||
          res.exceptionDetails.text ||
          "Evaluation error"
      );
    }
    return res.result?.value;
  };

  const waitFor = async (fnExpr, timeoutMs = 12000, description = "condition") => {
    const start = Date.now();
    let lastVal;
    while (Date.now() - start < timeoutMs) {
      lastVal = await evalExpr(`(() => { return Boolean(${fnExpr}); })()`);
      if (lastVal) return lastVal;
      await new Promise((r) => setTimeout(r, 120));
    }
    const bodySnippet = await evalExpr(`document.body?.innerText?.slice(0, 600) || ""`);
    throw new Error(
      `Timed out waiting for ${description}. Last=${JSON.stringify(lastVal)}. Body=${bodySnippet}`
    );
  };

  const goto = async (url) => {
    await cdp.send("Page.navigate", { url }, sessionId);
    await waitFor(`document.readyState === "complete"`, 10000, `page load ${url}`);
  };

  const setInput = async (selector, value) => {
    const ok = await evalExpr(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    })()`);
    assert.equal(ok, true, `Input not found: ${selector}`);
  };

  const selectOptionByText = async (selector, textSubstring) => {
    const chosen = await evalExpr(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return { ok: false, reason: "missing select" };
      const opt = Array.from(el.options).find((o) => o.textContent.includes(${JSON.stringify(textSubstring)}));
      if (!opt) {
        return {
          ok: false,
          reason: "option not found",
          options: Array.from(el.options).map((o) => ({ value: o.value, text: o.textContent })),
        };
      }
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set;
      setter.call(el, opt.value);
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return { ok: true, value: opt.value, text: opt.textContent };
    })()`);
    assert.equal(chosen.ok, true, `Failed selecting "${textSubstring}" on ${selector}: ${JSON.stringify(chosen)}`);
    return chosen;
  };

  const click = async (selector) => {
    const ok = await evalExpr(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      el.click();
      return true;
    })()`);
    assert.equal(ok, true, `Element not found to click: ${selector}`);
  };

  return { sessionId, evalExpr, waitFor, goto, setInput, selectOptionByText, click };
}

async function loginInUI(page, frontendUrl, email, password = "password123") {
  await page.goto(`${frontendUrl}/login`);
  await page.waitFor(`Boolean(document.querySelector("#email"))`, 10000, "login form");
  await page.setInput("#email", email);
  await page.setInput("#password", password);
  await page.click('button[type="submit"]');
  await page.waitFor(
    `!window.location.pathname.endsWith("/login") && Boolean(localStorage.getItem("token"))`,
    12000,
    `redirect after login for ${email}`
  );
}

test("Browser E2E: Super Admin, Admin, Department Head, and IncidentDetails assignment flows", async () => {
  const browserExe = findBrowserExecutable();
  assert.ok(browserExe, "Expected Microsoft Edge or Google Chrome to be installed for E2E test");
  assert.ok(fs.existsSync(PYTHON_EXE), `Backend venv python missing at ${PYTHON_EXE}`);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sc-assign-e2e-"));
  const dbPath = path.join(tmpDir, "e2e_test.db").replace(/\\/g, "/");
  const userDataDir = path.join(tmpDir, "browser-profile");
  fs.mkdirSync(userDataDir, { recursive: true });

  const apiPort = await getFreePort();
  const fePort = await getFreePort();
  const cdpPort = await getFreePort();

  const frontendOrigin = `http://127.0.0.1:${fePort}`;
  const apiUrl = `http://127.0.0.1:${apiPort}`;

  const backendScript = `
import os, sys
sys.path.insert(0, os.getcwd())
from app.database import Base, engine, SessionLocal
from app.seed import seed_data
from app.models.department import Department
from app.models.incident import Incident, IncidentReport
from app.models.user import User
from app.main import app
from fastapi.middleware.cors import CORSMiddleware
import uvicorn

Base.metadata.create_all(bind=engine)
seed_data()

db = SessionLocal()
try:
    exam_dept = db.query(Department).filter(Department.code == "EXAMINATION").first()
    maint_dept = db.query(Department).filter(Department.code == "MAINTENANCE").first()
    maint_staff = db.query(User).filter(User.email == "staff@campus.edu").first()
    student = db.query(User).filter(User.email == "student@campus.edu").first()
    # Add a second Examination staff member so we can test assign + reassign
    from app.models.role import Role
    from app.security import hash_password
    staff_role = db.query(Role).filter(Role.name == "STAFF").first()
    if not db.query(User).filter(User.email == "exam.raman@campus.edu").first():
        db.add(User(
            name="Raman",
            email="exam.raman@campus.edu",
            password_hash=hash_password("password123"),
            role_id=staff_role.id,
            department_id=exam_dept.id,
            is_active=True,
        ))
        db.flush()

    # Incident #1: Already assigned Maintenance incident (reproduces repeated assign clicks)
    inc1 = Incident(
        title="Sparking Socket Lab 2",
        description="Electrical socket sparking in lab.",
        category="MAINTENANCE",
        subcategory="ELECTRICAL",
        location="Block C Lab 2",
        reported_by=student.id,
        responsible_department_id=maint_dept.id,
        assigned_to_id=maint_staff.id,
        assigned_resource_name=maint_staff.name,
        priority_score=4.2,
        priority_level="HIGH",
        escalation_level="NONE",
        escalation_reason="No escalation condition has been triggered.",
        status="IN_PROGRESS",
    )
    # Incident #2: Unassigned IN_PROGRESS Examination incident (reproduces Exam Center Not assigned)
    inc2 = Incident(
        title="Exam Center Not assigned",
        description="Exam hall allocation missing for afternoon exam.",
        category="EXAMINATION",
        subcategory="HALL_ALLOCATION",
        location="Exam Center",
        reported_by=student.id,
        responsible_department_id=exam_dept.id,
        assigned_to_id=None,
        assigned_resource_name=None,
        priority_score=4.0,
        priority_level="HIGH",
        escalation_level="DEPARTMENT_HEAD",
        escalation_reason="Incident could not be assigned to an eligible resource.",
        status="IN_PROGRESS",
    )
    # Incident #3: Legacy unrouted incident with responsible_department_id=None
    inc3 = Incident(
        title="Unrouted Projector Failure",
        description="Projector down in seminar hall.",
        category="IT",
        subcategory="HARDWARE",
        location="Seminar Hall 1",
        reported_by=student.id,
        responsible_department_id=None,
        assigned_to_id=None,
        assigned_resource_name=None,
        priority_score=3.0,
        priority_level="MEDIUM",
        escalation_level="NONE",
        escalation_reason="No escalation condition has been triggered.",
        status="REPORTED",
    )
    db.add_all([inc1, inc2, inc3])
    db.flush()
    for inc in (inc1, inc2, inc3):
        db.add(IncidentReport(
            incident_id=inc.id,
            reported_by=student.id,
            title=inc.title,
            description=inc.description,
            category=inc.category,
            subcategory=inc.subcategory,
            location=inc.location,
            impact=3, urgency=3, safety=2, deadline=3, recurrence=1,
            evidence_available=False,
        ))
    db.commit()
finally:
    db.close()

app.add_middleware(
    CORSMiddleware,
    allow_origins=[${JSON.stringify(frontendOrigin)}],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
uvicorn.run(app, host="127.0.0.1", port=${apiPort}, log_level="warning")
`;

  const procs = [];
  let cdp = null;
  const pageErrors = [];

  try {
    const backendProc = spawn(PYTHON_EXE, ["-c", backendScript], {
      cwd: BACKEND_DIR,
      env: {
        ...process.env,
        DATABASE_URL: `sqlite:///${dbPath}`,
        JWT_SECRET_KEY: "e2e-test-jwt-secret-key-1234567890",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    procs.push(backendProc);

    let backendLogs = "";
    backendProc.stdout.on("data", (d) => {
      backendLogs += d.toString();
    });
    backendProc.stderr.on("data", (d) => {
      backendLogs += d.toString();
    });

    await waitForHttp(`${apiUrl}/`).catch((err) => {
      throw new Error(`${err.message}\nBackend logs:\n${backendLogs}`);
    });

    const feProc = spawn(
      process.execPath,
      [VITE_BIN, "--host", "127.0.0.1", "--port", String(fePort), "--strictPort"],
      {
        cwd: FRONTEND_DIR,
        env: {
          ...process.env,
          VITE_API_BASE_URL: apiUrl,
        },
        stdio: ["ignore", "pipe", "pipe"],
      }
    );
    procs.push(feProc);

    let feLogs = "";
    feProc.stdout.on("data", (d) => {
      feLogs += d.toString();
    });
    feProc.stderr.on("data", (d) => {
      feLogs += d.toString();
    });

    await waitForHttp(frontendOrigin).catch((err) => {
      throw new Error(`${err.message}\nFrontend logs:\n${feLogs}`);
    });

    const browserProc = spawn(
      browserExe,
      [
        "--headless=new",
        "--disable-gpu",
        "--no-first-run",
        "--no-default-browser-check",
        `--remote-debugging-port=${cdpPort}`,
        `--user-data-dir=${userDataDir}`,
        "about:blank",
      ],
      { stdio: ["ignore", "pipe", "pipe"] }
    );
    procs.push(browserProc);

    await waitForHttp(`http://127.0.0.1:${cdpPort}/json/version`);
    const versionInfo = await (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).json();
    cdp = new CDPClient(versionInfo.webSocketDebuggerUrl);
    await cdp.connect();
    const page = await createPageHelper(cdp, pageErrors);

    // 1. Login as Super Admin and test /super-admin/assignments
    await loginInUI(page, frontendOrigin, "admin@campus.edu");
    await page.goto(`${frontendOrigin}/super-admin/assignments`);
    await page.waitFor(
      `document.body.innerText.includes("Exam Center Not assigned") && document.querySelector('select[aria-label="Select staff for incident 2"]')`,
      12000,
      "Super Admin assignments table loaded"
    );

    // Incident #1 is already assigned -> button should show "Assigned" and be disabled
    const inc1Btn = await page.evalExpr(`(() => {
      const sel = document.querySelector('select[aria-label="Select staff for incident 1"]');
      const btn = sel?.closest("tr")?.querySelector("button.super-assign-btn");
      return { text: btn?.textContent?.trim(), disabled: btn?.disabled };
    })()`);
    assert.equal(inc1Btn.text, "Assigned");
    assert.equal(inc1Btn.disabled, true);

    // Incident #2 is unassigned -> button starts disabled with "Assign"
    const inc2BtnBefore = await page.evalExpr(`(() => {
      const sel = document.querySelector('select[aria-label="Select staff for incident 2"]');
      const btn = sel?.closest("tr")?.querySelector("button.super-assign-btn");
      return { text: btn?.textContent?.trim(), disabled: btn?.disabled };
    })()`);
    assert.equal(inc2BtnBefore.text, "Assign");
    assert.equal(inc2BtnBefore.disabled, true);

    // Select Examination Staff for Incident #2 and click Assign
    await page.selectOptionByText('select[aria-label="Select staff for incident 2"]', "Examination Staff");
    await page.waitFor(
      `!document.querySelector('select[aria-label="Select staff for incident 2"]')?.closest("tr")?.querySelector("button.super-assign-btn")?.disabled`,
      5000,
      "Incident 2 Assign button enabled"
    );
    await page.evalExpr(`document.querySelector('select[aria-label="Select staff for incident 2"]').closest("tr").querySelector("button.super-assign-btn").click()`);

    await page.waitFor(
      `document.body.innerText.includes("Assigned INC-002 to Examination Staff.") && document.querySelector('select[aria-label="Select staff for incident 2"]')?.closest("tr")?.querySelector("button.super-assign-btn")?.textContent?.trim() === "Assigned"`,
      10000,
      "Super Admin success banner and Assigned button for INC-002"
    );
    const inc2AfterAssign = await page.evalExpr(`(() => {
      const row = document.querySelector('select[aria-label="Select staff for incident 2"]')?.closest("tr");
      const btn = row?.querySelector("button.super-assign-btn");
      return {
        rowText: row?.innerText,
        btnText: btn?.textContent?.trim(),
        btnDisabled: btn?.disabled,
      };
    })()`);
    assert.equal(inc2AfterAssign.btnText, "Assigned");
    assert.equal(inc2AfterAssign.btnDisabled, true);
    assert.match(inc2AfterAssign.rowText, /\(NONE\)/);

    // 2. Test /admin/assignments (AdminDashboard) as Super Admin -> reassign INC-002 to Raman
    await page.goto(`${frontendOrigin}/admin/assignments`);
    await page.waitFor(
      `Boolean(document.querySelector('select[aria-label="Select staff for incident 2"]'))`,
      12000,
      "AdminDashboard assignments loaded"
    );
    await page.selectOptionByText('select[aria-label="Select staff for incident 2"]', "Raman");
    const adminBtnReady = await page.evalExpr(`(() => {
      const btn = document.querySelector('select[aria-label="Select staff for incident 2"]')?.closest("tr")?.querySelector("button.admin-assign-btn");
      return { text: btn?.textContent?.trim(), disabled: btn?.disabled };
    })()`);
    assert.equal(adminBtnReady.text, "Reassign");
    assert.equal(adminBtnReady.disabled, false);
    await page.evalExpr(`document.querySelector('select[aria-label="Select staff for incident 2"]').closest("tr").querySelector("button.admin-assign-btn").click()`);
    await page.waitFor(
      `document.body.innerText.includes("Assigned INC-002 to Raman.")`,
      10000,
      "AdminDashboard reassign banner"
    );

    // 3. Test IncidentDetails (/incident/3 - unrouted incident) as Super Admin
    await page.goto(`${frontendOrigin}/incident/3`);
    await page.waitFor(
      `Boolean(document.querySelector('select[aria-label="Assign or reassign staff"]'))`,
      12000,
      "IncidentDetails staff select for unrouted incident 3"
    );
    await page.selectOptionByText('select[aria-label="Assign or reassign staff"]', "IT Support Staff");
    await page.evalExpr(`(() => {
      const sel = document.querySelector('select[aria-label="Assign or reassign staff"]');
      const btn = sel.parentElement.querySelector("button.student-primary-btn");
      btn.click();
    })()`);
    await page.waitFor(
      `document.body.innerText.includes("Assigned INC-003 to IT Support Staff.")`,
      10000,
      "IncidentDetails assignment banner for unrouted INC-003"
    );

    // 4. Login as Examination Department Head (exam.head@campus.edu) and test /department/assignments + Quick modal + IncidentDetails
    await loginInUI(page, frontendOrigin, "exam.head@campus.edu");
    await page.goto(`${frontendOrigin}/department/assignments`);
    await page.waitFor(
      `Boolean(document.querySelector('select[aria-label="Select staff for incident 2"]'))`,
      12000,
      "DepartmentHead assignments table loaded"
    );
    // Scoped: Incident #1 (Maintenance) must NOT appear in Examination Head's assignments table
    const hasMaintInExam = await page.evalExpr(
      `Boolean(document.querySelector('select[aria-label="Select staff for incident 1"]'))`
    );
    assert.equal(hasMaintInExam, false);

    // Reassign INC-002 to Examination Staff via table
    await page.selectOptionByText('select[aria-label="Select staff for incident 2"]', "Examination Staff");
    await page.evalExpr(`document.querySelector('select[aria-label="Select staff for incident 2"]').closest("tr").querySelector("button.dh-primary-button").click()`);
    await page.waitFor(
      `document.body.innerText.includes("Assigned INC-002 to Examination Staff.")`,
      10000,
      "DepartmentHead table assign banner"
    );

    // Test Quick Modal on /department/overview -> reassign INC-002 to Raman
    await page.goto(`${frontendOrigin}/department/overview`);
    await page.waitFor(
      `document.body.innerText.includes("Exam Center Not assigned")`,
      12000,
      "DepartmentHead overview table loaded"
    );
    await page.evalExpr(`(() => {
      const rows = Array.from(document.querySelectorAll("table.dh-table tbody tr"));
      const row = rows.find((r) => r.innerText.includes("INC-002"));
      const quickBtn = Array.from(row.querySelectorAll("button")).find((b) => b.textContent.trim() === "Quick");
      quickBtn.click();
    })()`);
    await page.waitFor(
      `Boolean(document.querySelector('select[aria-label="Select staff member to assign"]'))`,
      8000,
      "DepartmentHead Quick modal staff select"
    );
    await page.selectOptionByText('select[aria-label="Select staff member to assign"]', "Raman");
    await page.evalExpr(`(() => {
      const sel = document.querySelector('select[aria-label="Select staff member to assign"]');
      sel.parentElement.querySelector("button.dh-primary-button").click();
    })()`);
    await page.waitFor(
      `document.body.innerText.includes("Assigned INC-002 to Raman.") && !document.querySelector(".dh-modal")`,
      10000,
      "DepartmentHead Quick modal reassign success and close"
    );

    // Test IncidentDetails (/incident/2) as Examination Head -> reassign back to Examination Staff
    await page.goto(`${frontendOrigin}/incident/2`);
    await page.waitFor(
      `Boolean(document.querySelector('select[aria-label="Assign or reassign staff"]'))`,
      12000,
      "IncidentDetails for INC-002 as Department Head"
    );
    await page.selectOptionByText('select[aria-label="Assign or reassign staff"]', "Examination Staff");
    await page.evalExpr(`(() => {
      const sel = document.querySelector('select[aria-label="Assign or reassign staff"]');
      sel.parentElement.querySelector("button.student-primary-btn").click();
    })()`);
    await page.waitFor(
      `document.body.innerText.includes("Assigned INC-002 to Examination Staff.")`,
      10000,
      "IncidentDetails reassign banner as Department Head"
    );

    // 4b. Test Department Head on /admin/assignments (AdminDashboard scoped view) -> reassign INC-002 to Raman
    await page.goto(`${frontendOrigin}/admin/assignments`);
    await page.waitFor(
      `Boolean(document.querySelector('select[aria-label="Select staff for incident 2"]'))`,
      12000,
      "AdminDashboard assignments loaded for Department Head"
    );
    const hasMaintInAdminDeptScope = await page.evalExpr(
      `Boolean(document.querySelector('select[aria-label="Select staff for incident 1"]'))`
    );
    assert.equal(hasMaintInAdminDeptScope, false);
    await page.selectOptionByText('select[aria-label="Select staff for incident 2"]', "Raman");
    await page.evalExpr(`document.querySelector('select[aria-label="Select staff for incident 2"]').closest("tr").querySelector("button.admin-assign-btn").click()`);
    await page.waitFor(
      `document.body.innerText.includes("Assigned INC-002 to Raman.")`,
      10000,
      "AdminDashboard reassign banner as Department Head"
    );

    // 4c. Error path: resolve INC-002 via API while Quick modal is open, attempt reassign -> modal shows error, closing modal leaves no stale page error
    await page.goto(`${frontendOrigin}/department/overview`);
    await page.waitFor(
      `document.body.innerText.includes("Exam Center Not assigned")`,
      12000,
      "DepartmentHead overview reloaded for error test"
    );
    await page.evalExpr(`(() => {
      const rows = Array.from(document.querySelectorAll("table.dh-table tbody tr"));
      const row = rows.find((r) => r.innerText.includes("INC-002"));
      const quickBtn = Array.from(row.querySelectorAll("button")).find((b) => b.textContent.trim() === "Quick");
      quickBtn.click();
    })()`);
    await page.waitFor(
      `Boolean(document.querySelector('select[aria-label="Select staff member to assign"]'))`,
      8000,
      "Quick modal reopened for error test"
    );
    // Resolve INC-002 behind the scenes before clicking Reassign in modal
    const resolveStatus = await page.evalExpr(`(async () => {
      const token = localStorage.getItem("token");
      const res = await fetch(${JSON.stringify(apiUrl + "/incidents/2/action/resolve")}, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ note: "Resolved concurrently" }),
      });
      return res.status;
    })()`);
    assert.equal(resolveStatus, 200);
    await page.selectOptionByText('select[aria-label="Select staff member to assign"]', "Examination Staff");
    await page.evalExpr(`(() => {
      const sel = document.querySelector('select[aria-label="Select staff member to assign"]');
      sel.parentElement.querySelector("button.dh-primary-button").click();
    })()`);
    await page.waitFor(
      `Boolean(document.querySelector('.dh-modal [role="alert"]'))`,
      8000,
      "Quick modal surfaces 409 conflict error"
    );
    await page.click(".dh-modal-close");
    await page.waitFor(
      `!document.querySelector(".dh-modal") && !document.querySelector('.dh-page-content > [role="alert"]')`,
      5000,
      "Closing modal leaves no stale actionError alert on page"
    );

    // 4d. Reopen INC-002 via API and assign to Examination Staff as Super Admin on /department/assignments
    await loginInUI(page, frontendOrigin, "admin@campus.edu");
    const reopenStatus = await page.evalExpr(`(async () => {
      const token = localStorage.getItem("token");
      const res = await fetch(${JSON.stringify(apiUrl + "/incidents/2/action/reopen")}, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ note: "Reopening for final staff verification" }),
      });
      return res.status;
    })()`);
    assert.equal(reopenStatus, 200);
    await page.goto(`${frontendOrigin}/department/assignments`);
    await page.waitFor(
      `Boolean(document.querySelector('select[aria-label="Select staff for incident 2"]'))`,
      12000,
      "Super Admin on /department/assignments"
    );
    await page.selectOptionByText('select[aria-label="Select staff for incident 2"]', "Examination Staff");
    await page.evalExpr(`document.querySelector('select[aria-label="Select staff for incident 2"]').closest("tr").querySelector("button.dh-primary-button").click()`);
    await page.waitFor(
      `document.body.innerText.includes("Assigned INC-002 to Examination Staff.")`,
      10000,
      "Super Admin assigns via /department/assignments"
    );

    // 5. Login as Examination Staff (exam.staff@campus.edu) and confirm INC-002 appears in My Assigned Tasks
    await loginInUI(page, frontendOrigin, "exam.staff@campus.edu");
    await page.goto(`${frontendOrigin}/staff/my-tasks`);
    await page.waitFor(
      `document.body.innerText.includes("Exam Center Not assigned")`,
      12000,
      "Staff My Assigned Tasks shows INC-002"
    );

    assert.deepEqual(pageErrors, [], `Unexpected page runtime errors: ${pageErrors.join("; ")}`);
  } finally {
    if (cdp) cdp.close();
    for (const p of procs) {
      try {
        p.kill("SIGKILL");
      } catch {
        // ignore
      }
    }
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // Windows file handle release retry ignored
    }
  }
});
