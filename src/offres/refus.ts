import { config } from '../config';
import {
  CONTACTS_PAR_PACK, DROITS, ORDRE_DES_OFFRES, PRIX_PACK_CONTACTS_HT_CENTIMES, PRIX_SIEGE_BUSINESS_HT_CENTIMES, PRIX_SOLO_HT_CENTIMES,
  type Fonction, type Limites, type Offre,
} from './offres';
import { refus, type Refus } from '../lib/issue';
import { PLAFOND_JOUR_DES_LE, plafondDuJourEnVigueur } from '../auth/plafond-jour';
import { plafondDuMoisEnVigueur } from '../auth/plafond-mois';
import { prixLisible, type Devise } from '../../web/lib/partage/devises';

/**
 * LES REFUS DE L'OFFRE (lot 6, spec § 8). Statut 402 pour les deux : il ne se confond pas avec le 403 d'un droit de clé
 * manquant (`missing_scope`), qui ne se règle pas en payant. La phrase dit quoi faire, pour que l'assistant d'un
 * développeur la relaie telle quelle ; `upgradeUrl` mène à la page de l'offre de la console.
 */
export const STATUT_REFUS_OFFRE = 402;

/** Les limites qu'un geste peut atteindre (les autres se lisent sans refuser). */
export type NomLimite = Extract<keyof Limites, 'utilisateurs' | 'admins' | 'contacts' | 'envoisModelesMois' | 'automations' | 'suppressionsJour' | 'adressesWebhook' | 'stockageOctets' | 'clesApi' | 'widgets' | 'tableaux' | 'numeros'>;

/**
 * Le siège à acheter pour lever la limite d'utilisateurs d'un Pro (spec offres v2, livraison 7) : le nombre de sièges visé
 * et le prix HT de la formule du Pro. Le refus d'une invitation le porte : la console propose l'achat, Claude le redit.
 */
export interface SiegeRequis {
  cible: number;
  periodicite: 'mois' | 'an';
  prixHtCentimes: number;
  /** Celle du prix, et de l'abonnement. */
  devise: Devise;
}

/**
 * Ce que le refus sait de l'espace, quand l'appelant le sait : son offre (la grille ne suffit plus à la deviner dès qu'un
 * Pro a des sièges, 4 utilisateurs n'étant la limite d'aucune offre), et le siège qui la lève.
 */
export interface ContexteLimite {
  offre?: Offre;
  siege?: SiegeRequis;
  /** Le rang d'un numéro gelé dans son compte (0 pour le principal, `src/comptes/gel.ts`) : la formule à nommer est celle qui le couvre. */
  rang?: number;
}

/** Une limite de l'offre est atteinte : levée par le magasin ou la fabrique, traduite en 402 par l'appelant. */
export class LimiteOffreError extends Error {
  constructor(readonly tenantId: string, readonly limite: NomLimite, readonly max: number, readonly contexte: ContexteLimite = {}) {
    super(phraseLimite(limite, max, contexte));
    this.name = 'LimiteOffreError';
  }
}

const LIBELLE_FONCTION: Record<Fonction, string> = {
  inbox: 'l’Inbox', scenarios: 'le constructeur de scénarios', statistiques: 'les statistiques',
  agent_meta: 'l’agent de Meta', aide: 'l’assistant d’aide', assistants: 'les assistants de configuration',
  analyse: 'l’analyse des conversations', publicites: 'les publicités', email: 'l’e-mail', chaines: 'les chaînes',
  crm: 'les connecteurs Salesforce, Dynamics et Batch', rcs: 'le RCS', performance_lab: 'le Performance Lab', console: 'la console complète',
  widget_personnalise: 'le widget personnalisable', groupes: 'les groupes de l’Inbox',
  hubspot: 'HubSpot', analyse_avancee: 'l’analyse des conversations dans les automations, le ciblage et les statistiques',
  tableaux: 'les tableaux de bord personnalisés', email_aller_retour: 'la réception des réponses par e-mail dans l’Inbox',
};

/** Un nombre écrit à la française (« 5 000 contacts ») : la phrase est lue par une personne, ou redite par Claude. */
const nb = (m: number): string => m.toLocaleString('fr-FR');

