import { describe, expect, it } from "vitest";
import { actionDeNettoyage, critereNettoyage, dateLimiteNettoyage, JOURS_AVANT_NETTOYAGE, plancherNettoyage } from "./nettoyage";
import { TRI_DEPUIS } from "./courrier-candidatures";

describe("critereNettoyage", () => {
  const limite = new Date("2026-11-07T10:00:00Z");

  it("garde les mails reçus avant le début du tri quand le dossier a un plancher", () => {
    const plancher = plancherNettoyage();
    expect(plancher.getTime()).toBe(new Date(`${TRI_DEPUIS}T00:00:00+01:00`).getTime());
    expect(critereNettoyage(limite, plancher)).toEqual({ before: limite, since: plancher });
  });

  it("n'ajoute aucun plancher aux autres dossiers", () => {
    expect(critereNettoyage(limite, null)).toEqual({ before: limite });
  });
});

describe("dateLimiteNettoyage", () => {
  it("recule de 30 jours", () => {
    const limite = dateLimiteNettoyage(new Date("2026-12-03T10:00:00Z"), JOURS_AVANT_NETTOYAGE);
    expect(limite.toISOString()).toBe("2026-11-03T10:00:00.000Z");
  });
});

describe("actionDeNettoyage", () => {
  const prospection = new Set(["rep-societe@x"]);

  it("retire seulement du dossier un mail aussi rangé dans « Prospection »", () => {
    expect(actionDeNettoyage("rep-societe@x", prospection)).toBe("retirer");
  });

  it("met les autres à la corbeille, y compris sans identifiant lisible", () => {
    expect(actionDeNettoyage("accuse-1@x", prospection)).toBe("corbeille");
    expect(actionDeNettoyage(null, prospection)).toBe("corbeille");
  });
});
