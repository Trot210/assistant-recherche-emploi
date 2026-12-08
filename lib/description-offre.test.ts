import { describe, expect, it } from "vitest";
import { descriptionLongue, nettoyerDescription } from "./description-offre";

describe("nettoyerDescription", () => {
  it("garde les retours à la ligne et ne laisse jamais plus d'une ligne vide", () => {
    expect(nettoyerDescription("  Missions :\r\n- une   \r\n\r\n\r\n\r\n- deux\n\n")).toBe("Missions :\n- une\n\n- deux");
  });
});

describe("descriptionLongue", () => {
  it("laisse une description courte entière", () => {
    expect(descriptionLongue("Un poste.\nÀ Paris.")).toBe(false);
  });

  it("replie un long paragraphe ou une longue liste", () => {
    expect(descriptionLongue("a".repeat(701))).toBe(true);
    expect(descriptionLongue(Array(13).fill("- tâche").join("\n"))).toBe(true);
  });
});
