import Skeleton from "./Skeleton.jsx";
import { useEffect, useState } from "react";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { api } from "./api.js";

export default function TeacherGradedExams() {
  const [exams, setExams] = useState([]);
  const [examId, setExamId] = useState(null);
  const [review, setReview] = useState(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function loadList() {
    setLoading(true); setError("");
    try { const data = await api("/api/graded-exams/teacher"); setExams(data.exams ?? []); }
    catch (cause) { setError(cause.message); }
    finally { setLoading(false); }
  }
  async function loadReview(id) {
    setLoading(true); setError("");
    try { const data = await api(`/api/graded-exams/teacher/${encodeURIComponent(id)}/attempts`); setReview(data); }
    catch (cause) { setError(cause.message); }
    finally { setLoading(false); }
  }
  useEffect(() => { void loadList(); }, []);
  useEffect(() => { if (examId) void loadReview(examId); }, [examId]);

  async function decide(attempt, incident, decision) {
    setBusy(true); setError(""); setNotice("");
    try {
      await api(`/api/graded-exams/teacher/${encodeURIComponent(examId)}/attempts/${encodeURIComponent(attempt.userId)}/incidents/${encodeURIComponent(incident.incidentId)}/review`, {
        method: "POST", body: JSON.stringify({ decision, reason }),
      });
      setReason("");
      await loadReview(examId);
      setNotice("Incident review saved. No mark was changed automatically.");
    } catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  }

  async function release() {
    setBusy(true); setError(""); setNotice("");
    try {
      await api(`/api/graded-exams/teacher/${encodeURIComponent(examId)}/release`, { method: "POST", body: "{}" });
      await Promise.all([loadReview(examId), loadList()]);
      setNotice("Marks released to students. Answer keys remain hidden.");
    } catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  }

  return <section className="teacher-panel" aria-labelledby="graded-exams-title">
    <div className="dashboard-section-heading"><div><h2 id="graded-exams-title">Graded exam review</h2><p>Review incident signals before releasing marks. A focus change is not proof of misconduct.</p></div><ShieldCheck size={22} /></div>
    {!examId && <p className="graded-exam-caution">New graded exams cannot be published in this demo workspace. A verified course roster and approved exam policy are required.</p>}
    {error && <p className="teacher-message is-error" role="alert">{error} <button type="button" onClick={() => examId ? loadReview(examId) : loadList()}>Retry</button></p>}
    {notice && <p className="teacher-message" role="status">{notice}</p>}
    {loading && <Skeleton label="Loading exams" variant="card" rows={3} />}
    {!examId && !loading && <div className="graded-exam-list">{exams.length ? exams.map((exam) => <article key={exam.examId}><div><strong>{exam.title}</strong><span>Closes {new Date(exam.closesAt).toLocaleString()} · {exam.attemptCount ?? 0} attempt{exam.attemptCount === 1 ? "" : "s"} · {exam.marksReleased ? "Marks released" : "Awaiting review"}</span></div><button type="button" onClick={() => setExamId(exam.examId)}>Review <ArrowRight size={15} /></button></article>) : <p>No graded exams are available.</p>}</div>}
    {examId && <button type="button" className="assignment-session-back" onClick={() => { setExamId(null); setReview(null); setError(""); }}>Back to exams</button>}
    {examId && review && !loading && <><h3>{review.exam.title}</h3><p>{review.attempts.length} attempt{review.attempts.length === 1 ? "" : "s"} · {review.exam.marksReleased ? "Marks released" : "Marks hidden from students"}</p><div className="graded-exam-review-list">{review.attempts.map((attempt) => <article key={attempt.userId}><h4>{attempt.student?.name || attempt.userId}</h4><p>{attempt.student?.email} · {attempt.status} · {attempt.answeredCount} answers{attempt.score == null ? "" : ` · ${attempt.score}/${attempt.total} marks`}</p>{attempt.incidents.length === 0 && <small>No browser incidents reported.</small>}{attempt.incidents.map((incident) => <div className="graded-exam-incident" key={incident.incidentId}><strong>{incident.kind} · {new Date(incident.receivedAt).toLocaleString()}</strong>{incident.decision ? <p>{incident.decision}: {incident.reviewReason}</p> : <><p>Browser signal only. Check the circumstances before recording a decision.</p><label>Review reason<input value={reason} onChange={(event) => setReason(event.target.value)} minLength={8} maxLength={1000} placeholder="Record the evidence or false-positive explanation" /></label><div><button type="button" onClick={() => decide(attempt, incident, "cleared")} disabled={busy || reason.trim().length < 8}>Clear signal</button><button type="button" onClick={() => decide(attempt, incident, "concern")} disabled={busy || reason.trim().length < 8}>Refer concern</button></div></>}</div>)}</article>)}</div>{!review.exam.marksReleased && <><button type="button" className="dashboard-new" onClick={release} disabled={busy || new Date(review.exam.closesAt) > new Date()}>{busy ? "Working…" : "Release reviewed marks"}<ArrowRight size={16} /></button>{new Date(review.exam.closesAt) > new Date() && <p className="graded-exam-release-note">Marks can be released after the exam closes on {new Date(review.exam.closesAt).toLocaleString()}.</p>}</>}</>}
  </section>;
}
