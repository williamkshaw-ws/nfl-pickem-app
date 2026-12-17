import { describe, expect, it } from "vitest";
import { calculateSurvivorStatus, resolveSurvivorStartWeek } from "@/lib/scoring";
import { game, picks, ms } from "@/test/fixtures";

// Week 1: BAL beats KC, PHI beats DAL, ARI and SEA tie.
const week1Final = () => [
  game({ id: "w1a", week: 1, home: "BAL", away: "KC", date: "2026-09-13T17:00:00.000Z", final: [24, 20] }),
  game({ id: "w1b", week: 1, home: "PHI", away: "DAL", date: "2026-09-13T20:25:00.000Z", final: [30, 10] }),
  game({ id: "w1c", week: 1, home: "ARI", away: "SEA", date: "2026-09-13T20:05:00.000Z", final: [17, 17] }),
];
// Week 2: GB beats CHI, MIN at DET not played yet.
const week2 = () => [
  game({ id: "w2a", week: 2, home: "GB", away: "CHI", date: "2026-09-20T17:00:00.000Z", final: [27, 13] }),
  game({ id: "w2b", week: 2, home: "DET", away: "MIN", date: "2026-09-21T00:20:00.000Z" }),
];

const survivor = (userId: string, week: number, team: string) =>
  picks(userId, week, {}, { eliminatorPick: team });

const users = (...ids: string[]) => ids.map((id) => ({ id }));
const statusOf = (rows: ReturnType<typeof calculateSurvivorStatus>) =>
  Object.fromEntries(rows.map((r) => [r.userId, r]));

const AFTER_WEEK_1 = ms("2026-09-15T12:00:00.000Z");
const AFTER_WEEK_2 = ms("2026-09-22T12:00:00.000Z");

