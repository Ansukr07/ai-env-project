import { isIP } from "node:net";

function addressBytes(value) {
  if (typeof value !== "string") return null;
  const address = value.trim().split("%")[0];
  const version = isIP(address);
  if (version === 4) {
    const parts = address.split(".").map(Number);
    return { version, bytes: parts };
  }
  if (version !== 6) return null;
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(address);
  if (mapped && isIP(mapped[1]) === 4) return addressBytes(mapped[1]);
  const halves = address.toLowerCase().split("::");
  if (halves.length > 2) return null;
  const expand = (part) => part ? part.split(":") : [];
  const left = expand(halves[0]);
  const right = halves.length === 2 ? expand(halves[1]) : [];
  const groups = halves.length === 2
    ? [...left, ...Array(8 - left.length - right.length).fill("0"), ...right]
    : left;
  if (groups.length !== 8 || groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) return null;
  const bytes = groups.flatMap((group) => {
    const number = Number.parseInt(group, 16);
    return [number >> 8, number & 255];
  });
  return { version, bytes };
}

export function parseCampusCidrs(config) {
  if (typeof config !== "string" || !config.trim()) return [];
  return config.split(",").map((entry) => {
    const [address, prefixText, extra] = entry.trim().split("/");
    const parsed = addressBytes(address);
    const maximum = parsed?.version === 4 ? 32 : 128;
    const prefix = prefixText === undefined ? maximum : Number(prefixText);
    if (!parsed || extra !== undefined || !Number.isInteger(prefix) || prefix < 0 || prefix > maximum) {
      throw new Error(`Invalid campus network range: ${entry.trim()}`);
    }
    return { ...parsed, prefix };
  });
}

export function campusIpAllowed(ip, ranges) {
  const address = addressBytes(ip);
  if (!address || !Array.isArray(ranges)) return false;
  return ranges.some((range) => {
    if (range.version !== address.version) return false;
    const whole = Math.floor(range.prefix / 8);
    const remainder = range.prefix % 8;
    for (let index = 0; index < whole; index += 1) {
      if (address.bytes[index] !== range.bytes[index]) return false;
    }
    if (remainder) {
      const mask = (0xff << (8 - remainder)) & 0xff;
      if ((address.bytes[whole] & mask) !== (range.bytes[whole] & mask)) return false;
    }
    return true;
  });
}

// Express req.ip uses the socket address unless the app explicitly trusts a proxy.
// This middleware must never read X-Forwarded-For directly.
export function requireCampusNetwork(req, res, next) {
  let ranges;
  try { ranges = parseCampusCidrs(process.env.CAMPUS_EGRESS_CIDRS); }
  catch { return res.status(503).json({ error: "Campus network policy is misconfigured." }); }
  if (!ranges.length) return res.status(503).json({ error: "Campus network policy is not configured." });
  if (!campusIpAllowed(req.ip, ranges)) return res.status(403).json({ error: "Connect through the approved college network to continue." });
  next();
}
