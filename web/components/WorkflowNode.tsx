'use client';

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Handle, Position, BaseEdge, EdgeLabelRenderer, getBezierPath, useEdges, useUpdateNodeInternals,
  type NodeProps, type EdgeProps, type NodeTypes, type EdgeTypes,
} from '@xyflow/react';
import type { TemplateSummary, UserFieldDef, WorkflowNodeType } from '@/lib/api';
import { morceauxDuMessage } from '@/lib/apercu-bloc';
import { lireSourcesDuBloc } from '@/lib/variables-bloc-template';
import { labelForSource } from '@/components/TemplateBodyField';
import { useLocale, useT } from '@/lib/i18n';
import { AGENT_SORTIES_RESERVEES, nodeMetaOf } from '@/lib/nodeMeta';
import { famillesDeCondition, nomDeFamille, poigneeDeFamille, SORTIE_SINON } from '@/lib/condition-familles';
import { carouselOutputs } from '@/lib/carousel-outputs';
import { SORTIE_LIBRE, SORTIE_PAS_DE_REPONSE, sortieEcriteANommer } from '@/lib/workflow-sorties';
import { SORTIE_FICHIER } from '@/lib/partage/question-piece';
import { SORTIE_FORMULAIRE_REMPLI } from '@/lib/partage/sorties-formulaire';
import { SORTIE_ENSUITE } from '@/lib/partage/sortie-ensuite';
import { SORTIE_NON_LIVRE } from '@/lib/partage/sortie-non-livre';
import { handleClicLien } from '@/lib/partage/sortie-clic-lien';
import { champsAVider, etiquettesARetirer, sousActions } from '@/lib/partage/actions-bloc';
import { reglageSheets } from '@/lib/partage/action-sheets';
import { ouvreUneSortie } from '@/lib/rcs-boutons';
import { sortiesDuBloc, type EmailRecipientData } from '@/lib/workflow-canevas';
import { brand, ink } from '@/lib/couleurs';
import { Icone, type NomIcone } from '@/components/Icone';
import { genreDeLAdresse } from '@/lib/champ-fichier';
import { estPremierBlocVerrouille } from '@/lib/partage/premier-bloc';

/**
 * Ce qui est DESSINÉ sur le canevas : la carte d'un bloc et la flèche entre deux blocs.
 *
 * Sorti de `WorkflowBuilder.tsx` le 2026-09-01 (lot 7). Ces deux composants ne parlent au builder que par les
 * props de React Flow et par des `CustomEvent` sur `window` (`wf-node-delete`, `wf-edge-insert`...) : ils ne
 * partagent aucun état avec lui, c'est ce qui rend l'extraction sûre. Le contrat des événements est LE point
 * de couplage restant, il est décrit à chaque `dispatchEvent` ci-dessous et écouté dans le builder.
 */

function summaryOf(data: Record<string, unknown>, t: (fr: string, en?: string) => string): string {
  const wfType = data.wfType as WorkflowNodeType;
  if (wfType === 'template') return (data.templateName as string) || t('choisir un template…', 'choose a template…');
  if (wfType === 'quick_message') return (data.body as string)?.trim() || t('message + réponses rapides…', 'message + quick replies…');
  if (wfType === 'rcs_message') return (data.text as string)?.trim() || t('écrire le message RCS…', 'write the RCS message…');
  if (wfType === 'flow') return (data.flowName as string) || t('choisir un formulaire…', 'choose a form…');
  if (wfType === 'question') {
    const q = (data.body as string)?.trim() ?? '';
    if (q === '') return t('écrire la question…', 'write the question…');
    const n = Array.isArray(data.rows) ? (data.rows as Array<{ title?: string }>).filter((r) => (r?.title ?? '').trim() !== '').length : 0;
    return n === 0 ? q : `${q} (${n} ${t('choix', 'choices')})`;
  }
  if (wfType === 'tag') return (data.tag as string) ? `+ ${data.tag as string}` : t('choisir une étiquette…', 'choose a tag…');
  if (wfType === 'field') {
    const label = data.fieldLabel as string;
    if (!label) return t('choisir un champ…', 'choose a field…');
    return data.valueKind === 'now' ? `${label} = ${t('maintenant', 'now')}` : `${label} = ${(data.value as string) || '…'}`;
  }
  if (wfType === 'action') {
    // Une ligne par action du bloc (`sousActions`), jointes par « · ».
    const resume = (sa: Record<string, unknown>): string => {
      const kind = sa.actionKind as string;
      const tag = (sa.tag as string) ?? '';
      const label = (sa.fieldLabel as string) ?? '';
      if (kind === 'add_tag') return tag ? `+ ${tag}` : t('ajouter une étiquette…', 'add a tag…');
      if (kind === 'remove_tag') {
        const liste = etiquettesARetirer(sa);
        return liste.length > 0 ? liste.map((x) => `− ${x}`).join(', ') : t('retirer des étiquettes…', 'remove tags…');
      }
      if (kind === 'set_field') return !label ? t('mettre à jour un champ…', 'update a field…') : sa.valueKind === 'now' ? `${label} = ${t('maintenant', 'now')}` : `${label} = ${(sa.value as string) || '…'}`;
      if (kind === 'clear_field') {
        // Un bloc d'avant porte un libellé seul (`fieldLabel`) ; la liste, des paires clé et libellé.
        const champs = Array.isArray(sa.champs) ? champsAVider(sa).map((c) => c.label || c.key) : label ? [label] : [];
        if (champs.length === 0) return t('vider des champs…', 'clear fields…');
        return `${champs.join(', ')} ${champs.length > 1 ? t('(vidés)', '(cleared)') : t('(vidé)', '(cleared)')}`;
      }
      if (kind === 'set_optin') return t('passer en opt-in', 'mark as opted in');
      if (kind === 'set_optout') return t('passer en opt-out', 'mark as opted out');
      if (kind === 'google_sheets') {
        const r = reglageSheets(sa);
        return r ? `Google Sheets : ${r.spreadsheetNom ?? r.spreadsheetId} › ${r.onglet}` : t('écrire dans Google Sheets…', 'write to Google Sheets…');
      }
      return t('choisir une action…', 'choose an action…');
    };
    return sousActions(data).map(resume).join(' · ');
  }
  if (wfType === 'wait') {
    // Même lecture défensive du mode que le serveur (`waitMode`) et que le panneau : un bloc d'avant le
    // 2026-09-08 n'a pas ce champ et reste un délai.
    const mode = String(data.waitMode ?? 'delai');
    if (mode === 'heures_ouvrees') return t('jusqu’aux heures ouvrées', 'until business hours');
    if (mode === 'date') {
      // La date est montrée TELLE QU'ELLE EST SAISIE (format ISO) : elle se lit pareil en français et en
      // anglais, là où « 09/10 » voudrait dire deux jours différents selon la langue du lecteur.
      const brut = String(data.waitDate ?? '').trim();
      return brut === '' ? t('date à choisir…', 'set a date…') : `${t('jusqu’au', 'until')} ${brut.replace('T', ' ')}`;
    }
    const n = Number(data.delay ?? 0);
    const u = String(data.unit ?? 'hours');
    if (!Number.isFinite(n) || n <= 0) return t('durée à choisir…', 'set a duration…');
    const lib = u === 'seconds' ? t('s', 's') : u === 'minutes' ? t('min', 'min') : u === 'days' ? t('j', 'd') : t('h', 'h');
    return `${t('attendre', 'wait')} ${n} ${lib}`;
  }
  if (wfType === 'condition') {
    // Un bloc à familles (RC5) : leurs noms sont déjà sur ses sorties, juste en dessous ; on en dit le nombre.
    if (Array.isArray(data.familles)) {
      const nf = famillesDeCondition(data).length;
      return nf === 1 ? t('1 famille, puis Sinon', '1 group, then Otherwise') : t(`${nf} familles, puis Sinon`, `${nf} groups, then Otherwise`);
    }
    const n = Array.isArray(data.clauses) ? data.clauses.length : 0;
    if (n === 0) return t('définir une condition…', 'set a condition…');
    const m = data.match === 'any' ? t('au moins une', 'at least one') : t('toutes', 'all');
    return n === 1 ? t(`${m} de 1 condition`, `${m} of 1 condition`) : t(`${m} de ${n} conditions`, `${m} of ${n} conditions`);
  }
  if (wfType === 'email') {
    // Lit les DEUX formes de `data.to` (objet avant le 2026-08-25, liste depuis) : un ancien bloc afficherait
    // sinon « configurer l'envoi » alors qu'il envoie parfaitement.
    const dests: EmailRecipientData[] = Array.isArray(data.to)
      ? (data.to as EmailRecipientData[])
      : [(data.to as EmailRecipientData | undefined) ?? {}];
    const lisibles = dests
      .map((r) => (r.kind === 'field' ? (r.field ? `{{${r.field}}}` : '') : (r.value ?? '')))
      .filter((x) => x !== '');
    if (!data.emailAccountId || !data.templateId || lisibles.length === 0) return t('configurer l’envoi…', 'configure the send…');
    // Au-delà d'un destinataire, on nomme le 1er (celui du « À ») et on compte les autres : trois adresses
    // entières déborderaient de la carte du bloc.
    const reste = lisibles.length - 1;
    return reste === 0
      ? `${t('Mail vers', 'Email to')} ${lisibles[0]}`
      : `${t('Mail vers', 'Email to')} ${lisibles[0]} +${reste}`;
  }
  if (wfType === 'agent') {
    const label = String(data.agentLabel ?? '').trim();
    return label === '' ? t('choisir un agent IA…', 'choose an AI agent…') : label;
  }
  if (wfType === 'aller_a') {
    // La cible telle qu'elle a été choisie (« Menu principal, Question 2 »), sinon son code collé.
    const libelle = String(data.cibleLibelle ?? '').trim();
    const cible = String(data.cible ?? '').trim();
    return libelle !== '' ? `→ ${libelle}` : cible !== '' ? `→ ${cible}` : t('choisir le bloc où aller…', 'choose the block to go to…');
  }
  // Les trois blocs qui travaillent sur les champs tombaient sur le texte du bloc « Assigner » (« la conversation
  // arrive en inbox »), faux sur la toile et sur chaque capture de l'aide (fiches par bloc, lot 3).
  if (wfType === 'http') {
    const label = String(data.requeteLabel ?? '').trim();
    return label === '' ? t('choisir un appel…', 'choose a call…') : label;
  }
  if (wfType === 'js') {
    const source = String(data.champSource ?? '').trim();
    const cible = String(data.champCible ?? '').trim();
    if (source === '' || cible === '') return t('transformer un champ…', 'transform a field…');
    return `${source === 'now' ? t('maintenant', 'now') : source} → ${cible}`;
  }
  if (wfType === 'extraire') {
    const n = Array.isArray(data.lignes) ? data.lignes.length : 0;
    if (n === 0) return t('ranger des valeurs…', 'store values…');
    return n === 1 ? t('1 valeur rangée', '1 value stored') : t(`${n} valeurs rangées`, `${n} values stored`);
  }
  // RC6 : l'agent de Meta prend le contact et répond à son dernier message ; le parcours s'arrête là.
  if (wfType === 'vers_mba') return t('l’agent de Meta prend la conversation', 'Meta’s agent takes the conversation');
  // MBA : pré-câblage inerte, le sous-titre le rappelle (le bloc ne fait rien tant que MBA n'est pas actif).
  return t('la conversation arrive en inbox', 'the conversation lands in the inbox');
}

