/**
 * Tips shown on the "How it works" page (/how-it-works) and summarised in the welcome email.
 * Each tip is a short bold lead plus one or two plain sentences.
 */

export type TipGame = "pickem" | "survivor" | "bracket" | "squares";

export interface Tip {
  title: string;
  body: string;
}

export interface GameTips {
  id: TipGame;
  label: string;
  intro: string;
  players: Tip[];
  commissioners: Tip[];
}

export const TIP_GAMES: GameTips[] = [
  {
    id: "pickem",
    label: "Pick'em",
    intro: "Pick the winner of every game each week. Most correct picks wins the week.",
    players: [
      {
        title: "Tap Save after you pick.",
        body: "Weekly picks don't save on every tap. The site warns you if you try to leave with unsaved picks.",
      },
      {
        title: "Picks lock at kickoff.",
        body: "By default each game locks when it starts, so you can still pick Sunday's games after Thursday's game begins. Some leagues lock every game at the first game of the day or of the week, so check your league's rules.",
      },
      {
        title: "Enter the tiebreaker score.",
        body: "It's your guess at the final score of the week's last game (usually Monday night). Ties on correct picks go to the closest combined total, then the closest home score, then the closest away score. The team you picked must have the higher score. Without a tiebreaker you can't win a tie.",
      },
      {
        title: "Picks stay hidden until each game locks.",
        body: "After a game kicks off, everyone's pick for it shows on League Picks.",
      },
      {
        title: "Watch for the reminder email.",
        body: "If you haven't picked, we email you 2 hours before the week's first game. You can turn it off in Account Settings.",
      },
      {
        title: "Missed picks score 0",
        body: "unless your league auto-picks for you (home team, away team or better record). If your commissioner allows it, you can choose your own auto-pick in Account Settings. When the last game is auto-picked, you also get a 24-21 tiebreaker (24 for the auto-picked winner) so you can still win the week.",
      },
      {
        title: "See who can still win.",
        body: "On League Picks, View Scenarios shows who can still win the week. Season Standings track the whole year.",
      },
    ],
    commissioners: [
      {
        title: "Set the rules before you invite anyone.",
        body: "In the Commissioner Hub under Settings, choose when picks lock (each game at kickoff, the first game of each day, or the first game of the week) and what happens to missed picks (0 points, or auto-pick home, away or better record). Changing the lock time takes effect right away, even mid-week. A new auto-pick rule only applies to games that haven't locked yet.",
      },
      {
        title: "Invite with the Invite button.",
        body: "It's next to the league name. Add a league password in Settings if the link might travel further than you want.",
      },
      {
        title: "New players must verify their email before they can join.",
        body: "Tell them to check their spam folder for the PocketPicks email.",
      },
      {
        title: "Set the buy-in, then track who's paid.",
        body: "Use Payouts & Ledger to mark payments and Nudge Unpaid to remind the rest. Add your Venmo handle in Account Settings and players get a Venmo button.",
      },
      {
        title: "Use Pick Overrides for late or missed picks.",
        body: "Overrides work after kickoff, and each one is saved in the override log in the Commissioner Hub.",
      },
      {
        title: "Hand off if you step away.",
        body: "Transfer the commissioner role from the roster. You can also remove or ban a member there, with a reason.",
      },
    ],
  },
  {
    id: "survivor",
    label: "Survivor",
    intro: "Pick one team to win each week. Lose once and you're out. Last one standing wins.",
    players: [
      {
        title: "One team per week, each team once a season.",
        body: "Once you've used a team, you can't pick it again.",
      },
      {
        title: "A loss or a missed week knocks you out.",
        body: "Make your pick before your team kicks off. A tie counts as a win.",
      },
      {
        title: "If everyone left loses the same week, they all stay in.",
        body: "Nobody is knocked out that week.",
      },
      {
        title: "Your pick is hidden until your game kicks off.",
        body: "Other players can't see who you took until then.",
      },
    ],
    commissioners: [
      {
        title: "Turn survivor on when you create the league.",
        body: "Pick Survivor, or Both to run it alongside weekly pick'em.",
      },
      {
        title: "Survivor starts the week the league is created.",
        body: "A league started in Week 5 begins its survivor pool in Week 5, so nobody is knocked out for earlier weeks. Players who join after that week are out, as in any survivor pool.",
      },
      {
        title: "Fix a missed pick with Pick Overrides.",
        body: "If a player told you their pick in time but couldn't save it, enter it from the Commissioner Hub. It's logged.",
      },
    ],
  },
  {
    id: "bracket",
    label: "Playoff Bracket",
    intro: "Pick every playoff game from the Wild Card round to the Super Bowl before the playoffs start.",
    players: [
      {
        title: "Brackets open once the playoff field is set.",
        body: "That's after the last regular-season games. Until then you'll see the projected field, and picks can't be saved yet.",
      },
      {
        title: "Fill it in before the first Wild Card kickoff.",
        body: "The whole bracket locks at the first playoff game.",
      },
      {
        title: "Picks save on every tap.",
        body: "Check the Leaderboard: you should show 13/13 and Ready.",
      },
      {
        title: "Enter the Super Bowl score tiebreaker.",
        body: "Your champion must have the higher score. Without a tiebreaker you can't win a tie.",
      },
      {
        title: "Everyone's picks stay hidden until kickoff.",
        body: "Then they show on the Leaderboard.",
      },
    ],
    commissioners: [
      {
        title: "Choose point values before you invite anyone.",
        body: "The default is 1 point per game. Progressive (1-2-4-8) or Fibonacci (1-2-3-5) makes later rounds count more. Point values lock at the first kickoff.",
      },
      {
        title: "Invite with the Invite button.",
        body: "Opening the link drops people straight into the pool after they sign in.",
      },
      {
        title: "Remind everyone to finish before the first kickoff.",
        body: "And to enter the Super Bowl tiebreaker.",
      },
      {
        title: "Collecting money?",
        body: "Add your Venmo handle in Account Settings and a Venmo button appears on the pool.",
      },
    ],
  },
  {
    id: "squares",
    label: "Super Bowl Squares",
    intro: "A 10 by 10 grid. Each square wins if the last digits of the score match its numbers at the end of a quarter.",
    players: [
      {
        title: "Your commissioner fills in the board.",
        body: "Send them your name and payment. Your squares are highlighted once your name is on the board.",
      },
      {
        title: "The numbers are drawn after the board fills up.",
        body: "Each row and column gets a digit from 0 to 9.",
      },
      {
        title: "Scores update live each quarter.",
        body: "The tracker shows the winning square for each quarter as the game goes.",
      },
      {
        title: "On a phone, swipe the grid sideways",
        body: "to see all 10 columns.",
      },
    ],
    commissioners: [
      {
        title: "Create the board any time.",
        body: "Choose Super Bowl (teams TBD) and the board links itself to the Super Bowl once the teams are set.",
      },
      {
        title: "Set the cost per square and the payouts.",
        body: "Payouts start blank, for example 25% per quarter, or 20/20/20/40.",
      },
      {
        title: "Type names in on a computer.",
        body: "Tab jumps to the next square. Spell each person's name the same way every time, because squares are grouped by exact name.",
      },
      {
        title: "Draw the numbers once.",
        body: "Randomize after all 100 squares are filled, or at a time you announce, and don't redraw after that.",
      },
      {
        title: "Share two ways.",
        body: "The join code is for people with accounts, and the view-only link is for party guests.",
      },
      {
        title: "Leave Auto-Scores on during the game.",
        body: "Press Sync if a quarter looks slow to update.",
      },
    ],
  },
];

export function isTipGame(value: unknown): value is TipGame {
  return TIP_GAMES.some((g) => g.id === value);
}
