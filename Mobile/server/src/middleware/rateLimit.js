import jwt from "jsonwebtoken";

/**
 * Per-client request limits, so one client can't flood the API or run up
 * the paid AI/voice services (Mistral, ElevenLabs).
 *
 * Signed-in requests are counted per user — many Filipino mobile users share
 * one public IP through their carrier, so counting by IP alone would block
 * people for each other's traffic. Requests without a valid token are
 * counted per IP. Counts live in memory (one server process), like the
 * login limiter in authController.
 */

const DEFAULT_MESSAGE = "Too many requests. Please wait a moment and try again.";

function clientIp(req) {
  const forwardedFor = req.headers["x-forwarded-for"];
  if (typeof forwardedFor === "string" && forwardedFor.length > 0) {
    return forwardedFor.split(",")[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || "unknown";
}

function clientKey(req) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (token && process.env.JWT_SECRET) {
    try {
      const payload = jwt.verify(token, process.env.JWT_SECRET);
      const userId = payload?.user_id || payload?.userId || payload?.sub;
      if (userId) return `user:${userId}`;
    } catch {
      // Expired or invalid token — fall back to the IP.
    }
  }
  return `ip:${clientIp(req)}`;
}

/**
 * Fixed-window limiter: at most `max` requests per `windowMs` for each client.
 * `skip(req)` exempts requests (e.g. payment webhooks).
 */
export function rateLimit({ windowMs, max, message = DEFAULT_MESSAGE, skip = () => false }) {
  const hits = new Map();

  // Drop expired windows so the map can't grow without bound.
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) if (entry.resetAt <= now) hits.delete(key);
  }, windowMs);
  sweep.unref();

  return (req, res, next) => {
    if (req.method === "OPTIONS" || skip(req)) return next();

    const key = clientKey(req);
    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;

    if (entry.count > max) {
      res.set("Retry-After", String(Math.ceil((entry.resetAt - now) / 1000)));
      return res.status(429).json({ error: message, rate_limited: true });
    }
    next();
  };
}
