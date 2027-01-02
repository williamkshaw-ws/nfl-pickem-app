import {
  AutoPickPolicy,
  PastAutoPickPreference,
  PastLeagueAutoPickRule,
  UserAutoPickPreference,
  Game,
  ScoringUser,
  UserPicks,
  WeeklyPlayerResult,
  SeasonPlayerStanding,
  TiebreakerStats,
  TiebreakerPrediction,
  isPickCorrect,
} from "@/types/nfl";
import { isGameLockedClient, scheduledLockTime } from "@/lib/game-lock";

function parseTeamWinPct(record?: string): number {
  if (!record || typeof record !== "string") return -1;
  const parts = record.trim().split("-").map((n) => parseInt(n, 10));
  if (parts.length < 2 || parts.some((n) => Number.isNaN(n) || n < 0)) return -1;
  const wins = parts[0];
  const losses = parts[1];
  const ties = parts[2] || 0;
  const total = wins + losses + ties;
  return total > 0 ? (wins + ties * 0.5) / total : -1;
}

/** Default tiebreaker for an auto-picked tiebreaker game: auto-picked winner 24, other team 21. */
export const AUTO_TIEBREAKER_WINNER_SCORE = 24;
export const AUTO_TIEBREAKER_LOSER_SCORE = 21;

/**
 * Resolves the team ID to auto-pick for a missed Pick'em game.
 */
export function resolveAutoPickTeamId(
  game: Game,
  policy: AutoPickPolicy = "none"
): string | undefined {
  if (!policy || policy === "none") return undefined;
  if (policy === "home") return game.homeTeam.id;
  if (policy === "away") return game.awayTeam.id;
  if (policy === "record") {
    const homePct = parseTeamWinPct(game.homeTeam.record);
    const awayPct = parseTeamWinPct(game.awayTeam.record);
    if (awayPct > homePct) return game.awayTeam.id;
    return game.homeTeam.id;
  }
  return undefined;
}

/**
 * Resolves a user's effective auto-pick policy given the league's rule and user's preference.
 */
export function resolveEffectiveAutoPickPolicy(
  userPref?: UserAutoPickPreference,
  leaguePolicy: AutoPickPolicy = "none",
  allowUserAutoPick: boolean = true
): AutoPickPolicy {
  if (!allowUserAutoPick) return leaguePolicy || "none";
  if (userPref && userPref !== "default") return userPref;
  return leaguePolicy || "none";
}

type AutoPickUser = {
  id: string;
  autoPickPolicy?: UserAutoPickPreference;
  autoPickHistory?: PastAutoPickPreference[];
};

/**
 * The auto-pick preference a player had at `time` (ms). Games keep the preference that was in
 * force when they locked, so changing it never adds or removes auto-picks in earlier games.
 */
export function autoPickPreferenceAt(
  user: Omit<AutoPickUser, "id">,
  time: number
): UserAutoPickPreference | undefined {
  const past = user.autoPickHistory?.find((h) => time < new Date(h.until).getTime());
  return past ? past.policy : user.autoPickPolicy;
}

/** True if the league or any player has, or used to have, a rule that can auto-pick a game. */
function canAutoPick(
  users: AutoPickUser[],
  leaguePolicy: AutoPickPolicy,
  allowUserAutoPick: boolean,
  leagueHistory: PastLeagueAutoPickRule[]
): boolean {
  const picksTeams = (p?: UserAutoPickPreference) => Boolean(p) && p !== "default" && p !== "none";
  if (picksTeams(leaguePolicy) || leagueHistory.some((h) => picksTeams(h.policy))) return true;
  return (
    (allowUserAutoPick || leagueHistory.some((h) => h.allowUserAutoPick)) &&
    users.some((u) => picksTeams(u.autoPickPolicy) || u.autoPickHistory?.some((h) => picksTeams(h.policy)))
  );
}

/**
 * Returns a new picks array for `weekNumber` with auto-picks filled in for locked games
 * where a league member did not submit a pick.
 */
