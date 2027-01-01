/**
 * Small in-process sliding-window limiter for sensitive auth endpoints.
 * Suitable for a single KARO node; swap for a shared store if scaling out.
 */
const buckets = new Map<string, number[]>();

export function rateLimit(key: string, limit: number, windowMs: number): { ok: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const cutoff = now - windowMs;
  const entries = (buckets.get(key) ?? []).filter((time) => time > cutoff);
  if (entries.length >= limit) {
    const oldest = entries[0] ?? now;
    buckets.set(key, entries);
    return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)) };
  }
  entries.push(now);
  buckets.set(key, entries);
  if (buckets.size > 5000) {
    for (const [bucketKey, times] of buckets) {
      if (!times.some((time) => time > cutoff)) buckets.delete(bucketKey);
    }
  }
  return { ok: true, retryAfterSeconds: 0 };
}

export function resetRateLimits() {
  buckets.clear();
}
