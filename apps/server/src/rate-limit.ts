import type { RequestHandler } from "express";

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  now?: () => number;
}

interface BucketEntry {
  count: number;
  resetAt: number;
}

export function createRateLimiter(options: RateLimitOptions): RequestHandler {
  const { windowMs, max } = options;
  const getNow = options.now ?? (() => Date.now());
  const buckets = new Map<string, BucketEntry>();

  return (req, res, next) => {
    const now = getNow();
    const key = req.ip || req.socket.remoteAddress || "unknown";

    if (buckets.size > 1000) {
      for (const [entryKey, entry] of buckets) {
        if (entry.resetAt <= now) {
          buckets.delete(entryKey);
        }
      }
    }

    let entry = buckets.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 1, resetAt: now + windowMs };
      buckets.set(key, entry);
    } else {
      entry.count += 1;
    }

    const remaining = Math.max(0, max - entry.count);
    res.setHeader("X-RateLimit-Limit", String(max));
    res.setHeader("X-RateLimit-Remaining", String(remaining));
    res.setHeader("X-RateLimit-Reset", String(Math.ceil(entry.resetAt / 1000)));

    if (entry.count > max) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((entry.resetAt - now) / 1000),
      );
      res.setHeader("Retry-After", String(retryAfterSeconds));
      res.status(429).json({
        error: "Too many requests. Please try again later.",
        retryAfterSeconds,
      });
      return;
    }

    next();
  };
}
