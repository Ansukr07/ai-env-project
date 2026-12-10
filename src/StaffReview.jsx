import { useState } from "react";
import { api } from "./api.js";
import { useFreshData } from "./useFreshData.js";
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Download, ExternalLink, FileText, Leaf, LoaderCircle, LogOut, Plus, RefreshCw, ShieldCheck, Sparkles, X } from "lucide-react";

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

async function request(path, key, options = {}) {
  let body = options.body;
  if (typeof body === "string") body = JSON.parse(body);
  return api(path, { method: options.method, body, adminKey: key, signal: options.signal, headers: options.headers });
}

function dateLabel(value) {
  return value ? new Date(value).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "No review date";
}

function CategorySelect({ value, onChange }) {
  return <select value={value} onChange={onChange}>{categories.map(([id, label]) => <option value={id} key={id}>{label}</option>)}</select>;
}

export default function StaffReview({ onExit }) {
  const [key, setKey] = useState("");
  const [authorized, setAuthorized] = useState(false);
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
  const [category, setCategory] = useState("waste");
  const [concept, setConcept] = useState("");
  const [difficulty, setDifficulty] = useState("1");
  const [source, setSource] = useState({ title: "", url: "", owner: "", category: "waste", excerpt: "", effectiveDate: localDate(), reviewDate: localDate(365) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [sourceOpen, setSourceOpen] = useState(false);
  const [materials, setMaterials] = useState([]);
  const [materialsNote, setMaterialsNote] = useState("");

  const pendingCount = pendingTotal;
  useFreshData(() => refresh().catch((reason) => { if (reason.name !== "AbortError") setError(reason.message); }), { enabled: authorized, busy });

  async function refresh(activeKey = key, statusFilter = candidateStatus) {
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
    await loadMaterials(activeKey);
  }

  async function loadMaterials(activeKey = key) {
    try {
      const body = await request("/api/admin/ai/uploads?status=pending_review", activeKey);
      setMaterials(body.uploads ?? []);
      setMaterialsNote("");
    } catch (reason) {
      setMaterials([]);
      setMaterialsNote(reason.message);
    }
  }

  async function signIn(event) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try { await refresh(key); setAuthorized(true); }
    catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }

  async function perform(action, successMessage, statusFilter = candidateStatus) {
    setBusy(true); setError(""); setNotice("");
    try {
      await action();
      await refresh(key, statusFilter);
      setNotice(successMessage);
    }
    catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }

  async function addSource(event) {
    event.preventDefault();
    await perform(async () => {
      await request("/api/admin/sources", key, { method: "POST", body: JSON.stringify(source) });
      setSource({ title: "", url: "", owner: "", category: "waste", excerpt: "", effectiveDate: localDate(), reviewDate: localDate(365) });
      setSourceOpen(false);
    }, "Source draft saved. Review its details before approving it.");
  }

  async function publishClassroomPost(event) {
    event.preventDefault();
    await perform(async () => {
      await request("/api/admin/classroom", key, { method: "POST", body: JSON.stringify(classroomDraft) });
      setClassroomDraft((current) => ({ ...current, title: "", body: "", dueAt: "" }));
    }, "Post published to the student dashboard.");
  }

  async function archivePost(postId) {
    await perform(() => request(`/api/admin/classroom/${encodeURIComponent(postId)}/archive`, key, { method: "POST" }), "Post archived from the student dashboard.");
  }

  async function generateCandidate(event) {
    event.preventDefault();
    await perform(async () => {
      await request("/api/admin/candidates/generate", key, { method: "POST", body: JSON.stringify({ category, concept, difficulty: Number(difficulty) }) });
      setCandidateStatus("pending_review");
    }, "Question candidate generated and added to the review queue.", "pending_review");
  }

  async function updateSourceStatus(sourceId, nextStatus) {
    const action = nextStatus === "approved" ? "approve" : "revoke";
    await perform(() => request(`/api/admin/sources/${sourceId}/${action}`, key, { method: "POST" }), nextStatus === "approved" ? "Source approved for question generation." : "Source revoked. Questions using it are no longer served in new sessions.");
  }

  async function reviewCandidate(candidateId, decision) {
    const checks = reviewChecks[candidateId] ?? {};
    await perform(() => request(`/api/admin/candidates/${candidateId}/${decision}`, key, { method: "POST", ...(decision === "approve" ? { body: JSON.stringify({ reviewChecklist: checks }) } : {}) }), decision === "approve" ? "Question approved with its quality review recorded." : "Question candidate rejected.");
  }

  function toggleReviewCheck(candidateId, field, checked) {
    setReviewChecks((current) => ({ ...current, [candidateId]: { ...current[candidateId], [field]: checked } }));
  }

  function changeGenerationCategory(event) {
    const nextCategory = event.target.value;
    setCategory(nextCategory);
    setConcept(curriculum[nextCategory]?.concepts?.[0]?.id ?? "");
  }

  async function changeCandidateStatus(event) {
    const next = event.target.value;
    setCandidateStatus(next); setBusy(true); setError("");
    try { const result = await request(`/api/admin/candidates?status=${next}`, key); setCandidates(result.candidates ?? []); }
    catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }

  async function changeReportStatus(event) {
    const next = event.target.value;
    setReportStatus(next); setBusy(true); setError("");
    try { const result = await request(`/api/admin/reports?status=${next}`, key); setReports(result.reports ?? []); }
    catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }

  async function reviewReport(questionId) {
    await perform(() => request(`/api/admin/reports/${encodeURIComponent(questionId)}/review`, key, { method: "POST" }), "Question report reviewed.");
  }

  async function quarantineReport(questionId) {
    const reason = window.prompt("Why should this question be withdrawn? Use factual_error, campus_policy, ambiguous, safety, or other.", "ambiguous");
    if (!reason) return;
    const note = window.prompt("Add a short reviewer note (optional).", "");
    if (note === null) return;
    await perform(() => request(`/api/admin/reports/${encodeURIComponent(questionId)}/quarantine`, key, { method: "POST", body: JSON.stringify({ reason, note }) }), "Question quarantined and removed from student sessions.");
  }

  async function restoreReport(questionId) {
    await perform(() => request(`/api/admin/reports/${encodeURIComponent(questionId)}/restore`, key, { method: "POST" }), "Question restored for student sessions.");
  }

  async function loadAnalytics() {
    setAnalyticsBusy(true); setAnalyticsError("");
    try {
      const [overview, replay] = await Promise.all([
        request("/api/admin/analytics/overview", key),
        request("/api/admin/analytics/adaptation-replay", key),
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
      const response = await fetch("/api/admin/analytics/evaluation.csv", { credentials: "same-origin", cache: "no-store", headers: { "x-admin-key": key } });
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

  function signOut() { setKey(""); setAuthorized(false); setSources([]); setCandidates([]); setClassroomPosts([]); setMaterials([]); setMaterialsNote(""); setPendingTotal(0); setAnalytics(null); setAdaptationReplay(null); setAuditEvents([]); setError(""); setNotice(""); }

  return (
    <main id="main-content" tabIndex={-1} className="staff-shell page-shell">
      <button className="back-link" onClick={authorized ? signOut : onExit}><ArrowLeft size={15} /> {authorized ? "Sign out" : "Back to student assignment"}</button>
      {!authorized ? (
        <section className="staff-login">
          <div className="staff-emblem"><ShieldCheck size={22} /></div>
          <p className="eyebrow"><span className="eyebrow-line" /> Staff workspace</p>
          <h1>Review the<br /><em>source of truth.</em></h1>
          <p className="staff-intro">Approve campus guidance and review generated questions before students can see them.</p>
          <form className="staff-login-form" onSubmit={signIn}>
            <label htmlFor="staff-key">Staff review key</label>
            <input id="staff-key" type="password" autoComplete="off" value={key} onChange={(event) => setKey(event.target.value)} placeholder="Enter the API staff key" required />
            <button className="button button-primary" type="submit" disabled={busy}>{busy ? <><LoaderCircle className="spin" size={16} /> Checking…</> : <>Open review workspace <ArrowRight size={16} /></>}</button>
          </form>
          <p className="staff-security-note"><ShieldCheck size={14} /> The key stays in this page’s memory and clears when you sign out.</p>
          {error && <p className="inline-error" role="alert">{error}</p>}
        </section>
      ) : (
        <>
          <header className="staff-heading">
            <div><p className="eyebrow"><span className="eyebrow-line" /> EcoGyaan · Staff</p><h1>Content <em>review.</em></h1><p>Only reviewed sources and approved questions can shape a student’s practice.</p></div>
            <div className="staff-heading-actions"><span className="staff-queue-count"><i /> {pendingCount} waiting for review</span><button className="icon-button" title="Refresh lists" onClick={() => perform(refresh, "Review lists updated.")} disabled={busy}><RefreshCw size={16} className={busy ? "spin" : ""} /></button><button className="icon-button" title="Sign out" onClick={signOut}><LogOut size={16} /></button></div>
          </header>
          {error && <p className="staff-alert is-error" role="alert">{error}</p>}
          {notice && <p className="staff-alert is-notice" role="status"><CheckCircle2 size={15} />{notice}</p>}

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
            <div className="staff-section-heading"><div><h2 id="ai-materials-title">Teacher materials</h2><p>Approve class notes, links, and PDFs before they can be retrieved for grounded questions.</p></div><FileText size={20} /></div>
            {materialsNote && <p className="staff-alert is-error" role="status">{materialsNote}</p>}
            {materials.length ? <div className="classroom-published-list">{materials.map((item) => <article key={item.upload_id}><div><strong>{item.original_name || item.source_url || "Untitled material"}</strong><span>{item.kind} · {item.topic || "topic not set"} · {item.teacher_name || item.owner_id}</span><p>{item.extracted_text_preview}</p></div><div><button onClick={() => perform(() => request(`/api/admin/ai/uploads/${encodeURIComponent(item.upload_id)}/approve`, key, { method: "POST" }), "Material approved for retrieval.")} disabled={busy}>Approve</button><button onClick={() => perform(() => request(`/api/admin/ai/uploads/${encodeURIComponent(item.upload_id)}/reject`, key, { method: "POST", body: JSON.stringify({ note: "Does not match the campus topic." }) }), "Material rejected.")} disabled={busy}>Reject</button></div></article>)}</div> : <p>No teacher materials are waiting for review.</p>}
          </section>

          <section className="analytics-panel" aria-labelledby="analytics-title">
            <div className="analytics-heading"><div><p className="eyebrow">03 · De-identified signal</p><h2 id="analytics-title">Campus awareness</h2><p>Pre- and post-check averages from students who opted in to campus trends. No student-level results are available here.</p></div><div className="analytics-actions">{analytics && !analytics.suppressed && <button className="button button-outline" onClick={downloadEvaluation} disabled={exportBusy}>{exportBusy ? <><LoaderCircle className="spin" size={14} /> Preparing…</> : <><Download size={14} /> Evaluation CSV</>}</button>}<button className="button button-outline" onClick={loadAnalytics} disabled={analyticsBusy}>{analyticsBusy ? <><LoaderCircle className="spin" size={14} /> Loading…</> : <><RefreshCw size={14} /> Load overview</>}</button></div></div>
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
              {!reports.length && <div className="staff-empty"><ShieldCheck size={19} /><p>No {reportStatus} reports.</p><span>Student flags will appear here for review.</span></div>}
              {reports.map((item) => <article className="report-row" key={item.reportId ?? `${item.question._id}-${item.question.id}`}>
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
              <div className="staff-section-heading"><div><p className="eyebrow">02 · Generated with sources</p><h2>Question candidates</h2></div><Sparkles size={19} className="staff-spark" /></div>
              <form className="generate-form" onSubmit={generateCandidate}>
                <label>Topic<CategorySelect value={category} onChange={changeGenerationCategory} /></label>
                <label>Concept<select value={concept} onChange={(event) => setConcept(event.target.value)} required>{(curriculum[category]?.concepts ?? []).map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}</select></label>
                <label>Difficulty<select value={difficulty} onChange={(event) => setDifficulty(event.target.value)}><option value="1">1 · Starting out</option><option value="2">2 · Building</option><option value="3">3 · Going deeper</option></select></label>
                <button className="button button-dark" type="submit" disabled={busy || !sources.some((item) => item.status === "approved" && (item.category === category || item.category === "all"))}>Generate candidate <ArrowRight size={15} /></button>
                {!sources.some((item) => item.status === "approved" && (item.category === category || item.category === "all")) && <p className="form-hint">Approve a current source for this topic to generate a question.</p>}
              </form>
              <div className="candidate-list-heading"><h3>Review queue</h3><select aria-label="Candidate status filter" value={candidateStatus} onChange={changeCandidateStatus}><option value="pending_review">Pending review</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="stale">Stale sources</option></select></div>
              <div className="candidate-list">
                {!candidates.length && <div className="staff-empty"><Sparkles size={19} /><p>Nothing in this queue.</p><span>Generate a candidate after approving a source.</span></div>}
                {candidates.map((item) => <article className="candidate-card" key={item.candidateId}>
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
        </>
      )}
    </main>
  );
}
