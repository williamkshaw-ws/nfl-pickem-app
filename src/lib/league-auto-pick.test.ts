/** Saving league settings records when the auto-pick rule changed. */
import { beforeEach, describe, expect, it, vi } from "vitest";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let league: Record<string, any>;

vi.mock("@/lib/server-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server-auth")>()),
  requireUser: async () => ({ uid: "alice" }),
  requireCommissioner: async () => ({}),
  adminDb: () => ({
    collection: () => ({
      doc: () => ({
        get: async () => ({ exists: true, data: () => league }),
        update: async (patch: object) => {
          league = { ...league, ...patch };
        },
      }),
    }),
  }),
}));

const { PUT } = await import("@/app/api/league/[id]/route");

async function save(body: object) {
  const res = await PUT(
    new Request("http://test/api/league/L1", { method: "PUT", body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: "L1" }) }
  );
  expect(res.status).toBe(200);
}

beforeEach(() => {
  league = { name: "L", settings: { leagueName: "L", autoPickPolicy: "record" } };
});

describe("league settings save and auto-pick history", () => {
  it("records the old rule on each change, oldest first", async () => {
    await save({ autoPickPolicy: "home" });
    await save({ allowUserAutoPick: false });
    expect(league.settings).toMatchObject({ autoPickPolicy: "home", allowUserAutoPick: false });
    expect(league.settings.autoPickHistory).toMatchObject([
      { policy: "record", allowUserAutoPick: true },
      { policy: "home", allowUserAutoPick: true },
    ]);
  });

  it("records nothing for other or unchanged settings, or a history sent by the browser", async () => {
    await save({ autoPickPolicy: "record", allowUserAutoPick: true, entryFee: 5, autoPickHistory: [{ policy: "away" }] });
    expect(league.settings.autoPickHistory).toBeUndefined();
  });
});