/**
 * Templates À JOUR, servis aux blocs pour dessiner l'aperçu du message.
 *
 * Pourquoi un contexte et pas les données du bloc : l'aperçu a besoin des IMAGES des cartes, et leurs URL
 * Meta EXPIRENT. Les écrire dans le graphe (que `fromRF` sérialise tel quel) donnerait des vignettes mortes
 * au bout de quelques heures. Le graphe ne garde donc que ce qui est stable (nom des sorties, libellés), et
 * le visuel est relu à chaque affichage.
 */
export const TemplatesCtx = createContext<TemplateSummary[]>([]);

/**
 * L'état chez Meta des templates écrits depuis un bloc (menu « Scénario », lot 3), par `nom|langue` : la pastille « En
 * validation chez Meta » ou « Refusé » sur le bloc. Un contexte pour la même raison que `TemplatesCtx` : un état qui
 * change sans que le graphe change n'a rien à faire dans `data`.
 */
export const ModelesDeBlocCtx = createContext<ReadonlyMap<string, { etat: string; raison: string | null }>>(new Map());

/**
 * « TESTER LE SCÉNARIO À PARTIR DE CE BLOC » : le rappel que le bouton lecture appelle. `null` quand l'hôte
 * ne propose pas de test (le constructeur monté depuis une campagne, par exemple), et le bouton disparaît
 * alors au lieu de mener nulle part.
 *
 * ⚠️ UN CONTEXTE ET NON UNE PROPRIÉTÉ DE `data`, pour la MÊME raison que `TemplatesCtx` juste au-dessus :
 * `data` est sérialisé tel quel par `fromRF` et part au serveur à chaque enregistrement. Y glisser une
 * fonction la ferait voyager dans le graphe, où elle n'a rien à faire.
 */
export const TestDepuisBlocCtx = createContext<((nodeId: string) => void) | null>(null);

/**
 * L'APERÇU DES MESSAGES SUR LE CANEVAS (Julien, 2026-11-20) : « Messages en entier », l'interrupteur de la barre du
 * builder qui déplie tous les blocs, et les champs de l'espace, pour nommer les variables d'un template par ce qu'elles
 * envoient. Un contexte pour la même raison que `TemplatesCtx` : rien de cela n'a à voyager dans le graphe.
 */
export const ApercuBlocCtx = createContext<{ enEntier: boolean; champs: UserFieldDef[] }>({ enEntier: false, champs: [] });

/**
 * « MODIFIER » SUR LE MESSAGE DÉPLIÉ D'UN BLOC TEMPLATE (Julien, 2026-11-20) : le même geste que « Modifier ce template »
 * du panneau de droite (`ouvrirFormulaireDuBloc(bloc, 'modifier')`), là où l'œil lit le message. `null` : le builder
 * ne sait pas écrire de template (aucun scénario enregistré), aucun bouton. Un contexte pour la même raison que
 * `TestDepuisBlocCtx` : une fonction n'a rien à faire dans le graphe.
 */
export const ModifierModeleCtx = createContext<((nodeId: string) => void) | null>(null);

/**
 * Le texte d'un message dans son bloc : coupé à `lignes` lignes, avec « Voir tout » quand il dépasse ; entier si
 * l'interrupteur de la barre est mis. Chaque `{{n}}` d'un template se lit par le nom de ce que le bloc y envoie
 * (`libelles`), sinon il reste `{{n}}`. Le bouton ne déplace ni ne sélectionne le bloc (`nodrag`, propagation arrêtée).
 */
function TexteDuBloc({ texte, lignes, libelles, testid, onModifier }: {
  texte: string;
  lignes: 1 | 2 | 3;
  libelles?: ReadonlyMap<number, string>;
  testid: string;
  /** Un template modifiable : « Modifier », toujours visible, ouvre son formulaire (`ModifierModeleCtx`). */
  onModifier?: () => void;
}) {
  const t = useT();
  const { enEntier } = useContext(ApercuBlocCtx);
  const [deplie, setDeplie] = useState(false);
  const [coupe, setCoupe] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const entier = enEntier || deplie;
  useLayoutEffect(() => {
    // Mesuré seulement coupé : déplié, le texte tient toujours, et la mesure dirait « rien à déplier ».
    const el = ref.current;
    if (el && !entier) setCoupe(el.scrollHeight > el.clientHeight + 1);
  }, [texte, entier, lignes]);
  // Classes ÉCRITES EN ENTIER : Tailwind ne voit pas une classe assemblée.
  const coupure = lignes === 1 ? 'line-clamp-1' : lignes === 2 ? 'line-clamp-2' : 'line-clamp-3';
  return (
    <>
      <span ref={ref} data-testid={testid} data-entier={entier ? 'oui' : 'non'} className={`${entier ? 'block' : coupure} whitespace-pre-line break-words`}>
        {morceauxDuMessage(texte).map((m, i) => ('texte' in m
          ? <span key={i}>{m.texte}</span>
          : libelles?.get(m.position)
            ? <span key={i} className="rounded-full bg-brand-50 px-1 font-medium text-brand-700">{libelles.get(m.position)}</span>
            : <span key={i}>{`{{${m.position}}}`}</span>))}
      </span>
      {/* « Modifier » TOUJOURS là, en bas à droite, en gras sur un fond (Julien, 2026-11-23) : le client doit le voir au
          premier coup d'œil dans le bloc, le bouton du panneau de droite ne se trouve pas. « Voir tout » reste à gauche. */}
      {(onModifier || (!enEntier && (coupe || deplie))) && (
        <span className="mt-1 flex items-center gap-2">
          {!enEntier && (coupe || deplie) && (
            <button
              type="button"
              data-testid={`${testid}-deplier`}
              className="nodrag block text-[9px] font-medium text-brand-600 hover:underline"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => { e.stopPropagation(); setDeplie((d) => !d); }}
            >
              {deplie ? t('Réduire', 'Show less') : t('Voir tout', 'Show all')}
            </button>
          )}
          {onModifier && (
            <button
              type="button"
              data-testid={`${testid}-modifier`}
              className="nodrag ml-auto inline-flex items-center gap-0.5 rounded-controle bg-brand-100 px-1.5 py-0.5 text-[10px] font-bold text-brand-800 hover:underline"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => { e.stopPropagation(); onModifier(); }}
            >
              <Icone nom="modifier" taille="mini" />{t('Modifier', 'Edit')}
            </button>
          )}
        </span>
      )}
    </>
  );
}

/** Le code public d'un bloc (`nod_<client>_<ULID>`), posé par le serveur au premier enregistrement. Miroir de
 *  `CODE_BLOC_RE` (`src/workflow/node-list.ts`). */
const CODE_BLOC_RE = /^nod_[0-9a-z]+_[0-9A-HJKMNP-TV-Z]{26}$/;

