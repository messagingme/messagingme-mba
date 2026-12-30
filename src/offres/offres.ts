import { TARIFS_HT } from '../../web/lib/partage/devises';

/**
 * LES OFFRES ET LEURS LIMITES (lot 6, spec `docs/superpowers/specs/2026-10-07-offres-et-limites-design.md`).
 *
 * 🔴 LA GRILLE VIT ICI, UNE FOIS. Aucune valeur n'est recopiée ailleurs : la console et le MCP la lisent par la route de
 * l'offre (`GET /tenants/:tenantId/offre`), et `tests/offres.test.ts` la tient égale à la spec, case par case.
 *
 * L'offre d'un espace ne se décide pas ici : elle se CALCULE en SQL (`offre_de_l_espace`, lue par `src/offres/offre.pg.ts`),
 * sur des dates, comme l'état du numéro au lot 4. Ce module dit seulement ce que chaque offre ouvre et permet.
 */
/**
 * Les cinq offres, de la moins chère à la plus chère (`ORDRE_DES_OFFRES`). `solo` (spec du 2026-12-16) : la console du Pro
 * avec des limites proches de la Free, payée par Stripe sur le même abonnement que le Pro, à un autre prix.
 */
export type Offre = 'base' | 'solo' | 'pro' | 'business' | 'entreprise';

/**
 * 🔴 L'ORDRE DES OFFRES, du prix le plus bas au plus haut, une seule fois : les refus le parcourent pour proposer l'offre
 * la moins chère qui lève une limite, la vue de l'offre et `/ops` l'affichent dans cet ordre, et les listes dérivées de la
 * grille (`OFFRES_NUMERO_INCLUS`, …) en partent. Une offre ajoutée entre ici, à sa place.
 */
export const ORDRE_DES_OFFRES: readonly Offre[] = ['base', 'solo', 'pro', 'business', 'entreprise'];

/** Une valeur lue en base (le résultat d'`offre_de_l_espace`) est-elle une offre connue ? */
export function estOffre(v: unknown): v is Offre {
  return typeof v === 'string' && (ORDRE_DES_OFFRES as readonly string[]).includes(v);
}

/** Les fonctions qu'une offre ouvre ou ferme. Tout ce qui n'est pas nommé ici est ouvert à toutes les offres. */
export const FONCTIONS = [
  'inbox', 'scenarios', 'statistiques', 'agent_meta', 'aide', 'assistants', 'analyse', 'publicites', 'email', 'chaines',
  'crm', 'rcs', 'performance_lab',
  // La console elle-même (spec offres v2, 2026-10-16) : la Free se pilote par l'API et le MCP, jamais par la console.
  'console',
  // L'apparence du widget (couleur, position, libellé, avatar ; spec Business) : hors offre, l'apparence standard.
  'widget_personnalise',
  // Les groupes de l'Inbox et leurs règles d'affectation et de visibilité (2026-12-02, décision de Julien) : là où les
  // rôles existent, donc en Business et en Entreprise ; en Pro, tout membre est administrateur (`roleEffectif`).
  'groupes',
  // HubSpot (spec Business, lot 2) : Business et Entreprise. `crm` garde Salesforce, Dynamics et Batch, l'Entreprise seule.
  'hubspot',
  // `analyse` calcule et montre l'analyse d'une conversation (Business et Entreprise) ; s'en servir ailleurs (automations,
  // ciblage d'une audience, chiffres de l'écran d'analyse) reste à l'Entreprise.
  'analyse_avancee',
  // « Mes tableaux » : les tableaux enregistrés d'un scénario et ses compteurs bloc par bloc (spec Business, lot 2). Business
  // (4 tableaux, `Limites.tableaux`) et Entreprise ; `performance_lab` garde la Synthèse et l'écran d'analyse, l'Entreprise seule.
  'tableaux',
  // Recevoir dans l'Inbox les réponses aux e-mails d'un scénario, et y répondre (spec Business, lot 3) : Business et
  // Entreprise. `email`, l'envoi seul, reste au Pro.
  'email_aller_retour',
] as const;
export type Fonction = (typeof FONCTIONS)[number];

