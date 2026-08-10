import { apiBlobRequest, apiRequest } from "./api.js";

export async function getCategories() {
    return await apiRequest("/incidents/categories");
}

export async function createIncident(incidentData) {
    return await apiRequest("/incidents", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify(incidentData),
    });
}

export async function uploadIncidentEvidence(incidentId, file) {
    const formData = new FormData();
    formData.append("file", file);
    return await apiRequest(`/incidents/${encodeURIComponent(incidentId)}/evidence`, {
        method: "POST",
        body: formData,
    });
}

export async function getIncidentEvidence(incidentId) {
    return await apiRequest(`/incidents/${encodeURIComponent(incidentId)}/evidence`);
}

export async function downloadIncidentEvidenceBlob(incidentId, evidenceId) {
    return await apiBlobRequest(
        `/incidents/${encodeURIComponent(incidentId)}/evidence/${encodeURIComponent(evidenceId)}`
    );
}

export async function getIncidents() {
    return await apiRequest("/incidents");
}

export async function searchIncidents(query) {
    return await apiRequest(`/incidents/search?q=${encodeURIComponent(query)}`);
}

export async function getIncidentById(incidentId) {
    return await apiRequest(`/incidents/${encodeURIComponent(incidentId)}`);
}

export async function getIncidentHistory(incidentId) {
    return await apiRequest(`/incidents/${encodeURIComponent(incidentId)}/history`);
}

export async function getIncidentReports(incidentId) {
    return await apiRequest(`/incidents/${encodeURIComponent(incidentId)}/reports`);
}

export async function performIncidentAction(incidentId, action, note = "") {
    return await apiRequest(
        `/incidents/${encodeURIComponent(incidentId)}/action/${encodeURIComponent(action)}`,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ note: note || null }),
        }
    );
}

export async function assignIncident(incidentId, staffUserId, note = "") {
    if (incidentId == null || incidentId === "") {
        throw new Error("Invalid incident ID.");
    }
    const numericStaffId = Number(staffUserId);
    if (!Number.isInteger(numericStaffId) || numericStaffId <= 0) {
        throw new Error("Please select an active staff member before assigning.");
    }
    const trimmedNote = typeof note === "string" ? note.trim() : "";
    return await apiRequest(`/incidents/${encodeURIComponent(incidentId)}/assign`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            staff_user_id: numericStaffId,
            note: trimmedNote || null,
        }),
    });
}

export async function getStaffWorkload(departmentId = null) {
    const query = departmentId != null ? `?department_id=${encodeURIComponent(departmentId)}` : "";
    return await apiRequest(`/incidents/staff-workload${query}`);
}

export async function getIncidentAI(incidentId) {
    return await apiRequest(`/incidents/${encodeURIComponent(incidentId)}/ai`);
}

export async function analyzeIncidentAI(incidentId) {
    return await apiRequest(`/incidents/${encodeURIComponent(incidentId)}/ai/analyze`, {
        method: "POST",
    });
}

export async function authorizeIncidentAI(incidentId, payload) {
    return await apiRequest(`/incidents/${encodeURIComponent(incidentId)}/ai/authorize`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
    });
}

export async function reviewIncidentCandidate(incidentId, payload) {
    return await apiRequest(`/incidents/${encodeURIComponent(incidentId)}/ai/candidates/review`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
    });
}

export async function getNotifications() {
    return await apiRequest("/notifications");
}

export async function markNotificationRead(notificationId) {
    return await apiRequest(`/notifications/${encodeURIComponent(notificationId)}/read`, {
        method: "POST",
    });
}

export async function getAnnouncements() {
    return await apiRequest("/announcements");
}

export async function createAnnouncement(payload) {
    return await apiRequest("/announcements", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
    });
}

export async function getAnalyticsSummary(days = 30) {
    return await apiRequest(`/analytics/summary?days=${encodeURIComponent(days)}`);
}

export async function getDepartments() {
    return await apiRequest("/departments");
}

export async function createDepartment(payload) {
    return await apiRequest("/departments", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
    });
}

export async function updateDepartment(departmentId, payload) {
    return await apiRequest(`/departments/${encodeURIComponent(departmentId)}`, {
        method: "PUT",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
    });
}

export async function getUsers() {
    return await apiRequest("/users/");
}

export async function createUser(payload) {
    return await apiRequest("/users/", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
    });
}

export async function updateUser(userId, payload) {
    return await apiRequest(`/users/${encodeURIComponent(userId)}`, {
        method: "PATCH",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
    });
}

export async function getRoles() {
    return await apiRequest("/roles");
}
