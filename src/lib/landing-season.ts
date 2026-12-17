// What the signed-out landing page leads with, based on the date.

export type PoolModeTab = "pickem" | "bracket" | "squares";

export type FootballSeasonPhase = "regular" | "playoffs" | "superbowl" | "offseason";

export interface SeasonalContext {
  phase: FootballSeasonPhase;
  defaultTab: PoolModeTab;
  badgeText: string;
  badgeHighlight: PoolModeTab;
  headlineHighlight: string;
  /** Order the three games are shown in across the landing page. */
  modeOrder: PoolModeTab[];
}

/**
 * Pick'em & Survivor are still a test bed: they launch for real with the
 * 2027 regular season. Until then the landing page leads with Bracket and
 * Squares and labels Pick'em as coming next season. Flip this to true when
 * Pick'em goes live.
 */
export const PICKEM_LAUNCHED = false;

/** Label shown on Pick'em & Survivor until PICKEM_LAUNCHED is true. */
export const PICKEM_COMING_LABEL = "Coming 2027 Season";

// 2026 postseason. Wild Card kickoff matches DEFAULT_BRACKET_LOCK_TIME in bracket-server.ts.
const WILD_CARD_KICKOFF_MS = Date.parse("2027-01-16T21:30:00.000Z"); // Sat Jan 16, 4:30 PM ET
const POSTSEASON_BANNER_END_MS = Date.parse("2027-02-16T05:00:00.000Z"); // Tue Feb 16, midnight ET

const POSTSEASON_ORDER: PoolModeTab[] = ["bracket", "squares", "pickem"];
const SUPER_BOWL_ORDER: PoolModeTab[] = ["squares", "bracket", "pickem"];
const PICKEM_FIRST_ORDER: PoolModeTab[] = ["pickem", "bracket", "squares"];

export function getSeasonalContext(now: Date = new Date()): SeasonalContext {
  const month = now.getMonth(); // 0 = Jan, 1 = Feb, 8 = Sept, ... 11 = Dec
  const day = now.getDate();

  // Super Bowl Season: Late Jan (approx Jan 22) through Feb 20
  if ((month === 0 && day >= 22) || (month === 1 && day <= 20)) {
    return {
      phase: "superbowl",
      defaultTab: "squares",
      badgeText: "Super Bowl Season • 100-Square Pools",
      badgeHighlight: "squares",
      headlineHighlight: "Super Bowl Squares",
      modeOrder: SUPER_BOWL_ORDER,
    };
  }

  const playoffs: SeasonalContext = {
    phase: "playoffs",
    defaultTab: "bracket",
    badgeText: "NFL Playoffs Active • Playoff Bracket Challenge",
    badgeHighlight: "bracket",
    headlineHighlight: "Playoff Brackets",
    modeOrder: POSTSEASON_ORDER,
  };

  // NFL Playoffs: Early to mid January (Jan 1 - Jan 21)
  if (month === 0 && day < 22) return playoffs;

  // Regular Season: September through December
  if (month >= 8 && month <= 11) {
    // Before Pick'em launches, the late regular season sells the postseason games.
    if (!PICKEM_LAUNCHED) return { ...playoffs, phase: "regular" };
    return {
      phase: "regular",
      defaultTab: "pickem",
      badgeText: "NFL Season Active • Pick'em & Survivor",
      badgeHighlight: "pickem",
      headlineHighlight: "Pick'em & Survivor",
      modeOrder: PICKEM_FIRST_ORDER,
    };
  }

  // Off-season / Preseason (March to August)
  return {
    phase: "offseason",
    defaultTab: "pickem",
    badgeText: "NFL Pools & Squares • 100% Free",
    badgeHighlight: "pickem",
    headlineHighlight: "NFL Pools",
    modeOrder: PICKEM_FIRST_ORDER,
  };
}

export interface PostseasonBanner {
  /** Desktop wording. */
  text: string;
  /** Phone wording: short enough for one line at 390px. */
  short: string;
}

/** Note under the landing page headline during the postseason, or null. */
export function getPostseasonBanner(now: Date = new Date()): PostseasonBanner | null {
  const t = now.getTime();
  if (t < Date.parse("2026-12-01T05:00:00.000Z")) return null;
  if (t < WILD_CARD_KICKOFF_MS) {
    return {
      text: "2026 Playoff Brackets & Super Bowl Squares are open. Wild Card weekend starts Jan 16.",
      short: "Brackets & Squares open · Wild Card Jan 16",
    };
  }
  if (t < POSTSEASON_BANNER_END_MS) {
    return {
      text: "Super Bowl LXI Squares boards are open. Start one for your party.",
      short: "Super Bowl LXI Squares are open",
    };
  }
  return null;
}
