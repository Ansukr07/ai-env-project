import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Clock3 } from "lucide-react";
import { api } from "./api.js";
import { clockSkewMs, remainingSeconds } from "./assignmentTime.js";

function formatTime(seconds) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export default function StudentQuestionAssignment({ postId, studentEmail, onClose, onSubmitted }) {
  const [assignment, setAssignment] = useState(null);
  const [attempt, setAttempt] = useState(null);
  const [results, setResults] = useState(null);
  const [summary, setSummary] = useState(null);
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now());
  const expiryPending = useRef(false);
  const gate = useRef(false);
  const skew = useRef(0);
  const queue = useRef([]);
  const ackUntil = useRef(0);
  const shellRef = useRef(null);
  const prompted = useRef(false);
  const sawFullscreen = useRef(false);
  const attemptRef = useRef(null);
  const assignmentRef = useRef(null);
  attemptRef.current = attempt;
  assignmentRef.current = assignment;

  const integrity = assignment?.integrity || { mode: "learning" };
  const secure = integrity.mode === "secure" || integrity.mode === "secure_strict";
  const blockCopy = secure && integrity.blockCopyPaste !== false;

  function rememberClock(data) {
    if (data?.serverNow) skew.current = clockSkewMs(data.serverNow);
  }
  function applyState(data) {
    rememberClock(data);
    if (data.assignment) setAssignment(data.assignment);
    setAttempt(data.attempt ?? null);
    setResults(data.results ?? null);
    setSummary(data.attempt?.integritySummary || data.integritySummary || null);
    setSelected(null);
    setNow(Date.now());
    if (data.results) onSubmitted(postId);
  }
  async function reloadProgress({ quiet = false } = {}) {
    if (!quiet) { setBusy(true); setError(""); }
    gate.current = true;
    try {
      const data = await api(`/api/student/assignments/${encodeURIComponent(postId)}`);
      setAssignment(data.assignment);
      applyState(data);
      return data;
    } catch (reason) {
      if (reason.name !== "AbortError") setError(quiet ? `${reason.message} The timer will resume when the connection returns.` : reason.message);
      return null;
    } finally {
      gate.current = false;
      if (!quiet) setBusy(false);
    }
  }
  function enqueue(code, meta) {
    const current = attemptRef.current;
    if (!current || !secure) return;
    queue.current.push({ code, clientAt: new Date().toISOString(), questionId: current.question?.questionId, ...(meta ? { meta } : {}) });
    if (queue.current.length >= 10) void flushIntegrity();
  }
  async function flushIntegrity() {
    const events = queue.current.splice(0, queue.current.length);
    if (!events.length || !secure) return null;
    try {
      const data = await api(`/api/student/assignments/${encodeURIComponent(postId)}/integrity`, { method: "POST", body: { events } });
      if (data.integritySummary) setSummary(data.integritySummary);
      if (data.results || data.action === "finalize") applyState(data);
      return data;
    } catch (reason) {
      if (reason.status !== 409) queue.current.unshift(...events.slice(0, 20));
      return null;
    }
  }

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true); setError(""); setAssignment(null); setAttempt(null); setResults(null); setSummary(null);
    prompted.current = false;
    api(`/api/student/assignments/${encodeURIComponent(postId)}`, { signal: controller.signal }).then((data) => {
      if (!active) return;
      setAssignment(data.assignment);
      applyState(data);
    }).catch((reason) => { if (active && reason.name !== "AbortError") setError(reason.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [postId]);

  useEffect(() => {
    if (!attempt || results) return undefined;
    const interval = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(interval);
  }, [attempt?.deadlineAt, results]);

  useEffect(() => {
    if (!secure || !attempt || results) return undefined;
    const interval = window.setInterval(() => { void flushIntegrity(); }, 2000);
    return () => window.clearInterval(interval);
  }, [secure, attempt?.question?.questionId, results, postId]);

  useEffect(() => {
    if (!secure || !attempt || results || !integrity.requireFullscreen || prompted.current) return undefined;
    prompted.current = true;
    const node = shellRef.current;
    if (!node?.requestFullscreen) { enqueue("fullscreen_denied", { reason: "unsupported" }); return undefined; }
    node.requestFullscreen().then(() => { sawFullscreen.current = true; }).catch(() => enqueue("fullscreen_denied", { reason: "denied" }));
    return undefined;
  }, [secure, attempt?.question?.questionId, results, integrity.requireFullscreen]);

  useEffect(() => {
    if (!attempt || results) return undefined;
    let hiddenAt = 0;
    const restore = async () => {
      const hiddenMs = hiddenAt ? Date.now() - hiddenAt : 0;
      hiddenAt = 0;
      if (secure && hiddenMs >= 1500 && Date.now() >= ackUntil.current) enqueue("focus_lost", { hiddenMs });
      if (secure && hiddenMs > 0) enqueue("focus_restored", { hiddenMs });
      // Spec 03 visibility order: flush pending integrity events, then refetch assignment state, then show the returned warnings or results.
      await flushIntegrity();
      const data = await reloadProgress({ quiet: true });
      if (data?.results) setError("");
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") hiddenAt = Date.now();
      else void restore();
    };
    const onPageShow = (event) => { if (event.persisted) void restore(); };
    const onFullscreen = () => {
      if (!secure) return;
      if (document.fullscreenElement) sawFullscreen.current = true;
      else if (sawFullscreen.current) enqueue("fullscreen_exit");
    };
    const onPrint = () => { if (secure) enqueue("print_attempt"); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", onPageShow);
    document.addEventListener("fullscreenchange", onFullscreen);
    window.addEventListener("beforeprint", onPrint);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", onPageShow);
      document.removeEventListener("fullscreenchange", onFullscreen);
      window.removeEventListener("beforeprint", onPrint);
    };
  }, [attempt?.question?.questionId, results, secure, postId]);

  const remaining = attempt ? remainingSeconds(attempt.deadlineAt, skew.current, now) : 0;
  useEffect(() => {
    if (!attempt || results || remaining > 0 || busy || gate.current || expiryPending.current) return;
    expiryPending.current = true;
    api(`/api/student/assignments/${encodeURIComponent(postId)}`)
      .then(applyState)
      .catch((reason) => setError(`${reason.message} The timer will resume when the connection returns.`))
      .finally(() => { expiryPending.current = false; });
  }, [remaining, attempt?.question?.questionId, results, busy, postId]);

  async function start() {
    setBusy(true); setError("");
    try { applyState(await api(`/api/student/assignments/${encodeURIComponent(postId)}/start`, { method: "POST" })); }
    catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }
  async function answer(choice) {
    if (gate.current || !attemptRef.current) return;
    setBusy(true); setError("");
    try {
      applyState(await api(`/api/student/assignments/${encodeURIComponent(postId)}/answer`, { method: "POST", body: { questionId: attempt.question.questionId, selected: choice } }));
    } catch (reason) {
      setError(reason.message);
      if (reason.status === 409 || reason.message?.includes("no longer current")) {
        try { applyState(await api(`/api/student/assignments/${encodeURIComponent(postId)}`)); } catch { /* Keep the actionable error. */ }
      }
    } finally { setBusy(false); }
  }
  function blockEvent(event, code) {
    if (!blockCopy) return;
    event.preventDefault();
    enqueue(code);
  }
  function acknowledge() {
    ackUntil.current = Date.now() + 30000;
    enqueue("accessibility_ack", { reason: "still-here" });
    void flushIntegrity();
  }

  const warningCount = summary?.warningCount || 0;
  const warningMax = integrity.maxFocusLossWarnings || 3;
  const limits = assignment?.timeLimitsSeconds || [];

  return <main id="main-content" className={`assignment-session-page${secure ? " is-secure" : ""}`} ref={shellRef}>
    <div className="assignment-session-wrap">
      <button type="button" className="assignment-session-back" onClick={onClose}><ArrowLeft size={17} /> Back to assignments</button>
      {loading && <div className="assignment-session-card"><p>Opening assignment…</p></div>}
      {error && <div className="teacher-message is-error" role="alert"><span>{error}</span><button type="button" onClick={() => reloadProgress()} disabled={busy}>Retry</button></div>}
      {assignment && !attempt && !results && <section className="assignment-session-card assignment-session-intro"><p className="assignment-session-by">{assignment.teacher} · {assignment.questionCount} questions</p><h1>{assignment.title}</h1><p>{assignment.body}</p><div className="assignment-session-rule"><Clock3 size={20} /><span>{limits.length ? `${Math.min(...limits)}${Math.min(...limits) === Math.max(...limits) ? "" : `–${Math.max(...limits)}`} seconds per question. ` : ""}The timer starts when each question opens and continues if you leave this page. Unanswered questions count as skipped when time runs out.</span></div>{secure && <p className="assignment-integrity-note">Secure mode records focus, fullscreen, and copy attempts for your teacher. Fullscreen is requested when required; declining it is recorded and you can continue. This is a signal for review, not an automatic misconduct finding.</p>}<button className="dashboard-new" onClick={start} disabled={busy}>{busy ? "Starting…" : "Start new assignment"}<ArrowRight size={17} /></button></section>}
      {assignment && attempt && <section className={`assignment-session-card assignment-session-question${secure ? " is-secure" : ""}`} aria-label={`Question ${attempt.index + 1} of ${attempt.total}`} onCopy={(event) => blockEvent(event, "copy_attempt")} onCut={(event) => blockEvent(event, "copy_attempt")} onPaste={(event) => blockEvent(event, "paste_attempt")} onContextMenu={(event) => blockEvent(event, "context_menu")}>
        {secure && integrity.watermark !== false && <div className="assignment-session-watermark" aria-hidden="true">{studentEmail || "Signed-in student"}</div>}
        {secure && <div className="assignment-integrity-banner" role="status"><span>Integrity notices: {warningCount} of {warningMax}. These are signals for your teacher, not a misconduct verdict.</span><button type="button" onClick={acknowledge}>I am still here</button></div>}
        <div className="assignment-session-meta"><span>{assignment.title}</span><strong>Question {attempt.index + 1} of {attempt.total}</strong></div>
        <div className="assignment-session-progress" role="progressbar" aria-label="Assignment progress" aria-valuenow={attempt.index} aria-valuemin={0} aria-valuemax={attempt.total}><span style={{ width: `${attempt.index / attempt.total * 100}%` }} /></div>
        <div className={`assignment-session-timer${remaining <= 10 ? " is-urgent" : ""}`} role="timer" aria-label={`${remaining} seconds remaining`}><Clock3 size={18} /><strong>{formatTime(remaining)}</strong><span>remaining for this question</span></div>
        <h1>{attempt.question.prompt}</h1>
        <div className="assignment-session-options" role="radiogroup" aria-label="Answer choices">{attempt.question.options.map((option, index) => <label key={index} className={selected === index ? "is-selected" : ""}><input type="radio" name="assignment-answer" checked={selected === index} onChange={() => setSelected(index)} disabled={busy || gate.current} /><span>{String.fromCharCode(65 + index)}</span>{option}</label>)}</div>
        <div className="assignment-session-actions"><p>Answers are saved as you move on. You cannot return to an earlier question.</p><button className="dashboard-new" type="button" onClick={() => answer(selected)} disabled={selected === null || busy || gate.current || remaining === 0}>{busy ? "Saving…" : attempt.index === attempt.total - 1 ? "Submit assignment" : "Save & next"}<ArrowRight size={17} /></button></div>
      </section>}
      {assignment && results && <section className="assignment-session-card assignment-session-results"><p className="assignment-session-by">Assignment submitted</p><h1>{assignment.title}</h1><strong className="assignment-session-score">{results.score} / {results.total} correct</strong><p>{results.revealed === false ? "Your score is saved. Answer keys stay hidden until the reveal time your teacher set." : "Your answers and explanations are saved to your account."}</p><div className="assignment-session-review">{results.items.map((item, index) => <article key={item.questionId}><span>Question {index + 1} · {item.correct == null ? "Submitted" : item.selected === null ? "Time expired or skipped" : item.selected === item.correct ? "Correct" : "Needs review"}</span><h2>{item.prompt}</h2><p>Your answer: {item.selected === null ? "No answer" : item.options[item.selected]}</p>{item.correct == null ? <p>The answer key is hidden until your teacher’s reveal time.</p> : <><p>Correct answer: {item.options[item.correct]}</p><small>{item.explanation}</small></>}</article>)}</div><button className="dashboard-new" onClick={onClose}>Back to assignments <ArrowRight size={17} /></button></section>}
    </div>
  </main>;
}