describe("survivor elimination", () => {
  it("eliminates a player whose team lost and keeps winners alive", () => {
    const out = statusOf(
      calculateSurvivorStatus(
        { 1: week1Final() },
        users("a", "b", "c"),
        [survivor("a", 1, "BAL"), survivor("b", 1, "KC"), survivor("c", 1, "PHI")],
        2,
        1,
        "game",
        undefined,
        AFTER_WEEK_1
      )
    );
    expect(out.a.status).toBe("Alive");
    expect(out.c.status).toBe("Alive");
    expect(out.b).toMatchObject({ status: "Eliminated", eliminatedWeek: 1 });
    expect(out.b.picksByWeek[1].result).toBe("lost");
  });

  it("treats a tie as a survival", () => {
    const out = statusOf(
      calculateSurvivorStatus(
        { 1: week1Final() },
        users("a", "b", "c"),
        [survivor("a", 1, "ARI"), survivor("b", 1, "SEA"), survivor("c", 1, "KC")],
        2,
        1,
        "game",
        undefined,
        AFTER_WEEK_1
      )
    );
    expect(out.a.status).toBe("Alive");
    expect(out.b.status).toBe("Alive");
    expect(out.a.picksByWeek[1].result).toBe("won");
    expect(out.c.status).toBe("Eliminated");
  });

  it("eliminates a player who never made a week 1 pick once week 1 is over", () => {
    const out = statusOf(
      calculateSurvivorStatus(
        { 1: week1Final() },
        users("a", "b", "late"),
        [survivor("a", 1, "BAL"), survivor("b", 1, "PHI")],
        2,
        1,
        "game",
        undefined,
        AFTER_WEEK_1
      )
    );
    expect(out.late).toMatchObject({ status: "Eliminated", eliminatedWeek: 1 });
    expect(out.a.status).toBe("Alive");
  });

  it("eliminates a surviving player who skips a later week", () => {
    const out = statusOf(
      calculateSurvivorStatus(
        { 1: week1Final(), 2: week2() },
        users("a", "b", "c"),
        [
          survivor("a", 1, "BAL"),
          survivor("b", 1, "PHI"),
          survivor("c", 1, "ARI"),
          survivor("a", 2, "GB"),
          survivor("b", 2, "GB"),
          // c makes no week 2 pick
        ],
        3,
        2,
        "game",
        undefined,
        AFTER_WEEK_2
      )
    );
    expect(out.c).toMatchObject({ status: "Eliminated", eliminatedWeek: 2 });
    expect(out.a.status).toBe("Alive");
    expect(out.b.status).toBe("Alive");
  });

  it("revives everyone when all remaining players lose in the same week (mutual wipeout)", () => {
    const out = statusOf(
      calculateSurvivorStatus(
        { 1: week1Final() },
        users("a", "b"),
        [survivor("a", 1, "KC"), survivor("b", 1, "DAL")],
        2,
        1,
        "game",
        undefined,
        AFTER_WEEK_1
      )
    );
    expect(out.a.status).toBe("Alive");
    expect(out.b.status).toBe("Alive");
  });

  it("eliminates losers right away if someone has already won, even with games still pending", () => {
    const now = ms("2026-09-20T20:00:00.000Z"); // GB final, DET game not started
    const out = statusOf(
      calculateSurvivorStatus(
        { 1: week1Final(), 2: week2() },
        users("a", "b", "c"),
        [
          survivor("a", 1, "BAL"),
          survivor("b", 1, "BAL"),
          survivor("c", 1, "BAL"),
          survivor("a", 2, "GB"),
          survivor("b", 2, "CHI"),
          survivor("c", 2, "DET"),
        ],
        2,
        2,
        "game",
        undefined,
        now
      )
    );
    expect(out.a.status).toBe("Alive");
    expect(out.b).toMatchObject({ status: "Eliminated", eliminatedWeek: 2 });
    expect(out.c.status).toBe("Alive");
    expect(out.c.picksByWeek[2].result).toBe("pending");
  });

  it("keeps a loser alive while every other pick is still pending (possible wipeout)", () => {
    const now = ms("2026-09-20T20:00:00.000Z");
    const out = statusOf(
      calculateSurvivorStatus(
        { 1: week1Final(), 2: week2() },
        users("a", "b"),
        [survivor("a", 1, "BAL"), survivor("b", 1, "BAL"), survivor("a", 2, "CHI"), survivor("b", 2, "DET")],
        2,
        2,
        "game",
        undefined,
        now
      )
    );
    expect(out.a.status).toBe("Alive");
    expect(out.b.status).toBe("Alive");
  });

  it("drops picks made after the week a player was eliminated", () => {
    const out = statusOf(
      calculateSurvivorStatus(
        { 1: week1Final(), 2: week2() },
        users("a", "b", "c"),
        [
          survivor("a", 1, "BAL"),
          survivor("b", 1, "PHI"),
          survivor("c", 1, "KC"),
          survivor("a", 2, "GB"),
          survivor("b", 2, "GB"),
          survivor("c", 2, "GB"),
        ],
        3,
        2,
        "game",
        undefined,
        AFTER_WEEK_2
      )
    );
    expect(out.c).toMatchObject({ status: "Eliminated", eliminatedWeek: 1 });
    expect(Object.keys(out.c.picksByWeek)).toEqual(["1"]);
  });
});

