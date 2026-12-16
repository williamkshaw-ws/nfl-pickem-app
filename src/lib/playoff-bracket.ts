export interface PlayoffTeam {
  seed: number;
  conference: "AFC" | "NFC";
  name: string;
  abbr: string;
  nickname: string;
  record?: string;
}

export interface PlayoffSeeds {
  afc: PlayoffTeam[];
  nfc: PlayoffTeam[];
  updatedAt?: string;
  source?: "live" | "fallback";
}

export const NFL_TEAM_META: Record<string, { name: string; nickname: string; conference: "AFC" | "NFC" }> = {
  ARI: { name: "Arizona Cardinals", nickname: "Cardinals", conference: "NFC" },
  ATL: { name: "Atlanta Falcons", nickname: "Falcons", conference: "NFC" },
  BAL: { name: "Baltimore Ravens", nickname: "Ravens", conference: "AFC" },
  BUF: { name: "Buffalo Bills", nickname: "Bills", conference: "AFC" },
  CAR: { name: "Carolina Panthers", nickname: "Panthers", conference: "NFC" },
  CHI: { name: "Chicago Bears", nickname: "Bears", conference: "NFC" },
  CIN: { name: "Cincinnati Bengals", nickname: "Bengals", conference: "AFC" },
  CLE: { name: "Cleveland Browns", nickname: "Browns", conference: "AFC" },
  DAL: { name: "Dallas Cowboys", nickname: "Cowboys", conference: "NFC" },
  DEN: { name: "Denver Broncos", nickname: "Broncos", conference: "AFC" },
  DET: { name: "Detroit Lions", nickname: "Lions", conference: "NFC" },
  GB: { name: "Green Bay Packers", nickname: "Packers", conference: "NFC" },
  HOU: { name: "Houston Texans", nickname: "Texans", conference: "AFC" },
  IND: { name: "Indianapolis Colts", nickname: "Colts", conference: "AFC" },
  JAX: { name: "Jacksonville Jaguars", nickname: "Jaguars", conference: "AFC" },
  KC: { name: "Kansas City Chiefs", nickname: "Chiefs", conference: "AFC" },
  LV: { name: "Las Vegas Raiders", nickname: "Raiders", conference: "AFC" },
  LAC: { name: "Los Angeles Chargers", nickname: "Chargers", conference: "AFC" },
  LAR: { name: "Los Angeles Rams", nickname: "Rams", conference: "NFC" },
  MIA: { name: "Miami Dolphins", nickname: "Dolphins", conference: "AFC" },
  MIN: { name: "Minnesota Vikings", nickname: "Vikings", conference: "NFC" },
  NE: { name: "New England Patriots", nickname: "Patriots", conference: "AFC" },
  NO: { name: "New Orleans Saints", nickname: "Saints", conference: "NFC" },
  NYG: { name: "New York Giants", nickname: "Giants", conference: "NFC" },
  NYJ: { name: "New York Jets", nickname: "Jets", conference: "AFC" },
  PHI: { name: "Philadelphia Eagles", nickname: "Eagles", conference: "NFC" },
  PIT: { name: "Pittsburgh Steelers", nickname: "Steelers", conference: "AFC" },
  SF: { name: "San Francisco 49ers", nickname: "49ers", conference: "NFC" },
  SEA: { name: "Seattle Seahawks", nickname: "Seahawks", conference: "NFC" },
  TB: { name: "Tampa Bay Buccaneers", nickname: "Buccaneers", conference: "NFC" },
  TEN: { name: "Tennessee Titans", nickname: "Titans", conference: "AFC" },
  WAS: { name: "Washington Commanders", nickname: "Commanders", conference: "NFC" },
};

export const NFL_NICKNAMES: Record<string, string> = {
  ARI: "Cardinals",
  ATL: "Falcons",
  BAL: "Ravens",
  BUF: "Bills",
  CAR: "Panthers",
  CHI: "Bears",
  CIN: "Bengals",
  CLE: "Browns",
  DAL: "Cowboys",
  DEN: "Broncos",
  DET: "Lions",
  GB: "Packers",
  HOU: "Texans",
  IND: "Colts",
  JAX: "Jaguars",
  KC: "Chiefs",
  LV: "Raiders",
  LAC: "Chargers",
  LAR: "Rams",
  MIA: "Dolphins",
  MIN: "Vikings",
  NE: "Patriots",
  NO: "Saints",
  NYG: "Giants",
  NYJ: "Jets",
  PHI: "Eagles",
  PIT: "Steelers",
  SF: "49ers",
  SEA: "Seahawks",
  TB: "Buccaneers",
  TEN: "Titans",
  WAS: "Commanders",
};

export function getTeamNickname(team?: { name?: string; abbr?: string; nickname?: string } | null): string {
  if (!team) return "";
  if (team.nickname) return team.nickname;
  if (team.abbr && NFL_NICKNAMES[team.abbr]) return NFL_NICKNAMES[team.abbr];
  if (team.name) {
    const parts = team.name.trim().split(" ");
    return parts[parts.length - 1];
  }
  return "";
}

export type BracketGameId =
  | "afc_wc_1"
  | "afc_wc_2"
  | "afc_wc_3"
  | "nfc_wc_1"
  | "nfc_wc_2"
  | "nfc_wc_3"
  | "afc_div_1"
  | "afc_div_2"
  | "nfc_div_1"
  | "nfc_div_2"
  | "afc_champ"
  | "nfc_champ"
  | "super_bowl";

export interface BracketRoundPoints {
  wild_card: number;
  divisional: number;
  conference: number;
  super_bowl: number;
}

export const DEFAULT_ROUND_POINTS: BracketRoundPoints = {
  wild_card: 1,
  divisional: 1,
  conference: 1,
  super_bowl: 1,
};

