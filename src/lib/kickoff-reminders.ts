import { adminDb } from "@/lib/server-auth";
import { Resend } from "resend";
import { getDatabase, detectCurrentWeek, stripOddsFromGames } from "@/lib/storage";
import { fetchEspnWeekGames } from "@/lib/espn";
import type { Game, UserPicks } from "@/types/nfl";
import { calculateSurvivorStatus, SurvivorUserStatus } from "@/lib/scoring";
import type { AppError } from "@/lib/errors";

function getResendClient() {
  return new Resend(process.env.RESEND_API_KEY);
}

function escapeHtml(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c: string) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[c]);
}

export interface ReminderRecipient {
  userId: string;
  email: string;
  name: string;
  missingLeagues: Array<{
    leagueId: string;
    leagueName: string;
    validPicksCount: number;
    totalGames: number;
    missingPickem: boolean;
    missingSurvivor: boolean;
  }>;
}

export interface ReminderResult {
  success: boolean;
  activeWeek: number;
  kickoffDate: string | null;
  dryRun: boolean;
  skippedReason?: string;
  totalEligibleUsers: number;
  remindersSent: number;
  recipients: Array<{
    userId: string;
    email: string;
    name: string;
    missingLeagues: string[];
    resendId?: string;
    status: "sent" | "skipped_already_sent" | "dry_run" | "error";
    error?: string;
  }>;
}