/**
 * Les limites chiffrées d'une offre. `null` = sans limite, et aucun contrôle ne tourne alors (pas même une lecture).
 * ⚠️ `conservationJours` n'est jamais `null` : c'est la durée par défaut, que le réglage d'un espace Entreprise
 * (`tenant_settings.conversation_retention_days`) remplace.
 */
export interface Limites {
  utilisateurs: number | null;
  admins: number | null;
  /**
   * 🔴 Les fiches actives (`ficheActive`), quelle que soit leur origine, dans TOUTES les offres (décision de Julien du
   * 2026-11-25 : « un contact importé, un contact inconnu qui t'écrit, c'est un contact »). Plein, un espace refuse la
   * création, l'import et l'inconnu qui écrit (`src/webhooks/espace-plein.ts`), sauf s'il a coché « le plus ancien laisse
   * sa place » (`offreRemplaceLesAnciens`). L'Entreprise sans limite posée dans `/ops` n'a rien à compter.
   */
  contacts: number | null;
  /**
   * Les widgets WhatsApp de l'espace (décision de Julien du 2026-11-13 : Free 1, Pro 5, Business et Entreprise sans
   * limite). Un espace au-dessus (changement d'offre) garde les siens, qui continuent de marcher : seule la création est
   * refusée (`creerWidget`).
   */
  widgets: number | null;
  /**
   * Les tableaux enregistrés de « Mes tableaux » (spec Business) : 4 en Business, sans limite en Entreprise, 0 là où la
   * fonction `tableaux` est fermée. Seule la création est refusée (`PgWorkflowReportStore.save`) : un espace au-dessus
   * garde les siens, et les modifie.
   */
  tableaux: number | null;
  /** Modèles (messages à l'initiative de l'entreprise) par mois civil de Paris ; un message dans la fenêtre ne compte pas. */
  envoisModelesMois: number | null;
  /** Automations du client ; celles que possède un lien, une publicité ou un widget ne comptent pas. */
  automations: number | null;
  suppressionsJour: number | null;
  /** Webhooks sortants : déclarés ici, appliqués par le lot des webhooks. */
  adressesWebhook: number | null;
  /**
   * Les abonnements d'une IA connectée aux messages reçus (`src/mcp/evenements.ts`), 0 = la fonction est fermée et ne s'annonce
   * pas. 🔴 À partir du Pro (décision de Julien, 2026-12-28) : une IA prévenue n'appelle plus en boucle, et ces appels sont ce
   * qui fait passer un espace de la Free au Solo. Tue par la vue de l'offre tant que la fonction n'est pas ouverte (`limitesVue`).
   */
  abonnementsIa: number | null;
  journalWebhooksJours: number | null;
  conservationJours: number;
  commissionPct: number;
  badge: boolean;
  numeroInclus: boolean;
  /**
   * Les numéros WhatsApp d'un COMPTE (spec du 2026-12-29) : l'espace principal et ceux qu'on lui ajoute, un par numéro. Le
   * rang d'un espace ajouté contre cette limite dit s'il est gelé (`src/comptes/gel.ts`). `null` = sans limite : une
   * Entreprise, sauf réglage de `/ops`. Absente de la vue de l'offre tant qu'aucun geste n'ajoute un numéro (`limitesVue`).
   */
  numeros: number | null;
  /**
   * Le poids total des fichiers de la médiathèque (images, vidéos, PDF), en octets (spec médias du 2026-10-14, § 2.1).
   * Un espace au-dessus (changement d'offre) garde ses fichiers et continue d'envoyer : seul un nouveau dépôt est refusé.
   */
  stockageOctets: number | null;
  /**
   * Les clés d'API actives (spec offres v2, une limite invisible : jamais sur la page des tarifs). La clé du relais de
   * l'agent de Meta ne compte pas ; un espace au-delà (retour en Free) garde ses clés, seule la création est refusée.
   */
  clesApi: number | null;
  /**
   * Les appels à l'API et au MCP (et aux webhooks entrants, sauf la minute) par minute et par heure, une valeur par défaut de l'offre (spec offres v2, invisibles
   * aussi). `null` = la configuration (`API_PLAFOND_MINUTE`, `_HEURE`) ; un réglage d'espace posé par `/ops` prime, et la
   * configuration à 0 éteint aussi l'offre, le levier d'urgence (`src/auth/plafond-espace.ts`, `valeurEffective`).
   */
  appelsMinute: number | null;
  appelsHeure: number | null;
  /**
   * Les appels à l'API, au MCP et aux webhooks entrants par JOUR civil de Paris (décision de Julien du 2026-12-27, plan
   * `docs/superpowers/plans/2026-12-27-plafond-appels-jour.md`) : `/v1` et les appels d'outils de `/mcp` confondus, comptés
   * à part des messages de protocole (`src/auth/plafond-espace.ts`). 🔴 Ici `null` ne veut PAS dire « la configuration »,
   * comme pour la minute et l'heure : il veut dire AUCUN plafond par jour. Relire une liste une fois par minute fait 1 440
   * appels par jour sans jamais toucher le plafond horaire : c'est la limite qui fait la marche entre la Free et le Solo.
   * Les appels par HEURE de ces deux formules se vendent avec lui (100 en Free, 250 en Solo) : leur refus nomme la formule
   * suivante, et un espace de moins de 24 heures garde 500 appels par heure (`src/auth/plafond-jour.ts`).
   */
  appelsJour: number | null;
  /**
   * Les mêmes appels par MOIS civil de Paris (décision de Julien du 2026-12-30, `src/auth/plafond-mois.ts`) : 10 000 en Free,
   * 50 000 en Solo, soit dix jours pleins de leur plafond du jour. `null` = aucun plafond par mois. 🔴 Une formule qui en a un
   * a aussi un plafond par jour (`tests/offres.test.ts`) : l'état du jour porte celui du mois jusqu'à l'assistant.
   */
  appelsMois: number | null;
  /**
   * Les quotas quotidiens de l'API, par famille (`src/api/quotas.ts`), mêmes règles : les modèles envoyés (`/v1/sends`)
   * et les messages libres dans la fenêtre de 24 h. 🔴 Les réponses ne descendent jamais sous
   * 2 000 : ne jamais bloquer les clients du client.
   */
  modelesJour: number | null;
  reponsesJour: number | null;
}