export const GAME_ROUNDS: Record<BracketGameId, keyof BracketRoundPoints> = {
  afc_wc_1: "wild_card",
  afc_wc_2: "wild_card",
  afc_wc_3: "wild_card",
  nfc_wc_1: "wild_card",
  nfc_wc_2: "wild_card",
  nfc_wc_3: "wild_card",
  afc_div_1: "divisional",
  afc_div_2: "divisional",
  nfc_div_1: "divisional",
  nfc_div_2: "divisional",
  afc_champ: "conference",
  nfc_champ: "conference",
  super_bowl: "super_bowl",
};

export function calculateTotalBracketPoints(roundPoints: BracketRoundPoints = DEFAULT_ROUND_POINTS): number {
  return (
    6 * (roundPoints.wild_card ?? 1) +
    4 * (roundPoints.divisional ?? 1) +
    2 * (roundPoints.conference ?? 1) +
    1 * (roundPoints.super_bowl ?? 1)
  );
}

export type BracketPicks = Partial<Record<BracketGameId, string>>;

export interface TiebreakerPrediction {
  homeScore: number;
  awayScore: number;
  totalScore?: number;
}

export interface TiebreakerStats {
  predictedHome: number;
  predictedAway: number;
  predictedTotal: number;
  actualHome?: number;
  actualAway?: number;
  actualTotal?: number;
  tier1TotalDiff?: number;
  tier2HomeDiff?: number;
  tier3AwayDiff?: number;
}

export interface GameResult {
  winner: string;
  homeTeam: string;
  awayTeam: string;
  homeScore: number;
  awayScore: number;
  isCompleted: boolean;
}

export type SimulationResults = Partial<Record<BracketGameId, GameResult>>;

export interface BracketParticipant {
  id: string;
  userId: string;
  userName: string;
  userAvatar?: string;
  picks: BracketPicks;
  tiebreaker?: TiebreakerPrediction;
  score: number;
  maxPossible?: number;
  superBowlWinner?: string;
  updatedAt: string;
  rank?: number;
  tiebreakerStats?: TiebreakerStats;
  tiebreakerExplanation?: string;
  isSample?: boolean;
  picksCount?: number;
  hasTiebreaker?: boolean;
  picksHidden?: boolean;
}

export const AFC_SEEDS: PlayoffTeam[] = [
  { seed: 1, conference: "AFC", name: "Buffalo Bills", abbr: "BUF", nickname: "Bills", record: "6-1" },
  { seed: 2, conference: "AFC", name: "Denver Broncos", abbr: "DEN", nickname: "Broncos", record: "6-2" },
  { seed: 3, conference: "AFC", name: "Pittsburgh Steelers", abbr: "PIT", nickname: "Steelers", record: "6-2" },
  { seed: 4, conference: "AFC", name: "Jacksonville Jaguars", abbr: "JAX", nickname: "Jaguars", record: "5-2" },
  { seed: 5, conference: "AFC", name: "Kansas City Chiefs", abbr: "KC", nickname: "Chiefs", record: "5-2" },
  { seed: 6, conference: "AFC", name: "Cincinnati Bengals", abbr: "CIN", nickname: "Bengals", record: "5-2" },
  { seed: 7, conference: "AFC", name: "New England Patriots", abbr: "NE", nickname: "Patriots", record: "5-3" },
];

export const NFC_SEEDS: PlayoffTeam[] = [
  { seed: 1, conference: "NFC", name: "San Francisco 49ers", abbr: "SF", nickname: "49ers", record: "6-1" },
  { seed: 2, conference: "NFC", name: "Minnesota Vikings", abbr: "MIN", nickname: "Vikings", record: "6-1" },
  { seed: 3, conference: "NFC", name: "New York Giants", abbr: "NYG", nickname: "Giants", record: "4-2-1" },
  { seed: 4, conference: "NFC", name: "Carolina Panthers", abbr: "CAR", nickname: "Panthers", record: "3-4" },
  { seed: 5, conference: "NFC", name: "Chicago Bears", abbr: "CHI", nickname: "Bears", record: "6-2" },
  { seed: 6, conference: "NFC", name: "Detroit Lions", abbr: "DET", nickname: "Lions", record: "5-2" },
  { seed: 7, conference: "NFC", name: "Green Bay Packers", abbr: "GB", nickname: "Packers", record: "5-3" },
];

export const ALL_PLAYOFF_TEAMS: PlayoffTeam[] = [...AFC_SEEDS, ...NFC_SEEDS];

export const TEAM_BY_ABBR: Record<string, PlayoffTeam> = Object.entries(NFL_TEAM_META).reduce(
  (acc, [abbr, meta]) => {
    const seeded = ALL_PLAYOFF_TEAMS.find((t) => t.abbr === abbr);
    acc[abbr] = seeded || {
      seed: 0,
      conference: meta.conference,
      name: meta.name,
      abbr,
      nickname: meta.nickname,
    };
    return acc;
  },
  {} as Record<string, PlayoffTeam>
);

export function buildTeamMapFromSeeds(seeds?: PlayoffSeeds | null): Record<string, PlayoffTeam> {
  const map: Record<string, PlayoffTeam> = { ...TEAM_BY_ABBR };
  if (seeds?.afc) {
    for (const t of seeds.afc) {
      map[t.abbr] = t;
    }
  }
  if (seeds?.nfc) {
    for (const t of seeds.nfc) {
      map[t.abbr] = t;
    }
  }
  return map;
}

export interface MatchupSlot {
  gameId: BracketGameId;
  round: "wild_card" | "divisional" | "conference" | "super_bowl";
  conference: "AFC" | "NFC" | "NFL";
  title: string;
  homeTeam: PlayoffTeam | null;
  awayTeam: PlayoffTeam | null;
  selectedWinner?: string;
}

/**
 * Resolves the 13 playoff game matchups according to official NFL reseeding rules:
 * - Wild Card:
 *   #2 vs #7, #3 vs #6, #4 vs #5
 * - Divisional:
 *   #1 seed ALWAYS plays the lowest remaining seed (highest seed number).
 *   The remaining two winners play each other, with higher seed hosting.
 * - Conference Championships:
 *   Divisional winners play, higher seed hosts.
 * - Super Bowl:
 *   AFC Champion vs NFC Champion.
 */
