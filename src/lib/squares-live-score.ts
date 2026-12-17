import type FirebaseFirestore from "firebase-admin/firestore";
import { resolveTeamAbbr, isTeamMatch, NFL_ABBR_MAP, teamConference } from "@/lib/nfl-teams";
import type { SquaresBoardState } from "@/lib/squares-validation";

export interface CompetitorParsed {
  id: string;
  name: string;
  displayName: string;
  abbreviation: string;
  logo: string;
  score: number;
  linescores: number[];
  homeAway: "home" | "away";
}

export interface ParsedGame {
  id: string;
  name: string;
  shortName: string;
  date: string;
  status: {
    state: "pre" | "in" | "post";
    detail: string;
    shortDetail: string;
    completed: boolean;
    period: number;
    clock: string;
  };
  homeTeam: CompetitorParsed;
  awayTeam: CompetitorParsed;
}

export interface QuarterScoreEntry {
  top: number | null;
  left: number | null;
  completed: boolean;
}

export interface MatchedSquaresGame {
  id: string;
  name: string;
  shortName: string;
  date: string;
  status: ParsedGame["status"];
  homeTeam: CompetitorParsed;
  awayTeam: CompetitorParsed;
  topTeam: {
    name: string;
    abbreviation: string;
    score: number;
    linescores: number[];
    isHome: boolean;
  };
  leftTeam: {
    name: string;
    abbreviation: string;
    score: number;
    linescores: number[];
    isHome: boolean;
  };
  quarters: {
    q1: QuarterScoreEntry;
    q2: QuarterScoreEntry;
    q3: QuarterScoreEntry;
    final: QuarterScoreEntry;
  };
}

interface EspnCompetitor {
  homeAway?: "home" | "away";
  score?: number | string;
  linescores?: Array<{ value?: number; displayValue?: string }>;
  team?: {
    id?: string;
    name?: string;
    displayName?: string;
    abbreviation?: string;
    logo?: string;
  };
}

interface EspnEvent {
  id: string;
  name?: string;
  shortName?: string;
  date: string;
  competitions?: Array<{
    competitors?: EspnCompetitor[];
    status?: {
      type?: {
        state?: "pre" | "in" | "post";
        detail?: string;
        shortDetail?: string;
        completed?: boolean;
      };
      period?: number;
      displayClock?: string;
    };
  }>;
}

const SCOREBOARD_CACHE_TTL_MS = 15_000;
let cachedParsedGames: { games: ParsedGame[]; expiresAt: number } | null = null;

function parseCompetitor(comp: EspnCompetitor): CompetitorParsed {
  const linescores: number[] = Array.isArray(comp?.linescores)
    ? comp.linescores.map((l) =>
        typeof l?.value === "number" ? l.value : parseInt(l?.displayValue || "0", 10) || 0
      )
    : [];

  const rawScore = comp?.score;
  const score =
    typeof rawScore === "number" ? rawScore : parseInt(String(rawScore || "0"), 10) || 0;
  const abbr = comp?.team?.abbreviation || resolveTeamAbbr(comp?.team?.name) || "NFL";

  return {
    id: comp?.team?.id || "",
    name: comp?.team?.name || comp?.team?.displayName || "Team",
    displayName: comp?.team?.displayName || comp?.team?.name || "Team",
    abbreviation: abbr,
    logo:
      comp?.team?.logo ||
      `https://static.www.nfl.com/image/upload/v1/league/api/clubs/logos/${abbr}.svg`,
    score,
    linescores,
    homeAway: comp?.homeAway || "home",
  };
}

function parseEvent(event: EspnEvent): ParsedGame | null {
  const comp = event?.competitions?.[0];
  if (!comp) return null;

  const rawHome = comp.competitors?.find((c) => c.homeAway === "home");
  const rawAway = comp.competitors?.find((c) => c.homeAway === "away");
  if (!rawHome || !rawAway) return null;

  const rawStatus = comp.status;
  const status = {
    state: (rawStatus?.type?.state || "pre") as "pre" | "in" | "post",
    detail: rawStatus?.type?.detail || "Scheduled",
    shortDetail: rawStatus?.type?.shortDetail || "",
    completed: Boolean(rawStatus?.type?.completed),
    period: typeof rawStatus?.period === "number" ? rawStatus.period : 0,
    clock: rawStatus?.displayClock || "0:00",
  };

  return {
    id: event.id,
    name: event.name || `${rawAway.team?.name} at ${rawHome.team?.name}`,
    shortName: event.shortName || `${rawAway.team?.abbreviation} @ ${rawHome.team?.abbreviation}`,
    date: event.date,
    status,
    homeTeam: parseCompetitor(rawHome),
    awayTeam: parseCompetitor(rawAway),
  };
}

