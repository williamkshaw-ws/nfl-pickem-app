import { NextResponse } from "next/server";
import type { DocumentData } from "firebase-admin/firestore";
import type { AutoPickPolicy, Game, PastLeagueAutoPickRule, PastSeasonChampion, ScoringUser, UserPicks } from "@/types/nfl";
import {
  requireUser,
  requireMember,
  PoolBanError,
  AccountSuspendedError,
  requireCommissioner,
  adminDb,
  errorResponse,
  isGameLocked,
  HttpError,
} from "@/lib/server-auth";
import { getDatabase, syncWeekFromEspn, detectCurrentWeek, stripOddsFromGames } from "@/lib/storage";
import { hashLeaguePassword } from "@/lib/league-password";
import {
  calculateWeeklyResults,
  calculateSeasonStandings,
  calculateSurvivorStatus,
  resolveSurvivorStartWeek,
  applyAutoPicksToWeekPicks,
} from "@/lib/scoring";
import { normalizeVenmoHandle } from "@/lib/payouts";
import { enforceRateLimit, getClientIp } from "@/lib/rate-limit";
import { computeClinchingAnalysis } from "@/lib/clinching-scenarios";
import { summarizeOverrideChanges, type OverrideLogLike } from "@/lib/override-summary";

// Throttle automatic ESPN sync on page load to at most once every 60 seconds per week
const lastAutoSyncByWeek: Record<number, number> = {};

