import { NextResponse } from "next/server";
import { adminDb, errorResponse } from "@/lib/server-auth";
import { adminAuth } from "@/lib/firebase-admin";
import { clearSharedRateLimit, enforceRateLimit, getClientIp, sharedLimitReached } from "@/lib/rate-limit";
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

    // Failed attempts per username are counted in Firestore, so the limit holds across servers
    const failKey = `username-login-fail:${username.toLowerCase()}`;
    if (await sharedLimitReached(failKey, 10, 15 * 60 * 1000, { record: false })) {
      throw new AuthCodeError(429, "auth/too-many-requests", "Too many failed login attempts. Please try again later.");
    }

    let uid: string;
    try {
      const account = await findAccountByUsername(adminDb(), username);
      // Unknown, banned and wrong-password all get the same answer
      if (!account) throw invalidCredentials();
      uid = await verifyPassword(account.email, password, new URL(request.url).origin);
      if (uid !== account.uid) throw invalidCredentials();
    } catch (err) {
      if (err instanceof AuthCodeError && err.code === "auth/invalid-credential") {
        await sharedLimitReached(failKey, 10, 15 * 60 * 1000);
      }
      throw err;
    }
    await clearSharedRateLimit(failKey);

    const token = await adminAuth.createCustomToken(uid);
    return NextResponse.json({ token }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof AuthCodeError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return errorResponse(err);
  }
}
