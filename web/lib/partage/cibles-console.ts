import { slugify } from './cle-champ';
import { ECRANS_CONSOLE } from './ecrans-console';
import { repereCsm } from './reperes-csm';
import { aDejaMontre, blocDesAlternatives, depuisLaPersonne, estUnGesteDuTunnel, PAGE_DU_TUNNEL, ZONES_DU_TUNNEL, type EntreeLue } from './tunnel-csm';

/**
 * CE QUE LA CONSOLE ENTOURE QUAND LE CSM A FAIT QUELQUE CHOSE (lot 4 du CSM virtuel, livraison 4.4 c). La règle, de Julien
 * à l'essai 369 : « quand l'agent fait quelque chose, il doit ouvrir l'écran où ça se fait et highlighter le plus
 * possible » (l'objet, sinon sa section, sinon la page), étape par étape.
 *
 * Partagé par l'API (la cible de chaque outil d'écriture, `src/csm/console/cibles.ts`) et la console (les pages qui
 * portent ces `data-testid`, le panneau qui suit un lien `[phrase](objet:type:id)` du texte du CSM). 🔴 UNE SEULE FONCTION
 * CONSTRUIT CHAQUE `data-testid` : la page l'emploie, la table aussi, ils ne divergent pas ; `tests/csm-cibles.test.ts`
 * exige que chaque entrée soit employée par la console. ⚠️ Une valeur déjà visée par les e2e (`numero-card`,
 * `workflow-canevas`…) GARDE sa valeur : seule la façon de l'écrire change.
 */

/** Un identifiant d'objet en uuid : seul accepté dans un lien du texte du CSM. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const estIdCsm = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

/**
 * Une clé d'objet qui n'est pas un uuid (le code public d'un widget, le nom et la langue d'un modèle, la clé d'un champ,
 * l'identifiant Meta d'un formulaire) : lettres, chiffres, `_` et `-`, rien qui sorte d'un sélecteur ni d'une adresse.
 * 🔴 200 caractères, pas 80 (essai 413) : les identifiants de l'agent de Meta (`pfbid…`) en font une centaine. Bornés à 80,
 * la console n'entourait jamais la question écrite, ni son « Supprimer », et le lien s'affichait en clair. Le découpage du
 * texte (`LIEN_REPERE`, `web/lib/csm-texte.ts`) emploie CE motif, jamais une copie.
 */
export const CLE_SURE_MOTIF = '[A-Za-z0-9][A-Za-z0-9_-]{0,199}';
const SURE = new RegExp(`^${CLE_SURE_MOTIF}$`);
export const estCleSure = (v: unknown): v is string => typeof v === 'string' && SURE.test(v);

/**
 * Un objet qui vit DANS un autre (l'outil d'un agent : son bouton est sur la fiche de l'agent) se nomme par deux uuid liés
 * d'un `_` (essai 371), que le lien d'objet accepte tels quels : le premier ouvre la page, le second désigne l'élément.
 */
export function paireDIds(v: unknown): readonly [string, string] | null {
  if (typeof v !== 'string') return null;
  const [a, b, ...reste] = v.split('_');
  return reste.length === 0 && estIdCsm(a) && estIdCsm(b) ? [a, b] : null;
}
export const cleDOutilDAgent = (agentId: string, outilId: string): string => `${agentId}_${outilId}`;

