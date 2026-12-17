import { assertNotBannedFromPool } from "@/lib/server-auth";
import {
  rankBracketParticipants,
  sanitizeBracketLeaderboardForCaller,
  resolveBracketMatchups,
  isPlayoffFieldSet,
  extractActualWinners,
  BracketParticipant,
  BracketPool,
  BracketGameId,
  SimulationResults,
  DEFAULT_ROUND_POINTS,
  PlayoffSeeds,
  PlayoffTeam,
  AFC_SEEDS,
  NFC_SEEDS,
  NFL_TEAM_META,
} from "@/lib/playoff-bracket";
import { resolveTeamAbbr } from "@/lib/nfl-teams";

// First NFL 2026-27 Wild Card weekend game (Sat Jan 16, 2027 4:30 PM EST)
export const DEFAULT_BRACKET_LOCK_TIME = "2027-01-16T21:30:00.000Z";
const MIN_VALID_PLAYOFF_LOCK_MS = new Date("2027-01-14T00:00:00.000Z").getTime();

export interface LivePlayoffSnapshot {
  results: SimulationResults;
  firstKickoffIso: string | null;
  anyGameStarted: boolean;
  /** Wild Card games ESPN lists with real teams so far, as [home, away]. */
  wildCardPairs: Array<[string, string]>;
}

const LIVE_RESULTS_TTL_MS = 60_000;
const cachedLiveResults = new Map<string, { data: LivePlayoffSnapshot; expiresAt: number }>();

let cachedLiveSeeds: { seeds: PlayoffSeeds; expiresAt: number } | null = null;

export async function fetchLivePlayoffSeeds(): Promise<PlayoffSeeds> {
  const now = Date.now();
  if (cachedLiveSeeds && now < cachedLiveSeeds.expiresAt) {
    return cachedLiveSeeds.seeds;
  }

  try {
    const res = await fetch(
      "https://site.web.api.espn.com/apis/v2/sports/football/nfl/standings?type=0&level=2",
      {
        next: { revalidate: 300 },
        headers: { Accept: "application/json" },
      }
    );

    if (res.ok) {
      const data = await res.json();
      const afc: PlayoffTeam[] = [];
      const nfc: PlayoffTeam[] = [];

      for (const child of data.children || []) {
        const confAbbr = String(child.abbreviation || "").toUpperCase();
        if (confAbbr !== "AFC" && confAbbr !== "NFC") continue;

        const entries = child.standings?.entries || [];
        const parsed: Array<{ seed: number; abbr: string; name: string; nickname: string; record?: string }> = [];

        for (const entry of entries) {
          const seedStat = entry.stats?.find(
            (s: { name?: string; type?: string }) => s.name === "playoffSeed" || s.type === "playoffseed"
          );
          const recordStat = entry.stats?.find(
            (s: { name?: string; type?: string }) => s.name === "overall" || s.type === "total"
          );
          const rawSeed = Number(seedStat?.value);
          if (!rawSeed || rawSeed < 1 || rawSeed > 16) continue;

          const rawAbbr = entry.team?.abbreviation || entry.team?.displayName || "";
          const abbr = resolveTeamAbbr(rawAbbr);
          const meta = NFL_TEAM_META[abbr];

          parsed.push({
            seed: rawSeed,
            abbr,
            name: meta?.name || entry.team?.displayName || abbr,
            nickname: meta?.nickname || entry.team?.shortDisplayName || abbr,
            record: typeof recordStat?.displayValue === "string" ? recordStat.displayValue : undefined,
          });
        }

        parsed.sort((a, b) => a.seed - b.seed);
        const top7 = parsed.slice(0, 7).map((item, idx) => ({
          seed: idx + 1,
          conference: confAbbr as "AFC" | "NFC",
          name: item.name,
          abbr: item.abbr,
          nickname: item.nickname,
          record: item.record,
        }));

        if (confAbbr === "AFC") {
          afc.push(...top7);
        } else {
          nfc.push(...top7);
        }
      }

      if (afc.length === 7 && nfc.length === 7) {
        const seeds: PlayoffSeeds = {
          afc,
          nfc,
          updatedAt: new Date().toISOString(),
          source: "live",
        };
        cachedLiveSeeds = { seeds, expiresAt: now + 5 * 60_000 };
        return seeds;
      }
    }
  } catch (err) {
    console.warn("Failed to fetch live ESPN playoff seeds, using fallback:", err);
  }

  return {
    afc: AFC_SEEDS,
    nfc: NFC_SEEDS,
    updatedAt: new Date().toISOString(),
    source: "fallback",
  };
}

