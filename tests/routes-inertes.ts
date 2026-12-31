import type { AuditSink } from '../src/audit/journal';
import { aucunePubDeRoute } from './pubs-fixtures';
import { REGLES_PAR_DEFAUT } from '../src/inbox/assignment';
import type { DepsAgenceMcp } from '../src/mcp/outils-agence';
import type { GroupesMcpDep } from '../src/mcp/outils-groupes';
import type { DepsEnvoisAuOui } from '../src/mise-en-ligne/envois';
import type { PgWorkflowStore } from '../src/workflow/store.pg';
import { SEUILS_DEFAUT } from '../src/ops/seuils';
import { ventilationVide } from '../src/agent/natures-credit';
import type { AccountRouteDeps } from '../src/http/account';
import type { AgentKnowledgeRouteDeps } from '../src/http/agent-knowledge';
import type { AgentRequetesRouteDeps } from '../src/http/agent-requetes';
import type { AgentSetupRouteDeps } from '../src/http/agent-setup';
import type { AgentTestRouteDeps } from '../src/http/agent-test';
import type { AgentsRouteDeps } from '../src/http/agents';
import type { AideRouteDeps } from '../src/http/aide';
import type { CampagnesDep, CampaignRouteDeps } from '../src/http/campaigns';
import type { CampaignRepoLike } from '../src/campaign/create';
import type { ContactsDep, ContactsRouteDeps } from '../src/http/contacts';
import type { EmbeddedSignupRouteDeps } from '../src/http/embedded-signup';
import type { MetaInscriptionDep } from '../src/account/connexion-numero';
import type { FieldsRouteDeps } from '../src/http/fields';
import type { InboxDep, InboxRouteDeps } from '../src/http/inbox';
import type { LectureDesVisiteurs } from '../src/inbox/ouverture';
import type { LiensDep } from '../src/http/links';
import type { MbaRelaisDeps } from '../src/http/mba-relais';
import type { MbaRouteDeps } from '../src/http/mba';
import type { ExploitationOps, OpsRouteDeps } from '../src/http/ops';
import type { RcsCallbackRouteDeps } from '../src/http/rcs-callback';
import type { ReglagesDep, SettingsRouteDeps } from '../src/http/settings';
import type { AnalysesDep, StatsRouteDeps } from '../src/http/stats';
import type { SupportRouteDeps } from '../src/http/support';
import type { DepsGestionModeles } from '../src/templates/gestion';
import type { DepsEnvoiPublic } from '../src/api/envoi-public';
import type { MembresDep, UsersRouteDeps } from '../src/http/users';
import { sansPlafondDuJour } from './invitations';
import type { ScenariosDep, WorkflowRouteDeps } from '../src/http/workflows';
import type { DepsMcp } from '../src/mcp/outils';
import type { AutomationRouteDeps } from '../src/http/automations';
import type { DepsMediasMcp } from '../src/mcp/outils-medias';
import { DEFAULT_BUSINESS_HOURS, DEFAULT_TIMEZONE } from '../src/settings/store.pg';
import type { DepsReglageRepondeur } from '../src/repondeur/reglage';
import { MODELES_CHOISIS } from '../src/agent/modeles';
import { SANS_PLAFOND } from '../src/campaign/pacing';
import { PLAFOND_DESTINATAIRES_DEFAUT } from '../src/campaign/plafond';
import { creerTravauxEnVol } from '../src/lib/en-vol';
import { DROITS, FONCTIONS } from '../src/offres/offres';
import { grilleDesOffres } from '../src/offres/vue';
import type { StripeWebhookRouteDeps } from '../src/http/credit-stripe';
import { offresToutOuvert, filiereApiSeule, aucunPremierMessage } from './gardes';
import type { DepsScenariosApi } from '../src/workflow/scenarios-api';
import { depsScenarios } from './aide/scenarios-api';
import type { DepsReprise } from '../src/shopify/reprise';
import { plateformeWoo } from '../src/woocommerce/reprise';
import type { DepsCollections } from '../src/shopify/collections';
import type { DepsEtiquettes } from '../src/shopify/etiquettes';
import type { DepsSynchroKlaviyo } from '../src/klaviyo/synchro';

/**
 * LES DÉPENDANCES DE ROUTES DEVENUES REQUISES, EN VALEURS INERTES NOMMÉES (lot 3 de l'audit ponytail, 2026-09-26).
 *
 * 🔴 POURQUOI ELLES EXISTENT. Ces membres étaient OPTIONNELS « pour les câblages de test », alors que le
 * câblage de production (`src/index.ts`) les fournit TOUS, sans condition (prouvé en retirant les `?` : le
 * compilateur n'y a rien trouvé à redire). Chaque `if (!deps.X) return 503` était donc une branche morte en
 * production, et un câblage qui en oubliait une compilait en silence. C'est le motif déjà payé avec
 * `estDesabonne` (`tests/consentement.ts`) : elles sont requises, et les fixtures DISENT leur hypothèse.
 *
 * ⚠️ DEUX FAMILLES, ET LA DIFFÉRENCE COMPTE.
 * - Quand l'absence produisait un COMPORTEMENT (aucun refus, aucune trace, une liste vide, « la fenêtre est
 *   fermée »), la valeur inerte le REPRODUIT EXACTEMENT : c'est ce qui permet de ne toucher aucune assertion.
 * - Quand l'absence produisait un 503 « indisponible sur cette instance », il n'y a plus rien à reproduire :
 *   ce 503 n'existe plus. Les LECTURES rendent alors le vide et les ÉCRITURES LÈVENT, comme `aucunePubDeRoute`
 *   (`tests/pubs-fixtures.ts`) : un test qui les atteindrait a changé de sujet sans le savoir, et mieux vaut
 *   qu'il le dise bruyamment que de passer au vert sur un succès inventé.
 *
 * 🔴 CE FICHIER EST DANS `tests/`, JAMAIS DANS `src/` (même règle que `tests/gardes.ts`).
 */

/** Une écriture qu'aucun test de ce montage ne devrait atteindre. */
const neDevraitPasEtreAppelee = (nom: string) => (): never => {
  throw new Error(`valeur inerte : ${nom} ne devrait pas être appelée`);
};

/** `audit` absent : le journal d'actions restait muet. */
export const journalMuet: AuditSink = async () => {};

/** Les groupes de l'Inbox côté outils (plan du 2026-12-02, lot 2) : leurs outils ont leur fichier, `tests/mcp-outils-groupes.test.ts`. */
export const groupesMcpInertes: GroupesMcpDep = {
  lister: neDevraitPasEtreAppelee('groupes.lister'), creer: neDevraitPasEtreAppelee('groupes.creer'),
  modifier: neDevraitPasEtreAppelee('groupes.modifier'), supprimer: neDevraitPasEtreAppelee('groupes.supprimer'),
  poserMembre: neDevraitPasEtreAppelee('groupes.poserMembre'), retirerMembre: neDevraitPasEtreAppelee('groupes.retirerMembre'),
  // Les deux règles de réaffectation (lot 3) : la lecture rend les défauts, l'écriture lève.
  reglesAffectation: async () => ({ ...REGLES_PAR_DEFAUT }),
  poserReglesAffectation: neDevraitPasEtreAppelee('groupes.poserReglesAffectation'),
};

export const compteInerte: Pick<AccountRouteDeps, 'photoNumero' | 'hubspotPortal' | 'etatHistorique' | 'audit'> = {
  // Absente : pas de pastille.
  photoNumero: async () => null,
  // Le journal (lot J2) n'est pas observé par défaut : un test qui le lit passe le sien.
  audit: async () => {},
  // Aucun portail HubSpot relié.
  hubspotPortal: async () => ({ connected: false }),
  // Aucun import des anciennes conversations demandé.
  etatHistorique: async () => null,
};

/** Les gestes d'une agence par Claude : un espace qui n'en est pas une ne les atteint jamais (`tests/mcp-agence.test.ts` monte les vrais). */
export const mcpAgenceInerte: DepsAgenceMcp = {
  gestes: {
    agences: {
      contexte: neDevraitPasEtreAppelee('agence.contexte'), creerMarchand: neDevraitPasEtreAppelee('agence.creerMarchand'),
      changerFormule: neDevraitPasEtreAppelee('agence.changerFormule'), choisirLigne: neDevraitPasEtreAppelee('agence.choisirLigne'),
      reglerIa: neDevraitPasEtreAppelee('agence.reglerIa'), marchands: neDevraitPasEtreAppelee('agence.marchands'), entrer: neDevraitPasEtreAppelee('agence.entrer'),
    },
    ligne: { enVente: false, numeroAvecCarte: neDevraitPasEtreAppelee('ligne.numeroAvecCarte'), recharger: neDevraitPasEtreAppelee('ligne.recharger') },
    audit: async () => {}, invaliderOffre: () => {}, remonterCle: () => {},
  },
  facturation: neDevraitPasEtreAppelee('agence.facturation'), historique: neDevraitPasEtreAppelee('agence.historique'), couts: neDevraitPasEtreAppelee('agence.couts'),
};

export const aideInerte: Pick<AideRouteDeps, 'recap' | 'budget' | 'paroleDe'> = {
  // Un espace à nous ; un test du client d'une agence pose le sien.
  paroleDe: async () => null,
  recap: { calculer: neDevraitPasEtreAppelee('recap.calculer') },
  // L'enveloppe toujours ouverte : un test qui la ferme le dit.
  budget: { depenses: { lire: async () => 0, ajouter: async () => {}, reserver: async () => true }, plafondEuros: 2, tauxEurParDollar: 1 },
};

export const connaissanceInerte: Pick<AgentKnowledgeRouteDeps, 'journaliserSuppression'> = {
  // Absente : aucune ligne d'historique.
  journaliserSuppression: async () => {},
};

/** `brancheeSurConsentement` absente : aucun refus, seul le compteur `outils` protégeait. */
export const jamaisBrancheeSurConsentement = async (): Promise<boolean> => false;

export const requetesInertes: Pick<AgentRequetesRouteDeps, 'brancheeSurConsentement'> = {
  brancheeSurConsentement: jamaisBrancheeSurConsentement,
};

export const assistantAgentInerte: Pick<AgentSetupRouteDeps,
  'emailsDesMembres' | 'depenses' | 'plafondEuros' | 'tauxEurParDollar' | 'ecrireFichesDocument' | 'entretiens' | 'modeleVision'
  | 'importerSiteDeLEntretien' | 'scenariosEnLigne'> = {
  // Absente : « auteur inconnu » partout, c'est-à-dire aucune adresse résolue.
  emailsDesMembres: async () => ({}),
  // Absent : pas de plafond. Un plafond à 0 dit la même chose, et le compteur n'est alors jamais lu.
  depenses: { lire: async () => 0, ajouter: async () => {}, reserver: async () => true },
  plafondEuros: 0,
  // Absent : le repli était 1.
  tauxEurParDollar: 1,
  ecrireFichesDocument: neDevraitPasEtreAppelee('ecrireFichesDocument'),
  // Inerte : l'import part en tâche de fond, son issue ne change rien au tour.
  importerSiteDeLEntretien: async () => ({ issue: 'deja_la' }),
  // Aucun scénario en ligne : la question du moyen dit qu'il faut le créer, rien n'est proposé.
  scenariosEnLigne: async () => [],
  entretiens: {
    lire: async () => null,
    ecrire: neDevraitPasEtreAppelee('entretiens.ecrire'),
    effacer: neDevraitPasEtreAppelee('entretiens.effacer'),
  },
  // Absent : aucun modèle de vision, les images sont refusées.
  modeleVision: '',
};

/** L'accès au Crédit IA absent : l'essai ne coûtait rien, aucun refus pour crédit épuisé ni plafond. */
export const accesOuvert = async (): Promise<'ok'> => 'ok';
/** `debiter` absent : rien n'était débité. */
export const sansDebit = async (): Promise<void> => {};

export const essaiAgentInerte: Pick<AgentTestRouteDeps, 'essais' | 'acces' | 'debiter'> = {
  // Absent : liste vide à la lecture, rien d'écrit après un essai.
  essais: { lister: async () => [], ecrire: async () => {}, purger: async () => 0 },
  acces: { acces: accesOuvert },
  debiter: sansDebit,
};

/**
 * Le répondeur de l'espace (lot 5, RC6), pour les montages qui n'en parlent pas : mode « Équipe », aucun agent ni
 * scénario, agent de Meta éteint (la lecture de `GET /agents`), et toute ÉCRITURE lève. Ses portes ont leurs propres
 * cas, `tests/repondeur-reglage.test.ts`.
 */
export const repondeurInerte: DepsReglageRepondeur = {
  agents: { complet: async () => null },
  scenarios: { getById: async () => null, listResume: async () => [] },
  reglages: {
    get: async () => ({ mbaEnabled: false, repondeurMode: 'equipe', repondeurAgentId: null, repondeurWorkflowId: null, repondeurAdresseId: null, repondeurDelaiScenarioS: 86400, repondeurAgentPlage: 'toujours' }),
    setRepondeur: neDevraitPasEtreAppelee('setRepondeur'),
  },
  gatewayDisponible: false,
  activation: {
    numeroDuTenant: async () => null,
    eligible: neDevraitPasEtreAppelee('eligible'),
    ecrireChezMeta: neDevraitPasEtreAppelee('ecrireChezMeta'),
    ecrireDrapeau: neDevraitPasEtreAppelee('ecrireDrapeau'),
    alignerAudience: neDevraitPasEtreAppelee('alignerAudience'),
  },
  liste: { toutRetirer: neDevraitPasEtreAppelee('toutRetirer') },
  historique: { ecrire: neDevraitPasEtreAppelee('historique.ecrire') },
  fils: { reprendreLesFilsDeMeta: neDevraitPasEtreAppelee('reprendreLesFilsDeMeta') },
  offres: offresToutOuvert,
  adresses: { lire: async () => null, lister: async () => [] },
};

/**
 * L'état du Crédit IA d'un espace prépayé (`PgAccesCreditIaStore.etat`), au solde donné : ce que les écrans et Claude lisaient
 * avant l'Entreprise illimitée.
 */
export const creditIaPrepaye = (soldeMicroEur: number): AgentsRouteDeps['creditIa'] => ({
  etat: async () => ({
    acces: soldeMicroEur > 0 ? 'ok' : 'epuise', illimite: false, soldeMicroEur, consommationDuMoisMicroEur: 0, plafondMicroEur: null, agence: null,
  }),
  acces: async () => (soldeMicroEur > 0 ? 'ok' : 'epuise'),
});

export const agentsInertes: Pick<AgentsRouteDeps, 'credits' | 'creditIa' | 'sessions' | 'etatPourLint' | 'modelesProposes' | 'historique' | 'oublierRepondeur' | 'langueDeLaPersonne' | 'repondeur' | 'audit'> = {
  audit: journalMuet,
  credits: { historique: async () => [], serie: async () => [] },
  creditIa: creditIaPrepaye(0),
  sessions: {
    consommation: neDevraitPasEtreAppelee('consommation'),
    messagesTenus: async () => 0,
  },
  // Pas d'état = « agent introuvable » : un test qui ACTIVE un agent fournit le sien.
  etatPourLint: async () => null,
  // Absente : nos modèles, SANS tarif. C'est exactement ce que la route rendait.
  modelesProposes: async () => MODELES_CHOISIS.map((m) => ({ ...m, prixEntree: null, prixSortie: null })),
  // Absent : aucune modification de fiche n'était journalisée (lot 8a). Un journal muet dit la même chose.
  historique: { ecrire: async () => {} },
  // Avant le lot 5, rien n'était désigné répondeur : désactiver un agent n'en retirait aucun.
  oublierRepondeur: async () => false,
  // Une personne sans langue : le français, comme en base.
  langueDeLaPersonne: async () => 'fr',
  repondeur: repondeurInerte,
};