async function fetchCurrentScoreboardGames(): Promise<ParsedGame[]> {
  const now = Date.now();
  if (cachedParsedGames && now < cachedParsedGames.expiresAt) {
    return cachedParsedGames.games;
  }

  let events: EspnEvent[] = [];
  try {
    const res = await fetch(
      "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard",
      {
        cache: "no-store",
        headers: { Accept: "application/json" },
      }
    );
    if (res.ok) {
      const data = await res.json();
      events = Array.isArray(data?.events) ? data.events : [];
    }
  } catch (e) {
    console.error("Failed to fetch ESPN current scoreboard:", e);
  }

  // Fallback to the Super Bowl. ESPN's postseason week 5 is the Super Bowl and week 4 is the
  // Pro Bowl (AFC vs NFC), so try 5 first and never settle for an all-star game.
  const isRealNflGame = (ev: EspnEvent) => {
    const comps = ev?.competitions?.[0]?.competitors ?? [];
    return (
      comps.length === 2 &&
      comps.every((c) => Boolean(NFL_ABBR_MAP[String(c?.team?.abbreviation || "").toUpperCase()]))
    );
  };
  if (events.length === 0) {
    for (const sbWeek of [5, 4]) {
      try {
        const resPost = await fetch(
          `https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?seasontype=3&week=${sbWeek}`,
          { cache: "no-store", headers: { Accept: "application/json" } }
        );
        if (resPost.ok) {
          const postData = await resPost.json();
          const postEvents: EspnEvent[] = (Array.isArray(postData?.events) ? postData.events : []).filter(
            isRealNflGame
          );
          if (postEvents.length > 0) {
            events = postEvents;
            break;
          }
        }
      } catch (e) {
        console.error(`Failed to fetch ESPN postseason week ${sbWeek} scoreboard:`, e);
      }
    }
  }

  const parsedGames = events
    .map(parseEvent)
    .filter((g): g is ParsedGame => g !== null);

  cachedParsedGames = { games: parsedGames, expiresAt: now + SCOREBOARD_CACHE_TTL_MS };
  return parsedGames;
}

/** Team names a board uses when it is made for the Super Bowl before the teams are known. */
export const SUPER_BOWL_TBD_TOP = "AFC Champion";
export const SUPER_BOWL_TBD_LEFT = "NFC Champion";

export function isSuperBowlTbdBoard(topTeam?: string, leftTeam?: string): boolean {
  return (
    (topTeam || "").trim().toLowerCase() === SUPER_BOWL_TBD_TOP.toLowerCase() &&
    (leftTeam || "").trim().toLowerCase() === SUPER_BOWL_TBD_LEFT.toLowerCase()
  );
}

let cachedSuperBowl: { game: ParsedGame | null; expiresAt: number } | null = null;

/** The Super Bowl (ESPN postseason week 5) once ESPN lists it with two real teams, else null. */
async function fetchSuperBowlGame(): Promise<ParsedGame | null> {
  const now = Date.now();
  if (cachedSuperBowl && now < cachedSuperBowl.expiresAt) return cachedSuperBowl.game;
  let game: ParsedGame | null = null;
  try {
    const res = await fetch(
      "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?seasontype=3&week=5",
      { cache: "no-store", headers: { Accept: "application/json" } }
    );
    if (res.ok) {
      const data = await res.json();
      const events: EspnEvent[] = Array.isArray(data?.events) ? data.events : [];
      for (const ev of events) {
        const parsed = parseEvent(ev);
        const homeConf = parsed ? teamConference(parsed.homeTeam.abbreviation) : null;
        const awayConf = parsed ? teamConference(parsed.awayTeam.abbreviation) : null;
        if (parsed && homeConf && awayConf && homeConf !== awayConf) {
          game = parsed;
          break;
        }
      }
    }
  } catch (e) {
    console.error("Failed to fetch ESPN Super Bowl scoreboard:", e);
  }
  cachedSuperBowl = { game, expiresAt: now + SCOREBOARD_CACHE_TTL_MS };
  return game;
}