const LIBELLE_LIMITE: Record<NomLimite, (max: number, contexte: ContexteLimite) => string> = {
  utilisateurs: (m) => `${m} utilisateur${m > 1 ? 's' : ''}`,
  admins: (m) => `${m} administrateur${m > 1 ? 's' : ''}`,
  // Toutes les offres comptent ceux qui écrivent (décision de Julien du 2026-11-25), Entreprise comprise.
  contacts: (m) => `${nb(m)} contacts, ceux qui vous écrivent compris`,
  envoisModelesMois: (m) => `${nb(m)} envois de modèles par mois (les réponses dans les 24 h ne comptent pas)`,
  automations: (m) => `${nb(m)} automations`,
  suppressionsJour: (m) => `${nb(m)} suppressions de contacts par jour`,
  adressesWebhook: (m) => `${m} adresse${m > 1 ? 's' : ''} de webhook sortant actives`,
  stockageOctets: (m) => `${Math.round(m / (1024 * 1024))} Mo de fichiers dans la médiathèque`,
  widgets: (m) => `${m} widget${m > 1 ? 's' : ''} WhatsApp`,
  // Un espace descendu de l'Entreprise en garde plus : en supprimer UN ne suffirait pas, la phrase dit le seuil.
  tableaux: (m) => `${m} tableaux enregistrés (il en faut moins de ${m} pour en créer un autre)`,
  clesApi: (m) => `${m} clés d’API actives (révoquez-en une pour en créer une autre ; la clé de l’agent de Meta ne compte pas)`,
  // Les numéros d'un compte (spec du 2026-12-29) : la phrase ne nomme que la formule qui en couvre plus.
  numeros: (m) => `${m} numéro${m > 1 ? 's' : ''} WhatsApp`,
};

/**
 * Les packs de contacts se paient-ils en ligne ? Les mêmes conditions que la page de l'offre (`src/index.ts`), pour le Pro
 * comme pour le Business (qui ne prend que le prix mensuel, posé avec l'annuel ou pas du tout, `src/config.ts`).
 */
export function packsContactsEnVente(): boolean {
  return config.STRIPE_SECRET_KEY !== '' && config.STRIPE_PRIX_PACK_CONTACTS_MOIS !== '' && config.STRIPE_PRIX_PACK_CONTACTS_AN !== '';
}

/** La page de l'offre dans la console. */
export function adresseOffre(): string {
  return `${config.APP_URL.replace(/\/+$/, '')}/offre`;
}

/**
 * Le Solo se paie-t-il en ligne ? (Stripe câblé et ses deux prix posés, spec du 2026-12-16.) Hors vente, aucun refus ne le
 * propose : « passez en Solo » mènerait à une page qui ne le vend pas.
 */
export function soloEnVente(): boolean {
  return config.STRIPE_SECRET_KEY !== '' && config.STRIPE_PRIX_SOLO_MOIS !== '' && config.STRIPE_PRIX_SOLO_AN !== '';
}

/** Leur nom public. */
const NOM_OFFRE: Record<Offre, string> = { base: 'Free', solo: 'Solo', pro: 'Pro', business: 'Business', entreprise: 'Entreprise' };

/** Les offres qu'un refus peut proposer, de la moins chère à la plus chère : le Solo seulement quand il est en vente. */
function offresProposables(): readonly Offre[] {
  return soloEnVente() ? ORDRE_DES_OFFRES : ORDRE_DES_OFFRES.filter((o) => o !== 'solo');
}

/**
 * Un prix entre parenthèses, tant que l'euro est la seule devise en vente : ces refus ne savent pas dans quelle devise l'espace
 * paie, et un prix en euros serait faux pour qui paie en livres. La page Offre, dont ils donnent l'adresse, dit le sien.
 */
const siEnEuros = (texte: string): string => (config.DEVISES_EN_VENTE.every((d) => d === 'eur') ? ` (${texte})` : '');

/** « Solo (15 € HT par mois) » : le Solo se propose avec son prix (spec du 2026-12-16) ; les autres, par leur nom. */
function nomPropose(o: Offre): string {
  return o === 'solo' ? `Solo${siEnEuros(`${nb(PRIX_SOLO_HT_CENTIMES.mois / 100)} € HT par mois`)}` : NOM_OFFRE[o];
}

/** L'offre dont c'est la limite dans la grille, la moins chère d'abord ; `null` pour une valeur hors grille (un devis). */
function offreDeLaLimite(limite: NomLimite, max: number): Offre | null {
  return ORDRE_DES_OFFRES.find((o) => DROITS[o].limites[limite] === max) ?? null;
}

/**
 * L'offre qui lève une limite (spec offres v2) : la première, après celle dont c'est la limite dans la grille, qui va plus
 * haut. Le refus ne connaît pas l'offre de l'espace, mais la grille la dit : 100 contacts est la limite de la Free, 3
 * utilisateurs celle du Pro. `null` pour une limite qui n'est pas dans la grille (une Entreprise réglée sur devis).
 * `auDela` : ce que l'offre proposée doit dépasser. Le maximum atteint, sauf pour un numéro gelé, dont c'est le rang : le
 * troisième numéro d'un compte revenu en Free a besoin du Pro, le Solo ne lui rendrait rien.
 */
