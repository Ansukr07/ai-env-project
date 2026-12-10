import Skeleton from "./Skeleton.jsx";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Clock3 } from "lucide-react";
import { api } from "./api.js";
import { clockSkewMs, remainingSeconds } from "./assignmentTime.js";
import ProctoredCamera from "./ProctoredCamera.jsx";
import { useExamMedia } from "./useExamMedia.js";
import { blockPageCapture, isCaptureKey, lockCaptureKeys, requestCloseOtherTabs, setExamSessionActive, subscribeSiteTabs } from "./examLock.js";

export function CloseTabsNotice({ openCount }) {
  const stillOpen = openCount > 0;
  return <div className={`exam-close-tabs${stillOpen ? " is-waiting" : " is-clear"}`} role="status">
    <h2>Close all other tabs</h2>
    <p>Close every other browser tab. The test starts only after those tabs are closed.</p>
    <p>{stillOpen ? `${openCount} other tab${openCount === 1 ? " is" : "s are"} still open.` : "Other tabs are closed."}</p>
  </div>;
}

function ProctorGate({ otherTab, focusBlocked, mediaNeeded, faceBlocked = false, captureBlocked = false, warningCount, warningMax, onReturn }) {
  const title = otherTab ? "Close all other tabs" : faceBlocked ? "Camera covered" : captureBlocked ? "Screenshot blocked" : focusBlocked ? "You left the exam window" : mediaNeeded ? "Camera or microphone disconnected" : "Fullscreen is required";
  const body = otherTab
    ? "Close every other browser tab. The test continues only after those tabs are closed."
    : faceBlocked
      ? `The camera cannot see a face. Uncover the lens and look at it. This is warning ${warningCount} of ${warningMax}.`
      : captureBlocked
        ? "Screenshot and screen-share shortcuts are blocked in this window. The attempt was recorded."
        : focusBlocked
          ? `Leaving the exam was recorded. This is warning ${warningCount} of ${warningMax}.`
          : mediaNeeded
            ? "Reconnect both devices to continue. This does not count as a proctoring warning."
            : "The question stays hidden until the exam is fullscreen again.";
  const label = faceBlocked ? "My face is back in view" : mediaNeeded ? "Reconnect devices" : "Return to the exam";
  return <div className="proctor-gate" role="alertdialog" aria-modal="true" aria-labelledby="proctor-gate-title"><section><h2 id="proctor-gate-title">{title}</h2><p>{body}</p><button type="button" className="dashboard-new" onClick={onReturn}>{label}</button></section></div>;
}

