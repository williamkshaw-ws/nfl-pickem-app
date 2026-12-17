import { describe, expect, it } from "vitest";
import {
  calculateBracketScore,
  calculateTotalBracketPoints,
  rankBracketParticipants,
  resolveBracketMatchups,
  sanitizeBracketLeaderboardForCaller,
  isPlayoffFieldSet,
  pruneBracketPicks,
  formatBracketTiebreaker,
  AFC_SEEDS,
  NFC_SEEDS,
  TEAM_BY_ABBR,
  type BracketGameId,
  type BracketParticipant,
  type BracketPicks,
  type GameResult,
  type SimulationResults,
} from "@/lib/playoff-bracket";
import { DEFAULT_BRACKET_LOCK_TIME, resolveBracketLockTime } from "@/lib/bracket-server";

// Default seeds. AFC: 1 BUF, 2 DEN, 3 PIT, 4 JAX, 5 KC, 6 CIN, 7 NE.
//                NFC: 1 SF, 2 MIN, 3 NYG, 4 CAR, 5 CHI, 6 DET, 7 GB.

const final = (home: string, away: string, homeScore: number, awayScore: number): GameResult => ({
  homeTeam: home,
  awayTeam: away,
  homeScore,
  awayScore,
  winner: homeScore > awayScore ? home : away,
  isCompleted: true,
});

const participant = (
  id: string,
  name: string,
  picks: BracketPicks,
  tiebreaker?: BracketParticipant["tiebreaker"]
): BracketParticipant => ({ id, userId: id, userName: name, picks, tiebreaker, score: 0, updatedAt: "" });

describe("bracket matchups and NFL reseeding", () => {
  it("sets Wild Card games as 2v7, 3v6, 4v5 with the higher seed at home", () => {
    const m = resolveBracketMatchups({});
    expect([m.afc_wc_1.homeTeam?.abbr, m.afc_wc_1.awayTeam?.abbr]).toEqual(["DEN", "NE"]);
    expect([m.afc_wc_2.homeTeam?.abbr, m.afc_wc_2.awayTeam?.abbr]).toEqual(["PIT", "CIN"]);
    expect([m.afc_wc_3.homeTeam?.abbr, m.afc_wc_3.awayTeam?.abbr]).toEqual(["JAX", "KC"]);
    expect([m.nfc_wc_1.homeTeam?.abbr, m.nfc_wc_1.awayTeam?.abbr]).toEqual(["MIN", "GB"]);
    expect(m.afc_div_1.homeTeam?.abbr).toBe("BUF");
    expect(m.afc_div_1.awayTeam).toBeNull(); // unknown until all three Wild Card picks are made
  });

  it("sends the #1 seed against the lowest remaining seed", () => {
    // Winners: #2 DEN, #6 CIN, #4 JAX -> BUF hosts CIN, DEN hosts JAX
    const m = resolveBracketMatchups({ afc_wc_1: "DEN", afc_wc_2: "CIN", afc_wc_3: "JAX" });
    expect([m.afc_div_1.homeTeam?.abbr, m.afc_div_1.awayTeam?.abbr]).toEqual(["BUF", "CIN"]);
    expect([m.afc_div_2.homeTeam?.abbr, m.afc_div_2.awayTeam?.abbr]).toEqual(["DEN", "JAX"]);
  });

  it("reseeds after upsets so the #7 seed visits the #1 seed", () => {
    // Winners: #7 NE, #3 PIT, #5 KC -> BUF hosts NE, PIT hosts KC
    const m = resolveBracketMatchups({ afc_wc_1: "NE", afc_wc_2: "PIT", afc_wc_3: "KC" });
    expect([m.afc_div_1.homeTeam?.abbr, m.afc_div_1.awayTeam?.abbr]).toEqual(["BUF", "NE"]);
    expect([m.afc_div_2.homeTeam?.abbr, m.afc_div_2.awayTeam?.abbr]).toEqual(["PIT", "KC"]);
  });

  it("gives the higher seed home field in the conference title game and fills the Super Bowl", () => {
    const m = resolveBracketMatchups({
      afc_wc_1: "NE", afc_wc_2: "PIT", afc_wc_3: "KC",
      afc_div_1: "NE", afc_div_2: "KC",
      afc_champ: "KC",
      nfc_wc_1: "MIN", nfc_wc_2: "NYG", nfc_wc_3: "CAR",
      nfc_div_1: "SF", nfc_div_2: "MIN",
      nfc_champ: "SF",
      super_bowl: "SF",
    });
    expect([m.afc_champ.homeTeam?.abbr, m.afc_champ.awayTeam?.abbr]).toEqual(["KC", "NE"]);
    expect([m.super_bowl.homeTeam?.abbr, m.super_bowl.awayTeam?.abbr]).toEqual(["KC", "SF"]);
    expect(m.super_bowl.selectedWinner).toBe("SF");
  });

  it("drops a pick for a team that is not in that matchup", () => {
    const m = resolveBracketMatchups({ afc_wc_1: "DEN", afc_wc_2: "CIN", afc_wc_3: "JAX", afc_div_2: "NE" });
    expect(m.afc_div_2.selectedWinner).toBeUndefined();
  });
});

