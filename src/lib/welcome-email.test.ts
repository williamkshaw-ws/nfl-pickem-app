import { describe, expect, it } from "vitest";
import { buildWelcomeEmail, isWelcomeEmailEligible, WELCOME_EMAIL_START } from "@/lib/welcome-email";
import { TIP_GAMES, isTipGame } from "@/lib/tips";

describe("welcome email", () => {
  const after = new Date(WELCOME_EMAIL_START + 60_000).toUTCString();
  const before = new Date(WELCOME_EMAIL_START - 60_000).toUTCString();

  it("only goes to verified accounts created after it shipped", () => {
    expect(isWelcomeEmailEligible(after, true)).toBe(true);
    expect(isWelcomeEmailEligible(after, false)).toBe(false);
    expect(isWelcomeEmailEligible(before, true)).toBe(false);
    expect(isWelcomeEmailEligible(undefined, true)).toBe(false);
  });

  it("escapes the player's name and links to the tips page", () => {
    const { subject, html } = buildWelcomeEmail("<b>Bill</b>");
    expect(subject).toContain("PocketPicks");
    expect(html).toContain("&lt;b&gt;Bill&lt;/b&gt;");
    expect(html).not.toContain("<b>Bill</b>");
    expect(html).toContain("/how-it-works?game=bracket");
    expect(html).toContain("/how-it-works?game=squares");
    expect(html).toContain("/how-it-works?game=pickem");
  });

  it("falls back to a friendly greeting with no name", () => {
    expect(buildWelcomeEmail("  ").html).toContain("You're in, there!");
  });
});

describe("tips content", () => {
  it("has player and commissioner tips for every game", () => {
    expect(TIP_GAMES.map((g) => g.id)).toEqual(["pickem", "survivor", "bracket", "squares"]);
    for (const g of TIP_GAMES) {
      expect(g.players.length).toBeGreaterThan(0);
      expect(g.commissioners.length).toBeGreaterThan(0);
    }
    expect(isTipGame("bracket")).toBe(true);
    expect(isTipGame("poker")).toBe(false);
  });
});
