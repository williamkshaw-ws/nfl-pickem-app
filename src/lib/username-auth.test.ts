/**
 * Username sign-in and password reset must never hand a username's email address to the browser,
 * and the reset email is PocketPicks' own, with a button.
 */
import { existsSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DocData = Record<string, any>;
let users: Record<string, DocData>;

function fakeDb() {
  const query = (field: string, value: unknown) => ({
    limit: () => ({
      get: async () => {
        const docs = Object.entries(users)
          .filter(([, d]) => d[field] === value)
          .map(([id, d]) => ({ id, data: () => d }));
        return { docs, empty: docs.length === 0 };
      },
    }),
  });
  // Just enough of Firestore for the shared rate limits
  const docRef = (id: string) => ({
    id,
    delete: async () => {
      delete rateLimits[id];
    },
  });
  return {
    collection: (col: string) =>
      col === "rate_limits"
        ? { doc: (id: string) => docRef(id) }
        : { where: (f: string, _op: string, v: unknown) => query(f, v) },
    runTransaction: async <T,>(fn: (tx: unknown) => Promise<T>) =>
      fn({
        get: async (ref: { id: string }) => ({ exists: Boolean(rateLimits[ref.id]), data: () => rateLimits[ref.id] }),
        set: (ref: { id: string }, data: DocData) => {
          rateLimits[ref.id] = data;
        },
      }),
  };
}
let rateLimits: Record<string, DocData> = {};

vi.mock("@/lib/server-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server-auth")>()),
  adminDb: () => fakeDb(),
}));
const authUsers: Record<string, { uid: string; email: string; displayName?: string; disabled?: boolean }> = {
  "dana@example.test": { uid: "u_dana", email: "dana@example.test", displayName: "Dana" },
  "off@example.test": { uid: "u_off", email: "off@example.test", disabled: true },
};
vi.mock("@/lib/firebase-admin", () => ({
  adminAuth: {
    createCustomToken: async (uid: string) => `custom-token-for-${uid}`,
    getUserByEmail: async (email: string) => {
      if (!authUsers[email]) throw Object.assign(new Error("not found"), { code: "auth/user-not-found" });
      return authUsers[email];
    },
    generatePasswordResetLink: async (email: string) =>
      `https://pocketpicks.firebaseapp.com/__/auth/action?mode=resetPassword&oobCode=code-for-${encodeURIComponent(email)}`,
  },
}));
let sentEmails: { to: string; subject: string; html: string }[] = [];
vi.mock("resend", () => ({
  Resend: class {
    emails = {
      send: async (msg: { to: string; subject: string; html: string }) => {
        sentEmails.push(msg);
        return { data: { id: "r1" }, error: null };
      },
    };
  },
}));

const { POST: login } = await import("@/app/api/auth/username-login/route");
const { POST: reset } = await import("@/app/api/auth/password-reset/route");

const PASSWORD = "correct horse battery staple";
let identityCalls: { method: string; body: DocData; referer: string | null }[];
let identityAnswer: (method: string, body: DocData) => { status: number; body: DocData };

beforeEach(() => {
  process.env.NEXT_PUBLIC_FIREBASE_API_KEY = "test-key";
  users = {
    u_dana: { username: "dana", email: "dana@example.test" },
    u_ban: { username: "banned", email: "ban@example.test", banned: true },
  };
  identityCalls = [];
  sentEmails = [];
  rateLimits = {};
  identityAnswer = (method, body) => {
    if (method === "sendOobCode") return { status: 200, body: { email: body.email } };
    if (body.email === "dana@example.test" && body.password === PASSWORD) {
      return { status: 200, body: { localId: "u_dana", email: body.email, idToken: "x" } };
    }
    return { status: 400, body: { error: { message: "INVALID_LOGIN_CREDENTIALS" } } };
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const method = String(url).split("accounts:")[1].split("?")[0];
      const body = JSON.parse(String(init.body));
      identityCalls.push({ method, body, referer: (init.headers as Record<string, string>).Referer ?? null });
      const answer = identityAnswer(method, body);
      return { ok: answer.status === 200, status: answer.status, json: async () => answer.body };
    })
  );
});

afterEach(() => vi.unstubAllGlobals());

