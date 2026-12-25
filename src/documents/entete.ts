import type { ParamSource } from '../crm/template';

/**
 * L'EN-TÊTE DOCUMENT PROPRE À CHAQUE DESTINATAIRE. Un modèle à en-tête DOCUMENT peut dire que son document n'est pas le
 * fichier déposé à sa création, mais celui de chaque destinataire. La règle vit dans `template_param_hints`, à la
 * POSITION 0, à côté des sources des variables `{{1}}`…`{{n}}` : aucune résolution de variable ne la voit
 * (`resolveHintParams` parcourt 1..n, `parseParamHints` refuse une position inférieure à 1). Deux sources :
 *  - `{ type: 'field' }` : le document que porte un champ de la fiche (le code du PDF recopié de HubSpot, `hs_calc_document`,
 *    ou l'adresse d'un PDF, recopié à l'envoi : plan du 2026-12-25), envoyé par un scénario (lot B2 du plan
 *    `docs/superpowers/plans/2026-11-12-pdf-par-contact-hubspot.md`) ;
 *  - `{ type: 'variable', key: 'document' }` : le document donné dans l'appel de l'API publique
 *    (`recipients[0].document`, plan `docs/superpowers/plans/2026-12-18-pdf-par-destinataire-api.md`).
 *
 * 🔴 L'invariant : le fichier d'exemple d'un modèle ainsi MARQUÉ (un devis témoin, un bon de réservation témoin) ne part
 * JAMAIS, par aucun chemin. Chaque chemin d'envoi pose donc la MÊME question, `enteteParDestinataire`, et refuse ou
 * fournit le document du destinataire.
 */
export const POSITION_ENTETE = 0;

/** La marque que pose l'API publique (`perRecipientDocument`) : le document vient de l'appel, pas de la fiche. */
export const SOURCE_DOCUMENT_API = { type: 'variable', key: 'document' } as const satisfies ParamSource;

type Indices = ReadonlyArray<{ position: number; source: ParamSource }>;

/**
 * Ce modèle exige-t-il un document par destinataire ? Vrai dès qu'une position 0 existe, QUELLE QUE SOIT sa source : une
 * source qu'on ne saurait pas lire ne doit pas laisser partir le fichier d'exemple. C'est LA question de tout chemin
 * d'envoi qui n'a pas de document à donner (Inbox, carte HubSpot, campagne de la console).
 */
export function enteteParDestinataire(hints: Indices): boolean {
  return hints.some((h) => h.position === POSITION_ENTETE);
}

/** Nom et langue en une clé sans ambiguïté (un nom de modèle ne peut pas contenir de quoi la casser). */
export const cleDuModele = (nom: string, langue: string): string => JSON.stringify([nom, langue]);

/**
 * Les modèles d'un espace qui exigent un document par destinataire, nom et langue réunis (`cleDuModele`) : la même question
 * que `enteteParDestinataire`, pour une liste entière (l'écran Modèles, `GET /v1/templates`).
 */
export function modelesParDestinataire(indices: ReadonlyArray<{ name: string; language: string; position: number; source: ParamSource }>): ReadonlySet<string> {
  return new Set(indices.filter((i) => enteteParDestinataire([i])).map((i) => cleDuModele(i.name, i.language)));
}

/**
 * La clé du champ de fiche qui porte le document de l'en-tête, ou null. Ne sert qu'au SCÉNARIO, qui lit ce champ : null
 * ne veut PAS dire « le fichier du modèle part » (la marque de l'API rend null ici), c'est `enteteParDestinataire` qui le dit.
 */
export function champDEntete(hints: Indices): string | null {
  const h = hints.find((x) => x.position === POSITION_ENTETE);
  return h && h.source.type === 'field' ? h.source.key : null;
}

/** La phrase du refus, la même pour l'Inbox et la carte HubSpot. */
export const MESSAGE_ENTETE_PAR_DESTINATAIRE =
  'Ce modèle envoie un document propre à chaque destinataire : il ne part pas d’ici, seulement d’un scénario ou par l’API, avec le document du destinataire.';

/**
 * Levée AVANT tout appel à Meta par l'envoi d'un modèle à la main (Inbox, carte HubSpot) quand son en-tête est propre à
 * chaque destinataire : ce chemin reçoit l'adresse d'en-tête dans le CORPS de la requête (celle du fichier d'exemple, un
 * devis témoin), et un média non préparé y retomberait sur ce lien (relecture du lot B2). `envoyerModeleDansLeFil` la
 * rend en 422.
 */
export class EnteteDeLaFicheRefusee extends Error {
  constructor() {
    super(MESSAGE_ENTETE_PAR_DESTINATAIRE);
    this.name = 'EnteteDeLaFicheRefusee';
  }
}
