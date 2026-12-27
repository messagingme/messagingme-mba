'use client';

import { useState } from 'react';
import { replyEmailConversation } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { inputCls } from '@/lib/ui';
import { Bouton } from '@/components/Bouton';
import { Modale } from '@/components/Modale';
import type { ReponseEnvoiInteractif } from '@/lib/partage/journal-sortant';

/** La borne de la route (`REPONSE_EMAIL_MAX`, `src/http/inbox.ts`). */
const REPONSE_EMAIL_MAX = 20_000;

/**
 * RÉPONDRE PAR E-MAIL au dernier e-mail reçu dans la conversation. La réponse part de la boîte qui avait écrit, à la personne qui a
 * répondu, dans le même fil de sa messagerie. Aucune fenêtre de 24 heures : c'est une règle de WhatsApp. Le scénario ou l'agent IA qui
 * suit ce contact sur WhatsApp continue.
 */
export function InboxReponseEmail({ tenantId, conversationId, destinataire, objet, onClose, onSent }: {
  tenantId: string;
  conversationId: string;
  /** L'adresse de la personne et l'objet de son dernier e-mail, tels que le fil les montre. */
  destinataire: string | null;
  objet: string;
  onClose: () => void;
  onSent: (resultat: ReponseEnvoiInteractif) => Promise<void>;
}) {
  const t = useT();
  const [texte, setTexte] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pret = texte.trim() !== '' && texte.length <= REPONSE_EMAIL_MAX;

  async function envoyer() {
    if (!pret) return;
    setBusy(true);
    setError(null);
    try {
      await onSent(await replyEmailConversation(tenantId, conversationId, texte.trim()));
    } catch (e) {
      // Le serveur nomme la cause (boîte supprimée, accès Gmail retiré, serveur qui refuse) : affichée telle quelle.
      setError(e instanceof Error ? e.message : t('Envoi impossible', 'Failed to send'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modale
      titre={t('Répondre par e-mail', 'Reply by email')}
      sousTitre={t(
        'Votre réponse part de votre boîte, dans le même fil que son e-mail. Sa prochaine réponse reviendra ici.',
        'Your reply leaves from your mailbox, in the same thread as their email. Their next reply will come back here.',
      )}
      testId="reponse-email"
      onClose={onClose}
    >
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-ink-500">{t('À', 'To')}</dt>
        <dd className="min-w-0 break-all text-ink-900" data-testid="reponse-email-destinataire">{destinataire ?? '…'}</dd>
        <dt className="text-ink-500">{t('Objet', 'Subject')}</dt>
        <dd className="min-w-0 break-words text-ink-900">{/^(re|aw|rv|sv|r|ref)\s*:/i.test(objet) ? objet : `Re: ${objet}`.trim()}</dd>
      </dl>
      <label htmlFor="reponse-email-texte" className="mb-1 mt-4 block text-xs font-medium text-ink-500">{t('Votre message', 'Your message')}</label>
      <textarea
        id="reponse-email-texte"
        autoFocus
        rows={8}
        value={texte}
        onChange={(e) => setTexte(e.target.value)}
        maxLength={REPONSE_EMAIL_MAX}
        data-testid="reponse-email-texte"
        className={inputCls}
      />
      {error && <p role="alert" className="mt-3 rounded-controle bg-danger-50 px-3 py-2 text-sm text-danger-700">{error}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <button onClick={onClose} className="rounded-controle px-3 py-2 text-sm text-ink-500 hover:text-ink-900">{t('Annuler', 'Cancel')}</button>
        <Bouton enCours={busy} onClick={() => { void envoyer(); }} disabled={busy || !pret} data-testid="reponse-email-envoyer">
          {busy ? t('Envoi…', 'Sending…') : t('Envoyer l’e-mail', 'Send the email')}
        </Bouton>
      </div>
    </Modale>
  );
}
