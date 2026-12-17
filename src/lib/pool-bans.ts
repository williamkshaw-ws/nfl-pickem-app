import crypto from "crypto";
import { adminAuth } from "@/lib/firebase-admin";
import {
  HttpError,
  poolBannedUserIds,
  reassignBracketPool,
  reassignLeagueCommissioner,
  reassignSquaresPool,
  squaresPoolIdVariants,
  type PoolBanScope,
} from "@/lib/server-auth";

/**
 * Admin bans, site-wide or scoped to one league (pick'em or survivor), Squares board or
 * bracket pool.
 *
 * Enforcement reads the pool document's `bannedUserIds` list (see assertNotBannedFromPool in
 * server-auth), so a check costs no extra read. The `user_bans` collection keeps the reason,
 * who placed the ban and when, for the admin users page.
 */

export type BanScope = "site" | PoolBanScope;
export const POOL_BAN_SCOPES: PoolBanScope[] = ["league", "squares", "bracket"];

export const POOL_COLLECTION: Record<PoolBanScope, string> = {
  league: "leagues",
  squares: "squares_pools",
  bracket: "bracket_pools",
};

export const USER_BANS_COLLECTION = "user_bans";
/**
 * Append-only audit trail (shown as "Audit Log" on /users): every ban and unban, account deletion
 * and admin-account change, with who did it, to whom, where and why. The collection keeps its
 * original name so existing entries stay in place.
 */
export const BAN_AUDIT_COLLECTION = "ban_audit_log";
export const MAX_BAN_REASON_LENGTH = 500;

/** Who acted: an admin (by admin username), a league commissioner (by uid) or the user themselves. */
export interface BanActor {
  type: "admin" | "commissioner" | "user";
  id: string;
  name: string;
}

export type AuditAction =
  | "ban"
  | "unban"
  | "delete_account"
  | "self_delete"
  | "admin_added"
  | "admin_password_reset"
  | "admin_removed";

export interface BanAuditEntry {
  action: AuditAction;
  /** A ban scope, "account" for deletions, or "admin" for admin-account changes. */
  scope: BanScope | "account" | "admin";
  userId: string;
  /** The user's @username (or name) when the entry was written, so the log reads well after deletion. */
  userLabel: string;
  poolId: string;
  poolCode: string;
  poolName: string;
  reason: string;
  actorType: BanActor["type"];
  actorId: string;
  actorName: string;
  at: string;
}

/**
 * A readable label for the log: the @username from the profile, else the same fallback the users
 * page uses for accounts with no profile username (the email's local part), else the uid.
 */
export async function describeUser(db: FirebaseFirestore.Firestore, userId: string): Promise<string> {
  const u = (await db.collection("users").doc(userId).get().catch(() => null))?.data();
  if (u?.username) return `@${u.username}`;
  const authUser = await adminAuth.getUser(userId).catch(() => null);
  const emailName = (authUser?.email || u?.email || "").split("@")[0];
  if (emailName) return `@${emailName}`;
  return u?.name || authUser?.displayName || userId;
}

/** Writes one audit entry. Ids sort by time, so the newest entries are easy to page through. */
export async function writeBanAudit(
  db: FirebaseFirestore.Firestore,
  entry: Omit<BanAuditEntry, "userLabel" | "actorType" | "actorId" | "actorName" | "at"> & {
    actor: BanActor;
    userLabel?: string;
  }
): Promise<BanAuditEntry> {
  const userLabel = entry.userLabel || (await describeUser(db, entry.userId));
  const at = new Date().toISOString();
  const { actor, ...rest } = entry;
  const record: BanAuditEntry = {
    ...rest,
    userLabel,
    actorType: actor.type,
    actorId: actor.id,
    actorName: actor.name,
    at,
  };
  const id = `${at}_${crypto.randomBytes(4).toString("hex")}`;
  await db.collection(BAN_AUDIT_COLLECTION).doc(id).set(record);
  return record;
}

export interface UserBanRecord {
  userId: string;
  scope: BanScope;
  /** Firestore document id of the pool (empty for a site ban). */
  poolId: string;
  /** Code people type to open the pool (league id, bracket or squares join code). */
  poolCode: string;
  poolName: string;
  reason: string;
  bannedBy: "admin" | "commissioner";
  bannedAt: string;
}

export function isPoolBanScope(value: unknown): value is PoolBanScope {
  return typeof value === "string" && (POOL_BAN_SCOPES as string[]).includes(value);
}