export function resolveBracketMatchups(
  picks: BracketPicks,
  seeds?: PlayoffSeeds | null
): Record<BracketGameId, MatchupSlot> {
  const afcSeeds = seeds?.afc && seeds.afc.length === 7 ? seeds.afc : AFC_SEEDS;
  const nfcSeeds = seeds?.nfc && seeds.nfc.length === 7 ? seeds.nfc : NFC_SEEDS;
  const teamMap = buildTeamMapFromSeeds({ afc: afcSeeds, nfc: nfcSeeds });
  const findTeam = (abbr?: string): PlayoffTeam | null => (abbr ? teamMap[abbr] || null : null);
  const validWinner = (
    pickAbbr: string | undefined,
    home: PlayoffTeam | null | undefined,
    away: PlayoffTeam | null | undefined
  ): string | undefined => {
    if (!pickAbbr) return undefined;
    if (home?.abbr === pickAbbr || away?.abbr === pickAbbr) return pickAbbr;
    return undefined;
  };

  // 1. Wild Card Round
  const afcWc1Home = afcSeeds.find((t) => t.seed === 2)!;
  const afcWc1Away = afcSeeds.find((t) => t.seed === 7)!;
  const afc_wc_1: MatchupSlot = {
    gameId: "afc_wc_1",
    round: "wild_card",
    conference: "AFC",
    title: "AFC Wild Card (#2 vs #7)",
    homeTeam: afcWc1Home,
    awayTeam: afcWc1Away,
    selectedWinner: validWinner(picks.afc_wc_1, afcWc1Home, afcWc1Away),
  };

  const afcWc2Home = afcSeeds.find((t) => t.seed === 3)!;
  const afcWc2Away = afcSeeds.find((t) => t.seed === 6)!;
  const afc_wc_2: MatchupSlot = {
    gameId: "afc_wc_2",
    round: "wild_card",
    conference: "AFC",
    title: "AFC Wild Card (#3 vs #6)",
    homeTeam: afcWc2Home,
    awayTeam: afcWc2Away,
    selectedWinner: validWinner(picks.afc_wc_2, afcWc2Home, afcWc2Away),
  };

  const afcWc3Home = afcSeeds.find((t) => t.seed === 4)!;
  const afcWc3Away = afcSeeds.find((t) => t.seed === 5)!;
  const afc_wc_3: MatchupSlot = {
    gameId: "afc_wc_3",
    round: "wild_card",
    conference: "AFC",
    title: "AFC Wild Card (#4 vs #5)",
    homeTeam: afcWc3Home,
    awayTeam: afcWc3Away,
    selectedWinner: validWinner(picks.afc_wc_3, afcWc3Home, afcWc3Away),
  };

  const nfcWc1Home = nfcSeeds.find((t) => t.seed === 2)!;
  const nfcWc1Away = nfcSeeds.find((t) => t.seed === 7)!;
  const nfc_wc_1: MatchupSlot = {
    gameId: "nfc_wc_1",
    round: "wild_card",
    conference: "NFC",
    title: "NFC Wild Card (#2 vs #7)",
    homeTeam: nfcWc1Home,
    awayTeam: nfcWc1Away,
    selectedWinner: validWinner(picks.nfc_wc_1, nfcWc1Home, nfcWc1Away),
  };

  const nfcWc2Home = nfcSeeds.find((t) => t.seed === 3)!;
  const nfcWc2Away = nfcSeeds.find((t) => t.seed === 6)!;
  const nfc_wc_2: MatchupSlot = {
    gameId: "nfc_wc_2",
    round: "wild_card",
    conference: "NFC",
    title: "NFC Wild Card (#3 vs #6)",
    homeTeam: nfcWc2Home,
    awayTeam: nfcWc2Away,
    selectedWinner: validWinner(picks.nfc_wc_2, nfcWc2Home, nfcWc2Away),
  };

  const nfcWc3Home = nfcSeeds.find((t) => t.seed === 4)!;
  const nfcWc3Away = nfcSeeds.find((t) => t.seed === 5)!;
  const nfc_wc_3: MatchupSlot = {
    gameId: "nfc_wc_3",
    round: "wild_card",
    conference: "NFC",
    title: "NFC Wild Card (#4 vs #5)",
    homeTeam: nfcWc3Home,
    awayTeam: nfcWc3Away,
    selectedWinner: validWinner(picks.nfc_wc_3, nfcWc3Home, nfcWc3Away),
  };

  // Helper for Divisional reseeding
  const resolveDivisionalTeams = (
    seed1Team: PlayoffTeam,
    wcPicks: (string | undefined)[]
  ): { div1Home: PlayoffTeam; div1Away: PlayoffTeam | null; div2Home: PlayoffTeam | null; div2Away: PlayoffTeam | null } => {
    const winners = wcPicks.map(findTeam).filter((t): t is PlayoffTeam => t !== null && t.seed >= 1 && t.seed <= 7);
    if (winners.length < 3) {
      return { div1Home: seed1Team, div1Away: null, div2Home: null, div2Away: null };
    }
    // Sort winners by seed ascending: e.g. [2, 3, 5] -> seed 5 is lowest seed (highest number)
    const sorted = [...winners].sort((a, b) => a.seed - b.seed);
    const lowestSeed = sorted[sorted.length - 1]; // plays #1
    const middleSeed = sorted[1];
    const topRemainingSeed = sorted[0];

    return {
      div1Home: seed1Team,
      div1Away: lowestSeed,
      div2Home: topRemainingSeed,
      div2Away: middleSeed,
    };
  };

  const afcDiv = resolveDivisionalTeams(
    afcSeeds.find((t) => t.seed === 1)!,
    [afc_wc_1.selectedWinner, afc_wc_2.selectedWinner, afc_wc_3.selectedWinner]
  );

  const afc_div_1: MatchupSlot = {
    gameId: "afc_div_1",
    round: "divisional",
    conference: "AFC",
    title: "AFC Divisional (#1 vs Lowest Seed)",
    homeTeam: afcDiv.div1Home,
    awayTeam: afcDiv.div1Away,
    selectedWinner: validWinner(picks.afc_div_1, afcDiv.div1Home, afcDiv.div1Away),
  };

  const afc_div_2: MatchupSlot = {
    gameId: "afc_div_2",
    round: "divisional",
    conference: "AFC",
    title: "AFC Divisional Matchup",
    homeTeam: afcDiv.div2Home,
    awayTeam: afcDiv.div2Away,
    selectedWinner: validWinner(picks.afc_div_2, afcDiv.div2Home, afcDiv.div2Away),
  };

  const nfcDiv = resolveDivisionalTeams(
    nfcSeeds.find((t) => t.seed === 1)!,
    [nfc_wc_1.selectedWinner, nfc_wc_2.selectedWinner, nfc_wc_3.selectedWinner]
  );

  const nfc_div_1: MatchupSlot = {
    gameId: "nfc_div_1",
    round: "divisional",
    conference: "NFC",
    title: "NFC Divisional (#1 vs Lowest Seed)",
    homeTeam: nfcDiv.div1Home,
    awayTeam: nfcDiv.div1Away,
    selectedWinner: validWinner(picks.nfc_div_1, nfcDiv.div1Home, nfcDiv.div1Away),
  };

  const nfc_div_2: MatchupSlot = {
    gameId: "nfc_div_2",
    round: "divisional",
    conference: "NFC",
    title: "NFC Divisional Matchup",
    homeTeam: nfcDiv.div2Home,
    awayTeam: nfcDiv.div2Away,
    selectedWinner: validWinner(picks.nfc_div_2, nfcDiv.div2Home, nfcDiv.div2Away),
  };

  // 3. Conference Championships
  const resolveChampTeams = (div1Pick?: string, div2Pick?: string) => {
    const t1 = findTeam(div1Pick);
    const t2 = findTeam(div2Pick);
    if (!t1 || !t2) {
      return { home: t1 || t2 || null, away: null };
    }
    return t1.seed <= t2.seed ? { home: t1, away: t2 } : { home: t2, away: t1 };
  };

  const afcChampTeams = resolveChampTeams(afc_div_1.selectedWinner, afc_div_2.selectedWinner);
  const afc_champ: MatchupSlot = {
    gameId: "afc_champ",
    round: "conference",
    conference: "AFC",
    title: "AFC Championship Game",
    homeTeam: afcChampTeams.home,
    awayTeam: afcChampTeams.away,
    selectedWinner: validWinner(picks.afc_champ, afcChampTeams.home, afcChampTeams.away),
  };

  const nfcChampTeams = resolveChampTeams(nfc_div_1.selectedWinner, nfc_div_2.selectedWinner);
  const nfc_champ: MatchupSlot = {
    gameId: "nfc_champ",
    round: "conference",
    conference: "NFC",
    title: "NFC Championship Game",
    homeTeam: nfcChampTeams.home,
    awayTeam: nfcChampTeams.away,
    selectedWinner: validWinner(picks.nfc_champ, nfcChampTeams.home, nfcChampTeams.away),
  };

  // 4. Super Bowl
  const sbAfc = findTeam(afc_champ.selectedWinner);
  const sbNfc = findTeam(nfc_champ.selectedWinner);

  const super_bowl: MatchupSlot = {
    gameId: "super_bowl",
    round: "super_bowl",
    conference: "NFL",
    title: "Super Bowl Championship",
    homeTeam: sbAfc,
    awayTeam: sbNfc,
    selectedWinner: validWinner(picks.super_bowl, sbAfc, sbNfc),
  };

  return {
    afc_wc_1,
    afc_wc_2,
    afc_wc_3,
    nfc_wc_1,
    nfc_wc_2,
    nfc_wc_3,
    afc_div_1,
    afc_div_2,
    nfc_div_1,
    nfc_div_2,
    afc_champ,
    nfc_champ,
    super_bowl,
  };
}

