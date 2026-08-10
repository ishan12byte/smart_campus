import { useCallback, useEffect, useState } from "react";
import {
  NavLink,
  Navigate,
  Route,
  Routes,
  useNavigate,
} from "react-router-dom";
import { getStoredUser, logout as clearAuth } from "../services/auth";
import {
  assignIncident,
  createAnnouncement,
  createDepartment,
  createUser,
  getAnalyticsSummary,
  getAnnouncements,
  getDepartments,
  getIncidents,
  getRoles,
  getStaffWorkload,
  getUsers,
  updateDepartment,
  updateUser,
} from "../services/incidents";
import {
  formatAssignmentSuccessMessage,
  getAssignmentButtonState,
  getEligibleStaffForIncident,
  resolveSelectedStaffId,
} from "../utils/assignmentHelpers";
import "./SuperAdminDashboard.css";

const navigation = [
  { label: "Overview", path: "overview", icon: "▦" },
  { label: "Department Performance", path: "departments", icon: "▤" },
  { label: "Campus Monitoring", path: "monitoring", icon: "◎" },
  { label: "Assignments", path: "assignments", icon: "⇄" },
  { label: "Staff & Users", path: "resources", icon: "♙" },
  { label: "Analytics", path: "analytics", icon: "▥" },
  { label: "Announcements", path: "announcements", icon: "♢" },
];

function isResolvedStatus(status) {
  const s = String(status || "").toUpperCase();
  return ["RESOLVED", "VERIFIED", "CLOSED"].includes(s);
}

function isOverdueIncident(inc) {
  if (isResolvedStatus(inc?.status)) return false;
  if (!inc?.sla_deadline) return false;
  const t = new Date(inc.sla_deadline).getTime();
  return !Number.isNaN(t) && t < Date.now();
}

function PageHeader({ title, description, badgeText = "LIVE DATA" }) {
  return (
    <div className="super-page-header">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      <span className="super-data-label">{badgeText}</span>
    </div>
  );
}

function StatCard({ icon, title, value, note }) {
  return (
    <div className="super-stat-card">
      <div className="super-stat-icon">{icon}</div>
      <div>
        <p className="super-stat-title">{title}</p>
        <h2>{value}</h2>
        <span>{note}</span>
      </div>
    </div>
  );
}

function EmptyState({ title, description }) {
  return (
    <div className="super-empty-state">
      <div className="super-empty-icon">▤</div>
      <h3>{title}</h3>
      <p>{description}</p>
    </div>
  );
}