export function banRecordId(scope: BanScope, poolId: string, userId: string) {
  return scope === "site" ? `site__${userId}` : `${scope}__${poolId}__${userId}`;
}

/** Trims a ban reason and caps its length; empty reasons are allowed but stored as "". */
export function cleanBanReason(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.trim().replace(/\s+/g, " ").slice(0, MAX_BAN_REASON_LENGTH);
}

export function poolDisplayName(scope: PoolBanScope, id: string, data: FirebaseFirestore.DocumentData) {
  if (scope === "league") return data.name || data.settings?.leagueName || `League #${id}`;
  if (scope === "squares") return data.board?.title || data.title || `Squares #${id}`;
  return data.name || `Bracket #${id}`;
}

export function poolDisplayCode(scope: PoolBanScope, id: string, data: FirebaseFirestore.DocumentData) {
  if (scope === "league") return id;
  if (scope === "squares") return String(data.joinCode || id).replace(/^sb-/i, "").toUpperCase();
  return String(data.joinCode || id);
}

/**
 * Finds a pool by its document id or by the code people share (the admin page lists bracket and
 * squares pools by join code; old squares boards used lowercase or "sb-" ids).
 */
export async function resolvePoolDoc(
  db: FirebaseFirestore.Firestore,
  scope: PoolBanScope,
  rawId: string
): Promise<FirebaseFirestore.DocumentSnapshot | null> {
  const id = rawId.trim();
  if (!id || id.includes("/") || id.length > 64) return null;
  const col = db.collection(POOL_COLLECTION[scope]);

  const candidates =
    scope === "squares"
      ? Array.from(new Set([id, id.toUpperCase(), id.toLowerCase(), `sb-${id.toLowerCase()}`]))
      : scope === "bracket"
      ? Array.from(new Set([id, id.toUpperCase()]))
      : [id];

  for (const candidate of candidates) {
    const snap = await col.doc(candidate).get();
    if (snap.exists) return snap;
  }

  if (scope !== "league") {
    const q = await col.where("joinCode", "==", id.toUpperCase()).limit(1).get();
    if (!q.empty) return q.docs[0];
    if (id.toUpperCase() !== id) {
      const q2 = await col.where("joinCode", "==", id).limit(1).get();
      if (!q2.empty) return q2.docs[0];
    }
  }
  return null;
}

async function deleteRefs(db: FirebaseFirestore.Firestore, refs: FirebaseFirestore.DocumentReference[]) {
  for (let i = 0; i < refs.length; i += 450) {
    const batch = db.batch();
    refs.slice(i, i + 450).forEach((ref) => batch.delete(ref));
    await batch.commit();
  }
}

/** Removes the user's membership (and, for leagues, picks) from one pool. */
async function removeFromPool(
  db: FirebaseFirestore.Firestore,
  scope: PoolBanScope,
  poolDoc: FirebaseFirestore.DocumentSnapshot,
  userId: string
) {
  const poolId = poolDoc.id;
  const refs: FirebaseFirestore.DocumentReference[] = [];

  if (scope === "league") {
    const [memSnap, picksSnap] = await Promise.all([
      db.collection("memberships").where("leagueId", "==", poolId).where("userId", "==", userId).get(),
      db.collection("picks").where("leagueId", "==", poolId).where("userId", "==", userId).get(),
    ]);
    refs.push(db.collection("memberships").doc(`${poolId}_${userId}`));
    memSnap.docs.forEach((d) => refs.push(d.ref));
    picksSnap.docs.forEach((d) => refs.push(d.ref));
  } else if (scope === "bracket") {
    const memSnap = await db
      .collection("bracket_memberships")
      .where("poolId", "==", poolId)
      .where("userId", "==", userId)
      .get();
    refs.push(db.collection("bracket_memberships").doc(`${userId}_${poolId}`));
    memSnap.docs.forEach((d) => refs.push(d.ref));
  } else {
    const memSnap = await db
      .collection("squares_memberships")
      .where("poolId", "in", squaresPoolIdVariants(poolId, poolDoc.data()?.joinCode))
      .where("userId", "==", userId)
      .get();
    refs.push(db.collection("squares_memberships").doc(`${userId}_${poolId}`));
    memSnap.docs.forEach((d) => refs.push(d.ref));
  }

  const unique = new Map(refs.map((r) => [r.path, r]));
  await deleteRefs(db, Array.from(unique.values()));
}