/**
 * Extracts all completed game winners from simulation/game results.
 */
export function extractActualWinners(results: SimulationResults): BracketPicks {
  const actual: BracketPicks = {};
  for (const [gid, res] of Object.entries(results)) {
    if (res?.isCompleted && res?.winner) {
      actual[gid as BracketGameId] = res.winner;
    }
  }
  return actual;
}

/**
 * Generates realistic NFL game scores.
 */
function generateRealisticScores(): { homeScore: number; awayScore: number } {
  const commonScores = [
    [24, 21], [27, 24], [31, 28], [24, 17], [28, 24],
    [30, 27], [20, 17], [23, 20], [34, 27], [31, 20],
    [38, 35], [26, 23], [24, 20], [27, 20], [35, 31],
  ];
  const pair = commonScores[Math.floor(Math.random() * commonScores.length)];
  const isHomeWinner = Math.random() >= 0.35; // Slight home field edge in playoffs
  return isHomeWinner
    ? { homeScore: pair[0], awayScore: pair[1] }
    : { homeScore: pair[1], awayScore: pair[0] };
}

/**
 * Simulates the complete 13-game NFL postseason with realistic reseeding and outcomes.
 */
export function simulatePlayoffOutcomes(seeds?: PlayoffSeeds | null): SimulationResults {
  const results: SimulationResults = {};
  const picksProgression: BracketPicks = {};

  // 1. Simulate Wild Card
  const wcGameIds: BracketGameId[] = [
    "afc_wc_1", "afc_wc_2", "afc_wc_3",
    "nfc_wc_1", "nfc_wc_2", "nfc_wc_3",
  ];

  const initialMatchups = resolveBracketMatchups({}, seeds);

  for (const gid of wcGameIds) {
    const slot = initialMatchups[gid];
    const { homeScore, awayScore } = generateRealisticScores();
    const winner = homeScore > awayScore ? slot.homeTeam!.abbr : slot.awayTeam!.abbr;
    results[gid] = {
      winner,
      homeTeam: slot.homeTeam!.abbr,
      awayTeam: slot.awayTeam!.abbr,
      homeScore,
      awayScore,
      isCompleted: true,
    };
    picksProgression[gid] = winner;
  }

  // 2. Simulate Divisional (reseeding happens dynamically based on WC winners)
  const divMatchups = resolveBracketMatchups(picksProgression, seeds);
  const divGameIds: BracketGameId[] = ["afc_div_1", "afc_div_2", "nfc_div_1", "nfc_div_2"];

  for (const gid of divGameIds) {
    const slot = divMatchups[gid];
    const { homeScore, awayScore } = generateRealisticScores();
    const winner = homeScore > awayScore ? slot.homeTeam!.abbr : slot.awayTeam!.abbr;
    results[gid] = {
      winner,
      homeTeam: slot.homeTeam!.abbr,
      awayTeam: slot.awayTeam!.abbr,
      homeScore,
      awayScore,
      isCompleted: true,
    };
    picksProgression[gid] = winner;
  }

  // 3. Simulate Conference Championships
  const confMatchups = resolveBracketMatchups(picksProgression, seeds);
  const confGameIds: BracketGameId[] = ["afc_champ", "nfc_champ"];

  for (const gid of confGameIds) {
    const slot = confMatchups[gid];
    const { homeScore, awayScore } = generateRealisticScores();
    const winner = homeScore > awayScore ? slot.homeTeam!.abbr : slot.awayTeam!.abbr;
    results[gid] = {
      winner,
      homeTeam: slot.homeTeam!.abbr,
      awayTeam: slot.awayTeam!.abbr,
      homeScore,
      awayScore,
      isCompleted: true,
    };
    picksProgression[gid] = winner;
  }

  // 4. Simulate Super Bowl
  const sbMatchups = resolveBracketMatchups(picksProgression, seeds);
  const sbSlot = sbMatchups.super_bowl;
  const { homeScore, awayScore } = generateRealisticScores();
  const sbWinner = homeScore > awayScore ? sbSlot.homeTeam!.abbr : sbSlot.awayTeam!.abbr;
  results.super_bowl = {
    winner: sbWinner,
    homeTeam: sbSlot.homeTeam!.abbr,
    awayTeam: sbSlot.awayTeam!.abbr,
    homeScore,
    awayScore,
    isCompleted: true,
  };

  return results;
}

