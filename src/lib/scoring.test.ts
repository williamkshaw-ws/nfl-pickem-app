import { describe, expect, it } from "vitest";
import { calculateWeeklyResults, calculateSeasonStandings, applyAutoPicksToWeekPicks } from "@/lib/scoring";
import type { UserPicks } from "@/types/nfl";
import { game, picks, user, ms } from "@/test/fixtures";

/** Weekly tiebreaker entry; the app stores totalScore, which defaults to home + away. */
const tb = (homeScore: number, awayScore: number, totalScore = homeScore + awayScore) => ({
  homeScore,
  awayScore,
  totalScore,
});

// A finished week: BAL, PHI win; the last game (tiebreaker) ends NYG 24, DAL 20 (total 44).
const finishedWeek = () => [
  game({ id: "g1", home: "BAL", away: "KC", date: "2026-09-13T17:00:00.000Z", final: [24, 20] }),
  game({ id: "g2", home: "PHI", away: "WSH", date: "2026-09-13T20:25:00.000Z", final: [31, 17] }),
  game({ id: "g3", home: "NYG", away: "DAL", date: "2026-09-14T00:20:00.000Z", final: [24, 20] }),
];
const allRight = { g1: "BAL", g2: "PHI", g3: "NYG" };
const twoRight = { g1: "BAL", g2: "PHI", g3: "DAL" };

const byId = <T extends { userId: string }>(rows: T[]) =>
  Object.fromEntries(rows.map((r) => [r.userId, r]));

