'use client';

import { Field } from '@/components/Field';
import { useT } from '@/lib/i18n';
import { MAX_ACCUEIL_CHAT, MAX_NOM_CHAT, MAX_PHRASE_CHAT, MAX_PHRASES_CHAT, type ReglageDuChat } from '@/lib/partage/widgets';
import { inputCls } from '@/lib/ui';

/**
 * Le réglage du Live Chat, dans le formulaire d'un widget dont la bulle l'ouvre. Il dit d'abord ce qui change avec WhatsApp :
 * personne n'est identifié. Rien n'est bloqué pour autant, c'est le client qui sait ce que rendent ses appels.
 */
export function WidgetChat({ reglage: r, onChange }: { reglage: ReglageDuChat; onChange: (r: ReglageDuChat) => void }) {
  const t = useT();
  const maj = (p: Partial<ReglageDuChat>): void => onChange({ ...r, ...p });
  const rangs = Array.from({ length: MAX_PHRASES_CHAT }, (_, i) => i);

  return (
    <div data-testid="widget-chat">
      <p className="mt-3 rounded-controle bg-alerte-50 px-3 py-2 text-sm text-alerte-800">
        {t(
          'Sur votre site, personne n’est identifié : ce qu’un visiteur écrit ne prouve pas qui il est. Un appel à vos outils qui utilise le numéro du contact ne part donc pas.',
          'On your website, nobody is identified: what a visitor writes does not prove who they are. A call to your tools that uses the contact’s number is therefore not made.',
        )}
      </p>
      <Field label={t('Nom affiché en haut du Live Chat', 'Name shown at the top of the Live Chat')}>
        <input
          value={r.nom ?? ''}
          onChange={(e) => maj({ nom: e.target.value })}
          maxLength={MAX_NOM_CHAT}
          placeholder={t('Le nom de votre marque', 'Your brand name')}
          className={inputCls}
          data-testid="widget-chat-nom"
        />
      </Field>
      <Field label={t('Message d’accueil', 'Welcome message')}>
        <textarea
          value={r.accueil ?? ''}
          onChange={(e) => maj({ accueil: e.target.value })}
          maxLength={MAX_ACCUEIL_CHAT}
          rows={2}
          placeholder={t('Bonjour, comment pouvons-nous vous aider ?', 'Hello, how can we help you?')}
          className={inputCls}
          data-testid="widget-chat-accueil"
        />
      </Field>
      <Field label={t(`Phrases proposées (${MAX_PHRASES_CHAT} au plus)`, `Suggested messages (${MAX_PHRASES_CHAT} at most)`)}>
        <div className="grid gap-2 sm:grid-cols-3">
          {rangs.map((i) => (
            <input
              key={i}
              value={r.phrases[i] ?? ''}
              onChange={(e) => maj({ phrases: rangs.map((j) => (j === i ? e.target.value : (r.phrases[j] ?? ''))) })}
              maxLength={MAX_PHRASE_CHAT}
              aria-label={t(`Phrase proposée ${i + 1}`, `Suggested message ${i + 1}`)}
              placeholder={i === 0 ? t('Un devis', 'A quote') : undefined}
              className={inputCls}
              data-testid={`widget-chat-phrase-${i + 1}`}
            />
          ))}
        </div>
      </Field>
      <p className="mt-1 text-xs text-ink-500">
        {t(
          'Le visiteur en touche une au lieu d’écrire. Si le widget démarre un scénario qui commence par un message, ce message remplace l’accueil et les phrases.',
          'The visitor taps one instead of writing. If the widget starts a scenario that begins with a message, that message replaces the welcome message and these suggestions.',
        )}
      </p>
      <Field label={t('Lien vers votre confidentialité (facultatif)', 'Link to your privacy page (optional)')}>
        <input
          value={r.confidentialite ?? ''}
          onChange={(e) => maj({ confidentialite: e.target.value })}
          placeholder="https://"
          className={inputCls}
          data-testid="widget-chat-confidentialite"
        />
      </Field>
      <label className="mt-4 flex items-center gap-2 text-sm text-ink-900">
        <input type="checkbox" checked={r.whatsapp} onChange={(e) => maj({ whatsapp: e.target.checked })} className="h-4 w-4 rounded-controle border-ink-300" data-testid="widget-chat-whatsapp" />
        {t('Proposer aussi WhatsApp', 'Offer WhatsApp too')}
      </label>
      <p className="mt-1 text-xs text-ink-500">
        {t('Un lien sous le Live Chat, si un numéro WhatsApp est relié à cet espace.', 'A link below the Live Chat, if a WhatsApp number is linked to this workspace.')}
      </p>
    </div>
  );
}