/**
 * Calculates a participant's score based on the pool's round point values
 * and determines their elimination-aware max possible points.
 * Also resolves the 3-tier Super Bowl tiebreaker:
 * - Tier 1: Total combined score difference (closest wins)
 * - Tier 2: Home team score difference (closest wins)
 * - Tier 3: Away team score difference (closest wins)
 */
export function calculateBracketScore(
  picks: BracketPicks,
  results: SimulationResults,
  tiebreaker?: TiebreakerPrediction,
  roundPoints: BracketRoundPoints = DEFAULT_ROUND_POINTS
): {
  score: number;
  maxPossible: number;
  correctGameIds: BracketGameId[];
  wrongGameIds: BracketGameId[];
  pendingGameIds: BracketGameId[];
  tiebreakerStats?: TiebreakerStats;
} {
  let score = 0;
  let potentialRemaining = 0;
  const correctGameIds: BracketGameId[] = [];
  const wrongGameIds: BracketGameId[] = [];
  const pendingGameIds: BracketGameId[] = [];

  const allGameIds: BracketGameId[] = [
    "afc_wc_1", "afc_wc_2", "afc_wc_3",
    "nfc_wc_1", "nfc_wc_2", "nfc_wc_3",
    "afc_div_1", "afc_div_2",
    "nfc_div_1", "nfc_div_2",
    "afc_champ", "nfc_champ",
    "super_bowl",
  ];

  // Identify all eliminated teams from completed games
  const eliminatedTeams = new Set<string>();
  for (const gid of allGameIds) {
    const res = results[gid];
    if (res?.isCompleted && res.winner) {
      if (res.homeTeam && res.homeTeam !== res.winner) {
        eliminatedTeams.add(res.homeTeam);
      }
      if (res.awayTeam && res.awayTeam !== res.winner) {
        eliminatedTeams.add(res.awayTeam);
      }
    }
  }

  for (const gid of allGameIds) {
    const res = results[gid];
    const pick = picks[gid];
    const rKey = GAME_ROUNDS[gid];
    const pts = roundPoints[rKey] ?? 1;

    if (!res || !res.isCompleted) {
      pendingGameIds.push(gid);
      // If participant picked a team and that team has not been eliminated, pick is still alive
      if (pick && !eliminatedTeams.has(pick)) {
        potentialRemaining += pts;
      }
    } else if (pick && pick === res.winner) {
      score += pts;
      correctGameIds.push(gid);
    } else {
      wrongGameIds.push(gid);
    }
  }

  const maxPossible = score + potentialRemaining;

  // Compute 3-Tier Tiebreaker Stats if Super Bowl completed and user entered tiebreaker
  let tiebreakerStats: TiebreakerStats | undefined = undefined;
  if (tiebreaker && typeof tiebreaker.homeScore === "number" && typeof tiebreaker.awayScore === "number") {
    const predTotal = tiebreaker.totalScore ?? (tiebreaker.homeScore + tiebreaker.awayScore);
    const sbResult = results.super_bowl;

    tiebreakerStats = {
      predictedHome: tiebreaker.homeScore,
      predictedAway: tiebreaker.awayScore,
      predictedTotal: predTotal,
    };

    if (sbResult && sbResult.isCompleted && typeof sbResult.homeScore === "number" && typeof sbResult.awayScore === "number") {
      const actualHome = sbResult.homeScore;
      const actualAway = sbResult.awayScore;
      const actualTotal = actualHome + actualAway;

      tiebreakerStats.actualHome = actualHome;
      tiebreakerStats.actualAway = actualAway;
      tiebreakerStats.actualTotal = actualTotal;
      tiebreakerStats.tier1TotalDiff = Math.abs(predTotal - actualTotal);
      tiebreakerStats.tier2HomeDiff = Math.abs(tiebreaker.homeScore - actualHome);
      tiebreakerStats.tier3AwayDiff = Math.abs(tiebreaker.awayScore - actualAway);
    }
  }

  return {
    score,
    maxPossible,
    correctGameIds,
    wrongGameIds,
    pendingGameIds,
    tiebreakerStats,
  };
}