let ipCounter = 0;
function post(handler: (r: Request) => Promise<Response>, path: string, body: DocData) {
  return handler(
    new Request(`https://pocketpicks.test${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": `10.1.0.${++ipCounter}` },
      body: JSON.stringify(body),
    })
  ).then(async (res) => ({ status: res.status, text: await res.text() }));
}

describe("username sign-in", () => {
  it("returns a sign-in token, not the email, for the right password", async () => {
    const res = await post(login, "/api/auth/username-login", { identifier: "Dana", password: PASSWORD });

    expect(res.status).toBe(200);
    expect(JSON.parse(res.text)).toEqual({ token: "custom-token-for-u_dana" });
    expect(res.text).not.toContain("dana@example.test");
    expect(identityCalls[0].referer).toBe("https://pocketpicks.test/");
  });

  it("gives the same answer for a wrong password, an unknown username and a banned account", async () => {
    const answers = await Promise.all([
      post(login, "/api/auth/username-login", { identifier: "dana", password: "nope" }),
      post(login, "/api/auth/username-login", { identifier: "nobody", password: "nope" }),
      post(login, "/api/auth/username-login", { identifier: "banned", password: PASSWORD }),
    ]);
    for (const res of answers) {
      expect(res.status).toBe(401);
      expect(JSON.parse(res.text).code).toBe("auth/invalid-credential");
      expect(res.text).not.toMatch(/@example\.test/);
    }
  });

  it("passes on a disabled account like the Firebase SDK does", async () => {
    identityAnswer = () => ({ status: 400, body: { error: { message: "USER_DISABLED : The user account has been disabled" } } });
    const res = await post(login, "/api/auth/username-login", { identifier: "dana", password: PASSWORD });

    expect(res.status).toBe(403);
    expect(JSON.parse(res.text).code).toBe("auth/user-disabled");
  });

  it("locks a username after 10 wrong passwords, counted in shared storage", async () => {
    for (let i = 0; i < 10; i++) {
      const res = await post(login, "/api/auth/username-login", { identifier: "dana", password: "nope" });
      expect(res.status).toBe(401);
    }
    const locked = await post(login, "/api/auth/username-login", { identifier: "dana", password: PASSWORD });
    expect(locked.status).toBe(429);
    expect(JSON.parse(locked.text).code).toBe("auth/too-many-requests");
    // Stored under a hash, never the username itself
    expect(JSON.stringify(rateLimits)).not.toContain("dana");
  });

  it("clears the failure count after a successful sign-in", async () => {
    for (let i = 0; i < 9; i++) await post(login, "/api/auth/username-login", { identifier: "dana", password: "nope" });
    expect((await post(login, "/api/auth/username-login", { identifier: "dana", password: PASSWORD })).status).toBe(200);
    expect(Object.keys(rateLimits)).toHaveLength(0);
  });

  it("refuses an email address (those sign in directly with Firebase)", async () => {
    const res = await post(login, "/api/auth/username-login", { identifier: "dana@example.test", password: PASSWORD });
    expect(res.status).toBe(400);
  });
});

describe("forgot password", () => {
  it("emails a button to the account behind a username without revealing the address", async () => {
    const res = await post(reset, "/api/auth/password-reset", { identifier: "dana" });

    expect(res.status).toBe(200);
    expect(res.text).not.toContain("dana@example.test");
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0].to).toBe("dana@example.test");
    expect(sentEmails[0].subject).toBe("Reset your PocketPicks password");
    expect(sentEmails[0].html).toContain("Reset My Password");
    expect(sentEmails[0].html).toContain('href="https://pocketpicks.firebaseapp.com/__/auth/action?mode=resetPassword&amp;oobCode=code-for-dana%40example.test"');
    // The link sits behind the button and a short "use this link" text, never shown as a raw URL
    expect(sentEmails[0].html).not.toMatch(/>\s*https?:\/\//);
  });

  it("works with an email address too", async () => {
    await post(reset, "/api/auth/password-reset", { identifier: "Dana@Example.test" });
    expect(sentEmails.map((m) => m.to)).toEqual(["dana@example.test"]);
  });

  it("sends at most 3 reset emails an hour for one account", async () => {
    const answers = [];
    for (let i = 0; i < 4; i++) answers.push((await post(reset, "/api/auth/password-reset", { identifier: "dana" })).status);
    expect(answers).toEqual([200, 200, 200, 429]);
    expect(sentEmails).toHaveLength(3);
  });

  it("answers the same for unknown or disabled accounts and sends nothing", async () => {
    const known = await post(reset, "/api/auth/password-reset", { identifier: "dana" });
    sentEmails = [];
    const answers = await Promise.all([
      post(reset, "/api/auth/password-reset", { identifier: "nobody" }),
      post(reset, "/api/auth/password-reset", { identifier: "banned" }),
      post(reset, "/api/auth/password-reset", { identifier: "nobody@example.test" }),
      post(reset, "/api/auth/password-reset", { identifier: "off@example.test" }),
    ]);

    for (const res of answers) expect(res).toEqual(known);
    expect(sentEmails).toEqual([]);
  });
});

it("no longer serves the old username-to-email lookup", () => {
  expect(existsSync("src/app/api/auth/lookup/route.ts")).toBe(false);
  expect(existsSync("src/app/api/auth/username-reset/route.ts")).toBe(false);
});
