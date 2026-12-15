"use client";

import React, { useEffect } from "react";
import { Trash2, Mail, Loader2, AlertCircle, HelpCircle, X, AlertTriangle, ShieldAlert } from "lucide-react";

function useLockBodyScroll() {
  useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, []);
}

interface DeleteLeagueModalProps {
  leagueName: string;
  isDeleting: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export function DeleteLeagueModal({
  leagueName,
  isDeleting,
  onClose,
  onConfirm,
}: DeleteLeagueModalProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4 animate-in fade-in duration-200">
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 w-full max-w-md border border-slate-200 dark:border-slate-800 shadow-2xl space-y-6">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center flex-shrink-0">
            <Trash2 className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-xl font-black text-slate-900 dark:text-white">Delete League</h3>
            <p className="text-slate-500 dark:text-slate-400 text-xs mt-1">
              Are you absolutely sure you want to delete{" "}
              <strong className="text-slate-900 dark:text-white font-bold">
                {leagueName}
              </strong>
              ?
            </p>
          </div>
        </div>

        <div className="p-3.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 rounded-xl text-xs text-rose-700 dark:text-rose-300 font-medium">
          ⚠️ All player picks, season standings, matchups, and league history will be permanently
          erased. This action cannot be undone.
        </div>

        <div className="flex gap-3 pt-2">
          <button
            type="button"
            disabled={isDeleting}
            onClick={onClose}
            className="flex-1 py-3 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-sm font-bold hover:bg-slate-100 dark:hover:bg-slate-800 transition disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isDeleting}
            onClick={onConfirm}
            className="flex-1 py-3 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold transition flex items-center justify-center gap-2 disabled:opacity-50 shadow-sm"
          >
            <Trash2 className="w-4 h-4" />
            <span>{isDeleting ? "Deleting..." : "Delete League"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

interface NudgeUnpaidModalProps {
  unpaidCount: number;
  duesFormatted: string;
  venmoHandle?: string;
  isNudging: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export function NudgeUnpaidModal({
  unpaidCount,
  duesFormatted,
  venmoHandle,
  isNudging,
  onClose,
  onConfirm,
}: NudgeUnpaidModalProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4 animate-in fade-in duration-200">
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 w-full max-w-md border border-slate-200 dark:border-slate-800 shadow-2xl space-y-5">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center flex-shrink-0">
            <Mail className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-xl font-black text-slate-900 dark:text-white">
              Send Dues Reminders
            </h3>
            <p className="text-slate-500 dark:text-slate-400 text-xs mt-1">
              Send an email dues reminder to all{" "}
              <strong className="text-slate-900 dark:text-white font-bold">
                {unpaidCount} unpaid member{unpaidCount === 1 ? "" : "s"}
              </strong>
              ?
            </p>
          </div>
        </div>

        <div className="p-3.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/50 rounded-xl text-xs text-amber-800 dark:text-amber-300 font-medium">
          📬 Members who haven&apos;t had their buy-in marked as paid will receive an email reminder with your league dues amount ({duesFormatted}){venmoHandle ? ` and Venmo payment link (@${venmoHandle})` : ""}.
        </div>

        <div className="flex gap-3 pt-2">
          <button
            type="button"
            disabled={isNudging}
            onClick={onClose}
            className="flex-1 py-3 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-sm font-bold hover:bg-slate-100 dark:hover:bg-slate-800 transition disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isNudging}
            onClick={onConfirm}
            className="flex-1 py-3 px-4 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-sm font-bold transition flex items-center justify-center gap-2 disabled:opacity-50 shadow-sm"
          >
            {isNudging ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
            <span>{isNudging ? "Sending..." : "Send Reminder"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

interface CommissionerAlertModalProps {
  title: string;
  message: string;
  onClose: () => void;
}

export function CommissionerAlertModal({
  title,
  message,
  onClose,
}: CommissionerAlertModalProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4 animate-in fade-in duration-200">
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 w-full max-w-md border border-slate-200 dark:border-slate-800 shadow-2xl space-y-5">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center flex-shrink-0">
            <AlertCircle className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-xl font-black text-slate-900 dark:text-white">
              {title}
            </h3>
            <p className="text-slate-600 dark:text-slate-400 text-xs mt-1 leading-relaxed">
              {message}
            </p>
          </div>
        </div>

        <div className="pt-2">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-3 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 text-sm font-bold transition shadow-sm cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

interface CommissionerGuideModalProps {
  onClose: () => void;
}

export function CommissionerGuideModal({ onClose }: CommissionerGuideModalProps) {
  useLockBodyScroll();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4 animate-in fade-in duration-200 overscroll-none"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-3xl p-6 w-full max-w-lg max-h-[90dvh] overflow-y-auto border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <HelpCircle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900 dark:text-white">
                Commissioner Quick Guide
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                How roles, pick locks, overrides, and dues work
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            aria-label="Close guide"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2.5 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
            <span className="font-bold text-slate-900 dark:text-white block mb-0.5">
              1. Inviting Players &amp; Passwords
            </span>
            <span className="text-slate-600 dark:text-slate-300 leading-relaxed">
              Share your 5-digit league code or direct invite link from <strong>Roster &amp; Invites</strong>. Optionally require a join password in <strong>Settings</strong>.
            </span>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
            <span className="font-bold text-slate-900 dark:text-white block mb-0.5">
              2. Pick Locking &amp; Privacy
            </span>
            <span className="text-slate-600 dark:text-slate-300 leading-relaxed">
              New leagues default to <strong>Individual Kickoff</strong> (games lock one by one at kickoff). You can switch to Day or Week locking in <strong>Settings</strong>. Other players&apos; picks stay hidden until each game locks.
            </span>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
            <span className="font-bold text-slate-900 dark:text-white block mb-0.5">
              3. Missed Picks &amp; Commissioner Overrides
            </span>
            <span className="text-slate-600 dark:text-slate-300 leading-relaxed">
              Missed Pick&apos;em games score <strong>0 pts</strong>; a missed Survivor pick eliminates that player. If someone texts you late or needs a fix, enter picks on their behalf in <strong>Pick Overrides</strong>—every change is recorded in the Audit Log.
            </span>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
            <span className="font-bold text-slate-900 dark:text-white block mb-0.5">
              4. Dues, Payouts &amp; Admin Transfer
            </span>
            <span className="text-slate-600 dark:text-slate-300 leading-relaxed">
              Configure buy-ins in <strong>Settings</strong>, mark players paid or email unpaid members in <strong>Payouts &amp; Ledger</strong>, and transfer Commissioner control to another member in <strong>Roster &amp; Invites</strong>.
            </span>
          </div>
        </div>

        <div className="pt-1 text-right">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 rounded-xl text-xs font-bold transition cursor-pointer"
          >
            Got It
          </button>
        </div>
      </div>
    </div>
  );
}

interface ConfirmSettingsChangeModalProps {
  title: string;
  message: string;
  isUpdating: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export function ConfirmSettingsChangeModal({
  title,
  message,
  isUpdating,
  onClose,
  onConfirm,
}: ConfirmSettingsChangeModalProps) {
  useLockBodyScroll();
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4 animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-3xl p-6 w-full max-w-md border border-slate-200 dark:border-slate-800 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center flex-shrink-0">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-lg font-black text-slate-900 dark:text-white">
              {title}
            </h3>
            <p className="text-slate-600 dark:text-slate-400 text-xs mt-1 leading-relaxed">
              {message}
            </p>
          </div>
        </div>

        <div className="flex gap-3 pt-1">
          <button
            type="button"
            disabled={isUpdating}
            onClick={onClose}
            className="flex-1 py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 transition disabled:opacity-50 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isUpdating}
            onClick={onConfirm}
            className="flex-1 py-2.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition flex items-center justify-center gap-2 disabled:opacity-50 shadow-sm cursor-pointer"
          >
            {isUpdating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{isUpdating ? "Saving..." : "Apply Change"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

interface OverrideAuditModalProps {
  logs: any[];
  users: { id: string; name: string }[];
  onClose: () => void;
}

export function OverrideAuditModal({ logs, users, onClose }: OverrideAuditModalProps) {
  useLockBodyScroll();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4 animate-in fade-in duration-200 overscroll-none"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-3xl p-6 w-full max-w-lg max-h-[90dvh] overflow-y-auto border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900 dark:text-white">
                Recent Commissioner Edits
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Picks entered or adjusted by the commissioner in the last 7 days
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            aria-label="Close audit log"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800">
          {logs.map((log: any) => {
            const targetUser = users.find((u) => u.id === log.targetUserId);
            const targetName = targetUser?.name || "Player";
            const dateStr = new Date(log.timestamp).toLocaleString("en-US", {
              month: "short",
              day: "numeric",
              hour: "numeric",
              minute: "2-digit",
            });
            const pickCount =
              typeof log.pickCount === "number"
                ? log.pickCount
                : log.newPicks
                ? Object.keys(log.newPicks).length
                : 0;
            return (
              <div
                key={log.id}
                className="p-3.5 bg-slate-50/50 dark:bg-slate-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
                    <span>{targetName}</span>
                    <span className="text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400">
                      Week {log.week}
                    </span>
                  </div>
                  <div className="text-slate-500 dark:text-slate-400">
                    {log.reason && log.reason !== "Commissioner Kickoff Override"
                      ? log.reason
                      : "Edited by commissioner"}{" "}
                    • {pickCount} pick{pickCount === 1 ? "" : "s"} total
                    {(log.hasSurvivor || log.newEliminatorPick) && " • Survivor set"}
                  </div>
                  {Array.isArray(log.changes) && log.changes.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {log.changes.map((c: string, i: number) => (
                        <span
                          key={i}
                          className="inline-block px-2 py-0.5 rounded-md bg-amber-100/80 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border border-amber-200/80 dark:border-amber-800/60 text-[11px] font-semibold"
                        >
                          {c}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <div className="text-[11px] font-mono text-slate-400 dark:text-slate-500 sm:text-right shrink-0">
                  {dateStr}
                </div>
              </div>
            );
          })}
        </div>

        <div className="pt-1 text-right">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 rounded-xl text-xs font-bold transition cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
