import { adminDb } from "@/lib/server-auth";
import { Resend } from "resend";
import { getDatabase, detectCurrentWeek } from "@/lib/storage";
import { getLiveWeekGames, getEffectiveGamesByWeek } from "@/lib/live-schedule";
import type { Game, UserPicks } from "@/types/nfl";
import { calculateSurvivorStatus, resolveSurvivorStartWeek, SurvivorUserStatus } from "@/lib/scoring";
import type { AppError } from "@/lib/errors";

function getResendClient() {
  return new Resend(process.env.RESEND_API_KEY);
}

function escapeHtml(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c: string) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[c]);
}

/** Reminders go out this long before the first kickoff of the week. */
export const REMINDER_LEAD_MS = 2 * 60 * 60 * 1000;

/**
 * Whether a scheduled run should send the week's reminder now. The cron runs every few minutes,
 * so the first run inside the last REMINDER_LEAD_MS before kickoff sends it; reminderLogs stop
 * later runs from sending it twice.
 */
export function reminderWindow(
  firstKickoffMs: number | null,
  now: number = Date.now()
): { status: "send" | "too_early" | "kicked_off" | "no_games"; reason?: string } {
  if (firstKickoffMs === null || !Number.isFinite(firstKickoffMs)) {
    return { status: "no_games", reason: "No games scheduled for active week" };
  }
  const msUntilKickoff = firstKickoffMs - now;
  if (msUntilKickoff <= 0) {
    return { status: "kicked_off", reason: "First game of the week has already kicked off" };
  }
  if (msUntilKickoff > REMINDER_LEAD_MS) {
    return {
      status: "too_early",
      reason: `Not yet ${REMINDER_LEAD_MS / 3600000} hours before kickoff (${(msUntilKickoff / 3600000).toFixed(2)}h to go)`,
    };
  }
  return { status: "send" };
}

/** "8:15 PM ET" style kickoff time for the email. */
function easternKickoffTime(date: string): string {
  return (
    new Date(date).toLocaleTimeString("en-US", {
      timeZone: "America/New_York",
      hour: "numeric",
      minute: "2-digit",
    }) + " ET"
  );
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

  // Use the live schedule so flexed kickoff times decide when the reminder goes out
  const weekGames = await getLiveWeekGames(db, activeWeek, jsonDb.settings?.seasonYear || 2026);

  const totalGames = weekGames.length;
  const validGameIds = new Set(weekGames.map((g) => String(g.id)));
  const validTeamIds = new Set<string>();
  for (const g of weekGames as Game[]) {
    if (g?.homeTeam?.id) validTeamIds.add(String(g.homeTeam.id));
    if (g?.awayTeam?.id) validTeamIds.add(String(g.awayTeam.id));
  }

  // Every week's results for survivor checks; loaded only once we know reminders go out
  let effectiveGamesByWeek: Record<number, Game[]> = {};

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
        lockPolicy,
        undefined,
        Date.now(),
        resolveSurvivorStartWeek(rawSettings, leagueData.createdAt, effectiveGamesByWeek)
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

  // Scheduled runs send on the first run within REMINDER_LEAD_MS of the week's first kickoff,
  // whatever day that is. Manual forced runs and dry runs skip the timing check.
  if (!force && !dryRun) {
    const window = reminderWindow(firstGame ? new Date(firstGame.date).getTime() : null);
    if (window.status !== "send") {
      return {
        success: true,
        activeWeek,
        kickoffDate,
        dryRun,
        skippedReason: window.reason,
        totalEligibleUsers: 0,
        remindersSent: 0,
        recipients: [],
      };
    }
  }

  effectiveGamesByWeek = await getEffectiveGamesByWeek(db, { week: activeWeek, games: weekGames });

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
  let sendsAttempted = 0;

  let baseUrl = "https://pocketpicks.app";
  if (process.env.NEXT_PUBLIC_APP_URL && !process.env.NEXT_PUBLIC_APP_URL.includes("localhost")) {
    baseUrl = process.env.NEXT_PUBLIC_APP_URL.replace(/\/+$/, "");
  }

  for (const recipient of recipientsToProcess) {
    const logDocId = `${recipient.userId}_week_${activeWeek}`;
    const logRef = db.collection("reminderLogs").doc(logDocId);

    if (dryRun) {
      const logSnap = force ? null : await logRef.get();
      results.push({
        userId: recipient.userId,
        email: recipient.email,
        name: recipient.name,
        missingLeagues: recipient.missingLeagues.map((l) => l.leagueName),
        status: logSnap?.exists ? "skipped_already_sent" : "dry_run",
      });
      continue;
    }

    // Claim this user's reminder for the week before sending. create() fails if the log already
    // exists, so two overlapping runs (Vercel cron + GitHub Actions) can't both send it.
    if (!force) {
      const claimed = await logRef
        .create({ userId: recipient.userId, week: activeWeek, status: "sending", claimedAt: new Date().toISOString() })
        .then(() => true)
        .catch(() => false);
      if (!claimed) {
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
    // A failed send releases the claim so the next run can retry it
    const releaseClaim = () => (force ? Promise.resolve() : logRef.delete().then(() => undefined).catch(() => undefined));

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
              The first game of Week ${activeWeek}${firstGame?.shortName ? ` (${escapeHtml(firstGame.shortName)})` : ""} kicks off at ${firstGame ? easternKickoffTime(firstGame.date) : "soon"}.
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

    // Resend allows about 2 requests per second, so pace the sends
    if (sendsAttempted++ > 0) await new Promise((resolve) => setTimeout(resolve, 600));

    try {
      const emailRes = await getResendClient().emails.send({
        from: "PocketPicks <noreply@pocketpicks.app>",
        to: recipient.email,
        subject: `🏈 Week ${activeWeek} Picks Reminder: Kickoff in 2 hours!`,
        html: emailHtml,
      });

      if (emailRes.error) {
        console.error("Resend delivery error for", recipient.email, emailRes.error);
        await releaseClaim();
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
        await logRef
          .set({
            userId: recipient.userId,
            email: recipient.email,
            week: activeWeek,
            status: "sent",
            sentAt: new Date().toISOString(),
            resendId: emailRes.data?.id || null,
            missingLeagues: recipient.missingLeagues.map((l) => l.leagueName),
          })
          .catch((logErr) => console.warn("Reminder sent but log update failed:", logErr));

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
      await releaseClaim();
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
