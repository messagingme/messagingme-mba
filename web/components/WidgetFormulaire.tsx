'use client';

import { useEffect, useState } from 'react';
import { useT } from '@/lib/i18n';
import { inputCls, cardCls } from '@/lib/ui';
import { Bouton } from '@/components/Bouton';
import { Field } from '@/components/Field';
import { WidgetApercu } from '@/components/WidgetApercu';
import { WidgetChat } from '@/components/WidgetChat';
import { getWorkflow, listFlows, type WorkflowSummary } from '@/lib/api';
import { formulaireAffichable } from '@/lib/partage/formulaire-du-site';
import { reglageSaisi, type SaisieWidget, type Widget } from '@/lib/widgets';
import {
  APPARENCE_STANDARD, COULEUR_PAR_DEFAUT, lireReglageDuChat, MAX_LIBELLE_WIDGET, MAX_NOM_WIDGET, MAX_PHRASE_WIDGET, POSITIONS_WIDGET,
  type OuvertureWidget, type PositionWidget, type ReglageDuChat,
} from '@/lib/partage/widgets';
import { NON_ENREGISTRE } from '@/lib/api-csm';

/**
 * Le formulaire d'un widget, à la création comme à la modification, avec l'APERÇU EN DIRECT de la bulle à côté.
 *
 * Les champs restent des chaînes tant qu'on tape (un nombre vide n'est pas zéro) ; la saisie typée n'est construite
 * qu'à l'envoi. Les bornes sont celles du serveur (`lib/partage/widgets.ts`), qui tranche de toute façon : l'écran guide, il
 * ne décide rien.
 */

/**
 * Le choix « qui répond », tel que l'écran le présente. `espace` est le `null` du serveur ; `mba` est « le répondeur
 * automatique » (lot 5 : l'agent de Meta, ou l'agent IA répondeur de l'espace ; la valeur en base ne change pas).
 */
type ChoixDevenir = 'espace' | 'mba' | 'scenario';

interface Brouillon {
  nom: string;
  phrase: string;
  devenir: ChoixDevenir;
  workflowId: string;
  couleur: string;
  position: PositionWidget;
  libelle: string;
  avatarUrl: string;
  actif: boolean;
  maxParHeure: string;
  ouvre: OuvertureWidget;
  chat: ReglageDuChat;
}

/**
 * Hors offre (`personnalisable` faux, spec Business), l'apparence du brouillon est la standard : l'aperçu montre la bulle
 * telle que le site la sert, et l'envoi des valeurs standard laisse intact ce que la ligne a enregistré (le serveur l'accepte
 * sans rien effacer).
 */
function brouillonDe(w: Widget | null, personnalisable: boolean): Brouillon {
  const a = personnalisable ? null : APPARENCE_STANDARD;
  return {
    nom: w?.nom ?? '',
    phrase: w?.phrase ?? '',
    devenir: w?.devenir === 'mba' || w?.devenir === 'scenario' ? w.devenir : 'espace',
    workflowId: w?.workflowId ?? '',
    couleur: a?.couleur ?? w?.couleur ?? COULEUR_PAR_DEFAUT,
    position: a?.position ?? w?.position ?? 'bas_droite',
    libelle: a ? '' : (w?.libelle ?? ''),
    avatarUrl: a ? '' : (w?.avatarUrl ?? ''),
    actif: w?.actif ?? true,
    maxParHeure: w?.maxParHeure === null || w?.maxParHeure === undefined ? '' : String(w.maxParHeure),
    ouvre: w?.chat?.ouvre ?? 'whatsapp',
    chat: w?.chat?.reglage ?? lireReglageDuChat(null),
  };
}

