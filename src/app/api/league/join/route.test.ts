import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeFirestore, type Collections } from "@/test/fake-firestore";
import { hashLeaguePassword } from "@/lib/league-password";
import { clearRateLimit } from "@/lib/rate-limit";

let cols: Collections;

vi.mock("firebase-admin/firestore", async (importOriginal) => {
  const actual = await importOriginal<typeof import("firebase-admin/firestore")>();
  return { ...actual, getFirestore: () => fakeFirestore(cols) };
});

vi.mock("@/lib/firebase-admin", () => ({
  getFirebaseAdminApp: () => ({}),
  adminAuth: {
    verifyIdToken: async (token: string) => ({ uid: token, email: `${token}@example.test`, email_verified: true }),
  },
}));

const leagueJoin = (await import("@/app/api/league/join/route")).POST;

let ipCounter = 0;
function joinReq(uid: string, body: { code: string; password?: string }) {
  return new Request("http://localhost/api/league/join", {
    method: "POST",
    headers: {
      authorization: `Bearer ${uid}`,
      "content-type": "application/json",
      "x-forwarded-for": `10.9.0.${++ipCounter % 250}`,
    },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  cols = {
    users: {
      alice: { id: "alice", username: "alice", name: "Alice" },
      bob: { id: "bob", username: "bob", name: "Bob" },
    },
    leagues: {
      OPEN1: { name: "Open League", commissionerId: "bob", settings: {} },
      LOCK1: {
        name: "Locked League",
        commissionerId: "bob",
        settings: { leaguePassword: hashLeaguePassword("secret123") },
      },
    },
    memberships: {},
  };
  clearRateLimit("join-fail:alice:LOCK1");
});

describe("POST /api/league/join shared wrong-password lockout", () => {
  it("locks out after 5 wrong passwords across cold-started instances", async () => {
    for (let i = 0; i < 5; i++) {
      // Simulate each attempt landing on a fresh serverless instance with empty in-memory buckets
      clearRateLimit("join-fail:alice:LOCK1");
      const res = await leagueJoin(joinReq("alice", { code: "LOCK1", password: "wrong" }));
      expect(res.status).toBe(403);
    }

    // 6th attempt on a fresh instance is still blocked by Firestore rate_limits, even with the right password
    clearRateLimit("join-fail:alice:LOCK1");
    const blocked = await leagueJoin(joinReq("alice", { code: "LOCK1", password: "secret123" }));
    expect(blocked.status).toBe(429);
    expect(cols.memberships.LOCK1_alice).toBeUndefined();
  });

  it("clears the shared failure counter after a correct password and skips rate_limits for open leagues", async () => {
    const wrong = await leagueJoin(joinReq("alice", { code: "LOCK1", password: "wrong" }));
    expect(wrong.status).toBe(403);
    expect(Object.keys(cols.rate_limits || {}).length).toBe(1);

    const ok = await leagueJoin(joinReq("alice", { code: "LOCK1", password: "secret123" }));
    expect(ok.status).toBe(200);
    expect(Object.keys(cols.rate_limits || {}).length).toBe(0);
    expect(cols.memberships.LOCK1_alice).toBeDefined();

    const openOk = await leagueJoin(joinReq("alice", { code: "OPEN1" }));
    expect(openOk.status).toBe(200);
    expect(Object.keys(cols.rate_limits || {}).length).toBe(0);
  });
});
