/**
 * Separate admin logins: the owner (environment credentials) can add, reset and remove admins,
 * each admin signs in with their own account, and the ban log records who acted.
 */
import crypto from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeFirestore, type Collections } from "@/test/fake-firestore";

const OWNER = "bill";
const OWNER_PASSWORD = "owner-password-123";
const SECRET = "0123456789abcdef0123456789abcdef-test";
process.env.ADMIN_USERNAME = OWNER;
process.env.ADMIN_PASSWORD = OWNER_PASSWORD;
process.env.ADMIN_SESSION_SECRET = SECRET;

let cols: Collections;

vi.mock("firebase-admin/firestore", async (importOriginal) => {
  const actual = await importOriginal<typeof import("firebase-admin/firestore")>();
  return { ...actual, getFirestore: () => fakeFirestore(cols) };
});
vi.mock("@/lib/firebase-admin", () => ({
  getFirebaseAdminApp: () => ({}),
  adminAuth: {
    updateUser: async () => {},
    revokeRefreshTokens: async () => {},
    getUser: async (uid: string) => ({ uid }),
  },
}));
// The shared (Firestore-transaction) login lockout isn't under test here
vi.mock("@/lib/rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/rate-limit")>();
  return { ...actual, sharedLimitReached: async () => false, clearSharedRateLimit: async () => {} };
});

const login = (await import("@/app/api/admin/login/route")).POST;
const check = (await import("@/app/api/admin/check/route")).GET;
const admins = await import("@/app/api/admin/admins/route");
const userAction = (await import("@/app/api/admin/users/action/route")).POST;
const banLog = (await import("@/app/api/admin/audit-log/route")).GET;

