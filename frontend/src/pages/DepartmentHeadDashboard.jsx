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
  assignIncident,
  getAnnouncements,
  getIncidents,
  getNotifications,
  getStaffWorkload,
  markNotificationRead,
  performIncidentAction,
} from "../services/incidents";
import {
  formatAssignmentSuccessMessage,
  getAssignmentButtonState,
  getEligibleStaffForIncident,
  resolveSelectedStaffId,
} from "../utils/assignmentHelpers";
import "./DepartmentHeadDashboard.css";

const navigation = [
  { label: "Overview", path: "overview", icon: "⌂" },
  { label: "Incident Review", path: "incident-review", icon: "▤" },
  { label: "Assignments", path: "assignments", icon: "⇄" },
  { label: "Staff Workload", path: "staff-workload", icon: "◷" },
  { label: "Priority & Escalations", path: "priorities", icon: "⚑" },
  { label: "Resolved Complaints", path: "resolved", icon: "✓" },
  {
    label: "Reports & Analytics",
    path: "analytics",
    icon: "▥",
    to: "/analytics",
    from: "/department/overview",
  },
  { label: "Notifications", path: "notifications", icon: "♧" },
];

function getIncidentList(response) {
  if (Array.isArray(response)) return response;
  if (Array.isArray(response?.incidents)) return response.incidents;
  if (Array.isArray(response?.data)) return response.data;
  if (Array.isArray(response?.items)) return response.items;
  return [];
}

function getIncidentId(incident, index = 0) {
  return incident?.incident_id ?? incident?.id ?? `incident-${index + 1}`;
}

function getIncidentTitle(incident) {
  return (
    incident?.title ||
    incident?.incident_type ||
    incident?.category ||
    "Untitled incident"
  );
}

function getIncidentLocation(incident) {
  return incident?.location || "Not provided";
}

function getIncidentStatus(incident) {
  return incident?.status || "Status unavailable";
}

function getIncidentPriority(incident) {
  return incident?.priority_level || incident?.priority || incident?.severity || "Not specified";
}

