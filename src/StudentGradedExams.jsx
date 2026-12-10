import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, LockKeyhole } from "lucide-react";
import { api } from "./api.js";
import { ExamDesk } from "./StudentQuestionAssignment.jsx";
import FacePresenceStatus from "./FacePresenceStatus.jsx";
import { blockPageCapture, lockCaptureKeys, requestCloseOtherTabs, setExamSessionActive, subscribeSiteTabs } from "./examLock.js";

const examIdFromPath = () => window.location.pathname.match(/^\/dashboard\/exams\/([^/]+)$/)?.[1] ?? null;
const secondsLeft = (deadlineAt) => Math.max(0, Math.ceil((new Date(deadlineAt).getTime() - Date.now()) / 1000));

export default function StudentGradedExams({ onDashboard, studentEmail, embedded = false }) {
  const [examId, setExamId] = useState(examIdFromPath);
  const [exams, setExams] = useState([]);
  const [exam, setExam] = useState(null);
  const [attempt, setAttempt] = useState(null);
  const [acknowledged, setAcknowledged] = useState(false);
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
    if (attempt?.status === "active" && state.peerCount > 0) setOtherTab(true);
  }), [attempt?.status]);
  useEffect(() => {
    const running = attempt?.status === "active";
    setExamSessionActive(running);
    return () => setExamSessionActive(false);
  }, [attempt?.status]);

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
    setSaveNotice("");
  }
  function back() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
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
      if (peerTabs > 0) {
        requestCloseOtherTabs();
        throw new Error("Close the other EcoGyaan tab before starting. This page cannot close tabs on other websites.");
      }
      if (exam.campusNetworkRequired && (!mediaReady || mediaStream.current?.getTracks().some((track) => track.readyState !== "live"))) {
        throw new Error("Enable a working camera and microphone before starting the exam.");
      }
      if (exam.campusNetworkRequired && presence === "not-visible") throw new Error("Uncover the camera and wait until your face is in view.");
      if (exam.campusNetworkRequired && detectorReady && presence !== "present") throw new Error("Wait until one face is in the camera view, then start.");
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        setFullscreenOn(true);
      }
      const data = await api(`/api/graded-exams/${encodeURIComponent(examId)}/start`, { method: "POST", body: "{}" });
      setAttempt(data.attempt); setSaveNotice("");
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
      if (exam?.campusNetworkRequired && !mediaReady) await enableMedia();
      await document.documentElement.requestFullscreen();
      setFullscreenOn(true);
      if (peerTabs > 0) {
        setError("Close the other EcoGyaan tab first.");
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
      {loading && <section className="assignment-session-card"><p>Loading exams…</p></section>}
      {error && <div className="teacher-message is-error" role="alert"><span>{error}</span><button type="button" onClick={refresh}>Retry status</button></div>}
      {!loading && !examId && <section className="assignment-session-card graded-exams-overview">{!embedded && <p className="assignment-session-by">Graded assessments</p>}<h2>Your exams</h2><p className="graded-exams-description">These exams are separate from practice assignments. Your teacher will confirm whether any exam carries course marks.</p>{exams.length === 0 && <p>No exams are assigned to your account.</p>}<div className="graded-exam-list">{exams.map((item) => <article key={item.examId}><div><strong>{item.title}</strong><span>{item.campusNetworkRequired ? "Proctored · " : ""}{item.questionCount} questions · {item.totalMarks} marks</span><small>Opens {new Date(item.opensAt).toLocaleString()}</small></div><button type="button" onClick={() => openExam(item.examId)} aria-label={`Start ${item.title}`}>Start a test <ArrowRight size={16} /></button></article>)}</div></section>}
      {!loading && exam && !attempt && <section className="assignment-session-card assignment-session-intro"><p className="assignment-session-by">{exam.campusNetworkRequired ? "Proctored exam" : "Graded exam"} · {exam.questionCount} questions · {exam.totalMarks} marks</p><h1>{exam.title}</h1><p>{exam.instructions}</p><div className="assignment-session-rule"><LockKeyhole size={20} /><span>{exam.campusNetworkRequired && "Connect through the approved network. "}Close every other browser tab before starting. Other EcoGyaan tabs must be closed; this page cannot close tabs on other websites. The exam stays fullscreen. Screenshot keys and screen sharing from this page are blocked. Covering the camera, leaving the window, or exiting fullscreen is recorded, and the exam submits automatically after three warnings.</span></div><p>Available {new Date(exam.opensAt).toLocaleString()} to {new Date(exam.closesAt).toLocaleString()}.</p>{peerTabs > 0 && <p className="teacher-message is-error" role="alert">Another EcoGyaan tab is open. Close it to start. <button type="button" onClick={requestCloseOtherTabs}>Ask that tab to close</button></p>}{exam.campusNetworkRequired && <div className="graded-exam-media"><strong>Camera and microphone</strong><p>Turn both devices on and keep your face in view. Covering the camera raises an alert and is recorded. The check stays on this device: it does not identify you, record media, or upload audio or video.</p><button type="button" onClick={enableMedia}>{mediaReady ? "Reconnect devices" : "Turn on camera and microphone"}</button>{mediaError && <p role="alert">{mediaError}</p>}<video ref={attachVideo} autoPlay muted playsInline aria-label="Your camera preview" />{mediaReady && <FacePresenceStatus videoRef={videoPreview} active onChange={onPresence} />}</div>}<label className="graded-exam-ack"><input type="checkbox" checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} /> I have read the exam rules and understand that the timer continues if I leave this page.</label><button className="dashboard-new" type="button" onClick={start} disabled={!acknowledged || busy || peerTabs > 0 || (exam.campusNetworkRequired && (!mediaReady || presence === "not-visible" || (detectorReady && presence !== "present"))) || Date.now() < new Date(exam.opensAt).getTime() || Date.now() >= new Date(exam.closesAt).getTime()}>{busy ? "Starting…" : Date.now() < new Date(exam.opensAt).getTime() ? "Opens later" : Date.now() >= new Date(exam.closesAt).getTime() ? "Exam closed" : "Start exam"}<ArrowRight size={17} /></button></section>}
      {!loading && exam && attempt?.status === "active" && <ExamDesk assignment={exam} attempt={attempt} studentEmail={studentEmail} remaining={remaining} busy={busy} blocked={otherTab || focusBlocked || captureBlocked || faceHold || !fullscreenOn || (exam.campusNetworkRequired && !mediaReady)} otherTab={otherTab} focusBlocked={focusBlocked} faceBlocked={faceHold} captureBlocked={captureBlocked} mediaNeeded={exam.campusNetworkRequired && !mediaReady} camera={exam.campusNetworkRequired ? <div className="graded-exam-media exam-camera-pip"><strong>{mediaReady ? "Camera on · Microphone on" : "Camera needs access"}</strong>{!mediaReady && <button type="button" onClick={enableMedia}>Turn on camera and microphone</button>}{mediaError && <p role="alert">{mediaError}</p>}<video ref={attachVideo} autoPlay muted playsInline aria-label="Your camera preview" />{mediaReady && <FacePresenceStatus videoRef={videoPreview} active onChange={onPresence} />}</div> : null} warningCount={attempt.warningCount ?? 0} warningMax={3} autoSubmit onSave={saveExam} onBlock={blockExamAction} onAcknowledge={refresh} onReturn={returnToExam} />}
      {!loading && exam && attempt && attempt.status !== "active" && <section className="assignment-session-card"><p className="assignment-session-by">Attempt {attempt.status}</p><h1>{exam.title}</h1><p>Your answers are saved. Marks and answer keys remain hidden until your institution reviews and releases them.</p><p>{attempt.answeredCount} of {attempt.total} questions answered.</p><button className="dashboard-new" type="button" onClick={back}>Back to exams <ArrowRight size={17} /></button></section>}
    </div>
  </section>;
}
