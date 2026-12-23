import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { DOMAINE_AGENCES, estAdresseDAgence } from '@/lib/marque';

/**
 * L'aperçu d'un lien vers la connexion, et son titre dans un moteur de recherche : nos mots chez nous, ceux de la mise en page
 * (neutres) sous l'adresse d'une agence. Seule page rendue à la demande pour ça, et seulement quand une agence peut exister.
 */
export async function generateMetadata(): Promise<Metadata> {
  if (DOMAINE_AGENCES === '' || estAdresseDAgence(((await headers()).get('host') ?? '').replace(/:\d+$/, ''))) return {};
  return { title: 'Messaging Me', description: 'Messaging Me: WhatsApp contacts, campaigns and inbox console.' };
}

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children;
}