export interface Droits {
  fonctions: ReadonlySet<Fonction>;
  limites: Readonly<Limites>;
}

/** Ce que l'exploitation règle sur un espace Entreprise (`/ops`). `null` = sans limite. */
export interface SurchargeEntreprise {
  utilisateurs: number | null;
  /**
   * La conservation des conversations posée par l'exploitation (`tenant_settings.conversation_retention_days`) : `null` =
   * le défaut de l'offre, `0` = jamais purgée. La vue de l'offre l'affiche telle que la purge la lit.
   */
  conservationJours: number | null;
  /**
   * La limite de contacts posée dans `/ops` : sur devis en Entreprise (spec offres v2, absent ou `null` = sans limite), et en
   * Business depuis le 2026-11-25 (migration 0324, absent ou `null` = les 5 000 de la grille).
   */
  contacts?: number | null;
  /** La commission sur le crédit IA, négociée sur devis : un entier de 0 à 100 ; absent ou `null` = le défaut (10 %). */
  commissionPct?: number | null;
  /** Les numéros du compte d'une Entreprise, au contrat (`tenants.entreprise_numeros`) ; absent ou `null` = sans limite. */
  numeros?: number | null;
}

/** Un mégaoctet, l'unité des quotas de stockage (la même que les plafonds de dépôt, `src/rcs/image.ts`). */
const MO = 1024 * 1024;

/**
 * Le Pro resserré (spec offres v2, livraison 5, puis spec Business) : la console, l'Inbox, les scénarios, les statistiques,
 * l'e-mail et les assistants de configuration (décision de Julien du 2026-11-20 : un Pro arrivait sur l'écran de son agent
 * IA devant un cadenas, l'assistant de construction en étant l'onglet d'entrée ; celui du MBA reste derrière l'écran du
 * MBA, fermé en Pro). L'agent de Meta, l'assistant d'aide, le widget personnalisable, les groupes, HubSpot, l'analyse de
 * chaque conversation, « Mes tableaux » et l'e-mail aller-retour font le Business ; l'analyse qui sert ailleurs (`analyse_avancee`), les
 * publicités, les chaînes, les autres CRM, le RCS et le reste du Performance Lab, l'Entreprise.
 */
