import { NextResponse } from "next/server";
import { adminDb, errorResponse } from "@/lib/server-auth";
import { enforceRateLimit, getClientIp } from "@/lib/rate-limit";
import { cleanUsername, findAccountByUsername, sendPasswordReset } from "@/lib/username-auth-server";

/**
 * "Forgot password" by username. Sends Firebase's reset email to the account's address and always
 * gives the same answer, so it reveals neither the email nor whether the username exists.
 */
export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    enforceRateLimit(`username-reset-min:${ip}`, 5, 60 * 1000, "Too many attempts. Please wait a minute and try again.");
    enforceRateLimit(`username-reset-hour:${ip}`, 20, 60 * 60 * 1000, "Too many attempts. Please try again later.");

    const body = await request.json().catch(() => ({}));
    const username = cleanUsername(body?.identifier);
    enforceRateLimit(`username-reset-user:${username.toLowerCase()}`, 3, 60 * 60 * 1000, "A reset link was sent recently. Please check your inbox.");

    const account = await findAccountByUsername(adminDb(), username);
    if (account) await sendPasswordReset(account.email, new URL(request.url).origin);

    return NextResponse.json({ success: true });
  } catch (err) {
    return errorResponse(err);
  }
}