let ip = 0;
function req(path: string, opts: { cookie?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = { "x-forwarded-for": `10.1.0.${++ip % 250}` };
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  return new Request(`http://localhost${path}`, {
    method: opts.body !== undefined ? "POST" : "GET",
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
}

/** Signs in and returns the session cookie ("" if refused). */
async function signIn(username: string, password: string) {
  const res = await login(req("/api/admin/login", { body: { username, password } }));
  const set = res.headers.get("set-cookie") || "";
  const m = set.match(/pp_admin_session=([^;]+)/);
  return res.status === 200 && m ? `pp_admin_session=${m[1]}` : "";
}

const whoAmI = async (cookie: string) => {
  const res = await check(req("/api/admin/check", { cookie }));
  return res.status === 200 ? ((await res.json()) as { username: string; role: string }) : null;
};

/** A correctly signed token with any payload, to probe what the server accepts. */
function signedToken(payload: object) {
  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", SECRET).update(data).digest("base64url");
  return `pp_admin_session=${data}.${sig}`;
}

beforeEach(() => {
  cols = { users: { alice: { username: "alice", name: "Alice" } } };
});

describe("separate admin logins", () => {
  it("lets the owner add an admin who then signs in with their own account", async () => {
    const owner = await signIn(OWNER, OWNER_PASSWORD);
    expect(await whoAmI(owner)).toMatchObject({ username: OWNER, role: "owner" });

    const add = await admins.POST(
      req("/api/admin/admins", { cookie: owner, body: { action: "create", username: "Sam", password: "sams-long-password" } })
    );
    expect(add.status).toBe(200);
    expect(cols.admin_accounts.sam.passwordHash).toMatch(/^scrypt\$/);
    expect(JSON.stringify(cols.admin_accounts)).not.toContain("sams-long-password");

    const list = await (await admins.GET(req("/api/admin/admins", { cookie: owner }))).json();
    expect(list.admins).toEqual([expect.objectContaining({ username: "Sam", createdBy: OWNER })]);
    expect(JSON.stringify(list)).not.toContain("scrypt");

    expect(await signIn("sam", "wrong-password-here")).toBe("");
    const sam = await signIn("sam", "sams-long-password");
    expect(await whoAmI(sam)).toEqual({ authenticated: true, username: "Sam", role: "admin" });
  });

  it("records which admin banned and unbanned someone", async () => {
    const owner = await signIn(OWNER, OWNER_PASSWORD);
    await admins.POST(req("/api/admin/admins", { cookie: owner, body: { action: "create", username: "sam", password: "sams-long-password" } }));
    const sam = await signIn("sam", "sams-long-password");

    const ban = await userAction(req("/api/admin/users/action", { cookie: sam, body: { userId: "alice", action: "ban", reason: "Spam" } }));
    expect(ban.status).toBe(200);
    await userAction(req("/api/admin/users/action", { cookie: owner, body: { userId: "alice", action: "unban", reason: "Appeal" } }));

    const { entries } = await (await banLog(req("/api/admin/audit-log", { cookie: sam }))).json();
    const by = Object.fromEntries(entries.map((e: { action: string; actorName: string }) => [e.action, e.actorName]));
    expect(by).toEqual({ ban: "sam", unban: OWNER, admin_added: OWNER });
  });

  it("only lets the owner manage admins, and keeps the owner's name reserved", async () => {
    const owner = await signIn(OWNER, OWNER_PASSWORD);
    await admins.POST(req("/api/admin/admins", { cookie: owner, body: { action: "create", username: "sam", password: "sams-long-password" } }));
    const sam = await signIn("sam", "sams-long-password");

    expect((await admins.GET(req("/api/admin/admins", { cookie: sam }))).status).toBe(403);
    const samAdds = await admins.POST(
      req("/api/admin/admins", { cookie: sam, body: { action: "create", username: "eve", password: "eves-long-password" } })
    );
    expect(samAdds.status).toBe(403);
    expect(cols.admin_accounts.eve).toBeUndefined();

    const post = (body: object) => admins.POST(req("/api/admin/admins", { cookie: owner, body }));
    expect((await post({ action: "create", username: "BILL", password: "long-enough-pass" })).status).toBe(400);
    expect((await post({ action: "create", username: "kim", password: "short" })).status).toBe(400);
    expect((await post({ action: "create", username: "sam", password: "long-enough-pass" })).status).toBe(409);
    expect((await post({ action: "create", username: "no spaces", password: "long-enough-pass" })).status).toBe(400);

    // A token that claims admin rights under the owner's name is refused
    expect(await whoAmI(signedToken({ user: OWNER, role: "admin", iat: Date.now(), exp: Date.now() + 60_000 }))).toBeNull();
    // ...and so is one for an admin account that doesn't exist
    expect(await whoAmI(signedToken({ user: "ghost", role: "admin", iat: Date.now(), exp: Date.now() + 60_000 }))).toBeNull();
    // Sessions from before this change (no role) still work for the owner
    expect(await whoAmI(signedToken({ user: OWNER, exp: Date.now() + 60_000 }))).toMatchObject({ role: "owner" });
  });

  it("resetting a password or removing an admin signs them out straight away", async () => {
    const owner = await signIn(OWNER, OWNER_PASSWORD);
    const post = (body: object) => admins.POST(req("/api/admin/admins", { cookie: owner, body }));
    await post({ action: "create", username: "sam", password: "sams-long-password" });
    const before = await signIn("sam", "sams-long-password");

    await new Promise((r) => setTimeout(r, 5));
    expect((await post({ action: "reset", username: "sam", password: "sams-new-password" })).status).toBe(200);
    expect(await whoAmI(before)).toBeNull();
    expect(await signIn("sam", "sams-long-password")).toBe("");
    const after = await signIn("sam", "sams-new-password");
    expect(await whoAmI(after)).toMatchObject({ username: "sam" });

    expect((await post({ action: "remove", username: "sam" })).status).toBe(200);
    expect(await whoAmI(after)).toBeNull();
    expect(await signIn("sam", "sams-new-password")).toBe("");

    // Each admin-account change is in the audit log, without any password
    const log = Object.values(cols.ban_audit_log);
    expect(log.map((e) => `${e.action}:${e.userLabel}:${e.actorName}`).sort()).toEqual([
      `admin_added:sam:${OWNER}`,
      `admin_password_reset:sam:${OWNER}`,
      `admin_removed:sam:${OWNER}`,
    ]);
    expect(JSON.stringify(log)).not.toMatch(/sams-|scrypt/);
  });
});
