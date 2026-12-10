import Skeleton from "./Skeleton.jsx";
import { api } from "./api.js";
import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Download, ExternalLink, FileText, Leaf, LogOut, Plus, RefreshCw, ShieldCheck, Sparkles, X } from "lucide-react";

const categories = [
  ["waste", "Waste & recycling"],
  ["water", "Water care"],
  ["energy", "Energy use"],
  ["ewaste", "E-waste"],
  ["plastics", "Single-use plastics"],
  ["all", "All topics"],
];

function localDate(offsetDays = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

const request = (path, _key, options = {}) => api(path, options);

function dateLabel(value) {
  return value ? new Date(value).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "No review date";
}

function CategorySelect({ value, onChange }) {
  return <select value={value} onChange={onChange}>{categories.map(([id, label]) => <option value={id} key={id}>{label}</option>)}</select>;
}

function SubmissionItems({ items }) {
  if (!items) return <span>Answers pending</span>;
  return <ol className="admin-answer-list">{items.map((item, index) => <li key={index}><strong>{item.prompt}</strong><span>Selected: {item.selected == null ? "Skipped" : item.options?.[item.selected] ?? String.fromCharCode(65 + item.selected)} · Correct: {item.options?.[item.correct] ?? String.fromCharCode(65 + item.correct)}</span></li>)}</ol>;
}

export default function StaffReview({ onExit, onSignOut }) {
  const [sources, setSources] = useState([]);
  const [candidates, setCandidates] = useState([]);
  const [reviewChecks, setReviewChecks] = useState({});
  const [reports, setReports] = useState([]);
  const [reportStatus, setReportStatus] = useState("new");
  const [pendingTotal, setPendingTotal] = useState(0);
  const [candidateStatus, setCandidateStatus] = useState("pending_review");
  const [analytics, setAnalytics] = useState(null);
  const [adaptationReplay, setAdaptationReplay] = useState(null);
  const [auditEvents, setAuditEvents] = useState([]);
  const [classroomPosts, setClassroomPosts] = useState([]);
  const [classroomDraft, setClassroomDraft] = useState({ kind: "assignment", title: "", body: "", teacher: "", topic: "all", dueAt: "" });
  const [curriculum, setCurriculum] = useState({});
  const [analyticsBusy, setAnalyticsBusy] = useState(false);
  const [analyticsError, setAnalyticsError] = useState("");
  const [exportBusy, setExportBusy] = useState(false);
  const [exportNotice, setExportNotice] = useState("");
  const [source, setSource] = useState({ title: "", url: "", owner: "", category: "waste", excerpt: "", effectiveDate: localDate(), reviewDate: localDate(365) });
  const [busy, setBusy] = useState(false);
  const [reviewLoading, setReviewLoading] = useState(true);
  const [managementLoading, setManagementLoading] = useState(true);
  const [candidateLoading, setCandidateLoading] = useState(false);
  const [reportLoading, setReportLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [sourceOpen, setSourceOpen] = useState(false);
  const [materials, setMaterials] = useState([]);
  const [materialsNote, setMaterialsNote] = useState("");
  const [teachers, setTeachers] = useState([]);
  const [classes, setClasses] = useState([]);
  const [activity, setActivity] = useState({ assignments: [], exams: [] });
  const [teacherDraft, setTeacherDraft] = useState({ name: "", email: "", password: "" });
  const [classDraft, setClassDraft] = useState({ name: "", teacherId: "" });

  useEffect(() => { void refresh().catch((reason) => setError(reason.message)).finally(() => setReviewLoading(false)); }, []);
  useEffect(() => { void refreshManagement().catch((reason) => setError(reason.message)).finally(() => setManagementLoading(false)); }, []);

  async function refreshManagement() {
    const [teacherData, classData, activityData] = await Promise.all([api("/api/admin/teachers"), api("/api/admin/classes"), api("/api/admin/activity")]);
    setTeachers(teacherData.teachers ?? []);
    setClasses(classData.classes ?? []);
    setActivity(activityData);
  }
  async function addTeacher(event) {
    event.preventDefault(); setBusy(true); setError("");
    try { await api("/api/admin/teachers", { method: "POST", body: teacherDraft }); setTeacherDraft({ name: "", email: "", password: "" }); await refreshManagement(); setNotice("Teacher account created. Share the temporary password privately."); }
    catch (reason) { setError(reason.message); } finally { setBusy(false); }
  }
  async function addClass(event) {
    event.preventDefault(); setBusy(true); setError("");
    try { await api("/api/admin/classes", { method: "POST", body: classDraft }); setClassDraft({ name: "", teacherId: "" }); await refreshManagement(); setNotice("Class created and assigned to the teacher."); }
    catch (reason) { setError(reason.message); } finally { setBusy(false); }
  }

  const pendingCount = pendingTotal;

  async function refresh(activeKey = "", statusFilter = candidateStatus) {
    const [sourceResponse, candidateResponse, pendingResponse, reportResponse, auditResponse, metaResponse, classroomResponse] = await Promise.all([
      request("/api/admin/sources", activeKey),
      request(`/api/admin/candidates?status=${statusFilter}`, activeKey),
      request("/api/admin/candidates?status=pending_review", activeKey),
      request(`/api/admin/reports?status=${reportStatus}`, activeKey),
      request("/api/admin/audit", activeKey),
      request("/api/quiz/meta", activeKey),
      request("/api/admin/classroom", activeKey),
    ]);
    setSources(sourceResponse.sources ?? []);
    setCandidates(candidateResponse.candidates ?? []);
    setPendingTotal(pendingResponse.candidates?.length ?? 0);
    setReports(reportResponse.reports ?? []);
    setAuditEvents(auditResponse.events ?? []);
    setCurriculum(metaResponse.curriculum ?? {});
    setClassroomPosts(classroomResponse.posts ?? []);
    try { const materialResponse = await api("/api/admin/ai/uploads?status=pending_review"); setMaterials(materialResponse.uploads ?? []); setMaterialsNote(""); }
    catch (reason) { setMaterials([]); setMaterialsNote(reason.message); }
  }

  async function perform(action, successMessage, statusFilter = candidateStatus) {
    setBusy(true); setError(""); setNotice("");
    try {
      await action();
      await refresh("", statusFilter);
      setNotice(successMessage);
    }
    catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }

  async function addSource(event) {
    event.preventDefault();
    await perform(async () => {
      await request("/api/admin/sources", "", { method: "POST", body: JSON.stringify(source) });
      setSource({ title: "", url: "", owner: "", category: "waste", excerpt: "", effectiveDate: localDate(), reviewDate: localDate(365) });
      setSourceOpen(false);
    }, "Source draft saved. Review its details before approving it.");
  }

  async function publishClassroomPost(event) {
    event.preventDefault();
    await perform(async () => {
      await request("/api/admin/classroom", "", { method: "POST", body: JSON.stringify(classroomDraft) });
      setClassroomDraft((current) => ({ ...current, title: "", body: "", dueAt: "" }));
    }, "Post published to the student dashboard.");
  }

  async function archivePost(postId) {
    await perform(() => request(`/api/admin/classroom/${encodeURIComponent(postId)}/archive`, "", { method: "POST" }), "Post archived from the student dashboard.");
  }

  async function updateSourceStatus(sourceId, nextStatus) {
    const action = nextStatus === "approved" ? "approve" : "revoke";
    await perform(() => request(`/api/admin/sources/${sourceId}/${action}`, "", { method: "POST" }), nextStatus === "approved" ? "Source approved for question generation." : "Source revoked. Questions using it are no longer served in new sessions.");
  }

  async function reviewCandidate(candidateId, decision) {
    const checks = reviewChecks[candidateId] ?? {};
    await perform(() => request(`/api/admin/candidates/${candidateId}/${decision}`, "", { method: "POST", ...(decision === "approve" ? { body: JSON.stringify({ reviewChecklist: checks }) } : {}) }), decision === "approve" ? "Question approved with its quality review recorded." : "Question candidate rejected.");
  }

  function toggleReviewCheck(candidateId, field, checked) {
    setReviewChecks((current) => ({ ...current, [candidateId]: { ...current[candidateId], [field]: checked } }));
  }

  async function changeCandidateStatus(event) {
    const next = event.target.value;
    setCandidateStatus(next); setCandidateLoading(true); setBusy(true); setError("");
    try { const result = await request(`/api/admin/candidates?status=${next}`, ""); setCandidates(result.candidates ?? []); }
    catch (reason) { setError(reason.message); }
    finally { setBusy(false); setCandidateLoading(false); }
  }

  async function changeReportStatus(event) {
    const next = event.target.value;
    setReportStatus(next); setReportLoading(true); setBusy(true); setError("");
    try { const result = await request(`/api/admin/reports?status=${next}`, ""); setReports(result.reports ?? []); }
    catch (reason) { setError(reason.message); }
    finally { setBusy(false); setReportLoading(false); }
  }

  async function reviewReport(questionId) {
    await perform(() => request(`/api/admin/reports/${encodeURIComponent(questionId)}/review`, "", { method: "POST" }), "Question report reviewed.");
  }

  async function quarantineReport(questionId) {
    const reason = window.prompt("Why should this question be withdrawn? Use factual_error, campus_policy, ambiguous, safety, or other.", "ambiguous");
    if (!reason) return;
    const note = window.prompt("Add a short reviewer note (optional).", "");
    if (note === null) return;
    await perform(() => request(`/api/admin/reports/${encodeURIComponent(questionId)}/quarantine`, "", { method: "POST", body: JSON.stringify({ reason, note }) }), "Question quarantined and removed from student sessions.");
  }

  async function restoreReport(questionId) {
    await perform(() => request(`/api/admin/reports/${encodeURIComponent(questionId)}/restore`, "", { method: "POST" }), "Question restored for student sessions.");
  }

  async function loadAnalytics() {
    setAnalyticsBusy(true); setAnalyticsError("");
    try {
      const [overview, replay] = await Promise.all([
        request("/api/admin/analytics/overview", ""),
        request("/api/admin/analytics/adaptation-replay", ""),
      ]);
      setAnalytics(overview);
      setAdaptationReplay(replay);
    }
    catch (reason) { setAnalyticsError(reason.message); }
    finally { setAnalyticsBusy(false); }
  }

  async function downloadEvaluation() {
    setExportBusy(true); setAnalyticsError(""); setExportNotice("");
    try {
      const response = await fetch("/api/admin/analytics/evaluation.csv", { credentials: "same-origin" });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || "The evaluation export could not be downloaded.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url; link.download = "campus-environmental-evaluation.csv";
      document.body.append(link); link.click(); link.remove(); URL.revokeObjectURL(url);
      setExportNotice("De-identified evaluation CSV downloaded.");
    } catch (reason) { setAnalyticsError(reason.message); }
    finally { setExportBusy(false); }
  }

  function signOut() { void onSignOut(); }

  return (
    <main id="main-content" tabIndex={-1} className="staff-shell page-shell">
      <button className="back-link" onClick={onExit}><ArrowLeft size={15} /> Back to home</button>
      <>
          <header className="staff-heading">
            <div><p className="eyebrow"><span className="eyebrow-line" /> EcoGyaan · Admin</p><h1>Campus <em>dashboard.</em></h1><p>Manage teachers and classes, inspect activity, and review learning content.</p></div>
            <div className="staff-heading-actions"><span className="staff-queue-count"><i /> {pendingCount} waiting for review</span><button className="icon-button" title="Refresh lists" onClick={() => perform(refresh, "Review lists updated.")} disabled={busy}><RefreshCw size={16} className={busy ? "spin" : ""} /></button><button className="icon-button" title="Sign out" onClick={signOut}><LogOut size={16} /></button></div>
          </header>
          {error && <p className="staff-alert is-error" role="alert">{error}</p>}
          {notice && <p className="staff-alert is-notice" role="status"><CheckCircle2 size={15} />{notice}</p>}

          {(reviewLoading || managementLoading) ? <Skeleton label="Loading staff dashboard" variant="page" rows={6} /> : <>
          <section className="staff-section" aria-labelledby="admin-classes-title">
            <div className="staff-section-heading"><div><h2 id="admin-classes-title">Teachers and classrooms</h2><p>Create a teacher account, assign a class, then share its join link with students.</p></div></div>
            <div className="admin-management-grid"><form className="teacher-form" onSubmit={addTeacher}><h3>Add teacher</h3><label>Name<input value={teacherDraft.name} onChange={(event) => setTeacherDraft({ ...teacherDraft, name: event.target.value })} maxLength={100} required /></label><label>Email<input type="email" value={teacherDraft.email} onChange={(event) => setTeacherDraft({ ...teacherDraft, email: event.target.value })} required /></label><label>Temporary password<input type="password" value={teacherDraft.password} onChange={(event) => setTeacherDraft({ ...teacherDraft, password: event.target.value })} minLength={12} required /></label><button className="button button-dark" disabled={busy}>Add teacher</button></form><form className="teacher-form" onSubmit={addClass}><h3>Create classroom</h3><label>Class name<input value={classDraft.name} onChange={(event) => setClassDraft({ ...classDraft, name: event.target.value })} maxLength={120} required /></label><label>Teacher<select value={classDraft.teacherId} onChange={(event) => setClassDraft({ ...classDraft, teacherId: event.target.value })} required><option value="">Choose teacher</option>{teachers.map((teacher) => <option key={teacher.userId} value={teacher.userId}>{teacher.name} · {teacher.email}</option>)}</select></label><button className="button button-dark" disabled={busy || !teachers.length}>Create class</button></form></div>
            <div className="classroom-published-list"><h3>Classrooms</h3>{classes.length ? classes.map((item) => <article key={item.classId}><div><strong>{item.name}</strong><span>{item.teacher} · {item.studentCount} students</span><p>Join code: <strong>{item.joinCode}</strong></p><a href={`${window.location.origin}/dashboard?join=${item.joinCode}`}>Student join link</a></div></article>) : <p>No classrooms yet.</p>}</div>
          </section>

          <section className="staff-section" aria-labelledby="admin-activity-title"><div className="staff-section-heading"><div><h2 id="admin-activity-title">Exams, answers and reviews</h2><p>Class assignment and graded exam submissions. Browser review signals need human context.</p></div><button className="button button-outline" onClick={() => void refreshManagement().catch((reason) => setError(reason.message))}>Refresh</button></div><div className="admin-management-grid"><div><h3>Assignments</h3>{activity.assignments?.length ? activity.assignments.map((item) => <details key={item.postId}><summary>{item.title} · {item.className} · {item.submissions.length} submissions</summary>{item.submissions.map((entry, index) => <div className="admin-submission" key={index}><strong>{entry.student}: {entry.score ?? "—"}/{entry.total ?? "—"}</strong><SubmissionItems items={entry.items} /></div>)}</details>) : <p>No assignment submissions yet.</p>}</div><div><h3>Graded exams</h3>{activity.exams?.length ? activity.exams.map((item) => <details key={item.examId}><summary>{item.title} · {item.questionCount} questions · {item.submissions.length} attempts</summary>{item.submissions.map((entry, index) => <div className="admin-submission" key={index}><strong>{entry.student}: {entry.status} · {entry.score ?? "—"}/{entry.total ?? "—"}</strong><SubmissionItems items={entry.items} /><small>Review signals: {entry.reviewSignals.length}</small></div>)}</details>) : <p>No graded exams yet.</p>}</div></div></section>

          <section className="staff-section classroom-publisher" aria-labelledby="classroom-publisher-title">
            <div className="staff-section-heading"><div><h2 id="classroom-publisher-title">Student classroom</h2><p>Publish assignments and announcements to the student dashboard.</p></div><FileText size={20} /></div>
            <form className="classroom-publisher-form" onSubmit={publishClassroomPost}>
              <label>Post type<select value={classroomDraft.kind} onChange={(event) => setClassroomDraft({ ...classroomDraft, kind: event.target.value })}><option value="assignment">Assignment</option><option value="announcement">Announcement</option></select></label>
              <label>Teacher name<input value={classroomDraft.teacher} onChange={(event) => setClassroomDraft({ ...classroomDraft, teacher: event.target.value })} maxLength={100} required /></label>
              <label>Topic<CategorySelect value={classroomDraft.topic} onChange={(event) => setClassroomDraft({ ...classroomDraft, topic: event.target.value })} /></label>
              {classroomDraft.kind === "assignment" && <label>Due date (optional)<input type="date" value={classroomDraft.dueAt} onChange={(event) => setClassroomDraft({ ...classroomDraft, dueAt: event.target.value })} /></label>}
              <label className="classroom-form-wide">Title<input value={classroomDraft.title} onChange={(event) => setClassroomDraft({ ...classroomDraft, title: event.target.value })} maxLength={160} required /></label>
              <label className="classroom-form-wide">Details<textarea value={classroomDraft.body} onChange={(event) => setClassroomDraft({ ...classroomDraft, body: event.target.value })} maxLength={3000} rows={4} required /></label>
              <button className="button button-dark" type="submit" disabled={busy}>Publish to students <ArrowRight size={15} /></button>
            </form>
            <div className="classroom-published-list"><h3>Published posts</h3>{classroomPosts.filter((post) => post.status === "published").length ? classroomPosts.filter((post) => post.status === "published").map((post) => <article key={post.postId}><div><strong>{post.title}</strong><span>{post.kind} · {post.teacher}</span></div><button onClick={() => archivePost(post.postId)} disabled={busy}>Archive</button></article>) : <p>No teacher posts published yet.</p>}</div>
          </section>

          <section className="staff-section" aria-labelledby="ai-materials-title">
            <div className="staff-section-heading"><div><h2 id="ai-materials-title">Teacher materials</h2><p>Review class notes, links, and PDFs before retrieval.</p></div><FileText size={20} /></div>
            {materialsNote && <p className="staff-alert is-error" role="status">{materialsNote}</p>}
            {materials.length ? <div className="classroom-published-list">{materials.map((item) => <article key={item.upload_id}><div><strong>{item.original_name || item.source_url || "Untitled material"}</strong><span>{item.kind} · {item.topic || "topic not set"}</span><p>{item.extracted_text_preview}</p></div><div><button onClick={() => perform(() => api(`/api/admin/ai/uploads/${encodeURIComponent(item.upload_id)}/approve`, { method: "POST" }), "Material approved for retrieval.")} disabled={busy}>Approve</button><button onClick={() => perform(() => api(`/api/admin/ai/uploads/${encodeURIComponent(item.upload_id)}/reject`, { method: "POST", body: { note: "Does not match the campus topic." } }), "Material rejected.")} disabled={busy}>Reject</button></div></article>)}</div> : <p>No teacher materials are waiting for review.</p>}
          </section>

          <section className="analytics-panel" aria-labelledby="analytics-title">
            <div className="analytics-heading"><div><p className="eyebrow">03 · De-identified signal</p><h2 id="analytics-title">Campus awareness</h2><p>Pre- and post-check averages from students who opted in to campus trends. No student-level results are available here.</p></div><div className="analytics-actions">{analytics && !analytics.suppressed && <button className="button button-outline" onClick={downloadEvaluation} disabled={exportBusy}>{exportBusy ? <><LoaderCircle className="spin" size={14} /> Preparing…</> : <><Download size={14} /> Evaluation CSV</>}</button>}<button className="button button-outline" onClick={loadAnalytics} disabled={analyticsBusy}>{analyticsBusy ? <><LoaderCircle className="spin" size={14} /> Loading…</> : <><RefreshCw size={14} /> Load overview</>}</button></div></div>
            {analyticsBusy && <Skeleton label="Loading analytics" variant="card" rows={3} />}
            {analyticsError && <p className="staff-alert is-error" role="alert">{analyticsError}</p>}
            {exportNotice && <p className="staff-alert is-notice" role="status"><CheckCircle2 size={15} />{exportNotice}</p>}
            {analytics?.suppressed && <div className="analytics-suppressed" role="status"><ShieldCheck size={18} /><div><strong>Results are suppressed</strong><p>The overview appears after at least {analytics.minimumParticipants} opted-in complete assessments. No small-cohort count or score is shown.</p></div></div>}
            {adaptationReplay && !adaptationReplay.suppressed && <div className="analytics-replay" aria-live="polite"><div><span>Adaptive decisions replayed</span><strong>{adaptationReplay.replayAccuracyPercent == null ? "—" : `${adaptationReplay.replayAccuracyPercent}%`}</strong></div><p>{adaptationReplay.matchedDecisions} of {adaptationReplay.replayableDecisions} standard decisions matched their recorded policy choice. {adaptationReplay.unreplayableDecisions} older or incomplete traces could not be replayed; {adaptationReplay.excludedQuarantineReplacements} quarantine replacements were excluded.</p></div>}
            {analytics && !analytics.suppressed && <>
              <div className="analytics-summary">
                <div><span>Completed assignments</span><strong>{analytics.completedAssessments}</strong></div>
                <div><span>Baseline average</span><strong>{analytics.scoreBefore}%</strong></div>
                <div><span>Post-check average</span><strong>{analytics.scoreAfter}%</strong></div>
                <div><span>Average change</span><strong className={analytics.changePoints >= 0 ? "analytics-positive" : "analytics-negative"}>{analytics.changePoints > 0 ? "+" : ""}{analytics.changePoints} pts</strong></div>
              </div>
              <div className="analytics-category-list"><div className="analytics-legend"><span><i className="legend-before" />Baseline</span><span><i className="legend-after" />Post-check</span></div>
                {analytics.categories.map((item) => <div className="analytics-category-row" key={item.id}><span>{item.label}</span><div className="analytics-bars" role="img" aria-label={`${item.label}: baseline ${item.scoreBefore}%, post-check ${item.scoreAfter}%`}><i className="analytics-bar legend-before" style={{ transform: `scaleX(${item.scoreBefore / 100})` }} /><i className="analytics-bar legend-after" style={{ transform: `scaleX(${item.scoreAfter / 100})` }} /></div><strong>{item.changePoints > 0 ? "+" : ""}{item.changePoints} pts</strong></div>)}
              </div>
              <p className="analytics-method-note">Includes only opted-in complete assessments. {analytics.skippedResponseShare}% of responses were skipped and excluded from scores. {analytics.campusSourcedResponseShare}% of scored answers used an approved campus-sourced question; {analytics.questionReports} question reports were submitted. The CSV groups item outcomes by topic and phase, plus adaptation decisions; item rows require at least 10 exposures, and session IDs and timestamps are excluded.</p>
            </>}
          </section>

          <section className="staff-section audit-section" aria-labelledby="audit-title">
            <div className="staff-section-heading"><div><p className="eyebrow">05 · Staff activity</p><h2 id="audit-title">Recent changes</h2></div><button className="button button-outline" onClick={() => perform(refresh, "Staff activity refreshed.")} disabled={busy}><RefreshCw size={14} /> Refresh</button></div>
            <p className="staff-section-intro">Recent content and moderation actions. Student answers and staff keys are never included.</p>
            <ol className="audit-list">{auditEvents.length ? auditEvents.slice(0, 12).map((event, index) => <li key={event._id ?? `${event.action}-${event.targetId}-${index}`}><span>{event.action.replaceAll(".", " · ").replaceAll("_", " ")}</span><code>{event.targetId || event.targetType}</code><time dateTime={event.createdAt}>{dateLabel(event.createdAt)}</time></li>) : <li className="audit-empty">No staff changes recorded yet.</li>}</ol>
          </section>

          <section className="staff-section report-section" aria-labelledby="reports-title">
            <div className="staff-section-heading"><div><p className="eyebrow">04 · Student flags</p><h2 id="reports-title">Question reports</h2></div><select aria-label="Question report status filter" value={reportStatus} onChange={changeReportStatus}><option value="new">New</option><option value="reviewed">Reviewed</option><option value="quarantined">Quarantined</option></select></div>
            <p className="staff-section-intro">Reports do not include student identifiers. Quarantining a question immediately removes it from new and in-progress assignments.</p>
            <div className="report-list">
              {reportLoading && <Skeleton label="Loading question reports" rows={3} />}
              {!reportLoading && !reports.length && <div className="staff-empty"><ShieldCheck size={19} /><p>No {reportStatus} reports.</p><span>Student flags will appear here for review.</span></div>}
              {!reportLoading && reports.map((item) => <article className="report-row" key={item.reportId ?? `${item.question._id}-${item.question.id}`}>
                <div className="report-copy"><div className="candidate-card-top"><span className={`status-pill status-${item.status}`}>{item.status}</span><span>{categories.find(([id]) => id === item.question.category)?.[1] ?? item.question.category} · {item.question.concept} · level {item.question.difficulty}</span></div><h3>{item.question.prompt}</h3><ol className="candidate-options">{item.question.options.map((option, index) => <li className={index === item.question.answer ? "is-answer" : ""} key={`${item.questionId}-${index}`}><span>{String.fromCharCode(65 + index)}</span>{option}{index === item.question.answer && <Check size={14} />}</li>)}</ol><p className="candidate-explanation"><strong>Explanation</strong>{item.question.explanation}</p>{item.question.sourceSnapshots?.map((source) => <details className="review-source-evidence" key={source.sourceId}><summary><a href={source.url} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()}>{source.title} · source version {source.version}</a></summary><blockquote>{source.excerpt}</blockquote></details>)}<p className="report-source">{item.question.sourceLabel ?? "General sample question"}</p><p>{item.moderation ? `Reviewer note: ${item.moderation.note || item.moderation.reason.replaceAll("_", " ")}` : "Flagged as unclear by a student."}</p><p className="report-date">Reported {dateLabel(item.createdAt)}</p></div>
                <div className="report-actions">{item.status === "new" && <button className="button button-outline" onClick={() => reviewReport(item.questionId)} disabled={busy}>Mark reviewed</button>}{item.status !== "quarantined" && <button className="button button-text-danger" onClick={() => quarantineReport(item.questionId)} disabled={busy}>Quarantine</button>}{item.status === "quarantined" && <button className="button button-dark" onClick={() => restoreReport(item.questionId)} disabled={busy}>Restore question</button>}</div>
              </article>)}
            </div>
          </section>

          <div className="staff-grid">
            <section className="staff-section sources-section">
              <div className="staff-section-heading"><div><p className="eyebrow">01 · Trusted material</p><h2>Campus sources</h2></div><button className="button button-outline" onClick={() => setSourceOpen((open) => !open)}><Plus size={15} /> Add a source</button></div>
              {sourceOpen && <form className="source-form" onSubmit={addSource}>
                <div className="form-grid">
                  <label>Source title<input value={source.title} onChange={(event) => setSource({ ...source, title: event.target.value })} maxLength={240} required /></label>
                  <label>Owning team<input value={source.owner} onChange={(event) => setSource({ ...source, owner: event.target.value })} maxLength={160} required /></label>
                  <label className="form-span">Official URL<input type="url" value={source.url} onChange={(event) => setSource({ ...source, url: event.target.value })} placeholder="https://…" required /></label>
                  <label>Topic<CategorySelect value={source.category} onChange={(event) => setSource({ ...source, category: event.target.value })} /></label>
                  <label>Effective from<input type="date" value={source.effectiveDate} onChange={(event) => setSource({ ...source, effectiveDate: event.target.value })} required /></label>
                  <label>Review by<input type="date" value={source.reviewDate} onChange={(event) => setSource({ ...source, reviewDate: event.target.value })} required /></label>
                  <label className="form-span">Approved excerpt<textarea value={source.excerpt} onChange={(event) => setSource({ ...source, excerpt: event.target.value })} minLength={40} maxLength={5000} rows={4} placeholder="Paste the relevant, reviewed guidance excerpt…" required /></label>
                </div>
                <div className="form-actions"><span>40–5,000 characters · verify the URL and excerpt before approval</span><button className="button button-dark" type="submit" disabled={busy}>Save source draft <ArrowRight size={15} /></button></div>
              </form>}
              <div className="source-list">
                {!sources.length && <div className="staff-empty"><FileText size={19} /><p>No sources added yet.</p><span>Add official campus guidance to enable grounded question generation.</span></div>}
                {sources.map((item) => <article className="source-card" key={item.sourceId}>
                  <div className="source-card-top"><span className={`status-pill status-${item.status}`}>{item.status.replace("_", " ")}</span><span className="source-category">{categories.find(([id]) => id === item.category)?.[1] ?? item.category}</span></div>
                  <h3>{item.title}</h3><p className="source-owner">{item.owner} <span>·</span> review by {dateLabel(item.reviewDate)}</p>
                  <p className="source-excerpt">{item.excerpt}</p>
                  <div className="source-card-bottom"><a href={item.url} target="_blank" rel="noreferrer">Open official source <ExternalLink size={13} /></a>
                    {item.status === "draft" && <button onClick={() => updateSourceStatus(item.sourceId, "approved")} disabled={busy}>Approve source <Check size={14} /></button>}
                    {item.status === "approved" && <button className="button-text-danger" onClick={() => updateSourceStatus(item.sourceId, "expired")} disabled={busy}>Revoke source <X size={13} /></button>}
                  </div>
                </article>)}
              </div>
            </section>

            <section className="staff-section candidates-section">
              <div className="staff-section-heading"><div><p className="eyebrow">02 · Review queue</p><h2>Question candidates</h2></div><Sparkles size={19} className="staff-spark" /></div>
              <p className="staff-section-intro">New quizzes are written by the Bloom service from a teacher’s notes and the approved textbook corpus. This queue is for items that still need a person to approve them before practice.</p>
              <div className="candidate-list-heading"><h3>Review queue</h3><select aria-label="Candidate status filter" value={candidateStatus} onChange={changeCandidateStatus}><option value="pending_review">Pending review</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="stale">Stale sources</option></select></div>
              <div className="candidate-list">
                {candidateLoading && <Skeleton label="Loading question candidates" rows={3} />}
                {!candidateLoading && !candidates.length && <div className="staff-empty"><Sparkles size={19} /><p>Nothing in this queue.</p><span>Approved practice items appear here after review.</span></div>}
                {!candidateLoading && candidates.map((item) => <article className="candidate-card" key={item.candidateId}>
                  <div className="candidate-card-top"><span className={`status-pill status-${item.status}`}>{item.status.replace("_", " ")}</span><span>{categories.find(([id]) => id === item.category)?.[1]} · level {item.difficulty}</span></div>
                  <p className="candidate-concept">{item.concept}</p><h3>{item.prompt}</h3>
                  <ol className="candidate-options">{item.options.map((option, index) => <li className={index === item.answer ? "is-answer" : ""} key={`${item.candidateId}-${index}`}><span>{String.fromCharCode(65 + index)}</span>{option}{index === item.answer && <Check size={14} />}</li>)}</ol>
                  <p className="candidate-explanation"><strong>Explanation</strong>{item.explanation}</p>
                  {item.optionMisconceptions?.some(Boolean) && <div className="candidate-misconception"><strong>Distractor diagnostics</strong><ul>{item.optionMisconceptions.map((tag, optionIndex) => { const definition = curriculum[item.category]?.concepts.flatMap((entry) => entry.misconceptions).find((entry) => entry.tag === tag); return tag ? <li key={`${item.candidateId}-tag-${optionIndex}`}><span>Option {String.fromCharCode(65 + optionIndex)}</span>{definition?.label ?? tag.replaceAll("-", " ")}</li> : null; })}</ul></div>}
                  <div className="candidate-sources"><strong>Grounded in · exact approved excerpt</strong>{(item.sourceSnapshots ?? []).map((ref) => <details className="review-source-evidence" key={ref.sourceId}><summary><a href={ref.url} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()}>{ref.title} · v{ref.version} <ExternalLink size={12} /></a></summary><blockquote>{ref.excerpt}</blockquote></details>)}</div>
                  {item.status === "pending_review" && <>
                    <fieldset className="candidate-review-checklist"><legend>Required quality review</legend>
                      <label><input type="checkbox" checked={Boolean(reviewChecks[item.candidateId]?.sourceSupported)} onChange={(event) => toggleReviewCheck(item.candidateId, "sourceSupported", event.target.checked)} /> Claims are supported by the cited source excerpts</label>
                      <label><input type="checkbox" checked={Boolean(reviewChecks[item.candidateId]?.oneDefensibleAnswer)} onChange={(event) => toggleReviewCheck(item.candidateId, "oneDefensibleAnswer", event.target.checked)} /> Exactly one answer is defensible</label>
                      <label><input type="checkbox" checked={Boolean(reviewChecks[item.candidateId]?.clearAndAppropriate)} onChange={(event) => toggleReviewCheck(item.candidateId, "clearAndAppropriate", event.target.checked)} /> Wording and distractors are clear and appropriate</label>
                    </fieldset>
                    <div className="candidate-actions"><button className="button button-outline" onClick={() => reviewCandidate(item.candidateId, "reject")} disabled={busy}><X size={14} /> Reject</button><button className="button button-dark" onClick={() => reviewCandidate(item.candidateId, "approve")} disabled={busy || !["sourceSupported", "oneDefensibleAnswer", "clearAndAppropriate"].every((field) => reviewChecks[item.candidateId]?.[field] === true)}><Check size={14} /> Approve for practice</button></div>
                  </>}
                </article>)}
              </div>
            </section>
          </div>
          <p className="staff-footnote"><ShieldCheck size={14} /> Generated items stay out of student sessions until a reviewer approves them. Source changes make related candidates stale.</p>
          </>}
      </>
    </main>
  );
}
