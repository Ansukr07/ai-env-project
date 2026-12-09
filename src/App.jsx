import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  BookOpen,
  Check,
  CheckCircle2,
  CircleHelp,
  Clock3,
  ClipboardList,
  ExternalLink,
  Leaf,
  LayoutDashboard,
  LockKeyhole,
  Megaphone,
  RotateCcw,
  Sparkles,
  Sprout,
  Target,
  TrendingUp,
  Trash2,
  X,
} from "lucide-react";
import StaffReview from "./StaffReview.jsx";
import TeacherDashboard from "./TeacherDashboard.jsx";
import StudentQuestionAssignment from "./StudentQuestionAssignment.jsx";
import AuthScreen from "./AuthScreen.jsx";
import { api, clearSessionShortcuts, forgetSavedSessionId, pruneSessionShortcuts, readActiveSessionId, saveActiveSessionId, setUnauthorizedHandler } from "./api.js";
import { useFreshData } from "./useFreshData.js";
const ResultsAnalysis = lazy(() => import("./StudentCharts.jsx").then((module) => ({ default: module.ResultsAnalysis })));
const DashboardTopicChart = lazy(() => import("./StudentCharts.jsx").then((module) => ({ default: module.DashboardTopicChart })));

const categoryDetails = {
  waste: { short: "Waste & recycling", icon: "01" },
  water: { short: "Water care", icon: "02" },
  energy: { short: "Energy use", icon: "03" },
  ewaste: { short: "E-waste", icon: "04" },
  plastics: { short: "Single-use plastics", icon: "05" },
};
const featureTabs = ["All features", "Assessment", "Practice", "Results", "Privacy"];
const featureCards = [
  { title: "Balanced starting point", description: "Begin with three questions in each of the five topics before practice starts.", group: "Assessment", Icon: Target },
  { title: "Questions at every level", description: "Explore easy, medium, and harder examples across the same everyday themes.", group: "Assessment", Icon: CircleHelp },
  { title: "Adaptive practice", description: "Five practice questions focus on topics where another example could help.", group: "Practice", Icon: Sparkles },
  { title: "Explanations as you go", description: "See why an answer works before moving on to the next practice question.", group: "Practice", Icon: BookOpen },
  { title: "A fresh final check", description: "Answer new questions after practice to see what stayed with you.", group: "Assessment", Icon: CheckCircle2 },
  { title: "Topic-by-topic results", description: "See your starting point and final check across waste, water, energy, e-waste, and plastics.", group: "Results", Icon: BarChart3 },
  { title: "Saved assignments", description: "Return to an unfinished assignment or revisit results from your account.", group: "Results", Icon: RotateCcw },
  { title: "Your choice to share", description: "Choose whether your answers may contribute to de-identified campus trends.", group: "Privacy", Icon: LockKeyhole },
];
function Brand() {
  return (
    <a className="brand" href="/" aria-label="EcoGyaan home">
      <span className="brand-mark"><img src="/icon-logo-hero.svg" alt="" /></span>
      <span>EcoGyaan</span>
    </a>
  );
}

function DeleteCheckIn({ sessionId, onDelete }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function confirmDelete() {
    setBusy(true); setError("");
    try { await onDelete(sessionId); }
    catch (reason) { setError(reason.message); setBusy(false); }
  }
  return (
    <div className="delete-checkin">
      {!confirming ? (
        <button className="delete-checkin-link" onClick={() => setConfirming(true)} disabled={busy}><Trash2 size={14} /> Delete this assignment</button>
      ) : (
        <div className="delete-checkin-confirm" role="group" aria-label="Confirm assignment deletion">
          <p>Delete this assignment, its answers, and its question reports permanently? This also removes it from campus trends.</p>
          <div><button className="delete-checkin-confirm-button" onClick={confirmDelete} disabled={busy}>{busy ? "Deleting…" : "Delete answers"}</button><button className="delete-checkin-cancel" onClick={() => { setConfirming(false); setError(""); }} disabled={busy}>Keep assignment</button></div>
        </div>
      )}
      {error && <p className="delete-checkin-error" role="alert">{error} The assignment is still saved; try again.</p>}
    </div>
  );
}

function Header({ onRestart, onStaff, onDashboard, onSignIn, onSignOut, user, mode = "student", compact = false }) {
  return (
    <header className={`topbar ${compact ? "topbar-compact" : ""}`}>
      <Brand />
      {mode === "student" && <nav className="topbar-nav" aria-label="Page sections"><a href="#how-it-works">How it works</a><a href="#features">Features</a><a href="#topics">Topics</a></nav>}
      <div className="topbar-right">
        {onDashboard && <button className="staff-entry-link" onClick={onDashboard}>Dashboard</button>}
        {onStaff && <button className="staff-entry-link" onClick={onStaff}>Teacher dashboard</button>}
        {onSignIn && <button className="staff-entry-link" onClick={onSignIn}>Sign in</button>}
        {user && <span className="header-user-name">{user.name}</span>}
        {onSignOut && <button className="staff-entry-link" onClick={onSignOut}>Sign out</button>}
        {onRestart && <button className="quiet-button" onClick={onRestart}><ArrowLeft size={15} /> Save & leave</button>}
      </div>
    </header>
  );
}

const dashboardTopics = [
  { id: "waste", label: "Waste & recycling", summary: "Sorting, contamination, and material choices." },
  { id: "water", label: "Water care", summary: "Everyday use, conservation, and shared systems." },
  { id: "energy", label: "Energy use", summary: "Electricity habits and efficient choices." },
  { id: "ewaste", label: "E-waste", summary: "Devices, repair, and responsible disposal." },
  { id: "plastics", label: "Single-use plastics", summary: "Reducing disposable items and choosing alternatives." },
];

const demoProctoredAssignment = {
  postId: "demo-proctored-exam",
  kind: "assignment",
  title: "Proctored campus awareness exam",
  body: "A short demo exam. It opens in fullscreen. Leaving the window, exiting fullscreen, or copying a question is recorded. After 3 warnings the exam is submitted.",
  topic: "all",
  teacher: "Demo Teacher",
  questionCount: 5,
  hasQuestions: true,
  proctored: true,
  demo: true,
};
const sampleAssignments = [
  { postId: "sample-waste", title: "Follow an item after use", body: "Choose one common item and map what you think happens after it leaves your hands. Note one question you would ask your campus facilities team.", topic: "waste", teacher: "Example activity", sample: true },
  { postId: "sample-water", title: "Observe a water habit", body: "Notice one everyday use of water for a day. Write down a small change you could try and what information you would need to judge it.", topic: "water", teacher: "Example activity", sample: true },
  { postId: "sample-ewaste", title: "Trace a device’s next step", body: "Think about an old device. List repair, reuse, and disposal questions you would check before deciding what to do with it.", topic: "ewaste", teacher: "Example activity", sample: true },
];
const dashboardNav = [
  { page: "overview", label: "Overview", Icon: LayoutDashboard },
  { page: "assignments", label: "Assignments", Icon: ClipboardList },
  { page: "announcements", label: "Announcements", Icon: Megaphone },
  { page: "analysis", label: "Results analysis", Icon: BarChart3 },
  { page: "topics", label: "Topics", Icon: Leaf },
  { page: "resources", label: "Resources", Icon: BookOpen },
];
const dashboardPageCopy = {
  overview: ["Your learning space", "Pick up where you left off, or see what your latest assignment revealed."],
  assignments: ["Assignments", "Activities from your teachers, together in one place."],
  announcements: ["Announcements", "Updates from your teachers and campus learning space."],
  analysis: ["Results analysis", "See how your assessment scores and topic results change over time."],
  topics: ["Topics", "Explore the five areas covered by your assignments."],
  resources: ["Resources", "Links from your teachers and guidance matched to your learning."],
};
const legacyDashboardHashes = { "#student-assignments": "assignments", "#student-announcements": "announcements", "#student-checkins": "assignments", "#student-topics": "topics", "#student-resources": "resources" };
function dashboardPageFromLocation() {
  const slug = window.location.pathname.split("/")[2];
  if (slug === "check-ins") return "assignments";
  return dashboardPageCopy[slug] ? slug : legacyDashboardHashes[window.location.hash] ?? "overview";
}