const FONCTIONS_PRO: readonly Fonction[] = ['inbox', 'scenarios', 'statistiques', 'email', 'console', 'assistants'];
const FONCTIONS_BUSINESS: readonly Fonction[] = [...FONCTIONS_PRO, 'agent_meta', 'aide', 'widget_personnalise', 'groupes', 'hubspot', 'analyse', 'tableaux', 'email_aller_retour'];

export const DROITS: Readonly<Record<Offre, Droits>> = {
  base: {
    fonctions: new Set<Fonction>(),
    limites: {
      utilisateurs: 1, admins: 1, contacts: 100, widgets: 1, tableaux: 0, envoisModelesMois: 1000, automations: 10, suppressionsJour: 5,
      adressesWebhook: 1, abonnementsIa: 0, journalWebhooksJours: 3, conservationJours: 30, commissionPct: 100, badge: true, numeroInclus: false,
      stockageOctets: 0, clesApi: 2, appelsMinute: 30, appelsHeure: 100, appelsJour: 1000, appelsMois: 10_000, modelesJour: 500, reponsesJour: 2000, numeros: 1,
    },
  },
  /**
   * Le Solo (spec du 2026-12-16, décisions de Julien) : tout ce qu'ouvre le Pro, avec les limites de la Free sauf quatre
   * (250 contacts, 50 % de commission, sans badge, 25 Mo de médiathèque). On passe au Pro parce qu'on grandit (un
   * collègue, des contacts), jamais pour un cadenas. Ni siège, ni pack, ni option Ligne de crédit, ni numéro inclus.
   * Les limites invisibles (clés, appels par minute, quotas du jour) sont celles de la Free : un choix de Claude relu dans
   * la spec. Depuis le 2026-12-27 (décision de Julien), ses appels par heure et par jour sont au-dessus de ceux de la Free
   * (250 et 5 000, pour 100 et 1 000) : c'est la marche que franchit un espace qui intègre l'API. Ses suppressions de
   * contacts du jour aussi, depuis le 2026-12-30 (10, pour 5 en Free).
   */
  solo: {
    fonctions: new Set<Fonction>(FONCTIONS_PRO),
    limites: {
      utilisateurs: 1, admins: 1, contacts: 250, widgets: 1, tableaux: 0, envoisModelesMois: 1000, automations: 10, suppressionsJour: 10,
      adressesWebhook: 1, abonnementsIa: 0, journalWebhooksJours: 3, conservationJours: 30, commissionPct: 50, badge: false, numeroInclus: false,
      stockageOctets: 25 * MO, clesApi: 2, appelsMinute: 30, appelsHeure: 250, appelsJour: 5000, appelsMois: 50_000, modelesJour: 500, reponsesJour: 2000, numeros: 2,
    },
  },
  pro: {
    fonctions: new Set<Fonction>(FONCTIONS_PRO),
    limites: {
      // Tous administrateurs (spec du 2026-10-27, `roleEffectif`) : plus de limite d'administrateurs à part.
      utilisateurs: 3, admins: null, contacts: 1000, widgets: 5, tableaux: 0, envoisModelesMois: null, automations: null, suppressionsJour: null,
      adressesWebhook: 5, abonnementsIa: 5, journalWebhooksJours: 30, conservationJours: 60, commissionPct: 20, badge: false, numeroInclus: true,
      stockageOctets: 100 * MO, clesApi: 10, appelsMinute: 60, appelsHeure: 1000, appelsJour: null, appelsMois: null, modelesJour: 2000, reponsesJour: 2000, numeros: 4,
    },
  },
  /**
   * Le Business (spec `docs/superpowers/specs/2026-10-27-offre-business-design.md`) : posé par Julien dans `/ops`, jamais
   * vendu en ligne. Ses limites invisibles (clés, appels, quotas, médiathèque) sont un choix relu de la spec.
   */
  business: {
    fonctions: new Set<Fonction>(FONCTIONS_BUSINESS),
    limites: {
      utilisateurs: 5, admins: null, contacts: 5000, widgets: null, tableaux: 4, envoisModelesMois: null, automations: null, suppressionsJour: null,
      adressesWebhook: 10, abonnementsIa: 10, journalWebhooksJours: 30, conservationJours: 90, commissionPct: 15, badge: false, numeroInclus: true,
      stockageOctets: 250 * MO, clesApi: 20, appelsMinute: 120, appelsHeure: 3000, appelsJour: null, appelsMois: null, modelesJour: 5000, reponsesJour: 5000, numeros: 10,
    },
  },
  entreprise: {
    fonctions: new Set<Fonction>(FONCTIONS),
    limites: {
      utilisateurs: null, admins: null, contacts: null, widgets: null, tableaux: null, envoisModelesMois: null, automations: null, suppressionsJour: null,
      adressesWebhook: null, abonnementsIa: null, journalWebhooksJours: 30, conservationJours: 90, commissionPct: 10, badge: false, numeroInclus: true,
      stockageOctets: 500 * MO, clesApi: null, appelsMinute: null, appelsHeure: null, appelsJour: null, appelsMois: null, modelesJour: null, reponsesJour: null, numeros: null,
    },
  },
};