describe("bracket scoring", () => {
  const points = { wild_card: 1, divisional: 2, conference: 4, super_bowl: 8 };

  it("totals the maximum bracket points across all 13 games", () => {
    expect(calculateTotalBracketPoints()).toBe(13);
    expect(calculateTotalBracketPoints(points)).toBe(6 * 1 + 4 * 2 + 2 * 4 + 8);
  });

  it("scores correct picks by round and drops eliminated teams from max possible", () => {
    const results: SimulationResults = {
      afc_wc_1: final("DEN", "NE", 24, 17), // DEN wins (picked)
      afc_wc_2: final("PIT", "CIN", 20, 27), // CIN upsets PIT (picked PIT)
    };
    const picks: BracketPicks = {
      afc_wc_1: "DEN",
      afc_wc_2: "PIT",
      afc_div_1: "BUF", // still alive: +2 possible
      afc_div_2: "PIT", // PIT is out: +0 possible
      super_bowl: "BUF", // still alive: +8 possible
    };
    const r = calculateBracketScore(picks, results, undefined, points);
    expect(r.score).toBe(1);
    expect(r.correctGameIds).toEqual(["afc_wc_1"]);
    expect(r.wrongGameIds).toEqual(["afc_wc_2"]);
    expect(r.pendingGameIds).toHaveLength(11);
    expect(r.maxPossible).toBe(1 + 2 + 8);
  });

  it("counts an unpicked completed game as wrong", () => {
    const r = calculateBracketScore({}, { afc_wc_1: final("DEN", "NE", 24, 17) });
    expect(r.score).toBe(0);
    expect(r.wrongGameIds).toEqual(["afc_wc_1"]);
  });

  it("only computes Super Bowl tiebreaker diffs once the Super Bowl is final", () => {
    const tb = { homeScore: 27, awayScore: 20 };
    const before = calculateBracketScore({}, {}, tb);
    expect(before.tiebreakerStats).toEqual({ predictedHome: 27, predictedAway: 20, predictedTotal: 47 });

    const after = calculateBracketScore({}, { super_bowl: final("KC", "SF", 31, 24) }, tb);
    expect(after.tiebreakerStats).toMatchObject({
      actualTotal: 55,
      tier1TotalDiff: 8,
      tier2HomeDiff: 4,
      tier3AwayDiff: 4,
    });
  });
});