/** L'empreinte FNV-1a (32 bits) d'un texte, en base 36 : la même dans le navigateur et sur le serveur. */
function empreinte(texte: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < texte.length; i++) {
    h ^= texte.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/**
 * 🔴 LA CLÉ D'UNE ÉTIQUETTE (cartographie des campagnes) : son nom porte n'importe quel caractère (un accent, un espace,
 * deux-points, un guillemet), qu'aucun sélecteur ni lien du CSM n'accepte. La clé en est DÉRIVÉE, par cette seule fonction,
 * sur l'écran des étiquettes comme dans la cible d'une écriture : le nom lisible (`slugify`, celui des champs), puis
 * l'empreinte du nom exact, qui sépare « VIP » de « vip » et « été » de « ete ». Elle passe `estCleSure` par construction.
 */
export function cleDEtiquette(nom: string): string {
  const exact = nom.trim().normalize('NFC');
  return `${slugify(exact).slice(0, 48)}-${empreinte(exact)}`;
}

/** Les onglets de la fiche d'un agent IA, tels que son adresse les nomme (`/agents?id=…&tab=…`). */
export type OngletAgentCsm =
  | 'construction' | 'identite' | 'objectif' | 'connaissance' | 'outils' | 'perimetre' | 'modele' | 'historique' | 'tester';

/** Les onglets de l'agent de Meta, tels que son adresse les nomme (`/mba/parametres?tab=…`). */
export type OngletAgentMeta =
  | 'apercu' | 'activation' | 'business' | 'faq' | 'competences' | 'messages_interactifs' | 'outils' | 'fichiers' | 'sites' | 'test';

/**
 * Ce que l'agent de Meta garde en liste, et l'onglet de chacun (parité des deux CSM, lot 9) : le genre qu'une suppression
 * nomme, le même dans le repère de son bouton et dans la clé de son objet (`cleDeSuppression`).
 */
export const GENRES_AGENT_META = {
  faq: 'faq', skill: 'competences', message: 'messages_interactifs', website: 'sites', file: 'fichiers', outil: 'outils',
} as const satisfies Readonly<Record<string, OngletAgentMeta>>;
export type GenreAgentMeta = keyof typeof GENRES_AGENT_META;
export const cleDeSuppression = (genre: GenreAgentMeta, id: string): string => `${genre}_${id}`;

/** Les fonctions HubSpot de sa carte (Tools > Intégrations), telles que l'écran les nomme (parité des deux CSM, lot 10). */
export type FonctionHubspotCsm =
  | 'analyse' | 'passage' | 'injoignable' | 'reponse' | 'modeles' | 'workflows' | 'automations' | 'stop' | 'listes' | 'taches';

/** Les `data-testid` que la console porte pour le CSM : une entrée par élément, employée par la page ET par la table. */
export const TESTID_CSM = {
  /** La ligne d'un agent IA, dans la liste des agents. */
  agentLigne: (id: string): string => `agent-ligne-${id}`,
  /**
   * Le contenu de l'onglet ouvert de la fiche d'un agent IA. 🔴 Chaque cible NOMME son objet (relecture de la 4.4 c) : la
   * fiche d'un autre agent ouverte au même onglet ne doit pas être entourée à sa place.
   */
  agentContenu: (id: string, onglet: OngletAgentCsm): string => `agent-contenu-${id}-${onglet}`,
  /** L'état d'un agent IA et son bouton d'activation, dans l'en-tête de sa fiche. */
  agentActivation: (id: string): string => `agent-activation-${id}`,
  /**
   * Un outil d'un agent IA, sa ligne dans l'onglet Outils de sa fiche, et son bouton « Activer » (« Désactiver » une fois
   * actif) : l'essai 371, Julien : « il faudrait vraiment que ça pointe vers le bouton « Activer » pour bien signifier au
   * client que c'est à lui d'activer le truc ».
   */
  outilLigne: (id: string): string => `outil-ligne-${id}`,
  outilActiver: (id: string): string => `outil-activer-${id}`,
  /** L'entrée d'un écran dans le menu de la console, par sa clé de la carte (essai 371 : « la flèche devrait pointer vers Connecteurs API »). */
  entreeDuMenu: (cle: string): string => `nav-entree-${cle}`,
  /** La ligne d'un scénario, dans la liste des scénarios. */
  scenarioLigne: (id: string): string => `scenario-ligne-${id}`,
  /**
   * Le bouton « Publier », en haut à droite de l'éditeur d'UN scénario (parité des deux CSM, lot 6, Julien à l'essai 401 :
   * « que le CSM ouvre carrément le scénario et que la flèche pointe vers le bouton Publier »). 🔴 Il NOMME son scénario :
   * l'éditeur d'un autre, resté ouvert, ne doit jamais être entouré à sa place (son « Publier » publierait l'autre). Posé
   * sur l'enveloppe du bouton, qui garde son `workflow-publier`, visé par les e2e.
   */
  scenarioPublier: (id: string): string => `scenario-publier-${id}`,
  /** La ligne d'une automation. */
  automationLigne: (id: string): string => `automation-ligne-${id}`,
  /** La ligne d'un webhook entrant. */
  webhookLigne: (id: string): string => `webhook-ligne-${id}`,
  /** La carte d'un formulaire WhatsApp (son identifiant chez Meta). */
  formulaireCarte: (id: string): string => `formulaire-carte-${id}`,
  /** La liste des formulaires WhatsApp, relue chez Meta (parité des deux CSM, lot 8). */
  formulairesListe: 'formulaires-liste',
  /** La ligne d'un modèle d'e-mail, et celle d'un message RCS de la bibliothèque (lot 8). */
  modeleEmailLigne: (id: string): string => `modele-email-ligne-${id}`,
  messageRcsLigne: (id: string): string => `rcs-message-ligne-${id}`,
  /**
   * Un tableau enregistré, ouvert dans Analytics > Mes tableaux (`CHEMIN_CSM.tableau`, lot 8) : le cadre de ses barres. 🔴 Il
   * NOMME son tableau : un autre, choisi depuis, ne doit jamais être entouré à sa place.
   */
  tableauOuvert: (id: string): string => `tableau-ouvert-${id}`,
  /** Un brouillon de publicité et une publicité, leur ligne dans le menu Publicités (lot 8). */
  pubBrouillon: (id: string): string => `pub-brouillon-${id}`,
  pubLigne: (id: string): string => `pub-ligne-${id}`,
  /** La carte d'un widget, par son code public. */
  widgetCarte: (code: string): string => `widget-${code}`,
  /** La ligne d'un modèle de message, par son nom et sa langue (un modèle en attente n'a pas encore d'identifiant Meta). */
  modeleLigne: (nom: string, langue: string): string => `modele-ligne-${nom}-${langue}`,
  /** La ligne d'un champ de fiche, par sa clé. */
  champLigne: (cle: string): string => `champ-ligne-${cle}`,
  /** La ligne d'un contact, et la liste des contacts. */
  contactLigne: (id: string): string => `contact-ligne-${id}`,
  contactsListe: 'contacts-liste',
  /**
   * La fiche d'UN contact, ouverte par son identifiant (`CHEMIN_CSM.contact`, parité des deux CSM, lot 7) : ses champs de
   * base (le nom WhatsApp, le prénom, le nom, l'e-mail), ses champs créés, et sa modération (bloqué ou non). 🔴 Chacun
   * NOMME son contact : la fiche d'un autre, restée ouverte, ne doit jamais être entourée à sa place.
   */
  ficheBase: (id: string): string => `fiche-base-${id}`,
  ficheChamps: (id: string): string => `fiche-champs-${id}`,
  /** UN champ créé de cette fiche, sa ligne (essai 406) : une fiche longue en porte des dizaines, leur bloc ne montre rien. */
  ficheChamp: (id: string, cle: string): string => `fiche-champ-${id}-${cle}`,
  ficheModeration: (id: string): string => `fiche-moderation-${id}`,
  /** Un système des connecteurs, sa ligne, son détail et ses appels. */
  connecteurSysteme: (id: string): string => `source-cadre-${id}`,
  /** Dans le cadre d'un système (4.4 e, Julien : « pointe vers un endroit du cadre ») : le champ où coller sa clé, son
   * adresse telle que sa ligne l'affiche, son mode d'authentification, et le bouton qui l'active. */
  connecteurCle: (id: string): string => `source-secret-${id}`,
  connecteurAdresse: (id: string): string => `connecteur-adresse-${id}`,
  connecteurAuthentification: (id: string): string => `connecteur-authentification-${id}`,
  connecteurActiver: (id: string): string => `source-statut-${id}`,
  /** Le bouton qui enregistre la clé collée dans le cadre d'un système. */
  connecteurCleEnregistrer: (id: string): string => `connecteur-cle-enregistrer-${id}`,
  /** Un appel d'un système des connecteurs, dans le cadre déplié de son système. */
  appelConnecteur: (id: string): string => `requete-${id}`,
  /** Le bouton « Essayer » d'un appel ouvert, et ses données envoyées avec leurs valeurs d'essai. */
  appelEssayer: (id: string): string => `appel-essayer-${id}`,
  appelValeurs: (id: string): string => `appel-valeurs-${id}`,
  /** Le bouton « Enregistrer » d'un appel ouvert en édition (4.4 f) : un essai fait sur des changements non enregistrés. */
  appelEnregistrer: (id: string): string => `appel-enregistrer-${id}`,
  /** L'en-tête d'une conversation ouverte de l'Inbox (qui la tient). */
  conversationEntete: (id: string): string => `conversation-entete-${id}`,
  /**
   * Ce que la personne fait elle-même dans une conversation : le trombone « Joindre un fichier » (fenêtre de 24 h ouverte
   * seulement), et la barre de réponse, qui dit d'envoyer un modèle une fois la fenêtre fermée. 🔴 Ils NOMMENT leur
   * conversation : une autre, restée ouverte, ne doit jamais être entourée à sa place.
   */
  conversationJoindre: (id: string): string => `conversation-joindre-${id}`,
  conversationRepondre: (id: string): string => `conversation-repondre-${id}`,
  /** « Envoyer un template », fenêtre ouverte (l'icône de la barre) ou fermée (le grand bouton) : essai 426. */
  conversationModele: (id: string): string => `conversation-modele-${id}`,
  /** Les étiquettes du contact d'une conversation, dans le panneau Détail de l'Inbox. */
  conversationEtiquettes: (id: string): string => `conversation-etiquettes-${id}`,
  /**
   * Une campagne, sa ligne dans la liste des campagnes, et ses boutons (cartographie des campagnes) : « Lancer »,
   * « Programmer » ou « Reprendre », « Archiver », « Restaurer » et « Supprimer ».
   */
  campagneLigne: (id: string): string => `campagne-ligne-${id}`,
  campagneLancer: (id: string): string => `campagne-lancer-${id}`,
  campagneArchiver: (id: string): string => `campagne-archiver-${id}`,
  campagneRestaurer: (id: string): string => `campagne-restaurer-${id}`,
  campagneSupprimer: (id: string): string => `campagne-supprimer-${id}`,
  /** L'« Arrêter » d'une campagne au fil de l'eau (son `campaign-stop`, fixe et visé par les e2e, reste sur le bouton). */
  campagneArreter: (id: string): string => `campagne-arreter-${id}`,
  /** Une étiquette, sa ligne dans l'écran des étiquettes et ses boutons, par sa clé (`cleDEtiquette`), jamais son nom. */
  etiquetteLigne: (cle: string): string => `etiquette-ligne-${cle}`,
  etiquetteRenommer: (cle: string): string => `etiquette-renommer-${cle}`,
  etiquetteSupprimer: (cle: string): string => `etiquette-supprimer-${cle}`,
  /** Un segment enregistré appliqué dans le panneau des filtres des contacts : son cadre, et ses boutons. */
  segmentApplique: (id: string): string => `segment-applique-${id}`,
  segmentRenommer: (id: string): string => `segment-renommer-${id}`,
  segmentSupprimer: (id: string): string => `segment-supprimer-${id}`,
  // Les lignes de la carte d'un outil branché, dans Tools > Intégrations (parité des deux CSM, lot 5) : ce qu'une
  // synchronisation ou un import du CSM a fait. La carte vit dans un volet replié : son adresse le déplie
  // (`CHEMIN_CSM.integration`), et le cadre aussi, sur l'écran déjà ouvert (`CadreRepere`).
  /** L'en-tête de la carte Shopify, la boutique et son état : seul à rester après la reprise d'une boutique en pause. */
  shopifyEntete: 'integration-shopify-entete',
  /** La ligne « Importer » des clients de la boutique Shopify abonnés à son marketing. */
  shopifyImport: 'integration-shopify-import',
  /** La synchronisation des étiquettes des clients Shopify, et les segments Shopify suivis, la même synchronisation. */
  shopifyEtiquettes: 'integration-shopify-etiquettes',
  shopifySegments: 'integration-shopify-segments',
  /** Le rattrapage des commandes passées d'une boutique, par sa plateforme (`shopify`, `woocommerce`). */
  rattrapage: (plateforme: string): string => `integration-${plateforme}-rattrapage`,
  /** Les segments Klaviyo à suivre, et ce que la dernière lecture de chacun a trouvé. */
  klaviyoSegments: 'klaviyo-segments',
  // HubSpot, Shopify et WooCommerce réglés par le CSM (parité des deux CSM, lot 10).
  /** La liste des fonctions HubSpot de sa carte, et une fonction. */
  hubspotFonctions: 'integration-hubspot-fonctions',
  hubspotFonction: (champ: FonctionHubspotCsm): string => `integration-hubspot-${champ}`,
  /** Les champs HubSpot choisis, importés sur les fiches ; la boîte de l'Inbox HubSpot. */
  hubspotChamps: 'integration-hubspot-champs-choisis',
  hubspotInbox: 'integration-hubspot-inbox',
  /**
   * La synchro HubSpot d'UN numéro, sur l'Accueil. 🔴 Elle NOMME son numéro : l'Accueil n'en montre qu'un, et la synchro d'un
   * autre ne doit jamais être entourée à sa place.
   */
  hubspotSynchro: (numero: string): string => `hubspot-synchro-${numero}`,
  /** Une automation HubSpot, sa ligne et son « Supprimer » ; une automation Shopify ou WooCommerce, sa ligne. */
  hubspotAutomation: (id: string): string => `automations-hubspot-ligne-${id}`,
  hubspotAutomationSupprimer: (id: string): string => `automations-hubspot-supprimer-${id}`,
  shopifyAutomation: (evenement: string): string => `automations-shopify-${evenement}`,
  wooAutomation: (evenement: string): string => `automations-woocommerce-${evenement}`,
  /** L'attestation du marchand, sa case. */
  shopifyAttestation: 'automations-shopify-attestation',
  wooAttestation: 'automations-woocommerce-attestation',
  /** Le bouton qui débranche un outil ; pour HubSpot, l'interrupteur de l'Accueil, qui propose « Déconnexion complète ». */
  shopifyDebrancher: 'integration-shopify-debrancher',
  wooDebrancher: 'woocommerce-debrancher',
  klaviyoDebrancher: 'klaviyo-debrancher',
  hubspotDeconnecter: 'hubspot-deconnecter',
  // L'agent IA, les connecteurs, les webhooks sortants, l'équipe et la chaîne réglés par le CSM (parité des deux CSM, lot 11).
  /** Une fiche de connaissance d'un agent IA, sa ligne. */
  connaissanceLigne: (id: string): string => `kb-ligne-${id}`,
  /** Un serveur MCP, son cadre ; un de ses outils, sa ligne, par son identifiant (deux serveurs ont pu importer le même nom). */
  serveurMcp: (id: string): string => `mcp-serveur-${id}`,
  outilMcp: (id: string): string => `mcp-outil-ligne-${id}`,
  /** L'adresse d'un webhook sortant, sa carte et son journal. */
  adresseSortante: (id: string): string => `evt-adresse-${id}`,
  /** Un groupe de l'équipe, sa ligne ; la carte du nom de l'espace ; les e-mails que la personne reçoit, dans Mon compte. */
  groupe: (id: string): string => `groupe-${id}`,
  espaceNom: 'espace-carte',
  emailsDeLaPersonne: 'emails-bloc',
  /** Une boîte d'envoi, sa ligne : elle dit si elle est vérifiée. */
  boiteEmail: (id: string): string => `boite-email-${id}`,
  /** La chaîne : sans chaîne branchée, sa carte (la demande) ; la liste de ses liens ; la publication qui porte UN lien. */
  chaineVide: 'chaine-vide',
  chaineLiens: 'chaine-lien',
  chaineLien: (id: string): string => `chaine-publication-lien-${id}`,
  /** Ce que la personne crée elle-même (un secret, un accès), l'encadré où elle le fait (essai 417). */
  creerAdresseSortante: 'evt-nouvelle-adresse',
  creerCleApi: 'cle-api-nouvelle',
  inviterMembre: 'inviter-membre',
  declarerServeurMcp: 'mcp-declarer',
  /** Les « Supprimer » que la personne clique elle-même, chacun sur la ligne de son objet. */
  agentSupprimer: (id: string): string => `agent-supprimer-${id}`,
  // Les boutons de la personne qui manquaient encore (2026-12-24). 🔴 Celui d'un scénario vit dans son menu ⋯ : menu fermé, c'est
  // le ⋯ qui porte le repère ; ouvert (`CHEMIN_CSM.scenarioMenu` l'ouvre), c'est « Supprimer » lui-même.
  scenarioSupprimer: (id: string): string => `scenario-supprimer-${id}`,
  automationSupprimer: (id: string): string => `automation-supprimer-${id}`,
  webhookSupprimer: (id: string): string => `webhook-supprimer-${id}`,
  webhookSecret: (id: string): string => `webhook-secret-generer-${id}`,
  webhookSecretRetirer: (id: string): string => `webhook-secret-retirer-${id}`,
  webhookOublier: (id: string): string => `webhook-oublier-${id}`,
  formulaireSupprimer: (id: string): string => `formulaire-supprimer-${id}`,
  modeleEmailSupprimer: (id: string): string => `modele-email-supprimer-${id}`,
  messageRcsSupprimer: (id: string): string => `rcs-message-supprimer-${id}`,
  tableauSupprimer: (id: string): string => `tableau-supprimer-${id}`,
  pubBrouillonSupprimer: (id: string): string => `pub-brouillon-jeter-${id}`,
  modeleSupprimer: (nom: string): string => `modele-supprimer-${nom}`,
  champSupprimer: (cle: string): string => `champ-supprimer-${cle}`,
  mediaSupprimer: (code: string): string => `media-supprimer-${code}`,
  conversationEffacer: (id: string): string => `conversation-effacer-${id}`,
  connaissanceSupprimer: (id: string): string => `kb-supprimer-${id}`,
  /** Le bouton « Action » de la barre des contacts cochés, où vit leur « Supprimer ». */
  contactsAction: 'contacts-action',
  cleApiRevoquer: (id: string): string => `cle-api-revoquer-${id}`,
  applicationRevoquer: (id: string): string => `revoquer-${id}`,
  /** Un membre de l'équipe : son nom et son rôle, qui se règlent sur sa ligne, son accès et sa suppression. */
  membreNom: (id: string): string => `membre-nom-${id}`,
  membreRole: (id: string): string => `membre-role-${id}`,
  membreAcces: (id: string): string => `membre-acces-${id}`,
  membreSupprimer: (id: string): string => `membre-supprimer-${id}`,
  adresseSortanteSecret: (id: string): string => `evt-secret-${id}`,
  boiteEmailModifier: (id: string): string => `boite-email-modifier-${id}`,
  klaviyoBrancher: 'klaviyo-cle-formulaire',
  hubspotConnecter: 'integration-hubspot-connecter',
  rcsActiver: 'rcs-channel-activate',
  rcsDeconnecter: 'canal-rcs-toggle',
  chaineIdentifiants: 'chaine-identifiants-ouvrir',
  outilSupprimer: (id: string): string => `outil-retirer-${id}`,
  connecteurSupprimer: (id: string): string => `source-supprimer-${id}`,
  appelSupprimer: (id: string): string => `requete-supprimer-${id}`,
  serveurMcpSupprimer: (id: string): string => `mcp-supprimer-${id}`,
  adresseSortanteSupprimer: (id: string): string => `evt-supprimer-${id}`,
  groupeSupprimer: (id: string): string => `groupe-supprimer-${id}`,
  boiteEmailSupprimer: (id: string): string => `boite-email-supprimer-${id}`,
  widgetSupprimer: (id: string): string => `widget-supprimer-${id}`,
  /** Ce qui déconnecte le numéro, et la chaîne : à une place fixe de l'Accueil. */
  numeroDeconnecter: 'deconnecter-numero',
  chaineDeconnecter: 'canal-chaine-toggle',
  /** La carte du numéro WhatsApp de l'Accueil, quand l'espace en a un. */
  carteNumero: 'numero-card',
  /** La carte de l'agent de Meta de l'Accueil, son interrupteur compris. */
  carteAgentMeta: 'settings-card',
  /** Les horaires d'ouverture, dans les Paramètres. */
  horaires: 'param-hours',
  /**
   * Les réglages de l'Inbox (parité des deux CSM, lot 7) : dans les Paramètres, la prise d'une conversation du pot commun par
   * un agent, et les règles des groupes (Business et Entreprise) ; le délai de reprise, dans l'onglet Activation de l'agent
   * de Meta, où la console le montre.
   */
  reglagePrise: 'param-prise-agents',
  reglesAffectation: 'param-regles-affectation',
  reprise: 'reglage-reprise',
  // L'agent de Meta, un repère par chose que le CSM y règle (parité des deux CSM, lot 9) : la ligne dans sa liste, la liste
  // quand l'identifiant ne se lit pas, un champ ou un cadre pour ses réglages. Jamais une fiche ouverte.
  /** Un champ de ses informations, par sa clé à l'écran, et leurs deux sections : l'activité, le contact. */
  mbaInfo: (cle: string): string => `mba-bi-${cle}`,
  mbaActivite: 'mba-bi-activite',
  mbaContact: 'mba-bi-contact',
  mbaFaqListe: 'mba-faq-list',
  mbaFaqLigne: (id: string): string => `mba-faq-ligne-${id}`,
  mbaConsignesListe: 'mba-skills-list',
  mbaConsigneLigne: (id: string): string => `mba-skill-ligne-${id}`,
  mbaMessagesListe: 'mba-messages-liste',
  mbaMessageLigne: (id: string): string => `mba-message-${id}`,
  mbaSitesListe: 'mba-websites-list',
  mbaSiteLigne: (id: string): string => `mba-website-ligne-${id}`,
  mbaDocumentsListe: 'mba-files-list',
  mbaDocumentLigne: (id: string): string => `mba-file-ligne-${id}`,
  mbaOutils: 'mba-outils',
  /** Un outil, par son nom : ce que porte sa ligne, visée par les e2e. */
  mbaOutilLigne: (nom: string): string => `mba-outil-${nom}`,
  /** Le bouton qui supprime (ou retire) UN de ces objets, sur sa ligne. */
  mbaSupprimer: (genre: GenreAgentMeta, id: string): string => `mba-${genre}-supprimer-${id}`,
  mbaPhrasesInterdites: 'mba-phrases-interdites',
  mbaMessageDePassage: 'mba-message-passage',
  mbaRelances: 'mba-relances',
  /** Un choix du passage à l'équipe (`handoff-always`…), et le cadre du plafond de dépense. */
  mbaPassage: (mode: string): string => `handoff-${mode}`,
  mbaPlafond: 'mba-plafond',
  /** Une conversation d'essai, par son identifiant, et l'historique où elle finit. */
  mbaEssai: (id: string): string => `mba-essai-${id}`,
  mbaEssais: 'mba-test-historique',
  /** Une fréquence de l'annonce de l'IA aux contacts, dans Sécurité > IA (`mention-ia-session`…). */
  mentionIa: (frequence: string): string => `mention-ia-${frequence}`,
  /** L'appel prévenu à chaque désabonnement, dans Sécurité > Consentement. */
  pousseeOptout: 'poussee-optout',
  /** Les étapes du branchement du numéro. */
  tunnelNumero: 'tunnel-numero',
  /** Le passage à une offre supérieure, dans l'Offre. */
  passerAuPro: 'offre-passer',
  prendreLeSolo: 'offre-solo',
  monterAuPro: 'offre-solo-montee',
  essaiEnCours: 'offre-essai-en-cours',
  abonnementPro: 'offre-abonnement-pro',
  // L'argent et l'abonnement (parité des deux CSM, lot 12). Une recharge, le bouton de son montant ; l'option Ligne de crédit,
  // son bloc (son bouton prend le nombre de numéros choisi à l'écran) ; un numéro à renouveler, le bandeau de chaque page.
  creditOffre: (offre: string): string => `credit-offre-${offre}`,
  ligneDeCreditOffre: (offre: string): string => `credit-wa-offre-${offre}`,
  optionLigneDeCredit: 'credit-wa-option',
  numeroALaFinDuPro: 'offre-suite-numero',
  abonnementDuNumero: 'offre-numero-fourni',
  bandeauDuNumero: 'bandeau-abonnement',
} as const;

/** Les `data-testid` des zones de la carte des repères que les cibles reprennent (vérifiés par `csm-reperes.test.ts`). */
export const TESTID_DES_REPERES = {
  boutonDuOui: repereCsm('mettre_en_ligne')!.testid,
  quiRepond: repereCsm('choisir_repondeur')!.testid,
  activerNumero: repereCsm('activer_numero')!.testid,
  brancherShopify: repereCsm('brancher_shopify')!.testid,
  brancherWoocommerce: repereCsm('brancher_woocommerce')!.testid,
} as const;

/** Où le CSM emmène, et ce qu'il y entoure (`null` : la page seule, rien de plus précis ne s'y désigne). */
export interface CibleConsole {
  chemin: string;
  testid: string | null;
}

const enc = encodeURIComponent;
/**
 * La page du oui : un chemin seul, que le contrôle du vouvoiement ne prend pas pour l'impératif « mets-en ». Le panneau
 * n'en emmène jamais d'office (4.4 f) : son bouton est le geste qui reste.
 */
export const PAGE_DU_OUI = '/mise-en-ligne';

/**
 * L'adresse d'un écran de la carte, par sa clé (`ECRANS_CONSOLE`, émise depuis la barre) : DÉRIVÉE, jamais recopiée
 * (`CHEMIN_CSM` recopie déjà les listes du serveur, `src/mcp/ecran.ts`, ce qu'on n'aggrave pas). Une clé que la carte
 * perdrait mène à l'Accueil plutôt que de casser la console au chargement ; `tests/csm-cibles.test.ts` l'attrape.
 */
const ecranDeLaCarte = (cle: string): string => ECRANS_CONSOLE[cle] ?? '/accueil';
const CAMPAGNES = ecranDeLaCarte('campagnes');
const ETIQUETTES = ecranDeLaCarte('tags');
const CONTACTS = ecranDeLaCarte('contacts');
const TABLEAUX = ecranDeLaCarte('dashboard-tableaux');
const PUBLICITES = ecranDeLaCarte('publicites');
const ADRESSES_SORTANTES = ecranDeLaCarte('webhooks-sortants');
/** L'agent de Meta : une seule page, son onglet dans l'adresse, qu'elle relit quand elle change. */
const agentMeta = (onglet: OngletAgentMeta): string => `${ecranDeLaCarte('mba-settings')}?tab=${onglet}`;

/** Les cartes de Tools > Intégrations (`VoletIntegration`, dont la clé est typée par cette liste) : leur ancre et leur repère. */
export const CLES_INTEGRATIONS = [
  'shopify', 'woocommerce', 'klaviyo', 'calendly', 'google-sheets', 'batch', 'hubspot', 'salesforce', 'dynamics', 'automatisation',
] as const;
export type CleIntegration = (typeof CLES_INTEGRATIONS)[number];

/**
 * La carte d'un outil branché dans Tools > Intégrations (parité des deux CSM, lot 5) : son ancre déplie son volet au
 * chargement (`VoletIntegration`), celle que l'Accueil, les guides et les repères nomment déjà.
 */
const integration = (outil: CleIntegration): string => `${ecranDeLaCarte('integrations')}#integration-${outil}`;

/** Les adresses de la console que les cibles ouvrent ; un identifiant y entre encodé. */
export const CHEMIN_CSM = {
  accueil: '/accueil',
  agents: '/agents',
  agent: (id: string, onglet?: OngletAgentCsm): string => `/agents?id=${enc(id)}${onglet === undefined ? '' : `&tab=${onglet}`}`,
  /** Une fiche de connaissance d'un agent IA, dépliée (`&fiche=`) : sa croix n'existe qu'une fois la fiche ouverte. */
  connaissance: (agent: string, fiche: string): string => `/agents?id=${enc(agent)}&tab=connaissance&fiche=${enc(fiche)}`,
  scenarios: '/workflows',
  /**
   * Un scénario, sa ligne (`?id=`, parité des deux CSM, lot 8) : la liste s'ouvre sur « Tous » quand le dossier retenu par le
   * navigateur la cacherait. Jamais son éditeur (`scenarioOuvert`).
   */
  scenario: (id: string): string => `/workflows?id=${enc(id)}`,
  /** L'éditeur d'un scénario, ouvert par son identifiant (`?open=`, que la liste des scénarios relit). */
  scenarioOuvert: (id: string): string => `/workflows?open=${enc(id)}`,
  /** Un scénario, sa ligne et son menu ⋯ ouvert (`&menu=1`), où se trouve « Supprimer ». */
  scenarioMenu: (id: string): string => `/workflows?id=${enc(id)}&menu=1`,
  miseEnLigne: (id: string): string => `${PAGE_DU_OUI}?id=${enc(id)}`,
  automations: '/automations',
  webhooks: '/webhooks',
  /** Un webhook entrant, son détail ouvert (`?webhook=`) : son secret et le dernier contenu reçu n'existent que là. */
  webhook: (id: string): string => `/webhooks?webhook=${enc(id)}`,
  formulaires: '/flows',
  widgets: '/widgets',
  modeles: '/templates',
  /** Un modèle de message, sa ligne, par son NOM (`?id=`) : la liste s'ouvre sur « Tous » quand le dossier retenu la cacherait. */
  modele: (nom: string): string => `/templates?id=${enc(nom)}`,
  champs: '/fields',
  contacts: '/contacts',
  connecteurs: '/connecteurs',
  /** Le système déplié : sa clé, son mode, ses appels à l'écran (`?source=`, que lit la bibliothèque des connecteurs). */
  connecteur: (id: string): string => `/connecteurs?source=${enc(id)}`,
  /** L'appel d'un système : la bibliothèque déplie le système qui le porte (`?appel=`). */
  appel: (id: string): string => `/connecteurs?appel=${enc(id)}`,
  inbox: '/inbox',
  conversation: (id: string): string => `/inbox?c=${enc(id)}`,
  parametres: '/parametres',
  numero: PAGE_DU_TUNNEL,
  offre: '/offre',
  creditIa: '/offre?tab=credit',
  ligneDeCredit: '/offre?tab=whatsapp',
  // Cartographie des campagnes : dérivés de la carte (`ecranDeLaCarte`).
  campagnes: CAMPAGNES,
  /** Une campagne, sa ligne (`?id=`) ; archivée, la liste des archivées ouverte (`&archivee=1`), que la page relit. */
  campagne: (id: string, archivee = false): string => `${CAMPAGNES}?id=${enc(id)}${archivee ? '&archivee=1' : ''}`,
  etiquettes: ETIQUETTES,
  /** Un segment enregistré : la page des contacts ouvre ses filtres et l'applique (`?segment=`). */
  segment: (id: string): string => `${CONTACTS}?segment=${enc(id)}`,
  /**
   * La fiche d'un contact (parité des deux CSM, lot 7) : la page des contacts la lit par son identifiant et l'ouvre
   * (`?contact=`), même hors de la page de la liste affichée.
   */
  contact: (id: string): string => `${CONTACTS}?contact=${enc(id)}`,
  /** Des contacts cochés dans la liste (`?selection=`, des uuid séparés d'une virgule), et nommés dans la barre d'action. */
  contactsCoches: (ids: readonly string[]): string => `${CONTACTS}?selection=${ids.map(enc).join(',')}`,
  // Les réglages de la famille des contacts, des champs et de l'Inbox (lot 7), dérivés de la carte.
  securiteIa: ecranDeLaCarte('securite-ia'),
  consentement: ecranDeLaCarte('securite-consentement'),
  /** L'onglet Activation de l'agent de Meta, où la console montre le délai de reprise. */
  activationAgentMeta: agentMeta('activation'),
  agentMeta,
  // Les scénarios, les formulaires et les publicités (lot 8), dérivés de la carte.
  modelesEmail: ecranDeLaCarte('email-templates'),
  messagesRcs: ecranDeLaCarte('rcs-messages'),
  tableaux: TABLEAUX,
  /** Un tableau enregistré, que la page ouvre (`?tableau=`) : elle n'en a pas de liste, seulement un choix déroulant. */
  tableau: (id: string): string => `${TABLEAUX}?tableau=${enc(id)}`,
  publicites: PUBLICITES,
  /** Une publicité, sa ligne (`?id=`) : la page déplie les archivées quand elle y est rangée. */
  publicite: (id: string): string => `${PUBLICITES}?id=${enc(id)}`,
  /** La médiathèque (parité des deux CSM, lot 4) : dérivée de la carte, comme les campagnes. */
  medias: ecranDeLaCarte('parametres-medias'),
  integration,
  /** Les automations d'un outil branché, dans Scénario > Automation (lot 10). */
  automationsHubspot: ecranDeLaCarte('automations-hubspot'),
  automationsShopify: ecranDeLaCarte('automations-shopify'),
  automationsWoocommerce: ecranDeLaCarte('automations-woocommerce'),
  // L'agent IA, les connecteurs, les webhooks sortants, l'équipe et la chaîne (lot 11). Compte et équipe, et Mon compte, ne
  // sont pas dans la barre.
  connecteursMcp: ecranDeLaCarte('connecteurs-mcp'),
  adressesSortantes: ADRESSES_SORTANTES,
  /** Une adresse de webhook sortant, son journal ouvert (`?adresse=`, que la page relit). */
  adresseSortante: (id: string): string => `${ADRESSES_SORTANTES}?adresse=${enc(id)}`,
  equipe: '/admin',
  clesApi: ecranDeLaCarte('api-keys'),
  compte: '/compte',
  boitesEmail: ecranDeLaCarte('email-accounts'),
  chaine: ecranDeLaCarte('chaine'),
} as const;

/** Où se débranche chaque outil, et sous quel bouton (lot 10) : la clé que le refus d'un `disconnect_*` donne au CSM. */
const DEBRANCHER: Readonly<Record<string, CibleConsole>> = {
  shopify: { chemin: integration('shopify'), testid: TESTID_CSM.shopifyDebrancher },
  woocommerce: { chemin: integration('woocommerce'), testid: TESTID_CSM.wooDebrancher },
  klaviyo: { chemin: integration('klaviyo'), testid: TESTID_CSM.klaviyoDebrancher },
  hubspot: { chemin: CHEMIN_CSM.accueil, testid: TESTID_CSM.hubspotDeconnecter },
  // Lot 11 : le numéro et la chaîne, sur l'Accueil.
  numero: { chemin: CHEMIN_CSM.accueil, testid: TESTID_CSM.numeroDeconnecter },
  chaine: { chemin: CHEMIN_CSM.accueil, testid: TESTID_CSM.chaineDeconnecter },
  rcs: { chemin: CHEMIN_CSM.accueil, testid: TESTID_CSM.rcsDeconnecter },
};

/**
 * Où la personne crée ou branche elle-même ce que le CSM ne crée ni ne branche jamais (un secret, un accès, un outil), par sa
 * clé : l'encadré à remplir (essai 417 : « créez votre webhook sortant » n'entourait que l'entrée du menu).
 */
const CREER = {
  webhook_sortant: { chemin: CHEMIN_CSM.adressesSortantes, testid: TESTID_CSM.creerAdresseSortante },
  cle_api: { chemin: CHEMIN_CSM.clesApi, testid: TESTID_CSM.creerCleApi },
  membre: { chemin: CHEMIN_CSM.equipe, testid: TESTID_CSM.inviterMembre },
  serveur_mcp: { chemin: CHEMIN_CSM.connecteursMcp, testid: TESTID_CSM.declarerServeurMcp },
  shopify: { chemin: integration('shopify'), testid: TESTID_DES_REPERES.brancherShopify },
  woocommerce: { chemin: integration('woocommerce'), testid: TESTID_DES_REPERES.brancherWoocommerce },
  klaviyo: { chemin: integration('klaviyo'), testid: TESTID_CSM.klaviyoBrancher },
  hubspot: { chemin: integration('hubspot'), testid: TESTID_CSM.hubspotConnecter },
  rcs: { chemin: CHEMIN_CSM.accueil, testid: TESTID_CSM.rcsActiver },
  chaine: { chemin: CHEMIN_CSM.chaine, testid: TESTID_CSM.chaineIdentifiants },
} as const satisfies Readonly<Record<string, CibleConsole>>;
export type CreationDeLaPersonne = keyof typeof CREER;

/** La carte d'une intégration (`VoletIntegration`), dans la page. */
const VOLET = 'volet-';

/**
 * La carte de Tools > Intégrations qu'une adresse de la console ouvre (`/integrations#integration-klaviyo`), ou `null` : ce
 * qu'`emmener` y entoure. 🔴 Essai 435 : le CSM ouvrait la carte, et la flèche visait l'entrée « Intégrations » du menu, déjà
 * ouverte.
 */
export function carteDIntegration(chemin: string): { cle: CleIntegration; testid: string } | null {
  const cle = CLES_INTEGRATIONS.find((c) => chemin === integration(c));
  return cle === undefined ? null : { cle, testid: `${VOLET}${cle}` };
}

/**
 * Les éléments qu'un repère entoure, le premier AFFICHÉ gagne : la carte d'un outil pas encore branché vise l'encadré qui le
 * branche (le champ, la case, le bouton), qui disparaît une fois l'outil branché ; la carte entière alors.
 */
export function elementsDuRepere(testid: string): readonly string[] {
  const cle = testid.startsWith(VOLET) ? testid.slice(VOLET.length) : null;
  const creation = cle !== null && Object.hasOwn(CREER, cle) ? CREER[cle as CreationDeLaPersonne] : null;
  return creation !== null && creation.chemin === integration(cle as CleIntegration) ? [creation.testid, testid] : [testid];
}

/** Ce que la clé d'un lien (`CLE_SURE_MOTIF`, 200 caractères) porte d'identifiants de contacts. */
export const CONTACTS_COCHES_MAX = 5;

/**
 * Où se supprime chaque objet que la personne supprime elle-même (lot 11), par son genre : l'écran, et LE bouton sur la ligne.
 * L'action d'un agent IA vit dans la fiche de son agent, sa clé est la paire (`cleDOutilDAgent`).
 */
const SUPPRIMER = {
  agent: (id) => ({ chemin: CHEMIN_CSM.agents, testid: TESTID_CSM.agentSupprimer(id) }),
  action: (paire) => {
    const p = paireDIds(paire);
    return p === null ? { chemin: CHEMIN_CSM.agents, testid: null } : { chemin: CHEMIN_CSM.agent(p[0], 'outils'), testid: TESTID_CSM.outilSupprimer(p[1]) };
  },
  systeme: (id) => ({ chemin: CHEMIN_CSM.connecteur(id), testid: TESTID_CSM.connecteurSupprimer(id) }),
  appel: (id) => ({ chemin: CHEMIN_CSM.appel(id), testid: TESTID_CSM.appelSupprimer(id) }),
  serveur: (id) => ({ chemin: CHEMIN_CSM.connecteursMcp, testid: TESTID_CSM.serveurMcpSupprimer(id) }),
  adresse: (id) => ({ chemin: CHEMIN_CSM.adressesSortantes, testid: TESTID_CSM.adresseSortanteSupprimer(id) }),
  groupe: (id) => ({ chemin: CHEMIN_CSM.equipe, testid: TESTID_CSM.groupeSupprimer(id) }),
  boite: (id) => ({ chemin: CHEMIN_CSM.boitesEmail, testid: TESTID_CSM.boiteEmailSupprimer(id) }),
  widget: (id) => ({ chemin: CHEMIN_CSM.widgets, testid: TESTID_CSM.widgetSupprimer(id) }),
  scenario: (id) => ({ chemin: CHEMIN_CSM.scenarioMenu(id), testid: TESTID_CSM.scenarioSupprimer(id) }),
  automation: (id) => ({ chemin: CHEMIN_CSM.automations, testid: TESTID_CSM.automationSupprimer(id) }),
  webhook: (id) => ({ chemin: CHEMIN_CSM.webhooks, testid: TESTID_CSM.webhookSupprimer(id) }),
  contenu: (id) => ({ chemin: CHEMIN_CSM.webhook(id), testid: TESTID_CSM.webhookOublier(id) }),
  formulaire: (id) => ({ chemin: CHEMIN_CSM.formulaires, testid: TESTID_CSM.formulaireSupprimer(id) }),
  email: (id) => ({ chemin: CHEMIN_CSM.modelesEmail, testid: TESTID_CSM.modeleEmailSupprimer(id) }),
  rcs: (id) => ({ chemin: CHEMIN_CSM.messagesRcs, testid: TESTID_CSM.messageRcsSupprimer(id) }),
  tableau: (id) => ({ chemin: CHEMIN_CSM.tableau(id), testid: TESTID_CSM.tableauSupprimer(id) }),
  pub: (id) => ({ chemin: CHEMIN_CSM.publicites, testid: TESTID_CSM.pubBrouillonSupprimer(id) }),
  modele: (nom) => ({ chemin: CHEMIN_CSM.modele(nom), testid: TESTID_CSM.modeleSupprimer(nom) }),
  champ: (cle) => ({ chemin: CHEMIN_CSM.champs, testid: TESTID_CSM.champSupprimer(cle) }),
  media: (code) => ({ chemin: CHEMIN_CSM.medias, testid: TESTID_CSM.mediaSupprimer(code) }),
  conversation: (id) => ({ chemin: CHEMIN_CSM.conversation(id), testid: TESTID_CSM.conversationEffacer(id) }),
  cle: (id) => ({ chemin: CHEMIN_CSM.clesApi, testid: TESTID_CSM.cleApiRevoquer(id) }),
  application: (id) => ({ chemin: CHEMIN_CSM.clesApi, testid: TESTID_CSM.applicationRevoquer(id) }),
  membre: (id) => ({ chemin: CHEMIN_CSM.equipe, testid: TESTID_CSM.membreSupprimer(id) }),
  // Une fiche de connaissance vit dans son agent, comme une action : la paire de leurs identifiants.
  connaissance: (paire) => {
    const p = paireDIds(paire);
    return p === null ? { chemin: CHEMIN_CSM.agents, testid: null } : { chemin: CHEMIN_CSM.connaissance(p[0], p[1]), testid: TESTID_CSM.connaissanceSupprimer(p[1]) };
  },
  // Un à `CONTACTS_COCHES_MAX` contacts, cochés d'avance : leurs identifiants liés d'un `_`.
  contacts: (liste) => {
    const ids = liste.split('_');
    return ids.length <= CONTACTS_COCHES_MAX && ids.every(estIdCsm) ? { chemin: CHEMIN_CSM.contactsCoches(ids), testid: TESTID_CSM.contactsAction } : { chemin: CHEMIN_CSM.contacts, testid: null };
  },
} as const satisfies Readonly<Record<string, (id: string) => CibleConsole>>;
export type GenreASupprimer = keyof typeof SUPPRIMER;
export const cleDObjetASupprimer = (genre: GenreASupprimer, id: string): string => `${genre}_${id}`;

/** Les réglages que la personne fait elle-même (un accès, un secret), par leur genre et l'identifiant de leur objet. */
const RESERVES = {
  nom: (id) => ({ chemin: CHEMIN_CSM.equipe, testid: TESTID_CSM.membreNom(id) }),
  role: (id) => ({ chemin: CHEMIN_CSM.equipe, testid: TESTID_CSM.membreRole(id) }),
  acces: (id) => ({ chemin: CHEMIN_CSM.equipe, testid: TESTID_CSM.membreAcces(id) }),
  secret: (id) => ({ chemin: CHEMIN_CSM.webhook(id), testid: TESTID_CSM.webhookSecret(id) }),
  retrait: (id) => ({ chemin: CHEMIN_CSM.webhook(id), testid: TESTID_CSM.webhookSecretRetirer(id) }),
  signature: (id) => ({ chemin: CHEMIN_CSM.adressesSortantes, testid: TESTID_CSM.adresseSortanteSecret(id) }),
  boite: (id) => ({ chemin: CHEMIN_CSM.boitesEmail, testid: TESTID_CSM.boiteEmailModifier(id) }),
} as const satisfies Readonly<Record<string, (id: string) => CibleConsole>>;
export type GenreReserve = keyof typeof RESERVES;
export const cleDeReglageReserve = (genre: GenreReserve, id: string): string => `${genre}_${id}`;

/** La cible d'une clé `<genre>_<id>` dans une table de genres ; un genre inconnu ou une clé sans identifiant ne vise rien. */
function cibleParGenre(table: Readonly<Record<string, (id: string) => CibleConsole>>, cle: string): CibleConsole {
  const coupe = cle.indexOf('_');
  const genre = cle.slice(0, Math.max(coupe, 0));
  const id = cle.slice(coupe + 1);
  return Object.hasOwn(table, genre) && id !== '' ? table[genre]!(id) : { chemin: CHEMIN_CSM.accueil, testid: null };
}

/**
 * Les objets que le CSM nomme dans son texte, `[phrase](objet:type:id)` (un uuid, ou la clé d'un champ), et ce que chacun désigne : la
 * consigne les liste d'ici (`quoi`), le panneau les ouvre et les entoure d'ici (`cible`).
 */
export const OBJETS_CSM = {
  agent: {
    quoi: 'un agent IA, sa ligne dans la liste des agents',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.agents, testid: TESTID_CSM.agentLigne(id) }),
  },
  scenario: {
    quoi: 'un scénario, sa ligne dans la liste des scénarios',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.scenario(id), testid: TESTID_CSM.scenarioLigne(id) }),
  },
  automation: {
    quoi: 'une automation, sa ligne dans la liste des automations',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.automations, testid: TESTID_CSM.automationLigne(id) }),
  },
  webhook: {
    quoi: 'un webhook entrant, sa ligne dans la liste des webhooks',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.webhooks, testid: TESTID_CSM.webhookLigne(id) }),
  },
  connecteur: {
    quoi: 'un système des connecteurs API, son cadre déplié',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.connecteur(id), testid: TESTID_CSM.connecteurSysteme(id) }),
  },
  connecteur_cle: {
    quoi: 'le champ du cadre d’un système où la personne colle sa clé (son jeton, son secret)',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.connecteur(id), testid: TESTID_CSM.connecteurCle(id) }),
  },
  connecteur_adresse: {
    quoi: 'l’adresse d’un système, là où son cadre l’affiche',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.connecteur(id), testid: TESTID_CSM.connecteurAdresse(id) }),
  },
  connecteur_authentification: {
    quoi: 'le mode d’authentification d’un système (jeton Bearer, en-tête, OAuth), là où son cadre l’affiche',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.connecteur(id), testid: TESTID_CSM.connecteurAuthentification(id) }),
  },
  connecteur_activer: {
    quoi: 'le bouton qui active un système (ou le désactive)',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.connecteur(id), testid: TESTID_CSM.connecteurActiver(id) }),
  },
  connecteur_cle_enregistrer: {
    quoi: 'le bouton qui enregistre la clé collée dans le cadre d’un système (rien n’est enregistré avant son clic)',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.connecteur(id), testid: TESTID_CSM.connecteurCleEnregistrer(id) }),
  },
  appel: {
    quoi: 'un appel d’un système des connecteurs (son identifiant d’appel), dans le cadre de son système',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.appel(id), testid: TESTID_CSM.appelConnecteur(id) }),
  },
  appel_essayer: {
    quoi: 'le bouton « Essayer » d’un appel, ouvert en édition sous son système',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.appel(id), testid: TESTID_CSM.appelEssayer(id) }),
  },
  appel_valeurs: {
    quoi: 'les données qu’un appel envoie et leurs valeurs d’essai (un numéro à remplacer, par exemple)',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.appel(id), testid: TESTID_CSM.appelValeurs(id) }),
  },
  appel_enregistrer: {
    quoi: 'le bouton « Enregistrer » d’un appel ouvert en édition (rien de ce qui est changé à l’écran n’est gardé avant son clic)',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.appel(id), testid: TESTID_CSM.appelEnregistrer(id) }),
  },
  agent_outils: {
    quoi: 'les outils d’un agent IA, dans l’onglet Outils de sa fiche',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.agent(id, 'outils'), testid: TESTID_CSM.agentContenu(id, 'outils') }),
  },
  agent_connaissance: {
    quoi: 'la base de connaissance d’un agent IA, dans l’onglet de sa fiche',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.agent(id, 'connaissance'), testid: TESTID_CSM.agentContenu(id, 'connaissance') }),
  },
  agent_identite: {
    quoi: 'l’identité et le ton d’un agent IA, dans l’onglet de sa fiche',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.agent(id, 'identite'), testid: TESTID_CSM.agentContenu(id, 'identite') }),
  },
  agent_objectif: {
    quoi: 'l’objectif d’un agent IA, dans l’onglet de sa fiche',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.agent(id, 'objectif'), testid: TESTID_CSM.agentContenu(id, 'objectif') }),
  },
  agent_outil: {
    quoi: 'UN outil d’un agent IA, sa ligne dans l’onglet Outils de sa fiche : « <uuid de l’agent>_<uuid de l’outil> »'
      + ' (l’identifiant d’outil que rend l’outil qui l’a posé), jamais l’onglet entier pour parler d’un seul outil',
    cible: (paire: string): CibleConsole => {
      const p = paireDIds(paire);
      return p === null ? { chemin: CHEMIN_CSM.agents, testid: null } : { chemin: CHEMIN_CSM.agent(p[0], 'outils'), testid: TESTID_CSM.outilLigne(p[1]) };
    },
  },
  agent_outil_activer: {
    quoi: 'le bouton « Activer » (« Désactiver » une fois actif) d’UN outil d’un agent IA, sur sa ligne :'
      + ' « <uuid de l’agent>_<uuid de l’outil> » ; le lien de la phrase qui dit à la personne que c’est à elle de l’activer',
    cible: (paire: string): CibleConsole => {
      const p = paireDIds(paire);
      return p === null ? { chemin: CHEMIN_CSM.agents, testid: null } : { chemin: CHEMIN_CSM.agent(p[0], 'outils'), testid: TESTID_CSM.outilActiver(p[1]) };
    },
  },
  ecran: {
    quoi: 'un ÉCRAN de la console entier, par sa clé de la carte (celles d’`emmener` : `connecteurs`, `agents`,'
      + ' `campagnes`…), son entrée du menu entourée : pour parler d’une fonction en général (« notre connecteur d’API »),'
      + ' jamais un objet qui y vit, qui n’est pas celui dont vous parlez',
    cible: (cle: string): CibleConsole => (Object.hasOwn(ECRANS_CONSOLE, cle)
      ? { chemin: ECRANS_CONSOLE[cle]!, testid: TESTID_CSM.entreeDuMenu(cle) }
      : { chemin: CHEMIN_CSM.accueil, testid: null }),
  },
  champ: {
    quoi: 'un champ CRÉÉ de la fiche contact (`list_fields`), par sa clé (pas un uuid), dans la liste des champs ; les champs'
      + ' de base (prénom, nom, e-mail) n’y ont pas de ligne',
    cible: (cle: string): CibleConsole => ({ chemin: CHEMIN_CSM.champs, testid: TESTID_CSM.champLigne(cle) }),
  },
  contact: {
    // Essai 406 : la liste n'en montre qu'une page, une fiche ancienne n'y a pas de ligne.
    quoi: 'un contact, sa fiche ouverte',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.contact(id), testid: TESTID_CSM.ficheBase(id) }),
  },
  conversation_joindre: {
    quoi: 'le trombone « Joindre un fichier » d’une conversation de l’Inbox (`list_conversations`) : un geste de la personne,'
      + ' jamais le vôtre',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.conversation(id), testid: TESTID_CSM.conversationJoindre(id) }),
  },
  conversation_repondre: {
    quoi: 'la barre de réponse d’une conversation de l’Inbox : un geste de la personne, jamais le vôtre',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.conversation(id), testid: TESTID_CSM.conversationRepondre(id) }),
  },
  // Essai 426 : sans lui, le CSM disait qu'aucun bouton de l'Inbox n'envoie un modèle, ce bouton sous les yeux de la personne.
  conversation_modele: {
    quoi: 'le bouton « Envoyer un template » d’une conversation de l’Inbox, qui écrit à un contact muet depuis plus de 24 heures :'
      + ' un geste de la personne, quand elle veut choisir et envoyer le modèle elle-même',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.conversation(id), testid: TESTID_CSM.conversationModele(id) }),
  },
  // Les boutons des exclusions de la famille des campagnes (`BOUTONS_DES_EXCLUSIONS`, `src/csm/console/cibles.ts`) : des
  // gestes de la personne, que le refus de l'outil donne au CSM, lien compris.
  campagne_supprimer: {
    quoi: 'le bouton « Supprimer » d’une campagne jamais envoyée, sur sa ligne de la liste des campagnes : un geste de la'
      + ' personne, jamais le vôtre',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.campagne(id), testid: TESTID_CSM.campagneSupprimer(id) }),
  },
  campagne_arreter: {
    quoi: 'le bouton « Arrêter » d’une campagne au fil de l’eau, sur sa ligne de la liste des campagnes : un arrêt'
      + ' définitif, un geste de la personne, jamais le vôtre',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.campagne(id), testid: TESTID_CSM.campagneArreter(id) }),
  },
  segment_supprimer: {
    quoi: 'le bouton « Supprimer » d’un segment enregistré, que la page des contacts applique pour le montrer : un geste'
      + ' de la personne, jamais le vôtre',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.segment(id), testid: TESTID_CSM.segmentSupprimer(id) }),
  },
  etiquette_supprimer: {
    quoi: 'le bouton « Supprimer » d’une étiquette, sur sa ligne de l’écran des étiquettes, par la clé que le refus de'
      + ' `delete_tag` vous donne (jamais son nom) : un geste de la personne, jamais le vôtre',
    cible: (cle: string): CibleConsole => ({ chemin: CHEMIN_CSM.etiquettes, testid: TESTID_CSM.etiquetteSupprimer(cle) }),
  },
  // Un seul type pour les six suppressions de l'agent de Meta : la consigne du modèle liste chaque type.
  agent_meta_supprimer: {
    quoi: 'le bouton « Supprimer » (« Retirer » pour un site) d’une question, d’une consigne, d’un message interactif, d’un site,'
      + ' d’un document ou d’un outil de l’agent de Meta, sur sa ligne, par la clé que le refus de `delete_meta_agent_*` vous'
      + ' donne : un geste de la personne, jamais le vôtre',
    cible: (cle: string): CibleConsole => {
      const coupe = cle.indexOf('_');
      const genre = cle.slice(0, Math.max(coupe, 0));
      const id = cle.slice(coupe + 1);
      return Object.hasOwn(GENRES_AGENT_META, genre) && id !== ''
        ? { chemin: agentMeta(GENRES_AGENT_META[genre as GenreAgentMeta]), testid: TESTID_CSM.mbaSupprimer(genre as GenreAgentMeta, id) }
        : { chemin: agentMeta('apercu'), testid: null };
    },
  },
  hubspot_automation_supprimer: {
    quoi: 'le bouton « Supprimer » d’une automation HubSpot, sur sa ligne de Scénario > Automation > HubSpot : un geste de la'
      + ' personne, jamais le vôtre',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.automationsHubspot, testid: TESTID_CSM.hubspotAutomationSupprimer(id) }),
  },
  // Un seul type pour toutes les suppressions des objets de l'espace (lot 11, puis 2026-12-24) : la consigne liste chaque type.
  objet_supprimer: {
    quoi: 'le bouton qui supprime, efface ou révoque un objet de l’espace (un scénario, un template, un agent IA, une clé d’API, un'
      + ' membre, un contact…), sur sa ligne, par la clé que le refus de l’outil `delete_*`, `erase_*`, `revoke_*` ou `remove_member`'
      + ' vous donne : un geste de la personne, jamais le vôtre',
    cible: (cle: string): CibleConsole => cibleParGenre(SUPPRIMER, cle),
  },
  reglage_reserve: {
    quoi: 'le bouton ou le champ d’un réglage réservé à la personne (le nom, le rôle ou l’accès d’un membre, le secret d’un webhook,'
      + ' une boîte d’envoi), par la clé que le refus de l’outil vous donne : un geste de la personne, jamais le vôtre',
    cible: (cle: string): CibleConsole => cibleParGenre(RESERVES, cle),
  },
  integration: {
    quoi: 'la carte d’un outil dans Tools > Intégrations, dépliée, par sa clé (' + CLES_INTEGRATIONS.map((c) => `\`${c}\``).join(', ') + ')',
    cible: (cle: string): CibleConsole => ((CLES_INTEGRATIONS as readonly string[]).includes(cle)
      ? { chemin: integration(cle as CleIntegration), testid: `${VOLET}${cle}` }
      : { chemin: ecranDeLaCarte('integrations'), testid: null }),
  },
  integration_debrancher: {
    quoi: 'le bouton qui débranche un outil, par sa clé : « Débrancher » sur la carte de `shopify`, `woocommerce` ou `klaviyo` ;'
      + ' pour `hubspot`, l’interrupteur de l’Accueil, qui propose « Déconnexion complète » ; pour `numero`, « Déconnecter le'
      + ' numéro », et pour `chaine` ou `rcs`, l’interrupteur du canal, sur l’Accueil : un geste de la personne, jamais le vôtre',
    cible: (cle: string): CibleConsole => (Object.hasOwn(DEBRANCHER, cle) ? DEBRANCHER[cle]! : { chemin: ecranDeLaCarte('integrations'), testid: null }),
  },
  creation: {
    quoi: 'l’encadré où la personne crée ou branche elle-même ce que vous ne créez ni ne branchez, par sa clé : `webhook_sortant`'
      + ' (« Nouvelle adresse », Webhooks sortants), `cle_api` (« Nouvelle clé », Clés d’API), `membre` (« Inviter un membre »,'
      + ' Compte et équipe), `serveur_mcp` (« Déclarer un serveur MCP », Connecteurs MCP), `shopify`, `woocommerce`, `klaviyo` ou'
      + ' `hubspot` (leur carte, Tools > Intégrations), `rcs` (Canal RCS, sur l’Accueil), `chaine` (Chaîne) : un geste de la'
      + ' personne, jamais le vôtre',
    cible: (cle: string): CibleConsole => (Object.hasOwn(CREER, cle) ? CREER[cle as CreationDeLaPersonne] : { chemin: CHEMIN_CSM.accueil, testid: null }),
  },
  tunnel: {
    quoi: 'une question de la page « Connecter WhatsApp », une de ses réponses ou un bouton de sa suite, par sa clé de zone'
      + ' (pas un uuid) : l’étape que la page vous transmet donne les clés de ce qu’elle affiche',
    cible: (cle: string): CibleConsole => ({
      chemin: CHEMIN_CSM.numero, testid: Object.hasOwn(ZONES_DU_TUNNEL, cle) ? ZONES_DU_TUNNEL[cle]! : null,
    }),
  },
} as const satisfies Readonly<Record<string, { quoi: string; cible: (id: string) => CibleConsole }>>;

