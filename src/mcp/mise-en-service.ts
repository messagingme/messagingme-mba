import type { NomOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import { ETAPES_CARTE_META } from '../../web/lib/partage/etapes-meta';
import { AIDE_COMPTE_META_BUSINESS, AIDE_DEPANNAGE, AIDE_GUIDE, AIDE_NUMERO_FOURNI, AIDE_PAYER_META, enFrancais, type AdresseAide } from '../../web/lib/partage/aide-connexion';
import { modeEffectif, sousLOffre, type ModeRepondeur, type ReglageDuRepondeur } from '../repondeur/mode';
import { manquesDeLAgent, type DepsGestionAgents } from '../agent/gestion';
import { eurosDepuisMicro } from '../agent/devise';
import type { AgentResume } from '../agent/agent-store';
import type { EtatCreditIa } from '../agent/acces-credit';
import { numeroActifPourLeLien, type EtatConnexion } from '../otp/etat-connexion';
import type { VueOffre } from '../offres/vue';
import type { WidgetRow } from '../widgets/store.pg';
import { journaliser } from '../lib/journal';
import { creditPaieMeta, SOLDE_REPRISE_CREDIT_MICRO_EUR } from '../../web/lib/partage/credit-whatsapp';
import type { FiliereNumero } from '../../web/lib/partage/parcours-numero';
import { lireEtatLigne, tousGardentLApplication, type EtatLigne, type SourcesEtatLigne } from '../credit-whatsapp/etat-ligne';
import type { EtatDemarrage } from '../demarrage/store.pg';
import { ECRANS, LISTES, adresseEcran } from './ecran';
import type { boutonDuOui } from './bouton-du-oui';

/**
 * OÙ EN EST LA MISE EN SERVICE D'UN ESPACE (lot 10, outil `get_setup_state`). La skill de mise en service du plugin
 * Claude Code l'appelle en premier : elle saute ce qui est fait et reprend une session coupée là où elle s'était arrêtée.
 * La règle de l'étape suivante est écrite ICI, une fois ; la skill la décrit, elle ne la refait pas.
 *
 * 🔴 RIEN N'EST BLOQUÉ : l'outil lit et conseille, les autres outils marchent comme avant (décision de Julien du
 * 2026-10-12, la « troisième couche » du plan, qui refuserait un outil appelé trop tôt, est hors du lot).
 *
 * 🔴 UN RÉPONDEUR CHOISI N'EST JAMAIS DÉFAIT : l'agent de Meta, un scénario ou l'application de l'espace (le mode
 * ÉCRIT, même gelé par l'offre) sont des choix. Ils sautent les étapes de l'agent IA et du répondeur : l'outil ne pousse
 * ni à créer un agent dont personne n'a besoin, ni à quitter le mode « mba », qui retirerait à l'agent de Meta les
 * contacts qu'il tient. Un mode gelé par l'offre (l'agent de Meta en Free) le dit par `repondeur_gele_par_l_offre`.
 */

/** Les étapes, dans l'ordre du parcours, et les outils qui les font. Un nom d'outil inconnu ne compile pas. */
export const OUTILS_DE_L_ETAPE = {
  connecter_numero: ['start_whatsapp_connection', 'watch_whatsapp_connection'],
  // Relié, mais Meta ne l'a pas encore activé : l'état du compte, le code, puis l'activation (lot 1 du CSM virtuel, B7).
  activer_numero: ['get_account_status', 'request_number_code', 'activate_number'],
  creer_agent: ['create_agent'],
  completer_agent: [
    'get_agent', 'update_agent', 'preview_site', 'import_site', 'add_knowledge', 'import_document_text', 'set_agent_tools',
    'set_business_hours', 'set_transfer_mode',
  ],
  activer_agent: ['activate_agent'],
  choisir_repondeur: ['set_default_responder'],
  poser_bulle: ['create_widget'],
  pret: [],
} as const satisfies Record<string, readonly NomOutilMcp[]>;

export type EtapeMiseEnService = keyof typeof OUTILS_DE_L_ETAPE;

/** La page de la console où chaque étape se fait à la main, pour un accès qui n'en voit aucun outil. */
const PAGE_DE_L_ETAPE: Readonly<Record<Exclude<EtapeMiseEnService, 'pret'>, string>> = {
  connecter_numero: LISTES.numero,
  activer_numero: LISTES.accueil,
  creer_agent: LISTES.agents,
  completer_agent: LISTES.agents,
  activer_agent: LISTES.agents,
  choisir_repondeur: LISTES.accueil,
  poser_bulle: LISTES.widgets,
};

/**
 * La même réponse, pour CET accès : seuls les outils qu'il voit sont suggérés. Une clé d'API ne voit pas la connexion du
 * numéro, qui exige une personne : nommer l'outil l'enverrait vers un refus « outil inconnu ». Quand il n'en voit aucun,
 * la page de la console prend le relais.
 */
export function selonCeQuIlVoit(e: EtatMiseEnService, voit: (nom: string) => boolean): EtatMiseEnService {
  const outils_suggeres = e.outils_suggeres.filter((nom) => voit(nom));
  if (e.etape_suivante === 'pret' || outils_suggeres.length > 0) return { ...e, outils_suggeres };
  return {
    ...e,
    outils_suggeres,
    page_console: adresseEcran(PAGE_DE_L_ETAPE[e.etape_suivante]),
    consigne: 'Aucun outil de cette étape n’est ouvert à cet accès : donne à la personne l’adresse de page_console, où elle la fait dans la console.',
  };
}

/**
 * LES PAGES D'AIDE DU NUMÉRO (aide à la connexion, lot 4b), rendues aux deux étapes du numéro : Claude donne celle qui
 * convient quand la personne hésite ou bloque, à l'adresse de sa langue, et la skill n'en tape aucune. Elles viennent de
 * la constante que la console et la vitrine lisent aussi, vérifiée sur le site par `tests/aide-connexion-adresses.test.ts`.
 */
const aLire = ({ fr, en }: AdresseAide): AdresseAide => ({ fr: enFrancais(fr), en });
export const AIDE_NUMERO = {
  guide: aLire(AIDE_GUIDE),
  depannage: aLire(AIDE_DEPANNAGE),
  payer_meta: aLire(AIDE_PAYER_META),
  compte_meta_business: aLire(AIDE_COMPTE_META_BUSINESS),
  numero_fourni: aLire(AIDE_NUMERO_FOURNI),
} as const;

/** Les avertissements que l'outil peut rendre ; `lecture_manquee` porte la source après un deux-points. */
export const AVERTISSEMENTS = [
  'numero_a_activer', 'credit_epuise', 'repondeur_gele_par_l_offre', 'carte_meta_a_regler', 'lecture_manquee',
  // Le Crédit WhatsApp sous un euro (plan du Crédit WhatsApp, tâche 11) : il ne couvre plus le prix d'un message, et une
  // campagne arrêtée faute de crédit ne repart pas ; à zéro, plus rien ne part du numéro, réponses comprises.
  'credit_whatsapp_epuise',
  // Meta a coupé la liaison d'un numéro gardé dans l'application (`coupee`, 2026-12-28), et la filière application
  // (2026-10-22) : WhatsApp a coupé le numéro, ou l'appareil a été retiré depuis le téléphone ;
  // ou le compte dort faute de messages. Le développeur est prévenu par courriel, et Claude le lui dit dans sa session.
  'numero_coupe', 'numero_en_sommeil',
  // Une Entreprise (Crédit IA illimité, 2026-11-02) à son plafond de sécurité du mois : son IA s'arrête, Messaging Me le
  // relève ; le client n'a rien à acheter.
  'plafond_ia_atteint',
] as const;

/** Ce que l'outil lit, une source par champ ; `null` = la lecture a échoué. */
export interface LecturesMiseEnService {
  offre: Pick<VueOffre, 'offre' | 'fonctions'> | null;
  /** `undefined` : le client d'une agence, qui n'a pas de solde ; ce n'est pas une lecture ratée. */
  soldeMicroEur: number | null | undefined;
  numero: EtatConnexion | null;
  /** `nbManques` : pour un brouillon, ce qui bloque encore son activation (`null` = non lu). */
  agents: Array<Pick<AgentResume, 'id' | 'label' | 'status'> & { nbManques: number | null }> | null;
  /**
   * Le réglage du répondeur, et le délai du mode `scenario` (B10, livraison 7g-1, relecture), que le dépôt rend toujours :
   * absent (une lecture qui ne le porte pas), `delai_heures` vaut `null`.
   */
  reglages: (ReglageDuRepondeur & { repondeurDelaiScenarioS?: number }) | null;
  widgets: Array<Pick<WidgetRow, 'id' | 'nom' | 'actif'>> | null;
  /** Une bulle active ouvre le chat du site, permis à l'espace : il a un canal, relier un numéro n'est plus la première étape. Absent : non. */
  chatOuvert?: boolean;
  /**
   * Le solde du Crédit WhatsApp, pour un espace dont un numéro est sur la ligne (l'onglet s'affiche) ; absent ailleurs, ou
   * quand la lecture a échoué (elle est journalisée) : aucun avertissement n'en sort alors.
   */
  soldeWhatsappMicroEur?: number;
  /**
   * Le Crédit IA d'une Entreprise (`PgAccesCreditIaStore.etat`) : illimité, son solde ne dit rien, et son plafond de
   * sécurité du mois atteint ou non. Absent : lu comme un prépayé.
   */
  creditIa?: { illimite: boolean; plafondAtteint: boolean };
  /**
   * L'état du Crédit WhatsApp de l'espace (`etatLigneCredit`, lot B) : en attente d'une ligne ou sur la ligne, ce n'est pas
   * à la carte chez Meta de payer. Absent (lecture en échec) : lu comme avant, sans ligne.
   */
  etatLigne?: EtatLigne;
  /**
   * Tous les numéros de l'espace gardent l'application (`tousGardentLApplication`, jaune 2 du lot B) : la ligne ne les
   * couvrira pas, la carte chez Meta reste à régler. Absent (lecture en échec) : lu comme oui, le conseil de la carte
   * reste dit, comme sur l'Accueil (jaune 9 du lot C).
   */
  avecApplication?: boolean;
  /**
   * Un numéro de l'espace est connecté avec sa carte chez Meta (`numeroAvecCarte`, décision du 2026-11-13) : la ligne ne
   * le prendra jamais, l'option payée ne l'attend pas. Absent (lecture en échec) : lu comme oui, comme `avecApplication`.
   */
  numeroAvecCarte?: boolean;
}

/**
 * Les cinq oui ou non de « Bien démarrer », sous les noms de l'outil : `numero` (un numéro rattaché, délié compris),
 * `outil` (Shopify connecté, ou HubSpot sur un numéro), `scenario_ou_campagne` (un scénario publié ou une campagne lancée),
 * `agent` (un agent IA actif), `bulle` (une bulle active). Leur règle est celle de la checklist, dans `PgDemarrageStore`.
 * `chat` seulement là où le chat du site est ouvert.
 */
export interface BienDemarrer {
  numero: boolean;
  outil: boolean;
  scenario_ou_campagne: boolean;
  agent: boolean;
  bulle: boolean;
  chat?: true;
}

/** Combien de pages du oui ouvertes l'outil rend au plus, les plus récentes : la borne est annoncée dans sa description. */
export const BOUTONS_EN_ATTENTE_MAX = 10;

/**
 * Une page du oui qui attend encore le clic d'un administrateur, sous les noms de l'outil qui l'a préparée : tirés de
 * `boutonDuOui`, le compilateur les tient ensemble (relecture du lot).
 */
export type BoutonEnAttente = Pick<ReturnType<typeof boutonDuOui>, 'go_live_id' | 'bouton' | 'lien' | 'expire_le'>;

/** La lecture de la checklist, telle quelle, sous les noms de l'outil : rien n'y est recalculé. */
export function bienDemarrerDe(e: EtatDemarrage): BienDemarrer {
  return { numero: e.numero, outil: e.outil, scenario_ou_campagne: e.scenarioOuCampagne, agent: e.agent, bulle: e.bulle, ...(e.chat ? { chat: true } : {}) };
}

export interface EtatMiseEnService {
  /**
   * Le nom de l'espace (B10, livraison 7e-2), la MÊME lecture que Compte & équipe (`GET .../nom`) : il dit à Claude dans
   * QUEL espace il écrit avant d'écrire. `null` : illisible (le journal le dit) ; il n'arrête rien.
   */
  nom_espace?: string | null;
  /**
   * La progression « Bien démarrer » de la console (B10, livraison 7g-1), la MÊME lecture que sa checklist
   * (`GET .../demarrage`, `PgDemarrageStore.etat`) : cinq oui ou non. 🔴 Elle ne décide pas de l'étape suivante : elle est
   * lue À CÔTÉ d'`etatMiseEnService`, qui ne la reçoit pas, et l'étape garde sa règle. `null` : illisible (le journal le
   * dit) ; elle n'arrête rien.
   */
  bien_demarrer?: BienDemarrer | null;
  /**
   * Les pages du oui encore ouvertes de l'espace (plan `2026-12-07-boutons-en-attente.md`) : une session reprise, sans
   * l'identifiant d'un bouton de la veille, le retrouve ici au lieu d'en préparer un second sans le dire. Lues À CÔTÉ de
   * l'étape suivante, comme `nom_espace` ; `null` : illisibles (le journal le dit), elles n'arrêtent rien.
   */
  boutons_en_attente?: BoutonEnAttente[] | null;
  offre: VueOffre['offre'] | null;
  credit_eur: number | null;
  /** Une Entreprise : le Crédit IA est illimité, facturé au contrat (`credit_eur` vaut alors null). */
  credit_illimite?: true;
  numero: {
    connecte: boolean; a_activer: boolean; chiffres: string | null; fourni: string | null; abonnement: string | null;
    /** `application` : un compte de l'application WhatsApp Business, relié par QR code ; `api` sinon. */
    filiere: FiliereNumero;
  } | null;
  agents: {
    actifs: Array<{ id: string; label: string }>;
    a_completer: Array<{ id: string; label: string; nb_manques: number | null }>;
    desactives: Array<{ id: string; label: string }>;
  } | null;
  /**
   * `mode` : qui répond vraiment, tel que l'offre le laisse jouer ; `mode_choisi` : le réglage de l'espace. Et la cible du
   * mode qui répond vraiment, chacune seulement dans son mode, comme `agent_id` (B10, livraison 7g-1, relecture : sans
   * elles, `GET /repondeur` et `GET /settings` ne seraient pas servis) : le scénario et son délai en heures, l'adresse de
   * l'application.
   */
  repondeur: {
    mode: ModeRepondeur; mode_choisi: ModeRepondeur; agent_id: string | null;
    workflow_id: string | null; delai_heures: number | null; adresse_id: string | null;
  } | null;
  bulles: { actives: number; total: number } | null;
  etape_suivante: EtapeMiseEnService;
  outils_suggeres: readonly NomOutilMcp[];
  /** Quand l'appelant ne voit aucun outil de l'étape (`selonCeQuIlVoit`) : la page de la console où elle se fait, et la phrase qui le dit. */
  page_console?: string;
  consigne?: string;
  /** Ceux d'`AVERTISSEMENTS`, `lecture_manquee:<source>` pour une lecture qui a échoué. */
  avertissements: string[];
  /** Avec `carte_meta_a_regler` seulement : le chemin chez Meta, la même source que l'Accueil (`ETAPES_CARTE_META`). */
  etapes_carte_meta?: string[];
  /**
   * Aux deux étapes du numéro (`connecter_numero`, `activer_numero`), et avec `carte_meta_a_regler` pour « Payer Meta »
   * (jaune de la relecture du lot 4b) : les pages d'aide (`AIDE_NUMERO`).
   */
  aide?: typeof AIDE_NUMERO;
}

export function etatMiseEnService(l: LecturesMiseEnService): EtatMiseEnService {
  const avertissements: string[] = [];
  for (const [source, valeur] of [['offre', l.offre], ['credit', l.soldeMicroEur], ['numero', l.numero], ['agents', l.agents],
    ['repondeur', l.reglages], ['bulles', l.widgets]] as const) {
    if (valeur === null) avertissements.push(`lecture_manquee:${source}`);
  }

  const numero = l.numero === null ? null : {
    // Coupé par Meta, il reste rattaché ici mais rien ne passe : la même règle que `watch_whatsapp_connection` et la garde du lien.
    connecte: numeroActifPourLeLien(l.numero.connecte),
    a_activer: l.numero.connecte?.aActiver ?? false,
    chiffres: l.numero.connecte?.chiffres || null,
    fourni: l.numero.fourni,
    abonnement: l.numero.abonnement?.statut ?? null,
    filiere: l.numero.application ? 'application' as const : 'api' as const,
  };
  if (numero?.a_activer) avertissements.push('numero_a_activer');
  const statutApplication = l.numero?.application?.statut;
  if (l.numero?.connecte?.coupee === true || statutApplication === 'banni' || statutApplication === 'deconnecte') avertissements.push('numero_coupe');
  if (statutApplication === 'sommeil') avertissements.push('numero_en_sommeil');
  // Connecté mais bloqué chez Meta pour sa carte : les modèles ne partent pas (erreur 141006, guide « compte Meta »).
  // Sauf si le Crédit WhatsApp paie Meta (`creditPaieMeta`) : la ligne posée, ou l'option payée qui l'attend, pour un
  // numéro qui ne garde pas l'application et n'est pas connecté avec sa carte.
  const carteARegler = numero?.connecte === true && l.numero?.connecte?.paiementBloque === true
    && !creditPaieMeta(l.etatLigne, l.avecApplication ?? true, l.numeroAvecCarte ?? true);
  if (carteARegler) avertissements.push('carte_meta_a_regler');

  const agents = l.agents === null ? null : {
    actifs: l.agents.filter((a) => a.status === 'active').map((a) => ({ id: a.id, label: a.label })),
    a_completer: l.agents.filter((a) => a.status === 'draft').map((a) => ({ id: a.id, label: a.label, nb_manques: a.nbManques })),
    desactives: l.agents.filter((a) => a.status === 'disabled').map((a) => ({ id: a.id, label: a.label })),
  };

  // Le mode que l'offre laisse jouer (`sousLOffre`), le même que le contrôle du fil ; et le mode CHOISI, celui que
  // l'espace a réglé, qui décide des étapes (un choix gelé par l'offre reste un choix).
  const reglages = l.reglages === null ? null : l.offre === null ? l.reglages : sousLOffre(l.reglages, new Set(l.offre.fonctions));
  const repondeur = l.reglages === null || reglages === null ? null : {
    mode: modeEffectif(reglages),
    mode_choisi: modeEffectif(l.reglages),
    agent_id: modeEffectif(reglages) === 'agent' ? reglages.repondeurAgentId : null,
    workflow_id: modeEffectif(reglages) === 'scenario' ? reglages.repondeurWorkflowId : null,
    delai_heures: modeEffectif(reglages) === 'scenario' && reglages.repondeurDelaiScenarioS !== undefined
      ? reglages.repondeurDelaiScenarioS / 3600 : null,
    adresse_id: modeEffectif(reglages) === 'application' ? reglages.repondeurAdresseId : null,
  };
  if (repondeur !== null && repondeur.mode !== repondeur.mode_choisi) avertissements.push('repondeur_gele_par_l_offre');
  const repondeurChoisi = repondeur !== null && ['mba', 'scenario', 'application'].includes(repondeur.mode_choisi);

  const bulles = l.widgets === null ? null : { actives: l.widgets.filter((w) => w.actif).length, total: l.widgets.length };

  const illimite = l.creditIa?.illimite === true;
  const solde = l.soldeMicroEur ?? null;
  if (!illimite && solde !== null && solde <= 0) avertissements.push('credit_epuise');
  if (l.creditIa?.plafondAtteint === true) avertissements.push('plafond_ia_atteint');
  // Sous un euro, et pas seulement à zéro : la garde refuse un message dès que le solde ne couvre plus son prix, et une
  // campagne arrêtée faute de crédit ne repart qu'au-dessus d'un euro (relecture du lot 2 du Crédit WhatsApp).
  if (l.soldeWhatsappMicroEur !== undefined && l.soldeWhatsappMicroEur < SOLDE_REPRISE_CREDIT_MICRO_EUR) avertissements.push('credit_whatsapp_epuise');

  const etape = ((): EtapeMiseEnService => {
    if (numero !== null && numero.a_activer) return 'activer_numero';
    if (numero !== null && !numero.connecte && l.chatOuvert !== true) return 'connecter_numero';
    if (!repondeurChoisi && agents !== null && agents.actifs.length === 0) {
      // Le brouillon en cours d'abord : c'est lui qu'une session coupée construisait, pas l'agent qu'on avait désactivé.
      if (agents.a_completer.length > 0) return agents.a_completer.some((a) => a.nb_manques === 0) ? 'activer_agent' : 'completer_agent';
      return agents.desactives.length > 0 ? 'activer_agent' : 'creer_agent';
    }
    if (!repondeurChoisi && repondeur !== null && repondeur.mode === 'equipe' && (agents === null || agents.actifs.length > 0)) {
      return 'choisir_repondeur';
    }
    if (bulles !== null && bulles.actives === 0) return 'poser_bulle';
    return 'pret';
  })();

  return {
    offre: l.offre?.offre ?? null,
    credit_eur: illimite || solde === null ? null : eurosDepuisMicro(solde),
    ...(illimite ? { credit_illimite: true as const } : {}),
    numero,
    agents,
    repondeur,
    bulles,
    etape_suivante: etape,
    outils_suggeres: OUTILS_DE_L_ETAPE[etape],
    avertissements,
    ...(carteARegler ? { etapes_carte_meta: ETAPES_CARTE_META.map((e) => e.fr) } : {}),
    ...(etape === 'connecter_numero' || etape === 'activer_numero' || carteARegler ? { aide: AIDE_NUMERO } : {}),
  };
}

/** Ce que la lecture demande au câblage du serveur MCP : un sous-ensemble de `DepsMcp`, rien de neuf. */
export interface DepsMiseEnService {
  offre: { vue(tenantId: string): Promise<Pick<VueOffre, 'offre' | 'fonctions'>> };
  numero: { etat(tenantId: string): Promise<EtatConnexion> };
  agentIa: {
    gestion: Pick<DepsGestionAgents, 'etatPourLint'> & {
      agents: { listToutes(tenantId: string): Promise<AgentResume[]> };
      /** L'état du Crédit IA (`PgAccesCreditIaStore.etat`) : le solde, ou l'illimité d'une Entreprise et son plafond. */
      creditIa: { etat(tenantId: string): Promise<EtatCreditIa> };
    };
    /** Le réglage, son délai de scénario compris : le MÊME dépôt que `DepsReglageRepondeur.reglages`. */
    repondeur: { reglages: { get(tenantId: string): Promise<ReglageDuRepondeur & { repondeurDelaiScenarioS: number }> } };
    /**
     * Le Crédit WhatsApp (`DepsAgentMcp.creditWhatsapp`) : un numéro sur la ligne ou non, ses conditions (une Entreprise est
     * illimitée : son solde, qui ne bouge pas, ne dit rien) et son solde ; avec l'option et les lignes, l'état de la ligne
     * (`lireEtatLigne`, lot B), la même lecture que les cartes.
     */
    creditWhatsapp: SourcesEtatLigne & {
      surLaLigne(tenantId: string): Promise<boolean>;
      /** Un numéro connecté avec sa carte chez Meta (`numeroAvecCarte`, la même règle que la prise de l'option). */
      option: { numeroAvecCarte(tenantId: string): Promise<boolean> };
      vue: {
        solde(tenantId: string): Promise<number>; conditions(tenantId: string): Promise<{ openBar: boolean }>;
        /** Les numéros de l'espace, pour savoir s'ils gardent tous l'application (`tousGardentLApplication`). */
        numeros(tenantId: string): Promise<ReadonlyArray<{ coexistence: boolean; delie: boolean }>>;
      };
    };
  };
  widgets: { gestion: { widgets: { lister(tenantId: string): Promise<WidgetRow[]> } }; chatDuSite?(tenantId: string): boolean };
  /** Le nom de l'espace : le MÊME dépôt que Compte & équipe (`DepsMcp.compte.espace`). */
  compte: { espace: { users: { getTenantName(tenantId: string): Promise<string | null> } } };
  /** La progression « Bien démarrer » : le MÊME dépôt que la route de la checklist (`PgDemarrageStore`, passé entier). */
  demarrage: { etat(tenantId: string): Promise<EtatDemarrage> };
  /** Les pages du oui : le MÊME dépôt que les outils qui les préparent (`DepsMcp.misesEnLigne.store`, appelé sur son objet). */
  misesEnLigne: { store: { ouvertes(tenantId: string, limite: number): Promise<Array<{ id: string; libelle: string; expireLe: string }>> } };
}

/**
 * Une source en panne rend `null` (dit par `lecture_manquee:<source>`) au lieu de faire échouer tout l'outil, et laisse
 * une trace : une panne durable se verrait sinon chez le client seulement.
 */
function ou<T>(p: Promise<T>, tenantId: string, source: string): Promise<T | null> {
  return p.catch((err: unknown) => {
    journaliser('warn', 'mise_en_service_lecture_manquee', { tenantId, source, err: err instanceof Error ? err.message : String(err) });
    return null;
  });
}

export async function lireMiseEnService(deps: DepsMiseEnService, tenantId: string): Promise<EtatMiseEnService> {
  const g = deps.agentIa.gestion;
  const wa = deps.agentIa.creditWhatsapp;
  const [nomEspace, demarrage, boutons, offre, creditIa, numero, liste, reglages, widgets, soldeWhatsapp, etatLigne, numerosCredit, numeroAvecCarte] = await Promise.all([
    ou(deps.compte.espace.users.getTenantName(tenantId), tenantId, 'espace'),
    // La checklist « Bien démarrer » (B10, livraison 7g-1), appelée sur son dépôt (il lit `this.pool`).
    ou(deps.demarrage.etat(tenantId), tenantId, 'bien_demarrer'),
    // Les pages du oui ouvertes (plan `2026-12-07-boutons-en-attente.md`), appelées sur leur dépôt (il lit `this.pool`).
    ou(deps.misesEnLigne.store.ouvertes(tenantId, BOUTONS_EN_ATTENTE_MAX), tenantId, 'boutons_en_attente'),
    ou(deps.offre.vue(tenantId), tenantId, 'offre'),
    ou(g.creditIa.etat(tenantId), tenantId, 'credit'),
    ou(deps.numero.etat(tenantId), tenantId, 'numero'),
    ou(g.agents.listToutes(tenantId), tenantId, 'agents'),
    ou(deps.agentIa.repondeur.reglages.get(tenantId), tenantId, 'repondeur'),
    ou(deps.widgets.gestion.widgets.lister(tenantId), tenantId, 'bulles'),
    // Le Crédit WhatsApp ne se lit que pour un espace sur la ligne ; ailleurs, il n'en est pas question (pas même pour un Pro
    // qui voit l'onglet pour prendre l'option, lot 4a). Une Entreprise est illimitée (décision du 2026-11-02) : son solde ne
    // bouge pas et n'arrête rien, aucun avertissement n'en sort.
    ou(wa.surLaLigne(tenantId).then(async (o) => (o && !(await wa.vue.conditions(tenantId)).openBar ? wa.vue.solde(tenantId) : null)), tenantId, 'credit_whatsapp'),
    ou(lireEtatLigne(wa, tenantId), tenantId, 'ligne_credit'),
    ou(wa.vue.numeros(tenantId), tenantId, 'numeros_credit'),
    ou(wa.option.numeroAvecCarte(tenantId), tenantId, 'numero_avec_carte'),
  ]);
  // Les manques, pour les brouillons seulement (la lecture de la console, `/manques`) : un espace en porte quelques-uns.
  const agents = liste === null ? null : await Promise.all(liste.map(async (a) => ({
    id: a.id, label: a.label, status: a.status,
    nbManques: a.status === 'draft' ? ((await ou(manquesDeLAgent(g, tenantId, a.id), tenantId, 'manques'))?.manques.length ?? null) : null,
  })));
  // 🔴 « Bien démarrer » reste hors d'`etatMiseEnService` : il ne la reçoit pas, l'étape suivante ne peut donc pas en dépendre.
  return { nom_espace: nomEspace, ...etatMiseEnService({
    // Un marchand n'a pas de solde (0373) : son IA vient de son agence, rien à recharger ni aucun montant.
    offre, soldeMicroEur: creditIa === null ? null : creditIa.agence !== null ? undefined : creditIa.soldeMicroEur, numero, agents, reglages, widgets,
    chatOuvert: deps.widgets.chatDuSite?.(tenantId) === true && (widgets ?? []).some((w) => w.actif && w.ouvre === 'site'),
    ...(soldeWhatsapp !== null ? { soldeWhatsappMicroEur: soldeWhatsapp } : {}),
    ...(creditIa !== null ? { creditIa: { illimite: creditIa.illimite, plafondAtteint: creditIa.acces === 'plafond' } } : {}),
    ...(etatLigne !== null ? { etatLigne } : {}),
    ...(numerosCredit !== null ? { avecApplication: tousGardentLApplication(numerosCredit) } : {}),
    ...(numeroAvecCarte !== null ? { numeroAvecCarte } : {}),
  }), bien_demarrer: demarrage === null ? null : bienDemarrerDe(demarrage),
  boutons_en_attente: boutons === null ? null : boutons.map((b) => ({
    go_live_id: b.id, bouton: b.libelle, lien: adresseEcran(ECRANS.miseEnLigne(b.id)), expire_le: b.expireLe,
  })) };
}
