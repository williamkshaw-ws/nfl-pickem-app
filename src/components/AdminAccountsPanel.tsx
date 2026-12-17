"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ChevronDown, KeyRound, Loader2, Trash2, UserPlus, UserCog, AlertTriangle } from "lucide-react";

interface AdminAccountRow {
  username: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string | null;
}

const MIN_PASSWORD = 12;

const fieldClass =
  "w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40";

/** Owner-only panel on /users: add admins, reset their passwords, remove them. */
export default function AdminAccountsPanel({
  onToast,
}: {
  onToast: (message: string, type?: "success" | "error") => void;
}) {
  const [open, setOpen] = useState(false);
  const [owner, setOwner] = useState("");
  const [admins, setAdmins] = useState<AdminAccountRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // One form for adding an admin or setting a new password for an existing one
  const [mode, setMode] = useState<"create" | "reset" | null>(null);
  const [formUser, setFormUser] = useState("");
  const [formPassword, setFormPassword] = useState("");
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/admins");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load admins");
      setOwner(data.owner || "");
      setAdmins(data.admins || []);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to load admins");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the list from the API on mount
    load();
  }, [load]);

  const post = async (body: Record<string, string>) => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/admin/admins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Something went wrong");
      onToast(data.message || "Done");
      setMode(null);
      setFormUser("");
      setFormPassword("");
      setConfirmRemove(null);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  const startForm = (m: "create" | "reset", username = "") => {
    setMode(m);
    setFormUser(username);
    setFormPassword("");
    setError("");
    setConfirmRemove(null);
  };

  const formValid = /^[A-Za-z0-9_.-]{3,32}$/.test(formUser.trim()) && formPassword.length >= MIN_PASSWORD;

  return (
    <div className="mt-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-sm overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full px-6 py-4 flex items-center justify-between text-left cursor-pointer"
        aria-expanded={open}
      >
        <div className="flex items-center gap-2">
          <UserCog className="w-4 h-4 text-slate-400" />
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-900 dark:text-white">Admins</h2>
          <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
            {admins.length + 1}
          </span>
        </div>
        <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="px-6 pb-6 space-y-4 border-t border-slate-200 dark:border-slate-800 pt-4">
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Each admin signs in to this page with their own username and password, so the audit log shows who did what.
            Admins can do everything here except manage other admins. Resetting a password or removing an admin signs
            them out straight away.
          </p>

          <ul className="divide-y divide-slate-100 dark:divide-slate-800/60 text-xs">
            <li className="py-2.5 flex items-center justify-between gap-3">
              <span className="font-semibold text-slate-900 dark:text-white">
                {owner}{" "}
                <span className="ml-1 px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                  Owner
                </span>
              </span>
              <span className="text-slate-400">Set in the site&apos;s environment settings</span>
            </li>
            {admins.map((a) => (
              <li key={a.username} className="py-2.5 flex items-center justify-between gap-3">
                <div>
                  <span className="font-semibold text-slate-900 dark:text-white">{a.username}</span>
                  <span className="ml-2 text-[11px] text-slate-400">
                    added {new Date(a.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} by {a.createdBy}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {confirmRemove === a.username ? (
                    <>
                      <span className="text-red-600 dark:text-red-400 font-medium">Remove {a.username}?</span>
                      <button
                        type="button"
                        onClick={() => post({ action: "remove", username: a.username })}
                        disabled={busy}
                        className="px-2.5 py-1 bg-red-600 hover:bg-red-500 text-white rounded-lg font-semibold cursor-pointer"
                      >
                        Remove
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRemove(null)}
                        disabled={busy}
                        className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-lg font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => startForm("reset", a.username)}
                        disabled={busy}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg font-semibold cursor-pointer"
                      >
                        <KeyRound className="w-3 h-3" />
                        Reset password
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRemove(a.username)}
                        disabled={busy}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-red-50 hover:bg-red-100 dark:bg-red-950/40 text-red-600 dark:text-red-400 rounded-lg font-semibold cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        Remove
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {loading && admins.length === 0 && <p className="text-xs text-slate-400">Loading…</p>}

          {mode ? (
            <form
              className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (formValid) post({ action: mode, username: formUser.trim(), password: formPassword });
              }}
            >
              <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                {mode === "create" ? "Add an admin" : `New password for ${formUser}`}
              </h3>
              {mode === "create" && (
                <input
                  aria-label="Username"
                  placeholder="Username (3 to 32 letters, numbers, . - _)"
                  value={formUser}
                  onChange={(e) => setFormUser(e.target.value)}
                  autoComplete="off"
                  disabled={busy}
                  className={fieldClass}
                />
              )}
              <input
                aria-label="Password"
                type="password"
                placeholder={`Password (at least ${MIN_PASSWORD} characters)`}
                value={formPassword}
                onChange={(e) => setFormPassword(e.target.value)}
                autoComplete="new-password"
                disabled={busy}
                className={fieldClass}
              />
              <p className="text-[11px] text-slate-400">
                Share the password with them privately. They can&apos;t change it themselves yet, so reset it here if needed.
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setMode(null)}
                  disabled={busy}
                  className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy || !formValid}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {mode === "create" ? "Add admin" : "Save password"}
                </button>
              </div>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => startForm("create")}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/60 rounded-xl text-xs font-semibold cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Add admin
            </button>
          )}

          {error && (
            <div role="alert" className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-xs font-medium text-red-700 dark:text-red-400 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
