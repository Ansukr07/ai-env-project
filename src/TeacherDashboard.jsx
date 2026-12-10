import Skeleton from "./Skeleton.jsx";
import { api } from "./api.js";
import { useEffect, useState } from "react";
import { ArrowRight, BookOpen, CheckCircle2, ClipboardList, FileText, LayoutDashboard, LockKeyhole, LogOut, Megaphone, Plus, ScrollText, Settings, Sparkles, Trash2 } from "lucide-react";
import AccountProfile from "./AccountProfile.jsx";
import AssignmentBuilder from "./AssignmentBuilder.jsx";
import TeacherBloomQuiz from "./TeacherBloomQuiz.jsx";
import TeacherGradedExams from "./TeacherGradedExams.jsx";
import TeacherReports from "./TeacherReports.jsx";

const topics = [["waste", "Waste & recycling"], ["water", "Water care"], ["energy", "Energy use"], ["ewaste", "E-waste"], ["plastics", "Single-use plastics"]];
const sections = [["overview", "Overview", LayoutDashboard], ["assignments", "Assignments", ClipboardList], ["published", "Published assignments", CheckCircle2], ["quiz", "Bloom quiz", Sparkles], ["exams", "Graded exams", LockKeyhole], ["reports", "Attempt reports", ScrollText], ["announcements", "Announcements", Megaphone], ["resources", "Resources", BookOpen], ["materials", "Class materials", FileText], ["archived", "Archived", Trash2], ["profile", "Profile & settings", Settings]];
const teacherPageFromLocation = () => {
  const section = window.location.pathname.match(/^\/teacher\/([^/]+)\/?$/)?.[1];
  return sections.some(([id]) => id === section) ? section : "overview";
};
const emptyPost = { topic: "all", title: "", body: "", dueAt: "", url: "" };

const teacherRequest = api;