export async function resolveSquaresLiveScore({
  topTeamQuery = "",
  leftTeamQuery = "",
  requestedGameId = "",
}: {
  topTeamQuery?: string;
  leftTeamQuery?: string;
  requestedGameId?: string;
}) {
  const parsedGames = await fetchCurrentScoreboardGames();

  let matched: ParsedGame | undefined;

  // A board made before the Super Bowl teams were known follows the Super Bowl itself,
  // with the AFC champion across the top and the NFC champion down the side
  const superBowlTbd = isSuperBowlTbdBoard(topTeamQuery, leftTeamQuery);
  if (superBowlTbd) {
    matched = (await fetchSuperBowlGame()) ?? undefined;
  }

  if (!superBowlTbd && requestedGameId) {
    matched = parsedGames.find((g) => g.id === requestedGameId);
  }

  // (A Super Bowl board never falls back to name matching: "AFC"/"NFC" would match the Pro Bowl)
  if (!superBowlTbd && !matched && topTeamQuery && leftTeamQuery) {
    matched = parsedGames.find(
      (g) =>
        (isTeamMatch(g.homeTeam.displayName, topTeamQuery) &&
          isTeamMatch(g.awayTeam.displayName, leftTeamQuery)) ||
        (isTeamMatch(g.awayTeam.displayName, topTeamQuery) &&
          isTeamMatch(g.homeTeam.displayName, leftTeamQuery)) ||
        (isTeamMatch(g.homeTeam.abbreviation, topTeamQuery) &&
          isTeamMatch(g.awayTeam.abbreviation, leftTeamQuery)) ||
        (isTeamMatch(g.awayTeam.abbreviation, topTeamQuery) &&
          isTeamMatch(g.homeTeam.abbreviation, leftTeamQuery))
    );
  }

  let singleTeamMatched: ParsedGame | undefined;
  if (!superBowlTbd && !matched && (topTeamQuery || leftTeamQuery)) {
    singleTeamMatched = parsedGames.find(
      (g) =>
        isTeamMatch(g.homeTeam.displayName, topTeamQuery) ||
        isTeamMatch(g.awayTeam.displayName, topTeamQuery) ||
        isTeamMatch(g.homeTeam.displayName, leftTeamQuery) ||
        isTeamMatch(g.awayTeam.displayName, leftTeamQuery)
    );
  }

  let gamePayload: MatchedSquaresGame | null = null;
  if (matched) {
    const g = matched;
    const isTopHome = superBowlTbd
      ? teamConference(g.homeTeam.abbreviation) === "AFC"
      : isTeamMatch(g.homeTeam.displayName, topTeamQuery) ||
        isTeamMatch(g.homeTeam.abbreviation, topTeamQuery);

    const topCompetitor = isTopHome ? g.homeTeam : g.awayTeam;
    const leftCompetitor = isTopHome ? g.awayTeam : g.homeTeam;

    // ESPN reports "End of 1st Quarter" / "End of 3rd Quarter" while period is still 1 / 3
    const detailLower = g.status.detail.toLowerCase();
    const isEndOf = (ordinal: string) => detailLower.includes(`end of ${ordinal}`);

    const hasQ1Ended =
      (g.status.period > 1 || g.status.completed || isEndOf("1st")) &&
      topCompetitor.linescores.length >= 1 &&
      leftCompetitor.linescores.length >= 1;
    const q1Top = hasQ1Ended ? topCompetitor.linescores[0] : null;
    const q1Left = hasQ1Ended ? leftCompetitor.linescores[0] : null;

    const hasQ2Ended =
      (g.status.period > 2 ||
        detailLower.includes("half") ||
        isEndOf("2nd") ||
        g.status.completed) &&
      topCompetitor.linescores.length >= 2 &&
      leftCompetitor.linescores.length >= 2;
    const q2Top = hasQ2Ended
      ? topCompetitor.linescores[0] + topCompetitor.linescores[1]
      : null;
    const q2Left = hasQ2Ended
      ? leftCompetitor.linescores[0] + leftCompetitor.linescores[1]
      : null;

    const hasQ3Ended =
      (g.status.period > 3 || g.status.completed || isEndOf("3rd")) &&
      topCompetitor.linescores.length >= 3 &&
      leftCompetitor.linescores.length >= 3;
    const q3Top = hasQ3Ended
      ? topCompetitor.linescores[0] + topCompetitor.linescores[1] + topCompetitor.linescores[2]
      : null;
    const q3Left = hasQ3Ended
      ? leftCompetitor.linescores[0] + leftCompetitor.linescores[1] + leftCompetitor.linescores[2]
      : null;

    const hasFinalEnded = g.status.completed || g.status.state === "post";
    const finalTop = hasFinalEnded ? topCompetitor.score : null;
    const finalLeft = hasFinalEnded ? leftCompetitor.score : null;

    gamePayload = {
      id: g.id,
      name: g.name,
      shortName: g.shortName,
      date: g.date,
      status: g.status,
      homeTeam: g.homeTeam,
      awayTeam: g.awayTeam,
      topTeam: {
        name: topCompetitor.displayName,
        abbreviation: topCompetitor.abbreviation,
        score: topCompetitor.score,
        linescores: topCompetitor.linescores,
        isHome: isTopHome,
      },
      leftTeam: {
        name: leftCompetitor.displayName,
        abbreviation: leftCompetitor.abbreviation,
        score: leftCompetitor.score,
        linescores: leftCompetitor.linescores,
        isHome: !isTopHome,
      },
      quarters: {
        q1: { top: q1Top, left: q1Left, completed: hasQ1Ended },
        q2: { top: q2Top, left: q2Left, completed: hasQ2Ended },
        q3: { top: q3Top, left: q3Left, completed: hasQ3Ended },
        final: { top: finalTop, left: finalLeft, completed: hasFinalEnded },
      },
    };
  }

  const availableGames = parsedGames.map((g) => ({
    id: g.id,
    name: g.name,
    shortName: g.shortName,
    status: g.status.shortDetail || g.status.detail,
    state: g.status.state,
    homeTeam: g.homeTeam.displayName,
    homeAbbr: g.homeTeam.abbreviation,
    homeScore: g.homeTeam.score,
    awayTeam: g.awayTeam.displayName,
    awayAbbr: g.awayTeam.abbreviation,
    awayScore: g.awayTeam.score,
    date: g.date,
  }));

  return {
    gameFound: Boolean(gamePayload),
    matchedGame: gamePayload,
    suggestedGame: singleTeamMatched
      ? {
          id: singleTeamMatched.id,
          name: singleTeamMatched.name,
          shortName: singleTeamMatched.shortName,
          status: singleTeamMatched.status.detail,
          homeTeam: singleTeamMatched.homeTeam.displayName,
          awayTeam: singleTeamMatched.awayTeam.displayName,
        }
      : null,
    availableGames,
  };
}

