"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  Shield,
  ShieldCheck,
  ShieldAlert,
  Users,
  Search,
  Mail,
  Calendar,
  Trophy,
  CheckCircle2,
  XCircle,
  LogOut,
  RefreshCw,
  Lock,
  Eye,
  EyeOff,
  Crown,
  UserCheck,
  UserX,
  ExternalLink,
  Sun,
  Moon,
  Trash2,
  Ban,
  AlertTriangle,
  Loader2,
  History,
  ChevronDown,
} from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";
import Link from "next/link";
import type { AppError } from "@/lib/errors";
import AdminAccountsPanel from "@/components/AdminAccountsPanel";

interface LeagueEnrollment {
  id: string;
  name: string;
  role: "commissioner" | "member";
  type?: "pickem" | "bracket" | "squares";
  joinedAt?: string;
}

type PoolBanScope = "league" | "squares" | "bracket";

interface PoolBan {
  scope: PoolBanScope;
  poolId: string;
  poolCode: string;
  poolName: string;
  reason: string;
  bannedBy: "admin" | "commissioner";
  bannedAt: string | null;
}

const SCOPE_LABEL: Record<PoolBanScope, string> = {
  league: "Pick'em",
  squares: "Squares",
  bracket: "Bracket",
};

/** The admin list tags pick'em and survivor leagues "pickem"; the ban API calls that scope "league". */
const scopeForPoolType = (type: LeagueEnrollment["type"]): PoolBanScope =>
  type === "squares" ? "squares" : type === "bracket" ? "bracket" : "league";

type AuditAction =
  | "ban"
  | "unban"
  | "delete_account"
  | "self_delete"
  | "admin_added"
  | "admin_password_reset"
  | "admin_removed";

/** Pill label and colour for each audit log action. */
const AUDIT_ACTION_STYLE: Record<AuditAction, { label: string; tone: "red" | "green" | "slate" }> = {
  ban: { label: "Banned", tone: "red" },
  unban: { label: "Unbanned", tone: "green" },
  delete_account: { label: "Deleted", tone: "red" },
  self_delete: { label: "Self-deleted", tone: "slate" },
  admin_added: { label: "Admin added", tone: "green" },
  admin_password_reset: { label: "Password reset", tone: "slate" },
  admin_removed: { label: "Admin removed", tone: "red" },
};
const TONE_CLASS = {
  red: "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20",
  green: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
  slate: "bg-slate-500/10 text-slate-600 dark:text-slate-300 border-slate-500/20",
};

interface BanAuditEntry {
  id: string;
  action: AuditAction;
  scope: "site" | "account" | "admin" | PoolBanScope;
  userId: string;
  userLabel: string;
  poolCode: string;
  poolName: string;
  reason: string;
  actorType: "admin" | "commissioner";
  actorName: string;
  at: string;
}

interface AdminUser {
  id: string;
  uid: string;
  username: string;
  name: string;
  email: string;
  emailVerified: boolean;
  disabled: boolean;
  banned: boolean;
  banReason?: string;
  bannedAt?: string | null;
  poolBans?: PoolBan[];
  createdAt: string;
  lastSignInTime: string | null;
  leagues: LeagueEnrollment[];
}