/** `chat` : l'espace peut ouvrir le chat sur son site ; sinon rien n'en part, le serveur le refuserait par son nom. */
function saisieDe(b: Brouillon, chat: boolean, phraseSansWhatsapp: string): SaisieWidget {
  const plafond = b.maxParHeure.trim();
  return {
    ...(chat ? { ouvre: b.ouvre, chat: reglageSaisi(b.chat) } : {}),
    nom: b.nom.trim(),
    // Le message pré-rempli désigne le widget jusque dans le chat. Sans WhatsApp personne ne le lit, et l'écran ne le demande pas :
    // il en part un quand même, que rien d'autre ne contient.
    phrase: b.phrase.trim() || phraseSansWhatsapp,
    devenir: b.devenir === 'espace' ? null : b.devenir,
    workflowId: b.devenir === 'scenario' && b.workflowId !== '' ? b.workflowId : null,
    couleur: b.couleur,
    position: b.position,
    libelle: b.libelle.trim() === '' ? null : b.libelle.trim(),
    avatarUrl: b.avatarUrl.trim() === '' ? null : b.avatarUrl.trim(),
    actif: b.actif,
    // Le champ est `type="number"` : le navigateur rend une chaîne vide pour ce qui n'est pas un nombre, jamais `NaN`
    // (qui partirait en `null` dans le JSON, donc effacerait le plafond sans le dire). Un décimal part tel quel, et
    // le serveur dit qu'il attend un entier.
    maxParHeure: plafond === '' ? null : Number(plafond),
  };
}

