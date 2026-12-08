import { useEffect, useState } from "react";
import { ArrowRight, BookOpen, CheckCircle2, ClipboardList, LayoutDashboard, LogOut, Megaphone, Plus, Trash2 } from "lucide-react";
import AssignmentBuilder from "./AssignmentBuilder.jsx";

const topics = [["waste", "Waste & recycling"], ["water", "Water care"], ["energy", "Energy use"], ["ewaste", "E-waste"], ["plastics", "Single-use plastics"]];
const sections = [["overview", "Overview", LayoutDashboard], ["assignments", "Assignments", ClipboardList], ["announcements", "Announcements", Megaphone], ["resources", "Resources", BookOpen]];
const emptyPost = { topic: "all", title: "", body: "", dueAt: "", url: "" };

async function teacherRequest(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { "Content-Type": "application/json", ...options.headers } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "The teacher service is unavailable.");
  return body;
}

export default function TeacherDashboard({ user, onStudent, onSignOut }) {
  const [page, setPage] = useState("overview");
  const [posts, setPosts] = useState([]);
  const [savedQuestions, setSavedQuestions] = useState([]);
  const [post, setPost] = useState(emptyPost);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const activePosts = posts.filter((item) => item.status === "published");

  async function load() {
    const result = await teacherRequest("/api/teacher/workspace");
    setPosts(result.posts ?? []);
    setSavedQuestions((result.questions ?? []).filter((item) => item.status === "published"));
  }
  useEffect(() => { load().catch((reason) => setError(reason.message)); }, []);
  async function run(action, message) {
    setBusy(true); setError(""); setNotice("");
    try { await action(); await load(); setNotice(message); }
    catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }
  function publishPost(event, kind) {
    event.preventDefault();
    run(async () => {
      await teacherRequest("/api/teacher/posts", { method: "POST", body: JSON.stringify({ ...post, kind }) });
      setPost(emptyPost);
    }, `${kind === "assignment" ? "Assignment" : kind === "resource" ? "Resource" : "Announcement"} published to students.`);
  }
  function archive(kind, id) {
    run(() => teacherRequest(`/api/teacher/${kind}/${encodeURIComponent(id)}/archive`, { method: "POST" }), `${kind === "posts" ? "Post" : "Question"} archived.`);
  }

  return <main id="main-content" className="dashboard-shell teacher-shell">
    <aside className="dashboard-sidebar teacher-sidebar" aria-label="Teacher navigation"><nav>{sections.map(([id, label, Icon]) => <button key={id} className={page === id ? "is-current" : ""} onClick={() => { setPage(id); setError(""); setNotice(""); }}><Icon size={18} />{label}</button>)}</nav><div className="dashboard-side-note"><img src="/icon-logo-hero.svg" alt="" /><p>What you publish appears in the student workspace.</p><button onClick={onSignOut}><LogOut size={15} /> Sign out</button></div></aside>
    <div className="dashboard-main teacher-main"><div className="dashboard-heading"><div><p className="dashboard-context">EcoGyaan · Teachers</p><h1>{sections.find(([id]) => id === page)?.[1]}</h1><p>{page === "overview" ? "Keep learning moving, one clear post at a time." : `Publish and manage ${page} for students.`}</p></div><button className="dashboard-about" onClick={onStudent}>Back to home <ArrowRight size={15} /></button></div>
      {error && <p className="teacher-message is-error" role="alert">{error}</p>}{notice && <p className="teacher-message" role="status"><CheckCircle2 size={16} />{notice}</p>}
      {page === "overview" && <><section className="teacher-stats"><article><span>Assignments</span><strong>{activePosts.filter((item) => item.kind === "assignment").length}</strong><small>Published to students</small></article><article><span>Announcements</span><strong>{activePosts.filter((item) => item.kind === "announcement").length}</strong><small>Visible in student space</small></article><article><span>Assigned questions</span><strong>{activePosts.filter((item) => item.kind === "assignment").reduce((total, item) => total + (item.questions?.length || 0), 0)}</strong><small>In published assignments</small></article></section><section className="teacher-panel"><div className="dashboard-section-heading"><div><h2>Quick actions</h2><p>Create something for your class</p></div></div><div className="teacher-quick-actions">{sections.slice(1).map(([id, label, Icon]) => <button key={id} onClick={() => setPage(id)}><Icon size={22} /><strong>{label}</strong><ArrowRight size={17} /></button>)}</div></section><section className="teacher-panel"><div className="dashboard-section-heading"><div><h2>Recent posts</h2><p>Latest work shared with students</p></div></div><PostList posts={activePosts.slice(0, 4)} onArchive={(id) => archive("posts", id)} busy={busy} /></section></>}
      {page === "assignments" && <AssignmentBuilder posts={activePosts.filter((item) => item.kind === "assignment")} savedQuestions={savedQuestions} onPublish={async (data) => { await teacherRequest("/api/teacher/posts", { method: "POST", body: JSON.stringify(data) }); await load(); }} onArchive={(id) => archive("posts", id)} />}
      {(page === "announcements" || page === "resources") && <><section className="teacher-panel"><div className="dashboard-section-heading"><div><h2>New {page === "assignments" ? "assignment" : page === "resources" ? "resource" : "announcement"}</h2><p>Students will see this as soon as it is published.</p></div><Plus size={20} /></div><form className="teacher-form" onSubmit={(event) => publishPost(event, page === "assignments" ? "assignment" : page === "resources" ? "resource" : "announcement")}><label>Topic<select value={post.topic} onChange={(event) => setPost({ ...post, topic: event.target.value })}><option value="all">All topics</option>{topics.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>{page === "assignments" && <label>Due date (optional)<input type="date" value={post.dueAt} onChange={(event) => setPost({ ...post, dueAt: event.target.value })} /></label>}<label className="teacher-wide">Title<input value={post.title} onChange={(event) => setPost({ ...post, title: event.target.value })} maxLength={160} required /></label>{page === "resources" && <label className="teacher-wide">HTTPS link<input type="url" value={post.url} onChange={(event) => setPost({ ...post, url: event.target.value })} pattern="https://.*" placeholder="https://example.edu/resource" required /></label>}<label className="teacher-wide">Details<textarea value={post.body} onChange={(event) => setPost({ ...post, body: event.target.value })} maxLength={3000} rows={5} required /></label><button className="dashboard-new" disabled={busy}>{busy ? "Publishing…" : "Publish to students"}<ArrowRight size={16} /></button></form></section><section className="teacher-panel"><div className="dashboard-section-heading"><div><h2>Published {page}</h2><p>Archive posts that are no longer current.</p></div></div><PostList posts={activePosts.filter((item) => item.kind === (page === "assignments" ? "assignment" : page === "resources" ? "resource" : "announcement"))} onArchive={(id) => archive("posts", id)} busy={busy} /></section></>}
    </div>
  </main>;
}

function PostList({ posts, onArchive, busy }) {
  return posts.length ? <div className="teacher-post-list">{posts.map((post) => <article key={post.postId}><div><span>{post.kind} · {post.teacher}{post.dueAt ? ` · Due ${new Date(post.dueAt).toLocaleDateString()}` : ""}</span><h3>{post.title}</h3><p>{post.body}</p>{post.url && <a href={post.url} target="_blank" rel="noreferrer">Open resource</a>}</div><button onClick={() => onArchive(post.postId)} disabled={busy}><Trash2 size={15} /> Archive</button></article>)}</div> : <div className="teacher-empty">Nothing published here yet.</div>;
}