export function applyAutoPicksToWeekPicks<T extends Partial<UserPicks>>(
  games: Game[],
  users: AutoPickUser[],
  allPicks: T[],
  weekNumber: number,
  autoPickPolicy: AutoPickPolicy = "none",
  lockPolicy: string = "game",
  now: number = Date.now(),
  allowUserAutoPick: boolean = true,
  leagueAutoPickHistory: PastLeagueAutoPickRule[] = []
): T[] {
  if (!canAutoPick(users, autoPickPolicy, allowUserAutoPick, leagueAutoPickHistory)) {
    return allPicks;
  }
  if (games.length === 0) {
    return allPicks;
  }

  const lockedGames = games.filter((g) => isGameLockedClient(g, games, lockPolicy, now));
  if (lockedGames.length === 0) {
    return allPicks;
  }

  // The tiebreaker game (marked, or the last game by kickoff), same choice as calculateWeeklyResults.
  const tiebreakerGame =
    games.find((g) => g.isTiebreakerGame) ||
    [...games].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];
  const tiebreakerGameLocked = lockedGames.some((g) => g.id === tiebreakerGame?.id);

  const weekPicksByUser = new Map<string, T>();
  const otherPicks: T[] = [];
  for (const p of allPicks) {
    if (p.week === weekNumber && p.userId) {
      weekPicksByUser.set(p.userId, p);
    } else {
      otherPicks.push(p);
    }
  }

  const updatedWeekPicks: T[] = [];
  for (const u of users) {
    const existing = weekPicksByUser.get(u.id);

    const nextPicks: Record<string, string> = { ...(existing?.picks || {}) };
    const autoIds = new Set<string>(existing?.autoPickedGameIds || []);

    let changed = false;
    for (const g of lockedGames) {
      if (!nextPicks[g.id]) {
        // Both the player's preference and the league's rule are the ones in force at lock time
        const lockTime = scheduledLockTime(g, games, lockPolicy);
        const pastRule = leagueAutoPickHistory.find((h) => lockTime < new Date(h.until).getTime());
        const effectivePolicy = resolveEffectiveAutoPickPolicy(
          autoPickPreferenceAt(u, lockTime),
          pastRule ? pastRule.policy : autoPickPolicy,
          pastRule ? pastRule.allowUserAutoPick : allowUserAutoPick
        );
        const autoTeamId = resolveAutoPickTeamId(g, effectivePolicy);
        if (autoTeamId) {
          nextPicks[g.id] = autoTeamId;
          autoIds.add(g.id);
          changed = true;
        }
      }
    }

    // When auto-pick chose the tiebreaker game's winner and no tiebreaker was entered, give a default
    // 24-21 score (24 to the auto-picked winner) so the auto-picked entry can still win the week.
    let autoTiebreaker: TiebreakerPrediction | undefined;
    if (
      tiebreakerGame &&
      tiebreakerGameLocked &&
      !existing?.tiebreaker &&
      autoIds.has(tiebreakerGame.id) &&
      nextPicks[tiebreakerGame.id]
    ) {
      const homeWins = nextPicks[tiebreakerGame.id] === tiebreakerGame.homeTeam.id;
      const homeScore = homeWins ? AUTO_TIEBREAKER_WINNER_SCORE : AUTO_TIEBREAKER_LOSER_SCORE;
      const awayScore = homeWins ? AUTO_TIEBREAKER_LOSER_SCORE : AUTO_TIEBREAKER_WINNER_SCORE;
      autoTiebreaker = { homeScore, awayScore, totalScore: homeScore + awayScore };
      changed = true;
    }
    const tiebreakerFields = autoTiebreaker ? { tiebreaker: autoTiebreaker, autoTiebreaker: true } : {};

    if (existing) {
      if (changed) {
        updatedWeekPicks.push({
          ...existing,
          picks: nextPicks,
          autoPickedGameIds: Array.from(autoIds),
          ...tiebreakerFields,
        });
      } else {
        updatedWeekPicks.push(existing);
      }
    } else if (changed) {
      updatedWeekPicks.push({
        userId: u.id,
        week: weekNumber,
        picks: nextPicks,
        autoPickedGameIds: Array.from(autoIds),
        ...tiebreakerFields,
        submittedAt: "",
        updatedAt: "",
      } as unknown as T);
    }
  }

  return [...otherPicks, ...updatedWeekPicks];
}

/**
 * Calculates weekly results and determines the weekly winner(s) using the user's 3-tier tiebreaker rule:
 * 1. Most correct picks
 *    (a player with no tiebreaker score entered ranks below anyone tied with them who entered one,
 *    and cannot win the week at all if anyone in the league entered a tiebreaker)
 * 2. Tier 1: Closest to Total Combined Points (|pred_total - actual_total|)
 * 3. Tier 2: Closest to Home Team Score (|pred_home - actual_home|)
 * 4. Tier 3: Closest to Away Team Score (|pred_away - actual_away|)
 * 5. Co-winners if completely tied through Tier 3
 */
