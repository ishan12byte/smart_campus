import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { getDashboardRouteForRole, getStoredUser } from "../services/auth";
import {
    createIncident,
    getCategories,
    uploadIncidentEvidence,
} from "../services/incidents";
import "./ReportIncident.css";

const FALLBACK_CATEGORIES = {
    MAINTENANCE: {
        name: "Maintenance",
        subcategories: [
            "ELECTRICAL",
            "PLUMBING",
            "FURNITURE",
            "CLASSROOM_EQUIPMENT",
            "INFRASTRUCTURE_DAMAGE",
        ],
    },
    IT: {
        name: "IT",
        subcategories: [
            "NETWORK",
            "COMPUTER",
            "PROJECTOR",
            "SMART_CLASSROOM",
            "OTHER_IT_ISSUE",
        ],
    },
    SANITATION: {
        name: "Sanitation",
        subcategories: [
            "CLEANING",
            "WASTE",
            "WASHROOM",
            "WATER_SANITATION",
        ],
    },
    SECURITY: {
        name: "Security",
        subcategories: [
            "SUSPICIOUS_ACTIVITY",
            "UNAUTHORIZED_ACCESS",
            "SAFETY_HAZARD",
            "SECURITY_EQUIPMENT",
        ],
    },
    EXAMINATION: {
        name: "Examination",
        subcategories: [
            "HALL_ALLOCATION",
            "TIMETABLE_ISSUE",
            "INVIGILATOR_UNAVAILABLE",
            "SEATING_ISSUE",
            "EXAM_RESOURCE_ISSUE",
        ],
    },
    ACADEMIC_ADMINISTRATION: {
        name: "Academic Administration",
        subcategories: [
            "NO_TEACHER_ASSIGNED",
            "NO_SUBSTITUTE",
            "CLASS_CONFLICT",
            "FACULTY_TIMETABLE_ISSUE",
            "OTHER_ACADEMIC_ISSUE",
        ],
    },
    ADMINISTRATION: {
        name: "Administration",
        subcategories: [
            "ADMINISTRATIVE_SERVICE",
            "FACILITY_RESOURCE",
            "OTHER_ADMINISTRATIVE_ISSUE",
        ],
    },
};

const initialFormData = {
    title: "",
    description: "",
    category: "",
    subcategory: "",
    location: "",
    impact: "3",
    urgency: "3",
    safety: "3",
    deadline: "3",
    recurrence: "1",
    incident_type: "",
    sla_deadline: "",
    session_id: "",
    service_cycle_id: "",
};

const DESCRIPTION_LIMIT = 1000;

function formatLabel(key) {
    return String(key || "")
        .replaceAll("_", " ")
        .toLowerCase()
        .replace(/\b\w/g, (c) => c.toUpperCase());
}

