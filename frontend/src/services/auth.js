import { apiRequest } from "./api";

const TOKEN_KEY = "token";
const USER_KEY = "smart_campus_user";

export function getToken() {
    return localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser() {
    try {
        const raw = localStorage.getItem(USER_KEY);
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
}

export function logout() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
}

export function getDashboardRouteForRole(role) {
    const normalizedRole = String(role || "")
        .trim()
        .toLowerCase()
        .replace(/[\s-]+/g, "_");

    const roleRoutes = {
        student: "/student",
        staff: "/staff",
        department: "/department",
        department_head: "/department",
        dept_head: "/department",
        admin: "/admin",
        super_admin: "/super-admin",
    };

    return roleRoutes[normalizedRole] || null;
}

export async function refreshCurrentUser() {
    const token = getToken();
    if (!token) return null;
    try {
        const user = await apiRequest("/auth/me");
        if (user && typeof user === "object") {
            localStorage.setItem(USER_KEY, JSON.stringify(user));
            return user;
        }
    } catch {
        // Keep cached user if refresh fails transiently
    }
    return getStoredUser();
}

export async function login(email, password) {
    const data = await apiRequest("/auth/login", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            email,
            password,
        }),
    });

    if (!data.access_token) {
        throw new Error("Login response did not contain an access token.");
    }

    localStorage.setItem(TOKEN_KEY, data.access_token);

    try {
        let user = await apiRequest("/auth/me");

        if (
            user &&
            !user.role &&
            !user.user_role &&
            !user.userType &&
            user.role_id != null
        ) {
            try {
                const roles = await apiRequest("/roles");
                if (Array.isArray(roles)) {
                    const matchedRole = roles.find((r) => r.id === user.role_id);
                    if (matchedRole?.name) {
                        user = { ...user, role: matchedRole.name };
                    }
                }
            } catch {
                // Keep raw profile if /roles lookup fails
            }
        }

        localStorage.setItem(USER_KEY, JSON.stringify(user));
        return user;
    } catch (error) {
        logout();
        throw error;
    }
}

export async function registerStudent({ name, email, password, department_id }) {
    return await apiRequest("/auth/register", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            name,
            email,
            password,
            department_id: Number(department_id),
        }),
    });
}

export async function getPublicDepartments() {
    return await apiRequest("/auth/departments");
}
