import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Lightbulb, Users, Crown } from "lucide-react";
import { FootballIcon } from "@/components/FootballIcon";
import { TIP_GAMES, isTipGame, type Tip } from "@/lib/tips";

export const metadata: Metadata = {
  title: "How it works | PocketPicks™",
  description: "Tips for players and commissioners in PocketPicks pick'em, survivor, playoff bracket and Super Bowl squares pools.",
};

const ACCENT: Record<string, { tab: string; badge: string; dot: string }> = {
  pickem: {
    tab: "bg-emerald-600 text-white border-emerald-600",
    badge: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25",
    dot: "bg-emerald-500",
  },
  survivor: {
    tab: "bg-rose-600 text-white border-rose-600",
    badge: "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/25",
    dot: "bg-rose-500",
  },
  bracket: {
    tab: "bg-purple-600 text-white border-purple-600",
    badge: "bg-purple-500/10 text-purple-700 dark:text-purple-400 border-purple-500/25",
    dot: "bg-purple-500",
  },
  squares: {
    tab: "bg-amber-500 text-white border-amber-500",
    badge: "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25",
    dot: "bg-amber-500",
  },
};

function TipList({ tips, dot }: { tips: Tip[]; dot: string }) {
  return (
    <ul className="space-y-3">
      {tips.map((tip) => (
        <li key={tip.title} className="flex gap-3 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
          <span className={`mt-2 w-1.5 h-1.5 rounded-full shrink-0 ${dot}`} aria-hidden="true" />
          <span>
            <strong className="text-slate-900 dark:text-white">{tip.title}</strong> {tip.body}
          </span>
        </li>
      ))}
    </ul>
  );
}

export default async function HowItWorksPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const requested = typeof params.game === "string" ? params.game : undefined;
  const activeId = isTipGame(requested) ? requested : "pickem";
  const game = TIP_GAMES.find((g) => g.id === activeId) ?? TIP_GAMES[0];
  const accent = ACCENT[game.id];

  return (
    <div className="flex-1 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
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

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-6">
        <div className="space-y-3">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-black uppercase tracking-wider bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25">
            <Lightbulb className="w-3.5 h-3.5" />
            <span>Tips</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-slate-900 dark:text-white">How it works</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Quick tips for players and commissioners. Pick a game to see its tips.
          </p>
        </div>

        <nav aria-label="Games" className="flex flex-wrap gap-2">
          {TIP_GAMES.map((g) => {
            const active = g.id === game.id;
            return (
              <Link
                key={g.id}
                href={`/how-it-works?game=${g.id}`}
                scroll={false}
                aria-current={active ? "page" : undefined}
                className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold border transition whitespace-nowrap ${
                  active
                    ? ACCENT[g.id].tab
                    : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
                }`}
              >
                {g.label}
              </Link>
            );
          })}
        </nav>

        <article className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 shadow-xs space-y-8">
          <div className="space-y-2">
            <h2 className="text-xl font-black text-slate-900 dark:text-white">{game.label}</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">{game.intro}</p>
          </div>

          <section className="space-y-4" aria-labelledby="tips-players">
            <h3
              id="tips-players"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-black uppercase tracking-wider border ${accent.badge}`}
            >
              <Users className="w-3.5 h-3.5" />
              For players
            </h3>
            <TipList tips={game.players} dot={accent.dot} />
          </section>

          <section className="space-y-4 border-t border-slate-200 dark:border-slate-800 pt-6" aria-labelledby="tips-commissioners">
            <h3
              id="tips-commissioners"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-black uppercase tracking-wider border ${accent.badge}`}
            >
              <Crown className="w-3.5 h-3.5" />
              For commissioners
            </h3>
            <TipList tips={game.commissioners} dot={accent.dot} />
          </section>
        </article>
      </main>
    </div>
  );
}
