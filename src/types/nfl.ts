export interface Team {
  id: string;
  name: string;
  abbreviation: string;
  displayName: string;
  shortDisplayName: string;
  logo: string;
  color?: string;
  alternateColor?: string;
  record?: string;
}

export type GameStatusState = "pre" | "in" | "post";

export interface GameStatus {
  state: GameStatusState; // "pre" = scheduled, "in" = in progress, "post" = finished
  detail: string;         // e.g. "Final", "Q3 4:15", "Sun, 1:00 PM"
  shortDetail: string;
  completed: boolean;
  clock?: string;
  period?: number;
}

export interface Game {
  id: string;
  week: number;
  season: number;
  seasonType: number;     // 2 = regular season
  date: string;           // ISO timestamp
  name: string;           // "Kansas City Chiefs at Baltimore Ravens"
  shortName: string;      // "KC @ BAL"
  homeTeam: Team;
  awayTeam: Team;
  homeScore?: number;
  awayScore?: number;
  winnerTeamId?: string;  // ID of the winning team if game finished
  status: GameStatus;
  broadcast?: string;
  isTiebreakerGame?: boolean;
}

export function isGameTie(game: Game): boolean {
  return Boolean(
    game.status?.completed &&
      ((typeof game.homeScore === "number" &&
        typeof game.awayScore === "number" &&
        game.homeScore === game.awayScore) ||
        game.winnerTeamId === "TIE")
  );
}

export function isPickCorrect(game: Game, pickedTeamId?: string): boolean {
  if (!game.status?.completed || !pickedTeamId || pickedTeamId === "HIDDEN") return false;
  if (isGameTie(game)) {
    return pickedTeamId === game.homeTeam.id || pickedTeamId === game.awayTeam.id;
  }
  return pickedTeamId === game.winnerTeamId;
}

export function isSurvivorPickWon(game: Game, pickedTeamId?: string): boolean {
  if (!game.status?.completed || !pickedTeamId || pickedTeamId === "HIDDEN") return false;
  if (isGameTie(game)) {
    return pickedTeamId === game.homeTeam.id || pickedTeamId === game.awayTeam.id;
  }
  return pickedTeamId === game.winnerTeamId;
}

export interface TiebreakerPrediction {
  homeScore: number;
  awayScore: number;
  totalScore: number;     // homeScore + awayScore
}

export type AutoPickPolicy = "none" | "home" | "away" | "record";
export type UserAutoPickPreference = "default" | AutoPickPolicy;

/** An auto-pick preference a player used to have, and when they changed away from it. */
export interface PastAutoPickPreference {
  policy: UserAutoPickPreference;
  until: string; // ISO time of the change
}

/** A league auto-pick rule that used to apply, and when the commissioner changed it. */
export interface PastLeagueAutoPickRule {
  policy: AutoPickPolicy;
  allowUserAutoPick: boolean;
  until: string; // ISO time of the change
}

export interface UserPicks {
  id?: string;            // Firestore doc id: `${leagueId}_${userId}_${week}`
  leagueId?: string;
  userId: string;
  week: number;
  picks: Record<string, string>; // gameId -> selectedTeamId
  autoPickedGameIds?: string[]; // gameIds auto-filled after lock
  tiebreaker?: TiebreakerPrediction;
  autoTiebreaker?: boolean; // tiebreaker filled with the 24-21 auto-pick default
  eliminatorPick?: string;
  submittedAt: string;
  updatedAt: string;
}

export interface User {
  id: string;
  name: string;
  avatarColor: string;
  autoPickPolicy?: UserAutoPickPreference;
  autoPickHistory?: PastAutoPickPreference[]; // earlier preferences, oldest first
  isAdmin?: boolean;
  createdAt: string;
}

/** A user as scoring sees them: league reads don't load createdAt. */
export type ScoringUser = Omit<User, "createdAt">;

export interface TiebreakerStats {
  predictedHome: number;
  predictedAway: number;
  predictedTotal: number;
  actualHome?: number;
  actualAway?: number;
  actualTotal?: number;
  tier1TotalDiff?: number; // |predictedTotal - actualTotal|
  tier2HomeDiff?: number;  // |predictedHome - actualHome|
  tier3AwayDiff?: number;  // |predictedAway - actualAway|
}

export interface WeeklyPlayerResult {
  userId: string;
  userName: string;
  avatarColor: string;
  correctPicks: number;
  totalGames: number;
  winPercentage: number;
  tiebreaker?: TiebreakerStats;
  rank: number;
  isWeeklyWinner: boolean;
  tiebreakerExplanation?: string;
}

export interface SeasonPlayerStanding {
  userId: string;
  userName: string;
  avatarColor: string;
  rank: number;
  totalCorrect: number;
  totalGames: number;
  winPercentage: number;
  weeklyWins: number;
  weeksPlayed: number;
  recentWeeklyScores: { week: number; correct: number; total: number; isWinner: boolean; isPerfectWeek?: boolean }[];
}

export interface PastSeasonChampion {
  seasonYear: number;
  userId?: string;
  userName: string;
  record?: string;
  weeklyWins?: number;
}

export interface LeagueSettings {
  commissionerId?: string;
  leagueName: string;
  seasonYear: number;
  currentWeek: number;
  lockPolicy: "week" | "day" | "game";
  autoPickPolicy?: AutoPickPolicy;
  allowUserAutoPick?: boolean;
  autoPickHistory?: PastLeagueAutoPickRule[]; // earlier rules, oldest first
  tiebreakerRuleSummary: string;
  eliminatorEnabled?: boolean;
  pickemEnabled?: boolean;
  leaguePassword?: string;
  hasPassword?: boolean;
  entryFee?: number;
  /** Weekly winner-take-all buy-in per player, per week */
  weeklyFee?: number;
  /** Season overall winner-take-all buy-in per player */
  seasonFee?: number;
  /** Survivor last-one-standing buy-in per player */
  survivorFee?: number;
  /** First week that counts toward the weekly prize (for leagues starting mid-season) */
  weeklyStartWeek?: number;
  /** Commissioner's Venmo username (without @) shown to members for paying dues */
  venmoHandle?: string;
  /** Recorded champions from previous seasons */
  pastChampions?: PastSeasonChampion[];
}

/** A commissioner pick override, as the league API sends it to the browser. */
export interface OverrideLogEntry {
  id: string;
  targetUserId: string;
  week: number;
  timestamp: string;
  reason?: string;
  /** Human-readable diff lines from summarizeOverrideChanges */
  changes?: string[];
  pickCount?: number;
  hasSurvivor?: boolean;
}

export interface EliminatorStatus {
  userId: string;
  status: "Alive" | "Eliminated";
  eliminatedWeek?: number;
  picksByWeek: Record<number, {
    teamId: string;
    abbreviation: string;
    logo: string;
    result: "won" | "lost" | "pending";
  }>;
}