export async function processKickoffReminders({
  dryRun = false,
  force = false,
  targetWeek = null,
}: {
  dryRun?: boolean;
  force?: boolean;
  targetWeek?: number | null;
} = {}): Promise<ReminderResult> {
  const db = adminDb();
  const jsonDb = getDatabase();
  const gamesByWeek = jsonDb.gamesByWeek || {};

  // 1. Determine active week
  const detectedWeek = detectCurrentWeek(gamesByWeek);
  const activeWeek = targetWeek && targetWeek >= 1 && targetWeek <= 18 ? targetWeek : detectedWeek;

  let weekGames = gamesByWeek[activeWeek] || [];
  const isPlaceholder =
    weekGames.length === 0 ||
    weekGames.some(
      (g) =>
        g.homeTeam?.abbreviation === "TBD" ||
        String(g.id).startsWith("placeholder") ||
        /^w\d+-g\d+$/.test(String(g.id))
    );

  if (isPlaceholder) {
    try {
      const cachedDoc = await db.collection("system_nfl_games").doc(String(activeWeek)).get();
      if (cachedDoc.exists && Array.isArray(cachedDoc.data()?.games) && cachedDoc.data()!.games.length > 0) {
        weekGames = stripOddsFromGames(cachedDoc.data()!.games);
      } else {
        const espnRes = await fetchEspnWeekGames(activeWeek, jsonDb.settings?.seasonYear || 2026);
        if (espnRes.games && espnRes.games.length > 0) {
          weekGames = espnRes.games;
          await db
            .collection("system_nfl_games")
            .doc(String(activeWeek))
            .set({ week: activeWeek, games: espnRes.games, updatedAt: new Date().toISOString() }, { merge: true })
            .catch(() => {});
        }
      }
    } catch (err) {
      console.warn("Kickoff reminders fallback schedule lookup warning:", err);
    }
  }

  const totalGames = weekGames.length;
  const validGameIds = new Set(weekGames.map((g) => String(g.id)));
  const validTeamIds = new Set<string>();
  for (const g of weekGames as Game[]) {
    if (g?.homeTeam?.id) validTeamIds.add(String(g.homeTeam.id));
    if (g?.awayTeam?.id) validTeamIds.add(String(g.awayTeam.id));
  }

  // Load full system_nfl_games once so Survivor status checks across prior weeks stay accurate
  const effectiveGamesByWeek: Record<number, Game[]> = { ...gamesByWeek };
  const sysGamesSnap = await db.collection("system_nfl_games").get().catch(() => null);
  if (sysGamesSnap) {
    sysGamesSnap.forEach((doc) => {
      const wNum = parseInt(doc.id, 10);
      const cachedGames = doc.data()?.games;
      if (!isNaN(wNum) && Array.isArray(cachedGames) && cachedGames.length > 0) {
        effectiveGamesByWeek[wNum] = stripOddsFromGames(cachedGames);
      }
    });
  }
  if (weekGames.length > 0) {
    effectiveGamesByWeek[activeWeek] = weekGames;
  }

  // Cache league config & Survivor status per leagueId so we compute each league at most once per run
  const leagueContextCache = new Map<
    string,
    {
      exists: boolean;
      leagueName: string;
      pickemEnabled: boolean;
      eliminatorEnabled: boolean;
      survivorStatuses: SurvivorUserStatus[];
      soleSurvivorCrowned: boolean;
    }
  >();

  async function getLeagueContext(leagueId: string) {
    const cached = leagueContextCache.get(leagueId);
    if (cached) return cached;

    const leagueSnap = await db.collection("leagues").doc(leagueId).get();
    if (!leagueSnap.exists) {
      const emptyCtx = {
        exists: false,
        leagueName: "",
        pickemEnabled: false,
        eliminatorEnabled: false,
        survivorStatuses: [],
        soleSurvivorCrowned: false,
      };
      leagueContextCache.set(leagueId, emptyCtx);
      return emptyCtx;
    }

    const leagueData = leagueSnap.data() || {};
    const rawSettings = leagueData.settings || {};
    const leagueName = leagueData.name || rawSettings.leagueName || `League ${leagueId}`;
    const pickemEnabled = rawSettings.pickemEnabled !== false;
    const eliminatorEnabled = rawSettings.eliminatorEnabled !== false;
    const lockPolicy = rawSettings.lockPolicy || "game";
    const leagueCurrentWeek =
      typeof rawSettings.currentWeek === "number" ? rawSettings.currentWeek : activeWeek;

    let survivorStatuses: SurvivorUserStatus[] = [];
    let soleSurvivorCrowned = false;

    if (eliminatorEnabled) {
      const [leagueMemSnap, leaguePicksSnap] = await Promise.all([
        db.collection("memberships").where("leagueId", "==", leagueId).get(),
        db.collection("picks").where("leagueId", "==", leagueId).get(),
      ]);
      const memberUsers = leagueMemSnap.docs
        .map((d) => ({ id: d.data().userId as string }))
        .filter((u) => Boolean(u.id));
      const rawPicks = leaguePicksSnap.docs.map((d) => d.data() as UserPicks);

      survivorStatuses = calculateSurvivorStatus(
        effectiveGamesByWeek,
        memberUsers,
        rawPicks,
        leagueCurrentWeek,
        Math.max(activeWeek, leagueCurrentWeek),
        lockPolicy
      );

      const aliveCount = survivorStatuses.filter((s) => s.status === "Alive").length;
      const anyEliminated = survivorStatuses.some((s) => s.status === "Eliminated");
      soleSurvivorCrowned = aliveCount === 1 && anyEliminated;
    }

    const ctx = {
      exists: true,
      leagueName,
      pickemEnabled,
      eliminatorEnabled,
      survivorStatuses,
      soleSurvivorCrowned,
    };
    leagueContextCache.set(leagueId, ctx);
    return ctx;
  }

  // Find first kickoff of the week (could be Wed, Thu, Fri, Sat, or Sun)
  const sortedGames = [...weekGames].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );
  const firstGame = sortedGames[0];
  const kickoffDate = firstGame ? new Date(firstGame.date).toISOString() : null;

  // Guard for daily cron runs: only send when within ~2 hours (0 < delta <= 2.75h)
  // before the first game of the week, unless manually forced or dry-run.
  if (!force && !dryRun) {
    if (!firstGame) {
      return {
        success: true,
        activeWeek,
        kickoffDate: null,
        dryRun,
        skippedReason: "No games scheduled for active week",
        totalEligibleUsers: 0,
        remindersSent: 0,
        recipients: [],
      };
    }
    const msUntilKickoff = new Date(firstGame.date).getTime() - Date.now();
    const maxWindowMs = 2.75 * 60 * 60 * 1000;
    if (msUntilKickoff <= 0 || msUntilKickoff > maxWindowMs) {
      return {
        success: true,
        activeWeek,
        kickoffDate,
        dryRun,
        skippedReason:
          msUntilKickoff <= 0
            ? "First game of the week has already kicked off"
            : `Outside 2-hour pre-kickoff window (${(msUntilKickoff / 3600000).toFixed(2)}h until kickoff)`,
        totalEligibleUsers: 0,
        remindersSent: 0,
        recipients: [],
      };
    }
  }

  // 2. Query all users who have enabled emailNotifications
  const usersSnap = await db
    .collection("users")
    .where("emailNotifications", "==", true)
    .get();

  const recipientsToProcess: ReminderRecipient[] = [];

  for (const userDoc of usersSnap.docs) {
    const userData = userDoc.data();
    const userId = userDoc.id;
    const email = userData.email?.trim();
    const name = userData.name?.trim() || "Player";

    if (!email || !email.includes("@")) continue;

    // Find all memberships for this user
    const memSnap = await db
      .collection("memberships")
      .where("userId", "==", userId)
      .get();

    if (memSnap.empty) continue;

    const missingLeagues: ReminderRecipient["missingLeagues"] = [];

    for (const memDoc of memSnap.docs) {
      const leagueId = memDoc.data().leagueId;
      if (!leagueId) continue;

      const ctx = await getLeagueContext(leagueId);
      if (!ctx.exists) continue;

      // Check if user submitted Pick'em and/or Survivor picks for this week
      const pickDocId = `${leagueId}_${userId}_${activeWeek}`;
      const pickSnap = await db.collection("picks").doc(pickDocId).get();
      const pickData = pickSnap.exists ? pickSnap.data() : null;
      const picksMap = pickData?.picks || {};

      const validPicksCount = Object.keys(picksMap).filter(
        (gid) => (validGameIds.size === 0 || validGameIds.has(gid)) && !!picksMap[gid] && picksMap[gid] !== "HIDDEN"
      ).length;

      const missingPickem = ctx.pickemEnabled && totalGames > 0 && validPicksCount < totalGames;

      const userElim = ctx.survivorStatuses.find((s) => s.userId === userId);
      const isEliminatedPrior =
        userElim?.status === "Eliminated" &&
        (userElim.eliminatedWeek === undefined || userElim.eliminatedWeek < activeWeek);
      const rawElimPick = typeof pickData?.eliminatorPick === "string" ? pickData.eliminatorPick.trim() : "";
      const hasValidSurvivorPick = Boolean(
        rawElimPick &&
          rawElimPick !== "HIDDEN" &&
          (validTeamIds.size === 0 || validTeamIds.has(rawElimPick))
      );
      const missingSurvivor =
        ctx.eliminatorEnabled &&
        !isEliminatedPrior &&
        !ctx.soleSurvivorCrowned &&
        !hasValidSurvivorPick;

      if (missingPickem || missingSurvivor) {
        missingLeagues.push({
          leagueId,
          leagueName: ctx.leagueName,
          validPicksCount,
          totalGames,
          missingPickem,
          missingSurvivor,
        });
      }
    }

    if (missingLeagues.length > 0) {
      recipientsToProcess.push({
        userId,
        email,
        name,
        missingLeagues,
      });
    }
  }

  // 3. Send emails
  const results: ReminderResult["recipients"] = [];
  let sentCount = 0;

  let baseUrl = "https://pocketpicks.app";
  if (process.env.NEXT_PUBLIC_APP_URL && !process.env.NEXT_PUBLIC_APP_URL.includes("localhost")) {
    baseUrl = process.env.NEXT_PUBLIC_APP_URL.replace(/\/+$/, "");
  }

  for (const recipient of recipientsToProcess) {
    const logDocId = `${recipient.userId}_week_${activeWeek}`;
    const logRef = db.collection("reminderLogs").doc(logDocId);

    if (!force) {
      const logSnap = await logRef.get();
      if (logSnap.exists) {
        results.push({
          userId: recipient.userId,
          email: recipient.email,
          name: recipient.name,
          missingLeagues: recipient.missingLeagues.map((l) => l.leagueName),
          status: "skipped_already_sent",
        });
        continue;
      }
    }

    if (dryRun) {
      results.push({
        userId: recipient.userId,
        email: recipient.email,
        name: recipient.name,
        missingLeagues: recipient.missingLeagues.map((l) => l.leagueName),
        status: "dry_run",
      });
      continue;
    }

    // Compose HTML email
    const firstLeagueId = recipient.missingLeagues[0].leagueId;
    const actionUrl = `${baseUrl}/league/${firstLeagueId}?tab=picks`;

    const leagueListHtml = recipient.missingLeagues
      .map((l) => {
        const statusText =
          l.missingPickem && l.missingSurvivor
            ? `${l.validPicksCount} of ${l.totalGames} picks made &amp; Survivor pick needed`
            : l.missingPickem
            ? `${l.validPicksCount} of ${l.totalGames} picks made`
            : "Survivor pick needed";
        return `<li style="margin-bottom: 8px; color: #cbd5e1; font-size: 15px;">
            <strong style="color: #ffffff;">${escapeHtml(l.leagueName)}</strong>: 
            <span style="color: #fb923c; font-weight: 700;">${statusText}</span>
          </li>`;
      })
      .join("");

    const emailHtml = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <meta name="color-scheme" content="dark">
        <meta name="supported-color-schemes" content="dark">
        <title>Week ${activeWeek} Picks Reminder</title>
      </head>
      <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #030712; margin: 0; padding: 24px 12px; color: #f8fafc;">
        <div style="max-width: 580px; margin: 0 auto; background-color: #0f172a; border-radius: 20px; overflow: hidden; border: 1px solid #1e293b; box-shadow: 0 20px 40px rgba(0,0,0,0.6);">
          
          <!-- Header Banner -->
          <div style="background-color: #020617; padding: 32px 24px 26px; text-align: center; border-bottom: 2px solid #10b981;">
            <div style="display: inline-block; background-color: rgba(6, 78, 59, 0.7); border: 1px solid #10b981; border-radius: 20px; padding: 5px 16px; margin-bottom: 14px;">
              <span style="color: #34d399; font-size: 11px; font-weight: 900; letter-spacing: 1.5px; text-transform: uppercase;">Kickoff Deadline Reminder</span>
            </div>
            <h1 style="color: #ffffff; font-size: 26px; font-weight: 900; margin: 0 0 8px 0; letter-spacing: -0.5px;">
              Lock In Your Week ${activeWeek} Picks! 🏈
            </h1>
            <p style="color: #94a3b8; font-size: 14px; margin: 0; font-weight: 500;">
              The first game of Week ${activeWeek}${firstGame?.shortName ? ` (${escapeHtml(firstGame.shortName)})` : ""} kicks off in approximately 2 hours.
            </p>
          </div>

          <!-- Body Content -->
          <div style="padding: 30px 24px; background-color: #0f172a;">
            <p style="color: #f8fafc; font-size: 17px; font-weight: 800; margin-top: 0; margin-bottom: 12px;">
              Hey ${escapeHtml(recipient.name)},
            </p>
            <p style="color: #94a3b8; font-size: 15px; line-height: 1.6; margin-bottom: 22px;">
              Don't leave points on the table! You still have pending picks for Week ${activeWeek} in the following league(s):
            </p>

            <!-- Missing Leagues Box -->
            <div style="background-color: #1e293b; border: 1px solid #334155; border-radius: 14px; padding: 18px 20px; margin-bottom: 26px;">
              <ul style="margin: 0; padding-left: 20px;">
                ${leagueListHtml}
              </ul>
            </div>

            <!-- Action Button -->
            <div style="text-align: center; margin: 32px 0 16px;">
              <a href="${actionUrl}" style="display: inline-block; background-color: #059669; color: #ffffff; font-size: 16px; font-weight: 900; text-decoration: none; padding: 15px 34px; border-radius: 12px; box-shadow: 0 4px 18px rgba(16, 185, 129, 0.4); border: 1px solid #10b981;">
                Make My Week ${activeWeek} Picks &rarr;
              </a>
            </div>

            <p style="color: #64748b; font-size: 13px; line-height: 1.5; margin-bottom: 0; text-align: center;">
              Remember: games lock as soon as kickoff begins.
            </p>
          </div>

          <!-- Footer -->
          <div style="background-color: #090d16; padding: 20px 24px; text-align: center; border-top: 1px solid #1e293b;">
            <p style="color: #64748b; font-size: 11px; margin: 0 0 6px 0; line-height: 1.5;">
              You received this email because you turned on <strong>Weekly Kickoff Reminder</strong> in your PocketPicks account settings.
            </p>
            <p style="color: #475569; font-size: 11px; margin: 0;">
              &copy; ${new Date().getFullYear()} PocketPicks™ • <a href="${baseUrl}" style="color: #10b981; text-decoration: none; font-weight: 600;">pocketpicks.app</a>
            </p>
          </div>

        </div>
      </body>
      </html>
    `;

    try {
      const emailRes = await getResendClient().emails.send({
        from: "PocketPicks <noreply@pocketpicks.app>",
        to: recipient.email,
        subject: `🏈 Week ${activeWeek} Picks Reminder: Kickoff in 2 hours!`,
        html: emailHtml,
      });

      if (emailRes.error) {
        console.error("Resend delivery error for", recipient.email, emailRes.error);
        results.push({
          userId: recipient.userId,
          email: recipient.email,
          name: recipient.name,
          missingLeagues: recipient.missingLeagues.map((l) => l.leagueName),
          status: "error",
          error: emailRes.error.message,
        });
      } else {
        sentCount++;
        // Record log to prevent double-sending
        await logRef.set({
          userId: recipient.userId,
          email: recipient.email,
          week: activeWeek,
          sentAt: new Date().toISOString(),
          resendId: emailRes.data?.id || null,
          missingLeagues: recipient.missingLeagues.map((l) => l.leagueName),
        });

        results.push({
          userId: recipient.userId,
          email: recipient.email,
          name: recipient.name,
          missingLeagues: recipient.missingLeagues.map((l) => l.leagueName),
          resendId: emailRes.data?.id,
          status: "sent",
        });
      }
    } catch (caught) {
      const err = caught as AppError;
      console.error("Resend exception for", recipient.email, err);
      results.push({
        userId: recipient.userId,
        email: recipient.email,
        name: recipient.name,
        missingLeagues: recipient.missingLeagues.map((l) => l.leagueName),
        status: "error",
        error: err.message,
      });
    }
  }

  return {
    success: true,
    activeWeek,
    kickoffDate,
    dryRun,
    totalEligibleUsers: recipientsToProcess.length,
    remindersSent: sentCount,
    recipients: results,
  };
}
