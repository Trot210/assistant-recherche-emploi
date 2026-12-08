"use client";

import { useState, type ReactNode } from "react";

// Les premières lignes d'un bloc, puis « Voir tout » : la page reste courte sans rien cacher pour de bon.
export default function ListeRepliable<T>({ elements, max = 3, rendre }: { elements: T[]; max?: number; rendre: (element: T, index: number) => ReactNode }) {
  const [tout, setTout] = useState(false);
  return (
    <>
      <div className="prospection-liste">{(tout ? elements : elements.slice(0, max)).map(rendre)}</div>
      {elements.length > max && (
        <button type="button" className="prospection-link-btn voir-tout" aria-expanded={tout} onClick={() => setTout((t) => !t)}>
          {tout ? "Réduire" : `Voir tout (${elements.length})`}
        </button>
      )}
    </>
  );
}
