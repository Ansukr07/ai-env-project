import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, LockKeyhole } from "lucide-react";
import { api } from "./api.js";
import { ExamDesk } from "./StudentQuestionAssignment.jsx";
import FacePresenceStatus from "./FacePresenceStatus.jsx";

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
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("fullscreenchange", onFullscreen);
    };
  }, [attempt?.status, examId]);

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
      if (exam.campusNetworkRequired && (!mediaReady || mediaStream.current?.getTracks().some((track) => track.readyState !== "live"))) {
        throw new Error("Enable a working camera and microphone before starting the exam.");
      }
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
  async function returnToExam() {
    try {
      if (exam?.campusNetworkRequired && !mediaReady) await enableMedia();
      await document.documentElement.requestFullscreen();
      setFullscreenOn(true); setFocusBlocked(false);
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
      {!loading && exam && !attempt && <section className="assignment-session-card assignment-session-intro"><p className="assignment-session-by">{exam.campusNetworkRequired ? "Proctored exam" : "Graded exam"} · {exam.questionCount} questions · {exam.totalMarks} marks</p><h1>{exam.title}</h1><p>{exam.instructions}</p><div className="assignment-session-rule"><LockKeyhole size={20} /><span>{exam.campusNetworkRequired && "Connect through the approved network. "}The server controls the {Math.round(exam.durationSeconds / 60)} minute timer. Answers, skips, and review marks are saved as you move between questions. Tab and fullscreen exits are recorded, and the exam submits automatically after three warnings. External AI is allowed only if your teacher explicitly says so.</span></div><p>Available {new Date(exam.opensAt).toLocaleString()} to {new Date(exam.closesAt).toLocaleString()}.</p>{exam.campusNetworkRequired && <div className="graded-exam-media"><strong>Camera and microphone</strong><p>Turn on both devices before starting. You will see a local camera preview. On-device software checks whether a face stays in view. It does not identify you, record media, or upload audio or video. A camera signal does not affect your score.</p><button type="button" onClick={enableMedia}>{mediaReady ? "Reconnect devices" : "Turn on camera and microphone"}</button>{mediaReady && <p role="status">Camera on · Microphone on</p>}{mediaError && <p role="alert">{mediaError}</p>}<video ref={attachVideo} autoPlay muted playsInline aria-label="Your camera preview" /></div>}<label className="graded-exam-ack"><input type="checkbox" checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} /> I have read the exam rules and understand that the timer continues if I leave this page.</label><button className="dashboard-new" type="button" onClick={start} disabled={!acknowledged || busy || (exam.campusNetworkRequired && !mediaReady) || Date.now() < new Date(exam.opensAt).getTime() || Date.now() >= new Date(exam.closesAt).getTime()}>{busy ? "Starting…" : Date.now() < new Date(exam.opensAt).getTime() ? "Opens later" : Date.now() >= new Date(exam.closesAt).getTime() ? "Exam closed" : "Start exam"}<ArrowRight size={17} /></button></section>}
      {!loading && exam && attempt?.status === "active" && exam.campusNetworkRequired && <div className="graded-exam-media graded-exam-media-active"><strong>{mediaReady ? "Camera on · Microphone on" : "Camera and microphone need access"}</strong>{!mediaReady && <button type="button" onClick={enableMedia}>Turn on camera and microphone</button>}{mediaError && <p role="alert">{mediaError}</p>}<video ref={attachVideo} autoPlay muted playsInline aria-label="Your camera preview" /><FacePresenceStatus videoRef={videoPreview} active={mediaReady} /></div>}
      {!loading && exam && attempt?.status === "active" && <ExamDesk assignment={exam} attempt={attempt} studentEmail={studentEmail} remaining={remaining} busy={busy} blocked={focusBlocked || !fullscreenOn || (exam.campusNetworkRequired && !mediaReady)} otherTab={false} focusBlocked={focusBlocked} mediaNeeded={exam.campusNetworkRequired && !mediaReady} warningCount={attempt.warningCount ?? 0} warningMax={3} autoSubmit onSave={saveExam} onBlock={blockExamAction} onAcknowledge={refresh} onReturn={returnToExam} />}
      {!loading && exam && attempt && attempt.status !== "active" && <section className="assignment-session-card"><p className="assignment-session-by">Attempt {attempt.status}</p><h1>{exam.title}</h1><p>Your answers are saved. Marks and answer keys remain hidden until your institution reviews and releases them.</p><p>{attempt.answeredCount} of {attempt.total} questions answered.</p><button className="dashboard-new" type="button" onClick={back}>Back to exams <ArrowRight size={17} /></button></section>}
    </div>
  </section>;
}
