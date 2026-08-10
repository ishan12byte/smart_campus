import { useEffect, useState } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";

import Login from "./pages/Login.jsx";
import StudentDashboard from "./pages/StudentDashboard";
import StaffDashboard from "./pages/StaffDashboard";
import AdminDashboard from "./pages/AdminDashboard";
import DepartmentHeadDashboard from "./pages/DepartmentHeadDashboard";
import SuperAdminDashboard from "./pages/SuperAdminDashboard";
import AnalyticsDashboard from "./pages/AnalyticsDashboard";
import ReportIncident from "./pages/ReportIncident";
import MyIncidents from "./pages/MyIncidents";
import IncidentDetails from "./pages/IncidentDetails";
import {
    getDashboardRouteForRole,
    getStoredUser,
    getToken,
    refreshCurrentUser,
} from "./services/auth";

function HomeRedirect() {
    const token = getToken();
    const user = getStoredUser();
    if (token && user?.role) {
        const target = getDashboardRouteForRole(user.role);
        if (target) {
            return <Navigate to={target} replace />;
        }
    }
    return <Navigate to="/login" replace />;
}

function ProtectedRoute({ allowedRoles, children }) {
    const token = getToken();
    const [user, setUser] = useState(() => getStoredUser());

    useEffect(() => {
        if (!token) return;
        let active = true;
        refreshCurrentUser().then((fresh) => {
            if (active && fresh) {
                setUser(fresh);
            }
        });
        return () => {
            active = false;
        };
    }, [token]);

    if (!token || !user) {
        return <Navigate to="/login" replace />;
    }

    if (allowedRoles && allowedRoles.length > 0) {
        const userRole = String(user.role || "").toUpperCase();
        if (!allowedRoles.includes(userRole)) {
            const fallback = getDashboardRouteForRole(userRole) || "/login";
            return <Navigate to={fallback} replace />;
        }
    }

    return children;
}

function App() {
    return (
        <BrowserRouter>
            <Routes>
                <Route path="/" element={<HomeRedirect />} />
                <Route path="/login" element={<Login />} />

                <Route
                    path="/student"
                    element={
                        <ProtectedRoute allowedRoles={["STUDENT", "SUPER_ADMIN"]}>
                            <StudentDashboard />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/staff/*"
                    element={
                        <ProtectedRoute allowedRoles={["STAFF", "SUPER_ADMIN"]}>
                            <StaffDashboard />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/department/*"
                    element={
                        <ProtectedRoute allowedRoles={["DEPARTMENT_HEAD", "SUPER_ADMIN"]}>
                            <DepartmentHeadDashboard />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/admin/*"
                    element={
                        <ProtectedRoute allowedRoles={["SUPER_ADMIN", "DEPARTMENT_HEAD"]}>
                            <AdminDashboard />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/super-admin/*"
                    element={
                        <ProtectedRoute allowedRoles={["SUPER_ADMIN"]}>
                            <SuperAdminDashboard />
                        </ProtectedRoute>
                    }
                />

                <Route
                    path="/report-incident"
                    element={
                        <ProtectedRoute>
                            <ReportIncident />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/my-incidents"
                    element={
                        <ProtectedRoute>
                            <MyIncidents />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/incident/:incidentId"
                    element={
                        <ProtectedRoute>
                            <IncidentDetails />
                        </ProtectedRoute>
                    }
                />

                <Route
                    path="/analytics"
                    element={
                        <ProtectedRoute allowedRoles={["STAFF", "DEPARTMENT_HEAD", "SUPER_ADMIN"]}>
                            <AnalyticsDashboard />
                        </ProtectedRoute>
                    }
                />

                <Route path="*" element={<HomeRedirect />} />
            </Routes>
        </BrowserRouter>
    );
}

export default App;