function offreQuiLeve(limite: NomLimite, max: number, auDela = max): Offre | null {
  const de = offreDeLaLimite(limite, max);
  if (de === null) return null;
  // Le Solo partage plusieurs limites avec la Free (1 utilisateur, 1 widget, 10 automations) : il ne les lève pas, et la
  // recherche passe au Pro. Il lève les 100 contacts de la Free (250).
  const rang = ORDRE_DES_OFFRES.indexOf(de);
  return offresProposables().filter((o) => ORDRE_DES_OFFRES.indexOf(o) > rang).find((o) => {
    const v = DROITS[o].limites[limite];
    return v === null || v > auDela;
  }) ?? null;
}

export function phraseLimite(limite: NomLimite, max: number, contexte: ContexteLimite = {}): string {
  // Le Pro a lui-même un quota de stockage : « passez en Pro » serait faux pour lui. Ce qui libère, c'est de supprimer.
  if (limite === 'stockageOctets') {
    return `Limite de votre offre atteinte : ${LIBELLE_LIMITE[limite](max, contexte)}. Supprimez des fichiers inutilisés, ou changez d’offre : ${adresseOffre()}`;
  }
  // Les utilisateurs d'un Pro (livraison 7) : un siège les lève, au prix de sa formule ; sinon le Business (spec Business).
  if (limite === 'utilisateurs' && contexte.offre === 'pro') {
    const s = contexte.siege;
    const suite = s
      ? `Ajoutez un utilisateur (${prixLisible(s.prixHtCentimes, s.devise, 'fr')} HT par ${s.periodicite}) en invitant le membre depuis « Compte & équipe », ou passez en Business`
      : 'Passez en Business pour la lever';
    return `Limite de votre offre atteinte : ${LIBELLE_LIMITE[limite](max, contexte)}. ${suite} : ${adresseOffre()}`;
  }
  // Les contacts d'un Pro (2026-11-24) : un pack de 1 000 les lève, au prix de sa formule, quand les packs sont en vente ;
  // sinon le Business. La limite d'un Pro qui a des packs n'est dans aucune grille : c'est l'offre connue qui décide.
  if (limite === 'contacts' && contexte.offre === 'pro') {
    const suite = packsContactsEnVente()
      ? `Ajoutez ${nb(CONTACTS_PAR_PACK)} contacts depuis la page Offre${siEnEuros(`${nb(PRIX_PACK_CONTACTS_HT_CENTIMES.mois / 100)} € HT par mois, `
        + `${nb(PRIX_PACK_CONTACTS_HT_CENTIMES.an / 100)} € HT par an avec la formule Pro annuelle`)}, ou passez en Business`
      : 'Passez en Business pour la lever';
    return `Limite de votre offre atteinte : ${LIBELLE_LIMITE[limite](max, contexte)}. ${suite} : ${adresseOffre()}`;
  }
  // Les contacts d'un Business ou d'une Entreprise (2026-11-25) : la grille ne devine plus leur limite (un Business réglé à
  // 1 000 contacts lirait « passez en Business »), l'offre connue décide. Le Business achète un pack de 1 000, au prix
  // mensuel, quand les packs sont en vente (2026-11-26) ; sinon, comme l'Entreprise, il les demande au Support.
  if (limite === 'contacts' && (contexte.offre === 'business' || contexte.offre === 'entreprise')) {
    const suite = contexte.offre === 'entreprise'
      ? 'Demandez plus de contacts depuis le Support'
      : packsContactsEnVente()
        ? `Ajoutez ${nb(CONTACTS_PAR_PACK)} contacts depuis la page Offre${siEnEuros(`${nb(PRIX_PACK_CONTACTS_HT_CENTIMES.mois / 100)} € HT par mois`)}, ou passez en Entreprise`
        : 'Demandez plus de contacts depuis le Support, ou passez en Entreprise';
    return `Limite de votre offre atteinte : ${LIBELLE_LIMITE[limite](max, contexte)}. ${suite} : ${adresseOffre()}`;
  }
  // Les utilisateurs d'un Business (spec Business) : Julien relève la limite dans /ops, facturée hors Stripe, quelle
  // qu'elle soit (la grille ou une limite posée) ; aucun siège ne s'achète en ligne.
  if (limite === 'utilisateurs' && contexte.offre === 'business') {
    return `Limite de votre offre atteinte : ${LIBELLE_LIMITE[limite](max, contexte)}. Demandez un utilisateur de plus`
      + `${siEnEuros(`${nb(PRIX_SIEGE_BUSINESS_HT_CENTIMES.mois / 100)} € HT par mois`)} depuis le Support, ou passez en Entreprise : ${adresseOffre()}`;
  }
  const o = offreQuiLeve(limite, max, contexte.rang);
  const suite = o === null ? 'Contactez-nous pour la relever' : `Passez en ${nomPropose(o)} pour la lever`;
  return `Limite de votre offre atteinte : ${LIBELLE_LIMITE[limite](max, contexte)}. ${suite} : ${adresseOffre()}`;
}