describe("weekly pick'em: correct picks and 3-step tiebreaker", () => {
  it("ranks by correct picks before looking at the tiebreaker", () => {
    const results = calculateWeeklyResults(
      finishedWeek(),
      [user("a", "Amy"), user("b", "Ben")],
      [
        picks("a", 1, twoRight, { tiebreaker: tb(24, 20) }), // perfect tiebreaker
        picks("b", 1, allRight, { tiebreaker: tb(50, 50) }),
      ],
      1
    );
    expect(results.map((r) => r.userId)).toEqual(["b", "a"]);
    expect(byId(results).b).toMatchObject({ correctPicks: 3, rank: 1, isWeeklyWinner: true });
    expect(byId(results).a).toMatchObject({ correctPicks: 2, rank: 2, isWeeklyWinner: false });
  });

  it("step 1: closest to the total combined points wins", () => {
    const results = calculateWeeklyResults(
      finishedWeek(),
      [user("a", "Amy"), user("b", "Ben")],
      [
        picks("a", 1, allRight, { tiebreaker: tb(30, 20) }), // total 50, off by 6
        picks("b", 1, allRight, { tiebreaker: tb(21, 20) }), // total 41, off by 3
      ],
      1
    );
    const [winner, second] = results;
    expect(winner.userId).toBe("b");
    expect(winner.tiebreaker?.tier1TotalDiff).toBe(3);
    expect(second.tiebreaker?.tier1TotalDiff).toBe(6);
    expect(winner.rank).toBe(1);
    expect(second.rank).toBe(2);
    expect(winner.tiebreakerExplanation).toMatch(/Tier 1/);
  });

  it("uses an explicit totalScore prediction for step 1 when one is given", () => {
    const results = calculateWeeklyResults(
      finishedWeek(),
      [user("a", "Amy"), user("b", "Ben")],
      [
        // home+away = 44 but the entered total of 60 is what counts
        picks("a", 1, allRight, { tiebreaker: tb(24, 20, 60) }),
        picks("b", 1, allRight, { tiebreaker: tb(30, 20) }),
      ],
      1
    );
    expect(byId(results).a.tiebreaker?.tier1TotalDiff).toBe(16);
    expect(results[0].userId).toBe("b");
  });

  it("step 2: tied on total, closest to the home score wins", () => {
    const results = calculateWeeklyResults(
      finishedWeek(),
      [user("a", "Amy"), user("b", "Ben")],
      [
        picks("a", 1, allRight, { tiebreaker: tb(20, 24) }), // total 44, home off 4
        picks("b", 1, allRight, { tiebreaker: tb(23, 21) }), // total 44, home off 1
      ],
      1
    );
    expect(results[0].userId).toBe("b");
    expect(results[0].tiebreaker).toMatchObject({ tier1TotalDiff: 0, tier2HomeDiff: 1 });
    expect(results[1].rank).toBe(2);
    expect(results[0].tiebreakerExplanation).toMatch(/Tier 2/);
  });

  it("step 3: tied on total and home, closest to the away score wins", () => {
    const results = calculateWeeklyResults(
      finishedWeek(),
      [user("a", "Amy"), user("b", "Ben")],
      [
        picks("a", 1, allRight, { tiebreaker: tb(24, 23, 44) }), // away off 3
        picks("b", 1, allRight, { tiebreaker: tb(24, 21, 44) }), // away off 1
      ],
      1
    );
    expect(results[0].userId).toBe("b");
    expect(results[0].tiebreaker).toMatchObject({ tier1TotalDiff: 0, tier2HomeDiff: 0, tier3AwayDiff: 1 });
    expect(results[1].rank).toBe(2);
    expect(results[0].tiebreakerExplanation).toMatch(/Tier 3/);
  });

  it("names co-winners when players are tied through all three steps", () => {
    const shared = tb(27, 17);
    const results = calculateWeeklyResults(
      finishedWeek(),
      [user("a", "Amy"), user("b", "Ben"), user("c", "Cal")],
      [
        picks("a", 1, allRight, { tiebreaker: shared }),
        picks("b", 1, allRight, { tiebreaker: { ...shared } }),
        picks("c", 1, twoRight, { tiebreaker: shared }),
      ],
      1
    );
    const r = byId(results);
    expect(r.a).toMatchObject({ rank: 1, isWeeklyWinner: true });
    expect(r.b).toMatchObject({ rank: 1, isWeeklyWinner: true });
    expect(r.c).toMatchObject({ rank: 3, isWeeklyWinner: false });
    expect(r.a.tiebreakerExplanation).toMatch(/Co-Winners/);
  });

  it("uses the game flagged as the tiebreaker game instead of the last kickoff", () => {
    const games = finishedWeek();
    // Flag the first game and give it a different score than the last game
    games[0].isTiebreakerGame = true;
    games[0].homeScore = 10;
    games[0].awayScore = 3;
    games[0].winnerTeamId = "BAL";
    const results = calculateWeeklyResults(
      games,
      [user("a", "Amy")],
      [picks("a", 1, allRight, { tiebreaker: tb(10, 3) })],
      1
    );
    expect(results[0].tiebreaker).toMatchObject({ actualHome: 10, actualAway: 3, actualTotal: 13, tier1TotalDiff: 0 });
  });

  it("does not crown a weekly winner until every game is final", () => {
    const games = finishedWeek();
    games[2] = game({ id: "g3", home: "NYG", away: "DAL", date: "2026-09-14T00:20:00.000Z", state: "in" });
    const results = calculateWeeklyResults(
      games,
      [user("a", "Amy"), user("b", "Ben")],
      [picks("a", 1, allRight), picks("b", 1, twoRight)],
      1
    );
    expect(results.every((r) => !r.isWeeklyWinner)).toBe(true);
    expect(results[0].totalGames).toBe(2);
    // No tiebreaker diffs while the tiebreaker game is still live
    expect(results[0].tiebreaker).toBeUndefined();
  });

  it("does not crown anyone when nobody made picks", () => {
    const results = calculateWeeklyResults(finishedWeek(), [user("a"), user("b")], [], 1);
    expect(results.every((r) => !r.isWeeklyWinner)).toBe(true);
  });

  it("counts either team as correct when a game ends in a tie", () => {
    const games = [game({ id: "t", home: "ARI", away: "SEA", date: "2026-09-13T20:05:00.000Z", final: [20, 20] })];
    const results = calculateWeeklyResults(
      games,
      [user("a"), user("b"), user("c")],
      [picks("a", 1, { t: "ARI" }), picks("b", 1, { t: "SEA" })],
      1
    );
    const r = byId(results);
    expect(r.a.correctPicks).toBe(1);
    expect(r.b.correctPicks).toBe(1);
    expect(r.c.correctPicks).toBe(0);
  });

  describe("players with no tiebreaker score entered", () => {
    it("rank below a tied player who entered one, whatever their names", () => {
      const results = calculateWeeklyResults(
        finishedWeek(),
        [user("amy", "Amy"), user("zed", "Zed")],
        [picks("amy", 1, allRight), picks("zed", 1, allRight, { tiebreaker: tb(30, 30) })],
        1
      );
      expect(results.map((r) => r.userId)).toEqual(["zed", "amy"]);
      expect(results.map((r) => r.rank)).toEqual([1, 2]);
      expect(byId(results).zed.isWeeklyWinner).toBe(true);
      expect(byId(results).amy.isWeeklyWinner).toBe(false);
      expect(byId(results).zed.tiebreakerExplanation).toMatch(/no tiebreaker score/);
    });

    it("cannot win the week even with the most correct picks", () => {
      const results = calculateWeeklyResults(
        finishedWeek(),
        [user("top", "Top"), user("b", "Ben"), user("c", "Cal")],
        [
          picks("top", 1, allRight), // 3 correct, no tiebreaker
          picks("b", 1, twoRight, { tiebreaker: tb(24, 20) }),
          picks("c", 1, { g1: "BAL" }, { tiebreaker: tb(24, 20) }),
        ],
        1
      );
      const r = byId(results);
      expect(r.top).toMatchObject({ rank: 1, correctPicks: 3, isWeeklyWinner: false });
      expect(r.b).toMatchObject({ rank: 2, isWeeklyWinner: true });
      expect(r.c.isWeeklyWinner).toBe(false);
      expect(r.b.tiebreakerExplanation).toMatch(/more correct picks had no tiebreaker/);
    });

    it("still lets the best player win when nobody entered a tiebreaker", () => {
      const results = calculateWeeklyResults(
        finishedWeek(),
        [user("a", "Amy"), user("b", "Ben")],
        [picks("a", 1, twoRight), picks("b", 1, allRight)],
        1
      );
      expect(byId(results).b.isWeeklyWinner).toBe(true);
      expect(byId(results).a.isWeeklyWinner).toBe(false);
    });

    it("are not crowned as co-winners alongside a tied player who entered one", () => {
      const results = calculateWeeklyResults(
        finishedWeek(),
        [user("a", "Amy"), user("b", "Ben"), user("c", "Cal")],
        [
          picks("a", 1, allRight),
          picks("b", 1, allRight),
          picks("c", 1, allRight, { tiebreaker: tb(10, 10) }),
        ],
        1
      );
      expect(results.filter((r) => r.isWeeklyWinner).map((r) => r.userId)).toEqual(["c"]);
      // The two without a tiebreaker share 2nd place
      expect(byId(results).a.rank).toBe(2);
      expect(byId(results).b.rank).toBe(2);
    });
  });
});

