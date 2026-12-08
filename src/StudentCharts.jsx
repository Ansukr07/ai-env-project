import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BarChart3, TrendingUp } from "lucide-react";

const analysisTopicColors = { waste: "#57772f", water: "#39819b", energy: "#c27b35", ewaste: "#8665a8", plastics: "#bd5b55" };

export function DashboardTopicChart({ data, showComparison, isDemo }) {
  return <>
    <div className="dashboard-chart-legend">{showComparison && <span><i className="before-key" /> Before</span>}<span><i className="after-key" /> {isDemo ? "Sample score" : showComparison ? "After" : "Assignment score"}</span></div>
    <div className="dashboard-chart-visual">
      <div className="dashboard-chart-canvas" role="img" aria-label={`${isDemo ? "Illustrative sample" : showComparison ? "Before and after practice" : "Latest teacher assignment"} scores by topic: ${data.map(({ label, before, after }) => `${label}${before == null ? "" : `, ${before}% before`}${after == null ? ", no score" : `, ${after}% score`}`).join("; ")}`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" barGap={3} barCategoryGap="25%" margin={{ top: 4, right: 16, bottom: 4, left: 0 }} accessibilityLayer>
            <CartesianGrid horizontal={false} stroke="#e9e9e5" />
            <XAxis type="number" domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(value) => `${value}%`} tickLine={false} axisLine={false} fontSize={10} stroke="#777" />
            <YAxis type="category" dataKey="label" width={128} tickLine={false} axisLine={false} fontSize={11} stroke="#333" />
            <Tooltip formatter={(value, name) => [value == null ? "No result" : `${value}%`, name]} cursor={{ fill: "#f6f8f1" }} />
            {showComparison && <Bar dataKey="before" name="Before" fill="#b8c0b0" radius={[0, 3, 3, 0]} maxBarSize={15} />}
            <Bar dataKey="after" name={isDemo ? "Sample score" : showComparison ? "After" : "Assignment score"} fill="#a7e72b" radius={[0, 3, 3, 0]} maxBarSize={15} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  </>;
}

export function ResultsAnalysis({ sessions, loading, topics, demoSessions = [] }) {
  const usingDemo = !loading && sessions.length === 0;
  const chartSessions = usingDemo ? demoSessions : sessions;
  const trend = [...chartSessions].reverse().map((session, index) => {
    const date = session.createdAt ? new Date(session.createdAt) : null;
    const point = { name: date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString(undefined, { month: "short", day: "numeric" }) : `Assessment ${index + 1}`, before: session.results?.scoreBefore ?? null, after: session.results?.scoreAfter ?? null };
    for (const topic of topics) point[topic.id] = session.results?.categories?.find((category) => category.id === topic.id)?.postScore ?? null;
    return point;
  });
  const latest = chartSessions[0]?.results;
  return <section className="analysis-page" aria-label="Personal results analysis">
    <div className="analysis-summary">
      <article><span>{usingDemo ? "Example assessments" : "Assessments completed"}</span><strong>{loading ? "—" : usingDemo ? chartSessions.length : sessions.length}</strong><small>{usingDemo ? "Illustrative data only" : "Your saved practice history"}</small></article>
      <article><span>Latest final score</span><strong>{latest?.scoreAfter == null ? "—" : `${latest.scoreAfter}%`}</strong><small>Sampled answers, not a grade</small></article>
      <article><span>Change in latest assessment</span><strong>{latest?.changePoints == null ? "—" : `${latest.changePoints > 0 ? "+" : ""}${latest.changePoints} pts`}</strong><small>{latest ? `From ${latest.scoreBefore}% before practice` : "Complete an assessment to see change"}</small></article>
    </div>
    {loading ? <div className="analysis-empty">Loading your saved results…</div> : chartSessions.length ? <>
      {usingDemo && <p className="analysis-demo-note"><strong>Illustrative demo data</strong> · These sample scores show how the charts work. Your saved assessment scores will replace them when available.</p>}
      <section className="dashboard-chart-panel analysis-chart-panel" aria-labelledby="analysis-score-title"><div className="dashboard-section-heading"><div><h2 id="analysis-score-title">Overall score over time</h2><p>Baseline and final check for each completed assessment</p></div><TrendingUp size={21} /></div><div className="analysis-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={trend} margin={{ top: 12, right: 16, left: -14, bottom: 4 }}><CartesianGrid stroke="#ececea" vertical={false} /><XAxis dataKey="name" tick={{ fill: "#666", fontSize: 11 }} axisLine={false} tickLine={false} /><YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tick={{ fill: "#777", fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={(value) => `${value}%`} /><Tooltip formatter={(value) => [`${value}%`]} contentStyle={{ border: "1px solid #e3e3e0", borderRadius: 5, fontSize: 12 }} /><Legend wrapperStyle={{ fontSize: 11, paddingTop: 12 }} /><Line name="Before practice" type="monotone" dataKey="before" stroke="#a9aaa4" strokeWidth={2} dot={{ r: 3 }} connectNulls /><Line name="After practice" type="monotone" dataKey="after" stroke="#648a2c" strokeWidth={2.5} dot={{ r: 4 }} connectNulls /></LineChart></ResponsiveContainer></div></section>
      <section className="dashboard-chart-panel analysis-chart-panel" aria-labelledby="analysis-topic-title"><div className="dashboard-section-heading"><div><h2 id="analysis-topic-title">Topic performance over time</h2><p>Final check scores across the five sustainability topics</p></div><BarChart3 size={21} /></div><div className="analysis-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={trend} margin={{ top: 12, right: 16, left: -14, bottom: 4 }}><CartesianGrid stroke="#ececea" vertical={false} /><XAxis dataKey="name" tick={{ fill: "#666", fontSize: 11 }} axisLine={false} tickLine={false} /><YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tick={{ fill: "#777", fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={(value) => `${value}%`} /><Tooltip formatter={(value) => [`${value}%`]} contentStyle={{ border: "1px solid #e3e3e0", borderRadius: 5, fontSize: 12 }} /><Legend wrapperStyle={{ fontSize: 11, paddingTop: 12 }} />{topics.map((topic) => <Line key={topic.id} name={topic.label} type="monotone" dataKey={topic.id} stroke={analysisTopicColors[topic.id]} strokeWidth={2} dot={{ r: 3 }} connectNulls />)}</LineChart></ResponsiveContainer></div></section>
      <p className="dashboard-chart-foot">{usingDemo ? "Example values only; this is not your personal assessment history." : "Each point uses a small set of sampled questions. These scores are exploratory signals, not validated measures of mastery or learning."}</p>
    </> : <div className="analysis-empty"><BarChart3 size={36} /><strong>Your progress graphs will appear here.</strong><p>Complete and save an assessment to start your personal score history.</p></div>}
  </section>;
}
