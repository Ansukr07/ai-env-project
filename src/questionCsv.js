export function parseQuestionCsv(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted && char === '"' && text[index + 1] === '"') { cell += '"'; index += 1; }
    else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) { row.push(cell); cell = ""; }
    else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(cell); if (row.some((item) => item.trim())) rows.push(row); row = []; cell = "";
    } else cell += char;
  }
  if (quoted) throw new Error("The CSV has an unclosed quote.");
  row.push(cell); if (row.some((item) => item.trim())) rows.push(row);
  if (rows.length < 2) throw new Error("Add a header row and at least one question.");
  const headers = rows.shift().map((item) => item.trim().toLowerCase().replace(/^\uFEFF/, ""));
  const required = ["topic", "difficulty", "question", "option_a", "option_b", "option_c", "correct_answer", "explanation"];
  if (required.some((name) => !headers.includes(name))) throw new Error(`CSV columns needed: ${required.join(", ")}.`);
  return rows.map((values, index) => {
    const item = Object.fromEntries(headers.map((name, column) => [name, values[column]?.trim() ?? ""]));
    const options = [item.option_a, item.option_b, item.option_c, item.option_d, item.option_e].filter(Boolean);
    const answer = "ABCDE".indexOf(item.correct_answer.toUpperCase());
    if (answer < 0 || answer >= options.length) throw new Error(`Row ${index + 2}: choose an existing answer from A–E.`);
    const question = { category: item.topic.toLowerCase(), difficulty: Number(item.difficulty), prompt: item.question, options, answer, explanation: item.explanation, ...(item.time_limit_seconds ? { timeLimitSeconds: Number(item.time_limit_seconds) } : {}) };
    if (!validQuestion(question)) throw new Error(`Row ${index + 2}: check the topic, difficulty, question, distinct choices, and explanation.`);
    return question;
  });
}

export function validQuestion(value) {
  return ["waste", "water", "energy", "ewaste", "plastics"].includes(value.category)
    && Number.isInteger(value.difficulty) && value.difficulty >= 1 && value.difficulty <= 3
    && typeof value.prompt === "string" && value.prompt.trim().length >= 12 && value.prompt.trim().length <= 600
    && Array.isArray(value.options) && value.options.length >= 3 && value.options.length <= 5
    && value.options.every((option) => typeof option === "string" && option.trim().length > 0 && option.trim().length <= 240)
    && new Set(value.options.map((option) => option.trim().toLowerCase())).size === value.options.length
    && Number.isInteger(value.answer) && value.answer >= 0 && value.answer < value.options.length
    && typeof value.explanation === "string" && value.explanation.trim().length >= 12 && value.explanation.trim().length <= 1200
    && (value.timeLimitSeconds == null || (Number.isInteger(value.timeLimitSeconds) && value.timeLimitSeconds >= 10 && value.timeLimitSeconds <= 3600));
}
