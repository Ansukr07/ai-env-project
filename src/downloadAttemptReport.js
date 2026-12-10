function cell(value) {
  const raw = value == null ? "" : String(value);
  const text = /^[\s]*[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${text.replaceAll('"', '""')}"`;
}

const columns = ["Type", "Assessment", "Student name", "Student email", "Student ID", "Status", "Started", "Completed", "Score", "Total", "Question number", "Question", "Student answer", "Correct answer", "Result", "Marks", "Signal", "Signal time", "Review decision", "Review reason", "Review note"];

export function attemptReportCsv(report, examId = null) {
  const rows = [columns];
  const assessments = [
    ...(examId ? [] : (report.assignments || []).map((item) => ({ ...item, type: "Assignment" }))),
    ...(report.exams || []).filter((item) => !examId || item.examId === examId).map((item) => ({ ...item, type: "Graded exam" })),
  ];
  for (const assessment of assessments) for (const attempt of assessment.attempts || []) {
    const base = [assessment.type, assessment.title, attempt.name, attempt.email, attempt.userId, attempt.status, attempt.startedAt, attempt.completedAt, attempt.score, attempt.total];
    const notes = assessment.type === "Graded exam"
      ? ["Browser signals require human context; they are not proof of misconduct."]
      : ["Assignment integrity events are review signals, not proof of misconduct."];
    const questions = attempt.items?.length ? attempt.items : [null];
    const signals = assessment.type === "Graded exam" ? attempt.incidents || [] : attempt.events || [];
    const length = Math.max(questions.length, signals.length, 1);
    for (let index = 0; index < length; index += 1) {
      const question = questions[index];
      const signal = signals[index];
      const chosen = question?.selected == null ? "No answer" : question.options?.[question.selected] ?? "No answer";
      rows.push([...base,
        question ? index + 1 : "", question?.prompt, question ? chosen : "", question ? question.options?.[question.correct] : "",
        question ? (question.selected == null ? "Skipped" : question.selected === question.correct ? "Correct" : "Incorrect") : "",
        question?.marks, signal?.kind || signal?.code, signal?.receivedAt || signal?.at, signal?.decision, signal?.reviewReason, index === 0 ? notes[0] : "",
      ]);
    }
  }
  return `\uFEFF${rows.map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;
}

export function downloadAttemptReport(report, examId = null) {
  const csv = attemptReportCsv(report, examId);
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = examId ? `ecogyaan-exam-${examId}-attempts.csv` : "ecogyaan-attempt-reports.csv";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
