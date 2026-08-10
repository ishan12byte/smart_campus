export const API_BASE_URL = import.meta.env?.VITE_API_BASE_URL || "http://localhost:8000";

export async function apiRequest(endpoint, options = {}) {
    const token = localStorage.getItem("token");

    const headers = {
        ...options.headers,
    };

    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
        ...options,
        headers,
    });

    if (response.ok) {
        const contentType = response.headers.get("content-type") || "";
        if (contentType.includes("application/json")) {
            return await response.json();
        }
        return await response.text();
    }

    if (
        response.status === 401 &&
        !endpoint.startsWith("/auth/login") &&
        !endpoint.startsWith("/auth/register")
    ) {
        localStorage.removeItem("token");
        localStorage.removeItem("smart_campus_user");
        if (typeof window !== "undefined" && window.location.pathname !== "/login") {
            window.location.assign("/login");
        }
    }

    let errorMessage = `Request failed with status ${response.status}`;
    try {
        const rawText = await response.text();
        if (rawText) {
            try {
                const errorData = JSON.parse(rawText);
                if (Array.isArray(errorData.detail)) {
                    errorMessage = errorData.detail
                        .map((item) => item?.msg || JSON.stringify(item))
                        .join("; ");
                } else {
                    errorMessage = errorData.detail || errorData.message || errorMessage;
                }
            } catch {
                const trimmed = rawText.trim();
                if (trimmed && !trimmed.startsWith("<")) {
                    errorMessage = trimmed;
                }
            }
        }
    } catch {
        // Keep status-based fallback message if body cannot be read
    }

    throw new Error(errorMessage);
}

export async function apiBlobRequest(endpoint) {
    const token = localStorage.getItem("token");
    const headers = {};
    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${API_BASE_URL}${endpoint}`, { headers });
    if (!response.ok) {
        throw new Error(`Unable to fetch file (status ${response.status})`);
    }
    return await response.blob();
}