export function resolveBracketLockTime(
  storedLockTime?: string,
  dynamicFirstKickoffIso?: string | null
): string {
  if (dynamicFirstKickoffIso) {
    const dynDate = new Date(dynamicFirstKickoffIso);
    if (!isNaN(dynDate.getTime()) && dynDate.getTime() >= MIN_VALID_PLAYOFF_LOCK_MS) {
      return dynDate.toISOString();
    }
  }
  if (!storedLockTime) return DEFAULT_BRACKET_LOCK_TIME;
  const d = new Date(storedLockTime);
  if (isNaN(d.getTime()) || d.getTime() < MIN_VALID_PLAYOFF_LOCK_MS) {
    return DEFAULT_BRACKET_LOCK_TIME;
  }
  return storedLockTime;
}

/**
 * Fetch real NFL postseason (seasontype=3) schedule and completed game scores from ESPN,
 * mapping them chronologically onto the 13 bracket slots with reseeding preserved.
 */
export async function fetchLivePlayoffResults(
  seeds: PlayoffSeeds,
  seasonYear = 2026
): Promise<LivePlayoffSnapshot> {
  const cacheKey = `${seasonYear}:${seeds.afc.map((t) => t.abbr).join(",")}:${seeds.nfc.map((t) => t.abbr).join(",")}`;
  const now = Date.now();
  const cached = cachedLiveResults.get(cacheKey);
  if (cached && now < cached.expiresAt) {
    return cached.data;
  }

  interface ParsedEspnGame {
    homeAbbr: string;
    awayAbbr: string;
    homeScore: number;
    awayScore: number;
    winner: string;
  }

  // Bucket 4 is the Super Bowl. ESPN numbers postseason weeks 1 Wild Card, 2 Divisional,
  // 3 Conference, 4 Pro Bowl (AFC vs NFC, skipped below) and 5 Super Bowl, so weeks 4 and 5 both feed it.
  const completedByWeek: Record<number, ParsedEspnGame[]> = { 1: [], 2: [], 3: [], 4: [] };
  let firstKickoffMs: number | null = null;
  let anyGameStarted = false;
  const wildCardPairs: Array<[string, string]> = [];

  try {
    const weeks = [1, 2, 3, 4, 5];
    const responses = await Promise.all(
      weeks.map(async (week) => {
        try {
          const url = `https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?seasontype=3&week=${week}&dates=${seasonYear}`;
          const res = await fetch(url, { cache: "no-store" });
          if (!res.ok) return { week, events: [] };
          const data = await res.json();
          return { week, events: Array.isArray(data?.events) ? data.events : [] };
        } catch {
          return { week, events: [] };
        }
      })
    );

    for (const { week, events } of responses) {
      for (const event of events) {
        const comp = event?.competitions?.[0];
        const competitors = Array.isArray(comp?.competitors) ? comp.competitors : [];
        const home = competitors.find((c: { homeAway?: string }) => c.homeAway === "home");
        const away = competitors.find((c: { homeAway?: string }) => c.homeAway === "away");

        const rawHome = home?.team?.abbreviation;
        const rawAway = away?.team?.abbreviation;
        const homeAbbr = rawHome ? resolveTeamAbbr(rawHome) : "";
        const awayAbbr = rawAway ? resolveTeamAbbr(rawAway) : "";

        const hasValidTeams = Boolean(
          homeAbbr &&
          awayAbbr &&
          homeAbbr !== awayAbbr &&
          NFL_TEAM_META[homeAbbr] &&
          NFL_TEAM_META[awayAbbr]
        );
        if (!hasValidTeams) {
          continue;
        }

        if (week === 1) {
          wildCardPairs.push([homeAbbr, awayAbbr]);
        }

        const eventMs = event?.date ? new Date(event.date).getTime() : NaN;
        if (week === 1 && !isNaN(eventMs)) {
          if (firstKickoffMs === null || eventMs < firstKickoffMs) {
            firstKickoffMs = eventMs;
          }
        }

        const statusType = comp?.status?.type || event?.status?.type;
        const state = statusType?.state;
        const isCompleted = Boolean(statusType?.completed) || state === "post";

        if (state === "in" || isCompleted || (!isNaN(eventMs) && now >= eventMs)) {
          anyGameStarted = true;
        }

        if (!isCompleted) {
          continue;
        }

        const homeScore = Number(home?.score ?? 0);
        const awayScore = Number(away?.score ?? 0);
        let winner = "";
        if (home?.winner === true) winner = homeAbbr;
        else if (away?.winner === true) winner = awayAbbr;
        else if (homeScore > awayScore) winner = homeAbbr;
        else if (awayScore > homeScore) winner = awayAbbr;

        if (winner) {
          completedByWeek[Math.min(week, 4)].push({
            homeAbbr,
            awayAbbr,
            homeScore,
            awayScore,
            winner,
          });
        }
      }
    }
  } catch (err) {
    console.warn("Failed to fetch live ESPN playoff results:", err);
  }

  const results: SimulationResults = {};
  const roundWeeks: Array<{ week: number; gameIds: BracketGameId[] }> = [
    { week: 1, gameIds: ["afc_wc_1", "afc_wc_2", "afc_wc_3", "nfc_wc_1", "nfc_wc_2", "nfc_wc_3"] },
    { week: 2, gameIds: ["afc_div_1", "afc_div_2", "nfc_div_1", "nfc_div_2"] },
    { week: 3, gameIds: ["afc_champ", "nfc_champ"] },
    { week: 4, gameIds: ["super_bowl"] },
  ];

  for (const { week, gameIds } of roundWeeks) {
    const weekEvents = completedByWeek[week] || [];
    if (weekEvents.length === 0) continue;

    const matchups = resolveBracketMatchups(extractActualWinners(results), seeds);
    for (const gid of gameIds) {
      const slot = matchups[gid];
      if (!slot?.homeTeam || !slot?.awayTeam) continue;

      const expectedHome = slot.homeTeam.abbr;
      const expectedAway = slot.awayTeam.abbr;
      const matched = weekEvents.find(
        (ev) =>
          (ev.homeAbbr === expectedHome && ev.awayAbbr === expectedAway) ||
          (ev.homeAbbr === expectedAway && ev.awayAbbr === expectedHome)
      );
      if (!matched) continue;

      const homeScore = matched.homeAbbr === expectedHome ? matched.homeScore : matched.awayScore;
      const awayScore = matched.awayAbbr === expectedAway ? matched.awayScore : matched.homeScore;

      results[gid] = {
        winner: matched.winner,
        homeTeam: expectedHome,
        awayTeam: expectedAway,
        homeScore,
        awayScore,
        isCompleted: true,
      };
    }
  }

  const snapshot: LivePlayoffSnapshot = {
    results,
    firstKickoffIso: firstKickoffMs !== null ? new Date(firstKickoffMs).toISOString() : null,
    anyGameStarted,
    wildCardPairs,
  };
  cachedLiveResults.set(cacheKey, { data: snapshot, expiresAt: now + LIVE_RESULTS_TTL_MS });
  return snapshot;
}