export function corpsRefusFonction(fonction: Fonction, quoi: string = LIBELLE_FONCTION[fonction]): { error: string; code: 'plan_feature_unavailable'; fonction: Fonction; upgradeUrl: string } {
  // L'offre la moins chère qui ouvre la fonction : le CRM n'est qu'en Entreprise, « passez en Pro » y serait faux.
  // La console et l'Inbox s'ouvrent au Solo quand il est en vente (spec du 2026-12-16), au Pro sinon.
  const o = offresProposables().find((x) => DROITS[x].fonctions.has(fonction)) ?? 'pro';
  return {
    error: `Votre offre ne comprend pas ${quoi}. Passez en ${nomPropose(o)} : ${adresseOffre()}`,
    code: 'plan_feature_unavailable',
    fonction,
    upgradeUrl: adresseOffre(),
  };
}

/**
 * Le même refus, en `Refus` d'une fonction partagée entre la route et l'outil MCP (`src/lib/issue.ts`) : la route le
 * traduit en 402 avec le corps de `corpsRefusFonction`, l'outil en refus lisible avec la même phrase (lot 6, B2a). `quoi`
 * nomme ce qui est refusé quand la fonction de la grille en couvre plusieurs : « la console complète » n'y dirait rien.
 */
export function refusFonction(fonction: Fonction, quoi?: string): Refus {
  const c = corpsRefusFonction(fonction, quoi);
  return refus(STATUT_REFUS_OFFRE, c.error, { code: c.code, fonction: c.fonction, upgradeUrl: c.upgradeUrl });
}

/**
 * Ce qu'un AGENT lit quand un outil est refusé hors offre (lot 6, B2a) : l'agent de Meta comme un agent IA peuvent redire
 * leur raison au contact final, qui n'a pas à apprendre l'abonnement de la marque. Ni offre, ni prix, ni lien.
 */
export const INDISPONIBLE_POUR_LE_MODELE = 'ce contenu n’est pas disponible en ce moment : continue la conversation sans lui';

/**
 * Le corps d'un 402 de limite. `siege` (livraison 7) : seulement quand un siège lève la limite d'utilisateurs d'un Pro ; le
 * code reste `plan_limit_reached`, le contrat que l'API et Claude connaissent.
 */
export function corpsRefusLimite(e: LimiteOffreError): {
  error: string; code: 'plan_limit_reached'; limite: NomLimite; max: number; upgradeUrl: string; siege?: SiegeRequis;
} {
  return {
    error: e.message, code: 'plan_limit_reached', limite: e.limite, max: e.max, upgradeUrl: adresseOffre(),
    ...(e.contexte.siege ? { siege: e.contexte.siege } : {}),
  };
}

/**
 * LES PLAFONDS D'APPELS QUI SE VENDENT (`Limites.appelsJour` et, pour les mêmes formules, `appelsHeure` ;
 * `src/auth/plafond-jour.ts`), tels qu'ils se DISENT : au refus (le 429 de `/v1`, le résultat d'outil de `/mcp`) et dans
 * la ligne que chaque appel d'outil réussi porte (`lignePlafondDuJour`).
 *
 * 🔴 CES TEXTES NE NOMMENT QU'UNE SORTIE, LA FORMULE PAYANTE ET SON ADRESSE (décision de Julien du 2026-12-27). Aucun ne dit
 * comment rester sous un plafond ni le relever autrement : la limite, quand elle repart, la formule qui en ouvre plus.
 */

/**
 * Ce qu'un texte de plafond dit de la SUITE. `sansOffre` : pour un client qui ne doit recevoir aucune offre (ceux
 * d'OpenAI, `src/mcp/vente.ts`, où un plugin ne vend aucune montée en gamme mais peut dire qu'une autre offre existe et
 * renvoyer vers une page d'information). Le texte ne nomme alors NI la formule suivante NI ce qu'elle ouvre : il dit
 * qu'une autre formule relève la limite, et l'adresse, que `sansLienDeVente` réécrit en page des tarifs.
 */