export function calculateWeeklyResults(
  games: Game[],
  users: ScoringUser[],
  allPicks: UserPicks[],
  weekNumber: number,
  autoPickPolicy: AutoPickPolicy = "none",
  lockPolicy: string = "game",
  now: number = Date.now(),
  allowUserAutoPick: boolean = true,
  leagueAutoPickHistory: PastLeagueAutoPickRule[] = []
): WeeklyPlayerResult[] {
  const effectiveAllPicks = applyAutoPicksToWeekPicks(
    games,
    users,
    allPicks,
    weekNumber,
    autoPickPolicy,
    lockPolicy,
    now,
    allowUserAutoPick,
    leagueAutoPickHistory
  );
  // Find the tiebreaker game (marked or last game by kickoff time)
  const tiebreakerGame =
    games.find((g) => g.isTiebreakerGame) ||
    [...games].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    )[0];

  const tiebreakerFinal =
    tiebreakerGame &&
    tiebreakerGame.status.completed &&
    typeof tiebreakerGame.homeScore === "number" &&
    typeof tiebreakerGame.awayScore === "number";

  const actualHome = tiebreakerFinal ? tiebreakerGame.homeScore : undefined;
  const actualAway = tiebreakerFinal ? tiebreakerGame.awayScore : undefined;
  const actualTotal =
    actualHome !== undefined && actualAway !== undefined
      ? actualHome + actualAway
      : undefined;

  // Games that have completed (either has a winner or tied)
  const completedGames = games.filter(
    (g) => g.status.completed && (g.winnerTeamId || (typeof g.homeScore === "number" && typeof g.awayScore === "number"))
  );
  const totalCompleted = completedGames.length;

  // Index picks for this week for O(1) lookup
  const weekPicksMap = new Map<string, UserPicks>();
  for (const p of effectiveAllPicks) {
    if (p.week === weekNumber) {
      weekPicksMap.set(p.userId, p);
    }
  }

  // Calculate stats for each user
  const playerStats = users.map((user) => {
    const userPickRecord = weekPicksMap.get(user.id);

    let correctCount = 0;
    if (userPickRecord && userPickRecord.picks) {
      completedGames.forEach((game) => {
        const pickedTeamId = userPickRecord.picks[game.id];
        if (isPickCorrect(game, pickedTeamId)) {
          correctCount++;
        }
      });
    }

    const winPct =
      totalCompleted > 0
        ? Math.round((correctCount / totalCompleted) * 1000) / 10
        : 0;

    let tiebreakerStats: TiebreakerStats | undefined = undefined;
    if (userPickRecord?.tiebreaker) {
      const tb = userPickRecord.tiebreaker;
      const predTotal = tb.totalScore ?? tb.homeScore + tb.awayScore;

      tiebreakerStats = {
        predictedHome: tb.homeScore,
        predictedAway: tb.awayScore,
        predictedTotal: predTotal,
        actualHome,
        actualAway,
        actualTotal,
      };

      if (
        actualTotal !== undefined &&
        actualHome !== undefined &&
        actualAway !== undefined
      ) {
        tiebreakerStats.tier1TotalDiff = Math.abs(predTotal - actualTotal);
        tiebreakerStats.tier2HomeDiff = Math.abs(tb.homeScore - actualHome);
        tiebreakerStats.tier3AwayDiff = Math.abs(tb.awayScore - actualAway);
      }
    }

    return {
      userId: user.id,
      userName: user.name,
      avatarColor: user.avatarColor,
      correctPicks: correctCount,
      totalGames: totalCompleted,
      winPercentage: winPct,
      tiebreaker: tiebreakerStats,
      rank: 1,
      isWeeklyWinner: false,
      tiebreakerExplanation: undefined as string | undefined,
    };
  });

  // Sort players:
  // 1. Correct picks descending
  // 2. If tiebreaker game finished and diffs are computed:
  //    - Tier 1: tier1TotalDiff ascending
  //    - Tier 2: tier2HomeDiff ascending
  //    - Tier 3: tier3AwayDiff ascending
  playerStats.sort((a, b) => {
    // 1. Correct picks
    if (b.correctPicks !== a.correctPicks) {
      return b.correctPicks - a.correctPicks;
    }

    // 2. A player who entered a tiebreaker always beats one who did not
    if (Boolean(a.tiebreaker) !== Boolean(b.tiebreaker)) {
      return a.tiebreaker ? -1 : 1;
    }

    // If tiebreaker is active and both have tiebreaker diffs
    const aT1 = a.tiebreaker?.tier1TotalDiff;
    const bT1 = b.tiebreaker?.tier1TotalDiff;

    if (aT1 !== undefined && bT1 !== undefined && aT1 !== bT1) {
      return aT1 - bT1; // smaller delta is better
    }

    const aT2 = a.tiebreaker?.tier2HomeDiff;
    const bT2 = b.tiebreaker?.tier2HomeDiff;

    if (aT2 !== undefined && bT2 !== undefined && aT2 !== bT2) {
      return aT2 - bT2; // smaller delta is better
    }

    const aT3 = a.tiebreaker?.tier3AwayDiff;
    const bT3 = b.tiebreaker?.tier3AwayDiff;

    if (aT3 !== undefined && bT3 !== undefined && aT3 !== bT3) {
      return aT3 - bT3; // smaller delta is better
    }

    return a.userName.localeCompare(b.userName);
  });

  // Assign ranks & detect tiebreaker explanations
  for (let i = 0; i < playerStats.length; i++) {
    if (i > 0) {
      const prev = playerStats[i - 1];
      const curr = playerStats[i];

      const sameCorrect = curr.correctPicks === prev.correctPicks;
      const sameT1 =
        curr.tiebreaker?.tier1TotalDiff !== undefined &&
        curr.tiebreaker?.tier1TotalDiff === prev.tiebreaker?.tier1TotalDiff;
      const sameT2 =
        curr.tiebreaker?.tier2HomeDiff !== undefined &&
        curr.tiebreaker?.tier2HomeDiff === prev.tiebreaker?.tier2HomeDiff;
      const sameT3 =
        curr.tiebreaker?.tier3AwayDiff !== undefined &&
        curr.tiebreaker?.tier3AwayDiff === prev.tiebreaker?.tier3AwayDiff;

      // Are they truly tied in every metric?
      const sameTiebreakerEntry = Boolean(curr.tiebreaker) === Boolean(prev.tiebreaker);
      const trulyTied =
        sameCorrect &&
        sameTiebreakerEntry &&
        ((!curr.tiebreaker && !prev.tiebreaker) ||
          (curr.tiebreaker?.tier1TotalDiff === undefined &&
            prev.tiebreaker?.tier1TotalDiff === undefined) ||
          (sameT1 && sameT2 && sameT3));

      if (trulyTied) {
        curr.rank = prev.rank;
      } else {
        curr.rank = i + 1;
      }
    } else {
      playerStats[0].rank = 1;
    }
  }

  // Determine weekly winners - ONLY crowned when all games for the week are completed
  // and at least one player actually participated with picks.
  // A player who did not enter a tiebreaker score cannot win the week (as long as anyone
  // entered one), so skipping the tiebreaker never pays off.
  const allCompleted = games.length > 0 && games.every((g) => g.status.completed);
  const hasActiveParticipants =
    playerStats.some((p) => p.correctPicks > 0) ||
    effectiveAllPicks.some((p) => p.week === weekNumber && Object.keys(p.picks || {}).length > 0);

  if (allCompleted && hasActiveParticipants) {
    const hasUserPicks = (userId: string) =>
      effectiveAllPicks.some(
        (pick) => pick.userId === userId && pick.week === weekNumber && Object.keys(pick.picks || {}).length > 0
      );
    const anyTiebreakerEntered = playerStats.some((p) => p.tiebreaker);
    const isEligible = (p: (typeof playerStats)[number]) =>
      (!anyTiebreakerEntered || Boolean(p.tiebreaker)) && (hasUserPicks(p.userId) || p.correctPicks > 0);

    const winner = playerStats.find(isEligible);
    if (winner) {
      const coWinners = playerStats.filter((p) => isEligible(p) && p.rank === winner.rank);
      coWinners.forEach((p) => {
        p.isWeeklyWinner = true;
      });

      // Explain why the winner edged out the best player who did not win
      const rival = playerStats.find((p) => !p.isWeeklyWinner);
      if (coWinners.length > 1) {
        coWinners.forEach((p) => {
          p.tiebreakerExplanation = "Official Co-Winners (Tied through all 3 tiers!)";
        });
      } else if (rival && !rival.tiebreaker && rival.correctPicks >= winner.correctPicks) {
        winner.tiebreakerExplanation =
          rival.correctPicks > winner.correctPicks
            ? "Won the week: players with more correct picks had no tiebreaker score entered"
            : "Tied on correct picks! Won because the other player had no tiebreaker score entered";
      } else if (rival && rival.correctPicks === winner.correctPicks) {
        if (
          winner.tiebreaker?.tier1TotalDiff !== undefined &&
          rival.tiebreaker?.tier1TotalDiff !== undefined &&
          winner.tiebreaker.tier1TotalDiff < rival.tiebreaker.tier1TotalDiff
        ) {
          winner.tiebreakerExplanation = `Won on Tier 1 (Total Points diff: ±${winner.tiebreaker.tier1TotalDiff} vs ±${rival.tiebreaker.tier1TotalDiff})`;
        } else if (
          winner.tiebreaker?.tier2HomeDiff !== undefined &&
          rival.tiebreaker?.tier2HomeDiff !== undefined &&
          winner.tiebreaker.tier2HomeDiff < rival.tiebreaker.tier2HomeDiff
        ) {
          winner.tiebreakerExplanation = `Tied on Total Points! Won on Tier 2 (Home Team score diff: ±${winner.tiebreaker.tier2HomeDiff} vs ±${rival.tiebreaker.tier2HomeDiff})`;
        } else if (
          winner.tiebreaker?.tier3AwayDiff !== undefined &&
          rival.tiebreaker?.tier3AwayDiff !== undefined &&
          winner.tiebreaker.tier3AwayDiff < rival.tiebreaker.tier3AwayDiff
        ) {
          winner.tiebreakerExplanation = `Tied on Total & Home score! Won on Tier 3 (Away Team score diff: ±${winner.tiebreaker.tier3AwayDiff} vs ±${rival.tiebreaker.tier3AwayDiff})`;
        }
      }
    }
  }

  return playerStats;
}

