"use client";

import React, { useState, useEffect, useRef } from "react";
import {
  X,
  User as UserIcon,
  Lock,
  Trash2,
  Check,
  AlertTriangle,
  Loader2,
  Eye,
  EyeOff,
  Palette,
  ShieldAlert,
  Bell,
  CreditCard,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { auth, db } from "@/lib/firebase";
import {
  updatePassword,
  signOut,
  EmailAuthProvider,
  GoogleAuthProvider,
  OAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
} from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { authFetch } from "@/lib/api-client";
import type { AppError } from "@/lib/errors";

interface UserSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onProfileUpdated?: () => void;
}

const AVATAR_COLORS = [
  { label: "Emerald", class: "bg-emerald-600" },
  { label: "Indigo", class: "bg-indigo-600" },
  { label: "Blue", class: "bg-blue-600" },
  { label: "Sky", class: "bg-sky-600" },
  { label: "Cyan", class: "bg-cyan-600" },
  { label: "Teal", class: "bg-teal-600" },
  { label: "Lime", class: "bg-lime-600" },
  { label: "Amber", class: "bg-amber-600" },
  { label: "Orange", class: "bg-orange-600" },
  { label: "Rose", class: "bg-rose-600" },
  { label: "Red", class: "bg-red-600" },
  { label: "Pink", class: "bg-pink-600" },
  { label: "Purple", class: "bg-purple-600" },
  { label: "Violet", class: "bg-violet-600" },
  { label: "Fuchsia", class: "bg-fuchsia-600" },
  { label: "Slate", class: "bg-slate-700" },
];

