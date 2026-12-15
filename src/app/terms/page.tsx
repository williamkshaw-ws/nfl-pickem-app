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
              &ldquo;us&rdquo;), operated from the State of Vermont by PocketPicks and its operators. By accessing or
              using <strong className="text-slate-900 dark:text-white">pocketpicks.app</strong>, creating an account, or
              participating in any pool hosted on the platform, you agree to be bound by these Terms of Service
              (&ldquo;Terms&rdquo;) and our{" "}
              <Link
                href="/privacy"
                className="text-emerald-600 dark:text-emerald-400 font-bold hover:underline"
              >
                Privacy Policy
              </Link>
              , which is incorporated into these Terms by reference. If you do not agree to these Terms, please do not
              use PocketPicks.
            </p>

            <section className="space-y-2.5">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                1. Scorekeeping Software Only — No Gambling, Wagering, or Commercial Pools
              </h2>
              <p>
                PocketPicks is strictly a{" "}
                <strong className="text-slate-900 dark:text-white">
                  recreational scorekeeping and pool-organization software tool
                </strong>{" "}
                for private groups of friends, family, and coworkers.
              </p>
              <ul className="list-disc pl-5 space-y-2">
                <li>
                  PocketPicks does <strong className="text-slate-900 dark:text-white">not</strong> operate a sportsbook
                  or gambling service, accept wagers, collect entry fees, hold or escrow funds, charge a rake or
                  percentage of any pool, or issue prize payouts.
                </li>
                <li>
                  <strong className="text-slate-900 dark:text-white">Prohibition on Commercial or Public Gambling:</strong>{" "}
                  You agree that you will not use PocketPicks to run a commercial, bookmaking, or public gambling
                  operation; charge any administrative fee, commission, rake, or percentage on any pool; or advertise to
                  or collect entry fees from the general public.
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
                  pool complies with all applicable federal, state, and local laws where you live.
                </li>
              </ul>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                2. Eligibility, User Accounts &amp; Acceptable Use
              </h2>
              <p>
                You must be at least 18 years old (or the age of legal majority where you live, if higher) to create an
                account or use PocketPicks. You are responsible for maintaining the confidentiality of your login
                credentials and for all activity under your account. You agree to provide accurate registration
                information and not to:
              </p>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>Use offensive, hateful, defamatory, or trademark-infringing display names, usernames, or pool names;</li>
                <li>Harass, threaten, impersonate, or abuse other users;</li>
                <li>Attempt unauthorized access to accounts, pools, APIs, or infrastructure, or scrape or automate requests;</li>
                <li>Attempt to tamper with or bypass pick lock deadlines or scoring rules; or</li>
                <li>Use PocketPicks for any unlawful, fraudulent, or unauthorized purpose.</li>
              </ul>
              <p>
                By submitting a display name, username, pool name, picks, or other content to PocketPicks, you grant
                PocketPicks a non-exclusive, royalty-free license to host, store, and display that content solely as
                needed to operate the platform and your pools.
              </p>
              <p>
                We reserve the right (but have no obligation) to remove or rename offending content or pools and to
                suspend or terminate accounts that violate these Terms or harm other users or the platform. You may also
                delete your account at any time in <strong>Account Settings</strong>. Upon deletion, suspension, or
                termination of an account or pool, you will lose access to that account and its associated pool history,
                subject to the deletion and retention practices described in our Privacy Policy.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                3. Commissioner Authority &amp; Data Responsibilities
              </h2>
              <p>
                Each private league, bracket, or squares board is managed by its designated commissioner. Commissioners
                have administrative authority over their pools, including configuring rules and lock policies, managing
                roster membership, and entering logged pick overrides on behalf of members. Commissioners must use
                member names, roster information, and dues/payout records visible in their pools solely to administer
                that private pool and for no other commercial or unauthorized purpose. Any disputes regarding pool rules
                or commissioner actions must be resolved directly with your pool&apos;s commissioner.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                4. Live Sports Data &amp; Pick Deadlines
              </h2>
              <p>
                Game schedules, kickoff times, broadcast networks, and live scores are obtained from third-party
                sports-media feeds for informational convenience only. PocketPicks does not store or display betting
                odds or point spreads. PocketPicks does not guarantee uninterrupted uptime, real-time score accuracy, or
                delivery of reminder emails, and is not responsible for missed picks due to network latency, schedule
                changes, third-party API delays, or service interruptions.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                5. Non-Affiliation &amp; Intellectual Property
              </h2>
              <p>
                PocketPicks&trade; is an independent platform and is{" "}
                <strong className="text-slate-900 dark:text-white">
                  not affiliated with, endorsed by, or sponsored by
                </strong>{" "}
                the National Football League (NFL), any NFL member club, ESPN, or Venmo/PayPal. All NFL team names,
                abbreviations, and logos are trademarks of their respective owners and are displayed solely for
                informational identification of real-world sporting matchups. The PocketPicks site design, code, and
                original branding remain the property of PocketPicks and its operators. Any intellectual property or
                trademark questions or notices may be sent to{" "}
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
                6. Warranty Disclaimer, Limitation of Liability &amp; Indemnification
              </h2>
              <ul className="list-disc pl-5 space-y-2">
                <li>
                  <strong className="text-slate-900 dark:text-white">Service-Wide &ldquo;AS IS&rdquo; Disclaimer:</strong>{" "}
                  THE POCKETPICKS PLATFORM, SOFTWARE, DATA FEEDS, AND ALL RELATED SERVICES ARE PROVIDED{" "}
                  <strong className="text-slate-900 dark:text-white">&ldquo;AS IS&rdquo; AND &ldquo;AS AVAILABLE&rdquo;</strong>{" "}
                  WITHOUT WARRANTIES OF ANY KIND, EXPRESS, IMPLIED, OR STATUTORY, INCLUDING ANY IMPLIED WARRANTIES OF
                  MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, ACCURACY, QUIET ENJOYMENT, OR NON-INFRINGEMENT.
                </li>
                <li>
                  <strong className="text-slate-900 dark:text-white">Limitation of Liability:</strong> To the maximum
                  extent permitted by law, PocketPicks and its operators shall not be liable for any indirect,
                  incidental, special, consequential, exemplary, or punitive damages, or any loss of data, picks,
                  goodwill, or private pool funds arising out of or related to your use of (or inability to use)
                  PocketPicks. In no event shall the total aggregate liability of PocketPicks and its operators for all
                  claims arising out of or relating to PocketPicks or these Terms exceed the greater of{" "}
                  <strong className="text-slate-900 dark:text-white">$100.00 USD</strong> or the total amount you paid
                  directly to PocketPicks in the twelve (12) months preceding the claim.
                </li>
                <li>
                  <strong className="text-slate-900 dark:text-white">Indemnification:</strong> You agree to defend,
                  indemnify, and hold harmless PocketPicks and its operators from and against any third-party claims,
                  liabilities, damages, losses, and reasonable expenses (including attorneys&apos; fees) arising out of
                  or related to your misuse of PocketPicks, your violation of these Terms or applicable law, or any
                  private pool, dues, or payout arrangement or dispute involving you and other users.
                </li>
              </ul>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                7. Governing Law &amp; Venue
              </h2>
              <p>
                These Terms and any dispute arising out of or relating to PocketPicks shall be governed by and construed
                in accordance with the laws of the <strong className="text-slate-900 dark:text-white">State of Vermont</strong>,
                without regard to its conflict-of-law rules (except to the extent mandatory consumer-protection laws of
                your jurisdiction apply). Any legal action or proceeding arising under these Terms shall be brought
                exclusively in the state or federal courts located in the State of Vermont, and you consent to personal
                jurisdiction and venue in those courts.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                8. Changes, General Terms &amp; Contact
              </h2>
              <p>
                We may update these Terms from time to time. We will revise the &ldquo;Last Updated&rdquo; date above
                when changes are posted, and for material changes we will notify you by email or through an in-app
                notice. Your continued use of PocketPicks after changes take effect constitutes acceptance of the
                updated Terms.
              </p>
              <p>
                These Terms (together with the Privacy Policy) constitute the entire agreement between you and
                PocketPicks regarding the platform. If any provision of these Terms is held unenforceable, that
                provision will be modified or severed to the minimum extent necessary and the remaining provisions will
                remain in full force and effect. Our failure to enforce any right or provision of these Terms does not
                constitute a waiver of that right or provision. Questions may be directed to{" "}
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
