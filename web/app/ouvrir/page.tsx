'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Logo } from '@/components/Logo';
import { changerEspace, getEspaces } from '@/lib/api/compte';
import { noterClientOuvert } from '@/lib/espace-agence';
import { useT } from '@/lib/i18n';
import { connexionPuisIci, lireLienEspace, noterMonWhatsApp, type LienEspace } from '@/lib/lien-espace';
import { getSession, saveSession, type Session } from '@/lib/session';

/**
 * « /ouvrir » : LE LIEN QUE CLAUDE DONNE À UNE AGENCE. Elle a un espace par client, et le navigateur est dans l'un d'eux : la page entre
 * d'abord dans celui du lien, puis va à la page demandée. Elle se remplace dans l'historique : « Précédent » n'y revient pas.
 */
export default function OuvrirPage() {
  const t = useT();
  const [refuse, setRefuse] = useState(false);
  const tente = useRef(false);

  useEffect(() => {
    if (tente.current) return;
    tente.current = true;
    const lien = lireLienEspace(window.location.search, window.location.origin);
    const session = getSession();
    if (lien === null) setRefuse(true);
    else if (session === null) window.location.replace(connexionPuisIci());
    // Une session expirée a été vidée par le 401 : ce n'est pas un refus, il faut se reconnecter.
    else entrer(session, lien).catch(() => (getSession() === null ? window.location.replace(connexionPuisIci()) : setRefuse(true)));
  }, []);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-surface-subtle px-4 text-sm text-ink-700">
      <Logo className="h-6 w-auto" />
      {refuse ? (
        <p role="alert" data-testid="ouvrir-refuse">
          {t('Votre compte ne peut pas ouvrir cet espace.', 'Your account cannot open this workspace.')}
          <Link href="/accueil" className="ml-1 font-medium text-brand-600 hover:underline">{t('Accueil', 'Home')}</Link>
        </p>
      ) : <p data-testid="ouvrir-en-cours">{t('Ouverture de l’espace…', 'Opening the workspace…')}</p>}
    </main>
  );
}

async function entrer(session: Session, lien: LienEspace): Promise<void> {
  if (lien.espace !== session.tenantId) {
    const r = await changerEspace(session.tenantId, lien.espace);
    if (r.user.tenantId !== lien.espace) throw new Error('autre espace');
    saveSession({ token: r.token, email: r.user.email, role: r.user.role, tenantId: r.user.tenantId });
  }
  if (lien.de !== null && lien.de !== lien.espace) {
    // Le bandeau « Revenir à mes clients », comme en entrant depuis la liste. Sans le nom, la page s'ouvre sans lui.
    const nom = (await getEspaces(lien.espace).catch(() => [])).find((e) => e.tenantId === lien.espace)?.tenantName;
    if (nom !== undefined) noterClientOuvert({ agence: lien.de, client: lien.espace, nom });
  }
  noterMonWhatsApp(lien);
  window.location.replace(lien.vers);
}
