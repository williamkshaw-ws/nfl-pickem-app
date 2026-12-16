import type { Game, Team, User, UserPicks } from "@/types/nfl";

export function team(id: string, record?: string): Team {
  return {
    id,
    name: id,
    abbreviation: id,
    displayName: id,
    shortDisplayName: id,
    logo: `https://example.test/${id}.png`,
    record,
  };
}

interface GameOptions {
  id: string;
  home: string;
  away: string;
  date: string;
  week?: number;
  /** Final score as [home, away]. Marks the game completed. */
  final?: [number, number];
  state?: "pre" | "in" | "post";
  isTiebreakerGame?: boolean;
  homeRecord?: string;
  awayRecord?: string;
}

export function game(opts: GameOptions): Game {
  const completed = Boolean(opts.final);
  const [homeScore, awayScore] = opts.final ?? [undefined, undefined];
  let winnerTeamId: string | undefined;
  if (opts.final) {
    if (homeScore === awayScore) winnerTeamId = "TIE";
    else winnerTeamId = homeScore! > awayScore! ? opts.home : opts.away;
  }
  const state = opts.state ?? (completed ? "post" : "pre");
  return {
    id: opts.id,
    week: opts.week ?? 1,
    season: 2026,
    seasonType: 2,
    date: opts.date,
    name: `${opts.away} at ${opts.home}`,
    shortName: `${opts.away} @ ${opts.home}`,
    homeTeam: team(opts.home, opts.homeRecord),
    awayTeam: team(opts.away, opts.awayRecord),
    homeScore,
    awayScore,
    winnerTeamId,
    status: {
      state,
      detail: completed ? "Final" : "",
      shortDetail: completed ? "Final" : "",
      completed,
    },
    isTiebreakerGame: opts.isTiebreakerGame,
  };
}

export function user(id: string, name = id): User {
  return { id, name, avatarColor: "#000", createdAt: "2026-09-01T00:00:00.000Z" };
}

export function picks(
  userId: string,
  week: number,
  selections: Record<string, string>,
  extra: Partial<UserPicks> = {}
): UserPicks {
  return {
    userId,
    week,
    picks: selections,
    submittedAt: "2026-09-01T00:00:00.000Z",
    updatedAt: "2026-09-01T00:00:00.000Z",
    ...extra,
  };
}

export const ms = (iso: string) => new Date(iso).getTime();
