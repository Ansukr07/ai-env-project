function tokens(value) {
  return new Set(String(value ?? "").toLocaleLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").match(/[a-z0-9]+/g) ?? []);
}

export function isNearDuplicate(prompt, candidates, threshold = 0.78) {
  const current = tokens(prompt);
  if (!current.size) return false;
  for (const candidate of candidates) {
    const prior = tokens(candidate);
    if (!prior.size) continue;
    let intersection = 0;
    for (const token of current) if (prior.has(token)) intersection += 1;
    const similarity = intersection / (current.size + prior.size - intersection);
    if (similarity >= threshold) return true;
  }
  return false;
}
