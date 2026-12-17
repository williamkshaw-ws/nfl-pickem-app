import { NextResponse } from "next/server";
import { getFirestore } from "firebase-admin/firestore";
import { adminAuth, getFirebaseAdminApp } from "@/lib/firebase-admin";
import { firstKickoffOfGameDay } from "@/lib/game-lock";

/** Error carrying an HTTP status so route handlers can return a clean response. */
export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** The kinds of pool an admin can ban someone from (a site-wide ban is separate). */
export type PoolBanScope = "league" | "squares" | "bracket";

const POOL_BAN_LABEL: Record<PoolBanScope, string> = {
  league: "league",
  squares: "Squares board",
  bracket: "bracket pool",
};

/** Thrown when a signed-in user is banned from the pool they're trying to use. */
export class PoolBanError extends HttpError {
  constructor(public scope: PoolBanScope) {
    super(403, `You have been banned from this ${POOL_BAN_LABEL[scope]}.`);
  }
}

/** User ids banned from a pool, read from the pool document's `bannedUserIds` list. */
export function poolBannedUserIds(poolData: FirebaseFirestore.DocumentData | null | undefined): string[] {
  const list = poolData?.bannedUserIds;
  return Array.isArray(list) ? list.filter((v): v is string => typeof v === "string") : [];
}

export function isBannedFromPool(poolData: FirebaseFirestore.DocumentData | null | undefined, uid: string | null | undefined) {
  return !!uid && poolBannedUserIds(poolData).includes(uid);
}

/** Throws a 403 PoolBanError if `uid` is banned from the pool. */
export function assertNotBannedFromPool(
  poolData: FirebaseFirestore.DocumentData | null | undefined,
  uid: string | null | undefined,
  scope: PoolBanScope
) {
  if (isBannedFromPool(poolData, uid)) throw new PoolBanError(scope);
}

/** Thrown for any signed-in request from a site-banned account. */
export class AccountSuspendedError extends HttpError {
  readonly code = "account_suspended";
  constructor() {
    super(403, "This account has been suspended.");
  }
}

// A site ban disables the Firebase account, but an ID token already issued stays valid for up to
// an hour. So every signed-in request also checks the profile's `banned` flag, cached briefly per
// server instance (a ban made through this instance clears its cache entry straight away).
const SUSPENSION_CACHE_MS = 30_000;
const suspensionCache = new Map<string, { banned: boolean; expires: number }>();

export function clearSuspensionCache(uid?: string) {
  if (uid) suspensionCache.delete(uid);
  else suspensionCache.clear();
}

async function isSiteBanned(uid: string): Promise<boolean> {
  const now = Date.now();
  const hit = suspensionCache.get(uid);
  if (hit && hit.expires > now) return hit.banned;
  const snap = await adminDb().collection("users").doc(uid).get();
  const banned = !!snap.data()?.banned;
  suspensionCache.set(uid, { banned, expires: now + SUSPENSION_CACHE_MS });
  if (suspensionCache.size > 5000) {
    for (const [k, v] of suspensionCache) if (v.expires <= now) suspensionCache.delete(k);
  }
  return banned;
}

export function adminDb() {
  getFirebaseAdminApp();
  return getFirestore();
}

/**
 * Verifies the Firebase ID token in `Authorization: Bearer <token>`.
 * Never trust a userId sent in the request body or query string.
 *
 * `checkRevoked` (default true) makes an extra round-trip to Firebase Auth to confirm the
 * session hasn't been revoked / the account disabled. Read-only, high-frequency endpoints may
 * pass `{ checkRevoked: false }`; the token signature and expiry (max 1 hour) are still verified.
 */
export async function requireUser(request: Request, options: { checkRevoked?: boolean } = {}) {
  const { checkRevoked = true } = options;
  const header = request.headers.get("authorization") || "";
  const match = header.match(/^Bearer (.+)$/i);
  if (!match) throw new HttpError(401, "Not signed in");
  let decoded;
  try {
    decoded = await adminAuth.verifyIdToken(match[1], checkRevoked);
  } catch {
    throw new HttpError(401, "Invalid or expired session");
  }
  if (await isSiteBanned(decoded.uid)) throw new AccountSuspendedError();
  return {
    uid: decoded.uid,
    email: decoded.email,
    emailVerified: !!decoded.email_verified,
    authTime: typeof decoded.auth_time === "number" ? decoded.auth_time : 0,
  };
}

/** Same as requireUser, but also requires a verified email address. */
export async function requireVerifiedUser(request: Request) {
  const caller = await requireUser(request);
  if (!caller.emailVerified) {
    throw new HttpError(403, "Please verify your email address before continuing");
  }
  return caller;
}