/**
 * Calculates overall season standings across all weeks
 */
export function calculateSeasonStandings(
  allWeeksGames: Record<number, Game[]>,
  users: ScoringUser[],
  allPicks: UserPicks[],
  autoPickPolicy: AutoPickPolicy = "none",
  lockPolicy: string = "game",
  now: number = Date.now(),
  allowUserAutoPick: boolean = true,
  leagueAutoPickHistory: PastLeagueAutoPickRule[] = []
): SeasonPlayerStanding[] {
  // Find all weeks that have games
  const weekNumbers = Object.keys(allWeeksGames)
    .map(Number)
    .sort((a, b) => a - b);

  // Apply auto-picks per week if enabled
  let effectiveAllPicks = allPicks;
  if (canAutoPick(users, autoPickPolicy, allowUserAutoPick, leagueAutoPickHistory)) {
    for (const weekNum of weekNumbers) {
      effectiveAllPicks = applyAutoPicksToWeekPicks(
        allWeeksGames[weekNum] || [],
        users,
        effectiveAllPicks,
        weekNum,
        autoPickPolicy,
        lockPolicy,
        now,
        allowUserAutoPick,
        leagueAutoPickHistory
      );
    }
  }

  // Compute weekly winners for every week that has completed games
  const weeklyWinnersMap = new Map<number, Set<string>>(); // week -> set of winner userIds

  weekNumbers.forEach((weekNum) => {
    const games = allWeeksGames[weekNum] || [];
    const hasCompletedGames = games.some((g) => g.status.completed);
    if (!hasCompletedGames) return;

    const weeklyResults = calculateWeeklyResults(
      games,
      users,
      effectiveAllPicks,
      weekNum,
      "none", // auto-picks are already filled in above
      lockPolicy,
      now,
      false
    );

    const winners = new Set<string>();
    weeklyResults.forEach((res) => {
      if (res.isWeeklyWinner) {
        winners.add(res.userId);
      }
    });

    weeklyWinnersMap.set(weekNum, winners);
  });

  // Pre-filter completed games by week once
  const completedGamesByWeek = new Map<number, Game[]>();
  weekNumbers.forEach((w) => {
    const games = allWeeksGames[w] || [];
    const completed = games.filter(
      (g) => g.status.completed && (g.winnerTeamId || (typeof g.homeScore === "number" && typeof g.awayScore === "number"))
    );
    if (completed.length > 0) {
      completedGamesByWeek.set(w, completed);
    }
  });

  // Pre-index all picks by `${week}_${userId}` for O(1) instant lookup
  const picksByWeekAndUser = new Map<string, UserPicks>();
  effectiveAllPicks.forEach((p) => {
    picksByWeekAndUser.set(`${p.week}_${p.userId}`, p);
  });

  const standings: SeasonPlayerStanding[] = users.map((user) => {
    let totalCorrect = 0;
    let totalGames = 0;
    let weeklyWins = 0;
    let weeksPlayed = 0;
    const recentWeeklyScores: SeasonPlayerStanding["recentWeeklyScores"] = [];

    weekNumbers.forEach((weekNum) => {
      const completedGames = completedGamesByWeek.get(weekNum);
      if (!completedGames || completedGames.length === 0) return;

      const userPickRecord = picksByWeekAndUser.get(`${weekNum}_${user.id}`);

      let weekCorrect = 0;
      if (userPickRecord && userPickRecord.picks) {
        weeksPlayed++;
        completedGames.forEach((g) => {
          if (isPickCorrect(g, userPickRecord.picks[g.id])) {
            weekCorrect++;
          }
        });
      }

      totalCorrect += weekCorrect;
      totalGames += completedGames.length;

      const isWinner =
        weeklyWinnersMap.get(weekNum)?.has(user.id) ?? false;
      if (isWinner) {
        weeklyWins++;
      }

      const allWeekGamesCount = (allWeeksGames[weekNum] || []).length;
      const isPerfectWeek =
        allWeekGamesCount > 0 &&
        completedGames.length === allWeekGamesCount &&
        weekCorrect === allWeekGamesCount;

      recentWeeklyScores.push({
        week: weekNum,
        correct: weekCorrect,
        total: completedGames.length,
        isWinner,
        isPerfectWeek,
      });
    });

    const winPct =
      totalGames > 0
        ? Math.round((totalCorrect / totalGames) * 1000) / 10
        : 0;

    return {
      userId: user.id,
      userName: user.name,
      avatarColor: user.avatarColor,
      rank: 1,
      totalCorrect,
      totalGames,
      winPercentage: winPct,
      weeklyWins,
      weeksPlayed,
      recentWeeklyScores,
    };
  });

  // Sort overall standings:
  // 1. Total correct picks descending
  // 2. Weekly wins descending
  // 3. Win percentage descending
  // 4. Alphabetical
  standings.sort((a, b) => {
    if (b.totalCorrect !== a.totalCorrect) {
      return b.totalCorrect - a.totalCorrect;
    }
    if (b.weeklyWins !== a.weeklyWins) {
      return b.weeklyWins - a.weeklyWins;
    }
    if (b.winPercentage !== a.winPercentage) {
      return b.winPercentage - a.winPercentage;
    }
    return a.userName.localeCompare(b.userName);
  });

  // Assign ranks
  for (let i = 0; i < standings.length; i++) {
    if (i > 0) {
      const prev = standings[i - 1];
      const curr = standings[i];
      if (
        curr.totalCorrect === prev.totalCorrect &&
        curr.weeklyWins === prev.weeklyWins &&
        curr.winPercentage === prev.winPercentage
      ) {
        curr.rank = prev.rank;
      } else {
        curr.rank = i + 1;
      }
    } else {
      standings[0].rank = 1;
    }
  }

  return standings;
}

