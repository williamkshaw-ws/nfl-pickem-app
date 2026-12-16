import { Resend } from "resend";
import { adminAuth } from "@/lib/firebase-admin";
import { escapeHtml, getAppBaseUrl } from "@/lib/dues-email";

/**
 * PocketPicks' own password-reset email: Firebase makes the one-time link, and we send it with a
 * button instead of Firebase's plain-text template.
 */
export function buildPasswordResetEmail(name: string, resetLink: string): { subject: string; html: string } {
  const safeName = escapeHtml(name.trim() || "Player");
  const safeLink = escapeHtml(resetLink);
  const baseUrl = getAppBaseUrl();
  return {
    subject: "Reset your PocketPicks password",
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #f8fafc;">
        <h2 style="color: #0f172a; margin: 0 0 20px;">Reset your password, ${safeName}</h2>
        <p style="color: #334155; font-size: 16px; line-height: 1.5; margin: 0 0 24px;">
          We got a request to reset the password for your PocketPicks account. Tap the button to choose a new one.
        </p>
        <a href="${safeLink}" style="display: inline-block; background-color: #059669; color: #ffffff; font-weight: bold; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-size: 16px;">
          Reset My Password
        </a>
        <p style="color: #64748b; font-size: 14px; line-height: 1.5; margin: 24px 0 0;">
          The link works once and expires in an hour. Button not working? <a href="${safeLink}" style="color: #059669;">Use this link instead</a>.
        </p>
        <p style="color: #64748b; font-size: 14px; line-height: 1.5; margin: 24px 0 0; border-top: 1px solid #e2e8f0; padding-top: 20px;">
          If you didn't ask for this, you can ignore this email and your password stays the same.
          &middot; <a href="${baseUrl}" style="color: #059669; text-decoration: none;">PocketPicks</a>
        </p>
      </div>
    `,
  };
}

/**
 * Sends the reset email to an account's address. Quietly does nothing for unknown or disabled
 * accounts, so callers can answer the same way whatever happened.
 */
export async function sendPasswordResetFor(email: string, name?: string): Promise<void> {
  let user;
  try {
    user = await adminAuth.getUserByEmail(email);
  } catch {
    return; // no such account
  }
  if (user.disabled || !user.email) return;

  let link: string;
  try {
    // After resetting, Firebase's page offers a "Continue" button back to our login page
    link = await adminAuth.generatePasswordResetLink(user.email, { url: `${getAppBaseUrl()}/auth/login` });
  } catch {
    link = await adminAuth.generatePasswordResetLink(user.email);
  }

  const { subject, html } = buildPasswordResetEmail(name || user.displayName || "", link);
  const { error } = await new Resend(process.env.RESEND_API_KEY).emails.send({
    from: "PocketPicks <noreply@pocketpicks.app>",
    to: user.email,
    subject,
    html,
  });
  if (error) console.error("Password reset email failed:", error.message);
}
