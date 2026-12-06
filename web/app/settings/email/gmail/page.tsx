'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import type { Session } from '@/lib/session';
import { connecterGmail } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { classesBouton } from '@/components/Bouton';
import { TitrePage } from '@/components/TitrePage';

/**
 * Le retour de Google après « Connecter Gmail » (plan 2026-12-06-gmail-smtp-email.md) : Google ramène l'admin ici avec
 * `code` et `state` (ou `error` s'il a refusé, ou si l'administrateur de son Google Workspace bloque l'application). La
 * page passe le code à l'API, qui crée la boîte ou la reconnecte, puis revient à Tools > SMTP email.
 *
 * 🔴 Un seul envoi : un code ne sert qu'une fois chez Google, et React rejoue les effets en développement. Un rechargement
 * de la page renvoie le même code, que Google refuse : la page le dit, rien n'est créé deux fois.
 */
export default function RetourGmailPage() {
  return <AppShell active="email-accounts">{(session) => <RetourGmail session={session} />}</AppShell>;
}

function RetourGmail({ session }: { session: Session }) {
  const t = useT();
  const router = useRouter();
  const envoye = useRef(false);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    if (envoye.current) return;
    envoye.current = true;
    const p = new URLSearchParams(window.location.search);
    const code = p.get('code');
    const etat = p.get('state');
    if (p.get('error') !== null || !code || !etat) {
      setErreur(t(
        'Google n’a pas donné l’accès à la boîte : vous l’avez refusé, ou l’administrateur de votre Google Workspace bloque Messaging Me. Recommencez, ou demandez-lui d’autoriser l’application.',
        'Google did not grant access to the mailbox: you declined, or your Google Workspace administrator blocks Messaging Me. Try again, or ask them to allow the app.',
      ));
      return;
    }
    connecterGmail(session.tenantId, { code, etat, origine: window.location.origin })
      .then(() => router.replace('/settings/email?gmail=connectee'))
      .catch((err: unknown) => setErreur(err instanceof Error ? err.message : t('Connexion de la boîte impossible.', 'Unable to connect the mailbox.')));
  }, [router, session.tenantId, t]);

  return (
    <div className="max-w-formulaire space-y-6">
      <TitrePage>{t('Connecter Gmail', 'Connect Gmail')}</TitrePage>
      {erreur ? (
        <div className="space-y-4">
          <p className="rounded-controle bg-danger-50 px-3 py-2 text-sm text-danger-700">{erreur}</p>
          <Link href="/settings/email" className={classesBouton('secondaire')}>{t('Revenir à SMTP email', 'Back to SMTP email')}</Link>
        </div>
      ) : (
        <p className="text-sm text-ink-500">{t('Connexion de votre boîte Gmail…', 'Connecting your Gmail mailbox…')}</p>
      )}
    </div>
  );
}