describe("season standings count weekly wins with the tiebreaker-entry rule", () => {
  it("credits the weekly win to the player who entered a tiebreaker", () => {
    const standings = calculateSeasonStandings(
      { 1: finishedWeek() },
      [user("amy", "Amy"), user("zed", "Zed")],
      [picks("amy", 1, allRight), picks("zed", 1, allRight, { tiebreaker: tb(30, 30) })]
    );
    const s = byId(standings);
    expect(s.zed.weeklyWins).toBe(1);
    expect(s.amy.weeklyWins).toBe(0);
  });
});

describe("auto-picks only fill games that are locked", () => {
  const games = [
    game({ id: "early", home: "BUF", away: "MIA", date: "2026-09-13T17:00:00.000Z", homeRecord: "1-1", awayRecord: "2-0" }),
    game({ id: "late", home: "LAR", away: "SF", date: "2026-09-13T20:25:00.000Z" }),
  ];

  it("fills missing picks for started games and leaves future games empty", () => {
    const out = applyAutoPicksToWeekPicks(games, [{ id: "a" }], [] as UserPicks[], 1, "home", "game", ms("2026-09-13T18:00:00.000Z"));
    expect(out).toHaveLength(1);
    expect(out[0].picks).toEqual({ early: "BUF" });
    expect(out[0].autoPickedGameIds).toEqual(["early"]);
  });

  it("never overwrites a pick the player made", () => {
    const existing = [picks("a", 1, { early: "MIA" })];
    const out = applyAutoPicksToWeekPicks(games, [{ id: "a" }], existing, 1, "home", "game", ms("2026-09-13T21:00:00.000Z"));
    expect(out[0].picks).toEqual({ early: "MIA", late: "LAR" });
    expect(out[0].autoPickedGameIds).toEqual(["late"]);
  });

  it("'record' policy takes the team with the better record (home on a tie)", () => {
    const out = applyAutoPicksToWeekPicks(games, [{ id: "a" }], [] as UserPicks[], 1, "record", "game", ms("2026-09-13T21:00:00.000Z"));
    expect(out[0].picks).toEqual({ early: "MIA", late: "LAR" });
  });
});

