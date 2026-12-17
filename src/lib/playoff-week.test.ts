/**
 * End-to-end walkthrough of a realistic 2026-27 postseason against mocked ESPN data:
 * playoff bracket (live scoring, hidden picks, lock time) and Super Bowl squares (server sync).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadBracketPoolPayload, fetchLivePlayoffResults, getBracketPoolLockState } from "@/lib/bracket-server";
import type { BracketPicks, PlayoffSeeds, PlayoffTeam } from "@/lib/playoff-bracket";
import { NFL_TEAM_META } from "@/lib/playoff-bracket";
import { resolveSquaresLiveScore, applyLiveQuartersToBoard, SUPER_BOWL_TBD_TOP, SUPER_BOWL_TBD_LEFT } from "@/lib/squares-live-score";
import { teamConference } from "@/lib/nfl-teams";
import { validateAndSanitizeBoard } from "@/lib/squares-validation";

// ---------------------------------------------------------------------------
// Mock ESPN
// ---------------------------------------------------------------------------

type State = "pre" | "in" | "post";

interface EventOpts {
  id: string;
  date: string;
  home: string;
  away: string;
  state?: State;
  homeLines?: number[];
  awayLines?: number[];
  period?: number;
  detail?: string;
}

function espnEvent(o: EventOpts) {
  const state = o.state ?? "pre";
  const homeScore = (o.homeLines ?? []).reduce((a, b) => a + b, 0);
  const awayScore = (o.awayLines ?? []).reduce((a, b) => a + b, 0);
  const completed = state === "post";
  const competitor = (abbr: string, homeAway: "home" | "away", score: number, lines?: number[], win?: boolean) => ({
    homeAway,
    score: String(score),
    winner: completed ? win : undefined,
    linescores: (lines ?? []).map((v) => ({ value: v })),
    team: {
      id: abbr,
      abbreviation: abbr,
      name: NFL_TEAM_META[abbr]?.nickname ?? abbr,
      displayName: NFL_TEAM_META[abbr]?.name ?? abbr,
    },
  });
  return {
    id: o.id,
    date: o.date,
    name: `${o.away} at ${o.home}`,
    shortName: `${o.away} @ ${o.home}`,
    competitions: [
      {
        competitors: [
          competitor(o.home, "home", homeScore, o.homeLines, homeScore > awayScore),
          competitor(o.away, "away", awayScore, o.awayLines, awayScore > homeScore),
        ],
        status: {
          period: o.period ?? (completed ? 4 : 0),
          displayClock: "0:00",
          type: {
            state,
            completed,
            detail: o.detail ?? (completed ? "Final" : state === "in" ? "In Progress" : "Scheduled"),
            shortDetail: o.detail ?? "",
          },
        },
      },
    ],
  };
}

// Final-score helper: home/away line scores for a completed game
const fin = (id: string, date: string, home: string, away: string, h: number[], a: number[]) =>
  espnEvent({ id, date, home, away, state: "post", homeLines: h, awayLines: a });

// 2026 regular-season seeds as ESPN standings would report them (different from the app's fallback seeds)
const LIVE_AFC = ["KC", "BUF", "BAL", "HOU", "LAC", "PIT", "DEN"];
const LIVE_NFC = ["DET", "PHI", "LAR", "TB", "MIN", "WAS", "GB"];

function standingsPayload() {
  const conf = (abbr: string, teams: string[]) => ({
    abbreviation: abbr,
    standings: {
      entries: teams.map((t, i) => ({
        team: { abbreviation: t, displayName: NFL_TEAM_META[t].name },
        stats: [
          { name: "playoffSeed", value: i + 1 },
          { name: "overall", displayValue: "12-5" },
        ],
      })),
    },
  });
  return { children: [conf("AFC", LIVE_AFC), conf("NFC", LIVE_NFC)] };
}

const LIVE_SEEDS: PlayoffSeeds = {
  afc: LIVE_AFC.map((abbr, i): PlayoffTeam => ({
    seed: i + 1, conference: "AFC", abbr, name: NFL_TEAM_META[abbr].name, nickname: NFL_TEAM_META[abbr].nickname,
  })),
  nfc: LIVE_NFC.map((abbr, i): PlayoffTeam => ({
    seed: i + 1, conference: "NFC", abbr, name: NFL_TEAM_META[abbr].name, nickname: NFL_TEAM_META[abbr].nickname,
  })),
};

// Real ESPN postseason numbering: 1 Wild Card, 2 Divisional, 3 Conference, 4 Pro Bowl (AFC vs NFC), 5 Super Bowl
const WC_KICKOFF = "2027-01-16T21:30:00Z"; // Sat 4:30 PM ET
const wcSchedule = (state: "pre" | "first-live" | "final") => {
  const g = (id: string, date: string, home: string, away: string, h: number[], a: number[], live = false) =>
    state === "final"
      ? fin(id, date, home, away, h, a)
      : espnEvent({ id, date, home, away, state: live && state === "first-live" ? "in" : "pre", homeLines: live && state === "first-live" ? [7] : [], awayLines: live && state === "first-live" ? [3] : [], period: live ? 1 : 0 });
  return [
    g("wc1", WC_KICKOFF, "HOU", "LAC", [7, 10, 3, 7], [3, 7, 7, 3], true), // HOU 27-20
    g("wc2", "2027-01-17T01:00:00Z", "BAL", "PIT", [0, 7, 3, 7], [7, 7, 3, 7]), // PIT upset 24-17
    g("wc3", "2027-01-17T18:00:00Z", "BUF", "DEN", [10, 7, 7, 7], [0, 7, 3, 3]), // BUF 31-13
    g("wc4", "2027-01-17T21:30:00Z", "PHI", "GB", [7, 7, 3, 7], [3, 3, 7, 7]), // PHI 24-20
    g("wc5", "2027-01-18T01:15:00Z", "LAR", "WAS", [3, 7, 0, 7], [7, 7, 7, 0]), // WAS upset 21-17
    g("wc6", "2027-01-19T01:15:00Z", "TB", "MIN", [0, 7, 7, 3], [7, 3, 7, 7]), // MIN 24-17
  ];
};
// AFC WC winners HOU(4), PIT(6), BUF(2) -> KC vs PIT, BUF vs HOU. NFC: PHI(2), WAS(6), MIN(5) -> DET vs WAS, PHI vs MIN
const divFinals = [
  fin("dv1", "2027-01-23T21:30:00Z", "KC", "PIT", [7, 10, 7, 7], [3, 7, 0, 7]),
  fin("dv2", "2027-01-24T01:15:00Z", "BUF", "HOU", [7, 7, 7, 6], [3, 7, 7, 7]),
  fin("dv3", "2027-01-24T20:00:00Z", "DET", "WAS", [14, 7, 7, 3], [7, 7, 0, 7]),
  fin("dv4", "2027-01-24T23:30:00Z", "PHI", "MIN", [7, 3, 7, 10], [7, 7, 3, 3]),
];
const confFinals = [
  fin("cf1", "2027-01-31T20:00:00Z", "KC", "BUF", [7, 3, 7, 3], [3, 7, 7, 7]), // BUF 24-20
  fin("cf2", "2027-01-31T23:30:00Z", "DET", "PHI", [7, 7, 0, 3], [7, 3, 7, 7]), // PHI 24-17
];
const proBowl = [
  {
    ...espnEvent({ id: "pb", date: "2027-02-04T01:00:00Z", home: "NFC", away: "AFC", state: "post", homeLines: [20, 20, 13, 13], awayLines: [14, 14, 14, 10] }),
  },
];
// Super Bowl LXI: PHI designated home. BUF wins 27-24 in OT.
const SB_DATE = "2027-02-14T23:30:00Z";
const sbLive = (stage: "q1-end" | "q2-live" | "half" | "q3-live" | "final-ot") => {
  const buf = [7, 3, 7, 7, 3];
  const phi = [0, 10, 7, 7, 0];
  const map = {
    "q1-end": { period: 1, n: 1, detail: "End of 1st Quarter" },
    "q2-live": { period: 2, n: 2, detail: "4:12 - 2nd Quarter" },
    half: { period: 2, n: 2, detail: "Halftime" },
    "q3-live": { period: 3, n: 3, detail: "2:00 - 3rd Quarter" },
    "final-ot": { period: 5, n: 5, detail: "Final/OT" },
  }[stage];
  return espnEvent({
    id: "sb61",
    date: SB_DATE,
    home: "PHI",
    away: "BUF",
    state: stage === "final-ot" ? "post" : "in",
    homeLines: phi.slice(0, map.n),
    awayLines: buf.slice(0, map.n),
    period: map.period,
    detail: map.detail,
  });
};

interface EspnMock {
  standingsOk: boolean;
  weeks: Record<number, unknown[]>;
  current: unknown[];
}
let espn: EspnMock;

function installFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      const url = new URL(String(input));
      const json = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => body });
      if (url.pathname.endsWith("/standings")) {
        return espn.standingsOk ? json(standingsPayload()) : json({}, false);
      }
      if (url.pathname.endsWith("/scoreboard")) {
        const week = url.searchParams.get("week");
        if (url.searchParams.get("seasontype") === "3" && week) {
          return json({ events: espn.weeks[Number(week)] ?? [] });
        }
        return json({ events: espn.current });
      }
      return json({}, false);
    })
  );
}

// ---------------------------------------------------------------------------
// Minimal Firestore fake
// ---------------------------------------------------------------------------

// The fake stores arbitrary Firestore documents, which tests read back loosely.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DocData = Record<string, any>;
function fakeDb(collections: Record<string, Record<string, DocData>>) {
  const snap = (col: string, id: string) => {
    const data = collections[col]?.[id];
    const ref = {
      set: async (patch: DocData) => {
        collections[col][id] = { ...(collections[col][id] || {}), ...patch };
      },
      update: async (patch: DocData) => {
        collections[col][id] = { ...(collections[col][id] || {}), ...patch };
      },
    };
    return { id, exists: Boolean(data), data: () => data, ref };
  };
  const query = (col: string, field: string, value: unknown) => {
    const ids = Object.keys(collections[col] || {}).filter((id) => collections[col][id][field] === value);
    const docs = ids.map((id) => snap(col, id));
    const result = { docs, empty: docs.length === 0, forEach: (fn: (d: (typeof docs)[number]) => void) => docs.forEach(fn) };
    return { get: async () => result, limit: () => ({ get: async () => result }) };
  };
  return {
    collection: (col: string) => ({
      doc: (id: string) => ({ get: async () => snap(col, id), ...snap(col, id).ref }),
      where: (field: string, _op: string, value: unknown) => query(col, field, value),
    }),
  } as unknown as FirebaseFirestore.Firestore;
}

const PERFECT: BracketPicks = {
  afc_wc_1: "BUF", afc_wc_2: "PIT", afc_wc_3: "HOU",
  nfc_wc_1: "PHI", nfc_wc_2: "WAS", nfc_wc_3: "MIN",
  afc_div_1: "KC", afc_div_2: "BUF", nfc_div_1: "DET", nfc_div_2: "PHI",
  afc_champ: "BUF", nfc_champ: "PHI", super_bowl: "BUF",
};

function poolDb(poolExtra: DocData = {}) {
  return {
    bracket_pools: {
      P1: { joinCode: "P1", name: "Playoffs", creatorUserId: "alice", results: {}, isLocked: false, isSimulated: false, ...poolExtra },
    },
    bracket_memberships: {
      alice_P1: { userId: "alice", poolId: "P1", picks: PERFECT, tiebreaker: { homeScore: 27, awayScore: 24, totalScore: 51 }, updatedAt: "1" },
      bob_P1: { userId: "bob", poolId: "P1", picks: PERFECT, tiebreaker: null, updatedAt: "1" },
    },
    users: { alice: { name: "Alice" }, bob: { name: "Bob" } },
  } as Record<string, Record<string, DocData>>;
}

let clock = new Date("2027-01-10T12:00:00Z").getTime();
const at = (iso: string) => {
  // Time only moves forward (tests run in calendar order), > 5 minutes per step so the
  // module-level ESPN caches expire between steps
  clock = Math.max(new Date(iso).getTime(), clock + 10 * 60_000);
  vi.setSystemTime(clock);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  espn = { standingsOk: true, weeks: {}, current: [] };
  installFetch();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------------------------
// Bracket
// ---------------------------------------------------------------------------

describe("playoff bracket walkthrough", () => {
  // Simulation was removed; a pool the owner simulated while testing must come back clean
  const legacySimulatedPool = async () => {
    const { AFC_SEEDS, NFC_SEEDS } = await import("@/lib/playoff-bracket");
    const fakeFinal = { winner: "SF", homeTeam: "SF", awayTeam: "BUF", homeScore: 30, awayScore: 10, isCompleted: true };
    return poolDb({
      isSimulated: true,
      isLocked: true,
      simulatedAt: "2027-01-05T00:00:00Z",
      seeds: { afc: AFC_SEEDS, nfc: NFC_SEEDS, source: "fallback" },
      results: { super_bowl: fakeFinal, afc_champ: { ...fakeFinal, winner: "BUF", homeTeam: "BUF", awayTeam: "KC" } },
    });
  };

  it("before Week 18 is final: seeds are only a projection, so picks stay closed", async () => {
    at("2027-01-10T20:00:00Z");
    const tbd = (id: string, date: string) => espnEvent({ id, date, home: "TBD", away: "TBD" });
    espn.weeks = { 1: [tbd("t1", WC_KICKOFF), tbd("t2", WC_KICKOFF), tbd("t3", WC_KICKOFF), tbd("t4", WC_KICKOFF), tbd("t5", WC_KICKOFF), tbd("t6", WC_KICKOFF)] };
    const payload = await loadBracketPoolPayload(fakeDb(poolDb()), "P1", { uid: "alice" });
    expect(payload!.pool.isLocked).toBe(false);
    expect(payload!.pool.fieldSet).toBe(false);
    const state = await getBracketPoolLockState({ results: {}, isLocked: false });
    expect(state).toMatchObject({ locked: false, fieldSet: false });
  });

  it("stays closed while only some Wild Card games are decided", async () => {
    at("2027-01-11T02:00:00Z");
    espn.weeks = { 1: wcSchedule("pre").slice(0, 4) };
    const state = await getBracketPoolLockState({ results: {}, isLocked: false });
    expect(state).toMatchObject({ locked: false, fieldSet: false });
  });

  it("opens once all six Wild Card games are set", async () => {
    at("2027-01-11T12:00:00Z");
    espn.weeks = { 1: wcSchedule("pre") };
    const state = await getBracketPoolLockState({ results: {}, isLocked: false });
    expect(state).toMatchObject({ locked: false, fieldSet: true });
  });

  it("reopens a pool left in the old simulated state before kickoff and clears the fake results", async () => {
    at("2027-01-12T15:00:00Z");
    espn.weeks = { 1: wcSchedule("pre") };
    const cols = await legacySimulatedPool();
    cols.bracket_memberships.alice_P1.score = 9;
    const payload = await loadBracketPoolPayload(fakeDb(cols), "P1", { uid: "alice" });
    expect(payload!.pool.isLocked).toBe(false);
    expect(payload!.pool.results).toEqual({});
    expect(cols.bracket_pools.P1).toMatchObject({ isSimulated: false, isLocked: false, seeds: null, results: {} });
    expect(cols.bracket_memberships.alice_P1.score).toBe(0);
    expect(payload!.leaderboard.find((e) => e.userId === "bob")!.picksHidden).toBe(true);
  });

  it("before Wild Card kickoff: open, lock time from ESPN, other players' picks hidden", async () => {
    at("2027-01-16T20:00:00Z");
    espn.weeks = { 1: wcSchedule("pre") };
    const cols = poolDb();
    const payload = await loadBracketPoolPayload(fakeDb(cols), "P1", { uid: "alice" });
    expect(payload!.pool.isLocked).toBe(false);
    expect(payload!.pool.lockTime).toBe("2027-01-16T21:30:00.000Z");
    expect(payload!.pool.fieldSet).toBe(true);
    const bob = payload!.leaderboard.find((e) => e.userId === "bob")!;
    const alice = payload!.leaderboard.find((e) => e.userId === "alice")!;
    expect(bob.picksHidden).toBe(true);
    expect(bob.picks).toEqual({});
    expect(alice.picksHidden).toBe(false);
  });

  it("at kickoff: locks, reveals picks and freezes the live seeds", async () => {
    at("2027-01-16T21:31:00Z");
    espn.weeks = { 1: wcSchedule("first-live") };
    const cols = poolDb();
    const payload = await loadBracketPoolPayload(fakeDb(cols), "P1", { uid: "alice" });
    expect(payload!.pool.isLocked).toBe(true);
    expect(payload!.leaderboard.every((e) => !e.picksHidden)).toBe(true);
    expect(cols.bracket_pools.P1.isLocked).toBe(true);
    expect(cols.bracket_pools.P1.seeds.afc.map((t: PlayoffTeam) => t.abbr)).toEqual(LIVE_AFC);
  });

  it("does not freeze placeholder fallback seeds if ESPN standings fail at the moment of lock", async () => {
    at("2027-01-16T21:45:00Z");
    espn.standingsOk = false;
    espn.weeks = { 1: wcSchedule("first-live") };
    const cols = poolDb();
    await loadBracketPoolPayload(fakeDb(cols), "P1", { uid: "alice" });
    const frozen = cols.bracket_pools.P1.seeds;
    // Freezing the hard-coded fallback seeds would score every game against the wrong teams forever
    expect(frozen?.source).not.toBe("fallback");
  });

  it("drops leftover simulated results at kickoff and freezes the real seeds", async () => {
    at("2027-01-17T02:00:00Z");
    espn.weeks = { 1: wcSchedule("first-live") };
    const cols = await legacySimulatedPool();
    const payload = await loadBracketPoolPayload(fakeDb(cols), "P1", { uid: "alice" });
    expect(payload!.pool.isLocked).toBe(true);
    expect(Object.values(payload!.pool.results).filter((r) => r?.isCompleted)).toHaveLength(0);
    expect(cols.bracket_pools.P1.isSimulated).toBe(false);
    expect(cols.bracket_pools.P1.seeds.afc.map((t: PlayoffTeam) => t.abbr)).toEqual(LIVE_AFC);
  });

  it("scores every round through the Super Bowl (ESPN week 5) and settles the tiebreaker", async () => {
    at("2027-02-15T06:00:00Z");
    espn.weeks = {
      1: wcSchedule("final"),
      2: divFinals,
      3: confFinals,
      4: proBowl,
      5: [sbLive("final-ot")],
    };
    const snapshot = await fetchLivePlayoffResults(LIVE_SEEDS);
    const ids = Object.keys(snapshot.results).sort();
    expect(ids).toHaveLength(13);
    expect(snapshot.results.super_bowl).toMatchObject({ winner: "BUF", homeTeam: "BUF", homeScore: 27, awayScore: 24 });

    const cols = poolDb({ isLocked: true, seeds: LIVE_SEEDS, lockTime: WC_KICKOFF });
    const payload = await loadBracketPoolPayload(fakeDb(cols), "P1", { uid: "bob" });
    const [first, second] = payload!.leaderboard;
    expect(first.userId).toBe("alice");
    expect(first.score).toBe(13);
    expect(first.tiebreakerStats?.tier1TotalDiff).toBe(0);
    expect(second.userId).toBe("bob");
    expect(cols.bracket_memberships.alice_P1.score).toBe(13);
  });
});

// ---------------------------------------------------------------------------
// Squares
// ---------------------------------------------------------------------------

const board = () =>
  validateAndSanitizeBoard({ title: "SB LXI", topTeam: "Buffalo Bills", leftTeam: "Philadelphia Eagles", grid: {} });

describe("Super Bowl squares server sync", () => {
  it.each([
    ["q1-end", { q1: ["7", "0"] }],
    ["q2-live", { q1: ["7", "0"] }],
    ["half", { q1: ["7", "0"], q2: ["10", "10"] }],
    ["q3-live", { q1: ["7", "0"], q2: ["10", "10"] }],
    ["final-ot", { q1: ["7", "0"], q2: ["10", "10"], q3: ["17", "17"], final: ["27", "24"] }],
  ] as const)("stage %s fills only finished quarters", async (stage, expected) => {
    at("2027-02-15T00:00:00Z");
    espn.current = [sbLive(stage)];
    const live = await resolveSquaresLiveScore({ topTeamQuery: "Buffalo Bills", leftTeamQuery: "Philadelphia Eagles" });
    expect(live.gameFound).toBe(true);
    const { board: synced } = applyLiveQuartersToBoard(board(), live.matchedGame);
    const got = {
      q1: synced.q1Score.top ? [synced.q1Score.top, synced.q1Score.left] : undefined,
      q2: synced.q2Score.top ? [synced.q2Score.top, synced.q2Score.left] : undefined,
      q3: synced.q3Score.top ? [synced.q3Score.top, synced.q3Score.left] : undefined,
      final: synced.finalScore.top ? [synced.finalScore.top, synced.finalScore.left] : undefined,
    };
    expect(Object.fromEntries(Object.entries(got).filter(([, v]) => v))).toEqual(expected);
  });

  it("a board made before the teams were known follows the Super Bowl, AFC champion on top", async () => {
    at("2027-02-15T09:00:00Z");
    espn.current = [];
    espn.weeks = { 5: [sbLive("final-ot")] };
    const live = await resolveSquaresLiveScore({ topTeamQuery: SUPER_BOWL_TBD_TOP, leftTeamQuery: SUPER_BOWL_TBD_LEFT });
    expect(live.gameFound).toBe(true);
    // BUF (AFC) is the away team in ESPN's listing but still goes across the top
    expect(live.matchedGame?.quarters.final).toMatchObject({ top: 27, left: 24, completed: true });
  });

  it("a Super Bowl board never latches onto the Pro Bowl or another game before the Super Bowl is listed", async () => {
    at("2027-02-15T10:00:00Z");
    espn.current = [...proBowl, sbLive("q1-end")].slice(0, 1);
    espn.weeks = { 4: proBowl, 5: [] };
    const live = await resolveSquaresLiveScore({ topTeamQuery: SUPER_BOWL_TBD_TOP, leftTeamQuery: SUPER_BOWL_TBD_LEFT });
    expect(live.gameFound).toBe(false);
  });

  it("knows each team's conference from its name", () => {
    expect(teamConference("San Francisco 49ers")).toBe("NFC");
    expect(teamConference("Los Angeles Chargers")).toBe("AFC");
    expect(teamConference("New York Giants")).toBe("NFC");
    expect(teamConference("NYJ")).toBe("AFC");
    expect(teamConference(SUPER_BOWL_TBD_TOP)).toBeNull();
  });

  it("falls back to the Super Bowl week, not the Pro Bowl, when the current scoreboard is empty", async () => {
    at("2027-02-15T08:00:00Z");
    espn.current = [];
    espn.weeks = { 4: proBowl, 5: [sbLive("final-ot")] };
    const live = await resolveSquaresLiveScore({ topTeamQuery: "Buffalo Bills", leftTeamQuery: "Philadelphia Eagles" });
    expect(live.gameFound).toBe(true);
    expect(live.matchedGame?.quarters.final).toMatchObject({ top: 27, left: 24, completed: true });
  });
});
