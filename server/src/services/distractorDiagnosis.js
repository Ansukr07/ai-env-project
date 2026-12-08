export function misconceptionForAnswer(question, selected, skipped = false) {
  if (skipped || selected === question.answer) return undefined;
  const tag = question.optionMisconceptions?.[selected];
  return typeof tag === "string" && tag.trim()
    ? tag.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 120) || undefined
    : undefined;
}