describe("auto-picked tiebreaker game gets a default 24-21 tiebreaker", () => {
  const games = [
    game({ id: "early", home: "BUF", away: "MIA", date: "2026-09-13T17:00:00.000Z" }),
    game({ id: "last", home: "LAR", away: "SF", date: "2026-09-13T20:25:00.000Z", homeRecord: "1-1", awayRecord: "2-0" }),
  ];
  const afterLast = ms("2026-09-13T21:00:00.000Z");

  it("gives 24 to the auto-picked winner of the last game (away team here)", () => {
    const out = applyAutoPicksToWeekPicks(games, [{ id: "a" }], [] as UserPicks[], 1, "record", "game", afterLast);
    expect(out[0].picks.last).toBe("SF");
    expect(out[0].tiebreaker).toEqual({ homeScore: 21, awayScore: 24, totalScore: 45 });
    expect(out[0].autoTiebreaker).toBe(true);
  });

  it("gives 24 to the home team when auto-pick took the home team", () => {
    const out = applyAutoPicksToWeekPicks(games, [{ id: "a" }], [] as UserPicks[], 1, "home", "game", afterLast);
    expect(out[0].tiebreaker).toEqual({ homeScore: 24, awayScore: 21, totalScore: 45 });
  });

  it("keeps a tiebreaker the player entered", () => {
    const existing = [{ ...picks("a", 1, { early: "MIA" }), tiebreaker: { homeScore: 30, awayScore: 10, totalScore: 40 } }];
    const out = applyAutoPicksToWeekPicks(games, [{ id: "a" }], existing, 1, "home", "game", afterLast);
    expect(out[0].tiebreaker).toEqual({ homeScore: 30, awayScore: 10, totalScore: 40 });
    expect(out[0].autoTiebreaker).toBeUndefined();
  });

  it("adds nothing when the player picked the last game themselves", () => {
    const existing = [picks("a", 1, { last: "LAR" })];
    const out = applyAutoPicksToWeekPicks(games, [{ id: "a" }], existing, 1, "home", "game", afterLast);
    expect(out[0].tiebreaker).toBeUndefined();
  });

  it("adds nothing before the last game locks", () => {
    const out = applyAutoPicksToWeekPicks(games, [{ id: "a" }], [] as UserPicks[], 1, "home", "game", ms("2026-09-13T18:00:00.000Z"));
    expect(out[0].tiebreaker).toBeUndefined();
  });

  it("lets an auto-picked entry win the week on the tiebreaker", () => {
    const final = [
      game({ id: "early", home: "BUF", away: "MIA", date: "2026-09-13T17:00:00.000Z", final: [20, 10] }),
      game({ id: "last", home: "LAR", away: "SF", date: "2026-09-13T20:25:00.000Z", final: [24, 21] }),
    ];
    const existing = [{ ...picks("b", 1, { early: "BUF", last: "LAR" }), tiebreaker: tb(40, 10) }];
    const results = calculateWeeklyResults(final, [user("a"), user("b")], existing, 1, "home", "game", afterLast);
    expect(results.find((r) => r.userId === "a")?.isWeeklyWinner).toBe(true);
    expect(results.find((r) => r.userId === "b")?.isWeeklyWinner).toBe(false);
  });
});