export function WidgetFormulaire({ tenantId, initial, scenarios, personnalisable, chat = false, whatsapp = false, repondeur = true, agence = null, badge, enCours, onAnnuler, onEnregistrer }: {
  tenantId: string;
  /** null = un widget neuf. */
  initial: Widget | null;
  /** Le Live Chat est-il permis à cet espace ? Le serveur le dit (`listerWidgets`) ; sinon l'écran n'en montre rien. */
  chat?: boolean;
  /** Un numéro WhatsApp est-il relié à cet espace ? Sinon le Live Chat ne peut pas porter son icône. */
  whatsapp?: boolean;
  /** « Qui répond » se choisit-il ? Pas en Free, où l'on répond depuis Claude ou par l'API (2026-12-24). */
  repondeur?: boolean;
  /** L'offre ouvre-t-elle `widget_personnalise` (Business, Entreprise) ? Sinon l'apparence est grisée, standard. */
  personnalisable: boolean;
  /** L'agence qui tient la formule de l'espace (0367) : ni offre nommée ni lien vers les offres. */
  agence?: string | null;
  /** Le nom que l'offre écrit sous la bulle (`nomSousLeWidget`). */
  badge: string | null;
  scenarios: WorkflowSummary[];
  enCours: boolean;
  onAnnuler: () => void;
  onEnregistrer: (saisie: SaisieWidget) => void | Promise<void>;
}) {
  const t = useT();
  const [b, setB] = useState<Brouillon>(() => brouillonDe(initial, personnalisable));
  const [modifie, setModifie] = useState(false);
  const maj = (p: Partial<Brouillon>): void => { setModifie(true); setB((courant) => ({ ...courant, ...p })); };

  const libellesPositions: Record<PositionWidget, string> = {
    bas_droite: t('En bas à droite', 'Bottom right'),
    bas_gauche: t('En bas à gauche', 'Bottom left'),
    haut_droite: t('En haut à droite', 'Top right'),
    haut_gauche: t('En haut à gauche', 'Top left'),
  };
  // Un widget devenu inerte : son scénario a été supprimé. Le formulaire le dit à côté du choix, sans l'imposer :
  // laissé tel quel, le devenir ne part pas dans la modification (`ecartsDeSaisie`), et le reste s'enregistre.
  const scenarioSupprime = initial?.scenarioSupprime === true && b.devenir === 'scenario' && b.workflowId === '';
  const site = chat && b.ouvre === 'site';
  // Le troisième choix. Le numéro délié, il ne se montre plus et l'icône non plus, mais le réglage reste celui d'avant.
  const icone = site && whatsapp && b.chat.whatsapp;
  const ouvrirLeChat = (avecIcone: boolean): void => maj({ ouvre: 'site', chat: { ...b.chat, whatsapp: avecIcone } });
  // Le chat sans WhatsApp : rien n'y mène à WhatsApp, donc aucun message pré-rempli à écrire.
  const sansWhatsapp = site && !icone;
  const pret = b.nom.trim() !== '' && (sansWhatsapp || b.phrase.trim() !== '')
    && (b.devenir !== 'scenario' || b.workflowId !== '' || scenarioSupprime);

  // Le scénario choisi contient-il un formulaire que le chat ne sait pas afficher ? La liste ne porte pas les blocs.
  const [formulaire, setFormulaire] = useState(false);
  const scenario = site && b.devenir === 'scenario' ? b.workflowId : '';
  useEffect(() => {
    let vivant = true;
    setFormulaire(false);
    if (scenario !== '') {
      Promise.all([getWorkflow(tenantId, scenario), listFlows(tenantId)]).then(
        ([{ workflow }, { flows }]) => {
          const affiches = new Set((flows ?? []).filter(formulaireAffichable).map((f) => f.id));
          if (vivant) setFormulaire((workflow?.graph?.nodes ?? []).some((n) => n.type === 'flow' && !affiches.has(String(n.data.flowId))));
        },
        () => { /* l'avertissement manque, rien d'autre : l'enregistrement est jugé par le serveur */ },
      );
    }
    return () => { vivant = false; };
  }, [tenantId, scenario]);

  function envoyer(): void {
    if (pret) void onEnregistrer(saisieDe(b, chat, t('Live Chat, réf. ', 'Live Chat, ref. ') + crypto.randomUUID().slice(0, 8)));
  }

  return (
    <form
      className={`${cardCls} grid gap-6 lg:grid-cols-2`}
      onSubmit={(e) => { e.preventDefault(); envoyer(); }}
      data-testid="widget-formulaire"
      {...(modifie ? { [NON_ENREGISTRE]: 'oui' } : {})}
    >
      <div>
        <h2 className="text-base font-semibold text-ink-900">
          {initial ? t('Modifier le widget', 'Edit the widget') : t('Nouveau widget', 'New widget')}
        </h2>

        <Field label={t('Nom', 'Name')}>
          <input
            value={b.nom}
            onChange={(e) => maj({ nom: e.target.value })}
            maxLength={MAX_NOM_WIDGET}
            placeholder={t('Site vitrine, blog, page tarifs', 'Website, blog, pricing page')}
            className={inputCls}
            data-testid="widget-nom"
          />
        </Field>
        <p className="mt-1 text-xs text-ink-500">{t('Pour vous y retrouver : le visiteur ne le voit pas.', 'For you to find your way: visitors do not see it.')}</p>

        {chat && (
          <fieldset className="mt-4">
            <legend className="mb-1 block text-sm font-medium text-ink-900">{t('Quand on clique sur la bulle', 'When someone clicks the bubble')}</legend>
            <div className="space-y-1.5 text-sm text-ink-900">
              <label className="flex items-center gap-2">
                <input type="radio" name="ouvre" checked={!site} onChange={() => maj({ ouvre: 'whatsapp' })} data-testid="widget-ouvre-whatsapp" />
                {t('Ouvrir WhatsApp', 'Open WhatsApp')}
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name="ouvre" checked={site && !icone} onChange={() => ouvrirLeChat(false)} data-testid="widget-ouvre-site" />
                {t('Ouvrir le Live Chat', 'Open the Live Chat')}
              </label>
              {whatsapp && (
                <label className="flex items-start gap-2">
                  <input type="radio" name="ouvre" checked={icone} onChange={() => ouvrirLeChat(true)} className="mt-0.5" data-testid="widget-ouvre-site-whatsapp" />
                  <span>
                    {t('Ouvrir le Live Chat, avec une icône WhatsApp', 'Open the Live Chat, with a WhatsApp icon')}
                    <span className="block text-xs text-ink-500">
                      {t('Le visiteur commence sur votre site et continue sur WhatsApp quand il veut.', 'Visitors start on your website and continue on WhatsApp whenever they want.')}
                    </span>
                  </span>
                </label>
              )}
            </div>
          </fieldset>
        )}
        {site && <WidgetChat reglage={b.chat} onChange={(r) => maj({ chat: r })} />}

        {!sansWhatsapp && (
        <>
        <Field label={t('Message pré-rempli', 'Pre-filled message')}>
          <textarea
            value={b.phrase}
            onChange={(e) => maj({ phrase: e.target.value })}
            maxLength={MAX_PHRASE_WIDGET}
            rows={2}
            placeholder={t('Bonjour, je viens de votre site', 'Hello, I come from your website')}
            className={inputCls}
            data-testid="widget-phrase"
          />
        </Field>
        <p className="mt-1 text-xs text-ink-500">
          {icone && `${t('Il sert au visiteur qui touche l’icône WhatsApp avant d’avoir écrit dans le Live Chat.', 'It is used when a visitor taps the WhatsApp icon before writing in the Live Chat.')} `}
          {t(
            'Le message déjà écrit quand WhatsApp s’ouvre. C’est lui qui dit par quel widget la conversation est arrivée : il doit être propre à ce widget, et ne pas ressembler à un message ordinaire.',
            'The message already typed when WhatsApp opens. It tells which widget the conversation came from: it must be unique to this widget, and not look like an ordinary message.',
          )}
          {' '}<span className="tabular-nums">{b.phrase.trim().length}/{MAX_PHRASE_WIDGET}</span>
        </p>
        </>
        )}

        {repondeur && <fieldset className="mt-4">
          <legend className="mb-1 block text-sm font-medium text-ink-900">{t('Qui répond', 'Who answers')}</legend>
          <div className="space-y-1.5 text-sm text-ink-900">
            <label className="flex items-center gap-2">
              <input type="radio" name="devenir" checked={b.devenir === 'espace'} onChange={() => maj({ devenir: 'espace' })} data-testid="widget-devenir-espace" />
              {t('Comme les autres conversations (le réglage de l’espace)', 'Like other conversations (the workspace setting)')}
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="devenir" checked={b.devenir === 'mba'} onChange={() => maj({ devenir: 'mba' })} data-testid="widget-devenir-mba" />
              {t('Le répondeur automatique', 'The automatic responder')}
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="devenir" checked={b.devenir === 'scenario'} onChange={() => maj({ devenir: 'scenario' })} data-testid="widget-devenir-scenario" />
              {t('Un scénario', 'A scenario')}
            </label>
            {b.devenir === 'scenario' && (
              <div className="pl-6">
                <select
                  value={b.workflowId}
                  onChange={(e) => maj({ workflowId: e.target.value })}
                  className={inputCls}
                  data-testid="widget-scenario"
                >
                  <option value="">{t('Choisir un scénario', 'Choose a scenario')}</option>
                  {scenarios.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                {scenarioSupprime && (
                  <p className="mt-1 text-xs text-danger-700" data-testid="widget-scenario-supprime">
                    {t('Scénario supprimé : ce widget ne démarre plus rien. Choisissez-en un autre.', 'Scenario deleted: this widget no longer starts anything. Choose another one.')}
                  </p>
                )}
                {formulaire && (
                  <p className="mt-1 text-xs text-alerte-800" data-testid="widget-chat-formulaire">
                    {t('Ce scénario contient un formulaire que le Live Chat ne sait pas afficher (écrit en JSON, créé dans WhatsApp Manager ou pas publié) : votre équipe prend alors la conversation.', 'This scenario contains a form the Live Chat cannot show (written in JSON, created in WhatsApp Manager or not published): your team then takes over the conversation.')}
                  </p>
                )}
              </div>
            )}
            {/* Le choix grisé « Un agent IA (à venir) » a disparu (lot 5) : un agent IA répond désormais par le répondeur
                de l'espace (« Le répondeur automatique », ou le réglage de l'espace), et le serveur refuse `agent`. */}
          </div>
        </fieldset>}

        {!personnalisable && agence !== null && (
          <p className="mt-4 text-xs text-ink-500" data-testid="widget-apparence-agence">
            {t(`Pas dans votre formule. Voyez avec ${agence}.`, `Not in your plan. Ask ${agence}.`)}
          </p>
        )}
        {!personnalisable && agence === null && (
          <p className="mt-4 text-xs text-ink-500" data-testid="widget-apparence-business">
            {t('Couleur, position, libellé et avatar : personnalisables en Business.', 'Colour, position, label and avatar: customisable with Business.')}{' '}
            <a href="/offre" className="font-medium text-brand-600 underline underline-offset-2">{t('Voir les offres', 'See the plans')}</a>
          </p>
        )}
        <fieldset disabled={!personnalisable} className="contents">
        <div className="mt-4 grid gap-x-4 sm:grid-cols-2">
          <Field label={t('Couleur de la bulle', 'Bubble colour')}>
            <input
              type="color"
              value={b.couleur}
              onChange={(e) => maj({ couleur: e.target.value })}
              className="h-10 w-full cursor-pointer rounded-controle border border-ink-300 bg-white px-1 disabled:cursor-not-allowed disabled:opacity-50"
              data-testid="widget-couleur"
            />
          </Field>
          <Field label={t('Position', 'Position')}>
            <select
              value={b.position}
              onChange={(e) => {
                const p = POSITIONS_WIDGET.find((x) => x === e.target.value);
                if (p) maj({ position: p });
              }}
              className={inputCls}
              data-testid="widget-position"
            >
              {POSITIONS_WIDGET.map((p) => <option key={p} value={p}>{libellesPositions[p]}</option>)}
            </select>
          </Field>
        </div>

        <Field label={t('Libellé à côté de la bulle (facultatif)', 'Label next to the bubble (optional)')}>
          <input
            value={b.libelle}
            onChange={(e) => maj({ libelle: e.target.value })}
            maxLength={MAX_LIBELLE_WIDGET}
            placeholder={t('Une question ?', 'A question?')}
            className={inputCls}
            data-testid="widget-libelle"
          />
        </Field>
        <Field label={t('Avatar (facultatif)', 'Avatar (optional)')}>
          <input
            value={b.avatarUrl}
            onChange={(e) => maj({ avatarUrl: e.target.value })}
            placeholder="https://"
            className={inputCls}
            data-testid="widget-avatar"
          />
        </Field>
        <p className="mt-1 text-xs text-ink-500">{t('L’adresse d’une image, en https.', 'The address of an image, over https.')}</p>
        </fieldset>

        <Field label={t('Démarrages par heure au plus (facultatif)', 'Starts per hour at most (optional)')}>
          <input
            type="number"
            min={1}
            value={b.maxParHeure}
            onChange={(e) => maj({ maxParHeure: e.target.value })}
            placeholder={t('Le plafond de la plateforme', 'The platform limit')}
            className={inputCls}
            data-testid="widget-plafond"
          />
        </Field>
        <p className="mt-1 text-xs text-ink-500">
          {site
            ? t(
              'Votre site est public : n’importe qui peut y écrire en rafale. Ce plafond borne les scénarios démarrés par ce widget.',
              'Your website is public: anyone can write there repeatedly. This limit caps the scenarios started by this widget.',
            )
            : t(
              'La phrase est publique : n’importe qui peut l’envoyer en rafale. Ce plafond borne les scénarios démarrés par ce widget.',
              'The message is public: anyone can send it repeatedly. This limit caps the scenarios started by this widget.',
            )}
        </p>

        <label className="mt-4 flex items-center gap-2 text-sm text-ink-900">
          <input type="checkbox" checked={b.actif} onChange={(e) => maj({ actif: e.target.checked })} className="h-4 w-4 rounded-controle border-ink-300" data-testid="widget-actif" />
          {t('Widget actif (éteint, la bulle disparaît du site sans retirer la balise)', 'Widget on (off, the bubble disappears from the site without removing the tag)')}
        </label>

        <div className="mt-5 flex justify-end gap-2">
          <Bouton type="button" variante="secondaire" onClick={onAnnuler} disabled={enCours}>{t('Annuler', 'Cancel')}</Bouton>
          <Bouton type="submit" enCours={enCours} disabled={enCours || !pret} data-testid="widget-enregistrer">
            {initial ? t('Enregistrer', 'Save') : t('Créer le widget', 'Create the widget')}
          </Bouton>
        </div>
      </div>

      <div>
        <p className="mb-2 text-sm font-medium text-ink-900">{t('Aperçu', 'Preview')}</p>
        <WidgetApercu
          couleur={b.couleur}
          position={b.position}
          libelle={b.libelle.trim() === '' ? null : b.libelle.trim()}
          avatarUrl={b.avatarUrl.trim().startsWith('https://') ? b.avatarUrl.trim() : null}
          badge={initial?.badge === false ? null : badge}
          chat={site ? { ...reglageSaisi(b.chat), whatsapp: icone } : null}
        />
        <p className="mt-2 text-xs text-ink-500">
          {site
            ? t(
              'La bulle ouvre le Live Chat sur votre site, au téléphone comme à l’ordinateur. La conversation arrive dans votre Inbox.',
              'The bubble opens the Live Chat on your website, on phones and computers alike. The conversation lands in your Inbox.',
            )
            : t(
              'Sur un téléphone, la bulle ouvre WhatsApp avec le message déjà écrit. Sur un ordinateur, elle montre un QR code à scanner.',
              'On a phone, the bubble opens WhatsApp with the message already typed. On a computer, it shows a QR code to scan.',
            )}
        </p>
      </div>
    </form>
  );
}
