import { describe, expect, it } from "vitest";
import { composerErreur, diagnostiquerSante, erreurClaudeTransitoire, resumerErreurClaude, resumerErreurs } from "./sante";

const maintenant = new Date("2026-11-18T12:00:00Z");

describe("diagnostiquerSante", () => {
  it("ne dit rien tant qu'aucun passage n'est enregistré", () => {
    expect(diagnostiquerSante({ dernierPassage: null, derniereErreur: null }, maintenant)).toEqual([]);
  });

  it("ne dit rien quand le dernier passage est récent et sans erreur", () => {
    expect(diagnostiquerSante({ dernierPassage: "2026-11-18T11:55:00Z", derniereErreur: null }, maintenant)).toEqual([]);
  });

  it("signale un tri qui ne tourne plus", () => {
    const alertes = diagnostiquerSante({ dernierPassage: "2026-11-18T08:00:00Z", derniereErreur: null }, maintenant);
    expect(alertes).toHaveLength(1);
    expect(alertes[0]).toContain("4 heures");
  });

  it("signale l'erreur du dernier passage", () => {
    const alertes = diagnostiquerSante({ dernierPassage: "2026-11-18T11:55:00Z", derniereErreur: "Connexion refusée" }, maintenant);
    expect(alertes).toEqual(["Le dernier passage du tri des mails a rencontré un problème : Connexion refusée"]);
  });

  it("ignore une date illisible", () => {
    expect(diagnostiquerSante({ dernierPassage: "n'importe quoi", derniereErreur: null }, maintenant)).toEqual([]);
  });
});

describe("resumerErreurs", () => {
  it("renvoie null sans erreur et joint les erreurs sinon", () => {
    expect(resumerErreurs([])).toBeNull();
    expect(resumerErreurs(["  "])).toBeNull();
    expect(resumerErreurs(["a", "b"])).toBe("a ; b");
  });

  it("borne la longueur", () => {
    expect(resumerErreurs(["x".repeat(500)])?.length).toBe(300);
  });
});

describe("erreurs de Claude", () => {
  it("nomme clairement une clé refusée, avec quoi faire", () => {
    const erreur = Object.assign(new Error('401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}'), { status: 401 });
    expect(resumerErreurClaude(erreur)).toContain("la clé est refusée");
    expect(resumerErreurClaude(new Error("invalid x-api-key"))).toContain("ANTHROPIC_API_KEY");
  });

  it("nomme un crédit épuisé et tronque le reste", () => {
    expect(resumerErreurClaude(new Error("Your credit balance is too low"))).toContain("crédit");
    expect(resumerErreurClaude(new Error("x".repeat(500))).length).toBe(120);
  });

  it("distingue une saturation passagère d'une vraie panne", () => {
    expect(erreurClaudeTransitoire(Object.assign(new Error("overloaded"), { status: 529 }))).toBe(true);
    expect(erreurClaudeTransitoire(new Error("rate limit"))).toBe(true);
    expect(erreurClaudeTransitoire(Object.assign(new Error("invalid x-api-key"), { status: 401 }))).toBe(false);
  });
});

describe("composerErreur", () => {
  const ancienne = "Lecture des mails par Claude : la clé est refusée";

  it("enregistre l'échec de Claude à côté des problèmes de boîte mail", () => {
    expect(composerErreur("boîte injoignable", { etat: "echec", message: "la clé est refusée" }, null)).toBe(
      "boîte injoignable ; Lecture des mails par Claude : la clé est refusée",
    );
  });

  it("garde l'alerte Claude quand aucun mail n'a été lu à ce passage", () => {
    expect(composerErreur(null, { etat: "non_tente" }, ancienne)).toBe(ancienne);
  });

  it("efface l'alerte dès que Claude a refonctionné", () => {
    expect(composerErreur(null, { etat: "ok" }, ancienne)).toBeNull();
  });

  it("n'invente rien quand tout va bien", () => {
    expect(composerErreur(null, { etat: "non_tente" }, null)).toBeNull();
    expect(composerErreur(null, { etat: "non_tente" }, "boîte injoignable")).toBeNull();
  });
});
