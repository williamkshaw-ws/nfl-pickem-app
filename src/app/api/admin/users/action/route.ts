import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/admin-auth";
import { adminAuth } from "@/lib/firebase-admin";
import {
  adminDb,
  errorResponse,
  HttpError,
  reassignLeagueCommissioner,
  reassignUserBracketAndSquaresPools,
} from "@/lib/server-auth";

const FIRESTORE_BATCH_LIMIT = 450;

async function deleteDocsInChunks(
  db: ReturnType<typeof adminDb>,
  docs: FirebaseFirestore.QueryDocumentSnapshot[]
) {
  for (let i = 0; i < docs.length; i += FIRESTORE_BATCH_LIMIT) {
    const chunk = docs.slice(i, i + FIRESTORE_BATCH_LIMIT);
    const batch = db.batch();
    chunk.forEach((doc) => batch.delete(doc.ref));
    await batch.commit().catch(() => {});
  }
}

export async function POST(request: Request) {
  try {
    await requireAdminSession(request);

    const body = await request.json();
    const { userId, action } = body || {};

    if (!userId || typeof userId !== "string") {
      throw new HttpError(400, "User ID is required");
    }

    if (!action || !["ban", "unban", "delete"].includes(action)) {
      throw new HttpError(
        400,
        "Invalid action. Supported actions: 'ban', 'unban', 'delete'"
      );
    }

    const db = adminDb();

    if (action === "ban") {
      // 1. If this user is commissioner of any leagues, reassign commissioner to the next member
      const commishLeaguesSnap = await db
        .collection("leagues")
        .where("commissionerId", "==", userId)
        .get();

      for (const leagueDoc of commishLeaguesSnap.docs) {
        await reassignLeagueCommissioner(db, leagueDoc.id, userId);
      }

      // 2. Also reassign or clean up any owned Bracket or Squares pools
      await reassignUserBracketAndSquaresPools(db, userId);

      // 3. Remove all remaining memberships and picks across Pick'em, Bracket, and Squares
      const [memSnap, bracketMemSnap, squaresMemSnap, picksSnap] = await Promise.all([
        db.collection("memberships").where("userId", "==", userId).get(),
        db.collection("bracket_memberships").where("userId", "==", userId).get(),
        db.collection("squares_memberships").where("userId", "==", userId).get(),
        db.collection("picks").where("userId", "==", userId).get(),
      ]);

      const docsToPurge = [
        ...memSnap.docs,
        ...bracketMemSnap.docs,
        ...squaresMemSnap.docs,
        ...picksSnap.docs,
      ];
      if (docsToPurge.length > 0) {
        await deleteDocsInChunks(db, docsToPurge);
      }

      // 4. Disable user in Firebase Auth so they cannot sign in
      try {
        await adminAuth.updateUser(userId, { disabled: true });
        await adminAuth.revokeRefreshTokens(userId);
      } catch (authErr) {
        console.warn("Firebase Auth disable warning:", authErr);
      }

      // 5. Mark banned in Firestore
      await db.collection("users").doc(userId).set(
        {
          banned: true,
          bannedAt: new Date().toISOString(),
        },
        { merge: true }
      );

      return NextResponse.json({
        success: true,
        message:
          "User account banned, removed from active pools, and any commissioner roles were transferred.",
      });
    }

    if (action === "unban") {
      // 1. Re-enable user in Firebase Auth
      try {
        await adminAuth.updateUser(userId, { disabled: false });
      } catch (authErr) {
        console.warn("Firebase Auth enable warning:", authErr);
      }

      // 2. Unban in Firestore
      await db.collection("users").doc(userId).set(
        {
          banned: false,
          unbannedAt: new Date().toISOString(),
        },
        { merge: true }
      );

      return NextResponse.json({
        success: true,
        message: "User account unbanned",
      });
    }

    if (action === "delete") {
      // Read user doc first so we can release their username reservation
      const userDocSnap = await db.collection("users").doc(userId).get();
      const username = userDocSnap.data()?.username;

      // 1. If user is commissioner of any leagues, reassign commissioner to the next member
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

      // 3. Delete user profile and username reservation in Firestore
      if (username) {
        await db.collection("usernames").doc(username).delete().catch(() => {});
      }
      await db.collection("users").doc(userId).delete().catch(() => {});

      // 4. Delete all remaining league, bracket, and squares memberships for this user
      const [memSnap, bracketMemSnap, squaresMemSnap] = await Promise.all([
        db.collection("memberships").where("userId", "==", userId).get(),
        db.collection("bracket_memberships").where("userId", "==", userId).get(),
        db.collection("squares_memberships").where("userId", "==", userId).get(),
      ]);

      const memDocs = [...memSnap.docs, ...bracketMemSnap.docs, ...squaresMemSnap.docs];
      if (memDocs.length > 0) {
        await deleteDocsInChunks(db, memDocs);
      }

      // 5. Delete all picks submitted by this user
      const picksSnap = await db
        .collection("picks")
        .where("userId", "==", userId)
        .get();

      if (!picksSnap.empty) {
        await deleteDocsInChunks(db, picksSnap.docs);
      }

      // 6. Delete reminder logs, which keep a copy of the email address
      const reminderLogsSnap = await db.collection("reminderLogs").where("userId", "==", userId).get();
      if (!reminderLogsSnap.empty) {
        await deleteDocsInChunks(db, reminderLogsSnap.docs);
      }

      return NextResponse.json({
        success: true,
        message:
          "User permanently deleted. Any commissioner roles were transferred to the next member.",
      });
    }

    throw new HttpError(400, "Unhandled action");
  } catch (err) {
    return errorResponse(err);
  }
}
