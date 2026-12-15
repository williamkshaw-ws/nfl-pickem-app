import type { Game } from "@/types/nfl";
import { isGameLockedClient } from "@/lib/game-lock";

export interface OverrideLogLike {
  week: number;
  previousPicks?: Record<string, string>;
  newPicks?: Record<string, string>;
  previousEliminatorPick?: string | null;
  newEliminatorPick?: string | null;
  previousTiebreaker?: { homeScore: number; awayScore: number } | null;
  newTiebreaker?: { homeScore: number; awayScore: number } | null;
}

/**
 * Produces human-readable diff lines for a commissioner override log entry.
 * When `maskUnlocked` is true, unlocked games are masked so non-commissioners cannot spy before kickoff.
 */
export function summarizeOverrideChanges(
  log: OverrideLogLike,
  weekGames: Game[],
  options: { maskUnlocked?: boolean; lockPolicy?: string; now?: number } = {}
): string[] {
  const { maskUnlocked = false, lockPolicy = "game", now = Date.now() } = options;
  const changes: string[] = [];

  const teamLabel = (teamId?: string | null, game?: Game): string => {
    if (!teamId) return "";
    if (game) {
      if (game.homeTeam.id === teamId) return game.homeTeam.abbreviation || game.homeTeam.name;
      if (game.awayTeam.id === teamId) return game.awayTeam.abbreviation || game.awayTeam.name;
    }
    for (const g of weekGames) {
      if (g.homeTeam.id === teamId) return g.homeTeam.abbreviation || g.homeTeam.name;
      if (g.awayTeam.id === teamId) return g.awayTeam.abbreviation || g.awayTeam.name;
    }
    return teamId;
  };

  const prevPicks = log.previousPicks || {};
  const nextPicks = log.newPicks || {};
  const allGameIds = new Set([...Object.keys(prevPicks), ...Object.keys(nextPicks)]);

  let hiddenChangedCount = 0;
  for (const gameId of allGameIds) {
    const prevTeam = prevPicks[gameId];
    const nextTeam = nextPicks[gameId];
    if (prevTeam === nextTeam) continue;

    const game = weekGames.find((g) => g.id === gameId);
    const locked = game ? isGameLockedClient(game, weekGames, lockPolicy, now) : false;

    if (maskUnlocked && !locked) {
      hiddenChangedCount++;
      continue;
    }

    const matchup = game
      ? `${game.awayTeam.abbreviation || game.awayTeam.name} @ ${game.homeTeam.abbreviation || game.homeTeam.name}`
      : `Game ${gameId}`;
    const nextAbbr = teamLabel(nextTeam, game);
    const prevAbbr = teamLabel(prevTeam, game);

    if (!prevTeam && nextTeam) {
      changes.push(`${matchup}: ${nextAbbr} (added)`);
    } else if (prevTeam && !nextTeam) {
      changes.push(`${matchup}: cleared (was ${prevAbbr})`);
    } else {
      changes.push(`${matchup}: ${nextAbbr} (was ${prevAbbr})`);
    }
  }

  if (hiddenChangedCount > 0) {
    changes.push(
      `${hiddenChangedCount} upcoming pick${hiddenChangedCount === 1 ? "" : "s"} updated (hidden until kickoff)`
    );
  }

  const prevElim = log.previousEliminatorPick || null;
  const nextElim = log.newEliminatorPick || null;
  if (prevElim !== nextElim) {
    const elimGame = weekGames.find(
      (g) =>
        g.homeTeam.id === (nextElim || prevElim) ||
        g.awayTeam.id === (nextElim || prevElim)
    );
    const elimLocked = elimGame ? isGameLockedClient(elimGame, weekGames, lockPolicy, now) : false;
    if (maskUnlocked && !elimLocked) {
      changes.push("Survivor pick updated (hidden until kickoff)");
    } else if (!prevElim && nextElim) {
      changes.push(`Survivor: ${teamLabel(nextElim)} (added)`);
    } else if (prevElim && !nextElim) {
      changes.push(`Survivor: cleared (was ${teamLabel(prevElim)})`);
    } else {
      changes.push(`Survivor: ${teamLabel(nextElim)} (was ${teamLabel(prevElim)})`);
    }
  }

  const prevTb = log.previousTiebreaker;
  const nextTb = log.newTiebreaker;
  if (prevTb && !nextTb) {
    const tbGame =
      weekGames.find((g) => g.isTiebreakerGame) ||
      [...weekGames].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];
    const tbLocked = tbGame ? isGameLockedClient(tbGame, weekGames, lockPolicy, now) : false;
    if (maskUnlocked && !tbLocked) {
      changes.push("Tiebreaker updated (hidden until kickoff)");
    } else {
      changes.push(`Tiebreaker: cleared (was ${prevTb.awayScore}-${prevTb.homeScore})`);
    }
  } else if (
    nextTb &&
    (!prevTb || prevTb.awayScore !== nextTb.awayScore || prevTb.homeScore !== nextTb.homeScore)
  ) {
    const tbGame =
      weekGames.find((g) => g.isTiebreakerGame) ||
      [...weekGames].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];
    const tbLocked = tbGame ? isGameLockedClient(tbGame, weekGames, lockPolicy, now) : false;
    if (maskUnlocked && !tbLocked) {
      changes.push("Tiebreaker updated (hidden until kickoff)");
    } else if (prevTb) {
      changes.push(`Tiebreaker: ${nextTb.awayScore}-${nextTb.homeScore} (was ${prevTb.awayScore}-${prevTb.homeScore})`);
    } else {
      changes.push(`Tiebreaker: ${nextTb.awayScore}-${nextTb.homeScore} (added)`);
    }
  }

  if (changes.length === 0 && !prevTb && !nextTb) {
    changes.push("Tiebreaker added");
  }

  return changes;
}
