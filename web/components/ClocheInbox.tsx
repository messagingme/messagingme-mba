'use client';

import { useEffect, useState } from 'react';
import { Flottant } from '@/components/Flottant';
import { Icone } from '@/components/Icone';
import { countUnreadConversations, type AttenteRecente } from '@/lib/api/inbox';
import { basculerCloche, demanderNotifications, sonner, useCloche, vientDEntrer, type Notifications } from '@/lib/guet';
import { useT } from '@/lib/i18n';

/**
 * LA CLOCHE, dans l'en-tête de la liste : chacun l'allume pour son navigateur, d'un clic, parce qu'un navigateur n'autorise le son et les
 * notifications que sous le doigt. Elle dit aussitôt ce qu'elle fera, et ce que ce navigateur refuse. À poser dans un conteneur `relative` :
 * son panneau s'aligne sur lui.
 *
 * Elle ne se montre que si l'API rend `attente` : une API d'avant ne ferait jamais sonner une cloche qu'on croirait allumée.
 */
export function ClocheInbox({ tenantId }: { tenantId: string }) {
  const t = useT();
  const allumee = useCloche();
  const [attente, setAttente] = useState<AttenteRecente | null | undefined>(undefined);
  const [dit, setDit] = useState<Notifications | 'demande' | null>(null);

  useEffect(() => {
    let vivant = true;
    countUnreadConversations(tenantId, true).then((r) => { if (vivant) setAttente(r.attente); }).catch(() => { /* pas de cloche */ });
    return () => { vivant = false; };
  }, [tenantId]);

  if (attente === undefined) return null;

  const basculer = (): void => {
    if (allumee) { basculerCloche(false); setDit(null); return; }
    if (attente !== null) vientDEntrer(tenantId, attente); // déjà dans la liste sous les yeux : ce n'est plus une nouvelle
    basculerCloche(true);
    sonner();
    setDit('demande');
    void demanderNotifications({
      titre: t('Vous serez prévenu ici', 'You will be alerted here'),
      corps: t('Dès qu’une conversation entre dans « À traiter ».', 'As soon as a conversation enters “To handle”.'),
    }).then(setDit);
  };
  const nom = allumee ? t('Ne plus me prévenir', 'Stop alerting me') : t('Me prévenir', 'Alert me');

  return (
    <>
      <button
        type="button"
        data-testid="inbox-cloche"
        aria-label={nom}
        title={allumee ? nom : t('Un son et une notification quand une conversation entre dans « À traiter »', 'A sound and a notification when a conversation enters “To handle”')}
        onClick={basculer}
        className={`ml-auto flex shrink-0 items-center gap-1 rounded-controle text-xs ${allumee ? 'bg-brand-50 p-1 text-brand-700' : 'text-brand-600 hover:underline'}`}
      >
        <Icone nom={allumee ? 'clocheActive' : 'cloche'} />
        {!allumee && nom}
      </button>
      {dit !== null && (
        <Flottant onClose={() => setDit(null)} ancrage="haut" large>
          <p role="status" data-testid="inbox-cloche-dit" className="text-xs text-ink-700">
            {dit === 'demande' && t(
              'Votre navigateur vous demande s’il peut afficher des notifications : acceptez, vous verrez qui attend, même derrière un autre onglet.',
              'Your browser is asking whether it may show notifications: accept, and you will see who is waiting, even behind another tab.',
            )}
            {dit === 'permises' && t(
              'Un son et une notification dès qu’une conversation entre dans « À traiter », sur toutes les pages, même quand la console est derrière un autre onglet. Console fermée, rien ne sonne.',
              'A sound and a notification as soon as a conversation enters “To handle”, on every page, even when the console is behind another tab. With the console closed, nothing rings.',
            )}
            {dit === 'bloquees' && t(
              'Un son dès qu’une conversation entre dans « À traiter ». Votre navigateur bloque les notifications de la console : autorisez-les dans ses réglages pour voir aussi qui attend.',
              'A sound as soon as a conversation enters “To handle”. Your browser blocks notifications from the console: allow them in its settings to also see who is waiting.',
            )}
            {dit === 'absentes' && t(
              'Un son dès qu’une conversation entre dans « À traiter », tant que la console est à l’écran : ce navigateur n’affiche pas de notifications.',
              'A sound as soon as a conversation enters “To handle”, as long as the console is on screen: this browser does not show notifications.',
            )}
          </p>
        </Flottant>
      )}
    </>
  );
}