export default function TeacherDashboard({ user, onStudent, onSignOut }) {
  const [page, setPage] = useState(teacherPageFromLocation);
  useEffect(() => {
    const onHistoryChange = () => setPage(teacherPageFromLocation());
    window.addEventListener("popstate", onHistoryChange);
    return () => window.removeEventListener("popstate", onHistoryChange);
  }, []);
  function navigateToPage(nextPage) {
    window.history.pushState({}, "", nextPage === "overview" ? "/teacher" : `/teacher/${nextPage}`);
    setPage(nextPage);
    setError("");
    setNotice("");
  }
  const [posts, setPosts] = useState([]);
  const [savedQuestions, setSavedQuestions] = useState([]);
  const [classes, setClasses] = useState([]);
  const [className, setClassName] = useState("");
  const [selectedClassId, setSelectedClassId] = useState("");
  const [rosterClassId, setRosterClassId] = useState("");
  const [roster, setRoster] = useState([]);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [post, setPost] = useState(emptyPost);
  const [busy, setBusy] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [materials, setMaterials] = useState([]);
  const [materialsUnavailable, setMaterialsUnavailable] = useState(false);
  const [material, setMaterial] = useState({ kind: "text", topic: "waste", text: "", url: "" });
  const activePosts = posts.filter((item) => item.status === "published");
  const archivedPosts = posts.filter((item) => item.status === "archived");

  async function load() {
    const [result, classResult, materialResult] = await Promise.all([teacherRequest("/api/teacher/workspace"), teacherRequest("/api/teacher/classes"), api("/api/teacher/materials").catch(() => ({ uploads: [], unavailable: true }))]);
    setPosts(result.posts ?? []);
    setMaterials(materialResult.uploads ?? []);
    setMaterialsUnavailable(Boolean(materialResult.unavailable));
    setHasLoaded(true);
    setSavedQuestions((result.questions ?? []).filter((item) => item.status === "published"));
    setClasses(classResult.classes ?? []);
    setSelectedClassId((current) => (classResult.classes ?? []).some((item) => item.classId === current) ? current : classResult.classes?.[0]?.classId ?? "");
  }
  async function createClass(event) {
    event.preventDefault();
    await run(async () => {
      const { classroom } = await teacherRequest("/api/teacher/classes", { method: "POST", body: JSON.stringify({ name: className }) });
      setClassName("");
      setSelectedClassId(classroom.classId);
    }, "Class created. Share its join code with students.");
  }
  function rotateCode(classId) {
    void run(() => teacherRequest(`/api/teacher/classes/${encodeURIComponent(classId)}/rotate-code`, { method: "POST" }), "Join code rotated. Share the new code with students who still need to join.");
  }
  async function showRoster(classId) {
    if (rosterClassId === classId) { setRosterClassId(""); return; }
    setRosterClassId(classId); setRosterLoading(true); setError("");
    try {
      const { members } = await teacherRequest(`/api/teacher/classes/${encodeURIComponent(classId)}/members`);
      setRoster(members ?? []);
    } catch (reason) { setError(reason.message); }
    finally { setRosterLoading(false); }
  }
  async function removeMember(classId, userId) {
    setBusy(true); setError("");
    try {
      await teacherRequest(`/api/teacher/classes/${encodeURIComponent(classId)}/members/${encodeURIComponent(userId)}`, { method: "DELETE" });
      const { members } = await teacherRequest(`/api/teacher/classes/${encodeURIComponent(classId)}/members`);
      setRoster(members ?? []);
      setNotice("Student removed from the class. Their saved work remains in their account but is hidden until they rejoin.");
    } catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }
  async function refresh() {
    try { await load(); setError(""); }
    catch (reason) { setError(reason.message); }
  }
  useEffect(() => {
    void refresh();
  }, []);
  async function run(action, message) {
    setBusy(true); setError(""); setNotice("");
    try { await action(); await load(); setNotice(message); }
    catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }
  function publishPost(event, kind) {
    event.preventDefault();
    run(async () => {
      await teacherRequest("/api/teacher/posts", { method: "POST", body: JSON.stringify({ ...post, kind, classId: selectedClassId }) });
      setPost(emptyPost);
    }, `${kind === "assignment" ? "Assignment" : kind === "resource" ? "Resource" : "Announcement"} published to students.`);
  }
  function archive(kind, id) {
    run(() => api(`/api/teacher/${kind}/${encodeURIComponent(id)}/archive`, { method: "POST" }), `${kind === "posts" ? "Post" : "Question"} archived.`);
  }
  function uploadMaterial(event) {
    event.preventDefault();
    run(async () => {
      await api("/api/teacher/materials", { method: "POST", body: await materialPayload(material) });
      setMaterial({ kind: "text", topic: "waste", text: "", url: "" });
    }, "Material submitted for review. Students will not see it until staff approve it.");
  }
  function archiveMaterial(id) {
    run(() => api(`/api/teacher/materials/${encodeURIComponent(id)}/archive`, { method: "POST" }), "Material archived.");
  }

  function restore(id) {
    run(() => teacherRequest(`/api/teacher/posts/${encodeURIComponent(id)}/restore`, { method: "POST" }), "Post restored to students.");
  }

  const postCounts = [["Assignments", "assignment"], ["Announcements", "announcement"], ["Resources", "resource"]].map(([label, kind]) => ({ label, count: activePosts.filter((item) => item.kind === kind).length }));
  const postScale = Math.max(1, ...postCounts.map((item) => item.count));

  return <main id="main-content" className="dashboard-shell teacher-shell">
    <aside className="dashboard-sidebar teacher-sidebar" aria-label="Teacher navigation"><nav>{sections.map(([id, label, Icon]) => <button key={id} className={page === id ? "is-current" : ""} onClick={() => navigateToPage(id)}><Icon size={18} />{label}</button>)}</nav><div className="dashboard-side-note"><img src="/icon-logo-hero.svg" alt="" /><p>What you publish appears in the student workspace.</p><button onClick={onSignOut}><LogOut size={15} /> Sign out</button></div></aside>
    <div className="dashboard-main teacher-main"><div className="dashboard-heading"><div><p className="dashboard-context">EcoGyaan · Teachers</p><h1>{sections.find(([id]) => id === page)?.[1]}</h1><p>{page === "overview" ? "Keep learning moving, one clear post at a time." : page === "assignments" ? "Set the class and questions, choose how students take it, then review before anyone sees it." : page === "published" ? "Assignments currently visible to students." : page === "quiz" ? "Generate a three-level quiz from class notes, then publish it." : page === "reports" ? "Scores, answers, and exam signals for every attempted assignment and exam." : `Publish and manage ${page} for students.`}</p></div><div className="dashboard-heading-actions"><button className="dashboard-about" onClick={onStudent}>Back to home <ArrowRight size={15} /></button></div></div>
      {error && <p className="teacher-message is-error" role="alert">{error} <button type="button" onClick={refresh}>Retry</button></p>}{notice && <p className="teacher-message" role="status"><CheckCircle2 size={16} />{notice}</p>}
      {page === "profile" && <AccountProfile user={user} />}
      {!hasLoaded && !error && page !== "profile" && <Skeleton label="Loading teacher workspace" variant="page" rows={4} />}
      {hasLoaded && <>
      {page === "overview" && <section className="teacher-panel"><div className="dashboard-section-heading"><div><h2>Your classes</h2><p>Share a join code with students before publishing class content.</p></div></div><form className="teacher-form" onSubmit={createClass}><label>New class name<input value={className} onChange={(event) => setClassName(event.target.value)} maxLength={120} required /></label><button className="dashboard-new" disabled={busy}>Create class</button></form>{classes.length ? <div className="teacher-post-list">{classes.map((item) => <article key={item.classId}><div><h3>{item.name}</h3><p>Join code: <strong>{item.joinCode}</strong></p><small>Rotating a code keeps current members enrolled.</small>{rosterClassId === item.classId && <div><h4>Members</h4>{rosterLoading ? <Skeleton label="Loading class members" rows={2} /> : roster.length ? roster.map((member) => <p key={member.userId}>{member.name} <button type="button" onClick={() => removeMember(item.classId, member.userId)} disabled={busy}>Remove</button></p>) : <p>No students have joined yet.</p>}</div>}</div><button type="button" onClick={() => showRoster(item.classId)} disabled={rosterLoading}>{rosterClassId === item.classId ? "Hide members" : "View members"}</button><button type="button" onClick={() => rotateCode(item.classId)} disabled={busy}>Rotate code</button></article>)}</div> : <p>Create a class to publish assignments, announcements, and resources.</p>}</section>}
      {page === "overview" && <><section className="teacher-stats"><article><span>Assignments</span><strong>{activePosts.filter((item) => item.kind === "assignment").length}</strong><small>Published to students</small></article><article><span>Announcements</span><strong>{activePosts.filter((item) => item.kind === "announcement").length}</strong><small>Visible in student space</small></article><article><span>Assigned questions</span><strong>{activePosts.filter((item) => item.kind === "assignment").reduce((total, item) => total + (item.questions?.length || 0), 0)}</strong><small>In published assignments</small></article></section><section className="teacher-panel"><div className="dashboard-section-heading"><div><h2>Published content</h2><p>Current posts by type</p></div></div><div className="teacher-content-chart" role="img" aria-label={postCounts.map(({ label, count }) => `${label}: ${count}`).join("; ")}>{postCounts.map(({ label, count }) => <div className="teacher-content-row" key={label}><span>{label}</span><div className="teacher-content-track"><span style={{ width: `${count / postScale * 100}%` }} /></div><strong>{count}</strong></div>)}</div></section><section className="teacher-panel"><div className="dashboard-section-heading"><div><h2>Quick actions</h2><p>Create something for your class</p></div></div><div className="teacher-quick-actions">{sections.slice(1, 4).map(([id, label, Icon]) => <button key={id} onClick={() => navigateToPage(id)}><Icon size={22} /><strong>{label}</strong><ArrowRight size={17} /></button>)}</div></section><section className="teacher-panel"><div className="dashboard-section-heading"><div><h2>Recent posts</h2><p>Latest work shared with students</p></div></div><PostList posts={activePosts.slice(0, 4)} onArchive={(id) => archive("posts", id)} busy={busy} /></section></>}
      {page === "archived" && <section className="teacher-panel"><div className="dashboard-section-heading"><div><h2>Archived posts</h2><p>These posts are hidden from students. Restore a post to publish it again.</p></div></div>{archivedPosts.length ? <div className="teacher-post-list">{archivedPosts.map((item) => <article key={item.postId}><div><span>{item.kind} · {item.teacher}</span><h3>{item.title}</h3><p>{item.body}</p></div><button type="button" onClick={() => restore(item.postId)} disabled={busy}>Restore</button></article>)}</div> : <div className="teacher-empty">No archived posts.</div>}</section>}
      {page === "assignments" && <AssignmentBuilder classes={classes} selectedClassId={selectedClassId} onSelectClass={setSelectedClassId} savedQuestions={savedQuestions} onPublish={async (data) => { await teacherRequest("/api/teacher/posts", { method: "POST", body: JSON.stringify(data) }); await load(); navigateToPage("published"); }} />}
      {page === "published" && <section className="teacher-panel"><div className="dashboard-section-heading"><div><h2>Published assignments</h2><p>Question assignments appear in the student dashboard. Open Attempt reports for scores, answers, and exam signals.</p></div></div>{activePosts.some((item) => item.kind === "assignment") ? <div className="teacher-post-list">{activePosts.filter((item) => item.kind === "assignment").map((item) => <article key={item.postId}><div><span>{item.teacher} · {item.questions?.length || 0} questions · {item.submissionCount == null ? "Submission count unavailable in local demo" : `${item.submissionCount} submissions`}{item.dueAt ? ` · Target ${new Date(item.dueAt).toLocaleDateString()}` : ""}</span><h3>{item.title}</h3><p>{item.body}</p><small>{item.averageScorePercent == null ? `Average score appears after ${item.minimumAggregateSubmissions ?? 10} submissions.` : `Average score: ${item.averageScorePercent}% across ${item.submissionCount} submissions.`}</small></div><button type="button" onClick={() => archive("posts", item.postId)} disabled={busy}><Trash2 size={15} /> Archive</button></article>)}</div> : <div className="teacher-empty">No assignments published yet.</div>}</section>}
      {page === "exams" && <TeacherGradedExams />}
      {page === "reports" && <TeacherReports />}
      {page === "quiz" && <TeacherBloomQuiz classes={classes} selectedClassId={selectedClassId} onSelectClass={setSelectedClassId} onPublished={async () => { await load(); navigateToPage("published"); setNotice("Bloom quiz published. Students can take it from their assignments."); }} />}
      {page === "materials" && <TeacherMaterials materials={materials} material={material} setMaterial={setMaterial} unavailable={materialsUnavailable} busy={busy} onUpload={uploadMaterial} onArchive={archiveMaterial} />}
      {(page === "announcements" || page === "resources") && <><section className="teacher-panel"><div className="dashboard-section-heading"><div><h2>New {page === "resources" ? "resource" : "announcement"}</h2><p>Students will see this as soon as it is published.</p></div><Plus size={20} /></div><form className="teacher-form" onSubmit={(event) => publishPost(event, page === "resources" ? "resource" : "announcement")}><label>Class<select value={selectedClassId} onChange={(event) => setSelectedClassId(event.target.value)} required><option value="">Choose a class</option>{classes.map((item) => <option key={item.classId} value={item.classId}>{item.name}</option>)}</select></label><label>Topic<select value={post.topic} onChange={(event) => setPost({ ...post, topic: event.target.value })}><option value="all">All topics</option>{topics.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label><label className="teacher-wide">Title<input value={post.title} onChange={(event) => setPost({ ...post, title: event.target.value })} maxLength={160} required /></label>{page === "resources" && <label className="teacher-wide">HTTPS link<input type="url" value={post.url} onChange={(event) => setPost({ ...post, url: event.target.value })} pattern="https://.*" placeholder="https://example.edu/resource" required /></label>}<label className="teacher-wide">Details<textarea value={post.body} onChange={(event) => setPost({ ...post, body: event.target.value })} maxLength={3000} rows={5} required /></label><button className="dashboard-new" disabled={busy || !selectedClassId}>{busy ? "Publishing…" : "Publish to students"}<ArrowRight size={16} /></button></form></section><section className="teacher-panel"><div className="dashboard-section-heading"><div><h2>Published {page}</h2><p>Archive posts that are no longer current.</p></div></div><PostList posts={activePosts.filter((item) => item.kind === (page === "resources" ? "resource" : "announcement"))} onArchive={(id) => archive("posts", id)} busy={busy} /></section></>}
      </>}
    </div>
  </main>;
}

async function materialPayload(material) {
  const topic = material.topic || undefined;
  if (material.kind === "url") return { kind: "url", url: material.url.trim(), topic };
  if (material.kind === "pdf") {
    const file = material.file;
    if (!file) throw new Error("Choose a PDF of 10 MB or smaller.");
    if (file.size > 10 * 1024 * 1024) throw new Error("Choose a PDF of 10 MB or smaller.");
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("The PDF could not be read."));
      reader.readAsDataURL(file);
    });
    const content_base64 = String(dataUrl).split(",")[1];
    if (!content_base64) throw new Error("The PDF could not be read.");
    return { kind: "pdf", filename: file.name, mime_type: file.type || "application/pdf", content_base64, topic };
  }
  return { kind: "text", filename: "notes.txt", text: material.text.trim(), topic };
}