export const campagnesInertes: Pick<CampaignRouteDeps,
  'getMessagingLimitTier' | 'drafts' | 'contacts' | 'identifiantsDeTousLesContacts' | 'plafondDestinataires'
  | 'rcs' | 'emailTemplateBelongsToTenant' | 'webhookUsableByTenant' | 'defaultRatePerMinute' | 'plafondLePlusBas'
  | 'modelesDuLancement' | 'creditDuLancement' | 'offres' | 'agents' | 'audit'> = {
  // Le journal (lot J2) n'est pas observé par défaut : un test qui le lit passe le sien.
  audit: async () => {},
  // Absent : aucun palier connu, donc aucun avertissement.
  getMessagingLimitTier: async () => null,
  // Tout ouvert : une campagne à scénario est permise (lot 6, B2a).
  offres: offresToutOuvert,
  drafts: {
    list: async () => [],
    create: neDevraitPasEtreAppelee('drafts.create'),
    update: async () => false,
    remove: async () => false,
  },
  contacts: { contactIdsForTarget: async () => [] },
  // Absente : « tous les contacts » n'était pas résolu ici. Une liste vide est lue de la même façon en aval
  // (`createCampaignWithRecipients` la traite comme « tous »), et ne dépasse aucun plafond.
  identifiantsDeTousLesContacts: async () => [],
  plafondDestinataires: PLAFOND_DESTINATAIRES_DEFAUT,
  // Absentes : aucune campagne RCS, e-mail ou au fil de l'eau n'était créable. Refuser dit la même chose.
  rcs: { belongsToTenant: async () => false, listForTenant: async () => [] },
  emailTemplateBelongsToTenant: async () => false,
  webhookUsableByTenant: async () => false,
  // Absent : aucun étage ne désignait d'agent IA comme répondeur (avant 0263). Aucun agent trouvé dit la même chose : la
  // désignation est refusée.
  agents: { byId: async () => null },
  defaultRatePerMinute: 0,
  plafondLePlusBas: SANS_PLAFOND,
  // Les modèles du mois sans limite (lot 6) : un espace Pro, l'hypothèse des tests qui ne parlent pas d'offre.
  modelesDuLancement: async () => null,
  // Hors de la ligne du Crédit WhatsApp : aucune estimation, le lancement ne regarde pas le crédit.
  creditDuLancement: async () => null,
};

export const campagnesRepoInerte: Pick<CampagnesDep, 'stopWebhookCampaign' | 'pauseCampaign' | 'resumeCampaign'> = {
  // Absente : 404 « non arrêtable ». `false` produit le même 404.
  stopWebhookCampaign: async () => false,
  pauseCampaign: async () => false,
  // Absente : la levée de pause était sautée. `false` = rien n'était en pause, même effet.
  resumeCampaign: async () => false,
};
/** La création de campagne, qu'aucun test de ce montage n'atteint. */
export const creationInerte: CampaignRepoLike = {
  listContactsForBuild: neDevraitPasEtreAppelee('listContactsForBuild'),
  listContactsForBuildByIds: neDevraitPasEtreAppelee('listContactsForBuildByIds'),
  createWithRecipients: neDevraitPasEtreAppelee('createWithRecipients'),
};

export const contactsInertes: Pick<ContactsRouteDeps,
  'audit' | 'journal' | 'erreurs' | 'ensureSocleField' | 'createOneContact' | 'getBilanContact' | 'achatsShopify' | 'etiquettes' | 'listeDeLAgent' | 'enVol'
  | 'suppressionsDuJour'> = {
  audit: journalMuet,
  journal: { list: async () => [] },
  erreurs: { lister: async () => [], listerEchecsSysteme: async () => [] },
  // Absente : le champ socle n'était pas créé, d'où le refus « champ inconnu ». Ne rien créer le garde.
  ensureSocleField: async () => {},
  createOneContact: neDevraitPasEtreAppelee('createOneContact'),
  getBilanContact: async () => null,
  achatsShopify: async () => null,
  // Absente : ni déclaration ni émission. Les cas qui les observent montent le vrai module (`tests/contacts.test.ts`).
  etiquettes: { apresPose: async () => {} },
  // Aucun contact purgé n'est sur la liste de l'agent de Meta : rien à y retirer (la purge y est d'ailleurs inerte).
  listeDeLAgent: { oublierChezMeta: async () => {} },
  // Un vrai registre : le retrait d'après la purge y est suivi, et rien ne l'attend dans ces tests.
  enVol: creerTravauxEnVol(),
  // Les suppressions du jour sans limite (lot 6) : un espace Pro, l'hypothèse des tests qui ne parlent pas d'offre.
  suppressionsDuJour: { consommer: async () => ({ ok: true }) },
};

export const contactsDepInerte: Pick<ContactsDep,
  'setBlocked' | 'listBlocked' | 'listeDesabonnes' | 'messagesARelire' | 'purgeMany' | 'contactIdsForTarget' | 'lignesAExporter'
  | 'certificatEffacement' | 'getById'> = {
  setBlocked: neDevraitPasEtreAppelee('setBlocked'),
  listBlocked: async () => [],
  listeDesabonnes: async () => [],
  messagesARelire: async () => ({ scannes: 0, messages: [] }),
  purgeMany: neDevraitPasEtreAppelee('purgeMany'),
  contactIdsForTarget: async () => [],
  // L'export CSV a son propre fichier (`tests/contacts-export.test.ts`).
  lignesAExporter: neDevraitPasEtreAppelee('lignesAExporter'),
  // Le certificat d'effacement a son propre fichier (`tests/contacts-purge-audit.test.ts`).
  certificatEffacement: neDevraitPasEtreAppelee('certificatEffacement'),
  // Aucune fiche à ouvrir par son identifiant : la route de la fiche (lot 7 de la parité) rend 404.
  getById: async () => null,
};

export const historiqueContactInerte: Pick<ContactsRouteDeps['contactHistory'], 'resumeContact'> = {
  resumeContact: async () => null,
};

export const signupInerte: Pick<EmbeddedSignupRouteDeps, 'audit' | 'bilanDeconnexion' | 'deconnecterNumero' | 'retirerCompteApplication' | 'leverCoupure' | 'noterHistorique' | 'numeroCoupe' | 'enCoexistence' | 'solutionDuPartenaire' | 'connexionParLaLigne' | 'fenetreRefusee' | 'alerter' | 'derniereEtapeFenetre' | 'numeroAide' | 'lienRedirection' | 'propositionHistorique' | 'comptesDAutresEspaces'> = {
  audit: journalMuet,
  // « Déconnecter le numéro » a son propre fichier (`tests/numero-deconnexion.test.ts`) : ailleurs, ces deux-là LÈVENT,
  // pour qu'un chemin d'inscription qui se mettrait à les appeler se voie.
  bilanDeconnexion: async () => { throw new Error('non attendu dans ce test'); },
  deconnecterNumero: async () => { throw new Error('non attendu dans ce test'); },
  // Le passage en coexistence a ses tests (`tests/connexion-numero-protocole.test.ts`) : aucun compte de l'application
  // WhatsApp Business à retirer dans ces montages.
  retirerCompteApplication: async () => 'aucun',
  leverCoupure: async () => false,
  noterHistorique: async () => {},
  numeroCoupe: async () => null,
  // Aucun numéro en coexistence : l'activation d'avant la coexistence (`tests/numero-activation.test.ts` porte le refus).
  enCoexistence: async () => false,
  // La fenêtre du partenaire (lot E du Crédit WhatsApp) : fermée dans ces montages ; une connexion par la ligne LÈVE, pour
  // qu'un chemin qui se mettrait à la signaler se voie (`tests/embedded-signup.test.ts` l'éprouve).
  solutionDuPartenaire: async () => null,
  connexionParLaLigne: async () => { throw new Error('non attendu dans ce test'); },
  fenetreRefusee: async () => { throw new Error('non attendu dans ce test'); },
  // La fenêtre de Meta sans retour (`signalerContactPerdu`) a ses tests (`tests/embedded-signup-contact-perdu.test.ts`) :
  // ailleurs, une alerte LÈVE, pour qu'un chemin qui se mettrait à alerter se voie.
  alerter: async () => { throw new Error('non attendu dans ce test'); },
  // Aucune fenêtre antérieure : l'ouverture ne déduit rien (la fenêtre restée sans issue a ses tests, `tests/parcours-connexion.test.ts`).
  derniereEtapeFenetre: async () => null,
  // Aucun numéro d'aide à montrer (ses tests, `tests/aide-connexion.test.ts`).
  numeroAide: async () => null,
  // La redirection non configurée : la route du lien rend 503 (ses tests, `tests/embedded-signup-retour.test.ts`).
  lienRedirection: () => null,
  // L'import des anciennes conversations : pas de question à poser (ses tests, `tests/embedded-signup.test.ts`).
  propositionHistorique: async () => null,
  comptesDAutresEspaces: async () => new Set<string>(),
};

export const metaInscriptionInerte: Pick<MetaInscriptionDep, 'wabasForToken' | 'listPhones' | 'surApplication'> = {
  wabasForToken: async () => [],
  listPhones: async () => [],
  // Le numéro n'est pas dans l'application WhatsApp Business : le parcours d'avant la coexistence (plan 2026-10-24).
  surApplication: async () => false,
};

export const champsInertes: Pick<FieldsRouteDeps, 'tenantCode' | 'contacts' | 'analyseCiblable'> = {
  // Absent : réponse sans `tenantCode`. Une chaîne vide produit la même réponse.
  tenantCode: async () => '',
  // Absente : relevé vide.
  contacts: { fieldUsage: async () => ({ total: 0, parChamp: {} }) },
  analyseCiblable: async () => true,
};

/** `takeControl` absente : l'état local du fil ne bougeait pas. */
export const priseDeFilSansEffet = async (): Promise<void> => {};

/** `compterConversations` absente : la route rendait ces zéros. */
export const COMPTEURS_VIDES = { tout: 0, aTraiter: 0, aTraiterNonLues: 0, urgentes: 0, repondues: 0, signalees: 0, archivees: 0, traitees: 0, enAttente: 0, nonAffectees: 0, parMembre: [] };

export const inboxInerte: Pick<InboxRouteDeps,
  'audit' | 'ouvrirConversation' | 'guet' | 'agentsPeuventPrendre' | 'takeControl' | 'filTenuParLApplication' | 'application' | 'ecrirePremier' | 'reprendreLaMain' | 'releaseControl'
  | 'resolveTemplateParams' | 'sendRcsFromInbox' | 'categorieDuModele' | 'affichageDuModele' | 'prepareCarousel' | 'startWorkflow'
  | 'envoyerMessage' | 'preparerFichier' | 'emails'> = {
  audit: journalMuet,
  ouvrirConversation: async () => null,
  // Personne n'attend : la cloche se tait.
  guet: { derniereAttente: async () => null },
  // Absente : `false`, le comportement d'avant le réglage.
  agentsPeuventPrendre: async () => false,
  // Absentes : l'état local du fil ne bougeait pas, et « Reprendre la main » réussissait sans rien écrire.
  takeControl: priseDeFilSansEffet,
  // Absente : aucun espace en mode « mon application répond », la réponse prend le fil comme avant le lot 12.
  filTenuParLApplication: async () => false,
  // Absente : aucun espace sur la filière application, la réponse part par Meta comme avant.
  application: filiereApiSeule,
  // Absente : aucune réponse hors des 24 heures sur la filière application, rien ne passe par la porte.
  ecrirePremier: aucunPremierMessage,
  reprendreLaMain: async () => 'pris',
  releaseControl: neDevraitPasEtreAppelee('releaseControl'),
  // Absente : des champs vides à remplir à la main.
  resolveTemplateParams: async () => ({ values: [], labels: [] }),
  // Absente : 422 « canal RCS non disponible ». Le même refus, par la même porte.
  sendRcsFromInbox: async () => ({ refus: 'canal RCS non disponible' }),
  // Absente : catégorie inconnue, donc refus par prudence sur un contact désabonné.
  categorieDuModele: async () => null,
  // Absent : le fil ne garde que le nom du modèle.
  affichageDuModele: async () => null,
  // Absente : aucun carousel.
  prepareCarousel: async () => null,
  startWorkflow: async () => null,
  // La pièce jointe (2026-12-09) : un banc qui ne l'essaie pas ne doit ni envoyer ni déposer.
  envoyerMessage: neDevraitPasEtreAppelee('envoyerMessage'),
  preparerFichier: async () => null,
  // Les e-mails (0394) : personne n'a écrit, aucune pièce.
  emails: {
    fils: { aRepondre: async () => null, inscrireEnvoi: neDevraitPasEtreAppelee('emails.inscrireEnvoi'), piece: async () => null },
    preparer: neDevraitPasEtreAppelee('emails.preparer'), domaine: neDevraitPasEtreAppelee('emails.domaine'),
    lirePiece: neDevraitPasEtreAppelee('emails.lirePiece'),
  },
};

/** Un banc sans visiteur du site : aucune présence à lire. */
export const sansVisiteur: LectureDesVisiteurs = { etat: async () => null };

export const inboxDepInerte: Pick<InboxDep,
  'effacerMessages' | 'ouvrirConversationDuContact' | 'countUnread' | 'compterConversations'
  | 'archiverConversation' | 'signalerConversation' | 'marquerUrgente' | 'marquerTraitee' | 'mettreEnAttente' | 'avantMiseEnAttente' | 'getAssignee' | 'setAssignee'
  | 'prendreSiLibre' | 'membresPourAffectation' | 'detailConversation'
  | 'cibleDe' | 'porteeDe' | 'groupesPourAffectation' | 'envoyerAuGroupe'> = {
  effacerMessages: neDevraitPasEtreAppelee('effacerMessages'),
  ouvrirConversationDuContact: async () => null,
  // Absents : 0, la pastille ne s'affichait pas.
  countUnread: async () => 0,
  compterConversations: async () => COMPTEURS_VIDES,
  archiverConversation: async () => false,
  signalerConversation: async () => false,
  // Absente : la route n'existait pas ; `false` rend le 404 d'une conversation inconnue.
  marquerUrgente: async () => false,
  marquerTraitee: async () => false,
  mettreEnAttente: async () => 'inconnue',
  avantMiseEnAttente: async () => null,
  // Absente : personne n'était considéré comme affecté, tout le monde écrivait. `undefined` (conversation
  // inconnue) est précisément le cas où `refusAffectation` ne se prononce pas.
  getAssignee: async () => undefined,
  setAssignee: neDevraitPasEtreAppelee('setAssignee'),
  prendreSiLibre: async () => false,
  membresPourAffectation: async () => [],
  // Absente : la route n'existait pas, l'écran repliait le panneau. `null` rend le même 404.
  detailConversation: async () => null,
  // Les groupes (lot 3) : absents, le comportement d'avant. Une conversation inconnue (`undefined`) n'est jugée par
  // aucune garde d'écriture ; la portée est celle des défauts de 0334 ; aucun groupe à viser.
  cibleDe: async () => undefined,
  porteeDe: async (_t, acteur) => ({ acteur, mesGroupes: new Set(), mesCollegues: new Set(), regles: REGLES_PAR_DEFAUT }),
  groupesPourAffectation: async () => [],
  envoyerAuGroupe: neDevraitPasEtreAppelee('envoyerAuGroupe'),
};

export const liensInertes: Pick<LiensDep, 'resoudreJeton' | 'lienDuPanier'> = {
  // Aucun contact : clic anonyme et champs d'une destination retirés.
  resoudreJeton: async () => null,
  // Aucun panier : un bouton « Reprendre mon panier » mène à la boutique.
  lienDuPanier: async () => null,
};

export const relaisMbaInerte: Pick<MbaRelaisDeps, 'journaliserForme' | 'resolveurMcp'> = {
  journaliserForme: () => {},
  resolveurMcp: neDevraitPasEtreAppelee('resolveurMcp'),
};

export const mbaInerte: Pick<MbaRouteDeps, 'journaliserSuppression' | 'reglages' | 'stats' | 'attendre' | 'formulaires' | 'essais'> = {
  journaliserSuppression: async () => {},
  formulaires: { estPublie: neDevraitPasEtreAppelee('formulaires.estPublie') },
  reglages: {
    setMbaEnabled: neDevraitPasEtreAppelee('setMbaEnabled'), get: neDevraitPasEtreAppelee('reglages.get'),
    horairesEffectifs: neDevraitPasEtreAppelee('reglages.horairesEffectifs'),
    // Lu par l'état de l'agent dès que Meta ne rend pas de bloc `handoff` : rien en base, l'état reste celui de Meta.
    lireMessagePassage: async () => null,
    poserMessagePassage: neDevraitPasEtreAppelee('reglages.poserMessagePassage'),
  },
  stats: { messagesEcritsParMba: async () => 0 },
  // L'historique des essais : rien d'écrit, rien à relire.
  essais: { ecrire: async () => {}, lister: async () => [] },
  // Sans attente : la seconde relecture de l'audience à l'allumage part tout de suite.
  attendre: async () => {},
};

