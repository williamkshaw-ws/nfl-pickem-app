import { HttpError } from "@/lib/server-auth";

/**
 * Server-only helpers for signing in and resetting passwords by username. The email address behind
 * a username never leaves the server, so a username can't be turned into someone's email.
 */

const IDENTITY_TOOLKIT = "https://identitytoolkit.googleapis.com/v1/accounts";

export function cleanUsername(identifier: unknown): string {
  if (typeof identifier !== "string") throw new HttpError(400, "Username is required");
  const clean = identifier.trim();
  if (!clean || clean.length > 64 || clean.includes("@")) throw new HttpError(400, "Username is required");
  return clean;
}

/** The account behind a username, or null if there's none, it's banned, or it has no email. */
export async function findAccountByUsername(
  db: FirebaseFirestore.Firestore,
  username: string
): Promise<{ uid: string; email: string } | null> {
  let snapshot = await db.collection("users").where("username", "==", username.toLowerCase()).limit(1).get();
  if (snapshot.empty) {
    snapshot = await db.collection("users").where("username", "==", username).limit(1).get();
  }
  if (snapshot.empty) return null;
  const doc = snapshot.docs[0];
  const data = doc.data();
  if (data.banned || typeof data.email !== "string" || !data.email) return null;
  return { uid: doc.id, email: data.email };
}

type IdentityToolkitError = { error?: { message?: string } };

async function callIdentityToolkit(method: string, body: Record<string, unknown>, origin: string | null) {
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  if (!apiKey) throw new HttpError(503, "Sign-in is not configured");
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  // Browser API keys are often restricted to the site's own referrer
  if (origin) headers.Referer = `${origin}/`;
  const res = await fetch(`${IDENTITY_TOOLKIT}:${method}?key=${encodeURIComponent(apiKey)}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  const data = (await res.json().catch(() => ({}))) as IdentityToolkitError & Record<string, unknown>;
  return { ok: res.ok, data, code: (data.error?.message || "").split(" ")[0] };
}

/**
 * Checks a password with Firebase Auth. Returns the account's uid, or throws an HttpError with the
 * same "auth/..." code the client SDK would have produced, so the login forms keep their messages.
 */
export async function verifyPassword(email: string, password: string, origin: string | null): Promise<string> {
  const { ok, data, code } = await callIdentityToolkit(
    "signInWithPassword",
    { email, password, returnSecureToken: true },
    origin
  );
  if (ok && typeof data.localId === "string") return data.localId;
  if (code === "USER_DISABLED") throw new AuthCodeError(403, "auth/user-disabled", "This account has been disabled");
  if (code === "TOO_MANY_ATTEMPTS_TRY_LATER") {
    throw new AuthCodeError(429, "auth/too-many-requests", "Too many failed login attempts. Please try again later.");
  }
  if (["INVALID_PASSWORD", "EMAIL_NOT_FOUND", "INVALID_LOGIN_CREDENTIALS", "INVALID_EMAIL"].includes(code)) {
    throw invalidCredentials();
  }
  console.error("Username sign-in: unexpected Identity Toolkit response", code || "(no code)");
  throw new HttpError(502, "Sign-in is temporarily unavailable. Please try again.");
}

/** Asks Firebase to send its normal password-reset email to the account's address. */
export async function sendPasswordReset(email: string, origin: string | null): Promise<void> {
  const { ok, code } = await callIdentityToolkit("sendOobCode", { requestType: "PASSWORD_RESET", email }, origin);
  if (!ok) console.warn("Username password reset: Identity Toolkit refused", code || "(no code)");
}

/** An HttpError that also carries a Firebase-style "auth/..." code for the client. */
export class AuthCodeError extends HttpError {
  constructor(status: number, public code: string, message: string) {
    super(status, message);
  }
}

export function invalidCredentials() {
  return new AuthCodeError(401, "auth/invalid-credential", "Invalid email, username, or password. Please try again.");
}