function IncidentTable({ incidents = [], emptyMessage, onOpen }) {
  return (
    <div className="super-table-wrapper">
      <table className="super-table">
        <thead>
          <tr>
            <th>Incident ID</th>
            <th>Incident</th>
            <th>Department</th>
            <th>Assigned Staff</th>
            <th>Priority</th>
            <th>Escalation</th>
            <th>Status</th>
          </tr>
        </thead>

        <tbody>
          {incidents.length === 0 ? (
            <tr>
              <td colSpan="7" className="super-table-empty">
                {emptyMessage}
              </td>
            </tr>
          ) : (
            incidents.map((incident, index) => (
              <tr
                key={incident.id || index}
                onClick={() => onOpen && onOpen(incident.id)}
                style={{ cursor: onOpen ? "pointer" : "default" }}
              >
                <td>INC-{String(incident.id).padStart(3, "0")}</td>
                <td>{incident.title || "—"}</td>
                <td>{incident.responsible_department_name || incident.category || "—"}</td>
                <td>{incident.assigned_resource_name || "Unassigned"}</td>
                <td>{incident.priority_level || "—"}</td>
                <td>{incident.escalation_level || "NONE"}</td>
                <td>{incident.status || "—"}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

function Overview({ incidents, departments, staffWorkload, analytics, onOpen }) {
  const total = incidents.length;
  const resolved = incidents.filter((i) => isResolvedStatus(i.status)).length;
  const pending = total - resolved;
  const overdue = incidents.filter(isOverdueIncident).length;
  const deptBreakdown = analytics?.department_breakdown || [];

  return (
    <>
      <PageHeader
        title="Super Admin Overview"
        description="Campus-wide incident governance, department performance, and AI monitoring."
      />

      <div className="super-stats-grid">
        <StatCard icon="▣" title="Total Incidents" value={total} note="Across campus" />
        <StatCard icon="✓" title="Resolved Incidents" value={resolved} note="Resolved or verified" />
        <StatCard icon="◷" title="Pending Incidents" value={pending} note="Active queue" />
        <StatCard icon="⚑" title="Overdue Incidents" value={overdue} note="Past SLA deadline" />
        <StatCard icon="▤" title="Departments" value={departments.length} note="Configured units" />
        <StatCard icon="♙" title="Active Staff" value={staffWorkload.length} note="Operational staff" />
      </div>

      <div className="super-content-grid">
        <section className="super-panel">
          <div className="super-panel-heading">
            <div>
              <h2>Department Snapshot</h2>
              <p>Incident distribution and resolution rate by department.</p>
            </div>
          </div>

          {deptBreakdown.length === 0 ? (
            <EmptyState
              title="No department incidents yet"
              description="Metrics populate automatically as incidents are reported."
            />
          ) : (
            <div style={{ display: "grid", gap: "8px" }}>
              {deptBreakdown.map((d) => (
                <div className="super-summary-row" key={d.department_id ?? d.department}>
                  <span>{d.department}</span>
                  <strong>
                    {d.resolved}/{d.total} ({d.resolution_rate}%)
                  </strong>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="super-panel">
          <div className="super-panel-heading">
            <div>
              <h2>AI & Escalation Summary</h2>
              <p>Automated intelligence and human review status.</p>
            </div>
          </div>

          <div className="super-summary-row">
            <span>AI Evaluations Run</span>
            <strong>{analytics?.ai_insights?.total_ai_evaluations ?? 0}</strong>
          </div>
          <div className="super-summary-row">
            <span>Pending Human Authorizations</span>
            <strong>{analytics?.ai_insights?.pending_human_authorizations ?? 0}</strong>
          </div>
          <div className="super-summary-row">
            <span>Recurrence Signals</span>
            <strong>{analytics?.ai_insights?.pattern_detection?.recurrence_signals ?? 0}</strong>
          </div>
          <div className="super-summary-row">
            <span>Avg Resolution Time</span>
            <strong>
              {analytics?.avg_resolution_hours != null
                ? `${analytics.avg_resolution_hours}h`
                : "—"}
            </strong>
          </div>
        </section>
      </div>

      <section className="super-panel super-table-panel">
        <div className="super-panel-heading">
          <div>
            <h2>Recent Campus Incidents</h2>
            <p>Click any row to inspect details or authorize AI recommendations.</p>
          </div>
        </div>

        <IncidentTable
          incidents={incidents.slice(0, 8)}
          emptyMessage="No campus incidents reported yet."
          onOpen={onOpen}
        />
      </section>
    </>
  );
}

function Departments({ departments = [], analytics, onCreateDepartment, onToggleDepartment }) {
  const [searchTerm, setSearchTerm] = useState("");
  const [sortBy, setSortBy] = useState("name");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

  const breakdownMap = {};
  (analytics?.department_breakdown || []).forEach((b) => {
    breakdownMap[b.department_id] = b;
  });

  const enriched = departments.map((d) => {
    const stats = breakdownMap[d.id] || {
      total: 0,
      resolved: 0,
      pending: 0,
      overdue: 0,
      resolution_rate: 0,
    };
    return {
      ...d,
      totalIncidents: stats.total,
      resolved: stats.resolved,
      pending: stats.pending,
      overdue: stats.overdue,
      resolutionRate: stats.resolution_rate,
    };
  });

  const filteredDepartments = enriched
    .filter((d) =>
      String(d.name || "")
        .toLowerCase()
        .includes(searchTerm.trim().toLowerCase())
    )
    .sort((a, b) => {
      if (sortBy === "incidents") return b.totalIncidents - a.totalIncidents;
      if (sortBy === "resolution") return b.resolutionRate - a.resolutionRate;
      return String(a.name || "").localeCompare(String(b.name || ""));
    });

  const totalIncidents = enriched.reduce((sum, d) => sum + d.totalIncidents, 0);
  const totalResolved = enriched.reduce((sum, d) => sum + d.resolved, 0);

  async function handleAdd(e) {
    e.preventDefault();
    if (!code.trim() || !name.trim()) return;
    const ok = await onCreateDepartment({
      code: code.trim().toUpperCase(),
      name: name.trim(),
      description: description.trim() || null,
    });
    if (ok !== false) {
      setCode("");
      setName("");
      setDescription("");
    }
  }

  return (
    <>
      <PageHeader
        title="Department Performance & Admin"
        description="Manage campus departments and compare incident resolution rates."
      />

      <div className="super-stats-grid">
        <StatCard icon="▤" title="Total Departments" value={departments.length} note="Configured units" />
        <StatCard icon="▣" title="Total Incidents" value={totalIncidents} note="Last 30 days" />
        <StatCard icon="✓" title="Resolved Incidents" value={totalResolved} note="Completed" />
      </div>

      <section className="super-panel" style={{ marginBottom: "16px" }}>
        <div className="super-panel-heading">
          <div>
            <h2>Add New Department</h2>
          </div>
        </div>
        <form
          onSubmit={handleAdd}
          style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center" }}
        >
          <input
            type="text"
            placeholder="Code (e.g. HOSTEL)"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
            style={{ padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
          />
          <input
            type="text"
            placeholder="Department Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            style={{ padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
          />
          <input
            type="text"
            placeholder="Description (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            style={{ flex: 1, minWidth: "180px", padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
          />
          <button type="submit" className="super-logout" style={{ background: "#2563eb", color: "#fff" }}>
            + Create Department
          </button>
        </form>
      </section>

      <section className="super-panel super-table-panel">
        <div className="super-filter-bar">
          <input
            type="text"
            placeholder="Search department..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />

          <select value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
            <option value="name">Sort by department</option>
            <option value="incidents">Highest incident volume</option>
            <option value="resolution">Highest resolution rate</option>
          </select>
        </div>

        <div className="super-table-wrapper">
          <table className="super-table">
            <thead>
              <tr>
                <th>Department</th>
                <th>Code</th>
                <th>Total</th>
                <th>Resolved</th>
                <th>Pending</th>
                <th>Overdue</th>
                <th>Resolution Rate</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {filteredDepartments.map((d) => (
                <tr key={d.id}>
                  <td><strong>{d.name}</strong></td>
                  <td>{d.code}</td>
                  <td>{d.totalIncidents}</td>
                  <td>{d.resolved}</td>
                  <td>{d.pending}</td>
                  <td>{d.overdue}</td>
                  <td>{d.resolutionRate}%</td>
                  <td>
                    <button
                      type="button"
                      onClick={() => onToggleDepartment(d)}
                      style={{
                        padding: "4px 10px",
                        borderRadius: "6px",
                        border: "1px solid #cbd5e1",
                        cursor: "pointer",
                        background: d.is_active ? "#dcfce7" : "#fee2e2",
                      }}
                    >
                      {d.is_active ? "Active" : "Inactive"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function Monitoring({ incidents = [], onOpen }) {
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const filteredIncidents = incidents.filter((incident) => {
    const searchableText = [
      incident.id,
      incident.title,
      incident.category,
      incident.responsible_department_name,
      incident.priority_level,
      incident.status,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    const matchesSearch = searchableText.includes(searchTerm.trim().toLowerCase());
    const status = String(incident.status || "").toUpperCase();

    let matchesFilter = true;
    if (statusFilter === "overdue") {
      matchesFilter = isOverdueIncident(incident);
    } else if (statusFilter === "unassigned") {
      matchesFilter = !isResolvedStatus(incident.status) && !incident.assigned_to_id;
    } else if (statusFilter === "critical") {
      matchesFilter = String(incident.priority_level || "").toUpperCase() === "CRITICAL";
    } else if (statusFilter !== "all") {
      matchesFilter = status === statusFilter;
    }
    return matchesSearch && matchesFilter;
  });

  const criticalCount = incidents.filter(
    (i) => String(i.priority_level || "").toUpperCase() === "CRITICAL"
  ).length;
  const inProgressCount = incidents.filter(
    (i) => String(i.status || "").toUpperCase() === "IN_PROGRESS"
  ).length;

  return (
    <>
      <PageHeader
        title="Campus Monitoring"
        description="Search and inspect incidents across all campus departments."
      />

      <div className="super-stats-grid">
        <StatCard icon="▣" title="Total Incidents" value={incidents.length} note="Campus-wide" />
        <StatCard icon="⚑" title="Critical Incidents" value={criticalCount} note="Priority CRITICAL" />
        <StatCard icon="◷" title="In Progress" value={inProgressCount} note="Actively worked" />
      </div>

      <section className="super-panel super-table-panel">
        <div className="super-filter-bar">
          <input
            type="text"
            placeholder="Search by ID, title, department or priority..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />

          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="all">All statuses</option>
            <option value="unassigned">Unassigned (Active)</option>
            <option value="critical">Critical Priority</option>
            <option value="REPORTED">Reported</option>
            <option value="ACKNOWLEDGED">Acknowledged</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="RESOLVED">Resolved</option>
            <option value="VERIFIED">Verified</option>
            <option value="REOPENED">Reopened</option>
            <option value="overdue">Overdue</option>
          </select>
        </div>

        <IncidentTable
          incidents={filteredIncidents}
          emptyMessage="No incidents match your search or selected filters."
          onOpen={onOpen}
        />
      </section>
    </>
  );
}

function Assignments({
  incidents = [],
  staffWorkload = [],
  workloadError = "",
  onAssign,
  onOpen,
  busy,
  busyIncidentId = null,
}) {
  const [filterMode, setFilterMode] = useState("all");
  const [selections, setSelections] = useState({});

  const priorityRank = (inc) => {
    const p = String(inc?.priority_level || "").toUpperCase();
    if (p === "CRITICAL") return 0;
    if (p === "HIGH") return 1;
    if (p === "MEDIUM") return 2;
    return 3;
  };

  const activeIncidents = incidents
    .filter((inc) => !isResolvedStatus(inc.status))
    .sort((a, b) => {
      const aUn = a.assigned_to_id ? 1 : 0;
      const bUn = b.assigned_to_id ? 1 : 0;
      if (aUn !== bUn) return aUn - bUn;
      return priorityRank(a) - priorityRank(b);
    });

  const unassignedCount = activeIncidents.filter((inc) => !inc.assigned_to_id).length;
  const criticalCount = activeIncidents.filter(
    (inc) => String(inc.priority_level || "").toUpperCase() === "CRITICAL"
  ).length;

  const filtered = activeIncidents.filter((inc) => {
    if (filterMode === "unassigned") return !inc.assigned_to_id;
    if (filterMode === "critical") {
      return String(inc.priority_level || "").toUpperCase() === "CRITICAL" || (inc.escalation_level || "NONE") !== "NONE";
    }
    return true;
  });

  return (
    <>
      <PageHeader
        title="Campus Staff Assignments"
        description="Assign unassigned or escalated incidents to active staff in the responsible department."
      />

      <div className="super-stats-grid">
        <StatCard icon="▣" title="Active Incidents" value={activeIncidents.length} note="Open across campus" />
        <StatCard icon="!" title="Unassigned" value={unassignedCount} note="Needs staff assignment" />
        <StatCard icon="⚑" title="Critical Active" value={criticalCount} note="Priority CRITICAL" />
      </div>

      <section className="super-panel super-table-panel">
        <div className="super-filter-bar">
          <select value={filterMode} onChange={(e) => setFilterMode(e.target.value)}>
            <option value="all">All Active Incidents ({activeIncidents.length})</option>
            <option value="unassigned">Unassigned Only ({unassignedCount})</option>
            <option value="critical">Critical / Escalated Only</option>
          </select>
        </div>

        {workloadError && (
          <div
            role="alert"
            style={{
              marginBottom: "14px",
              padding: "10px 12px",
              borderRadius: "8px",
              background: "#fee2e2",
              color: "#991b1b",
              fontSize: "13px",
            }}
          >
            Unable to load staff list: {workloadError}
          </div>
        )}

        <div className="super-table-wrapper">
          <table className="super-table">
            <thead>
              <tr>
                <th>Incident</th>
                <th>Department</th>
                <th>Priority / Escalation</th>
                <th>Current Staff</th>
                <th>Assign Staff</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan="6" className="super-table-empty">
                    No active incidents match this filter.
                  </td>
                </tr>
              ) : (
                filtered.map((inc) => {
                  const deptStaff = getEligibleStaffForIncident(staffWorkload, inc);
                  const selected = resolveSelectedStaffId(
                    inc,
                    deptStaff,
                    selections[inc.id]
                  );
                  const btnState = getAssignmentButtonState({
                    incident: inc,
                    selectedStaffId: selected,
                    deptStaff,
                    busy,
                    isBusyRow: busyIncidentId === inc.id,
                  });
                  return (
                    <tr key={inc.id}>
                      <td
                        onClick={() => onOpen && onOpen(inc.id)}
                        style={{ cursor: onOpen ? "pointer" : "default" }}
                      >
                        <strong>INC-{String(inc.id).padStart(3, "0")}</strong> — {inc.title}
                        <div style={{ fontSize: "12px", color: "#64748b" }}>
                          {inc.location} · {inc.status}
                        </div>
                      </td>
                      <td>{inc.responsible_department_name || inc.category}</td>
                      <td>
                        <strong>{inc.priority_level || "—"}</strong>{" "}
                        <span style={{ fontSize: "12px", color: "#64748b" }}>
                          ({inc.escalation_level || "NONE"})
                        </span>
                      </td>
                      <td>{inc.assigned_resource_name || "Unassigned"}</td>
                      <td>
                        {deptStaff.length === 0 ? (
                          <span style={{ fontSize: "12px", color: "#92400e" }}>
                            {workloadError
                              ? "Staff list unavailable"
                              : `No active staff in ${inc.responsible_department_name || "department"}`}
                          </span>
                        ) : (
                          <select
                            aria-label={`Select staff for incident ${inc.id}`}
                            value={selected}
                            disabled={busy}
                            onChange={(e) =>
                              setSelections((prev) => ({
                                ...prev,
                                [inc.id]: e.target.value,
                              }))
                            }
                            style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
                          >
                            <option value="">Select staff...</option>
                            {deptStaff.map((s) => (
                              <option key={s.user_id} value={s.user_id}>
                                {s.name} ({s.active_incidents} active)
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="super-assign-btn"
                          title={btnState.title}
                          disabled={btnState.disabled}
                          onClick={async () => {
                            const ok = await onAssign(inc.id, selected);
                            if (ok) {
                              setSelections((prev) => {
                                const next = { ...prev };
                                delete next[inc.id];
                                return next;
                              });
                            }
                          }}
                        >
                          {btnState.label}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function Resources({
  staffWorkload,
  users,
  roles,
  departments,
  currentUserId,
  onCreateUser,
  onToggleUser,
  onUpdateUser,
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const defaultRoleId =
    roles.find((r) => r.name === "STAFF")?.id ?? roles[0]?.id ?? "";
  const defaultDeptId = departments[0]?.id ?? "";
  const [roleId, setRoleId] = useState("");
  const [deptId, setDeptId] = useState("");
  const effectiveRoleId = roleId || (defaultRoleId ? String(defaultRoleId) : "");
  const effectiveDeptId = deptId || (defaultDeptId ? String(defaultDeptId) : "");

  const totalAssigned = staffWorkload.reduce((s, r) => s + r.active_incidents, 0);
  const totalCompleted = staffWorkload.reduce((s, r) => s + r.resolved_incidents, 0);

  async function handleAddUser(e) {
    e.preventDefault();
    if (!name.trim() || !email.trim() || !password || !effectiveRoleId || !effectiveDeptId) return;
    const ok = await onCreateUser({
      name: name.trim(),
      email: email.trim(),
      password,
      role_id: Number(effectiveRoleId),
      department_id: Number(effectiveDeptId),
    });
    if (ok !== false) {
      setName("");
      setEmail("");
      setPassword("");
    }
  }

  return (
    <>
      <PageHeader
        title="Staff, Users & Workload"
        description="Manage user accounts, role assignments, and departmental staff workload."
      />

      <div className="super-stats-grid">
        <StatCard icon="♙" title="Active Staff" value={staffWorkload.length} note="Eligible for assignment" />
        <StatCard icon="▣" title="Active Assigned Tasks" value={totalAssigned} note="Open workload" />
        <StatCard icon="✓" title="Completed Tasks" value={totalCompleted} note="Resolved by staff" />
      </div>

      <section className="super-panel" style={{ marginBottom: "16px" }}>
        <div className="super-panel-heading">
          <div>
            <h2>Create Staff / Department Head / User Account</h2>
          </div>
        </div>
        <form
          onSubmit={handleAddUser}
          style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}
        >
          <input
            type="text"
            placeholder="Full Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            style={{ padding: "8px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
          />
          <input
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            style={{ padding: "8px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
          />
          <input
            type="password"
            placeholder="Password (min 6)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={6}
            required
            style={{ padding: "8px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
          />
          <select
            value={effectiveRoleId}
            onChange={(e) => setRoleId(e.target.value)}
            style={{ padding: "8px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
          >
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <select
            value={effectiveDeptId}
            onChange={(e) => setDeptId(e.target.value)}
            style={{ padding: "8px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
          >
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          <button type="submit" className="super-logout" style={{ background: "#2563eb", color: "#fff" }}>
            + Create User
          </button>
        </form>
      </section>

      <section className="super-panel super-table-panel" style={{ marginBottom: "16px" }}>
        <div className="super-panel-heading">
          <div>
            <h2>Staff Workload Distribution</h2>
          </div>
        </div>
        <div className="super-table-wrapper">
          <table className="super-table">
            <thead>
              <tr>
                <th>Staff</th>
                <th>Department</th>
                <th>Active Tasks</th>
                <th>Completed Tasks</th>
                <th>Utilization</th>
              </tr>
            </thead>
            <tbody>
              {staffWorkload.length === 0 ? (
                <tr>
                  <td colSpan="5" className="super-table-empty">
                    No active staff members found.
                  </td>
                </tr>
              ) : (
                staffWorkload.map((row) => (
                  <tr key={row.user_id}>
                    <td>{row.name} ({row.email})</td>
                    <td>{row.department_name}</td>
                    <td>{row.active_incidents}</td>
                    <td>{row.resolved_incidents}</td>
                    <td>{Math.round(row.utilization_ratio * 100)}%</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="super-panel super-table-panel">
        <div className="super-panel-heading">
          <div>
            <h2>All Campus Users ({users.length})</h2>
          </div>
        </div>
        <div className="super-table-wrapper">
          <table className="super-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Department</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>{u.id}</td>
                  <td>{u.name}</td>
                  <td>{u.email}</td>
                  <td>
                    <select
                      value={u.role_id}
                      disabled={u.id === currentUserId}
                      onChange={(e) =>
                        onUpdateUser(u.id, { role_id: Number(e.target.value) })
                      }
                      style={{ padding: "4px 6px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
                    >
                      {roles.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <select
                      value={u.department_id}
                      onChange={(e) =>
                        onUpdateUser(u.id, { department_id: Number(e.target.value) })
                      }
                      style={{ padding: "4px 6px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
                    >
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <button
                      type="button"
                      disabled={u.id === currentUserId}
                      onClick={() => onToggleUser(u)}
                      style={{
                        padding: "4px 10px",
                        borderRadius: "6px",
                        border: "1px solid #cbd5e1",
                        cursor: u.id === currentUserId ? "not-allowed" : "pointer",
                        background: u.is_active ? "#dcfce7" : "#fee2e2",
                        opacity: u.id === currentUserId ? 0.7 : 1,
                      }}
                    >
                      {u.id === currentUserId
                        ? "Active (You)"
                        : u.is_active
                          ? "Active"
                          : "Disabled"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function Analytics({ analytics, onOpenFullAnalytics }) {
  const total = analytics?.total_incidents ?? 0;
  const resolved = analytics?.resolved_incidents ?? 0;
  const rate = analytics?.resolution_rate ?? 0;
  const trends = analytics?.trends || [];
  const maxDayTotal = Math.max(...trends.map((t) => t.total), 1);

  return (
    <>
      <PageHeader
        title="Campus Analytics"
        description="Live incident volume, trends, and resolution performance."
      />

      <div className="super-stats-grid">
        <StatCard icon="▥" title="Total Incidents (30d)" value={total} note="Recorded in period" />
        <StatCard icon="↗" title="Resolution Rate" value={`${rate}%`} note="Resolved / Total" />
        <StatCard icon="✓" title="Resolved Incidents" value={resolved} note="Completed" />
      </div>

      <section className="super-panel">
        <div className="super-panel-heading">
          <div>
            <h2>Daily Incident Trends</h2>
            <p>Total vs. resolved incidents by date.</p>
          </div>
          <button
            type="button"
            className="super-logout"
            onClick={onOpenFullAnalytics}
            style={{ background: "#2563eb", color: "#fff" }}
          >
            Open Full AI Analytics →
          </button>
        </div>

        {trends.length === 0 ? (
          <EmptyState
            title="No incident trends yet"
            description="Submit incidents to populate daily trend charts."
          />
        ) : (
          <div style={{ display: "grid", gap: "10px", marginTop: "10px" }}>
            {trends.map((t) => (
              <div key={t.date} style={{ display: "grid", gap: "4px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px" }}>
                  <span>{t.date}</span>
                  <strong>
                    {t.total} total · {t.resolved} resolved
                  </strong>
                </div>
                <div style={{ height: "8px", background: "#e2e8f0", borderRadius: "6px", overflow: "hidden" }}>
                  <div
                    style={{
                      width: `${Math.round((t.total / maxDayTotal) * 100)}%`,
                      height: "100%",
                      background: "#315ce8",
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}

function Announcements({ announcements, onCreateAnnouncement }) {
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [targetRole, setTargetRole] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    if (!title.trim() || !message.trim()) return;
    const ok = await onCreateAnnouncement({
      title: title.trim(),
      message: message.trim(),
      target_role: targetRole || null,
    });
    if (ok !== false) {
      setTitle("");
      setMessage("");
      setTargetRole("");
    }
  }

  return (
    <>
      <PageHeader
        title="Campus Announcements"
        description="Publish persistent campus-wide or role-targeted announcements."
      />

      <div className="super-announcement-grid">
        <section className="super-panel">
          <div className="super-panel-heading">
            <div>
              <h2>Create Announcement</h2>
              <p>Saved in the database and visible on user portals.</p>
            </div>
          </div>

          <form className="super-announcement-form" onSubmit={handleSubmit}>
            <label htmlFor="announcement-title">Announcement Title</label>
            <input
              id="announcement-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Enter announcement title"
              required
            />

            <label htmlFor="announcement-target">Target Audience</label>
            <select
              id="announcement-target"
              value={targetRole}
              onChange={(e) => setTargetRole(e.target.value)}
              style={{ padding: "8px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
            >
              <option value="">All Campus Users</option>
              <option value="STUDENT">Students Only</option>
              <option value="STAFF">Staff Only</option>
              <option value="DEPARTMENT_HEAD">Department Heads Only</option>
            </select>

            <label htmlFor="announcement-message">Announcement Message</label>
            <textarea
              id="announcement-message"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write your announcement..."
              rows="5"
              required
            />

            <button type="submit">Publish Announcement</button>
          </form>
        </section>

        <section className="super-panel">
          <div className="super-panel-heading">
            <div>
              <h2>Published Announcements ({announcements.length})</h2>
            </div>
          </div>

          {announcements.length === 0 ? (
            <EmptyState
              title="No announcements yet"
              description="Announcements you publish will appear here."
            />
          ) : (
            <div className="super-announcement-list">
              {announcements.map((item) => (
                <article className="super-announcement" key={item.id}>
                  <span>{item.target_role || "ALL ROLES"}</span>
                  <h3>{item.title}</h3>
                  <p>{item.message}</p>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  );
}

function SuperAdminDashboard() {
  const navigate = useNavigate();
  const currentUser = getStoredUser();

  const [incidents, setIncidents] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [staffWorkload, setStaffWorkload] = useState([]);
  const [users, setUsers] = useState([]);
  const [roles, setRoles] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [announcements, setAnnouncements] = useState([]);
  const [error, setError] = useState("");
  const [workloadError, setWorkloadError] = useState("");
  const [assignSuccess, setAssignSuccess] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyIncidentId, setBusyIncidentId] = useState(null);

  const loadAll = useCallback(async () => {
    try {
      setError("");
      setWorkloadError("");
      const [incRes, deptRes, wkRes, usrRes, rlsRes, anaRes, annRes] =
        await Promise.allSettled([
          getIncidents(),
          getDepartments(),
          getStaffWorkload(),
          getUsers(),
          getRoles(),
          getAnalyticsSummary(30),
          getAnnouncements(),
        ]);

      if (incRes.status === "fulfilled") {
        setIncidents(Array.isArray(incRes.value) ? incRes.value : []);
      } else {
        setError(incRes.reason?.message || "Unable to load campus incidents.");
      }

      if (wkRes.status === "fulfilled") {
        setStaffWorkload(Array.isArray(wkRes.value) ? wkRes.value : []);
      } else {
        setWorkloadError(wkRes.reason?.message || "Unable to load staff workload.");
      }

      if (deptRes.status === "fulfilled") {
        setDepartments(Array.isArray(deptRes.value) ? deptRes.value : []);
      }
      if (usrRes.status === "fulfilled") {
        setUsers(Array.isArray(usrRes.value) ? usrRes.value : []);
      }
      if (rlsRes.status === "fulfilled") {
        setRoles(Array.isArray(rlsRes.value) ? rlsRes.value : []);
      }
      if (anaRes.status === "fulfilled") {
        setAnalytics(anaRes.value || null);
      }
      if (annRes.status === "fulfilled") {
        setAnnouncements(Array.isArray(annRes.value) ? annRes.value : []);
      }
    } catch (err) {
      setError(err?.message || "Unable to load Super Admin data.");
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    async function init() {
      try {
        const [incRes, deptRes, wkRes, usrRes, rlsRes, anaRes, annRes] =
          await Promise.allSettled([
            getIncidents(),
            getDepartments(),
            getStaffWorkload(),
            getUsers(),
            getRoles(),
            getAnalyticsSummary(30),
            getAnnouncements(),
          ]);
        if (!isMounted) return;
        if (incRes.status === "fulfilled") {
          setIncidents(Array.isArray(incRes.value) ? incRes.value : []);
        } else {
          setError(incRes.reason?.message || "Unable to load Super Admin data.");
        }
        if (wkRes.status === "fulfilled") {
          setStaffWorkload(Array.isArray(wkRes.value) ? wkRes.value : []);
          setWorkloadError("");
        } else {
          setWorkloadError(wkRes.reason?.message || "Unable to load staff workload.");
        }
        if (deptRes.status === "fulfilled") {
          setDepartments(Array.isArray(deptRes.value) ? deptRes.value : []);
        }
        if (usrRes.status === "fulfilled") {
          setUsers(Array.isArray(usrRes.value) ? usrRes.value : []);
        }
        if (rlsRes.status === "fulfilled") {
          setRoles(Array.isArray(rlsRes.value) ? rlsRes.value : []);
        }
        if (anaRes.status === "fulfilled") {
          setAnalytics(anaRes.value || null);
        }
        if (annRes.status === "fulfilled") {
          setAnnouncements(Array.isArray(annRes.value) ? annRes.value : []);
        }
      } catch (err) {
        if (isMounted) setError(err?.message || "Unable to load Super Admin data.");
      }
    }
    init();
    return () => {
      isMounted = false;
    };
  }, []);

  function handleLogout() {
    clearAuth();
    navigate("/login", { replace: true });
  }

  const handleCreateDepartment = async (payload) => {
    try {
      await createDepartment(payload);
      await loadAll();
      return true;
    } catch (err) {
      setError(err?.message || "Unable to create department.");
      return false;
    }
  };

  const handleToggleDepartment = async (dept) => {
    try {
      await updateDepartment(dept.id, { is_active: !dept.is_active });
      await loadAll();
    } catch (err) {
      setError(err?.message || "Unable to update department.");
    }
  };

  const handleCreateUser = async (payload) => {
    try {
      await createUser(payload);
      await loadAll();
      return true;
    } catch (err) {
      setError(err?.message || "Unable to create user.");
      return false;
    }
  };

  const handleToggleUser = async (usr) => {
    try {
      await updateUser(usr.id, { is_active: !usr.is_active });
      await loadAll();
    } catch (err) {
      setError(err?.message || "Unable to update user.");
    }
  };

  const handleUpdateUser = async (userId, payload) => {
    try {
      await updateUser(userId, payload);
      await loadAll();
    } catch (err) {
      setError(err?.message || "Unable to update user.");
    }
  };

  const handleAssignIncident = async (incidentId, staffUserId) => {
    if (!staffUserId) return false;
    try {
      setBusy(true);
      setBusyIncidentId(incidentId);
      setError("");
      setAssignSuccess("");
      const updated = await assignIncident(incidentId, staffUserId);
      setIncidents((prev) =>
        prev.map((item) => (item.id === incidentId ? updated : item))
      );
      setAssignSuccess(formatAssignmentSuccessMessage(updated));
      await loadAll();
      return true;
    } catch (err) {
      setError(err?.message || "Unable to assign incident.");
      return false;
    } finally {
      setBusy(false);
      setBusyIncidentId(null);
    }
  };

  const handleCreateAnnouncement = async (payload) => {
    try {
      await createAnnouncement(payload);
      await loadAll();
      return true;
    } catch (err) {
      setError(err?.message || "Unable to publish announcement.");
      return false;
    }
  };

  const openIncident = (id) => id && navigate(`/incident/${id}`);

  return (
    <div className="super-layout">
      <aside className="super-sidebar">
        <div className="super-brand">
          <div className="super-brand-icon">SC</div>
          <div>
            <h2>SMART CAMPUS</h2>
            <p>Super Administration</p>
          </div>
        </div>

        <div className="super-sidebar-heading">CAMPUS CONTROL</div>

        <nav className="super-navigation">
          {navigation.map((item) => (
            <NavLink
              key={item.path}
              to={`/super-admin/${item.path}`}
              className={({ isActive }) =>
                `super-nav-link ${isActive ? "active" : ""}`
              }
            >
              <span className="super-nav-icon">{item.icon}</span>
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="super-sidebar-footer">
          <strong>SMART CAMPUS</strong>
          <span>Incident Management System</span>
        </div>
      </aside>

      <main className="super-main">
        <header className="super-topbar">
          <div>
            <strong>Campus Control Centre</strong>
            <span>Institutional overview and administration</span>
          </div>

          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            <button
              className="super-logout"
              type="button"
              onClick={loadAll}
              style={{ background: "#f1f5f9", color: "#1e293b" }}
            >
              ↻ Refresh
            </button>
            <button className="super-logout" type="button" onClick={handleLogout}>
              Logout
            </button>
          </div>
        </header>

        <div className="super-content">
          {error && (
            <div
              role="alert"
              style={{
                marginBottom: "14px",
                padding: "12px",
                borderRadius: "8px",
                background: "#fee2e2",
                color: "#991b1b",
              }}
            >
              {error}
            </div>
          )}

          {assignSuccess && (
            <div
              role="status"
              style={{
                marginBottom: "14px",
                padding: "12px 14px",
                borderRadius: "8px",
                background: "#dcfce7",
                border: "1px solid #86efac",
                color: "#166534",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "10px",
              }}
            >
              <span>{assignSuccess}</span>
              <button
                type="button"
                onClick={() => setAssignSuccess("")}
                aria-label="Dismiss message"
                style={{
                  background: "none",
                  border: "none",
                  color: "#166534",
                  cursor: "pointer",
                  fontWeight: 700,
                }}
              >
                ×
              </button>
            </div>
          )}

          <Routes>
            <Route index element={<Navigate to="overview" replace />} />
            <Route
              path="overview"
              element={
                <Overview
                  incidents={incidents}
                  departments={departments}
                  staffWorkload={staffWorkload}
                  analytics={analytics}
                  onOpen={openIncident}
                />
              }
            />
            <Route
              path="departments"
              element={
                <Departments
                  departments={departments}
                  analytics={analytics}
                  onCreateDepartment={handleCreateDepartment}
                  onToggleDepartment={handleToggleDepartment}
                />
              }
            />
            <Route
              path="monitoring"
              element={<Monitoring incidents={incidents} onOpen={openIncident} />}
            />
            <Route
              path="assignments"
              element={
                <Assignments
                  incidents={incidents}
                  staffWorkload={staffWorkload}
                  workloadError={workloadError}
                  onAssign={handleAssignIncident}
                  onOpen={openIncident}
                  busy={busy}
                  busyIncidentId={busyIncidentId}
                />
              }
            />
            <Route
              path="resources"
              element={
                <Resources
                  staffWorkload={staffWorkload}
                  users={users}
                  roles={roles}
                  departments={departments}
                  currentUserId={currentUser?.id}
                  onCreateUser={handleCreateUser}
                  onToggleUser={handleToggleUser}
                  onUpdateUser={handleUpdateUser}
                />
              }
            />
            <Route
              path="analytics"
              element={
                <Analytics
                  analytics={analytics}
                  onOpenFullAnalytics={() =>
                    navigate("/analytics", { state: { from: "/super-admin/analytics" } })
                  }
                />
              }
            />
            <Route
              path="announcements"
              element={
                <Announcements
                  announcements={announcements}
                  onCreateAnnouncement={handleCreateAnnouncement}
                />
              }
            />
            <Route path="*" element={<Navigate to="overview" replace />} />
          </Routes>
        </div>
      </main>
    </div>
  );
}

export default SuperAdminDashboard;
