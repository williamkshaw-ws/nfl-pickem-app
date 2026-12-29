/**
 * The pick-save API against the real bundled Week 16 schedule, where the NFL has since flexed
 * CIN @ IND to Saturday 4:30 PM ET (the bundle still says Sunday 12:00 AM ET).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { copyFileSync, mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Game } from "@/types/nfl";

// The fake stores arbitrary Firestore documents, which tests read back loosely.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DocData = Record<string, any>;
type Collections = Record<string, Record<string, DocData>>;

function fakeDb(cols: Collections) {
  const snap = (col: string, id: string) => {
    const data = cols[col]?.[id];
    return { id, exists: Boolean(data), data: () => data, ref: refFor(col, id) };
  };
  const refFor = (col: string, id: string) => ({
    get: async () => snap(col, id),
    set: async (patch: DocData, opts?: { merge?: boolean }) => {
      cols[col] = cols[col] || {};
      cols[col][id] = opts?.merge ? { ...(cols[col][id] || {}), ...patch } : { ...patch };
    },
  });
  const query = (col: string, filters: [string, unknown][]) => ({
    where: (field: string, _op: string, value: unknown) => query(col, [...filters, [field, value]]),
    get: async () => {
      const ids = Object.keys(cols[col] || {}).filter((id) => filters.every(([f, v]) => cols[col][id][f] === v));
      const docs = ids.map((id) => snap(col, id));
      return { docs, empty: docs.length === 0, forEach: (fn: (d: (typeof docs)[number]) => void) => docs.forEach(fn) };
    },
  });
  return {
    collection: (col: string) => ({
      doc: (id: string) => refFor(col, id),
      where: (field: string, _op: string, value: unknown) => query(col, [[field, value]]),
      get: () => query(col, []).get(),
      add: async () => ({}),
    }),
  };
}

let cols: Collections;
let league: DocData;
let isCommissioner = false;

vi.mock("@/lib/server-auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/server-auth")>();
  return {
    ...actual,
    adminDb: () => fakeDb(cols),
    requireVerifiedUser: async () => ({ uid: "alice", email: "a@example.test", emailVerified: true, authTime: 0 }),
    requireMember: async () => ({ league, isCommissioner }),
  };
});

// storage.ts writes ESPN syncs back to data/league.json, so point it at a throwaway copy
const tmpRoot = mkdtempSync(join(tmpdir(), "pickem-"));
mkdirSync(join(tmpRoot, "data"));
copyFileSync(join(process.cwd(), "data", "league.json"), join(tmpRoot, "data", "league.json"));
vi.spyOn(process, "cwd").mockReturnValue(tmpRoot);

const { POST } = await import("@/app/api/league/[id]/picks/route");
const { getDatabase } = await import("@/lib/storage");

const seedWeek16 = (): Game[] => structuredClone(getDatabase().gamesByWeek[16]);
const byName = (games: Game[], shortName: string) => games.find((g) => g.shortName === shortName)!;

const CIN_IND_REAL = "2026-12-26T21:30:00Z"; // Sat 4:30 PM ET (bundle: Sun 12:00 AM ET)

/** ESPN's current Week 16: the seed with CIN @ IND moved to Saturday and optionally a status override. */
function espnWeek16(cinIndState: "pre" | "in" | "post" = "pre") {
  return seedWeek16().map((g) => {
    const moved = g.shortName === "CIN @ IND";
    const state = moved ? cinIndState : g.status.state;
    return {
      id: g.id,
      date: moved ? CIN_IND_REAL : g.date,
      name: g.name,
      shortName: g.shortName,
      competitions: [
        {
          competitors: [
            { homeAway: "home", score: state === "pre" ? undefined : "24", team: { id: g.homeTeam.id, name: g.homeTeam.name, abbreviation: g.homeTeam.abbreviation, displayName: g.homeTeam.displayName } },
            { homeAway: "away", score: state === "pre" ? undefined : "10", team: { id: g.awayTeam.id, name: g.awayTeam.name, abbreviation: g.awayTeam.abbreviation, displayName: g.awayTeam.displayName } },
          ],
          status: { period: 0, displayClock: "0:00", type: { state, completed: state === "post", detail: "", shortDetail: "" } },
        },
      ],
    };
  });
}

let espnUp = true;
let espnCalls = 0;
function installEspn(events: () => unknown[]) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      espnCalls++;
      if (!espnUp) return { ok: false, status: 503, statusText: "down", json: async () => ({}) };
      return { ok: true, status: 200, json: async () => ({ events: events() }) };
    })
  );
}

