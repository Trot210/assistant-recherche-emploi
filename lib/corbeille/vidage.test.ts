import { beforeEach, describe, expect, it, vi } from "vitest";
import { viderCorbeille } from "./vidage";

const boite = vi.hoisted(() => ({ mails: [] as { uid: number; emailId?: string; labels: Set<string>; flags: Set<string> }[], supprimes: [] as number[], connexions: 0 }));

vi.mock("@/lib/mail/imap", () => ({
  creerClientImap: () => ({
    connect: async () => void (boite.connexions += 1),
    logout: async () => undefined,
    list: async () => [{ path: "[Gmail]/Corbeille", specialUse: "\\Trash" }],
    getMailboxLock: async () => ({ release: () => undefined }),
    get mailbox() {
      return { exists: boite.mails.length };
    },
    fetch: async function* () {
      yield* boite.mails;
    },
    messageDelete: async (uids: number[]) => {
      boite.supprimes.push(...uids);
      return true;
    },
  }),
}));

// Base factice : une réponse par table, et la trace des écritures.
function base(options: { actif?: boolean; erreurSuivi?: boolean; erreurEcriture?: boolean; suivis?: { mail_id: string; vu_le: string }[] }) {
  const ecritures: string[] = [];
  const from = (table: string) => ({
    select: () => ({
      eq: () =>
        table === "reglages"
          ? { maybeSingle: async () => ({ data: { vidage_corbeille: options.actif ?? true }, error: null }) }
          : Promise.resolve(options.erreurSuivi ? { data: null, error: { message: "table absente" } } : { data: options.suivis ?? [], error: null }),
    }),
    upsert: async (lignes: { mail_id: string }[]) => {
      ecritures.push(`ajout ${lignes.map((l) => l.mail_id).join(",")}`);
      return { error: options.erreurEcriture ? { message: "refusé" } : null };
    },
    delete: () => ({ eq: () => ({ in: async (_c: string, ids: string[]) => (ecritures.push(`oubli ${ids.join(",")}`), { error: null }) }) }),
  });
  return { client: { from } as never, ecritures };
}

const vieux = () => new Date(Date.now() - 8 * 86_400_000).toISOString();
const mail = (uid: number, emailId: string) => ({ uid, emailId, labels: new Set<string>(), flags: new Set<string>() });

describe("viderCorbeille", () => {
  beforeEach(() => {
    boite.mails = [mail(1, "ancien"), mail(2, "nouveau")];
    boite.supprimes = [];
    boite.connexions = 0;
  });

  it("ne se connecte même pas à la boîte si le réglage est coupé", async () => {
    expect(await viderCorbeille(base({ actif: false }).client, "u")).toBeNull();
    expect(boite.connexions).toBe(0);
  });

  it("ne supprime rien si la mémoire est illisible (migration non appliquée)", async () => {
    expect(await viderCorbeille(base({ erreurSuivi: true }).client, "u")).toBeNull();
    expect(boite.supprimes).toEqual([]);
  });

  it("supprime le seul mail présent depuis sept jours et note le nouveau", async () => {
    const b = base({ suivis: [{ mail_id: "ancien", vu_le: vieux() }] });
    expect(await viderCorbeille(b.client, "u")).toEqual({ supprimes: 1, suivis: 1 });
    expect(boite.supprimes).toEqual([1]);
    expect(b.ecritures).toEqual(["ajout nouveau", "oubli ancien"]);
  });

  it("ne supprime rien si la mémoire ne peut pas être écrite", async () => {
    const b = base({ erreurEcriture: true, suivis: [{ mail_id: "ancien", vu_le: vieux() }] });
    await expect(viderCorbeille(b.client, "u")).rejects.toThrow("refusé");
    expect(boite.supprimes).toEqual([]);
  });
});