/**
 * Les offres où l'option « le plus ancien laisse sa place » joue (décision de Julien du 2026-11-24, lot 2) : le Business et
 * l'Entreprise. Lue avec l'offre : un espace redescendu en Pro ou en Free garde la case cochée en base, sans effet. Le
 * magasin des contacts (`PgContactStore.faireDeLaPlace`), la route de Réglages et la fiche d'offre de `/ops` la lisent ici.
 */
export const offreRemplaceLesAnciens = (offre: Offre): boolean => offre === 'business' || offre === 'entreprise';

/**
 * DANS UNE RELATION D'AGENCE, LES PLAFONDS D'APPELS QUI SE VENDENT NE VALENT PAS (relecture du lot des plafonds, 2026-12-27).
 * Ni l'espace d'une agence, ni celui d'un de ses marchands ne peut acheter la formule que le refus nommerait
 * (`refusDAchat`, `src/agences/achats.ts`), et l'équipe d'une agence compte sur SON espace les appels qu'elle fait chez
 * tous ses clients (`src/mcp/agence.ts`) : à 100 appels par heure, elle serait refusée sans aucune sortie. Ces espaces
 * gardent les appels d'avant : aucun plafond par jour ni par mois, et `APPELS_HEURE_D_AGENCE` par heure au moins.
 *
 * 🔴 Appliquée aux DROITS de l'espace (`PgOffresStore.offreDe`), pas chez chacun de ceux qui les lisent : le plafond, le
 * balayage des e-mails de limite, la vue de l'offre et la ligne des outils en héritent ensemble.
 */
export const APPELS_HEURE_D_AGENCE = 500;
export function appelsHorsVente(l: Pick<Limites, 'appelsHeure'>): Pick<Limites, 'appelsMois' | 'appelsJour' | 'appelsHeure'> {
  return { appelsMois: null, appelsJour: null, appelsHeure: l.appelsHeure === null ? null : Math.max(l.appelsHeure, APPELS_HEURE_D_AGENCE) };
}

/** La limite de contacts d'un espace, et l'offre qui la fixe : elle dit si l'espace plein remplace ses plus anciens (`offreRemplaceLesAnciens`). */
export interface LimiteContacts {
  max: number;
  offre: Offre;
}

/** La limite de contacts de cette offre et de ses droits ; `null` sans limite, et rien n'est alors compté ni refusé. */
export function limiteContactsDe(o: { offre: Offre; droits: Droits }): LimiteContacts | null {
  const max = o.droits.limites.contacts;
  return max === null ? null : { max, offre: o.offre };
}

/**
 * Les offres qui incluent le numéro fourni (`limites.numeroInclus`) : le Pro, le Business et l'Entreprise. La couverture
 * du numéro les lit en SQL (`offre_de_l_espace(...) = any(...)`, `src/stripe/abonnements.pg.ts` et
 * `src/numero/liberation.pg.ts`) plutôt qu'un nom d'offre écrit en dur.
 */
export const OFFRES_NUMERO_INCLUS: readonly Offre[] = ORDRE_DES_OFFRES
  .filter((o) => DROITS[o].limites.numeroInclus);

