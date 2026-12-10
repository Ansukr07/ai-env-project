import Skeleton from "./Skeleton.jsx";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, LockKeyhole } from "lucide-react";
import { api } from "./api.js";
import { ExamDesk } from "./StudentQuestionAssignment.jsx";
import FacePresenceStatus from "./FacePresenceStatus.jsx";
import { blockPageCapture, lockCaptureKeys, requestCloseOtherTabs, setExamSessionActive, subscribeSiteTabs } from "./examLock.js";
import { closeBrowserTabs, countBrowserTabs } from "./browserTabCheck.js";

const examIdFromPath = () => window.location.pathname.match(/^\/dashboard\/exams\/([^/]+)$/)?.[1] ?? null;
const secondsLeft = (deadlineAt) => Math.max(0, Math.ceil((new Date(deadlineAt).getTime() - Date.now()) / 1000));

export default function StudentGradedExams({ onDashboard, studentEmail, embedded = false }) {
  const [examId, setExamId] = useState(examIdFromPath);
  const [exams, setExams] = useState([]);
  const [exam, setExam] = useState(null);
  const [attempt, setAttempt] = useState(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [setupStep, setSetupStep] = useState(1);
  const [remaining, setRemaining] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saveNotice, setSaveNotice] = useState("");
  const [focusBlocked, setFocusBlocked] = useState(false);
  const [fullscreenOn, setFullscreenOn] = useState(Boolean(document.fullscreenElement));
  const lastIncidentAt = useRef(0);
  const mediaStream = useRef(null);
  const videoPreview = useRef(null);
  const attachVideo = useCallback((node) => { videoPreview.current = node; if (node) node.srcObject = mediaStream.current; }, []);
  const [mediaReady, setMediaReady] = useState(false);
  const [mediaError, setMediaError] = useState("");
  const [otherTab, setOtherTab] = useState(false);
  const [peerTabs, setPeerTabs] = useState(0);
  const [browserTabs, setBrowserTabs] = useState({ status: "checking", count: null });
  const [presence, setPresence] = useState("uncertain");
  const [detectorReady, setDetectorReady] = useState(false);
  const [faceHold, setFaceHold] = useState(false);
  const [captureBlocked, setCaptureBlocked] = useState(false);
  const presenceRef = useRef("uncertain");

  function stopMedia() {
    mediaStream.current?.getTracks().forEach((track) => track.stop());
    mediaStream.current = null;
    setMediaReady(false);
  }
  async function enableMedia() {
    setMediaError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setMediaError("Camera and microphone access requires a secure browser connection (HTTPS or localhost).");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      stopMedia();
      mediaStream.current = stream;
      stream.getTracks().forEach((track) => { track.onended = () => { setMediaReady(false); setMediaError("A camera or microphone disconnected. Enable both devices again."); }; });
      setMediaReady(true);
    } catch {
      setMediaError("Allow camera and microphone access in your browser, then try again.");
    }
  }
  useEffect(() => {
    if (videoPreview.current) videoPreview.current.srcObject = mediaReady ? mediaStream.current : null;
  }, [mediaReady, attempt?.status]);
  useEffect(() => {
    if (!examId || (attempt && attempt.status !== "active")) stopMedia();
  }, [examId, attempt?.status]);
  useEffect(() => () => { mediaStream.current?.getTracks().forEach((track) => track.stop()); }, []);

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
      if (examId) { setExam(data.exam); setAttempt(data.attempt); }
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
    const record = (kind) => {
      if (Date.now() - lastIncidentAt.current < 1200) return;
      lastIncidentAt.current = Date.now();
      api(`/api/graded-exams/${encodeURIComponent(examId)}/incident`, { method: "POST", body: JSON.stringify({ kind }) })
        .then((data) => { if (data.attempt) setAttempt(data.attempt); }).catch(() => {});
    };
    const onVisibility = () => { if (document.visibilityState === "hidden") { record("visibility-hidden"); setFocusBlocked(true); } };
    const onBlur = () => { record("focus-lost"); setFocusBlocked(true); };
    const onFullscreen = () => { const active = Boolean(document.fullscreenElement); setFullscreenOn(active); if (!active) record("fullscreen-exit"); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    document.addEventListener("fullscreenchange", onFullscreen);
    const releaseCapture = blockPageCapture((kind) => {
      const mapped = kind === "print" ? "print-attempt" : kind === "screen" ? "screen-capture-attempt" : "screenshot-attempt";
      record(mapped);
      setCaptureBlocked(true);
    });
    void lockCaptureKeys();
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("fullscreenchange", onFullscreen);
      releaseCapture();
    };
  }, [attempt?.status, examId]);
  useEffect(() => subscribeSiteTabs((state) => {
    setPeerTabs(state.peerCount);
    if (examId && state.peerCount > 0) requestCloseOtherTabs();
    if (attempt?.status === "active" && state.peerCount > 0) setOtherTab(true);
  }), [attempt?.status, examId]);
  useEffect(() => {
    if (!examId || attempt?.status === "submitted" || attempt?.status === "expired") return undefined;
    let active = true;
    const check = () => countBrowserTabs().then((result) => { if (active) setBrowserTabs(result); });
    void check();
    const timer = window.setInterval(check, 3000);
    return () => { active = false; window.clearInterval(timer); };
  }, [examId, attempt?.status]);
  useEffect(() => {
    const holding = Boolean(examId && attempt?.status !== "submitted" && attempt?.status !== "expired");
    setExamSessionActive(holding);
    return () => setExamSessionActive(false);
  }, [examId, attempt?.status]);

  async function openExam(id) {
    setError("");
    try {
      await document.documentElement.requestFullscreen();
      setFullscreenOn(true);
    } catch {
      setError("Fullscreen is required to view the exam rules. Allow fullscreen and try again.");
      return;
    }
    window.history.pushState({}, "", `/dashboard/exams/${encodeURIComponent(id)}`);
    setExamId(id);
    setAcknowledged(false);
    setSetupStep(1);
    setSaveNotice("");
  }
  function back() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    window.history.pushState({}, "", "/dashboard/exams");
    setExamId(null);
    setAcknowledged(false);
    setSetupStep(1);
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
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        setFullscreenOn(true);
      }
      const tabs = await countBrowserTabs();
      setBrowserTabs(tabs);
      if (tabs.status !== "ready") throw new Error("The browser tab check extension is unavailable. Install or enable it before starting.");
      if (tabs.count > 0) throw new Error(`Close the ${tabs.count} other browser tab${tabs.count === 1 ? "" : "s"} before starting.`);
      if (peerTabs > 0) {
        requestCloseOtherTabs();
        throw new Error("Close all other tabs. The test starts only after they are closed.");
      }
      if (exam.campusNetworkRequired && (!mediaReady || mediaStream.current?.getTracks().some((track) => track.readyState !== "live"))) {
        throw new Error("Enable a working camera and microphone before starting the exam.");
      }
      if (exam.campusNetworkRequired && presence === "not-visible") throw new Error("Uncover the camera and wait until your face is in view.");
      if (exam.campusNetworkRequired && detectorReady && presence !== "present") throw new Error("Wait until one face is in the camera view, then start.");
      const data = await api(`/api/graded-exams/${encodeURIComponent(examId)}/start`, { method: "POST", body: "{}" });
      setAttempt(data.attempt); setSaveNotice("");
    } catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }
  async function closeDetectedTabs() {
    const count = browserTabs.count;
    if (browserTabs.status !== "ready" || !count) return;
    if (!window.confirm(`Close ${count} other browser tabs? Unsaved work in those tabs may be lost. This action cannot be undone from the exam page.`)) return;
    setBusy(true);
    setError("");
    try {
      const result = await closeBrowserTabs(count);
      if (result.status !== "ready") throw new Error(result.error || "Could not close the tabs. Reload the extension and try again.");
      setBrowserTabs(await countBrowserTabs());
    } catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }
  async function saveExam(body) {
    if (!attempt || busy) return;
    setBusy(true); setError("");
    try {
      const data = await api(`/api/graded-exams/${encodeURIComponent(examId)}/answer`, { method: "POST", body: JSON.stringify(body) });
      setAttempt(data.attempt);
      setSaveNotice(body.submit ? "Exam submitted. Marks remain hidden until review." : "Answer and question status saved.");
    } catch (reason) { setError(`${reason.message} Use Retry status before continuing.`); }
    finally { setBusy(false); }
  }
  function onPresence(next) {
    const previous = presenceRef.current;
    presenceRef.current = next.state;
    setPresence(next.state);
    setDetectorReady(Boolean(next.detectorReady));
    if (attempt?.status === "active" && exam?.campusNetworkRequired && next.state === "not-visible" && previous !== "not-visible") {
      setFaceHold(true);
      api(`/api/graded-exams/${encodeURIComponent(examId)}/incident`, { method: "POST", body: JSON.stringify({ kind: "camera-covered" }) })
        .then((data) => { if (data.attempt) setAttempt(data.attempt); }).catch(() => {});
    }
  }
  async function returnToExam() {
    if (presenceRef.current === "not-visible") {
      setError("Uncover the camera and wait until your face is in view.");
      return;
    }
    try {
      const tabs = await countBrowserTabs();
      setBrowserTabs(tabs);
      if (tabs.status !== "ready" || tabs.count > 0) {
        setError(tabs.status !== "ready" ? "The browser tab check extension is unavailable." : "Close other browser tabs before returning to the exam.");
        return;
      }
      if (exam?.campusNetworkRequired && !mediaReady) await enableMedia();
      await document.documentElement.requestFullscreen();
      setFullscreenOn(true);
      if (peerTabs > 0) {
        setError("Close all other tabs. The test continues only after they are closed.");
        return;
      }
      setOtherTab(false);
      setFocusBlocked(false);
      setFaceHold(false);
      setCaptureBlocked(false);
      void lockCaptureKeys();
    }
    catch { setError("Allow fullscreen to return to the exam."); }
  }
  function blockExamAction(event, kind) {
    event.preventDefault();
    const mappedKind = kind === "paste_attempt" ? "paste-attempt" : kind === "context_menu" ? "context-menu" : "copy-attempt";
    api(`/api/graded-exams/${encodeURIComponent(examId)}/incident`, { method: "POST", body: JSON.stringify({ kind: mappedKind }) })
      .then((data) => { if (data.attempt) setAttempt(data.attempt); }).catch(() => {});
  }
  return <section className={`assignment-session-page${embedded ? " graded-exams-embedded" : ""}${examId ? " has-exam-detail" : ""}`} aria-label="Graded exams">
    <div className="assignment-session-wrap">
      {examId && <button type="button" className="assignment-session-back" onClick={back}><ArrowLeft size={17} /> Exam list</button>}
      {!examId && !embedded && <button type="button" className="assignment-session-back" onClick={onDashboard}><ArrowLeft size={17} /> Back to dashboard</button>}
      {loading && <section className="assignment-session-card"><Skeleton label="Loading exams" variant="card" rows={3} /></section>}
      {error && <div className="teacher-message is-error" role="alert"><span>{error}</span><button type="button" onClick={refresh}>Retry status</button></div>}
      {!loading && !examId && <section className="assignment-session-card graded-exams-overview">{!embedded && <p className="assignment-session-by">Graded assessments</p>}<h2>Your exams</h2><p className="graded-exams-description">These exams are separate from practice assignments. Your teacher will confirm whether any exam carries course marks.</p>{exams.length === 0 && <p>No exams are assigned to your account.</p>}<div className="graded-exam-list">{exams.map((item) => <article key={item.examId}><div><strong>{item.title}</strong><span>{item.campusNetworkRequired ? "Proctored · " : ""}{item.questionCount} questions · {item.totalMarks} marks</span><small>Opens {new Date(item.opensAt).toLocaleString()}</small></div><button type="button" onClick={() => openExam(item.examId)} aria-label={`Start ${item.title}`}>Start a test <ArrowRight size={16} /></button></article>)}</div></section>}
      {!loading && exam && !attempt && <section className="assignment-session-card assignment-session-intro graded-exam-setup" aria-labelledby="exam-setup-title">
        <p className="assignment-session-by">{exam.campusNetworkRequired ? "Proctored exam" : "Graded exam"} · {exam.questionCount} questions · {exam.totalMarks} marks</p>
        <h1 id="exam-setup-title">{exam.title}</h1>
        <nav className="exam-setup-steps" aria-label="Exam setup progress">{["Rules", "Camera & mic", "Close tabs"].map((label, index) => <div key={label} className={setupStep === index + 1 ? "is-current" : setupStep > index + 1 ? "is-done" : ""} aria-current={setupStep === index + 1 ? "step" : undefined}><span>{setupStep > index + 1 ? <Check size={15} /> : index + 1}</span>{label}</div>)}</nav>
        {setupStep === 1 && <div className="exam-setup-content"><h2>Read the exam rules</h2><p>{exam.instructions}</p><div className="assignment-session-rule"><LockKeyhole size={20} /><span>{exam.campusNetworkRequired && "Connect through the approved network. "}The exam stays fullscreen. Screenshot keys and screen sharing from this page are blocked where the browser supports it. Camera coverage and window or fullscreen changes are recorded as review signals; they do not by themselves prove misconduct. The exam submits automatically after three warnings.</span></div><p className="exam-setup-availability">Available {new Date(exam.opensAt).toLocaleString()} to {new Date(exam.closesAt).toLocaleString()}.</p><label className="graded-exam-ack"><input type="checkbox" checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} /> I have read the exam rules and understand that the timer continues if I leave this page.</label><button className="dashboard-new" type="button" onClick={() => setSetupStep(2)} disabled={!acknowledged}>Continue to camera <ArrowRight size={17} /></button></div>}
        {setupStep === 2 && <div className="exam-setup-content"><h2>{exam.campusNetworkRequired ? "Check camera and microphone" : "Ready to start"}</h2>{exam.campusNetworkRequired ? <div className="graded-exam-media"><strong>{mediaReady ? "Devices connected" : "Camera and microphone"}</strong><p>Turn both devices on and keep your face in view. Covering the camera raises a review alert. This check stays on your device: it does not identify you, record media, or upload audio or video.</p><button type="button" onClick={enableMedia}>{mediaReady ? "Reconnect devices" : "Turn on camera and microphone"}</button>{mediaError && <p role="alert">{mediaError}</p>}<video ref={attachVideo} autoPlay muted playsInline aria-label="Your camera preview" />{mediaReady && <FacePresenceStatus videoRef={videoPreview} active onChange={onPresence} />}</div> : <p>Your exam is ready when you are.</p>}{exam.campusNetworkRequired && mediaReady && (presence === "not-visible" || (detectorReady && presence !== "present")) && <p role="status">Wait until one face is in view before continuing.</p>}<div className="exam-setup-actions"><button type="button" className="exam-setup-back" onClick={() => setSetupStep(1)}>Back to rules</button><button className="dashboard-new" type="button" onClick={() => setSetupStep(3)} disabled={busy || (exam.campusNetworkRequired && (!mediaReady || presence === "not-visible" || (detectorReady && presence !== "present")))}>Continue to tabs <ArrowRight size={17} /></button></div></div>}
        {setupStep === 3 && <div className="exam-setup-content"><h2>Close other tabs</h2><p>The EcoGyaan extension checks open tabs in this browser profile. It reports only the count, not tab titles or addresses.</p><p role="status">{browserTabs.status !== "ready" ? "Tab check extension unavailable. Ask your exam administrator to install or enable it." : browserTabs.count > 0 ? `${browserTabs.count} other browser tab${browserTabs.count === 1 ? " is" : "s are"} open. Close them before starting.` : peerTabs > 0 ? "Another EcoGyaan tab is still open. Close it before starting." : "No other browser tabs detected. You can start the exam."}</p><div className="exam-setup-actions"><button type="button" className="exam-setup-back" onClick={() => setSetupStep(2)}>Back to camera</button>{browserTabs.status === "ready" && browserTabs.count > 0 && <button className="dashboard-new" type="button" onClick={closeDetectedTabs} disabled={busy}>Close detected tabs <ArrowRight size={17} /></button>}{browserTabs.status === "ready" && browserTabs.count === 0 && <button className="dashboard-new" type="button" onClick={start} disabled={busy || peerTabs > 0 || !acknowledged || (exam.campusNetworkRequired && (!mediaReady || presence === "not-visible" || (detectorReady && presence !== "present"))) || Date.now() < new Date(exam.opensAt).getTime() || Date.now() >= new Date(exam.closesAt).getTime()}>{busy ? "Starting…" : Date.now() < new Date(exam.opensAt).getTime() ? "Opens later" : Date.now() >= new Date(exam.closesAt).getTime() ? "Exam closed" : "Start exam"}<ArrowRight size={17} /></button>}</div></div>}
      </section>}
      {!loading && exam && attempt?.status === "active" && <ExamDesk assignment={exam} attempt={attempt} studentEmail={studentEmail} remaining={remaining} busy={busy} blocked={otherTab || browserTabs.status !== "ready" || browserTabs.count > 0 || focusBlocked || captureBlocked || faceHold || !fullscreenOn || (exam.campusNetworkRequired && !mediaReady)} otherTab={otherTab || browserTabs.status !== "ready" || browserTabs.count > 0} focusBlocked={focusBlocked} faceBlocked={faceHold} captureBlocked={captureBlocked} mediaNeeded={exam.campusNetworkRequired && !mediaReady} camera={exam.campusNetworkRequired ? <div className="graded-exam-media exam-camera-pip"><strong>{mediaReady ? "Camera on · Microphone on" : "Camera needs access"}</strong>{!mediaReady && <button type="button" onClick={enableMedia}>Turn on camera and microphone</button>}{mediaError && <p role="alert">{mediaError}</p>}<video ref={attachVideo} autoPlay muted playsInline aria-label="Your camera preview" />{mediaReady && <FacePresenceStatus videoRef={videoPreview} active onChange={onPresence} />}</div> : null} warningCount={attempt.warningCount ?? 0} warningMax={3} autoSubmit onSave={saveExam} onBlock={blockExamAction} onAcknowledge={refresh} onReturn={returnToExam} />}
      {!loading && exam && attempt && attempt.status !== "active" && <section className="assignment-session-card graded-exam-complete" aria-labelledby="graded-exam-complete-title">
        <div className="graded-exam-complete-icon" aria-hidden="true"><Check size={25} strokeWidth={2.5} /></div>
        <p className="assignment-session-by">{attempt.status === "expired" ? "Time ended" : "Attempt submitted"}</p>
        <h1 id="graded-exam-complete-title">{exam.title}</h1>
        <p className="graded-exam-complete-message">{attempt.status === "expired" ? "Your exam time ended. Your saved answers have been submitted." : "Your attempt has been submitted. Your saved answers have been recorded."}</p>
        <div className="graded-exam-complete-details">
          <div><span>Questions answered</span><strong>{attempt.answeredCount} <small>of {attempt.total}</small></strong></div>
          <p>{attempt.answeredCount === 0 ? "No answers were recorded for this attempt." : attempt.answeredCount < attempt.total ? `${attempt.total - attempt.answeredCount} ${attempt.total - attempt.answeredCount === 1 ? "question was" : "questions were"} left unanswered.` : "All questions were answered."}</p>
        </div>
        <p className="graded-exam-complete-note">{exam.marksReleased && attempt.score != null ? `Your mark: ${attempt.score} of ${attempt.totalMarks}.` : "Marks and answer keys will remain hidden until your institution reviews and releases them."}</p>
        <button className="dashboard-new" type="button" onClick={back}>Back to exams <ArrowRight size={17} /></button>
      </section>}
    </div>
  </section>;
}