function formatDate(value) {
  if (!value) return "Not available";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function StatusBadge({ value }) {
  const normalized = String(value || "Unknown").toLowerCase();
  let className = "dh-badge-neutral";
  if (
    normalized.includes("resolved") ||
    normalized.includes("closed") ||
    normalized.includes("verified") ||
    normalized.includes("complete")
  ) {
    className = "dh-badge-success";
  } else if (
    normalized.includes("critical") ||
    normalized.includes("urgent") ||
    normalized.includes("high") ||
    normalized.includes("reopen")
  ) {
    className = "dh-badge-danger";
  } else if (
    normalized.includes("pending") ||
    normalized.includes("review") ||
    normalized.includes("progress") ||
    normalized.includes("acknowledg")
  ) {
    className = "dh-badge-warning";
  }
  return <span className={`dh-badge ${className}`}>{value || "Unknown"}</span>;
}

function PriorityBadge({ value }) {
  const normalized = String(value || "").toLowerCase();
  let className = "dh-badge-neutral";
  if (normalized.includes("critical") || normalized.includes("high")) {
    className = "dh-badge-danger";
  } else if (normalized.includes("medium")) {
    className = "dh-badge-warning";
  } else if (normalized.includes("low")) {
    className = "dh-badge-success";
  }
  return <span className={`dh-badge ${className}`}>{value || "Not specified"}</span>;
}

function EmptyState({ title, description }) {
  return (
    <div className="dh-empty-state">
      <div className="dh-empty-icon">▤</div>
      <h3>{title}</h3>
      <p>{description}</p>
    </div>
  );
}

function IntegrationNotice({ children }) {
  return (
    <div className="dh-integration-notice">
      <span className="dh-notice-icon">ⓘ</span>
      <p>{children}</p>
    </div>
  );
}

function PageIntro({ eyebrow, title, description }) {
  return (
    <div className="dh-welcome-section">
      <div>
        <span className="dh-eyebrow">{eyebrow}</span>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
    </div>
  );
}

function IncidentTable({ incidents, onSelect, onOpenFull, emptyMessage }) {
  if (!incidents.length) {
    return (
      <EmptyState
        title="No incidents to display"
        description={emptyMessage}
      />
    );
  }

  return (
    <div className="dh-table-wrapper">
      <table className="dh-table">
        <thead>
          <tr>
            <th>Incident</th>
            <th>Location</th>
            <th>Assigned Staff</th>
            <th>Priority</th>
            <th>Escalation</th>
            <th>Status</th>
            <th>Date</th>
            <th>Actions</th>
          </tr>
        </thead>

        <tbody>
          {incidents.map((incident, index) => (
            <tr key={getIncidentId(incident, index)}>
              <td>
                <div className="dh-incident-name">{getIncidentTitle(incident)}</div>
                <span className="dh-secondary-text">
                  INC-{String(getIncidentId(incident, index)).padStart(3, "0")}
                </span>
              </td>

              <td>{getIncidentLocation(incident)}</td>
              <td>{incident?.assigned_resource_name || "Unassigned"}</td>

              <td>
                <PriorityBadge value={getIncidentPriority(incident)} />
              </td>

              <td>{incident?.escalation_level || "NONE"}</td>

              <td>
                <StatusBadge value={getIncidentStatus(incident)} />
              </td>

              <td>{formatDate(incident?.created_at || incident?.reported_at)}</td>

              <td>
                <div style={{ display: "flex", gap: "6px" }}>
                  <button
                    type="button"
                    className="dh-view-button"
                    onClick={() => onSelect(incident)}
                  >
                    Quick
                  </button>
                  <button
                    type="button"
                    className="dh-view-button"
                    onClick={() => onOpenFull(incident.id)}
                  >
                    Manage / AI
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function IncidentDetailsModal({
  incident,
  staffList,
  workloadError,
  canManage,
  canVerifyOrReopen,
  onClose,
  onAssign,
  onAction,
  onOpenFull,
  busy,
  modalError,
}) {
  const eligibleStaff = getEligibleStaffForIncident(staffList, incident);
  const [selectedStaff, setSelectedStaff] = useState(null);

  if (!incident) return null;

  const status = String(incident?.status || "").toUpperCase();
  const effectiveSelected = resolveSelectedStaffId(
    incident,
    eligibleStaff,
    selectedStaff === null ? undefined : selectedStaff
  );
  const assignBtnState = getAssignmentButtonState({
    incident,
    selectedStaffId: effectiveSelected,
    deptStaff: eligibleStaff,
    busy,
    isBusyRow: busy,
  });

  const details = [
    ["Incident ID", `INC-${String(incident.id).padStart(3, "0")}`],
    ["Title", getIncidentTitle(incident)],
    [
      "Department",
      incident.responsible_department_name ||
        (incident.responsible_department_id
          ? `Department #${incident.responsible_department_id}`
          : "Unassigned"),
    ],
    ["Category", `${incident.category} / ${incident.subcategory || "—"}`],
    ["Location", getIncidentLocation(incident)],
    ["Priority", `${getIncidentPriority(incident)} (${incident.priority_score ?? "—"})`],
    ["Escalation", `${incident.escalation_level || "NONE"} — ${incident.escalation_reason || "None"}`],
    ["Status", getIncidentStatus(incident)],
    ["Assigned Staff", incident.assigned_resource_name || "Unassigned"],
    ["Reported Date", formatDate(incident?.created_at)],
    ["Description", incident?.description || "Not provided"],
  ];

  return (
    <div className="dh-modal-backdrop" onClick={onClose}>
      <div className="dh-modal" onClick={(event) => event.stopPropagation()}>
        <div className="dh-modal-header">
          <div>
            <span className="dh-eyebrow">INCIDENT CONTROL</span>
            <h2>{getIncidentTitle(incident)}</h2>
          </div>

          <button
            type="button"
            className="dh-modal-close"
            onClick={onClose}
            aria-label="Close details"
          >
            ×
          </button>
        </div>

        {modalError && (
          <div
            role="alert"
            style={{
              marginBottom: "12px",
              padding: "10px 12px",
              borderRadius: "8px",
              background: "#fee2e2",
              color: "#991b1b",
              fontSize: "13px",
            }}
          >
            {modalError}
          </div>
        )}

        <div className="dh-detail-list">
          {details.map(([label, value]) => (
            <div className="dh-detail-row" key={label}>
              <span>{label}</span>
              <strong>{value || "Not provided"}</strong>
            </div>
          ))}
        </div>

        {canManage && !["RESOLVED", "VERIFIED", "CLOSED"].includes(status) && (
          workloadError ? (
            <div
              role="alert"
              style={{
                margin: "14px 25px 0",
                padding: "10px 12px",
                borderRadius: "8px",
                background: "#fee2e2",
                color: "#991b1b",
                fontSize: "13px",
              }}
            >
              Unable to load staff list: {workloadError}
            </div>
          ) : eligibleStaff.length > 0 ? (
            <div style={{ padding: "14px 25px 0", display: "flex", gap: "8px", alignItems: "center" }}>
              <select
                aria-label="Select staff member to assign"
                value={effectiveSelected}
                onChange={(e) => {
                  setSelectedStaff(e.target.value);
                }}
                disabled={busy}
                style={{ flex: 1, padding: "8px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
              >
                <option value="">Select staff member to assign...</option>
                {eligibleStaff.map((s) => (
                  <option key={s.user_id} value={s.user_id}>
                    {s.name} ({s.active_incidents} active)
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="dh-primary-button"
                title={assignBtnState.title}
                disabled={assignBtnState.disabled}
                onClick={() => onAssign(incident.id, effectiveSelected)}
              >
                {assignBtnState.label}
              </button>
            </div>
          ) : (
            <div
              style={{
                margin: "14px 25px 0",
                padding: "10px 12px",
                borderRadius: "8px",
                background: "#fefce8",
                border: "1px solid #fde68a",
                color: "#713f12",
                fontSize: "13px",
              }}
            >
              No active STAFF members found in{" "}
              <strong>{incident.responsible_department_name || "this department"}</strong>. Ask a
              Super Admin to create or assign a STAFF user to this department.
            </div>
          )
        )}

        <div className="dh-modal-footer" style={{ flexWrap: "wrap", gap: "8px" }}>
          {canManage && status === "REPORTED" && (
            <button
              type="button"
              className="dh-view-button"
              disabled={busy}
              onClick={() => onAction(incident.id, "acknowledge")}
            >
              Acknowledge
            </button>
          )}
          {canManage && (status === "ACKNOWLEDGED" || status === "REOPENED") && (
            <button
              type="button"
              className="dh-view-button"
              disabled={busy}
              onClick={() => onAction(incident.id, "start")}
            >
              Start Work
            </button>
          )}
          {canManage && status === "IN_PROGRESS" && (
            <button
              type="button"
              className="dh-view-button"
              disabled={busy}
              onClick={() => onAction(incident.id, "resolve")}
            >
              Mark Resolved
            </button>
          )}
          {canVerifyOrReopen && status === "RESOLVED" && (
            <button
              type="button"
              className="dh-view-button"
              disabled={busy}
              onClick={() => onAction(incident.id, "verify")}
            >
              Verify
            </button>
          )}
          {canVerifyOrReopen && (status === "RESOLVED" || status === "VERIFIED") && (
            <button
              type="button"
              className="dh-outline-button"
              disabled={busy}
              onClick={() => onAction(incident.id, "reopen")}
            >
              Reopen
            </button>
          )}
          <button
            type="button"
            className="dh-primary-button"
            onClick={() => onOpenFull(incident.id)}
          >
            Full Details & AI Review →
          </button>
          <button
            type="button"
            className="dh-outline-button"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

function DepartmentHeadDashboard() {
  const location = useLocation();
  const navigate = useNavigate();
  const currentUser = getStoredUser();

  const [incidents, setIncidents] = useState([]);
  const [workload, setWorkload] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [announcements, setAnnouncements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [workloadError, setWorkloadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [assignSuccess, setAssignSuccess] = useState("");
  const [selectedIncident, setSelectedIncident] = useState(null);
  const [busy, setBusy] = useState(false);
  const [busyIncidentId, setBusyIncidentId] = useState(null);
  const [modalError, setModalError] = useState("");
  const [assignSelections, setAssignSelections] = useState({});

  const openIncidentModal = (inc) => {
    setModalError("");
    setSelectedIncident(inc);
  };

  const loadAll = useCallback(async () => {
    try {
      setLoading(true);
      setError("");
      setWorkloadError("");
      const [incRes, wkRes, notifRes, annRes] = await Promise.allSettled([
        getIncidents(),
        getStaffWorkload(),
        getNotifications(),
        getAnnouncements(),
      ]);
      if (incRes.status === "fulfilled") {
        setIncidents(getIncidentList(incRes.value));
      } else {
        setError(incRes.reason?.message || "Unable to load incidents. Please try again.");
      }
      if (wkRes.status === "fulfilled") {
        setWorkload(Array.isArray(wkRes.value) ? wkRes.value : []);
      } else {
        setWorkloadError(wkRes.reason?.message || "Unable to load staff workload.");
      }
      if (notifRes.status === "fulfilled") {
        setNotifications(Array.isArray(notifRes.value) ? notifRes.value : []);
      }
      if (annRes.status === "fulfilled") {
        setAnnouncements(Array.isArray(annRes.value) ? annRes.value : []);
      }
    } catch (err) {
      setError(err?.message || "Unable to load incidents. Please try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    async function init() {
      try {
        setLoading(true);
        const [incRes, wkRes, notifRes, annRes] = await Promise.allSettled([
          getIncidents(),
          getStaffWorkload(),
          getNotifications(),
          getAnnouncements(),
        ]);
        if (!isMounted) return;
        if (incRes.status === "fulfilled") {
          setIncidents(getIncidentList(incRes.value));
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
        if (notifRes.status === "fulfilled") {
          setNotifications(Array.isArray(notifRes.value) ? notifRes.value : []);
        }
        if (annRes.status === "fulfilled") {
          setAnnouncements(Array.isArray(annRes.value) ? annRes.value : []);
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
      setModalError("");
      setActionError("");
      setAssignSuccess("");
      const updated = await assignIncident(incidentId, staffUserId);
      setIncidents((prev) =>
        prev.map((item) => (item.id === incidentId ? updated : item))
      );
      setAssignSelections((prev) => {
        const next = { ...prev };
        delete next[incidentId];
        return next;
      });
      setSelectedIncident(null);
      setAssignSuccess(formatAssignmentSuccessMessage(updated));
      await loadAll();
      return true;
    } catch (err) {
      const msg = err?.message || "Unable to assign staff.";
      if (selectedIncident) {
        setModalError(msg);
      } else {
        setActionError(msg);
      }
      return false;
    } finally {
      setBusy(false);
      setBusyIncidentId(null);
    }
  };

  const handleAction = async (incidentId, action) => {
    try {
      setBusy(true);
      setModalError("");
      setActionError("");
      await performIncidentAction(incidentId, action);
      setSelectedIncident(null);
      await loadAll();
    } catch (err) {
      const msg = err?.message || `Unable to perform ${action}.`;
      if (selectedIncident) {
        setModalError(msg);
      } else {
        setActionError(msg);
      }
    } finally {
      setBusy(false);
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

  const handleLogout = () => {
    clearAuth();
    navigate("/login", { replace: true });
  };

  const openFullIncident = (id) => navigate(`/incident/${id}`);

  const pageTitle = useMemo(() => {
    const currentPath = location.pathname.split("/").filter(Boolean).pop();
    const currentPage = navigation.find((item) => item.path === currentPath);
    return currentPage?.label || "Overview";
  }, [location.pathname]);

  const userRole = String(currentUser?.role || "").toUpperCase();
  const currentDeptId = currentUser?.department_id ?? null;
  const isDeptScoped =
    userRole === "DEPARTMENT_HEAD" && currentDeptId != null;
  const deptLabel = currentUser?.department_name || "Department";

  const deptIncidents =
    userRole === "SUPER_ADMIN"
      ? incidents
      : currentDeptId != null
        ? incidents.filter(
            (inc) => inc.responsible_department_id === currentDeptId
          )
        : [];

  const myCrossDeptReports = isDeptScoped
    ? incidents.filter(
        (inc) => inc.responsible_department_id !== currentDeptId
      )
    : [];

  const priorityRank = (inc) => {
    const p = String(inc?.priority_level || "").toUpperCase();
    if (p === "CRITICAL") return 0;
    if (p === "HIGH") return 1;
    if (p === "MEDIUM") return 2;
    return 3;
  };

  const activeIncidents = deptIncidents
    .filter((incident) => {
      const status = getIncidentStatus(incident).toLowerCase();
      return (
        !status.includes("resolved") &&
        !status.includes("closed") &&
        !status.includes("verified") &&
        !status.includes("complete")
      );
    })
    .sort((a, b) => {
      const aUnassigned = a.assigned_to_id ? 1 : 0;
      const bUnassigned = b.assigned_to_id ? 1 : 0;
      if (aUnassigned !== bUnassigned) return aUnassigned - bUnassigned;
      return priorityRank(a) - priorityRank(b);
    });

  const unassignedActiveCount = activeIncidents.filter(
    (inc) => !inc.assigned_to_id
  ).length;

  const resolvedIncidents = deptIncidents.filter((incident) => {
    const status = getIncidentStatus(incident).toLowerCase();
    return (
      status.includes("resolved") ||
      status.includes("closed") ||
      status.includes("verified") ||
      status.includes("complete")
    );
  });

  const escalatedIncidents = deptIncidents.filter(
    (inc) => inc?.escalation_level && inc.escalation_level !== "NONE"
  );

  const criticalIncidents = deptIncidents.filter((incident) =>
    getIncidentPriority(incident).toLowerCase().includes("critical")
  );

  const renderPage = (page) => {
    switch (page) {
      case "overview":
        return (
          <>
            <div className="dh-welcome-section">
              <div>
                <span className="dh-eyebrow">DEPARTMENT CONTROL CENTRE · {deptLabel.toUpperCase()}</span>
                <h2>{deptLabel} Overview</h2>
                <p>
                  Review {deptLabel} incidents, staff assignments, escalations, and AI advisories.
                </p>
              </div>

              <button
                type="button"
                className="dh-outline-button"
                onClick={loadAll}
              >
                ↻ Refresh data
              </button>
            </div>

            <div className="dh-stats-grid">
              <div className="dh-stat-card">
                <div className="dh-stat-top">
                  <span>Total Incidents</span>
                  <span className="dh-stat-icon purple">▤</span>
                </div>
                <strong>{deptIncidents.length}</strong>
                <small>{deptLabel} incidents</small>
              </div>

              <div className="dh-stat-card">
                <div className="dh-stat-top">
                  <span>Active / Unassigned</span>
                  <span className="dh-stat-icon blue">◷</span>
                </div>
                <strong>{activeIncidents.length}</strong>
                <small>{unassignedActiveCount} unassigned</small>
              </div>

              <div className="dh-stat-card">
                <div className="dh-stat-top">
                  <span>Escalated</span>
                  <span className="dh-stat-icon orange">!</span>
                </div>
                <strong>{escalatedIncidents.length}</strong>
                <small>Dept Head / Super Admin attention</small>
              </div>

              <div className="dh-stat-card">
                <div className="dh-stat-top">
                  <span>Resolved / Verified</span>
                  <span className="dh-stat-icon green">✓</span>
                </div>
                <strong>{resolvedIncidents.length}</strong>
                <small>Completed cases</small>
              </div>
            </div>

            <section className="dh-panel">
              <div className="dh-panel-heading">
                <div>
                  <h3>Incidents Requiring Attention</h3>
                  <p>Unassigned and critical {deptLabel} incidents are listed first</p>
                </div>
                <span className="dh-count-pill">{activeIncidents.length}</span>
              </div>

              <IncidentTable
                incidents={activeIncidents.slice(0, 6)}
                onSelect={openIncidentModal}
                onOpenFull={openFullIncident}
                emptyMessage={`There are no active incidents in ${deptLabel}.`}
              />
            </section>

            {myCrossDeptReports.length > 0 && (
              <section className="dh-panel" style={{ marginTop: "16px" }}>
                <div className="dh-panel-heading">
                  <div>
                    <h3>My Cross-Department Reports</h3>
                    <p>Incidents you personally submitted to other departments</p>
                  </div>
                  <span className="dh-count-pill">{myCrossDeptReports.length}</span>
                </div>
                <IncidentTable
                  incidents={myCrossDeptReports}
                  onSelect={openIncidentModal}
                  onOpenFull={openFullIncident}
                  emptyMessage="No cross-department reports."
                />
              </section>
            )}
          </>
        );

      case "incident-review":
        return (
          <>
            <PageIntro
              eyebrow="REVIEW CENTRE"
              title="Incident Review"
              description="Inspect all department incident reports and authorize AI recommendations."
            />

            <section className="dh-panel">
              <div className="dh-panel-heading">
                <div>
                  <h3>Incident Review Queue</h3>
                  <p>Click Manage / AI to authorize AI signals or transition status</p>
                </div>
                <span className="dh-count-pill">{deptIncidents.length}</span>
              </div>

              <IncidentTable
                incidents={deptIncidents}
                onSelect={openIncidentModal}
                onOpenFull={openFullIncident}
                emptyMessage={`No incident records found for ${deptLabel}.`}
              />
            </section>
          </>
        );

      case "assignments":
        return (
          <>
            <PageIntro
              eyebrow="RESPONSIBILITY MANAGEMENT"
              title="Staff Assignments"
              description="Assign or reassign active department incidents to available staff."
            />

            <section className="dh-panel">
              <div className="dh-panel-heading">
                <div>
                  <h3>Assign {deptLabel} Staff</h3>
                  <p>
                    {activeIncidents.length} active incident(s) · {unassignedActiveCount} unassigned
                  </p>
                </div>
              </div>

              {workloadError ? (
                <div
                  role="alert"
                  style={{
                    margin: "0 20px 14px",
                    padding: "10px 12px",
                    borderRadius: "8px",
                    background: "#fee2e2",
                    color: "#991b1b",
                    fontSize: "13px",
                  }}
                >
                  Unable to load staff list: {workloadError}
                </div>
              ) : (
                !loading &&
                workload.length === 0 && (
                  <div
                    style={{
                      margin: "0 20px 14px",
                      padding: "10px 12px",
                      borderRadius: "8px",
                      background: "#fefce8",
                      border: "1px solid #fde68a",
                      color: "#713f12",
                      fontSize: "13px",
                    }}
                  >
                    No active STAFF accounts are currently assigned to <strong>{deptLabel}</strong>. Ask a
                    Super Admin to create or move a STAFF user into {deptLabel} to assign incidents.
                  </div>
                )
              )}

              {activeIncidents.length === 0 ? (
                <EmptyState
                  title="No active incidents"
                  description="All department incidents are resolved."
                />
              ) : (
                <div className="dh-table-wrapper">
                  <table className="dh-table">
                    <thead>
                      <tr>
                        <th>Incident</th>
                        <th>Priority</th>
                        <th>Current Assignee</th>
                        <th>Assign To</th>
                        <th>Save</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeIncidents.map((inc) => {
                        const deptStaff = getEligibleStaffForIncident(workload, inc);
                        const selected = resolveSelectedStaffId(
                          inc,
                          deptStaff,
                          assignSelections[inc.id]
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
                              onClick={() => openFullIncident(inc.id)}
                              style={{ cursor: "pointer" }}
                            >
                              <div className="dh-incident-name">{getIncidentTitle(inc)}</div>
                              <span className="dh-secondary-text">
                                INC-{String(inc.id).padStart(3, "0")} · {inc.location}
                              </span>
                            </td>
                            <td>
                              <PriorityBadge value={getIncidentPriority(inc)} />
                            </td>
                            <td>{inc.assigned_resource_name || "Unassigned"}</td>
                            <td>
                              {deptStaff.length === 0 ? (
                                <span style={{ fontSize: "12px", color: "#92400e" }}>
                                  {workloadError
                                    ? "Staff list unavailable"
                                    : `No active staff in ${inc.responsible_department_name || deptLabel}`}
                                </span>
                              ) : (
                                <select
                                  aria-label={`Select staff for incident ${inc.id}`}
                                  value={selected}
                                  disabled={busy}
                                  onChange={(e) =>
                                    setAssignSelections((prev) => ({
                                      ...prev,
                                      [inc.id]: e.target.value,
                                    }))
                                  }
                                  style={{
                                    padding: "7px 10px",
                                    borderRadius: "6px",
                                    border: "1px solid #cbd5e1",
                                  }}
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
                                className="dh-primary-button"
                                style={{ minHeight: "32px", padding: "0 14px" }}
                                title={btnState.title}
                                disabled={btnState.disabled}
                                onClick={() => handleAssign(inc.id, selected)}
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

      case "staff-workload":
        return (
          <>
            <PageIntro
              eyebrow="TEAM MANAGEMENT"
              title="Staff Workload"
              description="Live capacity and active assignment distribution across department staff."
            />

            <section className="dh-panel">
              {workload.length === 0 ? (
                <EmptyState
                  title="No staff accounts found"
                  description="No active STAFF users are currently assigned to this department."
                />
              ) : (
                <div className="dh-table-wrapper">
                  <table className="dh-table">
                    <thead>
                      <tr>
                        <th>Staff Name</th>
                        <th>Email</th>
                        <th>Active Tasks</th>
                        <th>Resolved Tasks</th>
                        <th>Assigned Hours</th>
                        <th>Utilization</th>
                      </tr>
                    </thead>
                    <tbody>
                      {workload.map((s) => (
                        <tr key={s.user_id}>
                          <td><strong>{s.name}</strong></td>
                          <td>{s.email}</td>
                          <td>{s.active_incidents}</td>
                          <td>{s.resolved_incidents}</td>
                          <td>{s.assigned_hours.toFixed(1)}h / {s.capacity_hours.toFixed(1)}h</td>
                          <td>{Math.round(s.utilization_ratio * 100)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        );

      case "priorities":
        return (
          <>
            <PageIntro
              eyebrow="PRIORITY & ESCALATIONS"
              title="Priority & Escalations"
              description="Monitor critical/high priority issues, SLA breaches, and repeated reopens."
            />

            <div className="dh-stats-grid dh-stats-grid-three">
              <div className="dh-stat-card">
                <div className="dh-stat-top">
                  <span>Critical Priority</span>
                  <span className="dh-stat-icon red">!</span>
                </div>
                <strong>{criticalIncidents.length}</strong>
                <small>Records marked Critical</small>
              </div>

              <div className="dh-stat-card">
                <div className="dh-stat-top">
                  <span>High Priority</span>
                  <span className="dh-stat-icon orange">↑</span>
                </div>
                <strong>
                  {
                    deptIncidents.filter((inc) =>
                      getIncidentPriority(inc).toLowerCase().includes("high")
                    ).length
                  }
                </strong>
                <small>Records marked High</small>
              </div>

              <div className="dh-stat-card">
                <div className="dh-stat-top">
                  <span>Escalated Incidents</span>
                  <span className="dh-stat-icon blue">⚑</span>
                </div>
                <strong>{escalatedIncidents.length}</strong>
                <small>SLA / Reopen / Resource escalations</small>
              </div>
            </div>

            <section className="dh-panel">
              <div className="dh-panel-heading">
                <div>
                  <h3>Escalated & High-Priority Queue</h3>
                  <p>Includes SLA breaches and repeated reopens</p>
                </div>
              </div>

              <IncidentTable
                incidents={deptIncidents.filter((inc) => {
                  const p = getIncidentPriority(inc).toLowerCase();
                  return (
                    p.includes("critical") ||
                    p.includes("high") ||
                    (inc.escalation_level && inc.escalation_level !== "NONE")
                  );
                })}
                onSelect={openIncidentModal}
                onOpenFull={openFullIncident}
                emptyMessage="No critical, high-priority, or escalated incidents."
              />
            </section>
          </>
        );

      case "resolved":
        return (
          <>
            <PageIntro
              eyebrow="COMPLETED CASES"
              title="Resolved Complaints"
              description="Review incidents marked resolved or verified."
            />

            <section className="dh-panel">
              <div className="dh-panel-heading">
                <div>
                  <h3>Resolved Incident Records</h3>
                  <p>Completed records in your department</p>
                </div>
                <span className="dh-count-pill">{resolvedIncidents.length}</span>
              </div>

              <IncidentTable
                incidents={resolvedIncidents}
                onSelect={openIncidentModal}
                onOpenFull={openFullIncident}
                emptyMessage="No resolved incidents found."
              />
            </section>
          </>
        );

      case "notifications":
        return (
          <>
            <PageIntro
              eyebrow="UPDATES & ALERTS"
              title="Notifications"
              description="Escalations, AI review alerts, and campus announcements."
            />

            {announcements.length > 0 && (
              <section className="dh-panel" style={{ marginBottom: "16px" }}>
                <div className="dh-panel-heading">
                  <div>
                    <h3>Campus Announcements</h3>
                  </div>
                </div>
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
              </section>
            )}

            <section className="dh-panel">
              {notifications.length === 0 ? (
                <EmptyState
                  title="No notifications yet"
                  description="Escalations, assignments, and AI review alerts will appear here."
                />
              ) : (
                <div style={{ display: "grid", gap: "10px" }}>
                  {notifications.map((n) => (
                    <div
                      key={n.id}
                      style={{
                        padding: "12px",
                        borderRadius: "8px",
                        border: "1px solid #e2e8f0",
                        background: n.is_read ? "#ffffff" : "#eff6ff",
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
                            className="dh-view-button"
                            onClick={() => openFullIncident(n.incident_id)}
                          >
                            Open
                          </button>
                        )}
                        {!n.is_read && (
                          <button
                            type="button"
                            className="dh-outline-button"
                            onClick={() => handleMarkRead(n.id)}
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

      default:
        return <Navigate to="/department/overview" replace />;
    }
  };

  return (
    <div className="dh-layout">
      <aside className="dh-sidebar">
        <div className="dh-brand">
          <div className="dh-brand-mark">SC</div>
          <div>
            <h1>SMART CAMPUS</h1>
            <span>Incident Management</span>
          </div>
        </div>

        <div className="dh-role-card">
          <div className="dh-role-avatar">DH</div>
          <div>
            <strong>{currentUser?.name || "Department Head"}</strong>
            <span>{deptLabel} Portal</span>
          </div>
        </div>

        <div className="dh-nav-label">WORKSPACE</div>

        <nav className="dh-navigation">
          {navigation.map((item) => (
            <NavLink
              key={item.path}
              to={item.to || `/department/${item.path}`}
              state={{ from: item.from || "/department/overview" }}
              className={({ isActive }) =>
                `dh-nav-link ${isActive ? "active" : ""}`
              }
            >
              <span className="dh-nav-icon">{item.icon}</span>
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="dh-sidebar-footer" style={{ display: "grid", gap: "8px" }}>
          <button
            type="button"
            className="dh-view-button"
            onClick={() => navigate("/report-incident")}
            style={{ width: "100%" }}
          >
            ＋ Report Incident
          </button>
          <button
            type="button"
            className="dh-outline-button"
            onClick={handleLogout}
            style={{ width: "100%" }}
          >
            ↪ Logout
          </button>
        </div>
      </aside>

      <main className="dh-main">
        <header className="dh-topbar">
          <div>
            <span className="dh-topbar-label">SMART CAMPUS / {deptLabel.toUpperCase()}</span>
            <h2>{pageTitle}</h2>
          </div>

          <div className="dh-topbar-right">
            <span className="dh-role-chip">{deptLabel} Head</span>
            <div className="dh-topbar-avatar">
              {(currentUser?.name || "D").charAt(0).toUpperCase()}
            </div>
          </div>
        </header>

        <div className="dh-page-content">
          {loading && <IntegrationNotice>Loading incident data...</IntegrationNotice>}

          {error && (
            <div className="dh-integration-notice" role="alert">
              <span className="dh-notice-icon">ⓘ</span>
              <div>
                <p>Incident data error: {error}</p>
                <button
                  type="button"
                  className="dh-view-button"
                  onClick={loadAll}
                  style={{ marginTop: "8px" }}
                >
                  Retry
                </button>
              </div>
            </div>
          )}

          {actionError && (
            <div
              role="alert"
              style={{
                marginBottom: "16px",
                padding: "12px 14px",
                borderRadius: "8px",
                background: "#fee2e2",
                border: "1px solid #fecaca",
                color: "#991b1b",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "10px",
              }}
            >
              <span>{actionError}</span>
              <button
                type="button"
                onClick={() => setActionError("")}
                aria-label="Dismiss error"
                style={{
                  background: "none",
                  border: "none",
                  color: "#991b1b",
                  cursor: "pointer",
                  fontWeight: 700,
                }}
              >
                ×
              </button>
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
            <Route path="overview" element={renderPage("overview")} />
            <Route path="incident-review" element={renderPage("incident-review")} />
            <Route path="assignments" element={renderPage("assignments")} />
            <Route path="staff-workload" element={renderPage("staff-workload")} />
            <Route path="priorities" element={renderPage("priorities")} />
            <Route path="resolved" element={renderPage("resolved")} />
            <Route path="notifications" element={renderPage("notifications")} />
            <Route path="*" element={<Navigate to="/department/overview" replace />} />
          </Routes>
        </div>
      </main>

      {selectedIncident && (
        <IncidentDetailsModal
          key={selectedIncident.id}
          incident={selectedIncident}
          staffList={workload}
          workloadError={workloadError}
          canManage={
            userRole === "SUPER_ADMIN" ||
            (userRole === "DEPARTMENT_HEAD" &&
              currentDeptId != null &&
              selectedIncident.responsible_department_id === currentDeptId)
          }
          canVerifyOrReopen={
            userRole === "SUPER_ADMIN" ||
            (userRole === "DEPARTMENT_HEAD" &&
              currentDeptId != null &&
              selectedIncident.responsible_department_id === currentDeptId) ||
            selectedIncident.is_reported_by_me ||
            selectedIncident.reported_by === currentUser?.id
          }
          onClose={() => {
            setSelectedIncident(null);
            setModalError("");
          }}
          onAssign={handleAssign}
          onAction={handleAction}
          onOpenFull={openFullIncident}
          busy={busy}
          modalError={modalError}
        />
      )}
    </div>
  );
}

export default DepartmentHeadDashboard;
