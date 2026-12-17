import { NextResponse } from "next/server";
import type { DocumentData } from "firebase-admin/firestore";
import { requireAdminSession } from "@/lib/admin-auth";
import { adminAuth } from "@/lib/firebase-admin";
import { adminDb, errorResponse, poolBannedUserIds, type PoolBanScope } from "@/lib/server-auth";
import {
  banRecordId,
  poolDisplayCode,
  poolDisplayName,
  USER_BANS_COLLECTION,
  type UserBanRecord,
} from "@/lib/pool-bans";

/** One active pool ban shown on the admin users page. */
export interface AdminPoolBan {
  scope: PoolBanScope;
  poolId: string;
  poolCode: string;
  poolName: string;
  reason: string;
  bannedBy: "admin" | "commissioner";
  bannedAt: string | null;
}

export interface AdminUserData {
  id: string;
  uid: string;
  username: string;
  name: string;
  email: string;
  emailVerified: boolean;
  disabled: boolean;
  banned: boolean;
  /** Reason given for a site-wide ban ("" if none or not banned). */
  banReason: string;
  bannedAt: string | null;
  /** Active bans from individual leagues, squares boards and bracket pools. */
  poolBans: AdminPoolBan[];
  createdAt: string;
  lastSignInTime: string | null;
  leagues: {
    id: string;
    name: string;
    role: "commissioner" | "member";
    type: "pickem" | "bracket" | "squares";
    joinedAt?: string;
  }[];
}

async function listAllAuthUsers() {
  const users: Awaited<ReturnType<typeof adminAuth.listUsers>>["users"] = [];
  let pageToken: string | undefined;
  do {
    const res = await adminAuth.listUsers(1000, pageToken);
    users.push(...res.users);
    pageToken = res.pageToken;
  } while (pageToken);
  return { users };
}

