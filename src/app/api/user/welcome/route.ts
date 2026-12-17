import { NextResponse } from "next/server";
import { Resend } from "resend";
import { adminAuth } from "@/lib/firebase-admin";
import { requireUser, adminDb, errorResponse } from "@/lib/server-auth";
import { buildWelcomeEmail, isWelcomeEmailEligible } from "@/lib/welcome-email";

const resend = new Resend(process.env.RESEND_API_KEY);

/**
 * Sends the one-time welcome email once the caller's email is verified.
 * Safe to call on every sign-in: a `welcome_emails/{uid}` marker makes it send at most once,
 * and accounts created before the welcome email shipped are skipped.
 */
export async function POST(req: Request) {
  try {
    const caller = await requireUser(req);
    // The ID token can predate verification, so ask Auth directly.
    const authUser = await adminAuth.getUser(caller.uid);
    if (!authUser.email || !authUser.emailVerified) {
      return NextResponse.json({ sent: false, reason: "unverified" });
    }
    if (!isWelcomeEmailEligible(authUser.metadata.creationTime, authUser.emailVerified)) {
      return NextResponse.json({ sent: false, reason: "not_eligible" });
    }

    const db = adminDb();
    const markerRef = db.collection("welcome_emails").doc(caller.uid);
    try {
      await markerRef.create({ sentAt: new Date().toISOString() });
    } catch {
      return NextResponse.json({ sent: false, reason: "already_sent" });
    }

    const profileSnap = await db.collection("users").doc(caller.uid).get().catch(() => null);
    const profile = profileSnap?.exists ? profileSnap.data() : undefined;
    const name = String(profile?.name || authUser.displayName || "").split(" ")[0];

    const { subject, html } = buildWelcomeEmail(name);
    const { error } = await resend.emails.send({
      from: "PocketPicks <noreply@pocketpicks.app>",
      to: authUser.email,
      subject,
      html,
    });
    if (error) {
      console.error("Welcome email failed:", error);
      // Let a later sign-in try again.
      await markerRef.delete().catch(() => {});
      return NextResponse.json({ sent: false, reason: "send_failed" });
    }
    return NextResponse.json({ sent: true });
  } catch (error) {
    return errorResponse(error);
  }
}
