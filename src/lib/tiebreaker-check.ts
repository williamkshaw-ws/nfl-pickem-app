import type { Game } from "@/types/nfl";
import type { BracketPicks } from "@/lib/playoff-bracket";

interface Score {
  homeScore: number;
  awayScore: number;
}

/** True when the predicted score has the picked side winning outright (a tie contradicts any pick). */
function scoreFavors(side: "home" | "away", { homeScore, awayScore }: Score): boolean {
  return side === "home" ? homeScore > awayScore : awayScore > homeScore;
}

const mismatchMessage = (team: string) =>
  `You picked ${team} to win, so ${team} needs the higher tiebreaker score. Change the score or your pick.`;

/**
 * Weekly pick'em: explains why a tiebreaker score contradicts the winner picked in the tiebreaker
 * game, or returns null when they agree or either one is missing.
 */
export function pickemTiebreakerConflict(
  game: Pick<Game, "homeTeam" | "awayTeam"> | undefined,
  pickedTeamId: string | undefined,
  score: Score | null | undefined
): string | null {
  if (!game || !pickedTeamId || !score) return null;
  const pickedHome = pickedTeamId === game.homeTeam.id;
  if (!pickedHome && pickedTeamId !== game.awayTeam.id) return null;
  if (scoreFavors(pickedHome ? "home" : "away", score)) return null;
  const team = pickedHome ? game.homeTeam : game.awayTeam;
  return mismatchMessage(team.abbreviation || team.name);
}

/**
 * Bracket: the same check for the Super Bowl, where the AFC champion is always the home slot and
 * the NFC champion the away slot. A 0-0 score means no tiebreaker was entered.
 */
export function bracketTiebreakerConflict(picks: BracketPicks, score: Score | null | undefined): string | null {
  const champion = picks.super_bowl;
  if (!champion || !score || (score.homeScore === 0 && score.awayScore === 0)) return null;
  const pickedHome = champion === picks.afc_champ;
  if (!pickedHome && champion !== picks.nfc_champ) return null;
  return scoreFavors(pickedHome ? "home" : "away", score) ? null : mismatchMessage(champion);
}