export const opsInerte: Pick<OpsRouteDeps,
  'deposerJetonPub' | 'lireGrillePrix' | 'reglages' | 'verrouillerEspace' | 'observerTenant'
  | 'file' | 'heartbeat' | 'soldeAgent' | 'rechargerAgent' | 'etatPoolInstantane' | 'attentesPool' | 'latencesHttp'
  | 'mesuresTaches' | 'sante' | 'capacite' | 'cockpit' | 'facture' | 'seuils' | 'stockage' | 'vercel' | 'credits'
  | 'balayerRisque' | 'reinitialiserMfa' | 'audit'> = {
  audit: journalMuet,
  deposerJetonPub: neDevraitPasEtreAppelee('deposerJetonPub'),
  lireGrillePrix: neDevraitPasEtreAppelee('lireGrillePrix'),
  reglages: { setGrillePrixGlobale: neDevraitPasEtreAppelee('reglages.setGrillePrixGlobale') },
  verrouillerEspace: neDevraitPasEtreAppelee('verrouillerEspace'),
  observerTenant: async () => null,
  file: { enqueue: neDevraitPasEtreAppelee('file.enqueue') },
  // Absent : `worker: null`.
  heartbeat: { lister: async () => [] },
  soldeAgent: async () => null,
  rechargerAgent: neDevraitPasEtreAppelee('rechargerAgent'),
  // Absente : `poolInstantane: null`. Aucun état ne dit « rien » ; un pool vide est le plus proche.
  etatPoolInstantane: () => ({ process: 'test', total: 0, libres: 0, enAttente: 0, max: 0, maxMsDepuisDemarrage: 0 }),
  attentesPool: { lireDernieresMinutes: async () => [] },
  latencesHttp: { lire: async () => [] },
  mesuresTaches: { lire: async () => [] },
  // Une base sans connexion ni signal de Meta, aucun relevé de mémoire, aucun historique : Santé reste vert, Capacité vide.
  sante: {
    connexionsBase: async () => ({ utilisees: 0, max: 147 }),
    signauxMeta: async () => ({ dernierMessage: null, dernierAccuse: null }),
    memoires: async () => [],
  },
  capacite: { parHeure: async () => [], files: async () => [], memoires: async () => [] },
  // Aucun jeton Cockpit : ses briques et ses courbes sont absentes.
  cockpit: null,
  // Aucune clé de facturation : la carte du coût dit « non configurée ».
  facture: null,
  // Jamais réglés : les seuils de la spec ; aucune alerte envoyée.
  seuils: {
    lire: async () => ({ seuils: SEUILS_DEFAUT, modifieLe: null, modifiePar: null }),
    ecrire: neDevraitPasEtreAppelee('seuils.ecrire'),
    alertesDepuis: async () => [],
  },
  // Une base vide : aucune famille, aucune table.
  stockage: { mesurer: async () => ({ baseOctets: 0, familles: [], tables: [], mesureLe: '1970-01-01T00:00:00.000Z' }) },
  // Aucun jeton de compte Vercel : la carte dit « non configurée ».
  vercel: { lire: async () => null },
  credits: { vue: async () => ({ espaces: [], plafondIaParDefautMicroEur: 100_000_000, plafondsEntreprisesAvecCleMicroEur: 0, plafondsEntreprisesAvecCleDollars: 0 }) },
  balayerRisque: async () => null,
  reinitialiserMfa: async () => null,
};

export const exploitationInerte: Pick<ExploitationOps,
  'getQueueLoadParGroupe' | 'getQueueLatence' | 'listerJobsMorts' | 'oublierJobsMorts'> = {
  // Absentes : l'écran rendait ces listes vides.
  getQueueLoadParGroupe: async () => [],
  getQueueLatence: async () => [],
  listerJobsMorts: async () => [],
  oublierJobsMorts: neDevraitPasEtreAppelee('exploitation.oublierJobsMorts'),
};

export const rappelsRcsInertes: Pick<RcsCallbackRouteDeps['agents'], 'noterRappel'> = {
  // Absente : aucune trace du corps reçu.
  noterRappel: async () => {},
};

export const reglagesInertes: Pick<SettingsRouteDeps, 'rcs' | 'reglerMbaHandoff' | 'listerRequetesConnecteur' | 'agents' | 'audit'> = {
  audit: journalMuet,
  // Absente : `false`, briques éteintes.
  rcs: { hasAgent: async () => false },
  // Absente : rien n'était appliqué chez Meta (`appliqueChezMeta: false`). Un échec produit ce même `false`.
  reglerMbaHandoff: async () => ({ appliqueChezMeta: false }),
  listerRequetesConnecteur: async () => [],
  // Absente : liste vide.
  agents: { listerPourConformite: async () => [] },
};

/** Les écritures de réglages qu'aucun test de ce montage ne devrait atteindre. */
export const reglagesDepInertes: Pick<ReglagesDep,
  'setOptoutRequestId' | 'setMentionIaFrequence' | 'setAgentsPeuventPrendre' | 'setHubspotActif'> = {
  setOptoutRequestId: neDevraitPasEtreAppelee('setOptoutRequestId'),
  setMentionIaFrequence: neDevraitPasEtreAppelee('setMentionIaFrequence'),
  setAgentsPeuventPrendre: neDevraitPasEtreAppelee('setAgentsPeuventPrendre'),
  setHubspotActif: neDevraitPasEtreAppelee('setHubspotActif'),
};

export const statsInertes: Pick<StatsRouteDeps,
  'getErrorContacts' | 'getCoutParCampagne' | 'getCoutParPub' | 'getCoutMessages' | 'getCoutIa' | 'getDetailCoutCampagne'
  | 'getWorkflowNodeCounts' | 'getPerformance' | 'getEquipe' | 'getVentes' | 'getRoiVentes' | 'getJoignabilite'> = {
  getVentes: neDevraitPasEtreAppelee('getVentes'),
  getRoiVentes: neDevraitPasEtreAppelee('getRoiVentes'),
  getJoignabilite: neDevraitPasEtreAppelee('getJoignabilite'),
  getErrorContacts: async () => [],
  getCoutParCampagne: neDevraitPasEtreAppelee('getCoutParCampagne'),
  getCoutParPub: neDevraitPasEtreAppelee('getCoutParPub'),
  getCoutMessages: neDevraitPasEtreAppelee('getCoutMessages'),
  getCoutIa: neDevraitPasEtreAppelee('getCoutIa'),
  getPerformance: neDevraitPasEtreAppelee('getPerformance'),
  getEquipe: neDevraitPasEtreAppelee('getEquipe'),
  getDetailCoutCampagne: async () => null,
  getWorkflowNodeCounts: async () => [],
};

export const analysesInertes: Pick<AnalysesDep, 'getNuageQualitatif' | 'joursAnalyse'> = {
  getNuageQualitatif: neDevraitPasEtreAppelee('getNuageQualitatif'),
  joursAnalyse: async () => [],
};

export const supportInerte: Pick<SupportRouteDeps, 'getUserEmail' | 'prioritaire' | 'nomDeLEspace' | 'etatDeLEspace' | 'historiqueDeConnexion' | 'numeroWhatsApp'> = {
  prioritaire: async () => null,
  // Absente : pas de reply-to.
  getUserEmail: async () => null,
  // « Écrivez-nous » pendant la connexion (lot 4 du tunnel) : un espace sans nom lu, sans état ni étape.
  nomDeLEspace: async () => null,
  etatDeLEspace: async () => 'indisponible',
  historiqueDeConnexion: async () => [],
  numeroWhatsApp: async () => null,
};

export const modelesInertes: Pick<DepsGestionModeles, 'getPublishedFlow' | 'indices' | 'tracking' | 'champsDeclares'> = {
  // Absente : pas de pré-check, donc « publié ».
  getPublishedFlow: async () => true,
  // Aucun champ déclaré : seuls les champs de base (`prenom`, `nom`, `telephone`) passent dans une adresse.
  champsDeclares: async () => [],
  // Absents : propagation désactivée.
  indices: {
    save: async () => {},
    get: async () => [],
    removeByName: async () => {},
    listerParEspace: async () => [],
  },
  /**
   * Absent : le template partait avec les liens SAISIS. Une réservation qui LÈVE produit exactement ce
   * repli (`preparerLiens` l'avale), et une table de destinations vide ne ré-habille rien.
   */
  tracking: {
    allocate: async () => { throw new Error('valeur inerte : traçage des liens éteint'); },
    // Aucun lien en base : rien à remettre en l'état, rien de périmé.
    liens: { getByCode: async () => null, confirm: async () => {}, deconfirmer: async () => {}, listByTemplates: async () => [] },
    lienDe: async (_t: string, code: string) => code,
    destinations: async () => new Map(),
  },
};

/** `listActiveCampaignsForTemplate` absente : pas de garde-fou, donc aucune campagne active. */
export const aucuneCampagneActive = async (): Promise<[]> => [];

/**
 * Le PDF propre à un destinataire de `POST /v1/sends` (plan du 2026-12-18), pour les fixtures qui n'en parlent pas :
 * aucun modèle n'a d'en-tête Document (donc aucun n'est marqué « document par destinataire »), et rien n'est recopié.
 * L'hypothèse est DITE ici plutôt que cachée derrière une dépendance optionnelle.
 */
export const documentsInertes: DepsEnvoiPublic['documents'] = {
  enteteDocument: async () => null,
  recopie: { lireFichier: neDevraitPasEtreAppelee('documents.recopie.lireFichier'), telecharger: neDevraitPasEtreAppelee('documents.recopie.telecharger'), deposer: neDevraitPasEtreAppelee('documents.recopie.deposer') },
  places: { prendre: neDevraitPasEtreAppelee('documents.places.prendre') },
};

export const membresInertes: Pick<UsersRouteDeps, 'audit' | 'createInviteToken' | 'lienInvitation' | 'mfa' | 'consoleDe' | 'signatureDe' | 'placeDuJour' | 'opsEmails'> = {
  audit: journalMuet,
  createInviteToken: neDevraitPasEtreAppelee('createInviteToken'),
  lienInvitation: neDevraitPasEtreAppelee('lienInvitation'),
  mfa: { reinitialiserDansEspace: neDevraitPasEtreAppelee('reinitialiserDansEspace') },
  // Absente : aucun e-mail d'invitation ne partait. Une adresse vide produit le même saut.
  consoleDe: async () => '', signatureDe: async () => null,
  // L'espace n'est celui d'aucune agence : aucune invitation n'est comptée (`tests/invitations.ts`).
  placeDuJour: sansPlafondDuJour,
  // Personne n'est exploitant : la réinitialisation n'est de toute façon pas appelée ici.
  opsEmails: [],
};

export const membresDepInertes: Pick<MembresDep, 'createPending' | 'getById' | 'setName' | 'getTenantName' | 'setTenantName' | 'getSecondFacteurAdmins' | 'setSecondFacteurAdmins' | 'getPasswordHash'> = {
  createPending: neDevraitPasEtreAppelee('createPending'),
  // Absente : ni nom ni adresse d'invitant, phrase générique dans l'e-mail d'invitation.
  getById: async () => null,
  setName: neDevraitPasEtreAppelee('setName'),
  // Absente : phrase générique dans l'e-mail d'invitation.
  getTenantName: async () => null,
  setTenantName: neDevraitPasEtreAppelee('setTenantName'),
  getSecondFacteurAdmins: neDevraitPasEtreAppelee('getSecondFacteurAdmins'),
  setSecondFacteurAdmins: neDevraitPasEtreAppelee('setSecondFacteurAdmins'),
  getPasswordHash: neDevraitPasEtreAppelee('getPasswordHash'),
};

export const scenariosDepInerte: Pick<
  ScenariosDep,
  'publish' | 'ensureTestToken' | 'utilisationsDuScenario' | 'lanceursDuScenario' | 'programmer' | 'publicationProgrammee' | 'annulerProgrammation'
> = {
  // Aucun lanceur : le scénario part ouvert à l'entrée, le comportement d'avant le lot 2 du menu « Scénario ».
  lanceursDuScenario: async () => [],
  publish: async () => null,
  ensureTestToken: async () => null,
  // Absente : rien n'utilise le scénario.
  utilisationsDuScenario: async () => [],
  // Le lot 3 du menu « Scénario » : aucune version programmée. Programmer serait une écriture : elle lève.
  programmer: neDevraitPasEtreAppelee('programmer'),
  publicationProgrammee: async () => null,
  annulerProgrammation: async () => false,
};

/**
 * Les templates écrits depuis un bloc (menu « Scénario », lot 3) : AUCUNE ligne, donc « Publier » publie exactement comme
 * avant le lot, sans lire Meta. Créer serait une écriture chez Meta : sans scénario lisible, elle s'arrête en 404 avant.
 */
export const modelesDeBlocInertes: WorkflowRouteDeps['modelesDeBloc'] = {
  creation: {
    gestion: {
      ...modelesInertes,
      meta: { templateClientForTenant: neDevraitPasEtreAppelee('templateClientForTenant') },
      repo: { getTenantWabaId: async () => null, listActiveCampaignsForTemplate: aucuneCampagneActive },
    },
    scenarios: { getById: async () => null },
    lignes: { inserer: neDevraitPasEtreAppelee('inserer') },
    maintenant: () => new Date(0),
  },
  publication: {
    lignes: { desModeles: async () => [], trancher: async () => null, rehabiliter: async () => null, attentesAnciennes: async () => [] },
    scenarios: {
      lanceursDuScenario: async () => [],
      list: async () => [],
      programmeesDeLEspace: async () => [],
      programmeesAnciennes: async () => [],
      mettreEnLigneLaVersionProgrammee: neDevraitPasEtreAppelee('mettreEnLigneLaVersionProgrammee'),
      annulerProgrammation: async () => false,
    },
    statutModele: async () => null,
    emails: { emettre: neDevraitPasEtreAppelee('emettre') },
    audit: journalMuet,
    lienScenario: (id: string) => `/workflows?open=${id}`,
    menage: { lignes: { desModelesDAutomation: async () => [] }, programmerOubli: neDevraitPasEtreAppelee('menage.programmerOubli') },
  },
};

export const scenariosInertes: Pick<WorkflowRouteDeps, 'audit' | 'declareTags' | 'getDisplayPhoneNumber' | 'modelesDeBloc'> = {
  audit: journalMuet,
  // Absente : aucune déclaration.
  declareTags: async () => {},
  // Absente : aucun numéro, donc lien wa.me sans numéro.
  getDisplayPhoneNumber: async () => null,
  modelesDeBloc: modelesDeBlocInertes,
};

export const mcpInerte: Pick<DepsMcp['inbox'], 'getControlOwner' | 'getAssignee' | 'setAssignee' | 'contactIdsDesConversations'
  | 'cibleDe' | 'groupesPourAffectation' | 'envoyerAuGroupe'> = {
  getControlOwner: async () => 'app_workflow',
  // Une lecture : aucune conversation ne désigne de contact dans ces montages (`tag_contacts`).
  contactIdsDesConversations: async () => [],
  getAssignee: async () => undefined,
  setAssignee: neDevraitPasEtreAppelee('setAssignee'),
  // Les groupes (lot 3) : aucune conversation n'est gardée par un groupe dans ces montages ; confier est une écriture.
  cibleDe: async () => undefined,
  groupesPourAffectation: async () => [],
  envoyerAuGroupe: neDevraitPasEtreAppelee('envoyerAuGroupe'),
};

/**
 * La pose d'étiquettes de `tag_conversation`, pour les montages qui ne posent rien : une ÉCRITURE, donc elle lève. Le
 * cas qui la regarde monte le vrai module (`tests/mcp-serveur.test.ts`).
 */
export const mcpEtiquettesInertes: Pick<DepsMcp, 'etiquettes'> = {
  etiquettes: { poser: neDevraitPasEtreAppelee('etiquettes.poser') },
};

/**
 * La main du fil de `control_conversation`, pour les montages qui n'en parlent pas : deux ÉCRITURES, donc elles lèvent.
 * L'outil a son propre fichier, `tests/mcp-control-conversation.test.ts`.
 */
/** Le journal d'audit du MCP (B0c) : muet, pour les montages qui ne l'observent pas. */
export const mcpJournalMuet: Pick<DepsMcp, 'journal'> = { journal: journalMuet };

/** Ce qui tient encore à un scénario (B10, livraison 7g-6), pour les montages qui n'en parlent pas : rien. */
export const attachesInertes: Pick<PgWorkflowStore, 'attaches'> = {
  attaches: async () => ({ parcoursEnCours: 0, outilsDAgent: [], lienDEssai: false, brouillons: { campagnes: [], publicites: [] } }),
};

/**
 * Les envois au oui (CSM, B8), pour les montages qui n'en parlent pas : toute lecture et toute écriture lèvent. Leurs
 * tests montent leurs propres faux (`tests/mise-en-ligne-envois.test.ts`).
 */