describe("changing a player's auto-pick preference leaves earlier games alone", () => {
  const week = (w: number, early: string, late: string) => [
    game({ id: `w${w}a`, week: w, home: "BUF", away: "MIA", date: early, final: [20, 10] }),
    game({ id: `w${w}b`, week: w, home: "LAR", away: "SF", date: late, final: [24, 21] }),
  ];
  const week1 = week(1, "2026-09-13T17:00:00.000Z", "2026-09-14T00:20:00.000Z");
  const week2 = week(2, "2026-09-20T17:00:00.000Z", "2026-09-21T00:20:00.000Z");
  const now = ms("2026-09-22T00:00:00.000Z");
  const apply = (games: typeof week1, u: Parameters<typeof applyAutoPicksToWeekPicks>[1][number], lock = "game") =>
    applyAutoPicksToWeekPicks(games, [u], [] as UserPicks[], games[0].week, "home", lock, now)[0]?.picks;

  const turnedOn = {
    id: "a",
    autoPickPolicy: "default" as const,
    autoPickHistory: [{ policy: "none" as const, until: "2026-09-16T00:00:00.000Z" }],
  };
  const turnedOff = {
    id: "a",
    autoPickPolicy: "none" as const,
    autoPickHistory: [{ policy: "default" as const, until: "2026-09-16T00:00:00.000Z" }],
  };

  it("turning it on fills later weeks and keeps a missed past week blank", () => {
    expect(apply(week1, turnedOn)).toBeUndefined();
    expect(apply(week2, turnedOn)).toEqual({ w2a: "BUF", w2b: "LAR" });
  });

  it("turning it off keeps past auto-picks and leaves later weeks blank", () => {
    expect(apply(week1, turnedOff)).toEqual({ w1a: "BUF", w1b: "LAR" });
    expect(apply(week2, turnedOff)).toBeUndefined();
  });

  it("keeps past picks from a personal rule after switching it off in a league with no rule", () => {
    const u = { ...turnedOff, autoPickHistory: [{ policy: "away" as const, until: "2026-09-16T00:00:00.000Z" }] };
    const out = applyAutoPicksToWeekPicks(week1, [u], [] as UserPicks[], 1, "none", "game", now);
    expect(out[0].picks).toEqual({ w1a: "MIA", w1b: "SF" });
  });

  it("a change between games only affects games that had not locked", () => {
    const midWeek = { ...turnedOn, autoPickHistory: [{ policy: "none" as const, until: "2026-09-13T20:00:00.000Z" }] };
    expect(apply(week1, midWeek)).toEqual({ w1b: "LAR" });
    expect(apply(week1, midWeek, "week")).toBeUndefined(); // whole week locked at the first kickoff
    expect(apply(week1, midWeek, "day")).toBeUndefined(); // both games are Sunday in US Eastern time
  });

  it("follows several changes in order", () => {
    const u = {
      id: "a",
      autoPickPolicy: "none" as const,
      autoPickHistory: [
        { policy: "none" as const, until: "2026-09-13T20:00:00.000Z" },
        { policy: "away" as const, until: "2026-09-20T20:00:00.000Z" },
      ],
    };
    expect(apply(week1, u)).toEqual({ w1b: "SF" });
    expect(apply(week2, u)).toEqual({ w2a: "MIA" });
  });

  it("season standings do not count a past week the player missed", () => {
    const standings = calculateSeasonStandings(
      { 1: week1, 2: week2 }, [{ ...user("a"), ...turnedOn }], [], "home", "game", now
    );
    expect(standings[0].totalCorrect).toBe(2);
  });
});

