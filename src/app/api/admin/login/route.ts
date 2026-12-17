import { NextResponse } from "next/server";
import {
  ADMIN_USERNAME,
  ADMIN_PASSWORD,
  ADMIN_COOKIE_NAME,
  ADMIN_SESSION_MAX_AGE_SECONDS,
  ADMIN_ACCOUNTS_COLLECTION,
  adminAccountId,
  createAdminToken,
  hashAdminPassword,
  isAdminConfigured,
  isOwnerUsername,
  timingSafeStringEqual,
  verifyAdminPassword,
  type AdminAccount,
  type AdminSession,
} from "@/lib/admin-auth";
import { adminDb, errorResponse, HttpError } from "@/lib/server-auth";

// Compared against when no such admin exists, so a wrong username costs the same time as a wrong password
const DUMMY_HASH = hashAdminPassword("not-a-real-admin-password");
import {
  getClientIp,
  enforceRateLimit,
  sharedLimitReached,
  clearSharedRateLimit,
} from "@/lib/rate-limit";

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);

    // Global brake on request volume + lockout after repeated failures
    enforceRateLimit(`admin-login-req:${ip}`, 20, LOGIN_WINDOW_MS);
    const failKey = `admin-login-fail:${ip}`;
    // Failed attempts are counted in Firestore so the lockout holds across servers and restarts
    if (await sharedLimitReached(failKey, MAX_FAILED_ATTEMPTS, LOGIN_WINDOW_MS, { record: false })) {
      throw new HttpError(429, "Too many failed attempts. Try again in 15 minutes.");
    }

    // Admin portal stays disabled unless real credentials + secret are configured
    if (!isAdminConfigured()) {
      throw new HttpError(401, "Invalid admin username or password");
    }

    const body = await request.json();
    const { username, password } = body || {};

    if (
      !username ||
      !password ||
      typeof username !== "string" ||
      typeof password !== "string"
    ) {
      throw new HttpError(400, "Username and password are required");
    }

    // The owner signs in with the environment credentials (checked in constant time);
    // everyone else with their own admin account.
    let session: AdminSession | null = null;
    if (isOwnerUsername(username)) {
      const userMatches = timingSafeStringEqual(username.trim(), ADMIN_USERNAME);
      const passMatches = timingSafeStringEqual(password, ADMIN_PASSWORD);
      if (userMatches && passMatches) session = { username: ADMIN_USERNAME, role: "owner" };
    } else if (username.trim().length <= 64) {
      const snap = await adminDb().collection(ADMIN_ACCOUNTS_COLLECTION).doc(adminAccountId(username)).get();
      const account = snap.data() as AdminAccount | undefined;
      const ok = verifyAdminPassword(password, account?.passwordHash || DUMMY_HASH);
      if (account && ok) session = { username: account.username, role: "admin" };
    }
    if (!session) {
      await sharedLimitReached(failKey, MAX_FAILED_ATTEMPTS, LOGIN_WINDOW_MS);
      throw new HttpError(401, "Invalid admin username or password");
    }

    await clearSharedRateLimit(failKey);
    const token = createAdminToken(session);

    const response = NextResponse.json({
      success: true,
      message: "Admin session authenticated",
      username: session.username,
      role: session.role,
    });

    response.cookies.set(ADMIN_COOKIE_NAME, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: ADMIN_SESSION_MAX_AGE_SECONDS,
    });

    return response;
  } catch (err) {
    return errorResponse(err);
  }
}