export const envoisAuOuiInertes: DepsEnvoisAuOui = {
  campagnes: {
    repo: {
      etatPourConfirmation: neDevraitPasEtreAppelee('envois.campagnes.etatPourConfirmation'),
      pauseDe: neDevraitPasEtreAppelee('envois.campagnes.pauseDe'),
      // Le renvoi à un destinataire (B10, livraison 5a).
      lireRenvoi: neDevraitPasEtreAppelee('envois.campagnes.lireRenvoi'),
      resetRecipientForRetry: neDevraitPasEtreAppelee('envois.campagnes.resetRecipientForRetry'),
    },
  } as unknown as DepsEnvoisAuOui['campagnes'],
  // Les heures de l'espace, relues au clic d'un brouillon aux heures ouvrées (B10, relecture de la 9b).
  horaires: { horairesEffectifs: neDevraitPasEtreAppelee('envois.horaires.horairesEffectifs') },
  individuels: {
    jugerCible: neDevraitPasEtreAppelee('envois.individuels.jugerCible'),
    envoyer: neDevraitPasEtreAppelee('envois.individuels.envoyer'),
    documents: {
      recopie: { lireFichier: neDevraitPasEtreAppelee('envois.individuels.lireFichier'), telecharger: neDevraitPasEtreAppelee('envois.individuels.telecharger'), deposer: neDevraitPasEtreAppelee('envois.individuels.deposer') },
      places: { prendre: neDevraitPasEtreAppelee('envois.individuels.places') },
    },
    contacts: { getById: neDevraitPasEtreAppelee('envois.individuels.getById'), findByPhone: neDevraitPasEtreAppelee('envois.individuels.findByPhone') },
    scenarios: { lireParApi: neDevraitPasEtreAppelee('envois.individuels.lireParApi') },
  },
  // Le consentement en masse (B10, livraison 7g-4).
  consentement: {
    applyEditsMany: neDevraitPasEtreAppelee('envois.consentement.applyEditsMany'),
    consentementsDesFiches: neDevraitPasEtreAppelee('envois.consentement.consentementsDesFiches'),
  },
  pousseeOptout: { lister: async () => [], actuelle: async () => null, choisir: neDevraitPasEtreAppelee('envois.pousseeOptout.choisir') },
  suppressionAgent: {
    agents: { complet: neDevraitPasEtreAppelee('envois.suppressionAgent.complet'), remove: neDevraitPasEtreAppelee('envois.suppressionAgent.remove') },
    reglages: { get: neDevraitPasEtreAppelee('envois.suppressionAgent.reglages.get') },
  },
  effacementMessages: {
    etatDesMessages: neDevraitPasEtreAppelee('envois.effacementMessages.etatDesMessages'),
    effacerMessages: neDevraitPasEtreAppelee('envois.effacementMessages.effacerMessages'),
  },
  // Les gestes payants de l'offre (B10, livraison 6a).
  offre: {
    vue: neDevraitPasEtreAppelee('envois.offre.vue'),
    optionVivante: neDevraitPasEtreAppelee('envois.offre.optionVivante'),
    paiements: {
      sieges: neDevraitPasEtreAppelee('envois.offre.sieges'),
      packsContacts: neDevraitPasEtreAppelee('envois.offre.packsContacts'),
      resiliation: neDevraitPasEtreAppelee('envois.offre.resiliation'),
      demarrerPro: neDevraitPasEtreAppelee('envois.offre.demarrerPro'),
    },
    places: neDevraitPasEtreAppelee('envois.offre.places'),
    descente: { juger: neDevraitPasEtreAppelee('envois.offre.descente.juger'), programmer: neDevraitPasEtreAppelee('envois.offre.descente.programmer') },
  },
  // Les révocations du compte (B10, livraison 6b).
  revocations: {
    cles: { listByTenant: neDevraitPasEtreAppelee('envois.revocations.listByTenant'), revoke: neDevraitPasEtreAppelee('envois.revocations.revoke') },
    autorisations: { lister: neDevraitPasEtreAppelee('envois.revocations.lister'), revoquer: neDevraitPasEtreAppelee('envois.revocations.revoquer') },
  },
  equipe: {
    users: {
      list: neDevraitPasEtreAppelee('envois.equipe.list'), createPending: neDevraitPasEtreAppelee('envois.equipe.createPending'),
      getById: neDevraitPasEtreAppelee('envois.equipe.getById'), getTenantName: neDevraitPasEtreAppelee('envois.equipe.getTenantName'),
      setRole: neDevraitPasEtreAppelee('envois.equipe.setRole'), setDisabled: neDevraitPasEtreAppelee('envois.equipe.setDisabled'),
      deleteUser: neDevraitPasEtreAppelee('envois.equipe.deleteUser'), roleDInvitation: neDevraitPasEtreAppelee('envois.equipe.roleDInvitation'),
    },
    invitation: {
      createInviteToken: neDevraitPasEtreAppelee('envois.equipe.createInviteToken'), consoleDe: async () => 'https://console.example', signatureDe: async () => null,
      placeDuJour: sansPlafondDuJour,
    },
  },
  numero: {
    delierNumero: neDevraitPasEtreAppelee('envois.numero.delierNumero'), relierNumero: neDevraitPasEtreAppelee('envois.numero.relierNumero'),
    bilanDeconnexion: neDevraitPasEtreAppelee('envois.numero.bilanDeconnexion'), deconnecterNumero: neDevraitPasEtreAppelee('envois.numero.deconnecterNumero'),
    verrous: { prendre: neDevraitPasEtreAppelee('envois.numero.prendre'), relacher: neDevraitPasEtreAppelee('envois.numero.relacher') },
    numeroDeLEspace: neDevraitPasEtreAppelee('envois.numero.numeroDeLEspace'),
  },
  // Les webhooks entrants (B10, livraison 7a).
  webhooks: { depot: webhooksInertes('envois.webhooks'), baseUrl: async () => 'https://api.example' },
  // L'e-mail (B10, livraison 7b).
  email: emailInerteAuOui('envois.email'),
  // Les formulaires WhatsApp (B10, livraison 7c).
  formulaires: formulairesInertes('envois.formulaires'),
  // Les automations (B10, livraison 7d).
  automations: {
    route: automationsInertes('envois.automations'), scenario: async () => null, champs: async () => [],
    antiRebondParDefautS: 3600, plafondParHeure: 200,
    datesDuChamp: async () => [], fuseau: async () => 'Europe/Paris', toleranceMinutes: 60, compterRelances: async () => ({ aVenir: 0, aVenirDues: 0, aussitot: 0, perdues: 0, premiereAVenir: null }),
  },
  // Les scénarios faits dans la console (B10, livraison 7g-6).
  suppressionScenario: { route: editeurScenariosInerte('envois.suppressionScenario'), attaches: attachesInertes },
  // Les bulles (B10, livraison 7e-2).
  widgets: {
    widgets: {
      lister: async () => [], compter: async () => 0, creer: neDevraitPasEtreAppelee('envois.widgets.creer'),
      modifier: neDevraitPasEtreAppelee('envois.widgets.modifier'), supprimer: neDevraitPasEtreAppelee('envois.widgets.supprimer'),
    },
  },
  // Un post de la chaîne (lot 7 du CSM, livraison 7.11) : `tests/mise-en-ligne-chaine.test.ts`.
  chaine: {
    publication: {
      preparer: neDevraitPasEtreAppelee('envois.chaine.preparer'), dejaParu: neDevraitPasEtreAppelee('envois.chaine.dejaParu'),
      publier: neDevraitPasEtreAppelee('envois.chaine.publier'),
    },
    nomDuScenario: neDevraitPasEtreAppelee('envois.chaine.nomDuScenario'),
  },
  // La publication de l'agent de Meta (lot 7 du CSM, livraison 7.5).
  agentMeta: {
    publication: { apercevoir: neDevraitPasEtreAppelee('envois.agentMeta.apercevoir'), publier: neDevraitPasEtreAppelee('envois.agentMeta.publier') },
    outils: neDevraitPasEtreAppelee('envois.agentMeta.outils'),
  },
  connecteurs: {
    sources: {
      lister: neDevraitPasEtreAppelee('envois.connecteurs.lister'), parId: neDevraitPasEtreAppelee('envois.connecteurs.parId'),
      creer: neDevraitPasEtreAppelee('envois.connecteurs.creer'), patch: neDevraitPasEtreAppelee('envois.connecteurs.patch'),
      supprimer: neDevraitPasEtreAppelee('envois.connecteurs.supprimer'),
    },
    consommateurs: neDevraitPasEtreAppelee('envois.connecteurs.consommateurs'),
    requetes: { lister: neDevraitPasEtreAppelee('envois.connecteurs.requetes') },
    appelOptout: neDevraitPasEtreAppelee('envois.connecteurs.appelOptout'),
  },
};

/**
 * Le oui de mise en ligne et les versions (CSM, B2 et B3), pour les montages qui n'en parlent pas : les LECTURES rendent
 * le vide, les ÉCRITURES lèvent. Leurs outils ont leur propre fichier, `tests/mcp-mise-en-ligne.test.ts`.
 */
export const mcpMisesEnLigneInertes: Pick<DepsMcp, 'misesEnLigne'> = {
  misesEnLigne: {
    store: {
      inserer: neDevraitPasEtreAppelee('misesEnLigne.inserer'), lire: async () => null, accepter: neDevraitPasEtreAppelee('misesEnLigne.accepter'),
      reclamer: neDevraitPasEtreAppelee('misesEnLigne.reclamer'), noterResultat: neDevraitPasEtreAppelee('misesEnLigne.noterResultat'),
      prolonger: neDevraitPasEtreAppelee('misesEnLigne.prolonger'),
      terminer: neDevraitPasEtreAppelee('misesEnLigne.terminer'), relacher: neDevraitPasEtreAppelee('misesEnLigne.relacher'),
      remplacerProposees: neDevraitPasEtreAppelee('misesEnLigne.remplacerProposees'),
      trouverProposee: neDevraitPasEtreAppelee('misesEnLigne.trouverProposee'),
      // Une lecture (`get_setup_state`) : un espace inerte n'a aucune page du oui ouverte.
      ouvertes: async () => [],
    },
    scenarios: { getById: async () => null, list: async () => [], publish: neDevraitPasEtreAppelee('misesEnLigne.publish'), programmer: neDevraitPasEtreAppelee('misesEnLigne.programmer') },
    versions: { lire: async () => null, lister: async () => [] },
    publication: modelesDeBlocInertes.publication,
    repondeur: repondeurInerte,
    envois: envoisAuOuiInertes,
    audit: journalMuet,
    tiers: { appel: async () => null, boite: async () => null, modeleEmail: async () => null },
    maintenant: () => 0,
  },
};

export const mcpFilInerte: Pick<DepsMcp, 'fil'> = {
  fil: { reprendreLaMain: neDevraitPasEtreAppelee('fil.reprendreLaMain'), rendreLaMainSousConsentement: neDevraitPasEtreAppelee('fil.rendreLaMainSousConsentement') },
};

/**
 * Les widgets et les scénarios du MCP (lot 5 du widget), pour les montages qui ne parlent pas des widgets : les
 * LECTURES rendent le vide, les ÉCRITURES lèvent. Leurs outils ont leur propre fichier, `tests/mcp-widgets.test.ts`.
 */
export const mcpWidgetsInertes: Pick<DepsMcp, 'widgets' | 'scenarios'> = {
  widgets: {
    gestion: {
      widgets: {
        lister: async () => [],
        compter: async () => 0,
        creer: neDevraitPasEtreAppelee('widgets.creer'),
        modifier: neDevraitPasEtreAppelee('widgets.modifier'),
        supprimer: neDevraitPasEtreAppelee('widgets.supprimer'),
      },
      phrasesDesLiens: async () => [],
      messagesContenantLaPhrase: async () => 0,
      scenarioEtat: async () => 'inconnu',
offres: offresToutOuvert,
    },
    numero: async () => null,
    baseApi: async () => 'https://api.inerte.test',
  },
  scenarios: { listResume: async () => [] },
};

/**
 * L'agent IA et le crédit du MCP (lot 8a), pour les montages qui n'en parlent pas : les LECTURES rendent le vide (aucun
 * agent, solde nul), les ÉCRITURES lèvent. Leurs outils ont leur propre fichier, `tests/mcp-agent.test.ts`.
 */
/**
 * La connexion du numéro du MCP (lot 3c), pour les montages qui n'en parlent pas : la LECTURE de l'état rend un espace
 * sans rien, la signature d'un lien lève. Ses outils ont leur propre fichier, `tests/mcp-numero.test.ts`.
 */
/**
 * Le déroulé d'un contact, les deux journaux d'erreurs et le lien de test (lot 1 du CSM virtuel, B6b) : inertes. Leurs
 * outils ont leurs tests dans `tests/mcp-outils-scenarios.test.ts`, le déroulé en base dans son test d'intégration.
 */
export const mcpDerouleInerte: Pick<DepsMcp, 'deroule' | 'erreurs' | 'liensDeTest' | 'numeroAffiche' | 'attachesDesScenarios'> = {
  deroule: { lire: async () => ({ parcours: [], passages: [] }) },
  erreurs: { lister: async () => [], listerEchecsSysteme: async () => [] },
  liensDeTest: { ensureTestToken: neDevraitPasEtreAppelee('liensDeTest.ensureTestToken') },
  numeroAffiche: async () => null,
  // Ce qui tient encore à un scénario (B10, livraison 7g-6) : rien.
  attachesDesScenarios: attachesInertes,
};

/**
 * Les prérequis d'une mise en service (lot 1 du CSM virtuel, B7) : inertes. Leurs outils ont leurs tests dans
 * `tests/mcp-outils-prerequis.test.ts`.
 */
export const mcpPrerequisInerte: Pick<DepsMcp, 'prerequis'> = {
  prerequis: {
    etatDuCompte: neDevraitPasEtreAppelee('prerequis.etatDuCompte'),
    demanderCode: neDevraitPasEtreAppelee('prerequis.demanderCode'),
    activer: neDevraitPasEtreAppelee('prerequis.activer'),
    support: { ...supportInerte, enabled: false, sendSupport: neDevraitPasEtreAppelee('prerequis.support.sendSupport') },
  },
};

/** L'attente d'un message (`wait_for_messages`), qui ne lit rien et rend tout de suite : un montage qui l'essaie branche la vraie. */
export const mcpAttenteInerte: Pick<DepsMcp, 'attente'> = {
  attente: { attendre: async () => ({ messages: [], cursor: '', more: false, suite: '' }) },
};

export const mcpNumeroInerte: Pick<DepsMcp, 'numero' | 'demarrage'> = {
  // La checklist « Bien démarrer » (B10, livraison 7g-1), que get_setup_state lit à côté du numéro : rien n'y est fait.
  demarrage: { etat: async () => ({ numero: false, outil: false, scenarioOuCampagne: false, agent: false, bulle: false }) },
  numero: {
    connexion: {
      demarrer: neDevraitPasEtreAppelee('numero.connexion.demarrer'),
      suivre: neDevraitPasEtreAppelee('numero.connexion.suivre'),
    },
    etat: async () => ({ fourni: null, code: null, connecte: null, abonnement: null, inclusDansLePro: false }),
    ouvrirPortail: neDevraitPasEtreAppelee('numero.ouvrirPortail'),
    // Lot 4 : aucun abonnement, donc aucun rappel dans les réponses d'outil.
    abonnement: async () => null,
    ouvrirAbonnement: neDevraitPasEtreAppelee('numero.ouvrirAbonnement'),
    // Lot 6, B2b : aucun Pro, donc aucune suite à rappeler ; rendre le numéro n'est pas le sujet de ces montages.
    suiteDuPro: async () => null,
    rendreLeNumero: neDevraitPasEtreAppelee('numero.rendreLeNumero'),
  },
};

/**
 * L'offre du MCP (lot 6), pour les montages qui n'en parlent pas : un espace Entreprise, sans limite. Le paiement du Pro
 * et la création d'une clé (spec offres v2) ne doivent pas y être appelés : leurs outils ont leur fichier,
 * `tests/mcp-offre.test.ts`.
 */
