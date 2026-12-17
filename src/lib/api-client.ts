"use client";
import { auth } from "@/lib/firebase";
import { signOut } from "firebase/auth";

let signingOutSuspended = false;

/**
 * The server refuses every request from a site-banned account with code "account_suspended".
 * When that happens, sign out here and go to the login page, which explains why.
 */
async function handleSuspended(res: Response) {
  if (res.status !== 403 || signingOutSuspended || typeof window === "undefined") return;
  const body = await res.clone().json().catch(() => null);
  if (body?.code !== "account_suspended") return;
  signingOutSuspended = true;
  await signOut(auth).catch(() => {});
  window.location.assign("/auth/login?suspended=1");
}

/**
 * fetch() wrapper that attaches the signed-in user's Firebase ID token.
 * All /api/league routes require this.
 */
export async function authFetch(input: string, init: RequestInit = {}) {
  const user = auth.currentUser;
  const headers = new Headers(init.headers);
  if (user) {
    try {
      const token = await user.getIdToken();
      headers.set("Authorization", `Bearer ${token}`);
    } catch (e) {
      console.warn("Could not retrieve auth token:", e);
    }
  }
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const res = await fetch(input, { ...init, headers });
  if (user) await handleSuspended(res);
  return res;
}

/**
 * Pre-fetches a league's initial payload into localStorage before navigating to /league/[id],
 * so LeagueClient renders immediately with zero skeleton flash after login or home redirect.
 */
export async function prefetchLeagueIntoCache(leagueId: string): Promise<void> {
  if (typeof window === "undefined" || !leagueId) return;
  const user = auth.currentUser;
  if (!user) return;
  try {
    localStorage.setItem("last_auth_uid", user.uid);
    const cacheKey = `league_cache_v1:${leagueId}:${user.uid}`;
    const existing = localStorage.getItem(cacheKey);
    if (existing) {
      const parsed = JSON.parse(existing) as { savedAt?: number };
      if (parsed?.savedAt && Date.now() - parsed.savedAt < 30_000) {
        return;
      }
    }
    const res = await authFetch(`/api/league/${leagueId}`);
    if (!res.ok) return;
    const json = await res.json();
    localStorage.setItem(cacheKey, JSON.stringify({ savedAt: Date.now(), data: json }));
  } catch {
    // Non-critical optimization; LeagueClient will still fetch on mount
  }
}

const WELCOME_DONE_PREFIX = "pp_welcome_done:";

/**
 * Asks the server to send the one-time welcome email. The server checks verification and
 * sends at most once; this only avoids repeat calls from the same browser once it's settled.
 */
export async function requestWelcomeEmail(): Promise<void> {
  const user = auth.currentUser;
  if (!user || typeof window === "undefined") return;
  const key = WELCOME_DONE_PREFIX + user.uid;
  try {
    if (localStorage.getItem(key)) return;
  } catch {
    return;
  }
  try {
    const res = await authFetch("/api/user/welcome", { method: "POST" });
    if (!res.ok) return;
    const body = (await res.json().catch(() => null)) as { sent?: boolean; reason?: string } | null;
    if (body && (body.sent || body.reason === "already_sent" || body.reason === "not_eligible")) {
      localStorage.setItem(key, "1");
    }
  } catch {
    // Try again on a later visit
  }
}
