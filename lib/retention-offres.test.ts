import { describe, expect, it } from "vitest";
import { candidatureAConserver } from "./retention-offres";

describe("candidatureAConserver", () => {
  it("garde tout ce qui est parti ou a une suite", () => {
    for (const statut of ["envoyee", "reponse_recue", "entretien", "offre", "refusee"]) {
      expect(candidatureAConserver({ statut, notes: null }), statut).toBe(true);
    }
  });

  it("laisse partir une candidature jamais envoyée, même avec des documents générés", () => {
    expect(candidatureAConserver({ statut: "a_traiter", notes: null })).toBe(false);
    expect(candidatureAConserver({ statut: "a_traiter", notes: "   " })).toBe(false);
  });

  it("garde une offre sur laquelle une note a été écrite", () => {
    expect(candidatureAConserver({ statut: "a_traiter", notes: "Rappeler en janvier" })).toBe(true);
  });
});
