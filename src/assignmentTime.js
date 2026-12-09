export function clockSkewMs(serverNow, clientNow = Date.now()) {
  const server = new Date(serverNow).getTime();
  if (!Number.isFinite(server)) return 0;
  return server - clientNow;
}

export function remainingSeconds(deadlineAt, skewMs = 0, clientNow = Date.now()) {
  const deadline = new Date(deadlineAt).getTime();
  if (!Number.isFinite(deadline)) return 0;
  return Math.max(0, Math.ceil((deadline - (clientNow + skewMs)) / 1000));
}
