import type { Game } from "@/types/nfl";
import { getDatabase, stripOddsFromGames, syncWeekFromEspn } from "@/lib/storage";

/**
 * How old the shared Firestore copy of a week's schedule may be before a lock check refreshes it
 * from ESPN. Kept short so a game that starts, finishes or gets flexed is seen within minutes.
 */
export const LIVE_SCHEDULE_MAX_AGE_MS = 2 * 60 * 1000;

function cachedGamesFrom(data: FirebaseFirestore.DocumentData | undefined): Game[] | null {
  const games = data?.games;
  return Array.isArray(games) && games.length > 0 ? stripOddsFromGames(games as Game[]) : null;
}

/**
 * Returns the current schedule for one regular-season week, for lock checks.
 *
 * The bundled `data/league.json` is only a seed: it goes stale when the NFL flexes a game, and its
 * statuses never change. Lock checks must use real kickoff times and live status, so this prefers
 * (1) the shared Firestore copy if it was refreshed recently, then (2) a fresh ESPN fetch, then
 * (3) an older Firestore copy, and only then (4) the bundled file.
 */
export async function getLiveWeekGames(
  db: FirebaseFirestore.Firestore,
  week: number,
  seasonYear: number,
  now: number = Date.now()
): Promise<Game[]> {
  let cached: Game[] | null = null;
  try {
    const snap = await db.collection("system_nfl_games").doc(String(week)).get();
    const data = snap.exists ? snap.data() : undefined;
    cached = cachedGamesFrom(data);
    const updatedAt = typeof data?.updatedAt === "string" ? Date.parse(data.updatedAt) : NaN;
    if (cached && Number.isFinite(updatedAt) && now - updatedAt < LIVE_SCHEDULE_MAX_AGE_MS) {
      return cached;
    }
  } catch (err) {
    console.warn(`Live schedule: could not read cached week ${week}:`, err);
  }

  try {
    const synced = await syncWeekFromEspn(week, seasonYear);
    if (synced.synced && synced.games.length > 0) return stripOddsFromGames(synced.games);
  } catch (err) {
    console.warn(`Live schedule: ESPN refresh failed for week ${week}:`, err);
  }

  if (cached) return cached;
  return getDatabase().gamesByWeek[week] || [];
}

/**
 * Every week's schedule for survivor checks: the bundled seed, overlaid with the shared Firestore
 * copies (which carry final scores), and `liveWeek` replaced with already-fetched live games.
 */
export async function getEffectiveGamesByWeek(
  db: FirebaseFirestore.Firestore,
  liveWeek?: { week: number; games: Game[] }
): Promise<Record<number, Game[]>> {
  const gamesByWeek: Record<number, Game[]> = { ...getDatabase().gamesByWeek };
  try {
    const snap = await db.collection("system_nfl_games").get();
    snap.forEach((doc) => {
      const w = parseInt(doc.id, 10);
      const games = cachedGamesFrom(doc.data());
      if (!isNaN(w) && games) gamesByWeek[w] = games;
    });
  } catch (err) {
    console.warn("Live schedule: could not read cached weeks:", err);
  }
  if (liveWeek && liveWeek.games.length > 0) gamesByWeek[liveWeek.week] = liveWeek.games;
  return gamesByWeek;
}