export const mcpOffreInerte: Pick<DepsMcp, 'offre' | 'offres' | 'cles' | 'compte'> = {
  // Le compte (B10, livraison 6b) : toute lecture et toute écriture lèvent.
  compte: {
    cles: { listByTenant: neDevraitPasEtreAppelee('compte.cles.listByTenant') },
    autorisations: { lister: neDevraitPasEtreAppelee('compte.autorisations.lister') },
    emails: {
      identiteDuCompte: neDevraitPasEtreAppelee('compte.emails.identiteDuCompte'), preferences: neDevraitPasEtreAppelee('compte.emails.preferences'),
      poserLangue: neDevraitPasEtreAppelee('compte.emails.poserLangue'), desinscrire: neDevraitPasEtreAppelee('compte.emails.desinscrire'),
      reabonner: neDevraitPasEtreAppelee('compte.emails.reabonner'),
    },
    espace: {
      users: { getTenantName: neDevraitPasEtreAppelee('compte.espace.getTenantName'), setTenantName: neDevraitPasEtreAppelee('compte.espace.setTenantName') },
      audit: neDevraitPasEtreAppelee('compte.espace.audit'),
    },
    equipe: {
      users: {
        setName: neDevraitPasEtreAppelee('compte.equipe.setName'), setRole: neDevraitPasEtreAppelee('compte.equipe.setRole'),
        setDisabled: neDevraitPasEtreAppelee('compte.equipe.setDisabled'), list: neDevraitPasEtreAppelee('compte.equipe.list'),
        getById: neDevraitPasEtreAppelee('compte.equipe.getById'),
      },
      audit: neDevraitPasEtreAppelee('compte.equipe.audit'),
      groupes: groupesMcpInertes,
    },
    numero: { bilanDeconnexion: neDevraitPasEtreAppelee('compte.numero.bilanDeconnexion') },
    // Le journal d'audit (B10, livraison 7f-1) : son outil a son fichier, `tests/mcp-chiffres-console.test.ts`.
    journal: { list: neDevraitPasEtreAppelee('compte.journal.list') },
  },
  cles: {
    cles: { creerSousPlafond: neDevraitPasEtreAppelee('cles.creerSousPlafond') },
    limiteCles: neDevraitPasEtreAppelee('cles.limiteCles'),
    audit: neDevraitPasEtreAppelee('cles.audit'),
  },
  offres: offresToutOuvert,
  offre: {
    vue: async () => ({
      offre: 'entreprise', fonctions: [...FONCTIONS], limites: (({ commissionPct: _marge, ...l }) => l)(DROITS.entreprise.limites),
      usage: { envoisModelesMois: null, contacts: 0, automations: 0, membres: 0, appelsJour: null, appelsMois: null }, contactsToutesOrigines: true, contactsEnTrop: 0,
      grille: grilleDesOffres(), prixSolo: null, prixPro: { moisCentimes: 4900, anCentimes: 49000 }, prixBusiness: { moisCentimes: 34900, siegeMoisCentimes: 1000 },
      suiteDuNumero: null, essai: { jours: 14, possible: false, finLe: null, joursSolo: 7, formule: null, termine: null }, sieges: null, prixSiege: null, packsContacts: null, prixPackContacts: null, abonnement: null,
      upgradeUrl: 'https://console.inerte.test/offre',
      ongletCreditWhatsapp: false,
      agence: null,
      devise: { code: 'eur', figee: false, enVente: ['eur'] },
    }),
    pro: {
      ouvrir: neDevraitPasEtreAppelee('offre.pro.ouvrir'),
      attente: {
        formuleVivante: neDevraitPasEtreAppelee('offre.pro.attente.formuleVivante'), invalider: neDevraitPasEtreAppelee('offre.pro.attente.invalider'),
        attendre: neDevraitPasEtreAppelee('offre.pro.attente.attendre'), maintenant: neDevraitPasEtreAppelee('offre.pro.attente.maintenant'),
      },
    },
    option: { ouvrir: neDevraitPasEtreAppelee('offre.option.ouvrir'), etat: neDevraitPasEtreAppelee('offre.option.etat') },
    // Les factures et le tarif réel (B10, livraison 6a).
    gestion: { factures: neDevraitPasEtreAppelee('offre.gestion.factures'), tarif: neDevraitPasEtreAppelee('offre.gestion.tarif') },
  },
};

/**
 * Le Crédit WhatsApp inerte (plan du Crédit WhatsApp, tâche 11) : aucun numéro sur la ligne, aucun solde, l'achat pas en
 * vente. L'onglet ne s'affiche pas et `get_credit` n'en parle pas.
 */
export const creditWhatsappInerte: DepsMcp['agentIa']['creditWhatsapp'] = {
  // La fenêtre du partenaire (lot E) : fermée.
  fenetrePartenaire: async () => false,
  chezUneAgence: async () => false,
  achat: {
    stripe: null,
    clients: { clientDe: async () => null, retenirClient: async (_t, _l, c) => c },
    payeurAutorise: async () => false,
    achatPermis: async () => 'sans_ligne',
  },
  vue: {
    solde: async () => 0,
    consommationDuMois: async () => 0,
    historique: async () => [],
    serie: async () => [],
    grille: async () => null,
    conditions: async () => ({ openBar: false, commissionPct: 5 }),
    lignes: async () => [],
    numeros: async () => [],
  },
  // L'option du Crédit WhatsApp (lot 4a) : pas en vente, aucune option, rien à écrire.
  option: {
    stripe: null,
    clients: { clientDe: async () => null, retenirClient: async (_t, _l, c) => c },
    payeurAutorise: async () => false,
    urlConsole: 'https://console.exemple',
    deviseDe: neDevraitPasEtreAppelee('creditWhatsapp.option.deviseDe'),
    prixOption: '',
    options: { vivante: async () => null, enCours: async () => null, noterPlaces: neDevraitPasEtreAppelee('creditWhatsapp.option.noterPlaces') },
    offre: async () => 'base',
    formuleEtPrise: neDevraitPasEtreAppelee('creditWhatsapp.option.formuleEtPrise'),
    optionPrenable: neDevraitPasEtreAppelee('creditWhatsapp.option.optionPrenable'),
    formuleEnRetard: neDevraitPasEtreAppelee('creditWhatsapp.option.formuleEnRetard'),
    numeroAvecCarte: neDevraitPasEtreAppelee('creditWhatsapp.option.numeroAvecCarte'),
    numerosCouverts: async () => 0,
    reprendreCampagnes: neDevraitPasEtreAppelee('creditWhatsapp.option.reprendreCampagnes'),
    alerter: async () => {},
    verrous: { prendre: neDevraitPasEtreAppelee('creditWhatsapp.option.verrous.prendre'), relacher: neDevraitPasEtreAppelee('creditWhatsapp.option.verrous.relacher') },
  },
  surLaLigne: async () => false,
};

export const mcpAgentInerte: Pick<DepsMcp, 'agentIa'> = {
  agentIa: {
    gestion: {
      audit: journalMuet,
      agents: {
        listToutes: async () => [],
        complet: async () => null,
        create: neDevraitPasEtreAppelee('agents.create'),
        patch: neDevraitPasEtreAppelee('agents.patch'),
      },
      modeleParDefaut: 'modele-inerte',
      etatPourLint: async () => null,
      historique: { ecrire: neDevraitPasEtreAppelee('historique.ecrire') },
      oublierRepondeur: neDevraitPasEtreAppelee('oublierRepondeur'),
      langueDeLaPersonne: neDevraitPasEtreAppelee('langueDeLaPersonne'),
      credits: { historique: async () => [] },
      creditIa: creditIaPrepaye(0),
      modelesProposes: async () => [],
    },
    connaissance: {
      connaissance: {
        lister: async () => [],
        creer: neDevraitPasEtreAppelee('connaissance.creer'),
        modifier: neDevraitPasEtreAppelee('connaissance.modifier'),
        supprimer: neDevraitPasEtreAppelee('connaissance.supprimer'),
        remplacerSource: neDevraitPasEtreAppelee('connaissance.remplacerSource'),
      },
      journaliserSuppression: neDevraitPasEtreAppelee('journaliserSuppression'),
    },
    essai: {
      essais: { lister: async () => [], ecrire: neDevraitPasEtreAppelee('essais.ecrire'), purger: async () => 0 },
      disponible: false,
      acces: { acces: async () => 'epuise' as const },
      debiter: neDevraitPasEtreAppelee('debiter'),
    },
    paiement: {
      stripe: null,
      clients: { clientDe: neDevraitPasEtreAppelee('clientDe'), retenirClient: neDevraitPasEtreAppelee('retenirClient') },
      payeurAutorise: async () => false,
      creditIllimite: async () => false, estAgence: async () => false,
    },
    outils: {
      listToutes: async () => [],
      ajouter: neDevraitPasEtreAppelee('outils.ajouter'),
      activer: neDevraitPasEtreAppelee('outils.activer'),
      patch: neDevraitPasEtreAppelee('outils.patch'),
      detacher: neDevraitPasEtreAppelee('outils.detacher'),
    },
    actions: { listerDeLaConversation: async () => [] },
    reglages: {
      get: async () => ({ agentTransfertMode: null, businessHours: DEFAULT_BUSINESS_HOURS, timezone: DEFAULT_TIMEZONE }),
      setAgentTransfertMode: neDevraitPasEtreAppelee('setAgentTransfertMode'),
      setBusinessHours: neDevraitPasEtreAppelee('setBusinessHours'),
      setTimezone: neDevraitPasEtreAppelee('setTimezone'),
    },
    repondeur: repondeurInerte,
    // Aucun numéro sur la ligne : `get_credit` n'en parle pas, l'achat WhatsApp n'est pas en vente.
    creditWhatsapp: creditWhatsappInerte,
  },
};

/**
 * L'abonnement du numéro pour un webhook Stripe qui n'en reçoit pas (lot 6, B1) : un événement d'un autre produit qui y
 * tomberait le trouve inconnu (`null`), jamais enregistré ni réabonné.
 */
export const stripeNumeroInerte: StripeWebhookRouteDeps['numero'] = {
  enregistrer: neDevraitPasEtreAppelee('stripe.numero.enregistrer'),
  majStatut: async () => null,
  noterFinPrevue: async () => false,
  alerter: async () => {},
  reprendreCampagnes: neDevraitPasEtreAppelee('stripe.numero.reprendreCampagnes'),
  inclusDansLOffre: neDevraitPasEtreAppelee('stripe.numero.inclusDansLOffre'),
  deduireDeLEssai: neDevraitPasEtreAppelee('stripe.numero.deduireDeLEssai'),
};

/** Le Pro pour un webhook Stripe qui ne vend que le numéro et la recharge (lot 6, B1) : un événement du Pro y lèverait. */
export const stripeProInerte: StripeWebhookRouteDeps['pro'] = {
  enregistrer: neDevraitPasEtreAppelee('stripe.pro.enregistrer'),
  majStatut: neDevraitPasEtreAppelee('stripe.pro.majStatut'),
  modifier: neDevraitPasEtreAppelee('stripe.pro.modifier'),
  finir: neDevraitPasEtreAppelee('stripe.pro.finir'),
  invalider: neDevraitPasEtreAppelee('stripe.pro.invalider'),
  alerter: async () => {},
  // Une lecture : la fin d'un numéro seul demande si un Pro le couvre (B2b). Aucun Pro ici.
  vivant: async () => false,
  surPassageEnPro: neDevraitPasEtreAppelee('stripe.pro.surPassageEnPro'),
  terminerEssaiSansCarte: neDevraitPasEtreAppelee('stripe.pro.terminerEssaiSansCarte'),
  surFinDuPro: neDevraitPasEtreAppelee('stripe.pro.surFinDuPro'),
  siegesChezStripe: neDevraitPasEtreAppelee('stripe.pro.siegesChezStripe'),
  packsContactsChezStripe: neDevraitPasEtreAppelee('stripe.pro.packsContactsChezStripe'),
  abonnementChezStripe: neDevraitPasEtreAppelee('stripe.pro.abonnementChezStripe'),
  formuleDuPrix: neDevraitPasEtreAppelee('stripe.pro.formuleDuPrix'),
  formuleDe: neDevraitPasEtreAppelee('stripe.pro.formuleDe'),
  creerSoloApresDescente: neDevraitPasEtreAppelee('stripe.pro.creerSoloApresDescente'),
};

/**
 * L'option du Crédit WhatsApp (lot 4a), pour les montages qui n'en parlent pas : aucune option vivante, et chaque écriture
 * LÈVE. Sa fin de droit, jouée après CHAQUE fin de Pro, n'a rien à résilier (`sans_option`).
 */
export const stripeOptionInerte: StripeWebhookRouteDeps['option'] = {
  enregistrer: neDevraitPasEtreAppelee('stripe.option.enregistrer'),
  majStatut: neDevraitPasEtreAppelee('stripe.option.majStatut'),
  noterPlaces: neDevraitPasEtreAppelee('stripe.option.noterPlaces'),
  finir: neDevraitPasEtreAppelee('stripe.option.finir'),
  vivante: async () => null,
  finieLe: neDevraitPasEtreAppelee('stripe.option.finieLe'),
  chezStripe: neDevraitPasEtreAppelee('stripe.option.chezStripe'),
  arreterLesLignes: neDevraitPasEtreAppelee('stripe.option.arreterLesLignes'),
  illimite: neDevraitPasEtreAppelee('stripe.option.illimite'),
  relancerLesLignes: neDevraitPasEtreAppelee('stripe.option.relancerLesLignes'),
  reprendreCampagnes: neDevraitPasEtreAppelee('stripe.option.reprendreCampagnes'),
  resilier: neDevraitPasEtreAppelee('stripe.option.resilier'),
  finDeDroit: async () => 'sans_option',
  alerter: async () => {},
  lignes: neDevraitPasEtreAppelee('stripe.option.lignes'),
  repriseOuverte: neDevraitPasEtreAppelee('stripe.option.repriseOuverte'),
  enVente: neDevraitPasEtreAppelee('stripe.option.enVente'),
  prevenirArret: neDevraitPasEtreAppelee('stripe.option.prevenirArret'),
};

/** Les packs de contacts du Business (2026-11-26), pour les montages qui n'en parlent pas : chaque geste LÈVE. */
export const stripePacksBusinessInerte: StripeWebhookRouteDeps['packsBusiness'] = {
  enregistrer: neDevraitPasEtreAppelee('stripe.packsBusiness.enregistrer'),
  majStatut: neDevraitPasEtreAppelee('stripe.packsBusiness.majStatut'),
  noterPacks: neDevraitPasEtreAppelee('stripe.packsBusiness.noterPacks'),
  finir: neDevraitPasEtreAppelee('stripe.packsBusiness.finir'),
  chezStripe: neDevraitPasEtreAppelee('stripe.packsBusiness.chezStripe'),
  resilier: neDevraitPasEtreAppelee('stripe.packsBusiness.resilier'),
  finDeDroit: async () => 'sans_packs',
  invalider: () => {},
  alerter: async () => {},
};

/**
 * Le statut d'un message, l'envoi au format de Meta et les modèles (lot 13), pour les montages qui n'en parlent pas :
 * aucun message connu, aucun modèle, un espace sans compte WhatsApp, et chaque geste qui écrit LÈVE (un test qui envoie
 * ou crée le dit en passant les siens).
 */
export const mcpMessagesInertes: Pick<DepsMcp, 'messagesApi' | 'envoyerMessage' | 'modeles'> = {
  messagesApi: { message: async () => null },
  envoyerMessage: neDevraitPasEtreAppelee('envoyerMessage'),
  modeles: {
    lister: async () => [],
    oublier: async () => {},
    // Aucune grille de Meta chargée : les outils de modèles rendent `prix_meta: null` (plan 2026-11-06).
    grilleMeta: async () => null,
    modeles: {
      ...modelesInertes,
      meta: { templateClientForTenant: neDevraitPasEtreAppelee('templateClientForTenant') },
      repo: { getTenantWabaId: async () => null, listActiveCampaignsForTemplate: aucuneCampagneActive },
    },
    telechargerEntete: neDevraitPasEtreAppelee('telechargerEntete'),
    deposerEntete: neDevraitPasEtreAppelee('deposerEntete'),
    placesEntete: { prendre: neDevraitPasEtreAppelee('placesEntete.prendre') },
  },
};

/** Les chiffres de l'espace, pour les montages qui n'en parlent pas : des séries vides. */
export const mcpChiffresInertes: Pick<DepsMcp, 'chiffres'> = {
  chiffres: {
    stats: {
      getDashboard: async () => ({
        contacts: [], contactsActifs: [], templates: { utility: [], marketing: [] }, exchanged: [], service: [],
        serviceParOrigine: { ia: 0, scenario: 0, humain: 0, indeterminee: 0 }, serviceIaDetail: { agent: 0, mba: 0, mcp: 0 },
      }),
      statutsDesModelesParJour: async () => [],
      getCampaignFunnel: neDevraitPasEtreAppelee('chiffres.getCampaignFunnel'),
      getErrorBreakdown: async () => [],
      ficheCampagne: async () => null,
      demandesEquipeParJour: async () => [],
      actionsAgentParJour: async () => [],
    },
    conversationStats: {
      getSummary: neDevraitPasEtreAppelee('chiffres.getSummary'),
      joursAnalyse: async () => [],
      getNuageQualitatif: neDevraitPasEtreAppelee('chiffres.getNuageQualitatif'),
      listAnalyzed: neDevraitPasEtreAppelee('chiffres.listAnalyzed'),
    },
    getCoutParCampagne: async () => ({ lignes: [], tronque: false, currency: null, hasRates: false }),
    getCoutIa: async () => ({ coutMicroEur: 0, parNature: ventilationVide(), mba: null, tokensEntree: 0, tokensSortie: 0, sessions: 0, tours: [], tronque: false }),
    getCostSeries: async () => ({
      marketing: [], utility: [], total: 0, hasRates: false, currency: null, nonChiffrables: 0, sansCategorie: 0, sansTarif: 0,
    }),
    getCoutMessages: async () => ({
      templates: { marketing: 0, utility: 0 }, service: { envoyes: 0, factures: 0, cout: 0, parMois: [] },
      rcs: { simple: 0, conversationnel: 0, cout: 0 }, total: 0, currency: null, nonChiffrables: 0, sansCategorie: 0, sansTarif: 0,
    }),
    chiffreVentes: neDevraitPasEtreAppelee('chiffres.chiffreVentes'),
    // Le câblage de la route des statistiques (B10, livraison 7f-1) : ses outils ont leur fichier, `tests/mcp-chiffres-console.test.ts`.
    route: {
      stats: {
        getDashboard: neDevraitPasEtreAppelee('chiffres.route.getDashboard'),
        getTemplateBreakdown: neDevraitPasEtreAppelee('chiffres.route.getTemplateBreakdown'),
        getCampaignFunnel: neDevraitPasEtreAppelee('chiffres.route.getCampaignFunnel'),
        getErrorBreakdown: neDevraitPasEtreAppelee('chiffres.route.getErrorBreakdown'),
        volumesParCanal: neDevraitPasEtreAppelee('chiffres.route.volumesParCanal'),
      },
      conversationStats: {
        getSummary: neDevraitPasEtreAppelee('chiffres.route.getSummary'),
        listAnalyzed: neDevraitPasEtreAppelee('chiffres.route.listAnalyzed'),
        getNuageQualitatif: neDevraitPasEtreAppelee('chiffres.route.getNuageQualitatif'),
        joursAnalyse: neDevraitPasEtreAppelee('chiffres.route.joursAnalyse'),
      },
      getPricing: neDevraitPasEtreAppelee('chiffres.route.getPricing'),
      margeTemplate: neDevraitPasEtreAppelee('chiffres.route.margeTemplate'),
      getErrorContacts: neDevraitPasEtreAppelee('chiffres.route.getErrorContacts'),
      getCostSeries: neDevraitPasEtreAppelee('chiffres.route.getCostSeries'),
      getCoutParCampagne: neDevraitPasEtreAppelee('chiffres.route.getCoutParCampagne'),
      getCoutParPub: neDevraitPasEtreAppelee('chiffres.route.getCoutParPub'),
      getCoutMessages: neDevraitPasEtreAppelee('chiffres.route.getCoutMessages'),
      getCoutIa: neDevraitPasEtreAppelee('chiffres.route.getCoutIa'),
      getDetailCoutCampagne: neDevraitPasEtreAppelee('chiffres.route.getDetailCoutCampagne'),
      getWorkflowNodeCounts: neDevraitPasEtreAppelee('chiffres.route.getWorkflowNodeCounts'),
      getPerformance: neDevraitPasEtreAppelee('chiffres.route.getPerformance'),
      getEquipe: neDevraitPasEtreAppelee('chiffres.route.getEquipe'),
      getVentes: neDevraitPasEtreAppelee('chiffres.route.getVentes'),
      getRoiVentes: neDevraitPasEtreAppelee('chiffres.route.getRoiVentes'),
      getJoignabilite: neDevraitPasEtreAppelee('chiffres.route.getJoignabilite'),
    },
  },
};

