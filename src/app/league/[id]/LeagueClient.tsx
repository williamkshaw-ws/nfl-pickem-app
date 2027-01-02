"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef, use } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { auth } from "@/lib/firebase";
import {
  Game,
  User,
  UserPicks,
  WeeklyPlayerResult,
  SeasonPlayerStanding,
  LeagueSettings,
  TiebreakerPrediction,
  EliminatorStatus,
  type OverrideLogEntry,
} from "@/types/nfl";
import { Header } from "@/components/Header";
import { NavigationTabs, TabType } from "@/components/NavigationTabs";
import { WeeklyPicks } from "@/components/WeeklyPicks";
import { Loader2, AlertCircle, AlertTriangle, CheckCircle2, Settings, CreditCard, ArrowRight, Clock, X, UserPlus, Lock } from "lucide-react";

const OverallStandings = dynamic(
  () => import("@/components/OverallStandings").then((m) => m.OverallStandings)
);
const PickMatrix = dynamic(
  () => import("@/components/PickMatrix").then((m) => m.PickMatrix)
);
const EliminatorPool = dynamic(
  () => import("@/components/EliminatorPool").then((m) => m.EliminatorPool)
);
const CommissionerHub = dynamic(
  () => import("@/components/CommissionerHub").then((m) => m.CommissionerHub)
);
import { authFetch } from "@/lib/api-client";
import { getPayoutConfig, formatMoney, describeDues, buildVenmoPayUrl } from "@/lib/payouts";
import { calculateWeeklyResults, resolveEffectiveAutoPickPolicy } from "@/lib/scoring";
import { firstKickoffOfGameDay } from "@/lib/game-lock";
import type { AppError } from "@/lib/errors";

const UserSettingsModal = dynamic(
  () => import("@/components/UserSettingsModal").then((m) => m.UserSettingsModal),
  { ssr: false }
);

const VALID_TABS: TabType[] = ["picks", "season", "matrix", "eliminator", "commissioner"];

interface LeagueApiResponse {
  settings: LeagueSettings;
  users: User[];
  gamesByWeek: Record<number, Game[]>;
  activeWeek: number;
  currentUserId: string;
  allPicks: UserPicks[];
  activeUserPicks?: UserPicks;
  weeklyResults: WeeklyPlayerResult[];
  seasonStandings: SeasonPlayerStanding[];
  eliminatorStatus: EliminatorStatus[];
  availableWeeks: number[];
  isSeasonOver?: boolean;
  isCommissioner?: boolean;
  isGuest?: boolean;
  overrideLogs?: OverrideLogEntry[];
  paidMembers?: Record<string, boolean>;
  payoutRecords?: Record<string, { paidOut: boolean; paidAt?: string | null }>;
  currentUserPaid?: boolean;
}

