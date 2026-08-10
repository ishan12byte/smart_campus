import assert from "node:assert/strict";
import test from "node:test";

import {
  formatAssignmentSuccessMessage,
  getAssignmentButtonState,
  getEligibleStaffForIncident,
  resolveSelectedStaffId,
} from "./assignmentHelpers.js";
import { assignIncident } from "../services/incidents.js";

test("getEligibleStaffForIncident filters by department and allows all when unrouted", () => {
  const workload = [
    { user_id: 2, name: "Maint Staff", department_id: 3, active_incidents: 1 },
    { user_id: 6, name: "Exam Staff", department_id: 1, active_incidents: 0 },
  ];

  const examInc = { id: 2, responsible_department_id: 1 };
  assert.deepEqual(
    getEligibleStaffForIncident(workload, examInc).map((s) => s.user_id),
    [6]
  );

  const unroutedInc = { id: 9, responsible_department_id: null };
  assert.deepEqual(
    getEligibleStaffForIncident(workload, unroutedInc).map((s) => s.user_id),
    [2, 6]
  );

  assert.deepEqual(getEligibleStaffForIncident(null, examInc), []);
});

test("resolveSelectedStaffId handles unassigned, assigned, overrides, and stale selections", () => {
  const deptStaff = [
    { user_id: 6, name: "Raman", department_id: 1, active_incidents: 0 },
    { user_id: 7, name: "Exam Staff", department_id: 1, active_incidents: 1 },
  ];

  // Unassigned defaults to empty string
  assert.equal(
    resolveSelectedStaffId({ id: 2, assigned_to_id: null }, deptStaff, undefined),
    ""
  );

  // Assigned defaults to current assignee
  assert.equal(
    resolveSelectedStaffId({ id: 3, assigned_to_id: 7 }, deptStaff, undefined),
    "7"
  );

  // User override is respected if valid
  assert.equal(
    resolveSelectedStaffId({ id: 3, assigned_to_id: 7 }, deptStaff, "6"),
    "6"
  );

  // User clearing dropdown to "" is respected
  assert.equal(
    resolveSelectedStaffId({ id: 3, assigned_to_id: 7 }, deptStaff, ""),
    ""
  );

  // Stale override (e.g., user moved/deactivated) safely falls back to defaultSelected
  assert.equal(
    resolveSelectedStaffId({ id: 3, assigned_to_id: 7 }, deptStaff, "999"),
    "7"
  );
});

test("getAssignmentButtonState distinguishes Assign, Assigned, Reassign, disabled, and busy", () => {
  const deptStaff = [
    { user_id: 6, name: "Raman", department_id: 1 },
    { user_id: 7, name: "Exam Staff", department_id: 1 },
  ];

  // No staff available
  const noStaff = getAssignmentButtonState({
    incident: { id: 2, assigned_to_id: null },
    selectedStaffId: "",
    deptStaff: [],
  });
  assert.equal(noStaff.disabled, true);
  assert.equal(noStaff.label, "Assign");

  // Unassigned, no selection yet -> disabled
  const unassignedEmpty = getAssignmentButtonState({
    incident: { id: 2, assigned_to_id: null },
    selectedStaffId: "",
    deptStaff,
  });
  assert.equal(unassignedEmpty.disabled, true);
  assert.equal(unassignedEmpty.label, "Assign");

  // Unassigned, staff selected -> enabled
  const unassignedReady = getAssignmentButtonState({
    incident: { id: 2, assigned_to_id: null },
    selectedStaffId: "7",
    deptStaff,
  });
  assert.equal(unassignedReady.disabled, false);
  assert.equal(unassignedReady.label, "Assign");

  // Already assigned, same staff selected -> disabled ("Assigned") to prevent duplicate clicks
  const unchanged = getAssignmentButtonState({
    incident: { id: 1, assigned_to_id: 2 },
    selectedStaffId: "2",
    deptStaff: [{ user_id: 2, name: "Maint Staff", department_id: 3 }],
  });
  assert.equal(unchanged.disabled, true);
  assert.equal(unchanged.label, "Assigned");

  // Already assigned, different staff selected -> enabled ("Reassign")
  const reassign = getAssignmentButtonState({
    incident: { id: 3, assigned_to_id: 7 },
    selectedStaffId: "6",
    deptStaff,
  });
  assert.equal(reassign.disabled, false);
  assert.equal(reassign.label, "Reassign");

  // Busy row -> disabled ("Assigning...")
  const saving = getAssignmentButtonState({
    incident: { id: 3, assigned_to_id: 7 },
    selectedStaffId: "6",
    deptStaff,
    busy: true,
    isBusyRow: true,
  });
  assert.equal(saving.disabled, true);
  assert.equal(saving.label, "Assigning...");
});

test("formatAssignmentSuccessMessage formats incident code and assignee name", () => {
  assert.equal(
    formatAssignmentSuccessMessage({ id: 2, assigned_resource_name: "Examination Staff" }),
    "Assigned INC-002 to Examination Staff."
  );
  assert.equal(
    formatAssignmentSuccessMessage({ id: 12 }, "Raman"),
    "Assigned INC-012 to Raman."
  );
});

test("assignIncident validates inputs and sends POST /incidents/{id}/assign", async () => {
  const store = new Map([["token", "test-jwt"]]);
  globalThis.localStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };

  let called = null;
  globalThis.fetch = async (url, options) => {
    called = { url, options };
    return {
      ok: true,
      status: 200,
      headers: { get: () => "application/json" },
      json: async () => ({
        id: 2,
        assigned_to_id: 7,
        assigned_resource_name: "Examination Staff",
      }),
    };
  };

  await assert.rejects(() => assignIncident(2, ""), /select an active staff/i);
  await assert.rejects(() => assignIncident(2, 0), /select an active staff/i);
  await assert.rejects(() => assignIncident("", 7), /Invalid incident ID/i);
  assert.equal(called, null);

  const result = await assignIncident(2, "7", "  Assigning exam staff  ");
  assert.equal(result.assigned_to_id, 7);
  assert.match(called.url, /\/incidents\/2\/assign$/);
  assert.equal(called.options.method, "POST");
  assert.equal(called.options.headers.Authorization, "Bearer test-jwt");
  assert.deepEqual(JSON.parse(called.options.body), {
    staff_user_id: 7,
    note: "Assigning exam staff",
  });
});
