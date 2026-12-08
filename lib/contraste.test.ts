import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { paletteScore } from "./dashboard-utils";

const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

function jeton(nom: string): string {
  const valeur = css.match(new RegExp(`--${nom}:\\s*(#[0-9a-fA-F]{6})`))?.[1];
  if (!valeur) throw new Error(`couleur --${nom} introuvable`);
  return valeur;
}

// Rapport de contraste WCAG entre deux couleurs hexadécimales (de 1 à 21).
function contraste(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, v, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * v + 0.0722 * bl;
  };
  const [clair, fonce] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (clair + 0.05) / (fonce + 0.05);
}

describe("lisibilité du texte coloré (4,5 au minimum)", () => {
  it.each(["paper", "card", "amber-bg"])("texte orange sur --%s", (fond) => {
    expect(contraste(jeton("ambre-texte"), jeton(fond))).toBeGreaterThanOrEqual(4.5);
  });

  it("n'emploie plus l'orange clair pour écrire", () => {
    expect(css).not.toMatch(/(?<![-\w])color:\s*var\(--amber\)/);
  });

  it.each([0, 30, 50, 70, 85])("note de compatibilité %i", (score) => {
    const { bg, text } = paletteScore(score);
    expect(contraste(text, bg)).toBeGreaterThanOrEqual(4.5);
  });
});