export function ExamDesk({ assignment, attempt, studentEmail, remaining, busy, blocked, otherTab, focusBlocked, mediaNeeded = false, faceBlocked = false, captureBlocked = false, camera = null, warningCount, warningMax, autoSubmit, onSave, onBlock, onAcknowledge, onReturn }) {
  const [confirming, setConfirming] = useState(false);
  const question = attempt.questions[attempt.index];
  const selected = attempt.answers?.[attempt.index] ?? null;
  const marked = Boolean(attempt.marked?.[attempt.index]);
  const answeredCount = attempt.answers.filter((item) => item !== null && item !== undefined).length;
  const markedCount = attempt.marked.filter(Boolean).length;
  const skippedCount = attempt.visited.filter((seen, index) => seen && index !== attempt.index && attempt.answers[index] == null).length;
  function go(index, extra = {}) {
    onSave({ questionId: question.questionId, selected, marked, index, ...extra });
  }
  return <section className="exam-shell" aria-label={`Question ${attempt.index + 1} of ${attempt.total}`} onCopy={(event) => onBlock(event, "copy_attempt")} onCut={(event) => onBlock(event, "copy_attempt")} onPaste={(event) => onBlock(event, "paste_attempt")} onContextMenu={(event) => onBlock(event, "context_menu")}>
    <header className="exam-topbar">
      <div><p>Proctored exam</p><strong>{assignment.title}</strong></div>
      <div className={`exam-clock${remaining <= 60 ? " is-urgent" : ""}`} role="timer" aria-label={`${formatTime(remaining)} remaining`}><Clock3 size={18} /><span>{formatTime(remaining)}</span><small>exam time left</small></div>
      <div className="exam-candidate"><span>{studentEmail || "Signed-in student"}</span><small>Proctoring warnings: {warningCount} / {warningMax}{autoSubmit ? " · auto-submit at the limit" : ""}</small></div>
      <button type="button" className="exam-end" onClick={() => setConfirming(true)} disabled={busy || blocked}>End test</button>
    </header>
    <div className="exam-body">
      <div className="exam-main">
        <div className="exam-main-bar"><span>Question {attempt.index + 1} of {attempt.total}</span><button type="button" className={marked ? "is-on" : ""} onClick={() => go(attempt.index, { marked: !marked })} disabled={busy || blocked}>{marked ? "Marked for review" : "Mark for review"}</button></div>
        <h1>{question.prompt}</h1>
        <div className="exam-watermark" aria-hidden="true">{Array.from({ length: 9 }, (_, index) => <span key={index}>{studentEmail || "Signed-in student"}</span>)}</div>
        <div className="assignment-session-options" role="radiogroup" aria-label="Answer choices">{question.options.map((option, index) => <label key={index} className={selected === index ? "is-selected" : ""}><input type="radio" name="exam-answer" checked={selected === index} onChange={() => onSave({ questionId: question.questionId, selected: index, marked, index: attempt.index })} disabled={busy || blocked} /><span>{String.fromCharCode(65 + index)}</span>{option}</label>)}</div>
        <div className="exam-nav">
          <div className="exam-nav-group">
            <button type="button" onClick={() => go(Math.max(0, attempt.index - 1))} disabled={busy || blocked || attempt.index === 0}><ArrowLeft size={16} /> Previous</button>
            <button type="button" onClick={() => go(attempt.index, { clear: true, selected: null })} disabled={busy || blocked || selected === null}>Clear response</button>
            <button type="button" onClick={() => { const next = Math.min(attempt.total - 1, attempt.index + 1); if (next === attempt.index) setConfirming(true); else go(next, selected == null ? { selected: null } : {}); }} disabled={busy || blocked}>Skip question</button>
          </div>
          <button type="button" className="exam-next" onClick={() => attempt.index === attempt.total - 1 ? setConfirming(true) : go(attempt.index + 1)} disabled={busy || blocked}>{attempt.index === attempt.total - 1 ? "Review & submit" : "Save & next"} <ArrowRight size={16} /></button>
        </div>
      </div>
      <aside className="exam-palette" aria-label="Question palette">
        {camera}
        <h2>Questions</h2>
        <p>{answeredCount} answered · {skippedCount} skipped · {markedCount} marked</p>
        <div className="exam-grid">{attempt.questions.map((item, index) => {
          const status = ["exam-q", attempt.index === index ? "is-current" : "", attempt.marked?.[index] ? "is-marked" : "", attempt.answers?.[index] != null ? "is-answered" : "", index !== attempt.index && attempt.visited?.[index] && attempt.answers?.[index] == null ? "is-seen" : ""].filter(Boolean).join(" ");
          return <button key={item.questionId} type="button" className={status} aria-label={`Question ${index + 1}`} aria-current={attempt.index === index ? "true" : undefined} onClick={() => go(index)} disabled={busy || blocked}>{index + 1}</button>;
        })}</div>
        <ul className="exam-legend"><li><i className="is-answered" /> Answered</li><li><i className="is-seen" /> Skipped</li><li><i className="is-marked" /> Marked</li><li><i /> Not seen</li></ul>
        <button type="button" className="exam-ack" onClick={onAcknowledge}>I am still here</button>
      </aside>
    </div>
    {blocked && <ProctorGate otherTab={otherTab} focusBlocked={focusBlocked} mediaNeeded={mediaNeeded} faceBlocked={faceBlocked} captureBlocked={captureBlocked} warningCount={warningCount} warningMax={warningMax} onReturn={onReturn} />}
    {confirming && <div className="proctor-gate" role="alertdialog" aria-modal="true" aria-labelledby="exam-submit-title"><section><h2 id="exam-submit-title">Submit this exam?</h2><p>{answeredCount} of {attempt.total} questions have an answer. Unanswered questions are scored as skipped. You cannot change answers after you submit.</p><div className="exam-confirm-actions"><button type="button" onClick={() => setConfirming(false)}>Keep working</button><button type="button" className="dashboard-new" onClick={() => { setConfirming(false); go(attempt.index, { submit: true }); }} disabled={busy}>Submit exam</button></div></section></div>}
  </section>;
}
const request = api;