/**
 * Les offres qui ouvrent le RCS (la fonction `rcs`) : l'Entreprise seule. La résolution de l'agent RCS d'un espace et
 * l'expéditeur d'une campagne RCS les lisent en SQL (`src/rcs/store.pg.ts`) : un espace descendu de l'Entreprise garde
 * son agent en base, mais n'envoie plus de RCS par aucun chemin (spec Business, 2026-10-27).
 */
export const OFFRES_RCS: readonly Offre[] = ORDRE_DES_OFFRES
  .filter((o) => DROITS[o].fonctions.has('rcs'));

/**
 * Les offres où la règle « effacer les contacts sans message depuis X jours » joue (décision de Julien du 2026-12-07) :
 * celles du plus ancien (`offreRemplaceLesAnciens`). La purge et le choix de ses espaces les lisent en SQL
 * (`PgContactStore.purgerInactifs`), relues à chaque passage : un espace redescendu garde son réglage, sans effet.
 */
export const OFFRES_CONTACTS_INACTIFS: readonly Offre[] = ORDRE_DES_OFFRES
  .filter(offreRemplaceLesAnciens);

/**
 * La conservation de la Base ne s'applique que 30 jours après l'entrée en Base (spec § 7, lot 6, C) : la création de
 * l'espace, la fin de son dernier Pro, ou sa sortie de l'Entreprise (`tenants.entreprise_quittee_le`, migration 0221) ou
 * du Business (`tenants.business_quitte_le`, 0257). Depuis la spec Business, la même grâce vaut pour le Pro et le Business.
 * Le temps de se réabonner ou d'exporter : changer d'offre ne purge jamais sur le coup. Lu par la purge et par l'écran
 * (`src/inbox/retention.ts`).
 */
export const GRACE_RETOUR_BASE_JOURS = 30;

/**
 * Les prix HT du Pro, en centimes (lot 6, livraison B1, décision de Julien du 2026-10-07) : 49 € par mois, 490 € par an,
 * taxe en sus. La route de paiement les recoupe avec le prix posé chez Stripe AVANT d'ouvrir un paiement, et la vue de
 * l'offre les montre à la console : jamais recopiés ailleurs.
 */
export const PRIX_PRO_HT_CENTIMES = TARIFS_HT.eur.pro;

/**
 * Les prix HT du Solo, en centimes (spec du 2026-12-16, décision de Julien) : 15 € par mois, 150 € par an, sans essai. Mêmes
 * règles que ceux du Pro : recoupés avec le prix posé chez Stripe avant tout paiement, montrés par la vue de l'offre.
 */
export const PRIX_SOLO_HT_CENTIMES = TARIFS_HT.eur.solo;

/** Les formules que l'abonnement d'offre Stripe peut porter (`abonnements_offre.formule`, migration 0360). */
export type FormulePayee = Extract<Offre, 'solo' | 'pro'>;
export const PRIX_FORMULE_HT_CENTIMES: Readonly<Record<FormulePayee, Readonly<{ mois: number; an: number }>>> = {
  solo: PRIX_SOLO_HT_CENTIMES, pro: PRIX_PRO_HT_CENTIMES,
};

/**
 * L'essai du Pro, en jours (spec offres v2, livraison 6) : carte demandée, une fois par espace (jamais s'il a déjà eu un
 * Pro). Le Pro est ouvert pendant l'essai ; à sa fin sans paiement, l'espace revient en Free comme à la fin d'un Pro.
 */
export const ESSAI_PRO_JOURS = 14;
/** L'essai gratuit du Solo (Julien, 2026-12-17) : une semaine. Un seul essai par espace, Solo ou Pro (`ouvrirEssai`, `src/offres/essai.ts``). */
export const ESSAI_SOLO_JOURS = 7;

/**
 * Le prix HT d'un siège du Pro, un utilisateur de plus que les 3 inclus (spec offres v2, livraison 7), en centimes : 15 € par
 * mois, 150 € par an, selon la formule du Pro. La route d'achat les recoupe avec le prix posé chez Stripe, la vue de
 * l'offre et le refus d'une invitation les montrent : jamais recopiés ailleurs.
 */
export const PRIX_SIEGE_HT_CENTIMES = TARIFS_HT.eur.siege;