export type TypeObjetCsm = keyof typeof OBJETS_CSM;

/**
 * Les objets désignés par une CLÉ (`[A-Za-z0-9_-]`) plutôt que par un uuid : un champ se nomme par sa clé, une zone de la
 * page « Connecter WhatsApp » aussi (4.5), un écran par sa clé de la carte (essai 371), un objet de l'agent de Meta par son
 * genre et l'identifiant de Meta (lot 9 de la parité), un outil à débrancher par son nom (lot 10).
 */
const OBJETS_A_CLE: ReadonlySet<string> = new Set<TypeObjetCsm>([
  'champ', 'tunnel', 'ecran', 'integration', 'etiquette_supprimer', 'agent_meta_supprimer', 'integration_debrancher', 'objet_supprimer', 'reglage_reserve', 'creation',
]);

/** Les objets nommés par une PAIRE d'uuid (`paireDIds`) : l'outil d'un agent, sa ligne et son bouton (essai 371). */
const OBJETS_A_PAIRE: ReadonlySet<string> = new Set<TypeObjetCsm>(['agent_outil', 'agent_outil_activer']);

/**
 * Les objets qui vivent sur le CHEMIN de leur écran, pas à une adresse précise : une zone de la page « Connecter
 * WhatsApp » (ses réponses sont tenues par la page, la rouvrir pour une autre requête les perdrait, 4.5), et l'entrée
 * d'un écran dans le menu (présente sur toutes ses vues, le système déplié d'un `?source=` compris).
 */
