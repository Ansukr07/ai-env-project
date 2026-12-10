import { useEffect, useState } from "react";
import { api } from "./api.js";

function when(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

function AnswerList({ items }) {
  if (!items?.length) return null;
  return <ol className="attempt-report-answers">{items.map((item, index) => {
    const chosen = item.selected == null ? "No answer" : item.options?.[item.selected] || "No answer";
    const right = item.options?.[item.correct] || "";
    const matched = item.selected === item.correct;
    return <li key={item.questionId || index}><p>{item.prompt}</p><p>Student answer: {chosen}</p><p>{matched ? "Matches the key." : `Key: ${right}`}</p></li>;
  })}</ol>;
}

export default function TeacherReports() {
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    setError("");
    try { setReport(await api("/api/teacher/reports")); }
    catch (reason) { setError(reason.message); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);

  const assignments = report?.assignments || [];
  const exams = report?.exams || [];
  const attemptedAssignments = assignments.filter((item) => item.attempts.length);
  const attemptedExams = exams.filter((item) => item.attempts.length);

  return <section className="teacher-panel" aria-labelledby="attempt-reports-title">
    <div className="dashboard-section-heading"><div><h2 id="attempt-reports-title">Attempt reports</h2><p>Every assignment and graded exam you published, with each student’s score, answers, and recorded exam signals.</p></div><button type="button" onClick={load}>Refresh</button></div>
    {error && <p className="teacher-message is-error" role="alert">{error}</p>}
    {loading && <p>Loading reports…</p>}
    {!loading && !attemptedAssignments.length && !attemptedExams.length && <p>No attempts yet. Reports appear here after a student starts an assignment or exam.</p>}
    {!!assignments.length && <div className="attempt-report-block"><h3>Assignments</h3>{assignments.map((assignment) => <article key={assignment.postId}><header><strong>{assignment.title}</strong><span>{assignment.status} · {assignment.questionCount} questions · {assignment.attempts.length} attempt{assignment.attempts.length === 1 ? "" : "s"}</span></header>{assignment.attempts.length === 0 && <p>No attempts yet.</p>}{assignment.attempts.map((attempt) => <details key={`${attempt.email}-${attempt.completedAt || attempt.status}`}><summary><span>{attempt.name}</span><span>{attempt.email}</span><span>{attempt.status}</span><span>{attempt.score == null ? "In progress" : `${attempt.score} / ${attempt.total}`}</span><span>{when(attempt.completedAt)}</span></summary><p>Warnings: {attempt.integritySummary?.warningCount ?? 0}. Camera covered: {attempt.integritySummary?.cameraCoveredCount ?? 0}. Screenshot or screen share: {attempt.integritySummary?.captureAttemptCount ?? 0}. Print: {attempt.integritySummary?.printAttemptCount ?? 0}.</p>{!!attempt.events?.length && <ul className="attempt-report-events">{attempt.events.map((event, index) => <li key={`${event.code}-${event.at}-${index}`}>{event.code} · {when(event.at)}</li>)}</ul>}<AnswerList items={attempt.items} /></details>)}</article>)}</div>}
    {!!exams.length && <div className="attempt-report-block"><h3>Graded exams</h3>{exams.map((exam) => <article key={exam.examId}><header><strong>{exam.title}</strong><span>Closes {when(exam.closesAt)} · {exam.questionCount} questions · {exam.totalMarks} marks · {exam.marksReleased ? "Marks released" : "Marks hidden from students"} · {exam.attempts.length} attempt{exam.attempts.length === 1 ? "" : "s"}</span></header>{exam.attempts.length === 0 && <p>No attempts yet.</p>}{exam.attempts.map((attempt) => <details key={`${attempt.email}-${attempt.startedAt}`}><summary><span>{attempt.name}</span><span>{attempt.email}</span><span>{attempt.status}</span><span>{attempt.score == null ? "In progress" : `${attempt.score} / ${attempt.total}`}</span><span>{when(attempt.completedAt || attempt.startedAt)}</span></summary>{attempt.incidents?.length ? <ul className="attempt-report-events">{attempt.incidents.map((incident, index) => <li key={`${incident.kind}-${incident.receivedAt}-${index}`}>{incident.kind} · {when(incident.receivedAt)}{incident.decision ? ` · ${incident.decision}` : ""}</li>)}</ul> : <p>No browser incidents recorded.</p>}<AnswerList items={attempt.items} /></details>)}</article>)}</div>}
  </section>;
}