const demoAnalysisSessions = [
  { createdAt: "2026-07-06T12:00:00.000Z", results: { scoreBefore: 48, scoreAfter: 63, changePoints: 15, categories: [{ id: "waste", postScore: 67 }, { id: "water", postScore: 50 }, { id: "energy", postScore: 67 }, { id: "ewaste", postScore: 50 }, { id: "plastics", postScore: 80 }] } },
  { createdAt: "2026-08-03T12:00:00.000Z", results: { scoreBefore: 55, scoreAfter: 69, changePoints: 14, categories: [{ id: "waste", postScore: 67 }, { id: "water", postScore: 67 }, { id: "energy", postScore: 67 }, { id: "ewaste", postScore: 67 }, { id: "plastics", postScore: 80 }] } },
  { createdAt: "2026-09-07T12:00:00.000Z", results: { scoreBefore: 60, scoreAfter: 74, changePoints: 14, categories: [{ id: "waste", postScore: 83 }, { id: "water", postScore: 67 }, { id: "energy", postScore: 67 }, { id: "ewaste", postScore: 83 }, { id: "plastics", postScore: 80 }] } },
  { createdAt: "2026-10-05T12:00:00.000Z", results: { scoreBefore: 65, scoreAfter: 78, changePoints: 13, categories: [{ id: "waste", postScore: 83 }, { id: "water", postScore: 83 }, { id: "energy", postScore: 67 }, { id: "ewaste", postScore: 83 }, { id: "plastics", postScore: 80 }] } },
];
const demoTopicScores = { waste: 72, water: 64, energy: 78, ewaste: 56, plastics: 83 };
function StudentDashboard({ user, page, onNavigate, savedSessions, savedSessionsLoading, onStart, onResume, onDelete, onAbout, loading, error, notice, aggregateConsent, onConsentChange }) {
  const [activeAssignmentId, setActiveAssignmentId] = useState(() => window.location.pathname.match(/^\/dashboard\/assignments\/([^/]+)$/)?.[1] ?? null);
  const [classroomPosts, setClassroomPosts] = useState([]);
  const [classroomLoading, setClassroomLoading] = useState(true);
  const [classroomError, setClassroomError] = useState("");
  const [doneAssignments, setDoneAssignments] = useState([]);
  const [completedTopicResults, setCompletedTopicResults] = useState([]);
  const [completionError, setCompletionError] = useState("");
  const [classroomRecovered, setClassroomRecovered] = useState(false);
  const [savingCompletion, setSavingCompletion] = useState(false);
  const classroomFailed = useRef(false);
  async function loadClassroom({ signal } = {}) {
    try {
      const response = await api("/api/classroom", { signal });
      setClassroomPosts(response.posts ?? []);
      setClassroomError("");
      if (classroomFailed.current) setClassroomRecovered(true);
      classroomFailed.current = false;
    } catch (reason) {
      if (reason.name === "AbortError") return;
      classroomFailed.current = true;
      setClassroomRecovered(false);
      setClassroomError(reason.message);
    } finally { setClassroomLoading(false); }
  }
  async function refreshCompletions({ signal } = {}) {
    try {
      const response = await api("/api/student/completions", { signal });
      setDoneAssignments(response.postIds ?? []);
      setCompletedTopicResults(response.results ?? []);
      setCompletionError("");
    } catch (reason) {
      if (reason.name !== "AbortError") setCompletionError(reason.message);
    }
  }
  useFreshData(({ signal }) => Promise.all([loadClassroom({ signal }), refreshCompletions({ signal })]), { enabled: !activeAssignmentId, busy: savingCompletion });
  useEffect(() => {
    const syncAssignmentRoute = () => setActiveAssignmentId(window.location.pathname.match(/^\/dashboard\/assignments\/([^/]+)$/)?.[1] ?? null);
    window.addEventListener("popstate", syncAssignmentRoute);
    return () => window.removeEventListener("popstate", syncAssignmentRoute);
  }, []);
  useEffect(() => { if (page !== "assignments") setActiveAssignmentId(null); }, [page]);
  useEffect(() => { void loadClassroom(); void refreshCompletions(); }, [page, user.userId]);
  async function toggleAssignment(postId) {
    const completed = !doneAssignments.includes(postId);
    setSavingCompletion(true);
    setDoneAssignments((current) => completed ? [...current, postId] : current.filter((id) => id !== postId));
    setCompletionError("");
    try { await api(`/api/student/completions/${encodeURIComponent(postId)}`, { method: "PUT", body: { completed } }); }
    catch (reason) {
      setDoneAssignments((current) => completed ? current.filter((id) => id !== postId) : [...current, postId]);
      setCompletionError(reason.message);
    } finally { setSavingCompletion(false); }
  }
  function openAssignment(postId) {
    window.history.pushState({}, "", `/dashboard/assignments/${encodeURIComponent(postId)}`);
    setActiveAssignmentId(postId);
    window.scrollTo({ top: 0 });
  }
  function closeAssignment() {
    window.history.pushState({}, "", "/dashboard/assignments");
    setActiveAssignmentId(null);
    window.scrollTo({ top: 0 });
    void loadClassroom();
    void refreshCompletions();
  }
  const publishedAssignments = classroomPosts.filter((post) => post.kind === "assignment");
  const demoFromServer = publishedAssignments.find((post) => post.postId === demoProctoredAssignment.postId);
  const demoAssignment = { ...demoProctoredAssignment, ...demoFromServer, demo: true, proctored: true, hasQuestions: true };
  const otherAssignments = publishedAssignments.filter((post) => post.postId !== demoProctoredAssignment.postId);
  const assignments = [demoAssignment, ...otherAssignments, ...(otherAssignments.length ? [] : sampleAssignments)];
  const announcements = classroomPosts.filter((post) => post.kind === "announcement");
  const teacherResources = classroomPosts.filter((post) => post.kind === "resource" && post.url);
  const completed = savedSessions.filter((session) => session.phase === "complete" && session.results);
  const inProgress = savedSessions.filter((session) => session.phase !== "complete" && session.phase !== "unavailable");
  const latestResult = completed[0]?.results;
  const categoryScores = dashboardTopics.map((topic) => ({ ...topic, result: latestResult?.categories?.find((category) => category.id === topic.id) }));
  const latestAssignmentResult = completedTopicResults.find((item) => item.topicScores && Object.keys(item.topicScores).length);
  const hasAssignmentScores = Boolean(latestAssignmentResult);
  const useExampleChart = !latestResult && !hasAssignmentScores;
  const topicChartData = categoryScores.map(({ id, label, result }) => ({
    id,
    label,
    before: latestResult ? result?.baselineScore ?? null : null,
    after: latestResult ? result?.postScore ?? null : hasAssignmentScores ? latestAssignmentResult.topicScores?.[id]?.percent ?? null : demoTopicScores[id],
  }));
  const nextSession = inProgress[0];
  const currentProgress = nextSession ? Math.min(100, Math.round(((nextSession.index ?? 0) / (nextSession.total || 35)) * 100)) : 0;
  if (page === "assignments" && activeAssignmentId) return <StudentQuestionAssignment postId={activeAssignmentId} studentEmail={user.email} onClose={closeAssignment} onSubmitted={(postId) => { setDoneAssignments((current) => current.includes(postId) ? current : [...current, postId]); void refreshCompletions(); void loadClassroom(); }} />;
  return (
    <main id="main-content" tabIndex={-1} className="dashboard-shell">
      <aside className="dashboard-sidebar" aria-label="Student navigation">
        <nav>{dashboardNav.map(({ page: navPage, label, Icon }) => <a key={navPage} className={page === navPage ? "is-current" : ""} aria-current={page === navPage ? "page" : undefined} href={navPage === "overview" ? "/dashboard" : `/dashboard/${navPage}`} onClick={(event) => { event.preventDefault(); onNavigate(navPage); }}><Icon size={18} /> {label}</a>)}</nav>
        <div className="dashboard-side-note"><img src="/icon-logo-hero.svg" alt="" /><p>Little choices add up. Explore your understanding, one question at a time.</p><button onClick={onAbout}>About the assignment <ArrowRight size={14} /></button></div>
      </aside>
      <div className="dashboard-main" id="student-overview">
        <div className="dashboard-heading"><div><p className="dashboard-context">EcoGyaan</p><h1>{dashboardPageCopy[page][0]}</h1><p>{dashboardPageCopy[page][1]}</p></div><div className="dashboard-heading-actions"><button className="dashboard-about" onClick={onAbout}>How it works</button><button className="dashboard-new" onClick={() => onNavigate("assignments")}>Assignments <ArrowRight size={17} /></button></div></div>
        {error && <p className="inline-error" role="alert">{error}</p>}
        {notice && <p className="saved-checkin-notice" role="status">{notice}</p>}
        {page === "overview" && <>
        <section className="dashboard-stats" aria-label="Your assignment summary">
          <div><span>Completed assignments</span><strong>{savedSessionsLoading ? "—" : completed.length + doneAssignments.length}</strong><small>Saved to your account</small></div>
          <div><span>In progress</span><strong>{savedSessionsLoading ? "—" : inProgress.length}</strong><small>{nextSession ? `${nextSession.index ?? 0} of ${nextSession.total ?? 35} questions reached` : "Ready when you are"}</small></div>
          <div><span>Latest final score</span><strong>{latestResult?.scoreAfter == null ? "—" : `${latestResult.scoreAfter}%`}</strong><small>{latestResult ? "A short quiz signal, not a grade" : "Finish an assignment to see this"}</small></div>
          <div><span>Assignments</span><strong>{classroomLoading ? "—" : assignments.length}</strong><small>{publishedAssignments.length ? "Posted by teachers" : "Example activities to explore"}</small></div>
        </section>
        <section className="dashboard-continue" aria-labelledby="continue-heading"><div><span className="dashboard-panel-icon"><BookOpen size={24} /></span><h2 id="continue-heading">{nextSession ? "Continue your assignment" : "A good place to start"}</h2><p>{nextSession ? `Question ${(nextSession.index ?? 0) + 1} of ${nextSession.total ?? 35} is waiting for you.` : "Explore five campus sustainability topics through a guided 35-question assignment."}</p>{nextSession && <div className="dashboard-progress" role="progressbar" aria-label="Current assignment progress" aria-valuenow={nextSession.index ?? 0} aria-valuemin={0} aria-valuemax={nextSession.total || 35}><span style={{ width: `${currentProgress}%` }} /></div>}<button onClick={() => nextSession ? onResume(nextSession.sessionId) : onStart(aggregateConsent)} disabled={loading}>{loading ? "Opening…" : nextSession ? "Continue learning" : "Start learning"}<ArrowRight size={17} /></button><button type="button" onClick={() => { onNavigate("assignments"); openAssignment(demoProctoredAssignment.postId); }}>Take proctored demo exam <ArrowRight size={17} /></button></div><img src="/icon-logo-hero.svg" alt="" /></section>
        <label className="dashboard-consent"><input type="checkbox" checked={aggregateConsent} onChange={(event) => onConsentChange(event.target.checked)} /><span><strong>Optional campus trends:</strong> include this new assignment’s answers in de-identified group results. Your choice does not affect participation or personal results.</span></label>
        <div className="dashboard-overview-links">{dashboardNav.filter(({ page: navPage }) => navPage !== "overview").map(({ page: navPage, label, Icon }) => <button key={navPage} onClick={() => onNavigate(navPage)}><Icon size={19} /><span>{label}</span><ArrowRight size={15} /></button>)}</div>
        </>}
        {page === "assignments" && <section className="dashboard-classroom-section" id="student-assignments" data-freshness="classroom" aria-labelledby="student-assignments-title">
          <div className="dashboard-section-heading"><div><h2 id="student-assignments-title">Assignments</h2><p>{publishedAssignments.length ? "Question assignments are scored. Activities can be marked done." : "These labeled examples are not teacher-assigned."}</p></div><ClipboardList size={21} /></div>
          {classroomError && <p className="dashboard-classroom-error" role="alert">Teacher posts could not be loaded. {classroomError}</p>}
          {classroomRecovered && !classroomError && <p className="saved-checkin-notice" role="status">Updated just now</p>}
          {completionError && <p className="dashboard-classroom-error" role="alert">Assignment progress could not be saved. {completionError}</p>}
          <div className="dashboard-assignment-grid">{assignments.map((assignment) => {
            const done = doneAssignments.includes(assignment.postId);
            const isQuestion = Boolean(assignment.questionCount || assignment.hasQuestions);
            const topicLabel = dashboardTopics.find((topic) => topic.id === assignment.topic)?.label ?? "All topics";
            const kindLabel = assignment.demo ? "Demo · Proctored exam" : assignment.sample ? "Example" : assignment.proctored ? "Proctored exam" : isQuestion ? "Question assignment" : "Activity";
            return <article className="dashboard-assignment" key={assignment.postId}><div className="dashboard-assignment-top"><span className="dashboard-assignment-icon"><ClipboardList size={20} /></span><span className="dashboard-assignment-status">{kindLabel}{done ? " · Done" : ""}</span></div><h3>{assignment.title}</h3><p className="dashboard-assignment-meta">{topicLabel}{assignment.dueAt ? ` · Due ${new Date(assignment.dueAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}` : ""}</p><details><summary>View details</summary><p>{assignment.body}</p><small>{assignment.demo ? "Demo exam · fullscreen, one tab, warnings are recorded" : assignment.sample ? "Example activity · not assigned by a teacher" : `Posted by ${assignment.teacher}`}</small></details><button className={done ? "is-done" : ""} onClick={() => isQuestion ? openAssignment(assignment.postId) : toggleAssignment(assignment.postId)}>{isQuestion ? <>{done ? "View results" : "Open questions"} <ArrowRight size={15} /></> : done ? <><Check size={15} /> Mark as not done</> : <>Mark done <ArrowRight size={15} /></>}</button></article>;
          })}</div>
          <p className="dashboard-classroom-foot">{publishedAssignments.length ? "Question assignments are submitted and scored. Activity completion is saved to your account and is not a teacher grade." : "Example activities are for preview only. They are not assigned by a teacher."}</p>
        </section>}
        {page === "announcements" && <section className="dashboard-classroom-section" id="student-announcements" aria-labelledby="student-announcements-title"><div className="dashboard-section-heading"><div><h2 id="student-announcements-title">Teacher announcements</h2><p>Updates posted to your student space</p></div><Megaphone size={21} /></div>{announcements.length ? <div className="dashboard-announcement-list">{announcements.map((post) => <article key={post.postId}><span className="dashboard-announcement-icon"><Megaphone size={20} /></span><div><h3>{post.title}</h3><p className="dashboard-announcement-by">{post.teacher} · {new Date(post.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</p><p>{post.body}</p></div></article>)}</div> : <div className="dashboard-announcement-empty"><Megaphone size={24} /><div><strong>No teacher announcements yet</strong><p>New posts will appear here when a teacher publishes an update.</p></div></div>}</section>}
        {page === "analysis" && <Suspense fallback={<div className="analysis-empty">Loading your graphs…</div>}><ResultsAnalysis sessions={completed} loading={savedSessionsLoading} topics={dashboardTopics} demoSessions={useExampleChart ? demoAnalysisSessions : []} /></Suspense>}
        {page === "overview" && <section className="dashboard-chart-panel dashboard-overview-chart" aria-labelledby="dashboard-chart-title"><div className="dashboard-section-heading"><div><h2 id="dashboard-chart-title">{useExampleChart ? "Example data" : "Your topic snapshot"}</h2><p>{latestResult ? "Latest practice assessment · before and after" : hasAssignmentScores ? "Latest teacher assignment · topic scores" : "Example data · not your scores"}</p></div><TrendingUp size={21} /></div>
            <Suspense fallback={<div className="dashboard-chart-loading" aria-label="Loading topic chart" />}><DashboardTopicChart data={topicChartData} showComparison={Boolean(latestResult)} isDemo={useExampleChart} /></Suspense>
            <p className="dashboard-chart-foot">{useExampleChart ? "Example data for preview only. It is hidden once you have a completed check-in or assignment topic scores." : "Scores reflect your own check-in or assignment. Topics without a score are left blank."}</p>
        </section>}
        {page === "assignments" && <><section className="dashboard-activity dashboard-checkins-page" id="student-checkins" aria-labelledby="dashboard-activity-title"><div className="dashboard-section-heading"><div><h2 id="dashboard-activity-title">Personal practice assessment</h2><p>Return to your work or revisit results</p></div><button className="dashboard-new" onClick={() => onStart(aggregateConsent)} disabled={loading}>{loading ? "Starting…" : "Start practice"}<ArrowRight size={16} /></button></div>{savedSessionsLoading ? <p className="dashboard-activity-empty">Looking for saved assignments in your account…</p> : savedSessions.length ? <div className="dashboard-session-list">{savedSessions.map((saved) => <div className="dashboard-session" key={saved.sessionId}><span className="dashboard-session-icon">{saved.phase === "complete" ? <CheckCircle2 size={19} /> : <BookOpen size={19} />}</span><div><strong>{saved.phase === "complete" ? "Completed assignment" : saved.phase === "unavailable" ? "Assignment unavailable" : "Assignment in progress"}</strong><small>{saved.phase === "complete" ? `${saved.results?.scoreAfter ?? "—"}% final score · results ready` : saved.phase === "unavailable" ? "Try opening it again" : `${saved.index ?? 0} of ${saved.total ?? 35} questions reached`}</small></div><button onClick={() => onResume(saved.sessionId)} disabled={loading}>{saved.phase === "complete" ? "View" : "Open"}</button><DeleteCheckIn sessionId={saved.sessionId} onDelete={onDelete} /></div>)}</div> : <div className="dashboard-activity-empty"><BookOpen size={28} /><strong>No saved assignment yet</strong><p>Start the sustainability assignment to track your progress here.</p></div>}</section><label className="dashboard-consent"><input type="checkbox" checked={aggregateConsent} onChange={(event) => onConsentChange(event.target.checked)} /><span><strong>Optional campus trends:</strong> include this assignment’s answers in de-identified group results. Your choice does not affect participation or personal results.</span></label></>}
        {page === "topics" && <section className="dashboard-topics" id="student-topics" aria-labelledby="dashboard-topics-title"><div className="dashboard-section-heading"><div><h2 id="dashboard-topics-title">Explore the five topics</h2><p>Each topic appears in your starting point and final check.</p></div></div><div className="dashboard-topic-grid">{categoryScores.map(({ id, label, summary, result }) => <article key={id}><div><Leaf size={18} /><span>{result?.baselineMastery == null ? "Not assessed yet" : `${result.baselineMastery}% starting point`}</span></div><h3>{label}</h3><p>{summary}</p></article>)}</div></section>}
        {page === "resources" && <section className="dashboard-resources" id="student-resources" aria-labelledby="student-resources-title"><div className="dashboard-section-heading"><div><h2 id="student-resources-title">Learning resources</h2><p>Links shared by teachers and guidance from your latest assignment</p></div><BookOpen size={21} /></div>{teacherResources.length > 0 && <div className="dashboard-resource-list">{teacherResources.map((resource) => <a key={resource.postId} href={resource.url} target="_blank" rel="noreferrer"><span>{resource.teacher} · {resource.topic}</span><strong>{resource.title}</strong><ExternalLink size={15} /><small>{resource.body}</small></a>)}</div>}{latestResult?.resources?.length > 0 && <><h3>Guidance for your latest assignment</h3><div className="dashboard-resource-list">{latestResult.resources.map((resource) => <a key={`${resource.category}-${resource.url}`} href={resource.url} target="_blank" rel="noreferrer"><span>{resource.category}</span><strong>{resource.title}</strong><ExternalLink size={15} /></a>)}</div></>}{!teacherResources.length && !latestResult?.resources?.length && <div className="dashboard-resource-empty">No resources have been shared yet. Your teachers can publish links here.</div>}</section>}
        <p className="dashboard-privacy"><LockKeyhole size={15} /> Your assignment progress is linked to your account and can be deleted at any time.</p>
      </div>
    </main>
  );
}

function Landing({ onEnterDashboard }) {
  const [activeFeatureTab, setActiveFeatureTab] = useState("All features");
  const visibleFeatures = activeFeatureTab === "All features" ? featureCards : featureCards.filter((feature) => feature.group === activeFeatureTab);
  return (
    <main id="main-content" tabIndex={-1} className="landing page-shell">
      <div className="landing-copy">
        <div className="hero-mark" aria-hidden="true"><img src="/icon-logo-hero.svg" alt="" /></div>
        <h1>Get to know your<br />everyday impact.</h1>
        <p className="landing-description">A 35-question environmental awareness assignment. Explore what you know about the place we share, and find what’s worth another look.</p>
        <div className="landing-actions">
          <button className="button button-primary" onClick={onEnterDashboard}>
            Start now <ArrowRight size={18} />
          </button>
        </div>
        <p className="time-note"><Clock3 size={15} /> About 12–15 minutes <span className="note-separator">·</span> No grades</p>
      </div>
      <section className="landing-features" id="how-it-works" aria-label="How the assignment works">
        <article><span className="feature-icon"><CircleHelp size={29} /></span><h2>Start with what you know</h2><p>Answer a balanced set of questions across five everyday topics.</p></article>
        <article><span className="feature-icon"><Sparkles size={29} /></span><h2>Practice where it helps</h2><p>Get questions and explanations that respond to your answers.</p></article>
        <article><span className="feature-icon"><CheckCircle2 size={29} /></span><h2>See what changed</h2><p>Compare your starting point with a fresh final check.</p></article>
        <article><span className="feature-icon"><Leaf size={29} /></span><h2>Take it with you</h2><p>Leave with a topic-by-topic view and places to learn more.</p></article>
      </section>
      <section className="feature-catalog" id="features" aria-labelledby="feature-catalog-title">
        <h2 id="feature-catalog-title">Make every question<br />count.</h2>
        <div className="feature-tabs" role="tablist" aria-label="Feature categories">
          {featureTabs.map((tab) => <button key={tab} type="button" role="tab" id={`feature-tab-${tab.replaceAll(" ", "-")}`} aria-selected={activeFeatureTab === tab} aria-controls="feature-panel" className={activeFeatureTab === tab ? "is-active" : ""} onClick={() => setActiveFeatureTab(tab)}>{tab}</button>)}
        </div>
        <div className="feature-grid" id="feature-panel" role="tabpanel" aria-labelledby={`feature-tab-${activeFeatureTab.replaceAll(" ", "-")}`}>
          {visibleFeatures.map(({ title, description, Icon }) => <article className="feature-card" key={title}><Icon size={31} strokeWidth={1.8} aria-hidden="true" /><h3>{title}</h3><p>{description}</p></article>)}
        </div>
      </section>
      <section className="landing-topics" id="topics" aria-labelledby="landing-topics-title">
        <img className="closing-mark" src="/icon-logo-hero.svg" alt="" />
        <h2 id="landing-topics-title">Get to know the place<br />we share.</h2>
        <p>Take a fresh look at waste, water, energy, e-waste, and single-use plastics across campus.</p>
        <button className="closing-button" onClick={onEnterDashboard}>Start now <ArrowRight size={19} /></button>
        <div className="privacy-note">About 12–15 minutes · No grades · Your results are for you</div>
      </section>
    </main>
  );
}

function Quiz({ current, index, total, phase, selectionReason, onAnswer, onSkip, onReport, loading, error, onDelete, sessionId }) {
  const [selected, setSelected] = useState(null);
  const [confidence, setConfidence] = useState(null);
  const [reported, setReported] = useState(false);
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState("");
  const startedAt = useRef(Date.now());
  const questionTitle = useRef(null);
  const activeQuestionId = useRef(current.id);
  const progress = Math.min((index / total) * 100, 100);
  const category = categoryDetails[current.category] ?? { short: current.category, icon: "" };
  useEffect(() => {
    activeQuestionId.current = current.id;
    startedAt.current = Date.now();
    setSelected(null); setConfidence(null); setReported(false); setReportBusy(false); setReportError("");
    questionTitle.current?.focus();
  }, [current.id]);
  async function reportCurrentQuestion() {
    const reportedQuestionId = current.id;
    setReportBusy(true); setReportError("");
    try {
      await onReport(reportedQuestionId);
      if (activeQuestionId.current === reportedQuestionId) setReported(true);
    } catch (reason) { if (activeQuestionId.current === reportedQuestionId) setReportError(reason.message); }
    finally { if (activeQuestionId.current === reportedQuestionId) setReportBusy(false); }
  }

  return (
    <main id="main-content" tabIndex={-1} className="quiz-shell page-shell">
      <div className="session-actions"><DeleteCheckIn sessionId={sessionId} onDelete={onDelete} /></div>
      <div className="quiz-layout">
        <aside className="quiz-aside">
          <p className="eyebrow">A field guide to everyday impact</p>
          <h2 aria-label="One small question at a time"><span>One small</span><span><em>question</em><b>at a time.</b></span></h2>
          <p className="aside-copy">There are no grades here. Just a chance to notice what you know and where a little more context could help.</p>
          <div className="topic-note"><span className="topic-note-icon"><CircleHelp size={17} /></span><span><strong>Five topics</strong><br />We’ll visit each one before we go deeper.</span></div>
          <div className="aside-sketch" aria-hidden="true"><div className="sketch-stem" /><i /><i /><i /><span>keep growing</span></div>
        </aside>
        <section className="question-panel" aria-labelledby="question-title">
          <div className="question-topline">
            <span className="phase-label">{phase === "baseline" ? "Starting point" : phase === "post" ? "Checking what stayed with you" : "Finding your footing"}</span>
            <span className="question-count">{index + 1}<span> / {total}</span></span>
          </div>
          <div className="progress-track" role="progressbar" aria-label="Assessment progress" aria-valuetext={`Question ${index + 1} of ${total}`} aria-valuenow={index} aria-valuemin={0} aria-valuemax={total}>
            <span style={{ transform: `scaleX(${progress / 100})` }} />
          </div>
          <div className="question-content">
            <p className="question-category"><span>{category.icon}</span>{category.short}</p>
            <h1 ref={questionTitle} tabIndex={-1} id="question-title">{current.prompt}</h1>
            {selectionReason && <p className="adaptive-note" role="status">{selectionReason === "content-quarantined" ? "A reported question was withdrawn and replaced with a reviewed question." : selectionReason === "sample-more" ? "We’re sampling another topic answer to understand your starting point." : selectionReason === "address-lower-scoring-topic" ? "This practice question focuses on a topic that could use another look." : selectionReason === "follow-low-confidence" ? "Your confidence suggests another example could help reinforce this topic." : "This question helps keep your topic coverage balanced."}</p>}
            <p className="answer-hint">Choose the answer that feels most right.</p>
            <fieldset className="answer-list">
              <legend className="sr-only">Answer choices</legend>
              {current.options.map((option, position) => (
                <label key={`${current.id}-${position}`} className={`answer-option ${selected === position ? "is-selected" : ""}`}>
                  <input type="radio" name="answer" value={position} checked={selected === position} disabled={loading} onChange={() => setSelected(position)} />
                  <span className="option-letter">{String.fromCharCode(65 + position)}</span>
                  <span className="option-copy">{option}</span>
                  <span className="option-check"><Check size={15} /></span>
                </label>
              ))}
            </fieldset>
            <fieldset className="confidence-picker">
              <legend>How sure do you feel? <span>Optional</span></legend>
              <div className="confidence-options">
                {[["1", "Guessing"], ["2", "Somewhat sure"], ["3", "Very sure"]].map(([value, label]) => (
                  <label key={value} className={confidence === Number(value) ? "is-selected" : ""}>
                    <input type="radio" name="confidence" value={value} checked={confidence === Number(value)} disabled={loading} onChange={() => setConfidence(Number(value))} />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            {error && <p className="inline-error" role="alert">{error}</p>}
            <div className="question-footer">
              <div className="question-notes">
                <span className="general-note"><span /> {current.sourceLabel ?? "General sample question"}</span>
                {reported ? (
                  <span className="report-confirmation" role="status"><Check size={13} /> Report saved with this assignment</span>
                ) : (
                  <button className="report-question-link" onClick={reportCurrentQuestion} disabled={reportBusy}>
                    {reportBusy ? "Saving report…" : "Flag unclear question"}
                  </button>
                )}
                {reportError && <span className="report-error" role="alert">{reportError} You can try again.</span>}
              </div>
              <div className="answer-actions">
                <button className="skip-question-button" disabled={loading} onClick={() => onSkip(Date.now() - startedAt.current)}>Not sure yet · skip</button>
                <button className="button button-dark" disabled={selected === null || loading} onClick={() => onAnswer(selected, Date.now() - startedAt.current, confidence)}>
                  {loading ? "Saving…" : "Lock in answer"}<ArrowRight size={17} />
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

function Feedback({ feedback, nextQuestion, onContinue, results, sessionId, questionId, onDelete }) {
  const [reported, setReported] = useState(false);
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState("");
  const feedbackTitle = useRef(null);
  useEffect(() => { feedbackTitle.current?.focus(); }, []);
  async function reportQuestion() {
    setReportBusy(true); setReportError("");
    try {
      await api(`/api/quiz/${sessionId}/report`, { method: "POST", body: { questionId } });
      setReported(true);
    } catch (reason) { setReportError(reason.message); }
    finally { setReportBusy(false); }
  }
  return (
    <main id="main-content" tabIndex={-1} className="feedback-shell page-shell">
      <DeleteCheckIn sessionId={sessionId} onDelete={onDelete} />
      <div className="feedback-card">
        <div className={`feedback-mark ${feedback?.correct ? "is-correct" : "is-review"}`}>
          {feedback?.correct ? <CheckCircle2 size={25} /> : <ArrowDownRight size={25} />}
        </div>
        <p className="eyebrow">{feedback?.correct ? "Nicely noticed" : "A useful thing to know"}</p>
        <h1 ref={feedbackTitle} tabIndex={-1}>{feedback?.skipped ? "You left this one open." : feedback?.correct ? "You got it." : "Here’s the fuller picture."}</h1>
        <p className="feedback-explanation">{feedback?.explanation ?? "Your starting point is in. We’ll use it to shape the next part of your assignment."}</p>
        {feedback?.sourceLabel && <p className="source-chip"><span />{feedback.sourceLabel}</p>}
        <div className="feedback-rule" />
        {results ? (
          <button className="button button-primary" onClick={onContinue}>See your topic summary <ArrowRight size={17} /></button>
        ) : (
          <button className="button button-primary" onClick={onContinue}>{nextQuestion ? "Keep going" : "See your results"}<ArrowRight size={17} /></button>
        )}
        {!reported ? (
          <button className="report-link" onClick={reportQuestion} disabled={reportBusy}>{reportBusy ? "Sending…" : "Something feel unclear? Tell us"}</button>
        ) : (
          <span className="report-thanks"><Check size={14} /> Thanks — your report is attached to this assignment.</span>
        )}
        {reportError && <p className="inline-error" role="alert">{reportError}</p>}
      </div>
      <div className="feedback-margin-note"><span>ECOGYAAN</span><i />A moment to<br />let it settle.</div>
    </main>
  );
}

function Results({ results, onRestart, sessionId, onDelete }) {
  const resultsTitle = useRef(null);
  useEffect(() => { resultsTitle.current?.focus(); }, []);
  const ordered = useMemo(() => [...(results?.categories ?? [])].sort((a, b) => (a.baselineMastery ?? -1) - (b.baselineMastery ?? -1)), [results]);
  const needsAttention = ordered.filter((item) => item.baselineAnswered >= item.baselineMinimumAnswers && item.baselineMastery < 70);
  const strongest = [...ordered].filter((item) => item.baselineAnswered >= item.baselineMinimumAnswers).sort((a, b) => b.baselineMastery - a.baselineMastery)[0];
  return (
    <main id="main-content" tabIndex={-1} className="results-shell page-shell">
      <div className="results-heading">
        <div>
          <p className="eyebrow"><span className="eyebrow-line" /> Your learning summary</p>
          <h1 ref={resultsTitle} tabIndex={-1}>A little more<br /><em>grounded.</em></h1>
          <p className="results-intro">This is a snapshot of sampled answers before and after guided practice, not a grade or a measure of your impact.</p>
        </div>
        <div className="score-note">
          <span className="score-number">{results?.scoreAfter ?? results?.score ?? "—"}<small>{results?.scoreAfter == null && results?.score == null ? "" : "%"}</small></span>
          <span className="score-label">final score<br />score</span>
          {results?.changePoints !== null && results?.changePoints !== undefined && <span className="score-delta">{results.changePoints > 0 ? "+" : ""}{results.changePoints} pts from {results.scoreBefore}% before</span>}
          <i><Sprout size={25} /></i>
        </div>
      </div>
      <section className="results-section" aria-labelledby="topic-scores-title">
        <div className="section-heading"><div><p className="eyebrow">Starting point · before practice</p><h2 id="topic-scores-title">Across five topics</h2></div><span className="section-meta">{results?.answered ?? 0} scored · {results?.skipped ?? 0} skipped</span></div>
        <div className="results-list">
          {ordered.map((item, index) => (
            <div className="result-row" key={item.id}>
              <span className="result-index">{String(index + 1).padStart(2, "0")}</span>
              <span className="result-name">{item.label}<small>{item.baselineAnswered < item.baselineMinimumAnswers ? "More questions needed" : item.baselineMastery < 70 ? "Worth a revisit" : "Feeling steady"}</small></span>
              <span className="result-track"><i style={{ transform: `scaleX(${item.baselineMastery === null ? 0 : item.baselineMastery / 100})` }} /></span>
              <span className="result-score">{item.baselineMastery === null ? "—" : `${item.baselineMastery}%`}</span>
              <span className={`result-tag ${item.baselineAnswered < item.baselineMinimumAnswers ? "tag-muted" : item.baselineMastery < 70 ? "tag-focus" : "tag-steady"}`}>{item.baselineAnswered < item.baselineMinimumAnswers ? "More questions needed" : item.baselineMastery < 70 ? "Worth a revisit" : "Feeling steady"}</span>
            </div>
          ))}
        </div>
        <p className="profile-uncertainty">Starting-point labels use only the three pre-practice questions in each topic. A skipped answer means more questions are needed. These short forms are not validated mastery estimates; the ranges are rough sampling indicators, not grades.</p>
        <div className="profile-evidence-grid">
          {ordered.map((item) => (
            <article className="profile-evidence" key={item.id}>
              <div className="profile-evidence-heading"><strong>{item.label}</strong><span>{item.baselineConfidence === "more questions needed" ? "Need more questions" : item.baselineConfidence === "early signal" ? "Early signal" : "Still a small sample"}</span></div>
              {item.baselineUncertainty ? <p>Approximate starting-point range: {item.baselineUncertainty.lower}–{item.baselineUncertainty.upper}% across {item.baselineAnswered} scored baseline answers.</p> : <p>No scored baseline answers sampled in this topic.</p>}
              {item.skipped > 0 && <p className="profile-skips">{item.skipped} {item.skipped === 1 ? "question was" : "questions were"} skipped; skipped items do not lower your score.</p>}
              <div className="profile-phase-scores"><span>Before <b>{item.baselineScore == null ? "—" : item.baselineScore + "%"}</b></span><span>After <b>{item.postScore == null ? "—" : item.postScore + "%"}</b></span></div>
              {item.meanResponseConfidence !== null && <p className="profile-confidence">Average self-rated confidence: {item.meanResponseConfidence}/3 across confidence-rated answers.</p>}
              {item.misconception && <p className="profile-misconception"><strong>Pattern to revisit:</strong> {item.misconception.label}{item.misconception.concept ? ` · ${item.misconception.concept}` : ""} appeared in {item.misconception.occurrences} matching distractor choices. This is a learning prompt, not a judgment.</p>}
            </article>
          ))}
        </div>
      </section>
      <section className="takeaway-grid">
        <article className="takeaway focus-takeaway">
          <span className="takeaway-symbol"><Sparkles size={18} /></span>
          <p className="eyebrow">A place to grow</p>
          <h3>{needsAttention[0]?.label ?? "Keep exploring"}</h3>
          <p>{needsAttention.length ? "Your starting-point answers suggest revisiting this topic. Review the explanations and check local guidance before making a campus-specific choice." : "No topic was flagged as weak from the starting-point sample. Keep exploring; these short forms do not establish mastery."}</p>
        </article>
        <article className="takeaway steady-takeaway">
          <span className="takeaway-symbol"><Leaf size={18} /></span>
          <p className="eyebrow">A steady patch</p>
          <h3>{strongest?.label ?? "Your next step"}</h3>
          <p>{strongest ? "You showed a strong starting point here. Keep checking how local campus practice applies." : "Try a short campus sustainability resource, then come back for a fuller picture."}</p>
        </article>
      </section>
      {results?.aiInsight?.advisory && <section className="learning-resources" aria-labelledby="ai-advisory-title">
        <div className="learning-resources-heading"><div><p className="eyebrow">From your answers</p><h2 id="ai-advisory-title">What to study next</h2></div><p>This note uses the Bloom weakness check and approved retrieval passages. It is a study hint, not a grade.</p></div>
        <article className="learning-resource"><h3>{results.aiInsight.advisory.summary}</h3>{results.aiInsight.advisory.weakAreas.map((area) => <div key={`${area.topic}-${area.bloomLevel}`}><p><strong>{area.whatWentWrong}</strong></p><p>{area.nextStep}</p>{area.whatToStudy.map((item) => <p key={item}>{item}</p>)}{area.sourceLinks.map((link) => <a key={link} href={link} target="_blank" rel="noreferrer">Open source <ExternalLink size={14} /></a>)}</div>)}</article>
      </section>}
      <section className="learning-resources" aria-labelledby="learning-resources-title">
        <div className="learning-resources-heading"><div><p className="eyebrow">A useful next step</p><h2 id="learning-resources-title">Campus guidance to keep</h2></div><p>These approved sources match topics where another look may help.</p></div>
        {results?.resources?.length ? (
          <div className="learning-resource-list">{results.resources.map((resource) => <article className="learning-resource" key={`${resource.category}-${resource.url}`}>
            <span className="learning-resource-category">{resource.category}</span><h3>{resource.title}</h3><span className="learning-resource-date">Reviewed by {new Date(resource.reviewDate).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}</span>
            <a href={resource.url} target="_blank" rel="noreferrer">Open campus guidance <ExternalLink size={14} /></a>
          </article>)}</div>
        ) : (
          <p className="learning-resource-empty">No reviewed campus resource is linked to these topics yet. Check your campus sustainability office’s current guidance.</p>
        )}
      </section>
      <div className="results-footnote"><span className="general-note"><span /> {results?.campusSourcedAnswered ? `${results.campusSourcedAnswered} campus-sourced answer${results.campusSourcedAnswered === 1 ? "" : "s"}; remaining items are general samples.` : "General sample questions; campus guidance may differ."}</span><button className="button button-dark" onClick={onRestart}>Back to dashboard <LayoutDashboard size={15} /></button></div>
      <DeleteCheckIn sessionId={sessionId} onDelete={onDelete} />
      <p className="results-disclaimer"><X size={13} /> A short quiz can show where more context may help. It cannot measure your personal environmental impact.</p>
    </main>
  );
}

export default function App() {
  const [view, setView] = useState(() => window.location.pathname.startsWith("/dashboard") ? "dashboard" : window.location.pathname === "/teacher" ? "teacher" : window.location.pathname === "/auth" ? "auth" : "landing");
  const [authUser, setAuthUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [dashboardPage, setDashboardPage] = useState(dashboardPageFromLocation);
  const [current, setCurrent] = useState(null);
  const [pendingNext, setPendingNext] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [results, setResults] = useState(null);
  const [sessionId, setSessionId] = useState(null);
  const [index, setIndex] = useState(0);
  const [total, setTotal] = useState(10);
  const [phase, setPhase] = useState("baseline");
  const [selectionReason, setSelectionReason] = useState(null);
  const [aggregateConsent, setAggregateConsent] = useState(false);
  const [resumeLoading, setResumeLoading] = useState(false);
  const [resumeSessionId, setResumeSessionId] = useState(null);
  const [savedSessions, setSavedSessions] = useState([]);
  const [savedSessionsLoading, setSavedSessionsLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const onHistoryChange = () => {
      if (window.location.pathname === "/dashboard/check-ins") {
        window.history.replaceState({}, "", "/dashboard/assignments");
      }
      if (window.location.pathname === "/dashboard" && legacyDashboardHashes[window.location.hash]) {
        window.history.replaceState({}, "", `/dashboard/${legacyDashboardHashes[window.location.hash]}`);
        window.scrollTo({ top: 0 });
      }
      setDashboardPage(dashboardPageFromLocation());
      setView(window.location.pathname.startsWith("/dashboard") ? "dashboard" : window.location.pathname === "/teacher" ? "teacher" : window.location.pathname === "/auth" ? "auth" : "landing");
    };
    onHistoryChange();
    window.addEventListener("popstate", onHistoryChange);
    window.addEventListener("hashchange", onHistoryChange);
    return () => { window.removeEventListener("popstate", onHistoryChange); window.removeEventListener("hashchange", onHistoryChange); };
  }, []);

  const meAt = useRef(0);
  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearSessionShortcuts();
      setAuthUser(null);
      setSavedSessions([]);
      setCurrent(null);
      setPendingNext(null);
      setFeedback(null);
      setResults(null);
      setSessionId(null);
      setNotice("Your session ended. Sign in again to continue.");
      if (window.location.pathname !== "/auth") window.history.pushState({}, "", "/auth");
      setView("auth");
    });
    return () => setUnauthorizedHandler(null);
  }, []);
  useFreshData(async ({ signal }) => {
    if (meAt.current && Date.now() - meAt.current < 30000) return;
    try {
      const result = await api("/api/auth/me", { signal });
      meAt.current = Date.now();
      setAuthUser(result.user ?? null);
      if (!result.user) {
        clearSessionShortcuts();
        setSavedSessions([]);
        setCurrent(null);
        setSessionId(null);
        setResults(null);
      }
    } catch (error) {
      if (error.name === "AbortError" || signal.aborted) return;
      if (error.status !== 401) setAuthUser(null);
    } finally {
      if (!signal.aborted) setAuthLoading(false);
    }
  }, { enabled: true, debounceMs: 500, focusDebounceMs: 30000 });

  useEffect(() => {
    if (authLoading || !authUser) return;
    if (authUser.role === "teacher" && view === "dashboard") showTeacher();
    if (authUser.role === "student" && view === "teacher") showDashboard();
  }, [authLoading, authUser, view]);

  function showDashboard(requestedPage = "overview") {
    if (authUser?.role === "teacher") { showTeacher(); return; }
    const page = typeof requestedPage === "string" && dashboardPageCopy[requestedPage] ? requestedPage : "overview";
    const path = page === "overview" ? "/dashboard" : `/dashboard/${page}`;
    if (window.location.pathname !== path || window.location.hash) window.history.pushState({}, "", path);
    setDashboardPage(page);
    setView("dashboard");
    window.scrollTo({ top: 0 });
  }

  function showLanding() {
    if (window.location.pathname !== "/") window.history.pushState({}, "", "/");
    setView("landing");
    window.scrollTo({ top: 0 });
  }

  function showTeacher() {
    if (authUser?.role === "student") { showDashboard(); return; }
    if (window.location.pathname !== "/teacher") window.history.pushState({}, "", "/teacher");
    setView("teacher");
    window.scrollTo({ top: 0 });
  }

  function showSignIn() {
    if (window.location.pathname !== "/auth") window.history.pushState({}, "", "/auth");
    setView("auth");
    window.scrollTo({ top: 0 });
  }

  function signedIn(user) {
    setAuthUser(user);
    if (user.role === "teacher") {
      window.history.pushState({}, "", "/teacher"); setView("teacher");
    } else {
      window.history.pushState({}, "", "/dashboard"); setDashboardPage("overview"); setView("dashboard");
    }
    window.scrollTo({ top: 0 });
  }

  async function signOut() {
    try { await api("/api/auth/signout", { method: "POST" }); }
    catch (reason) { setError(reason.message); return; }
    setAuthUser(null); setSavedSessions([]); setCurrent(null); setSessionId(null); setResults(null);
    clearSessionShortcuts();
    showLanding();
  }

  function applyMine(sessions) {
    const list = sessions ?? [];
    pruneSessionShortcuts(list.map((item) => item.sessionId));
    setSavedSessions(list);
    setSavedSessionsLoading(false);
  }
  const studentDashboard = !authLoading && authUser?.role === "student" && view === "dashboard";
  const { reload: reloadMine } = useFreshData(async ({ signal }) => {
    try {
      const { sessions } = await api("/api/quiz/mine", { signal });
      applyMine(sessions);
    } catch (error) {
      if (error.name === "AbortError" || signal.aborted) return;
      setSavedSessionsLoading(false);
    }
  }, { enabled: studentDashboard });
  useEffect(() => {
    if (authLoading) return;
    if (authUser?.role !== "student") { setSavedSessions([]); setSavedSessionsLoading(false); }
  }, [authLoading, authUser]);
  useEffect(() => { if (studentDashboard) reloadMine(); }, [dashboardPage, studentDashboard, reloadMine]);

  async function start(consented = aggregateConsent) {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await api("/api/quiz/start", { method: "POST", body: { aggregateConsent: consented } });
      saveActiveSessionId(response.sessionId);
      setResumeSessionId(response.sessionId);
      setSessionId(response.sessionId); setCurrent(response.question); setIndex(response.index); setTotal(response.total); setPhase(response.phase);
      setSavedSessions((saved) => [response, ...saved.filter((item) => item.sessionId !== response.sessionId)]);
      setSelectionReason(null);
      setPendingNext(null); setFeedback(null); setResults(null); setView("quiz");
    } catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }

  async function resume(savedSessionId = resumeSessionId || readActiveSessionId()) {
    if (!savedSessionId) return;
    setResumeLoading(true); setError("");
    try {
      const response = await api(`/api/quiz/${encodeURIComponent(savedSessionId)}/resume`);
      saveActiveSessionId(savedSessionId);
      setSessionId(response.sessionId); setIndex(response.index); setTotal(response.total); setPhase(response.phase);
      setSavedSessions((saved) => saved.map((item) => item.sessionId === response.sessionId ? response : item));
      setSelectionReason(response.selectionReason ?? null); setPendingNext(response.feedback ? response.question : null);
      if (response.notice) setNotice(response.notice);
      if (response.phase === "complete") {
        setResults(response.results); setView("results");
      } else if (response.feedback) {
        setCurrent({ id: response.feedbackQuestionId }); setFeedback(response.feedback); setResults(null); setView("feedback");
      } else {
        setCurrent(response.question); setFeedback(null); setResults(null); setView("quiz");
      }
    } catch (reason) {
      setError(reason.message);
      if (reason.status === 404 || reason.status === 409) {
        forgetSavedSessionId(savedSessionId);
        setSavedSessions((saved) => saved.filter((item) => item.sessionId !== savedSessionId));
        setResumeSessionId(null);
      }
    } finally { setResumeLoading(false); }
  }

  async function answer(selected, elapsedMs, confidence = null, skip = false) {
    if (!sessionId || !current) return;
    setBusy(true); setError("");
    try {
      const response = await api(`/api/quiz/${sessionId}/answer`, { method: "POST", body: { questionId: current.id, ...(skip ? { skip: true } : { selected }), confidence, elapsedMs } });
      setPhase(response.phase);
      setSavedSessions((saved) => saved.map((item) => item.sessionId === sessionId ? { ...item, phase: response.phase, index: response.index ?? item.index, total: response.total ?? item.total, ...(response.results ? { results: response.results } : {}) } : item));
      setSelectionReason(response.selectionReason ?? null);
      if (response.phase === "complete") {
        setResumeSessionId(sessionId);
        setFeedback(response.feedback ?? null); setResults(response.results); setPendingNext(null); setView(response.feedback ? "feedback" : "results");
      } else if (response.feedback) {
        setFeedback(response.feedback); setPendingNext(response.question); setIndex(response.index); setView("feedback");
      } else {
        setCurrent(response.question); setIndex(response.index);
      }
    } catch (reason) {
      if (reason.status === 409 && reason.payload?.replacementQuestion) {
        setCurrent(reason.payload.replacementQuestion); setIndex(reason.payload.index); setPhase(reason.payload.phase); setSelectionReason(reason.payload.selectionReason); setError("");
      } else setError(reason.message);
    }
    finally { setBusy(false); }
  }

  async function skipQuestion(elapsedMs) {
    if (!sessionId || !current) return;
    return answer(null, elapsedMs, null, true);
  }

  async function reportQuestion(questionId) {
    if (!sessionId) throw new Error("Start an assignment before reporting a question.");
    await api(`/api/quiz/${sessionId}/report`, { method: "POST", body: { questionId } });
  }

  function continueAfterFeedback() {
    if (results) { setView("results"); return; }
    if (pendingNext) { setCurrent(pendingNext); setPendingNext(null); }
    setFeedback(null); setView("quiz");
  }

  function returnHome() {
    if (sessionId) { saveActiveSessionId(sessionId); setResumeSessionId(sessionId); }
    setAggregateConsent(false); setError(""); showLanding();
  }

  function restart() {
    if (sessionId) saveActiveSessionId(sessionId);
    setAggregateConsent(false); setError(""); showDashboard();
  }

  async function deleteCheckIn(id) {
    await api(`/api/quiz/${encodeURIComponent(id)}`, { method: "DELETE" });
    forgetSavedSessionId(id);
    setSavedSessions((saved) => saved.filter((item) => item.sessionId !== id));
    setNotice("Assignment, answers, and question reports deleted.");
    if (sessionId === id) {
      setCurrent(null); setPendingNext(null); setFeedback(null); setResults(null); setSessionId(null); setIndex(0); setPhase("baseline"); setAggregateConsent(false); setSelectionReason(null); setResumeSessionId(null); setError(""); showLanding();
    }
  }

  function showLandingSection(id) {
    showLanding();
    requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth" }));
  }

  const accountRequired = ["dashboard", "teacher", "quiz", "feedback", "results"].includes(view);
  const accountAllowed = authUser && (view === "teacher" ? authUser.role === "teacher" : authUser.role === "student");
  const showAccountForm = view === "auth" || (accountRequired && !authLoading && !authUser);

  return (
    <div className="app-frame">
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <Header onRestart={view === "quiz" || view === "feedback" || view === "results" ? returnHome : null} onStaff={(view === "landing" || view === "dashboard") && authUser?.role !== "student" ? showTeacher : null} onDashboard={view === "landing" ? () => authUser?.role === "teacher" ? showTeacher() : showDashboard() : null} onSignIn={!authUser && view === "landing" ? showSignIn : null} onSignOut={authUser && (view === "dashboard" || view === "teacher") ? signOut : null} user={authUser && (view === "dashboard" || view === "teacher") ? authUser : null} mode={view === "staff" || view === "teacher" ? "staff" : view === "dashboard" ? "dashboard" : view === "landing" ? "student" : "flow"} compact={view !== "landing"} />
      {authLoading && accountRequired && <main id="main-content" className="auth-loading">Opening your workspace…</main>}
      {showAccountForm && <AuthScreen initialRole={view === "teacher" ? "teacher" : "student"} onSuccess={signedIn} onHome={showLanding} />}
      {view === "dashboard" && accountAllowed && <StudentDashboard key={authUser.userId} user={authUser} page={dashboardPage} onNavigate={showDashboard} savedSessions={savedSessions} savedSessionsLoading={savedSessionsLoading} onStart={start} onResume={resume} onDelete={deleteCheckIn} onAbout={showLanding} loading={busy || resumeLoading} error={error} notice={notice} aggregateConsent={aggregateConsent} onConsentChange={setAggregateConsent} />}
      {view === "landing" && <Landing onEnterDashboard={showDashboard} />}
      {view === "staff" && <StaffReview onExit={showLanding} />}
      {view === "teacher" && accountAllowed && <TeacherDashboard user={authUser} onStudent={showLanding} onSignOut={signOut} />}
      {view === "quiz" && accountAllowed && current && <Quiz current={current} index={index} total={total} phase={phase} selectionReason={selectionReason} onAnswer={answer} onSkip={skipQuestion} onReport={reportQuestion} loading={busy} error={error} onDelete={deleteCheckIn} sessionId={sessionId} />}
      {view === "feedback" && accountAllowed && <Feedback feedback={feedback} nextQuestion={pendingNext} results={results} onContinue={continueAfterFeedback} sessionId={sessionId} questionId={current?.id} onDelete={deleteCheckIn} />}
      {view === "results" && accountAllowed && results && <Results results={results} onRestart={restart} sessionId={sessionId} onDelete={deleteCheckIn} />}
      {view !== "dashboard" && view !== "teacher" && view !== "auth" && <footer className="site-footer">
        <div className="footer-inner">
          <a className="footer-brand" href="/" aria-label="EcoGyaan home"><img src="/icon-logo-hero.svg" alt="" /><span>EcoGyaan</span></a>
          <div className="footer-columns">
            <nav className="footer-column" aria-label="Explore"><h2>Explore</h2><button type="button" onClick={showDashboard}>Dashboard</button><button type="button" onClick={() => showLandingSection("how-it-works")}>How it works</button><button type="button" onClick={() => showLandingSection("features")}>Features</button><button type="button" onClick={() => showLandingSection("topics")}>Topics</button></nav>
            <div className="footer-column"><h2>For campus</h2><button type="button" onClick={showTeacher}>Teacher dashboard</button><button type="button" onClick={() => { setView("staff"); window.scrollTo({ top: 0 }); }}>Staff review</button></div>
            <div className="footer-column"><h2>Your assignment</h2><button type="button" onClick={() => showDashboard("assignments")}>Saved assignments</button><p>Sign in to continue your work.</p></div>
          </div>
          <div className="footer-bottom">
            <div><h2>About</h2><p>EcoGyaan is a prototype for exploring environmental awareness across five everyday topics.</p></div>
            <div><h2>Privacy</h2><p>Your assignments are linked to your account until you delete them. Campus trends include answers only when you opt in.</p></div>
            <div><h2>Project</h2><p>EcoGyaan · 2026</p></div>
          </div>
        </div>
      </footer>}
    </div>
  );
}
