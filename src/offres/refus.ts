import { config } from '../config';
import {
  CONTACTS_PAR_PACK, DROITS, ORDRE_DES_OFFRES, PRIX_PACK_CONTACTS_HT_CENTIMES, PRIX_SIEGE_BUSINESS_HT_CENTIMES, PRIX_SOLO_HT_CENTIMES,
  type Fonction, type Limites, type Offre,
} from './offres';
import { refus, type Refus } from '../lib/issue';
import { prixLisible, type Devise } from '../../web/lib/partage/devises';

/**
 * LES REFUS DE L'OFFRE (lot 6, spec § 8). Statut 402 pour les deux : il ne se confond pas avec le 403 d'un droit de clé
 * manquant (`missing_scope`), qui ne se règle pas en payant. La phrase dit quoi faire, pour que l'assistant d'un
 * développeur la relaie telle quelle ; `upgradeUrl` mène à la page de l'offre de la console.
 */
export const STATUT_REFUS_OFFRE = 402;

/** Les limites qu'un geste peut atteindre (les autres se lisent sans refuser). */
export type NomLimite = Extract<keyof Limites, 'utilisateurs' | 'admins' | 'contacts' | 'envoisModelesMois' | 'automations' | 'suppressionsJour' | 'adressesWebhook' | 'stockageOctets' | 'clesApi' | 'widgets' | 'tableaux'>;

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
  tableaux: 'les tableaux de bord personnalisés',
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
 */