function formatTime(seconds) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export default function StudentQuestionAssignment({ postId, studentEmail, onClose, onSubmitted }) {
  const media = useExamMedia();
  const [assignment, setAssignment] = useState(null);
  const [attempt, setAttempt] = useState(null);
  const [results, setResults] = useState(null);
  const [summary, setSummary] = useState(null);
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now());
  const [fullscreenOn, setFullscreenOn] = useState(false);
  const [focusBlocked, setFocusBlocked] = useState(false);
  const [otherTab, setOtherTab] = useState(false);
  const [peerTabs, setPeerTabs] = useState(0);
  const [presence, setPresence] = useState("uncertain");
  const [detectorReady, setDetectorReady] = useState(false);
  const [faceHold, setFaceHold] = useState(false);
  const [captureBlocked, setCaptureBlocked] = useState(false);
  const presenceRef = useRef("uncertain");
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
  useEffect(() => { if (!secure || results) media.stop(); }, [secure, results, media.stop]);
  useEffect(() => { media.stop(); }, [postId, media.stop]);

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

  const examRunning = Boolean(secure && attempt && !results);
  useEffect(() => {
    if (!examRunning) return undefined;
    if (!navigator.locks?.request) return undefined;
    let release = () => {};
    let stopped = false;
    navigator.locks.request(`ecogyaan-exam-${postId}`, { ifAvailable: true }, (lock) => {
      if (stopped) return undefined;
      if (!lock) {
        setOtherTab(true);
        enqueue("multi_tab_suspect");
        return undefined;
      }
      return new Promise((resolve) => { release = resolve; });
    }).catch(() => {});
    return () => { stopped = true; release(); };
  }, [examRunning, postId]);

  useEffect(() => {
    if (!attempt || results) return undefined;
    let hiddenAt = 0;
    const restore = async () => {
      const hiddenMs = hiddenAt ? Date.now() - hiddenAt : 0;
      hiddenAt = 0;
      if (secure && hiddenMs >= 1500 && Date.now() >= ackUntil.current) {
        enqueue("focus_lost", { hiddenMs });
        setFocusBlocked(true);
      }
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
      const active = Boolean(document.fullscreenElement);
      setFullscreenOn(active);
      if (active) sawFullscreen.current = true;
      else if (sawFullscreen.current) enqueue("fullscreen_exit");
    };
    const onKey = (event) => {
      if (!secure) return;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && ["c", "x"].includes(key)) {
        event.preventDefault();
        enqueue("copy_attempt");
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", onPageShow);
    document.addEventListener("fullscreenchange", onFullscreen);
    window.addEventListener("keydown", onKey);
    setFullscreenOn(Boolean(document.fullscreenElement));
    const releaseCapture = secure ? blockPageCapture((kind) => {
      enqueue(kind === "print" ? "print_attempt" : kind === "screen" ? "screen_capture_attempt" : "screenshot_attempt");
      setCaptureBlocked(true);
    }) : () => {};
    if (secure) void lockCaptureKeys();
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", onPageShow);
      document.removeEventListener("fullscreenchange", onFullscreen);
      window.removeEventListener("keydown", onKey);
      releaseCapture();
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

  async function enterFullscreen() {
    const node = shellRef.current;
    if (!node?.requestFullscreen) {
      enqueue("fullscreen_denied", { reason: "unsupported" });
      setError("This browser cannot lock the exam to fullscreen.");
      return false;
    }
    try {
      await node.requestFullscreen();
      sawFullscreen.current = true;
      setFullscreenOn(true);
      return true;
    } catch {
      enqueue("fullscreen_denied", { reason: "denied" });
      setError("Allow fullscreen to take this proctored exam.");
      return false;
    }
  }
  function onPresence(next) {
    const previous = presenceRef.current;
    presenceRef.current = next.state;
    setPresence(next.state);
    setDetectorReady(Boolean(next.detectorReady));
    if (secure && attemptRef.current && !results && next.state === "not-visible" && previous !== "not-visible") {
      enqueue("camera_covered");
      setFaceHold(true);
    }
  }
  async function start() {
    setBusy(true); setError("");
    try {
      if (secure && peerTabs > 0) { setError("Close all other tabs. The test starts only after they are closed."); requestCloseOtherTabs(); return; }
      if (secure && !media.ready) { setError("Turn on a working camera and microphone before starting this proctored exam."); return; }
      if (secure && presence === "not-visible") { setError("Uncover the camera and wait until your face is in view."); return; }
      if (secure && detectorReady && presence !== "present") { setError("Wait until one face is in the camera view, then start."); return; }
      if (secure && integrity.requireFullscreen) {
        const locked = await enterFullscreen();
        if (!locked) return;
      }
      applyState(await api(`/api/student/assignments/${encodeURIComponent(postId)}/start`, { method: "POST" }));
    } catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }
  async function saveExam(body) {
    if (gate.current || !attemptRef.current) return;
    setBusy(true); setError("");
    try {
      applyState(await api(`/api/student/assignments/${encodeURIComponent(postId)}/answer`, { method: "POST", body }));
    } catch (reason) {
      setError(reason.message);
      if (reason.status === 409) { try { applyState(await api(`/api/student/assignments/${encodeURIComponent(postId)}`)); } catch { /* Keep the error. */ } }
    } finally { setBusy(false); }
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
  async function returnToExam() {
    if (secure && presenceRef.current === "not-visible") {
      setError("Uncover the camera and wait until your face is in view.");
      return;
    }
    if (peerTabs > 0) {
      requestCloseOtherTabs();
      setError("Close all other tabs. The test continues only after they are closed.");
      return;
    }
    if (secure && !media.ready && !(await media.enable())) return;
    setOtherTab(false);
    setFocusBlocked(false);
    setFaceHold(false);
    setCaptureBlocked(false);
    if (integrity.requireFullscreen && !document.fullscreenElement) await enterFullscreen();
    if (secure) void lockCaptureKeys();
  }
  function acknowledge() {
    ackUntil.current = Date.now() + 30000;
    enqueue("accessibility_ack", { reason: "still-here" });
    void flushIntegrity();
  }

  useEffect(() => subscribeSiteTabs((state) => {
    setPeerTabs(state.peerCount);
    if (state.peerCount > 0 && (secure && !results)) requestCloseOtherTabs();
    if (secure && attempt && !results && state.peerCount > 0) setOtherTab(true);
  }), [secure, attempt, results]);
  useEffect(() => { setExamSessionActive(Boolean(secure && !results)); return () => setExamSessionActive(false); }, [secure, results]);

  const warningCount = summary?.warningCount || 0;
  const warningMax = integrity.maxFocusLossWarnings || 3;
  const limits = assignment?.timeLimitsSeconds || [];
  const fullscreenRequired = secure && integrity.requireFullscreen && !fullscreenOn;
  const faceBlocked = Boolean(secure && faceHold);
  const proctorBlocked = Boolean(attempt && !results && (otherTab || focusBlocked || fullscreenRequired || faceBlocked || captureBlocked || (secure && !media.ready)));
  const camera = secure ? <ProctoredCamera media={media} active={Boolean(attempt && !results)} onPresence={onPresence} pip={Boolean(attempt && !results)} /> : null;

  return <main id="main-content" className={`assignment-session-page${secure ? " is-secure" : ""}`} ref={shellRef}>
    <div className="assignment-session-wrap">
      <button type="button" className="assignment-session-back" onClick={() => { media.stop(); onClose(); }}><ArrowLeft size={17} /> Back to assignments</button>
      {loading && <div className="assignment-session-card"><Skeleton label="Opening assignment" variant="page" rows={4} /></div>}
      {error && <div className="teacher-message is-error" role="alert"><span>{error}</span><button type="button" onClick={() => reloadProgress()} disabled={busy}>Retry</button></div>}
      {assignment && !attempt && !results && <section className="assignment-session-card assignment-session-intro"><p className="assignment-session-by">{assignment.teacher} · {assignment.questionCount} questions</p><h1>{assignment.title}</h1><p>{assignment.body}</p><div className="assignment-session-rule"><Clock3 size={20} /><span>{secure ? "One exam timer covers every question. You can move between questions, change an answer, and mark one for review. Unanswered questions are skipped when you submit or when time runs out." : `${limits.length ? `${Math.min(...limits)}${Math.min(...limits) === Math.max(...limits) ? "" : `–${Math.max(...limits)}`} seconds per question. ` : ""}The timer starts when each question opens and continues if you leave this page. Unanswered questions count as skipped when time runs out.`}</span></div>{secure && <CloseTabsNotice openCount={peerTabs} />}{secure && <p className="assignment-integrity-note">The test stays on this tab. Screenshot keys and screen sharing from this page are blocked, and leaving the window or covering the camera is recorded.{integrity.autoSubmitOnMaxViolations ? ` After ${warningMax} warnings the exam is submitted automatically.` : " Your teacher can review these signals."}</p>}{secure && !attempt && camera}<button className="dashboard-new" onClick={start} disabled={busy || (secure && (!media.ready || peerTabs > 0 || presence === "not-visible" || (detectorReady && presence !== "present")))}>{busy ? "Starting…" : secure ? (peerTabs > 0 ? "Close other tabs to start" : "Enter fullscreen and start") : "Start new assignment"}<ArrowRight size={17} /></button></section>}
      {assignment && attempt?.mode === "exam" && !results && <ExamDesk assignment={assignment} attempt={attempt} studentEmail={studentEmail} remaining={remaining} busy={busy || gate.current} blocked={proctorBlocked} otherTab={otherTab} focusBlocked={focusBlocked} mediaNeeded={secure && !media.ready} faceBlocked={faceBlocked} captureBlocked={captureBlocked} camera={camera} warningCount={warningCount} warningMax={warningMax} autoSubmit={integrity.autoSubmitOnMaxViolations} onSave={saveExam} onBlock={blockEvent} onAcknowledge={acknowledge} onReturn={returnToExam} />}
      {assignment && attempt && attempt.mode !== "exam" && <section className={`assignment-session-card assignment-session-question${secure ? " is-secure" : ""}`} aria-label={`Question ${attempt.index + 1} of ${attempt.total}`} onCopy={(event) => blockEvent(event, "copy_attempt")} onCut={(event) => blockEvent(event, "copy_attempt")} onPaste={(event) => blockEvent(event, "paste_attempt")} onContextMenu={(event) => blockEvent(event, "context_menu")}>
        {secure && integrity.watermark !== false && <div className="assignment-session-watermark" aria-hidden="true">{Array.from({ length: 9 }, (_, index) => <span key={index}>{studentEmail || "Signed-in student"}</span>)}</div>}
        {secure && <div className="assignment-integrity-banner" role="status"><span>Proctoring warnings: {warningCount} of {warningMax}.{integrity.autoSubmitOnMaxViolations ? " The exam submits automatically at the limit." : ""}</span><button type="button" onClick={acknowledge}>I am still here</button></div>}
        {secure && camera}
        {proctorBlocked && <ProctorGate otherTab={otherTab} focusBlocked={focusBlocked} mediaNeeded={secure && !media.ready} faceBlocked={faceBlocked} captureBlocked={captureBlocked} warningCount={warningCount} warningMax={warningMax} onReturn={returnToExam} />}
        <div className="assignment-session-meta"><span>{assignment.title}</span><strong>Question {attempt.index + 1} of {attempt.total}</strong></div>
        <div className="assignment-session-progress" role="progressbar" aria-label="Assignment progress" aria-valuenow={attempt.index} aria-valuemin={0} aria-valuemax={attempt.total}><span style={{ width: `${attempt.index / attempt.total * 100}%` }} /></div>
        <div className={`assignment-session-timer${remaining <= 10 ? " is-urgent" : ""}`} role="timer" aria-label={`${remaining} seconds remaining`}><Clock3 size={18} /><strong>{formatTime(remaining)}</strong><span>remaining for this question</span></div>
        <h1>{attempt.question.prompt}</h1>
        <div className="assignment-session-options" role="radiogroup" aria-label="Answer choices">{attempt.question.options.map((option, index) => <label key={index} className={selected === index ? "is-selected" : ""}><input type="radio" name="assignment-answer" checked={selected === index} onChange={() => setSelected(index)} disabled={busy || gate.current || proctorBlocked} /><span>{String.fromCharCode(65 + index)}</span>{option}</label>)}</div>
        <div className="assignment-session-actions"><p>Answers are saved as you move on. You cannot return to an earlier question.</p><button className="dashboard-new" type="button" onClick={() => answer(selected)} disabled={selected === null || busy || gate.current || proctorBlocked || remaining === 0}>{busy ? "Saving…" : attempt.index === attempt.total - 1 ? "Submit assignment" : "Save & next"}<ArrowRight size={17} /></button></div>
      </section>}
      {assignment && results && <section className="assignment-session-card assignment-session-results"><p className="assignment-session-by">Assignment submitted</p><h1>{assignment.title}</h1><strong className="assignment-session-score">{results.score} / {results.total} correct</strong><p>{results.revealed === false ? "Your score is saved. Answer keys stay hidden until the reveal time your teacher set." : "Your answers and explanations are saved to your account."}</p>{(results.aiInsight?.advisory || results.aiInsight?.weakAreas?.length > 0) && <div className="bloom-advice" aria-labelledby="assignment-advice-title"><h2 id="assignment-advice-title">What to focus on</h2><p>This note uses your scored answers. It is a study hint, not a grade.</p>{results.aiInsight.advisory && <p><strong>{results.aiInsight.advisory.summary}</strong></p>}{(results.aiInsight.advisory?.weakAreas?.length ? results.aiInsight.advisory.weakAreas : results.aiInsight.weakAreas).map((area) => <article key={`${area.topic || area.label}-${area.bloomLevel || area.stuckLevel || "focus"}`}><p><strong>{area.whatWentWrong || area.label}</strong></p>{area.nextStep && <p>{area.nextStep}</p>}{area.stuckLevel && <p>Spend more time at the {area.stuckLevel} level.</p>}{(area.whatToStudy || []).map((item) => <p key={item}>{item}</p>)}</article>)}</div>}<div className="assignment-session-review">{results.items.map((item, index) => <article key={item.questionId}><span>Question {index + 1} · {item.correct == null ? "Submitted" : item.selected === null ? "Time expired or skipped" : item.selected === item.correct ? "Correct" : "Needs review"}</span><h2>{item.prompt}</h2><p>Your answer: {item.selected === null ? "No answer" : item.options[item.selected]}</p>{item.correct == null ? <p>The answer key is hidden until your teacher’s reveal time.</p> : <><p>Correct answer: {item.options[item.correct]}</p><small>{item.explanation}</small></>}</article>)}</div><button className="dashboard-new" onClick={onClose}>Back to assignments <ArrowRight size={17} /></button></section>}
    </div>
  </main>;
}