const OBJETS_SUR_LE_CHEMIN: ReadonlySet<string> = new Set<TypeObjetCsm>(['tunnel', 'ecran']);

/**
 * Les objets qui désignent un GESTE de la personne (un champ à remplir, un bouton à cliquer), comme les repères : un message
 * neuf du CSM ouvre d'office le premier de ses liens de geste avant toute autre mention (4.4 f, Julien : « être précis,
 * particulièrement si tu demandes au client de faire des trucs »).
 */
const OBJETS_GESTES: ReadonlySet<string> = new Set<TypeObjetCsm>([
  'connecteur_cle', 'connecteur_cle_enregistrer', 'connecteur_activer', 'appel_essayer', 'appel_valeurs', 'appel_enregistrer',
  'agent_outil_activer', 'campagne_supprimer', 'campagne_arreter', 'segment_supprimer', 'etiquette_supprimer',
  'agent_meta_supprimer', 'hubspot_automation_supprimer', 'integration_debrancher', 'objet_supprimer', 'reglage_reserve', 'creation',
  'conversation_joindre', 'conversation_repondre', 'conversation_modele',
]);

/** Les objets d'un appel : un lien vers l'un d'eux dans le dernier message du CSM lui fait attendre son essai (4.4 f). */
const OBJETS_DE_L_APPEL = ['appel', 'appel_essayer', 'appel_valeurs', 'appel_enregistrer'] as const satisfies readonly TypeObjetCsm[];

