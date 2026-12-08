import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Clock3 } from "lucide-react";

async function request(path, options) {
  const response = await fetch(path, { ...options, headers: { "Content-Type": "application/json" } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "The assignment could not be loaded.");
  return data;
}

function formatTime(seconds) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export default function StudentQuestionAssignment({ postId, onClose, onSubmitted }) {
  const [assignment, setAssignment] = useState(null);
  const [attempt, setAttempt] = useState(null);
  const [results, setResults] = useState(null);
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now());
  const expiryPending = useRef(false);

  function applyState(data) {
    setAttempt(data.attempt ?? null);
    setResults(data.results ?? null);
    setSelected(null);
    setNow(Date.now());
    if (data.results) onSubmitted(postId);
  }
  useEffect(() => {
    let active = true;
    setLoading(true); setError(""); setAssignment(null); setAttempt(null); setResults(null);
    request(`/api/student/assignments/${encodeURIComponent(postId)}`).then((data) => {
      if (active) { setAssignment(data.assignment); applyState(data); }
    }).catch((reason) => { if (active) setError(reason.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [postId]);
  useEffect(() => {
    if (!attempt || results) return undefined;
    const interval = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(interval);
  }, [attempt?.deadlineAt, results]);

  const remaining = attempt ? Math.max(0, Math.ceil((new Date(attempt.deadlineAt).getTime() - now) / 1000)) : 0;
  useEffect(() => {
    if (!attempt || results || remaining > 0 || busy || expiryPending.current) return;
    expiryPending.current = true;
    request(`/api/student/assignments/${encodeURIComponent(postId)}`)
      .then(applyState)
      .catch((reason) => setError(`${reason.message} The timer will resume when the connection returns.`))
      .finally(() => { expiryPending.current = false; });
  }, [remaining, attempt?.question.questionId, results, busy, postId]);

  async function start() {
    setBusy(true); setError("");
    try { applyState(await request(`/api/student/assignments/${encodeURIComponent(postId)}/start`, { method: "POST" })); }
    catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }
  async function reloadProgress() {
    setBusy(true); setError("");
    try {
      const data = await request(`/api/student/assignments/${encodeURIComponent(postId)}`);
      setAssignment(data.assignment); applyState(data);
    } catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }
  async function answer(choice) {
    setBusy(true); setError("");
    try {
      applyState(await request(`/api/student/assignments/${encodeURIComponent(postId)}/answer`, { method: "POST", body: JSON.stringify({ questionId: attempt.question.questionId, selected: choice }) }));
    } catch (reason) {
      setError(reason.message);
      if (reason.message.includes("no longer current")) {
        try { applyState(await request(`/api/student/assignments/${encodeURIComponent(postId)}`)); } catch { /* Keep the actionable error. */ }
      }
    } finally { setBusy(false); }
  }

  return <main id="main-content" className="assignment-session-page">
    <div className="assignment-session-wrap">
      <button type="button" className="assignment-session-back" onClick={onClose}><ArrowLeft size={17} /> Back to assignments</button>
      {loading && <div className="assignment-session-card"><p>Opening assignment…</p></div>}
      {error && <div className="teacher-message is-error" role="alert"><span>{error}</span><button type="button" onClick={reloadProgress} disabled={busy}>Retry</button></div>}
      {assignment && !attempt && !results && <section className="assignment-session-card assignment-session-intro"><p className="assignment-session-by">{assignment.teacher} · {assignment.questionCount} questions</p><h1>{assignment.title}</h1><p>{assignment.body}</p><div className="assignment-session-rule"><Clock3 size={20} /><span>{assignment.timeLimitsSeconds?.length ? `${Math.min(...assignment.timeLimitsSeconds)}${Math.min(...assignment.timeLimitsSeconds) === Math.max(...assignment.timeLimitsSeconds) ? "" : `–${Math.max(...assignment.timeLimitsSeconds)}`} seconds per question. ` : ""}The timer starts when each question opens and continues if you leave this page. Unanswered questions count as skipped when time runs out.</span></div><button className="dashboard-new" onClick={start} disabled={busy}>{busy ? "Starting…" : "Start new assignment"}<ArrowRight size={17} /></button></section>}
      {assignment && attempt && <section className="assignment-session-card assignment-session-question" aria-label={`Question ${attempt.index + 1} of ${attempt.total}`}>
        <div className="assignment-session-meta"><span>{assignment.title}</span><strong>Question {attempt.index + 1} of {attempt.total}</strong></div>
        <div className="assignment-session-progress" role="progressbar" aria-label="Assignment progress" aria-valuenow={attempt.index} aria-valuemin={0} aria-valuemax={attempt.total}><span style={{ width: `${attempt.index / attempt.total * 100}%` }} /></div>
        <div className={`assignment-session-timer${remaining <= 10 ? " is-urgent" : ""}`} role="timer" aria-label={`${remaining} seconds remaining`}><Clock3 size={18} /><strong>{formatTime(remaining)}</strong><span>remaining for this question</span></div>
        <h1>{attempt.question.prompt}</h1>
        <div className="assignment-session-options" role="radiogroup" aria-label="Answer choices">{attempt.question.options.map((option, index) => <label key={index} className={selected === index ? "is-selected" : ""}><input type="radio" name="assignment-answer" checked={selected === index} onChange={() => setSelected(index)} disabled={busy} /><span>{String.fromCharCode(65 + index)}</span>{option}</label>)}</div>
        <div className="assignment-session-actions"><p>Answers are saved as you move on. You cannot return to an earlier question.</p><button className="dashboard-new" type="button" onClick={() => answer(selected)} disabled={selected === null || busy || remaining === 0}>{busy ? "Saving…" : attempt.index === attempt.total - 1 ? "Submit assignment" : "Save & next"}<ArrowRight size={17} /></button></div>
      </section>}
      {assignment && results && <section className="assignment-session-card assignment-session-results"><p className="assignment-session-by">Assignment submitted</p><h1>{assignment.title}</h1><strong className="assignment-session-score">{results.score} / {results.total} correct</strong><p>Your answers and explanations are saved to your account.</p><div className="assignment-session-review">{results.items.map((item, index) => <article key={item.questionId}><span>Question {index + 1} · {item.selected === null ? "Time expired or skipped" : item.selected === item.correct ? "Correct" : "Needs review"}</span><h2>{item.prompt}</h2><p>Your answer: {item.selected === null ? "No answer" : item.options[item.selected]}</p><p>Correct answer: {item.options[item.correct]}</p><small>{item.explanation}</small></article>)}</div><button className="dashboard-new" onClick={onClose}>Back to assignments <ArrowRight size={17} /></button></section>}
    </div>
  </main>;
}
