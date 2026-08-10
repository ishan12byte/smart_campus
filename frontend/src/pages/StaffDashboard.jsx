import { useCallback, useEffect, useMemo, useState } from "react";
import {
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { getStoredUser, logout as clearAuth } from "../services/auth";
import {
  getAnnouncements,
  getIncidents,
  getNotifications,
  getStaffWorkload,
  markNotificationRead,
  performIncidentAction,
} from "../services/incidents";
import "./StaffDashboard.css";

const NAV_ITEMS = [
  { label: "Overview", path: "/staff/overview", icon: "⌂" },
  { label: "My Assigned Tasks", path: "/staff/my-tasks", icon: "✓" },
  {
    label: "Department Complaints",
    path: "/staff/department-complaints",
    icon: "▤",
  },
  { label: "My Reported Issues", path: "/staff/my-reports", icon: "✎" },
  { label: "Staff Workload", path: "/staff/workload", icon: "♧" },
  { label: "Priority Monitoring", path: "/staff/priorities", icon: "⚑" },
  { label: "Resolved Complaints", path: "/staff/resolved", icon: "◉" },
  { label: "Notifications", path: "/staff/notifications", icon: "♢" },
];

function getIncidentList(response) {
  if (Array.isArray(response)) return response;
  if (Array.isArray(response?.incidents)) return response.incidents;
  if (Array.isArray(response?.data)) return response.data;
  if (Array.isArray(response?.items)) return response.items;
  if (Array.isArray(response?.results)) return response.results;
  return [];
}

function titleOf(item) {
  return item?.title || item?.subject || item?.name || "Untitled complaint";
}

function idOf(item) {
  return item?.incident_id ?? item?.id ?? "—";
}

function clean(value) {
  return String(value ?? "").replaceAll("_", " ").replaceAll("-", " ");
}

function statusOf(item) {
  return clean(item?.status || "Unknown").replace(/\b\w/g, (char) =>
    char.toUpperCase()
  );
}

function statusClass(item) {
  const value = clean(item?.status).toLowerCase();
  if (value.includes("progress")) return "progress";
  if (
    value.includes("closed") ||
    value.includes("resolved") ||
    value.includes("verified") ||
    value.includes("completed")
  ) {
    return "resolved";
  }
  if (value.includes("assign") || value.includes("acknowledg")) return "assigned";
  if (value.includes("reject") || value.includes("reopen")) return "rejected";
  return "reported";
}

function priorityOf(item) {
  return item?.priority_level ?? item?.priority ?? item?.urgency ?? null;
}

function priorityClass(value) {
  const priority = String(value || "").toLowerCase();
  if (priority.includes("critical") || priority.includes("emergency")) return "critical";
  if (priority.includes("high")) return "high";
  if (priority.includes("medium")) return "medium";
  if (priority.includes("low")) return "low";
  return "unknown";
}

function dateOf(item) {
  const value = item?.created_at || item?.createdAt || item?.date;
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
}

function timestampOf(item) {
  const value = item?.created_at || item?.createdAt || item?.date;
  if (!value) return 0;
  const timestamp = new Date(value).getTime();
  return Number.isNaN(timestamp) ? 0 : timestamp;
}

function isResolved(item) {
  const value = clean(item?.status).toLowerCase();
  return (
    value.includes("closed") ||
    value.includes("resolved") ||
    value.includes("verified") ||
    value.includes("completed")
  );
}

function Notice({ title, children }) {
  return (
    <div className="staff-notice">
      <strong>{title}</strong>
      <p>{children}</p>
    </div>
  );
}

function EmptyState({ title, children }) {
  return (
    <div className="staff-empty">
      <span>◇</span>
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}

function PriorityPill({ value }) {
  if (!value) {
    return <span className="staff-priority unknown">Not provided</span>;
  }
  return (
    <span className={`staff-priority ${priorityClass(value)}`}>
      {clean(value)}
    </span>
  );
}

function StatusPill({ item }) {
  return (
    <span className={`staff-status ${statusClass(item)}`}>
      {statusOf(item)}
    </span>
  );
}

function IncidentTable({
  items,
  showPriority = true,
  onOpen,
  onAction,
  busyId,
  currentUserId,
  currentDepartmentId,
}) {
  if (!items.length) {
    return (
      <EmptyState title="No complaints to show">
        There are no matching complaints right now.
      </EmptyState>
    );
  }

  return (
    <div className="staff-table-wrap">
      <table className="staff-table">
        <thead>
          <tr>
            <th>Complaint</th>
            <th>Category</th>
            <th>Location</th>
            {showPriority && <th>Priority</th>}
            <th>Assigned</th>
            <th>Reported</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>

        <tbody>
          {items.map((item, index) => {
            const id = idOf(item);
            const status = String(item?.status || "").toUpperCase();
            const isMine = currentUserId != null && item?.assigned_to_id === currentUserId;
            const isInMyDept =
              currentDepartmentId == null ||
              item?.responsible_department_id === currentDepartmentId;
            const canAck =
              status === "REPORTED" &&
              (isMine || (item?.assigned_to_id == null && isInMyDept));
            const canStart =
              (status === "ACKNOWLEDGED" || status === "REOPENED") && isMine;
            const canResolve = status === "IN_PROGRESS" && isMine;

            return (
              <tr key={id === "—" ? `incident-${index}` : id}>
                <td>
                  <strong>INC-{String(id).padStart(3, "0")}</strong>
                  <small>{titleOf(item)}</small>
                </td>

                <td>{item?.category || "—"}</td>
                <td>{item?.location || "—"}</td>

                {showPriority && (
                  <td>
                    <PriorityPill value={priorityOf(item)} />
                  </td>
                )}

                <td>{item?.assigned_resource_name || "Unassigned"}</td>
                <td>{dateOf(item)}</td>

                <td>
                  <StatusPill item={item} />
                </td>

                <td>
                  <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                    {onAction && canAck && (
                      <button
                        type="button"
                        className="staff-button secondary"
                        disabled={busyId === id}
                        onClick={() => onAction(id, "acknowledge")}
                        style={{ padding: "5px 9px", fontSize: "12px" }}
                      >
                        {item?.assigned_to_id == null ? "Claim" : "Acknowledge"}
                      </button>
                    )}
                    {onAction && canStart && (
                      <button
                        type="button"
                        className="staff-button secondary"
                        disabled={busyId === id}
                        onClick={() => onAction(id, "start")}
                        style={{ padding: "5px 9px", fontSize: "12px" }}
                      >
                        Start
                      </button>
                    )}
                    {onAction && canResolve && (
                      <button
                        type="button"
                        className="staff-button secondary"
                        disabled={busyId === id}
                        onClick={() => onAction(id, "resolve")}
                        style={{ padding: "5px 9px", fontSize: "12px" }}
                      >
                        Resolve
                      </button>
                    )}
                    {onOpen && (
                      <button
                        type="button"
                        className="staff-button secondary"
                        onClick={() => onOpen(id)}
                        style={{ padding: "5px 9px", fontSize: "12px" }}
                      >
                        View
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function PageHeading({
  eyebrow = "STAFF WORKSPACE",
  title,
  description,
  action,
}) {
  return (
    <div className="staff-page-heading">
      <div>
        <span className="staff-eyebrow">{eyebrow}</span>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>

      {action}
    </div>
  );
}

function Overview({
  incidents,
  loading,
  error,
  loadIncidents,
  counts,
  onOpen,
  onAction,
  busyId,
  currentUserId,
  currentDepartmentId,
}) {
  const recentIncidents = useMemo(
    () =>
      [...incidents]
        .sort((a, b) => timestampOf(b) - timestampOf(a))
        .slice(0, 6),
    [incidents]
  );

  return (
    <>
      <PageHeading
        title="Welcome to your workspace"
        description="Department-scoped incidents assigned to you or awaiting action."
        action={
          <button
            className="staff-button secondary"
            onClick={loadIncidents}
            disabled={loading}
            type="button"
          >
            {loading ? "Refreshing…" : "↻ Refresh"}
          </button>
        }
      />

      {error && (
        <Notice title="Complaint data unavailable">{error}</Notice>
      )}

      <div className="staff-metrics">
        <article className="staff-metric">
          <span>Department incidents</span>
          <strong>{loading || error ? "—" : counts.total}</strong>
          <small>Visible to your department</small>
        </article>

        <article className="staff-metric">
          <span>Active / open</span>
          <strong>{loading || error ? "—" : counts.open}</strong>
          <small>Awaiting completion</small>
        </article>

        <article className="staff-metric">
          <span>High / critical priority</span>
          <strong>{loading || error ? "—" : counts.urgent}</strong>
          <small>Calculated by Decision Engine</small>
        </article>

        <article className="staff-metric">
          <span>Resolved / verified</span>
          <strong>{loading || error ? "—" : counts.resolved}</strong>
          <small>Completed records</small>
        </article>
      </div>

      <div className="staff-panel">
        <div className="staff-panel-heading">
          <div>
            <h2>Recent department incidents</h2>
            <p>Click View to inspect details, evidence, and audit history.</p>
          </div>
        </div>

        {loading ? (
          <EmptyState title="Loading complaints">
            Please wait while complaint data is retrieved.
          </EmptyState>
        ) : error ? (
          <EmptyState title="Activity is unavailable">
            Try refreshing once the incidents service is reachable.
          </EmptyState>
        ) : (
          <IncidentTable
            items={recentIncidents}
            onOpen={onOpen}
            onAction={onAction}
            busyId={busyId}
            currentUserId={currentUserId}
            currentDepartmentId={currentDepartmentId}
          />
        )}
      </div>
    </>
  );
}

function MyTasks({
  incidents,
  loading,
  error,
  currentUserId,
  currentDepartmentId,
  onOpen,
  onAction,
  busyId,
}) {
  const myIncidents = useMemo(
    () => incidents.filter((item) => item?.assigned_to_id === currentUserId),
    [incidents, currentUserId]
  );

  return (
    <>
      <PageHeading
        title="My Assigned Tasks"
        description="Incidents currently assigned to your staff account."
      />

      {error && <Notice title="Unable to load tasks">{error}</Notice>}

      {loading ? (
        <EmptyState title="Loading your tasks">Please wait…</EmptyState>
      ) : (
        <IncidentTable
          items={myIncidents}
          onOpen={onOpen}
          onAction={onAction}
          busyId={busyId}
          currentUserId={currentUserId}
          currentDepartmentId={currentDepartmentId}
        />
      )}
    </>
  );
}

function MyReportedIssues({
  incidents,
  loading,
  error,
  currentUserId,
  currentDepartmentId,
  onOpen,
  onAction,
  busyId,
  onReportNew,
}) {
  const myReported = useMemo(
    () =>
      incidents.filter(
        (item) => item?.is_reported_by_me || item?.reported_by === currentUserId
      ),
    [incidents, currentUserId]
  );

  return (
    <>
      <PageHeading
        title="My Reported Issues"
        description="All campus incidents you personally submitted (including other departments)."
        action={
          <button
            className="staff-button"
            onClick={onReportNew}
            type="button"
          >
            ＋ Report New Incident
          </button>
        }
      />

      {error && <Notice title="Unable to load reported issues">{error}</Notice>}

      {loading ? (
        <EmptyState title="Loading your reported issues">Please wait…</EmptyState>
      ) : (
        <IncidentTable
          items={myReported}
          onOpen={onOpen}
          onAction={onAction}
          busyId={busyId}
          currentUserId={currentUserId}
          currentDepartmentId={currentDepartmentId}
        />
      )}
    </>
  );
}

function DepartmentComplaints({
  incidents,
  loading,
  error,
  onOpen,
  onAction,
  busyId,
  currentUserId,
  currentDepartmentId,
}) {
  return (
    <>
      <PageHeading
        title="Department Complaints"
        description="All incidents routed to your department. Unassigned reported issues can be claimed."
      />

      {error && <Notice title="Unable to load department complaints">{error}</Notice>}

      {loading ? (
        <EmptyState title="Loading department complaints">Please wait…</EmptyState>
      ) : (
        <IncidentTable
          items={incidents}
          onOpen={onOpen}
          onAction={onAction}
          busyId={busyId}
          currentUserId={currentUserId}
          currentDepartmentId={currentDepartmentId}
        />
      )}
    </>
  );
}

function Workload({ workload, loading, error, refreshWorkload }) {
  return (
    <>
      <PageHeading
        title="Staff Workload"
        description="Live workload distribution across active staff in your department."
        action={
          <button
            className="staff-button secondary"
            onClick={refreshWorkload}
            disabled={loading}
            type="button"
          >
            {loading ? "Refreshing…" : "↻ Refresh"}
          </button>
        }
      />

      {error && <Notice title="Workload unavailable">{error}</Notice>}

      {loading ? (
        <EmptyState title="Loading workload">Please wait…</EmptyState>
      ) : workload.length === 0 ? (
        <EmptyState title="No staff members found">
          No active staff accounts are registered in this department yet.
        </EmptyState>
      ) : (
        <div className="staff-table-wrap">
          <table className="staff-table">
            <thead>
              <tr>
                <th>Staff Member</th>
                <th>Department</th>
                <th>Active Tasks</th>
                <th>Resolved Tasks</th>
                <th>Assigned Hours</th>
                <th>Capacity</th>
                <th>Utilization</th>
              </tr>
            </thead>
            <tbody>
              {workload.map((row) => (
                <tr key={row.user_id}>
                  <td>
                    <strong>{row.name}</strong>
                    <small>{row.email}</small>
                  </td>
                  <td>{row.department_name}</td>
                  <td>{row.active_incidents}</td>
                  <td>{row.resolved_incidents}</td>
                  <td>{row.assigned_hours.toFixed(1)}h</td>
                  <td>{row.capacity_hours.toFixed(1)}h</td>
                  <td>{Math.round(row.utilization_ratio * 100)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Priorities({
  incidents,
  loading,
  error,
  search,
  setSearch,
  onOpen,
  onAction,
  busyId,
  currentUserId,
  currentDepartmentId,
}) {
  const prioritized = useMemo(() => {
    const rank = (value) => {
      const priority = String(value || "").toLowerCase();
      if (priority.includes("critical") || priority.includes("emergency")) return 0;
      if (priority.includes("high")) return 1;
      if (priority.includes("medium")) return 2;
      if (priority.includes("low")) return 3;
      return 4;
    };

    return incidents
      .filter((item) => priorityOf(item))
      .sort((a, b) => rank(priorityOf(a)) - rank(priorityOf(b)));
  }, [incidents]);

  const searched = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return prioritized;
    return prioritized.filter((item) => {
      const text = [
        idOf(item),
        titleOf(item),
        item?.category,
        item?.location,
        priorityOf(item),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return text.includes(query);
    });
  }, [prioritized, search]);

  return (
    <>
      <PageHeading
        title="Priority Monitoring"
        description="Incidents ordered by Decision Engine priority level."
      />

      <div className="staff-priority-key">
        <PriorityPill value="Critical" />
        <PriorityPill value="High" />
        <PriorityPill value="Medium" />
        <PriorityPill value="Low" />
      </div>

      <label className="staff-search">
        <span>Search complaints</span>
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search by ID, title, category or location…"
        />
      </label>

      {error && <Notice title="Priority data unavailable">{error}</Notice>}

      {loading ? (
        <EmptyState title="Loading priority data">Retrieving complaint priorities…</EmptyState>
      ) : (
        <IncidentTable
          items={searched}
          onOpen={onOpen}
          onAction={onAction}
          busyId={busyId}
          currentUserId={currentUserId}
          currentDepartmentId={currentDepartmentId}
        />
      )}
    </>
  );
}

function Resolved({ incidents, loading, error, onOpen }) {
  const resolvedIncidents = useMemo(
    () => incidents.filter(isResolved),
    [incidents]
  );

  return (
    <>
      <PageHeading
        title="Resolved Complaints"
        description="Complaints marked resolved, verified, or closed."
      />

      {loading ? (
        <EmptyState title="Loading resolved complaints">Please wait…</EmptyState>
      ) : error ? (
        <Notice title="Resolved complaints unavailable">{error}</Notice>
      ) : (
        <IncidentTable items={resolvedIncidents} onOpen={onOpen} />
      )}
    </>
  );
}

function Notifications({
  notifications,
  announcements,
  onMarkRead,
  onOpenIncident,
}) {
  return (
    <>
      <PageHeading
        title="Notifications & Announcements"
        description="Assignment alerts, escalations, and campus-wide updates."
      />

      {announcements.length > 0 && (
        <div className="staff-panel" style={{ marginBottom: "20px" }}>
          <div className="staff-panel-heading">
            <div>
              <h2>Campus Announcements</h2>
              <p>Latest notices published by Super Admin.</p>
            </div>
          </div>
          <div style={{ display: "grid", gap: "10px" }}>
            {announcements.map((ann) => (
              <div
                key={ann.id}
                style={{
                  padding: "12px",
                  borderRadius: "8px",
                  background: "#f8fafc",
                  border: "1px solid #e2e8f0",
                }}
              >
                <strong>{ann.title}</strong>
                <p style={{ margin: "4px 0 0", fontSize: "14px", color: "#475569" }}>
                  {ann.message}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="staff-panel">
        <div className="staff-panel-heading">
          <div>
            <h2>Department & Personal Alerts</h2>
            <p>{notifications.length} notification(s)</p>
          </div>
        </div>

        {notifications.length === 0 ? (
          <EmptyState title="No notifications yet">
            New assignments, escalations, and reopens will appear here.
          </EmptyState>
        ) : (
          <div style={{ display: "grid", gap: "10px" }}>
            {notifications.map((n) => (
              <div
                key={n.id}
                style={{
                  padding: "12px 14px",
                  borderRadius: "8px",
                  border: "1px solid #e2e8f0",
                  background: n.is_read ? "#ffffff" : "#eff6ff",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "12px",
                }}
              >
                <div>
                  <strong>{n.title}</strong>
                  <p style={{ margin: "4px 0 0", fontSize: "13px", color: "#475569" }}>
                    {n.message}
                  </p>
                </div>
                <div style={{ display: "flex", gap: "8px" }}>
                  {n.incident_id && (
                    <button
                      type="button"
                      className="staff-button secondary"
                      onClick={() => onOpenIncident(n.incident_id)}
                      style={{ padding: "5px 10px", fontSize: "12px" }}
                    >
                      Open
                    </button>
                  )}
                  {!n.is_read && (
                    <button
                      type="button"
                      className="staff-button secondary"
                      onClick={() => onMarkRead(n.id)}
                      style={{ padding: "5px 10px", fontSize: "12px" }}
                    >
                      Mark read
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

function StaffDashboard() {
  const navigate = useNavigate();
  const location = useLocation();
  const currentUser = getStoredUser();

  const [incidents, setIncidents] = useState([]);
  const [workload, setWorkload] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [announcements, setAnnouncements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const [incResp, wkResp, notifResp, annResp] = await Promise.all([
        getIncidents(),
        getStaffWorkload().catch(() => []),
        getNotifications().catch(() => []),
        getAnnouncements().catch(() => []),
      ]);
      setIncidents(getIncidentList(incResp));
      setWorkload(Array.isArray(wkResp) ? wkResp : []);
      setNotifications(Array.isArray(notifResp) ? notifResp : []);
      setAnnouncements(Array.isArray(annResp) ? annResp : []);
    } catch (err) {
      setError(
        err?.message || "Unable to load complaints. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;

    async function fetchInitial() {
      try {
        const [incResp, wkResp, notifResp, annResp] = await Promise.all([
          getIncidents(),
          getStaffWorkload().catch(() => []),
          getNotifications().catch(() => []),
          getAnnouncements().catch(() => []),
        ]);

        if (isMounted) {
          setIncidents(getIncidentList(incResp));
          setWorkload(Array.isArray(wkResp) ? wkResp : []);
          setNotifications(Array.isArray(notifResp) ? notifResp : []);
          setAnnouncements(Array.isArray(annResp) ? annResp : []);
          setError("");
        }
      } catch (err) {
        if (isMounted) {
          setError(
            err?.message || "Unable to load complaints. Please try again."
          );
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    }

    fetchInitial();

    return () => {
      isMounted = false;
    };
  }, []);

  const handleAction = async (incidentId, action) => {
    try {
      setActionError("");
      setBusyId(incidentId);
      await performIncidentAction(incidentId, action);
      await loadAll();
    } catch (err) {
      setActionError(err?.message || `Failed to ${action} incident.`);
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkRead = async (notificationId) => {
    try {
      await markNotificationRead(notificationId);
      setNotifications((prev) =>
        prev.map((n) => (n.id === notificationId ? { ...n, is_read: true } : n))
      );
    } catch {
      // ignore transient error
    }
  };

  const deptLabel = currentUser?.department_name || "Department Operations";
  const isStaffUser = String(currentUser?.role || "").toUpperCase() === "STAFF";
  const deptIncidents = useMemo(
    () =>
      isStaffUser && currentUser?.department_id != null
        ? incidents.filter(
            (item) =>
              item?.responsible_department_id === currentUser.department_id ||
              item?.assigned_to_id === currentUser.id
          )
        : incidents,
    [incidents, isStaffUser, currentUser?.department_id, currentUser?.id]
  );

  const counts = useMemo(
    () => ({
      total: deptIncidents.length,
      open: deptIncidents.filter((item) => !isResolved(item)).length,
      resolved: deptIncidents.filter(isResolved).length,
      urgent: deptIncidents.filter((item) => {
        const priority = String(priorityOf(item) || "").toLowerCase();
        return (
          priority.includes("critical") ||
          priority.includes("emergency") ||
          priority.includes("high")
        );
      }).length,
    }),
    [deptIncidents]
  );

  const handleLogout = () => {
    clearAuth();
    navigate("/login", { replace: true });
  };

  const currentPath = location.pathname.replace(/\/$/, "");
  const pageInfo =
    NAV_ITEMS.find((item) => item.path === currentPath) || NAV_ITEMS[0];

  const openIncident = (id) => navigate(`/incident/${id}`);

  return (
    <div className="staff-dashboard">
      <aside className="staff-sidebar">
        <div className="staff-brand">
          <div className="staff-brand-mark">SC</div>
          <span>SMART CAMPUS</span>
        </div>

        <p className="staff-sidebar-label">STAFF MENU</p>

        <nav className="staff-nav">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              className={({ isActive }) =>
                `staff-nav-link${isActive ? " active" : ""}`
              }
            >
              <span className="staff-nav-icon">{item.icon}</span>
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="staff-sidebar-bottom">
          <div className="staff-help">
            <span className="staff-help-icon">?</span>
            <div>
              <strong>{currentUser?.name || "Staff Member"}</strong>
              <p>{deptLabel}</p>
            </div>
          </div>

          <button
            className="staff-button secondary"
            onClick={() => navigate("/report-incident")}
            type="button"
            style={{ width: "100%", marginBottom: "8px" }}
          >
            ＋ Report Incident
          </button>

          <button
            className="staff-logout"
            onClick={handleLogout}
            type="button"
          >
            ↪ Logout
          </button>
        </div>
      </aside>

      <main className="staff-main">
        <header className="staff-topbar">
          <div>
            <span className="staff-topbar-label">STAFF PORTAL · {deptLabel.toUpperCase()}</span>
            <strong className="staff-topbar-brand">SMART CAMPUS</strong>
          </div>

          <div className="staff-avatar" title={currentUser?.name || "Staff"}>
            {(currentUser?.name || "S").charAt(0).toUpperCase()}
          </div>
        </header>

        <div className="staff-content">
          <div className="staff-breadcrumb">
            Staff Portal <span>/</span> {pageInfo.label}
          </div>

          {actionError && (
            <Notice title="Action could not be completed">{actionError}</Notice>
          )}

          <Routes>
            <Route index element={<Navigate to="overview" replace />} />

            <Route
              path="overview"
              element={
                <Overview
                  incidents={deptIncidents}
                  loading={loading}
                  error={error}
                  loadIncidents={loadAll}
                  counts={counts}
                  onOpen={openIncident}
                  onAction={handleAction}
                  busyId={busyId}
                  currentUserId={currentUser?.id}
                  currentDepartmentId={currentUser?.department_id}
                />
              }
            />

            <Route
              path="my-tasks"
              element={
                <MyTasks
                  incidents={deptIncidents}
                  loading={loading}
                  error={error}
                  currentUserId={currentUser?.id}
                  currentDepartmentId={currentUser?.department_id}
                  onOpen={openIncident}
                  onAction={handleAction}
                  busyId={busyId}
                />
              }
            />

            <Route
              path="department-complaints"
              element={
                <DepartmentComplaints
                  incidents={deptIncidents}
                  loading={loading}
                  error={error}
                  onOpen={openIncident}
                  onAction={handleAction}
                  busyId={busyId}
                  currentUserId={currentUser?.id}
                  currentDepartmentId={currentUser?.department_id}
                />
              }
            />

            <Route
              path="my-reports"
              element={
                <MyReportedIssues
                  incidents={incidents}
                  loading={loading}
                  error={error}
                  currentUserId={currentUser?.id}
                  currentDepartmentId={currentUser?.department_id}
                  onOpen={openIncident}
                  onAction={handleAction}
                  busyId={busyId}
                  onReportNew={() => navigate("/report-incident")}
                />
              }
            />

            <Route
              path="workload"
              element={
                <Workload
                  workload={workload}
                  loading={loading}
                  error={error}
                  refreshWorkload={loadAll}
                />
              }
            />

            <Route
              path="priorities"
              element={
                <Priorities
                  incidents={deptIncidents}
                  loading={loading}
                  error={error}
                  search={search}
                  setSearch={setSearch}
                  onOpen={openIncident}
                  onAction={handleAction}
                  busyId={busyId}
                  currentUserId={currentUser?.id}
                  currentDepartmentId={currentUser?.department_id}
                />
              }
            />

            <Route
              path="resolved"
              element={
                <Resolved
                  incidents={deptIncidents}
                  loading={loading}
                  error={error}
                  onOpen={openIncident}
                />
              }
            />

            <Route
              path="notifications"
              element={
                <Notifications
                  notifications={notifications}
                  announcements={announcements}
                  onMarkRead={handleMarkRead}
                  onOpenIncident={openIncident}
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

export default StaffDashboard;