export interface PoolBanResult {
  scope: PoolBanScope;
  poolId: string;
  poolCode: string;
  poolName: string;
  /** True if the user ran this pool and the commissioner role was handed on (or the empty pool deleted). */
  commissionerReassigned: boolean;
}

/**
 * Bans a user from one pool: adds them to the pool's `bannedUserIds`, removes their membership
 * (and league picks), hands the commissioner role to someone else if they ran it, and records the
 * reason. Squares cells the commissioner filled in with their name are left alone.
 */
export async function banUserFromPool(
  db: FirebaseFirestore.Firestore,
  opts: { scope: PoolBanScope; poolId: string; userId: string; reason: string; actor: BanActor }
): Promise<PoolBanResult> {
  const { scope, userId } = opts;
  const poolDoc = await resolvePoolDoc(db, scope, opts.poolId);
  if (!poolDoc) throw new HttpError(404, "Pool not found");
  const data = poolDoc.data() || {};
  const poolId = poolDoc.id;
  const poolName = poolDisplayName(scope, poolId, data);
  const poolCode = poolDisplayCode(scope, poolId, data);

  const banned = poolBannedUserIds(data);
  if (!banned.includes(userId)) {
    await poolDoc.ref.update({ bannedUserIds: [...banned, userId] });
  }

  const record: UserBanRecord = {
    userId,
    scope,
    poolId,
    poolCode,
    poolName,
    reason: cleanBanReason(opts.reason),
    bannedBy: opts.actor.type === "commissioner" ? "commissioner" : "admin",
    bannedAt: new Date().toISOString(),
  };
  await db.collection(USER_BANS_COLLECTION).doc(banRecordId(scope, poolId, userId)).set(record);
  await writeBanAudit(db, {
    action: "ban",
    scope,
    userId,
    poolId,
    poolCode,
    poolName,
    reason: record.reason,
    actor: opts.actor,
  });

  let commissionerReassigned = false;
  const fresh = await poolDoc.ref.get();
  if (scope === "league" && data.commissionerId === userId) {
    await reassignLeagueCommissioner(db, poolId, userId);
    commissionerReassigned = true;
  } else if (scope === "bracket" && data.creatorUserId === userId) {
    await reassignBracketPool(db, fresh, userId);
    commissionerReassigned = true;
  } else if (scope === "squares" && data.creatorUserId === userId) {
    await reassignSquaresPool(db, fresh, userId);
    commissionerReassigned = true;
  }

  await removeFromPool(db, scope, poolDoc, userId);

  return { scope, poolId, poolCode, poolName, commissionerReassigned };
}

/** Lifts a pool ban. The user can rejoin; their old membership and picks are not restored. */
export async function unbanUserFromPool(
  db: FirebaseFirestore.Firestore,
  opts: { scope: PoolBanScope; poolId: string; userId: string; reason?: string; actor: BanActor }
): Promise<{ poolId: string; poolName: string }> {
  const { scope, userId } = opts;
  const poolDoc = await resolvePoolDoc(db, scope, opts.poolId);
  const recordRef = (poolId: string) => db.collection(USER_BANS_COLLECTION).doc(banRecordId(scope, poolId, userId));

  const audit = (poolId: string, poolCode: string, poolName: string) =>
    writeBanAudit(db, {
      action: "unban",
      scope,
      userId,
      poolId,
      poolCode,
      poolName,
      reason: cleanBanReason(opts.reason),
      actor: opts.actor,
    });

  if (!poolDoc) {
    // The pool is gone (e.g. deleted after the ban); just clear the record.
    const old = (await recordRef(opts.poolId).get()).data() as UserBanRecord | undefined;
    await recordRef(opts.poolId).delete();
    await audit(opts.poolId, old?.poolCode || opts.poolId, old?.poolName || opts.poolId);
    return { poolId: opts.poolId, poolName: old?.poolName || opts.poolId };
  }

  const data = poolDoc.data() || {};
  const banned = poolBannedUserIds(data);
  if (banned.includes(userId)) {
    await poolDoc.ref.update({ bannedUserIds: banned.filter((id) => id !== userId) });
  }
  await recordRef(poolDoc.id).delete();
  const poolName = poolDisplayName(scope, poolDoc.id, data);
  await audit(poolDoc.id, poolDisplayCode(scope, poolDoc.id, data), poolName);
  return { poolId: poolDoc.id, poolName };
}