export async function loadBracketPoolPayload(
  db: FirebaseFirestore.Firestore,
  cleanId: string,
  caller: { uid: string; email?: string } | null
) {
  let poolDoc = await db.collection("bracket_pools").doc(cleanId).get();
  if (!poolDoc.exists) {
    const qSnap = await db
      .collection("bracket_pools")
      .where("joinCode", "==", cleanId)
      .limit(1)
      .get();
    if (!qSnap.empty) {
      poolDoc = qSnap.docs[0];
    }
  }

  if (!poolDoc.exists) {
    return null;
  }

  const poolData = poolDoc.data() as BracketPool;
  assertNotBannedFromPool(poolData, caller?.uid, "bracket");
  const poolId = poolDoc.id;
  const storedResults = poolData.results || {};
  const isOwner = caller ? caller.uid === poolData.creatorUserId : false;

  const membersSnap = await db
    .collection("bracket_memberships")
    .where("poolId", "==", poolId)
    .get();

  const userIds = Array.from(
    new Set(membersSnap.docs.map((d) => d.data().userId).filter(Boolean))
  );
  const [userDocs, liveSeeds] = await Promise.all([
    userIds.length > 0
      ? Promise.all(
          userIds.map((uid) => db.collection("users").doc(uid).get().catch(() => null))
        )
      : Promise.resolve([]),
    fetchLivePlayoffSeeds(),
  ]);

  const hasFullSeeds = (s?: PlayoffSeeds | null): s is PlayoffSeeds =>
    s?.afc?.length === 7 && s?.nfc?.length === 7;

  // Simulation has been removed. A pool still carrying old simulated state is treated as never
  // simulated: its fake results, lock and seeds are discarded and replaced with real ESPN data.
  const hasLegacySimulation = Boolean(poolData.isSimulated);
  const storedRealResults: SimulationResults = hasLegacySimulation ? {} : storedResults;
  const poolRealLocked = Boolean(poolData.isLocked) && !hasLegacySimulation;

  // Seeds frozen when the real tournament locked. The hard-coded placeholder seeds used when
  // ESPN standings were unreachable are never trusted here.
  const frozenRealSeeds =
    poolRealLocked && hasFullSeeds(poolData.seeds) && poolData.seeds.source !== "fallback"
      ? poolData.seeds
      : null;
  const seedsToEvaluate: PlayoffSeeds = frozenRealSeeds ?? liveSeeds;

  const livePlayoff = await fetchLivePlayoffResults(seedsToEvaluate);
  const lockTime = resolveBracketLockTime(poolData.lockTime, livePlayoff.firstKickoffIso);
  const lockTimePassed = Date.now() >= new Date(lockTime).getTime();

  const activeResults: SimulationResults = { ...storedRealResults, ...livePlayoff.results };

  const resultsChanged =
    hasLegacySimulation || JSON.stringify(activeResults) !== JSON.stringify(storedResults);

  const hasCompletedResults = Object.values(activeResults).some((r) => r?.isCompleted);

  const realTournamentLocked = Boolean(
    livePlayoff.anyGameStarted || lockTimePassed || hasCompletedResults || poolRealLocked
  );

  const activeSeeds: PlayoffSeeds = seedsToEvaluate;
  const canFreezeSeeds = activeSeeds.source !== "fallback";

  const isAutoLocked = realTournamentLocked;
  // Picks open only once the real Wild Card matchups are known (after Week 18)
  const fieldSet = realTournamentLocked || isPlayoffFieldSet(activeSeeds, livePlayoff.wildCardPairs);

  const userMap = new Map<string, { name?: string; username?: string; avatarColor?: string }>();
  userDocs.forEach((uDoc) => {
    if (uDoc && uDoc.exists) {
      const u = uDoc.data();
      userMap.set(uDoc.id, {
        name: u?.name,
        username: u?.username,
        avatarColor: u?.avatarColor,
      });
    }
  });

  const participantMap = new Map<string, BracketParticipant>();
  const docBestScore = new Map<string, number>();
  let userRole: "commissioner" | "member" | "viewer" = "viewer";

  membersSnap.forEach((doc) => {
    const d = doc.data();
    const uid = d.userId || doc.id;
    const uProfile = userMap.get(uid);
    const resolvedName = uProfile?.name || uProfile?.username || d.userName || "Participant";
    const resolvedAvatar = uProfile?.avatarColor || d.userAvatar || "bg-emerald-600";
    const p: BracketParticipant = {
      id: uid,
      userId: uid,
      userName: resolvedName,
      userAvatar: resolvedAvatar,
      picks: d.picks || {},
      tiebreaker: d.tiebreaker || undefined,
      score: d.score || 0,
      superBowlWinner: d.picks?.super_bowl || "",
      updatedAt: d.updatedAt || "",
    };

    const existing = participantMap.get(uid);
    if (!existing || (p.updatedAt && (!existing.updatedAt || p.updatedAt > existing.updatedAt))) {
      participantMap.set(uid, p);
    }
    docBestScore.set(doc.id, Number(d.score || 0));

    if (caller && uid === caller.uid) {
      userRole = d.role === "commissioner" || isOwner ? "commissioner" : "member";
    }
  });

  if (caller && isOwner && userRole === "viewer") {
    userRole = "commissioner";
  }

  const rawParticipants = Array.from(participantMap.values());
  const roundPoints = poolData.roundPoints || DEFAULT_ROUND_POINTS;
  const fullLeaderboard = rankBracketParticipants(rawParticipants, activeResults, roundPoints);

  // Persist frozen lock/seeds and newly synced ESPN postseason scores
  const poolNeedsLockFreeze =
    realTournamentLocked &&
    (!poolData.isLocked ||
      hasLegacySimulation ||
      poolData.lockTime !== lockTime ||
      (canFreezeSeeds && activeSeeds !== frozenRealSeeds));

  if (resultsChanged || poolNeedsLockFreeze || (poolData.lockTime && poolData.lockTime !== lockTime)) {
    const poolUpdate: Record<string, unknown> = {
      updatedAt: new Date().toISOString(),
    };
    if (resultsChanged) {
      poolUpdate.results = activeResults;
      if (hasLegacySimulation) {
        poolUpdate.isSimulated = false;
        poolUpdate.simulatedAt = null;
        if (!realTournamentLocked) {
          // The simulation had locked the pool; reopen it until the real kickoff
          poolUpdate.isLocked = false;
          poolUpdate.seeds = null;
        }
      }
    }
    if (realTournamentLocked) {
      poolUpdate.isLocked = true;
      poolUpdate.lockTime = lockTime;
      // Never freeze placeholder seeds: retry with live ESPN seeds on the next load instead
      if (canFreezeSeeds) {
        poolUpdate.seeds = activeSeeds;
      }
    } else if (poolData.lockTime !== lockTime) {
      poolUpdate.lockTime = lockTime;
    }

    const syncWrites: Promise<unknown>[] = [
      db.collection("bracket_pools").doc(poolId).set(poolUpdate, { merge: true }).catch(() => null),
    ];

    const scoreByUid = new Map(fullLeaderboard.map((e) => [e.userId, e.score]));
    membersSnap.forEach((doc) => {
      const d = doc.data();
      const uid = d.userId || doc.id;
      const freshScore = scoreByUid.get(uid);
      if (freshScore !== undefined && freshScore !== docBestScore.get(doc.id)) {
        syncWrites.push(
          doc.ref.update({ score: freshScore }).catch(() => null)
        );
      }
    });

    await Promise.all(syncWrites);
  }

  const currentUserEntry = caller
    ? fullLeaderboard.find((e) => e.userId === caller.uid) || null
    : null;
  const leaderboard = sanitizeBracketLeaderboardForCaller(
    fullLeaderboard,
    realTournamentLocked,
    caller?.uid
  );

  let creatorVenmoHandle = poolData.creatorVenmoHandle || poolData.venmoHandle || "";
  if (!creatorVenmoHandle && poolData.creatorUserId) {
    try {
      const creatorDoc = await db.collection("users").doc(poolData.creatorUserId).get();
      if (creatorDoc.exists) {
        const profileVenmo = (creatorDoc.data()?.venmoHandle || "").trim();
        if (profileVenmo) {
          creatorVenmoHandle = profileVenmo;
        }
      }
    } catch {
      // Non-blocking
    }
  }

  return {
    pool: {
      id: poolId,
      joinCode: poolData.joinCode || poolId,
      name: poolData.name || "Playoff Bracket Challenge",
      creatorUserId: poolData.creatorUserId,
      creatorName: poolData.creatorName,
      creatorVenmoHandle: creatorVenmoHandle || undefined,
      isLocked: isAutoLocked,
      fieldSet,
      lockTime,
      results: activeResults,
      roundPoints,
      seeds: activeSeeds,
    },
    seeds: activeSeeds,
    leaderboard,
    currentUserEntry,
    isOwner,
    role: userRole,
  };
}

