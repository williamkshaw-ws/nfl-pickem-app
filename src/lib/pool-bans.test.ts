/**
 * Scoped bans: an admin can ban a user from one league, Squares board or bracket pool (with a
 * reason) as well as from the whole site, and the server enforces each scope.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeFirestore, type Collections } from "@/test/fake-firestore";

let cols: Collections;
const authCalls: { updateUser: unknown[][]; revoke: string[] } = { updateUser: [], revoke: [] };

vi.mock("firebase-admin/firestore", async (importOriginal) => {
  const actual = await importOriginal<typeof import("firebase-admin/firestore")>();
  return { ...actual, getFirestore: () => fakeFirestore(cols) };
});

// Bearer tokens in these tests are just the uid.
vi.mock("@/lib/firebase-admin", () => ({
  getFirebaseAdminApp: () => ({}),
  adminAuth: {
    verifyIdToken: async (token: string) => ({ uid: token, email: `${token}@example.test`, email_verified: true }),
    updateUser: async (...args: unknown[]) => void authCalls.updateUser.push(args),
    revokeRefreshTokens: async (uid: string) => void authCalls.revoke.push(uid),
    deleteUser: async () => {},
    getUser: async (uid: string) => (uid === "dave" ? { uid, email: "dave.w@example.test", displayName: "Dave W" } : { uid }),
    listUsers: async () => ({ users: [] }),
  },
}));

vi.mock("@/lib/admin-auth", () => ({ requireAdminSession: async () => ({ username: "bill-admin", role: "owner" }) }));

const { banUserFromPool, unbanUserFromPool, describeUser } = await import("@/lib/pool-bans");
const { requireMember } = await import("@/lib/server-auth");
const leagueJoin = (await import("@/app/api/league/join/route")).POST;
const leagueGet = (await import("@/app/api/league/[id]/route")).GET;
const leaguePicks = (await import("@/app/api/league/[id]/picks/route")).POST;
const bracketJoin = (await import("@/app/api/bracket/join/route")).POST;
const bracketGet = (await import("@/app/api/bracket/[id]/route")).GET;
const bracketPost = (await import("@/app/api/bracket/[id]/route")).POST;
const squaresJoin = (await import("@/app/api/squares/join/route")).POST;
const squaresGet = (await import("@/app/api/squares/[id]/route")).GET;
const squaresPost = (await import("@/app/api/squares/[id]/route")).POST;
const poolMembers = (await import("@/app/api/pool/members/route")).GET;
const adminAction = (await import("@/app/api/admin/users/action/route")).POST;
const adminList = (await import("@/app/api/admin/users/route")).GET;
const banLog = (await import("@/app/api/admin/audit-log/route")).GET;
const selfDelete = (await import("@/app/api/user/delete/route")).POST;

const db = () => fakeFirestore(cols) as unknown as FirebaseFirestore.Firestore;
const BY_ADMIN = { reason: "Test reason", actor: { type: "admin" as const, id: "bill-admin", name: "bill-admin" } };
const auditLog = () => Object.values(cols.ban_audit_log || {});

let ipCounter = 0;
function req(path: string, opts: { uid?: string; method?: string; body?: unknown } = {}) {
  // A fresh client IP per request keeps the in-memory rate limits out of the way.
  const headers: Record<string, string> = { "x-forwarded-for": `10.0.0.${++ipCounter % 250}` };
  if (opts.uid) headers.authorization = `Bearer ${opts.uid}`;
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  return new Request(`http://localhost${path}`, {
    method: opts.method || (opts.body !== undefined ? "POST" : "GET"),
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
}
const params = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  authCalls.updateUser = [];
  authCalls.revoke = [];
  cols = {
    users: {
      alice: { id: "alice", username: "alice", name: "Alice" },
      bob: { id: "bob", username: "bob", name: "Bob" },
      carol: { id: "carol", username: "carol", name: "Carol" },
    },
    leagues: {
      LG1: { name: "Sunday Crew", commissionerId: "carol", settings: {} },
      LG2: { name: "Office Pool", commissionerId: "carol", settings: {} },
      LG3: { name: "Alice's League", commissionerId: "alice", settings: {} },
    },
    memberships: {
      LG1_alice: { leagueId: "LG1", userId: "alice", joinedAt: "2026-09-01T00:00:00Z" },
      LG1_bob: { leagueId: "LG1", userId: "bob", joinedAt: "2026-09-02T00:00:00Z" },
      LG1_carol: { leagueId: "LG1", userId: "carol", role: "commissioner", joinedAt: "2026-08-01T00:00:00Z" },
      LG2_alice: { leagueId: "LG2", userId: "alice", joinedAt: "2026-09-01T00:00:00Z" },
      LG3_alice: { leagueId: "LG3", userId: "alice", role: "commissioner", joinedAt: "2026-08-01T00:00:00Z" },
      LG3_bob: { leagueId: "LG3", userId: "bob", joinedAt: "2026-08-05T00:00:00Z" },
    },
    picks: {
      p1: { leagueId: "LG1", userId: "alice", week: 15 },
      p2: { leagueId: "LG2", userId: "alice", week: 15 },
      p3: { leagueId: "LG1", userId: "bob", week: 15 },
    },
    bracket_pools: {
      abc123: { name: "Playoff Pool", joinCode: "BR7QZ", creatorUserId: "alice", creatorName: "Alice" },
    },
    bracket_memberships: {
      alice_abc123: { poolId: "abc123", userId: "alice", role: "commissioner", joinedAt: "2026-12-01T00:00:00Z" },
      bob_abc123: { poolId: "abc123", userId: "bob", role: "member", joinedAt: "2026-12-02T00:00:00Z" },
    },
    squares_pools: {
      // A legacy board: lowercase "sb-" id, memberships saved under the join code
      "sb-sq1x": { joinCode: "SQ1X", creatorUserId: "carol", board: { title: "Big Game Squares" } },
    },
    squares_memberships: {
      alice_SQ1X: { poolId: "SQ1X", userId: "alice", role: "member" },
      carol_SQ1X: { poolId: "SQ1X", userId: "carol", role: "commissioner" },
    },
  };
});

describe("banning from one league", () => {
  it("removes the user from that league only and records the reason", async () => {
    const result = await banUserFromPool(db(), { ...BY_ADMIN,
      scope: "league",
      poolId: "LG1",
      userId: "alice",
      reason: "  Harassing other players  ",
    });

    expect(result).toMatchObject({ poolId: "LG1", poolName: "Sunday Crew", commissionerReassigned: false });
    expect(cols.leagues.LG1.bannedUserIds).toEqual(["alice"]);
    expect(cols.memberships.LG1_alice).toBeUndefined();
    expect(cols.picks.p1).toBeUndefined();
    // Other leagues, other players and the account itself are untouched
    expect(cols.memberships.LG2_alice).toBeDefined();
    expect(cols.picks.p2).toBeDefined();
    expect(cols.picks.p3).toBeDefined();
    expect(cols.users.alice.banned).toBeUndefined();
    expect(cols.user_bans["league__LG1__alice"]).toMatchObject({
      scope: "league",
      reason: "Harassing other players",
      bannedBy: "admin",
    });
  });

  it("blocks rejoining, viewing and picking in that league, but not in others", async () => {
    await banUserFromPool(db(), { ...BY_ADMIN, scope: "league", poolId: "LG1", userId: "alice" });

    const join = await leagueJoin(req("/api/league/join", { uid: "alice", body: { code: "LG1" } }));
    expect(join.status).toBe(403);
    expect((await join.json()).error).toMatch(/banned from this league/);
    expect(cols.memberships.LG1_alice).toBeUndefined();

    const view = await leagueGet(req("/api/league/LG1", { uid: "alice" }), params("LG1"));
    expect(view.status).toBe(403);

    const pick = await leaguePicks(
      req("/api/league/LG1/picks", { uid: "alice", body: { week: 15, picks: {} } }),
      params("LG1")
    );
    expect(pick.status).toBe(403);

    await expect(requireMember("LG1", "alice")).rejects.toMatchObject({ status: 403 });
    await expect(requireMember("LG2", "alice")).resolves.toMatchObject({ isCommissioner: false });

    const members = await poolMembers(req("/api/pool/members?gameType=pickem&id=LG1", { uid: "alice" }));
    expect(members.status).toBe(403);
  });

  it("hands the commissioner role on when the banned user ran the league", async () => {
    const result = await banUserFromPool(db(), { ...BY_ADMIN, scope: "league", poolId: "LG3", userId: "alice" });
    expect(result.commissionerReassigned).toBe(true);
    expect(cols.leagues.LG3.commissionerId).toBe("bob");
    expect(cols.memberships.LG3_bob.role).toBe("commissioner");
    expect(cols.memberships.LG3_alice).toBeUndefined();
  });

  it("lifting the ban lets them rejoin", async () => {
    await banUserFromPool(db(), { ...BY_ADMIN, scope: "league", poolId: "LG1", userId: "alice", reason: "x" });
    await unbanUserFromPool(db(), { ...BY_ADMIN, ...BY_ADMIN, scope: "league", poolId: "LG1", userId: "alice" });

    expect(cols.leagues.LG1.bannedUserIds).toEqual([]);
    expect(cols.user_bans["league__LG1__alice"]).toBeUndefined();

    const join = await leagueJoin(req("/api/league/join", { uid: "alice", body: { code: "LG1" } }));
    expect(join.status).toBe(200);
    expect(cols.memberships.LG1_alice).toBeDefined();
  });
});

describe("banning from one bracket pool", () => {
  it("finds the pool by join code, hands it on and blocks the user", async () => {
    const result = await banUserFromPool(db(), { ...BY_ADMIN,
      scope: "bracket",
      poolId: "br7qz",
      userId: "alice",
      reason: "Multiple accounts",
    });
    expect(result).toMatchObject({ poolId: "abc123", poolCode: "BR7QZ", commissionerReassigned: true });
    expect(cols.bracket_pools.abc123.bannedUserIds).toEqual(["alice"]);
    expect(cols.bracket_pools.abc123.creatorUserId).toBe("bob");
    expect(cols.bracket_memberships.alice_abc123).toBeUndefined();
    expect(cols.bracket_memberships.bob_abc123.role).toBe("commissioner");

    const join = await bracketJoin(req("/api/bracket/join", { uid: "alice", body: { code: "BR7QZ" } }));
    expect(join.status).toBe(403);
    expect(cols.bracket_memberships.alice_abc123).toBeUndefined();

    const view = await bracketGet(req("/api/bracket/BR7QZ", { uid: "alice" }), params("BR7QZ"));
    expect(view.status).toBe(403);

    const save = await bracketPost(
      req("/api/bracket/BR7QZ", { uid: "alice", body: { picks: {} } }),
      params("BR7QZ")
    );
    expect(save.status).toBe(403);

    const members = await poolMembers(req("/api/pool/members?gameType=bracket&id=abc123", { uid: "alice" }));
    expect(members.status).toBe(403);
  });

  it("doesn't hand the pool to someone banned from it", async () => {
    cols.bracket_pools.abc123.bannedUserIds = ["bob"];
    await banUserFromPool(db(), { ...BY_ADMIN, scope: "bracket", poolId: "abc123", userId: "alice" });
    // Nobody eligible is left, so the pool is deleted like any other empty pool
    expect(cols.bracket_pools.abc123).toBeUndefined();
  });
});

describe("banning from one Squares board", () => {
  it("resolves legacy ids and blocks joining, viewing and editing while signed in", async () => {
    const result = await banUserFromPool(db(), { ...BY_ADMIN, scope: "squares", poolId: "sq1x", userId: "alice" });
    expect(result).toMatchObject({ poolId: "sb-sq1x", poolCode: "SQ1X", poolName: "Big Game Squares" });
    expect(cols.squares_pools["sb-sq1x"].bannedUserIds).toEqual(["alice"]);
    expect(cols.squares_memberships.alice_SQ1X).toBeUndefined();
    expect(cols.squares_memberships.carol_SQ1X).toBeDefined();

    const join = await squaresJoin(req("/api/squares/join", { uid: "alice", body: { code: "SQ1X" } }));
    expect(join.status).toBe(403);

    const view = await squaresGet(req("/api/squares/sb-sq1x", { uid: "alice" }), params("sb-sq1x"));
    expect(view.status).toBe(403);

    const edit = await squaresPost(
      req("/api/squares/sb-sq1x", { uid: "alice", body: { board: { title: "Mine now" } } }),
      params("sb-sq1x")
    );
    expect(edit.status).toBe(403);
    expect(cols.squares_pools["sb-sq1x"].board.title).toBe("Big Game Squares");

    // Others (including signed-out viewers of a shared link) are unaffected
    const bobView = await squaresGet(req("/api/squares/sb-sq1x", { uid: "bob" }), params("sb-sq1x"));
    expect(bobView.status).toBe(200);
    const bobJoin = await squaresJoin(req("/api/squares/join", { uid: "bob", body: { code: "SQ1X" } }));
    expect(bobJoin.status).toBe(200);
  });
});

describe("admin users API", () => {
  it("rejects an unknown scope or a pool ban with no pool", async () => {
    const bad = await adminAction(req("/api/admin/users/action", { body: { userId: "alice", action: "ban", scope: "galaxy", reason: "Because" } }));
    expect(bad.status).toBe(400);
    const noPool = await adminAction(req("/api/admin/users/action", { body: { userId: "alice", action: "ban", scope: "league", reason: "Because" } }));
    expect(noPool.status).toBe(400);
    const missingPool = await adminAction(
      req("/api/admin/users/action", { body: { userId: "alice", action: "ban", scope: "league", poolId: "NOPE", reason: "Because" } })
    );
    expect(missingPool.status).toBe(404);
  });

  it("requires a reason to unban too, and leaves the ban in place without one", async () => {
    await banUserFromPool(db(), { ...BY_ADMIN, scope: "league", poolId: "LG1", userId: "alice" });
    cols.users.alice.banned = true;
    for (const extra of [{}, { scope: "league", poolId: "LG1" }]) {
      const res = await adminAction(req("/api/admin/users/action", { body: { userId: "alice", action: "unban", reason: " ", ...extra } }));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toMatch(/reason/);
    }
    expect(cols.users.alice.banned).toBe(true);
    expect(cols.leagues.LG1.bannedUserIds).toEqual(["alice"]);
  });

  it("requires a reason to ban, for the site and for a pool", async () => {
    for (const extra of [{}, { scope: "league", poolId: "LG1" }]) {
      for (const reason of [undefined, "", "   "]) {
        const res = await adminAction(
          req("/api/admin/users/action", { body: { userId: "alice", action: "ban", reason, ...extra } })
        );
        expect(res.status).toBe(400);
        expect((await res.json()).error).toMatch(/reason/);
      }
    }
    expect(cols.users.alice.banned).toBeUndefined();
    expect(cols.leagues.LG1.bannedUserIds).toBeUndefined();
    expect(auditLog()).toEqual([]);
  });

  it("keeps an audit trail of every ban and unban, separate from the user record", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-17T13:00:00Z"));
    await adminAction(req("/api/admin/users/action", { body: { userId: "alice", action: "ban", reason: "Chargeback fraud" } }));
    vi.setSystemTime(new Date("2026-12-17T13:05:00Z"));
    await adminAction(req("/api/admin/users/action", { body: { userId: "alice", action: "unban", reason: "Appeal accepted" } }));
    vi.setSystemTime(new Date("2026-12-17T13:10:00Z"));
    await adminAction(
      req("/api/admin/users/action", {
        body: { userId: "bob", action: "ban", scope: "bracket", poolId: "BR7QZ", reason: "Multiple accounts" },
      })
    );

    vi.useRealTimers();
    expect(cols.users.alice.banReason).toBeUndefined();
    const res = await banLog(req("/api/admin/audit-log"));
    const { entries } = await res.json();
    expect(entries).toHaveLength(3);
    // Newest first
    expect(entries[0]).toMatchObject({
      action: "ban", scope: "bracket", userId: "bob", userLabel: "@bob", poolName: "Playoff Pool",
      reason: "Multiple accounts", actorType: "admin", actorName: "bill-admin",
    });
    expect(entries.map((e: { action: string; userId: string }) => `${e.action}:${e.userId}`).sort()).toEqual(
      ["ban:alice", "ban:bob", "unban:alice"]
    );
    expect(entries.find((e: { action: string }) => e.action === "unban")).toMatchObject({
      scope: "site", poolName: "Entire site", reason: "Appeal accepted",
    });

    // Deleting an account needs a reason, removes its live ban records, keeps the trail and logs itself
    const noReason = await adminAction(req("/api/admin/users/action", { body: { userId: "bob", action: "delete" } }));
    expect(noReason.status).toBe(400);
    expect(cols.users.bob).toBeDefined();
    await adminAction(req("/api/admin/users/action", { body: { userId: "bob", action: "delete", reason: "Duplicate account" } }));
    expect(cols.users.bob).toBeUndefined();
    expect(cols.user_bans?.["bracket__abc123__bob"]).toBeUndefined();
    expect(auditLog()).toHaveLength(4);
    expect(auditLog().find((e) => e.action === "delete_account")).toMatchObject({
      scope: "account", userId: "bob", userLabel: "@bob", reason: "Duplicate account", actorName: "bill-admin",
    });
  });

  it("logs a user deleting their own account", async () => {
    const res = await selfDelete(req("/api/user/delete", { uid: "carol", method: "POST" }));
    expect(res.status).toBe(200);
    expect(cols.users.carol).toBeUndefined();
    expect(auditLog()).toEqual([
      expect.objectContaining({ action: "self_delete", userId: "carol", userLabel: "@carol", actorType: "user", actorName: "@carol" }),
    ]);
  });

  it("bans from one pool and unbans per scope", async () => {
    const ban = await adminAction(
      req("/api/admin/users/action", {
        body: { userId: "alice", action: "ban", scope: "squares", poolId: "SQ1X", reason: "Didn't pay" },
      })
    );
    expect(ban.status).toBe(200);
    expect(cols.squares_pools["sb-sq1x"].bannedUserIds).toEqual(["alice"]);
    expect(authCalls.updateUser).toEqual([]); // the account itself stays enabled

    const unban = await adminAction(
      req("/api/admin/users/action", { body: { userId: "alice", action: "unban", scope: "squares", poolId: "sb-sq1x", reason: "Paid up" } })
    );
    expect(unban.status).toBe(200);
    expect(cols.squares_pools["sb-sq1x"].bannedUserIds).toEqual([]);
  });

  it("keeps the site-wide ban, now with a reason, and lifting it leaves pool bans alone", async () => {
    await banUserFromPool(db(), { ...BY_ADMIN, scope: "league", poolId: "LG2", userId: "alice", reason: "Spam" });
    const ban = await adminAction(
      req("/api/admin/users/action", { body: { userId: "alice", action: "ban", reason: "Chargeback fraud" } })
    );
    expect(ban.status).toBe(200);
    expect(cols.users.alice).toMatchObject({ banned: true });
    expect(cols.user_bans["site__alice"]).toMatchObject({ reason: "Chargeback fraud" });
    expect(authCalls.updateUser).toContainEqual(["alice", { disabled: true }]);
    expect(cols.memberships.LG1_alice).toBeUndefined();

    await adminAction(req("/api/admin/users/action", { body: { userId: "alice", action: "unban", reason: "Refund sorted" } }));
    expect(cols.users.alice).toMatchObject({ banned: false });
    expect(cols.user_bans["site__alice"]).toBeUndefined();
    expect(cols.leagues.LG2.bannedUserIds).toEqual(["alice"]);
  });

  it("lists each user's active pool bans with reasons, including commissioner bans", async () => {
    await banUserFromPool(db(), { ...BY_ADMIN, scope: "bracket", poolId: "BR7QZ", userId: "alice", reason: "Multiple accounts" });
    cols.leagues.LG2.bannedUserIds = ["bob"]; // placed by a commissioner before ban records existed

    const res = await adminList(req("/api/admin/users"));
    const { users } = await res.json();
    const alice = users.find((u: { uid: string }) => u.uid === "alice");
    const bob = users.find((u: { uid: string }) => u.uid === "bob");

    expect(alice.poolBans).toEqual([
      expect.objectContaining({ scope: "bracket", poolCode: "BR7QZ", reason: "Multiple accounts", bannedBy: "admin" }),
    ]);
    expect(bob.poolBans).toEqual([
      expect.objectContaining({ scope: "league", poolId: "LG2", poolName: "Office Pool", reason: "", bannedBy: "commissioner" }),
    ]);
    expect(alice.banned).toBe(false);
  });
});

describe("ban log labels", () => {
  it("names users by @username, falling back to their email name, never just the account id", async () => {
    cols.users.dave = { banned: true }; // a profile with no username, like an account made before profiles
    expect(await describeUser(db(), "alice")).toBe("@alice");
    expect(await describeUser(db(), "dave")).toBe("@dave.w");
  });
});

describe("site ban takes effect straight away", () => {
  it("refuses requests from a banned account whose sign-in token hasn't expired yet", async () => {
    // Before the ban, alice's token works
    expect((await leagueJoin(req("/api/league/join", { uid: "alice", body: { code: "LG2" } }))).status).toBe(200);

    await adminAction(req("/api/admin/users/action", { body: { userId: "alice", action: "ban", reason: "Fraud" } }));

    // The mocked token check still passes (as a real one would for up to an hour), but the server refuses
    for (const res of [
      await leagueJoin(req("/api/league/join", { uid: "alice", body: { code: "LG2" } })),
      await leagueGet(req("/api/league/LG2", { uid: "alice" }), params("LG2")),
      await bracketGet(req("/api/bracket/BR7QZ", { uid: "alice" }), params("BR7QZ")),
      await squaresGet(req("/api/squares/sb-sq1x", { uid: "alice" }), params("sb-sq1x")),
    ]) {
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ code: "account_suspended" });
    }
    // Other people are unaffected
    expect((await squaresGet(req("/api/squares/sb-sq1x", { uid: "bob" }), params("sb-sq1x"))).status).toBe(200);

    await adminAction(req("/api/admin/users/action", { body: { userId: "alice", action: "unban", reason: "Sorted" } }));
    expect((await leagueJoin(req("/api/league/join", { uid: "alice", body: { code: "LG2" } }))).status).toBe(200);
  });
});
