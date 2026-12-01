'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import { changerEspace } from '@/lib/api/compte';
import { saveSession, type Session } from '@/lib/session';
import { useT } from '@/lib/i18n';

/**
 * LE LIEN D'UNE CONVERSATION OUVRE SON ESPACE (2026-12-01, plan `docs/superpowers/plans/2026-12-01-lien-conversation.md`).
 *
 * Le champ « Lien de la conversation » de la fiche (API, MCP, webhooks, export, e-mails) porte l'espace : `?c=<fil>&e=<espace>`.
 * Ouvert par quelqu'un connecté à un AUTRE de ses espaces, l'Inbox ne trouvait pas le fil et ne disait rien. On bascule
 * donc d'abord, par le changement d'espace du menu du compte (même route, même session rangée), puis on recharge la même
 * adresse : l'Inbox s'ouvre alors dans le bon espace et le lien `c` y trouve son fil.
 *
 * 🔴 JAMAIS DE BOUCLE : une seule tentative par chargement, et une session rendue pour un autre espace que `e` (ce que le
 * serveur ne fait pas) vaut un refus, sans recharger. Un refus (pas membre de cet espace, session d'observation) le dit
 * en clair et laisse l'Inbox de l'espace courant.
 * Sans `e`, ou avec l'espace courant : rien ne change, les liens d'avant (sans `e`) s'ouvrent comme avant.
 */
export function EspaceDuLien({ session, children }: { session: Session; children: ReactNode }) {
  const t = useT();
  const espace = useSearchParams().get('e');
  const autre = espace !== null && espace !== '' && espace !== session.tenantId;
  const [refuse, setRefuse] = useState(false);
  const tente = useRef(false);

  useEffect(() => {
    if (!autre || tente.current) return;
    tente.current = true;
    changerEspace(session.tenantId, espace).then(
      (r) => {
        if (r.user.tenantId !== espace) { setRefuse(true); return; }
        saveSession({ token: r.token, email: r.user.email, role: r.user.role, tenantId: r.user.tenantId });
        window.location.replace(window.location.href);
      },
      () => setRefuse(true),
    );
  }, [autre, espace, session.tenantId]);

  if (autre && !refuse) {
    return (
      <p data-testid="inbox-lien-bascule" className="p-6 text-sm text-ink-500">
        {t('Ouverture de l’espace de cette conversation…', 'Opening this conversation’s workspace…')}
      </p>
    );
  }
  return (
    <>
      {refuse && (
        <p data-testid="inbox-lien-refuse" role="alert" className="border-b border-alerte-200 bg-alerte-50 px-4 py-2 text-sm text-alerte-700">
          {t(
            'Cette conversation appartient à un espace auquel vous n’avez pas accès. Voici l’Inbox de votre espace actuel.',
            'This conversation belongs to a workspace you cannot access. Here is the Inbox of your current workspace.',
          )}
        </p>
      )}
      {children}
    </>
  );
}