export interface DireLePlafond {
  sansOffre?: boolean;
}

/** L'offre dont `max` est le plafond du jour dans la grille, la moins chère d'abord ; `null` hors grille. */
function offreDuPlafondDuJour(max: number): Offre | null {
  return ORDRE_DES_OFFRES.find((o) => DROITS[o].limites.appelsJour === max) ?? null;
}

/**
 * La formule dont `max` est le plafond par HEURE, parmi celles qui ont un plafond du jour (la Free et le Solo) : ce sont
 * elles dont les appels se vendent. `null` ailleurs : le refus de l'heure d'un Pro, d'un Business, d'un espace réglé à
 * la main ou d'un espace dans ses 24 premières heures garde son texte de débit, sans formule à proposer.
 */
function offreDuPlafondDeLHeure(max: number): Offre | null {
  return ORDRE_DES_OFFRES.find((o) => DROITS[o].limites.appelsJour !== null && DROITS[o].limites.appelsHeure === max) ?? null;
}

/** « en offre Free », « en formule Solo » : la formule dont c'est le plafond, comme les e-mails de limite la nomment. */
const enFormule = (o: Offre | null): string => (o === null ? '' : o === 'solo' ? ' en formule Solo' : ` en offre ${NOM_OFFRE[o]}`);

/** « la formule Solo (15 € HT par mois) », « l’offre Pro » : la formule proposée, le Solo avec son prix. */
const laFormule = (o: Offre): string => (o === 'solo' ? `la formule ${nomPropose(o)}` : `l’offre ${nomPropose(o)}`);

/** La première formule proposable, après `de`, qui ouvre plus de `limite` (ou n'en a pas) ; le Solo seulement en vente. */
function formuleQuiOuvrePlus(de: Offre, limite: 'appelsMois' | 'appelsJour' | 'appelsHeure'): Offre | undefined {
  const rang = ORDRE_DES_OFFRES.indexOf(de);
  const max = DROITS[de].limites[limite];
  return offresProposables().filter((x) => ORDRE_DES_OFFRES.indexOf(x) > rang).find((x) => {
    const v = DROITS[x].limites[limite];
    return max !== null && (v === null || v > max);
  });
}

const majuscule = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * La phrase du refus du JOUR : le plafond, quand il repart, la formule qui en ouvre plus et l'adresse de l'offre. Un
 * plafond qui n'est celui d'aucune formule ne propose rien, plutôt qu'une formule devinée.
 */
export function phrasePlafondDuJour(max: number, dire: DireLePlafond = {}): string {
  const de = offreDuPlafondDuJour(max);
  const o = de === null ? undefined : formuleQuiOuvrePlus(de, 'appelsJour');
  const v = o === undefined ? null : DROITS[o].limites.appelsJour;
  const suite = o === undefined ? null
    : dire.sansOffre === true ? 'une autre formule relève cette limite'
      : v === null ? `${laFormule(o)} n’a pas de plafond par jour` : `${laFormule(o)} en permet ${nb(v)}`;
  return `Limite du jour atteinte : ${nb(max)} appels par jour${enFormule(de)}, remise à zéro à minuit (heure de Paris).`
    + (suite === null ? '' : ` ${majuscule(suite)} : ${adresseOffre()}`);
}

/** Le corps du 429 de `/v1` quand le plafond du jour refuse : le code des quotas du jour, la limite et l'adresse de l'offre. */
export function corpsRefusPlafondDuJour(max: number): { error: string; code: 'quota_exceeded'; limite: 'appelsJour'; max: number; upgradeUrl: string } {
  return { error: phrasePlafondDuJour(max), code: 'quota_exceeded', limite: 'appelsJour', max, upgradeUrl: adresseOffre() };
}

/**
 * La phrase du refus du MOIS (`Limites.appelsMois`, `src/auth/plafond-mois.ts`) : les mêmes règles que celle du jour, dont une
 * formule, une seule sortie. Un plafond qui n'est celui d'aucune formule ne propose rien.
 */