/** Une zone que le panneau sait entourer : sa page (`null` : celle qui est ouverte), son élément, et si c'est un objet. */
export interface ZoneCsm {
  chemin: string | null;
  testid: string;
  /** Un objet vit à une adresse PRÉCISE (sa requête comprise) ; une zone, sur le chemin de son écran. */
  objet: boolean;
}

const CLE_OBJET = /^objet:([a-z]+(?:_[a-z]+)*):(.+)$/;

/**
 * La zone d'une clé de lien du texte du CSM : un repère (`choisir_repondeur`, `web/lib/partage/reperes-csm.ts`) ou un
 * objet (`objet:agent:<uuid>`), ou `undefined` (une clé inconnue, un type inconnu, un identifiant qui n'est pas un uuid :
 * le libellé reste du texte).
 */
export function zoneCsm(cle: string): ZoneCsm | undefined {
  const m = CLE_OBJET.exec(cle);
  if (m !== null) {
    const type = m[1]!;
    const id = m[2]!;
    if (!Object.hasOwn(OBJETS_CSM, type)) return undefined;
    const valide = OBJETS_A_PAIRE.has(type) ? paireDIds(id) !== null : OBJETS_A_CLE.has(type) ? estCleSure(id) : estIdCsm(id);
    if (!valide) return undefined;
    const c = OBJETS_CSM[type as TypeObjetCsm].cible(id);
    // 🔴 Une zone de la page « Connecter WhatsApp » vit sur le CHEMIN de la page, pas à une adresse précise (4.5) : ses
    // réponses sont tenues par la page, et la rouvrir pour une requête différente (`?pro=recu`) les perdrait toutes. Une
    // entrée du menu aussi (essai 371) : elle s'entoure sur la vue où l'on est, sans la quitter.
    return c.testid === null ? undefined : { chemin: c.chemin, testid: c.testid, objet: !OBJETS_SUR_LE_CHEMIN.has(type) };
  }
  const r = repereCsm(cle);
  return r === undefined ? undefined : { chemin: r.chemin, testid: r.testid, objet: false };
}

