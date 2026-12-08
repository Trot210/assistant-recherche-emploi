"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

// Les trois mêmes destinations sur toutes les pages : en haut sur ordinateur, en barre au bas de l'écran
// sur téléphone (voir « .menu » dans globals.css). La page ouverte est signalée.
const DESTINATIONS = [
  { href: "/aujourdhui", libelle: "Aujourd'hui", trace: "M4 6h16v14H4zM4 10h16M8 4v4M16 4v4M9 15l2 2 4-4" },
  { href: "/offres", libelle: "Offres", trace: "M4 8h16v11H4zM9 8V5h6v3M4 13h16" },
  { href: "/prospection", libelle: "Spontanées", trace: "M4 12l16-8-6 16-3-6zM11 14l9-10" },
];

interface Props {
  sousTitre: string;
  // « Offres » : un clic sur le nom remet filtres et recherche à zéro au lieu de changer de page.
  onMarque?: () => void;
}

export default function Navigation({ sousTitre, onMarque }: Props) {
  const chemin = usePathname();
  const router = useRouter();

  async function deconnexion() {
    await createClient().auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <header className="entete">
      <div>
        <h1 className="brand-title">
          {onMarque ? (
            <button type="button" className="brand-link" onClick={onMarque} aria-label="Le Rayon — réinitialiser la liste">
              Le Rayon
            </button>
          ) : (
            <Link href="/aujourdhui" className="brand-link" aria-label="Le Rayon — retour à Aujourd'hui">
              Le Rayon
            </Link>
          )}
        </h1>
        <p className="eyebrow">{sousTitre}</p>
      </div>
      <nav className="menu" aria-label="Navigation principale">
        {DESTINATIONS.map((d) => (
          <Link key={d.href} href={d.href} className="menu-lien" aria-current={chemin === d.href ? "page" : undefined}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={d.trace} />
            </svg>
            <span>{d.libelle}</span>
          </Link>
        ))}
      </nav>
      <button type="button" className="deconnexion" onClick={deconnexion}>
        Déconnexion
      </button>
    </header>
  );
}