export default function LeagueClient({ params }: { params: Promise<{ id: string }> }) {
  const { id: leagueId } = use(params);
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();

  const [activeTab, setActiveTab] = useState<TabType>(() => {
    if (typeof window !== "undefined") {
      const t = new URLSearchParams(window.location.search).get("tab") as TabType | null;
      if (t && VALID_TABS.includes(t)) return t;
    }
    return "picks";
  });
  const [activeWeek, setActiveWeek] = useState<number>(() => {
    if (typeof window !== "undefined") {
      const w = parseInt(new URLSearchParams(window.location.search).get("week") || "", 10);
      if (Number.isInteger(w) && w >= 1 && w <= 18) return w;
    }
    return 1;
  });
  const [hasUrlWeek] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      const w = parseInt(new URLSearchParams(window.location.search).get("week") || "", 10);
      return Number.isInteger(w) && w >= 1 && w <= 18;
    }
    return false;
  });
  const [data, setData] = useState<LeagueApiResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [notification, setNotification] = useState<string | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState<boolean>(false);
  const [showUnsavedModal, setShowUnsavedModal] = useState<boolean>(false);
  const [showFallbackSettings, setShowFallbackSettings] = useState<boolean>(false);
  const [showJoinModal, setShowJoinModal] = useState<boolean>(false);
  const [joinPassword, setJoinPassword] = useState<string>("");
  const [joinError, setJoinError] = useState<string>("");
  const [isJoining, setIsJoining] = useState<boolean>(false);
  const [pendingNavigation, setPendingNavigation] = useState<
    { type: "tab"; target: TabType } | { type: "week"; target: number } | null
  >(null);
  const [dismissedWeeks, setDismissedWeeks] = useState<Record<number, boolean>>({});
  const [currentTime, setCurrentTime] = useState<number>(() => Date.now());

  useEffect(() => {
    const interval = setInterval(() => {
      setCurrentTime(Date.now());
    }, 30000);
    return () => clearInterval(interval);
  }, []);

  const showToast = (message: string) => {
    setNotification(message);
    setTimeout(() => {
      setNotification(null);
    }, 3000);
  };

  useEffect(() => {
    if (typeof window !== "undefined" && leagueId) {
      localStorage.setItem("last_active_league", leagueId);
    }
  }, [leagueId]);

  const lastFetchTimeRef = useRef<number>(0);
  const hasFreshDataRef = useRef<boolean>(false);

  const cacheKey = useCallback(
    (uid: string | undefined) => `league_cache_v1:${leagueId}:${uid || "guest"}`,
    [leagueId]
  );

  const loadLeagueData = useCallback(async (week?: number, isBackground = false) => {
    try {
      lastFetchTimeRef.current = Date.now();
      const params = new URLSearchParams();
      if (week !== undefined) params.set("week", String(week));
      if (isBackground) params.set("mode", "poll");
      const qs = params.toString();
      const url = qs ? `/api/league/${leagueId}?${qs}` : `/api/league/${leagueId}`;

      const res = await authFetch(url);
      if (!res.ok) {
        if (res.status === 404 && !isBackground) {
          // League no longer exists: drop any stale snapshot so the "unavailable" screen shows
          try {
            localStorage.removeItem(cacheKey(auth.currentUser?.uid));
          } catch {}
          hasFreshDataRef.current = true;
          setData(null);
        }
        throw new Error("Failed to fetch league data");
      }
      const json: LeagueApiResponse = await res.json();
      const isFirstFresh = !hasFreshDataRef.current;
      hasFreshDataRef.current = true;

      // Snapshot full loads of the default (current) week so the next visit renders instantly
      if (!isBackground && json.activeWeek === json.settings.currentWeek) {
        try {
          localStorage.setItem(
            cacheKey(json.currentUserId === "guest" ? undefined : json.currentUserId),
            JSON.stringify({ savedAt: Date.now(), data: json })
          );
        } catch {
          // Storage full or unavailable; non-critical
        }
      }

      setData((prev) => {
        // Keep the same activeUserPicks reference when unchanged so in-progress pick edits aren't reset
        const sameUserPicks =
          !!prev &&
          prev.activeWeek === json.activeWeek &&
          JSON.stringify(prev.activeUserPicks ?? null) === JSON.stringify(json.activeUserPicks ?? null);
        const stableUserPicks = sameUserPicks ? prev!.activeUserPicks : json.activeUserPicks;

        // Replace (not merge) cached snapshot data on the first fresh response
        if (!prev || isFirstFresh) return { ...json, activeUserPicks: stableUserPicks };
        // Merge picks: keep cached weeks while refreshing activeWeek (and any weeks returned)
        const updatedWeeks = new Set<number>([
          json.activeWeek,
          ...json.allPicks.map((p) => p.week),
        ]);
        const mergedPicks = [
          ...prev.allPicks.filter((p) => !updatedWeeks.has(p.week)),
          ...json.allPicks,
        ];
        return {
          ...json,
          activeUserPicks: stableUserPicks,
          gamesByWeek: {
            ...prev.gamesByWeek,
            ...json.gamesByWeek,
          },
          allPicks: mergedPicks,
          overrideLogs: json.overrideLogs ?? prev.overrideLogs,
        };
      });
      // Only set initial activeWeek if week was not explicitly requested
      if (week === undefined) {
        setActiveWeek(json.activeWeek);
      }
      setLastUpdatedAt(Date.now());
    } catch (err) {
      console.error("Error loading league data:", err);
    } finally {
      if (!isBackground) {
        setLoading(false);
      }
    }
  }, [leagueId, cacheKey]);

  // Hydrate cached league snapshot immediately on mount without waiting for Firebase Auth
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled || hasFreshDataRef.current) return;
      try {
        const lastUid = localStorage.getItem("last_auth_uid") || undefined;
        const raw = localStorage.getItem(cacheKey(lastUid));
        if (raw) {
          const cached = JSON.parse(raw) as { savedAt: number; data: LeagueApiResponse };
          const cachedOk =
            cached?.data &&
            (!hasUrlWeek || cached.data.activeWeek === activeWeek) &&
            Date.now() - (cached.savedAt || 0) < 7 * 24 * 60 * 60 * 1000;
          if (cachedOk) {
            setData(cached.data);
            if (!hasUrlWeek) setActiveWeek(cached.data.activeWeek);
            setLastUpdatedAt(cached.savedAt);
            setLoading(false);
          }
        }
      } catch {
        // Ignore corrupt cache
      }
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey]);

  useEffect(() => {
    if (authLoading) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data from the API on mount; the fetch sets loading state
    loadLeagueData(hasUrlWeek ? activeWeek : undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, loadLeagueData]);

  // Sync activeTab and activeWeek into URL query params without triggering full page reloads
  useEffect(() => {
    if (typeof window === "undefined" || loading || !data) return;
    const url = new URL(window.location.href);
    url.searchParams.set("tab", activeTab);
    url.searchParams.set("week", String(activeWeek));
    window.history.replaceState(window.history.state, "", url.toString());
  }, [activeTab, activeWeek, loading, data]);

  // Listen to browser Back/Forward navigation for tab & week state
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      const t = params.get("tab") as TabType | null;
      if (t && VALID_TABS.includes(t)) {
        setActiveTab(t);
      }
      const w = parseInt(params.get("week") || "", 10);
      if (Number.isInteger(w) && w >= 1 && w <= 18) {
        setActiveWeek(w);
      }
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  // Default guest visitors to the Season Standings tab
  useEffect(() => {
    if (!authLoading && !user && activeTab === "picks") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- guests have no picks tab, but can still switch tabs
      setActiveTab("season");
    }
  }, [authLoading, user, activeTab]);

  // Silently refresh live scores in the background (every 20s during live games, otherwise 60s)
  useEffect(() => {
    if (authLoading) return;

    const games = data?.gamesByWeek[activeWeek] || [];
    const now = Date.now();
    const hasLiveGames = games.some(
      (g) =>
        g.status?.state === "in" ||
        (!g.status?.completed &&
          now >= new Date(g.date).getTime() &&
          now <= new Date(g.date).getTime() + 4.5 * 3600 * 1000)
    );
    const pollInterval = hasLiveGames ? 20_000 : 60_000;

    const interval = setInterval(() => {
      loadLeagueData(activeWeek, true);
    }, pollInterval);

    // Immediately fetch latest scores when tab becomes active / device unlocked (debounced 4s)
    const handleFocusOrVisible = () => {
      if (document.visibilityState === "visible") {
        if (Date.now() - lastFetchTimeRef.current < 4000) return;
        loadLeagueData(activeWeek, true);
      }
    };

    window.addEventListener("focus", handleFocusOrVisible);
    document.addEventListener("visibilitychange", handleFocusOrVisible);

    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", handleFocusOrVisible);
      document.removeEventListener("visibilitychange", handleFocusOrVisible);
    };
  }, [authLoading, user, activeWeek, loadLeagueData, data?.gamesByWeek]);

  // Reset scroll to top whenever changing tabs
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;

    const raf = requestAnimationFrame(() => {
      window.scrollTo(0, 0);
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    });

    return () => cancelAnimationFrame(raf);
  }, [activeTab]);

  const handleWeekChange = (week: number) => {
    setActiveWeek(week);
    // Optimistically compute weeklyResults and activeUserPicks from cached data for 0ms instant week switching
    setData((prev) => {
      if (!prev) return prev;
      const gamesForTargetWeek = prev.gamesByWeek[week] || [];
      const nextWeeklyResults = calculateWeeklyResults(
        gamesForTargetWeek,
        prev.users,
        prev.allPicks,
        week,
        prev.settings.pickemEnabled !== false ? (prev.settings.autoPickPolicy || "none") : "none",
        prev.settings.lockPolicy,
        Date.now(),
        prev.settings.allowUserAutoPick !== false,
        prev.settings.pickemEnabled !== false ? prev.settings.autoPickHistory : []
      );
      const nextActiveUserPicks = prev.allPicks.find(
        (p) => p.userId === prev.currentUserId && p.week === week
      );
      return {
        ...prev,
        activeWeek: week,
        weeklyResults: nextWeeklyResults,
        activeUserPicks: nextActiveUserPicks,
      };
    });
    loadLeagueData(week, true);
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  };

  const handleTabChange = (newTab: TabType) => {
    if (newTab === activeTab) {
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (activeTab === "picks" && hasUnsavedChanges) {
      setPendingNavigation({ type: "tab", target: newTab });
      setShowUnsavedModal(true);
      return;
    }
    setActiveTab(newTab);
    window.scrollTo(0, 0);
  };

  const handleSelectWeek = (week: number) => {
    if (week === activeWeek) return;
    if (activeTab === "picks" && hasUnsavedChanges) {
      setPendingNavigation({ type: "week", target: week });
      setShowUnsavedModal(true);
      return;
    }
    handleWeekChange(week);
  };

  const handleStayAndSave = () => {
    setShowUnsavedModal(false);
    setPendingNavigation(null);
  };

  const handleDiscardAndLeave = () => {
    const nextNav = pendingNavigation;
    if (typeof window !== "undefined" && leagueId && user?.id) {
      try {
        localStorage.removeItem(`pocketpicks_draft_v1:${leagueId}:${user.id}:w${activeWeek}`);
      } catch {}
    }
    setHasUnsavedChanges(false);
    setShowUnsavedModal(false);
    setPendingNavigation(null);

    if (!nextNav) return;
    if (nextNav.type === "tab") {
      setActiveTab(nextNav.target);
    } else if (nextNav.type === "week") {
      handleWeekChange(nextNav.target);
    }
  };

  const handleSyncToEspn = async (week?: number) => {
    setIsSyncing(true);
    const targetWeek = week ?? activeWeek;
    try {
      const res = await authFetch(`/api/league/${leagueId}/sync`, {
        method: "POST",
        body: JSON.stringify({ week: targetWeek }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to sync scores");
      await loadLeagueData(activeWeek);
      showToast(json.message || "Scores synced from ESPN!");
    } catch (caught) {
      const err = caught as AppError;
      console.error(err);
      showToast(err.message || "Failed to sync scores with ESPN");
    } finally {
      setIsSyncing(false);
    }
  };

  const savePicksFor = async (
    targetUserId: string,
    week: number,
    picks: Record<string, string>,
    tiebreaker?: TiebreakerPrediction,
    eliminatorPick?: string,
    isOverride: boolean = false
  ) => {
    const res = await authFetch(`/api/league/${leagueId}/picks`, {
      method: "POST",
      body: JSON.stringify({
        userId: targetUserId,
        week,
        picks,
        tiebreaker,
        // null (not undefined) so clearing a survivor pick actually removes it
        eliminatorPick: eliminatorPick ?? null,
        isOverride,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json.error || "Failed to save picks");
    }
    await loadLeagueData(activeWeek);
    return json;
  };

  const handleSavePicks = async (
    picks: Record<string, string>,
    tiebreaker?: TiebreakerPrediction,
    eliminatorPick?: string
  ) => {
    if (!data || !user) return;
    try {
      const res = await savePicksFor(user.id, activeWeek, picks, tiebreaker, eliminatorPick, false);
      const timeStr = res.savedAt
        ? new Date(res.savedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" })
        : new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" });

      if (res.lockedIgnored && res.lockedIgnored.length > 0) {
        showToast(`✓ Picks locked in at ${timeStr}! (Note: ${res.lockedIgnored.join(", ")} already kicked off)`);
      } else {
        showToast(`✓ Picks locked in at ${timeStr}`);
      }
    } catch (caught) {
      const err = caught as AppError;
      console.error(err);
      showToast(err.message || "Failed to save picks");
      throw err;
    }
  };

  const handleOverridePicks = async (
    targetUserId: string,
    week: number,
    picks: Record<string, string>,
    tiebreaker?: TiebreakerPrediction,
    eliminatorPick?: string
  ) => {
    try {
      const res = await savePicksFor(targetUserId, week, picks, tiebreaker, eliminatorPick, true);
      const timeStr = res.savedAt
        ? new Date(res.savedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" })
        : new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" });
      showToast(`✓ Commissioner override saved at ${timeStr}!`);
    } catch (caught) {
      const err = caught as AppError;
      console.error(err);
      showToast(err.message || "Failed to override pick");
      throw err;
    }
  };

  const handleUpdateSettings = async (updates: Partial<LeagueSettings>) => {
    try {
      const res = await authFetch(`/api/league/${leagueId}`, {
        method: "PUT",
        body: JSON.stringify(updates),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || "Failed to update settings");
      }
      await loadLeagueData(activeWeek);
      showToast("Settings updated successfully!");
    } catch (caught) {
      const err = caught as AppError;
      console.error(err);
      showToast(err.message || "Failed to update settings");
    }
  };

  const handleJoinCurrentLeague = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setIsJoining(true);
    setJoinError("");
    try {
      const res = await authFetch("/api/league/join", {
        method: "POST",
        body: JSON.stringify({
          code: leagueId,
          password: joinPassword.trim(),
        }),
      });
      const resData = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(resData.error || "Failed to join league");
      }
      setShowJoinModal(false);
      setJoinPassword("");
      try {
        localStorage.setItem("last_active_league", leagueId);
      } catch {}
      showToast("Joined league successfully!");
      await loadLeagueData(activeWeek);
    } catch (caught) {
      const err = caught as AppError;
      setJoinError(err.message || "Failed to join league");
    } finally {
      setIsJoining(false);
    }
  };

  const handleTogglePaid = async (targetUserId: string, newPaid: boolean) => {
    // Optimistically update local state immediately
    setData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        paidMembers: {
          ...(prev.paidMembers || {}),
          [targetUserId]: newPaid,
        },
      };
    });

    try {
      const res = await authFetch(`/api/league/${leagueId}/members/paid`, {
        method: "POST",
        body: JSON.stringify({ userId: targetUserId, paid: newPaid }),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || "Failed to update paid status");
      }
      const targetUser = data?.users.find((u) => u.id === targetUserId);
      showToast(`✓ Marked ${targetUser?.name || "Player"} as ${newPaid ? "Paid" : "Unpaid"}`);
    } catch (caught) {
      const err = caught as AppError;
      console.error("Toggle paid error:", err);
      showToast(err.message || "Failed to update payment status");
      await loadLeagueData(activeWeek); // Revert on failure
    }
  };

  const handleTogglePayout = async (key: string, newPaidOut: boolean) => {
    // Optimistically update local state immediately
    setData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        payoutRecords: {
          ...(prev.payoutRecords || {}),
          [key]: {
            paidOut: newPaidOut,
            paidAt: newPaidOut ? new Date().toISOString() : null,
          },
        },
      };
    });

    try {
      const res = await authFetch(`/api/league/${leagueId}/payouts`, {
        method: "POST",
        body: JSON.stringify({ key, paidOut: newPaidOut }),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || "Failed to update payout record");
      }
      showToast(newPaidOut ? "✓ Prize marked as Paid Out" : "Prize marked as Pending");
    } catch (caught) {
      const err = caught as AppError;
      console.error("Toggle payout error:", err);
      showToast(err.message || "Failed to update payout record");
      await loadLeagueData(activeWeek);
    }
  };

  const handleNudgeUnpaid = async () => {
    try {
      const res = await authFetch(`/api/league/${leagueId}/members/nudge`, {
        method: "POST",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || "Failed to send dues reminders");
      }
      showToast(json.message || "Dues reminder emails sent!");
    } catch (err) {
      console.error("Nudge unpaid error:", err);
      throw err;
    }
  };

  const handleDeleteLeague = async () => {
    try {
      const res = await authFetch(`/api/league/${leagueId}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || "Failed to delete league");
      }
      showToast("League deleted successfully!");
      if (typeof window !== "undefined") {
        localStorage.removeItem("last_active_league");
      }
      // Redirect to dashboard router after a short delay
      setTimeout(() => {
        router.push("/");
      }, 1500);
    } catch (err) {
      console.error(err);
      showToast("Failed to delete league");
    }
  };

  const handleTransferCommissioner = async (newCommissionerId: string) => {
    try {
      const res = await authFetch(`/api/league/${leagueId}/members/transfer`, {
        method: "POST",
        body: JSON.stringify({ newCommissionerId }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to transfer commissioner role");
      }
      showToast("Commissioner role successfully transferred!");
      await loadLeagueData(activeWeek);
      setActiveTab("picks");
    } catch (err) {
      console.error(err);
      throw err;
    }
  };

  const formatKickoffDetail = (timestamp: number, currentMs: number) => {
    const d = new Date(timestamp);
    const diffMs = timestamp - currentMs;
    if (diffMs <= 0) return "Starting soon";

    const diffMinutes = Math.floor(diffMs / (1000 * 60));
    const diffHours = Math.floor(diffMinutes / 60);
    const diffDays = Math.floor(diffHours / 24);

    let countdown = "";
    if (diffDays > 0) {
      const remHours = diffHours % 24;
      countdown = remHours > 0 ? `${diffDays}d ${remHours}h` : `${diffDays}d`;
    } else if (diffHours > 0) {
      const remMinutes = diffMinutes % 60;
      countdown = remMinutes > 0 ? `${diffHours}h ${remMinutes}m` : `${diffHours}h`;
    } else {
      countdown = `${diffMinutes}m`;
    }

    const timeStr = d.toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });

    return `${timeStr} (in ${countdown})`;
  };

  const unsubmittedStatus = useMemo(() => {
    if (!user || !data || data.isGuest || data.isSeasonOver) return null;

    const games = data.gamesByWeek[activeWeek] || [];
    if (games.length === 0) return null;

    const lockPolicy = data.settings.lockPolicy;
    const now = currentTime;
    const isSurvivorOnly = data.settings.pickemEnabled === false;

    // Compute lock status and lock timestamp for each game
    const unlockedGamesWithLockTime = games
      .map((game) => {
        const isCompleted = game.status.completed;
        const isLive = game.status.state === "in";
        const gameTime = new Date(game.date).getTime();
        let isGameLocked = isCompleted || isLive || now >= gameTime;
        let lockTime = gameTime;

        if (lockPolicy === "week") {
          const firstGameOfWeek = Math.min(...games.map((g) => new Date(g.date).getTime()));
          lockTime = firstGameOfWeek;
          if (now >= firstGameOfWeek) isGameLocked = true;
        } else if (lockPolicy === "day") {
          const firstGameOfDay = firstKickoffOfGameDay(game.date, games);
          lockTime = firstGameOfDay;
          if (now >= firstGameOfDay) isGameLocked = true;
        }

        return {
          game,
          isGameLocked,
          lockTime,
        };
      })
      .filter((item) => !item.isGameLocked);

    if (unlockedGamesWithLockTime.length === 0) return null;

    // In Pick'em mode: count games that have no pick
    const userPicks = data.activeUserPicks?.picks || {};
    const unpickedGames = !isSurvivorOnly
      ? unlockedGamesWithLockTime.filter((item) => !userPicks[item.game.id])
      : [];

    // In Eliminator mode: check if survivor pick is missing
    const userElimStatus = data.eliminatorStatus?.find((s) => s.userId === user.id);
    const isUserEliminated = userElimStatus?.status === "Eliminated";
    const isEliminatedPrior =
      isUserEliminated &&
      (userElimStatus?.eliminatedWeek === undefined || userElimStatus.eliminatedWeek < activeWeek);

    const missingSurvivor =
      Boolean(data.settings.eliminatorEnabled) &&
      !isEliminatedPrior &&
      !data.activeUserPicks?.eliminatorPick;

    if (unpickedGames.length === 0 && !missingSurvivor) {
      return null;
    }

    // Calculate earliest upcoming lock time among unsubmitted items
    const relevantLockTimes: number[] = [];
    if (unpickedGames.length > 0) {
      relevantLockTimes.push(...unpickedGames.map((item) => item.lockTime));
    }
    if (missingSurvivor) {
      relevantLockTimes.push(...unlockedGamesWithLockTime.map((item) => item.lockTime));
    }
    const earliestLockTime = Math.min(...relevantLockTimes);

    let title = "";
    let shortTitle = "";
    if (unpickedGames.length > 0 && missingSurvivor) {
      title = `You have ${unpickedGames.length} unsubmitted pick${
        unpickedGames.length > 1 ? "s" : ""
      } & missing Survivor pick for Week ${activeWeek}`;
      shortTitle = `${unpickedGames.length} picks & Survivor missing (Wk ${activeWeek})`;
    } else if (unpickedGames.length > 0) {
      title = `You have ${unpickedGames.length} unsubmitted pick${
        unpickedGames.length > 1 ? "s" : ""
      } for Week ${activeWeek}`;
      shortTitle = `${unpickedGames.length} unsubmitted pick${unpickedGames.length > 1 ? "s" : ""} (Wk ${activeWeek})`;
    } else if (missingSurvivor) {
      title = `Missing Survivor pick for Week ${activeWeek}`;
      shortTitle = `Survivor pick needed (Wk ${activeWeek})`;
    }

    return {
      unpickedCount: unpickedGames.length,
      missingSurvivor,
      earliestLockTime,
      title,
      shortTitle,
    };
  }, [user, data, activeWeek, currentTime]);

  const handleGoToPicks = () => {
    if (activeTab !== "picks") {
      handleTabChange("picks");
    }
    setTimeout(() => {
      const el = document.getElementById("weekly-picks-container");
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }, 100);
  };

  if (authLoading || loading) {
    return (
      <div className="flex-1 flex flex-col bg-slate-50 dark:bg-slate-950 animate-pulse">
        {/* Header Skeleton */}
        <div className="h-16 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-slate-200 dark:bg-slate-800" />
            <div className="h-5 w-36 rounded-lg bg-slate-200 dark:bg-slate-800" />
          </div>
          <div className="flex items-center gap-2">
            <div className="h-8 w-24 rounded-xl bg-slate-200 dark:bg-slate-800" />
            <div className="w-8 h-8 rounded-xl bg-slate-200 dark:bg-slate-800" />
          </div>
        </div>
        {/* Tabs Skeleton */}
        <div className="hidden md:flex h-12 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 items-center gap-8">
          <div className="h-4 w-20 rounded bg-slate-200 dark:bg-slate-800" />
          <div className="h-4 w-24 rounded bg-slate-200 dark:bg-slate-800" />
          <div className="h-4 w-28 rounded bg-slate-200 dark:bg-slate-800" />
        </div>
        {/* Cards Grid Skeleton */}
        <div className="max-w-7xl mx-auto px-4 pt-6 w-full grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-36 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between"
            >
              <div className="flex justify-between">
                <div className="h-3 w-24 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-3 w-14 rounded bg-slate-200 dark:bg-slate-800" />
              </div>
              <div className="space-y-2.5">
                <div className="h-7 w-full rounded-xl bg-slate-100 dark:bg-slate-800/80" />
                <div className="h-7 w-full rounded-xl bg-slate-100 dark:bg-slate-800/80" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (!data) {
    if (typeof window !== "undefined") {
      localStorage.removeItem("last_active_league");
    }
    return (
      <div className="flex-1 flex items-center justify-center p-4 bg-slate-50 dark:bg-slate-950">
        <div className="text-center p-8 max-w-sm w-full bg-white dark:bg-slate-900 rounded-3xl shadow-sm border border-slate-200 dark:border-slate-800">
          <AlertCircle className="w-12 h-12 text-rose-500 mx-auto mb-4" />
          <p className="text-slate-700 dark:text-slate-300 font-bold mb-1">League Unavailable</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-6">Failed to load league. It may not exist or is unavailable.</p>
          <div className="flex flex-col gap-2">
            <button
              onClick={() => {
                if (typeof window !== "undefined") {
                  localStorage.removeItem("last_active_league");
                  window.location.href = "/?landing=true";
                }
              }}
              className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition cursor-pointer"
            >
              Return to Landing Page
            </button>
            {user && (
              <>
                <button
                  onClick={() => setShowFallbackSettings(true)}
                  className="w-full py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs transition cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Settings className="w-3.5 h-3.5" />
                  Account Settings
                </button>
                <button
                  onClick={() => {
                    if (typeof window !== "undefined") {
                      localStorage.removeItem("last_active_league");
                      auth.signOut().then(() => {
                        window.location.href = "/";
                      });
                    }
                  }}
                  className="w-full py-2 px-4 rounded-xl text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 font-bold text-xs transition cursor-pointer"
                >
                  Sign Out
                </button>
              </>
            )}
          </div>
        </div>

        {showFallbackSettings && (
          <UserSettingsModal
            isOpen={showFallbackSettings}
            onClose={() => setShowFallbackSettings(false)}
            onProfileUpdated={() => router.refresh()}
          />
        )}
      </div>
    );
  }

  const isCommissioner = Boolean(user && (data.isCommissioner || data.settings.commissionerId === user.id));
  const isMember = Boolean(user && data.users?.some((u) => u.id === user.id));
  const isSurvivorOnly = data.settings.pickemEnabled === false;
  const usedEliminatorTeams = (data.allPicks || [])
    .filter((p) => user && p.userId === user.id && p.week !== activeWeek && p.eliminatorPick)
    .map((p) => p.eliminatorPick as string);

  return (
    <div className="flex-1 flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <Header
        settings={data.settings}
        users={data.users}
        currentActiveUserId={user?.id || ""}
        activeWeek={activeWeek}
        availableWeeks={data.availableWeeks}
        currentLeagueId={leagueId}
        onSelectWeek={handleSelectWeek}
        onSyncEspn={handleSyncToEspn}
        isSyncing={isSyncing}
        lastUpdatedAt={lastUpdatedAt}
        currentTime={currentTime}
      />

      <main className="max-w-7xl mx-auto px-4 pt-4 sm:pt-8 pb-6 sm:pb-8 w-full flex-1">
        {!user ? (
          <OverallStandings 
            standings={data.seasonStandings} 
            seasonYear={data.settings.seasonYear || 2026}
            currentUserId=""
            isSeasonOver={data.isSeasonOver}
            settings={data.settings}
          />
        ) : (
          <>
            {/* Non-Member / Spectator Banner */}
            {user && !isMember && (
              <div className="mb-4 p-3.5 sm:p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 border border-amber-500/20">
                    <UserPlus className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-black text-amber-950 dark:text-amber-100">
                      You are viewing this league as a guest
                    </h4>
                    <p className="text-xs text-amber-800/90 dark:text-amber-300/80">
                      You haven&apos;t joined this league yet. Join with code <strong className="font-mono">{leagueId}</strong> to make picks and compete on the leaderboard!
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setJoinError("");
                    setJoinPassword("");
                    setShowJoinModal(true);
                  }}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-black text-xs shadow-sm shadow-emerald-600/30 transition shrink-0 cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Join League</span>
                </button>
              </div>
            )}

            {/* Unpaid Member Venmo Dues Banner (only shown to unpaid members) */}
            {data.settings.venmoHandle && data.currentUserPaid === false && !isCommissioner && (() => {
              const cfg = getPayoutConfig(data.settings);
              const payUrl = buildVenmoPayUrl(
                data.settings.venmoHandle,
                cfg.duesPerPlayer > 0 ? cfg.duesPerPlayer : 0,
                `PocketPicks dues - ${data.settings.leagueName}`
              );
              return (
                <div className="mb-4 p-3.5 sm:p-4 rounded-2xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[#008cff]/10 text-[#008cff] dark:text-[#3ba6ff] flex items-center justify-center shrink-0 border border-[#008cff]/20">
                      <CreditCard className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-xs font-black text-sky-950 dark:text-sky-100 flex items-center gap-1.5 flex-wrap">
                        <span>{cfg.duesPerPlayer > 0 ? `League Buy-In: ${formatMoney(cfg.duesPerPlayer)}` : "League Dues"}</span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300">
                          Payment Pending
                        </span>
                      </div>
                      <div className="text-[11px] text-sky-700 dark:text-sky-300/80 mt-0.5">
                        Pay your commissioner @{data.settings.venmoHandle}{cfg.duesPerPlayer > 0 ? ` (${describeDues(cfg)})` : ""}
                      </div>
                    </div>
                  </div>

                  <a
                    href={payUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#008cff] hover:bg-[#0074d9] text-white text-xs font-black rounded-xl transition shadow-xs shrink-0 cursor-pointer"
                  >
                    <span>{cfg.duesPerPlayer > 0 ? `Pay ${formatMoney(cfg.duesPerPlayer)} with Venmo` : "Pay with Venmo"}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </a>
                </div>
              );
            })()}

            {/* Unsubmitted Picks Warning Banner */}
            {unsubmittedStatus && !dismissedWeeks[activeWeek] && (
              <div className="mb-3 p-2.5 sm:p-3.5 rounded-2xl bg-amber-500/10 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/80 flex items-center justify-between gap-2.5 sm:gap-3 shadow-xs">
                <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                  <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 border border-amber-500/25">
                    <AlertTriangle className="w-4 h-4 sm:w-5 sm:h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-black text-amber-950 dark:text-amber-100 truncate">
                      <span className="sm:hidden">{unsubmittedStatus.shortTitle}</span>
                      <span className="hidden sm:inline">{unsubmittedStatus.title}</span>
                    </div>
                    <div className="text-[11px] sm:text-xs text-amber-800/90 dark:text-amber-300/90 mt-0.5 flex items-center gap-1 truncate">
                      <Clock className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0 opacity-75" />
                      <span>
                        Next lock: {formatKickoffDetail(unsubmittedStatus.earliestLockTime, currentTime)}
                        {(() => {
                          if (unsubmittedStatus.missingSurvivor) {
                            return " • Missed Survivor = eliminated";
                          }
                          const effectiveAuto = resolveEffectiveAutoPickPolicy(
                            user?.autoPickPolicy,
                            data.settings.autoPickPolicy || "none",
                            data.settings.allowUserAutoPick !== false
                          );
                          if (effectiveAuto !== "none") {
                            const label =
                              effectiveAuto === "home"
                                ? "Home"
                                : effectiveAuto === "away"
                                ? "Away"
                                : "Better Record";
                            return ` • Missed picks auto-pick (${label})`;
                          }
                          return " • Missed picks = 0 pts";
                        })()}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleGoToPicks}
                    className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 sm:px-3.5 sm:py-2 bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold rounded-xl transition shadow-xs cursor-pointer active:scale-95"
                  >
                    <span>{activeTab === "picks" ? "Complete" : "Make Picks"}</span>
                    <ArrowRight className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setDismissedWeeks((prev) => ({ ...prev, [activeWeek]: true }))}
                    aria-label="Dismiss banner"
                    className="p-1 sm:p-2 text-amber-700/70 hover:text-amber-900 dark:text-amber-400/70 dark:hover:text-amber-200 rounded-xl hover:bg-amber-500/10 transition cursor-pointer"
                    title="Dismiss for now"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            <NavigationTabs 
              activeTab={activeTab} 
              onTabChange={handleTabChange} 
              activeWeek={activeWeek}
              picksCount={
                isSurvivorOnly
                  ? (data.activeUserPicks?.eliminatorPick ? 1 : 0)
                  : Object.keys(data.activeUserPicks?.picks || {}).length
              }
              totalGames={(data.gamesByWeek[activeWeek] || []).length}
              hasWeeklyWinner={false}
              isCommissioner={isCommissioner}
              pickemEnabled={!isSurvivorOnly}
              eliminatorEnabled={data.settings.eliminatorEnabled}
            />

            <div id="weekly-picks-container" className="mt-8">
              {activeTab === "picks" && (
                <WeeklyPicks
                  key={`${leagueId}_${activeWeek}`}
                  leagueId={leagueId}
                  games={data.gamesByWeek[activeWeek] || []}
                  activeWeek={activeWeek}
                  currentUser={{
                    id: user.id,
                    name: user.name,
                    avatarColor: data.users?.find((u) => u.id === user.id)?.avatarColor || user.avatarColor || "bg-emerald-600"
                  } as User}
                  existingPicks={data.activeUserPicks}
                  lockPolicy={data.settings.lockPolicy}
                  eliminatorEnabled={data.settings.eliminatorEnabled}
                  pickemEnabled={!isSurvivorOnly}
                  usedEliminatorTeams={usedEliminatorTeams}
                  eliminatorStatus={data.eliminatorStatus}
                  totalMembersCount={data.users?.length}
                  isCommissionerEditMode={false}
                  onDirtyChange={setHasUnsavedChanges}
                  onSavePicks={handleSavePicks}
                />
              )}

          {activeTab === "matrix" && (
            <PickMatrix
              games={data.gamesByWeek[activeWeek] || []}
              users={data.users}
              allPicks={data.allPicks}
              activeWeek={activeWeek}
              currentUserId={user?.id || ""}
              lockPolicy={data.settings.lockPolicy}
              eliminatorEnabled={data.settings.eliminatorEnabled}
              eliminatorStatus={data.eliminatorStatus}
              weeklyResults={data.weeklyResults}
              settings={data.settings}
              overrideLogs={data.overrideLogs}
            />
          )}

          {activeTab === "season" && (
            <OverallStandings 
              standings={data.seasonStandings} 
              seasonYear={data.settings.seasonYear || 2026}
              currentUserId={user?.id || ""}
              isSeasonOver={data.isSeasonOver}
              settings={data.settings}
            />
          )}

          {activeTab === "eliminator" && (
            <EliminatorPool
              users={data.users}
              eliminatorStatus={data.eliminatorStatus}
              activeWeek={activeWeek}
              availableWeeks={data.availableWeeks}
              currentUserId={user?.id || ""}
              settings={data.settings}
            />
          )}

          {activeTab === "commissioner" && isCommissioner && (
            <CommissionerHub
              leagueId={leagueId}
              games={data.gamesByWeek[activeWeek] || []}
              activeWeek={activeWeek}
              settings={data.settings}
              users={data.users}
              allPicks={data.allPicks}
              eliminatorStatus={data.eliminatorStatus}
              seasonStandings={data.seasonStandings}
              isSeasonOver={data.isSeasonOver}
              overrideLogs={data.overrideLogs}
              paidMembers={data.paidMembers}
              payoutRecords={data.payoutRecords}
              onTogglePaid={handleTogglePaid}
              onTogglePayout={handleTogglePayout}
              onNudgeUnpaid={handleNudgeUnpaid}
              onDeleteLeague={handleDeleteLeague}
              onOverridePicks={handleOverridePicks}
              onUpdateSettings={handleUpdateSettings}
              onRemoveUser={async () => {
                await loadLeagueData();
                showToast("Member removed from league.");
              }}
              onTransferCommissioner={handleTransferCommissioner}
            />
          )}
          {activeTab === "commissioner" && !isCommissioner && (
            <div className="text-center p-8 bg-white dark:bg-slate-900 rounded-3xl shadow-sm border border-slate-200 dark:border-slate-800">
              <AlertCircle className="w-12 h-12 text-slate-400 mx-auto mb-4" />
              <p className="text-slate-500 dark:text-slate-400 font-medium text-lg">You must be the League Commissioner to view Commissioner Settings.</p>
            </div>
          )}
        </div>
      </>
    )}
  </main>

      {/* Unsaved Changes Exit Guard Modal */}
      {showUnsavedModal && (
        <div 
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200"
          onClick={handleStayAndSave}
        >
          <div 
            className="relative w-full max-w-sm bg-white dark:bg-slate-900 rounded-3xl p-6 shadow-2xl border border-slate-100 dark:border-slate-800 text-center animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-12 h-12 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto mb-4 border border-amber-200/50 dark:border-amber-900/40">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <h3 className="text-lg font-black text-slate-900 dark:text-white tracking-tight">
              Unsaved Picks
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 font-medium leading-relaxed">
              You have unsaved picks for Week {activeWeek}. If you leave without saving, your draft selections will be lost.
            </p>

            <div className="mt-6 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={handleStayAndSave}
                className="w-full py-3 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm shadow-md shadow-emerald-500/20 transition-all cursor-pointer"
              >
                Stay & Save
              </button>
              <button
                type="button"
                onClick={handleDiscardAndLeave}
                className="w-full py-2.5 px-4 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 font-semibold text-xs transition-all border border-slate-200/60 dark:border-slate-700/60 hover:border-rose-200 dark:hover:border-rose-800/60 cursor-pointer"
              >
                Discard & Leave
              </button>
            </div>
          </div>
        </div>
      )}

      {showJoinModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-8 shadow-2xl border border-slate-200 dark:border-slate-800 text-center">
            <div className="w-12 h-12 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-2xl flex items-center justify-center mx-auto mb-4 border border-emerald-500/20">
              <UserPlus className="w-6 h-6" />
            </div>
            <h3 className="text-xl font-black text-slate-900 dark:text-white mb-1">
              Join {data.settings.leagueName}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-6 font-mono font-bold">
              League Code: {leagueId}
            </p>

            <form onSubmit={handleJoinCurrentLeague} className="space-y-4 text-left">
              {data.settings.hasPassword && (
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-emerald-500" />
                    <span>League Password</span>
                  </label>
                  <input
                    type="password"
                    placeholder="Enter league password"
                    value={joinPassword}
                    onChange={(e) => {
                      setJoinPassword(e.target.value);
                      if (joinError) setJoinError("");
                    }}
                    autoFocus
                    required
                    className="w-full py-2.5 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm font-semibold focus:outline-none focus:border-emerald-500 transition-colors"
                  />
                </div>
              )}

              {joinError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                  <span>{joinError}</span>
                </div>
              )}

              <div className="pt-2 flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowJoinModal(false)}
                  className="flex-1 py-3 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl font-bold text-xs transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isJoining || (Boolean(data.settings.hasPassword) && !joinPassword.trim())}
                  className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-500 active:scale-95 disabled:opacity-50 text-white rounded-xl font-black text-xs shadow-sm shadow-emerald-600/30 transition flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {isJoining ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Joining...</span>
                    </>
                  ) : (
                    <span>Confirm &amp; Join</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {notification && (
        <div className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] sm:bottom-6 right-4 sm:right-6 z-50 flex items-center gap-2.5 px-4 py-2.5 rounded-2xl bg-white/95 dark:bg-slate-800/95 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700/80 shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-2 sm:slide-in-from-right-3 duration-200 pointer-events-none max-w-sm">
          {notification.toLowerCase().includes("fail") || notification.toLowerCase().includes("error") ? (
            <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
          )}
          <span className="text-xs font-bold tracking-tight text-slate-900 dark:text-slate-100">{notification}</span>
        </div>
      )}
    </div>
  );
}
