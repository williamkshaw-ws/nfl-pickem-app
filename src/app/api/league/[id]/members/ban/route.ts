import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import {
  requireUser,
  requireCommissioner,
  adminDb,
  errorResponse,
  HttpError,
} from "@/lib/server-auth";
import { enforceRateLimit } from "@/lib/rate-limit";
import { banRecordId, USER_BANS_COLLECTION, writeBanAudit, type UserBanRecord } from "@/lib/pool-bans";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const caller = await requireUser(request);
    enforceRateLimit(`league-ban:${caller.uid}`, 10, 10 * 60 * 1000, "Too many ban requests. Please wait a few minutes.");

    const { id: leagueId } = await params;
    if (!/^[A-Za-z0-9_-]{3,20}$/.test(leagueId)) {
      throw new HttpError(404, "League not found");
    }

    const { league: leagueData } = await requireCommissioner(leagueId, caller.uid);

    const body = await request.json();
    const { userId } = body || {};

    if (!userId || typeof userId !== "string" || !/^[A-Za-z0-9_-]{3,64}$/.test(userId)) {
      throw new HttpError(400, "Valid user ID is required");
    }

    if (userId === caller.uid) {
      throw new HttpError(400, "Commissioner cannot ban themselves");
    }

    const db = adminDb();
    const batch = db.batch();

    // 1. Add user to the league's banned list so they cannot rejoin
    const leagueRef = db.collection("leagues").doc(leagueId);
    batch.update(leagueRef, {
      bannedUserIds: FieldValue.arrayUnion(userId),
    });

    // Record who placed the ban so the admin users page can show and lift it
    const record: UserBanRecord = {
      userId,
      scope: "league",
      poolId: leagueId,
      poolCode: leagueId,
      poolName: leagueData.name || leagueData.settings?.leagueName || `League #${leagueId}`,
      reason: "Banned by the league commissioner",
      bannedBy: "commissioner",
      bannedAt: new Date().toISOString(),
    };
    batch.set(db.collection(USER_BANS_COLLECTION).doc(banRecordId("league", leagueId, userId)), record);

    // 2. Remove membership from this league
    const membershipId = `${leagueId}_${userId}`;
    const memRef = db.collection("memberships").doc(membershipId);
    batch.delete(memRef);

    // 3. Delete user's picks in this league
    const picksSnap = await db
      .collection("picks")
      .where("leagueId", "==", leagueId)
      .where("userId", "==", userId)
      .get();

    picksSnap.docs.forEach((doc) => batch.delete(doc.ref));

    await batch.commit();

    const commishProfile = (await db.collection("users").doc(caller.uid).get()).data();
    await writeBanAudit(db, {
      action: "ban",
      scope: "league",
      userId,
      poolId: leagueId,
      poolCode: leagueId,
      poolName: record.poolName,
      reason: record.reason,
      actor: {
        type: "commissioner",
        id: caller.uid,
        name: commishProfile?.username ? `@${commishProfile.username}` : commishProfile?.name || caller.uid,
      },
    }).catch((e) => console.warn("Ban audit log warning:", e));

    return NextResponse.json({ success: true, banned: true });
  } catch (err) {
    return errorResponse(err);
  }
}