describe("bracket leaderboard 3-step tiebreaker", () => {
  // Everyone picks the Super Bowl winner and nothing else, so all scores tie at 1.
  const results: SimulationResults = { super_bowl: final("KC", "SF", 24, 20) }; // total 44
  const sbPick = { super_bowl: "KC" } as BracketPicks;

  it("breaks ties on total, then home score, then away score", () => {
    const ranked = rankBracketParticipants(
      [
        participant("total", "Tia", sbPick, { homeScore: 30, awayScore: 20 }), // total off 6
        participant("home", "Hal", sbPick, { homeScore: 20, awayScore: 24 }), // total 0, home off 4
        participant("away", "Ava", sbPick, { homeScore: 24, awayScore: 23, totalScore: 44 }), // 0, 0, away off 3
        participant("best", "Bea", sbPick, { homeScore: 24, awayScore: 20 }), // perfect
      ],
      results
    );
    expect(ranked.map((p) => p.id)).toEqual(["best", "away", "home", "total"]);
    expect(ranked.map((p) => p.rank)).toEqual([1, 2, 3, 4]);
    expect(ranked[0].tiebreakerExplanation).toMatch(/Tier 3/);
  });

  it("higher score always beats a better tiebreaker", () => {
    const ranked = rankBracketParticipants(
      [
        participant("tb", "Tia", sbPick, { homeScore: 24, awayScore: 20 }),
        participant("pts", "Pat", { super_bowl: "KC", afc_wc_1: "DEN" }, { homeScore: 0, awayScore: 0 }),
      ],
      { ...results, afc_wc_1: final("DEN", "NE", 24, 17) }
    );
    expect(ranked[0].id).toBe("pts");
    expect(ranked[1].rank).toBe(2);
  });

  it("shares a rank when players are tied through every step", () => {
    const tb = { homeScore: 21, awayScore: 17 };
    const ranked = rankBracketParticipants(
      [participant("a", "Amy", sbPick, tb), participant("b", "Ben", sbPick, { ...tb })],
      results
    );
    expect(ranked.map((p) => p.rank)).toEqual([1, 1]);
  });

  it("shares a rank on equal scores before the Super Bowl is played", () => {
    const ranked = rankBracketParticipants(
      [
        participant("a", "Amy", sbPick, { homeScore: 21, awayScore: 17 }),
        participant("b", "Ben", sbPick, { homeScore: 40, awayScore: 3 }),
      ],
      {}
    );
    expect(ranked.map((p) => p.rank)).toEqual([1, 1]);
  });
});

describe("bracket participants with no Super Bowl tiebreaker", () => {
  const sbFinal: SimulationResults = { super_bowl: final("KC", "SF", 24, 20) };
  const sbPick = { super_bowl: "KC" } as BracketPicks;
  const tb = { homeScore: 30, awayScore: 30 };

  it("rank below a tied participant who entered one, whatever their names", () => {
    const ranked = rankBracketParticipants(
      [participant("amy", "Amy", sbPick), participant("zed", "Zed", sbPick, tb)],
      sbFinal
    );
    expect(ranked.map((p) => p.id)).toEqual(["zed", "amy"]);
    expect(ranked.map((p) => p.rank)).toEqual([1, 2]);
    expect(ranked[0].tiebreakerExplanation).toMatch(/other player had no tiebreaker/);
    expect(ranked[1].tiebreakerExplanation).toMatch(/not eligible to win/);
  });

  it("cannot win the pool even with the most points once the Super Bowl is final", () => {
    const ranked = rankBracketParticipants(
      [
        participant("top", "Top", { super_bowl: "KC", afc_wc_1: "DEN" }), // 2 pts, no tiebreaker
        participant("b", "Ben", sbPick, tb), // 1 pt
        participant("c", "Cal", {}, tb), // 0 pts
      ],
      { ...sbFinal, afc_wc_1: final("DEN", "NE", 24, 17) }
    );
    expect(ranked.map((p) => [p.id, p.rank])).toEqual([["b", 1], ["c", 2], ["top", 3]]);
    expect(ranked[0].tiebreakerExplanation).toMatch(/higher scorers had no Super Bowl tiebreaker/);
  });

  it("still rank by points while the tournament is in progress", () => {
    const ranked = rankBracketParticipants(
      [participant("top", "Top", { afc_wc_1: "DEN", afc_wc_2: "CIN" }), participant("b", "Ben", { afc_wc_1: "DEN" }, tb)],
      { afc_wc_1: final("DEN", "NE", 24, 17), afc_wc_2: final("PIT", "CIN", 20, 27) }
    );
    expect(ranked.map((p) => p.id)).toEqual(["top", "b"]);
    expect(ranked[0].tiebreakerExplanation).toMatch(/not eligible to win/);
  });

  it("still lets the top scorer win when nobody entered a tiebreaker", () => {
    const ranked = rankBracketParticipants(
      [participant("a", "Amy", {}), participant("b", "Ben", sbPick)],
      sbFinal
    );
    expect(ranked.map((p) => [p.id, p.rank])).toEqual([["b", 1], ["a", 2]]);
    expect(ranked[0].tiebreakerExplanation).toBeUndefined();
  });

  it("are not shared first place with a tied entrant before the Super Bowl", () => {
    const ranked = rankBracketParticipants([participant("a", "Amy", sbPick), participant("b", "Ben", sbPick, tb)], {});
    expect(ranked.map((p) => [p.id, p.rank])).toEqual([["b", 1], ["a", 2]]);
  });
});