export const NO_BRACKET_TIEBREAKER_NOTE = "No Super Bowl tiebreaker entered: not eligible to win";

/**
 * Sorts participants and assigns ranks using the official 3-tier tiebreaker:
 * 1. Score descending
 *    (a participant with no Super Bowl tiebreaker ranks below anyone tied with them who entered one)
 * 2. If tied and Super Bowl finished:
 *    - Tier 1: Total points diff (closest wins)
 *    - Tier 2: Home team score diff (closest wins)
 *    - Tier 3: Away team score diff (closest wins)
 *
 * A participant with no tiebreaker cannot win the pool: once the Super Bowl is final, everyone
 * who entered a tiebreaker ranks ahead of everyone who did not (unless nobody entered one).
 */
export function rankBracketParticipants(
  participants: BracketParticipant[],
  results: SimulationResults,
  roundPoints: BracketRoundPoints = DEFAULT_ROUND_POINTS
): BracketParticipant[] {
  // 1. Calculate each participant's score, maxPossible & tiebreaker stats
  const scored: BracketParticipant[] = participants.map((p) => {
    const { score, maxPossible, tiebreakerStats } = calculateBracketScore(p.picks, results, p.tiebreaker, roundPoints);
    return {
      ...p,
      score,
      maxPossible,
      tiebreakerStats,
      rank: 1,
      tiebreakerExplanation: undefined,
    };
  });

  // tiebreakerStats is set exactly when a valid tiebreaker prediction was entered
  const hasTiebreaker = (p: BracketParticipant) => Boolean(p.tiebreakerStats);
  const anyTiebreakerEntered = scored.some(hasTiebreaker);
  const superBowlFinal = Boolean(results.super_bowl?.isCompleted);
  const eligibilityDecides = superBowlFinal && anyTiebreakerEntered;

  // 2. Sort by score then 3-tier tiebreaker
  scored.sort((a, b) => {
    // Once the champion is decided, only tiebreaker entrants can hold the top spots
    if (eligibilityDecides && hasTiebreaker(a) !== hasTiebreaker(b)) {
      return hasTiebreaker(a) ? -1 : 1;
    }

    if (b.score !== a.score) {
      return b.score - a.score;
    }

    // Tied on points: entering a tiebreaker always beats not entering one
    if (hasTiebreaker(a) !== hasTiebreaker(b)) {
      return hasTiebreaker(a) ? -1 : 1;
    }

    // Tier 1: Total points diff
    const aT1 = a.tiebreakerStats?.tier1TotalDiff;
    const bT1 = b.tiebreakerStats?.tier1TotalDiff;
    if (aT1 !== undefined && bT1 !== undefined && aT1 !== bT1) {
      return aT1 - bT1;
    }

    // Tier 2: Home team score diff
    const aT2 = a.tiebreakerStats?.tier2HomeDiff;
    const bT2 = b.tiebreakerStats?.tier2HomeDiff;
    if (aT2 !== undefined && bT2 !== undefined && aT2 !== bT2) {
      return aT2 - bT2;
    }

    // Tier 3: Away team score diff
    const aT3 = a.tiebreakerStats?.tier3AwayDiff;
    const bT3 = b.tiebreakerStats?.tier3AwayDiff;
    if (aT3 !== undefined && bT3 !== undefined && aT3 !== bT3) {
      return aT3 - bT3;
    }

    return a.userName.localeCompare(b.userName);
  });

  // 3. Assign ranks and tiebreaker explanations
  for (let i = 0; i < scored.length; i++) {
    if (i === 0) {
      scored[i].rank = 1;
    } else {
      const prev = scored[i - 1];
      const curr = scored[i];

      const sameScore = curr.score === prev.score && hasTiebreaker(curr) === hasTiebreaker(prev);
      const sameT1 = curr.tiebreakerStats?.tier1TotalDiff !== undefined &&
        curr.tiebreakerStats?.tier1TotalDiff === prev.tiebreakerStats?.tier1TotalDiff;
      const sameT2 = curr.tiebreakerStats?.tier2HomeDiff !== undefined &&
        curr.tiebreakerStats?.tier2HomeDiff === prev.tiebreakerStats?.tier2HomeDiff;
      const sameT3 = curr.tiebreakerStats?.tier3AwayDiff !== undefined &&
        curr.tiebreakerStats?.tier3AwayDiff === prev.tiebreakerStats?.tier3AwayDiff;

      const isExactTie = sameScore && (
        (!curr.tiebreakerStats && !prev.tiebreakerStats) ||
        (curr.tiebreakerStats?.tier1TotalDiff === undefined && prev.tiebreakerStats?.tier1TotalDiff === undefined) ||
        (sameT1 && sameT2 && sameT3)
      );

      if (isExactTie) {
        curr.rank = prev.rank;
      } else {
        curr.rank = i + 1;
      }
    }
  }

  // Flag participants who can't win because they skipped the tiebreaker
  if (anyTiebreakerEntered) {
    for (const p of scored) {
      if (!hasTiebreaker(p)) p.tiebreakerExplanation = NO_BRACKET_TIEBREAKER_NOTE;
    }
  }

  // Set explanation for the winner if they won on the tiebreaker
  if (scored.length >= 2) {
    const winner = scored[0];
    const second = scored[1];
    const outscoredByIneligible =
      eligibilityDecides && scored.some((p) => !hasTiebreaker(p) && p.score > winner.score);
    if (outscoredByIneligible) {
      winner.tiebreakerExplanation = "Won the pool: higher scorers had no Super Bowl tiebreaker entered";
    } else if (winner.score === second.score && hasTiebreaker(winner) && !hasTiebreaker(second)) {
      winner.tiebreakerExplanation = "Tied on points! Won because the other player had no tiebreaker entered";
    } else if (winner.score === second.score) {
      if (
        winner.tiebreakerStats?.tier1TotalDiff !== undefined &&
        second.tiebreakerStats?.tier1TotalDiff !== undefined &&
        winner.tiebreakerStats.tier1TotalDiff < second.tiebreakerStats.tier1TotalDiff
      ) {
        winner.tiebreakerExplanation = `Won on Tier 1 (Total Points diff: ±${winner.tiebreakerStats.tier1TotalDiff} vs ±${second.tiebreakerStats.tier1TotalDiff})`;
      } else if (
        winner.tiebreakerStats?.tier2HomeDiff !== undefined &&
        second.tiebreakerStats?.tier2HomeDiff !== undefined &&
        winner.tiebreakerStats.tier2HomeDiff < second.tiebreakerStats.tier2HomeDiff
      ) {
        winner.tiebreakerExplanation = `Tied on Total Points! Won on Tier 2 (Home score diff: ±${winner.tiebreakerStats.tier2HomeDiff} vs ±${second.tiebreakerStats.tier2HomeDiff})`;
      } else if (
        winner.tiebreakerStats?.tier3AwayDiff !== undefined &&
        second.tiebreakerStats?.tier3AwayDiff !== undefined &&
        winner.tiebreakerStats.tier3AwayDiff < second.tiebreakerStats.tier3AwayDiff
      ) {
        winner.tiebreakerExplanation = `Tied on Total & Home score! Won on Tier 3 (Away score diff: ±${winner.tiebreakerStats.tier3AwayDiff} vs ±${second.tiebreakerStats.tier3AwayDiff})`;
      }
    }
  }

  return scored;
}

