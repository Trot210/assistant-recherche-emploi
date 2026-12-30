import { describe, expect, it } from "vitest";
import { JOURS_DANS_LA_CORBEILLE, planVidage } from "./regles";

const maintenant = new Date("2027-01-20T10:00:00Z");
const ilYA = (jours: number) => new Date(maintenant.getTime() - jours * 86_400_000).toISOString();
const mail = (id: string, extra: Partial<{ libelles: string[]; etoile: boolean }> = {}) => ({ id, libelles: [], etoile: false, ...extra });

describe("planVidage", () => {
  it("garde une semaine de délai", () => {
    expect(JOURS_DANS_LA_CORBEILLE).toBe(7);
  });

  it("note un mail vu pour la première fois sans le supprimer, même s'il est très ancien", () => {
    const plan = planVidage({ corbeille: [mail("a")], suivis: [], maintenant });
    expect(plan).toEqual({ aSuivre: ["a"], aSupprimer: [], aOublier: [] });
  });

  it("supprime seulement après sept jours passés dans la corbeille", () => {
    const plan = planVidage({
      corbeille: [mail("vieux"), mail("recent")],
      suivis: [{ id: "vieux", vuLe: ilYA(7) }, { id: "recent", vuLe: ilYA(6.9) }],
      maintenant,
    });
    expect(plan.aSupprimer).toEqual(["vieux"]);
    expect(plan.aSuivre).toEqual([]);
  });

  it("oublie un mail ressorti de la corbeille : le délai repart de zéro s'il y revient", () => {
    const plan = planVidage({ corbeille: [], suivis: [{ id: "restaure", vuLe: ilYA(30) }], maintenant });
    expect(plan).toEqual({ aSuivre: [], aSupprimer: [], aOublier: ["restaure"] });
  });

  it("ne supprime jamais un mail étoilé ou rangé dans « Entretiens » ou « Prospection »", () => {
    const corbeille = [mail("etoile", { etoile: true }), mail("entretien", { libelles: ["Entretiens"] }), mail("prospection", { libelles: ["Prospection 🥶"] }), mail("refus", { libelles: ["Refus ❌", "\\Important"] })];
    const suivis = corbeille.map((m) => ({ id: m.id, vuLe: ilYA(10) }));
    expect(planVidage({ corbeille, suivis, maintenant }).aSupprimer).toEqual(["refus"]);
  });

  it("ne supprime rien sur une date de suivi illisible", () => {
    expect(planVidage({ corbeille: [mail("a")], suivis: [{ id: "a", vuLe: "n'importe quoi" }], maintenant }).aSupprimer).toEqual([]);
  });

  it("limite le nombre de suppressions par passage", () => {
    const corbeille = Array.from({ length: 250 }, (_, i) => mail(`m${i}`));
    const suivis = corbeille.map((m) => ({ id: m.id, vuLe: ilYA(8) }));
    expect(planVidage({ corbeille, suivis, maintenant }).aSupprimer).toHaveLength(200);
  });
});
