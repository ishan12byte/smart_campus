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
  getAnnouncements,
  getIncidents,
  getNotifications,
  getStaffWorkload,
  markNotificationRead,
} from "../services/incidents";
import {
  formatAssignmentSuccessMessage,
  getAssignmentButtonState,
  getEligibleStaffForIncident,
  resolveSelectedStaffId,
} from "../utils/assignmentHelpers";
import "./AdminDashboard.css";

const NAV_ITEMS = [
  { label: "Overview", path: "overview", icon: "▦" },
  { label: "All Complaints", path: "incidents", icon: "▤" },
  { label: "Assignments", path: "assignments", icon: "⇄" },
  { label: "Priority Monitoring", path: "priority", icon: "⚑" },
  { label: "Recurring Complaints", path: "recurring", icon: "↻" },
  { label: "Overdue Complaints", path: "overdue", icon: "◷" },
  { label: "Resolved Complaints", path: "resolved", icon: "✓" },
  { label: "Staff Notifications", path: "notifications", icon: "♧" },
  {
    label: "Analytics",
    path: "analytics",
    icon: "▥",
    to: "/analytics",
    from: "/admin/overview",
  },
];

function getText(value, fallback = "Not provided") {
  if (value === null || value === undefined || value === "") {
    return fallback;
  }
  return String(value);
}

function getIncidentId(incident, index = 0) {
  return incident.id ?? incident.incident_id ?? `INC-${String(index + 1).padStart(3, "0")}`;
}

function getStatus(incident) {
  return String(incident.status ?? "Unknown");
}

function getPriority(incident) {
  return String(
    incident.priority_level ?? incident.priority ?? incident.severity ?? "Not set"
  );
}

function getDepartment(incident) {
  return (
    incident.responsible_department_name ??
    incident.department ??
    (incident.responsible_department_id ? `Department #${incident.responsible_department_id}` : "Unassigned")
  );
}

function getAssignedStaff(incident) {
  return (
    incident.assigned_resource_name ??
    incident.assigned_to ??
    incident.staff_name ??
    null
  );
}

function getCategory(incident) {
  return incident.category ?? incident.incident_type ?? "Uncategorised";
}

function getDate(incident) {
  return incident.created_at ?? incident.reported_at ?? null;
}

function formatDate(value) {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function isResolved(incident) {
  const status = getStatus(incident).toLowerCase();
  return ["resolved", "closed", "completed", "verified"].some((word) =>
    status.includes(word)
  );
}

function isOverdue(incident) {
  if (isResolved(incident)) return false;
  const dueDate = incident.sla_deadline ?? incident.due_date;
  if (!dueDate) return false;
  const parsedDate = new Date(dueDate);
  return !Number.isNaN(parsedDate.getTime()) && parsedDate.getTime() < Date.now();
}

function isRecurring(incident) {
  return Boolean(
    incident.is_recurring ||
      (incident.report_count && incident.report_count > 1) ||
      (incident.reopened_count && incident.reopened_count > 0) ||
      (incident.recurrence && incident.recurrence > 1)
  );
}

function normaliseIncidents(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.incidents)) return data.incidents;
  if (Array.isArray(data?.data)) return data.data;
  if (Array.isArray(data?.items)) return data.items;
  return [];
}

function StatCard({ title, value, description, icon }) {
  return (
    <div className="admin-stat-card">
      <div className="admin-stat-icon">{icon}</div>
      <div>
        <p className="admin-stat-title">{title}</p>
        <h2>{value}</h2>
        <p className="admin-stat-description">{description}</p>
      </div>
    </div>
  );
}

function PageHeader({ title, description }) {
  return (
    <div className="admin-page-header">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
    </div>
  );
}

function StatusBadge({ status }) {
  const value = getText(status, "Unknown");
  return (
    <span className={`admin-status-badge ${value.toLowerCase().replace(/\s+/g, "-")}`}>
      {value}
    </span>
  );
}

function PriorityBadge({ priority }) {
  const value = getText(priority, "Not set");
  return (
    <span className={`admin-priority-badge ${value.toLowerCase().replace(/\s+/g, "-")}`}>
      {value}
    </span>
  );
}

function EmptyState({ message }) {
  return (
    <div className="admin-empty-state">
      <div className="admin-empty-icon">▤</div>
      <h3>No records to display</h3>
      <p>{message}</p>
    </div>
  );
}