function ReportIncident() {
    const navigate = useNavigate();
    const location = useLocation();
    const fileInputRef = useRef(null);
    const currentUser = getStoredUser();
    const backDashboard = getDashboardRouteForRole(currentUser?.role) || "/student";
    const prefill = location.state?.prefill || null;

    const [categoriesMap, setCategoriesMap] = useState(FALLBACK_CATEGORIES);
    const [formData, setFormData] = useState(() => ({
        ...initialFormData,
        title: prefill?.title || "",
        category: prefill?.category || "",
        subcategory: prefill?.subcategory || "",
        location: prefill?.location || "",
    }));
    const [selectedFile, setSelectedFile] = useState(null);
    const [errors, setErrors] = useState({});
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [createdIncident, setCreatedIncident] = useState(null);
    const [uploadWarning, setUploadWarning] = useState("");

    useEffect(() => {
        let isMounted = true;
        async function loadCategories() {
            try {
                const data = await getCategories();
                if (isMounted && data && typeof data === "object" && Object.keys(data).length > 0) {
                    setCategoriesMap(data);
                }
            } catch {
                // Keep FALLBACK_CATEGORIES if backend is unreachable
            }
        }
        loadCategories();
        return () => {
            isMounted = false;
        };
    }, []);

    const categoryKeys = Object.keys(categoriesMap);
    const subcategoryList = formData.category
        ? categoriesMap[formData.category]?.subcategories || []
        : [];

    const handleChange = (event) => {
        const { name, value } = event.target;

        setFormData((previous) => {
            if (name === "category") {
                return {
                    ...previous,
                    category: value,
                    subcategory: "",
                };
            }
            return {
                ...previous,
                [name]: value,
            };
        });

        setErrors((previous) => ({
            ...previous,
            [name]: "",
            ...(name === "category" ? { subcategory: "" } : {}),
        }));

        setError("");
    };

    const validateForm = () => {
        const newErrors = {};

        if (!formData.category) {
            newErrors.category = "Please select an incident category.";
        }

        if (!formData.subcategory) {
            newErrors.subcategory = "Please select a subcategory.";
        }

        if (!formData.description.trim()) {
            newErrors.description = "Please describe the incident.";
        } else if (formData.description.trim().length < 10) {
            newErrors.description = "Please provide at least 10 characters.";
        }

        if (!formData.location.trim()) {
            newErrors.location = "Please enter the incident location.";
        }

        setErrors(newErrors);
        return Object.keys(newErrors).length === 0;
    };

    const ALLOWED_TYPES = new Set([
        "image/png",
        "image/jpeg",
        "image/jpg",
        "image/webp",
        "image/gif",
        "application/pdf",
    ]);

    const handleFileChange = (event) => {
        const file = event.target.files?.[0];
        if (!file) return;

        if (!ALLOWED_TYPES.has((file.type || "").toLowerCase())) {
            setError("Only PNG, JPEG, WEBP, GIF images and PDF documents are allowed.");
            event.target.value = "";
            setSelectedFile(null);
            return;
        }

        if (file.size > 10 * 1024 * 1024) {
            setError("File exceeds the 10 MB upload limit.");
            event.target.value = "";
            setSelectedFile(null);
            return;
        }

        setError("");
        setSelectedFile(file);
    };

    const removeFile = () => {
        setSelectedFile(null);
        if (fileInputRef.current) {
            fileInputRef.current.value = "";
        }
    };

    const formatFileSize = (bytes) => {
        if (bytes < 1024) return `${bytes} bytes`;
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
        return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    };

    const handleSubmit = async (event) => {
        event.preventDefault();
        setError("");

        if (!validateForm()) {
            return;
        }

        setLoading(true);

        try {
            const categoryLabel =
                categoriesMap[formData.category]?.name || formatLabel(formData.category);
            const generatedTitle = `${categoryLabel} - ${formatLabel(formData.subcategory)}`;

            const incidentPayload = {
                title: formData.title.trim() || generatedTitle,
                description: formData.description.trim(),
                category: formData.category,
                subcategory: formData.subcategory,
                location: formData.location.trim(),
                impact: Number(formData.impact),
                urgency: Number(formData.urgency),
                safety: Number(formData.safety),
                deadline: Number(formData.deadline),
                recurrence: Number(formData.recurrence),
                incident_type: formData.incident_type || null,
                evidence_available: Boolean(selectedFile),
                session_id: formData.session_id.trim() || null,
                service_cycle_id: formData.service_cycle_id.trim() || null,
                sla_deadline: formData.sla_deadline
                    ? new Date(formData.sla_deadline).toISOString()
                    : null,
            };

            const created = await createIncident(incidentPayload);

            let fileWarning = "";
            if (selectedFile && created?.id) {
                try {
                    await uploadIncidentEvidence(created.id, selectedFile);
                } catch (uploadErr) {
                    fileWarning =
                        uploadErr?.message ||
                        "Incident was submitted, but evidence upload failed. You can upload it on the Incident Details page.";
                }
            }

            setUploadWarning(fileWarning);
            setCreatedIncident(created);
            setFormData(initialFormData);
            setSelectedFile(null);
            setErrors({});

            if (fileInputRef.current) {
                fileInputRef.current.value = "";
            }
        } catch (err) {
            setError(
                err?.message || "Failed to submit incident. Please try again."
            );
        } finally {
            setLoading(false);
        }
    };

    const startNewReport = () => {
        setCreatedIncident(null);
        setUploadWarning("");
        setError("");
        setErrors({});
        setFormData(initialFormData);
        setSelectedFile(null);
        if (fileInputRef.current) {
            fileInputRef.current.value = "";
        }
    };

    if (createdIncident) {
        return (
            <div className="report-page">
                <header className="report-topbar">
                    <div className="report-brand">
                        <div className="report-brand-icon">SC</div>
                        <span>SMART CAMPUS</span>
                    </div>

                    <button
                        type="button"
                        className="report-back-button"
                        onClick={() => navigate(backDashboard)}
                    >
                        Back to Dashboard
                    </button>
                </header>

                <main className="report-main report-success-main">
                    <section className="report-success-card">
                        <div className="report-success-icon">✓</div>

                        <p className="report-eyebrow">CAMPUS SUPPORT</p>

                        <h1>Report Submitted!</h1>

                        <p>
                            Incident <strong>INC-{String(createdIncident.id).padStart(3, "0")}</strong> has
                            been processed by the Decision Engine (Priority:{" "}
                            <strong>{createdIncident.priority_level || "MEDIUM"}</strong>,{" "}
                            Status: <strong>{createdIncident.status}</strong>
                            {createdIncident.assigned_resource_name
                                ? `, Assigned to: ${createdIncident.assigned_resource_name}`
                                : ""}
                            ).
                        </p>

                        {uploadWarning && (
                            <p style={{ color: "#b45309", marginTop: "8px", fontSize: "14px" }}>
                                {uploadWarning}
                            </p>
                        )}

                        <div className="report-success-actions">
                            <button
                                type="button"
                                className="report-submit-button"
                                onClick={() => navigate(`/incident/${createdIncident.id}`)}
                            >
                                View Incident Details →
                            </button>

                            <button
                                type="button"
                                className="report-cancel-button"
                                onClick={startNewReport}
                            >
                                Report Another Incident
                            </button>
                        </div>
                    </section>

                    <p className="report-footer-note">
                        SMART CAMPUS · Incident Reporting System
                    </p>
                </main>
            </div>
        );
    }

    return (
        <div className="report-page">
            <header className="report-topbar">
                <div className="report-brand">
                    <div className="report-brand-icon">SC</div>
                    <span>SMART CAMPUS</span>
                </div>

                <button
                    type="button"
                    className="report-back-button"
                    onClick={() => navigate(backDashboard)}
                >
                    ← Back to Dashboard
                </button>
            </header>

            <main className="report-main">
                <section className="report-heading">
                    <div>
                        <p className="report-eyebrow">CAMPUS SUPPORT</p>
                        <h1>Report an Incident</h1>
                        <p className="report-subtitle">
                            Help us keep the campus safe and running smoothly.
                            Share the details below and our operations team
                            will look into it.
                        </p>
                    </div>

                    <div className="report-heading-icon" aria-hidden="true">
                        <span>!</span>
                    </div>
                </section>

                <form
                    className="report-form"
                    onSubmit={handleSubmit}
                    noValidate
                >
                    <div className="report-form-intro">
                        <div>
                            <h2>Incident details</h2>
                            <p>Fields marked with * are required.</p>
                        </div>

                        <span className="report-required-tag">
                            NEW REPORT
                        </span>
                    </div>

                    {error && (
                        <div
                            className="report-alert report-alert-error"
                            role="alert"
                        >
                            <strong>Unable to submit</strong>
                            <p>{error}</p>
                        </div>
                    )}

                    <section className="report-section">
                        <div className="report-section-heading">
                            <span className="report-section-number">01</span>
                            <div>
                                <h3>Issue information</h3>
                                <p>Tell us what happened.</p>
                            </div>
                        </div>

                        <div className="report-field-grid">
                            <div className="report-field report-field-full">
                                <label htmlFor="title">
                                    Incident title (optional)
                                </label>
                                <input
                                    id="title"
                                    type="text"
                                    name="title"
                                    value={formData.title}
                                    onChange={handleChange}
                                    placeholder="Short summary (auto-generated from category if left blank)"
                                />
                            </div>

                            <div className="report-field">
                                <label htmlFor="category">
                                    Incident category *
                                </label>

                                <select
                                    id="category"
                                    name="category"
                                    value={formData.category}
                                    onChange={handleChange}
                                    className={
                                        errors.category ? "field-invalid" : ""
                                    }
                                >
                                    <option value="">Select a category</option>

                                    {categoryKeys.map((key) => (
                                        <option key={key} value={key}>
                                            {categoriesMap[key]?.name || formatLabel(key)}
                                        </option>
                                    ))}
                                </select>

                                {errors.category && (
                                    <span className="report-error-text">
                                        {errors.category}
                                    </span>
                                )}
                            </div>

                            <div className="report-field">
                                <label htmlFor="subcategory">
                                    Subcategory *
                                </label>

                                <select
                                    id="subcategory"
                                    name="subcategory"
                                    value={formData.subcategory}
                                    onChange={handleChange}
                                    disabled={!formData.category}
                                    className={
                                        errors.subcategory ? "field-invalid" : ""
                                    }
                                >
                                    <option value="">
                                        Select a subcategory
                                    </option>

                                    {subcategoryList.map((sub) => (
                                        <option key={sub} value={sub}>
                                            {formatLabel(sub)}
                                        </option>
                                    ))}
                                </select>

                                {errors.subcategory && (
                                    <span className="report-error-text">
                                        {errors.subcategory}
                                    </span>
                                )}
                            </div>

                            <div className="report-field report-field-full">
                                <label htmlFor="description">
                                    Description *
                                </label>

                                <textarea
                                    id="description"
                                    name="description"
                                    value={formData.description}
                                    onChange={handleChange}
                                    placeholder="Describe the issue in detail. Include anything that could help the team understand and resolve it."
                                    rows="5"
                                    maxLength={DESCRIPTION_LIMIT}
                                    className={
                                        errors.description ? "field-invalid" : ""
                                    }
                                />

                                <div className="report-description-footer">
                                    {errors.description ? (
                                        <span className="report-error-text">
                                            {errors.description}
                                        </span>
                                    ) : (
                                        <span className="report-field-hint">
                                            Be as specific as possible.
                                        </span>
                                    )}

                                    <span className="report-character-count">
                                        {formData.description.length}/
                                        {DESCRIPTION_LIMIT}
                                    </span>
                                </div>
                            </div>
                        </div>
                    </section>

                    <section className="report-section">
                        <div className="report-section-heading">
                            <span className="report-section-number">02</span>
                            <div>
                                <h3>Location & Priority Factors</h3>
                                <p>
                                    Used by the Decision Engine for priority scoring and routing.
                                </p>
                            </div>
                        </div>

                        <div className="report-field-grid">
                            <div className="report-field report-field-full">
                                <label htmlFor="location">
                                    Incident location *
                                </label>

                                <input
                                    id="location"
                                    type="text"
                                    name="location"
                                    value={formData.location}
                                    onChange={handleChange}
                                    placeholder="e.g. Block A, Room 204, Library"
                                    className={
                                        errors.location ? "field-invalid" : ""
                                    }
                                />

                                {errors.location && (
                                    <span className="report-error-text">
                                        {errors.location}
                                    </span>
                                )}
                            </div>

                            <div className="report-field">
                                <label htmlFor="impact">Impact (1–5)</label>
                                <select
                                    id="impact"
                                    name="impact"
                                    value={formData.impact}
                                    onChange={handleChange}
                                >
                                    <option value="1">1 — Individual</option>
                                    <option value="2">2 — Small group</option>
                                    <option value="3">3 — Classroom / Lab</option>
                                    <option value="4">4 — Building / Block</option>
                                    <option value="5">5 — Campus-wide</option>
                                </select>
                            </div>

                            <div className="report-field">
                                <label htmlFor="urgency">Urgency (1–5)</label>
                                <select
                                    id="urgency"
                                    name="urgency"
                                    value={formData.urgency}
                                    onChange={handleChange}
                                >
                                    <option value="1">1 — Low</option>
                                    <option value="2">2 — Routine</option>
                                    <option value="3">3 — Moderate</option>
                                    <option value="4">4 — High</option>
                                    <option value="5">5 — Immediate</option>
                                </select>
                            </div>

                            <div className="report-field">
                                <label htmlFor="safety">Safety Risk (1–5)</label>
                                <select
                                    id="safety"
                                    name="safety"
                                    value={formData.safety}
                                    onChange={handleChange}
                                >
                                    <option value="1">1 — No hazard</option>
                                    <option value="2">2 — Minor hazard</option>
                                    <option value="3">3 — Moderate risk</option>
                                    <option value="4">4 — Serious hazard</option>
                                    <option value="5">5 — Critical danger</option>
                                </select>
                            </div>

                            <div className="report-field">
                                <label htmlFor="incident_type">
                                    Emergency Override (optional)
                                </label>
                                <select
                                    id="incident_type"
                                    name="incident_type"
                                    value={formData.incident_type}
                                    onChange={handleChange}
                                >
                                    <option value="">Standard incident</option>
                                    <option value="FIRE">Fire / Smoke</option>
                                    <option value="MEDICAL_EMERGENCY">Medical Emergency</option>
                                    <option value="IMMEDIATE_SECURITY_THREAT">
                                        Violence / Security Threat
                                    </option>
                                    <option value="MAJOR_ELECTRICAL_HAZARD">
                                        Major Electrical Hazard
                                    </option>
                                    <option value="CRITICAL_CYBER_INCIDENT">
                                        Critical Cyber / IT Incident
                                    </option>
                                    <option value="CRITICAL_INFRASTRUCTURE">
                                        Critical Infrastructure / Exam Hall Failure
                                    </option>
                                </select>
                                <span className="report-field-hint">
                                    Any override immediately sets priority to CRITICAL (5.0) and escalates to Super Admin.
                                </span>
                            </div>

                            <div className="report-field">
                                <label htmlFor="sla_deadline">
                                    Target SLA Deadline (optional)
                                </label>
                                <input
                                    id="sla_deadline"
                                    type="datetime-local"
                                    name="sla_deadline"
                                    value={formData.sla_deadline}
                                    onChange={handleChange}
                                />
                            </div>

                            <div className="report-field">
                                <label htmlFor="deadline">
                                    Deadline Pressure (1–5)
                                </label>
                                <select
                                    id="deadline"
                                    name="deadline"
                                    value={formData.deadline}
                                    onChange={handleChange}
                                >
                                    <option value="1">1 — Flexible / No rush</option>
                                    <option value="2">2 — Within a week</option>
                                    <option value="3">3 — Within 48 hours</option>
                                    <option value="4">4 — Today / Urgent</option>
                                    <option value="5">5 — Immediate deadline</option>
                                </select>
                            </div>

                            <div className="report-field">
                                <label htmlFor="recurrence">
                                    Reported Frequency (1–5)
                                </label>
                                <select
                                    id="recurrence"
                                    name="recurrence"
                                    value={formData.recurrence}
                                    onChange={handleChange}
                                >
                                    <option value="1">1 — First occurrence</option>
                                    <option value="2">2 — Occasional</option>
                                    <option value="3">3 — Repeated</option>
                                    <option value="4">4 — Frequent</option>
                                    <option value="5">5 — Persistent</option>
                                </select>
                            </div>
                        </div>
                    </section>

                    <section className="report-section">
                        <div className="report-section-heading">
                            <span className="report-section-number">03</span>
                            <div>
                                <h3>Additional information & Evidence</h3>
                                <p>Optional tracking IDs and photo/PDF attachments.</p>
                            </div>
                        </div>

                        <div className="report-field-grid">
                            <div className="report-field">
                                <label htmlFor="session_id">Session ID</label>

                                <input
                                    id="session_id"
                                    type="text"
                                    name="session_id"
                                    value={formData.session_id}
                                    onChange={handleChange}
                                    placeholder="e.g. EXAM-MORNING-01"
                                />
                            </div>

                            <div className="report-field">
                                <label htmlFor="service_cycle_id">
                                    Service Cycle ID
                                </label>

                                <input
                                    id="service_cycle_id"
                                    type="text"
                                    name="service_cycle_id"
                                    value={formData.service_cycle_id}
                                    onChange={handleChange}
                                    placeholder="e.g. CYCLE-2026-W49"
                                />
                            </div>

                            <div className="report-field report-field-full">
                                <label htmlFor="evidence">
                                    Evidence attachment
                                </label>

                                <input
                                    ref={fileInputRef}
                                    id="evidence"
                                    type="file"
                                    className="report-file-input"
                                    accept="image/png,image/jpeg,image/webp,image/gif,.pdf"
                                    onChange={handleFileChange}
                                />

                                <span className="report-field-hint">
                                    Optional. Images and PDF files (up to 10 MB) will be uploaded and linked to your report.
                                </span>

                                {selectedFile && (
                                    <div className="report-file-preview">
                                        <div className="report-file-info">
                                            <span className="report-file-icon">
                                                {selectedFile.type === "application/pdf"
                                                    ? "PDF"
                                                    : "IMG"}
                                            </span>

                                            <div>
                                                <strong>{selectedFile.name}</strong>
                                                <span>
                                                    {formatFileSize(selectedFile.size)}
                                                </span>
                                            </div>
                                        </div>

                                        <button
                                            type="button"
                                            className="report-file-remove"
                                            onClick={removeFile}
                                        >
                                            Remove
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                    </section>

                    <div className="report-form-footer">
                        <p>
                            Please review your details before submitting your report.
                        </p>

                        <div className="report-form-actions">
                            <button
                                type="button"
                                className="report-cancel-button"
                                onClick={() => navigate(backDashboard)}
                                disabled={loading}
                            >
                                Cancel
                            </button>

                            <button
                                type="submit"
                                className="report-submit-button"
                                disabled={loading}
                            >
                                {loading ? "Submitting..." : "Submit Incident →"}
                            </button>
                        </div>
                    </div>
                </form>

                <p className="report-footer-note">
                    SMART CAMPUS · Incident Reporting System
                </p>
            </main>
        </div>
    );
}

export default ReportIncident;
