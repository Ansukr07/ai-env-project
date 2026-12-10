import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Clock3, LockKeyhole } from "lucide-react";
import { api } from "./api.js";

const examIdFromPath = () => window.location.pathname.match(/^\/dashboard\/exams\/([^/]+)$/)?.[1] ?? null;
const secondsLeft = (deadlineAt) => Math.max(0, Math.ceil((new Date(deadlineAt).getTime() - Date.now()) / 1000));
const timeText = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

export default function StudentGradedExams() {
  const [examId, setExamId] = useState(examIdFromPath);
  const [exams, setExams] = useState([]);
  const [exam, setExam] = useState(null);
  const [attempt, setAttempt] = useState(null);
  const [selected, setSelected] = useState(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saveNotice, setSaveNotice] = useState("");

  useEffect(() => {
    const sync = () => setExamId(examIdFromPath());
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    const path = examId ? `/api/graded-exams/${encodeURIComponent(examId)}` : "/api/graded-exams/mine";
    api(path).then((data) => {
      if (!active) return;
      if (examId) { setExam(data.exam); setAttempt(data.attempt); setSelected(null); }
      else { setExams(data.exams ?? []); setExam(null); setAttempt(null); }
    }).catch((reason) => { if (active) setError(reason.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [examId]);
  useEffect(() => {
    if (attempt?.status !== "active") return undefined;
    setRemaining(secondsLeft(attempt.deadlineAt));
    const timer = window.setInterval(() => setRemaining(secondsLeft(attempt.deadlineAt)), 1000);
    return () => window.clearInterval(timer);
  }, [attempt?.status, attempt?.deadlineAt]);
  useEffect(() => {
    if (attempt?.status !== "active" || !examId) return undefined;
    const record = (kind) => { api(`/api/graded-exams/${encodeURIComponent(examId)}/incident`, { method: "POST", body: JSON.stringify({ kind }) }).catch(() => {}); };
    const onVisibility = () => { if (document.visibilityState === "hidden") record("visibility-hidden"); };
    const onBlur = () => record("focus-lost");
    const onFullscreen = () => { if (!document.fullscreenElement) record("fullscreen-exit"); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    document.addEventListener("fullscreenchange", onFullscreen);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("fullscreenchange", onFullscreen);
    };
  }, [attempt?.status, examId]);

  function openExam(id) {
    window.history.pushState({}, "", `/dashboard/exams/${encodeURIComponent(id)}`);
    setExamId(id);
    setAcknowledged(false);
    setSaveNotice("");
  }
  function back() {
    window.history.pushState({}, "", "/dashboard/exams");
    setExamId(null);
    setAcknowledged(false);
    setSaveNotice("");
  }
  async function refresh() {
    setLoading(true); setError("");
    try {
      const data = await api(examId ? `/api/graded-exams/${encodeURIComponent(examId)}` : "/api/graded-exams/mine");
      if (examId) { setExam(data.exam); setAttempt(data.attempt); }
      else setExams(data.exams ?? []);
    } catch (reason) { setError(reason.message); }
    finally { setLoading(false); }
  }
  async function start() {
    setBusy(true); setError("");
    try {
      const data = await api(`/api/graded-exams/${encodeURIComponent(examId)}/start`, { method: "POST", body: "{}" });
      setAttempt(data.attempt); setSelected(null); setSaveNotice("");
      document.documentElement.requestFullscreen?.().catch(() => {});
    } catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }
  async function submit() {
    if (selected === null) return;
    setBusy(true); setError(""); setSaveNotice("");
    try {
      const data = await api(`/api/graded-exams/${encodeURIComponent(examId)}/answer`, {
        method: "POST", body: JSON.stringify({ questionId: attempt.question.questionId, selected }),
      });
      setAttempt(data.attempt); setSelected(null);
      setSaveNotice(data.attempt.status === "submitted" ? "Your exam was submitted and saved. Marks will be released after review." : "Answer saved on the server.");
    } catch (reason) {
      setError(`${reason.message} Your choice is not confirmed as saved. Use Retry status before continuing.`);
    } finally { setBusy(false); }
  }

  return <main id="main-content" className="assignment-session-page">
    <div className="assignment-session-wrap">
      {examId && <button type="button" className="assignment-session-back" onClick={back}><ArrowLeft size={17} /> Exam list</button>}
      {loading && <section className="assignment-session-card"><p>Loading exams…</p></section>}
      {error && <div className="teacher-message is-error" role="alert"><span>{error}</span><button type="button" onClick={refresh}>Retry status</button></div>}
      {!loading && !examId && <section className="assignment-session-card"><p className="assignment-session-by">Graded assessments</p><h1>Your exams</h1><p>These exams are separate from practice assignments. Your teacher will confirm whether any exam carries course marks.</p>{exams.length === 0 && <p>No exams are assigned to your account.</p>}<div className="graded-exam-list">{exams.map((item) => <article key={item.examId}><div><strong>{item.title}</strong><span>{item.campusNetworkRequired ? "Proctored · " : ""}{item.questionCount} questions · {item.totalMarks} marks · Opens {new Date(item.opensAt).toLocaleString()}</span></div><button type="button" onClick={() => openExam(item.examId)}>View exam <ArrowRight size={15} /></button></article>)}</div></section>}
      {!loading && exam && !attempt && <section className="assignment-session-card assignment-session-intro"><p className="assignment-session-by">{exam.campusNetworkRequired ? "Proctored exam" : "Graded exam"} · {exam.questionCount} questions · {exam.totalMarks} marks</p><h1>{exam.title}</h1><p>{exam.instructions}</p><div className="assignment-session-rule"><LockKeyhole size={20} /><span>{exam.campusNetworkRequired && "Connect through the approved network. "}The server controls the {Math.round(exam.durationSeconds / 60)} minute timer. Answers are saved as you advance; you cannot return to earlier questions. Focus and tab changes are recorded for human review, not automatic penalties. External AI is allowed only if your teacher explicitly says so.</span></div><p>Available {new Date(exam.opensAt).toLocaleString()} to {new Date(exam.closesAt).toLocaleString()}.</p><label className="graded-exam-ack"><input type="checkbox" checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} /> I have read the exam rules and understand that the timer continues if I leave this page.</label><button className="dashboard-new" type="button" onClick={start} disabled={!acknowledged || busy || Date.now() < new Date(exam.opensAt).getTime() || Date.now() >= new Date(exam.closesAt).getTime()}>{busy ? "Starting…" : Date.now() < new Date(exam.opensAt).getTime() ? "Opens later" : Date.now() >= new Date(exam.closesAt).getTime() ? "Exam closed" : "Start exam"}<ArrowRight size={17} /></button></section>}
      {!loading && exam && attempt?.status === "active" && <section className="assignment-session-card assignment-session-question" aria-label={`Question ${attempt.index + 1} of ${attempt.total}`}><div className="assignment-session-meta"><span>{exam.title}</span><strong>Question {attempt.index + 1} of {attempt.total}</strong></div><div className="assignment-session-progress" role="progressbar" aria-label="Exam progress" aria-valuenow={attempt.index} aria-valuemin={0} aria-valuemax={attempt.total}><span style={{ width: `${attempt.index / attempt.total * 100}%` }} /></div><div className={`assignment-session-timer${remaining <= 60 ? " is-urgent" : ""}`} role="timer" aria-label={`${remaining} seconds remaining`}><Clock3 size={18} /><strong>{timeText(remaining)}</strong><span>remaining for this exam</span></div><h1>{attempt.question.prompt}</h1><div className="assignment-session-options" role="radiogroup" aria-label="Answer choices">{attempt.question.options.map((option, index) => <label key={index} className={selected === index ? "is-selected" : ""}><input type="radio" name="graded-exam-answer" checked={selected === index} onChange={() => setSelected(index)} disabled={busy} /><span>{String.fromCharCode(65 + index)}</span>{option}</label>)}</div><div className="assignment-session-actions"><p>Only a server confirmation means an answer is saved. If the network drops, reconnect through college Wi-Fi and use Retry status.</p><button className="dashboard-new" type="button" onClick={submit} disabled={selected === null || busy || remaining === 0}>{busy ? "Saving…" : attempt.index === attempt.total - 1 ? "Submit exam" : "Save & next"}<ArrowRight size={17} /></button></div>{saveNotice && <p className="graded-exam-saved" role="status">{saveNotice}</p>}</section>}
      {!loading && exam && attempt && attempt.status !== "active" && <section className="assignment-session-card"><p className="assignment-session-by">Attempt {attempt.status}</p><h1>{exam.title}</h1><p>Your answers are saved. Marks and answer keys remain hidden until your institution reviews and releases them.</p><p>{attempt.answeredCount} of {attempt.total} questions answered.</p><button className="dashboard-new" type="button" onClick={back}>Back to exams <ArrowRight size={17} /></button></section>}
    </div>
  </main>;
}
