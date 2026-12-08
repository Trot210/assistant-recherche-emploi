import { describe, expect, it } from "vitest";
import { repartirMessages } from "./relances-du-jour";
import type { Prospection } from "@/types/prospection";

const aujourdhui = "2026-12-08";

function message(extra: Partial<Prospection>): Prospection {
  return { id: "x", type: "initial", parent_id: null, statut: "a_valider", prochaine_relance: null, ...extra } as Prospection;
}
const envoye = (id: string, prochaine = "2026-11-10") => message({ id, statut: "envoyee", prochaine_relance: prochaine });
const brouillon = (id: string, parent: string) => message({ id, type: "relance", parent_id: parent });

describe("repartirMessages", () => {
  it("n'affiche qu'une fois une relance due dont le brouillon est prêt", () => {
    const r = repartirMessages([envoye("p1"), brouillon("r1", "p1")], aujourdhui);
    expect(r.messages).toHaveLength(0);
    expect(r.relances).toHaveLength(1);
    expect(r.relances[0]).toMatchObject({ brouillon: { id: "r1" }, initial: { id: "p1" } });
  });

  it("garde les premiers messages à part", () => {
    const r = repartirMessages([message({ id: "m1" })], aujourdhui);
    expect(r.messages.map((m) => m.id)).toEqual(["m1"]);
    expect(r.relances).toHaveLength(0);
  });

  it("met les brouillons à relire avant les relances à préparer, et ignore les relances pas encore dues", () => {
    const r = repartirMessages([envoye("p1"), envoye("p2"), envoye("p3", "2026-12-20"), brouillon("r2", "p2")], aujourdhui);
    expect(r.relances.map((x) => x.brouillon?.id ?? x.initial?.id)).toEqual(["r2", "p1"]);
  });

  it("laisse de côté ce qui est déjà programmé", () => {
    const r = repartirMessages([envoye("p1"), brouillon("r1", "p1"), message({ id: "m1" })], aujourdhui, new Set(["r1", "m1"]));
    expect(r.relances).toHaveLength(0);
    expect(r.messages).toHaveLength(0);
  });
});
