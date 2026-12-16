import { signInWithCustomToken, signInWithEmailAndPassword, sendPasswordResetEmail } from "firebase/auth";
import type { UserCredential } from "firebase/auth";
import { auth } from "@/lib/firebase";

/** An Error with a Firebase-style code, so login forms can show their usual messages. */
function codedError(message: string, code?: string) {
  return Object.assign(new Error(message), code ? { code } : {});
}

/**
 * Signs in with an email or a username. Usernames are checked on the server, which never sends the
 * account's email address to the browser.
 */
export async function signInWithIdentifier(identifier: string, password: string): Promise<UserCredential> {
  const id = identifier.trim();
  if (id.includes("@")) return signInWithEmailAndPassword(auth, id, password);

  let res: Response;
  try {
    res = await fetch("/api/auth/username-login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: id, password }),
    });
  } catch {
    throw codedError("Network error. Please check your connection and try again.", "auth/network-request-failed");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || typeof data.token !== "string") {
    throw codedError(data.error || "Sign-in failed. Please try again.", data.code || (res.status === 429 ? "auth/too-many-requests" : undefined));
  }
  return signInWithCustomToken(auth, data.token);
}

/**
 * Sends a password reset link for an email or a username. Returns the message to show: for a
 * username it never names the address.
 */
export async function sendPasswordResetForIdentifier(identifier: string): Promise<string> {
  const id = identifier.trim();
  if (id.includes("@")) {
    await sendPasswordResetEmail(auth, id);
    return `Password reset link sent to ${id}! Check your inbox.`;
  }
  const res = await fetch("/api/auth/username-reset", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier: id }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw codedError(data.error || "Failed to send reset email.");
  return "If that username has an account, a password reset link is on its way to the email on file. Check your inbox.";
}
