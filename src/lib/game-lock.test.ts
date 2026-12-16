import { describe, expect, it } from "vitest";
import { isGameLockedClient, nflGameDay } from "@/lib/game-lock";
import { isGameLocked as isGameLockedServer } from "@/lib/server-auth";
import { game, ms } from "@/test/fixtures";

// Week 15, 2026 (Eastern Standard Time = UTC-5). Tests run with TZ=UTC, like Vercel.
// The "day" policy groups games by US Eastern date.
const tnf = game({ id: "tnf", home: "SEA", away: "LAR", date: "2026-12-18T01:15:00.000Z" }); // Thu 8:15 PM ET
const early = game({ id: "early", home: "BUF", away: "NE", date: "2026-12-20T18:00:00.000Z" }); // Sun 1:00 PM ET
const late = game({ id: "late", home: "DEN", away: "KC", date: "2026-12-20T21:25:00.000Z" }); // Sun 4:25 PM ET
const snf = game({ id: "snf", home: "PHI", away: "DAL", date: "2026-12-21T01:20:00.000Z" }); // Sun 8:20 PM ET
const mnf = game({ id: "mnf", home: "GB", away: "CHI", date: "2026-12-22T01:15:00.000Z" }); // Mon 8:15 PM ET
const week = [tnf, early, late, snf, mnf];

const SUN_1PM_ET = ms("2026-12-20T18:00:00.000Z");

// The client helper (UI) and the server helper (picks API) must agree, so run both.
const implementations = [
  ["client isGameLockedClient", isGameLockedClient],
  ["server isGameLocked", isGameLockedServer],
] as const;

describe.each(implementations)("%s", (_name, isLocked) => {
  describe("game policy", () => {
    it("locks a game at its own kickoff, not before", () => {
      expect(isLocked(early, week, "game", SUN_1PM_ET - 1)).toBe(false);
      expect(isLocked(early, week, "game", SUN_1PM_ET)).toBe(true);
      expect(isLocked(late, week, "game", SUN_1PM_ET)).toBe(false);
    });

    it("locks a game that ESPN reports in progress or final, even before its listed kickoff", () => {
      const delayedButLive = { ...late, status: { ...late.status, state: "in" as const } };
      const finished = { ...late, status: { ...late.status, completed: true } };
      expect(isLocked(delayedButLive, week, "game", SUN_1PM_ET)).toBe(true);
      expect(isLocked(finished, week, "game", SUN_1PM_ET)).toBe(true);
    });

    it("treats an unknown policy like the game policy", () => {
      expect(isLocked(late, week, "something-else", SUN_1PM_ET)).toBe(false);
    });
  });

  describe("week policy", () => {
    it("locks every game in the week at the first kickoff (Thursday night)", () => {
      const tnfKickoff = ms(tnf.date);
      expect(week.some((g) => isLocked(g, week, "week", tnfKickoff - 1))).toBe(false);
      expect(week.every((g) => isLocked(g, week, "week", tnfKickoff))).toBe(true);
    });
  });

  describe("day policy", () => {
    it("does not lock Sunday games when Thursday's game kicks off", () => {
      expect(isLocked(tnf, week, "day", ms(tnf.date))).toBe(true);
      expect(isLocked(early, week, "day", ms(tnf.date))).toBe(false);
    });

    it("locks the Sunday afternoon slate at the first Sunday kickoff", () => {
      expect(isLocked(late, week, "day", SUN_1PM_ET - 1)).toBe(false);
      expect(isLocked(late, week, "day", SUN_1PM_ET)).toBe(true);
      expect(isLocked(mnf, week, "day", SUN_1PM_ET)).toBe(false);
    });

    it("locks Sunday Night Football with the rest of Sunday's games", () => {
      // 8:20 PM ET Sunday is 01:20 UTC Monday; it must still count as a Sunday game.
      expect(isLocked(snf, week, "day", SUN_1PM_ET - 1)).toBe(false);
      expect(isLocked(snf, week, "day", SUN_1PM_ET)).toBe(true);
    });

    it("gives the same answer whatever time zone the code runs in", () => {
      const original = process.env.TZ;
      try {
        for (const tz of ["UTC", "America/New_York", "America/Los_Angeles", "Pacific/Honolulu", "Asia/Tokyo"]) {
          process.env.TZ = tz;
          expect(isLocked(snf, week, "day", SUN_1PM_ET), tz).toBe(true);
          expect(isLocked(mnf, week, "day", SUN_1PM_ET), tz).toBe(false);
          expect(isLocked(early, week, "day", ms(tnf.date)), tz).toBe(false);
        }
      } finally {
        process.env.TZ = original;
      }
    });
  });
});

describe("nflGameDay", () => {
  it("returns the US Eastern calendar date of a kickoff", () => {
    expect(nflGameDay(snf.date)).toBe("2026-12-20");
    expect(nflGameDay(tnf.date)).toBe("2026-12-17");
    // Daylight saving time (EDT, UTC-4): 11:59 PM ET Sep 13 is 03:59 UTC Sep 14
    expect(nflGameDay("2026-09-14T03:59:00.000Z")).toBe("2026-09-13");
    expect(nflGameDay("2026-09-14T04:00:00.000Z")).toBe("2026-09-14");
  });
});
