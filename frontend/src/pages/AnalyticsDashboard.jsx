import { useEffect, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { getDashboardRouteForRole, getStoredUser } from "../services/auth";
import { getAnalyticsSummary } from "../services/incidents";
import "./AnalyticsDashboard.css";

function AnalyticsDashboard() {
    const [period, setPeriod] = useState("30");
    const [summary, setSummary] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const location = useLocation();
    const navigate = useNavigate();
    const currentUser = getStoredUser();

    const dashboardPath =
        location.state?.from || getDashboardRouteForRole(currentUser?.role) || "/admin/overview";

    useEffect(() => {
        let isMounted = true;
        async function loadAnalytics() {
            try {
                setLoading(true);
                setError("");
                const data = await getAnalyticsSummary(Number(period));
                if (isMounted) {
                    setSummary(data);
                }
            } catch (err) {
                if (isMounted) {
                    setError(err?.message || "Unable to load analytics data.");
                }
            } finally {
                if (isMounted) {
                    setLoading(false);
                }
            }
        }
        loadAnalytics();
        return () => {
            isMounted = false;
        };
    }, [period]);

    const stats = [
        {
            label: "Total Incidents",
            value: loading ? "…" : (summary?.total_incidents ?? 0),
            note: `Last ${period} days`,
        },
        {
            label: "Resolved Incidents",
            value: loading ? "…" : (summary?.resolved_incidents ?? 0),
            note: `${summary?.resolution_rate ?? 0}% resolution rate`,
        },
        {
            label: "Pending Incidents",
            value: loading ? "…" : (summary?.pending_incidents ?? 0),
            note: `${summary?.overdue_incidents ?? 0} overdue`,
        },
        {
            label: "Average Resolution Time",
            value: loading
                ? "…"
                : summary?.avg_resolution_hours != null
                    ? `${summary.avg_resolution_hours} hrs`
                    : "—",
            note: "From submission to resolution",
        },
    ];

    const priorityDist = summary?.priority_distribution || {
        CRITICAL: 0,
        HIGH: 0,
        MEDIUM: 0,
        LOW: 0,
    };
    const trends = summary?.trends || [];
    const maxTrend = Math.max(...trends.map((t) => t.total), 1);
    const departmentBreakdown = summary?.department_breakdown || [];
    const aiInsights = summary?.ai_insights || null;

    return (
        <div className="analytics-page">
            <header className="analytics-header">
                <div>
                    <p className="analytics-eyebrow">SMART CAMPUS</p>
                    <h1>Analytics & AI Insights</h1>
                    <p className="analytics-subtitle">
                        Live campus incident metrics, trends, and CampusAIOrchestrator advisories.
                    </p>
                </div>

                <div className="analytics-header-actions">
                    <NavLink to={dashboardPath} className="analytics-back-link">
                        Back to Dashboard
                    </NavLink>

                    <select
                        value={period}
                        onChange={(e) => setPeriod(e.target.value)}
                        aria-label="Select analytics period"
                    >
                        <option value="7">Last 7 days</option>
                        <option value="30">Last 30 days</option>
                        <option value="90">Last 90 days</option>
                        <option value="365">Last 12 months</option>
                    </select>
                </div>
            </header>

            {error && (
                <div
                    style={{
                        marginBottom: "16px",
                        padding: "12px 16px",
                        borderRadius: "8px",
                        background: "#fee2e2",
                        color: "#991b1b",
                    }}
                >
                    {error}
                </div>
            )}

            <section className="analytics-section">
                <div className="analytics-section-heading">
                    <div>
                        <h2>Incident Overview</h2>
                        <p>Role-scoped summary of campus incident activity.</p>
                    </div>
                </div>

                <div className="analytics-stats-grid">
                    {stats.map((stat) => (
                        <div className="analytics-stat-card" key={stat.label}>
                            <p>{stat.label}</p>
                            <h3>{stat.value}</h3>
                            <span>{stat.note}</span>
                        </div>
                    ))}
                </div>
            </section>

            <section className="analytics-charts-grid">
                <div className="analytics-panel">
                    <div className="analytics-panel-heading">
                        <div>
                            <h2>Incident Trends</h2>
                            <p>Daily incident volume over the selected period.</p>
                        </div>
                    </div>

                    {trends.length === 0 ? (
                        <div className="analytics-empty-state">
                            <div className="analytics-empty-icon">▥</div>
                            <h3>No incidents in this period</h3>
                            <p>Incident trend bars will appear once reports are submitted.</p>
                        </div>
                    ) : (
                        <div style={{ display: "grid", gap: "10px", padding: "8px 0" }}>
                            {trends.map((item) => (
                                <div key={item.date} style={{ display: "grid", gap: "4px" }}>
                                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px" }}>
                                        <span>{item.date}</span>
                                        <strong>
                                            {item.total} reported · {item.resolved} resolved
                                        </strong>
                                    </div>
                                    <div
                                        style={{
                                            height: "8px",
                                            background: "#e2e8f0",
                                            borderRadius: "6px",
                                            overflow: "hidden",
                                        }}
                                    >
                                        <div
                                            style={{
                                                width: `${Math.round((item.total / maxTrend) * 100)}%`,
                                                height: "100%",
                                                background: "#2563eb",
                                            }}
                                        />
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                <div className="analytics-panel">
                    <div className="analytics-panel-heading">
                        <div>
                            <h2>Priority Distribution</h2>
                            <p>Breakdown of incidents by Decision Engine priority.</p>
                        </div>
                    </div>

                    <div className="analytics-priority-list">
                        {["Critical", "High", "Medium", "Low"].map((priority) => (
                            <div className="analytics-priority-row" key={priority}>
                                <span className={`priority-dot ${priority.toLowerCase()}`} />
                                <span>{priority}</span>
                                <strong>{priorityDist[priority.toUpperCase()] ?? 0}</strong>
                            </div>
                        ))}
                    </div>

                    <p className="analytics-data-note">
                        Calculated live from persisted Decision Engine priority scores.
                    </p>
                </div>
            </section>

            <section className="analytics-panel analytics-department-panel">
                <div className="analytics-panel-heading">
                    <div>
                        <h2>Department-wise Analysis</h2>
                        <p>Compare incident volume and resolution performance across departments.</p>
                    </div>
                </div>

                <div className="analytics-table-wrapper">
                    <table className="analytics-table">
                        <thead>
                            <tr>
                                <th>Department</th>
                                <th>Total Incidents</th>
                                <th>Resolved</th>
                                <th>Pending</th>
                                <th>Overdue</th>
                                <th>Resolution Rate</th>
                            </tr>
                        </thead>
                        <tbody>
                            {departmentBreakdown.length === 0 ? (
                                <tr>
                                    <td colSpan="6" className="analytics-table-empty">
                                        No department incident records in this period.
                                    </td>
                                </tr>
                            ) : (
                                departmentBreakdown.map((dept) => (
                                    <tr key={dept.department}>
                                        <td><strong>{dept.department}</strong></td>
                                        <td>{dept.total}</td>
                                        <td>{dept.resolved}</td>
                                        <td>{dept.pending}</td>
                                        <td>{dept.overdue}</td>
                                        <td>{dept.resolution_rate}%</td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </section>

            <section className="analytics-ai-section">
                <div className="analytics-ai-heading">
                    <div className="analytics-ai-icon">✦</div>
                    <div>
                        <p className="analytics-eyebrow">INTELLIGENCE CENTRE</p>
                        <h2>AI Insights & Recommendations</h2>
                        <p>
                            Advisory decision-support generated by CampusAIOrchestrator ({aiInsights?.total_ai_evaluations ?? 0} evaluations, {aiInsights?.pending_human_authorizations ?? 0} pending human review).
                        </p>
                    </div>
                </div>

                <div className="analytics-ai-grid">
                    <div className="analytics-ai-card">
                        <span className="analytics-ai-label">PATTERN DETECTION</span>
                        <h3>Incident Patterns</h3>
                        <p>
                            {aiInsights?.pattern_detection?.summary ||
                                "Identifies recurring incident locations and categories."}
                        </p>
                        <span className="analytics-coming-soon">
                            {aiInsights?.pattern_detection?.top_category
                                ? `Top: ${aiInsights.pattern_detection.top_category} (${aiInsights.pattern_detection.top_category_count}) · ${aiInsights.pattern_detection.top_location || "—"}`
                                : "No patterns detected yet"}
                        </span>
                    </div>

                    <div className="analytics-ai-card">
                        <span className="analytics-ai-label">RISK ANALYSIS</span>
                        <h3>Risk Assessment</h3>
                        <p>
                            {aiInsights?.risk_assessment?.summary ||
                                "Highlights high-risk, overdue, and reopened incidents."}
                        </p>
                        <span className="analytics-coming-soon">
                            High-risk active: {aiInsights?.risk_assessment?.active_high_risk_count ?? 0} · Reopened:{" "}
                            {aiInsights?.risk_assessment?.reopened_count ?? 0}
                        </span>
                        {aiInsights?.ai_evaluation && (
                            <p style={{ marginTop: "8px", fontSize: "12px", color: "#334155" }}>
                                Feedback Eval ({aiInsights.ai_evaluation.total_reviews} review(s)):{" "}
                                Precision {Math.round((aiInsights.ai_evaluation.precision ?? 0) * 100)}% · Recall{" "}
                                {Math.round((aiInsights.ai_evaluation.recall ?? 0) * 100)}% · F1{" "}
                                {Math.round((aiInsights.ai_evaluation.f1 ?? 0) * 100)}%
                            </p>
                        )}
                    </div>

                    <div className="analytics-ai-card">
                        <span className="analytics-ai-label">DECISION SUPPORT</span>
                        <h3>Smart Recommendations</h3>
                        {aiInsights?.smart_recommendations?.length > 0 ? (
                            <div style={{ display: "grid", gap: "6px", marginTop: "8px" }}>
                                {aiInsights.smart_recommendations.slice(0, 3).map((rec) => (
                                    <button
                                        key={rec.incident_id}
                                        type="button"
                                        onClick={() => navigate(`/incident/${rec.incident_id}`)}
                                        style={{
                                            textAlign: "left",
                                            padding: "8px",
                                            borderRadius: "6px",
                                            border: "1px solid #cbd5e1",
                                            background: "#ffffff",
                                            cursor: "pointer",
                                            fontSize: "12px",
                                        }}
                                    >
                                        <strong>
                                            INC-{String(rec.incident_id).padStart(3, "0")} · {rec.recommendation_type}
                                        </strong>
                                        <div style={{ color: "#475569" }}>
                                            {rec.authorization_status} · {Math.round(rec.confidence * 100)}% conf.
                                        </div>
                                    </button>
                                ))}
                            </div>
                        ) : (
                            <p>Submit incidents to view AI duplicate & recurrence advisories.</p>
                        )}
                    </div>
                </div>
            </section>

            <footer className="analytics-footer">
                <p>SMART CAMPUS · Analytics & AI Results</p>
                <p>Connected to live backend analytics & AI recommendation records.</p>
            </footer>
        </div>
    );
}

export default AnalyticsDashboard;