export default function AdminUsersPage() {
  const { theme, setTheme } = useTheme();

  // Admin auth state
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  // Who is signed in: the owner (environment login) or one of the admins they added
  const [adminSession, setAdminSession] = useState<{ username: string; role: "owner" | "admin" } | null>(null);

  // Login form state
  const [usernameInput, setUsernameInput] = useState("");
  const [passwordInput, setPasswordInput] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState("");

  // Data state
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [fetchError, setFetchError] = useState("");

  // Search & filter
  const [searchQuery, setSearchQuery] = useState("");
  const [filterTab, setFilterTab] = useState<"all" | "verified" | "unverified" | "leagues" | "banned">("all");

  // Action state (Ban / Delete modals)
  const [userToBan, setUserToBan] = useState<AdminUser | null>(null);
  // Ban form: whole site, one of the user's pools ("scope:id"), or another pool by code
  const [banTarget, setBanTarget] = useState<string>("site");
  const [otherPoolScope, setOtherPoolScope] = useState<PoolBanScope>("league");
  const [otherPoolCode, setOtherPoolCode] = useState("");
  const [banReason, setBanReason] = useState("");
  const [banError, setBanError] = useState("");
  // Unban dialog: a site ban (no `ban`) or one pool ban, with a required reason
  const [unbanTarget, setUnbanTarget] = useState<{ user: AdminUser; ban?: PoolBan } | null>(null);
  const [unbanReason, setUnbanReason] = useState("");
  const [unbanError, setUnbanError] = useState("");
  const [deleteReason, setDeleteReason] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [userToDelete, setUserToDelete] = useState<AdminUser | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [banLog, setBanLog] = useState<BanAuditEntry[]>([]);
  const [banLogOpen, setBanLogOpen] = useState(false);
  const [actionToast, setActionToast] = useState<{ message: string; type: "success" | "error" } | null>(null);

  const showToast = (message: string, type: "success" | "error" = "success") => {
    setActionToast({ message, type });
    setTimeout(() => {
      setActionToast(null);
    }, 3500);
  };

  const fetchUsers = useCallback(async () => {
    setLoadingUsers(true);
    setFetchError("");
    try {
      const res = await fetch("/api/admin/users");
      if (!res.ok) {
        if (res.status === 401) {
          setIsAuthenticated(false);
          return;
        }
        throw new Error("Failed to load users");
      }
      const data = await res.json();
      setUsers(data.users || []);
      // The audit log is secondary: load it without holding up the directory
      fetch("/api/admin/audit-log")
        .then((r) => (r.ok ? r.json() : { entries: [] }))
        .then((d) => setBanLog(d.entries || []))
        .catch(() => {});
    } catch (caught) {
      const err = caught as AppError;
      setFetchError(err.message || "Failed to load users");
    } finally {
      setLoadingUsers(false);
    }
  }, []);

  const checkAdminAuth = useCallback(async () => {
    setCheckingAuth(true);
    try {
      const res = await fetch("/api/admin/check");
      if (res.ok) {
        const data = await res.json();
        setAdminSession(data.username ? { username: data.username, role: data.role } : null);
        setIsAuthenticated(true);
        fetchUsers();
      } else {
        setIsAuthenticated(false);
      }
    } catch {
      setIsAuthenticated(false);
    } finally {
      setCheckingAuth(false);
    }
  }, [fetchUsers]);

  // Check initial session
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data from the API on mount; the fetch sets loading state
    checkAdminAuth();
  }, [checkAdminAuth]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError("");
    setLoginLoading(true);

    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: usernameInput,
          password: passwordInput,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Invalid admin credentials");
      }

      setAdminSession(data.username ? { username: data.username, role: data.role } : null);
      setIsAuthenticated(true);
      fetchUsers();
    } catch (caught) {
      const err = caught as AppError;
      setLoginError(err.message || "Failed to authenticate");
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch("/api/admin/logout", { method: "POST" });
    } catch (err) {
      console.error(err);
    } finally {
      setIsAuthenticated(false);
      setUsernameInput("");
      setPasswordInput("");
      setUsers([]);
      setAdminSession(null);
    }
  };

  const openBanModal = (user: AdminUser) => {
    setUserToBan(user);
    setBanTarget("site");
    setOtherPoolScope("league");
    setOtherPoolCode("");
    setBanReason("");
    setBanError("");
  };

  /** Resolves the ban form into the API's scope + pool id. */
  const banSelection = (): { scope: "site" | PoolBanScope; poolId?: string } | null => {
    if (banTarget === "site") return { scope: "site" };
    if (banTarget === "other") {
      const code = otherPoolCode.trim();
      return code ? { scope: otherPoolScope, poolId: code } : null;
    }
    const sep = banTarget.indexOf(":");
    return { scope: banTarget.slice(0, sep) as PoolBanScope, poolId: banTarget.slice(sep + 1) };
  };

  const postUserAction = async (payload: Record<string, unknown>, fallbackError: string) => {
    const res = await fetch("/api/admin/users/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || fallbackError);
    return data as { message?: string; poolName?: string };
  };

  const handleBan = async () => {
    if (!userToBan) return;
    const selection = banSelection();
    if (!selection) {
      setBanError("Enter the pool code to ban this user from.");
      return;
    }
    if (banReason.trim().length < 3) {
      setBanError("Please give a reason for the ban.");
      return;
    }
    setBanError("");
    setActionLoading(true);
    try {
      const data = await postUserAction(
        { userId: userToBan.uid, action: "ban", ...selection, reason: banReason.trim() },
        "Failed to ban user"
      );
      showToast(
        selection.scope === "site"
          ? `@${userToBan.username} has been banned from the site.`
          : `@${userToBan.username} has been banned from ${data.poolName || "that pool"}.`
      );
      setUserToBan(null);
      await fetchUsers();
    } catch (caught) {
      const err = caught as AppError;
      // Shown inside the ban dialog, which would otherwise cover a toast
      setBanError(err.message || "Action failed");
    } finally {
      setActionLoading(false);
    }
  };

  /** Opens the unban dialog for a site ban (no `ban`) or one pool ban. */
  const openUnbanModal = (user: AdminUser, ban?: PoolBan) => {
    setUnbanTarget({ user, ban });
    setUnbanReason("");
    setUnbanError("");
  };

  const handleUnban = async () => {
    if (!unbanTarget) return;
    const { user, ban } = unbanTarget;
    if (unbanReason.trim().length < 3) {
      setUnbanError("Please give a reason for lifting the ban.");
      return;
    }
    setUnbanError("");
    setActionLoading(true);
    try {
      await postUserAction(
        ban
          ? { userId: user.uid, action: "unban", scope: ban.scope, poolId: ban.poolId, reason: unbanReason.trim() }
          : { userId: user.uid, action: "unban", scope: "site", reason: unbanReason.trim() },
        "Failed to lift ban"
      );
      showToast(
        ban
          ? `@${user.username} has been unbanned from ${ban.poolName}.`
          : `@${user.username} has been unbanned from the site.`
      );
      setUnbanTarget(null);
      await fetchUsers();
    } catch (caught) {
      const err = caught as AppError;
      setUnbanError(err.message || "Action failed");
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeleteUser = async () => {
    if (!userToDelete) return;
    if (deleteReason.trim().length < 3) {
      setDeleteError("Please give a reason for deleting this account.");
      return;
    }
    setDeleteError("");
    setActionLoading(true);
    try {
      const res = await fetch("/api/admin/users/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: userToDelete.uid,
          action: "delete",
          reason: deleteReason.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to delete user");
      }

      showToast(`User @${userToDelete.username} permanently deleted.`);
      setUserToDelete(null);
      await fetchUsers();
    } catch (caught) {
      const err = caught as AppError;
      // Shown inside the dialog, which would otherwise cover a toast
      setDeleteError(err.message || "Failed to delete user");
    } finally {
      setActionLoading(false);
    }
  };

  // Filtered users calculation
  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      // Filter tab
      if (filterTab === "verified" && !u.emailVerified) return false;
      if (filterTab === "unverified" && u.emailVerified) return false;
      if (filterTab === "leagues" && u.leagues.length === 0) return false;
      if (filterTab === "banned" && !u.banned && !u.disabled && !u.poolBans?.length) return false;

      // Search query
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      const matchUsername = u.username.toLowerCase().includes(q);
      const matchName = u.name.toLowerCase().includes(q);
      const matchEmail = u.email.toLowerCase().includes(q);
      const matchLeague = u.leagues.some(
        (l) =>
          l.name.toLowerCase().includes(q) ||
          l.id.toLowerCase().includes(q) ||
          (l.type || "pickem").toLowerCase().includes(q)
      );

      return matchUsername || matchName || matchEmail || matchLeague;
    });
  }, [users, filterTab, searchQuery]);

  const usersById = useMemo(() => new Map(users.map((u) => [u.uid, u])), [users]);

  // Overall statistics
  const stats = useMemo(() => {
    const total = users.length;
    const verified = users.filter((u) => u.emailVerified).length;
    const inLeagues = users.filter((u) => u.leagues.length > 0).length;
    const banned = users.filter((u) => u.banned || u.disabled || (u.poolBans?.length ?? 0) > 0).length;
    return { total, verified, inLeagues, banned };
  }, [users]);

  // Loading state
  if (checkingAuth) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center p-4">
        <RefreshCw className="w-8 h-8 text-emerald-500 animate-spin" />
        <p className="mt-4 text-sm text-slate-500 dark:text-slate-400 font-medium">
          Verifying security authorization...
        </p>
      </div>
    );
  }

  // Admin Login Screen
  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-8 shadow-2xl transition-colors">
          <div className="flex flex-col items-center text-center mb-6">
            <div className="w-14 h-14 bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 rounded-2xl flex items-center justify-center mb-4 shadow-sm">
              <Shield className="w-7 h-7" />
            </div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
              PocketPicks Admin
            </h1>
            <p className="text-xs font-semibold uppercase tracking-widest text-slate-400 dark:text-slate-500 mt-1">
              Internal User Directory
            </p>
            <div className="mt-3 px-3 py-1 bg-amber-500/10 border border-amber-500/20 rounded-full text-amber-600 dark:text-amber-400 text-xs font-medium flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              Restricted Access Only
            </div>
          </div>

          {loginError && (
            <div className="mb-5 p-3.5 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 rounded-xl flex items-center gap-2.5 text-xs text-red-600 dark:text-red-400">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>{loginError}</span>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1.5">
                Username
              </label>
              <input
                type="text"
                value={usernameInput}
                onChange={(e) => setUsernameInput(e.target.value)}
                placeholder="Enter username"
                required
                autoFocus
                className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm transition-all"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1.5">
                Password
              </label>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="Enter password"
                  required
                  className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm transition-all pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loginLoading}
              className="w-full mt-2 py-3 px-4 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-medium rounded-xl shadow-lg shadow-emerald-600/20 flex items-center justify-center gap-2 transition-all cursor-pointer text-sm"
            >
              {loginLoading ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Verifying...</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  <span>Sign In</span>
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // Authenticated User Directory Dashboard
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white transition-colors pb-16">
      {/* Toast Notification */}
      {actionToast && (
        <div className="fixed top-5 right-5 z-[60] animate-in fade-in slide-in-from-top-3 duration-200">
          <div
            className={`px-4 py-3 rounded-2xl shadow-xl flex items-center gap-2.5 text-xs font-semibold border ${
              actionToast.type === "success"
                ? "bg-emerald-600 text-white border-emerald-500 shadow-emerald-600/20"
                : "bg-red-600 text-white border-red-500 shadow-red-600/20"
            }`}
          >
            {actionToast.type === "success" ? (
              <CheckCircle2 className="w-4 h-4" />
            ) : (
              <AlertTriangle className="w-4 h-4" />
            )}
            <span>{actionToast.message}</span>
          </div>
        </div>
      )}

      {/* Top Navbar */}
      <header className="sticky top-0 z-40 bg-white/80 dark:bg-slate-900/80 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 transition-colors">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shadow-sm">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-bold text-base tracking-tight text-slate-900 dark:text-white">
                  PocketPicks Admin
                </h1>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                  User Directory
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 hidden sm:block">
                Platform accounts, verification, leagues & management
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* Theme switcher */}
            <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700/50">
              <button
                onClick={() => setTheme("light")}
                className={`p-1.5 rounded-lg transition-colors ${
                  theme === "light"
                    ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm"
                    : "text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                }`}
                title="Light Mode"
              >
                <Sun className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setTheme("dark")}
                className={`p-1.5 rounded-lg transition-colors ${
                  theme === "dark"
                    ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm"
                    : "text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                }`}
                title="Dark Mode"
              >
                <Moon className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Refresh button */}
            <button
              onClick={fetchUsers}
              disabled={loadingUsers}
              className="p-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl border border-slate-200 dark:border-slate-700/50 transition-colors"
              title="Refresh users"
            >
              <RefreshCw className={`w-4 h-4 ${loadingUsers ? "animate-spin text-emerald-500" : ""}`} />
            </button>

            {adminSession && (
              <span className="hidden md:inline text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                Signed in as <span className="font-semibold text-slate-800 dark:text-slate-200">{adminSession.username}</span>
              </span>
            )}

            {/* Admin Logout */}
            <button
              onClick={handleLogout}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-red-50 hover:bg-red-100 dark:bg-red-950/40 dark:hover:bg-red-900/40 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900/50 rounded-xl text-xs font-semibold transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 space-y-6">
        {/* Metric Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Total Accounts
              </span>
              <div className="w-8 h-8 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                <Users className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white mt-2">
              {stats.total}
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
              Registered across platform
            </span>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Verified Emails
              </span>
              <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <UserCheck className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-2">
              {stats.verified}
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
              {stats.total > 0 ? `${Math.round((stats.verified / stats.total) * 100)}% verification rate` : "No users"}
            </span>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Active in Pools
              </span>
              <div className="w-8 h-8 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                <Trophy className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-amber-600 dark:text-amber-400 mt-2">
              {stats.inLeagues}
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
              Enrolled in 1+ pools
            </span>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Banned / Disabled
              </span>
              <div className="w-8 h-8 rounded-lg bg-red-500/10 text-red-600 dark:text-red-400 flex items-center justify-center">
                <UserX className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-red-600 dark:text-red-400 mt-2">
              {stats.banned}
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
              Restricted from login
            </span>
          </div>
        </div>

        {/* Controls: Search & Tabs */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
            {/* Search input */}
            <div className="relative w-full sm:w-96">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search username, name, email, pool..."
                className="w-full pl-10 pr-4 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-all"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  Clear
                </button>
              )}
            </div>

            {/* Filter Tabs */}
            <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
              {[
                { id: "all", label: `All (${users.length})` },
                { id: "verified", label: `Verified (${stats.verified})` },
                { id: "unverified", label: `Unverified (${stats.total - stats.verified})` },
                { id: "leagues", label: `In Pools (${stats.inLeagues})` },
                { id: "banned", label: `Banned (${stats.banned})` },
              ].map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setFilterTab(tab.id as typeof filterTab)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    filterTab === tab.id
                      ? "bg-emerald-600 text-white shadow-sm"
                      : "bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Error notice if fetch failed */}
        {fetchError && (
          <div className="p-4 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 rounded-2xl flex items-center justify-between text-sm text-red-600 dark:text-red-400">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 shrink-0" />
              <span>{fetchError}</span>
            </div>
            <button
              onClick={fetchUsers}
              className="text-xs font-semibold underline hover:no-underline cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {/* User Directory Table */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-900 dark:text-white">
                Registered Users
              </h2>
              <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                Showing {filteredUsers.length} of {users.length}
              </span>
            </div>
            {loadingUsers && (
              <span className="text-xs text-emerald-500 font-medium flex items-center gap-1.5">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                Updating...
              </span>
            )}
          </div>

          {filteredUsers.length === 0 ? (
            <div className="p-12 text-center">
              <Users className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
              <h3 className="text-base font-semibold text-slate-800 dark:text-slate-200">
                No users found
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto">
                {searchQuery
                  ? "No registered user profiles matched your current search filters."
                  : "No registered accounts exist yet."}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm border-collapse">
                <thead>
                  <tr className="bg-slate-50/75 dark:bg-slate-950/50 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-3.5 px-4 sm:px-6">User / Account</th>
                    <th className="py-3.5 px-4">Email & Verification</th>
                    <th className="py-3.5 px-4">Enrolled Pools</th>
                    <th className="py-3.5 px-4">Created Date</th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-4 sm:px-6">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-normal">
                  {filteredUsers.map((user) => {
                    const initials = (user.name || user.username || "U")
                      .slice(0, 2)
                      .toUpperCase();

                    const isBanned = user.banned || user.disabled;

                    return (
                      <tr
                        key={user.id}
                        className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors"
                      >
                        {/* User Identity */}
                        <td className="py-4 px-4 sm:px-6">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-emerald-600 to-teal-500 text-white font-bold flex items-center justify-center text-xs shrink-0 shadow-sm">
                              {initials}
                            </div>
                            <div>
                              <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                                <span>{user.name}</span>
                                {isBanned && (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20">
                                    BANNED
                                  </span>
                                )}
                              </div>
                              <div className="text-xs font-mono text-emerald-600 dark:text-emerald-400">
                                @{user.username}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Email & Verified Status */}
                        <td className="py-4 px-4">
                          <div className="space-y-1">
                            <div className="text-xs text-slate-800 dark:text-slate-200 font-medium flex items-center gap-1.5">
                              <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              <span className="truncate max-w-[200px]" title={user.email}>
                                {user.email}
                              </span>
                            </div>
                            <div>
                              {user.emailVerified ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                                  <CheckCircle2 className="w-3 h-3" />
                                  Verified
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                                  <XCircle className="w-3 h-3" />
                                  Unverified
                                </span>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* Pools */}
                        <td className="py-4 px-4">
                          {user.leagues.length === 0 ? (
                            <span className="text-xs text-slate-400 dark:text-slate-500 italic">
                              No pools
                            </span>
                          ) : (
                            <div className="flex flex-wrap gap-1.5 max-w-xs">
                              {user.leagues.map((league) => {
                                const poolType = league.type || "pickem";
                                const poolHref =
                                  poolType === "squares"
                                    ? `/squares?id=${encodeURIComponent(league.id)}`
                                    : poolType === "bracket"
                                    ? `/bracket?id=${encodeURIComponent(league.id)}`
                                    : `/league/${encodeURIComponent(league.id)}`;
                                const badgeClass =
                                  poolType === "squares"
                                    ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20"
                                    : poolType === "bracket"
                                    ? "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20"
                                    : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20";
                                const badgeLabel =
                                  poolType === "squares"
                                    ? "Squares"
                                    : poolType === "bracket"
                                    ? "Bracket"
                                    : "Pick'em";

                                return (
                                  <Link
                                    key={`${poolType}:${league.id}`}
                                    href={poolHref}
                                    target="_blank"
                                    className="group inline-flex items-center gap-1.5 px-2.5 py-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700/80 border border-slate-200 dark:border-slate-700/60 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 transition-colors"
                                    title={`Open ${badgeLabel}: ${league.name} (#${league.id})`}
                                  >
                                    {league.role === "commissioner" ? (
                                      <Crown className="w-3 h-3 text-amber-500 shrink-0" />
                                    ) : (
                                      <Trophy className="w-3 h-3 text-slate-400 shrink-0" />
                                    )}
                                    <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider border shrink-0 ${badgeClass}`}>
                                      {badgeLabel}
                                    </span>
                                    <span className="truncate max-w-[120px]">{league.name}</span>
                                    <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500">
                                      #{league.id}
                                    </span>
                                    <ExternalLink className="w-2.5 h-2.5 opacity-0 group-hover:opacity-100 text-slate-400 transition-opacity" />
                                  </Link>
                                );
                              })}
                            </div>
                          )}
                        </td>

                        {/* Creation Date */}
                        <td className="py-4 px-4">
                          <div className="text-xs text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>
                              {user.createdAt
                                ? new Date(user.createdAt).toLocaleDateString("en-US", {
                                    month: "short",
                                    day: "numeric",
                                    year: "numeric",
                                  })
                                : "Unknown"}
                            </span>
                          </div>
                          {user.lastSignInTime && (
                            <span className="text-[10px] text-slate-400 dark:text-slate-500 block mt-0.5">
                              Active:{" "}
                              {new Date(user.lastSignInTime).toLocaleDateString("en-US", {
                                month: "short",
                                day: "numeric",
                              })}
                            </span>
                          )}
                        </td>

                        {/* Status */}
                        <td className="py-4 px-4">
                          <div className="space-y-1.5 max-w-[240px]">
                            {isBanned ? (
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20"
                              >
                                <ShieldAlert className="w-3 h-3 shrink-0" />
                                Site ban
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                                <ShieldCheck className="w-3 h-3 shrink-0" />
                                Active
                              </span>
                            )}
                            {(user.poolBans || []).map((ban) => (
                              <div
                                key={`${ban.scope}:${ban.poolId}`}
                                className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-red-500/5 border border-red-500/20 text-[11px] text-red-700 dark:text-red-300"
                              >
                                <Ban className="w-3 h-3 shrink-0" />
                                <div
                                  className="min-w-0 flex-1 font-semibold truncate whitespace-nowrap"
                                  title={`${SCOPE_LABEL[ban.scope]}: ${ban.poolName} (#${ban.poolCode})`}
                                >
                                  {SCOPE_LABEL[ban.scope]}: {ban.poolName}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => openUnbanModal(user, ban)}
                                  disabled={actionLoading}
                                  className="shrink-0 px-1.5 rounded-full bg-white/70 dark:bg-slate-900/60 border border-red-500/20 font-semibold hover:bg-emerald-50 hover:text-emerald-700 dark:hover:bg-emerald-950/40 dark:hover:text-emerald-300 transition-colors cursor-pointer"
                                  title={`Lift the ban from ${ban.poolName}`}
                                >
                                  Unban
                                </button>
                              </div>
                            ))}
                          </div>
                        </td>

                        {/* Actions (Ban / Delete) */}
                        <td className="py-4 px-4 sm:px-6">
                          <div className="inline-flex items-center gap-2">
                            {/* Ban or Unban button */}
                            {isBanned ? (
                              <button
                                onClick={() => openUnbanModal(user)}
                                disabled={actionLoading}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/60 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                                title="Lift the site-wide ban and allow login"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Unban</span>
                              </button>
                            ) : (
                              <button
                                onClick={() => openBanModal(user)}
                                disabled={actionLoading}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-900/50 text-amber-600 dark:text-amber-400 border border-amber-200 dark:border-amber-800/60 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                                title="Ban from the site or from one pool"
                              >
                                <Ban className="w-3.5 h-3.5" />
                                <span>Ban</span>
                              </button>
                            )}

                            {/* Delete User button */}
                            <button
                              onClick={() => {
                                setUserToDelete(user);
                                setDeleteReason("");
                                setDeleteError("");
                              }}
                              disabled={actionLoading}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-red-50 hover:bg-red-100 dark:bg-red-950/40 dark:hover:bg-red-900/50 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900/50 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                              title="Permanently delete user account"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
        {adminSession?.role === "owner" && <AdminAccountsPanel onToast={showToast} />}

        {/* Ban audit log */}
        <div className="mt-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-sm overflow-hidden">
          <button
            type="button"
            onClick={() => setBanLogOpen((o) => !o)}
            className="w-full px-6 py-4 flex items-center justify-between text-left cursor-pointer"
            aria-expanded={banLogOpen}
          >
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-slate-400" />
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-900 dark:text-white">Audit Log</h2>
              <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                {banLog.length}
              </span>
            </div>
            <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${banLogOpen ? "rotate-180" : ""}`} />
          </button>
          {banLogOpen && (
            banLog.length === 0 ? (
              <p className="px-6 pb-6 text-xs text-slate-500 dark:text-slate-400">Nothing recorded yet.</p>
            ) : (
              <div className="overflow-x-auto border-t border-slate-200 dark:border-slate-800">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50/75 dark:bg-slate-950/50 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-4 sm:px-6">When</th>
                      <th className="py-3 px-4">Action</th>
                      <th className="py-3 px-4">User</th>
                      <th className="py-3 px-4">Where</th>
                      <th className="py-3 px-4">Reason</th>
                      <th className="py-3 px-4 sm:px-6">By</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 text-slate-700 dark:text-slate-300">
                    {banLog.map((e) => (
                      <tr key={e.id}>
                        <td className="py-2.5 px-4 sm:px-6 whitespace-nowrap">
                          {new Date(e.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                        </td>
                        <td className="py-2.5 px-4">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap border ${
                              TONE_CLASS[AUDIT_ACTION_STYLE[e.action]?.tone || "slate"]
                            }`}
                          >
                            {AUDIT_ACTION_STYLE[e.action]?.label || e.action}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          {e.userId && usersById.get(e.userId) ? (
                            <>
                              <span className="font-semibold text-slate-900 dark:text-white">{usersById.get(e.userId)!.name}</span>{" "}
                              <span className="font-mono text-emerald-600 dark:text-emerald-400">@{usersById.get(e.userId)!.username}</span>
                            </>
                          ) : (
                            <span
                              className="font-mono text-emerald-600 dark:text-emerald-400"
                              title={e.scope === "admin" ? "Admin account" : "Account no longer exists"}
                            >
                              {e.userLabel}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          {e.scope === "site"
                            ? "Entire site"
                            : e.scope === "account"
                            ? "Account"
                            : e.scope === "admin"
                            ? "Admin access"
                            : `${SCOPE_LABEL[e.scope]}: ${e.poolName}`}
                          {e.scope in SCOPE_LABEL && e.poolCode && (
                            <span className="ml-1 font-mono text-[10px] text-slate-400">#{e.poolCode}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 min-w-[200px]">
                          {e.reason || <span className="text-slate-400">{e.scope === "admin" ? "" : "None given"}</span>}
                        </td>
                        <td className="py-2.5 px-4 sm:px-6 whitespace-nowrap">
                          {e.actorName}
                          <span className="ml-1 text-[10px] text-slate-400">({e.actorType})</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}
        </div>
      </main>

      {/* Ban User: whole site or one pool, with a reason */}
      {userToBan && (() => {
        const isSiteBan = banTarget === "site";
        const selection = banSelection();
        const bannedPoolKeys = new Set((userToBan.poolBans || []).map((b) => `${b.scope}:${b.poolCode}`));
        const poolOptions = userToBan.leagues.filter(
          (l) => !bannedPoolKeys.has(`${scopeForPoolType(l.type)}:${l.id}`)
        );
        const selectedPool = !isSiteBan && banTarget !== "other"
          ? poolOptions.find((l) => `${scopeForPoolType(l.type)}:${l.id}` === banTarget)
          : undefined;
        const commishPools = isSiteBan
          ? userToBan.leagues.filter((l) => l.role === "commissioner")
          : selectedPool?.role === "commissioner"
          ? [selectedPool]
          : [];
        const fieldClass =
          "w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500/40";

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-2xl space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                <Ban className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  Ban @{userToBan.username}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{userToBan.email}</p>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="ban-target" className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Ban from
                </label>
                <select
                  id="ban-target"
                  value={banTarget}
                  onChange={(e) => setBanTarget(e.target.value)}
                  disabled={actionLoading}
                  className={fieldClass}
                >
                  <option value="site">Entire site (can&apos;t sign in)</option>
                  {poolOptions.map((l) => {
                    const scope = scopeForPoolType(l.type);
                    return (
                      <option key={`${scope}:${l.id}`} value={`${scope}:${l.id}`}>
                        {SCOPE_LABEL[scope]}: {l.name} (#{l.id}){l.role === "commissioner" ? " (commissioner)" : ""}
                      </option>
                    );
                  })}
                  <option value="other">Another pool, by code…</option>
                </select>
              </div>

              {banTarget === "other" && (
                <div className="grid grid-cols-[auto_1fr] gap-2">
                  <select
                    aria-label="Pool type"
                    value={otherPoolScope}
                    onChange={(e) => setOtherPoolScope(e.target.value as PoolBanScope)}
                    disabled={actionLoading}
                    className={fieldClass}
                  >
                    <option value="league">Pick&apos;em / Survivor</option>
                    <option value="squares">Squares</option>
                    <option value="bracket">Bracket</option>
                  </select>
                  <input
                    aria-label="Pool code"
                    value={otherPoolCode}
                    onChange={(e) => setOtherPoolCode(e.target.value)}
                    placeholder="League or join code"
                    disabled={actionLoading}
                    className={fieldClass}
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="ban-reason" className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Reason <span className="text-red-500">*</span>
                </label>
                <textarea
                  id="ban-reason"
                  value={banReason}
                  onChange={(e) => setBanReason(e.target.value)}
                  maxLength={500}
                  rows={3}
                  placeholder="Why is this user being banned? Required. Only admins see this, in the audit log."
                  required
                  disabled={actionLoading}
                  className={`${fieldClass} resize-none`}
                />
                {banReason.trim().length < 3 && (
                  <p className="text-[11px] text-slate-400 dark:text-slate-500">Required before you can ban.</p>
                )}
              </div>

              {banError && (
                <div role="alert" className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-xs font-medium text-red-700 dark:text-red-400 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{banError}</span>
                </div>
              )}

              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {isSiteBan ? (
                  <>
                    They won&apos;t be able to sign in to PocketPicks. Their login tokens are revoked and they&apos;re removed from every pool, along with their picks.
                  </>
                ) : (
                  <>
                    {selection?.scope === "squares"
                      ? "They'll be removed from this board and blocked from rejoining or viewing it while signed in. Squares already filled in with their name stay for the commissioner to manage."
                      : selection?.scope === "bracket"
                      ? "Their bracket entry will be removed and they'll be blocked from rejoining, picking or viewing this pool while signed in."
                      : "They'll be removed from this league along with their picks, and blocked from rejoining, picking or viewing it while signed in."}{" "}
                    The rest of their account is untouched.
                  </>
                )}{" "}
                You can lift the ban from this page at any time; removed picks don&apos;t come back.
              </p>

              {commishPools.length > 0 && (
                <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl text-xs text-amber-700 dark:text-amber-400 flex items-start gap-2">
                  <Crown className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    This user is commissioner of{" "}
                    <strong>{commishPools.map((l) => l.name).join(", ")}</strong>
                    . The commissioner role will automatically be assigned to the next member (or the pool deleted if no other members remain).
                  </span>
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setUserToBan(null)}
                  disabled={actionLoading}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleBan}
                  disabled={actionLoading || !selection || banReason.trim().length < 3}
                  title={banReason.trim().length < 3 ? "Enter a reason first" : undefined}
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-500 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl text-xs font-semibold shadow-md shadow-amber-600/20 flex items-center gap-1.5 transition-all cursor-pointer"
                >
                  {actionLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{isSiteBan ? "Ban from site" : "Ban from pool"}</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Unban: site-wide or one pool, with a reason */}
      {unbanTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-2xl space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                Unban @{unbanTarget.user.username}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                {unbanTarget.ban
                  ? `Lifts the ban from ${SCOPE_LABEL[unbanTarget.ban.scope]}: ${unbanTarget.ban.poolName}. They can rejoin with the code; picks removed by the ban don't come back.`
                  : "Lifts the site-wide ban so they can sign in again. Any bans from individual pools stay in place."}
              </p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="unban-reason" className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Reason <span className="text-red-500">*</span>
              </label>
              <textarea
                id="unban-reason"
                value={unbanReason}
                onChange={(e) => setUnbanReason(e.target.value)}
                maxLength={500}
                rows={3}
                required
                placeholder="Why is this ban being lifted? Required. Only admins see this, in the audit log."
                disabled={actionLoading}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40 resize-none"
              />
              {unbanReason.trim().length < 3 && (
                <p className="text-[11px] text-slate-400 dark:text-slate-500">Required before you can unban.</p>
              )}
            </div>

            {unbanError && (
              <div role="alert" className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-xs font-medium text-red-700 dark:text-red-400 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{unbanError}</span>
              </div>
            )}

            <div className="pt-2 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setUnbanTarget(null)}
                disabled={actionLoading}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleUnban}
                disabled={actionLoading || unbanReason.trim().length < 3}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl text-xs font-semibold shadow-md shadow-emerald-600/20 flex items-center gap-1.5 transition-all cursor-pointer"
              >
                {actionLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Unban</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal: Delete User */}
      {userToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-2xl space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 flex items-center justify-center">
              <Trash2 className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                Delete Account: @{userToDelete.username}?
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                Are you sure you want to permanently delete{" "}
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {userToDelete.name} ({userToDelete.email})
                </span>
                ? This will completely purge their account, remove them from all leagues, and delete their picks.{" "}
                <span className="font-semibold text-red-600 dark:text-red-400">
                  This action cannot be undone.
                </span>
              </p>
            </div>
            {userToDelete.leagues.some((l) => l.role === "commissioner") && (
              <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl text-xs text-amber-700 dark:text-amber-400 flex items-start gap-2">
                <Crown className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  This user is commissioner of{" "}
                  <strong>
                    {userToDelete.leagues
                      .filter((l) => l.role === "commissioner")
                      .map((l) => l.name)
                      .join(", ")}
                  </strong>
                  . The commissioner role will automatically be assigned to the next member in each pool (or deleted if no other members remain).
                </span>
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="delete-reason" className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Reason <span className="text-red-500">*</span>
              </label>
              <textarea
                id="delete-reason"
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                maxLength={500}
                rows={3}
                required
                placeholder="Why is this account being deleted? Required. Only admins see this, in the audit log."
                disabled={actionLoading}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-red-500/40 resize-none"
              />
              {deleteReason.trim().length < 3 && (
                <p className="text-[11px] text-slate-400 dark:text-slate-500">Required before you can delete.</p>
              )}
            </div>

            {deleteError && (
              <div role="alert" className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-xs font-medium text-red-700 dark:text-red-400 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{deleteError}</span>
              </div>
            )}

            <div className="pt-2 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setUserToDelete(null)}
                disabled={actionLoading}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteUser}
                disabled={actionLoading || deleteReason.trim().length < 3}
                className="px-4 py-2 bg-red-600 hover:bg-red-500 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl text-xs font-semibold shadow-md shadow-red-600/20 flex items-center gap-1.5 transition-all cursor-pointer"
              >
                {actionLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Permanently Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