/** Loads the league and the caller's membership. Throws 404 / 403 as appropriate. */
export async function requireMember(leagueId: string, uid: string) {
  if (!/^[A-Za-z0-9_-]{3,20}$/.test(leagueId)) throw new HttpError(404, "League not found");
  const db = adminDb();
  const [leagueSnap, memberSnap] = await Promise.all([
    db.collection("leagues").doc(leagueId).get(),
    db.collection("memberships").doc(`${leagueId}_${uid}`).get(),
  ]);
  if (!leagueSnap.exists) throw new HttpError(404, "League not found");
  const league = leagueSnap.data()!;
  assertNotBannedFromPool(league, uid, "league");
  const isCommissioner = league.commissionerId === uid;
  if (!memberSnap.exists && !isCommissioner) {
    const legacySnap = await db.collection("memberships")
      .where("leagueId", "==", leagueId)
      .where("userId", "==", uid)
      .limit(1)
      .get();
    if (legacySnap.empty) {
      throw new HttpError(403, "You are not a member of this league");
    }
  }
  return { league, isCommissioner };
}

export async function requireCommissioner(leagueId: string, uid: string) {
  const ctx = await requireMember(leagueId, uid);
  if (!ctx.isCommissioner) throw new HttpError(403, "Only the commissioner can do that");
  return ctx;
}

/** Converts thrown errors to JSON responses without leaking internal details. */
export function errorResponse(err: unknown) {
  if (err instanceof AccountSuspendedError) {
    return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
  }
  if (err instanceof HttpError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  console.error(err);
  return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
}

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!)
  );
}

/** The parts of a game the lock checks read. */
type LockableGame = { date: string; status?: { completed?: boolean; state?: string } };

/** A game is locked once it has kicked off (or is live/final). */
export function isGameStarted(game: LockableGame | undefined, now = Date.now()) {
  return !!game?.status?.completed || game?.status?.state === "in" || new Date(game?.date as string).getTime() <= now;
}

/** Applies the league's lock policy (game/day/week) to decide if a game is locked. */
export function isGameLocked(game: LockableGame, weekGames: LockableGame[], lockPolicy: string, now = Date.now()) {
  if (isGameStarted(game, now)) return true;
  if (lockPolicy === "week") {
    const first = Math.min(...weekGames.map((g) => new Date(g.date).getTime()));
    return now >= first;
  }
  if (lockPolicy === "day") {
    return now >= firstKickoffOfGameDay(game.date, weekGames);
  }
  return false;
}

/**
 * Automatically reassigns the commissioner role to the next oldest active member of the league.
 * If no eligible members remain in the league, the league is safely cleaned up.
 */
export async function reassignLeagueCommissioner(
  db: FirebaseFirestore.Firestore,
  leagueId: string,
  currentCommissionerId: string
): Promise<{ newCommissionerId: string | null; leagueDeleted: boolean }> {
  // Find all memberships in the league
  const membersSnap = await db
    .collection("memberships")
    .where("leagueId", "==", leagueId)
    .get();

  const otherMembers = membersSnap.docs
    .filter((doc) => {
      const data = doc.data();
      return data.userId && data.userId !== currentCommissionerId;
    })
    .map((doc) => ({
      docRef: doc.ref,
      userId: doc.data().userId as string,
      joinedAt: doc.data().joinedAt as string | undefined,
    }));

  const leagueSnap = await db.collection("leagues").doc(leagueId).get();
  const leagueBanned = Array.isArray(leagueSnap.data()?.bannedUserIds)
    ? (leagueSnap.data()?.bannedUserIds as string[])
    : [];

  // Exclude any banned users (globally or league-level) from being eligible to become commissioner
  const eligibleMembers: typeof otherMembers = [];
  for (const m of otherMembers) {
    if (leagueBanned.includes(m.userId)) {
      continue;
    }
    const userDoc = await db.collection("users").doc(m.userId).get();
    if (userDoc.exists && userDoc.data()?.banned) {
      continue;
    }
    eligibleMembers.push(m);
  }

  if (eligibleMembers.length > 0) {
    // Sort by joinedAt ascending (earliest joined member becomes new commissioner)
    eligibleMembers.sort((a, b) => {
      const timeA = a.joinedAt ? new Date(a.joinedAt).getTime() : 0;
      const timeB = b.joinedAt ? new Date(b.joinedAt).getTime() : 0;
      return timeA - timeB;
    });

    const nextCommish = eligibleMembers[0];

    const batch = db.batch();
    // 1. Update league document with new commissionerId
    batch.update(db.collection("leagues").doc(leagueId), {
      commissionerId: nextCommish.userId,
    });
    // 2. Promote next member in memberships
    batch.update(nextCommish.docRef, {
      role: "commissioner",
    });
    await batch.commit();

    return { newCommissionerId: nextCommish.userId, leagueDeleted: false };
  } else {
    // No other eligible members remain in this league: delete the empty league in 450-doc chunks
    const leagueRef = db.collection("leagues").doc(leagueId);
    const [picksSnap, logsSnap] = await Promise.all([
      db.collection("picks").where("leagueId", "==", leagueId).get(),
      leagueRef.collection("overrideLogs").get().catch(() => null),
    ]);

    const refsToDelete: FirebaseFirestore.DocumentReference[] = [
      leagueRef,
      ...picksSnap.docs.map((doc) => doc.ref),
      ...membersSnap.docs.map((doc) => doc.ref),
      ...(logsSnap ? logsSnap.docs.map((doc) => doc.ref) : []),
    ];

    const FIRESTORE_BATCH_LIMIT = 450;
    for (let i = 0; i < refsToDelete.length; i += FIRESTORE_BATCH_LIMIT) {
      const batch = db.batch();
      refsToDelete.slice(i, i + FIRESTORE_BATCH_LIMIT).forEach((ref) => batch.delete(ref));
      await batch.commit();
    }

    return { newCommissionerId: null, leagueDeleted: true };
  }
}