describe("hiding bracket picks before lock", () => {
  const board = [
    participant("me", "Me", { super_bowl: "KC" }, { homeScore: 20, awayScore: 17 }),
    participant("rival", "Rival", { super_bowl: "SF", afc_wc_1: "DEN" }, { homeScore: 30, awayScore: 10 }),
  ];

  it("hides other players' picks and tiebreakers but keeps submission counts", () => {
    const out = sanitizeBracketLeaderboardForCaller(board, false, "me");
    expect(out[0]).toMatchObject({ picks: { super_bowl: "KC" }, picksHidden: false });
    expect(out[1]).toMatchObject({ picks: {}, tiebreaker: undefined, picksHidden: true, picksCount: 2, hasTiebreaker: true });
  });

  it("shows everything once the bracket is locked", () => {
    const out = sanitizeBracketLeaderboardForCaller(board, true, "me");
    expect(out[1].picks).toEqual({ super_bowl: "SF", afc_wc_1: "DEN" });
    expect(out[1].picksHidden).toBe(false);
  });
});

describe("bracket lock time (Wild Card kickoff)", () => {
  it("defaults to the first 2026-27 Wild Card kickoff, Sat Jan 16 2027 4:30 PM ET", () => {
    expect(DEFAULT_BRACKET_LOCK_TIME).toBe("2027-01-16T21:30:00.000Z");
    expect(resolveBracketLockTime()).toBe(DEFAULT_BRACKET_LOCK_TIME);
  });

  it("replaces the old wrong Jan 9 lock time stored on existing pools", () => {
    expect(resolveBracketLockTime("2027-01-09T21:30:00.000Z")).toBe(DEFAULT_BRACKET_LOCK_TIME);
  });

  it("replaces stored lock times that are invalid or before Wild Card week", () => {
    expect(resolveBracketLockTime("not a date")).toBe(DEFAULT_BRACKET_LOCK_TIME);
    expect(resolveBracketLockTime("2026-12-20T18:00:00.000Z")).toBe(DEFAULT_BRACKET_LOCK_TIME);
    expect(resolveBracketLockTime("2027-01-13T23:59:59.000Z")).toBe(DEFAULT_BRACKET_LOCK_TIME);
  });

  it("keeps a valid commissioner-set lock time in Wild Card week or later", () => {
    expect(resolveBracketLockTime("2027-01-17T18:00:00.000Z")).toBe("2027-01-17T18:00:00.000Z");
  });

  it("prefers the real first playoff kickoff from ESPN when it is plausible", () => {
    expect(resolveBracketLockTime("2027-01-17T18:00:00.000Z", "2027-01-16T21:30Z")).toBe("2027-01-16T21:30:00.000Z");
  });

  it("ignores an ESPN kickoff that is missing, invalid, or before Wild Card week", () => {
    expect(resolveBracketLockTime(undefined, null)).toBe(DEFAULT_BRACKET_LOCK_TIME);
    expect(resolveBracketLockTime(undefined, "garbage")).toBe(DEFAULT_BRACKET_LOCK_TIME);
    expect(resolveBracketLockTime(undefined, "2026-09-10T00:20:00.000Z")).toBe(DEFAULT_BRACKET_LOCK_TIME);
  });
});

