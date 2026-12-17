import { escapeHtml, getAppBaseUrl } from "@/lib/dues-email";

/**
 * Accounts created before this moment never get the welcome email, so shipping it
 * doesn't email everyone who signed up earlier.
 */
export const WELCOME_EMAIL_START = Date.parse("2026-12-17T17:00:00.000Z");

/** True when an account created at `creationTime` should get the welcome email. */
export function isWelcomeEmailEligible(creationTime: string | undefined, emailVerified: boolean): boolean {
  if (!emailVerified || !creationTime) return false;
  const created = Date.parse(creationTime);
  return Number.isFinite(created) && created >= WELCOME_EMAIL_START;
}

const SECTIONS: { title: string; color: string; tips: string[]; game: string }[] = [
  {
    title: "Playoff bracket",
    color: "#7c3aed",
    game: "bracket",
    tips: [
      "Brackets open once the playoff field is set after the last regular-season games, and lock at the first Wild Card kickoff.",
      "Picks save on every tap. Enter the Super Bowl score tiebreaker, because you can't win a tie without it.",
    ],
  },
  {
    title: "Super Bowl squares",
    color: "#d97706",
    game: "squares",
    tips: [
      "Your commissioner fills in the board. Your squares are highlighted once your name is on it.",
      "Scores update live each quarter during the game.",
    ],
  },
  {
    title: "Weekly pick'em and survivor",
    color: "#059669",
    game: "pickem",
    tips: [
      "Tap Save after you pick. Each game locks at kickoff unless your league says otherwise.",
      "Enter the tiebreaker score for the week's last game.",
      "We'll email you 2 hours before the week's first game if you haven't picked. You can turn this off in Account Settings.",
    ],
  },
];

/** The one-time email sent after a new account verifies its email address. */
export function buildWelcomeEmail(name: string): { subject: string; html: string } {
  const baseUrl = getAppBaseUrl();
  const safeName = escapeHtml(name.trim() || "there");

  const sections = SECTIONS.map(
    (s) => `
      <h3 style="color: ${s.color}; font-size: 15px; margin: 24px 0 8px;">${escapeHtml(s.title)}</h3>
      <ul style="color: #334155; font-size: 15px; line-height: 1.5; margin: 0; padding-left: 20px;">
        ${s.tips.map((t) => `<li style="margin-bottom: 6px;">${escapeHtml(t)}</li>`).join("")}
      </ul>
      <p style="margin: 6px 0 0;"><a href="${baseUrl}/how-it-works?game=${s.game}" style="color: ${s.color}; font-size: 13px; font-weight: bold; text-decoration: none;">More tips &rarr;</a></p>`
  ).join("");

  const html = `
    <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #f8fafc;">
      <h2 style="color: #0f172a; margin-bottom: 16px;">You're in, ${safeName}!</h2>
      <p style="color: #334155; font-size: 16px; line-height: 1.5; margin: 0 0 8px;">
        Your PocketPicks account is ready. Here are a few tips to get the most out of it.
      </p>
      ${sections}
      <p style="color: #334155; font-size: 15px; line-height: 1.5; margin: 28px 0 20px;">
        Got an invite link? Open it now to join your pool. Running a pool yourself? Start one from the home page, and see the
        <a href="${baseUrl}/how-it-works" style="color: #059669; font-weight: bold;">commissioner tips</a> for each game.
      </p>
      <a href="${baseUrl}" style="display: inline-block; background-color: #059669; color: #ffffff; font-weight: bold; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-size: 16px;">
        Open PocketPicks
      </a>
      <p style="color: #64748b; font-size: 14px; line-height: 1.5; margin-top: 32px; border-top: 1px solid #e2e8f0; padding-top: 24px;">
        Good luck!<br />The PocketPicks team
      </p>
    </div>
  `;

  return { subject: "You're in! A few tips for PocketPicks", html };
}
