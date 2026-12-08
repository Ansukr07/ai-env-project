import { useState } from "react";
import { ArrowRight, BookOpen, ShieldCheck } from "lucide-react";

export default function AuthScreen({ initialRole = "student", onSuccess, onHome }) {
  const [mode, setMode] = useState("signin");
  const [role, setRole] = useState(initialRole);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const response = await fetch(`/api/auth/${mode}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(mode === "signup" ? { name, email, password, role } : { email, password }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Could not complete sign in.");
      onSuccess(body.user);
    } catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }

  return <main id="main-content" className="auth-wrap"><section className="auth-card"><div className="auth-emblem">{role === "teacher" ? <ShieldCheck size={25} /> : <BookOpen size={25} />}</div><p className="dashboard-context">EcoGyaan</p><h1>{mode === "signup" ? "Create your account." : "Welcome back."}</h1><p className="auth-description">{mode === "signup" ? "Choose your role to open the right learning space." : "Sign in to continue where you left off."}</p><div className="auth-tabs" role="tablist" aria-label="Account action"><button role="tab" aria-selected={mode === "signin"} className={mode === "signin" ? "is-active" : ""} onClick={() => { setMode("signin"); setError(""); }}>Sign in</button><button role="tab" aria-selected={mode === "signup"} className={mode === "signup" ? "is-active" : ""} onClick={() => { setMode("signup"); setError(""); }}>Sign up</button></div><form onSubmit={submit}>{mode === "signup" && <><div className="auth-role-choice" role="group" aria-label="Choose your role"><button type="button" className={role === "student" ? "is-active" : ""} onClick={() => setRole("student")}><BookOpen size={18} /> Student</button><button type="button" className={role === "teacher" ? "is-active" : ""} onClick={() => setRole("teacher")}><ShieldCheck size={18} /> Teacher</button></div><label>Your name<input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} maxLength={100} required /></label></>}<label>Email address<input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label><label>Password<input type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} value={password} onChange={(event) => setPassword(event.target.value)} minLength={mode === "signup" ? 10 : undefined} required /></label>{mode === "signup" && <p className="auth-hint">Use at least 10 characters.</p>}{error && <p className="auth-error" role="alert">{error}</p>}<button className="dashboard-new auth-submit" disabled={busy}>{busy ? "Please wait…" : mode === "signup" ? "Create account" : "Sign in"}<ArrowRight size={16} /></button></form><button className="teacher-text-button" onClick={onHome}>Back to home</button></section></main>;
}
