"use client";
import { TeamLogo } from "./TeamLogo";

import React, { useState, useEffect } from "react";
import {
  Game,
  User,
  UserPicks,
  TiebreakerPrediction,
  EliminatorStatus,
  isPickCorrect,
  isGameTie,
} from "@/types/nfl";
import { firstKickoffOfGameDay, isGameLockedClient } from "@/lib/game-lock";
import { pickemTiebreakerConflict } from "@/lib/tiebreaker-check";
import {
  CheckCircle2,
  XCircle,
  Clock,
  Sparkles,
  Save,
  Target,
  Lock,
  Skull,
  Shield,
  AlertCircle,
} from "lucide-react";

interface WeeklyPicksProps {
  leagueId?: string;
  games: Game[];
  activeWeek: number;
  currentUser: User;
  existingPicks?: UserPicks;
  lockPolicy: "week" | "day" | "game";
  eliminatorEnabled?: boolean;
  pickemEnabled?: boolean;
  usedEliminatorTeams?: string[];
  eliminatorStatus?: EliminatorStatus[];
  totalMembersCount?: number;
  isCommissionerEditMode?: boolean;
  /** Render the save bar inline (e.g. inside the Commissioner Hub) instead of floating */
  embedded?: boolean;
  onDirtyChange?: (isDirty: boolean) => void;
  onSavePicks: (picks: Record<string, string>, tiebreaker?: TiebreakerPrediction, eliminatorPick?: string) => Promise<void>;
}

