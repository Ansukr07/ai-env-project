import Skeleton from "./Skeleton.jsx";
import { useEffect, useState } from "react";
import { ChevronDown, Download, RefreshCw } from "lucide-react";
import { api } from "./api.js";
import { downloadAttemptReport } from "./downloadAttemptReport.js";

function when(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

function AnswerList({ items }) {
  if (!items?.length) return <p className="attempt-report-muted">No answers recorded.</p>;
  return <ol className="attempt-report-answers">{items.map((item, index) => {
    const chosen = item.selected == null ? "No answer" : item.options?.[item.selected] || "No answer";
    const right = item.options?.[item.correct] || "";
    const matched = item.selected === item.correct;
    return <li key={item.questionId || index}><strong>{item.prompt}</strong><p>Student answer: {chosen}</p><p>{item.selected == null ? "Skipped" : matched ? "Matches the key" : `Key: ${right}`}{item.marks ? ` · ${item.marks} marks available` : ""}</p></li>;
  })}</ol>;
}

function Attempt({ attempt, type }) {
  const signals = type === "exam" ? attempt.incidents || [] : attempt.events || [];
  return <details className="attempt-report-attempt">
    <summary><span className="attempt-report-person"><strong>{attempt.name || "Student"}</strong><small>{attempt.email || attempt.userId || "No email available"}</small></span><span className={`attempt-report-status ${attempt.status === "active" ? "is-active" : ""}`}>{attempt.status}</span><span className="attempt-report-score">{attempt.score == null ? "In progress" : `${attempt.score} / ${attempt.total}`}</span><time>{when(attempt.completedAt || attempt.startedAt)}</time><ChevronDown className="attempt-report-chevron" size={17} aria-hidden="true" /></summary>
    <div className="attempt-report-detail">
      <div className="attempt-report-facts"><span>Student ID <strong>{attempt.userId || "—"}</strong></span><span>Started <strong>{when(attempt.startedAt)}</strong></span><span>Completed <strong>{when(attempt.completedAt)}</strong></span></div>
      {type === "assignment" && <p className="attempt-report-muted">Warnings: {attempt.integritySummary?.warningCount ?? 0} · Camera covered: {attempt.integritySummary?.cameraCoveredCount ?? 0} · Capture attempts: {attempt.integritySummary?.captureAttemptCount ?? 0} · Print attempts: {attempt.integritySummary?.printAttemptCount ?? 0}</p>}
      <h5>Recorded signals</h5><p className="attempt-report-muted">Browser signals need human context and are not proof of misconduct.</p>
      {signals.length ? <ul className="attempt-report-events">{signals.map((signal, index) => <li key={`${signal.kind || signal.code}-${index}`}><strong>{signal.kind || signal.code}</strong><span>{when(signal.receivedAt || signal.at)}</span>{signal.decision && <span>{signal.decision}{signal.reviewReason ? ` · ${signal.reviewReason}` : ""}</span>}</li>)}</ul> : <p className="attempt-report-muted">No signals recorded.</p>}
      <h5>Answers</h5><AnswerList items={attempt.items} />
    </div>
  </details>;
}

function Assessment({ item, type, onDownload }) {
  const isExam = type === "exam";
  return <article className="attempt-report-assessment">
    <header className="attempt-report-assessment-head"><div><h4>{item.title}</h4><p>{isExam ? `Closes ${when(item.closesAt)} · ${item.questionCount} questions · ${item.totalMarks} marks` : `${item.status} · ${item.questionCount} questions`}</p></div><div className="attempt-report-assessment-actions"><span className="attempt-report-count">{item.attempts.length} attempt{item.attempts.length === 1 ? "" : "s"}</span>{isExam && item.attempts.length > 0 && <button type="button" className="attempt-report-button" onClick={onDownload}><Download size={15} aria-hidden="true" /> Download CSV</button>}</div></header>
    {isExam && <p className="attempt-report-release">{item.marksReleased ? "Marks released" : "Marks hidden from students"}</p>}
    {item.attempts.length ? <div className="attempt-report-attempts">{item.attempts.map((attempt, index) => <Attempt key={`${attempt.userId || attempt.email}-${attempt.startedAt || index}`} attempt={attempt} type={type} />)}</div> : <p className="attempt-report-empty-row">No attempts yet.</p>}
  </article>;
}

export default function TeacherReports() {
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  async function load() {
    setLoading(true); setError("");
    try { setReport(await api("/api/teacher/reports")); }
    catch (reason) { setError(reason.message); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);
  const assignments = report?.assignments || [];
  const exams = [...(report?.exams || [])].sort((a, b) => Number(Boolean(b.attempts?.length)) - Number(Boolean(a.attempts?.length)));
  const attemptCount = [...assignments, ...exams].reduce((count, item) => count + item.attempts.length, 0);
  return <section className="teacher-panel teacher-reports" aria-labelledby="attempt-reports-title">
    <div className="dashboard-section-heading attempt-report-toolbar"><div><h2 id="attempt-reports-title">Attempt reports</h2><p>Student scores, answers, and recorded review signals for your assessments.</p></div><div className="attempt-report-actions"><button type="button" className="attempt-report-button is-primary" onClick={() => downloadAttemptReport(report)} disabled={!report || !attemptCount}><Download size={16} aria-hidden="true" /> Download all CSV</button><button type="button" className="attempt-report-button" onClick={load} disabled={loading}><RefreshCw size={16} aria-hidden="true" /> Refresh</button></div></div>
    {error && <p className="teacher-message is-error" role="alert">{error}</p>}
    {loading && <Skeleton label="Loading reports" variant="card" rows={3} />}
    {!loading && !attemptCount && <p className="attempt-report-empty">No attempts yet. Student attempts will appear here when they start an assignment or exam.</p>}
    {!loading && !!assignments.length && <section className="attempt-report-block" aria-labelledby="assignment-reports-heading"><h3 id="assignment-reports-heading">Assignments <span>{assignments.length}</span></h3>{assignments.map((item) => <Assessment key={item.postId} item={item} type="assignment" />)}</section>}
    {!loading && !!exams.length && <section className="attempt-report-block" aria-labelledby="exam-reports-heading"><h3 id="exam-reports-heading">Graded exams <span>{exams.length}</span></h3>{exams.map((item) => <Assessment key={item.examId} item={item} type="exam" onDownload={() => downloadAttemptReport(report, item.examId)} />)}</section>}
  </section>;
}