/**
 * Redact other participants' picks, Super Bowl winner, and tiebreakers before the tournament locks.
 * Preserves rank, score, and submission status (`picksCount`, `hasTiebreaker`) so the leaderboard remains informative.
 */
export function sanitizeBracketLeaderboardForCaller(
  leaderboard: BracketParticipant[],
  revealAllPicks: boolean,
  callerUid?: string | null
): BracketParticipant[] {
  return leaderboard.map((entry) => {
    const picksCount = entry.picksCount ?? Object.keys(entry.picks || {}).length;
    const hasTiebreaker =
      entry.hasTiebreaker ??
      Boolean(
        entry.tiebreaker &&
          entry.tiebreaker.homeScore !== undefined &&
          entry.tiebreaker.awayScore !== undefined
      );

    if (revealAllPicks || (callerUid && entry.userId === callerUid)) {
      return {
        ...entry,
        picksCount,
        hasTiebreaker,
        picksHidden: false,
      };
    }

    return {
      ...entry,
      picks: {},
      superBowlWinner: undefined,
      tiebreaker: undefined,
      tiebreakerStats: undefined,
      tiebreakerExplanation: undefined,
      picksCount,
      hasTiebreaker,
      picksHidden: true,
    };
  });
}

/**
 * Generates sample competitors to populate the leaderboard.
 */
export function generateSampleParticipants(): BracketParticipant[] {
  const now = new Date().toISOString();
  return [
    {
      id: "sample_bills_mafia",
      userId: "sample_bills_mafia",
      userName: "BillsMafia_716",
      userAvatar: "bg-blue-600",
      picks: {
        afc_wc_1: "BUF",
        afc_wc_2: "BAL",
        afc_wc_3: "HOU",
        nfc_wc_1: "PHI",
        nfc_wc_2: "LAR",
        nfc_wc_3: "SF",
        afc_div_1: "KC",
        afc_div_2: "BUF",
        nfc_div_1: "DET",
        nfc_div_2: "SF",
        afc_champ: "BUF",
        nfc_champ: "DET",
        super_bowl: "BUF",
      },
      tiebreaker: { homeScore: 28, awayScore: 24, totalScore: 52 },
      score: 0,
      superBowlWinner: "BUF",
      updatedAt: now,
      isSample: true,
    },
    {
      id: "sample_niners_faithful",
      userId: "sample_niners_faithful",
      userName: "BayAreaNiner",
      userAvatar: "bg-rose-600",
      picks: {
        afc_wc_1: "BUF",
        afc_wc_2: "BAL",
        afc_wc_3: "LAC",
        nfc_wc_1: "PHI",
        nfc_wc_2: "GB",
        nfc_wc_3: "SF",
        afc_div_1: "KC",
        afc_div_2: "BUF",
        nfc_div_1: "SF",
        nfc_div_2: "PHI",
        afc_champ: "KC",
        nfc_champ: "SF",
        super_bowl: "SF",
      },
      tiebreaker: { homeScore: 27, awayScore: 20, totalScore: 47 },
      score: 0,
      superBowlWinner: "SF",
      updatedAt: now,
      isSample: true,
    },
    {
      id: "sample_chiefs_kingdom",
      userId: "sample_chiefs_kingdom",
      userName: "ChiefsKingdom15",
      userAvatar: "bg-amber-600",
      picks: {
        afc_wc_1: "BUF",
        afc_wc_2: "BAL",
        afc_wc_3: "HOU",
        nfc_wc_1: "PHI",
        nfc_wc_2: "LAR",
        nfc_wc_3: "TB",
        afc_div_1: "KC",
        afc_div_2: "BUF",
        nfc_div_1: "DET",
        nfc_div_2: "PHI",
        afc_champ: "KC",
        nfc_champ: "DET",
        super_bowl: "KC",
      },
      tiebreaker: { homeScore: 31, awayScore: 27, totalScore: 58 },
      score: 0,
      superBowlWinner: "KC",
      updatedAt: now,
      isSample: true,
    },
    {
      id: "sample_detroit_pride",
      userId: "sample_detroit_pride",
      userName: "MotorCityDan",
      userAvatar: "bg-sky-600",
      picks: {
        afc_wc_1: "DEN",
        afc_wc_2: "BAL",
        afc_wc_3: "LAC",
        nfc_wc_1: "PHI",
        nfc_wc_2: "LAR",
        nfc_wc_3: "SF",
        afc_div_1: "KC",
        afc_div_2: "BAL",
        nfc_div_1: "DET",
        nfc_div_2: "PHI",
        afc_champ: "BAL",
        nfc_champ: "DET",
        super_bowl: "DET",
      },
      tiebreaker: { homeScore: 34, awayScore: 28, totalScore: 62 },
      score: 0,
      superBowlWinner: "DET",
      updatedAt: now,
      isSample: true,
    },
    {
      id: "sample_philly_fan",
      userId: "sample_philly_fan",
      userName: "PhillyPhanatic",
      userAvatar: "bg-teal-600",
      picks: {
        afc_wc_1: "BUF",
        afc_wc_2: "PIT",
        afc_wc_3: "HOU",
        nfc_wc_1: "PHI",
        nfc_wc_2: "GB",
        nfc_wc_3: "SF",
        afc_div_1: "KC",
        afc_div_2: "BUF",
        nfc_div_1: "PHI",
        nfc_div_2: "DET",
        afc_champ: "BUF",
        nfc_champ: "PHI",
        super_bowl: "PHI",
      },
      tiebreaker: { homeScore: 24, awayScore: 21, totalScore: 45 },
      score: 0,
      superBowlWinner: "PHI",
      updatedAt: now,
      isSample: true,
    },
    {
      id: "sample_ravens_flock",
      userId: "sample_ravens_flock",
      userName: "RavensFlock8",
      userAvatar: "bg-purple-600",
      picks: {
        afc_wc_1: "BUF",
        afc_wc_2: "BAL",
        afc_wc_3: "LAC",
        nfc_wc_1: "PHI",
        nfc_wc_2: "LAR",
        nfc_wc_3: "SF",
        afc_div_1: "KC",
        afc_div_2: "BAL",
        nfc_div_1: "DET",
        nfc_div_2: "SF",
        afc_champ: "BAL",
        nfc_champ: "SF",
        super_bowl: "BAL",
      },
      tiebreaker: { homeScore: 26, awayScore: 23, totalScore: 49 },
      score: 0,
      superBowlWinner: "BAL",
      updatedAt: now,
      isSample: true,
    },
  ];
}