export function WeeklyPicks({
  leagueId,
  games,
  activeWeek,
  currentUser,
  existingPicks,
  lockPolicy,
  eliminatorEnabled,
  pickemEnabled = true,
  usedEliminatorTeams,
  eliminatorStatus,
  totalMembersCount,
  isCommissionerEditMode,
  embedded = false,
  onDirtyChange,
  onSavePicks,
}: WeeklyPicksProps) {
  const isSurvivorOnly = !pickemEnabled && !!eliminatorEnabled;
  const userElimStatus = eliminatorStatus?.find((s) => s.userId === currentUser.id);
  const isUserEliminated = userElimStatus?.status === "Eliminated";
  const eliminatedWeek = userElimStatus?.eliminatedWeek;
  const isEliminatedPriorToThisWeek = isUserEliminated && (eliminatedWeek === undefined || eliminatedWeek < activeWeek);

  const [selectedPicks, setSelectedPicks] = useState<Record<string, string>>({});
  const [homeScoreInput, setHomeScoreInput] = useState<string>("");
  const [awayScoreInput, setAwayScoreInput] = useState<string>("");
  const [eliminatorPick, setEliminatorPick] = useState<string>("");
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [saveSuccess, setSaveSuccess] = useState<boolean>(false);

  const draftStorageKey =
    !isCommissionerEditMode && leagueId && currentUser?.id
      ? `pocketpicks_draft_v1:${leagueId}:${currentUser.id}:w${activeWeek}`
      : null;
  const hydratedDraftKeyRef = React.useRef<string | null>(null);

  useEffect(() => {
    let basePicks = existingPicks?.picks || {};
    let baseHome = existingPicks?.tiebreaker ? existingPicks.tiebreaker.homeScore.toString() : "";
    let baseAway = existingPicks?.tiebreaker ? existingPicks.tiebreaker.awayScore.toString() : "";
    let baseElim = existingPicks?.eliminatorPick || "";

    if (draftStorageKey && typeof window !== "undefined") {
      try {
        const rawDraft = localStorage.getItem(draftStorageKey);
        if (rawDraft) {
          const draft = JSON.parse(rawDraft) as {
            picks?: Record<string, string>;
            homeScoreInput?: string;
            awayScoreInput?: string;
            eliminatorPick?: string;
          };
          if (draft.picks && typeof draft.picks === "object") {
            basePicks = { ...basePicks, ...draft.picks };
          }
          if (typeof draft.homeScoreInput === "string") {
            baseHome = draft.homeScoreInput;
          }
          if (typeof draft.awayScoreInput === "string") {
            baseAway = draft.awayScoreInput;
          }
          if (typeof draft.eliminatorPick === "string") {
            baseElim = draft.eliminatorPick;
          }
        }
      } catch {
        // Ignore corrupt local draft
      }
    }

    // eslint-disable-next-line react-hooks/set-state-in-effect -- restores saved picks and any local draft
    setSelectedPicks(basePicks);
    setHomeScoreInput(baseHome);
    setAwayScoreInput(baseAway);
    setEliminatorPick(baseElim);
    setSaveSuccess(false);
    hydratedDraftKeyRef.current = draftStorageKey;
  }, [existingPicks, activeWeek, draftStorageKey]);

  const isDirty = React.useMemo(() => {
    const origPicks = existingPicks?.picks || {};
    const origHome = existingPicks?.tiebreaker ? existingPicks.tiebreaker.homeScore.toString() : "";
    const origAway = existingPicks?.tiebreaker ? existingPicks.tiebreaker.awayScore.toString() : "";
    const origElim = existingPicks?.eliminatorPick || "";

    // 1. Survivor pick comparison (if eliminator enabled)
    if (eliminatorEnabled) {
      if ((eliminatorPick || "") !== origElim) return true;
    }

    // 2. Pick'em & Tiebreaker comparison (if pick'em enabled and not survivor only)
    if (!isSurvivorOnly) {
      if (homeScoreInput !== origHome) return true;
      if (awayScoreInput !== origAway) return true;

      const allGameIds = new Set([...Object.keys(selectedPicks), ...Object.keys(origPicks)]);
      for (const gid of allGameIds) {
        if ((selectedPicks[gid] || "") !== (origPicks[gid] || "")) {
          return true;
        }
      }
    }

    return false;
  }, [
    existingPicks,
    eliminatorPick,
    eliminatorEnabled,
    isSurvivorOnly,
    homeScoreInput,
    awayScoreInput,
    selectedPicks,
  ]);

  // Notify parent of dirty state changes & autosave draft to localStorage
  useEffect(() => {
    onDirtyChange?.(isDirty);
    if (
      draftStorageKey &&
      hydratedDraftKeyRef.current === draftStorageKey &&
      typeof window !== "undefined"
    ) {
      try {
        if (isDirty) {
          localStorage.setItem(
            draftStorageKey,
            JSON.stringify({
              picks: selectedPicks,
              homeScoreInput,
              awayScoreInput,
              eliminatorPick,
              updatedAt: Date.now(),
            })
          );
        } else {
          localStorage.removeItem(draftStorageKey);
        }
      } catch {
        // Storage full or unavailable; non-critical
      }
    }
    return () => {
      onDirtyChange?.(false);
    };
  }, [isDirty, onDirtyChange, draftStorageKey, selectedPicks, homeScoreInput, awayScoreInput, eliminatorPick]);

  // Guard against accidental tab/browser close or refresh
  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
      return "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [isDirty]);

  const tiebreakerGame =
    games.find((g) => g.isTiebreakerGame) ||
    [...games].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    )[0];

  const parsedHome = parseInt(homeScoreInput, 10);
  const parsedAway = parseInt(awayScoreInput, 10);
  const calculatedTotal =
    !isNaN(parsedHome) && !isNaN(parsedAway) ? parsedHome + parsedAway : null;

  const [now] = useState(() => Date.now());
  const tiebreakerSectionRef = React.useRef<HTMLDivElement>(null);

  // Same rule as the save API: the score must have the picked team winning. With a box left blank
  // the previously saved score stays in place, so that is the one checked.
  const tiebreakerError = (() => {
    if (isSurvivorOnly || !tiebreakerGame) return null;
    if (!isCommissionerEditMode && isGameLockedClient(tiebreakerGame, games, lockPolicy, now)) return null;
    const savedTb = existingPicks?.tiebreaker;
    const nextTb = calculatedTotal !== null ? { homeScore: parsedHome, awayScore: parsedAway } : savedTb;
    const pick = selectedPicks[tiebreakerGame.id];
    const unchanged =
      pick === existingPicks?.picks?.[tiebreakerGame.id] &&
      nextTb?.homeScore === savedTb?.homeScore &&
      nextTb?.awayScore === savedTb?.awayScore;
    if (isCommissionerEditMode && unchanged) return null;
    return pickemTiebreakerConflict(tiebreakerGame, pick, nextTb);
  })();
  const tiebreakerInputColors = tiebreakerError
    ? "border-rose-400 dark:border-rose-600 focus:border-rose-500 focus:ring-rose-500"
    : "border-slate-200 dark:border-slate-700 focus:border-amber-500 focus:ring-amber-500";

  const handlePickSelect = (gameId: string, teamId: string, isGameLocked: boolean) => {
    // Survivor-only leagues don't pick game winners at all
    if (isSurvivorOnly) {
      if (isEliminatedPriorToThisWeek && !isCommissionerEditMode) return;
      if (isGameLocked && !isCommissionerEditMode) return;
      const isCurrent = eliminatorPick === teamId;
      setEliminatorPick(isCurrent ? "" : teamId);
      setSaveSuccess(false);
      return;
    }
    if (isGameLocked && !isCommissionerEditMode) return;

    setSelectedPicks((prev) => ({
      ...prev,
      [gameId]: teamId,
    }));
    setSaveSuccess(false);
  };

  const handleSave = async () => {
    if (isSurvivorOnly && isEliminatedPriorToThisWeek && !isCommissionerEditMode) return;
    if (tiebreakerError) {
      tiebreakerSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    setIsSaving(true);
    try {
      let tiebreaker: TiebreakerPrediction | undefined = undefined;
      if (!isSurvivorOnly && !isNaN(parsedHome) && !isNaN(parsedAway)) {
        tiebreaker = {
          homeScore: parsedHome,
          awayScore: parsedAway,
          totalScore: parsedHome + parsedAway,
        };
      }

      const safeElimPick = isEliminatedPriorToThisWeek && !isCommissionerEditMode ? undefined : (eliminatorPick || undefined);
      await onSavePicks(isSurvivorOnly ? {} : selectedPicks, tiebreaker, safeElimPick);
      if (draftStorageKey && typeof window !== "undefined") {
        try {
          localStorage.removeItem(draftStorageKey);
        } catch {}
      }
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch {
      // The parent already showed the error; keep the draft and don't claim it saved
    } finally {
      setIsSaving(false);
    }
  };

  const renderSurvivorButton = (teamId: string, isSelected: boolean, isGameLocked: boolean) => {
    if (!eliminatorEnabled) return null;

    const isUsed = usedEliminatorTeams?.includes(teamId);
    const isCurrentElimPick = eliminatorPick === teamId;

    if (isEliminatedPriorToThisWeek && !isCommissionerEditMode) {
      if (isCurrentElimPick) {
        return (
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 whitespace-nowrap opacity-60">
            <Skull className="w-3 h-3 text-rose-500" />
            <span>Eliminated</span>
          </div>
        );
      }
      return null;
    }

    // In combined mode, only offer the button on teams picked to win.
    // In survivor-only mode, every team gets the button.
    if (!isSurvivorOnly && !isSelected && !isCurrentElimPick) return null;

    if (isGameLocked && !isCommissionerEditMode) {
      if (isCurrentElimPick) {
        return (
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-orange-500 text-white shadow-xs whitespace-nowrap">
            <Target className="w-3 h-3" />
            <span>Survivor</span>
          </div>
        );
      }
      return null;
    }

    const disabled = !isCommissionerEditMode && isUsed && !isCurrentElimPick;

    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (disabled) return;
          setEliminatorPick(isCurrentElimPick ? "" : teamId);
          setSaveSuccess(false);
        }}
        disabled={disabled}
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors shadow-sm whitespace-nowrap
          ${isCurrentElimPick
            ? "bg-orange-500 text-white shadow-orange-200 dark:shadow-none hover:bg-orange-600"
            : isUsed
              ? "bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed"
              : "bg-white dark:bg-slate-800 text-orange-600 dark:text-orange-400 border border-orange-200 dark:border-orange-900/80 hover:bg-orange-50 dark:hover:bg-orange-950/40"
          }`}
      >
        <Target className="w-3 h-3" />
        {isCurrentElimPick ? "Survivor" : isUsed ? "Used" : "Make Survivor"}
      </button>
    );
  };

  const totalGamesCount = games.length;
  const pickedCount = games.filter((g) => selectedPicks[g.id]).length;

  const survivorTeam = (() => {
    if (!eliminatorPick) return null;
    for (const g of games) {
      if (g.homeTeam.id === eliminatorPick) return g.homeTeam;
      if (g.awayTeam.id === eliminatorPick) return g.awayTeam;
    }
    return null;
  })();

  const formatGameDate = (dateStr: string) => {
    try {
      const d = new Date(dateStr);
      return d.toLocaleDateString("en-US", {
        weekday: "short",
        hour: "numeric",
        minute: "2-digit",
        timeZone: "America/New_York",
      });
    } catch {
      return dateStr;
    }
  };

  const formatLiveStatus = (detail?: string) => {
    if (!detail) return "Live";
    return detail.replace(/\bquarters?\b/gi, "QTR");
  };

  const sortedGames = [...games].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );

  const allGamesLocked = games.length > 0 && games.every((g) => {
    return g.status.completed || g.status.state === "in" || now >= new Date(g.date).getTime();
  });

  const aliveCount = eliminatorStatus?.filter((s) => s.status === "Alive").length ?? 0;
  const totalCount = totalMembersCount || eliminatorStatus?.length || 0;

  const upcomingGames = sortedGames.filter(
    (g) => !g.status.completed && g.status.state !== "in" && new Date(g.date).getTime() > now
  );
  const nextGame = upcomingGames[0];

  return (
    <div className="space-y-4 pb-24 md:pb-14">
      {/* Week Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800 gap-2">
        <div>
          <h2 className="text-lg font-black text-slate-900 dark:text-white">
            Week {activeWeek} {isSurvivorOnly ? "Survivor Pick" : "Picks"}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">Picking as <strong className="text-slate-800 dark:text-slate-200">{currentUser.name}</strong></p>
        </div>

        {nextGame && !eliminatorEnabled && (
          <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 w-fit">
            <Clock className="w-3.5 h-3.5 text-amber-500" />
            <span>Next kickoff: <strong className="text-slate-800 dark:text-slate-200">{formatGameDate(nextGame.date)}</strong></span>
          </div>
        )}
      </div>

      {allGamesLocked && !isCommissionerEditMode && (
        <div className="bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl p-3 flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300 font-semibold shadow-xs">
          <Lock className="w-4 h-4 text-slate-500 dark:text-slate-400 flex-shrink-0" />
          <span>Week {activeWeek} is closed. All games have already started or concluded.</span>
        </div>
      )}

      {/* Survivor Pool Health & Status Banner */}
      {eliminatorEnabled && (
        <div
          className={`rounded-2xl border p-3.5 sm:p-4 shadow-xs transition-colors ${
            isUserEliminated
              ? "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
              : "bg-gradient-to-r from-emerald-50/70 via-white to-slate-50 dark:from-emerald-950/40 dark:via-slate-900 dark:to-slate-900 border-emerald-200/80 dark:border-emerald-800/60"
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            {/* Left: Player Status & Remaining Survivors */}
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-slate-900 dark:bg-slate-800 text-white shadow-xs">
                <Target className="w-3.5 h-3.5 text-orange-400" />
                Survivor
              </span>

              <div
                className={`px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-xs ${
                  isUserEliminated
                    ? "bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-900"
                    : "bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800"
                }`}
              >
                {isUserEliminated ? (
                  <>
                    <Skull className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                    <span>
                      {isCommissionerEditMode ? `${currentUser.name} Eliminated` : "Eliminated"}
                      {eliminatedWeek ? ` (Wk ${eliminatedWeek})` : ""}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    <span>{isCommissionerEditMode ? `${currentUser.name} is Alive` : "You are Alive"}</span>
                  </>
                )}
              </div>

              {totalCount > 0 && (
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300 bg-white/80 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/80 px-2.5 py-1 rounded-full">
                  <Shield className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                  <span>
                    <strong className="text-slate-900 dark:text-white">{aliveCount}</strong> of {totalCount} survivors alive
                  </span>
                </div>
              )}
            </div>

            {/* Right: Kickoff / Deadline */}
            <div className="flex items-center gap-2 text-xs">
              {nextGame ? (
                <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400 font-medium bg-white/60 dark:bg-slate-800/60 sm:bg-transparent px-2 sm:px-0 py-1 sm:py-0 rounded-lg sm:rounded-none">
                  <Clock className="w-3.5 h-3.5 text-amber-500 flex-shrink-0" />
                  <span>
                    Next kickoff: <strong className="text-slate-800 dark:text-slate-200">{formatGameDate(nextGame.date)}</strong>
                  </span>
                </div>
              ) : allGamesLocked ? (
                <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 font-medium">
                  <Lock className="w-3.5 h-3.5 flex-shrink-0" />
                  <span>All Week {activeWeek} games locked</span>
                </div>
              ) : null}
            </div>
          </div>

          {isEliminatedPriorToThisWeek && !isCommissionerEditMode && (
            <div className="mt-3 pt-2.5 border-t border-rose-200/60 dark:border-rose-900/40 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2 font-medium">
              <AlertCircle className="w-4 h-4 flex-shrink-0 text-rose-500" />
              <span>
                You were eliminated {eliminatedWeek ? `in Week ${eliminatedWeek}` : "in a prior week"} and can no longer make survivor picks for subsequent weeks.
              </span>
            </div>
          )}
        </div>
      )}

      {/* Matchups Grid */}
      <div className="flex flex-col gap-3">
        {sortedGames.map((game) => {
          const isTiebreaker = !isSurvivorOnly && game.isTiebreakerGame;
          const isCompleted = game.status.completed;
          const isLive = game.status.state === "in";

          const gameTime = new Date(game.date).getTime();
          let isGameLocked = isCompleted || isLive || now >= gameTime;
          if (!isGameLocked && lockPolicy !== "game") {
            if (lockPolicy === "week") {
              const firstGameOfWeek = Math.min(...games.map(g => new Date(g.date).getTime()));
              if (now >= firstGameOfWeek) isGameLocked = true;
            } else if (lockPolicy === "day") {
              if (now >= firstKickoffOfGameDay(game.date, games)) isGameLocked = true;
            }
          }

          if (isCommissionerEditMode) isGameLocked = false;

          // In survivor-only mode, the only "pick" in a game is the survivor team (if it's in this game).
          const survivorInGame =
            eliminatorPick === game.homeTeam.id || eliminatorPick === game.awayTeam.id
              ? eliminatorPick
              : undefined;
          const userPick = isSurvivorOnly ? survivorInGame : selectedPicks[game.id];

          const awaySelected = userPick === game.awayTeam.id;
          const homeSelected = userPick === game.homeTeam.id;

          const isTie = isGameTie(game);
          const isAwayWinner = isCompleted && (game.winnerTeamId === game.awayTeam.id || isTie);
          const isHomeWinner = isCompleted && (game.winnerTeamId === game.homeTeam.id || isTie);

          const userPickedWinner = isCompleted && isPickCorrect(game, userPick);
          const userPickedLoser = isCompleted && Boolean(userPick) && !userPickedWinner;
          const rowInteractive = isSurvivorOnly
            ? (!isEliminatedPriorToThisWeek || isCommissionerEditMode) && !isGameLocked
            : !(isGameLocked && lockPolicy);

          return (
            <div
              key={game.id}
              className={`bg-white dark:bg-slate-900 border rounded-xl overflow-hidden shadow-xs flex flex-col transition-colors ${
                isTiebreaker
                  ? "border-amber-300 dark:border-amber-700 ring-1 ring-amber-300/50 dark:ring-amber-700/50"
                  : isLive
                  ? "border-emerald-300 dark:border-emerald-700 ring-1 ring-emerald-300/30 dark:ring-emerald-700/30"
                  : userPickedWinner
                  ? "border-emerald-300 dark:border-emerald-800 bg-emerald-50/10 dark:bg-emerald-950/10"
                  : userPickedLoser
                  ? "border-rose-300 dark:border-rose-900 bg-rose-50/10 dark:bg-rose-950/10"
                  : userPick && !isCompleted
                  ? "border-sky-300 dark:border-sky-700/80 ring-1 ring-sky-300/30 dark:ring-sky-700/30"
                  : isSurvivorOnly && survivorInGame
                  ? "border-rose-300 dark:border-rose-800"
                  : "border-slate-200 dark:border-slate-800"
              }`}
            >
              {/* Game Status Header */}
              <div className="bg-slate-50 dark:bg-slate-800/60 px-3 py-2 flex justify-between items-center border-b border-slate-200 dark:border-slate-800 gap-2">
                <div className="flex items-center gap-1.5 sm:gap-2 text-[10px] sm:text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex-wrap min-w-0">
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span>{formatGameDate(game.date)}</span>
                  {game.broadcast && (
                    <>
                      <span className="text-slate-300 dark:text-slate-600">|</span>
                      <span>{game.broadcast}</span>
                    </>
                  )}
                  {isGameLocked && (
                    <>
                      <span className="text-slate-300 dark:text-slate-600">|</span>
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wide shrink-0">
                        <Lock className="w-3 h-3" />
                        Locked
                      </span>
                    </>
                  )}
                  {isGameLocked && existingPicks?.autoPickedGameIds?.includes(game.id) && (
                    <>
                      <span className="text-slate-300 dark:text-slate-600">|</span>
                      <span
                        className="inline-flex items-center px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 text-[9px] font-extrabold uppercase tracking-wider shrink-0"
                        title="Auto-picked per league settings"
                      >
                        Auto-picked
                      </span>
                    </>
                  )}
                </div>
                <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                  {isTiebreaker && (
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400 flex items-center gap-1 shrink-0 whitespace-nowrap">
                      <Sparkles className="w-3 h-3" /> TB
                    </span>
                  )}
                  {isCompleted ? (
                    <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 shrink-0 whitespace-nowrap">
                      {isTie ? "Final (Tie)" : "Final"}
                    </span>
                  ) : isLive ? (
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 flex items-center gap-1 border border-emerald-300/60 dark:border-emerald-800/60 shrink-0 whitespace-nowrap">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                      <span>{formatLiveStatus(game.status.detail || game.status.shortDetail)}</span>
                    </span>
                  ) : null}
                </div>
              </div>

              {/* Teams Matchup Row */}
              <div className="flex flex-col sm:flex-row items-stretch sm:divide-x divide-y sm:divide-y-0 divide-slate-100 dark:divide-slate-800">
                {[
                  { team: game.awayTeam, score: game.awayScore, selected: awaySelected, isWinner: isAwayWinner, fallback: "Away" },
                  { team: game.homeTeam, score: game.homeScore, selected: homeSelected, isWinner: isHomeWinner, fallback: "Home" },
                ].map(({ team, score, selected, isWinner, fallback }, idx) => {
                  const isPickWrong = selected && isCompleted && !isWinner;
                  const isPickWon = selected && isCompleted && isWinner;

                  const itemRowClass = selected
                    ? isPickWrong
                      ? "bg-rose-50/80 dark:bg-rose-950/40 ring-1 ring-inset ring-rose-400/30"
                      : isSurvivorOnly
                      ? "bg-orange-50/80 dark:bg-orange-950/40"
                      : isPickWon
                      ? "bg-emerald-50/80 dark:bg-emerald-950/40 ring-1 ring-inset ring-emerald-400/30"
                      : "bg-sky-50/90 dark:bg-sky-950/30 ring-1 ring-inset ring-sky-300 dark:ring-sky-600/40"
                    : rowInteractive
                    ? "hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    : "";

                  const itemTextClass = selected
                    ? isPickWrong
                      ? "text-rose-900 dark:text-rose-200 font-bold"
                      : isSurvivorOnly
                      ? "text-orange-900 dark:text-orange-200 font-bold"
                      : isPickWon
                      ? "text-emerald-950 dark:text-emerald-200 font-black"
                      : "text-sky-950 dark:text-sky-100 font-black"
                    : "text-slate-900 dark:text-white";

                  return (
                    <React.Fragment key={team.id}>
                      {idx === 1 && (
                        <div
                          aria-hidden="true"
                          className="flex items-center justify-center bg-slate-50/70 dark:bg-slate-800/40 text-[11px] font-black text-slate-400 dark:text-slate-500 py-1 sm:py-0 sm:w-9 shrink-0 select-none"
                        >
                          @
                        </div>
                      )}
                      <div
                        role={rowInteractive ? "button" : undefined}
                        tabIndex={rowInteractive ? 0 : undefined}
                        onClick={() => handlePickSelect(game.id, team.id, isGameLocked)}
                        className={`flex-1 min-w-0 p-3 flex items-center justify-between transition-colors ${itemRowClass} ${
                          rowInteractive ? "cursor-pointer" : "cursor-default"
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="p-0.5 rounded-md dark:bg-white/10 dark:backdrop-blur-xs flex items-center justify-center shrink-0">
                            <TeamLogo
                              src={team.logo}
                              alt={team.abbreviation || team.name}
                              width={28}
                              height={28}
                              className="w-7 h-7 object-contain shrink-0"
                            />
                          </div>
                          <div className="text-left min-w-0">
                            <div className={`text-sm font-bold leading-tight truncate ${itemTextClass}`}>
                              {team.displayName}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">{team.record || fallback}</div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0">
                          {renderSurvivorButton(team.id, selected, isGameLocked)}
                          {selected && !isSurvivorOnly && (
                            isPickWrong ? (
                              <XCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
                            ) : isPickWon ? (
                              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            ) : (
                              <CheckCircle2 className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0" />
                            )
                          )}
                          {(isCompleted || isLive) && typeof score === "number" && (
                            <span className={`text-lg font-black min-w-[28px] text-right tabular-nums ${isWinner ? "text-slate-900 dark:text-white" : "text-slate-400 dark:text-slate-500"}`}>
                              {score}
                            </span>
                          )}
                        </div>
                      </div>
                    </React.Fragment>
                  );
                })}
              </div>

              {/* Completed Game Result Status */}
              {isCompleted && userPick && (
                <div className="bg-slate-50 dark:bg-slate-800/70 px-3 py-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-center text-xs">
                  {userPickedWinner ? (
                    <span className="flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" /> {isSurvivorOnly ? "Survived" : "Correct"}
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 font-bold text-rose-700 dark:text-rose-400">
                      <XCircle className="w-3.5 h-3.5" /> {isSurvivorOnly ? "Eliminated" : "Incorrect"}
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Tiebreaker Section (Pick'em only) */}
      {!isSurvivorOnly && tiebreakerGame && (
        <div ref={tiebreakerSectionRef} className="bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/60 rounded-xl p-4 shadow-xs mt-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-1.5 mb-1">
                <Sparkles className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <h3 className="font-bold text-sm text-amber-900 dark:text-amber-200">Tiebreaker Prediction</h3>
              </div>
              <p className="text-xs text-amber-700/80 dark:text-amber-300/80">
                {tiebreakerGame.awayTeam.displayName} @ {tiebreakerGame.homeTeam.displayName}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-center gap-3">
              <div className="flex items-center gap-3 bg-white dark:bg-slate-900 px-3 py-2 rounded-lg border border-amber-200 dark:border-amber-900/60 shadow-xs">
                <div className="flex items-center gap-2">
                  <TeamLogo
                    src={tiebreakerGame.awayTeam.logo}
                    alt={tiebreakerGame.awayTeam.abbreviation}
                    width={22}
                    height={22}
                    className="w-5.5 h-5.5 object-contain shrink-0"
                  />
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300 w-8 text-right">{tiebreakerGame.awayTeam.abbreviation}</span>
                  <input
                    type="number"
                    min="0"
                    max="99"
                    value={awayScoreInput}
                    onChange={(e) => { setAwayScoreInput(e.target.value); setSaveSuccess(false); }}
                    aria-invalid={Boolean(tiebreakerError)}
                    className={`w-12 h-8 text-center text-sm font-bold border bg-white dark:bg-slate-800 text-slate-900 dark:text-white rounded-md focus:ring-1 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${tiebreakerInputColors}`}
                    placeholder="0"
                  />
                </div>
                <span className="text-slate-300 dark:text-slate-600 text-xs">-</span>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    max="99"
                    value={homeScoreInput}
                    onChange={(e) => { setHomeScoreInput(e.target.value); setSaveSuccess(false); }}
                    aria-invalid={Boolean(tiebreakerError)}
                    className={`w-12 h-8 text-center text-sm font-bold border bg-white dark:bg-slate-800 text-slate-900 dark:text-white rounded-md focus:ring-1 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${tiebreakerInputColors}`}
                    placeholder="0"
                  />
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300 w-8">{tiebreakerGame.homeTeam.abbreviation}</span>
                  <TeamLogo
                    src={tiebreakerGame.homeTeam.logo}
                    alt={tiebreakerGame.homeTeam.abbreviation}
                    width={22}
                    height={22}
                    className="w-5.5 h-5.5 object-contain shrink-0"
                  />
                </div>
                <div className="border-l border-slate-100 dark:border-slate-800 pl-3 ml-1 flex flex-col items-center justify-center min-w-[40px]">
                  <span className="text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wide">Total</span>
                  <span className="text-sm font-black text-slate-700 dark:text-slate-200">{calculatedTotal ?? '--'}</span>
                </div>
              </div>
            </div>
          </div>

          {tiebreakerError && (
            <p role="alert" className="mt-3 flex items-start gap-1.5 text-xs font-bold text-rose-600 dark:text-rose-400">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{tiebreakerError}</span>
            </p>
          )}

          {tiebreakerGame.status.completed && calculatedTotal !== null && typeof tiebreakerGame.homeScore === "number" && typeof tiebreakerGame.awayScore === "number" && (
            <div className="mt-3 pt-3 border-t border-amber-200/50 dark:border-amber-900/40 flex flex-col sm:flex-row justify-between items-center text-[11px] text-slate-600 dark:text-slate-400">
              <div>
                Actual: <strong className="text-slate-900 dark:text-white">{tiebreakerGame.awayScore} - {tiebreakerGame.homeScore}</strong> (Total: {tiebreakerGame.awayScore + tiebreakerGame.homeScore})
              </div>
              <div className="flex gap-3">
                <span>Total Diff: <strong className="text-amber-700 dark:text-amber-400">±{Math.abs(calculatedTotal - (tiebreakerGame.awayScore + tiebreakerGame.homeScore))}</strong></span>
                <span>Home Diff: <strong className="text-slate-900 dark:text-white">±{Math.abs(parsedHome - tiebreakerGame.homeScore)}</strong></span>
                <span>Away Diff: <strong className="text-slate-900 dark:text-white">±{Math.abs(parsedAway - tiebreakerGame.awayScore)}</strong></span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Quick-Save Bar */}
      {(!allGamesLocked || isCommissionerEditMode) && (
        <div className={`z-40 w-full max-w-md mx-auto ${embedded ? "mt-6" : "fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] md:bottom-14 left-1/2 -translate-x-1/2 animate-in slide-in-from-bottom-2 duration-150 w-[calc(100%-24px)]"}`}>
          <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-md text-slate-900 dark:text-white rounded-full p-2 pl-4 flex items-center justify-between shadow-2xl border border-slate-200 dark:border-slate-800 transition-colors">
            <div className="flex items-center gap-3 min-w-0">
              {isSurvivorOnly ? (
                isEliminatedPriorToThisWeek && !isCommissionerEditMode ? (
                  <>
                    <div className="w-2.5 h-2.5 rounded-full flex-shrink-0 bg-rose-500" />
                    <div className="text-xs sm:text-sm font-bold text-rose-600 dark:text-rose-400 leading-tight truncate">
                      Eliminated{eliminatedWeek ? ` (Wk ${eliminatedWeek})` : ""} — Cannot make picks
                    </div>
                  </>
                ) : (
                  <>
                    <div className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${survivorTeam ? "bg-emerald-500" : "bg-amber-400 animate-pulse"}`} />
                    {survivorTeam && (
                      <TeamLogo
                        src={survivorTeam.logo}
                        alt={survivorTeam.abbreviation}
                        width={18}
                        height={18}
                        className="w-4.5 h-4.5 object-contain shrink-0"
                      />
                    )}
                    <div className="text-sm font-black text-slate-900 dark:text-white leading-tight truncate">
                      {survivorTeam ? `Survivor: ${survivorTeam.displayName}` : "No survivor selected"}
                    </div>
                  </>
                )
              ) : (
                <>
                  <div className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${
                    pickedCount === totalGamesCount && (!eliminatorEnabled || isUserEliminated || !!survivorTeam)
                      ? "bg-emerald-500"
                      : "bg-amber-400 animate-pulse"
                  }`} />
                  <div className="text-xs sm:text-sm font-black text-slate-900 dark:text-white leading-tight whitespace-nowrap">
                    {pickedCount} / {totalGamesCount} Picks
                  </div>
                  {eliminatorEnabled && (
                    <>
                      <span className="text-slate-300 dark:text-slate-700 text-xs select-none">|</span>
                      {isUserEliminated && !isCommissionerEditMode ? (
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 font-semibold truncate">
                          Eliminated
                        </span>
                      ) : survivorTeam ? (
                        <div
                          className="flex items-center gap-1.5 bg-rose-50 dark:bg-rose-500/20 border border-rose-200 dark:border-rose-500/40 px-2 py-0.5 rounded-full text-rose-700 dark:text-rose-300 text-xs font-bold truncate"
                          title={`Survivor: ${survivorTeam.displayName}`}
                        >
                          <TeamLogo
                            src={survivorTeam.logo}
                            alt={survivorTeam.abbreviation}
                            width={15}
                            height={15}
                            className="w-3.5 h-3.5 object-contain shrink-0"
                          />
                          <span className="truncate">{survivorTeam.abbreviation}</span>
                        </div>
                      ) : (
                        <div
                          className="flex items-center gap-1.5 text-amber-600 dark:text-amber-400 text-xs font-bold whitespace-nowrap"
                          title="No survivor team selected for this week"
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse shrink-0" />
                          <span>No Survivor</span>
                        </div>
                      )}
                    </>
                  )}
                </>
              )}
            </div>
            <button
              onClick={handleSave}
              disabled={isSaving || (isSurvivorOnly && isEliminatedPriorToThisWeek && !isCommissionerEditMode)}
              className={`px-5 py-2.5 rounded-full font-black text-sm transition shadow-sm flex items-center gap-1.5 flex-shrink-0 ${
                isSurvivorOnly && isEliminatedPriorToThisWeek && !isCommissionerEditMode
                  ? "bg-slate-300 dark:bg-slate-700 text-slate-500 dark:text-slate-400 cursor-not-allowed"
                  : "bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white cursor-pointer"
              }`}
            >
              {isSaving ? (
                <span>Saving...</span>
              ) : saveSuccess ? (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Saved!</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>Save</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
