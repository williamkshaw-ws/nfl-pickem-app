import { describe, expect, it } from "vitest";
import { REMINDER_LEAD_MS, reminderWindow } from "@/lib/kickoff-reminders";

const at = (iso: string) => new Date(iso).getTime();
const MIN = 60 * 1000;

describe("kickoff reminder timing", () => {
  it("is two hours", () => {
    expect(REMINDER_LEAD_MS).toBe(120 * MIN);
  });

  // First game of the week on different days, in Eastern time (EST = UTC-5)
  const kickoffs = [
    ["Thursday night, 8:15 PM ET", "2026-12-25T01:15:00Z"],
    ["Christmas afternoon, 1:00 PM ET", "2026-12-25T18:00:00Z"],
    ["Week 18 Saturday, 4:30 PM ET", "2027-01-09T21:30:00Z"],
  ] as const;

  for (const [label, iso] of kickoffs) {
    describe(label, () => {
      const kickoff = at(iso);
      it("waits until two hours before", () => {
        expect(reminderWindow(kickoff, kickoff - 121 * MIN).status).toBe("too_early");
        expect(reminderWindow(kickoff, kickoff - 6 * 60 * MIN).status).toBe("too_early");
      });
      it("sends from two hours before until kickoff", () => {
        expect(reminderWindow(kickoff, kickoff - 120 * MIN).status).toBe("send");
        expect(reminderWindow(kickoff, kickoff - 113 * MIN).status).toBe("send");
        expect(reminderWindow(kickoff, kickoff - 1 * MIN).status).toBe("send");
      });
      it("stops once the game kicks off", () => {
        expect(reminderWindow(kickoff, kickoff).status).toBe("kicked_off");
      });
    });
  }

  it("skips weeks with no games", () => {
    expect(reminderWindow(null).status).toBe("no_games");
  });
});
