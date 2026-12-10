import { useState } from "react";
import { ArrowRight, BookOpen, Shield, ShieldCheck } from "lucide-react";
import { api } from "./api.js";

const demoAccounts = {
  student: { email: "student.demo@fieldnotes.local", password: "StudentDemo!2026" },
  teacher: { email: "teacher.demo@fieldnotes.local", password: "TeacherDemo!2026" },
  staff: { email: "admin.demo@fieldnotes.local", password: "AdminDemo!2026" },
};

export default function AuthScreen({ initialRole = "student", onSuccess, onHome }) {
  const [mode, setMode] = useState("signin");
  const teacherSignInOnly = import.meta.env.PROD && initialRole === "teacher";
  const [role, setRole] = useState(initialRole);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [setupCode, setSetupCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const body = await api(`/api/auth/${mode === "signup" && role === "staff" ? "staff-signup" : mode}`, { method: "POST", body: mode === "signup" ? { name, email, password, role, ...(role === "staff" ? { setupCode } : {}) } : { email, password } });
      onSuccess(body.user);
    } catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }

  async function signInDemo(demoRole) {
    setRole(demoRole);
    setBusy(true); setError("");
    try {
      const body = await api("/api/auth/signin", { method: "POST", body: demoAccounts[demoRole] });
      onSuccess(body.user);
    } catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }

  const heading = mode === "signup" ? "Create your account." : role === "staff" ? "Admin review." : "Welcome back.";
  const description = mode === "signup"
    ? "Choose your role to open the right learning space."
    : role === "staff"
      ? "Sign in to the admin page to review sources, questions, and campus activity."
      : "Sign in to continue where you left off.";

  const showTeacherRole = mode === "signin" || !import.meta.env.PROD;

  return (
    <main id="main-content" className="auth-wrap">
      <section className="auth-card">
        <div className="auth-emblem">{role === "student" ? <BookOpen size={25} /> : role === "staff" ? <Shield size={25} /> : <ShieldCheck size={25} />}</div>
        <p className="dashboard-context">EcoGyaan</p>
        <h1>{heading}</h1>
        <p className="auth-description">{description}</p>
        <div className="auth-tabs" role="tablist" aria-label="Account action">
          <button role="tab" aria-selected={mode === "signin"} className={mode === "signin" ? "is-active" : ""} onClick={() => { setMode("signin"); setError(""); }}>Sign in</button>
          {!teacherSignInOnly && <button role="tab" aria-selected={mode === "signup"} className={mode === "signup" ? "is-active" : ""} onClick={() => { setMode("signup"); if (import.meta.env.PROD && role === "teacher") setRole("student"); setError(""); }}>Sign up</button>}
        </div>
        {teacherSignInOnly && <p className="auth-hint">Teacher accounts are provided by your institution. Sign in with your assigned account.</p>}
        <form onSubmit={submit}>
          {!teacherSignInOnly && (
            <div className="auth-role-choice" role="group" aria-label="Choose your role">
              <button type="button" className={role === "student" ? "is-active" : ""} onClick={() => setRole("student")}><BookOpen size={18} /> Student</button>
              {showTeacherRole && <button type="button" className={role === "teacher" ? "is-active" : ""} onClick={() => setRole("teacher")}><ShieldCheck size={18} /> Teacher</button>}
              <button type="button" className={role === "staff" ? "is-active" : ""} onClick={() => setRole("staff")}><Shield size={18} /> Admin</button>
            </div>
          )}
          {mode === "signup" && <label>Your name<input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} maxLength={100} required /></label>}
          <label>Email address<input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
          <label>Password<input type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} value={password} onChange={(event) => setPassword(event.target.value)} minLength={mode === "signup" && role === "staff" ? 12 : mode === "signup" ? 10 : undefined} required /></label>
          {mode === "signup" && role === "staff" && <label>Admin setup code<input type="password" autoComplete="off" value={setupCode} onChange={(event) => setSetupCode(event.target.value)} required /></label>}
          {mode === "signup" && <p className="auth-hint">Use at least {role === "staff" ? 12 : 10} characters.{role === "staff" ? " Ask your institution for the setup code." : ""}</p>}
          {mode === "signin" && role === "staff" && <p className="auth-hint">Admin accounts open the review page. Use Demo admin to try it.</p>}
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button className="dashboard-new auth-submit" disabled={busy}>{busy ? "Please wait…" : mode === "signup" ? "Create account" : role === "staff" ? "Open admin page" : "Sign in"}<ArrowRight size={16} /></button>
        </form>
        {import.meta.env.DEV && mode === "signin" && (
          <div className="auth-demo">
            <p>Try a demo account</p>
            <div>
              <button type="button" disabled={busy} onClick={() => signInDemo("student")}><BookOpen size={16} /> Demo student</button>
              <button type="button" disabled={busy} onClick={() => signInDemo("teacher")}><ShieldCheck size={16} /> Demo teacher</button>
              <button type="button" className="auth-demo-admin" disabled={busy} onClick={() => signInDemo("staff")}><Shield size={16} /> Demo admin</button>
            </div>
          </div>
        )}
        <button className="teacher-text-button" onClick={onHome}>Back to home</button>
      </section>
    </main>
  );
}
