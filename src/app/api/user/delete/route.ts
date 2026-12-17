import { NextResponse } from "next/server";
import {
  requireUser,
  adminDb,
  errorResponse,
  HttpError,
  reassignLeagueCommissioner,
  reassignUserBracketAndSquaresPools,
} from "@/lib/server-auth";
import { writeBanAudit } from "@/lib/pool-bans";
import { adminAuth } from "@/lib/firebase-admin";
import { enforceRateLimit, getClientIp } from "@/lib/rate-limit";

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    enforceRateLimit(`del-ip:${ip}`, 5, 15 * 60 * 1000, "Too many deletion requests. Please wait.");

    const caller = await requireUser(request);
    enforceRateLimit(`del-user:${caller.uid}`, 3, 15 * 60 * 1000, "Too many deletion attempts.");

    // Require recent re-authentication (within 5 minutes) to protect against stale/stolen tokens
    if (caller.authTime && (Date.now() / 1000) - caller.authTime > 300) {
      throw new HttpError(
        401,
        "Recent authentication required. Please re-enter your password to delete your account."
      );
    }

    const db = adminDb();
    const userId = caller.uid;

    // Get user doc to clean up username reservation
    const userDocSnap = await db.collection("users").doc(userId).get();
    const username = userDocSnap.data()?.username;

    // Keep a trail for admins (the audit log on /users) before the profile is gone
    await writeBanAudit(db, {
      action: "self_delete",
      scope: "account",
      userId,
      poolId: "",
      poolCode: "",
      poolName: "Account",
      reason: "Deleted their own account",
      actor: { type: "user", id: userId, name: username ? `@${username}` : "The user" },
    }).catch((e) => console.warn("Audit log warning:", e));

    // 1. If user is commissioner of any leagues, reassign to next member or delete empty league
    const commishLeaguesSnap = await db
      .collection("leagues")
      .where("commissionerId", "==", userId)
      .get();

    for (const leagueDoc of commishLeaguesSnap.docs) {
      await reassignLeagueCommissioner(db, leagueDoc.id, userId);
    }

    // Also reassign or clean up any owned Bracket or Squares pools
    await reassignUserBracketAndSquaresPools(db, userId);

    // 2. Delete user from Firebase Auth
    try {
      await adminAuth.deleteUser(userId);
    } catch (authErr) {
      console.warn("Firebase Auth delete warning:", authErr);
    }

    // 3. Delete user document and username reservation from Firestore
    if (username) {
      await db.collection("usernames").doc(username).delete().catch(() => {});
    }
    await db.collection("users").doc(userId).delete().catch(() => {});
    await db.collection("welcome_emails").doc(userId).delete().catch(() => {});

    // 4. Delete all league, bracket, and squares memberships & picks for this user in 450-doc chunks
    //    plus reminder logs, which keep a copy of the email address
    const [memSnap, bracketMemSnap, squaresMemSnap, picksSnap, reminderLogsSnap] = await Promise.all([
      db.collection("memberships").where("userId", "==", userId).get(),
      db.collection("bracket_memberships").where("userId", "==", userId).get(),
      db.collection("squares_memberships").where("userId", "==", userId).get(),
      db.collection("picks").where("userId", "==", userId).get(),
      db.collection("reminderLogs").where("userId", "==", userId).get(),
    ]);

    const docsToDelete = [
      ...memSnap.docs,
      ...bracketMemSnap.docs,
      ...squaresMemSnap.docs,
      ...picksSnap.docs,
      ...reminderLogsSnap.docs,
    ];
    const FIRESTORE_BATCH_LIMIT = 450;
    for (let i = 0; i < docsToDelete.length; i += FIRESTORE_BATCH_LIMIT) {
      const batch = db.batch();
      docsToDelete.slice(i, i + FIRESTORE_BATCH_LIMIT).forEach((doc) => batch.delete(doc.ref));
      await batch.commit().catch(() => {});
    }

    return NextResponse.json({
      success: true,
      message: "Account permanently deleted.",
    });
  } catch (err) {
    return errorResponse(err);
  }
}