export function applyLiveQuartersToBoard(
  board: SquaresBoardState,
  matchedGame: MatchedSquaresGame | null
): { board: SquaresBoardState; changed: boolean } {
  if (board.autoSyncScores === false || !matchedGame?.quarters) {
    return { board, changed: false };
  }

  const q = matchedGame.quarters;
  let changed = false;
  const nextBoard: SquaresBoardState = {
    ...board,
    q1Score: { ...board.q1Score },
    q2Score: { ...board.q2Score },
    q3Score: { ...board.q3Score },
    finalScore: { ...board.finalScore },
  };

  const slots: Array<{ key: "q1Score" | "q2Score" | "q3Score" | "finalScore"; entry?: QuarterScoreEntry }> = [
    { key: "q1Score", entry: q.q1 },
    { key: "q2Score", entry: q.q2 },
    { key: "q3Score", entry: q.q3 },
    { key: "finalScore", entry: q.final },
  ];

  for (const { key, entry } of slots) {
    if (entry?.completed && entry.top !== null && entry.left !== null) {
      const topStr = String(entry.top);
      const leftStr = String(entry.left);
      if (nextBoard[key].top !== topStr || nextBoard[key].left !== leftStr) {
        nextBoard[key] = { top: topStr, left: leftStr };
        changed = true;
      }
    }
  }

  return { board: changed ? nextBoard : board, changed };
}

export async function lookupSquaresPoolDoc(
  db: FirebaseFirestore.Firestore,
  rawPoolId: string
): Promise<{
  poolId: string;
  docSnap: FirebaseFirestore.DocumentSnapshot;
} | null> {
  let poolId = (rawPoolId || "").trim();
  if (!poolId) return null;

  let docSnap = await db.collection("squares_pools").doc(poolId).get();
  if (!docSnap.exists) {
    const altId = poolId === poolId.toUpperCase() ? poolId.toLowerCase() : poolId.toUpperCase();
    const altSnap = await db.collection("squares_pools").doc(altId).get();
    if (altSnap.exists) {
      docSnap = altSnap;
      poolId = altId;
    } else if (!poolId.toLowerCase().startsWith("sb-")) {
      const legacyId = `sb-${poolId.toLowerCase()}`;
      const legacySnap = await db.collection("squares_pools").doc(legacyId).get();
      if (legacySnap.exists) {
        docSnap = legacySnap;
        poolId = legacyId;
      }
    }
  }

  if (!docSnap.exists) return null;
  return { poolId, docSnap };
}