/** Every id a squares pool's memberships may have been saved under (legacy boards used several). */
export function squaresPoolIdVariants(poolId: string, joinCode?: string) {
  const code = joinCode || poolId.replace(/^sb-/, "").toUpperCase();
  return Array.from(
    new Set([poolId, poolId.toUpperCase(), poolId.toLowerCase(), code, `sb-${poolId.toLowerCase()}`])
  );
}

/**
 * Hands one bracket pool owned by `userId` to the next eligible member (not banned site-wide or
 * from this pool), or deletes the pool and its memberships if nobody is left.
 */
export async function reassignBracketPool(
  db: FirebaseFirestore.Firestore,
  poolDoc: FirebaseFirestore.DocumentSnapshot,
  userId: string
): Promise<void> {
  const poolId = poolDoc.id;
  const memSnap = await db
    .collection("bracket_memberships")
    .where("poolId", "==", poolId)
    .get();

  const otherDocs = memSnap.docs.filter((d) => {
    const uid = d.data().userId;
    return uid && uid !== userId;
  });

  for (const candidateDoc of otherDocs) {
    const candidateUid = candidateDoc.data().userId as string;
    if (isBannedFromPool(poolDoc.data(), candidateUid)) continue;
    const uSnap = await db.collection("users").doc(candidateUid).get();
    if (uSnap.exists && uSnap.data()?.banned) continue;

    const uData = uSnap.data();
    const nextName =
      uData?.name || uData?.username || candidateDoc.data().userName || "Commissioner";
    const batch = db.batch();
    batch.update(poolDoc.ref, {
      creatorUserId: candidateUid,
      creatorName: nextName,
      creatorEmail: uData?.email || candidateDoc.data().userEmail || "",
      commissionerName: nextName,
    });
    batch.set(candidateDoc.ref, { role: "commissioner" }, { merge: true });
    await batch.commit();
    return;
  }

  const batch = db.batch();
  batch.delete(poolDoc.ref);
  memSnap.docs.forEach((d) => batch.delete(d.ref));
  await batch.commit();
}

/** Same as reassignBracketPool, for a Squares board. */
export async function reassignSquaresPool(
  db: FirebaseFirestore.Firestore,
  poolDoc: FirebaseFirestore.DocumentSnapshot,
  userId: string
): Promise<void> {
  const pData = poolDoc.data() || {};
  const possibleIds = squaresPoolIdVariants(poolDoc.id, pData.joinCode);

  const memSnap = await db
    .collection("squares_memberships")
    .where("poolId", "in", possibleIds)
    .get();

  const otherDocs = memSnap.docs.filter((d) => {
    const uid = d.data().userId;
    return uid && uid !== userId;
  });

  for (const candidateDoc of otherDocs) {
    const candidateUid = candidateDoc.data().userId as string;
    if (isBannedFromPool(pData, candidateUid)) continue;
    const uSnap = await db.collection("users").doc(candidateUid).get();
    if (uSnap.exists && uSnap.data()?.banned) continue;

    const uData = uSnap.data();
    const nextName = uData?.name || uData?.username || "Commissioner";
    const batch = db.batch();
    batch.update(poolDoc.ref, {
      creatorUserId: candidateUid,
      creatorName: nextName,
      creatorEmail: uData?.email || "",
    });
    batch.set(candidateDoc.ref, { role: "commissioner" }, { merge: true });
    await batch.commit();
    return;
  }

  const batch = db.batch();
  batch.delete(poolDoc.ref);
  memSnap.docs.forEach((d) => batch.delete(d.ref));
  await batch.commit();
}

/**
 * Reassigns commissioner role or deletes empty Bracket and Squares pools owned by a user
 * who is being deleted or banned.
 */
export async function reassignUserBracketAndSquaresPools(
  db: FirebaseFirestore.Firestore,
  userId: string
): Promise<void> {
  const [ownedBracketsSnap, ownedSquaresSnap] = await Promise.all([
    db.collection("bracket_pools").where("creatorUserId", "==", userId).get(),
    db.collection("squares_pools").where("creatorUserId", "==", userId).get(),
  ]);
  for (const poolDoc of ownedBracketsSnap.docs) {
    await reassignBracketPool(db, poolDoc, userId);
  }
  for (const poolDoc of ownedSquaresSnap.docs) {
    await reassignSquaresPool(db, poolDoc, userId);
  }
}