/** La clé d'un lien (un repère, ou un objet) désigne-t-elle un geste de la personne plutôt qu'une simple mention ? */
export function estUnGeste(cle: string): boolean {
  const m = CLE_OBJET.exec(cle);
  if (m === null) return repereCsm(cle) !== undefined;
  // Une zone de la page du numéro : une réponse ou un bouton est un geste, la question elle-même une mention (4.5).
  if (m[1] === 'tunnel') return estUnGesteDuTunnel(m[2]!);
  return OBJETS_GESTES.has(m[1]!);
}

/**
 * 🔴 UNE SIMPLE MENTION QUI NE S'OUVRE PAS D'ELLE-MÊME (essais 406 et 413) : les liens qu'un message neuf ouvrirait d'office
 * (`liensAOuvrir`), quand aucun n'est un geste. Deux cas, où le lien reste cliquable et l'écran ne bouge pas :
 * - le CSM a déjà montré ce qu'il a fait depuis la dernière entrée de la personne (`aDejaMontre`) : l'entrée du menu ou la
 *   définition d'un champ nommée dans son résumé prenait le cadre de la ligne qu'il venait d'écrire, ou changeait d'écran ;
 * - il en nomme plusieurs contacts (« laquelle est votre fiche ? ») : en ouvrir une choisirait à la place de la personne.
 * Une zone de la page « Connecter WhatsApp » n'en est jamais une : elle EST l'étape où la personne se trouve (4.5).
 */
