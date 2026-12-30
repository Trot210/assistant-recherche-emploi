// Vidage de la corbeille Gmail : SUPPRESSION DÉFINITIVE, demandée par l'utilisateur le 30 décembre 2026.
// Les règles (délai de sept jours, mails protégés) sont dans ./regles. Au moindre doute (réglage coupé,
// mémoire illisible ou non enregistrée), rien n'est supprimé.
import type { SupabaseClient } from "@supabase/supabase-js";
import { creerClientImap } from "@/lib/mail/imap";
import type { Database } from "@/types/database.types";
import { planVidage, type MailCorbeille } from "./regles";

export async function viderCorbeille(supabase: SupabaseClient<Database>, userId: string): Promise<{ supprimes: number; suivis: number } | null> {
  const { data: reglages } = await supabase.from("reglages").select("vidage_corbeille").eq("user_id", userId).maybeSingle();
  if (reglages?.vidage_corbeille !== true) return null;
  const { data: memoire, error } = await supabase.from("corbeille_suivi").select("mail_id, vu_le").eq("user_id", userId);
  if (error || !memoire) return null;

  const client = creerClientImap();
  await client.connect();
  try {
    const corbeille = (await client.list()).find((b) => b.specialUse === "\\Trash")?.path;
    if (!corbeille) return null;
    const verrou = await client.getMailboxLock(corbeille);
    try {
      const mails: MailCorbeille[] = [];
      const uidDe = new Map<string, number>();
      if (client.mailbox && client.mailbox.exists > 0) {
        for await (const m of client.fetch("1:*", { labels: true, flags: true })) {
          // Sans identifiant stable, le mail n'est pas suivi, donc jamais supprimé.
          if (!m.emailId) continue;
          uidDe.set(m.emailId, m.uid);
          mails.push({ id: m.emailId, libelles: [...(m.labels ?? [])], etoile: m.flags?.has("\\Flagged") ?? false });
        }
      }

      const plan = planVidage({ corbeille: mails, suivis: memoire.map((s) => ({ id: s.mail_id, vuLe: s.vu_le })) });
      if (plan.aSuivre.length > 0) {
        // ignoreDuplicates : la date de première vue n'est jamais repoussée.
        const { error: ecriture } = await supabase
          .from("corbeille_suivi")
          .upsert(plan.aSuivre.map((id) => ({ user_id: userId, mail_id: id })), { onConflict: "user_id,mail_id", ignoreDuplicates: true });
        if (ecriture) throw new Error(ecriture.message);
      }
      if (plan.aSupprimer.length > 0) {
        await client.messageDelete(plan.aSupprimer.map((id) => uidDe.get(id) as number), { uid: true });
      }
      const oublies = [...plan.aSupprimer, ...plan.aOublier];
      if (oublies.length > 0) await supabase.from("corbeille_suivi").delete().eq("user_id", userId).in("mail_id", oublies);
      return { supprimes: plan.aSupprimer.length, suivis: plan.aSuivre.length };
    } finally {
      verrou.release();
    }
  } finally {
    await client.logout().catch(() => undefined);
  }
}