/**
 * LES PACKS DE CONTACTS DU PRO (décision de Julien du 2026-11-24, plan
 * `docs/superpowers/plans/2026-11-24-contacts-packs-et-remplacement.md`) : un pack ajoute 1 000 contacts à la limite du Pro,
 * 20 € HT par mois sur un Pro mensuel, 240 € HT par an sur un Pro annuel (sans remise), en quantité sur son abonnement
 * Stripe (`src/stripe/packs-contacts.ts`). La route d'achat recoupe ces prix avec ceux posés chez Stripe ; la vue de
 * l'offre, le refus de limite et la vitrine les montrent : jamais recopiés ailleurs. Le Business en achète aussi depuis le
 * 2026-11-26, au prix mensuel seulement, sur un abonnement Stripe à part (`src/stripe/packs-business.ts`).
 */
export const CONTACTS_PAR_PACK = 1000;
export const PRIX_PACK_CONTACTS_HT_CENTIMES = TARIFS_HT.eur.packContacts;

/**
 * Les prix HT du Business, en centimes (spec du 2026-10-27) : 349 € par mois, et 10 € par mois l'utilisateur au-delà des 5
 * inclus. Aucun prix Stripe : Julien pose le Business dans `/ops` et le facture lui-même. La vue de l'offre les montre, la
 * vitrine les recopie sous le contrôle de `tests/vitrine-pages.test.ts` : jamais écrits ailleurs.
 */
export const PRIX_BUSINESS_HT_CENTIMES = TARIFS_HT.eur.business;
export const PRIX_SIEGE_BUSINESS_HT_CENTIMES = TARIFS_HT.eur.siegeBusiness;

/**
 * Les droits d'un espace : ceux de son offre, et pour l'Entreprise ou le Business la surcharge de l'exploitation. Copie
 * neuve.
 * 🔴 `sieges` : les sièges payés du Pro vivant (`abonnements_offre.sieges`, livraison 7), ajoutés aux utilisateurs du Pro
 * ICI SEULEMENT, pour que l'invitation et le gel lisent la même limite (un membre payé n'est jamais gelé).
 * 🔴 `packsContacts` : de même, les packs payés du Pro vivant (`abonnements_offre.packs_contacts`), ou ceux du Business
 * (`packs_contacts_business`, son abonnement à part, 2026-11-26), 1 000 contacts chacun, ajoutés ICI SEULEMENT à la limite
 * de contacts (pour le Business, après celle de `/ops`) : les gardes de création et l'usage lisent cette limite. Seule la
 * porte de l'espace plein relit les packs en base (`PgContactStore.inconnusRefuses`), avec l'offre, et les ajoute par le
 * même calcul. Une autre offre les ignore : une Entreprise a ses propres limites.
 * 🔴 Le Business ne prend de `/ops` que sa limite d'utilisateurs, et `null` y veut dire « les 5 de la grille », jamais
 * « sans limite » comme pour l'Entreprise : le reste de sa grille ne se négocie pas.
 */
export function droitsDe(offre: Offre, surcharge: SurchargeEntreprise | null, sieges = 0, packsContacts = 0): Droits {
  const d = DROITS[offre];
  const limites: Limites = { ...d.limites };
  if (offre === 'pro' && limites.utilisateurs !== null) limites.utilisateurs += Math.max(0, sieges);
  if (offre === 'business' && surcharge?.utilisateurs != null) limites.utilisateurs = surcharge.utilisateurs;
  if (offre === 'business' && surcharge?.contacts != null) limites.contacts = surcharge.contacts;
  // Les packs APRÈS la limite de /ops : un Business réglé à 8 000 contacts qui paie deux packs en a 10 000.
  if ((offre === 'pro' || offre === 'business') && limites.contacts !== null) {
    limites.contacts += CONTACTS_PAR_PACK * Math.max(0, packsContacts);
  }
  if (offre === 'entreprise' && surcharge !== null) {
    limites.utilisateurs = surcharge.utilisateurs;
    if (surcharge.conservationJours !== null) limites.conservationJours = surcharge.conservationJours;
    if (surcharge.contacts != null) limites.contacts = surcharge.contacts;
    if (surcharge.commissionPct != null) limites.commissionPct = surcharge.commissionPct;
    if (surcharge.numeros != null) limites.numeros = surcharge.numeros;
  }
  return { fonctions: new Set(d.fonctions), limites };
}