export interface SurvivorPickInfo {
  teamId: string;
  abbreviation: string;
  logo?: string;
  result: "won" | "lost" | "pending";
}

export interface SurvivorUserStatus {
  userId: string;
  status: "Alive" | "Eliminated";
  eliminatedWeek?: number;
  picksByWeek: Record<number, SurvivorPickInfo>;
}

/**
 * The week a league's survivor pool starts. Uses settings.survivorStartWeek
 * when set; otherwise the first week with a game kicking off after the league
 * was created (so a league made mid-season doesn't eliminate everyone for
 * missing weeks that were already played). Falls back to week 1.
 */
export function resolveSurvivorStartWeek(
  settings: { survivorStartWeek?: unknown } | undefined | null,
  createdAt: unknown,
  gamesByWeek: Record<number, Game[]>
): number {
  const stored = Number(settings?.survivorStartWeek);
  if (Number.isInteger(stored) && stored >= 1 && stored <= 18) return stored;

  let createdMs = NaN;
  if (typeof createdAt === "number") createdMs = createdAt;
  else if (typeof createdAt === "string") createdMs = new Date(createdAt).getTime();
  else if (createdAt && typeof createdAt === "object") {
    const c = createdAt as { toMillis?: () => number; _seconds?: number; seconds?: number };
    if (typeof c.toMillis === "function") createdMs = c.toMillis();
    else if (typeof c._seconds === "number") createdMs = c._seconds * 1000;
    else if (typeof c.seconds === "number") createdMs = c.seconds * 1000;
  }
  if (!Number.isFinite(createdMs)) return 1;

  const weeks = Object.keys(gamesByWeek)
    .map((k) => parseInt(k, 10))
    .filter((w) => Number.isInteger(w) && w >= 1 && w <= 18)
    .sort((a, b) => a - b);
  for (const w of weeks) {
    const games = gamesByWeek[w] || [];
    if (games.some((g) => new Date(g.date).getTime() > createdMs)) return w;
  }
  return 1;
}

