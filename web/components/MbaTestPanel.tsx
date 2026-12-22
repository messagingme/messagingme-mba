'use client';

import { useCallback, useEffect, useState } from 'react';
import { useLocale, useT } from '@/lib/i18n';
import { cardCls, inputCls } from '@/lib/ui';
import { dayLabel, hourMin } from '@/lib/day';
import { MbaNotice } from './MbaNotice';
import { conversationsMba, listerEssaisMba, testMbaAgent, type ConversationMba, type EssaiMba } from '@/lib/api-mba';
import { Bouton } from '@/components/Bouton';
import { TESTID_CSM } from '@/lib/partage/cibles-console';

/**
 * Bac à sable : parler à l'agent comme un client, sans destinataire réel et sans l'allumer. Meta ne facture pas
 * les jetons consommés ici, c'est donc le seul moyen honnête de vérifier une configuration avant de l'exposer.
 *
 * Le `conversation_id` rendu par Meta est CONSERVÉ et renvoyé au message suivant : sans lui, chaque message
 * repartirait de zéro et on ne testerait jamais ce qui compte vraiment, le suivi d'un fil.
 *
 * Les essais sont gardés par le serveur (spec du 2026-12-04) et remontrés au retour sur l'onglet, sous la conversation
 * en cours : régler l'agent, c'est reposer la même question après un changement de consigne et comparer.
 */

interface Tour {
  role: 'client' | 'agent';
  texte: string;
  note?: string;
}

type Traduire = ReturnType<typeof useT>;

/** Ce que l'agent a fait d'autre que répondre : passer la main, ou se taire. */
function noteDe(t: Traduire, passage: string | null | undefined, sansReponse: string | null | undefined): string {
  return [
    passage ? t(`Passage à un humain : ${passage}`, `Handoff to a human: ${passage}`) : '',
    sansReponse ? t(`Pas de réponse : ${sansReponse}`, `No response: ${sansReponse}`) : '',
  ].filter((n) => n !== '').join(' · ');
}

function tourAgent(t: Traduire, reponse: string | null | undefined, note: string): Tour {
  return { role: 'agent', texte: reponse ?? t('(aucune réponse)', '(no response)'), ...(note !== '' ? { note } : {}) };
}

/** `noteTestid` : celui du fil par défaut ; l'historique a le sien, pour qu'un test du fil ne trouve jamais deux notes. */
function Bulle({ tour, noteTestid = 'mba-test-note' }: { tour: Tour; noteTestid?: string }) {
  return (
    <div className={`flex ${tour.role === 'client' ? 'justify-end' : 'justify-start'}`}>
      <div className={`max-w-[80%] rounded-carte px-3 py-2 text-sm ${tour.role === 'client' ? 'bg-brand-600 text-white' : 'bg-white text-ink-900'}`}>
        <p className="whitespace-pre-wrap">{tour.texte}</p>
        {tour.note !== undefined && <p className="mt-1 text-xs opacity-70" data-testid={noteTestid}>{tour.note}</p>}
      </div>
    </div>
  );
}

