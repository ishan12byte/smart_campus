import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { apiRequest } from "../services/api";
import {
  getDashboardRouteForRole,
  getPublicDepartments,
  login,
  registerStudent,
} from "../services/auth";
import "./Login.css";

function Login() {
  const navigate = useNavigate();

  const [mode, setMode] = useState("login"); // "login" | "register"

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [departments, setDepartments] = useState([]);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);

  useEffect(() => {
    let isMounted = true;
    async function loadDepartments() {
      try {
        const list = await getPublicDepartments();
        if (isMounted && Array.isArray(list)) {
          setDepartments(list);
          if (list.length > 0) {
            setDepartmentId(String(list[0].id));
          }
        }
      } catch {
        // Public departments list only needed for registration
      }
    }
    loadDepartments();
    return () => {
      isMounted = false;
    };
  }, []);

  const getUserRole = (response) => {
    const user =
      response?.user ||
      response?.data?.user ||
      response?.data ||
      response;

    return (
      user?.role ||
      user?.user_role ||
      user?.userType ||
      response?.role ||
      ""
    );
  };

  const handleLogin = async (event) => {
    event.preventDefault();

    setError("");
    setSuccess("");

    if (!email.trim() || !password) {
      setError("Please enter both email and password.");
      return;
    }

    setLoading(true);

    try {
      const response = await login(email.trim(), password);

      let role = getUserRole(response);
      if (!role) {
        const user =
          response?.user ||
          response?.data?.user ||
          response?.data ||
          response;
        const roleId = user?.role_id ?? response?.role_id;
        if (roleId != null) {
          try {
            const roles = await apiRequest("/roles");
            if (Array.isArray(roles)) {
              const matchedRole = roles.find((r) => r.id === roleId);
              role = matchedRole?.name || "";
            }
          } catch {
            // Leave role empty so the user sees the role identification error.
          }
        }
      }
      const dashboardRoute = getDashboardRouteForRole(role);

      if (!dashboardRoute) {
        setError(
          "Login successful, but your account role could not be identified. Please contact your campus administrator."
        );
        return;
      }

      setSuccess("Login successful! Redirecting...");

      navigate(dashboardRoute, { replace: true });
    } catch (err) {
      setError(
        err?.message || "Unable to log in. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (event) => {
    event.preventDefault();
    setError("");
    setSuccess("");

    if (!name.trim() || !email.trim() || !password || !departmentId) {
      setError("Please complete all registration fields.");
      return;
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }

    setLoading(true);
    try {
      await registerStudent({
        name: name.trim(),
        email: email.trim(),
        password,
        department_id: Number(departmentId),
      });
      setSuccess("Account created! Signing you in...");
      const user = await login(email.trim(), password);
      const target = getDashboardRouteForRole(user?.role) || "/student";
      navigate(target, { replace: true });
    } catch (err) {
      setError(err?.message || "Unable to create account. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const fillDemo = (demoEmail) => {
    setMode("login");
    setEmail(demoEmail);
    setPassword("password123");
    setError("");
    setSuccess("");
  };

  return (
    <main className="login-page">
      <section className="login-campus-panel">
        <div className="campus-photo" aria-hidden="true" />

        <div className="campus-overlay">
          <div className="campus-brand">
            <div className="campus-brand-mark">SC</div>
            <span>SMART CAMPUS</span>
          </div>

          <div className="campus-intro">
            <p className="campus-eyebrow">YOUR CAMPUS, CONNECTED</p>

            <h1>A better campus starts with you.</h1>

            <p className="campus-description">
              One place to report concerns, follow updates, and help
              make our campus a better place for everyone.
            </p>

            <div className="campus-features">
              <div className="campus-feature">
                <span className="feature-mark">✓</span>
                <span>Report campus issues easily</span>
              </div>

              <div className="campus-feature">
                <span className="feature-mark">✓</span>
                <span>Track your reports and updates</span>
              </div>

              <div className="campus-feature">
                <span className="feature-mark">✓</span>
                <span>AI-assisted duplicate & SLA monitoring</span>
              </div>
            </div>
          </div>

          <p className="campus-footer">
            Your voice matters. Let's improve campus life together.
          </p>
        </div>
      </section>

      <section className="login-form-panel">
        <div className="login-form-wrap">
          <div className="mobile-brand">
            <div className="campus-brand-mark">SC</div>
            <span>SMART CAMPUS</span>
          </div>

          <div className="login-heading">
            <p className="login-eyebrow">
              {mode === "login" ? "WELCOME BACK" : "STUDENT REGISTRATION"}
            </p>
            <h2>
              {mode === "login"
                ? "Sign in to your account"
                : "Create a student account"}
            </h2>
            <p>
              {mode === "login"
                ? "Enter your details to access your campus dashboard."
                : "Register with your university email to submit and track incidents."}
            </p>
          </div>

          <div
            style={{
              display: "flex",
              gap: "8px",
              marginBottom: "16px",
            }}
          >
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError("");
                setSuccess("");
              }}
              style={{
                flex: 1,
                padding: "9px 12px",
                borderRadius: "8px",
                border: "1px solid #d5dbe7",
                background: mode === "login" ? "#2563eb" : "#ffffff",
                color: mode === "login" ? "#ffffff" : "#1e293b",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("register");
                setError("");
                setSuccess("");
              }}
              style={{
                flex: 1,
                padding: "9px 12px",
                borderRadius: "8px",
                border: "1px solid #d5dbe7",
                background: mode === "register" ? "#2563eb" : "#ffffff",
                color: mode === "register" ? "#ffffff" : "#1e293b",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Register Student
            </button>
          </div>

          {mode === "login" ? (
            <form className="login-form" onSubmit={handleLogin}>
              {error && (
                <p className="login-message login-error" role="alert">
                  {error}
                </p>
              )}

              {success && (
                <p className="login-message login-success" role="status">
                  {success}
                </p>
              )}

              <div className="login-field">
                <label htmlFor="email">Email address</label>

                <input
                  id="email"
                  name="email"
                  type="email"
                  placeholder="you@campus.edu"
                  autoComplete="username"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                  disabled={loading}
                />
              </div>

              <div className="login-field">
                <div className="password-label-row">
                  <label htmlFor="password">Password</label>
                  <span className="password-hint">Keep it secure</span>
                </div>

                <input
                  id="password"
                  name="password"
                  type="password"
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                  disabled={loading}
                />
              </div>

              <div className="login-options">
                <label className="remember-option">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(event) =>
                      setRememberMe(event.target.checked)
                    }
                    disabled={loading}
                  />

                  <span>Remember me</span>
                </label>

                <button
                  type="button"
                  className="forgot-password"
                  onClick={() =>
                    setSuccess(
                      "Contact your campus Super Admin (admin@campus.edu) to reset your account password."
                    )
                  }
                  style={{
                    background: "none",
                    border: "none",
                    padding: 0,
                    cursor: "pointer",
                  }}
                >
                  Forgot password?
                </button>
              </div>

              <button
                className="login-submit"
                type="submit"
                disabled={loading}
              >
                {loading ? "Signing in..." : "Sign in"}

                {!loading && (
                  <span aria-hidden="true">→</span>
                )}
              </button>

              <div
                style={{
                  marginTop: "14px",
                  padding: "10px 12px",
                  background: "#f8fafc",
                  borderRadius: "8px",
                  border: "1px solid #e2e8f0",
                  fontSize: "12px",
                  color: "#475569",
                }}
              >
                <div style={{ fontWeight: 600, marginBottom: "6px" }}>
                  Demo Quick-Fill (password: password123):
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                  {[
                    ["Student", "student@campus.edu"],
                    ["Maint. Staff", "staff@campus.edu"],
                    ["IT Staff", "it.staff@campus.edu"],
                    ["Exam Staff", "exam.staff@campus.edu"],
                    ["Maint. Head", "head@campus.edu"],
                    ["Exam Head", "exam.head@campus.edu"],
                    ["IT Head", "it.head@campus.edu"],
                    ["Security Head", "security.head@campus.edu"],
                    ["Super Admin", "admin@campus.edu"],
                  ].map(([label, demoEmail]) => (
                    <button
                      key={demoEmail}
                      type="button"
                      onClick={() => fillDemo(demoEmail)}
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
                <div style={{ marginTop: "8px" }}>
                  <select
                    aria-label="More demo accounts"
                    value=""
                    onChange={(e) => {
                      if (e.target.value) fillDemo(e.target.value);
                    }}
                    style={{
                      width: "100%",
                      padding: "5px 8px",
                      borderRadius: "6px",
                      border: "1px solid #cbd5e1",
                      background: "#ffffff",
                      fontSize: "11px",
                    }}
                  >
                    <option value="">All seeded department accounts (select to fill)...</option>
                    <option value="security.staff@campus.edu">Security Staff (security.staff@campus.edu)</option>
                    <option value="sanitation.staff@campus.edu">Sanitation Staff (sanitation.staff@campus.edu)</option>
                    <option value="sanitation.head@campus.edu">Sanitation Head (sanitation.head@campus.edu)</option>
                    <option value="academic.staff@campus.edu">Academic Admin Staff (academic.staff@campus.edu)</option>
                    <option value="academic.head@campus.edu">Academic Admin Head (academic.head@campus.edu)</option>
                    <option value="admin.staff@campus.edu">Administration Staff (admin.staff@campus.edu)</option>
                    <option value="admin.head@campus.edu">Administration Head (admin.head@campus.edu)</option>
                  </select>
                </div>
              </div>
            </form>
          ) : (
            <form className="login-form" onSubmit={handleRegister}>
              {error && (
                <p className="login-message login-error" role="alert">
                  {error}
                </p>
              )}

              {success && (
                <p className="login-message login-success" role="status">
                  {success}
                </p>
              )}

              <div className="login-field">
                <label htmlFor="reg-name">Full name</label>
                <input
                  id="reg-name"
                  type="text"
                  placeholder="Your full name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  disabled={loading}
                />
              </div>

              <div className="login-field">
                <label htmlFor="reg-email">University email</label>
                <input
                  id="reg-email"
                  type="email"
                  placeholder="you@campus.edu"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  disabled={loading}
                />
              </div>

              <div className="login-field">
                <label htmlFor="reg-dept">Department</label>
                <select
                  id="reg-dept"
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value)}
                  required
                  disabled={loading || departments.length === 0}
                  style={{
                    width: "100%",
                    padding: "11px 12px",
                    borderRadius: "8px",
                    border: "1px solid #d5dbe7",
                    background: "#ffffff",
                    fontSize: "14px",
                  }}
                >
                  {departments.length === 0 ? (
                    <option value="">No departments loaded</option>
                  ) : (
                    departments.map((dept) => (
                      <option key={dept.id} value={dept.id}>
                        {dept.name} ({dept.code})
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="login-field">
                <label htmlFor="reg-password">Password (min 6 chars)</label>
                <input
                  id="reg-password"
                  type="password"
                  placeholder="Create a password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  disabled={loading}
                />
              </div>

              <button
                className="login-submit"
                type="submit"
                disabled={loading}
              >
                {loading ? "Creating account..." : "Create Student Account →"}
              </button>
            </form>
          )}

          <p className="login-privacy">
            Secure access for the campus community
          </p>
        </div>
      </section>
    </main>
  );
}

export default Login;