/**
 * COPIER LE CODE DU BLOC (RC5). Le code sert à viser ce bloc depuis un « Aller à » d'un autre scénario, depuis l'API
 * (`/v1/sends`, cible `node`) ou depuis l'outil « Envoyer un bloc ». Grisé tant que le bloc n'en a pas : un bloc neuf
 * le reçoit à son premier enregistrement (automatique), et le constructeur le recopie alors sur la carte.
 *
 * Mêmes gardes que le bouton lecture : `nodrag` + `stopPropagation`, sinon le clic déplacerait ou sélectionnerait le bloc.
 */
function BoutonCopierCode({ id, code, decale }: { id: string; code: string; decale: boolean }) {
  const t = useT();
  const [copie, setCopie] = useState(false);
  const titre = code === ''
    ? t('Enregistrez pour obtenir le code', 'Save to get the code')
    : copie ? t('Code copié', 'Code copied') : t(`Copier le code du bloc (${code})`, `Copy the block code (${code})`);
  return (
    <button
      type="button"
      data-testid={`node-copier-${id}`}
      disabled={code === ''}
      title={titre}
      aria-label={titre}
      className={`nodrag absolute ${decale ? 'left-4' : '-left-2'} -top-2 z-10 flex h-5 w-5 items-center justify-center rounded-full border border-ink-300 bg-white text-brand-600 shadow-mm-sm enabled:hover:bg-brand-50 disabled:cursor-not-allowed disabled:text-ink-300`}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        if (code === '' || !navigator.clipboard) return;
        navigator.clipboard.writeText(code).then(() => { setCopie(true); setTimeout(() => setCopie(false), 1500); }, () => {});
      }}
    >
      <Icone nom={copie ? 'valide' : 'copier'} taille="mini" />
    </button>
  );
}

/**
 * La sortie « Pas de réponse » d'un bloc qui attend avec un délai (Question, template depuis le lot 2 du menu
 * « Scénario ») : le parcours la prend quand le délai passe sans réponse du contact. Une seule définition pour les trois
 * endroits qui la dessinent, sinon l'une finirait par porter une autre poignée que celle que suit le moteur.
 */
function RangeePasDeReponse() {
  const t = useT();
  return (
    <div className="relative flex items-center gap-1 border-t border-ink-100 px-2 py-1 text-[10px] font-medium text-alerte-700 first:border-t-0">
      <Icone nom="chrono" taille="mini" />
      <span className="truncate">{t('Pas de réponse', 'No reply')}</span>
      <Handle type="source" id={SORTIE_PAS_DE_REPONSE} position={Position.Right} className="!h-2.5 !w-2.5 !border-2 !border-white !bg-alerte-500" title={t('Le contact n’a pas répondu dans le délai', 'The contact did not reply within the delay')} />
    </div>
  );
}

/**
 * La sortie « A cliqué sur le lien » d'un bouton URL (Julien, 2026-11-30) : notre redirection voit le clic passer et
 * fait repartir le parcours qui attend sur ce bloc (`WorkflowExecutor.lienTraceClique`).
 *
 * Dessinée sur la LIGNE du bouton, qui était grisée et non reliable : le point gris disait « ce bouton sort de
 * WhatsApp », ce qui reste vrai du bouton, mais plus de ce qu'on en sait.
 *
 * ⚠️ Seulement un bouton du TEMPLATE, jamais d'une carte de carousel : sous un carousel, l'écran ne liste que ce qui se
 * relie, et le rang affiché n'y est pas celui de Meta. Le moteur, lui, sait router une carte le jour où l'écran saura
 * la nommer.
 * ⚠️ Et seulement un lien que NOUS suivons : un modèle créé dans la console l'est toujours (chaque bouton URL est tracé
 * à la soumission), un modèle importé de Meta garde son adresse figée chez lui, et sa sortie ne partira jamais.
 */
function RangeeClicLien({ index, texte }: { index: number; texte: string }): React.JSX.Element {
  const t = useT();
  return (
    <Handle
      type="source"
      id={handleClicLien(null, index)}
      position={Position.Right}
      className="!h-2.5 !w-2.5 !border-2 !border-white !bg-brand-500"
      title={t(`Le contact a cliqué sur « ${texte} » : reliez ce point pour enchaîner`, `The contact tapped “${texte}”: connect this dot to continue`)}
    />
  );
}

/**
 * La sortie « En cas d'échec » d'un bloc template (Julien, 2026-11-20) : le parcours la prend quand Meta n'a pas pu livrer
 * le message. Même constante que le moteur (`templateNonLivre`), sinon la flèche tirée d'ici ne mènerait nulle part.
 */
function RangeeNonLivre() {
  const t = useT();
  return (
    <div data-testid="sortie-non-livre" className="relative flex items-center gap-1 border-t border-ink-100 px-2 py-1 text-[10px] font-medium text-danger first:border-t-0">
      <Icone nom="echec" taille="mini" />
      <span className="truncate">{t('En cas d’échec', 'If delivery fails')}</span>
      <Handle type="source" id={SORTIE_NON_LIVRE} position={Position.Right} className="!h-2.5 !w-2.5 !border-2 !border-white !bg-danger" title={t('Meta n’a pas pu livrer ce template : brancher un repli (RCS, e-mail, équipe)', 'Meta could not deliver this template: connect a fallback (RCS, email, team)')} />
    </div>
  );
}

/** Bloc du workflow : carré gris clair, handle cible (haut). Un bloc `template` montre l'APERÇU du message et
 *  expose UNE SORTIE PAR BOUTON quick-reply (handle à droite de la ligne, reliable) ; les boutons URL/formulaire
 *  sont montrés grisés, non reliables (ils sortent de WhatsApp). Les autres blocs ont une seule sortie (bas). */