function IncidentTable({ incidents, onOpen }) {
  if (!incidents.length) {
    return <EmptyState message="No incidents match this view yet." />;
  }

  return (
    <div className="admin-table-wrapper">
      <table className="admin-table">
        <thead>
          <tr>
            <th>Incident ID</th>
            <th>Category</th>
            <th>Department</th>
            <th>Priority</th>
            <th>Status</th>
            <th>Assigned Staff</th>
            <th>Reported On</th>
          </tr>
        </thead>

        <tbody>
          {incidents.map((incident, index) => {
            const id = getIncidentId(incident, index);
            return (
              <tr
                key={id}
                onClick={() => onOpen && onOpen(incident.id)}
                style={{ cursor: onOpen ? "pointer" : "default" }}
              >
                <td>
                  <strong>INC-{String(id).padStart(3, "0")}</strong>
                </td>
                <td>{getText(getCategory(incident))}</td>
                <td>{getText(getDepartment(incident))}</td>
                <td>
                  <PriorityBadge priority={getPriority(incident)} />
                </td>
                <td>
                  <StatusBadge status={getStatus(incident)} />
                </td>
                <td>{getText(getAssignedStaff(incident), "Unassigned")}</td>
                <td>{formatDate(getDate(incident))}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function OverviewPage({ incidents, onOpen }) {
  const total = incidents.length;
  const resolved = incidents.filter(isResolved).length;
  const pending = incidents.filter((incident) => !isResolved(incident)).length;
  const overdue = incidents.filter(isOverdue).length;
  const critical = incidents.filter((incident) =>
    ["critical", "emergency"].includes(getPriority(incident).toLowerCase())
  ).length;

  const recentIncidents = [...incidents]
    .sort((a, b) => new Date(getDate(b) || 0).getTime() - new Date(getDate(a) || 0).getTime())
    .slice(0, 6);

  return (
    <>
      <PageHeader
        title="Admin Overview"
        description="Campus-wide incident monitoring and management."
      />

      <div className="admin-stats-grid">
        <StatCard title="Total Complaints" value={total} description="All reported incidents" icon="▤" />
        <StatCard title="Pending Complaints" value={pending} description="Not yet resolved" icon="◷" />
        <StatCard title="Resolved Complaints" value={resolved} description="Completed incidents" icon="✓" />
        <StatCard title="Overdue Complaints" value={overdue} description="Past SLA deadlines" icon="!" />
        <StatCard title="Critical Incidents" value={critical} description="Marked critical" icon="⚑" />
      </div>

      <section className="admin-panel">
        <div className="admin-panel-header">
          <div>
            <h2>Recent Complaints</h2>
            <p>Click any row to open full lifecycle controls & AI review.</p>
          </div>
        </div>

        <IncidentTable incidents={recentIncidents} onOpen={onOpen} />
      </section>
    </>
  );
}

function AllComplaintsPage({ incidents, onOpen }) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const statuses = ["All", ...new Set(incidents.map(getStatus))];

  const filteredIncidents = incidents.filter((incident) => {
    const searchableText = [
      getIncidentId(incident),
      getCategory(incident),
      getDepartment(incident),
      getStatus(incident),
      getAssignedStaff(incident),
    ]
      .join(" ")
      .toLowerCase();
    const matchesSearch = searchableText.includes(search.toLowerCase());
    const matchesStatus = statusFilter === "All" || getStatus(incident) === statusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <>
      <PageHeader
        title="All Complaints"
        description="View and monitor every incident reported across campus."
      />

      <section className="admin-panel">
        <div className="admin-filter-bar">
          <input
            type="text"
            placeholder="Search by ID, category or department..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />

          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
          >
            {statuses.map((status) => (
              <option key={status} value={status}>
                {status === "All" ? "All Statuses" : status}
              </option>
            ))}
          </select>
        </div>

        <IncidentTable incidents={filteredIncidents} onOpen={onOpen} />
      </section>
    </>
  );
}

function AssignmentsPage({
  incidents,
  workload,
  workloadError = "",
  onAssign,
  onOpen,
  busy,
  busyIncidentId = null,
}) {
  const [selections, setSelections] = useState({});
  const active = incidents.filter((inc) => !isResolved(inc));
  const assigned = active.filter((inc) => inc.assigned_to_id != null).length;
  const unassigned = active.length - assigned;

  return (
    <>
      <PageHeader
        title="Assignments"
        description="Assign and rebalance active incidents across department staff."
      />

      <div className="admin-stats-grid">
        <StatCard title="Active Complaints" value={active.length} description="Open department incidents" icon="▤" />
        <StatCard title="Assigned" value={assigned} description="Staff member assigned" icon="✓" />
        <StatCard title="Unassigned" value={unassigned} description="Awaiting staff assignment" icon="!" />
      </div>

      <section className="admin-panel">
        <div className="admin-panel-header">
          <div>
            <h2>Active Incident Assignment</h2>
            <p>Select eligible department staff for each active incident.</p>
          </div>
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

        {active.length === 0 ? (
          <EmptyState message="No active incidents awaiting assignment." />
        ) : (
          <div className="admin-table-wrapper">
            <table className="admin-table">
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
                {active.map((inc) => {
                  const deptStaff = getEligibleStaffForIncident(workload, inc);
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
                      </td>
                      <td>{getDepartment(inc)}</td>
                      <td>
                        <PriorityBadge priority={getPriority(inc)} />{" "}
                        <small style={{ color: "#64748b" }}>
                          ({inc.escalation_level || "NONE"})
                        </small>
                      </td>
                      <td>{getText(getAssignedStaff(inc), "Unassigned")}</td>
                      <td>
                        {deptStaff.length === 0 ? (
                          <span style={{ color: "#92400e", fontSize: "12px" }}>
                            {workloadError
                              ? "Staff list unavailable"
                              : `No active staff in ${getDepartment(inc)}`}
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
                          className="admin-assign-btn"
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
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

function PriorityPage({ incidents, onOpen }) {
  const priorityOrder = ["CRITICAL", "HIGH", "MEDIUM", "LOW"];
  const grouped = priorityOrder.map((priority) => ({
    priority,
    count: incidents.filter(
      (incident) => getPriority(incident).toUpperCase() === priority
    ).length,
  }));

  return (
    <>
      <PageHeader
        title="Priority Monitoring"
        description="Monitor incidents according to Decision Engine priority."
      />

      <div className="admin-stats-grid">
        {grouped.map((item) => (
          <StatCard
            key={item.priority}
            title={item.priority}
            value={item.count}
            description="Recorded incidents"
            icon="⚑"
          />
        ))}
      </div>

      <section className="admin-panel">
        <IncidentTable
          incidents={incidents.filter((inc) => !isResolved(inc))}
          onOpen={onOpen}
        />
      </section>
    </>
  );
}

function RecurringPage({ incidents, onOpen }) {
  const recurringIncidents = incidents.filter(isRecurring);
  return (
    <>
      <PageHeader
        title="Recurring & Reopened Complaints"
        description="Incidents with repeated reports or multiple reopens."
      />
      <div className="admin-stats-grid">
        <StatCard
          title="Recurring / Reopened"
          value={recurringIncidents.length}
          description="Recurrence > 1 or reopened"
          icon="↻"
        />
      </div>
      <section className="admin-panel">
        <IncidentTable incidents={recurringIncidents} onOpen={onOpen} />
      </section>
    </>
  );
}

function OverduePage({ incidents, onOpen }) {
  const overdueIncidents = incidents.filter(isOverdue);
  return (
    <>
      <PageHeader
        title="Overdue Complaints"
        description="Active incidents that have passed their SLA deadline."
      />
      <div className="admin-stats-grid">
        <StatCard
          title="Overdue Complaints"
          value={overdueIncidents.length}
          description="Past SLA deadline"
          icon="◷"
        />
      </div>
      <section className="admin-panel">
        <IncidentTable incidents={overdueIncidents} onOpen={onOpen} />
      </section>
    </>
  );
}

function ResolvedPage({ incidents, onOpen }) {
  const resolvedIncidents = incidents.filter(isResolved);
  return (
    <>
      <PageHeader
        title="Resolved Complaints"
        description="Incidents marked resolved, verified, or closed."
      />
      <div className="admin-stats-grid">
        <StatCard
          title="Resolved Complaints"
          value={resolvedIncidents.length}
          description="Completed incident records"
          icon="✓"
        />
      </div>
      <section className="admin-panel">
        <IncidentTable incidents={resolvedIncidents} onOpen={onOpen} />
      </section>
    </>
  );
}

function NotificationsPage({
  notifications,
  announcements,
  isSuperAdmin,
  onMarkRead,
  onCreateAnnouncement,
  onOpen,
}) {
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");

  async function submitAnnouncement(e) {
    e.preventDefault();
    if (!title.trim() || !message.trim()) return;
    const ok = await onCreateAnnouncement({ title: title.trim(), message: message.trim() });
    if (ok !== false) {
      setTitle("");
      setMessage("");
    }
  }

  return (
    <>
      <PageHeader
        title="Notifications & Announcements"
        description="Operational alerts and campus-wide communication."
      />

      {isSuperAdmin && (
        <section className="admin-panel" style={{ marginBottom: "16px" }}>
          <div className="admin-panel-header">
            <div>
              <h2>Publish Campus Announcement</h2>
            </div>
          </div>
          <form onSubmit={submitAnnouncement} style={{ display: "grid", gap: "10px" }}>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Announcement title"
              required
              style={{ padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
            />
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Announcement message"
              rows="3"
              required
              style={{ padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
            />
            <button type="submit" className="admin-topbar-button" style={{ width: "fit-content" }}>
              Publish Announcement
            </button>
          </form>
        </section>
      )}

      <section className="admin-panel" style={{ marginBottom: "16px" }}>
        <div className="admin-panel-header">
          <div>
            <h2>Active Announcements ({announcements.length})</h2>
          </div>
        </div>
        {announcements.length === 0 ? (
          <EmptyState message="No announcements published yet." />
        ) : (
          <div style={{ display: "grid", gap: "10px" }}>
            {announcements.map((a) => (
              <div
                key={a.id}
                style={{
                  padding: "12px",
                  borderRadius: "8px",
                  background: "#f8fafc",
                  border: "1px solid #e2e8f0",
                }}
              >
                <strong>{a.title}</strong>
                <p style={{ margin: "4px 0 0", color: "#475569" }}>{a.message}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="admin-panel">
        <div className="admin-panel-header">
          <div>
            <h2>Recent Alerts ({notifications.length})</h2>
          </div>
        </div>
        {notifications.length === 0 ? (
          <EmptyState message="No notifications right now." />
        ) : (
          <div style={{ display: "grid", gap: "10px" }}>
            {notifications.map((n) => (
              <div
                key={n.id}
                style={{
                  padding: "12px",
                  borderRadius: "8px",
                  background: n.is_read ? "#ffffff" : "#eff6ff",
                  border: "1px solid #e2e8f0",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "10px",
                }}
              >
                <div>
                  <strong>{n.title}</strong>
                  <p style={{ margin: "4px 0 0", color: "#475569", fontSize: "13px" }}>
                    {n.message}
                  </p>
                </div>
                <div style={{ display: "flex", gap: "8px" }}>
                  {n.incident_id && (
                    <button
                      type="button"
                      className="admin-topbar-button"
                      onClick={() => onOpen(n.incident_id)}
                    >
                      Open
                    </button>
                  )}
                  {!n.is_read && (
                    <button
                      type="button"
                      className="admin-topbar-button"
                      onClick={() => onMarkRead(n.id)}
                    >
                      Mark read
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}

function AdminDashboard() {
  const [incidents, setIncidents] = useState([]);
  const [workload, setWorkload] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [announcements, setAnnouncements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [workloadError, setWorkloadError] = useState("");
  const [assignSuccess, setAssignSuccess] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyIncidentId, setBusyIncidentId] = useState(null);

  const navigate = useNavigate();
  const currentUser = getStoredUser();
  const userRole = String(currentUser?.role || "").toUpperCase();
  const isSuperAdmin = userRole === "SUPER_ADMIN";
  const scopedIncidents =
    userRole === "SUPER_ADMIN"
      ? incidents
      : currentUser?.department_id != null
        ? incidents.filter((inc) => inc.responsible_department_id === currentUser.department_id)
        : [];

  const loadAll = useCallback(async () => {
    try {
      setLoading(true);
      setError("");
      setWorkloadError("");
      const [incRes, wkRes, notifsRes, annsRes] = await Promise.allSettled([
        getIncidents(),
        getStaffWorkload(),
        getNotifications(),
        getAnnouncements(),
      ]);
      if (incRes.status === "fulfilled") {
        setIncidents(normaliseIncidents(incRes.value));
      } else {
        setError(
          incRes.reason?.message ||
            "Unable to load incidents. Please check the backend connection."
        );
      }
      if (wkRes.status === "fulfilled") {
        setWorkload(Array.isArray(wkRes.value) ? wkRes.value : []);
      } else {
        setWorkloadError(wkRes.reason?.message || "Unable to load staff workload.");
      }
      if (notifsRes.status === "fulfilled") {
        setNotifications(Array.isArray(notifsRes.value) ? notifsRes.value : []);
      }
      if (annsRes.status === "fulfilled") {
        setAnnouncements(Array.isArray(annsRes.value) ? annsRes.value : []);
      }
    } catch (err) {
      setError(
        err?.message || "Unable to load incidents. Please check the backend connection."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    async function init() {
      try {
        setLoading(true);
        const [incRes, wkRes, notifsRes, annsRes] = await Promise.allSettled([
          getIncidents(),
          getStaffWorkload(),
          getNotifications(),
          getAnnouncements(),
        ]);
        if (!isMounted) return;
        if (incRes.status === "fulfilled") {
          setIncidents(normaliseIncidents(incRes.value));
          setError("");
        } else {
          setError(incRes.reason?.message || "Unable to load incidents.");
        }
        if (wkRes.status === "fulfilled") {
          setWorkload(Array.isArray(wkRes.value) ? wkRes.value : []);
          setWorkloadError("");
        } else {
          setWorkloadError(wkRes.reason?.message || "Unable to load staff workload.");
        }
        if (notifsRes.status === "fulfilled") {
          setNotifications(Array.isArray(notifsRes.value) ? notifsRes.value : []);
        }
        if (annsRes.status === "fulfilled") {
          setAnnouncements(Array.isArray(annsRes.value) ? annsRes.value : []);
        }
      } catch (err) {
        if (isMounted) {
          setError(err?.message || "Unable to load incidents.");
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    }
    init();
    return () => {
      isMounted = false;
    };
  }, []);

  const handleAssign = async (incidentId, staffUserId) => {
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

  const handleMarkRead = async (id) => {
    try {
      await markNotificationRead(id);
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, is_read: true } : n))
      );
    } catch {
      // ignore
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

  const handleLogout = () => {
    clearAuth();
    navigate("/login", { replace: true });
  };

  const openIncident = (id) => id && navigate(`/incident/${id}`);

  return (
    <div className="admin-layout">
      <aside className="admin-sidebar">
        <div className="admin-brand">
          <div className="admin-brand-icon">SC</div>
          <div>
            <h2>SMART CAMPUS</h2>
            <p>Administration</p>
          </div>
        </div>

        <div className="admin-sidebar-heading">MANAGEMENT</div>

        <nav className="admin-navigation">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.path}
              to={item.to || `/admin/${item.path}`}
              state={{ from: item.from || "/admin/overview" }}
              className={({ isActive }) =>
                `admin-nav-link ${isActive ? "active" : ""}`
              }
            >
              <span className="admin-nav-icon">{item.icon}</span>
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="admin-sidebar-footer">
          <p>SMART CAMPUS</p>
          <span>Incident Management System</span>
        </div>
      </aside>

      <main className="admin-main">
        <header className="admin-topbar">
          <div>
            <p>Campus Administration</p>
            <span>Incident & Responsibility Management</span>
          </div>

          <button className="admin-topbar-button" onClick={handleLogout}>
            Logout
          </button>
        </header>

        <div className="admin-content">
          {loading && (
            <div className="admin-loading">Loading campus incident data...</div>
          )}

          {error && (
            <div className="admin-error" role="alert">
              <strong>Error</strong>
              <p>{error}</p>
              <button onClick={loadAll}>Retry</button>
            </div>
          )}

          {assignSuccess && (
            <div
              role="status"
              style={{
                marginBottom: "16px",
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
              element={<OverviewPage incidents={scopedIncidents} onOpen={openIncident} />}
            />
            <Route
              path="incidents"
              element={<AllComplaintsPage incidents={scopedIncidents} onOpen={openIncident} />}
            />
            <Route
              path="assignments"
              element={
                <AssignmentsPage
                  incidents={scopedIncidents}
                  workload={workload}
                  workloadError={workloadError}
                  onAssign={handleAssign}
                  onOpen={openIncident}
                  busy={busy}
                  busyIncidentId={busyIncidentId}
                />
              }
            />
            <Route
              path="priority"
              element={<PriorityPage incidents={scopedIncidents} onOpen={openIncident} />}
            />
            <Route
              path="recurring"
              element={<RecurringPage incidents={scopedIncidents} onOpen={openIncident} />}
            />
            <Route
              path="overdue"
              element={<OverduePage incidents={scopedIncidents} onOpen={openIncident} />}
            />
            <Route
              path="resolved"
              element={<ResolvedPage incidents={scopedIncidents} onOpen={openIncident} />}
            />
            <Route
              path="notifications"
              element={
                <NotificationsPage
                  notifications={notifications}
                  announcements={announcements}
                  isSuperAdmin={isSuperAdmin}
                  onMarkRead={handleMarkRead}
                  onCreateAnnouncement={handleCreateAnnouncement}
                  onOpen={openIncident}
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

export default AdminDashboard;
