# PocketPicks

PocketPicks is a free NFL pick'em site for friends and office pools. Players sign in, join a pool with a code, and make their picks each week. Scores come from ESPN's public scoreboard, so standings update on their own as games finish.

PocketPicks is picks only. There are no betting lines or point spreads: every game is picked straight up.

## Game modes

### Weekly pick'em leagues
- Pick the winner of every game, every week. A correct pick is worth one point.
- **Weekly winner:** most correct picks for the week. Ties go to a three-step tiebreaker on one game (the marked tiebreaker game, or the week's last kickoff):
  1. Closest predicted combined score
  2. Closest predicted home score
  3. Closest predicted away score

  Players still tied after all three share the week. A player who did not enter a tiebreaker score cannot win a tie.
- **Season standings:** total correct picks across the season, with weekly titles, a podium and past champions.
- **Pick matrix:** everyone's picks side by side. Other players' picks stay hidden until each game locks.
- **Pick locks:** the commissioner chooses when picks lock: at each game's kickoff, at the first kickoff of each game day, or at the first kickoff of the week. Locks follow real kickoff times in US Eastern time.
- **Auto-picks:** the league can fill missed picks with the home team, the away team or the better record, and players can choose their own default.
- **Survivor (eliminator):** an optional add-on. Pick one team a week, never the same team twice. Lose or miss a week and you're out.

### Playoff bracket
Pick every playoff game through the Super Bowl, with points per round set by the pool's commissioner and a Super Bowl score as the tiebreaker. Seeds come from ESPN standings and freeze when the bracket locks.

### Super Bowl squares
A 10x10 squares board. Players claim squares, the numbers are drawn, and winners are marked each quarter from the live score.

## Commissioner tools
- League settings: name, lock rule, auto-pick rule, survivor on or off, a password for joining
- Members: kick, ban, transfer the commissioner role, and record who has paid
- Dues and payouts: weekly, season and survivor buy-ins, a prize ledger, Venmo pay links and dues reminder emails
- Pick overrides: enter or fix a player's picks after lock. Every override is logged and shown to the league.
- Past champions for the league's history

## Accounts and email
- Sign in with email and password (with email verification), Google or Apple, through Firebase Authentication.
- [Resend](https://resend.com) sends verification, kickoff reminder and dues reminder emails.
- Kickoff reminders run from two daily Vercel cron jobs (22:00 and 23:00 UTC; see `vercel.json`) and email players who haven't finished their picks.

## Tech stack

| Area | What it uses |
| --- | --- |
| App | [Next.js 16](https://nextjs.org) (App Router, built with webpack), React 19, TypeScript |
| Styling | Tailwind CSS 4, lucide-react icons |
| Auth | Firebase Authentication (email and password, Google, Apple) |
| Database | Cloud Firestore, accessed only from API routes through `firebase-admin`. The browser cannot read or write league data directly; see `firestore.rules`. |
| Scores | ESPN's public NFL scoreboard and standings, cached in Firestore |
| Email | Resend |
| Hosting | Vercel, with Vercel Analytics and Vercel cron jobs |
| Tests | Vitest |

## Running it locally

You need Node.js 20 or newer and a Firebase project with Authentication and Firestore turned on.

```bash
npm install
# create .env.local with the values below
npm run dev   # http://localhost:3000
```

### Environment variables

Put these in `.env.local` for local work, and in the Vercel project settings for production.

| Variable | What it's for |
| --- | --- |
| `NEXT_PUBLIC_FIREBASE_API_KEY` | Firebase web app config (browser sign-in) |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | Firebase web app config |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | Firebase web app config |
| `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | Firebase web app config |
| `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | Firebase web app config |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | Firebase web app config |
| `FIREBASE_PROJECT_ID` | Firebase Admin service account (server) |
| `FIREBASE_CLIENT_EMAIL` | Firebase Admin service account (server) |
| `FIREBASE_PRIVATE_KEY` | Firebase Admin service account (server); keep the `\n` line breaks |
| `RESEND_API_KEY` | Sending email through Resend |
| `NEXT_PUBLIC_APP_URL` | The site's public URL, used in email links |
| `CRON_SECRET` | Bearer token the reminder cron sends (24+ characters) |
| `ADMIN_USERNAME` | Sign-in for the site admin page at `/users` |
| `ADMIN_PASSWORD` | Admin password (12+ characters) |
| `ADMIN_SESSION_SECRET` | Signs admin sessions (32+ characters) |

The production build needs the Firebase and Resend values, because Next.js loads the API routes while it builds.

### Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run build` | Production build |
| `npm start` | Serve the production build |
| `npm run lint` | ESLint |
| `npm test` | Run the Vitest suite once |
| `npm run test:watch` | Run Vitest in watch mode |

## Deploying

The `main` branch deploys to Vercel automatically. Set the environment variables above in the Vercel project, and deploy `firestore.rules` to Firebase when they change.

## Project layout

```
src/
  app/
    page.tsx, HomeClient.tsx   Home page and the signed-out landing page
    league/[id]/               A pick'em league: picks, standings, matrix, survivor, commissioner hub
    bracket/                   Playoff bracket pools
    squares/                   Super Bowl squares boards
    auth/                      Sign in, register and email verification
    users/                     Site admin page
    privacy/, terms/           Legal pages
    api/                       Route handlers; all Firestore reads and writes happen here
      league/                  Create, join, picks, members, payouts, ESPN sync
      bracket/, squares/       Bracket and squares pools
      auth/, user/             Profiles, sign-in helpers, account deletion
      admin/                   Site admin
      cron/reminders/          Kickoff reminder emails
  components/                  UI: picks, leaderboards, pick matrix, commissioner hub, modals
  lib/
    scoring.ts                 Weekly results, tiebreakers, season standings, survivor
    game-lock.ts               Pick lock rules in US Eastern time
    playoff-bracket.ts         Bracket scoring
    espn.ts                    ESPN schedule and score fetching
    storage.ts                 Cached NFL schedule (data/league.json) and ESPN sync
    server-auth.ts             Token checks and membership guards for API routes
    kickoff-reminders.ts       Who gets a reminder email, and sending it
    payouts.ts, dues-email.ts  Dues, prize ledger and Venmo links
    *.test.ts                  Vitest tests
  types/nfl.ts                 Shared types for teams, games, picks and leagues
data/league.json               Bundled NFL schedule used before ESPN data is cached
firestore.rules                Firestore security rules
vercel.json                    Cron schedule
scripts/                       Local-only helper scripts (social post scheduling, load testing); not part of the app
```
