import { describe, expect, it } from "vitest";
import { filtrerEntreprises, trierParScore } from "./liste-entreprises";

const liste = [
  { id: "a", nom: "Société Alpha", commune: "SAINT-OUEN", secteur: "Agroalimentaire" },
  { id: "b", nom: "Bêta Distribution", commune: "Nanterre", secteur: null },
  { id: "c", nom: "Gamma", commune: null, secteur: "Boissons et spiritueux" },
];
const ids = (l: { id: string }[]) => l.map((e) => e.id);

describe("filtrerEntreprises", () => {
  it("rend toute la liste quand la recherche est vide", () => {
    expect(ids(filtrerEntreprises(liste, "  "))).toEqual(["a", "b", "c"]);
  });

  it("ignore les accents, la casse et les tirets", () => {
    expect(ids(filtrerEntreprises(liste, "societe"))).toEqual(["a"]);
    expect(ids(filtrerEntreprises(liste, "BETA"))).toEqual(["b"]);
    expect(ids(filtrerEntreprises(liste, "saint ouen"))).toEqual(["a"]);
  });

  it("cherche dans le nom, la ville et le secteur, et exige tous les mots", () => {
    expect(ids(filtrerEntreprises(liste, "boissons"))).toEqual(["c"]);
    expect(ids(filtrerEntreprises(liste, "alpha nanterre"))).toEqual([]);
  });
});

describe("trierParScore", () => {
  it("met les meilleures notes d'abord, sans modifier la liste reçue", () => {
    const scores = new Map([["a", 10], ["b", 80]]);
    expect(ids(trierParScore(liste, (e) => scores.get(e.id)))).toEqual(["b", "a", "c"]);
    expect(ids(liste)).toEqual(["a", "b", "c"]);
  });
});
