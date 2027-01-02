import type { Game } from "@/types/nfl";

const easternDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * The calendar day a game is played on, in US Eastern time (e.g. "2026-12-20").
 * Used by the "day" lock policy so every device and the server agree on which
 * games share a day: Sunday Night Football is a Sunday game even though it
 * kicks off after midnight UTC.
 */
export function nflGameDay(date: string | number | Date): string {
  return easternDateFormatter.format(new Date(date));
}

/** Kickoff time (ms) of the earliest game on the same Eastern day as `gameDate`. */
export function firstKickoffOfGameDay(gameDate: string, weekGames: { date: string }[]): number {
  const day = nflGameDay(gameDate);
  return Math.min(
    new Date(gameDate).getTime(),
    ...weekGames.filter((g) => nflGameDay(g.date) === day).map((g) => new Date(g.date).getTime())
  );
}

/** When picks for a game lock on schedule under the league's lock policy (ms). */
export function scheduledLockTime(
  game: { date: string },
  weekGames: { date: string }[],
  lockPolicy: "week" | "day" | "game" | string = "game"
): number {
  const kickoff = new Date(game.date).getTime();
  if (lockPolicy === "week") {
    return Math.min(kickoff, ...weekGames.map((g) => new Date(g.date).getTime()));
  }
  if (lockPolicy === "day") return firstKickoffOfGameDay(game.date, weekGames);
  return kickoff;
}

/**
 * Determines whether picks for a given game are locked under the league's lock policy.
 */
export function isGameLockedClient(
  game: Game,
  weekGames: Game[],
  lockPolicy: "week" | "day" | "game" | string = "game",
  now: number = Date.now()
): boolean {
  if (
    game.status?.completed ||
    game.status?.state === "in" ||
    now >= new Date(game.date).getTime()
  ) {
    return true;
  }

  if (lockPolicy === "week") {
    const firstGameOfWeek = Math.min(...weekGames.map((g) => new Date(g.date).getTime()));
    return now >= firstGameOfWeek;
  }

  if (lockPolicy === "day") {
    return now >= firstKickoffOfGameDay(game.date, weekGames);
  }

  return false;
}
