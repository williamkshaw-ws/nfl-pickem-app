import { NextResponse } from "next/server";
import {
  ADMIN_ACCOUNTS_COLLECTION,
  ADMIN_USERNAME,
  ADMIN_USERNAME_PATTERN,
  MIN_ADMIN_PASSWORD_LENGTH,
  adminAccountId,
  hashAdminPassword,
  isOwnerUsername,
  requireOwnerSession,
  type AdminAccount,
} from "@/lib/admin-auth";
import { adminDb, errorResponse, HttpError } from "@/lib/server-auth";
import { writeBanAudit, type AuditAction } from "@/lib/pool-bans";

/** Admin-account changes go in the audit log too, labelled with the admin's username. */
function logAdminChange(owner: string, action: AuditAction, adminUsername: string) {
  return writeBanAudit(adminDb(), {
    action,
    scope: "admin",
    userId: "",
    userLabel: adminUsername,
    poolId: "",
    poolCode: "",
    poolName: "Admin access",
    reason: "",
    actor: { type: "admin", id: owner, name: owner },
  });
}

export const dynamic = "force-dynamic";

/** Owner only: list admin accounts (never their password hashes). */
export async function GET(request: Request) {
  try {
    await requireOwnerSession(request);
    const snap = await adminDb().collection(ADMIN_ACCOUNTS_COLLECTION).get();
    const admins = snap.docs
      .map((d) => {
        const a = d.data() as AdminAccount;
        return { username: a.username, createdAt: a.createdAt, createdBy: a.createdBy, updatedAt: a.updatedAt || null };
      })
      .sort((a, b) => a.username.localeCompare(b.username));
    return NextResponse.json({ owner: ADMIN_USERNAME, admins }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}

function checkPassword(password: unknown): string {
  if (typeof password !== "string" || password.length < MIN_ADMIN_PASSWORD_LENGTH) {
    throw new HttpError(400, `Passwords need at least ${MIN_ADMIN_PASSWORD_LENGTH} characters`);
  }
  if (password.length > 200) throw new HttpError(400, "That password is too long");
  return password;
}

/**
 * Owner only. Body: { action: "create", username, password } | { action: "reset", username, password }
 * | { action: "remove", username }. Resetting or removing signs that admin out straight away.
 */
export async function POST(request: Request) {
  try {
    const owner = await requireOwnerSession(request);
    const body = await request.json().catch(() => null);
    const action = body?.action;
    const username = typeof body?.username === "string" ? body.username.trim() : "";
    if (!["create", "reset", "remove"].includes(action)) {
      throw new HttpError(400, "Invalid action. Use 'create', 'reset' or 'remove'");
    }
    if (!ADMIN_USERNAME_PATTERN.test(username)) {
      throw new HttpError(400, "Usernames are 3 to 32 letters, numbers, dots, dashes or underscores");
    }
    if (isOwnerUsername(username)) {
      throw new HttpError(400, "That's the owner's username");
    }

    const ref = adminDb().collection(ADMIN_ACCOUNTS_COLLECTION).doc(adminAccountId(username));
    const existing = (await ref.get()).data() as AdminAccount | undefined;
    const now = new Date().toISOString();

    if (action === "create") {
      if (existing) throw new HttpError(409, "An admin with that username already exists");
      const account: AdminAccount = {
        username,
        passwordHash: hashAdminPassword(checkPassword(body?.password)),
        sessionsValidAfter: Date.now(),
        createdAt: now,
        createdBy: owner.username,
      };
      await ref.set(account);
      await logAdminChange(owner.username, "admin_added", username);
      return NextResponse.json({ success: true, message: `Admin ${username} added` });
    }

    if (!existing) throw new HttpError(404, "No admin with that username");

    if (action === "reset") {
      await ref.set(
        {
          passwordHash: hashAdminPassword(checkPassword(body?.password)),
          sessionsValidAfter: Date.now(),
          updatedAt: now,
        },
        { merge: true }
      );
      await logAdminChange(owner.username, "admin_password_reset", existing.username);
      return NextResponse.json({ success: true, message: `Password reset for ${existing.username}` });
    }

    await ref.delete();
    await logAdminChange(owner.username, "admin_removed", existing.username);
    return NextResponse.json({ success: true, message: `Admin ${existing.username} removed` });
  } catch (err) {
    return errorResponse(err);
  }
}