function WFNode({ id, data, selected }: NodeProps) {
  const t = useT();
  const { locale } = useLocale();
  const templates = useContext(TemplatesCtx);
  const testDepuisBloc = useContext(TestDepuisBlocCtx);
  const modifierModele = useContext(ModifierModeleCtx);
  const updateNodeInternals = useUpdateNodeInternals();
  const wfType = (data.wfType as WorkflowNodeType) ?? 'template';
  const meta = nodeMetaOf(wfType); // tolérant : un type pas encore connu du front (ex. condition) -> repli neutre
  const verrouille = estPremierBlocVerrouille(data);
  // Un template CAROUSEL n'a aucun bouton de premier niveau : ses boutons vivent dans les cartes, et chacun
  // vaut une sortie (10 cartes x 2 boutons = 20 destinations). `templateCards` sert UNIQUEMENT à dessiner ces
  // sorties : le moteur d'envoi ne lit que `templateButtons`, qui reste vide pour un carousel (sinon on
  // émettrait des boutons de premier niveau que ce template n'a pas, et Meta refuserait l'envoi).
  type NodeButton = { type?: string; text?: string; handle?: string; cardIndex?: number };
  // Aperçu du message : lu sur le template VIVANT (les URL d'image expirent, cf. TemplatesCtx).
  const live = wfType === 'template' && data.templateName ? templates.find((x) => x.name === data.templateName) : undefined;
  const modelesDeBloc = useContext(ModelesDeBlocCtx);
  const etatDuModele = wfType === 'template' && data.templateName
    ? modelesDeBloc.get(`${String(data.templateName)}|${String(data.language ?? 'fr')}`)
    : undefined;
  const liveCards = live?.carousel?.cards ?? [];
  const showCarousel = liveCards.length > 0;
  // Sorties : celles enregistrées dans le bloc, sinon DÉDUITES du template vivant. Ce repli évite d'avoir à
  // re-sélectionner son template dans chaque scénario déjà construit pour voir apparaître les sorties.
  const stored: NodeButton[] = wfType === 'template' && Array.isArray(data.templateCards) ? (data.templateCards as NodeButton[]) : [];
  const cards: NodeButton[] = stored.length > 0 ? stored : showCarousel ? carouselOutputs(live) : [];
  const buttons: NodeButton[] = cards.length > 0
    ? cards
    : wfType === 'template' && Array.isArray(data.templateButtons)
      ? (data.templateButtons as NodeButton[])
      : wfType === 'rcs_message' && Array.isArray(data.suggestions)
        // Seuls les boutons RÉPONSE se relient : les cinq autres formes sortent de la conversation ou agissent
        // sur le téléphone, et ne renvoient rien au scénario. `ouvreUneSortie` est la MÊME règle que celle du
        // panneau de configuration : une seule définition, sinon un bouton afficherait une sortie qu'il
        // n'alimente jamais.
        ? (data.suggestions as Array<Record<string, unknown>>)
          .filter((b) => b && ouvreUneSortie(b as { kind: string }))
          .map((b): NodeButton => ({ type: 'QUICK_REPLY', text: String(b.text ?? '') }))
      : wfType === 'quick_message' && Array.isArray(data.quickReplies)
        ? (data.quickReplies as unknown[]).map((q): NodeButton => ({ type: 'QUICK_REPLY', text: String(q ?? '') }))
        : [];
  const hasQR = buttons.some((b) => b.type === 'QUICK_REPLY');
  // Aperçu d'un template CLASSIQUE (le carousel a le sien) : en-tête puis début du texte, lus sur le template
  // vivant pour la même raison que les cartes (l'URL d'en-tête expire). Rien quand le template n'a ni l'un ni
  // l'autre : un cadre vide ne dirait rien de plus que le nom déjà affiché.
  const apercuEntete = !showCarousel && live?.headerFormat && live.headerFormat !== 'TEXT' ? live.headerFormat : null;
  const apercuTitre = !showCarousel && live?.headerFormat === 'TEXT' ? String(live.headerText ?? '').trim() : '';
  const apercuTexte = !showCarousel && live ? String(live.body ?? '').trim() : '';
  const apercuModele = apercuEntete !== null || apercuTitre !== '' || apercuTexte !== '';
  // Les variables du template par le nom de ce que le bloc y envoie (« prénom (Shopify) », un champ de la fiche...) ; une
  // position que le bloc ne règle pas reste {{n}} (ses indices vivent dans le template, que le canevas ne lit pas).
  const { champs } = useContext(ApercuBlocCtx);
  const libellesDuBloc = new Map(lireSourcesDuBloc(data.variables).map((v) => [v.position, labelForSource(v.source, champs, t)] as const));
  // Le texte d'un message rapide, d'une question ou d'un message RCS se déplie lui aussi ; les autres résumés restent d'une ligne.
  const resumeDepliable = (wfType === 'quick_message' || wfType === 'question' || wfType === 'rcs_message')
    && String((wfType === 'rcs_message' ? data.text : data.body) ?? '').trim() !== '';
  // Le visuel du bloc, montré dans la miniature. MÊME champ pour le message rapide et le message RCS (un seul
  // téléversement, un seul champ d'écran), donc une seule lecture ici.
  const visuel = String(data.imageUrl ?? '').trim();
  // 🔴 Sorties RELIÉES de ce bloc. Un bouton proposé au contact mais branché sur rien est un TROU DE
  // MONTAGE : il tape, et il ne reçoit rien. Vécu par Julien le 2026-08-25, invisible à l'écran comme à
  // l'exécution. On le signale ICI, sur la ligne du bouton, là où la flèche se tire.
  //
  // On lit les arêtes plutôt que de recalculer les handles : le nom d'une sortie est déjà établi quelques
  // lignes plus bas, au moment de dessiner sa poignée. Une seconde définition finirait par diverger et
  // signalerait des boutons parfaitement branchés.
  const aretes = useEdges();
  const reliees = new Set(aretes.filter((e) => e.source === id).map((e) => e.sourceHandle ?? ''));
  // Extrémité de la flèche SÉLECTIONNÉE. Lu ici plutôt que passé par un contexte : `useEdges` est déjà
  // appelé juste au-dessus, et React Flow tient la sélection dans ces mêmes arêtes. Une flèche peut boucler
  // sur son bloc (source == target) : « départ » l'emporte alors, c'est le bout qu'on cherche en premier.
  const flecheChoisie = aretes.find((e) => e.selected);
  const extremite = flecheChoisie?.source === id ? 'depart' : flecheChoisie?.target === id ? 'arrivee' : null;
  // La sortie LIBRE (« toute autre réponse ») n'est volontairement pas concernée : la laisser non reliée est
  // un choix documenté (le parcours s'arrête et l'agent reprend), pas un oubli. Même chose pour « A cliqué sur le
  // lien » (2026-11-30) : non reliée, elle rend exactement le comportement d'avant sa création.
  const orpheline = (h: string): boolean => !reliees.has(h);
  const TITRE_ORPHELINE = t(
    'Ce bouton ne mène nulle part : le contact peut le taper et ne rien recevoir. Tirez une flèche depuis ce point.',
    'This button leads nowhere: the contact can tap it and get nothing back. Drag an arrow from this dot.',
  );
  const TITRE_FICHIER_ORPHELINE = t(
    'Le fichier attendu ne mène nulle part : le scénario ne peut pas être publié. Tirez une flèche depuis ce point.',
    'The expected file leads nowhere: the scenario cannot be published. Drag an arrow from this dot.',
  );
  const isCondition = wfType === 'condition';
  // Les familles d'un bloc Condition, lues défensivement (un bloc d'avant RC5 en a une, « Si réunie »).
  const famillesDuBloc = isCondition ? famillesDeCondition(data) : [];
  const isRcs = wfType === 'rcs_message';
  const isQuestion = wfType === 'question';
  const isAgent = wfType === 'agent';
  const isFlow = wfType === 'flow';
  // « Aller à » (RC5) : aucune sortie, la suite est là où il mène. « Envoyer au MBA » (RC6) non plus : le parcours finit,
  // l'agent de Meta prend la conversation, et le moteur ne suivrait aucune flèche tirée d'ici.
  const isAllerA = wfType === 'aller_a' || wfType === 'vers_mba';
  const codeDuBloc = typeof data.code === 'string' && CODE_BLOC_RE.test(data.code) ? data.code : '';
  // Les règles d'arrêt COPIÉES de la fiche au moment du choix de l'agent. Le bloc est ainsi auto-suffisant :
  // le graphe se lit et se route sans aller relire la table des agents.
  const agentSorties = isAgent ? sortiesDuBloc(data) : [];
  // Lignes du MENU d'un bloc Question, lues défensivement : `data` est du JSON libre, et un scénario
  // enregistré par une version antérieure ne doit jamais faire tomber l'éditeur.
  const questionRows: Array<{ title: string }> = isQuestion && Array.isArray(data.rows)
    ? (data.rows as Array<{ title?: unknown }>).map((r) => ({ title: String(r?.title ?? '') }))
    : [];
  // La sortie « pas de réponse » n'est dessinée QUE si un délai est posé, sur une Question ou un template. Sans délai
  // elle ne partirait jamais : l'afficher promettrait une branche morte, et quelqu'un finirait par la relier.
  const delaiPose = (isQuestion || wfType === 'template') && Number(data.timeoutValue ?? 0) > 0;
  // « Attendre un fichier » (2026-11-02) : la sortie « Fichier reçu » n'existe que si l'attente est cochée. Reliée à
  // rien, le scénario ne se publie pas (`refusFichierSansSuite`, côté serveur).
  const questionFichier = isQuestion && data.attendreFichier === true;
  // Sous un aperçu de carousel, on ne liste QUE ce qui se relie : les boutons lien sont déjà visibles dans
  // l'aperçu, les répéter ici doublerait la hauteur du bloc pour des lignes sur lesquelles on ne peut rien
  // tirer. Hors carousel il n'y a pas d'aperçu, donc on les garde pour le contexte.
  const outputRows = showCarousel ? buttons.filter((b) => b.type === 'QUICK_REPLY') : buttons;

  // Un template dont AUCUN bouton n'est une réponse rapide (que des liens, ou un formulaire) : le moteur l'attend quand
  // même, parce qu'il compte tous les boutons non vides. La seule façon d'en repartir est que le contact ÉCRIVE, par
  // l'arête libre. Le bloc dessine donc cette sortie à son nom plutôt qu'un point muet sous lui.
  const attendParEcrit = wfType === 'template' && !showCarousel && sortieEcriteANommer(buttons);

  // 🔴 UNE POIGNÉE QUE REACT FLOW N'A PAS MESURÉE NE SE RELIE PAS, ET RIEN NE LE DIT.
  //
  // Lu dans la source installée (@xyflow/system 0.0.79). React Flow garde les positions des poignées EN
  // CACHE (`node.internals.handleBounds`) et ne les remesure que si la taille EXTÉRIEURE du bloc a changé
  // (`dimensionChanged`) ou si on le lui ordonne (`updateNodeInternals`). Or, au tout début d'un glisser :
  //
  //     const fromHandleInternal = getHandle(nodeId, handleType, handleId, nodeLookup, connectionMode);
  //     if (!fromHandleInternal) { return; }
  //
  // `getHandle` cherche dans le CACHE. Une poignée présente à l'écran mais absente du cache fait sortir
  // `onPointerDown` en silence : le point se voit, se survole, et le glisser ne commence JAMAIS. C'est le
  // « certains boutons de réponses restent rouge et je ne peux pas les relier » de Julien (2026-08-28), et
  // c'est aussi pourquoi passer par l'inbox et revenir répare : le remontage vide le cache, donc remesure.
  //
  // 🔴 CE QUE LA SIGNATURE ÉCRITE À LA MAIN NE POUVAIT PAS VOIR. Elle listait ce qu'on avait l'INTENTION de
  // dessiner, et deux cas divergeaient déjà du DOM réel :
  //   - une ligne de menu au libellé VIDE compte dans `rows` mais ne dessine AUCUNE poignée ; taper son
  //     libellé en ajoute une sans changer la liste des `row:i`, ni la hauteur du bloc ;
  //   - un bouton qui passe de « lien » à « réponse rapide » garde son `btn:i` et gagne une poignée.
  // Dans les deux cas la poignée naissait morte. Le défaut n'est donc pas dans la liste, il est dans le fait
  // d'en tenir une à la main : elle doit reproduire le JSX, et elle finit toujours par s'en écarter.
  //
  // On lit donc la MÊME chose que React Flow : les poignées réellement dans le DOM, dans leur ordre. La
  // dérive devient impossible par construction, et tout ce qu'on ajoutera plus tard est couvert d'avance.
  // (Un déplacement de poignée à taille de bloc CONSTANTE reste hors de portée, mais React Flow le couvre
  // déjà : toute ligne qui grandit change la hauteur du bloc, et son observateur de taille remesure.)
  const hote = useRef<HTMLDivElement>(null);
  const poigneesMesurees = useRef<string | null>(null);
  useEffect(() => {
    // Volontairement SANS tableau de dépendances : la seule source fiable est le DOM après rendu, et aucune
    // valeur de `data` ne le résume. Le garde-fou est la comparaison ci-dessous, pas la liste de React.
    const el = hote.current;
    if (!el) return;
    const signature = Array.from(el.querySelectorAll('.react-flow__handle'))
      .map((h) => h.getAttribute('data-handleid') ?? '')
      .join(',');
    if (signature === poigneesMesurees.current) return;
    poigneesMesurees.current = signature;
    updateNodeInternals(id);
  });

  return (
    <div
      ref={hote}
      className={`relative ${showCarousel ? 'w-52' : 'w-44'} rounded-carte border bg-ink-50 shadow-mm-sm transition-colors duration-150 ${
        selected ? 'border-brand-500 ring-2 ring-brand-100' : extremite ? 'border-brand-400 ring-2 ring-brand-100' : 'border-ink-300'
      }`}
    >
      {/* Bout de la flèche sélectionnée. L'étiquette est nécessaire en plus de l'anneau : les deux bouts se
          ressembleraient sinon, or la question posée est justement « lequel est le départ ». */}
      {extremite && (
        <span
          data-testid={`wf-extremite-${extremite}`}
          // Décalée à droite des boutons du coin (lecture, puis copier le code) : sans ce décalage, l'étiquette passerait
          // SOUS eux (chacun déborde de 8 px à gauche et fait 20 px de large), et on ne lirait plus « départ » / « arrivée ».
          className={`absolute -top-2 z-10 rounded-full bg-brand-600 px-1.5 py-0.5 text-[9px] font-medium leading-none text-white shadow-mm-sm ${testDepuisBloc ? 'left-11' : 'left-5'}`}
        >
          {extremite === 'depart' ? t('départ', 'from') : t('arrivée', 'to')}
        </span>
      )}
      {/* TESTER À PARTIR D'ICI. Même gabarit et mêmes gardes que le ✕ d'en face : `nodrag` + `stopPropagation`
          sur `mousedown` (sans quoi tirer depuis le bouton déplacerait le bloc) et sur `click` (sans quoi le
          clic sélectionnerait aussi le bloc et ouvrirait son panneau de configuration par-dessus le panneau
          de test). */}
      {testDepuisBloc && (
        <button
          type="button"
          data-testid={`node-test-${id}`}
          title={t('Tester le scénario à partir de ce bloc', 'Test the scenario from this block')}
          aria-label={t('Tester le scénario à partir de ce bloc', 'Test the scenario from this block')}
          className="nodrag absolute -left-2 -top-2 z-10 flex h-5 w-5 items-center justify-center rounded-full border border-ink-300 bg-white text-brand-600 shadow-mm-sm hover:bg-brand-50"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); testDepuisBloc(id); }}
        >
          <Icone nom="ecouter" taille="petite" />
        </button>
      )}
      {/* COPIER LE CODE, à côté du bouton lecture (ou à sa place quand l'hôte ne propose pas de test). */}
      <BoutonCopierCode id={id} code={codeDuBloc} decale={testDepuisBloc !== null} />
      {/* 🔴 LE PREMIER BLOC D'UNE AUTOMATION (décision 13) : rien ne mène à lui (aucune poignée d'entrée) et il ne se
          supprime pas (aucun ✕) ; le serveur refuse de toute façon un graphe qui le perd ou y mène. */}
      {verrouille ? (
        <span
          data-testid={`wf-premier-bloc-${id}`}
          className="absolute -top-2 right-2 z-10 rounded-full bg-ink-700 px-1.5 py-0.5 text-[9px] font-medium leading-none text-white shadow-mm-sm"
        >
          {t('premier message', 'first message')}
        </span>
      ) : (
        <>
          <Handle type="target" position={Position.Top} className="!h-2.5 !w-2.5 !border-2 !border-white !bg-brand-400" />
          {/* Suppression directe du bloc (sans passer par le menu de droite). nodrag + stopPropagation : ne déclenche ni
              le drag ni la sélection du bloc. Même pattern que le ✕ des arêtes (CustomEvent -> listener parent). */}
          <button
            className="nodrag absolute -right-2 -top-2 z-10 flex h-5 w-5 items-center justify-center rounded-full border border-ink-300 bg-white text-[11px] text-danger shadow-mm-sm hover:bg-danger-50"
            title={t('Supprimer le bloc', 'Delete block')}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => { e.stopPropagation(); window.dispatchEvent(new CustomEvent('wf-node-delete', { detail: id })); }}
          ><Icone nom="fermer" taille="mini" /></button>
        </>
      )}
      <div className="flex items-center gap-1.5 rounded-t-carte border-b border-ink-200 bg-white px-2 py-1">
        <Icone nom={meta.icone} taille="petite" />
        <span className="truncate text-[11px] font-semibold text-ink-900">{String(data.name ?? '').trim() || t(...meta.label)}</span>
      </div>
      {resumeDepliable
        ? <div className="px-2 py-1.5 text-[11px] text-ink-500"><TexteDuBloc texte={summaryOf(data, t)} lignes={1} testid="node-resume" /></div>
        : <div className="truncate px-2 py-1.5 text-[11px] text-ink-500">{summaryOf(data, t)}</div>}
      {/* 🔴 LE VISUEL SE VOIT SUR LE BLOC, pas seulement dans le panneau de droite. Demandé par Julien le
          2026-08-28 : « je veux voir cette photo dans la miniature du node ». Un scénario se relit d'un coup
          d'œil sur le canevas, et un bloc qui porte une image sans le montrer oblige à ouvrir chaque bloc
          pour savoir lequel l'a. Même champ (`imageUrl`) pour le message rapide et le message RCS, donc un
          seul aperçu ici. `no-referrer` comme pour les cartes de carousel : l'hébergeur du client n'a pas à
          savoir d'où on regarde. */}
      {/* Une vidéo ou un PDF n'ont pas d'adresse publique (spec médias, § 3.2) : le genre se dit en toutes lettres. */}
      {visuel !== '' && genreDeLAdresse(visuel) !== 'image' && (
        <div className="border-t border-ink-200 px-2 py-1.5 text-[11px] font-medium text-ink-700" data-testid="node-fichier">
          {genreDeLAdresse(visuel) === 'video' ? t('Vidéo jointe', 'Video attached') : t('PDF joint', 'PDF attached')}
        </div>
      )}
      {visuel !== '' && genreDeLAdresse(visuel) === 'image' && (
        <div className="border-t border-ink-200 p-1.5" style={{ backgroundColor: '#efeae2' }}>
          <div className="flex h-16 w-full items-center justify-center overflow-hidden rounded-controle bg-ink-100 text-[9px] text-ink-500">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={visuel}
              alt={t('Visuel du message', 'Message image')}
              referrerPolicy="no-referrer"
              data-testid="node-visuel"
              className="h-full w-full object-cover"
              // Une adresse morte (visuel supprimé, CDN du client tombé) laisserait un cadre cassé : on
              // efface l'image et le cadre gris reste, ce qui dit « il y a un visuel, il ne se charge pas ».
              onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
            />
          </div>
        </div>
      )}
      {/* L'état chez Meta d'un template écrit depuis un bloc (lot 3) : rien quand il est approuvé. */}
      {etatDuModele && etatDuModele.etat !== 'approuve' && (
        <div data-testid="node-etat-modele" data-etat={etatDuModele.etat} className={`flex items-center gap-1 border-t border-ink-200 px-2 py-1 text-[10px] font-medium ${etatDuModele.etat === 'refuse' ? 'text-danger' : 'text-alerte-700'}`}>
          <Icone nom={etatDuModele.etat === 'refuse' ? 'attention' : 'chrono'} taille="mini" />
          <span className="truncate">{etatDuModele.etat === 'refuse' ? t('Refusé par Meta', 'Rejected by Meta') : t('En validation chez Meta', 'Under review at Meta')}</span>
        </div>
      )}
      {/* Aperçu d'un template classique, format compact (choisi par Julien le 2026-09-29) : la bande de
          l'en-tête et trois lignes de texte. Les boutons ne sont pas répétés : ils sont juste en dessous, sur
          les lignes d'où partent les flèches. */}
      {apercuModele && (
        <div data-testid="node-apercu-template" className="border-t border-ink-200 p-1.5" style={{ backgroundColor: '#efeae2' }}>
          <div className="overflow-hidden rounded-controle rounded-tl-none bg-white shadow-mm-sm">
            {apercuEntete && (
              <div className="flex h-14 w-full items-center justify-center bg-ink-100 text-[9px] text-ink-500">
                {apercuEntete === 'IMAGE' && live?.headerMediaUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={live.headerMediaUrl}
                    alt={t('En-tête du template', 'Template header')}
                    referrerPolicy="no-referrer"
                    data-testid="node-apercu-entete"
                    className="h-full w-full object-cover"
                    onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                  />
                ) : apercuEntete === 'VIDEO' ? t('vidéo', 'video') : apercuEntete === 'DOCUMENT' ? (
                  // Un PDF choisi dans le bloc (`documentUrl`) se dit ici ; sinon « document », que le panneau précise (le PDF du
                  // template, ou celui de la fiche de chaque contact, que la carte ne lit pas).
                  <span data-testid="node-apercu-document">
                    {String(data.documentUrl ?? '').trim() !== '' ? t('PDF choisi dans le bloc', 'PDF chosen in the block') : t('document', 'document')}
                  </span>
                ) : t('image', 'image')}
              </div>
            )}
            {(apercuTitre !== '' || apercuTexte !== '') && (
              <div className="px-1.5 py-1 text-[9px] leading-snug text-ink-900">
                {apercuTitre !== '' && <div className="truncate font-semibold">{apercuTitre}</div>}
                {apercuTexte !== '' && (
                  <TexteDuBloc
                    texte={apercuTexte} lignes={3} libelles={libellesDuBloc} testid="node-apercu-texte"
                    // La règle de « Modifier ce template » du panneau (`WorkflowConfigPanel`) : ni carrousel, ni en-tête média,
                    // ni template que Meta ne laisse pas modifier.
                    {...(modifierModele && live && live.editable !== false && !live.isCarousel
                      && !(live.headerFormat === 'IMAGE' || live.headerFormat === 'VIDEO' || live.headerFormat === 'DOCUMENT')
                      ? { onModifier: () => modifierModele(id) } : {})}
                  />
                )}
              </div>
            )}
          </div>
        </div>
      )}
      {showCarousel ? (
        // Aperçu CAROUSEL : bulle d'introduction puis les cartes, EMPILÉES et défilables. Les afficher côte à
        // côte rendrait le bloc large comme 10 cartes ; ici il garde sa taille et on fait défiler.
        <div className="border-t border-ink-200 p-1.5" style={{ backgroundColor: '#efeae2' }}>
          {String(live?.body ?? '').trim() && (
            <div className="mb-1 rounded-controle rounded-tl-none bg-white px-1.5 py-1 text-[9px] leading-snug text-ink-900 shadow-mm-sm">
              <TexteDuBloc texte={String(live?.body ?? '')} lignes={2} libelles={libellesDuBloc} testid="node-apercu-carousel" />
            </div>
          )}
          {/* `nowheel` : la molette fait défiler les cartes au lieu de zoomer le canevas (classe React Flow). */}
          <div className="nowheel max-h-32 space-y-1.5 overflow-y-auto pr-0.5">
            {liveCards.map((card, ci) => (
              <div key={ci} className="overflow-hidden rounded-controle bg-white shadow-mm-sm">
                <div className="flex h-14 w-full items-center justify-center bg-ink-100 text-[9px] text-ink-500">
                  {card.mediaUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={card.mediaUrl} alt={`${t('Carte', 'Card')} ${ci + 1}`} referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                  ) : (
                    t('image', 'image')
                  )}
                </div>
                {String(card.body ?? '').trim() && (
                  <div className="px-1.5 py-1 text-[9px] leading-snug text-ink-900"><span className="line-clamp-2">{card.body}</span></div>
                )}
                {/* Les boutons sont montrés ICI pour l'aperçu, mais les POINTS DE LIAISON sont plus bas, hors
                    de la zone qui défile : une poignée sortie du cadre est mesurée à sa position de mise en
                    page (jusqu'à ~600 px sous le bloc, mesuré), et la flèche partirait dans le vide. */}
                {(card.buttons ?? []).map((b, bi) => (
                  <div key={bi} className={`flex items-center gap-1 border-t border-ink-100 px-1.5 py-1 text-[9px] ${b.type === 'QUICK_REPLY' ? 'font-medium text-[#00a5f4]' : 'text-ink-400'}`}>
                    <Icone nom={b.type === 'QUICK_REPLY' ? 'reponse' : 'lien'} taille="mini" />
                    <span className="truncate">{b.text?.trim() || (b.type === 'QUICK_REPLY' ? t('Réponse', 'Reply') : t('Lien', 'Link'))}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {isAgent ? (
        // Bloc AGENT : ses sorties sont les seules façons d'en RESSORTIR. Il n'a pas de sortie libre : tant
        // que l'agent tient la conversation, la réponse du contact lui revient à LUI, elle ne fait pas
        // avancer le parcours. Deux familles, dans cet ordre : les règles d'arrêt déclarées par le client
        // (les plus parlantes), puis les sorties que la plateforme pose toujours.
        <div className="border-t border-ink-200">
          {agentSorties.map((s) => {
            const h = `sortie:${s.code}`;
            return (
              <div key={h} className="relative flex items-center gap-1 border-t border-ink-100 px-2 py-1 text-[10px] text-ink-900 first:border-t-0">
                <span className="shrink-0">➜</span>
                <span className="truncate">{s.label}</span>
                {orpheline(h) && <span data-testid={`sortie-orpheline-${h}`} className="shrink-0 text-danger" title={TITRE_ORPHELINE}><Icone nom="attention" taille="mini" /></span>}
                <Handle type="source" id={h} position={Position.Right} className={`!h-2.5 !w-2.5 !border-2 !border-white ${orpheline(h) ? '!bg-danger' : '!bg-brand-500'}`} title={orpheline(h) ? TITRE_ORPHELINE : t(`Relier « ${s.label} »`, `Connect “${s.label}”`)} />
              </div>
            );
          })}
          {AGENT_SORTIES_RESERVEES.map((s) => (
            <div key={s.handle} className="relative flex items-center gap-1 border-t border-ink-100 px-2 py-1 text-[10px] font-medium text-alerte-700 first:border-t-0">
              <Icone nom={s.icone} taille="petite" />
              <span className="truncate">{t(...s.label)}</span>
              <Handle type="source" id={s.handle} position={Position.Right} className="!h-2.5 !w-2.5 !border-2 !border-white !bg-alerte-500" title={t(...s.aide)} />
            </div>
          ))}
        </div>
      ) : isQuestion ? (
        // Bloc QUESTION : une sortie par ligne du menu, la sortie LIBRE (le contact écrit au lieu de
        // choisir), et l'échéance « pas de réponse » quand un délai est posé. Les trois coexistent : un
        // menu n'empêche pas d'écrire, et le silence est un troisième cas, distinct des deux autres.
        <div className="border-t border-ink-200">
          {questionRows.map((r, i) => {
            // Une ligne au libellé VIDE n'est jamais envoyée (`sendList` l'écarte) : elle ne doit donc pas
            // offrir de poignée, sinon on relierait une branche que le contact ne pourra jamais prendre.
            const vide = r.title.trim() === '';
            return (
              <div key={`row${i}`} className={`relative flex items-center gap-1 border-t border-ink-100 px-2 py-1 text-[10px] first:border-t-0 ${vide ? 'text-ink-400' : 'text-ink-900'}`}>
                <span className="shrink-0">☰</span>
                <span className="truncate">{vide ? t('réponse à écrire…', 'answer to write…') : r.title}</span>
                {!vide && orpheline(`row:${i}`) && <span data-testid={`sortie-orpheline-row:${i}`} className="shrink-0 text-danger" title={TITRE_ORPHELINE}><Icone nom="attention" taille="mini" /></span>}
                {vide ? (
                  <span className="absolute right-[-5px] top-1/2 h-2 w-2 -translate-y-1/2 rounded-full border border-white bg-ink-300" title={t('Ligne sans libellé : elle ne partira pas', 'Row without a label: it will not be sent')} />
                ) : (
                  <Handle type="source" id={`row:${i}`} position={Position.Right} className={`!h-2.5 !w-2.5 !border-2 !border-white ${orpheline(`row:${i}`) ? '!bg-danger' : '!bg-brand-500'}`} title={orpheline(`row:${i}`) ? TITRE_ORPHELINE : t(`Relier « ${r.title} »`, `Connect “${r.title}”`)} />
                )}
              </div>
            );
          })}
          <div className="relative flex items-center gap-1 border-t border-ink-100 px-2 py-1 text-[10px] text-ink-900">
            <Icone nom="modifier" taille="mini" />
            <span className="truncate">{t('Toute autre réponse', 'Any other reply')}</span>
            {/* 🔴 La poignée porte un NOM (`libre`), traduit en « aucune poignée » à l'enregistrement. Sans nom,
                React Flow ancrait cette flèche sur la PREMIÈRE ligne du menu. Voir `lib/workflow-sorties.ts`. */}
            <Handle type="source" id={SORTIE_LIBRE} position={Position.Right} className="!h-2.5 !w-2.5 !border-2 !border-white !bg-brand-500" title={t('Le contact écrit au lieu de choisir dans le menu', 'The contact writes instead of picking from the menu')} />
          </div>
          {questionFichier && (
            <div className="relative flex items-center gap-1 border-t border-ink-100 px-2 py-1 text-[10px] text-ink-900">
              <Icone nom="piece" taille="mini" />
              <span className="truncate">{t('Fichier reçu', 'File received')}</span>
              {orpheline(SORTIE_FICHIER) && <span data-testid="sortie-orpheline-fichier" className="shrink-0 text-danger" title={TITRE_FICHIER_ORPHELINE}><Icone nom="attention" taille="mini" /></span>}
              <Handle type="source" id={SORTIE_FICHIER} position={Position.Right} className={`!h-2.5 !w-2.5 !border-2 !border-white ${orpheline(SORTIE_FICHIER) ? '!bg-danger' : '!bg-brand-500'}`} title={orpheline(SORTIE_FICHIER) ? TITRE_FICHIER_ORPHELINE : t('Le contact a envoyé un fichier d’un type attendu', 'The contact sent a file of an expected type')} />
            </div>
          )}
          {delaiPose && <RangeePasDeReponse />}
        </div>
      ) : isRcs ? (
        // Bloc RCS : les DEUX dimensions coexistent, et il ne faut pas que l'une masque l'autre.
        // « Envoyé » et « Non joignable » qualifient la LIVRAISON du message ; les boutons qualifient la
        // RÉPONSE du contact. Un bloc avec boutons doit donc afficher les deux séries de sorties, sinon la
        // cascade de repli disparaîtrait de l'écran dès qu'on ajoute un bouton.
        <div className="border-t border-ink-200">
          {outputRows.filter((b) => b.type === 'QUICK_REPLY').map((b, i) => (
            <div key={`qr${i}`} className="relative flex items-center gap-1 border-t border-ink-100 px-2 py-1 text-[10px] text-ink-900 first:border-t-0">
              <Icone nom="reponse" taille="mini" />
              <span className="truncate">{b.text || t('Réponse', 'Reply')}</span>
              {orpheline(`btn:${i}`) && <span data-testid={`sortie-orpheline-btn:${i}`} className="shrink-0 text-danger" title={TITRE_ORPHELINE}><Icone nom="attention" taille="mini" /></span>}
              <Handle type="source" id={`btn:${i}`} position={Position.Right} className={`!h-2.5 !w-2.5 !border-2 !border-white ${orpheline(`btn:${i}`) ? '!bg-danger' : '!bg-brand-500'}`} title={orpheline(`btn:${i}`) ? TITRE_ORPHELINE : t(`Relier « ${b.text} »`, `Connect "${b.text}"`)} />
            </div>
          ))}
          <div className="relative flex items-center gap-1 border-t border-ink-100 px-2 py-1 text-[10px] font-medium text-succes-700">
            <Icone nom="valide" taille="mini" />
            <span className="truncate">{t('Envoyé', 'Sent')}</span>
            <Handle type="source" id="sent" position={Position.Right} className="!h-2.5 !w-2.5 !border-2 !border-white !bg-succes-500" title={t('Le message RCS est parti', 'The RCS message was sent')} />
          </div>
          <div className="relative flex items-center gap-1 border-t border-ink-100 px-2 py-1 text-[10px] font-medium text-danger">
            <Icone nom="echec" taille="mini" />
            <span className="truncate">{t('Non joignable en RCS', 'Not reachable on RCS')}</span>
            <Handle type="source" id="unreachable" position={Position.Right} className="!h-2.5 !w-2.5 !border-2 !border-white !bg-danger" title={t('Le contact n’est pas joignable en RCS : brancher un repli', 'Contact not reachable on RCS: connect a fallback')} />
          </div>
        </div>
      ) : hasQR ? (
        // Au moins un bouton quick-reply -> une SORTIE par bouton (QR = handle reliable à droite ; URL/flow grisé).
        <div className="border-t border-ink-200">
          {outputRows.map((b, i) => {
            const isQR = b.type === 'QUICK_REPLY';
            const icone: NomIcone = b.type === 'URL' ? 'lien' : b.type === 'FLOW' ? 'formulaire' : 'reponse';
            const fallback = b.type === 'URL' ? t('Lien', 'Link') : b.type === 'FLOW' ? t('Formulaire', 'Form') : t('Réponse', 'Reply');
            return (
              <div key={i} className={`relative flex items-center gap-1 border-t border-ink-100 px-2 py-1 text-[10px] first:border-t-0 ${isQR ? 'text-ink-900' : 'text-ink-400'}`}>
                <Icone nom={icone} taille="mini" />
                {b.cardIndex !== undefined && <span className="shrink-0 rounded-controle bg-ink-200 px-1 text-[9px] font-medium text-ink-500">C{b.cardIndex + 1}</span>}
                <span className="truncate">{b.text || fallback}</span>
                {isQR ? (
                  // Le nom de la sortie DOIT être celui que l'envoi pose en payload, sinon le tap ne retrouve
                  // pas sa branche : `handle` vient du template (carousel), sinon l'index du bouton.
                  <>
                    {orpheline(b.handle ?? `btn:${i}`) && <span data-testid={`sortie-orpheline-${b.handle ?? `btn:${i}`}`} className="shrink-0 text-danger" title={TITRE_ORPHELINE}><Icone nom="attention" taille="mini" /></span>}
                    <Handle type="source" id={b.handle ?? `btn:${i}`} position={Position.Right} className={`!h-2.5 !w-2.5 !border-2 !border-white ${orpheline(b.handle ?? `btn:${i}`) ? '!bg-danger' : '!bg-brand-500'}`} title={orpheline(b.handle ?? `btn:${i}`) ? TITRE_ORPHELINE : t(`Relier « ${b.text || fallback} »`, `Connect “${b.text || fallback}”`)} />
                  </>
                ) : b.type === 'URL' && b.cardIndex === undefined && wfType === 'template' ? (
                  <RangeeClicLien index={i} texte={b.text || fallback} />
                ) : (
                  <span className="absolute right-[-5px] top-1/2 h-2 w-2 -translate-y-1/2 rounded-full border border-white bg-ink-300" title={t('Bouton formulaire : sort de WhatsApp, non reliable', 'Form button: leaves WhatsApp, not connectable')} />
                )}
              </div>
            );
          })}
          {/* Sortie LIBRE : l'arête ENREGISTRÉE ne porte aucun sourceHandle, et c'est elle que l'exécuteur suit
              quand le contact ÉCRIT au lieu de taper un bouton. Non reliée, une réponse hors boutons termine le
              parcours et rend la parole à l'agent : c'est voulu, mais il faut pouvoir choisir. */}
          <div className="relative flex items-center gap-1 border-t border-ink-100 px-2 py-1 text-[10px] text-ink-900">
            <Icone nom="modifier" taille="mini" />
            <span className="truncate">{t('Toute autre réponse', 'Any other reply')}</span>
            {/* 🔴 MÊME couleur que les autres sorties. Elle était grise, et Julien en a conclu le 2026-08-26
                qu'elle n'était pas reliable : sur un bloc où tous les autres points sont bleus, un point gris
                se lit comme désactivé.
                🔴 Et le 2026-08-28 on a trouvé pourquoi il avait raison sur le fond : sans NOM de poignée,
                React Flow ancrait la flèche de cette sortie sur la ligne de la PREMIÈRE réponse rapide. On la
                reliait, et elle s'affichait ailleurs, là où une flèche partait déjà. Voir
                `lib/workflow-sorties.ts`. */}
            <Handle type="source" id={SORTIE_LIBRE} position={Position.Right} className="!h-2.5 !w-2.5 !border-2 !border-white !bg-brand-500" title={t('Le contact écrit au lieu de taper un bouton : reliez ce point pour prévoir ce cas', 'The contact writes instead of tapping a button: connect this dot to handle that case')} />
          </div>
          {/* « Puis, sans attendre » (Julien, 2026-11-10) : la suite part juste après le message, et ses boutons restent
              la réponse attendue. Message rapide seulement : un modèle à boutons garde son comportement. Une seule
              couleur pour le distinguer des réponses du contact, qui sont des choix. */}
          {wfType === 'quick_message' && (
            <div className="relative flex items-center gap-1 border-t border-ink-100 px-2 py-1 text-[10px] font-medium text-succes-700">
              <Icone nom="suivant" taille="mini" />
              <span className="truncate">{t('Puis, sans attendre', 'Then, without waiting')}</span>
              <Handle type="source" id={SORTIE_ENSUITE} position={Position.Right} className="!h-2.5 !w-2.5 !border-2 !border-white !bg-succes-500" title={t('Part juste après ce message, sans attendre la réponse : message sans bouton, action, condition, e-mail, appel API. Les boutons restent actifs.', 'Sent right after this message, without waiting for a reply: message without buttons, action, condition, email, API call. The buttons stay active.')} />
            </div>
          )}
          {/* Un template à délai : le silence est un cas à part, distinct d'un bouton et d'une réponse écrite. */}
          {delaiPose && <RangeePasDeReponse />}
          {wfType === 'template' && <RangeeNonLivre />}
        </div>
      ) : isCondition ? (
        // Node condition : une sortie par FAMILLE, à son nom, puis « Sinon », à droite. Les poignées sont celles que
        // le moteur route (`sortiesDeCondition`) : `true` pour la famille d'origine (« Si réunie »), `famille:<code>`
        // pour une famille ajoutée, `false` pour « Sinon ». Un bloc d'avant les familles dessine exactement ses
        // deux sorties d'hier.
        <div className="border-t border-ink-200">
          {famillesDuBloc.map((f, i) => {
            const h = poigneeDeFamille(f.code);
            const nom = nomDeFamille(f, i, locale);
            return (
              <div key={h} data-testid={`condition-sortie-${h}`} className="relative flex items-center gap-1 border-t border-ink-100 px-2 py-1 text-[10px] font-medium text-succes-700 first:border-t-0">
                <Icone nom="valide" taille="mini" />
                <span className="truncate">{nom}</span>
                <Handle type="source" id={h} position={Position.Right} className="!h-2.5 !w-2.5 !border-2 !border-white !bg-succes-500" title={t(`Le contact passe ici quand « ${nom} » est la première famille vraie`, `The contact goes here when “${nom}” is the first true group`)} />
              </div>
            );
          })}
          <div data-testid={`condition-sortie-${SORTIE_SINON}`} className="relative flex items-center gap-1 border-t border-ink-100 px-2 py-1 text-[10px] font-medium text-danger first:border-t-0">
            <Icone nom="echec" taille="mini" />
            <span className="truncate">{t('Sinon', 'Otherwise')}</span>
            <Handle type="source" id={SORTIE_SINON} position={Position.Right} className="!h-2.5 !w-2.5 !border-2 !border-white !bg-danger" title={t('Sinon (aucune famille n’est vraie)', 'Otherwise (no group is true)')} />
          </div>
        </div>
      ) : isFlow ? (
        // Bloc FORMULAIRE (Julien, 2026-10-15) : le formulaire renvoyé prend « Formulaire rempli » ; tout le reste, et
        // le formulaire lui-même quand cette sortie n'est reliée à rien, prend « Toute autre réponse » (l'arête libre,
        // donc la flèche d'un bloc monté avant ce jour). Le moteur route sur la même constante.
        <div className="border-t border-ink-200">
          <div className="relative flex items-center gap-1 px-2 py-1 text-[10px] text-ink-900">
            <Icone nom="formulaire" taille="mini" />
            <span className="truncate">{t('Formulaire rempli', 'Form submitted')}</span>
            <Handle type="source" id={SORTIE_FORMULAIRE_REMPLI} position={Position.Right} className="!h-2.5 !w-2.5 !border-2 !border-white !bg-brand-500" title={t('Le contact a renvoyé le formulaire', 'The contact submitted the form')} />
          </div>
          <div className="relative flex items-center gap-1 border-t border-ink-100 px-2 py-1 text-[10px] text-ink-900">
            <Icone nom="modifier" taille="mini" />
            <span className="truncate">{t('Toute autre réponse', 'Any other reply')}</span>
            <Handle type="source" id={SORTIE_LIBRE} position={Position.Right} className="!h-2.5 !w-2.5 !border-2 !border-white !bg-brand-500" title={t('Le contact écrit au lieu de remplir le formulaire', 'The contact writes instead of filling in the form')} />
          </div>
        </div>
      ) : isAllerA ? (
        // « Aller à » : AUCUNE poignée de sortie. Le parcours continue sur le bloc visé, nommé juste au-dessus ; une
        // flèche tirée d'ici n'aurait aucun sens pour le moteur, qui ne la suivrait jamais.
        null
      ) : (
        // Aucun quick-reply (0 bouton, ou seulement URL/formulaire) -> une seule sortie bas (le bloc peut
        // quand même mener au suivant après réponse). Les boutons URL/flow sont montrés grisés pour contexte.
        <>
          {buttons.length > 0 && (
            <div className="border-t border-ink-200">
              {buttons.map((b, i) => {
                const clicable = b.type === 'URL' && b.cardIndex === undefined && wfType === 'template';
                return (
                  <div key={i} className={`relative flex items-center gap-1 border-t border-ink-100 px-2 py-1 text-[10px] first:border-t-0 ${clicable ? 'text-ink-900' : 'text-ink-400'}`}>
                    <Icone nom={b.type === 'URL' ? 'lien' : 'formulaire'} taille="mini" />
                    <span className="truncate">{b.text || (b.type === 'URL' ? t('Lien', 'Link') : t('Formulaire', 'Form'))}</span>
                    {clicable && (
                      <RangeeClicLien index={i} texte={b.text || t('Lien', 'Link')} />
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {/* 🔴 UN TEMPLATE QUI N'A QUE DES BOUTONS LIEN OU FORMULAIRE ATTEND QUAND MÊME (Julien, 2026-11-30). Le moteur
              compte TOUS les boutons non vides (`etapeOffreUnChoix`), lien compris : le parcours s'arrête sur ce bloc
              et n'en repart que si le contact ÉCRIT, par l'arête libre. Cette sortie-là existait donc déjà, mais elle
              n'était qu'un point muet sous le bloc, à l'infobulle « Tirer une flèche » : rien ne disait qu'elle est la
              réponse du contact, et le cas « il fait tout sauf appuyer sur le bouton » passait à la trappe. On la
              nomme, comme sur un bloc à réponses rapides. ⚠️ Même poignée (`SORTIE_LIBRE`) : les flèches déjà tirées
              du point du bas se rattachent ici sans rien changer en base. */}
          {attendParEcrit && (
            <div className="border-t border-ink-200">
              <div className="relative flex items-center gap-1 px-2 py-1 text-[10px] text-ink-900">
                <Icone nom="modifier" taille="mini" />
                <span className="truncate">{t('Toute autre réponse', 'Any other reply')}</span>
                <Handle type="source" id={SORTIE_LIBRE} position={Position.Right} className="!h-2.5 !w-2.5 !border-2 !border-white !bg-brand-500" title={t('Le contact écrit au lieu d’appuyer sur le bouton : reliez ce point pour prévoir ce cas', 'The contact writes instead of tapping the button: connect this dot to handle that case')} />
              </div>
            </div>
          )}
          {/* Un template sans bouton, à délai : sa sortie « Pas de réponse » à droite. Celle du bas est alors la réponse du
              contact, puisque le bloc l'attend. */}
          {(delaiPose || wfType === 'template') && (
            <div className="border-t border-ink-200">
              {delaiPose && <RangeePasDeReponse />}
              {wfType === 'template' && <RangeeNonLivre />}
            </div>
          )}
          {/* La sortie unique d'un bloc sans branche EST la sortie libre : même nom de poignée, donc une arête
              enregistrée sans poignée s'y rattache quel que soit le type de bloc. Une seule poignée de ce nom par
              bloc : quand la rangée ci-dessus la porte, celle du bas n'est pas dessinée. */}
          {!attendParEcrit && (
            <Handle type="source" id={SORTIE_LIBRE} position={Position.Bottom} className="!h-2.5 !w-2.5 !border-2 !border-white !bg-brand-500" title={delaiPose ? t('Le contact a répondu dans le délai : tirez la suite d’ici', 'The contact replied within the delay: drag the next step from here') : t('Tirer une flèche', 'Drag an arrow')} />
          )}
        </>
      )}
    </div>
  );
}

/**
 * Arête courbée avec, au milieu, une poubelle (supprimer) et un + (insérer un bloc entre les deux).
 *
 * SÉLECTIONNÉE, elle passe au bleu de marque et s'épaissit. Sur un scénario chargé, les flèches se croisent
 * et se recouvrent : en cliquer une était le seul moyen de la désigner, mais rien à l'écran ne disait
 * LAQUELLE on venait de désigner, donc ni d'où elle partait ni où elle allait. Le surlignage répond à ça, et
 * les deux blocs qu'elle relie s'annoncent « départ » / « arrivée » (cf. `WFNode`), parce que la couleur
 * seule ne suffit pas quand les deux bouts sont hors de l'écran.
 */
function WFEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerEnd, selected }: EdgeProps) {
  const t = useT();
  const [path, labelX, labelY] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        // `brand-500` de la palette (tailwind.config), en dur parce qu'un attribut SVG `stroke` ne lit pas
        // une classe Tailwind. Épaissie aussi : sur fond gris clair, la couleur seule se voit mal.
        style={selected ? { stroke: brand[500], strokeWidth: 3.5 } : { stroke: ink[300], strokeWidth: 2 }}
      />
      <EdgeLabelRenderer>
        <div
          className="nodrag nopan pointer-events-auto absolute flex gap-1"
          style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
        >
          <button onClick={(ev) => window.dispatchEvent(new CustomEvent('wf-edge-insert', { detail: { edgeId: id, screenX: ev.clientX, screenY: ev.clientY } }))} title={t('Insérer un bloc', 'Insert a block')} className="flex h-5 w-5 items-center justify-center rounded-full border border-ink-300 bg-white text-xs text-brand-600 shadow-mm-sm hover:bg-brand-50"><Icone nom="ajouter" taille="mini" /></button>
          <button onClick={() => window.dispatchEvent(new CustomEvent('wf-edge-delete', { detail: id }))} title={t('Supprimer la flèche', 'Delete arrow')} className="flex h-5 w-5 items-center justify-center rounded-full border border-ink-300 bg-white text-[11px] text-danger shadow-mm-sm hover:bg-danger-50"><Icone nom="fermer" taille="mini" /></button>
        </div>
      </EdgeLabelRenderer>
    </>
  );
}

export const nodeTypes: NodeTypes = { wf: WFNode };
export const edgeTypes: EdgeTypes = { wf: WFEdge };