export function UserSettingsModal({ isOpen, onClose, onProfileUpdated }: UserSettingsModalProps) {
  const { user, refreshUser } = useAuth();

  const wasOpenRef = useRef(false);
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);
  const toastTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const showToast = (message: string, type: "success" | "error" = "success") => {
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    setToast({ message, type });
    toastTimeoutRef.current = setTimeout(() => {
      setToast(null);
    }, 4000);
  };

  // Profile fields
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [venmoHandle, setVenmoHandle] = useState("");
  const [avatarColor, setAvatarColor] = useState("bg-emerald-600");
  const [emailNotifications, setEmailNotifications] = useState(false);
  const [autoPickPolicy, setAutoPickPolicy] = useState<"default" | "none" | "home" | "away" | "record">("default");
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMessage, setProfileMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Password fields
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Delete user fields
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmationText, setDeleteConfirmationText] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [showDeletePassword, setShowDeletePassword] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  // Lock background scroll when modal is open
  useEffect(() => {
    if (!isOpen) return;

    const originalOverflow = document.body.style.overflow;
    const originalTouchAction = document.body.style.touchAction;

    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = originalOverflow;
      document.body.style.touchAction = originalTouchAction;
    };
  }, [isOpen]);

  // Clean up toast timeout on unmount
  useEffect(() => {
    return () => {
      if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    };
  }, []);

  // Initialize values when opened
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      if (user) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- fills the form each time the modal opens
        setName(user.name || "");
        setUsername(user.username || "");
        setVenmoHandle(user.venmoHandle || "");
        if (user.avatarColor) setAvatarColor(user.avatarColor);
        setEmailNotifications(user.emailNotifications ?? false);
        setAutoPickPolicy(user.autoPickPolicy || "default");
      }

      // Fetch latest user doc from Firestore if available
      if (auth.currentUser?.uid) {
        getDoc(doc(db, "users", auth.currentUser.uid)).then((snap) => {
          if (snap.exists()) {
            const data = snap.data();
            if (data.avatarColor) setAvatarColor(data.avatarColor);
            if (typeof data.emailNotifications === "boolean") setEmailNotifications(data.emailNotifications);
            if (typeof data.venmoHandle === "string") setVenmoHandle(data.venmoHandle);
            if (typeof data.autoPickPolicy === "string") {
              setAutoPickPolicy(data.autoPickPolicy as "default" | "none" | "home" | "away" | "record");
            }
          }
        }).catch(() => {});
      }

      setProfileMessage(null);
      setPasswordMessage(null);
      setNewPassword("");
      setConfirmPassword("");
      setShowDeleteConfirm(false);
      setDeleteConfirmationText("");
      setDeleteError("");
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, user]);

  // Handle escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMessage(null);

    const cleanName = name.trim();
    const cleanUsername = username.trim().toLowerCase();
    const cleanVenmo = venmoHandle.trim().replace(/^@/, "");

    if (cleanVenmo.length > 0 && !/^[A-Za-z0-9_-]{3,30}$/.test(cleanVenmo)) {
      setProfileMessage({
        type: "error",
        text: "Venmo username must be 3-30 letters, numbers, hyphens, or underscores.",
      });
      return;
    }

    if (!cleanName) {
      setProfileMessage({ type: "error", text: "Name cannot be empty." });
      return;
    }

    if (!cleanUsername || cleanUsername.length < 3 || cleanUsername.length > 20) {
      setProfileMessage({ type: "error", text: "Username must be 3-20 characters." });
      return;
    }

    if (!/^[a-z0-9_-]+$/.test(cleanUsername)) {
      setProfileMessage({
        type: "error",
        text: "Username can only contain letters, numbers, underscores, or hyphens.",
      });
      return;
    }

    setProfileSaving(true);
    try {
      const res = await authFetch("/api/user/profile", {
        method: "PATCH",
        body: JSON.stringify({
          name: cleanName,
          username: cleanUsername,
          avatarColor,
          emailNotifications,
          venmoHandle: cleanVenmo,
          autoPickPolicy,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to update profile.");
      }

      showToast("Profile changes saved successfully!", "success");
      await refreshUser();
      if (onProfileUpdated) onProfileUpdated();
    } catch (caught) {
      const err = caught as AppError;
      setProfileMessage({ type: "error", text: err.message || "Failed to update profile." });
    } finally {
      setProfileSaving(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordMessage(null);

    if (newPassword.length < 8) {
      setPasswordMessage({ type: "error", text: "Password must be at least 8 characters long." });
      return;
    }

    if (!/[a-zA-Z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      setPasswordMessage({ type: "error", text: "Password must contain at least one letter and one number." });
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordMessage({ type: "error", text: "New passwords do not match." });
      return;
    }

    const firebaseUser = auth.currentUser;
    if (!firebaseUser) {
      setPasswordMessage({ type: "error", text: "You must be logged in to update your password." });
      return;
    }

    setPasswordSaving(true);
    try {
      await updatePassword(firebaseUser, newPassword);

      showToast("Password updated successfully!", "success");
      setNewPassword("");
      setConfirmPassword("");
    } catch (caught) {
      const err = caught as AppError;
      if (err.code === "auth/requires-recent-login") {
        setPasswordMessage({
          type: "error",
          text: "For security, this action requires a recent sign in. Please sign out and sign back in to change your password.",
        });
      } else if (err.code === "auth/weak-password") {
        setPasswordMessage({
          type: "error",
          text: "Password is too weak. Please use at least 8 characters with letters and numbers.",
        });
      } else if (err.code === "auth/too-many-requests") {
        setPasswordMessage({ type: "error", text: "Too many attempts. Please try again later." });
      } else {
        setPasswordMessage({ type: "error", text: err.message?.replace("Firebase: ", "") || "Failed to update password." });
      }
    } finally {
      setPasswordSaving(false);
    }
  };

  const hasPasswordProvider =
    auth.currentUser?.providerData?.some((p) => p.providerId === "password") ?? true;

  const handleDeleteUser = async () => {
    if (deleteConfirmationText.trim() !== "DELETE") {
      setDeleteError('Please type "DELETE" to confirm account deletion.');
      return;
    }

    if (hasPasswordProvider && !deletePassword) {
      setDeleteError("Please enter your current account password to confirm deletion.");
      return;
    }

    setDeleteLoading(true);
    setDeleteError("");

    try {
      if (auth.currentUser) {
        if (hasPasswordProvider && user?.email) {
          const credential = EmailAuthProvider.credential(user.email, deletePassword);
          await reauthenticateWithCredential(auth.currentUser, credential);
        } else {
          const isApple = auth.currentUser.providerData.some((p) => p.providerId === "apple.com");
          const provider = isApple ? new OAuthProvider("apple.com") : new GoogleAuthProvider();
          await reauthenticateWithPopup(auth.currentUser, provider);
        }
      }

      const res = await authFetch("/api/user/delete", {
        method: "POST",
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to delete account.");
      }

      // Sign out and redirect to home
      if (typeof window !== "undefined") {
        localStorage.removeItem("last_active_league");
        localStorage.removeItem("pending_join_code");
      }
      await signOut(auth);
      window.location.href = "/";
    } catch (caught) {
      const err = caught as AppError;
      if (err.code === "auth/invalid-credential" || err.code === "auth/wrong-password") {
        setDeleteError("Incorrect password. Please verify your password and try again.");
      } else {
        setDeleteError(err.message || "Failed to delete account. Please try again.");
      }
      setDeleteLoading(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-sm animate-fade-in overflow-y-auto overscroll-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl my-auto max-h-[85dvh] sm:max-h-[90dvh] bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden animate-scale-up"
      >
        {/* Sticky Modal Header */}
        <div className="sticky top-0 z-20 px-5 sm:px-6 py-4 sm:py-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md">
          <div className="flex items-center gap-3 min-w-0">
            <div className={`w-10 h-10 rounded-xl ${avatarColor} text-white font-black flex items-center justify-center text-base shadow-sm shrink-0`}>
              {name ? name.charAt(0).toUpperCase() : user?.name?.charAt(0).toUpperCase() || "U"}
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white leading-tight truncate">
                User Settings
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Manage your profile and security
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Settings"
            className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Modal Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-6 sm:space-y-8 custom-scrollbar overscroll-contain flex-1">
          {/* ─────────────────────────────────────────────────────────────
              1. PROFILE SECTION (Name & Username)
          ───────────────────────────────────────────────────────────── */}
          <section className="space-y-4">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <UserIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h4 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
                Profile Information
              </h4>
            </div>

            {profileMessage && profileMessage.type === "error" && (
              <div className="p-3 rounded-xl text-xs font-semibold flex items-center gap-2 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 animate-in fade-in duration-150">
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>{profileMessage.text}</span>
              </div>
            )}

            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Display Name
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={50}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Jimmy"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-medium text-sm focus:outline-none focus:border-emerald-500 transition-colors"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Username
                  </label>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-sm">
                      @
                    </span>
                    <input
                      type="text"
                      required
                      maxLength={20}
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={username}
                      onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ""))}
                      placeholder="jimmy"
                      className="w-full pl-8 pr-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-medium text-sm focus:outline-none focus:border-emerald-500 transition-colors"
                    />
                  </div>
                </div>
              </div>

              {/* Avatar Color Picker */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
                  <Palette className="w-3.5 h-3.5 text-slate-400" />
                  <span>Avatar Accent Color</span>
                </label>
                <div className="flex items-center gap-2.5 flex-wrap">
                  {AVATAR_COLORS.map((col) => (
                    <button
                      key={col.label}
                      type="button"
                      title={col.label}
                      onClick={() => setAvatarColor(col.class)}
                      className={`w-7 h-7 rounded-lg ${col.class} transition-transform flex items-center justify-center text-white ${
                        avatarColor === col.class
                          ? "ring-2 ring-offset-2 ring-emerald-500 scale-110 shadow-sm"
                          : "hover:scale-105 opacity-85 hover:opacity-100"
                      }`}
                    >
                      {avatarColor === col.class && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                    </button>
                  ))}
                </div>
              </div>

              {/* Email (Read-only) */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  Email Address
                </label>
                <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-800/50 text-slate-600 dark:text-slate-300 text-sm font-medium">
                  <span>{user?.email || auth.currentUser?.email || "No email"}</span>
                  {user?.emailVerified || auth.currentUser?.emailVerified ? (
                    <span className="text-[10px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-400 bg-emerald-100 dark:bg-emerald-950 px-2 py-0.5 rounded-full border border-emerald-300/60 dark:border-emerald-800/60 flex items-center gap-1">
                      <Check className="w-3 h-3" />
                      Verified
                    </span>
                  ) : (
                    <span className="text-[10px] font-black uppercase tracking-wider text-amber-700 dark:text-amber-400 bg-amber-100 dark:bg-amber-950 px-2 py-0.5 rounded-full border border-amber-300 dark:border-amber-800">
                      Unverified
                    </span>
                  )}
                </div>
              </div>

              {/* Venmo Handle (Optional - for commissioners) */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <CreditCard className="w-3.5 h-3.5 text-[#008cff]" />
                    <span>Venmo Username (Optional)</span>
                  </span>
                  <span className="text-[10px] text-slate-400 font-normal lowercase">for dues & buy-ins</span>
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-sm">
                    @
                  </span>
                  <input
                    type="text"
                    maxLength={30}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    value={venmoHandle}
                    onChange={(e) => setVenmoHandle(e.target.value.replace(/^@/, "").replace(/[^A-Za-z0-9_-]/g, ""))}
                    placeholder="your-venmo-username"
                    className="w-full pl-8 pr-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-medium text-sm focus:outline-none focus:border-emerald-500 transition-colors"
                  />
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  When you commissioner any Pick&apos;em, Squares, or Bracket pool, members will see a direct button to pay you on Venmo.
                </p>
              </div>

              {/* Email Notifications Preference */}
              <div className="p-3.5 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-slate-200 dark:border-slate-700/80 flex items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                    <Bell className="w-4 h-4" />
                  </div>
                  <div>
                    <label htmlFor="emailNotifToggle" className="text-xs font-bold text-slate-900 dark:text-white block cursor-pointer">
                      Weekly Kickoff Reminder
                    </label>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed mt-0.5">
                      Receive an automated reminder email 2 hours before the first game of the week if your picks haven&apos;t been submitted yet.
                    </p>
                  </div>
                </div>
                <label className="relative inline-flex items-center cursor-pointer shrink-0 mt-1">
                  <input
                    id="emailNotifToggle"
                    type="checkbox"
                    checked={emailNotifications}
                    onChange={(e) => setEmailNotifications(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-slate-300 dark:bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
                </label>
              </div>

              {/* Personal Auto-Pick Preference */}
              <div className="p-3.5 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-slate-200 dark:border-slate-700/80 space-y-2">
                <label htmlFor="userAutoPickSelect" className="text-xs font-bold text-slate-900 dark:text-white block">
                  Missed Pick Auto-Pick Preference (Pick&apos;em)
                </label>
                <select
                  id="userAutoPickSelect"
                  value={autoPickPolicy}
                  onChange={(e) =>
                    setAutoPickPolicy(e.target.value as "default" | "none" | "home" | "away" | "record")
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold text-xs focus:outline-none focus:border-emerald-500"
                >
                  <option value="default">Use League Default</option>
                  <option value="none">Off (Do not auto-pick for me)</option>
                  <option value="home">Home Team</option>
                  <option value="away">Away Team</option>
                  <option value="record">Better Record (Fallback: Home team)</option>
                </select>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Applies in leagues where the commissioner allows player auto-pick preferences. Changes only affect games that haven&apos;t locked yet; past weeks stay as they are. Does not apply to Survivor.
                </p>
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={profileSaving}
                  className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-xl font-bold text-xs shadow-sm transition active:scale-95 flex items-center gap-2"
                >
                  {profileSaving ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving Profile...</span>
                    </>
                  ) : (
                    <span>Save Profile Changes</span>
                  )}
                </button>
              </div>
            </form>
          </section>

          {/* ─────────────────────────────────────────────────────────────
              2. PASSWORD UPDATE
          ───────────────────────────────────────────────────────────── */}
          <section className="space-y-4">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <Lock className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h4 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
                Password Update
              </h4>
            </div>

            {passwordMessage && passwordMessage.type === "error" && (
              <div className="p-3 rounded-xl text-xs font-semibold flex items-center gap-2 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 animate-in fade-in duration-150">
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>{passwordMessage.text}</span>
              </div>
            )}

            <form onSubmit={handleUpdatePassword} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    New Password
                  </label>
                  <div className="relative">
                    <input
                      type={showNewPassword ? "text" : "password"}
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="At least 8 characters"
                      className="w-full px-3.5 pr-10 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-medium text-sm focus:outline-none focus:border-emerald-500 transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword(!showNewPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
                    >
                      {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Confirm New Password
                  </label>
                  <input
                    type={showNewPassword ? "text" : "password"}
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repeat new password"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-medium text-sm focus:outline-none focus:border-emerald-500 transition-colors"
                  />
                </div>
              </div>

              {/* Password Requirements Checklist - Only visible when typing */}
              {(newPassword.length > 0 || confirmPassword.length > 0) && (
                <div className="p-3 bg-slate-100/70 dark:bg-slate-800/50 rounded-xl space-y-1.5 border border-slate-200/70 dark:border-slate-800 animate-in fade-in duration-150">
                  <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">
                    Password Requirements:
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                    <div className={`flex items-center gap-1.5 ${newPassword.length >= 8 ? "text-emerald-600 dark:text-emerald-400 font-semibold" : "text-slate-400 dark:text-slate-500"}`}>
                      <Check className={`w-3.5 h-3.5 stroke-[3] ${newPassword.length >= 8 ? "opacity-100" : "opacity-30"}`} />
                      <span>At least 8 characters</span>
                    </div>
                    <div className={`flex items-center gap-1.5 ${/[a-zA-Z]/.test(newPassword) ? "text-emerald-600 dark:text-emerald-400 font-semibold" : "text-slate-400 dark:text-slate-500"}`}>
                      <Check className={`w-3.5 h-3.5 stroke-[3] ${/[a-zA-Z]/.test(newPassword) ? "opacity-100" : "opacity-30"}`} />
                      <span>At least 1 letter</span>
                    </div>
                    <div className={`flex items-center gap-1.5 ${/[0-9]/.test(newPassword) ? "text-emerald-600 dark:text-emerald-400 font-semibold" : "text-slate-400 dark:text-slate-500"}`}>
                      <Check className={`w-3.5 h-3.5 stroke-[3] ${/[0-9]/.test(newPassword) ? "opacity-100" : "opacity-30"}`} />
                      <span>At least 1 number</span>
                    </div>
                    <div className={`flex items-center gap-1.5 ${confirmPassword && newPassword === confirmPassword ? "text-emerald-600 dark:text-emerald-400 font-semibold" : "text-slate-400 dark:text-slate-500"}`}>
                      <Check className={`w-3.5 h-3.5 stroke-[3] ${confirmPassword && newPassword === confirmPassword ? "opacity-100" : "opacity-30"}`} />
                      <span>Passwords match</span>
                    </div>
                  </div>
                </div>
              )}

              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={
                    passwordSaving ||
                    newPassword.length < 8 ||
                    !/[a-zA-Z]/.test(newPassword) ||
                    !/[0-9]/.test(newPassword) ||
                    newPassword !== confirmPassword
                  }
                  className="px-5 py-2.5 bg-slate-900 dark:bg-slate-100 dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-40 text-white rounded-xl font-bold text-xs shadow-sm transition active:scale-95 flex items-center gap-2 cursor-pointer disabled:cursor-not-allowed"
                >
                  {passwordSaving ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Updating Password...</span>
                    </>
                  ) : (
                    <span>Update Password</span>
                  )}
                </button>
              </div>
            </form>
          </section>

          {/* ─────────────────────────────────────────────────────────────
              3. DANGER ZONE (Delete User)
          ───────────────────────────────────────────────────────────── */}
          <section className="pt-2">
            <div className="p-4 sm:p-5 rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20 space-y-3">
              <div className="flex items-center gap-2 text-rose-700 dark:text-rose-400">
                <ShieldAlert className="w-5 h-5 shrink-0" />
                <h4 className="text-sm font-black uppercase tracking-wider">
                  Delete Account
                </h4>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Permanently delete your account, picks, and league memberships. If you are the commissioner of any active leagues, commissioner ownership will automatically be transferred to the next earliest member.
              </p>

              {deleteError && (
                <div className="p-3 bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-300 rounded-xl text-xs font-semibold flex items-center gap-2 border border-rose-300 dark:border-rose-900">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{deleteError}</span>
                </div>
              )}

              {!showDeleteConfirm ? (
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(true)}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl font-bold text-xs shadow-sm transition flex items-center gap-1.5 active:scale-95"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete My Account</span>
                </button>
              ) : (
                <div className="pt-2 space-y-3 p-3.5 bg-white dark:bg-slate-900 rounded-xl border border-rose-300 dark:border-rose-900">
                  {hasPasswordProvider ? (
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                        Current Password (to verify your identity):
                      </label>
                      <div className="relative">
                        <input
                          type={showDeletePassword ? "text" : "password"}
                          value={deletePassword}
                          onChange={(e) => setDeletePassword(e.target.value)}
                          placeholder="Enter your current password"
                          className="w-full px-3 py-2 pr-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-rose-500"
                        />
                        <button
                          type="button"
                          onClick={() => setShowDeletePassword(!showDeletePassword)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                        >
                          {showDeletePassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      You&apos;ll be asked to re-confirm with your sign-in provider before your account is deleted.
                    </p>
                  )}

                  <div>
                    <p className="text-xs font-bold text-rose-600 dark:text-rose-400 mb-1">
                      Are you absolutely sure? Type <span className="font-mono bg-rose-100 dark:bg-rose-950 px-1 py-0.5 rounded text-rose-900 dark:text-rose-200">DELETE</span> to confirm:
                    </p>
                    <input
                      type="text"
                      value={deleteConfirmationText}
                      onChange={(e) => setDeleteConfirmationText(e.target.value)}
                      placeholder="Type DELETE"
                      className="w-full px-3 py-2 rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50/50 dark:bg-rose-950/30 text-rose-900 dark:text-rose-100 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-rose-500"
                    />
                  </div>

                  <div className="flex items-center gap-2 justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setShowDeleteConfirm(false);
                        setDeleteConfirmationText("");
                        setDeletePassword("");
                        setDeleteError("");
                      }}
                      className="px-3.5 py-1.5 text-xs font-bold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={deleteLoading || deleteConfirmationText.trim() !== "DELETE" || (hasPasswordProvider && !deletePassword)}
                      onClick={handleDeleteUser}
                      className="px-4 py-1.5 bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white rounded-lg font-bold text-xs shadow-sm transition flex items-center gap-1.5"
                    >
                      {deleteLoading ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Deleting Account...</span>
                        </>
                      ) : (
                        <span>Permanently Delete</span>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60 flex items-center justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold text-xs rounded-xl transition cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>

      {/* Toast Notification (Bottom Right Corner) */}
      {toast && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="fixed bottom-5 right-5 sm:bottom-6 sm:right-6 z-[100] flex items-center gap-3 px-4 py-3 bg-white dark:bg-slate-800 text-slate-900 dark:text-white rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700/80 animate-in slide-in-from-bottom-5 fade-in duration-200 pointer-events-auto"
        >
          <div
            className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 border ${
              toast.type === "success"
                ? "bg-emerald-50 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/60"
                : "bg-rose-50 dark:bg-rose-950/70 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-800/60"
            }`}
          >
            {toast.type === "success" ? <Check className="w-4 h-4 stroke-[3]" /> : <AlertTriangle className="w-4 h-4" />}
          </div>
          <span className="text-xs sm:text-sm font-bold pr-2">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/60 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
