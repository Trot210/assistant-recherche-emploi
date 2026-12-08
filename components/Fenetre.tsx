"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

interface Props {
  className: string;
  // Identifiant du titre affiché dans la fenêtre.
  titreId: string;
  // Échap ou clic sur le fond assombri.
  onFermer: () => void;
  children: ReactNode;
}

// Fenêtre modale native : le clavier reste dedans, la page derrière est inerte, Échap
// la ferme et le focus revient à sa place (effet « layout » : la fenêtre est encore là
// quand on la ferme). Son contenu doit la remplir : un clic qui vise la fenêtre
// elle-même est un clic sur le fond.
export default function Fenetre({ className, titreId, onFermer, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const dialogue = ref.current;
    dialogue?.showModal();
    return () => dialogue?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className={className}
      aria-labelledby={titreId}
      onCancel={(e) => {
        e.preventDefault();
        onFermer();
      }}
      onClick={(e) => e.target === e.currentTarget && onFermer()}
    >
      {children}
    </dialog>
  );
}
