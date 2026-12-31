'use client';

import { EcranTombe } from '@/components/GardeDeRendu';

/** Le filet de ce qui n'a pas de coquille (la connexion, l'inscription) ou qui lève avant elle ; le reste a `ContenuGarde`. */
export default function Erreur() {
  return <main className="mx-auto w-full max-w-liste px-4 py-8 sm:px-6"><EcranTombe /></main>;
}
