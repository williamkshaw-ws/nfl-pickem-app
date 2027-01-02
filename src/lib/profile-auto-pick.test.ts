/** Saving Account Settings records when the auto-pick preference changed. */
import { beforeEach, describe, expect, it, vi } from "vitest";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let userDoc: Record<string, any>;

vi.mock("@/lib/rate-limit", () => ({ enforceRateLimit: () => {} }));
vi.mock("@/lib/firebase-admin", () => ({ adminAuth: { updateUser: async () => ({}) } }));
vi.mock("@/lib/server-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server-auth")>()),
  requireUser: async () => ({ uid: "alice" }),
  adminDb: () => ({
    collection: () => ({ doc: () => ({}) }),
    runTransaction: async (fn: (tx: unknown) => Promise<void>) =>
      fn({
        get: async () => ({ exists: true, data: () => userDoc }),
        set: (_ref: unknown, patch: object) => {
          userDoc = { ...userDoc, ...patch };
        },
      }),
  }),
}));

const { PATCH } = await import("@/app/api/user/profile/route");

async function save(body: object) {
  const res = await PATCH(
    new Request("http://test/api/user/profile", {
      method: "PATCH",
      body: JSON.stringify({ name: "Alice", username: "alice", ...body }),
    })
  );
  expect(res.status).toBe(200);
}

beforeEach(() => {
  userDoc = { username: "alice" };
});

describe("profile save and auto-pick history", () => {
  it("records the old preference each time it changes, oldest first", async () => {
    await save({ autoPickPolicy: "none" });
    await save({ autoPickPolicy: "record" });
    expect(userDoc.autoPickPolicy).toBe("record");
    expect(userDoc.autoPickHistory.map((h: { policy: string }) => h.policy)).toEqual(["default", "none"]);
    expect(Date.parse(userDoc.autoPickHistory[0].until)).not.toBeNaN();
  });

  it("records nothing when the preference is unchanged or not sent", async () => {
    await save({ autoPickPolicy: "default" });
    await save({});
    expect(userDoc.autoPickHistory).toBeUndefined();
  });

  it("ignores a history sent by the browser", async () => {
    await save({ autoPickHistory: [{ policy: "home", until: "2030-01-01T00:00:00.000Z" }] });
    expect(userDoc.autoPickHistory).toBeUndefined();
  });
});
