import { useState } from "react";
import { ArrowRight, Check, ClipboardList, FileUp, Plus, Trash2 } from "lucide-react";
import { parseQuestionCsv, validQuestion } from "./questionCsv.js";

const topics = [["waste", "Waste & recycling"], ["water", "Water care"], ["energy", "Energy use"], ["ewaste", "E-waste"], ["plastics", "Single-use plastics"]];
const blankQuestion = () => ({ category: "waste", difficulty: 1, prompt: "", options: ["", "", "", ""], answer: 0, explanation: "", timeLimitSeconds: null });
const blankDetails = () => ({ title: "", body: "", topic: "all", dueAt: "", defaultTimeLimitSeconds: 60, integrity: { mode: "secure_strict", requireFullscreen: true, blockCopyPaste: true, trackFocusLoss: true, autoSubmitOnMaxViolations: true, maxFocusLossWarnings: 3, revealAnswers: "after_submit" } });

export default function AssignmentBuilder({ posts, classes = [], selectedClassId, onSelectClass, savedQuestions = [], onPublish, onArchive }) {
  const [details, setDetails] = useState(blankDetails);
  const [questions, setQuestions] = useState([]);
  const [manual, setManual] = useState(false);
  const [question, setQuestion] = useState(blankQuestion);
  const [reviewing, setReviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [submissionPost, setSubmissionPost] = useState(null);
  const [submissions, setSubmissions] = useState([]);
  const [integrityRows, setIntegrityRows] = useState([]);

  function editDetails(key, value) { setDetails((current) => ({ ...current, [key]: value })); setReviewing(false); }
  function editIntegrity(patch) {
    setDetails((current) => {
      const next = { ...current.integrity, ...patch };
      if (patch.mode === "learning") { next.requireFullscreen = false; next.revealAnswers = current.integrity.revealAnswers === "after_due" ? "immediate" : current.integrity.revealAnswers; }
      if (patch.mode && patch.mode !== "learning" && current.integrity.mode === "learning") { next.requireFullscreen = true; next.blockCopyPaste = true; next.trackFocusLoss = true; next.autoSubmitOnMaxViolations = patch.mode === "secure_strict"; next.revealAnswers = "after_submit"; }
      if (patch.mode === "secure") next.autoSubmitOnMaxViolations = false;
      if (patch.mode === "secure_strict") next.autoSubmitOnMaxViolations = true;
      return { ...current, integrity: next };
    });
    setReviewing(false);
  }
  async function importCsv(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setError(""); setNotice("");
    try {
      const imported = parseQuestionCsv(await file.text());
      if (questions.length + imported.length > 50) throw new Error("An assignment can contain up to 50 questions.");
      setQuestions((current) => [...current, ...imported]);
      setReviewing(false);
      setNotice(`${imported.length} question${imported.length === 1 ? "" : "s"} added to this draft. Add more or review the assignment.`);
    } catch (reason) { setError(reason.message); }
    event.target.value = "";
  }
  function addManual(event) {
    event.preventDefault(); setError(""); setNotice("");
    const normalized = { ...question, timeLimitSeconds: question.timeLimitSeconds ?? details.defaultTimeLimitSeconds, prompt: question.prompt.trim(), explanation: question.explanation.trim(), options: question.options.map((option) => option.trim()) };
    if (!validQuestion(normalized)) { setError("Enter a question, 3–5 distinct answers, a correct choice, and an explanation of at least 12 characters."); return; }
    if (questions.length >= 50) { setError("An assignment can contain up to 50 questions."); return; }
    setQuestions((current) => [...current, normalized]); setQuestion(blankQuestion()); setManual(false); setReviewing(false);
    setNotice("Question added to this draft.");
  }
  function addSaved(item) {
    setError(""); setNotice("");
    if (questions.length >= 50) { setError("An assignment can contain up to 50 questions."); return; }
    if (questions.some((draft) => draft.sourceQuestionId === item.questionId)) return;
    setQuestions((current) => [...current, { sourceQuestionId: item.questionId, category: item.category, difficulty: item.difficulty, prompt: item.prompt, options: item.options, answer: item.answer, explanation: item.explanation }]);
    setReviewing(false);
    setNotice("Saved question added to this draft.");
  }
  function prepareReview() {
    setError(""); setNotice("");
    if (manual && (question.prompt.trim() || question.options.some((option) => option.trim()) || question.explanation.trim())) { setError("Add the question you are editing, or close the editor before reviewing."); return; }
    if (!details.title.trim() || !details.body.trim()) { setError("Add an assignment title and instructions before reviewing."); return; }
    if (!selectedClassId) { setError("Create and select a class before publishing an assignment."); return; }
    if (!Number.isInteger(details.defaultTimeLimitSeconds) || details.defaultTimeLimitSeconds < 10 || details.defaultTimeLimitSeconds > 3600) { setError("Set a timer between 10 and 3600 seconds per question."); return; }
    if (!questions.length) { setError("Add at least one question before reviewing."); return; }
    setReviewing(true);
  }
  async function showSubmissions(postId) {
    setError("");
    if (!onLoadSubmissions || !onLoadIntegrity) return;
    try {
      const [submissionBody, integrityBody] = await Promise.all([onLoadSubmissions(postId), onLoadIntegrity(postId)]);
      setSubmissionPost(postId);
      setSubmissions(submissionBody.submissions ?? []);
      setIntegrityRows(integrityBody.attempts ?? []);
    } catch (reason) { setError(reason.message); }
  }
  async function publish() {
    setBusy(true); setError("");
    try {
      await onPublish({ ...details, questions, kind: "assignment", classId: selectedClassId });
      setDetails(blankDetails()); setQuestions([]); setQuestion(blankQuestion()); setReviewing(false); setManual(false);
      setNotice("Assignment published. Students can now answer its questions.");
    } catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }

  return <>
    <section className="teacher-panel assignment-builder" aria-labelledby="assignment-builder-title">
      <div className="dashboard-section-heading"><div><h2 id="assignment-builder-title">Build an assignment</h2><p>Add details, collect questions, then confirm publication.</p></div><span className="assignment-count">{questions.length} / 50 questions</span></div>
      {error && <p className="teacher-message is-error" role="alert">{error}</p>}
      {notice && <p className="teacher-message" role="status">{notice}</p>}
      <div className="assignment-builder-columns">
        <div className="assignment-builder-details">
          <h3>Assignment details</h3>
          <div className="teacher-form assignment-details-form">
            <label>Class<select value={selectedClassId ?? ""} onChange={(event) => onSelectClass(event.target.value)} required><option value="">Choose a class</option>{classes.map((item) => <option key={item.classId} value={item.classId}>{item.name}</option>)}</select></label>
            <label className="teacher-wide">Title<input value={details.title} onChange={(event) => editDetails("title", event.target.value)} maxLength={160} placeholder="e.g. Campus waste sorting" required /></label>
            <label>Topic<select value={details.topic} onChange={(event) => editDetails("topic", event.target.value)}><option value="all">All topics</option>{topics.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
            <label>Target date (optional; submissions remain open)<input type="date" value={details.dueAt} onChange={(event) => editDetails("dueAt", event.target.value)} /></label>
            <label className="teacher-wide">Default timer per question (seconds)<input type="number" min={10} max={3600} value={details.defaultTimeLimitSeconds} onChange={(event) => editDetails("defaultTimeLimitSeconds", Number(event.target.value))} required /></label>
            <label className="teacher-wide">Instructions<textarea value={details.body} onChange={(event) => editDetails("body", event.target.value)} maxLength={3000} rows={3} placeholder="What should students do?" required /></label>
            <div className="teacher-wide teacher-integrity-fields">
              <label>Integrity mode<select value={details.integrity.mode} onChange={(event) => editIntegrity({ mode: event.target.value })}><option value="secure_strict">Proctored exam (default)</option><option value="secure">Proctored, warnings only</option><option value="learning">Learning, no proctoring</option></select></label>
              <label>Reveal answers<select value={details.integrity.revealAnswers} onChange={(event) => editIntegrity({ revealAnswers: event.target.value })}><option value="immediate">Immediately</option><option value="after_submit">After submit</option><option value="after_due">After due date</option></select></label>
              <label><input type="checkbox" checked={details.integrity.requireFullscreen} onChange={(event) => editIntegrity({ requireFullscreen: event.target.checked })} /> Ask for fullscreen</label>
            </div>
          </div>
        </div>
        <div className="assignment-builder-import">
          <h3>Add questions</h3>
          <p>Import a CSV or add questions one at a time. Nothing is published until you confirm.</p>
          <div className="assignment-import-actions"><label className="teacher-upload"><FileUp size={17} /> Import CSV<input type="file" accept=".csv,text/csv" onChange={importCsv} /></label><button type="button" className="assignment-add-button" onClick={() => { setManual((current) => !current); setReviewing(false); }}><Plus size={17} /> {manual ? "Close editor" : "Add a question"}</button></div>
          <div className="teacher-template-links"><a className="teacher-template-link" href="/demo-questions.csv" download>Download demo questions</a><a className="teacher-template-link" href="/teacher-questions-template.csv" download>Blank CSV template</a></div>
          <p className="assignment-import-hint">CSV columns: topic, difficulty, question, option_a–e, correct_answer, explanation. Add time_limit_seconds to set a different timer for each row.</p>
          {savedQuestions.length > 0 && <details className="assignment-saved-questions"><summary>Use saved questions ({savedQuestions.length})</summary><div>{savedQuestions.map((item) => <div key={item.questionId}><span>{item.prompt}</span><button type="button" onClick={() => addSaved(item)} disabled={questions.some((draft) => draft.sourceQuestionId === item.questionId)}>{questions.some((draft) => draft.sourceQuestionId === item.questionId) ? "Added" : "Add"}</button></div>)}</div></details>}
        </div>
      </div>
      {manual && <form className="assignment-manual" onSubmit={addManual}><div className="assignment-manual-heading"><h3>New question</h3><span>Saved to this draft</span></div><div className="teacher-form"><label>Topic<select value={question.category} onChange={(event) => setQuestion({ ...question, category: event.target.value })}>{topics.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label><label>Difficulty<select value={question.difficulty} onChange={(event) => setQuestion({ ...question, difficulty: Number(event.target.value) })}><option value={1}>1 · Introductory</option><option value={2}>2 · Intermediate</option><option value={3}>3 · Advanced</option></select></label><label className="teacher-wide">Question<input value={question.prompt} onChange={(event) => setQuestion({ ...question, prompt: event.target.value })} minLength={12} maxLength={600} required /></label><div className="teacher-wide teacher-options"><span>Answer choices · select the correct one</span>{question.options.map((option, index) => <label key={index}><input type="radio" name="draft-correct-answer" checked={question.answer === index} onChange={() => setQuestion({ ...question, answer: index })} aria-label={`Mark option ${String.fromCharCode(65 + index)} correct`} /><b>{String.fromCharCode(65 + index)}</b><input value={option} onChange={(event) => setQuestion({ ...question, options: question.options.map((item, at) => at === index ? event.target.value : item) })} maxLength={240} required /></label>)}</div><label>Timer for this question (seconds)<input type="number" min={10} max={3600} value={question.timeLimitSeconds ?? details.defaultTimeLimitSeconds} onChange={(event) => setQuestion({ ...question, timeLimitSeconds: Number(event.target.value) })} required /></label><label className="teacher-wide">Explanation<textarea value={question.explanation} onChange={(event) => setQuestion({ ...question, explanation: event.target.value })} minLength={12} maxLength={1200} rows={2} required /></label><button type="submit" className="dashboard-new">Add to draft <Plus size={16} /></button></div></form>}
      <div className="assignment-draft"><div className="assignment-draft-heading"><div><h3>Questions in this draft</h3><p>{questions.length ? "Review the set before publishing." : "Imported and manually added questions will appear here."}</p></div></div>{questions.length > 0 && <ol className="assignment-draft-list">{questions.map((item, index) => <li key={index}><span>{index + 1}</span><div><strong>{item.prompt}</strong><small>{topics.find(([id]) => id === item.category)?.[1]} · Level {item.difficulty} · {item.timeLimitSeconds ?? details.defaultTimeLimitSeconds}s · Correct: {item.options[item.answer]}</small></div><button type="button" onClick={() => { setQuestions((current) => current.filter((_, at) => at !== index)); setReviewing(false); }} aria-label={`Remove question ${index + 1}`}><Trash2 size={16} /></button></li>)}</ol>}</div>
      <div className="assignment-publish-bar"><div><strong>{reviewing ? "Ready to publish" : "Draft assignment"}</strong><span>{details.title || "Add a title"} · {questions.length} question{questions.length === 1 ? "" : "s"}</span></div>{reviewing ? <div className="assignment-publish-actions"><button type="button" className="assignment-back-button" onClick={() => setReviewing(false)}>Keep editing</button><button type="button" className="dashboard-new" onClick={publish} disabled={busy}>{busy ? "Publishing…" : "Confirm & publish assignment"} <Check size={16} /></button></div> : <button type="button" className="dashboard-new" onClick={prepareReview}>Review assignment <ArrowRight size={16} /></button>}</div>
    </section>
    <section className="teacher-panel"><div className="dashboard-section-heading"><div><h2>Published assignments</h2><p>Question assignments appear in the student dashboard.</p></div></div>{posts.length ? <div className="teacher-post-list">{posts.map((post) => <article key={post.postId}><div><span>{post.teacher} · {post.questions?.length || 0} questions · {post.submissionCount == null ? "Submission count unavailable in local demo" : `${post.submissionCount} submissions`}{post.dueAt ? ` · Target ${new Date(post.dueAt).toLocaleDateString()}` : ""}</span><h3>{post.title}</h3><p>{post.body}</p><small>{post.averageScorePercent == null ? `Average score appears after ${post.minimumAggregateSubmissions ?? 10} submissions.` : `Average score: ${post.averageScorePercent}% across ${post.submissionCount} submissions.`}</small></div><button onClick={() => onArchive(post.postId)}><Trash2 size={15} /> Archive</button></article>)}</div> : <div className="teacher-empty">No assignments published yet.</div>}</section>
  </>;
}

function SubmissionList({ submissions, integrityRows }) {
  const integrityByEmail = new Map(integrityRows.map((row) => [row.email, row]));
  if (!submissions.length) return <p className="assignment-submission-detail">No scored submissions yet.</p>;
  return <table className="assignment-submission-table"><thead><tr><th>Student</th><th>Email</th><th>Score</th><th>Completed</th><th>Integrity</th></tr></thead><tbody>{submissions.map((item) => {
    const timeline = integrityByEmail.get(item.email);
    return <tr key={`${item.email}-${item.completedAt}`}><td>{item.name}</td><td>{item.email}</td><td>{item.score} / {item.total}</td><td>{item.completedAt ? new Date(item.completedAt).toLocaleString() : "—"}</td><td>{item.integritySummary ? `${item.integritySummary.score} · ${item.integritySummary.warningCount || 0} notices` : "—"}{timeline?.events?.length ? <details className="assignment-submission-detail"><summary>Timeline</summary><ul>{timeline.events.slice(-12).map((event, index) => <li key={`${event.at}-${index}`}>{event.code} · {event.at}</li>)}</ul></details> : null}{item.items?.length ? <details className="assignment-submission-detail"><summary>Answer key</summary>{item.items.map((answer, index) => <p key={answer.questionId}>Q{index + 1}: selected {answer.selected ?? "none"} · correct {answer.correct} · {answer.explanation}</p>)}</details> : null}</td></tr>;
  })}</tbody></table>;
}
