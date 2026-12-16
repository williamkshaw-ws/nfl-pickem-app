import { NextResponse } from "next/server";
import { adminDb, errorResponse, HttpError } from "@/lib/server-auth";
import { enforceRateLimit, enforceSharedRateLimit, getClientIp } from "@/lib/rate-limit";
import { cleanUsername, findAccountByUsername } from "@/lib/username-auth-server";
import { sendPasswordResetFor } from "@/lib/password-reset";

/**
 * "Forgot password" for an email address or a username. Sends PocketPicks' reset email and always
 * gives the same answer, so it reveals neither the address behind a username nor whether an
 * account exists.
 */
export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    enforceRateLimit(`password-reset-min:${ip}`, 5, 60 * 1000, "Too many attempts. Please wait a minute and try again.");
    enforceRateLimit(`password-reset-hour:${ip}`, 20, 60 * 60 * 1000, "Too many attempts. Please try again later.");

    const body = await request.json().catch(() => ({}));
    const raw = typeof body?.identifier === "string" ? body.identifier.trim() : "";
    if (!raw || raw.length > 254) throw new HttpError(400, "Enter your email or username");

    // Per-account limit is shared across servers, so nobody can flood someone's inbox
    await enforceSharedRateLimit(
      `password-reset-id:${raw.toLowerCase()}`,
      3,
      60 * 60 * 1000,
      "A reset link was sent recently. Please check your inbox."
    );

    if (raw.includes("@")) {
      await sendPasswordResetFor(raw.toLowerCase());
    } else {
      const account = await findAccountByUsername(adminDb(), cleanUsername(raw));
      if (account) await sendPasswordResetFor(account.email);
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    return errorResponse(err);
  }
}
