"use client";

import React, { useState } from "react";
import {
  GoogleAuthProvider,
  OAuthProvider,
  signInWithPopup,
  User as FirebaseUser,
} from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { Loader2 } from "lucide-react";
import { auth, db } from "@/lib/firebase";

export type OAuthProviderType = "google" | "apple";

export interface OAuthSignInResult {
  user: FirebaseUser;
  needsProfileSetup: boolean;
}

export async function signInWithOAuthProvider(
  providerType: OAuthProviderType
): Promise<OAuthSignInResult> {
  const provider =
    providerType === "google"
      ? new GoogleAuthProvider()
      : new OAuthProvider("apple.com");

  if (providerType === "apple") {
    provider.addScope("email");
    provider.addScope("name");
  }

  const cred = await signInWithPopup(auth, provider);
  const userSnap = await getDoc(doc(db, "users", cred.user.uid));
  const hasUsername =
    userSnap.exists() &&
    typeof userSnap.data()?.username === "string" &&
    userSnap.data()!.username.trim().length > 0;

  return {
    user: cred.user,
    needsProfileSetup: !hasUsername,
  };
}

interface OAuthButtonsProps {
  onSuccess: (result: OAuthSignInResult) => void | Promise<void>;
  onError: (message: string) => void;
  disabled?: boolean;
  dividerLabel?: string;
}

export function OAuthButtons({
  onSuccess,
  onError,
  disabled = false,
  dividerLabel = "or continue with email",
}: OAuthButtonsProps) {
  const [activeProvider, setActiveProvider] = useState<OAuthProviderType | null>(null);

  const handleClick = async (providerType: OAuthProviderType) => {
    if (disabled || activeProvider) return;
    setActiveProvider(providerType);
    try {
      const result = await signInWithOAuthProvider(providerType);
      await onSuccess(result);
    } catch (err: any) {
      const code = err?.code || "";
      if (
        code === "auth/popup-closed-by-user" ||
        code === "auth/cancelled-popup-request"
      ) {
        // User dismissed popup; no error banner needed
      } else if (code === "auth/account-exists-with-different-credential") {
        onError(
          "An account already exists with this email using a different sign-in method. Please log in with that method."
        );
      } else if (code === "auth/user-disabled") {
        onError("This account has been banned and cannot log in.");
      } else if (code === "auth/operation-not-allowed") {
        onError(
          `${providerType === "google" ? "Google" : "Apple"} sign-in is not enabled yet in Firebase Authentication.`
        );
      } else {
        onError(
          (err?.message || "Sign-in failed. Please try again.").replace("Firebase: ", "")
        );
      }
    } finally {
      setActiveProvider(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          disabled={disabled || activeProvider !== null}
          onClick={() => handleClick("google")}
          className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/70 text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-bold transition shadow-xs disabled:opacity-50 cursor-pointer"
        >
          {activeProvider === "google" ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
          )}
          <span>Google</span>
        </button>

        <button
          type="button"
          disabled={disabled || activeProvider !== null}
          onClick={() => handleClick("apple")}
          className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border border-slate-900 dark:border-slate-700 bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 text-xs sm:text-sm font-bold transition shadow-xs disabled:opacity-50 cursor-pointer"
        >
          {activeProvider === "apple" ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <svg className="w-4 h-4 shrink-0 fill-current" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M17.05 20.28c-.98.95-2.05.88-3.08.4-1.09-.5-2.08-.48-3.24 0-1.44.62-2.2.44-3.06-.4C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09l.01-.01ZM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25Z" />
            </svg>
          )}
          <span>Apple</span>
        </button>
      </div>

      <div className="relative flex items-center py-1">
        <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
        <span className="shrink-0 mx-3 text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          {dividerLabel}
        </span>
        <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
      </div>
    </div>
  );
}