function offreQuiLeve(limite: NomLimite, max: number): Offre | null {
  const de = offreDeLaLimite(limite, max);
  if (de === null) return null;
  // Le Solo partage plusieurs limites avec la Free (1 utilisateur, 1 widget, 10 automations) : il ne les lève pas, et la
  // recherche passe au Pro. Il lève les 100 contacts de la Free (250).
  const rang = ORDRE_DES_OFFRES.indexOf(de);
  return offresProposables().filter((o) => ORDRE_DES_OFFRES.indexOf(o) > rang).find((o) => {
    const v = DROITS[o].limites[limite];
    return v === null || v > max;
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
  const o = offreQuiLeve(limite, max);
  const suite = o === null ? 'Contactez-nous pour la relever' : `Passez en ${nomPropose(o)} pour la lever`;
  return `Limite de votre offre atteinte : ${LIBELLE_LIMITE[limite](max, contexte)}. ${suite} : ${adresseOffre()}`;
}

export function corpsRefusFonction(fonction: Fonction): { error: string; code: 'plan_feature_unavailable'; fonction: Fonction; upgradeUrl: string } {
  // L'offre la moins chère qui ouvre la fonction : le CRM n'est qu'en Entreprise, « passez en Pro » y serait faux.
  // La console et l'Inbox s'ouvrent au Solo quand il est en vente (spec du 2026-12-16), au Pro sinon.
  const o = offresProposables().find((x) => DROITS[x].fonctions.has(fonction)) ?? 'pro';
  return {
    error: `Votre offre ne comprend pas ${LIBELLE_FONCTION[fonction]}. Passez en ${nomPropose(o)} : ${adresseOffre()}`,
    code: 'plan_feature_unavailable',
    fonction,
    upgradeUrl: adresseOffre(),
  };
}

/**
 * Le même refus, en `Refus` d'une fonction partagée entre la route et l'outil MCP (`src/lib/issue.ts`) : la route le
 * traduit en 402 avec le corps de `corpsRefusFonction`, l'outil en refus lisible avec la même phrase (lot 6, B2a).
 */
export function refusFonction(fonction: Fonction): Refus {
  const c = corpsRefusFonction(fonction);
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
 * LE PLAFOND D'APPELS PAR JOUR (`Limites.appelsJour`, `src/auth/plafond-jour.ts`), tel qu'il se DIT : au refus (le 429 de
 * `/v1`, le résultat d'outil de `/mcp`) et dans la ligne que trois outils redisent à chaque lecture.
 *
 * 🔴 CES TEXTES NE NOMMENT QU'UNE SORTIE, LA FORMULE PAYANTE ET SON ADRESSE (décision de Julien du 2026-12-27). Aucun ne dit
 * comment rester sous le plafond ni le relever autrement : la limite, quand elle repart, la formule qui en ouvre plus.
 */

/** L'offre dont `max` est le plafond du jour dans la grille, la moins chère d'abord ; `null` hors grille. */
function offreDuPlafondDuJour(max: number): Offre | null {
  return ORDRE_DES_OFFRES.find((o) => DROITS[o].limites.appelsJour === max) ?? null;
}

/** « en offre Free », « en formule Solo » : la formule dont c'est le plafond, comme les e-mails de limite la nomment. */
function enSaFormule(max: number): string {
  const o = offreDuPlafondDuJour(max);
  return o === null ? '' : o === 'solo' ? ' en formule Solo' : ` en offre ${NOM_OFFRE[o]}`;
}

/**
 * La formule suivante qui en ouvre plus, parmi celles qui se proposent (le Solo seulement en vente) : « la formule Solo
 * (15 € HT par mois) en permet 5 000 », ou « l’offre Pro n’a pas de plafond par jour ». `null` quand aucune ne va plus haut,
 * ou pour un plafond qui n'est celui d'aucune formule.
 */
function suiteDuPlafondDuJour(max: number, verbe: 'permet' | 'ouvre'): string | null {
  const de = offreDuPlafondDuJour(max);
  // Un plafond hors grille n'est celui d'aucune formule : rien à proposer, plutôt qu'une formule devinée.
  if (de === null) return null;
  const rang = ORDRE_DES_OFFRES.indexOf(de);
  const o = offresProposables().filter((x) => ORDRE_DES_OFFRES.indexOf(x) > rang).find((x) => {
    const v = DROITS[x].limites.appelsJour;
    return v === null || v > max;
  });
  if (o === undefined) return null;
  const v = DROITS[o].limites.appelsJour;
  const nom = o === 'solo' ? `la formule ${nomPropose(o)}` : `l’offre ${nomPropose(o)}`;
  return v === null ? `${nom} n’a pas de plafond par jour` : `${nom} en ${verbe} ${nb(v)}`;
}

const majuscule = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

/** La phrase du refus : le plafond, quand il repart, la formule qui en ouvre plus et l'adresse de l'offre. */
export function phrasePlafondDuJour(max: number): string {
  const suite = suiteDuPlafondDuJour(max, 'permet');
  return `Limite du jour atteinte : ${nb(max)} appels par jour${enSaFormule(max)}, remise à zéro à minuit (heure de Paris).`
    + (suite === null ? '' : ` ${majuscule(suite)} : ${adresseOffre()}`);
}

/** Le corps du 429 de `/v1` quand le plafond du jour refuse : le code des quotas du jour, la limite et l'adresse de l'offre. */
export function corpsRefusPlafondDuJour(max: number): { error: string; code: 'quota_exceeded'; limite: 'appelsJour'; max: number; upgradeUrl: string } {
  return { error: phrasePlafondDuJour(max), code: 'quota_exceeded', limite: 'appelsJour', max, upgradeUrl: adresseOffre() };
}

/** Un jour `AAAA-MM-JJ` écrit pour une personne : « 29 décembre 2026 ». */
const jourLisible = (jour: string): string =>
  new Date(`${jour}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/**
 * La ligne que `get_account_status`, `get_plan` et `get_setup_state` redisent à chaque lecture par `/mcp` : qui pilote par
 * une IA doit SAVOIR son plafond avant de buter dessus. `desLe` : le plafond ne s'applique pas encore, la ligne dit sa date.
 */
export function lignePlafondDuJour(etat: { max: number; consomme: number | null; desLe: string | null }): string {
  const suite = suiteDuPlafondDuJour(etat.max, 'ouvre');
  const seule = suite === null ? '' : ` Seule ${suite} : ${adresseOffre()}`;
  if (etat.desLe !== null || etat.consomme === null) {
    const quand = etat.desLe === null ? '' : `À partir du ${jourLisible(etat.desLe)} : `;
    return `${quand}${nb(etat.max)} appels à l’API et au MCP par jour${enSaFormule(etat.max)}, remise à zéro à minuit (heure de Paris).${seule}`;
  }
  return `Plafond du jour : ${nb(etat.max)} appels à l’API et au MCP par jour${enSaFormule(etat.max)}, ${nb(Math.min(etat.consomme, etat.max))} `
    + `utilisés aujourd’hui, remise à zéro à minuit (heure de Paris).${seule}`;
}
