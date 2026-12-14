import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, FileText } from "lucide-react";
import { FootballIcon } from "@/components/FootballIcon";

export const metadata: Metadata = {
  title: "Terms of Service | PocketPicks™",
  description: "Terms of Service governing access to and use of PocketPicks.",
};

export default function TermsOfServicePage() {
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
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-black uppercase tracking-wider bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/25">
              <FileText className="w-3.5 h-3.5" />
              <span>Terms of Service</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-slate-900 dark:text-white">
              Terms of Service
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              Last Updated: December 14, 2026
            </p>
          </div>

          <div className="space-y-6 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
            <p>
              Welcome to PocketPicks&trade; (&ldquo;PocketPicks,&rdquo; &ldquo;we,&rdquo; &ldquo;our,&rdquo; or
              &ldquo;us&rdquo;). By accessing or using <strong className="text-slate-900 dark:text-white">pocketpicks.app</strong>,
              creating an account, or participating in any pool hosted on the platform, you agree to be bound by these
              Terms of Service (&ldquo;Terms&rdquo;). If you do not agree to these Terms, please do not use PocketPicks.
            </p>

            <section className="space-y-2.5">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                1. Scorekeeping Software Only — No Gambling, Wagering, or Escrow
              </h2>
              <p>
                PocketPicks is strictly a <strong className="text-slate-900 dark:text-white">recreational scorekeeping and pool-organization software tool</strong>{" "}
                for private groups of friends, family, and coworkers.
              </p>
              <ul className="list-disc pl-5 space-y-2">
                <li>
                  PocketPicks does <strong className="text-slate-900 dark:text-white">not</strong> operate a sportsbook
                  or gambling service, accept wagers, collect entry fees, hold or escrow funds, charge a rake or
                  percentage of any pool, or issue prize payouts.
                </li>
                <li>
                  Optional commissioner tools—such as buy-in tracking checkboxes, prize ledger calculations, and
                  convenience links to third-party peer-to-peer apps like Venmo—are purely informational bookkeeping
                  aids. Any private arrangements among pool members exist solely between those individuals, and
                  PocketPicks is not a party to, and bears no responsibility or liability for, any private financial
                  arrangement or dispute between users.
                </li>
                <li>
                  You are solely responsible for ensuring that your use of PocketPicks and participation in any private
                  pool complies with all applicable laws in your jurisdiction.
                </li>
              </ul>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                2. Eligibility &amp; User Accounts
              </h2>
              <p>
                You must be at least 18 years old (or the age of legal majority in your jurisdiction) to create an
                account. You are responsible for maintaining the confidentiality of your login credentials and for all
                activity under your account. You agree to provide accurate registration information and to refrain from
                impersonating others, automating requests/scraping, attempting to bypass pick lock deadlines, or
                interfering with other users&apos; enjoyment of the site.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                3. Commissioner Authority
              </h2>
              <p>
                Each private league, bracket, or squares board is managed by its designated commissioner. Commissioners
                have administrative authority over their pools, including configuring rules and lock policies, managing
                roster membership, and entering logged pick overrides on behalf of members. Any disputes regarding pool
                rules or commissioner actions must be resolved directly with your pool&apos;s commissioner.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                4. Live Sports Data, Pick Deadlines &amp; &ldquo;As-Is&rdquo; Disclaimer
              </h2>
              <p>
                Game schedules, kickoff times, broadcast networks, odds, and live scores are obtained from third-party
                data feeds and are provided <strong className="text-slate-900 dark:text-white">&ldquo;AS IS&rdquo; and &ldquo;AS AVAILABLE&rdquo;</strong>{" "}
                without warranties of any kind, express or implied. PocketPicks does not guarantee uninterrupted uptime,
                real-time score accuracy, or delivery of reminder emails, and is not responsible for missed picks due to
                network latency, schedule changes, third-party API delays, or service interruptions.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                5. Non-Affiliation &amp; Intellectual Property
              </h2>
              <p>
                PocketPicks&trade; is an independent platform and is <strong className="text-slate-900 dark:text-white">not affiliated with, endorsed by, or sponsored by</strong>{" "}
                the National Football League (NFL), any NFL member club, ESPN, or Venmo/PayPal. All NFL team names,
                abbreviations, and logos are trademarks of their respective owners and are displayed solely for
                informational identification of real-world sporting matchups. The PocketPicks site design, code, and
                original branding remain the property of PocketPicks.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                6. Limitation of Liability &amp; Termination
              </h2>
              <p>
                To the maximum extent permitted by law, PocketPicks and its operators shall not be liable for any
                indirect, incidental, special, consequential, or punitive damages, or any loss of data, picks, or
                private pool funds arising out of or related to your use of (or inability to use) the platform. We
                reserve the right to suspend or terminate accounts or pools that violate these Terms or abuse the
                platform, and you may delete your account at any time in <strong>Account Settings</strong>.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                7. Changes &amp; Contact
              </h2>
              <p>
                We may modify these Terms at any time by posting the updated Terms on this page with a revised
                &ldquo;Last Updated&rdquo; date. Continued use of PocketPicks after changes are posted constitutes
                acceptance of the updated Terms. Questions may be directed to{" "}
                <a
                  href="https://x.com/pocketpicksapp"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-emerald-600 dark:text-emerald-400 font-bold hover:underline"
                >
                  @pocketpicksapp on X
                </a>{" "}
                or{" "}
                <a
                  href="https://www.instagram.com/pocketpicksapp/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-emerald-600 dark:text-emerald-400 font-bold hover:underline"
                >
                  Instagram
                </a>
                .
              </p>
            </section>
          </div>

          <div className="pt-6 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
            <span>Learn how we handle and protect your account information:</span>
            <Link
              href="/privacy"
              className="font-bold text-emerald-600 dark:text-emerald-400 hover:underline"
            >
              Read Privacy Policy &rarr;
            </Link>
          </div>
        </article>
      </main>
    </div>
  );
}