/**
 * Les webhooks sortants du MCP (lot 12), pour les montages qui n'en parlent pas : toute ÉCRITURE lève, et les lectures
 * rendent un espace sans adresse.
 */
/** Le dépôt des webhooks entrants (B10, livraison 7a) : les LECTURES rendent le vide, les ÉCRITURES lèvent. */
function webhooksInertes(nom: string): DepsEnvoisAuOui['webhooks']['depot'] {
  return {
    list: async () => [], get: async () => null, campagneRattachee: async () => null, scenarioBranchable: async () => null,
    create: neDevraitPasEtreAppelee(`${nom}.create`), update: neDevraitPasEtreAppelee(`${nom}.update`), remove: neDevraitPasEtreAppelee(`${nom}.remove`),
    rotateSecret: neDevraitPasEtreAppelee(`${nom}.rotateSecret`), clearSecret: neDevraitPasEtreAppelee(`${nom}.clearSecret`),
    forgetPayload: neDevraitPasEtreAppelee(`${nom}.forgetPayload`),
  };
}

/** L'e-mail (B10, livraison 7b) : les LECTURES rendent le vide, les ÉCRITURES lèvent. */
/** L'e-mail du oui : les dépôts inertes, plus la lecture d'une boîte et la révocation Gmail, jamais appelées. */
function emailInerteAuOui(nom: string): DepsEnvoisAuOui['email'] {
  const e = emailInerte(nom);
  return {
    ...e,
    comptes: { ...e.comptes, getDecrypted: neDevraitPasEtreAppelee(`${nom}.comptes.getDecrypted`) },
    revocationGmail: { revoquer: neDevraitPasEtreAppelee(`${nom}.revocationGmail.revoquer`), usages: neDevraitPasEtreAppelee(`${nom}.revocationGmail.usages`) },
  };
}

function emailInerte(nom: string): DepsMcp['email'] {
  return {
    comptes: {
      list: async () => [], getById: async () => null, scenariosQuiEnvoient: async () => [],
      update: neDevraitPasEtreAppelee(`${nom}.comptes.update`), softDelete: neDevraitPasEtreAppelee(`${nom}.comptes.softDelete`),
      markVerified: neDevraitPasEtreAppelee(`${nom}.comptes.markVerified`), langueDe: neDevraitPasEtreAppelee(`${nom}.comptes.langueDe`),
    },
    modeles: {
      list: async () => [], getById: async () => null, scenariosQuiEnvoient: async () => [],
      create: neDevraitPasEtreAppelee(`${nom}.modeles.create`), update: neDevraitPasEtreAppelee(`${nom}.modeles.update`),
      softDelete: neDevraitPasEtreAppelee(`${nom}.modeles.softDelete`),
    },
    resolver: { prepareSend: neDevraitPasEtreAppelee(`${nom}.prepareSend`), invalidate: () => {} },
    reponses: { pretes: false, comprises: async () => false },
    audit: async () => {},
  };
}

/** Les formulaires WhatsApp (B10, livraison 7c) : les LECTURES rendent le vide, les ÉCRITURES et Meta lèvent. */
function formulairesInertes(nom: string): DepsMcp['formulaires'] {
  return {
    meta: { flowClientForTenant: neDevraitPasEtreAppelee(`${nom}.meta`) },
    repo: { getTenantWabaId: async () => null },
    flows: {
      list: async () => [], getById: async () => null, belongsTo: async () => false, scenariosQuiEnvoient: async () => [],
      markPublished: neDevraitPasEtreAppelee(`${nom}.flows.markPublished`), remove: neDevraitPasEtreAppelee(`${nom}.flows.remove`),
      alignFromMeta: neDevraitPasEtreAppelee(`${nom}.flows.alignFromMeta`),
      poserMetaId: neDevraitPasEtreAppelee(`${nom}.flows.poserMetaId`),
    },
    persistance: { create: neDevraitPasEtreAppelee(`${nom}.persistance.create`), update: neDevraitPasEtreAppelee(`${nom}.persistance.update`) },
    champs: { list: async () => [] },
    insertExternalFlow: neDevraitPasEtreAppelee(`${nom}.insertExternalFlow`),
    messagesInteractifsDuFormulaire: async () => [],
  };
}

/** Les automations (B10, livraison 7d) : les LECTURES rendent le vide, les ÉCRITURES lèvent. */
function automationsInertes(nom: string): AutomationRouteDeps {
  return {
    automations: {
      list: async () => [], getById: async () => null,
      create: neDevraitPasEtreAppelee(`${nom}.create`), update: neDevraitPasEtreAppelee(`${nom}.update`), remove: neDevraitPasEtreAppelee(`${nom}.remove`),
    },
    actionsDeLEspace: async () => [], champsDeLEspace: async () => [], scenarioDuRayon: async () => false,
    graphesPublies: async () => new Map(), analyseOuverte: async () => false, calendlyBranche: async () => false,
    blocDInvitation: async () => 'scenario_inconnu',
  };
}

/** L'éditeur de scénario (B10, livraison 7e-1) : les LECTURES rendent le vide, les ÉCRITURES lèvent. */
function editeurScenariosInerte(nom: string): WorkflowRouteDeps {
  return {
    ...scenariosInertes,
    scenarios: {
      list: async () => [], listResume: async () => [], lanceursDuScenario: async () => [], getById: async () => null,
      publicationProgrammee: async () => null, utilisationsDuScenario: async () => [],
      insert: neDevraitPasEtreAppelee(`${nom}.insert`), update: neDevraitPasEtreAppelee(`${nom}.update`),
      publish: neDevraitPasEtreAppelee(`${nom}.publish`), programmer: neDevraitPasEtreAppelee(`${nom}.programmer`),
      annulerProgrammation: neDevraitPasEtreAppelee(`${nom}.annulerProgrammation`), remove: neDevraitPasEtreAppelee(`${nom}.remove`),
      ensureTestToken: neDevraitPasEtreAppelee(`${nom}.ensureTestToken`),
    },
    tenantCode: async () => 'by5p57',
    publicites: { publicitesQuiUtilisent: async () => [] },
  };
}

/** La médiathèque (B10, livraison 7e-2) : les LECTURES rendent le vide, les ÉCRITURES et le téléchargement lèvent. */
function mediasInertes(nom: string): DepsMediasMcp {
  return {
    depot: {
      medias: { getByCode: async () => null },
      lister: async () => ({ fichiers: [], occupation: 0, quota: null }),
      lire: async () => null,
      create: neDevraitPasEtreAppelee(`${nom}.create`),
      supprimer: neDevraitPasEtreAppelee(`${nom}.supprimer`),
    },
    telecharger: neDevraitPasEtreAppelee(`${nom}.telecharger`),
    places: { prendre: () => () => {} },
  };
}

export const mcpEvenementsInertes: Pick<DepsMcp, 'evenements' | 'webhooksEntrants' | 'email' | 'formulaires' | 'automations' | 'editeurScenarios' | 'medias' | 'guide'> = {
  // Le savoir-faire du CSM pour toute IA (`get_playbook`), fermé : le cas de tout espace hors de l'interrupteur.
  guide: { ouvertA: () => false },
  // La médiathèque (B10, livraison 7e-2), étalée avec l'éditeur dans les cinq montages.
  medias: mediasInertes('medias'),
  // L'éditeur de scénario (B10, livraison 7e-1), étalé avec les automations dans les cinq montages.
  editeurScenarios: editeurScenariosInerte('editeurScenarios'),
  // Les automations (B10, livraison 7d), étalées avec les formulaires dans les cinq montages.
  automations: automationsInertes('automations'),
  // Les formulaires WhatsApp (B10, livraison 7c), étalés avec l'e-mail dans les cinq montages.
  formulaires: formulairesInertes('formulaires'),
  // L'e-mail (B10, livraison 7b), étalé avec les webhooks dans les cinq montages.
  email: emailInerte('email'),
  // Les webhooks entrants (B10, livraison 7a), étalés avec les sortants dans les cinq montages.
  webhooksEntrants: { depot: webhooksInertes('webhooksEntrants'), baseUrl: async () => 'https://api.example', audit: async () => {} },
  evenements: {
    gestion: {
      adresses: {
        lister: async () => [], lire: async () => null, existe: async () => false, compterActives: async () => 0,
        creer: neDevraitPasEtreAppelee('evenements.creer'), modifier: neDevraitPasEtreAppelee('evenements.modifier'),
        tourner: neDevraitPasEtreAppelee('evenements.tourner'), supprimer: neDevraitPasEtreAppelee('evenements.supprimer'),
        pourEnvoi: async () => null,
      },
      envois: {
        noterEssai: neDevraitPasEtreAppelee('evenements.noterEssai'), journal: async () => [],
        rejouer: async () => null, rejouerEchecs: async () => [],
      },
      limiteAdresses: async () => null,
      typesDuSoloOuverts: async () => true,
      chiffrementPret: true,
      chiffrer: neDevraitPasEtreAppelee('evenements.chiffrer'),
      dechiffrer: neDevraitPasEtreAppelee('evenements.dechiffrer'),
      verifierAdresse: async () => ({ ok: true }),
      appeler: neDevraitPasEtreAppelee('evenements.appeler'),
      enfiler: neDevraitPasEtreAppelee('evenements.enfiler'),
      invaliderCache: () => {},
    },
    audit: async () => {},
    // Les événements MCP, fermés : `/mcp` se comporte comme avant eux.
    abonnementsIa: {
      ouvertA: () => false,
      abonnements: {
        lire: neDevraitPasEtreAppelee('abonnementsIa.lire'), compter: neDevraitPasEtreAppelee('abonnementsIa.compter'),
        poser: neDevraitPasEtreAppelee('abonnementsIa.poser'), retirer: neDevraitPasEtreAppelee('abonnementsIa.retirer'),
      },
      chiffrementPret: true, chiffrer: neDevraitPasEtreAppelee('abonnementsIa.chiffrer'), dechiffrer: neDevraitPasEtreAppelee('abonnementsIa.dechiffrer'),
      appeler: neDevraitPasEtreAppelee('abonnementsIa.appeler'), invaliderCache: neDevraitPasEtreAppelee('abonnementsIa.invaliderCache'),
    },
  },
};

/**
 * Les campagnes depuis l'assistant (2026-10-20), pour les montages qui n'en parlent pas : les ÉCRITURES lèvent, les
 * lectures disent « rien ». Leurs outils ont leurs fichiers, `tests/mcp-prepare-campaign.test.ts` et ses voisins.
 */
export const mcpCampagnesInertes: Pick<DepsMcp, 'campagnes'> = {
  campagnes: {
    route: {
      ...campagnesInertes,
      getWorkflowGraph: async () => null,
      queue: { enqueue: neDevraitPasEtreAppelee('campagnes.queue.enqueue') },
      repo: {
        phoneNumberBelongsToTenant: async () => false,
        campaignBelongsTo: async () => false,
        scheduleCampaign: neDevraitPasEtreAppelee('campagnes.scheduleCampaign'),
        resumeCampaign: neDevraitPasEtreAppelee('campagnes.resumeCampaign'),
        pauseCampaign: neDevraitPasEtreAppelee('campagnes.pauseCampaign'),
        getRunSizing: async () => null,
        listContactsForBuild: async () => [],
        listContactsForBuildByIds: async () => [],
        createWithRecipients: neDevraitPasEtreAppelee('campagnes.createWithRecipients'),
        deleteDraftCampaign: neDevraitPasEtreAppelee('campagnes.deleteDraftCampaign'),
        cancelSchedule: neDevraitPasEtreAppelee('campagnes.cancelSchedule'),
        // La gestion des campagnes (B10, livraison 5a).
        listCampaignSummaries: async () => [],
        getCampaignDetail: async () => null,
        // Les échecs page par page (lot « parité du lot 1 », point 2) : une campagne inconnue.
        listFailedRecipients: async () => null,
        stopWebhookCampaign: neDevraitPasEtreAppelee('campagnes.stopWebhookCampaign'),
        archiveCampaign: neDevraitPasEtreAppelee('campagnes.archiveCampaign'),
        unarchiveCampaign: neDevraitPasEtreAppelee('campagnes.unarchiveCampaign'),
        etatPourConfirmation: async () => null,
        pauseDe: async () => null,
        apercuDestinataires: async () => [],
        desabonnesParmiLesDestinataires: async () => 0,
        listPhoneNumbers: async () => [],
      },
    },
    modeles: {
      lireModele: async () => ({ statut: 'absent' }),
      repo: { getTenantPhoneNumberId: async () => null, phoneNumberBelongsToTenant: async () => false },
    },
    confirmations: {
      poser: neDevraitPasEtreAppelee('campagnes.confirmations.poser'),
      existe: async () => false,
    },
  },
};

/** Le rattrapage des commandes Shopify (segments Shopify enrichis, lot 5) : aucune boutique, aucune reprise, rien ne se lance. */
export const repriseInerte: DepsReprise = {
  reprises: {
    lancer: neDevraitPasEtreAppelee('shopify.reprise.lancer'), prendre: neDevraitPasEtreAppelee('shopify.reprise.prendre'),
    avancer: neDevraitPasEtreAppelee('shopify.reprise.avancer'), relacher: neDevraitPasEtreAppelee('shopify.reprise.relacher'),
    finir: neDevraitPasEtreAppelee('shopify.reprise.finir'), annuler: neDevraitPasEtreAppelee('shopify.reprise.annuler'),
    lire: async () => null, derniere: async () => null,
  },
  boutique: async () => null,
  jeton: neDevraitPasEtreAppelee('shopify.reprise.jeton'),
  droits: neDevraitPasEtreAppelee('shopify.reprise.droits'),
  attestation: neDevraitPasEtreAppelee('shopify.reprise.attestation'),
  lirePage: neDevraitPasEtreAppelee('shopify.reprise.lirePage'),
  commandesConnues: neDevraitPasEtreAppelee('shopify.reprise.commandesConnues'),
  fichesParNumeros: neDevraitPasEtreAppelee('shopify.reprise.fichesParNumeros'),
  numerosEnRefus: neDevraitPasEtreAppelee('shopify.reprise.numerosEnRefus'),
  effacements: neDevraitPasEtreAppelee('shopify.reprise.effacements'),
  commandesSansWhatsapp: neDevraitPasEtreAppelee('shopify.reprise.commandesSansWhatsapp'),
  places: neDevraitPasEtreAppelee('shopify.reprise.places'),
  offre: neDevraitPasEtreAppelee('shopify.reprise.offre'),
  purgesAvantTrace: neDevraitPasEtreAppelee('shopify.reprise.purgesAvantTrace'),
  ecrirePage: neDevraitPasEtreAppelee('shopify.reprise.ecrirePage'),
  enfiler: neDevraitPasEtreAppelee('shopify.reprise.enfiler'),
};

