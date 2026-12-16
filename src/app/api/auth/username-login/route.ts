import { NextResponse } from "next/server";
import { adminDb, errorResponse } from "@/lib/server-auth";
import { adminAuth } from "@/lib/firebase-admin";
import { enforceRateLimit, getClientIp } from "@/lib/rate-limit";
import {
  AuthCodeError,
  cleanUsername,
  findAccountByUsername,
  invalidCredentials,
  verifyPassword,
} from "@/lib/username-auth-server";

/**
 * Sign in with a username. The server checks the password against the account's email and returns
 * a Firebase custom token, so the email address is never sent to the browser.
 */
export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    enforceRateLimit(`username-login-min:${ip}`, 10, 60 * 1000, "Too many attempts. Please wait a minute and try again.");
    enforceRateLimit(`username-login-hour:${ip}`, 60, 60 * 60 * 1000, "Too many attempts. Please try again later.");

    const body = await request.json().catch(() => ({}));
    const username = cleanUsername(body?.identifier);
    const password = typeof body?.password === "string" ? body.password : "";
    if (!password || password.length > 4096) throw invalidCredentials();

    enforceRateLimit(
      `username-login-user:${username.toLowerCase()}`,
      10,
      15 * 60 * 1000,
      "Too many failed login attempts. Please try again later."
    );

    const account = await findAccountByUsername(adminDb(), username);
    // Unknown, banned and wrong-password all get the same answer
    if (!account) throw invalidCredentials();

    const uid = await verifyPassword(account.email, password, new URL(request.url).origin);
    if (uid !== account.uid) throw invalidCredentials();

    const token = await adminAuth.createCustomToken(uid);
    return NextResponse.json({ token }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof AuthCodeError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return errorResponse(err);
  }
}