export function MbaTestPanel({ tenantId, phoneNumberId }: { tenantId: string; phoneNumberId: string }) {
  const t = useT();
  const [tours, setTours] = useState<Tour[]>([]);
  const [message, setMessage] = useState('');
  const [conversationId, setConversationId] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [essais, setEssais] = useState<EssaiMba[]>([]);

  /**
   * ⚠️ L'historique est une COMMODITÉ, jamais une condition : son échec (un 404 tant que l'API qui le sert n'est pas
   * déployée, la console partant avant elle) ne montre rien et ne touche pas au bandeau d'erreur de l'essai.
   */
  const recharger = useCallback(() => {
    void listerEssaisMba(tenantId, phoneNumberId).then(setEssais).catch(() => setEssais([]));
  }, [tenantId, phoneNumberId]);
  useEffect(recharger, [recharger]);

  async function envoyer(): Promise<void> {
    const texte = message.trim();
    if (texte === '') return;
    setMessage('');
    setErr('');
    setBusy(true);
    setTours((t0) => [...t0, { role: 'client', texte }]);
    try {
      const rep = await testMbaAgent(tenantId, phoneNumberId, texte, conversationId);
      if (rep.conversation_id) setConversationId(rep.conversation_id);
      setTours((t0) => [...t0, tourAgent(t, rep.agent_response, noteDe(t, rep.handoff_reason, rep.no_response_reason))]);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {err !== '' && <MbaNotice kind="error" testid="mba-test-error">{err}</MbaNotice>}
      {/* Mesuré le 2026-10-07 : quand un message interactif devrait partir, Meta ne rend ici que sa phrase
          d'accompagnement (« Veuillez consulter les détails ci-dessous »). Le dire, sinon on croirait qu'il ne marche pas. */}
      <p className="text-xs text-ink-500" data-testid="mba-test-messages-interactifs">
        {t(
          'Les messages interactifs (boutons, liste, formulaire…) ne s’affichent pas ici : seule leur phrase d’accompagnement apparaît. Essayez-les sur WhatsApp, depuis un numéro de la liste de l’agent.',
          'Interactive messages (buttons, list, form…) are not shown here: only their accompanying sentence appears. Try them on WhatsApp, from a number on the agent’s list.',
        )}
      </p>

      <section className={cardCls}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-ink-900">{t('Tester l’agent', 'Test the agent')}</h3>
            <p className="mt-1 text-xs leading-relaxed text-ink-500">
              {t(
                'Aucun message réel n’est envoyé, et l’agent n’a pas besoin d’être allumé. Vérifiez surtout qu’il refuse d’inventer ce qu’il ne sait pas.',
                'No real message is sent, and the agent does not need to be on. Above all, check that it refuses to make up what it does not know.',
              )}
            </p>
          </div>
          {tours.length > 0 && (
            <button
              className="shrink-0 text-xs font-medium text-ink-500 hover:text-ink-900 disabled:opacity-50"
              data-testid="mba-test-reset"
              // Pas pendant un envoi : la réponse arriverait dans un fil vidé, et la conversation partirait sans être rangée.
              disabled={busy}
              // Rien ne se perd : la conversation terminée est sur le serveur, et le rechargement la range dessous.
              onClick={() => { setTours([]); setConversationId(undefined); recharger(); }}
            >
              {t('Nouvelle conversation', 'New conversation')}
            </button>
          )}
        </div>

        <div className="mt-4 space-y-2 rounded-carte bg-ink-50 p-3" data-testid="mba-test-thread">
          {tours.length === 0 && (
            <p className="py-6 text-center text-sm text-ink-500">{t('Écrivez un message pour commencer.', 'Type a message to start.')}</p>
          )}
          {tours.map((tour, i) => <Bulle key={`${i}-${tour.texte.slice(0, 16)}`} tour={tour} />)}
        </div>

        <div className="mt-3 flex gap-2">
          <input
            className={inputCls}
            data-testid="mba-test-input"
            placeholder={t('Écrivez un message de test…', 'Type a test message…')}
            value={message}
            disabled={busy}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void envoyer(); }}
          />
          <Bouton enCours={busy}
            className="shrink-0"
            data-testid="mba-test-send"
            disabled={busy || message.trim() === ''}
            onClick={() => void envoyer()}
          >
            {busy ? t('…', '…') : t('Envoyer', 'Send')}
          </Bouton>
        </div>
      </section>

      <EssaisPrecedents conversations={conversationsMba(essais, conversationId)} />
    </div>
  );
}

/**
 * Les conversations d'essai précédentes, la plus récente d'abord. ⚠️ La RÉTENTION est dite à l'écran : un historique
 * qui s'efface sans prévenir fait croire à une perte. Écrite en clair, le build du navigateur ne partageant pas la
 * constante du serveur ; `tests/http-mba.test.ts` exige que ce texte suive `RETENTION_ESSAIS_JOURS`.
 */
function EssaisPrecedents({ conversations }: { conversations: ConversationMba[] }) {
  const t = useT();
  const { locale } = useLocale();
  if (conversations.length === 0) return null;
  return (
    <section className={cardCls} data-testid={TESTID_CSM.mbaEssais}>
      <h3 className="text-sm font-semibold text-ink-900">{t('Vos essais précédents', 'Your previous tries')}</h3>
      <p className="mt-1 text-xs leading-relaxed text-ink-500">
        {t(
          'Vos derniers échanges, gardés 14 jours et visibles par tous les administrateurs de l’espace.',
          'Your latest exchanges, kept for 14 days and visible to every admin of the workspace.',
        )}
      </p>
      <div className="mt-4 space-y-3">
        {conversations.map((c) => (
          // L'enveloppe porte la conversation que le CSM vient de jouer ; le bloc garde le nom que toutes partagent.
          <div key={c.cle} data-testid={TESTID_CSM.mbaEssai(c.cle)}>
            <div className="space-y-2 rounded-carte bg-ink-50 p-3" data-testid="mba-test-conversation">
              <p className="text-xs text-ink-500">{`${dayLabel(c.tours[0]!.createdAt, locale)} ${hourMin(c.tours[0]!.createdAt, locale)}`}</p>
              {c.tours.map((e) => (
                <div key={e.id} className="space-y-2">
                  <Bulle tour={{ role: 'client', texte: e.message }} />
                  <Bulle tour={tourAgent(t, e.reponse, noteDe(t, e.raisonPassage, e.raisonSansReponse))} noteTestid="mba-test-historique-note" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