/**
 * La lecture des collections (segments Shopify enrichis, lot 6a) : aucune boutique, aucune collection, aucune lecture ; rien
 * ne s'enfile ni ne s'écrit.
 */
export const collectionsInertes: DepsCollections = {
  magasin: {
    synchroniser: neDevraitPasEtreAppelee('shopify.collections.synchroniser'),
    reserver: neDevraitPasEtreAppelee('shopify.collections.reserver'),
    liberer: neDevraitPasEtreAppelee('shopify.collections.liberer'),
    ecrire: neDevraitPasEtreAppelee('shopify.collections.ecrire'),
    resteALire: async () => false,
    aLire: async () => false,
    demander: neDevraitPasEtreAppelee('shopify.collections.demander'),
    annulerDemande: neDevraitPasEtreAppelee('shopify.collections.annulerDemande'),
    noterIssue: neDevraitPasEtreAppelee('shopify.collections.noterIssue'),
    etat: async () => null,
    collections: async () => [],
  },
  boutique: async () => null,
  etatBoutique: async () => null,
  jeton: neDevraitPasEtreAppelee('shopify.collections.jeton'),
  droits: neDevraitPasEtreAppelee('shopify.collections.droits'),
  lireLot: neDevraitPasEtreAppelee('shopify.collections.lireLot'),
  enfiler: neDevraitPasEtreAppelee('shopify.collections.enfiler'),
};

/**
 * La synchronisation des étiquettes Shopify (segments Shopify enrichis, lot 6b) : aucune boutique, aucune étiquette, aucune
 * synchronisation ; rien ne s'enfile, ne s'allume ni ne s'écrit.
 */
export const etiquettesInertes: DepsEtiquettes = {
  magasin: {
    etat: async () => null,
    regler: neDevraitPasEtreAppelee('shopify.etiquettes.regler'),
    demander: neDevraitPasEtreAppelee('shopify.etiquettes.demander'),
    annulerDemande: neDevraitPasEtreAppelee('shopify.etiquettes.annulerDemande'),
    dues: async () => [],
    prendre: neDevraitPasEtreAppelee('shopify.etiquettes.prendre'),
    relacher: neDevraitPasEtreAppelee('shopify.etiquettes.relacher'),
    aChercher: neDevraitPasEtreAppelee('shopify.etiquettes.aChercher'),
    ecrireRecherche: neDevraitPasEtreAppelee('shopify.etiquettes.ecrireRecherche'),
    clientsALire: neDevraitPasEtreAppelee('shopify.etiquettes.clientsALire'),
    ecrireClients: neDevraitPasEtreAppelee('shopify.etiquettes.ecrireClients'),
    finir: neDevraitPasEtreAppelee('shopify.etiquettes.finir'),
    etiquettes: async () => [],
    ecrireSegments: neDevraitPasEtreAppelee('shopify.etiquettes.ecrireSegments'),
    suivreSegments: neDevraitPasEtreAppelee('shopify.etiquettes.suivreSegments'),
    prochainSegment: neDevraitPasEtreAppelee('shopify.etiquettes.prochainSegment'),
    noterRequeteSegment: neDevraitPasEtreAppelee('shopify.etiquettes.noterRequeteSegment'),
    ecrirePageSegment: neDevraitPasEtreAppelee('shopify.etiquettes.ecrirePageSegment'),
    segments: async () => [],
  },
  boutique: async () => null,
  etatBoutique: async () => null,
  jeton: neDevraitPasEtreAppelee('shopify.etiquettes.jeton'),
  droits: neDevraitPasEtreAppelee('shopify.etiquettes.droits'),
  lireClients: neDevraitPasEtreAppelee('shopify.etiquettes.lireClients'),
  chercher: neDevraitPasEtreAppelee('shopify.etiquettes.chercher'),
  listerSegments: neDevraitPasEtreAppelee('shopify.etiquettes.listerSegments'),
  abonner: neDevraitPasEtreAppelee('shopify.etiquettes.abonner'),
  lireMembres: neDevraitPasEtreAppelee('shopify.etiquettes.lireMembres'),
  creerRequete: neDevraitPasEtreAppelee('shopify.etiquettes.creerRequete'),
  suivreRequete: neDevraitPasEtreAppelee('shopify.etiquettes.suivreRequete'),
  offre: async () => 'entreprise',
  enfiler: neDevraitPasEtreAppelee('shopify.etiquettes.enfiler'),
};

/**
 * L'intégration Klaviyo (lot B) : rien de branché, aucun segment ; rien ne s'appelle chez Klaviyo, ne s'écrit ni ne
 * s'enfile.
 */
export const klaviyoInerte: DepsSynchroKlaviyo = {
  magasin: {
    etat: async () => null,
    cleChiffree: async () => null,
    brancher: neDevraitPasEtreAppelee('klaviyo.brancher'),
    debrancher: async () => false,
    refuserCle: neDevraitPasEtreAppelee('klaviyo.refuserCle'),
    attester: neDevraitPasEtreAppelee('klaviyo.attester'),
    attestation: async () => null,
    demander: async () => null,
    annulerDemande: neDevraitPasEtreAppelee('klaviyo.annulerDemande'),
    dues: async () => [],
    prendre: async () => null,
    relacher: neDevraitPasEtreAppelee('klaviyo.relacher'),
    finir: neDevraitPasEtreAppelee('klaviyo.finir'),
    ecrireSegments: neDevraitPasEtreAppelee('klaviyo.ecrireSegments'),
    suivre: neDevraitPasEtreAppelee('klaviyo.suivre'),
    prochainSegment: neDevraitPasEtreAppelee('klaviyo.prochainSegment'),
    ecrirePage: neDevraitPasEtreAppelee('klaviyo.ecrirePage'),
    segments: async () => [],
  },
  http: { get: neDevraitPasEtreAppelee('klaviyo.http.get') },
  chiffrer: neDevraitPasEtreAppelee('klaviyo.chiffrer'),
  dechiffrer: neDevraitPasEtreAppelee('klaviyo.dechiffrer'),
  fichesParNumeros: neDevraitPasEtreAppelee('klaviyo.fichesParNumeros'),
  numerosEnRefus: neDevraitPasEtreAppelee('klaviyo.numerosEnRefus'),
  effacements: neDevraitPasEtreAppelee('klaviyo.effacements'),
  purgesAvantTrace: neDevraitPasEtreAppelee('klaviyo.purgesAvantTrace'),
  places: neDevraitPasEtreAppelee('klaviyo.places'),
  enfiler: neDevraitPasEtreAppelee('klaviyo.enfiler'),
};

/** Le connecteur Shopify (2026-10-21) : aucune boutique, et rien ne s'écrit. */
/** L'intégration Klaviyo de l'assistant (lot B2) : rien de branché. */
export const mcpKlaviyoInerte: Pick<DepsMcp, 'klaviyo'> = { klaviyo: klaviyoInerte };
/** Le RCS de l'assistant (lot 7 du CSM, livraison 7.6) : aucun canal, une bibliothèque vide, et rien ne s'écrit. */
/**
 * HubSpot inerte (lot 7 du CSM, livraison 7.8) : sans connecteur, ses outils refusent comme une instance sans HubSpot ; le
 * lien d'installation n'a ni adresse ni secret (refusé), et aucun geste du compte n'est attendu.
 */
/**
 * La chaîne WhatsApp (lot 7 du CSM, livraison 7.11) : aucune connexion, aucun lien, aucun post, et aucun geste attendu.
 * Ses outils ont leurs propres tests (`tests/mcp-chaine.test.ts`).
 */
/**
 * Mes tableaux (lot 7 du CSM, livraison 7.12) : aucun tableau enregistré, et aucune écriture attendue. Ses outils ont leurs
 * propres tests (`tests/mcp-performance-lab.test.ts`).
 */
/**
 * Les publicités (lot 7 du CSM, livraison 7.14) : aucune connexion, aucune pub, aucun brouillon ; les gestes de la
 * connexion lèvent, comme les écritures de `aucunePubDeRoute`. Ses outils ont leurs propres tests
 * (`tests/mcp-publicites.test.ts`).
 */
export const mcpPublicitesInerte: Pick<DepsMcp, 'publicites'> = {
  publicites: {
    ...aucunePubDeRoute,
    audit: journalMuet, configId: '', appId: '', graphVersion: 'v21.0',
    connexions: { lire: async () => null },
    etatCompte: async () => null,
    connecter: neDevraitPasEtreAppelee('publicites.connecter'), actifsAccordes: neDevraitPasEtreAppelee('publicites.actifsAccordes'),
    choisir: neDevraitPasEtreAppelee('publicites.choisir'), deconnecter: neDevraitPasEtreAppelee('publicites.deconnecter'),
  },
};

export const mcpTableauxInerte: Pick<DepsMcp, 'tableaux'> = {
  tableaux: { list: async () => [], save: neDevraitPasEtreAppelee('tableaux.save'), remove: neDevraitPasEtreAppelee('tableaux.remove') },
};

export const mcpChaineInerte: Pick<DepsMcp, 'chaine'> = {
  chaine: {
    connexions: {
      get: async () => null, getSecrets: async () => null, upsert: neDevraitPasEtreAppelee('chaine.connexions.upsert'),
      markVerified: neDevraitPasEtreAppelee('chaine.connexions.markVerified'), supprimer: neDevraitPasEtreAppelee('chaine.connexions.supprimer'),
    },
    client: {
      getOrganisation: neDevraitPasEtreAppelee('chaine.client.getOrganisation'), listChannels: neDevraitPasEtreAppelee('chaine.client.listChannels'),
      getMessages: neDevraitPasEtreAppelee('chaine.client.getMessages'),
    },
    liens: {
      list: async () => [], byId: async () => null, conversationsParLien: async () => ({ parLien: [], partiel: false }),
      allumerAutomation: neDevraitPasEtreAppelee('chaine.liens.allumerAutomation'), eteindreAutomation: neDevraitPasEtreAppelee('chaine.liens.eteindreAutomation'),
    },
    posts: { list: async () => [] },
    publication: {
      creerLien: neDevraitPasEtreAppelee('chaine.publication.creerLien'), preparer: neDevraitPasEtreAppelee('chaine.publication.preparer'),
      dejaParu: neDevraitPasEtreAppelee('chaine.publication.dejaParu'), publier: neDevraitPasEtreAppelee('chaine.publication.publier'),
    },
    getDisplayPhoneNumber: async () => null,
    demanderActivation: neDevraitPasEtreAppelee('chaine.demanderActivation'),
    limiteurActivation: { take: () => true },
  },
};

export const mcpHubspotInerte: Pick<DepsMcp, 'hubspot'> = {
  hubspot: {
    connecteur: null,
    installation: { connectorPublicUrl: '', serviceSecret: '', audit: journalMuet },
    compte: {
      numeros: {
        getPhoneNumber: async () => null,
        saveStatus: neDevraitPasEtreAppelee('hubspot.compte.saveStatus'),
        setHubspotConnected: neDevraitPasEtreAppelee('hubspot.compte.setHubspotConnected'),
        disconnectHubspotTenant: neDevraitPasEtreAppelee('hubspot.compte.disconnectHubspotTenant'),
      },
      enqueueHubspotCatchup: neDevraitPasEtreAppelee('hubspot.compte.enqueueHubspotCatchup'),
      audit: journalMuet,
    },
    // Les automations (livraison 7.9) : aucune ligne, et aucun geste attendu.
    lignes: {
      lignes: {
        lister: async () => [], lire: async () => null, creer: neDevraitPasEtreAppelee('hubspot.lignes.creer'),
        etapeReglee: async () => false, allumer: neDevraitPasEtreAppelee('hubspot.lignes.allumer'),
        supprimer: neDevraitPasEtreAppelee('hubspot.lignes.supprimer'),
      },
      workflows: {
        insert: neDevraitPasEtreAppelee('hubspot.workflows.insert'), publish: neDevraitPasEtreAppelee('hubspot.workflows.publish'),
        getById: async () => null, publicationProgrammee: async () => null, update: neDevraitPasEtreAppelee('hubspot.workflows.update'),
      },
      indices: { get: async () => [] },
      parcours: { arreterParcours: neDevraitPasEtreAppelee('hubspot.parcours.arreterParcours') },
      modeles: async () => [],
      champs: async () => [],
      choix: async () => ({ automations: false, workflows: false }),
      ligneHubspot: async () => 'sans_numero',
      menage: { lignes: { desModelesDAutomation: async () => [] }, programmerOubli: neDevraitPasEtreAppelee('hubspot.menage.programmerOubli') },
    },
    etapes: null,
    // Les champs importés et les listes (livraison 7.10) : sans connecteur, leurs outils refusent avant tout appel.
    champs: null,
    listes: null,
  },
};

export const mcpRcsInerte: Pick<DepsMcp, 'rcs'> = {
  rcs: {
    canal: {
      agents: { etatPour: async () => null, desactiver: neDevraitPasEtreAppelee('rcs.canal.desactiver') },
      verifier: neDevraitPasEtreAppelee('rcs.canal.verifier'),
      activer: neDevraitPasEtreAppelee('rcs.canal.activer'),
      audit: journalMuet,
    },
    messages: {
      list: async () => [],
      create: neDevraitPasEtreAppelee('rcs.messages.create'),
      update: neDevraitPasEtreAppelee('rcs.messages.update'),
      remove: neDevraitPasEtreAppelee('rcs.messages.remove'),
    },
  },
};
/** L'intégration WooCommerce de l'assistant (lot 2, temps 2b) : aucune boutique, et rien ne s'écrit. */
export const mcpWoocommerceInerte: Pick<DepsMcp, 'woocommerce'> = {
  woocommerce: {
    gestion: {
      store: {
        lire: async () => null, tenueAilleurs: async () => false, nomEspace: async () => null,
        ouvrirAutorisation: neDevraitPasEtreAppelee('woocommerce.ouvrirAutorisation'), autorisation: async () => null, acces: async () => null,
        couper: neDevraitPasEtreAppelee('woocommerce.couper'), attester: neDevraitPasEtreAppelee('woocommerce.attester'), attestation: async () => null,
      },
      shopifyPresente: async () => false,
      sonder: neDevraitPasEtreAppelee('woocommerce.sonder'),
      supprimerWebhook: neDevraitPasEtreAppelee('woocommerce.supprimerWebhook'),
      chiffrementPret: true,
      baseApi: async () => 'https://api.exemple.fr', nomDuProduit: async () => 'Messaging Me',
      baseConsole: async () => 'https://console.exemple.fr',
    },
    lignes: {
      store: {
        lire: async () => null, lignes: async () => [], ligne: async () => null, attestation: async () => null,
        poserLigne: neDevraitPasEtreAppelee('woocommerce.poserLigne'), allumerLigne: neDevraitPasEtreAppelee('woocommerce.allumerLigne'),
        eteindreLigne: neDevraitPasEtreAppelee('woocommerce.eteindreLigne'),
      },
      workflows: {
        insert: neDevraitPasEtreAppelee('woocommerce.workflows.insert'), publish: neDevraitPasEtreAppelee('woocommerce.workflows.publish'),
        getById: async () => null, update: neDevraitPasEtreAppelee('woocommerce.workflows.update'),
        publicationProgrammee: async () => null, programmer: neDevraitPasEtreAppelee('woocommerce.workflows.programmer'),
      },
      parcours: { arreterParcours: neDevraitPasEtreAppelee('woocommerce.arreterParcours') },
      modeles: async () => [],
      menage: { lignes: { desModelesDAutomation: async () => [] }, programmerOubli: neDevraitPasEtreAppelee('woocommerce.programmerOubli') },
      creerModele: neDevraitPasEtreAppelee('woocommerce.creerModele'),
      filiere: async () => null,
    },
    store: { compteurs: async () => ({}) },
    // Le rattrapage (lot 3) : le moteur inerte de Shopify, aucune boutique WooCommerce, rien n'est lu.
    reprise: {
      moteur: repriseInerte,
      plateforme: plateformeWoo({
        store: { acces: async () => null, lire: async () => null, attestation: async () => null },
        api: { commandesPayeesDepuis: neDevraitPasEtreAppelee('woocommerce.commandesPayeesDepuis') },
      }),
    },
  },
};
/** L'intégration Calendly de l'assistant (tâche 9 du plan Calendly) : aucun compte branché, l'instance sait brancher. */
export const mcpCalendlyInerte: Pick<DepsMcp, 'calendly'> = {
  calendly: {
    magasin: { branchementsDeLEspace: async () => [] },
    relances: { resume: async () => ({ parEtat: [], aRegarder: [] }) },
    disponible: true,
  },
};
/** L'intégration Google Sheets de l'assistant (tâche 8 du plan Google Sheets) : aucun compte connecté, l'instance sait connecter. */
export const mcpGoogleSheetsInerte: Pick<DepsMcp, 'googleSheets'> = {
  googleSheets: {
    magasin: { vue: async () => null, sheets: async () => [], connexion: async () => null, refuser: async () => false, sheet: async () => null },
    jetons: { jetonAcces: async () => { throw new Error('aucun jeton Google en test'); }, oublier: () => undefined },
    http: { requete: async () => { throw new Error('aucun appel à Google en test'); } },
    dechiffrer: (c) => c,
    disponible: true,
  },
};

