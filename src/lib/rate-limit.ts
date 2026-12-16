import crypto from "crypto";
import { HttpError, adminDb } from "./server-auth";

/**
 * Lightweight in-memory sliding-window rate limiter.
 *
 * NOTE: state lives in the memory of a single server instance. On serverless
 * hosts (e.g. Vercel) each warm instance keeps its own counters, so this is a
 * best-effort brake against brute force / spam, not a hard global guarantee.
 * For a hard limit, back this with a shared store (Upstash Redis / Vercel KV).
 */
type Bucket = { hits: number[] };

const buckets = new Map<string, Bucket>();
let lastSweep = Date.now();

function sweep(now: number) {
  if (now - lastSweep < 60_000) return;
  lastSweep = now;
  for (const [key, bucket] of buckets) {
    if (bucket.hits.length === 0 || now - bucket.hits[bucket.hits.length - 1] > 60 * 60_000) {
      buckets.delete(key);
    }
  }
}

/** Returns the caller's IP as reported by the proxy (first x-forwarded-for hop). */
export function getClientIp(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return request.headers.get("x-real-ip") || "unknown";
}

/**
 * Throws HttpError(429) if `key` has exceeded `limit` hits within `windowMs`.
 */
export function enforceRateLimit(key: string, limit: number, windowMs: number, message?: string) {
  const now = Date.now();
  sweep(now);
  const bucket = buckets.get(key) || { hits: [] };
  bucket.hits = bucket.hits.filter((t) => now - t < windowMs);
  if (bucket.hits.length >= limit) {
    buckets.set(key, bucket);
    throw new HttpError(429, message || "Too many requests. Please slow down and try again shortly.");
  }
  bucket.hits.push(now);
  buckets.set(key, bucket);
}

/** Records a hit only when called (used to count failures, e.g. wrong passwords). */
export function peekRateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket) return false;
  bucket.hits = bucket.hits.filter((t) => now - t < windowMs);
  return bucket.hits.length >= limit;
}

export function recordFailure(key: string) {
  const now = Date.now();
  sweep(now);
  const bucket = buckets.get(key) || { hits: [] };
  bucket.hits = bucket.hits.filter((t) => now - t <= 60 * 60_000);
  bucket.hits.push(now);
  buckets.set(key, bucket);
}

export function clearRateLimit(key: string) {
  buckets.delete(key);
}

// ---------------------------------------------------------------------------
// Shared limits (Firestore-backed)
// ---------------------------------------------------------------------------

/**
 * Limits that must hold across every server instance and survive restarts (sign-in, password
 * resets, admin login). Each key is one small Firestore doc in `rate_limits`, named by a hash so
 * usernames and emails aren't stored. Docs carry `expireAt` for an optional Firestore TTL policy.
 *
 * If Firestore can't be reached the check lets the request through (the in-memory limits above
 * still apply), so an outage never locks everyone out.
 */
function sharedDocRef(key: string) {
  const id = crypto.createHash("sha256").update(key).digest("hex").slice(0, 40);
  return adminDb().collection("rate_limits").doc(id);
}

/**
 * Returns true if `key` already has `limit` hits inside `windowMs`. Otherwise records a hit
 * (unless `record` is false) and returns false.
 */
export async function sharedLimitReached(
  key: string,
  limit: number,
  windowMs: number,
  { record = true }: { record?: boolean } = {}
): Promise<boolean> {
  try {
    const ref = sharedDocRef(key);
    return await adminDb().runTransaction(async (tx) => {
      const now = Date.now();
      const snap = await tx.get(ref);
      const raw = snap.exists ? snap.data()?.hits : null;
      const hits = (Array.isArray(raw) ? (raw as unknown[]) : []).filter(
        (t): t is number => typeof t === "number" && now - t < windowMs
      );
      if (hits.length >= limit) return true;
      if (record) {
        hits.push(now);
        tx.set(ref, { hits: hits.slice(-limit), expireAt: new Date(now + windowMs) });
      }
      return false;
    });
  } catch (err) {
    console.warn("Shared rate limit unavailable, allowing request:", err instanceof Error ? err.message : err);
    return false;
  }
}

/** Like enforceRateLimit, but shared across all server instances. */
export async function enforceSharedRateLimit(key: string, limit: number, windowMs: number, message?: string) {
  if (await sharedLimitReached(key, limit, windowMs)) {
    throw new HttpError(429, message || "Too many requests. Please slow down and try again shortly.");
  }
}

/** Forgets a shared key's hits (e.g. after a successful login). */
export async function clearSharedRateLimit(key: string) {
  try {
    await sharedDocRef(key).delete();
  } catch {
    // Best effort: the hits expire on their own
  }
}
