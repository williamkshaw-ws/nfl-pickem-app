import { describe, expect, it } from "vitest";
import { bracketTiebreakerConflict } from "@/lib/tiebreaker-check";

describe("bracket tiebreaker vs champion pick", () => {
  const afc = { afc_champ: "KC", nfc_champ: "PHI", super_bowl: "KC" };
  const nfc = { ...afc, super_bowl: "PHI" };

  it("treats the AFC champion as home and the NFC champion as away", () => {
    expect(bracketTiebreakerConflict(afc, { homeScore: 27, awayScore: 20 })).toBeNull();
    expect(bracketTiebreakerConflict(nfc, { homeScore: 20, awayScore: 27 })).toBeNull();
    expect(bracketTiebreakerConflict(afc, { homeScore: 20, awayScore: 27 })).toContain("KC");
    expect(bracketTiebreakerConflict(nfc, { homeScore: 27, awayScore: 20 })).toContain("PHI");
    expect(bracketTiebreakerConflict(nfc, { homeScore: 20, awayScore: 20 })).toContain("PHI");
  });

  it("has nothing to check without a champion or a score", () => {
    expect(bracketTiebreakerConflict({}, { homeScore: 20, awayScore: 27 })).toBeNull();
    expect(bracketTiebreakerConflict(afc, { homeScore: 0, awayScore: 0 })).toBeNull();
  });
});
