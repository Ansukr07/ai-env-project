import Skeleton from "./Skeleton.jsx";
import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Check, CheckCircle2, FileText, LoaderCircle, Sparkles } from "lucide-react";
import { api } from "./api.js";

const topics = [["waste", "Waste & recycling"], ["water", "Water care"], ["energy", "Energy use"], ["ewaste", "E-waste"], ["plastics", "Single-use plastics"]];
const emptySeeds = () => [{ prompt: "", notes: "" }, { prompt: "", notes: "" }];

export default function TeacherBloomQuiz({ classes, selectedClassId, onSelectClass, onPublished }) {
  const [topic, setTopic] = useState("waste");
  const [notes, setNotes] = useState("");
  const [seeds, setSeeds] = useState(emptySeeds);
  const [quiz, setQuiz] = useState(null);
  const [picks, setPicks] = useState({});
  const [checked, setChecked] = useState(false);
  const [advisory, setAdvisory] = useState(null);
  const [focus, setFocus] = useState([]);
  const [busy, setBusy] = useState(false);
  const [adviceBusy, setAdviceBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfFileName, setPdfFileName] = useState("");
  const [view, setView] = useState("editor");
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (view !== "progress" || !busy) return undefined;
    const started = Date.now();
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [view, busy]);

  async function extractPdf(file) {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024 || !file.name.toLowerCase().endsWith(".pdf")) {
      setError("Choose a PDF of 10 MB or smaller.");
      return;
    }
    setPdfBusy(true);
    setPdfFileName(file.name);
    setError("");
    setNotice("");
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error("The PDF could not be read."));
        reader.readAsDataURL(file);
      });
      const content_base64 = String(dataUrl).split(",")[1];
      const result = await api("/api/teacher/quizzes/extract-pdf", {
        method: "POST",
        body: { kind: "pdf", filename: file.name, mime_type: "application/pdf", content_base64 },
      });
      setNotes((current) => [current.trim(), result.text].filter(Boolean).join("\n\n"));
      setQuiz(null);
      setChecked(false);
      setNotice(`Extracted text from ${result.pages} PDF ${result.pages === 1 ? "page" : "pages"}. Review the notes below before generating.`);
    } catch (reason) {
      setError(reason.message);
    } finally {
      setPdfBusy(false);
    }
  }

  function editSeed(index, field, value) {
    setSeeds((current) => current.map((item, at) => at === index ? { ...item, [field]: value } : item));
    setQuiz(null);
    setChecked(false);
  }

  async function generate(event) {
    event.preventDefault();
    setElapsed(0);
    setView("progress");
    setBusy(true);
    setError("");
    setNotice("");
    setQuiz(null);
    setChecked(false);
    setAdvisory(null);
    setFocus([]);
    setPicks({});
    try {
      const seedQuestions = seeds
        .map((item) => ({ prompt: item.prompt.trim(), notes: item.notes.trim() }))
        .filter((item) => item.prompt || item.notes);
      const body = await api("/api/teacher/quizzes/generate", { method: "POST", body: { topic, notes: notes.trim(), seedQuestions } });
      setQuiz(body);
      setNotice(`${body.questions.length} Bloom ${body.questions.length === 1 ? "question is" : "questions are"} ready. Answer them here, then publish the quiz to a class.`);
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  }

  async function checkAnswers() {
    if (!quiz?.questions?.length) return;
    if (quiz.questions.some((_, index) => picks[index] == null)) {
      setError("Choose an answer for each question before checking.");
      return;
    }
    setBusy(true);
    setAdviceBusy(true);
    setError("");
    setChecked(true);
    try {
      const body = await api("/api/teacher/quizzes/advise", {
        method: "POST",
        body: { topic, items: quiz.questions.map((question, index) => ({ bloomLevel: question.bloomLevel, correct: picks[index] === question.answer })) },
      });
      setAdvisory(body.insight?.advisory ?? null);
      setFocus(body.insight?.weakAreas ?? []);
      setNotice(body.insight?.advisory ? "Answers checked. The study note below says where to focus." : "Answers checked. Study advice is unavailable while the advisor is offline.");
    } catch (reason) {
      setAdvisory(null);
      setError(reason.message);
    } finally {
      setBusy(false);
      setAdviceBusy(false);
    }
  }

  async function publish() {
    if (!quiz?.questions?.length) return;
    if (!selectedClassId) {
      setError("Create and select a class before publishing this quiz.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const label = topics.find(([id]) => id === topic)?.[1] ?? topic;
      await api("/api/teacher/posts", {
        method: "POST",
        body: {
          kind: "assignment",
          classId: selectedClassId,
          title: `Bloom quiz · ${label}`,
          body: "Three questions, one at each Bloom level, written from your notes and the approved textbook corpus. This is a learning quiz, not a grade.",
          topic,
          defaultTimeLimitSeconds: 90,
          integrity: { mode: "learning", requireFullscreen: false, blockCopyPaste: false, trackFocusLoss: false, autoSubmitOnMaxViolations: false, revealAnswers: "after_submit" },
          questions: quiz.questions.map((question) => ({
            category: question.category,
            difficulty: question.difficulty,
            prompt: question.prompt,
            options: question.options,
            answer: question.answer,
            explanation: question.explanation,
            timeLimitSeconds: 90,
          })),
        },
      });
      onPublished?.();
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  }

  const score = checked && quiz ? quiz.questions.filter((question, index) => picks[index] === question.answer).length : null;

  if (view === "progress") return <section className="teacher-panel bloom-progress-page" aria-labelledby="bloom-progress-title">
    <p className="dashboard-context">Bloom quiz · {topics.find(([id]) => id === topic)?.[1]}</p>
    <h2 id="bloom-progress-title">{busy ? "Writing questions…" : error ? "Generation could not finish" : "Questions are ready"}</h2>
    <p>{busy ? "Your request is with the Bloom service. It retrieves approved textbook passages, writes three Bloom levels, and validates each item before returning it." : error ? error : `${quiz?.questions?.length ?? 0} validated ${quiz?.questions?.length === 1 ? "question" : "questions"} returned for review.`}</p>
    <ol className="bloom-task-list" aria-live="polite">
      <li className="is-complete"><CheckCircle2 size={20} aria-hidden="true" /><div><strong>Notes submitted</strong><span>The selected topic, notes, and examples were sent to the service.</span></div></li>
      <li className={busy ? "is-active" : error ? "is-error" : "is-complete"}>{busy ? <LoaderCircle className="bloom-pdf-spinner" size={20} aria-hidden="true" /> : error ? <span aria-hidden="true">!</span> : <CheckCircle2 size={20} aria-hidden="true" />}<div><strong>Retrieve, write, and validate</strong><span>{busy ? "The three Bloom levels run in parallel. Only validated items can appear in the review." : error ? "The service did not return a usable quiz." : `Finished. ${quiz?.rejected?.length ?? 0} ${quiz?.rejected?.length === 1 ? "level was" : "levels were"} left out after validation.`}</span></div></li>
      <li className={!busy && !error ? "is-complete" : ""}>{!busy && !error ? <CheckCircle2 size={20} aria-hidden="true" /> : <span className="bloom-task-dot" aria-hidden="true" />}<div><strong>Teacher review</strong><span>Check the returned questions before publishing to a class.</span></div></li>
    </ol>
    {busy && <p className="bloom-elapsed" role="status">Waiting for the service · {elapsed}s elapsed</p>}
    <div className="assignment-publish-actions">
      {!busy && !error && <button className="dashboard-new" type="button" onClick={() => setView("review")}>Review questions <ArrowRight size={16} /></button>}
      {!busy && <button className="dashboard-about" type="button" onClick={() => setView("editor")}><ArrowLeft size={16} /> {error ? "Edit and try again" : "Back to notes"}</button>}
    </div>
  </section>;

  return <>
    {view === "review" && <button className="dashboard-about" type="button" onClick={() => setView("editor")}><ArrowLeft size={16} /> Back to notes</button>}
    {view === "editor" && <>
    <section className="teacher-panel" aria-labelledby="bloom-quiz-title">
      <div className="dashboard-section-heading"><div><h2 id="bloom-quiz-title">Bloom quiz</h2><p>Start from your notes, or from a couple of questions with notes. The AI writes one Remember, Understand, and Apply item from those notes and the approved textbook corpus.</p></div><Sparkles size={20} /></div>
      {error && <p className="teacher-message is-error" role="alert">{error}</p>}
      {notice && <p className="teacher-message" role="status">{notice}</p>}
      <form className="teacher-form" onSubmit={generate}>
        <label>Topic<select value={topic} onChange={(event) => { setTopic(event.target.value); setQuiz(null); setChecked(false); }}>{topics.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label>Class for publishing<select value={selectedClassId ?? ""} onChange={(event) => onSelectClass(event.target.value)}><option value="">Choose a class</option>{classes.map((item) => <option key={item.classId} value={item.classId}>{item.name}</option>)}</select></label>
        <label className="teacher-wide">Notes<textarea value={notes} onChange={(event) => { setNotes(event.target.value); setQuiz(null); setChecked(false); }} rows={6} placeholder="Paste notes or extract them from a PDF below. A couple of example questions can also stand in for notes." /></label>
        <div className="teacher-wide bloom-pdf-upload">
          <label>Extract notes from PDF (scanned pages supported)<input type="file" accept="application/pdf,.pdf" disabled={pdfBusy || busy} onChange={(event) => { void extractPdf(event.target.files?.[0]); event.target.value = ""; }} /></label>
          {pdfBusy ? <div className="bloom-pdf-progress" role="status" aria-live="polite">
            <LoaderCircle className="bloom-pdf-spinner" size={24} aria-hidden="true" />
            <div><strong>Extracting notes from PDF</strong><span><FileText size={14} aria-hidden="true" /> {pdfFileName}</span><small>Reading pages and checking scanned text with OCR. This may take a moment.</small></div>
          </div> : <small>Up to 10 MB. Extracted text appears in Notes for you to review before generating.</small>}
        </div>
        <details className="teacher-wide bloom-examples">
          <summary>Example questions (optional)</summary>
          <p>Add up to two questions you already use if they would help guide the quiz.</p>
          {seeds.map((seed, index) => <div className="bloom-seed" key={index}>
            <label>Example question {index + 1}<input value={seed.prompt} onChange={(event) => editSeed(index, "prompt", event.target.value)} maxLength={600} placeholder="A question you already use" /></label>
            <label>Notes for that question<textarea value={seed.notes} onChange={(event) => editSeed(index, "notes", event.target.value)} maxLength={2000} rows={2} placeholder="The fact or rule this question depends on" /></label>
          </div>)}
        </details>
        <div className="teacher-wide bloom-form-actions"><button className="dashboard-new" type="submit" disabled={busy || pdfBusy}>{busy ? "Writing questions…" : pdfBusy ? "Extracting PDF…" : "Generate Bloom quiz"} <ArrowRight size={16} /></button></div>
      </form>
    </section>
    </>}
    {view === "review" && quiz && <section className="teacher-panel" aria-labelledby="bloom-quiz-preview-title">
      <div className="dashboard-section-heading"><div><h2 id="bloom-quiz-preview-title">Preview and check</h2><p>Answer the questions, then check them. Publishing sends this set to the class as a learning quiz. The model does not publish it on its own.</p></div>{score != null && <strong>{score} / {quiz.questions.length}</strong>}</div>
      {quiz.rejected?.length > 0 && <p className="teacher-message is-error" role="status">{quiz.rejected.length} Bloom {quiz.rejected.length === 1 ? "level was" : "levels were"} not validated and {quiz.rejected.length === 1 ? "is" : "are"} left out.</p>}
      <ol className="bloom-quiz-list">{quiz.questions.map((question, index) => <li key={`${question.bloomLevel}-${index}`}>
        <div className="bloom-quiz-meta"><span>{question.bloomLabel}</span><span>Level {question.bloomLevel}</span></div>
        <h3>{question.prompt}</h3>
        <div className="bloom-options" role="radiogroup" aria-label={`${question.bloomLabel} answers`}>{question.options.map((option, optionIndex) => {
          const selected = picks[index] === optionIndex;
          const showKey = checked && optionIndex === question.answer;
          const showMiss = checked && selected && optionIndex !== question.answer;
          return <label key={option} className={["bloom-option", selected ? "is-selected" : "", showKey ? "is-correct" : "", showMiss ? "is-wrong" : ""].filter(Boolean).join(" ")}><input type="radio" name={`bloom-${index}`} checked={selected} onChange={() => { setPicks((current) => ({ ...current, [index]: optionIndex })); setChecked(false); setAdvisory(null); }} /><span>{String.fromCharCode(65 + optionIndex)}</span>{option}{showKey && <Check size={14} />}</label>;
        })}</div>
        {checked && <p className="bloom-explanation"><strong>{picks[index] === question.answer ? "Correct." : "Needs another look."}</strong> {question.explanation}</p>}
        {checked && question.supportingQuote && <p className="bloom-quote">Grounded in: {question.supportingQuote}</p>}
      </li>)}</ol>
      <div className="assignment-publish-actions">
        <button type="button" className="dashboard-new" onClick={checkAnswers} disabled={busy}>Check answers</button>
        <button type="button" className="dashboard-new" onClick={publish} disabled={busy || !selectedClassId}>Publish to class <ArrowRight size={16} /></button>
      </div>
      {adviceBusy && <Skeleton label="Loading study advice" variant="card" rows={2} />}
      {(advisory || focus.length > 0) && <div className="bloom-advice" aria-labelledby="bloom-advice-title">
        <h3 id="bloom-advice-title">What to focus on</h3>
        <p>This note comes from the checked answers. It is a study hint, not a grade.</p>
        {advisory && <p><strong>{advisory.summary}</strong></p>}
        {(advisory?.weakAreas?.length ? advisory.weakAreas : focus).map((area) => <article key={`${area.topic || area.label}-${area.bloomLevel || area.stuckLevel || "focus"}`}>
          <p><strong>{area.whatWentWrong || area.label}</strong></p>
          {area.nextStep && <p>{area.nextStep}</p>}
          {area.stuckLevel && <p>Spend more time at the {area.stuckLevel} level.</p>}
          {(area.whatToStudy || []).map((item) => <p key={item}>{item}</p>)}
        </article>)}
      </div>}
    </section>}
  </>;
}
