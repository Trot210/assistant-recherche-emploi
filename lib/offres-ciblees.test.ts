import { describe, expect, it } from "vitest";
import { FILTRES_PAR_DEFAUT } from "./filtres-storage";
import { ciblageActif, depuisJours, motifsSql, nbFiltresActifs } from "./offres-ciblees";
import { posteBusiness } from "./offres-business";
import { offrePertinente } from "./prospection/offres";

describe("ciblageActif", () => {
  it("s'applique à la liste à traiter, pas à une recherche ni aux candidatures envoyées", () => {
    expect(ciblageActif("ciblees", "", "Toutes")).toBe(true);
    expect(ciblageActif("toutes", "", "Toutes")).toBe(false);
    expect(ciblageActif("ciblees", "danone", "Toutes")).toBe(false);
    expect(ciblageActif("ciblees", "", "Envoyees")).toBe(false);
    expect(ciblageActif("business", "", "Toutes")).toBe(true);
  });
});

describe("depuisJours", () => {
  it("donne la date d'il y a N jours à Paris", () => {
    expect(depuisJours(60, new Date("2026-12-08T09:00:00Z"))).toBe("2026-10-09");
  });
});

describe("motifsSql", () => {
  const { inclure, exclure } = motifsSql();
  // PostgreSQL note « \y » la limite de mot que JavaScript note « \b ».
  const enJs = (motif: string) => new RegExp(motif.replace(/\\y/g, "\\b"), "i");
  const normaliser = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

  it("n'emploie pas la limite de mot de JavaScript", () => {
    expect(inclure + exclure).not.toContain("\\b");
  });

  it("garde et écarte les mêmes intitulés que la règle du site", () => {
    for (const titre of ["Category Manager (H/F)", "Acheteur junior", "Chargé de compte KAM", "Consultant immobilier", "Vendeur en boulangerie", "Garde d'enfants à domicile", "Chef de produit marketing", "Chef de projet marketing digital", "Chargé d'études de marché", "Account Manager Marketplace", "Chef de projet promotion immobilière", "Préparateur e-commerce"]) {
      const sql = enJs(inclure).test(titre) && !enJs(exclure).test(normaliser(titre));
      expect(sql, titre).toBe(offrePertinente(titre));
    }
  });
});

describe("motifsSql pour la vue Business et tech", () => {
  const { inclure, exclure } = motifsSql("business");
  const enJs = (motif: string) => new RegExp(motif.replace(/\\y/g, "\\b"), "i");
  const normaliser = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

  it("n'emploie pas la limite de mot de JavaScript", () => {
    expect(inclure + exclure).not.toContain("\\b");
  });

  it("garde et écarte les mêmes intitulés que la règle du site", () => {
    for (const titre of ["SDR - Business Developer IA", "Account Manager", "Business Developer Senior", "Ingénieur commercial CVC", "Acheteur junior", "Customer Success Manager", "Business developer immobilier"]) {
      const sql = enJs(inclure).test(titre) && !enJs(exclure).test(normaliser(titre));
      expect(sql, titre).toBe(posteBusiness(titre));
    }
  });
});

describe("nbFiltresActifs", () => {
  it("compte les filtres qui restreignent la liste, pas le tri ni la portée", () => {
    expect(nbFiltresActifs(FILTRES_PAR_DEFAUT)).toBe(0);
    expect(nbFiltresActifs({ ...FILTRES_PAR_DEFAUT, contrat: "CDI", localisation: "Paris", tri: "date-desc", portee: "toutes" })).toBe(2);
  });
});