export interface BracketPool {
  id: string;
  joinCode: string;
  name: string;
  creatorUserId: string;
  creatorName: string;
  creatorEmail: string;
  creatorVenmoHandle?: string;
  venmoHandle?: string;
  isLocked: boolean;
  lockTime: string;
  results: SimulationResults;
  isSimulated: boolean;
  simulatedAt: string | null;
  roundPoints?: BracketRoundPoints;
  seeds?: PlayoffSeeds | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChampionConsensusItem {
  team: PlayoffTeam;
  count: number;
  percentage: number;
  isEliminated: boolean;
}

export function calculateChampionConsensus(
  participants: BracketParticipant[],
  results: SimulationResults = {},
  seeds?: PlayoffSeeds | null
): ChampionConsensusItem[] {
  if (!participants || participants.length === 0) return [];

  const teamMap = buildTeamMapFromSeeds(seeds);

  // Identify eliminated teams
  const eliminatedTeams = new Set<string>();
  for (const gid of Object.keys(GAME_ROUNDS) as BracketGameId[]) {
    const res = results[gid];
    if (res?.isCompleted && res.winner) {
      if (res.homeTeam && res.homeTeam !== res.winner) eliminatedTeams.add(res.homeTeam);
      if (res.awayTeam && res.awayTeam !== res.winner) eliminatedTeams.add(res.awayTeam);
    }
  }

  const counts: Record<string, number> = {};
  let totalWithPick = 0;

  for (const p of participants) {
    const champ = p.superBowlWinner || p.picks?.super_bowl;
    if (champ && teamMap[champ]) {
      counts[champ] = (counts[champ] || 0) + 1;
      totalWithPick++;
    }
  }

  if (totalWithPick === 0) return [];

  const items: ChampionConsensusItem[] = Object.entries(counts).map(([abbr, count]) => {
    const team = teamMap[abbr] || {
      seed: 0,
      conference: "AFC" as const,
      name: abbr,
      abbr,
      nickname: abbr,
    };
    const percentage = Math.round((count / totalWithPick) * 100);
    return {
      team,
      count,
      percentage,
      isEliminated: eliminatedTeams.has(abbr),
    };
  });

  // Sort by count descending, then team name
  items.sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    return a.team.abbr.localeCompare(b.team.abbr);
  });

  return items;
}

export interface UserBracketPool {
  id: string;
  joinCode: string;
  name: string;
  role: "commissioner" | "member";
  isLocked?: boolean;
}

export function generateBracketPoolId(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let result = "";
  for (let i = 0; i < 5; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

export function extractBracketCode(input: string): string {
  if (!input || typeof input !== "string") return "";
  let clean = input.trim();

  // 1. Check for ?id= or &id= anywhere
  const idMatch = clean.match(/[?&]id=([A-Za-z0-9_-]+)/i);
  if (idMatch && idMatch[1]) {
    return idMatch[1].replace(/^bracket-/i, "").toUpperCase().trim();
  }

  // 2. Try URL parsing
  try {
    const hasProtocol = /^[a-zA-Z]+:\/\//.test(clean);
    const url = new URL(hasProtocol ? clean : `https://${clean}`);
    const idFromQuery = url.searchParams.get("id");
    if (idFromQuery) {
      return idFromQuery.replace(/^bracket-/i, "").toUpperCase().trim();
    }
    const pathParts = url.pathname.split("/").filter(Boolean);
    const lastPart = pathParts.pop();
    if (lastPart && lastPart.toLowerCase() !== "bracket") {
      return lastPart.replace(/^bracket-/i, "").toUpperCase().trim();
    }
  } catch {
    // Ignore URL parse failure
  }

  // 3. Strip any URL/path or query artifacts
  if (clean.includes("/")) {
    clean = clean.split("/").filter(Boolean).pop() || clean;
  }
  clean = clean.split("?")[0].split("&")[0];

  return clean.replace(/^bracket-/i, "").toUpperCase().trim();
}

