import { describe, expect, it } from "vitest";
import { getPostseasonBanner, getSeasonalContext, PICKEM_LAUNCHED } from "@/lib/landing-season";

// Tests run with TZ=UTC. Noon UTC keeps the calendar day the same in ET.
const at = (iso: string) => new Date(iso);

describe("getSeasonalContext", () => {
  it("leads with Bracket then Squares in December while Pick'em is not launched", () => {
    expect(PICKEM_LAUNCHED).toBe(false);
    const ctx = getSeasonalContext(at("2026-12-17T17:00:00Z"));
    expect(ctx.defaultTab).toBe("bracket");
    expect(ctx.badgeHighlight).toBe("bracket");
    expect(ctx.modeOrder).toEqual(["bracket", "squares", "pickem"]);
  });

  it("leads with Bracket during Wild Card and Divisional weeks", () => {
    const ctx = getSeasonalContext(at("2027-01-10T17:00:00Z"));
    expect(ctx.phase).toBe("playoffs");
    expect(ctx.modeOrder[0]).toBe("bracket");
  });

  it("leads with Squares in the run-up to the Super Bowl", () => {
    const ctx = getSeasonalContext(at("2027-02-01T17:00:00Z"));
    expect(ctx.phase).toBe("superbowl");
    expect(ctx.defaultTab).toBe("squares");
    expect(ctx.modeOrder).toEqual(["squares", "bracket", "pickem"]);
  });

  it("lists every game exactly once in each phase", () => {
    for (const iso of ["2026-12-17T17:00:00Z", "2027-01-10T17:00:00Z", "2027-02-01T17:00:00Z", "2027-06-01T17:00:00Z"]) {
      expect([...getSeasonalContext(at(iso)).modeOrder].sort()).toEqual(["bracket", "pickem", "squares"]);
    }
  });
});

describe("getPostseasonBanner", () => {
  it("points at Wild Card weekend before the bracket locks", () => {
    expect(getPostseasonBanner(at("2026-12-17T17:00:00Z"))?.text).toContain("Wild Card weekend starts Jan 16");
    expect(getPostseasonBanner(at("2027-01-16T21:29:00Z"))?.short).toContain("Wild Card");
  });

  it("switches to Super Bowl Squares once Wild Card kicks off", () => {
    expect(getPostseasonBanner(at("2027-01-16T21:30:00Z"))?.text).toContain("Super Bowl LXI Squares");
    expect(getPostseasonBanner(at("2027-02-14T23:00:00Z"))?.text).toContain("Squares");
  });

  it("is hidden after the Super Bowl and before December", () => {
    expect(getPostseasonBanner(at("2027-02-17T12:00:00Z"))).toBeNull();
    expect(getPostseasonBanner(at("2026-11-20T12:00:00Z"))).toBeNull();
  });

  it("keeps the phone wording short enough for one line", () => {
    for (const iso of ["2026-12-17T17:00:00Z", "2027-01-20T17:00:00Z"]) {
      expect(getPostseasonBanner(at(iso))!.short.length).toBeLessThanOrEqual(45);
    }
  });
});
