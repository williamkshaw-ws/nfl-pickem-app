import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/admin-auth";
import { adminAuth } from "@/lib/firebase-admin";
import {
  adminDb,
  errorResponse,
  HttpError,
  clearSuspensionCache,
  reassignLeagueCommissioner,
  reassignUserBracketAndSquaresPools,
} from "@/lib/server-auth";
import {
  banRecordId,
  banUserFromPool,
  cleanBanReason,
  isPoolBanScope,
  unbanUserFromPool,
  USER_BANS_COLLECTION,
  writeBanAudit,
  type BanActor,
  type UserBanRecord,
} from "@/lib/pool-bans";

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
    const admin = await requireAdminSession(request);
    const actor: BanActor = { type: "admin", id: admin.username, name: admin.username };

    const body = await request.json();
    const { userId, action } = body || {};
    // "site" (the default) bans the whole account; "league", "squares" or "bracket" bans from one pool.
    const scope = body?.scope === undefined || body?.scope === "site" ? "site" : body.scope;
    const poolId = typeof body?.poolId === "string" ? body.poolId.trim() : "";
    const reason = cleanBanReason(body?.reason);

    if (!userId || typeof userId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(userId)) {
      throw new HttpError(400, "User ID is required");
    }
    if (scope !== "site" && !isPoolBanScope(scope)) {
      throw new HttpError(400, "Invalid ban scope. Use 'site', 'league', 'squares' or 'bracket'");
    }
    if (scope !== "site" && action !== "delete" && !poolId) {
      throw new HttpError(400, "Pick the pool to ban this user from");
    }
    if (action === "ban" && reason.length < 3) {
      throw new HttpError(400, "Please give a reason for the ban");
    }
    if (action === "delete" && reason.length < 3) {
      throw new HttpError(400, "Please give a reason for deleting this account");
    }
    if (action === "unban" && reason.length < 3) {
      throw new HttpError(400, "Please give a reason for lifting the ban");
    }

    if (!action || !["ban", "unban", "delete"].includes(action)) {
      throw new HttpError(
        400,
        "Invalid action. Supported actions: 'ban', 'unban', 'delete'"
      );
    }

    const db = adminDb();

    if (action === "ban" && isPoolBanScope(scope)) {
      const userSnap = await db.collection("users").doc(userId).get();
      if (!userSnap.exists) {
        // Auth-only accounts have no profile doc; still allow the ban as long as Firebase knows them.
        await adminAuth.getUser(userId).catch(() => {
          throw new HttpError(404, "User not found");
        });
      }
      const result = await banUserFromPool(db, { scope, poolId, userId, reason, actor });
      return NextResponse.json({
        success: true,
        ...result,
        message: result.commissionerReassigned
          ? `User banned from ${result.poolName}. They ran it, so the commissioner role moved to the next member (or the empty pool was deleted).`
          : `User banned from ${result.poolName} and removed from it.`,
      });
    }

    if (action === "unban" && isPoolBanScope(scope)) {
      const result = await unbanUserFromPool(db, { scope, poolId, userId, reason, actor });
      return NextResponse.json({
        success: true,
        ...result,
        message: `User unbanned from ${result.poolName}. They can rejoin with the code.`,
      });
    }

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

      // 5. Mark banned in Firestore. The reason lives in the ban record and the audit log, not here.
      const bannedAt = new Date().toISOString();
      await db.collection("users").doc(userId).set(
        {
          banned: true,
          bannedAt,
        },
        { merge: true }
      );
      const record: UserBanRecord = {
        userId,
        scope: "site",
        poolId: "",
        poolCode: "",
        poolName: "Entire site",
        reason,
        bannedBy: "admin",
        bannedAt,
      };
      await db.collection(USER_BANS_COLLECTION).doc(banRecordId("site", "", userId)).set(record);
      // Takes effect on this server straight away (other servers within 30 seconds)
      clearSuspensionCache(userId);
      await writeBanAudit(db, {
        action: "ban",
        scope: "site",
        userId,
        poolId: "",
        poolCode: "",
        poolName: "Entire site",
        reason,
        actor,
      });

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
      await db.collection(USER_BANS_COLLECTION).doc(banRecordId("site", "", userId)).delete();
      clearSuspensionCache(userId);
      await writeBanAudit(db, {
        action: "unban",
        scope: "site",
        userId,
        poolId: "",
        poolCode: "",
        poolName: "Entire site",
        reason,
        actor,
      });

      return NextResponse.json({
        success: true,
        message: "User account unbanned",
      });
    }

    if (action === "delete") {
      // Read user doc first so we can release their username reservation
      const userDocSnap = await db.collection("users").doc(userId).get();
      const username = userDocSnap.data()?.username;

      // Log first, while the profile still exists to name them in the audit log
      await writeBanAudit(db, {
        action: "delete_account",
        scope: "account",
        userId,
        poolId: "",
        poolCode: "",
        poolName: "Account",
        reason,
        actor,
      });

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

      // 6. Delete reminder logs, which keep a copy of the email address, and ban records
      const [reminderLogsSnap, banRecordsSnap] = await Promise.all([
        db.collection("reminderLogs").where("userId", "==", userId).get(),
        db.collection(USER_BANS_COLLECTION).where("userId", "==", userId).get(),
      ]);
      if (!reminderLogsSnap.empty) {
        await deleteDocsInChunks(db, reminderLogsSnap.docs);
      }
      if (!banRecordsSnap.empty) {
        await deleteDocsInChunks(db, banRecordsSnap.docs);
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