// In-memory cache of finalized past weeks keyed by `${seasonYear}:${week}` so warm instances skip Firestore reads
const finalizedPastWeeksCache: Record<string, Game[]> = {};

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const ip = getClientIp(request);
    enforceRateLimit(`league_get:${ip}`, 120, 60_000);

    const { id: leagueId } = await params;
    if (!/^[A-Za-z0-9_-]{3,20}$/.test(leagueId)) {
      throw new HttpError(404, "League not found");
    }

    const db = adminDb();

    // Start league-wide reads immediately so they run in parallel with auth/membership checks.
    // Nothing is returned to the caller until access has been resolved below.
    const memPicksPromise = Promise.all([
      db.collection("memberships").where("leagueId", "==", leagueId).get(),
      db.collection("picks").where("leagueId", "==", leagueId).get(),
    ]);
    // Profiles depend only on memberships, so chain them as soon as memberships arrive
    const usersPromise = memPicksPromise.then(async ([memSnapEarly]) => {
      const ids = memSnapEarly.docs.map((doc) => doc.data().userId).filter(Boolean);
      const chunks: string[][] = [];
      for (let i = 0; i < ids.length; i += 30) chunks.push(ids.slice(i, i + 30));
      return Promise.all(chunks.map((chunk) => db.collection("users").where("id", "in", chunk).get()));
    });
    // Prevent unhandled-rejection warnings if we exit early (e.g. 404) before awaiting these
    memPicksPromise.catch(() => {});
    usersPromise.catch(() => {});

    const authHeader = request.headers.get("authorization") || "";
    let caller: { uid: string; email?: string; emailVerified?: boolean } = {
      uid: "guest",
      email: "",
      emailVerified: false,
    };
    let league: DocumentData | null = null;
    let isCommissioner = false;

    if (authHeader.startsWith("Bearer ")) {
      try {
        // Read-only endpoint polled frequently: skip the extra revocation round-trip
        const authedCaller = await requireUser(request, { checkRevoked: false });
        const memberData = await requireMember(leagueId, authedCaller.uid);
        caller = authedCaller;
        league = memberData.league;
        isCommissioner = memberData.isCommissioner;
      } catch (err) {
        // A user banned from this league can't view it, even read-only
        if (err instanceof PoolBanError || err instanceof AccountSuspendedError) throw err;
        // If auth fails or user is not a member, fall back to guest read-only view
      }
    }

    if (!league) {
      const leagueSnap = await db.collection("leagues").doc(leagueId).get();
      if (!leagueSnap.exists) throw new HttpError(404, "League not found");
      league = leagueSnap.data()!;
      isCommissioner = false;
    }

    const url = new URL(request.url);
    const weekParam = url.searchParams.get("week");
    const isPollMode = url.searchParams.get("mode") === "poll";

    const jsonDb = getDatabase();
    const gamesByWeek = jsonDb.gamesByWeek;
    const detectedWeek = detectCurrentWeek(gamesByWeek);

    const rawSettings = league.settings || {};
    // Always default to the detected current NFL week (rolling over every Tuesday)
    const effectiveCurrentWeek = detectedWeek;

    // Keep Firestore settings.currentWeek synced with the Tuesday-detected week
    if (caller.uid !== "guest" && detectedWeek !== (rawSettings.currentWeek || 1)) {
      adminDb().collection("leagues").doc(leagueId).update({
        "settings.currentWeek": detectedWeek,
      }).catch((err) => console.warn("Auto-update currentWeek warning:", err));
    }

    const leagueVenmo = typeof rawSettings.venmoHandle === "string" ? rawSettings.venmoHandle.trim() : "";
    // Fall back to the commissioner's profile Venmo; fetched in parallel and applied before responding
    const commishVenmoPromise: Promise<string> =
      !leagueVenmo && league.commissionerId
        ? db
            .collection("users")
            .doc(league.commissionerId)
            .get()
            .then((commishDoc) => (commishDoc.exists ? (commishDoc.data()?.venmoHandle || "").trim() : ""))
            .catch(() => "")
        : Promise.resolve("");

    // Commissioner override logs (full loads for authenticated members) run in parallel with the rest
    const overrideLogsPromise: Promise<(OverrideLogLike & DocumentData)[]> =
      caller.uid !== "guest" && !isPollMode
        ? db
            .collection("leagues")
            .doc(leagueId)
            .collection("overrideLogs")
            .orderBy("timestamp", "desc")
            .limit(25)
            .get()
            .then((logsSnap) => logsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as OverrideLogLike & DocumentData) })))
            .catch((logErr) => {
              console.warn("Error fetching override logs:", logErr);
              return [];
            })
        : Promise.resolve([]);

    const settings = {
      leagueName: league.name || rawSettings.leagueName || "Untitled League",
      seasonYear: rawSettings.seasonYear || 2026,
      currentWeek: effectiveCurrentWeek,
      lockPolicy: rawSettings.lockPolicy || "game",
      autoPickPolicy: (rawSettings.autoPickPolicy || "none") as "none" | "home" | "away" | "record",
      allowUserAutoPick: rawSettings.allowUserAutoPick !== false,
      autoPickHistory: (Array.isArray(rawSettings.autoPickHistory)
        ? rawSettings.autoPickHistory
        : []) as PastLeagueAutoPickRule[],
      tiebreakerRuleSummary: rawSettings.tiebreakerRuleSummary || "Closest to total points",
      eliminatorEnabled: rawSettings.eliminatorEnabled !== false,
      pickemEnabled: rawSettings.pickemEnabled !== false,
      commissionerId: league.commissionerId,
      // Never expose the actual league password to clients; only flag if one is set
      hasPassword: !!rawSettings.leaguePassword,
      entryFee: typeof rawSettings.entryFee === "number" ? rawSettings.entryFee : 0,
      weeklyFee: typeof rawSettings.weeklyFee === "number" ? rawSettings.weeklyFee : 0,
      seasonFee: typeof rawSettings.seasonFee === "number" ? rawSettings.seasonFee : 0,
      survivorFee: typeof rawSettings.survivorFee === "number" ? rawSettings.survivorFee : 0,
      weeklyStartWeek: typeof rawSettings.weeklyStartWeek === "number" ? rawSettings.weeklyStartWeek : 1,
      venmoHandle: leagueVenmo,
      pastChampions: Array.isArray(rawSettings.pastChampions) ? rawSettings.pastChampions : [],
    };

    const activeWeek = weekParam ? parseInt(weekParam, 10) : settings.currentWeek;
    const now = Date.now();

    // Check if ESPN sync is needed
    const currentWeekGames = gamesByWeek[activeWeek] || [];
    const hasLiveGames = currentWeekGames.some((g) => 
      g.status?.state === "in" || 
      (!g.status?.completed && now >= new Date(g.date).getTime() && now <= new Date(g.date).getTime() + 4.5 * 3600 * 1000)
    );
    const hasPendingGames = currentWeekGames.some((g) => !g.status?.completed);
    const syncThrottle = hasLiveGames ? 20_000 : hasPendingGames ? 60_000 : 300_000;

    if (!lastAutoSyncByWeek[activeWeek] || now - lastAutoSyncByWeek[activeWeek] > syncThrottle) {
      lastAutoSyncByWeek[activeWeek] = now;
      if (hasLiveGames) {
        // Await fresh sync during live games so the response delivers the latest scores immediately
        try {
          const syncRes = await syncWeekFromEspn(activeWeek, settings.seasonYear || 2026);
          if (syncRes.synced && syncRes.games) {
            gamesByWeek[activeWeek] = syncRes.games;
          }
        } catch (syncErr) {
          console.warn("ESPN sync warning:", syncErr);
        }
      } else {
        syncWeekFromEspn(activeWeek, settings.seasonYear || 2026)
          .then(() => {
            if (activeWeek > 1 && !lastAutoSyncByWeek[activeWeek - 1]) {
              syncWeekFromEspn(activeWeek - 1, settings.seasonYear || 2026).catch(() => {});
            }
          })
          .catch((syncErr) => {
            console.warn("Background ESPN sync warning:", syncErr);
          });
      }
    }

    // Ensure all completed past weeks (prior to currentWeek) have finalized games for season standings
    const stalePastWeeks: number[] = [];
    for (let w = 1; w < settings.currentWeek; w++) {
      const pastGames = gamesByWeek[w] || [];
      const isUnfinalized = pastGames.length === 0 || pastGames.some((g) => !g.status?.completed);
      if (isUnfinalized) {
        stalePastWeeks.push(w);
      }
    }

    if (stalePastWeeks.length > 0) {
      const seasonYear = settings.seasonYear || 2026;
      await Promise.all(
        stalePastWeeks.map(async (w) => {
          const cacheKey = `${seasonYear}:${w}`;
          if (finalizedPastWeeksCache[cacheKey]) {
            gamesByWeek[w] = finalizedPastWeeksCache[cacheKey];
            return;
          }

          try {
            // 1. First check if Firestore has finalized games for this past week
            const cachedDoc = await db.collection("system_nfl_games").doc(String(w)).get();
            if (cachedDoc.exists) {
              const cachedGames = cachedDoc.data()?.games;
              if (Array.isArray(cachedGames) && cachedGames.length > 0 && cachedGames.every((g) => g.status?.completed)) {
                const cleanCachedGames = stripOddsFromGames(cachedGames);
                gamesByWeek[w] = cleanCachedGames;
                finalizedPastWeeksCache[cacheKey] = cleanCachedGames;
                return;
              }
            }

            // 2. Otherwise sync from ESPN and persist
            const syncRes = await syncWeekFromEspn(w, seasonYear);
            if (syncRes.synced && syncRes.games?.length > 0) {
              gamesByWeek[w] = syncRes.games;
              if (syncRes.games.every((g) => g.status?.completed)) {
                finalizedPastWeeksCache[cacheKey] = syncRes.games;
              }
              await db
                .collection("system_nfl_games")
                .doc(String(w))
                .set({ week: w, games: syncRes.games, updatedAt: new Date().toISOString() }, { merge: true })
                .catch(() => {});
            }
          } catch (pastSyncErr) {
            console.warn(`Failed to finalize past week ${w} scores:`, pastSyncErr);
          }
        })
      );
    }

    // Memberships, picks and profiles were started at the top of the handler and have been loading in parallel
    const [[memSnap, picksSnap], userSnaps, commishVenmo] = await Promise.all([
      memPicksPromise,
      usersPromise,
      commishVenmoPromise,
    ]);
    if (!settings.venmoHandle && commishVenmo) {
      settings.venmoHandle = commishVenmo;
    }

    const users: (ScoringUser & { username: string })[] = [];
    userSnaps.forEach((userSnap) => {
      userSnap.docs.forEach((doc) => {
        const u = doc.data();
        users.push({
          id: u.id,
          name: u.name || "Unknown",
          username: u.username || "",
          avatarColor: u.avatarColor || "bg-emerald-600",
          autoPickPolicy: u.autoPickPolicy || "default",
          ...(Array.isArray(u.autoPickHistory) ? { autoPickHistory: u.autoPickHistory } : {}),
        });
      });
    });

    const rawAllPicks = picksSnap.docs.map((doc) => doc.data() as UserPicks);

    const availableWeeks = Array.from({ length: 18 }, (_, i) => i + 1);

    const gamesForWeek = gamesByWeek[activeWeek] || [];

    // Tiebreaker game for active week
    const tbGame =
      gamesForWeek.find((g) => g.isTiebreakerGame) ||
      [...gamesForWeek].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];

    const tbLocked = tbGame ? isGameLocked(tbGame, gamesForWeek, settings.lockPolicy, now) : false;

    // Pre-compute Monday Clinching Scenarios server-side using raw unmasked picks
    // so non-commissioners can view accurate Clinching Scenarios on Monday before MNF locks,
    // without exposing other players' raw MNF picks in the Pick Matrix before kickoff.
    const clinchingAnalysisRaw = computeClinchingAnalysis(
      gamesForWeek,
      users,
      rawAllPicks,
      activeWeek
    );
    const clinchingContenderIds = new Set<string>(
      clinchingAnalysisRaw.isEligible
        ? clinchingAnalysisRaw.contenders.map((c) => c.user.id)
        : []
    );
    const clinchingRemainingGameId = clinchingAnalysisRaw.isEligible
      ? clinchingAnalysisRaw.remainingGame?.id
      : undefined;

    // Apply auto-picks for locked Pick'em games in activeWeek if configured
    const effectiveRawAllPicks =
      settings.pickemEnabled !== false
        ? applyAutoPicksToWeekPicks(
            gamesForWeek,
            users,
            rawAllPicks,
            activeWeek,
            settings.autoPickPolicy,
            settings.lockPolicy,
            now,
            settings.allowUserAutoPick,
            settings.autoPickHistory
          )
        : rawAllPicks;

    // Mask picks for unlocked games and tiebreakers so other players cannot spy before kickoff
    const allPicks = effectiveRawAllPicks.map((p) => {
      if (p.userId === caller.uid) return p;
      if (isCommissioner) return p;

      const gamesForThisWeek = gamesByWeek[p.week] || [];

      // If all games in a past week are already completed/locked, return full record
      const allThisWeekLocked =
        gamesForThisWeek.length > 0 &&
        gamesForThisWeek.every((g) => isGameLocked(g, gamesForThisWeek, settings.lockPolicy, now));
      if (p.week < settings.currentWeek && allThisWeekLocked) {
        return p;
      }

      const isActiveClinchingContender =
        p.week === activeWeek &&
        clinchingAnalysisRaw.isEligible &&
        clinchingContenderIds.has(p.userId);

      const maskedPicks: Record<string, string> = {};
      if (p.picks && typeof p.picks === "object") {
        for (const [gameId, pickedTeamId] of Object.entries(p.picks)) {
          if (!pickedTeamId) continue;
          const game = gamesForThisWeek.find((g) => g.id === gameId);
          if (
            (game && isGameLocked(game, gamesForThisWeek, settings.lockPolicy, now)) ||
            (isActiveClinchingContender && gameId === clinchingRemainingGameId)
          ) {
            maskedPicks[gameId] = pickedTeamId as string;
          } else {
            maskedPicks[gameId] = "HIDDEN";
          }
        }
      }

      const thisTbGame =
        gamesForThisWeek.find((g) => g.isTiebreakerGame) ||
        [...gamesForThisWeek].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];
      const thisTbLocked = thisTbGame ? isGameLocked(thisTbGame, gamesForThisWeek, settings.lockPolicy, now) : false;
      const maskedTb =
        thisTbLocked || isActiveClinchingContender
          ? p.tiebreaker
          : p.tiebreaker
          ? { isHidden: true, totalScore: 0, homeScore: 0, awayScore: 0 }
          : undefined;

      let maskedElim: string | undefined = undefined;
      if (p.eliminatorPick) {
        const elimGame = gamesForThisWeek.find(
          (g) => g.homeTeam.id === p.eliminatorPick || g.awayTeam.id === p.eliminatorPick
        );
        if (elimGame && isGameLocked(elimGame, gamesForThisWeek, settings.lockPolicy, now)) {
          maskedElim = p.eliminatorPick;
        } else {
          maskedElim = "HIDDEN";
        }
      }

      return {
        ...p,
        picks: maskedPicks,
        tiebreaker: maskedTb,
        eliminatorPick: maskedElim,
      };
    });

    const isSeasonOver =
      settings.currentWeek > 18 ||
      (settings.currentWeek === 18 && gamesByWeek[18]?.every((g) => g.status.completed));

    // Calculate weekly results and standings using raw picks for accurate scoring
    const weeklyResults = calculateWeeklyResults(
      gamesForWeek,
      users,
      rawAllPicks,
      activeWeek,
      settings.pickemEnabled !== false ? settings.autoPickPolicy : "none",
      settings.lockPolicy,
      now,
      settings.allowUserAutoPick,
      settings.pickemEnabled !== false ? settings.autoPickHistory : []
    );

    // Sanitize weekly results so other players' tiebreakers are not revealed before kickoff
    const sanitizedWeeklyResults = weeklyResults.map((r) => {
      if (r.userId === caller.uid || isCommissioner || tbLocked) {
        return r;
      }
      return {
        ...r,
        tiebreaker: undefined,
        tiebreakerExplanation: undefined,
      };
    });
    const seasonStandings = calculateSeasonStandings(
      gamesByWeek,
      users,
      rawAllPicks,
      settings.pickemEnabled !== false ? settings.autoPickPolicy : "none",
      settings.lockPolicy,
      now,
      settings.allowUserAutoPick,
      settings.pickemEnabled !== false ? settings.autoPickHistory : []
    );

    // Calculate Eliminator / Survivor pool status
    const eliminatorStatus = settings.eliminatorEnabled
      ? calculateSurvivorStatus(
          gamesByWeek,
          users,
          rawAllPicks,
          settings.currentWeek,
          Math.max(activeWeek, settings.currentWeek),
          settings.lockPolicy,
          caller.uid,
          now,
          resolveSurvivorStartWeek(rawSettings, league.createdAt, gamesByWeek)
        )
      : [];

    const activeUserPicks = effectiveRawAllPicks.find(
      (p) => p.userId === caller.uid && p.week === activeWeek
    );

    let overrideLogs: DocumentData[] = [];
    const paidMembers: Record<string, boolean> = {};
    const callerMembership = memSnap.docs.find((d) => d.data().userId === caller.uid)?.data();
    const currentUserPaid = callerMembership?.paid === true;

    if (isCommissioner) {
      memSnap.docs.forEach((doc) => {
        const d = doc.data();
        if (d.userId) {
          paidMembers[d.userId] = d.paid === true;
        }
      });

      const rawLogs = await overrideLogsPromise;
      overrideLogs = rawLogs.map((log) => ({
        ...log,
        changes: summarizeOverrideChanges(log, gamesByWeek[log.week] || [], {
          maskUnlocked: false,
          lockPolicy: settings.lockPolicy,
          now,
        }),
      }));
    } else if (caller.uid !== "guest" && !isPollMode) {
      const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
      const rawLogs = await overrideLogsPromise;
      overrideLogs = rawLogs
        .filter((log) => {
          const ts = new Date(log.timestamp).getTime();
          return Number.isFinite(ts) && now - ts <= sevenDaysMs;
        })
        .map((log) => ({
          id: log.id,
          targetUserId: log.targetUserId,
          week: log.week,
          timestamp: log.timestamp,
          reason: log.reason,
          pickCount: log.newPicks ? Object.keys(log.newPicks).length : 0,
          hasSurvivor: Boolean(log.newEliminatorPick),
          changes: summarizeOverrideChanges(log, gamesByWeek[log.week] || [], {
            maskUnlocked: true,
            lockPolicy: settings.lockPolicy,
            now,
          }),
        }));
    }

    const isGuest = caller.uid === "guest";
    const responseGamesByWeek = { [activeWeek]: gamesForWeek };

    // Only send full pick records for activeWeek; for other weeks only include minimal
    // eliminatorPick metadata on initial/full loads when Survivor is enabled.
    const responseAllPicks = allPicks
      .filter((p) => {
        if (p.week === activeWeek) return true;
        return !isPollMode && settings.eliminatorEnabled && Boolean(p.eliminatorPick);
      })
      .map((p) => {
        if (p.week === activeWeek) return p;
        return {
          id: p.id,
          leagueId: p.leagueId,
          userId: p.userId,
          week: p.week,
          eliminatorPick: p.eliminatorPick,
          picks: {},
        };
      });

    return NextResponse.json({
      settings: isGuest ? { ...settings, venmoHandle: "" } : settings,
      users,
      gamesByWeek: responseGamesByWeek,
      activeWeek,
      currentUserId: caller.uid,
      allPicks: responseAllPicks,
      activeUserPicks,
      weeklyResults: sanitizedWeeklyResults,
      seasonStandings,
      eliminatorStatus,
      availableWeeks,
      isSeasonOver,
      isCommissioner,
      isGuest,
      overrideLogs: isPollMode ? undefined : overrideLogs,
      paidMembers: isCommissioner ? paidMembers : undefined,
      payoutRecords: isCommissioner ? league.payoutRecords || {} : undefined,
      currentUserPaid: isGuest ? undefined : currentUserPaid,
    });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const caller = await requireUser(request);
    const { id: leagueId } = await params;
    await requireCommissioner(leagueId, caller.uid);

    const body = await request.json();
    const db = adminDb();
    const leagueRef = db.collection("leagues").doc(leagueId);

    const docSnap = await leagueRef.get();
    if (!docSnap.exists) throw new HttpError(404, "League not found");

    const currentSettings = docSnap.data()?.settings || {};

    // Whitelist only allowed fields to prevent arbitrary writes
    const allowedFields = [
      "leagueName",
      "seasonYear",
      "currentWeek",
      "lockPolicy",
      "autoPickPolicy",
      "allowUserAutoPick",
      "tiebreakerRuleSummary",
      "pickemEnabled",
      "eliminatorEnabled",
      "leaguePassword",
      "entryFee",
      "weeklyFee",
      "seasonFee",
      "survivorFee",
      "weeklyStartWeek",
      "venmoHandle",
      "pastChampions",
    ];

    const sanitizedUpdates: Record<string, unknown> = {};
    for (const key of allowedFields) {
      if (!(key in body)) continue;
      const value = body[key];
      switch (key) {
        case "leagueName": {
          if (typeof value !== "string" || !value.trim() || value.trim().length > 50) {
            throw new HttpError(400, "League name must be 1-50 characters");
          }
          sanitizedUpdates[key] = value.trim();
          break;
        }
        case "seasonYear": {
          const n = Number(value);
          if (!Number.isInteger(n) || n < 2020 || n > 2100) throw new HttpError(400, "Invalid season year");
          sanitizedUpdates[key] = n;
          break;
        }
        case "currentWeek": {
          const n = Number(value);
          if (!Number.isInteger(n) || n < 1 || n > 18) throw new HttpError(400, "Week must be 1-18");
          sanitizedUpdates[key] = n;
          break;
        }
        case "lockPolicy": {
          if (value !== "game" && value !== "day" && value !== "week") {
            throw new HttpError(400, "Invalid lock policy");
          }
          sanitizedUpdates[key] = value;
          break;
        }
        case "autoPickPolicy": {
          if (value !== "none" && value !== "home" && value !== "away" && value !== "record") {
            throw new HttpError(400, "Invalid auto-pick policy");
          }
          sanitizedUpdates[key] = value;
          break;
        }
        case "allowUserAutoPick": {
          if (typeof value !== "boolean") {
            throw new HttpError(400, "allowUserAutoPick must be true or false");
          }
          sanitizedUpdates[key] = value;
          break;
        }
        case "tiebreakerRuleSummary": {
          if (typeof value !== "string" || value.length > 200) {
            throw new HttpError(400, "Tiebreaker summary must be 200 characters or fewer");
          }
          sanitizedUpdates[key] = value.trim();
          break;
        }
        case "pickemEnabled":
        case "eliminatorEnabled": {
          if (typeof value !== "boolean") throw new HttpError(400, `${key} must be true or false`);
          sanitizedUpdates[key] = value;
          break;
        }
        case "leaguePassword": {
          if (typeof value !== "string" || value.trim().length > 64) {
            throw new HttpError(400, "League password must be 64 characters or fewer");
          }
          // Never store plaintext; empty string clears the password
          sanitizedUpdates[key] = hashLeaguePassword(value);
          break;
        }
        case "entryFee": {
          const n = Number(value);
          if (isNaN(n) || n < 0 || n > 100000) {
            throw new HttpError(400, "Entry fee must be a valid number between $0 and $100,000");
          }
          sanitizedUpdates[key] = Math.round(n);
          break;
        }
        case "weeklyFee":
        case "seasonFee":
        case "survivorFee": {
          const n = Number(value);
          if (!isFinite(n) || n < 0 || n > 10000) {
            throw new HttpError(400, "Fees must be between $0 and $10,000");
          }
          sanitizedUpdates[key] = Math.round(n * 100) / 100;
          break;
        }
        case "weeklyStartWeek": {
          const n = Number(value);
          if (!Number.isInteger(n) || n < 1 || n > 18) throw new HttpError(400, "Start week must be 1-18");
          sanitizedUpdates[key] = n;
          break;
        }
        case "venmoHandle": {
          const handle = normalizeVenmoHandle(value);
          if (handle === null) {
            throw new HttpError(400, "Venmo username must be 3-30 letters, numbers, - or _");
          }
          sanitizedUpdates[key] = handle;
          break;
        }
        case "pastChampions": {
          if (!Array.isArray(value) || value.length > 50) {
            throw new HttpError(400, "pastChampions must be an array of at most 50 entries");
          }
          const cleaned = value.map((entry) => {
            const seasonYear = Number(entry?.seasonYear);
            if (!Number.isInteger(seasonYear) || seasonYear < 1990 || seasonYear > 2100) {
              throw new HttpError(400, "Invalid champion seasonYear");
            }
            const userName = typeof entry?.userName === "string" ? entry.userName.trim() : "";
            if (!userName || userName.length > 50) {
              throw new HttpError(400, "Champion userName must be 1-50 characters");
            }
            const item: PastSeasonChampion = { seasonYear, userName };
            if (typeof entry?.userId === "string" && entry.userId.trim()) {
              item.userId = entry.userId.trim().slice(0, 64);
            }
            if (typeof entry?.record === "string" && entry.record.trim()) {
              item.record = entry.record.trim().slice(0, 20);
            }
            if (entry?.weeklyWins !== undefined && entry?.weeklyWins !== null && entry?.weeklyWins !== "") {
              const ww = Number(entry.weeklyWins);
              if (!Number.isInteger(ww) || ww < 0 || ww > 30) {
                throw new HttpError(400, "Invalid champion weeklyWins");
              }
              item.weeklyWins = ww;
            }
            return item;
          });
          cleaned.sort((a, b) => b.seasonYear - a.seasonYear);
          sanitizedUpdates[key] = cleaned;
          break;
        }
      }
    }

    const newSettings = { ...currentSettings, ...sanitizedUpdates };

    // Remember the old auto-pick rule so games that already locked keep using it
    const previousPolicy: AutoPickPolicy = currentSettings.autoPickPolicy || "none";
    const previousAllow = currentSettings.allowUserAutoPick !== false;
    if (
      (newSettings.autoPickPolicy || "none") !== previousPolicy ||
      (newSettings.allowUserAutoPick !== false) !== previousAllow
    ) {
      const change: PastLeagueAutoPickRule = {
        policy: previousPolicy,
        allowUserAutoPick: previousAllow,
        until: new Date().toISOString(),
      };
      newSettings.autoPickHistory = [...(currentSettings.autoPickHistory || []), change];
    }
    const updatedName = newSettings.leagueName || docSnap.data()?.name;
    await leagueRef.update({
      settings: newSettings,
      name: updatedName,
    });

    if (
      sanitizedUpdates.leagueName &&
      sanitizedUpdates.leagueName !== currentSettings.leagueName
    ) {
      const memSnap = await db
        .collection("memberships")
        .where("leagueId", "==", leagueId)
        .get();
      if (!memSnap.empty) {
        const batch = db.batch();
        memSnap.docs.forEach((mDoc) => {
          batch.update(mDoc.ref, { leagueName: sanitizedUpdates.leagueName });
        });
        await batch.commit().catch(() => {});
      }
    }

    const publicSettings = { ...newSettings };
    delete (publicSettings as { leaguePassword?: unknown }).leaguePassword;
    return NextResponse.json({ success: true, settings: { ...publicSettings, hasPassword: !!newSettings.leaguePassword } });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const caller = await requireUser(request);
    const { id: leagueId } = await params;
    await requireCommissioner(leagueId, caller.uid);

    const db = adminDb();
    const leagueRef = db.collection("leagues").doc(leagueId);

    // Fetch all memberships, picks, and overrideLogs for this league
    const [memSnap, picksSnap, overrideLogsSnap] = await Promise.all([
      db.collection("memberships").where("leagueId", "==", leagueId).get(),
      db.collection("picks").where("leagueId", "==", leagueId).get(),
      leagueRef.collection("overrideLogs").get(),
    ]);

    const refsToDelete = [
      ...memSnap.docs.map((doc) => doc.ref),
      ...picksSnap.docs.map((doc) => doc.ref),
      ...overrideLogsSnap.docs.map((doc) => doc.ref),
    ];

    const FIRESTORE_BATCH_LIMIT = 450;
    for (let i = 0; i < refsToDelete.length; i += FIRESTORE_BATCH_LIMIT) {
      const batch = db.batch();
      refsToDelete.slice(i, i + FIRESTORE_BATCH_LIMIT).forEach((ref) => batch.delete(ref));
      await batch.commit();
    }

    // Delete the league document
    await leagueRef.delete();

    return NextResponse.json({ success: true });
  } catch (err) {
    return errorResponse(err);
  }
}