/**
 * Calculates Survivor / Eliminator pool status across all weeks.
 * - Players who did not make a pick in any completed/locked week are eliminated in that week.
 * - Players who lose a game are eliminated (unless saved by mutual wipeout).
 * - Players eliminated in week W cannot have survivor picks in any subsequent week (w > W).
 */
export function calculateSurvivorStatus(
  gamesByWeek: Record<number, Game[]>,
  users: { id: string; name?: string }[],
  rawAllPicks: UserPicks[],
  currentWeek: number,
  limitWeek: number,
  lockPolicy: string = "game",
  currentUserId?: string,
  now: number = Date.now(),
  startWeek: number = 1
): SurvivorUserStatus[] {
  // Survivor starts at the league's first week (a league created mid-season
  // starts at the week it was created), so earlier weeks never eliminate anyone.
  const firstWeek = Math.max(1, Math.floor(startWeek) || 1);
  const userPicksByWeek: Record<string, Record<number, SurvivorPickInfo>> = {};
  const userResultByWeek: Record<string, Record<number, "won" | "lost" | "pending">> = {};

  for (const u of users) {
    userPicksByWeek[u.id] = {};
    userResultByWeek[u.id] = {};

    for (let w = firstWeek; w <= limitWeek; w++) {
      const userPick = rawAllPicks.find((p) => p.userId === u.id && p.week === w);
      const elimPick = userPick?.eliminatorPick;
      const gamesForW = gamesByWeek[w] || [];

      if (elimPick) {
        const game = gamesForW.find(
          (g) => g.homeTeam.id === elimPick || g.awayTeam.id === elimPick
        );

        let won = false;
        let lost = false;
        if (game && game.status.completed) {
          const homeScore = game.homeScore || 0;
          const awayScore = game.awayScore || 0;
          const isTie = homeScore === awayScore || game.winnerTeamId === "TIE";
          if (isTie) {
            won = true;
          } else if (elimPick === game.homeTeam.id && homeScore > awayScore) {
            won = true;
          } else if (elimPick === game.awayTeam.id && awayScore > homeScore) {
            won = true;
          } else {
            lost = true;
          }
        }

        const pickedTeam = game
          ? game.homeTeam.id === elimPick
            ? game.homeTeam
            : game.awayTeam
          : undefined;

        let isPickLocked = false;
        if (game) {
          if (lockPolicy === "first_game") {
            const earliestTime = Math.min(...gamesForW.map((g) => new Date(g.date).getTime()));
            isPickLocked = now >= earliestTime;
          } else {
            isPickLocked = now >= new Date(game.date).getTime();
          }
        }

        const hideToCaller = currentUserId && u.id !== currentUserId && !isPickLocked;
        const res: "won" | "lost" | "pending" = won ? "won" : lost ? "lost" : "pending";
        userResultByWeek[u.id][w] = res;

        userPicksByWeek[u.id][w] = {
          teamId: hideToCaller ? "HIDDEN" : elimPick,
          abbreviation: hideToCaller ? "Hidden" : pickedTeam?.abbreviation || elimPick,
          logo: hideToCaller ? undefined : pickedTeam?.logo,
          result: res,
        };
      } else {
        const isWeekPast = w < currentWeek;
        const isWeekComplete = gamesForW.length > 0 && gamesForW.every((g) => g.status?.completed);
        let isWeekFullyLocked = false;
        if (gamesForW.length > 0) {
          if (lockPolicy === "first_game") {
            const earliest = Math.min(...gamesForW.map((g) => new Date(g.date).getTime()));
            isWeekFullyLocked = now >= earliest;
          } else {
            isWeekFullyLocked = gamesForW.every((g) => now >= new Date(g.date).getTime());
          }
        }

        if (isWeekPast || isWeekComplete || isWeekFullyLocked) {
          userResultByWeek[u.id][w] = "lost";
        } else {
          userResultByWeek[u.id][w] = "pending";
        }
      }
    }
  }

  let activeSurvivors = users.map((u) => u.id);
  const eliminatedWeekByUser: Record<string, number> = {};

  // 1. Check first-week participation:
  // Players must take part from the league's first survivor week. Once that
  // week is locked or completed (or the season has moved past it), anyone with
  // no picks in it is eliminated that week.
  const firstWeekGames = gamesByWeek[firstWeek] || [];
  const isFirstWeekLocked =
    currentWeek > firstWeek ||
    (firstWeekGames.length > 0 &&
      firstWeekGames.every(
        (g) => g.status?.completed || now >= new Date(g.date).getTime()
      ));

  if (isFirstWeekLocked && firstWeek <= limitWeek) {
    for (const u of users) {
      const hasFirstWeekPicks = rawAllPicks.some(
        (p) => p.userId === u.id && p.week === firstWeek && (p.picks || p.eliminatorPick)
      );
      if (!hasFirstWeekPicks) {
        eliminatedWeekByUser[u.id] = firstWeek;
      }
    }
    activeSurvivors = activeSurvivors.filter((uid) => !eliminatedWeekByUser[uid]);
  }

  // 2. Week by week survivor progression
  for (let w = firstWeek; w <= limitWeek; w++) {
    if (activeSurvivors.length <= 1) break;

    const weekHadSurvivorPicks = rawAllPicks.some((p) => p.week === w && !!p.eliminatorPick);
    if (!weekHadSurvivorPicks) {
      // If no survivor picks in this week (e.g. prior to survivor starting),
      // verify if any active survivor missed participating in this week
      const gamesForW = gamesByWeek[w] || [];
      const isWeekPastOrLocked =
        w < currentWeek ||
        (gamesForW.length > 0 &&
          gamesForW.every(
            (g) => g.status?.completed || now >= new Date(g.date).getTime()
          ));
      if (isWeekPastOrLocked) {
        for (const uid of [...activeSurvivors]) {
          const userHasPickThisWeek = rawAllPicks.some(
            (p) => p.userId === uid && p.week === w && (p.picks || p.eliminatorPick)
          );
          if (!userHasPickThisWeek) {
            eliminatedWeekByUser[uid] = w;
            activeSurvivors = activeSurvivors.filter((id) => id !== uid);
          }
        }
      }
      continue;
    }

    const winners: string[] = [];
    const inProgress: string[] = [];
    const pickLosers: string[] = [];
    const noPickLosers: string[] = [];

    for (const uid of activeSurvivors) {
      const userPick = rawAllPicks.find((p) => p.userId === uid && p.week === w);
      const res = userResultByWeek[uid][w];

      if (res === "won") {
        winners.push(uid);
      } else if (res === "pending") {
        inProgress.push(uid);
      } else {
        if (!userPick?.eliminatorPick) {
          // Missed making a survivor pick
          noPickLosers.push(uid);
        } else {
          // Picked a team that lost
          pickLosers.push(uid);
        }
      }
    }

    // Players who made NO PICK in a week with survivor picks are ALWAYS eliminated immediately!
    for (const uid of noPickLosers) {
      eliminatedWeekByUser[uid] = w;
    }
    activeSurvivors = activeSurvivors.filter((uid) => !noPickLosers.includes(uid));

    // For players who made a pick that lost:
    if (inProgress.length > 0) {
      if (winners.length > 0) {
        for (const uid of pickLosers) {
          eliminatedWeekByUser[uid] = w;
        }
        activeSurvivors = activeSurvivors.filter((uid) => !pickLosers.includes(uid));
      }
    } else {
      if (winners.length > 0) {
        for (const uid of pickLosers) {
          eliminatedWeekByUser[uid] = w;
        }
        activeSurvivors = winners;
      } else {
        // Mutual wipeout: everyone who picked and lost in this week is resurrected!
      }
    }
  }

  return users.map((u) => {
    const isAlive = activeSurvivors.includes(u.id);
    const eliminatedWeek = isAlive ? undefined : eliminatedWeekByUser[u.id];

    // Exclude picks made in weeks AFTER elimination so eliminated users don't display picks
    const cleanPicksByWeek: Record<number, SurvivorPickInfo> = {};
    const userPicks = userPicksByWeek[u.id] || {};
    for (const [wStr, pInfo] of Object.entries(userPicks)) {
      const w = parseInt(wStr, 10);
      if (eliminatedWeek && w > eliminatedWeek) {
        continue;
      }
      cleanPicksByWeek[w] = pInfo;
    }

    return {
      userId: u.id,
      status: isAlive ? "Alive" : "Eliminated",
      eliminatedWeek,
      picksByWeek: cleanPicksByWeek,
    };
  });
}
