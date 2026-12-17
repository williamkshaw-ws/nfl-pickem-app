import { cookies } from "next/headers";
import crypto from "crypto";
import { HttpError, adminDb } from "./server-auth";

// SECURITY: there are intentionally NO default credentials or secrets. If these
// environment variables are not set, the admin portal is disabled entirely.
export const ADMIN_USERNAME = process.env.ADMIN_USERNAME || "";
export const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
export const ADMIN_COOKIE_NAME = "pp_admin_session";
export const ADMIN_SESSION_MAX_AGE_SECONDS = 8 * 60 * 60; // 8 hours

const ADMIN_SECRET = process.env.ADMIN_SESSION_SECRET || "";

/** True only when username, password and a sufficiently long signing secret are all configured. */
export function isAdminConfigured(): boolean {
  return (
    ADMIN_USERNAME.length > 0 &&
    ADMIN_PASSWORD.length >= 12 &&
    ADMIN_SECRET.length >= 32
  );
}

/**
 * Constant-time string comparison to prevent timing attacks.
 */
export function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    // Perform dummy timing safe equal to equalize execution path
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Admin roles. The owner signs in with the ADMIN_USERNAME / ADMIN_PASSWORD environment variables
 * and can manage other admins. Other admins have their own accounts in the `admin_accounts`
 * collection (doc id = lowercase username, scrypt-hashed password) and can do everything else.
 */
export type AdminRole = "owner" | "admin";
export interface AdminSession {
  username: string;
  role: AdminRole;
}

export const ADMIN_ACCOUNTS_COLLECTION = "admin_accounts";
export const MIN_ADMIN_PASSWORD_LENGTH = 12;
export const ADMIN_USERNAME_PATTERN = /^[A-Za-z0-9_.-]{3,32}$/;

export interface AdminAccount {
  username: string;
  passwordHash: string;
  /** Sessions issued before this time are rejected (set on create and on every password reset). */
  sessionsValidAfter: number;
  createdAt: string;
  createdBy: string;
  updatedAt?: string;
}

export function adminAccountId(username: string) {
  return username.trim().toLowerCase();
}

const SCRYPT_PREFIX = "scrypt$";

export function hashAdminPassword(plain: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(plain, salt, 32);
  return `${SCRYPT_PREFIX}${salt.toString("base64")}$${hash.toString("base64")}`;
}

export function verifyAdminPassword(plain: string, stored: string): boolean {
  if (typeof stored !== "string" || !stored.startsWith(SCRYPT_PREFIX)) return false;
  const parts = stored.split("$");
  if (parts.length !== 3) return false;
  try {
    const salt = Buffer.from(parts[1], "base64");
    const expected = Buffer.from(parts[2], "base64");
    const actual = crypto.scryptSync(plain, salt, expected.length);
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/** Is this the owner (environment) username? Case-insensitive so nobody can make a look-alike admin. */
export function isOwnerUsername(username: string) {
  return ADMIN_USERNAME.length > 0 && adminAccountId(username) === adminAccountId(ADMIN_USERNAME);
}

/**
 * Creates an HMAC-signed session token for one admin.
 */
export function createAdminToken(session: AdminSession = { username: ADMIN_USERNAME, role: "owner" }): string {
  if (!isAdminConfigured()) {
    throw new HttpError(503, "Admin portal is not configured");
  }
  const now = Date.now();
  const payload = {
    user: session.username,
    role: session.role,
    iat: now,
    exp: now + ADMIN_SESSION_MAX_AGE_SECONDS * 1000,
  };
  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const hmac = crypto.createHmac("sha256", ADMIN_SECRET).update(data).digest("base64url");
  return `${data}.${hmac}`;
}

interface AdminTokenPayload {
  user: string;
  role: AdminRole;
  iat: number;
  exp: number;
}

/**
 * Checks an admin session token's signature and expiry. Returns its payload, or null.
 * This does not check that a non-owner admin still exists: requireAdminSession does that.
 */
export function verifyAdminToken(token: string | null | undefined): AdminTokenPayload | null {
  if (!isAdminConfigured()) return null;
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [data, signature] = parts;
  const expectedHmac = crypto.createHmac("sha256", ADMIN_SECRET).update(data).digest("base64url");

  // Constant-time comparison
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expectedHmac);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(data, "base64url").toString("utf8"));
    if (typeof payload.user !== "string" || !payload.user) return null;
    if (typeof payload.exp !== "number" || payload.exp < Date.now()) return null;
    // Sessions from before per-admin accounts carry no role: they were the owner's.
    const role: AdminRole = payload.role === "admin" ? "admin" : "owner";
    if (role === "owner" && payload.user !== ADMIN_USERNAME) return null;
    if (role === "admin" && isOwnerUsername(payload.user)) return null;
    return { user: payload.user, role, iat: typeof payload.iat === "number" ? payload.iat : 0, exp: payload.exp };
  } catch {
    return null;
  }
}

/**
 * Checks admin authentication from request cookies. Throws HttpError(401) if not valid.
 * Returns who is signed in, for permissions and audit trails. A removed admin, or a session
 * from before their password was reset, is rejected straight away.
 */
export async function requireAdminSession(request?: Request): Promise<AdminSession> {
  let token: string | undefined;

  if (request) {
    const cookieHeader = request.headers.get("cookie");
    if (cookieHeader) {
      const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${ADMIN_COOKIE_NAME}=([^;]+)`));
      if (match) {
        token = decodeURIComponent(match[1]);
      }
    }
  }

  if (!token) {
    const cookieStore = await cookies();
    token = cookieStore.get(ADMIN_COOKIE_NAME)?.value;
  }

  const payload = verifyAdminToken(token);
  if (!payload) {
    throw new HttpError(401, "Admin authorization required");
  }
  if (payload.role === "owner") {
    return { username: payload.user, role: "owner" };
  }

  const snap = await adminDb().collection(ADMIN_ACCOUNTS_COLLECTION).doc(adminAccountId(payload.user)).get();
  const account = snap.data() as AdminAccount | undefined;
  if (!account || payload.iat < (account.sessionsValidAfter || 0)) {
    throw new HttpError(401, "Admin authorization required");
  }
  return { username: account.username, role: "admin" };
}

/** Same as requireAdminSession, but only the owner may continue. */
export async function requireOwnerSession(request?: Request): Promise<AdminSession> {
  const session = await requireAdminSession(request);
  if (session.role !== "owner") {
    throw new HttpError(403, "Only the site owner can manage admins");
  }
  return session;
}
