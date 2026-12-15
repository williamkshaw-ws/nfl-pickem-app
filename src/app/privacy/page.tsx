import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Shield } from "lucide-react";
import { FootballIcon } from "@/components/FootballIcon";

export const metadata: Metadata = {
  title: "Privacy Policy | PocketPicks™",
  description: "Learn how PocketPicks collects, uses, and protects your account and pool data.",
};

export default function PrivacyPolicyPage() {
  return (
    <div className="flex-1 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-2 font-black text-sm sm:text-base text-slate-900 dark:text-white hover:opacity-85 transition"
          >
            <span className="w-8 h-8 rounded-xl bg-emerald-600 flex items-center justify-center text-white shadow-xs shrink-0">
              <FootballIcon className="w-4 h-4" />
            </span>
            <span>PocketPicks&trade;</span>
          </Link>

          <Link
            href="/"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to App</span>
          </Link>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <article className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-10 shadow-xs space-y-8">
          <div className="border-b border-slate-200 dark:border-slate-800 pb-6 space-y-3">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-black uppercase tracking-wider bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25">
              <Shield className="w-3.5 h-3.5" />
              <span>Privacy Policy</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-slate-900 dark:text-white">
              Privacy Policy
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              Last Updated: December 14, 2026
            </p>
          </div>

          <div className="space-y-6 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
            <p>
              PocketPicks&trade; (&ldquo;PocketPicks,&rdquo; &ldquo;we,&rdquo; &ldquo;our,&rdquo; or &ldquo;us&rdquo;) operates{" "}
              <strong className="text-slate-900 dark:text-white">pocketpicks.app</strong>. This Privacy Policy explains
              what information we collect when you create an account or participate in pools on PocketPicks, how we use
              that information, and the choices you have over your data.
            </p>

            <section className="space-y-2.5">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                1. Information We Collect
              </h2>
              <ul className="list-disc pl-5 space-y-2">
                <li>
                  <strong className="text-slate-900 dark:text-white">Account Information:</strong> When you register, we
                  collect your display name, username, email address, and password credentials (securely hashed and
                  managed by Google Firebase Authentication). You may also optionally save an avatar color and a Venmo
                  username in your profile settings.
                </li>
                <li>
                  <strong className="text-slate-900 dark:text-white">Pool &amp; Gameplay Data:</strong> We store the
                  leagues, brackets, and squares boards you create or join, your weekly picks, tiebreaker score
                  predictions, commissioner override audit logs, and commissioner-recorded dues/payout status flags.
                </li>
                <li>
                  <strong className="text-slate-900 dark:text-white">Technical, Browser Storage &amp; Analytics Data:</strong>{" "}
                  We use your browser&apos;s storage (such as local storage and IndexedDB, similar to cookies) to keep
                  you signed in, remember your theme preference, and cache league data so pages load faster. We do not
                  use advertising or tracking cookies. To protect against automated abuse, we use IP addresses to
                  enforce rate limits. We do not store IP addresses in our database (they are held only temporarily in
                  server memory for up to an hour to enforce rate limits), though our service providers (such as Vercel
                  and Google) may log them in the course of operating and securing their services. We also use Vercel
                  Web Analytics to collect aggregated page view metrics—such as page URL, referrer, browser/OS/device
                  type, and approximate country or region—without using cookies or tracking you across other websites.
                  See{" "}
                  <a
                    href="https://vercel.com/docs/analytics/privacy-policy"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-emerald-600 dark:text-emerald-400 font-bold hover:underline"
                  >
                    Vercel&apos;s documentation
                  </a>{" "}
                  for details.
                </li>
              </ul>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                2. How We Use Your Information
              </h2>
              <ul className="list-disc pl-5 space-y-2">
                <li>To create, authenticate, and secure your PocketPicks account.</li>
                <li>
                  To score weekly Pick&apos;em, Survivor, Playoff Bracket, and Super Bowl Squares pools and display
                  standings to your pool&apos;s participants.
                </li>
                <li>
                  To send transactional emails, including email verification links, password reset emails, optional
                  weekly kickoff pick reminders, and commissioner-initiated dues reminder emails.
                </li>
                <li>To maintain platform security, prevent spam or abuse, and improve site performance.</li>
              </ul>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                3. How Information Is Shared
              </h2>
              <p>
                <strong className="text-slate-900 dark:text-white">
                  We do not sell your personal information or share it for cross-context behavioral advertising.
                </strong>{" "}
                Information is shared only in the following limited contexts:
              </p>
              <ul className="list-disc pl-5 space-y-2">
                <li>
                  <strong className="text-slate-900 dark:text-white">Within Pools &amp; Shared League Links:</strong>{" "}
                  Your display name, username, avatar badge, standings, and locked picks (revealed only according to
                  each pool&apos;s kickoff/lock rules) are visible to other members of your pool and anyone with a
                  direct league or pool link, so share links only with people you want to see your pool. Your email
                  address is not publicly displayed on leaderboards. If a commissioner configures an optional Venmo
                  handle for a league, that handle is shown only to signed-in members of that league.
                </li>
                <li>
                  <strong className="text-slate-900 dark:text-white">Commissioners:</strong> Pool commissioners can see
                  the members of their pools (display name and username) and can record dues and payout status for those
                  members. Dues and payout status is visible only to the pool commissioner and, for a member&apos;s own
                  dues status, to that individual member—other pool members and direct-link viewers cannot see whether
                  you have paid. Member email addresses are not shown to commissioners; when a commissioner triggers a
                  dues reminder email, PocketPicks sends it on their behalf without exposing member addresses (though
                  the commissioner&apos;s own email address is included as the Reply-To address so members can reply
                  directly).
                </li>
                <li>
                  <strong className="text-slate-900 dark:text-white">Service Providers:</strong> We rely on trusted
                  infrastructure providers strictly to operate the platform: Google Firebase (authentication and
                  Cloud Firestore database), Resend (transactional email delivery), and Vercel (cloud hosting and
                  aggregated web analytics).
                </li>
                <li>
                  <strong className="text-slate-900 dark:text-white">Legal Requirements:</strong> We may disclose
                  information if required to do so by law or valid legal process, or to protect the security and
                  integrity of our users and platform.
                </li>
              </ul>
              <p className="pt-1">
                <strong className="text-slate-900 dark:text-white">Payments &amp; Third-Party Sites:</strong>{" "}
                PocketPicks does not process, hold, or transfer money. If you or a commissioner use Venmo or another
                payment service to exchange money, that happens entirely outside PocketPicks and is governed by that
                provider&apos;s terms and privacy policy. Our service providers and any third-party sites you visit
                through PocketPicks (including Venmo) have their own privacy policies, and we&apos;re not responsible
                for their practices.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                4. Email Preferences, Account Deletion &amp; Retention
              </h2>
              <ul className="list-disc pl-5 space-y-2">
                <li>
                  <strong className="text-slate-900 dark:text-white">Kickoff Reminders:</strong> You can turn weekly
                  kickoff reminder emails on or off at any time from your <strong>Account Settings</strong> menu.
                </li>
                <li>
                  <strong className="text-slate-900 dark:text-white">Updating or Deleting Your Account:</strong> You can
                  update your display name, username, Venmo handle, or password, or permanently delete your account,
                  directly in <strong>Account Settings</strong>. Deleting your account removes your login credentials,
                  profile, pool memberships, and Pick&apos;em/Survivor picks, and transfers (or, if empty, deletes) any
                  pools you commission. Incidental references already recorded inside shared pools—such as a display
                  name on a Squares grid, bracket entry, past-champions list, or commissioner override audit log—may
                  remain in those pools unless removed by the commissioner. To request removal or anonymization of your
                  name from a shared pool, email{" "}
                  <a
                    href="mailto:support@pocketpicks.app"
                    className="text-emerald-600 dark:text-emerald-400 font-bold hover:underline"
                  >
                    support@pocketpicks.app
                  </a>
                  . Deleted data is removed from our active database immediately, though residual copies in our
                  infrastructure providers&apos; operational logs or encrypted disaster-recovery backups may remain
                  until purged on their standard retention schedules (typically within 30 days for operational logs and
                  up to 180 days for Google Cloud encrypted backup cycles). We may retain limited information where
                  required by law or to prevent abuse.
                </li>
              </ul>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                5. Your Rights &amp; Data Location
              </h2>
              <ul className="list-disc pl-5 space-y-2">
                <li>
                  <strong className="text-slate-900 dark:text-white">Your Rights:</strong> Depending on where you live,
                  you may have the right to access, correct, delete, or receive a copy of your personal information, and
                  to object to or restrict certain processing. You can update or delete most of your information in{" "}
                  <strong>Account Settings</strong>. For any other request, email{" "}
                  <a
                    href="mailto:support@pocketpicks.app"
                    className="text-emerald-600 dark:text-emerald-400 font-bold hover:underline"
                  >
                    support@pocketpicks.app
                  </a>{" "}
                  and we&apos;ll respond within 30 days. We won&apos;t discriminate against you for exercising these
                  rights.
                </li>
                <li>
                  <strong className="text-slate-900 dark:text-white">Where Your Data Is Processed:</strong> PocketPicks
                  is operated from the State of Vermont in the United States, and our service providers (Google Firebase,
                  Resend, and Vercel) process data in the United States and other countries. Where GDPR, UK, or similar
                  cross-border
                  data-protection laws apply, we process personal information as necessary to perform our contract with
                  you (operating your account and pools), for our legitimate interests (securing the platform and
                  preventing abuse), and based on your consent where applicable (such as optional reminder emails, which
                  you can turn off at any time), and our service providers rely on recognized transfer safeguards such
                  as the EU-U.S. Data Privacy Framework and Standard Contractual Clauses.
                </li>
              </ul>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                6. Data Security &amp; Age Requirement
              </h2>
              <p>
                We use HTTPS encryption in transit, Firebase Authentication password hashing, and server-side
                authorization checks to safeguard your account. No internet transmission is 100% immune from risk, so
                please use a strong, unique password. PocketPicks is intended only for users aged 18 and older (or the
                age of legal majority where you live, if higher). We do not knowingly collect personal information from
                anyone under that age, and if we learn that we have, we will delete it. If you believe a minor has
                created an account, contact us at{" "}
                <a
                  href="mailto:support@pocketpicks.app"
                  className="text-emerald-600 dark:text-emerald-400 font-bold hover:underline"
                >
                  support@pocketpicks.app
                </a>
                .
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                7. Changes &amp; Contact
              </h2>
              <p>
                We may update this Privacy Policy from time to time. We will revise the &ldquo;Last Updated&rdquo; date
                when changes are posted, and for material changes we will notify you by email or through an in-app
                notice. Your continued use of PocketPicks after changes take effect means you accept the updated policy.
                If you have questions about this Privacy Policy or your data, you can contact us at{" "}
                <a
                  href="mailto:support@pocketpicks.app"
                  className="text-emerald-600 dark:text-emerald-400 font-bold hover:underline"
                >
                  support@pocketpicks.app
                </a>
                .
              </p>
            </section>
          </div>

          <div className="pt-6 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
            <span>See also our rules for using the platform:</span>
            <Link
              href="/terms"
              className="font-bold text-emerald-600 dark:text-emerald-400 hover:underline"
            >
              Read Terms of Service &rarr;
            </Link>
          </div>
        </article>
      </main>
    </div>
  );
}