export function phrasePlafondDuMois(max: number, dire: DireLePlafond = {}): string {
  const de = ORDRE_DES_OFFRES.find((o) => DROITS[o].limites.appelsMois === max) ?? null;
  const o = de === null ? undefined : formuleQuiOuvrePlus(de, 'appelsMois');
  const v = o === undefined ? null : DROITS[o].limites.appelsMois;
  const suite = o === undefined ? null
    : dire.sansOffre === true ? 'une autre formule relève cette limite'
      : v === null ? `${laFormule(o)} n’a pas de plafond par mois` : `${laFormule(o)} en permet ${nb(v)}`;
  return `Limite du mois atteinte : ${nb(max)} appels par mois${enFormule(de)}, remise à zéro le 1er du mois prochain (heure de Paris).`
    + (suite === null ? '' : ` ${majuscule(suite)} : ${adresseOffre()}`);
}

/** Le corps du 429 de `/v1` quand le plafond du mois refuse : le même code que le jour, sa limite à lui. */
export function corpsRefusPlafondDuMois(max: number): { error: string; code: 'quota_exceeded'; limite: 'appelsMois'; max: number; upgradeUrl: string } {
  return { error: phrasePlafondDuMois(max), code: 'quota_exceeded', limite: 'appelsMois', max, upgradeUrl: adresseOffre() };
}

/**
 * La phrase du refus de l'HEURE, quand c'est celle d'une formule qui vend ses appels et qu'une formule plus haute en ouvre
 * davantage : « Limite de l’heure atteinte : 100 appels par heure en offre Free. La formule Solo (15 € HT par mois) en
 * permet 250 : <adresse> ». `null` sinon : le refus garde alors son texte de débit.
 */
export function phrasePlafondDeLHeure(max: number, dire: DireLePlafond = {}): string | null {
  const de = offreDuPlafondDeLHeure(max);
  const o = de === null ? undefined : formuleQuiOuvrePlus(de, 'appelsHeure');
  if (de === null || o === undefined) return null;
  const v = DROITS[o].limites.appelsHeure;
  const suite = dire.sansOffre === true ? 'une autre formule relève cette limite'
    : v === null ? `${laFormule(o)} n’a pas de plafond par heure` : `${laFormule(o)} en permet ${nb(v)}`;
  return `Limite de l’heure atteinte : ${nb(max)} appels par heure${enFormule(de)}. ${majuscule(suite)} : ${adresseOffre()}`;
}

/** Le corps du 429 de `/v1` quand l'heure d'une telle formule refuse : le code du débit, comme avant, et l'adresse de l'offre. */
export function corpsRefusPlafondDeLHeure(max: number): { error: string; code: 'rate_limited'; limite: 'appelsHeure'; max: number; upgradeUrl: string } | null {
  const error = phrasePlafondDeLHeure(max);
  return error === null ? null : { error, code: 'rate_limited', limite: 'appelsHeure', max, upgradeUrl: adresseOffre() };
}