/**
 * L'agent de Meta côté outils (lot 7 du CSM, livraisons 7.1 et 7.4) : le câblage de son écran et de son onglet Outils,
 * inertes. Ses outils ont leur fichier, `tests/mcp-outils-agent-meta.test.ts`, qui monte un faux client de Meta.
 */
export const mcpAgentMetaInerte: Pick<DepsMcp, 'agentMeta' | 'mbaOutils' | 'reglerMbaHandoff' | 'mbaPublication'> = {
  reglerMbaHandoff: neDevraitPasEtreAppelee('reglerMbaHandoff'),
  mbaPublication: { apercevoir: neDevraitPasEtreAppelee('mbaPublication.apercevoir'), publier: neDevraitPasEtreAppelee('mbaPublication.publier') },
  mbaOutils: {
    repo: { getTenantPhoneNumberId: async () => null },
    lister: neDevraitPasEtreAppelee('mbaOutils.lister'),
    contexte: neDevraitPasEtreAppelee('mbaOutils.contexte'),
    requetes: { parId: neDevraitPasEtreAppelee('mbaOutils.requetes.parId') },
    champs: neDevraitPasEtreAppelee('mbaOutils.champs'),
    outils: {
      ajouterMaisonPourMba: neDevraitPasEtreAppelee('mbaOutils.outils.ajouterMaisonPourMba'),
      patchMaisonPourMba: neDevraitPasEtreAppelee('mbaOutils.outils.patchMaisonPourMba'),
      retirerDeMba: neDevraitPasEtreAppelee('mbaOutils.outils.retirerDeMba'),
    },
    creerConnecteur: neDevraitPasEtreAppelee('mbaOutils.creerConnecteur'),
    modifierConnecteur: neDevraitPasEtreAppelee('mbaOutils.modifierConnecteur'),
    reactiver: neDevraitPasEtreAppelee('mbaOutils.reactiver'),
    workflow: neDevraitPasEtreAppelee('mbaOutils.workflow'),
    blocs: neDevraitPasEtreAppelee('mbaOutils.blocs'),
    bibliotheque: neDevraitPasEtreAppelee('mbaOutils.bibliotheque'),
    offrables: neDevraitPasEtreAppelee('mbaOutils.offrables'),
    serveurs: neDevraitPasEtreAppelee('mbaOutils.serveurs'),
    proposerMcp: neDevraitPasEtreAppelee('mbaOutils.proposerMcp'),
  },
  agentMeta: {
    ...mbaInerte,
    meta: {
      mbaClientForTenant: neDevraitPasEtreAppelee('meta.mbaClientForTenant'),
      phoneClientForTenant: neDevraitPasEtreAppelee('meta.phoneClientForTenant'),
    },
    repo: {
      getTenantPhoneNumberId: async () => null,
      getTenantWabaId: async () => null,
      phoneNumberBelongsToTenant: async () => false,
    },
  },
};

export const mcpShopifyInerte: Pick<DepsMcp, 'shopify' | 'achatsShopify'> = {
  shopify: {
    store: {
      lire: async () => null, connecter: neDevraitPasEtreAppelee('shopify.connecter'), couper: neDevraitPasEtreAppelee('shopify.couper'),
      messages: async () => [], compteurs: async () => ({}),
      compteursPaniers: async () => ({ relances: {}, fermesATemps: 0, enAttente: 0 }),
      acces: async () => null,
      attentes: async () => [],
    },
    verifier: neDevraitPasEtreAppelee('shopify.verifier'),
    lireModele: neDevraitPasEtreAppelee('shopify.lireModele'),
    chiffrementPret: false,
    jeton: neDevraitPasEtreAppelee('shopify.jeton'),
    lireClients: neDevraitPasEtreAppelee('shopify.lireClients'),
    places: neDevraitPasEtreAppelee('shopify.places'),
    importer: neDevraitPasEtreAppelee('shopify.importer'),
    abonner: neDevraitPasEtreAppelee('shopify.abonner'),
    filiere: async () => null,
    // Aucune boutique (`lire` rend null) : l'état ne lit jamais le chiffre.
    chiffreVentes: neDevraitPasEtreAppelee('shopify.chiffreVentes'),
    // Les lignes (menu « Scénario », lot 5) : aucune, et rien ne s'écrit ni ne s'arrête.
    lignes: {
      store: {
        lire: async () => null, lignes: async () => [], ligne: async () => null,
        poserLigne: neDevraitPasEtreAppelee('shopify.poserLigne'), allumerLigne: neDevraitPasEtreAppelee('shopify.allumerLigne'),
        eteindreLigne: neDevraitPasEtreAppelee('shopify.eteindreLigne'), mettreEnPause: neDevraitPasEtreAppelee('shopify.mettreEnPause'),
        reprendre: neDevraitPasEtreAppelee('shopify.reprendre'), reglerDelaiPanier: neDevraitPasEtreAppelee('shopify.reglerDelaiPanier'),
        attestation: async () => null, attester: neDevraitPasEtreAppelee('shopify.attester'),
      },
      workflows: {
        insert: neDevraitPasEtreAppelee('shopify.workflows.insert'), publish: neDevraitPasEtreAppelee('shopify.workflows.publish'),
        getById: async () => null, update: neDevraitPasEtreAppelee('shopify.workflows.update'), publicationProgrammee: async () => null,
        programmer: neDevraitPasEtreAppelee('shopify.workflows.programmer'),
      },
      parcours: { arreterParcours: neDevraitPasEtreAppelee('shopify.arreterParcours') },
      agents: { listToutes: async () => [] },
      modeles: async () => [],
      menage: { lignes: { desModelesDAutomation: async () => [] }, programmerOubli: neDevraitPasEtreAppelee('shopify.menage.programmerOubli') },
      creerModele: neDevraitPasEtreAppelee('shopify.creerModele'),
      filiere: async () => null,
    },
    reprise: repriseInerte,
    collections: collectionsInertes,
    etiquettes: etiquettesInertes,
  },
  // Les achats d'une fiche (B10, livraison 7f-2) : aucun.
  achatsShopify: async () => null,
};

/** Les champs depuis l'assistant (2026-10-20), pour les montages qui n'en parlent pas : lire rend « aucun », écrire lève. */
export const mcpChampsInertes: Pick<DepsMcp, 'champs' | 'ensureSocleField'> = {
  champs: {
    list: async () => [], create: neDevraitPasEtreAppelee('champs.create'),
    updateField: neDevraitPasEtreAppelee('champs.updateField'), deleteField: neDevraitPasEtreAppelee('champs.deleteField'),
  },
  ensureSocleField: neDevraitPasEtreAppelee('ensureSocleField'),
};

/**
 * Les étiquettes et la création d'un contact (lot 1 du CSM virtuel, B10), pour les montages qui n'en parlent pas : la
 * liste est vide, chaque écriture lève. Leurs outils ont leur fichier, `tests/mcp-fiches.test.ts`. Les segments enregistrés
 * (B10, livraison 7g-5) de même : `tests/mcp-segments-enregistres.test.ts`.
 */
export const mcpFichesInertes: Pick<
  DepsMcp, 'referentielEtiquettes' | 'createOneContact' | 'importCsv' | 'listesContacts' | 'historiqueContacts' | 'bilanContact' | 'segmentsEnregistres' | 'editionFiche'
> = {
  segmentsEnregistres: {
    lister: async () => [], creer: neDevraitPasEtreAppelee('segmentsEnregistres.creer'),
    modifier: neDevraitPasEtreAppelee('segmentsEnregistres.modifier'), supprimer: neDevraitPasEtreAppelee('segmentsEnregistres.supprimer'),
  },
  referentielEtiquettes: {
    listDistinct: async () => [], create: neDevraitPasEtreAppelee('etiquettes.create'),
    rename: neDevraitPasEtreAppelee('etiquettes.rename'), remove: neDevraitPasEtreAppelee('etiquettes.remove'),
  },
  createOneContact: neDevraitPasEtreAppelee('createOneContact'),
  importCsv: {
    contacts: {
      upsertManyByPhone: neDevraitPasEtreAppelee('importCsv.upsertManyByPhone'),
      verifierPlaceContacts: neDevraitPasEtreAppelee('importCsv.verifierPlaceContacts'),
      placesContacts: neDevraitPasEtreAppelee('importCsv.placesContacts'),
    },
    userFields: { list: async () => [], upsert: neDevraitPasEtreAppelee('importCsv.userFields.upsert') },
  },
  listesContacts: { listeDesabonnes: async () => [], listBlocked: async () => [], messagesARelire: async () => ({ scannes: 0, messages: [] }) },
  historiqueContacts: { getContactHistory: async () => null, listSendsForExport: async () => null, resumeContact: async () => null },
  bilanContact: { getBilanContact: async () => null },
  // La fiche d'un contact (B10, livraison 7g-4) : son outil a son fichier, `tests/mcp-fiche-contact.test.ts`.
  editionFiche: { applyEdits: neDevraitPasEtreAppelee('editionFiche.applyEdits') },
};

/**
 * Les réglages de l'agent IA du MCP (B10, livraison 3a), pour les montages qui n'en parlent pas : les LECTURES rendent le
 * vide, les ÉCRITURES lèvent. Leurs outils ont leur propre fichier, `tests/mcp-agent-reglages.test.ts`.
 */
export const mcpAgentReglagesInertes: Pick<DepsMcp, 'bibliothequeOutils' | 'historiqueReglages' | 'mentionIa' | 'agentsConformite' | 'sessionsAgents'> = {
  bibliothequeOutils: {
    listCatalogue: async () => [], offrablesPour: async () => [],
    rattacher: neDevraitPasEtreAppelee('bibliothequeOutils.rattacher'), detacher: neDevraitPasEtreAppelee('bibliothequeOutils.detacher'),
    activer: neDevraitPasEtreAppelee('bibliothequeOutils.activer'), autonomie: neDevraitPasEtreAppelee('bibliothequeOutils.autonomie'),
    // Un scénario publié par Claude : aucun outil d'agent ne le vise dans ces montages (relecture de la 7g-3).
    retirerAutonomieVisant: async () => [],
  },
  historiqueReglages: { lister: async () => [] },
  mentionIa: { get: async () => ({ mentionIaFrequence: null }) as never, setMentionIaFrequence: neDevraitPasEtreAppelee('mentionIa.setMentionIaFrequence') },
  agentsConformite: { listerPourConformite: async () => [] },
  sessionsAgents: {
    consommation: async (_t, _a, jours) => ({ sessions: 0, tokensEntree: 0, tokensSortie: 0, coutMicroEur: 0, jours }),
    messagesTenus: async () => 0,
  },
};

/**
 * Les systèmes connectés du MCP (B10, livraison 4a), pour les montages qui n'en parlent pas : les lectures rendent le vide,
 * les écritures lèvent. Leurs outils ont leur propre fichier, `tests/mcp-connecteurs.test.ts`.
 */
export const mcpConnecteursInertes: Pick<DepsMcp, 'systemesApi'> = {
  systemesApi: {
    audit: async () => {},
    sources: {
      lister: async () => [], parId: async () => null,
      creer: neDevraitPasEtreAppelee('systemesApi.creer'), patch: neDevraitPasEtreAppelee('systemesApi.patch'),
      supprimer: neDevraitPasEtreAppelee('systemesApi.supprimer'),
    },
    eprouver: neDevraitPasEtreAppelee('systemesApi.eprouver'),
  },
};

/**
 * Les appels des systèmes du MCP (B10, livraison 4b), pour les montages qui n'en parlent pas : les lectures rendent le
 * vide, les écritures lèvent. Leurs outils ont leur propre fichier, `tests/mcp-appels.test.ts`.
 */
export const mcpAppelsInertes: Pick<DepsMcp, 'appelsApi' | 'branchementAppels'> = {
  appelsApi: {
    requetes: {
      lister: async () => [], parId: async () => null, scenariosQuiUtilisent: async () => [],
      creer: neDevraitPasEtreAppelee('appelsApi.creer'), patch: neDevraitPasEtreAppelee('appelsApi.patch'),
      supprimer: neDevraitPasEtreAppelee('appelsApi.supprimer'),
    },
    sourcePourTest: neDevraitPasEtreAppelee('appelsApi.sourcePourTest'),
    clesDeChamps: async () => [],
    brancheeSurConsentement: async () => false,
  },
  // Les outils d'un agent (B10, livraison 7g-3, `add_agent_tool` et `update_agent_tool`) : aucun outil posé à lire, et
  // toute pose ou correction lève.
  branchementAppels: {
    outils: {
      ajouterConnecteur: neDevraitPasEtreAppelee('branchementAppels.ajouterConnecteur'), listToutes: async () => [],
      ajouter: neDevraitPasEtreAppelee('branchementAppels.ajouter'), patch: neDevraitPasEtreAppelee('branchementAppels.patch'),
    } as never,
    requetes: { parId: async () => null },
    sortiesDeLAgent: async () => null,
  },
};

/**
 * Les serveurs MCP des agents (B10, livraison 4c), pour les montages qui n'en parlent pas : les lectures rendent le vide,
 * les écritures et les appels au serveur distant lèvent. Leurs outils ont leur propre fichier, `tests/mcp-serveurs-mcp.test.ts`.
 */
export const mcpServeursMcpInertes: Pick<DepsMcp, 'serveursMcpApi'> = {
  serveursMcpApi: {
    audit: async () => {},
    mcp: {
      listerServeurs: async () => [], outilsPourEcran: async () => [],
      supprimerServeur: neDevraitPasEtreAppelee('serveursMcpApi.supprimerServeur'),
      reglerOutil: neDevraitPasEtreAppelee('serveursMcpApi.reglerOutil'),
      proposer: neDevraitPasEtreAppelee('serveursMcpApi.proposer'),
    },
    rafraichissement: {
      apercevoir: neDevraitPasEtreAppelee('serveursMcpApi.apercevoir'),
      importer: neDevraitPasEtreAppelee('serveursMcpApi.importer'),
    },
    creerServeur: neDevraitPasEtreAppelee('serveursMcpApi.creerServeur'),
    clesDeChamps: async () => [],
  },
};

/** L'Inbox depuis Claude (B10, livraison 2a), pour les montages qui n'en parlent pas : les écritures lèvent. */
export const mcpInboxInertes: Pick<DepsMcp, 'marquesConversation' | 'ouvrirConversation' | 'reglagesInbox' | 'lireImageRecue'> = {
  marquesConversation: {
    archiverConversation: neDevraitPasEtreAppelee('inbox.archiverConversation'),
    signalerConversation: neDevraitPasEtreAppelee('inbox.signalerConversation'),
    marquerUrgente: neDevraitPasEtreAppelee('inbox.marquerUrgente'),
    marquerTraitee: neDevraitPasEtreAppelee('inbox.marquerTraitee'),
    mettreEnAttente: neDevraitPasEtreAppelee('inbox.mettreEnAttente'),
    avantMiseEnAttente: neDevraitPasEtreAppelee('inbox.avantMiseEnAttente'),
  },
  ouvrirConversation: async () => null,
  reglagesInbox: {
    get: neDevraitPasEtreAppelee('reglagesInbox.get'),
    setAgentsPeuventPrendre: neDevraitPasEtreAppelee('reglagesInbox.setAgentsPeuventPrendre'),
    setControlHandbackSeconds: neDevraitPasEtreAppelee('reglagesInbox.setControlHandbackSeconds'),
  },
  lireImageRecue: neDevraitPasEtreAppelee('lireImageRecue'),
};

/**
 * La suppression de contacts en masse (2026-10-26), pour les montages qui n'en parlent pas : la sélection ne désigne
 * personne, donc rien n'est jamais effacé : un effacement appelé quand même lève. Ses outils ont leur fichier,
 * `tests/mcp-suppression.test.ts`.
 */
const effacementInerte = (): never => { throw new Error('effacement inattendu : la sélection inerte ne désigne personne'); };
export const mcpSuppressionInerte: Pick<DepsMcp, 'suppression'> = {
  suppression: {
    selection: async () => [],
    effacement: {
      contacts: { purgeMany: effacementInerte },
      suppressionsDuJour: { consommer: effacementInerte },
      listeDeLAgent: { oublierChezMeta: effacementInerte },
      enVol: { suivre: effacementInerte },
    },
  },
};

/**
 * Le service des scénarios de l'API, sur un magasin en mémoire (`tests/aide/scenarios-api.ts`) : les tests du serveur MCP
 * n'en écrivent aucun ; `tests/mcp-outils-scenarios.test.ts` et `tests/v1-scenarios.test.ts` le couvrent.
 */
export const scenariosApiInerte: DepsScenariosApi = depsScenarios().d;