describe("changing the league's auto-pick rule leaves earlier games alone", () => {
  const week = (w: number, early: string, late: string) => [
    game({ id: `w${w}a`, week: w, home: "BUF", away: "MIA", date: early, final: [20, 10] }),
    game({ id: `w${w}b`, week: w, home: "LAR", away: "SF", date: late, final: [24, 21] }),
  ];
  const week1 = week(1, "2026-09-13T17:00:00.000Z", "2026-09-14T00:20:00.000Z");
  const week2 = week(2, "2026-09-20T17:00:00.000Z", "2026-09-21T00:20:00.000Z");
  const now = ms("2026-09-22T00:00:00.000Z");
  const between = "2026-09-16T00:00:00.000Z";
  type Rule = "none" | "home" | "away" | "record";
  const apply = (
    games: typeof week1,
    rule: Rule,
    allow: boolean,
    past: { policy: Rule; allowUserAutoPick: boolean; until: string },
    u: Parameters<typeof applyAutoPicksToWeekPicks>[1][number] = { id: "a" }
  ) => applyAutoPicksToWeekPicks(games, [u], [] as UserPicks[], games[0].week, rule, "game", now, allow, [past])[0]?.picks;

  it("switching the rule on, off or to another team keeps past weeks", () => {
    const wasOff = { policy: "none" as const, allowUserAutoPick: true, until: between };
    expect(apply(week1, "home", true, wasOff)).toBeUndefined();
    expect(apply(week2, "home", true, wasOff)).toEqual({ w2a: "BUF", w2b: "LAR" });
    const wasHome = { policy: "home" as const, allowUserAutoPick: true, until: between };
    expect(apply(week1, "none", true, wasHome)).toEqual({ w1a: "BUF", w1b: "LAR" });
    expect(apply(week2, "none", true, wasHome)).toBeUndefined();
    expect(apply(week1, "away", true, wasHome)).toEqual({ w1a: "BUF", w1b: "LAR" });
    expect(apply(week2, "away", true, wasHome)).toEqual({ w2a: "MIA", w2b: "SF" });
  });

  it("allowing or blocking player preferences keeps past weeks", () => {
    const u = { id: "a", autoPickPolicy: "away" as const };
    expect(apply(week1, "none", false, { policy: "none", allowUserAutoPick: true, until: between }, u)).toEqual({ w1a: "MIA", w1b: "SF" });
    expect(apply(week2, "none", false, { policy: "none", allowUserAutoPick: true, until: between }, u)).toBeUndefined();
    expect(apply(week1, "none", true, { policy: "none", allowUserAutoPick: false, until: between }, u)).toBeUndefined();
  });

  it("season totals and weekly wins use the rule from the time", () => {
    const standings = (allow: boolean, past: { policy: Rule; allowUserAutoPick: boolean; until: string }) =>
      calculateSeasonStandings(
        { 1: week1, 2: week2 }, [{ ...user("a"), autoPickPolicy: "home" }], [], "none", "game", now, allow, [past]
      )[0];
    const turnedOn = standings(true, { policy: "none", allowUserAutoPick: false, until: between });
    expect(turnedOn).toMatchObject({ totalCorrect: 2, weeklyWins: 1 });
    const turnedOff = standings(false, { policy: "none", allowUserAutoPick: true, until: between });
    expect(turnedOff).toMatchObject({ totalCorrect: 2, weeklyWins: 1 });
  });
});