/** Un jour `AAAA-MM-JJ` écrit pour une personne : « 29 décembre 2026 ». */
const jourLisible = (jour: string): string =>
  new Date(`${jour}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** À partir de quelle part du plafond du mois, du jour ou de l'heure, la ligne d'un appel devient complète et fait prévenir la personne. */
export const SEUIL_LIGNE_COMPLETE_PCT = 80;

/**
 * LA LIGNE DES PLAFONDS, que chaque appel d'outil réussi par `/mcp` porte à la suite de son résultat (décision de Julien du
 * 2026-12-27 : « dès que quelqu'un fait des appels, préciser les limites ») : qui pilote par une IA doit SAVOIR ses
 * plafonds avant de buter dessus, celui de l'heure (`maxHeure`, celui de sa formule), celui du jour, et celui du mois
 * (`maxMois`) une fois qu'il s'applique. `desLe` : ils ne s'appliquent pas encore, la ligne dit leur date.
 *
 * Deux formes, un seul constructeur :
 *  - la ligne COMPLÈTE, avec la remise à zéro et la seule formule qui en ouvre plus : celle des trois lectures d'état
 *    (`get_account_status`, `get_plan`, `get_setup_state`), toujours, et celle de tout appel dès `SEUIL_LIGNE_COMPLETE_PCT`
 *    % du plafond du mois, du jour ou de l'heure (`consommeHeure`). À ce seuil, elle demande en plus à l'assistant de le
 *    dire à la personne (décision de Julien du 2026-12-30) : elle seule peut changer de formule, et elle ne lit pas cette ligne ;
 *  - la ligne COURTE (`courteAvantLeSeuil`), les limites et le consommé, sur tout autre appel sous ce seuil.
 * `sansOffre` (`DireLePlafond`) : la ligne complète dit qu'une autre formule relève ces limites, sans la nommer ; la
 * courte ne change pas, elle ne dit que les limites de l'espace.
 */
export function lignePlafondDuJour(
  etat: {
    max: number; consomme: number | null; desLe: string | null; maxHeure?: number | null; consommeHeure?: number | null;
    maxMois?: number | null; consommeMois?: number | null;
  },
  dire: DireLePlafond & { courteAvantLeSeuil?: boolean } = {},
): string {
  const de = offreDuPlafondDuJour(etat.max);
  const o = de === null ? undefined : formuleQuiOuvrePlus(de, 'appelsJour');
  const heure = etat.maxHeure ?? null;
  const cetteHeure = heure === null ? null : etat.consommeHeure ?? null;
  const mois = etat.maxMois ?? null;
  const ceMois = mois === null ? null : etat.consommeMois ?? null;
  /** Ce qu'il reste d'appels une fois le seuil passé, l'infini avant. */
  const reste = (n: number | null, max: number): number => n !== null && n >= Math.ceil((max * SEUIL_LIGNE_COMPLETE_PCT) / 100) ? max - n : Infinity;
  // Plusieurs seuils passés : la limite qui refusera la première ; à égalité celle dont le refus dure le plus longtemps (l'ordre
  // de la liste, que le tri garde).
  const seuil = [
    ...(mois === null ? [] : [{ reste: reste(ceMois, mois), dit: `${nb(mois)} appels dans le mois, les suivants sont refusés jusqu’au 1er du mois prochain (heure de Paris)` }]),
    { reste: reste(etat.consomme, etat.max), dit: `${nb(etat.max)} appels dans la journée, les suivants sont refusés jusqu’à minuit (heure de Paris)` },
    ...(heure === null ? [] : [{ reste: reste(cetteHeure, heure), dit: `${nb(heure)} appels dans l’heure, les suivants sont refusés jusqu’à l’heure suivante` }]),
  ].filter((s) => s.reste < Infinity).sort((a, b) => a.reste - b.reste)[0]?.dit ?? null;
  const parMois = mois === null ? '' : ` et ${nb(mois)} par mois`;
  const etOuVirgule = mois === null ? ' et' : ',';
  if (dire.courteAvantLeSeuil === true && seuil === null) {
    const courtes = `${heure === null ? `${nb(etat.max)} appels par jour` : `${nb(heure)} appels par heure${etOuVirgule} ${nb(etat.max)} par jour`}${parMois}`;
    if (etat.desLe !== null || etat.consomme === null) {
      return `${etat.desLe === null ? '' : `À partir du ${jourLisible(etat.desLe)} : `}${courtes}${enFormule(de)}.`;
    }
    return `${heure === null ? 'Plafond du jour' : 'Plafonds'} : ${courtes}${enFormule(de)}, ${nb(Math.min(etat.consomme, etat.max))} utilisés aujourd’hui`
      + `${mois === null || ceMois === null ? '' : ` et ${nb(Math.min(ceMois, mois))} ce mois-ci`}.`;
  }
  const limites = (heure === null
    ? `${nb(etat.max)} appels à l’API et au MCP par jour`
    : `${nb(heure)} appels à l’API et au MCP par heure${etOuVirgule} ${nb(etat.max)} par jour`) + parMois;
  let suite: string | null = null;
  if (o !== undefined) {
    const [h, j, m] = [DROITS[o].limites.appelsHeure, DROITS[o].limites.appelsJour, mois === null ? undefined : DROITS[o].limites.appelsMois];
    const niMois = m === null ? ' ni par mois' : '';
    const etMois = m == null ? '' : ` et ${nb(m)}`;
    suite = heure === null || h === null
      ? (j === null ? `${laFormule(o)} n’a pas de plafond par jour${niMois}` : `${laFormule(o)} en ouvre ${nb(j)}${etMois}`)
      : (j === null ? `${laFormule(o)} en ouvre ${nb(h)} par heure, sans plafond par jour${niMois}`
        : `${laFormule(o)} en ouvre ${nb(h)}${etMois === '' ? ' et' : ','} ${nb(j)}${etMois}`);
  }
  const seule = suite === null ? '' : dire.sansOffre === true ? ` Une autre formule relève ces limites : ${adresseOffre()}` : ` Seule ${suite} : ${adresseOffre()}`;
  const titre = heure === null ? 'Plafond du jour' : 'Plafonds';
  const remise = `${heure === null && mois === null ? 'remise à zéro à minuit' : 'remise à zéro du jour à minuit'}${mois === null ? '' : ' et du mois le 1er'} (heure de Paris)`;
  if (etat.desLe !== null || etat.consomme === null) {
    const quand = etat.desLe === null ? '' : `À partir du ${jourLisible(etat.desLe)} : `;
    return `${quand}${limites}${enFormule(de)}, ${remise}.${seule}`;
  }
  const duJour = nb(Math.min(etat.consomme, etat.max));
  const duMois = mois === null || ceMois === null ? '' : ` et ${nb(Math.min(ceMois, mois))} ce mois-ci`;
  const utilises = (cetteHeure === null ? `${duJour} utilisés aujourd’hui`
    : `${nb(cetteHeure)} utilisés depuis le début de l’heure${duMois === '' ? ' et' : ','} ${duJour} aujourd’hui`) + duMois;
  const prevenir = seuil === null ? '' : ` Dis-le à la personne si ce n’est pas déjà fait : à ${seuil}.`;
  return `${titre} : ${limites}${enFormule(de)}, ${utilises}, ${remise}.${prevenir}${seule}`;
}

/** Un jour `AAAA-MM-JJ` en anglais : « 29 December 2026 ». */
const jourLisibleEnAnglais = (jour: string): string =>
  new Date(`${jour}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/**
 * LA PHRASE DES PLAFONDS QUE TOUTE IA LIT EN OUVRANT SA SESSION (`instructions` de `initialize`, `src/mcp/serveur.ts`), en
 * anglais comme le reste des instructions : les appels sont limités par la formule, par heure, par jour et, dès
 * `PLAFOND_MOIS_DES_LE`, par mois, avec les valeurs des formules plafonnées LUES DANS LA GRILLE, la première formule sans plafond par jour, où l'espace lit ses
 * limites, et ce qui arrive au-delà. Tant que `PLAFOND_JOUR_DES_LE` n'est pas atteint, elle dit à partir de quand.
 *
 * 🔴 LA MÊME POUR TOUS LES CLIENTS, ceux d'OpenAI compris : elle ne porte NI prix NI lien, et pour la suite elle dit
 * seulement qu'une formule plus haute relève ces limites. Les valeurs de la Free et du Solo sont des limites, pas une offre.
 * `null` : le levier d'urgence est tiré (`API_PLAFOND_JOUR=0`), ou aucune formule en vente n'a de plafond du jour.
 */
export function phraseDesPlafondsPourUneIa(instantMs: number, dire: DireLePlafond = {}): string | null {
  if (config.API_PLAFOND_JOUR === 0) return null;
  const en = (n: number): string => n.toLocaleString('en-US');
  const auMois = plafondDuMoisEnVigueur(instantMs);
  const plafonnees = offresProposables().flatMap((o) => {
    const { appelsHeure: h, appelsJour: j, appelsMois: m } = DROITS[o].limites;
    if (h === null || j === null) return [];
    return [`${NOM_OFFRE[o]} allows ${en(h)} calls an hour${auMois && m !== null ? `, ${en(j)} a day and ${en(m)} a month` : ` and ${en(j)} a day`}`];
  });
  const fenetres = auMois ? 'per hour, per day and per month' : 'per hour and per day';
  if (plafonnees.length === 0) return null;
  const sans = ORDRE_DES_OFFRES.find((o) => DROITS[o].limites.appelsJour === null);
  const auDela = sans === undefined ? '' : `, and from ${NOM_OFFRE[sans]} up there is no daily${auMois ? ' or monthly' : ''} limit`;
  const debut = plafondDuJourEnVigueur(instantMs) ? 'Calls' : `From ${jourLisibleEnAnglais(PLAFOND_JOUR_DES_LE)}, calls`;
  const refus = auMois
    ? 'A call beyond a limit is refused until the next hour, until midnight Paris time for the daily limit, or until the 1st of the next month for the monthly limit'
    : 'A call beyond a limit is refused until the next hour, or until midnight Paris time for the daily limit';
  // `sansOffre` (un client d'OpenAI) : ni les valeurs d'une formule, ni `get_plan`, qu'il ne voit pas ; seulement que les
  // appels sont limités, où l'espace lit ses limites, et qu'une autre formule les relève.
  if (dire.sansOffre === true) {
    return `${debut} to this server and to the API are limited by the workspace plan, ${fenetres}. `
      + `The workspace reads its limits at the end of each successful tool result. ${refus}, and another plan raises these limits.`;
  }
  return `${debut} to this server and to the API are limited by the workspace plan, ${fenetres}: ${plafonnees.join(auMois ? '; ' : ', ')}${auDela}. `
    + 'A workspace on these plans reads its limits at the end of each successful tool result, and get_plan gives them in full. '
    + `${refus}, and only a higher plan raises these limits.`;
}