async function save(body: DocData) {
  const req = new Request("http://test/api/league/L1/picks", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.0.0.${Math.floor(Math.random() * 250)}` },
    body: JSON.stringify({ week: 16, ...body }),
  });
  const res = await POST(req, { params: Promise.resolve({ id: "L1" }) });
  return { status: res.status, json: await res.json() };
}

const games = seedWeek16();
const cinInd = byName(games, "CIN @ IND");
const houPhi = byName(games, "HOU @ PHI"); // Thu Dec 24, 8:15 PM ET
const sfKc = byName(games, "SF @ KC"); // Sun Dec 27, 4:25 PM ET
const pickDoc = () => cols.picks["L1_alice_16"];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  espnUp = true;
  espnCalls = 0;
  isCommissioner = false;
  league = { settings: { lockPolicy: "game", currentWeek: 16, seasonYear: 2026 } };
  cols = {
    picks: {},
    memberships: { L1_alice: { leagueId: "L1", userId: "alice" } },
    system_nfl_games: {},
  };
  installEspn(() => espnWeek16());
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("pick locks use the live schedule, not the bundled seed", () => {
  it("locks a flexed Saturday game at its real kickoff", async () => {
    vi.setSystemTime(new Date("2026-12-26T22:00:00Z")); // Sat 5:00 PM ET, 30 min after the real kickoff
    cols.picks.L1_alice_16 = { leagueId: "L1", userId: "alice", week: 16, picks: { [cinInd.id]: cinInd.homeTeam.id } };

    const { status, json } = await save({ picks: { [cinInd.id]: cinInd.awayTeam.id } });

    expect(status).toBe(200);
    expect(json.lockedIgnored).toEqual(["CIN @ IND"]);
    expect(pickDoc().picks[cinInd.id]).toBe(cinInd.homeTeam.id);
  });

  it("refreshes the shared Firestore copy from ESPN so other servers see the new time", async () => {
    vi.setSystemTime(new Date("2026-12-26T22:00:00Z"));
    await save({ picks: { [sfKc.id]: sfKc.homeTeam.id } });

    const cached = cols.system_nfl_games["16"].games as Game[];
    expect(cached.find((g) => g.id === cinInd.id)!.date).toBe(CIN_IND_REAL);
  });

  it("uses a recently refreshed Firestore copy without calling ESPN", async () => {
    vi.setSystemTime(new Date("2026-12-26T22:00:00Z"));
    const live = seedWeek16().map((g) => (g.id === cinInd.id ? { ...g, date: CIN_IND_REAL } : g));
    cols.system_nfl_games["16"] = { games: live, updatedAt: new Date("2026-12-26T21:59:30Z").toISOString() };
    cols.picks.L1_alice_16 = { leagueId: "L1", userId: "alice", week: 16, picks: { [cinInd.id]: cinInd.homeTeam.id } };

    const { json } = await save({ picks: { [cinInd.id]: cinInd.awayTeam.id } });

    expect(espnCalls).toBe(0);
    expect(json.lockedIgnored).toEqual(["CIN @ IND"]);
  });

  it("falls back to an older Firestore copy when ESPN is down", async () => {
    vi.setSystemTime(new Date("2026-12-26T22:00:00Z"));
    espnUp = false;
    const live = seedWeek16().map((g) => (g.id === cinInd.id ? { ...g, date: CIN_IND_REAL } : g));
    cols.system_nfl_games["16"] = { games: live, updatedAt: "2026-12-25T12:00:00.000Z" };

    const { json } = await save({ picks: { [cinInd.id]: cinInd.awayTeam.id } });

    expect(json.lockedIgnored).toEqual(["CIN @ IND"]);
  });

  it("locks a game ESPN reports as live even before its listed kickoff time", async () => {
    vi.setSystemTime(new Date("2026-12-26T21:20:00Z")); // 10 min before the listed kickoff
    installEspn(() => espnWeek16("in"));

    const { json } = await save({ picks: { [cinInd.id]: cinInd.awayTeam.id } });

    expect(json.lockedIgnored).toEqual(["CIN @ IND"]);
  });

  it("still accepts the pick before the real kickoff", async () => {
    vi.setSystemTime(new Date("2026-12-26T20:00:00Z")); // Sat 3:00 PM ET
    const { json } = await save({ picks: { [cinInd.id]: cinInd.awayTeam.id } });

    expect(json.lockedIgnored).toEqual([]);
    expect(pickDoc().picks[cinInd.id]).toBe(cinInd.awayTeam.id);
  });
});

describe("survivor pick can't be swapped once it has kicked off", () => {
  const AFTER_TNF = new Date("2026-12-25T02:00:00Z"); // Thu 9:00 PM ET, HOU @ PHI under way

  beforeEach(() => {
    league = { settings: { lockPolicy: "game", currentWeek: 16, seasonYear: 2026, eliminatorEnabled: true } };
    // Alice is still alive: the league's only survivor player, in since Week 1
    const week1 = getDatabase().gamesByWeek[1][0];
    cols.picks.L1_alice_1 = { leagueId: "L1", userId: "alice", week: 1, picks: {}, eliminatorPick: week1.winnerTeamId };
    cols.picks.L1_alice_16 = { leagueId: "L1", userId: "alice", week: 16, picks: {}, eliminatorPick: houPhi.homeTeam.id };
  });

  it("rejects swapping a started Thursday team for a Sunday team", async () => {
    vi.setSystemTime(AFTER_TNF);
    const { status, json } = await save({ eliminatorPick: sfKc.homeTeam.id });

    expect(status).toBe(400);
    expect(json.error).toMatch(/locked/);
    expect(pickDoc().eliminatorPick).toBe(houPhi.homeTeam.id);
  });

  it("keeps the locked survivor pick when it comes with other pick'em picks", async () => {
    vi.setSystemTime(AFTER_TNF);
    const { status, json } = await save({ picks: { [sfKc.id]: sfKc.homeTeam.id }, eliminatorPick: sfKc.homeTeam.id });

    expect(status).toBe(200);
    expect(json.lockedIgnored).toEqual(["Survivor (HOU @ PHI)"]);
    expect(pickDoc().eliminatorPick).toBe(houPhi.homeTeam.id);
    expect(pickDoc().picks[sfKc.id]).toBe(sfKc.homeTeam.id);
  });

  it("allows the swap before the current pick kicks off", async () => {
    vi.setSystemTime(new Date("2026-12-24T23:00:00Z")); // Thu 6:00 PM ET
    const { status } = await save({ eliminatorPick: sfKc.homeTeam.id });

    expect(status).toBe(200);
    expect(pickDoc().eliminatorPick).toBe(sfKc.homeTeam.id);
  });

  it("lets the commissioner override a locked survivor pick", async () => {
    vi.setSystemTime(AFTER_TNF);
    isCommissioner = true;
    const { status } = await save({ eliminatorPick: sfKc.homeTeam.id, isOverride: true });

    expect(status).toBe(200);
    expect(pickDoc().eliminatorPick).toBe(sfKc.homeTeam.id);
  });
});

describe("tiebreaker score must agree with the picked winner", () => {
  const tbGame = games.find((g) => g.isTiebreakerGame)!;
  const home = tbGame.homeTeam.id;
  const away = tbGame.awayTeam.id;
  const saved = (pick: string, homeScore: number, awayScore: number) => ({
    leagueId: "L1", userId: "alice", week: 16,
    picks: { [tbGame.id]: pick },
    tiebreaker: { homeScore, awayScore, totalScore: homeScore + awayScore },
  });
  beforeEach(() => {
    vi.setSystemTime(new Date("2026-12-24T12:00:00Z"));
  });

  it("rejects a contradicting or tied score and saves nothing", async () => {
    for (const [homeScore, awayScore] of [[17, 24], [20, 20]]) {
      const { status, json } = await save({ picks: { [tbGame.id]: home }, tiebreaker: { homeScore, awayScore } });
      expect(status).toBe(400);
      expect(json.error).toContain(tbGame.homeTeam.abbreviation);
    }
    expect(pickDoc()).toBeUndefined();
  });

  it("accepts a matching score, or a score with no pick", async () => {
    expect((await save({ picks: { [tbGame.id]: away }, tiebreaker: { homeScore: 17, awayScore: 24 } })).status).toBe(200);
    cols.picks = {};
    expect((await save({ picks: {}, tiebreaker: { homeScore: 17, awayScore: 24 } })).status).toBe(200);
  });

  it("rejects switching only the pick against the saved score", async () => {
    cols.picks.L1_alice_16 = saved(home, 24, 17);
    expect((await save({ picks: { [tbGame.id]: away } })).status).toBe(400);
    expect(pickDoc().picks[tbGame.id]).toBe(home);
  });

  it("never blocks a save once the tiebreaker game has locked", async () => {
    vi.setSystemTime(new Date("2027-01-01T12:00:00Z"));
    cols.picks.L1_alice_16 = saved(home, 17, 24);
    expect((await save({ picks: { [tbGame.id]: home }, tiebreaker: { homeScore: 17, awayScore: 24 } })).status).toBe(200);
  });

  it("holds commissioners to it too, except for a mismatch that was already saved", async () => {
    isCommissioner = true;
    cols.picks.L1_alice_16 = saved(home, 17, 24);
    const tiebreaker = { homeScore: 17, awayScore: 24 };
    const same = await save({ isOverride: true, picks: { [tbGame.id]: home, [sfKc.id]: sfKc.homeTeam.id }, tiebreaker });
    expect(same.status).toBe(200);
    const changed = await save({ isOverride: true, picks: { [tbGame.id]: home }, tiebreaker: { homeScore: 10, awayScore: 24 } });
    expect(changed.status).toBe(400);
  });
});