export function mentionSansOuverture(cles: readonly string[], fil: readonly EntreeLue[], demande: (cle: string) => boolean): boolean {
  if (cles.length === 0 || cles.some((c) => demande(c) || c.startsWith('objet:tunnel:'))) return false;
  return aDejaMontre(fil) || new Set(cles.filter((c) => c.startsWith('objet:contact:'))).size > 1;
}

const ZONE_DU_TUNNEL_LIEE = /^objet:tunnel:(.+)$/;

/**
 * Le bloc qu'un message entoure quand il lie des alternatives de la page « Connecter WhatsApp » (deux réponses d'une même
 * question, les deux rangées du paiement) : `objet:tunnel:<bloc>` et le rang du premier de ces liens, ou `null`
 * (relecture de la 4.5 : entourer la première réponse choisirait pour la personne).
 */
export function blocDuMessage(cles: readonly string[]): { cle: string; rang: number } | null {
  const b = blocDesAlternatives(cles.map((c) => ZONE_DU_TUNNEL_LIEE.exec(c)?.[1] ?? null));
  return b === null ? null : { cle: `objet:tunnel:${b.bloc}`, rang: b.rang };
}

/**
 * Le texte du CSM lie-t-il CET appel (lui, son « Essayer », ses valeurs d'essai, son enregistrement) ? C'est la condition
 * pour que son essai lui soit transmis (4.4 f), au panneau comme à la route : un essai qu'il n'a pas demandé ne lui coûte rien.
 */
