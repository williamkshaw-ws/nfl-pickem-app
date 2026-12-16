import { describe, expect, it } from "vitest";
import { computeClinchingAnalysis } from "@/lib/clinching-scenarios";
import { game, picks, user } from "@/test/fixtures";

describe("clinching scenarios (last game of the week still to play)", () => {
  const games = [
    game({ id: "g1", home: "BAL", away: "KC", date: "2026-09-13T17:00:00.000Z", final: [24, 20] }),
    game({ id: "mnf", home: "NYG", away: "DAL", date: "2026-09-15T00:15:00.000Z" }),
  ];
  const tb = { homeScore: 24, awayScore: 20, totalScore: 44 };

  it("never projects a player with no tiebreaker score as the winner", () => {
    const analysis = computeClinchingAnalysis(
      games,
      [user("top", "Top"), user("b", "Ben")],
      [
        picks("top", 1, { g1: "BAL", mnf: "NYG" }), // leads, but no tiebreaker
        picks("b", 1, { g1: "KC", mnf: "NYG" }, { tiebreaker: tb }),
      ],
      1,
      true
    );
    expect(analysis.isEligible).toBe(true);
    expect(analysis.contenders.map((c) => c.user.id)).toEqual(["b"]);
    expect(analysis.simulate(20, 27)?.winner.id).toBe("b");
  });

  it("still projects a winner when nobody entered a tiebreaker", () => {
    const analysis = computeClinchingAnalysis(
      games,
      [user("top", "Top"), user("b", "Ben")],
      [picks("top", 1, { g1: "BAL", mnf: "NYG" }), picks("b", 1, { g1: "KC", mnf: "NYG" })],
      1,
      true
    );
    expect(analysis.simulate(20, 27)?.winner.id).toBe("top");
  });
});