describe("bracket field and stale picks", () => {
  const seeds = { afc: AFC_SEEDS, nfc: NFC_SEEDS, source: "live" as const };
  const wcPairs = (): Array<[string, string]> => {
    const m = resolveBracketMatchups({}, seeds);
    return (["afc_wc_1", "afc_wc_2", "afc_wc_3", "nfc_wc_1", "nfc_wc_2", "nfc_wc_3"] as BracketGameId[]).map(
      (id) => [m[id].homeTeam!.abbr, m[id].awayTeam!.abbr]
    );
  };

  it("is set only when ESPN lists all six Wild Card games and they match the seeds", () => {
    expect(isPlayoffFieldSet(seeds, wcPairs())).toBe(true);
    expect(isPlayoffFieldSet(seeds, wcPairs().slice(0, 5))).toBe(false);
    // Swapped home/away still counts as the same game
    expect(isPlayoffFieldSet(seeds, wcPairs().map(([h, a]) => [a, h]))).toBe(true);
    // Standings that disagree with the schedule are not final
    const pairs = wcPairs();
    pairs[0] = [pairs[0][0], "ZZZ"];
    expect(isPlayoffFieldSet(seeds, pairs)).toBe(false);
    // Placeholder seeds never count
    expect(isPlayoffFieldSet({ ...seeds, source: "fallback" }, wcPairs())).toBe(false);
  });

  it("drops picks for teams that are not in that game, and every later pick that depended on them", () => {
    const m = resolveBracketMatchups({}, seeds);
    const wcWinner = m.afc_wc_1.homeTeam!.abbr;
    const outsider = Object.keys(TEAM_BY_ABBR).find(
      (abbr) => ![...seeds.afc, ...seeds.nfc].some((t) => t.abbr === abbr)
    )!;
    const kept = pruneBracketPicks({ afc_wc_1: wcWinner }, seeds);
    expect(kept).toEqual({ afc_wc_1: wcWinner });
    const pruned = pruneBracketPicks({ afc_wc_1: outsider, afc_champ: outsider, super_bowl: outsider }, seeds);
    expect(pruned).toEqual({});
  });

  it("labels a tiebreaker in the order the bracket shows it: NFC champion, then AFC champion", () => {
    const tb = { homeScore: 20, awayScore: 24, totalScore: 44 };
    expect(formatBracketTiebreaker(tb, { afc_champ: "BUF", nfc_champ: "CHI" })).toBe("CHI 24 - BUF 20");
    expect(formatBracketTiebreaker(tb)).toBe("NFC 24 - AFC 20");
  });

  it("doesn't call anyone a winner before the Super Bowl is final", () => {
    const sbPick = { super_bowl: "KC" } as BracketPicks;
    const ranked = rankBracketParticipants(
      [participant("a", "Amy", sbPick), participant("b", "Ben", sbPick, { homeScore: 30, awayScore: 20 })],
      {}
    );
    expect(ranked.find((p) => p.id === "b")!.tiebreakerExplanation).toBeUndefined();
    expect(ranked.find((p) => p.id === "a")!.tiebreakerExplanation).toMatch(/not eligible to win/);
  });
});