describe("survivor pick visibility before lock", () => {
  const thursday = game({ id: "thu", week: 2, home: "GB", away: "CHI", date: "2026-09-18T00:15:00.000Z" });
  const sunday = game({ id: "sun", week: 2, home: "DET", away: "MIN", date: "2026-09-20T17:00:00.000Z" });
  const allPicks = [
    survivor("me", 1, "BAL"),
    survivor("rival", 1, "BAL"),
    survivor("me", 2, "GB"),
    survivor("rival", 2, "DET"),
  ];
  const run = (lockPolicy: string, now: number) =>
    statusOf(
      calculateSurvivorStatus(
        { 1: week1Final(), 2: [thursday, sunday] },
        users("me", "rival"),
        allPicks,
        2,
        2,
        lockPolicy,
        "me",
        now
      )
    );

  it("hides a rival's pick until that game kicks off (game lock policy)", () => {
    const beforeSunday = run("game", ms("2026-09-19T12:00:00.000Z"));
    expect(beforeSunday.rival.picksByWeek[2]).toMatchObject({ teamId: "HIDDEN", abbreviation: "Hidden" });
    expect(beforeSunday.me.picksByWeek[2].teamId).toBe("GB"); // own pick always visible

    const atKickoff = run("game", ms("2026-09-20T17:00:00.000Z"));
    expect(atKickoff.rival.picksByWeek[2].teamId).toBe("DET");
  });

  it("reveals every pick at the week's first kickoff under first_game policy", () => {
    const beforeThursday = run("first_game", ms("2026-09-18T00:00:00.000Z"));
    expect(beforeThursday.rival.picksByWeek[2].teamId).toBe("HIDDEN");

    const afterThursday = run("first_game", ms("2026-09-18T00:15:00.000Z"));
    expect(afterThursday.rival.picksByWeek[2].teamId).toBe("DET");
  });
});

describe("survivor leagues started mid-season", () => {
  // League created between weeks 1 and 2: nobody could pick week 1.
  it("doesn't eliminate anyone for a week before the league's start week", () => {
    const out = statusOf(
      calculateSurvivorStatus(
        { 1: week1Final(), 2: week2() },
        users("a", "b", "c"),
        [survivor("a", 2, "GB"), survivor("b", 2, "CHI"), survivor("c", 2, "MIN")],
        2,
        2,
        "game",
        undefined,
        ms("2026-09-20T22:00:00.000Z"),
        2
      )
    );
    expect(out.a.status).toBe("Alive");
    expect(out.c.status).toBe("Alive");
    expect(out.b).toMatchObject({ status: "Eliminated", eliminatedWeek: 2 });
    expect(out.a.picksByWeek[1]).toBeUndefined();
  });

  it("still eliminates a player who skips the start week once it's over", () => {
    const out = statusOf(
      calculateSurvivorStatus(
        { 1: week1Final(), 2: week2() },
        users("a", "b"),
        [survivor("a", 2, "GB")],
        3,
        2,
        "game",
        undefined,
        AFTER_WEEK_2,
        2
      )
    );
    expect(out.a.status).toBe("Alive");
    expect(out.b).toMatchObject({ status: "Eliminated", eliminatedWeek: 2 });
  });

  it("without a start week, the same league wipes out everyone in week 1 (old behavior)", () => {
    const out = statusOf(
      calculateSurvivorStatus(
        { 1: week1Final(), 2: week2() },
        users("a", "b"),
        [survivor("a", 2, "GB"), survivor("b", 2, "GB")],
        2,
        2,
        "game",
        undefined,
        ms("2026-09-20T22:00:00.000Z")
      )
    );
    expect(out.a).toMatchObject({ status: "Eliminated", eliminatedWeek: 1 });
  });
});

describe("resolveSurvivorStartWeek", () => {
  const games = () => ({ 1: week1Final(), 2: week2() });

  it("uses the stored start week when there is one", () => {
    expect(resolveSurvivorStartWeek({ survivorStartWeek: 2 }, "2026-08-01T00:00:00.000Z", games())).toBe(2);
  });

  it("starts a preseason league at week 1", () => {
    expect(resolveSurvivorStartWeek({}, "2026-08-01T00:00:00.000Z", games())).toBe(1);
  });

  it("starts a league created after week 1 at the next week with games left", () => {
    expect(resolveSurvivorStartWeek({}, "2026-09-15T12:00:00.000Z", games())).toBe(2);
    expect(resolveSurvivorStartWeek(undefined, { _seconds: AFTER_WEEK_1 / 1000 }, games())).toBe(2);
  });

  it("falls back to week 1 when the creation date is unknown or the stored week is invalid", () => {
    expect(resolveSurvivorStartWeek({ survivorStartWeek: 0 }, undefined, games())).toBe(1);
    expect(resolveSurvivorStartWeek({ survivorStartWeek: "x" }, "not a date", games())).toBe(1);
  });
});
