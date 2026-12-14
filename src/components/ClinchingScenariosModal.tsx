"use client";

import React, { useMemo, useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import { X, Trophy, Zap, HelpCircle, Check, AlertCircle, Share2, Copy } from "lucide-react";
import { Game, User, UserPicks } from "@/types/nfl";
import { TeamLogo } from "./TeamLogo";
import { computeClinchingAnalysis } from "@/lib/clinching-scenarios";

interface ClinchingScenariosModalProps {
  isOpen: boolean;
  onClose: () => void;
  games: Game[];
  users: User[];
  allPicks: UserPicks[];
  activeWeek: number;
}

export function ClinchingScenariosModal({
  isOpen,
  onClose,
  games,
  users,
  allPicks,
  activeWeek,
}: ClinchingScenariosModalProps) {
  const [showSharePopup, setShowSharePopup] = useState(false);
  const [copied, setCopied] = useState(false);
  const shareTextareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!isOpen || typeof document === "undefined") return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (showSharePopup) {
          setShowSharePopup(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, showSharePopup, onClose]);

  const analysis = useMemo(() => {
    return computeClinchingAnalysis(games, users, allPicks, activeWeek, true);
  }, [games, users, allPicks, activeWeek]);

  const shareText = useMemo(() => {
    if (!analysis.isEligible || !analysis.remainingGame || !analysis.awayTeam || !analysis.homeTeam) {
      return "";
    }
    const { remainingGame, awayTeam, homeTeam, contenders } = analysis;
    const isLive = remainingGame.status?.state === "in";
    const isFinal = Boolean(remainingGame.status?.completed || remainingGame.status?.state === "post");
    const awayScore = Number(remainingGame.awayScore) || 0;
    const homeScore = Number(remainingGame.homeScore) || 0;

    const scoreSuffix =
      isLive || isFinal
        ? ` (${awayTeam.abbreviation} ${awayScore} - ${homeTeam.abbreviation} ${homeScore}${isLive ? " LIVE" : " FINAL"})`
        : "";

    const lines: string[] = [
      `🏈 Week ${activeWeek} Winning Scenarios — ${awayTeam.abbreviation} @ ${homeTeam.abbreviation}${scoreSuffix}`,
      "",
    ];

    for (const c of contenders) {
      const pickLabel = c.pickedTeam ? `Picked ${c.pickedTeam.abbreviation}` : "No pick";
      const statusTag =
        isLive && c.isLiveEliminated
          ? " [Eliminated]"
          : isFinal && c.liveStatusLabel?.includes("Winner")
            ? " [Winner 🏆]"
            : "";

      lines.push(`• ${c.user.name} (${c.preWins} wins • ${pickLabel})${statusTag}`);
      lines.push(`  Path: ${c.summary}`);
      if (c.tiebreaker) {
        const total = c.tiebreaker.totalScore ?? c.tiebreaker.homeScore + c.tiebreaker.awayScore;
        lines.push(
          `  Tiebreaker: ${awayTeam.abbreviation} ${c.tiebreaker.awayScore} - ${homeTeam.abbreviation} ${c.tiebreaker.homeScore} (${total} pts)`
        );
      }
      lines.push("");
    }

    return lines.join("\n").trim();
  }, [analysis, activeWeek]);

  const handleCopyShareText = async () => {
    if (!shareText) return;
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      if (shareTextareaRef.current) {
        shareTextareaRef.current.focus();
        shareTextareaRef.current.select();
        document.execCommand("copy");
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    }
  };

  if (!isOpen || !analysis.isEligible || !analysis.remainingGame || !analysis.awayTeam || !analysis.homeTeam || typeof document === "undefined") {
    return null;
  }

  const { remainingGame, awayTeam, homeTeam, contenders } = analysis;

  const isGameLive = remainingGame.status?.state === "in";
  const isGameFinal = Boolean(remainingGame.status?.completed || remainingGame.status?.state === "post");
  const curAwayScore = Number(remainingGame.awayScore) || 0;
  const curHomeScore = Number(remainingGame.homeScore) || 0;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="clinching-modal-title"
      onClick={onClose}
      className="fixed inset-0 z-50 h-[100dvh] flex items-center justify-center p-2.5 sm:p-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-slate-950/75 backdrop-blur-xs animate-in fade-in duration-200"
    >
      <div
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl w-full max-w-3xl max-h-full sm:max-h-[90dvh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="shrink-0 px-3.5 py-3 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 sm:gap-3 bg-gradient-to-r from-amber-500/10 via-slate-50 to-emerald-500/10 dark:from-amber-950/30 dark:via-slate-900 dark:to-emerald-950/30">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 border border-amber-500/30 shadow-xs">
              <Zap className="w-4 h-4 sm:w-5 sm:h-5 fill-current" />
            </div>
            <div className="min-w-0">
              <h3 id="clinching-modal-title" className="text-sm sm:text-lg font-black text-slate-900 dark:text-white flex flex-wrap items-center gap-1.5 sm:gap-2 leading-tight">
                <span className="tracking-tight">Week {activeWeek} Clinching Scenarios</span>
                <span className="text-[9px] sm:text-[10px] uppercase tracking-wider font-extrabold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 whitespace-nowrap shrink-0">
                  {contenders.length} {contenders.length === 1 ? "Contender" : "Contenders"}
                </span>
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                Winning conditions for each player in contention heading into the final game
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 sm:p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Matchup Banner */}
        <div className="shrink-0 px-4 py-3 sm:px-6 sm:py-3.5 bg-slate-100/70 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between flex-wrap gap-2 text-xs">
          <div className="flex items-center gap-3 sm:gap-4">
            <div className="flex items-center gap-2 font-black text-slate-900 dark:text-white">
              <TeamLogo src={awayTeam.logo} alt={awayTeam.abbreviation} width={24} height={24} />
              <span>{awayTeam.name}</span>
              {(isGameLive || isGameFinal) && (
                <span className="ml-1 text-sm font-mono font-black text-slate-900 dark:text-white">
                  {curAwayScore}
                </span>
              )}
            </div>
            <span className="text-xs font-bold text-slate-400">@</span>
            <div className="flex items-center gap-2 font-black text-slate-900 dark:text-white">
              <TeamLogo src={homeTeam.logo} alt={homeTeam.abbreviation} width={24} height={24} />
              <span>{homeTeam.name}</span>
              {(isGameLive || isGameFinal) && (
                <span className="ml-1 text-sm font-mono font-black text-slate-900 dark:text-white">
                  {curHomeScore}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isGameLive ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-black bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                LIVE • {remainingGame.status?.detail || "In Progress"} (Total: {curAwayScore + curHomeScore} pts)
              </span>
            ) : isGameFinal ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                Final Score (Total: {curAwayScore + curHomeScore} pts)
              </span>
            ) : (
              <span className="text-slate-500 dark:text-slate-400 font-medium">
                {remainingGame.status?.detail || "Final game of the week"}
              </span>
            )}
          </div>
        </div>

        {/* Contender Paths Content */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
            {contenders.map((c) => {
              const pickedAway = c.pickTeamId === awayTeam.id;
              const isEliminated = c.isLiveEliminated;

              return (
                <div
                  key={c.user.id}
                  className={`p-4 rounded-2xl border transition shadow-xs flex flex-col justify-between gap-3 ${
                    isEliminated
                      ? "bg-slate-50/60 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800/80 opacity-75"
                      : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
                  }`}
                >
                  <div>
                    {/* Top User Info & Status */}
                    <div className="flex items-start justify-between gap-2 mb-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-full flex items-center justify-center text-white text-xs font-black shrink-0 ${
                            c.user.avatarColor || "bg-emerald-600"
                          }`}
                        >
                          {c.user.name.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <h4 className="text-sm font-black text-slate-900 dark:text-white truncate">
                            {c.user.name}
                          </h4>
                          <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                            Current: {c.preWins} wins • Max: {c.maxWins}
                          </div>
                        </div>
                      </div>

                      {/* Pick Badge */}
                      {c.pickedTeam && (
                        <div
                          className={`px-2.5 py-1 rounded-xl text-xs font-black flex items-center gap-1.5 shrink-0 ${
                            pickedAway
                              ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                              : "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300"
                          }`}
                        >
                          <TeamLogo src={c.pickedTeam.logo} alt={c.pickedTeam.abbreviation} width={16} height={16} />
                          <span>Picked {c.pickedTeam.abbreviation}</span>
                        </div>
                      )}
                    </div>

                    {/* Path to Victory */}
                    <div className="text-xs text-slate-800 dark:text-slate-200 leading-relaxed mb-2.5">
                      <span className="font-bold text-slate-900 dark:text-white">Path to Victory: </span>
                      <span>{c.summary}</span>
                    </div>

                    {/* Tiebreaker Prediction Details */}
                    {c.tiebreaker && (
                      <div className="text-xs bg-slate-50 dark:bg-slate-800/60 px-3 py-2 rounded-xl text-slate-600 dark:text-slate-400 font-mono flex items-center justify-between">
                        <span>
                          <span className="font-semibold text-slate-700 dark:text-slate-300">Predicted Score:</span>{" "}
                          {awayTeam.abbreviation} {c.tiebreaker.awayScore} - {homeTeam.abbreviation} {c.tiebreaker.homeScore}
                        </span>
                        <span className="font-bold text-slate-500 dark:text-slate-400">
                          {c.tiebreaker.totalScore ?? c.tiebreaker.homeScore + c.tiebreaker.awayScore} pts
                        </span>
                      </div>
                    )}

                    {/* Live Status Badge / Elimination Notice */}
                    {isGameLive && (
                      <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80">
                        {isEliminated ? (
                          <div className="flex items-center gap-1.5 text-xs font-bold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 px-2.5 py-1.5 rounded-xl border border-rose-200 dark:border-rose-900/60">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>Eliminated live (Score: {curAwayScore}–{curHomeScore}, {curAwayScore + curHomeScore} pts)</span>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1.5 rounded-xl border border-emerald-200 dark:border-emerald-900/60">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                            <span>Live Contender • Still has an active path to 1st place</span>
                          </div>
                        )}
                      </div>
                    )}

                    {isGameFinal && (
                      <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80">
                        {c.liveStatusLabel?.includes("Winner") ? (
                          <div className="flex items-center gap-1.5 text-xs font-black text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1.5 rounded-xl border border-amber-200 dark:border-amber-800">
                            <Trophy className="w-3.5 h-3.5 text-amber-500" />
                            <span>Weekly Winner!</span>
                          </div>
                        ) : (
                          <div className="text-xs font-medium text-slate-400 px-1">
                            Did not win week
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Clean Tiebreaker Hierarchy Box at the bottom */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 space-y-2">
            <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
              <HelpCircle className="w-4 h-4 text-amber-500 shrink-0" />
              <span>Official Tiebreaker Hierarchy</span>
            </div>
            <p className="leading-relaxed text-slate-600 dark:text-slate-300">
              1. Most correct picks → 2. Closest to Total Combined Points → 3. Closest to Home Team score ({homeTeam.name}) → 4. Closest to Away Team score ({awayTeam.name}).
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="shrink-0 p-3 sm:p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 flex items-center justify-between gap-2 text-xs text-slate-500">
          <span className="flex items-center gap-1.5 min-w-0">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
            <span className="truncate">Automatically updates with live NFL scores</span>
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setCopied(false);
                setShowSharePopup(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black transition cursor-pointer shadow-xs"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold transition cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>

      {/* Share / Copy Scenarios Popup */}
      {showSharePopup && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="share-scenarios-title"
          onClick={(e) => {
            e.stopPropagation();
            setShowSharePopup(false);
          }}
          className="fixed inset-0 z-[60] h-[100dvh] flex items-center justify-center p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-lg max-h-full flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
          >
            <div className="shrink-0 px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Share2 className="w-4 h-4 text-amber-500" />
                <h4 id="share-scenarios-title" className="text-sm font-black text-slate-900 dark:text-white">
                  Share Week {activeWeek} Scenarios
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setShowSharePopup(false)}
                aria-label="Close share popup"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Copy and paste this summary into your group chat to share everyone&apos;s winning scenarios:
              </p>
              <textarea
                ref={shareTextareaRef}
                readOnly
                value={shareText}
                rows={10}
                onClick={(e) => e.currentTarget.select()}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 p-3 text-xs font-mono text-slate-800 dark:text-slate-200 leading-relaxed focus:outline-none focus:ring-2 focus:ring-amber-500/40 resize-none"
              />
            </div>

            <div className="shrink-0 px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSharePopup(false)}
                className="px-3.5 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold transition cursor-pointer"
              >
                Done
              </button>
              <button
                type="button"
                onClick={handleCopyShareText}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer shadow-xs ${
                  copied
                    ? "bg-emerald-600 text-white"
                    : "bg-amber-500 hover:bg-amber-400 text-slate-950"
                }`}
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Text</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
}
