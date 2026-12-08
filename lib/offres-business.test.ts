import { describe, expect, it } from "vitest";
import { posteBusiness } from "./offres-business";

describe("posteBusiness", () => {
  it("retient le développement commercial, la vente B2B et la relation client", () => {
    for (const titre of [
      "Business Developer Junior - Vente Services B2B (H/F)",
      "Business Development Representative (H/F)",
      "SDR - Sales Development Representative (H/F)",
      "Account Manager H/F",
      "Account Executive - CDI (H/F)",
      "Customer Success Manager (H/F)",
      "Ingénieur Commercial Cloud (H/F)",
      "Commercial Sédentaire B2B Solutions SaaS (H/F)",
      "INSIDE SALES (H/F)",
      "Chargé de développement commercial",
      "Responsable de comptes (H/F)",
      "Responsable Partenariats Commerciaux (H/F)",
    ]) {
      expect(posteBusiness(titre), titre).toBe(true);
    }
  });

  it("écarte les postes très expérimentés", () => {
    for (const titre of [
      "Business Developer Senior (H/F)",
      "Head of Business Development (F/H)",
      "Directeur du Développement Commercial",
      "Commercial B2B Confirmé",
      "Enterprise Account Executive - SaaS",
      "Sales Manager - Business Developer expérimenté",
    ]) {
      expect(posteBusiness(titre), titre).toBe(false);
    }
  });

  it("écarte les statuts sans salaire fixe et l'immobilier", () => {
    for (const titre of [
      "Agent commercial indépendant - Logiciel pour agences immobilières (H/F)",
      "Business developer mandataire",
      "Commercial B2B indépendante",
      "Business Developer freelance",
      "Account Manager VDI",
    ]) {
      expect(posteBusiness(titre), titre).toBe(false);
    }
  });

  it("écarte les métiers voisins sans rapport avec le profil", () => {
    for (const titre of [
      "Consultant en recrutement / Business Developer",
      "Business Developer Portage (f/h)",
      "Business Developer / Expert en épargne et en assurances",
      "Ingénieur commercial CVC H/F",
      "Ingénieur commercial photovoltaïque",
      "Ingénieur commercial - Sécurité électronique",
      "Ingénieur Commercial Solutions Industrielles",
      "Technical Account Manager POS",
      "TECHNICO COMMERCIAL B2B industrie",
      "Responsable partenariats et mécénat",
      "Business developer BtoC",
      "Business developer immobilier",
      "Développeur Back-End",
      "Product Owner SaaS",
    ]) {
      expect(posteBusiness(titre), titre).toBe(false);
    }
  });
});