/**
 * Whether a pool still takes changes, worked out the same way for every write:
 * `locked` once the first playoff game kicks off, `fieldSet` once the real Wild Card
 * matchups are known. Picks need fieldSet && !locked; point values need !locked.
 */
export async function getBracketPoolLockState(poolData: Partial<BracketPool>) {
  const hasFrozenSeeds =
    Boolean(poolData.isLocked) &&
    !poolData.isSimulated &&
    poolData.seeds?.afc?.length === 7 &&
    poolData.seeds?.nfc?.length === 7;
  const seeds: PlayoffSeeds = hasFrozenSeeds && poolData.seeds ? poolData.seeds : await fetchLivePlayoffSeeds();
  const livePlayoff = await fetchLivePlayoffResults(seeds);
  const storedResults: SimulationResults = poolData.isSimulated ? {} : poolData.results || {};
  const lockTime = resolveBracketLockTime(poolData.lockTime, livePlayoff.firstKickoffIso);
  const locked = Boolean(
    livePlayoff.anyGameStarted ||
      Object.values(livePlayoff.results).some((r) => r?.isCompleted) ||
      Object.values(storedResults).some((r) => r?.isCompleted) ||
      Date.now() >= new Date(lockTime).getTime() ||
      (poolData.isLocked && !poolData.isSimulated)
  );
  const fieldSet = locked || isPlayoffFieldSet(seeds, livePlayoff.wildCardPairs);
  return { seeds, livePlayoff, storedResults, lockTime, locked, fieldSet };
}