export async function GET(request: Request) {
  try {
    await requireAdminSession(request);

    const db = adminDb();

    // Fetch auth users, firestore user profiles, and pools/memberships across all 3 formats in parallel
    const [
      authList,
      firestoreUsersSnap,
      leaguesSnap,
      membershipsSnap,
      bracketPoolsSnap,
      bracketMembershipsSnap,
      squaresPoolsSnap,
      squaresMembershipsSnap,
      banRecordsSnap,
    ] = await Promise.all([
      listAllAuthUsers().catch((err) => {
        console.warn("Failed to list auth users:", err);
        return { users: [] };
      }),
      db.collection("users").get(),
      db.collection("leagues").get(),
      db.collection("memberships").get(),
      db.collection("bracket_pools").get(),
      db.collection("bracket_memberships").get(),
      db.collection("squares_pools").get(),
      db.collection("squares_memberships").get(),
      db.collection(USER_BANS_COLLECTION).get(),
    ]);

    // Pool bans: the pool documents' bannedUserIds lists are what's enforced; ban records add the
    // reason. A ban without a record (placed before records existed) still shows, with no reason.
    const banRecords = new Map<string, UserBanRecord>();
    banRecordsSnap.forEach((doc) => banRecords.set(doc.id, doc.data() as UserBanRecord));
    const userPoolBans: Record<string, AdminPoolBan[]> = {};
    const collectPoolBans = (scope: PoolBanScope, snap: FirebaseFirestore.QuerySnapshot) => {
      snap.forEach((doc) => {
        const data = doc.data();
        for (const uid of poolBannedUserIds(data)) {
          const rec = banRecords.get(banRecordId(scope, doc.id, uid));
          (userPoolBans[uid] ||= []).push({
            scope,
            poolId: doc.id,
            poolCode: poolDisplayCode(scope, doc.id, data),
            poolName: poolDisplayName(scope, doc.id, data),
            reason: rec?.reason || "",
            bannedBy: rec?.bannedBy || "commissioner",
            bannedAt: rec?.bannedAt || null,
          });
        }
      });
    };
    collectPoolBans("league", leaguesSnap);
    collectPoolBans("squares", squaresPoolsSnap);
    collectPoolBans("bracket", bracketPoolsSnap);

    type PoolEntry = AdminUserData["leagues"][number];
    const userPoolsMap: Record<string, Map<string, PoolEntry>> = {};

    const upsertUserPool = (uid: string, entry: PoolEntry) => {
      if (!uid || !entry.id) return;
      if (!userPoolsMap[uid]) {
        userPoolsMap[uid] = new Map<string, PoolEntry>();
      }
      const mapKey = `${entry.type}:${entry.id}`;
      const existing = userPoolsMap[uid].get(mapKey);
      if (!existing) {
        userPoolsMap[uid].set(mapKey, entry);
      } else {
        userPoolsMap[uid].set(mapKey, {
          ...existing,
          name: entry.name || existing.name,
          role: existing.role === "commissioner" || entry.role === "commissioner" ? "commissioner" : "member",
          joinedAt: existing.joinedAt || entry.joinedAt,
        });
      }
    };

    // 1. Pick'em & Survivor leagues
    const leaguesMap: Record<string, { name: string; commissionerId: string }> = {};
    leaguesSnap.forEach((doc) => {
      const data = doc.data();
      leaguesMap[doc.id] = {
        name: data.name || data.settings?.leagueName || `League #${doc.id}`,
        commissionerId: data.commissionerId || "",
      };
    });

    membershipsSnap.forEach((doc) => {
      const data = doc.data();
      const userId = data.userId;
      const leagueId = data.leagueId;
      if (!userId || !leagueId) return;

      const leagueInfo = leaguesMap[leagueId];
      if (!leagueInfo) return;

      upsertUserPool(userId, {
        id: leagueId,
        name: leagueInfo.name || data.leagueName || `League #${leagueId}`,
        role:
          data.role === "commissioner" || leagueInfo.commissionerId === userId
            ? "commissioner"
            : "member",
        type: "pickem",
        joinedAt: data.joinedAt || undefined,
      });
    });

    leaguesSnap.forEach((doc) => {
      const data = doc.data();
      const commishId = data.commissionerId;
      if (commishId) {
        upsertUserPool(commishId, {
          id: doc.id,
          name: data.name || data.settings?.leagueName || `League #${doc.id}`,
          role: "commissioner",
          type: "pickem",
        });
      }
    });

    // 2. Playoff Bracket pools
    const bracketPoolsMap: Record<string, { code: string; name: string; creatorUserId: string }> = {};
    bracketPoolsSnap.forEach((doc) => {
      const data = doc.data();
      const code = String(data.joinCode || doc.id);
      const info = {
        code,
        name: data.name || `Bracket #${code}`,
        creatorUserId: data.creatorUserId || "",
      };
      bracketPoolsMap[doc.id] = info;
      if (code !== doc.id) {
        bracketPoolsMap[code] = info;
      }
    });

    bracketMembershipsSnap.forEach((doc) => {
      const data = doc.data();
      const userId = data.userId;
      if (!userId) return;

      const poolInfo = bracketPoolsMap[data.poolId] || bracketPoolsMap[data.joinCode];
      if (!poolInfo) return;

      upsertUserPool(userId, {
        id: poolInfo.code,
        name: poolInfo.name || data.poolName || `Bracket #${poolInfo.code}`,
        role:
          data.role === "commissioner" || poolInfo.creatorUserId === userId
            ? "commissioner"
            : "member",
        type: "bracket",
        joinedAt: data.joinedAt || undefined,
      });
    });

    bracketPoolsSnap.forEach((doc) => {
      const data = doc.data();
      const creatorId = data.creatorUserId;
      if (creatorId) {
        const code = String(data.joinCode || doc.id);
        upsertUserPool(creatorId, {
          id: code,
          name: data.name || `Bracket #${code}`,
          role: "commissioner",
          type: "bracket",
        });
      }
    });

    // 3. Super Bowl Squares pools
    const squaresPoolsMap: Record<string, { code: string; name: string; creatorUserId: string }> = {};
    squaresPoolsSnap.forEach((doc) => {
      const data = doc.data();
      const cleanCode = String(data.joinCode || doc.id).replace(/^sb-/i, "").toUpperCase();
      if (!cleanCode) return;
      squaresPoolsMap[cleanCode] = {
        code: cleanCode,
        name: data.board?.title || data.title || `Squares #${cleanCode}`,
        creatorUserId: data.creatorUserId || "",
      };
    });

    squaresMembershipsSnap.forEach((doc) => {
      const data = doc.data();
      const userId = data.userId;
      if (!userId) return;

      const rawId = String(data.poolId || data.joinCode || "").replace(/^sb-/i, "").toUpperCase();
      const poolInfo = squaresPoolsMap[rawId];
      if (!poolInfo) return;

      upsertUserPool(userId, {
        id: poolInfo.code,
        name: poolInfo.name || data.poolTitle || `Squares #${poolInfo.code}`,
        role:
          data.role === "commissioner" || poolInfo.creatorUserId === userId
            ? "commissioner"
            : "member",
        type: "squares",
        joinedAt: data.joinedAt || data.updatedAt || undefined,
      });
    });

    squaresPoolsSnap.forEach((doc) => {
      const data = doc.data();
      const creatorId = data.creatorUserId;
      if (creatorId) {
        const cleanCode = String(data.joinCode || doc.id).replace(/^sb-/i, "").toUpperCase();
        if (!cleanCode) return;
        upsertUserPool(creatorId, {
          id: cleanCode,
          name: data.board?.title || data.title || `Squares #${cleanCode}`,
          role: "commissioner",
          type: "squares",
        });
      }
    });

    const userMembershipsMap: Record<string, PoolEntry[]> = {};
    for (const [uid, poolMap] of Object.entries(userPoolsMap)) {
      userMembershipsMap[uid] = Array.from(poolMap.values());
    }

    // Build Firestore users lookup
    const firestoreUsersMap: Record<string, DocumentData> = {};
    firestoreUsersSnap.forEach((doc) => {
      firestoreUsersMap[doc.id] = doc.data();
    });

    // Merge Auth Users and Firestore Users
    const processedUids = new Set<string>();
    const usersList: AdminUserData[] = [];

    // 1. Process Auth users
    for (const authUser of authList.users) {
      processedUids.add(authUser.uid);
      const fsUser = firestoreUsersMap[authUser.uid] || {};

      const username = fsUser.username || authUser.email?.split("@")[0] || "unknown";
      const name = fsUser.name || authUser.displayName || username;
      const email = authUser.email || fsUser.email || "No email";
      const createdAt =
        fsUser.createdAt || authUser.metadata.creationTime || new Date().toISOString();
      const isBanned = !!fsUser.banned || authUser.disabled;

      usersList.push({
        id: authUser.uid,
        uid: authUser.uid,
        username,
        name,
        email,
        emailVerified: authUser.emailVerified,
        disabled: authUser.disabled,
        banned: isBanned,
        banReason: isBanned ? banRecords.get(banRecordId("site", "", authUser.uid))?.reason || "" : "",
        bannedAt: isBanned ? fsUser.bannedAt || null : null,
        poolBans: userPoolBans[authUser.uid] || [],
        createdAt,
        lastSignInTime: authUser.metadata.lastSignInTime || null,
        leagues: userMembershipsMap[authUser.uid] || [],
      });
    }

    // 2. Process any Firestore users not in Auth list
    for (const [docId, fsUser] of Object.entries(firestoreUsersMap)) {
      if (!processedUids.has(docId)) {
        processedUids.add(docId);
        const username = fsUser.username || fsUser.email?.split("@")[0] || "unknown";
        const name = fsUser.name || username;
        const email = fsUser.email || "No email";
        const isBanned = !!fsUser.banned;

        usersList.push({
          id: docId,
          uid: docId,
          username,
          name,
          email,
          emailVerified: false,
          disabled: isBanned,
          banned: isBanned,
          banReason: isBanned ? banRecords.get(banRecordId("site", "", docId))?.reason || "" : "",
          bannedAt: isBanned ? fsUser.bannedAt || null : null,
          poolBans: userPoolBans[docId] || [],
          createdAt: fsUser.createdAt || new Date().toISOString(),
          lastSignInTime: null,
          leagues: userMembershipsMap[docId] || [],
        });
      }
    }

    // Sort users by newest created first
    usersList.sort((a, b) => {
      const timeA = new Date(a.createdAt).getTime() || 0;
      const timeB = new Date(b.createdAt).getTime() || 0;
      return timeB - timeA;
    });

    return NextResponse.json({
      users: usersList,
      total: usersList.length,
    });
  } catch (err) {
    return errorResponse(err);
  }
}
