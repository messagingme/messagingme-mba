/**
 * AU NOM DE QUI PARLENT L'AIDE ET L'ASSISTANT DE LA CONSOLE. `null` : au nôtre. Sinon l'espace est celui d'un client d'agence : son
 * agence lui a ouvert la console sous son nom et tient sa formule, ses crédits et sa facture. Il n'y lit ni notre nom, ni une
 * adresse à nous, ni un prix à nous.
 */
export interface Parole {
  nom: string;
  /** L'adresse de sa console, et la nôtre qu'elle remplace. */
  console: string;
  notreConsole: string;
}

const NOTRE_NOM = /Messaging ?Me\b/g;
/** Le nom que nos consignes donnent à une variable d’environnement du site ou de l’application. */
const NOTRE_VARIABLE = /\bMESSAGINGME_/g;
/**
 * Une adresse à nous, site ou e-mail, avec ou sans `https://`. 🔴 Ces motifs lisent des données de la boutique (une charge de webhook,
 * un message) : chacun doit rester LINÉAIRE, sinon un long texte fige l'API de tous les espaces (`tests/agences-parole.test.ts`).
 */
const NOTRE_ADRESSE = String.raw`(?:https?:\/\/)?(?<![\w.@-])[\w.@-]{0,200}messagingme\.[a-z][^\s()»"\\]*`;
const LIEN_A_NOUS = new RegExp(String.raw`\[([^[\]]*)\]\(${NOTRE_ADRESSE}\)`, 'g');
const ENTRE_PARENTHESES = new RegExp(String.raw`(?<!\s)\s*\((?:${NOTRE_ADRESSE}|[^()€]*€[^()]*)\)`, 'g');
/** Ce que l'agence tient à la place de la personne : les numéros que nous fournissons, la ligne de crédit, nos pages de paiement. */
const CE_QUE_L_AGENCE_TIENT = String.raw`(?:num[ée]ros?|numbers?)\s[^.]{0,30}?fournis?\b|\bvous\s(?:en\s)?fourni(?:t|ssons)|provided\s(?:by|number)|\bwe\s(?:can\s)?provide`
  + String.raw`|ligne\sde\scrédit|credit\sline|page\sOffre|Offer\spage|Paramètres\s>\sOffre|Settings\s>\s(?:Offer|Plan)|Stripe`;
/** La même ligne de crédit, en incise : l'incise part, la phrase qui dit de poser sa carte chez Meta reste. */
const INCISE = /(?:,\s(?:sauf\savec\sla\sligne\sde\scrédit|(?:except|unless)[^.,]*credit\sline)|\s:\sla\sligne\sde\scrédit\sn|:\sthe\scredit\sline\sis\snot)[^.*]{0,400}(?=[.*])/g;
/** La même, dans une alternative : l'autre branche, la carte chez Meta, reste. */
const ALTERNATIVE = /,\s(?:ni\sligne\sde\scrédit\sépuisée|ou\sla\sligne\sde\scrédit\set\sson\scrédit\sWhatsApp)/g;
const AVEC_OU_SINON = /Avec\sla\sligne\sde\scrédit,\s[^.;]{0,300}\s;\ssinon,\sc/g;
/** Une phrase à taire : un prix, notre adresse, une commande de notre plugin, ou ce que l'agence tient. */
const A_TAIRE = new RegExp(String.raw`€|\+44|/messagingme:|${CE_QUE_L_AGENCE_TIENT}|${NOTRE_ADRESSE}`, 'i');

/** Un texte qui part à l'écran, dit au nom de l'agence. */
export function dire(texte: string, p: Parole | null): string {
  if (p === null) return texte;
  return texte.replaceAll(p.notreConsole, () => p.console)
    .replace(LIEN_A_NOUS, '$1')
    .replace(new RegExp(NOTRE_ADRESSE, 'g'), () => p.nom)
    .replace(NOTRE_VARIABLE, 'WHATSAPP_')
    .replace(NOTRE_NOM, () => p.nom);
}

/**
 * Une source que le modèle lit, ou qu'une personne relit (fiche d'aide, FAQ, recette, consigne) : la même, sans les phrases qui
 * donnent un prix ou notre site. 🔴 Le modèle ne répète pas un prix qu'il n'a pas lu : le retirer d'ici vaut mieux que le lui interdire.
 */
export function source(texte: string, p: Parole | null): string {
  if (p === null) return texte;
  const sans = texte.replaceAll(p.notreConsole, () => p.console).replace(LIEN_A_NOUS, '$1').replace(ENTRE_PARENTHESES, '').replace(INCISE, '')
    .replace(ALTERNATIVE, '').replace(AVEC_OU_SINON, 'C')
    .split(/(\n{2,}|\n(?=[ \t]*(?:[-*]|\d+\.) |\*\*))/)
    .map((bloc) => (A_TAIRE.test(bloc) ? (bloc.match(/[\s\S]+?(?:[.!?…][»)*]*(?=\s|$)|$)/g) ?? []).filter((phrase) => !A_TAIRE.test(phrase)).join('') : bloc))
    .join('');
  return dire(sans, p);
}

/** Les fiches d'aide qui parlent de nos offres, de nos paiements, de nos numéros ou de nos agences : le client d'une agence n'en a pas l'usage. */
export const FICHES_TUES: ReadonlySet<string> = new Set([
  'choisir-mon-offre', 'recharger-le-credit-ia', 'recharger-le-credit-whatsapp', 'payer-ses-messages-sans-carte-chez-meta',
  'numero-fourni-par-messaging-me', 'lancer-mon-agence', 'gerer-les-clients-de-mon-agence', 'mettre-un-client-en-route', 'utiliser-l-aide-de-la-console',
  'abonnement-du-numero-fourni',
]);
/** `cle` : le nom de la fiche, ou celui d'un de ses morceaux (`<fiche>#<n>`). */
export const ficheServie = (cle: string, p: Parole | null): boolean => p === null || !FICHES_TUES.has(cle.replace(/#\d+$/, ''));

/** Les entrées de la FAQ dans le même cas, et celles du plugin, qui porte notre nom. */
const FAQ_TUE: ReadonlySet<string> = new Set([
  'numero-fourni', 'numero-britannique', 'espace-free-plein', 'resilier', 'ajouter-un-collegue', 'mettre-a-jour-le-plugin', 'serveur-ajoute-a-la-main',
  // Les plafonds d'appels de nos formules : un marchand n'en a pas (`appelsHorsVente`), et il lirait nos formules et des chiffres faux pour lui.
  'limites-d-appels',
]);
export const entreeServie = (id: string, p: Parole | null): boolean => p === null || !FAQ_TUE.has(id);