function TeacherMaterials({ materials, material, setMaterial, unavailable, busy, onUpload, onArchive }) {
  return <><section className="teacher-panel"><div className="dashboard-section-heading"><div><h2>Class materials</h2><p>Text, an HTTPS page, or a PDF. Approved material can ground later practice questions. It is not published to students by itself.</p></div><FileText size={20} /></div>{unavailable && <p className="teacher-message is-error" role="status">The retrieval service is offline, so materials cannot be saved right now.</p>}<form className="teacher-form" onSubmit={onUpload}><label>Kind<select value={material.kind} onChange={(event) => setMaterial({ ...material, kind: event.target.value })}><option value="text">Text</option><option value="url">HTTPS link</option><option value="pdf">PDF</option></select></label><label>Topic<select value={material.topic} onChange={(event) => setMaterial({ ...material, topic: event.target.value })}>{topics.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>{material.kind === "text" && <label className="teacher-wide">Notes<textarea value={material.text} onChange={(event) => setMaterial({ ...material, text: event.target.value })} minLength={40} maxLength={200000} rows={6} required /></label>}{material.kind === "url" && <label className="teacher-wide">HTTPS link<input type="url" value={material.url} onChange={(event) => setMaterial({ ...material, url: event.target.value })} pattern="https://.*" placeholder="https://example.edu/guide" required /></label>}{material.kind === "pdf" && <label className="teacher-wide">PDF<input type="file" accept="application/pdf,.pdf" onChange={(event) => setMaterial({ ...material, file: event.target.files?.[0] })} required /></label>}<button className="dashboard-new" disabled={busy || unavailable}>{busy ? "Sending…" : "Submit for review"}<ArrowRight size={16} /></button></form></section><section className="teacher-panel"><div className="dashboard-section-heading"><div><h2>Your uploads</h2><p>Pending items stay out of retrieval until a reviewer approves them.</p></div></div>{materials.length ? <div className="teacher-post-list">{materials.map((item) => <article key={item.upload_id}><div><span>{item.kind} · {item.status}{item.topic ? ` · ${item.topic}` : ""}</span><h3>{item.original_name || item.source_url || "Untitled material"}</h3><p>{item.extracted_text_preview || item.rejection_reason || "Waiting for review."}</p></div>{item.status !== "archived" && <button onClick={() => onArchive(item.upload_id)} disabled={busy}><Trash2 size={15} /> Archive</button>}</article>)}</div> : <div className="teacher-empty">No materials uploaded yet.</div>}</section></>;
}

function PostList({ posts, onArchive, busy }) {
  return posts.length ? <div className="teacher-post-list">{posts.map((post) => <article key={post.postId}><div><span>{post.kind} · {post.teacher}{post.dueAt ? ` · Due ${new Date(post.dueAt).toLocaleDateString()}` : ""}</span><h3>{post.title}</h3><p>{post.body}</p>{post.url && <a href={post.url} target="_blank" rel="noreferrer">Open resource</a>}</div><button onClick={() => onArchive(post.postId)} disabled={busy}><Trash2 size={15} /> Archive</button></article>)}</div> : <div className="teacher-empty">Nothing published here yet.</div>;
}