export function lieLAppel(texte: string, requeteId: string): boolean {
  if (!estIdCsm(requeteId)) return false;
  return OBJETS_DE_L_APPEL.some((type) => texte.includes(`](objet:${type}:${requeteId})`));
}

/**
 * Le CSM a-t-il demandé l'essai de cet appel ? Un de ses textes depuis la dernière entrée de la personne le lie
 * (`depuisLaPersonne`, 4.5 : avant, seul son dernier texte comptait). La même règle au panneau et à la route.
 */
export function demandeLEssai(fil: readonly EntreeLue[], requeteId: string): boolean {
  return depuisLaPersonne(fil).textes.some((t) => lieLAppel(t, requeteId));
}

/**
 * Le bouton du panneau du CSM qui dépose un fichier du poste dans la médiathèque (parité des deux CSM, lot 6) : le panneau
 * l'affiche, la méthode de la console le nomme au CSM, du même texte.
 */
export const LIBELLE_AJOUT_MEDIATHEQUE = { fr: 'Ajouter un document à la médiathèque', en: 'Add a document to the media library' } as const;

/** Le clic de la personne qu'une transmission désigne : le bouton d'une page du oui, ou le « Publier » d'un scénario. */
/**
 * Pourquoi la page du oui a refusé un clic (le `code` de son refus, `src/mise-en-ligne/mise-en-ligne.ts`) : le CSM le lit
 * pour dire quoi faire (préparer de nouveau, donner le dernier bouton, attendre Meta, recliquer). `autre` : un code
 * inconnu de cette console.
 */
export const REFUS_DU_OUI = ['expiree', 'remplacee', 'modifiee', 'impossible', 'indisponible', 'modele_en_validation', 'autre'] as const;
export type RefusDuOui = (typeof REFUS_DU_OUI)[number];

/**
 * Le clic de la personne qu'une transmission désigne : le bouton d'une page du oui (et, s'il a été refusé, pourquoi), ou le
 * « Publier » d'un scénario.
 */
export type GesteDeOui = { go_live: string; refus?: RefusDuOui } | { scenario: string };

/** Une entrée du fil, réduite à ce que la règle du clic lit (la vue du panneau comme le fil en base). */
export interface EntreeDuOui {
  role: string;
  outil?: string;
  etat?: string;
  erreur?: boolean;
  emmener?: string | null;
  go_live?: string | null;
  le?: string;
}

/**
 * 🔴 LE CLIC QUE LE CSM ATTEND (parité des deux CSM, lot 6, Julien à l'essai 401 : « j'ai appuyé sur Publier les
 * modifications et le CSM aurait dû avancer ») : le bouton qu'un outil a préparé DANS CETTE SÉANCE (réussi, son `go_live`
 * gardé sur sa ligne), son identifiant et l'instant de sa préparation, ou `null`. Pour le « Publier » de l'éditeur d'un
 * scénario, la dernière publication de ce scénario seul que le CSM a préparée, l'éditeur ouvert par elle. 🔴 UN CLIC
 * N'ENTRE QU'UNE FOIS : plus rien n'est attendu dès qu'une entrée `oui` qui a abouti (ou s'est arrêtée sur un refus d'une
 * action) porte ce bouton, quel que soit le chemin du clic (la page du oui, ou l'éditeur pour la même publication). Un clic
 * que la page a REFUSÉ (`refuse` : rien n'est parti) ne ferme rien : le même bouton peut resservir (un service
 * indisponible, un modèle encore chez Meta). Un bouton préparé ailleurs (Claude Code, un e-mail du suivi) n'est jamais
 * attendu. La même règle au panneau et à la route.
 */
export function ouiAttendu(fil: readonly EntreeDuOui[], geste: GesteDeOui): { go_live: string; le: string } | null {
  const editeur = 'scenario' in geste ? CHEMIN_CSM.scenarioOuvert(geste.scenario) : null;
  let prepare: { go_live: string; le: string } | null = null;
  for (let i = fil.length - 1; i >= 0 && prepare === null; i--) {
    const e = fil[i]!;
    if (e.role !== 'outil' || e.etat !== 'fait' || e.erreur === true || typeof e.go_live !== 'string') continue;
    if ('go_live' in geste ? e.go_live === geste.go_live : e.outil === 'propose_go_live' && e.emmener === editeur) {
      prepare = { go_live: e.go_live, le: e.le ?? '' };
    }
  }
  if (prepare === null) return null;
  const oui = prepare.go_live;
  return fil.some((e) => e.role === 'oui' && e.go_live === oui && e.etat !== 'refuse') ? null : prepare;
}
