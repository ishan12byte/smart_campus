import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { getDashboardRouteForRole, getStoredUser, logout } from "../services/auth";
import {
    analyzeIncidentAI,
    assignIncident,
    authorizeIncidentAI,
    downloadIncidentEvidenceBlob,
    getIncidentAI,
    getIncidentById,
    getIncidentEvidence,
    getIncidentHistory,
    getIncidentReports,
    getStaffWorkload,
    performIncidentAction,
    reviewIncidentCandidate,
    uploadIncidentEvidence,
} from "../services/incidents";
import {
    formatAssignmentSuccessMessage,
    getAssignmentButtonState,
    getEligibleStaffForIncident,
    resolveSelectedStaffId,
} from "../utils/assignmentHelpers";

import "./StudentDashboard.css";
import "./IncidentDetails.css";

function IncidentDetails() {
    const navigate = useNavigate();
    const { incidentId } = useParams();
    const currentUser = getStoredUser();
    const userRole = String(currentUser?.role || "").toUpperCase();
    const backDashboard = getDashboardRouteForRole(userRole) || "/student";
    const isStaffOrAbove = ["STAFF", "DEPARTMENT_HEAD", "SUPER_ADMIN"].includes(userRole);

    const [incident, setIncident] = useState(null);
    const [historyItems, setHistoryItems] = useState([]);
    const [reports, setReports] = useState([]);
    const [evidenceItems, setEvidenceItems] = useState([]);
    const [aiDetail, setAiDetail] = useState(null);

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [actionNote, setActionNote] = useState("");
    const [actionBusy, setActionBusy] = useState(false);
    const [actionFeedback, setActionFeedback] = useState(null);

    const [aiNote, setAiNote] = useState("");
    const [amendedAction, setAmendedAction] = useState("ESCALATE_DEPARTMENT_HEAD");
    const [aiBusy, setAiBusy] = useState(false);

    const [staffList, setStaffList] = useState([]);
    const [workloadError, setWorkloadError] = useState("");
    const [selectedStaffId, setSelectedStaffId] = useState("");

    const [retryCount, setRetryCount] = useState(0);

    const fetchAllDetails = useCallback(async () => {
        const [incData, histData, repData, evData] = await Promise.all([
            getIncidentById(incidentId),
            getIncidentHistory(incidentId).catch(() => []),
            getIncidentReports(incidentId).catch(() => []),
            getIncidentEvidence(incidentId).catch(() => []),
        ]);

        let aiData = null;
        let workloadData = [];
        let wkError = "";
        const canFetchAI =
            userRole === "SUPER_ADMIN" ||
            (userRole === "DEPARTMENT_HEAD" &&
                incData?.responsible_department_id != null &&
                incData?.responsible_department_id === currentUser?.department_id) ||
            (userRole === "STAFF" &&
                ((incData?.responsible_department_id != null &&
                    incData?.responsible_department_id === currentUser?.department_id) ||
                    incData?.assigned_to_id === currentUser?.id));
        const canFetchWorkload =
            userRole === "SUPER_ADMIN" ||
            (userRole === "DEPARTMENT_HEAD" &&
                incData?.responsible_department_id != null &&
                incData?.responsible_department_id === currentUser?.department_id);

        if (canFetchAI) {
            aiData = await getIncidentAI(incidentId).catch(() => null);
        }
        if (canFetchWorkload) {
            try {
                workloadData = await getStaffWorkload(incData?.responsible_department_id ?? null);
            } catch (err) {
                wkError = err?.message || "Unable to load staff workload.";
            }
        }

        return { incData, histData, repData, evData, aiData, workloadData, wkError };
    }, [incidentId, userRole, currentUser?.department_id, currentUser?.id]);

    const refreshDetails = useCallback(async () => {
        const { incData, histData, repData, evData, aiData, workloadData, wkError } =
            await fetchAllDetails();
        const safeList = getEligibleStaffForIncident(
            Array.isArray(workloadData) ? workloadData : [],
            incData
        );
        const validAssigned = resolveSelectedStaffId(incData, safeList, undefined);
        setIncident(incData || null);
        setSelectedStaffId(validAssigned);
        setStaffList(safeList);
        setWorkloadError(wkError || "");
        setHistoryItems(Array.isArray(histData) ? histData : []);
        setReports(Array.isArray(repData) ? repData : []);
        setEvidenceItems(Array.isArray(evData) ? evData : []);
        setAiDetail(aiData);
    }, [fetchAllDetails]);

    useEffect(() => {
        let isActive = true;

        async function loadIncident() {
            try {
                setLoading(true);
                setError("");
                setWorkloadError("");

                const { incData, histData, repData, evData, aiData, workloadData, wkError } =
                    await fetchAllDetails();

                if (isActive) {
                    const safeList = getEligibleStaffForIncident(
                        Array.isArray(workloadData) ? workloadData : [],
                        incData
                    );
                    const validAssigned = resolveSelectedStaffId(incData, safeList, undefined);
                    setIncident(incData || null);
                    setSelectedStaffId(validAssigned);
                    setStaffList(safeList);
                    setWorkloadError(wkError || "");
                    setHistoryItems(Array.isArray(histData) ? histData : []);
                    setReports(Array.isArray(repData) ? repData : []);
                    setEvidenceItems(Array.isArray(evData) ? evData : []);
                    setAiDetail(aiData);
                }
            } catch (err) {
                if (isActive) {
                    setError(err.message || "Unable to load incident details.");
                    setIncident(null);
                }
            } finally {
                if (isActive) {
                    setLoading(false);
                }
            }
        }

        loadIncident();

        return () => {
            isActive = false;
        };
    }, [fetchAllDetails, retryCount]);

    function handleLogout() {
        logout();
        navigate("/login", { replace: true });
    }

    async function handleLifecycleAction(action) {
        try {
            setActionBusy(true);
            setActionFeedback(null);
            await performIncidentAction(incidentId, action, actionNote.trim());
            setActionNote("");
            setActionFeedback({
                type: "success",
                text: `Action "${action}" completed successfully.`,
            });
            setRetryCount((c) => c + 1);
        } catch (err) {
            setActionFeedback({
                type: "error",
                text: err.message || `Unable to perform ${action}.`,
            });
        } finally {
            setActionBusy(false);
        }
    }

    async function handleDownloadEvidence(file) {
        try {
            const blob = await downloadIncidentEvidenceBlob(incidentId, file.id);
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.target = "_blank";
            a.rel = "noopener noreferrer";
            a.download = file.filename || "evidence";
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 5000);
        } catch (err) {
            setActionFeedback({
                type: "error",
                text: err.message || "Unable to open evidence file.",
            });
        }
    }

    async function handleEvidenceUpload(event) {
        const file = event.target.files?.[0];
        if (!file) return;
        const allowed = new Set([
            "image/png",
            "image/jpeg",
            "image/jpg",
            "image/webp",
            "image/gif",
            "application/pdf",
        ]);
        if (!allowed.has((file.type || "").toLowerCase())) {
            setActionFeedback({
                type: "error",
                text: "Only PNG, JPEG, WEBP, GIF images and PDF documents are allowed.",
            });
            event.target.value = "";
            return;
        }
        if (file.size > 10 * 1024 * 1024) {
            setActionFeedback({
                type: "error",
                text: "File exceeds the 10 MB upload limit.",
            });
            event.target.value = "";
            return;
        }
        try {
            setActionBusy(true);
            await uploadIncidentEvidence(incidentId, file);
            setActionFeedback({
                type: "success",
                text: `Uploaded ${file.name}.`,
            });
            setRetryCount((c) => c + 1);
        } catch (err) {
            setActionFeedback({
                type: "error",
                text: err.message || "Unable to upload file.",
            });
        } finally {
            setActionBusy(false);
            event.target.value = "";
        }
    }

    async function handleReanalyzeAI() {
        try {
            setAiBusy(true);
            setActionFeedback(null);
            const updated = await analyzeIncidentAI(incidentId);
            setAiDetail(updated);
            setActionFeedback({
                type: "success",
                text: "AI advisory analysis refreshed.",
            });
        } catch (err) {
            setActionFeedback({
                type: "error",
                text: err.message || "Unable to run AI analysis.",
            });
        } finally {
            setAiBusy(false);
        }
    }

    async function handleAuthorizeAI(decision) {
        try {
            setAiBusy(true);
            setActionFeedback(null);
            await authorizeIncidentAI(incidentId, {
                decision,
                amended_action: decision === "AMENDED" ? amendedAction : null,
                note: aiNote.trim() || null,
            });
            setAiNote("");
            setActionFeedback({
                type: "success",
                text: `AI recommendation marked as ${decision}.`,
            });
            setRetryCount((c) => c + 1);
        } catch (err) {
            setActionFeedback({
                type: "error",
                text: err.message || "Unable to record human authorization.",
            });
        } finally {
            setAiBusy(false);
        }
    }

    async function handleCandidateReview(candidateId, outcome) {
        try {
            setAiBusy(true);
            setActionFeedback(null);
            await reviewIncidentCandidate(incidentId, {
                candidate_incident_id: Number(candidateId),
                outcome,
                note: aiNote.trim() || null,
            });
            setActionFeedback({
                type: "success",
                text: `Candidate INC-${String(candidateId).padStart(3, "0")} marked as ${outcome}.`,
            });
            setRetryCount((c) => c + 1);
        } catch (err) {
            setActionFeedback({
                type: "error",
                text: err.message || "Unable to record candidate review.",
            });
        } finally {
            setAiBusy(false);
        }
    }

    async function handleAssignStaff() {
        if (!selectedStaffId) return;
        try {
            setActionBusy(true);
            setActionFeedback(null);
            const updated = await assignIncident(incidentId, selectedStaffId);
            setIncident(updated);
            setActionFeedback({
                type: "success",
                text: formatAssignmentSuccessMessage(updated),
            });
            await refreshDetails().catch(() => {});
        } catch (err) {
            setActionFeedback({
                type: "error",
                text: err.message || "Unable to assign staff.",
            });
        } finally {
            setActionBusy(false);
        }
    }

    function formatIncidentId(item) {
        const id = item?.id ?? item?.incident_id;
        if (id == null) return "—";
        const value = String(id);
        return value.startsWith("INC-") ? value : `INC-${value.padStart(3, "0")}`;
    }

    function formatStatus(status) {
        if (!status) return "Unknown";
        return String(status)
            .replaceAll("_", " ")
            .replace(/\b\w/g, (letter) => letter.toUpperCase());
    }

    function getStatusClass(status) {
        const value = String(status || "").toLowerCase();
        if (["closed", "resolved", "verified"].includes(value)) {
            return "detail-status-resolved";
        }
        if (["rejected", "cancelled", "reopened"].includes(value)) {
            return "detail-status-rejected";
        }
        if (["in_progress", "under_review", "assigned", "acknowledged"].includes(value)) {
            return "detail-status-progress";
        }
        return "detail-status-pending";
    }

    function formatDate(value) {
        if (!value) return "—";
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return "—";
        return date.toLocaleDateString("en-IN", {
            day: "numeric",
            month: "long",
            year: "numeric",
        });
    }

    function formatDateTime(value) {
        if (!value) return "—";
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return "—";
        return date.toLocaleString("en-IN", {
            day: "numeric",
            month: "short",
            year: "numeric",
            hour: "numeric",
            minute: "2-digit",
        });
    }

    const status = String(incident?.status || "").toUpperCase();
    const isHeadForThisDept =
        userRole === "SUPER_ADMIN" ||
        (userRole === "DEPARTMENT_HEAD" &&
            incident?.responsible_department_id != null &&
            incident?.responsible_department_id === currentUser?.department_id);
    const canViewAI =
        userRole === "SUPER_ADMIN" ||
        (userRole === "DEPARTMENT_HEAD" &&
            incident?.responsible_department_id != null &&
            incident?.responsible_department_id === currentUser?.department_id) ||
        (userRole === "STAFF" &&
            ((incident?.responsible_department_id != null &&
                incident?.responsible_department_id === currentUser?.department_id) ||
                incident?.assigned_to_id === currentUser?.id));
    const eligibleStaff = getEligibleStaffForIncident(staffList, incident);
    const assignBtnState = getAssignmentButtonState({
        incident,
        selectedStaffId,
        deptStaff: eligibleStaff,
        busy: actionBusy,
        isBusyRow: actionBusy,
        unassignedLabel: "Assign Staff",
        reassignLabel: "Reassign Staff",
        assignedLabel: "Assigned",
    });
    const isReporter =
        (currentUser?.id != null && incident?.reported_by === currentUser.id) ||
        reports.some((r) => r.reported_by === currentUser?.id);

    const canStaffAck =
        status === "REPORTED" &&
        (isHeadForThisDept ||
            (userRole === "STAFF" &&
                (incident?.assigned_to_id === currentUser?.id ||
                    (incident?.assigned_to_id == null &&
                        incident?.responsible_department_id === currentUser?.department_id))));
    const canStaffStart =
        ["ACKNOWLEDGED", "REOPENED"].includes(status) &&
        (isHeadForThisDept ||
            (userRole === "STAFF" && incident?.assigned_to_id === currentUser?.id));
    const canStaffResolve =
        status === "IN_PROGRESS" &&
        (isHeadForThisDept ||
            (userRole === "STAFF" && incident?.assigned_to_id === currentUser?.id));

    const canVerify =
        (isHeadForThisDept ||
            (isReporter && !(userRole === "STAFF" && incident?.assigned_to_id === currentUser?.id))) &&
        status === "RESOLVED";
    const canReopen =
        (isHeadForThisDept ||
            (isReporter && !(userRole === "STAFF" && incident?.assigned_to_id === currentUser?.id))) &&
        ["RESOLVED", "VERIFIED"].includes(status);

    const hasAvailableActions =
        canStaffAck || canStaffStart || canStaffResolve || canVerify || canReopen;

    const aiRec = aiDetail?.recommendation || null;

    return (
        <div className="student-dashboard">
            <aside className="student-sidebar">
                <div className="student-brand">
                    <div className="student-brand-mark">SC</div>
                    <span>SMART CAMPUS</span>
                </div>

                <div className="sidebar-label">NAVIGATION</div>

                <nav className="student-nav">
                    <button
                        type="button"
                        className="student-nav-link"
                        onClick={() => navigate(backDashboard)}
                    >
                        <span className="nav-icon">⌂</span>
                        Dashboard
                    </button>

                    <button
                        type="button"
                        className="student-nav-link active"
                        onClick={() => navigate("/my-incidents")}
                    >
                        <span className="nav-icon">▤</span>
                        Incidents
                    </button>

                    <button
                        type="button"
                        className="student-nav-link"
                        onClick={() => navigate("/report-incident")}
                    >
                        <span className="nav-icon">＋</span>
                        Report Incident
                    </button>

                    {isStaffOrAbove && (
                        <button
                            type="button"
                            className="student-nav-link"
                            onClick={() => navigate("/analytics")}
                        >
                            <span className="nav-icon">▥</span>
                            Analytics
                        </button>
                    )}
                </nav>

                <div className="sidebar-bottom">
                    <div className="sidebar-help">
                        <span className="help-icon">?</span>
                        <div>
                            <strong>Need assistance?</strong>
                            <p>Contact your campus administrator.</p>
                        </div>
                    </div>

                    <button type="button" className="student-logout" onClick={handleLogout}>
                        <span>↪</span>
                        Logout
                    </button>
                </div>
            </aside>

            <main className="student-main">
                <header className="student-topbar">
                    <div>
                        <p className="topbar-label">
                            {userRole || "PORTAL"}
                            {currentUser?.department_name ? ` · ${currentUser.department_name.toUpperCase()}` : ""}
                        </p>
                        <p className="topbar-brand">SMART CAMPUS</p>
                    </div>

                    <div className="student-avatar" title={currentUser?.name || "User"}>
                        {(currentUser?.name || "U").charAt(0).toUpperCase()}
                    </div>
                </header>

                <div className="student-content incident-details-page">
                    <button
                        type="button"
                        className="incident-back-btn"
                        onClick={() => navigate(backDashboard)}
                    >
                        ← Back to Dashboard
                    </button>

                    {loading ? (
                        <section className="incident-state-card">
                            <div className="incident-state-icon">◷</div>
                            <h2>Loading incident details</h2>
                            <p>Please wait while we retrieve the incident record.</p>
                        </section>
                    ) : error ? (
                        <section className="incident-state-card incident-state-error">
                            <div className="incident-state-icon">!</div>
                            <h2>Unable to load this incident</h2>
                            <p>{error}</p>

                            <button
                                type="button"
                                className="student-primary-btn"
                                onClick={() => setRetryCount((count) => count + 1)}
                            >
                                Try Again
                            </button>
                        </section>
                    ) : !incident ? (
                        <section className="incident-state-card">
                            <div className="incident-state-icon">?</div>
                            <h2>Incident not found</h2>
                            <p>This incident could not be found or is outside your role visibility.</p>

                            <button
                                type="button"
                                className="student-primary-btn"
                                onClick={() => navigate(backDashboard)}
                            >
                                Return to Dashboard
                            </button>
                        </section>
                    ) : (
                        <>
                            <section className="incident-detail-header">
                                <div>
                                    <p className="welcome-date">INCIDENT OVERVIEW</p>
                                    <h1>{incident.title || incident.category || "Incident Report"}</h1>
                                    <p className="incident-detail-id">
                                        {formatIncidentId(incident)} · {reports.length} linked submission(s)
                                    </p>
                                </div>

                                <span className={`incident-detail-status ${getStatusClass(status)}`}>
                                    {formatStatus(status)}
                                </span>
                            </section>

                            {actionFeedback && (
                                <div
                                    role={actionFeedback.type === "error" ? "alert" : "status"}
                                    style={{
                                        marginBottom: "16px",
                                        padding: "12px 16px",
                                        borderRadius: "10px",
                                        background: actionFeedback.type === "error" ? "#fee2e2" : "#eff6ff",
                                        border:
                                            actionFeedback.type === "error"
                                                ? "1px solid #fecaca"
                                                : "1px solid #bfdbfe",
                                        color: actionFeedback.type === "error" ? "#991b1b" : "#1e3a8a",
                                        fontWeight: 500,
                                    }}
                                >
                                    {actionFeedback.text}
                                </div>
                            )}

                            <section className="incident-detail-grid">
                                <div className="incident-detail-main">
                                    <article className="incident-detail-card">
                                        <div className="incident-card-heading">
                                            <div className="incident-heading-icon">▤</div>
                                            <div>
                                                <h2>Report Information</h2>
                                                <p>Decision Engine classification and incident details.</p>
                                            </div>
                                        </div>

                                        <div className="incident-info-grid">
                                            <div className="incident-info-item">
                                                <span>Category</span>
                                                <strong>{incident.category || "—"}</strong>
                                            </div>

                                            <div className="incident-info-item">
                                                <span>Subcategory</span>
                                                <strong>{incident.subcategory || "—"}</strong>
                                            </div>

                                            <div className="incident-info-item">
                                                <span>Location</span>
                                                <strong>{incident.location || "—"}</strong>
                                            </div>

                                            <div className="incident-info-item">
                                                <span>Priority</span>
                                                <strong>
                                                    {incident.priority_level
                                                        ? `${incident.priority_level} (${incident.priority_score ?? "—"})`
                                                        : "—"}
                                                </strong>
                                            </div>

                                            <div className="incident-info-item">
                                                <span>Date Reported</span>
                                                <strong>{formatDate(incident.created_at)}</strong>
                                            </div>

                                            <div className="incident-info-item">
                                                <span>SLA Deadline</span>
                                                <strong>{formatDateTime(incident.sla_deadline)}</strong>
                                            </div>

                                            <div className="incident-info-item">
                                                <span>Reopened Count</span>
                                                <strong>{incident.reopened_count ?? 0}</strong>
                                            </div>

                                            <div className="incident-info-item">
                                                <span>Last Updated</span>
                                                <strong>{formatDateTime(incident.updated_at)}</strong>
                                            </div>
                                        </div>

                                        <div className="incident-description">
                                            <span>Description</span>
                                            <p>{incident.description || "No description provided."}</p>
                                        </div>
                                    </article>

                                    {hasAvailableActions && (
                                        <article className="incident-detail-card">
                                            <div className="incident-card-heading">
                                                <div className="incident-heading-icon">⚡</div>
                                                <div>
                                                    <h2>Lifecycle Actions</h2>
                                                    <p>Perform authorized state transitions with an audit note.</p>
                                                </div>
                                            </div>

                                            <div style={{ display: "grid", gap: "12px" }}>
                                                <input
                                                    type="text"
                                                    value={actionNote}
                                                    onChange={(e) => setActionNote(e.target.value)}
                                                    placeholder="Optional note for the audit trail..."
                                                    disabled={actionBusy}
                                                    style={{
                                                        width: "100%",
                                                        padding: "10px 12px",
                                                        borderRadius: "8px",
                                                        border: "1px solid #cbd5e1",
                                                    }}
                                                />
                                                <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
                                                    {canStaffAck && (
                                                        <button
                                                            type="button"
                                                            className="student-primary-btn"
                                                            disabled={actionBusy}
                                                            onClick={() => handleLifecycleAction("acknowledge")}
                                                        >
                                                            Acknowledge
                                                        </button>
                                                    )}
                                                    {canStaffStart && (
                                                        <button
                                                            type="button"
                                                            className="student-primary-btn"
                                                            disabled={actionBusy}
                                                            onClick={() => handleLifecycleAction("start")}
                                                        >
                                                            Start Work
                                                        </button>
                                                    )}
                                                    {canStaffResolve && (
                                                        <button
                                                            type="button"
                                                            className="student-primary-btn"
                                                            disabled={actionBusy}
                                                            onClick={() => handleLifecycleAction("resolve")}
                                                        >
                                                            Mark Resolved
                                                        </button>
                                                    )}
                                                    {canVerify && (
                                                        <button
                                                            type="button"
                                                            className="student-primary-btn"
                                                            disabled={actionBusy}
                                                            onClick={() => handleLifecycleAction("verify")}
                                                        >
                                                            ✓ Verify Resolution
                                                        </button>
                                                    )}
                                                    {canReopen && (
                                                        <button
                                                            type="button"
                                                            className="incident-secondary-btn"
                                                            disabled={actionBusy}
                                                            onClick={() => handleLifecycleAction("reopen")}
                                                            style={{ width: "auto" }}
                                                        >
                                                            ↻ Reopen Incident
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                        </article>
                                    )}

                                    {canViewAI && (
                                        <article className="incident-detail-card">
                                            <div className="incident-card-heading">
                                                <div className="incident-heading-icon">✦</div>
                                                <div style={{ flex: 1 }}>
                                                    <h2>AI Intelligence & Human Authorization</h2>
                                                    <p>
                                                        Advisory semantic matching, recurrence analysis, and human review gate.
                                                    </p>
                                                </div>
                                                {isHeadForThisDept && (
                                                    <button
                                                        type="button"
                                                        className="incident-secondary-btn"
                                                        onClick={handleReanalyzeAI}
                                                        disabled={aiBusy}
                                                        style={{ width: "auto", padding: "8px 12px" }}
                                                    >
                                                        {aiBusy ? "Running..." : "↻ Re-run AI"}
                                                    </button>
                                                )}
                                            </div>

                                            {aiRec ? (
                                                <div style={{ display: "grid", gap: "12px" }}>
                                                    <div className="incident-info-grid">
                                                        <div className="incident-info-item">
                                                            <span>Signal Type</span>
                                                            <strong>{formatStatus(aiRec.recommendation_type)}</strong>
                                                        </div>
                                                        <div className="incident-info-item">
                                                            <span>Advisory Action</span>
                                                            <strong>{formatStatus(aiRec.recommended_action)}</strong>
                                                        </div>
                                                        <div className="incident-info-item">
                                                            <span>Confidence</span>
                                                            <strong>{Math.round(aiRec.confidence * 100)}%</strong>
                                                        </div>
                                                        <div className="incident-info-item">
                                                            <span>Human Review Status</span>
                                                            <strong>{aiRec.authorization_status}</strong>
                                                        </div>
                                                    </div>

                                                    <div className="incident-description">
                                                        <span>AI Rationale ({aiRec.model_name})</span>
                                                        <p>{aiRec.reason}</p>
                                                    </div>

                                                    {aiRec.recurrence && (
                                                        <div
                                                            style={{
                                                                padding: "10px 12px",
                                                                borderRadius: "8px",
                                                                background: "#f8fafc",
                                                                border: "1px solid #e2e8f0",
                                                                fontSize: "13px",
                                                            }}
                                                        >
                                                            <strong>
                                                                Semantic Recurrence: {formatStatus(aiRec.recurrence.status)} ({aiRec.recurrence.occurrence_count} occurrence(s))
                                                            </strong>
                                                            <p style={{ margin: "4px 0 0", color: "#475569" }}>
                                                                {aiRec.recurrence.reason}
                                                            </p>
                                                        </div>
                                                    )}

                                                    {aiRec.evidence && (
                                                        <div
                                                            style={{
                                                                padding: "10px 12px",
                                                                borderRadius: "8px",
                                                                background: "#f8fafc",
                                                                border: "1px solid #e2e8f0",
                                                                fontSize: "13px",
                                                            }}
                                                        >
                                                            <strong>
                                                                Evidence Fusion: {formatStatus(aiRec.evidence.status)} ({aiRec.evidence.evidence_count} source(s))
                                                            </strong>
                                                            {aiRec.evidence.signals?.length > 0 && (
                                                                <p style={{ margin: "4px 0 0", color: "#334155" }}>
                                                                    Signals: {aiRec.evidence.signals.join(", ")}
                                                                </p>
                                                            )}
                                                            {aiRec.evidence.supporting_evidence?.length > 0 && (
                                                                <p style={{ margin: "4px 0 0", color: "#334155" }}>
                                                                    {aiRec.evidence.supporting_evidence.join(" · ")}
                                                                </p>
                                                            )}
                                                            {aiRec.evidence.limitations?.length > 0 && (
                                                                <p style={{ margin: "4px 0 0", color: "#64748b", fontSize: "12px" }}>
                                                                    Guardrail: {aiRec.evidence.limitations[0]}
                                                                </p>
                                                            )}
                                                        </div>
                                                    )}

                                                    {aiRec.validation_issues?.length > 0 && (
                                                        <div
                                                            style={{
                                                                padding: "10px 12px",
                                                                borderRadius: "8px",
                                                                background: "#fefce8",
                                                                border: "1px solid #fde68a",
                                                                fontSize: "12px",
                                                                color: "#713f12",
                                                            }}
                                                        >
                                                            <strong>Policy Validator ({aiRec.validation_status}):</strong>{" "}
                                                            {aiRec.validation_issues.slice(0, 3).join(" · ")}
                                                        </div>
                                                    )}

                                                    {aiRec.candidates?.length > 0 && (
                                                        <div>
                                                            <strong style={{ fontSize: "13px" }}>
                                                                Similar Historical Incidents ({aiRec.candidates.length})
                                                            </strong>
                                                            <div style={{ display: "grid", gap: "8px", marginTop: "6px" }}>
                                                                {aiRec.candidates.map((cand) => (
                                                                    <div
                                                                        key={cand.incident_id}
                                                                        style={{
                                                                            padding: "10px 12px",
                                                                            borderRadius: "8px",
                                                                            background: "#f8fafc",
                                                                            border: "1px solid #e2e8f0",
                                                                            fontSize: "13px",
                                                                        }}
                                                                    >
                                                                        <div
                                                                            onClick={() => navigate(`/incident/${cand.incident_id}`)}
                                                                            style={{ cursor: "pointer" }}
                                                                        >
                                                                            <strong>INC-{String(cand.incident_id).padStart(3, "0")}</strong>
                                                                            {" · "}
                                                                            <span>{cand.decision}</span>
                                                                            {" · "}
                                                                            <span>
                                                                                Semantic {(cand.semantic_score * 100).toFixed(0)}% / Context{" "}
                                                                                {(cand.context_score * 100).toFixed(0)}%
                                                                            </span>
                                                                            <p style={{ margin: "4px 0 0", color: "#475569" }}>
                                                                                {cand.reason}
                                                                            </p>
                                                                        </div>
                                                                        {isHeadForThisDept && (
                                                                            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginTop: "8px" }}>
                                                                                {[
                                                                                    ["CONFIRM_DUPLICATE", "Confirm Duplicate"],
                                                                                    ["RELATED_EVENT", "Related Event"],
                                                                                    ["SEPARATE_INCIDENT", "Separate"],
                                                                                    ["FALSE_MATCH", "False Match"],
                                                                                ].map(([outcomeKey, label]) => (
                                                                                    <button
                                                                                        key={outcomeKey}
                                                                                        type="button"
                                                                                        disabled={aiBusy}
                                                                                        onClick={() =>
                                                                                            handleCandidateReview(cand.incident_id, outcomeKey)
                                                                                        }
                                                                                        style={{
                                                                                            padding: "4px 8px",
                                                                                            borderRadius: "6px",
                                                                                            border: "1px solid #cbd5e1",
                                                                                            background: "#ffffff",
                                                                                            cursor: "pointer",
                                                                                            fontSize: "11px",
                                                                                            fontWeight: 500,
                                                                                        }}
                                                                                    >
                                                                                        {label}
                                                                                    </button>
                                                                                ))}
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    )}

                                                    {aiDetail?.candidate_reviews?.length > 0 && (
                                                        <div>
                                                            <strong style={{ fontSize: "13px" }}>
                                                                Candidate Review Feedback ({aiDetail.candidate_reviews.length})
                                                            </strong>
                                                            <div style={{ display: "grid", gap: "6px", marginTop: "6px" }}>
                                                                {aiDetail.candidate_reviews.map((rev) => (
                                                                    <div
                                                                        key={rev.id}
                                                                        style={{
                                                                            padding: "8px 10px",
                                                                            borderRadius: "6px",
                                                                            background: "#f8fafc",
                                                                            border: "1px solid #e2e8f0",
                                                                            fontSize: "12px",
                                                                        }}
                                                                    >
                                                                        <strong>
                                                                            vs INC-{String(rev.candidate_incident_id).padStart(3, "0")} → {rev.outcome}
                                                                        </strong>
                                                                        {" · "}
                                                                        <span>AI: {rev.ai_decision} ({Math.round(rev.ai_score * 100)}%)</span>
                                                                        {rev.note && (
                                                                            <p style={{ margin: "2px 0 0", color: "#475569" }}>
                                                                                {rev.note}
                                                                            </p>
                                                                        )}
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    )}

                                                    {aiDetail?.authorizations?.length > 0 && (
                                                        <div>
                                                            <strong style={{ fontSize: "13px" }}>
                                                                Human Authorization Log ({aiDetail.authorizations.length})
                                                            </strong>
                                                            <div style={{ display: "grid", gap: "6px", marginTop: "6px" }}>
                                                                {aiDetail.authorizations.map((auth) => (
                                                                    <div
                                                                        key={auth.id}
                                                                        style={{
                                                                            padding: "8px 10px",
                                                                            borderRadius: "6px",
                                                                            background: "#f8fafc",
                                                                            border: "1px solid #e2e8f0",
                                                                            fontSize: "12px",
                                                                        }}
                                                                    >
                                                                        <strong>{auth.decision}</strong>
                                                                        {auth.amended_action ? ` (${auth.amended_action})` : ""}
                                                                        {" · "}
                                                                        <span>{formatDateTime(auth.created_at)}</span>
                                                                        {auth.note && (
                                                                            <p style={{ margin: "2px 0 0", color: "#475569" }}>
                                                                                {auth.note}
                                                                            </p>
                                                                        )}
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    )}

                                                    {isHeadForThisDept && (
                                                        <div
                                                            style={{
                                                                padding: "12px",
                                                                borderRadius: "8px",
                                                                background: "#f1f5f9",
                                                                display: "grid",
                                                                gap: "10px",
                                                            }}
                                                        >
                                                            <strong style={{ fontSize: "13px" }}>
                                                                Human Authorization Decision
                                                            </strong>
                                                            <input
                                                                type="text"
                                                                value={aiNote}
                                                                onChange={(e) => setAiNote(e.target.value)}
                                                                placeholder="Authorization rationale / reviewer note..."
                                                                disabled={aiBusy}
                                                                style={{
                                                                    padding: "8px 10px",
                                                                    borderRadius: "6px",
                                                                    border: "1px solid #cbd5e1",
                                                                }}
                                                            />
                                                            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
                                                                <button
                                                                    type="button"
                                                                    className="student-primary-btn"
                                                                    disabled={aiBusy}
                                                                    onClick={() => handleAuthorizeAI("CONFIRMED")}
                                                                >
                                                                    Confirm
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    className="incident-secondary-btn"
                                                                    disabled={aiBusy}
                                                                    onClick={() => handleAuthorizeAI("REJECTED")}
                                                                    style={{ width: "auto" }}
                                                                >
                                                                    Reject
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    className="incident-secondary-btn"
                                                                    disabled={aiBusy}
                                                                    onClick={() => handleAuthorizeAI("DEFERRED")}
                                                                    style={{ width: "auto" }}
                                                                >
                                                                    Defer
                                                                </button>
                                                                <select
                                                                    value={amendedAction}
                                                                    onChange={(e) => setAmendedAction(e.target.value)}
                                                                    disabled={aiBusy}
                                                                    style={{
                                                                        padding: "8px 10px",
                                                                        borderRadius: "6px",
                                                                        border: "1px solid #cbd5e1",
                                                                    }}
                                                                >
                                                                    <option value="ESCALATE_DEPARTMENT_HEAD">
                                                                        Amend: Escalate Dept Head
                                                                    </option>
                                                                    <option value="ESCALATE_SUPER_ADMIN">
                                                                        Amend: Escalate Super Admin
                                                                    </option>
                                                                    <option
                                                                        value="PRIORITY:MEDIUM"
                                                                        disabled={incident.priority_level === "CRITICAL"}
                                                                    >
                                                                        Amend: Set Priority MEDIUM{incident.priority_level === "CRITICAL" ? " (Protected)" : ""}
                                                                    </option>
                                                                    <option
                                                                        value="PRIORITY:HIGH"
                                                                        disabled={incident.priority_level === "CRITICAL"}
                                                                    >
                                                                        Amend: Set Priority HIGH{incident.priority_level === "CRITICAL" ? " (Protected)" : ""}
                                                                    </option>
                                                                    <option value="PRIORITY:CRITICAL">
                                                                        Amend: Set Priority CRITICAL
                                                                    </option>
                                                                    <option value="RESPONSIBILITY:DEPARTMENT_FAILURE">
                                                                        Amend: Responsibility — Department Failure
                                                                    </option>
                                                                    <option value="RESPONSIBILITY:INFRASTRUCTURE_FAILURE">
                                                                        Amend: Responsibility — Infrastructure Failure
                                                                    </option>
                                                                    <option value="RESPONSIBILITY:RESOURCE_CONSTRAINT">
                                                                        Amend: Responsibility — Resource Constraint
                                                                    </option>
                                                                    <option value="RESPONSIBILITY:PROCESS_FAILURE">
                                                                        Amend: Responsibility — Process Failure
                                                                    </option>
                                                                    <option value="RESPONSIBILITY:SHARED_RESPONSIBILITY">
                                                                        Amend: Responsibility — Shared Responsibility
                                                                    </option>
                                                                    <option value="RESPONSIBILITY:EXTERNAL_CAUSE">
                                                                        Amend: Responsibility — External Cause
                                                                    </option>
                                                                    <option value="RESPONSIBILITY:USER_CAUSED">
                                                                        Amend: Responsibility — User Caused
                                                                    </option>
                                                                    <option value="RESPONSIBILITY:NOT_APPLICABLE">
                                                                        Amend: Responsibility — Not Applicable
                                                                    </option>
                                                                </select>
                                                                <button
                                                                    type="button"
                                                                    className="incident-secondary-btn"
                                                                    disabled={aiBusy}
                                                                    onClick={() => handleAuthorizeAI("AMENDED")}
                                                                    style={{ width: "auto" }}
                                                                >
                                                                    Amend
                                                                </button>
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            ) : (
                                                <div className="incident-history-empty">
                                                    <span>✦</span>
                                                    <div>
                                                        <strong>No AI recommendation recorded yet</strong>
                                                        <p>Department Heads and Super Admins can trigger analysis above.</p>
                                                    </div>
                                                </div>
                                            )}
                                        </article>
                                    )}

                                    <article className="incident-detail-card">
                                        <div className="incident-card-heading">
                                            <div className="incident-heading-icon">◷</div>
                                            <div>
                                                <h2>Audit & Lifecycle History</h2>
                                                <p>Every authorized status transition and AI review.</p>
                                            </div>
                                        </div>

                                        {historyItems.length > 0 ? (
                                            <div className="incident-history">
                                                {historyItems.map((item, index) => (
                                                    <div
                                                        className="incident-history-item"
                                                        key={item?.id || index}
                                                    >
                                                        <div className="incident-history-marker">✓</div>
                                                        <div>
                                                            <strong>
                                                                {formatStatus(item.action)} ({item.previous_status} → {item.new_status})
                                                            </strong>
                                                            {item.note && <p>{item.note}</p>}
                                                            {item.created_at && (
                                                                <span>{formatDateTime(item.created_at)}</span>
                                                            )}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        ) : (
                                            <div className="incident-history-empty">
                                                <span>◷</span>
                                                <div>
                                                    <strong>No status transitions recorded yet</strong>
                                                    <p>Actions taken by staff or reviewers will appear here.</p>
                                                </div>
                                            </div>
                                        )}
                                    </article>

                                    <article className="incident-detail-card">
                                        <div className="incident-card-heading">
                                            <div className="incident-heading-icon">📎</div>
                                            <div style={{ flex: 1 }}>
                                                <h2>Evidence & Attachments</h2>
                                                <p>Files uploaded with this incident.</p>
                                            </div>
                                            <label
                                                style={{
                                                    padding: "6px 12px",
                                                    borderRadius: "6px",
                                                    border: "1px solid #cbd5e1",
                                                    cursor: "pointer",
                                                    fontSize: "13px",
                                                    fontWeight: 500,
                                                }}
                                            >
                                                + Upload File
                                                <input
                                                    type="file"
                                                    accept="image/png,image/jpeg,image/webp,image/gif,.pdf"
                                                    onChange={handleEvidenceUpload}
                                                    style={{ display: "none" }}
                                                    disabled={actionBusy}
                                                />
                                            </label>
                                        </div>

                                        {evidenceItems.length > 0 ? (
                                            <div className="incident-evidence-list">
                                                {evidenceItems.map((file) => (
                                                    <div className="incident-evidence-item" key={file.id}>
                                                        <span className="incident-evidence-icon">📄</span>
                                                        <div className="incident-evidence-info">
                                                            <strong>{file.filename}</strong>
                                                            <span>
                                                                {file.content_type} ·{" "}
                                                                {file.file_size < 1024
                                                                    ? `${file.file_size} B`
                                                                    : `${(file.file_size / 1024).toFixed(1)} KB`}
                                                            </span>
                                                        </div>
                                                        <button
                                                            type="button"
                                                            className="incident-evidence-link"
                                                            onClick={() => handleDownloadEvidence(file)}
                                                            style={{ background: "none", border: "none", cursor: "pointer" }}
                                                        >
                                                            Download ↗
                                                        </button>
                                                    </div>
                                                ))}
                                            </div>
                                        ) : (
                                            <div className="incident-evidence-empty">
                                                <span>📎</span>
                                                <div>
                                                    <strong>No evidence files uploaded yet</strong>
                                                    <p>You can attach an image or PDF above.</p>
                                                </div>
                                            </div>
                                        )}
                                    </article>
                                </div>

                                <aside className="incident-detail-side">
                                    <article className="incident-detail-card">
                                        <div className="incident-card-heading">
                                            <div className="incident-heading-icon">◉</div>
                                            <div>
                                                <h2>Responsibility & Escalation</h2>
                                                <p>Decision Engine routing</p>
                                            </div>
                                        </div>

                                        <div className="incident-assignment-item">
                                            <span>Responsible Department</span>
                                            <strong>
                                                {incident.responsible_department_name ||
                                                    (incident.responsible_department_id
                                                        ? `Department #${incident.responsible_department_id}`
                                                        : "Not assigned")}
                                            </strong>
                                        </div>

                                        <div className="incident-assignment-item">
                                            <span>Assigned Staff</span>
                                            <strong>{incident.assigned_resource_name || "Unassigned"}</strong>
                                        </div>

                                        <div className="incident-assignment-item">
                                            <span>Escalation Level</span>
                                            <strong>{incident.escalation_level || "NONE"}</strong>
                                        </div>

                                        {incident.escalation_reason && (
                                            <div className="incident-assignment-item">
                                                <span>Escalation Reason</span>
                                                <strong style={{ fontSize: "13px" }}>
                                                    {incident.escalation_reason}
                                                </strong>
                                            </div>
                                        )}

                                        <div className="incident-assignment-item">
                                            <span>Responsibility Status</span>
                                            <strong>{incident.responsibility_status || "—"}</strong>
                                        </div>

                                        {isHeadForThisDept &&
                                            !["RESOLVED", "VERIFIED", "CLOSED"].includes(status) && (
                                                <div style={{ marginTop: "12px", display: "grid", gap: "8px" }}>
                                                    <label style={{ fontSize: "12px", color: "#475569", fontWeight: 600 }}>
                                                        Assign / Reassign Staff
                                                    </label>
                                                    {workloadError ? (
                                                        <div
                                                            role="alert"
                                                            style={{
                                                                padding: "10px 12px",
                                                                borderRadius: "8px",
                                                                background: "#fee2e2",
                                                                color: "#991b1b",
                                                                fontSize: "12px",
                                                            }}
                                                        >
                                                            Unable to load staff list: {workloadError}
                                                        </div>
                                                    ) : eligibleStaff.length > 0 ? (
                                                        <>
                                                            <select
                                                                aria-label="Assign or reassign staff"
                                                                value={selectedStaffId}
                                                                onChange={(e) => setSelectedStaffId(e.target.value)}
                                                                disabled={actionBusy}
                                                                style={{
                                                                    padding: "8px",
                                                                    borderRadius: "6px",
                                                                    border: "1px solid #cbd5e1",
                                                                }}
                                                            >
                                                                <option value="">Select staff...</option>
                                                                {eligibleStaff.map((s) => (
                                                                    <option key={s.user_id} value={s.user_id}>
                                                                        {s.name} ({s.active_incidents} active)
                                                                    </option>
                                                                ))}
                                                            </select>
                                                            <button
                                                                type="button"
                                                                className="student-primary-btn"
                                                                title={assignBtnState.title}
                                                                disabled={assignBtnState.disabled}
                                                                onClick={handleAssignStaff}
                                                            >
                                                                {assignBtnState.label}
                                                            </button>
                                                        </>
                                                    ) : (
                                                        <div
                                                            style={{
                                                                padding: "10px 12px",
                                                                borderRadius: "8px",
                                                                background: "#fefce8",
                                                                border: "1px solid #fde68a",
                                                                color: "#713f12",
                                                                fontSize: "12px",
                                                            }}
                                                        >
                                                            No active STAFF members are available in{" "}
                                                            <strong>
                                                                {incident.responsible_department_name || "this department"}
                                                            </strong>
                                                            . Ask a Super Admin to create or assign a STAFF account to this department.
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                    </article>

                                    {reports.length > 1 && (
                                        <article className="incident-detail-card">
                                            <div className="incident-card-heading">
                                                <div className="incident-heading-icon">↻</div>
                                                <div>
                                                    <h2>Linked Submissions ({reports.length})</h2>
                                                    <p>Merged recurring reports</p>
                                                </div>
                                            </div>
                                            <div style={{ display: "grid", gap: "8px" }}>
                                                {reports.map((rep) => (
                                                    <div
                                                        key={rep.id}
                                                        style={{
                                                            padding: "8px 10px",
                                                            borderRadius: "6px",
                                                            background: "#f8fafc",
                                                            border: "1px solid #e2e8f0",
                                                            fontSize: "12px",
                                                        }}
                                                    >
                                                        <strong>Report #{rep.id}</strong> · {formatDateTime(rep.reported_at)}
                                                        <p style={{ margin: "4px 0 0", color: "#475569" }}>
                                                            {rep.description}
                                                        </p>
                                                    </div>
                                                ))}
                                            </div>
                                        </article>
                                    )}

                                    <button
                                        type="button"
                                        className="incident-secondary-btn"
                                        onClick={() => navigate(backDashboard)}
                                    >
                                        Back to Dashboard
                                    </button>
                                </aside>
                            </section>
                        </>
                    )}

                    <footer className="student-footer">
                        SMART CAMPUS · Making campus life better together
                    </footer>
                </div>
            </main>
        </div>
    );
}

export default IncidentDetails;
