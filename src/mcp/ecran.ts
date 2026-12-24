import { config } from '../config';

/**
 * L'ÉCRAN DE CE QU'UN OUTIL VIENT DE FAIRE (lot 1 du CSM virtuel, B0b, plan
 * `docs/superpowers/plans/2026-11-24-csm-lot1-b0-contrats.md`).
 *
 * Un agent qui configure un espace emmène le client sur ce qu'il vient de créer : la fiche de l'agent, le scénario, la
 * conversation. Chaque outil d'écriture déclare son écran (`OutilMcp.ecran`), et le serveur l'ajoute au résultat. Le
 * client doit pouvoir y retoucher seul la fois suivante : c'est l'objet du cadrage, son autonomie et pas sa dépendance.
 *
 * 🔴 UN CHEMIN DE LA CONSOLE, JAMAIS UNE ADRESSE : la base est `APP_URL`, celle des liens d'e-mail (des pages du front),
 * posée au rendu par `adresseEcran`. Un écran qui n'a pas d'accès direct à l'objet donne sa liste, jamais une page qui
 * n'existe pas : `tests/mcp-ecran.test.ts` relie chaque liste à un dossier de `web/app`.
 */

/** Un identifiant lisible, encodé pour l'adresse, ou `null`. */
const ident = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? encodeURIComponent(v.trim()) : null);

/** Les listes de la console, quand l'objet n'a pas d'écran à lui (ou que l'outil ne le connaît pas). */
export const LISTES = {
  /** L'Accueil, où vit la carte « Qui répond au client » (`set_default_responder`). */
  accueil: '/accueil',
  agents: '/agents',
  /** L'agent de Meta et ses onglets (lot 7 du CSM, livraison 7.1) : `ECRANS.agentMeta` y ouvre le bon. */
  agentMeta: '/mba/parametres',
  campagnes: '/campaigns',
  champs: '/fields',
  cles: '/developers/keys',
  /** Mon compte : les préférences d'e-mails de la personne (B10, livraison 6b). */
  compte: '/compte',
  /** Compte & équipe : le nom de l'espace et ses membres (B10, livraison 6b). */
  equipe: '/admin',
  /** Tools > Connecteurs API : les systèmes que les agents appellent, où la personne colle une clé (B10, livraison 4a). */
  connecteurs: '/connecteurs',
  /** Tools > Connecteurs MCP : les serveurs MCP des agents et leurs outils importés (B10, livraison 4c). */
  connecteursMcp: '/connecteurs-mcp',
  contacts: '/contacts',
  /** Contenu > Étiquettes (lot 1 du CSM virtuel, B10). */
  etiquettes: '/tags',
  inbox: '/inbox',
  integrations: '/integrations',
  messagesShopify: '/automations/shopify',
  /** Scénario > Automation > HubSpot : les automations HubSpot (lot 7 du CSM, livraison 7.9). */
  automationsHubspot: '/automations/hubspot',
  /** Scénario > Automation > WooCommerce : l'attestation et les deux messages de commande. */
  automationsWoocommerce: '/automations/woocommerce',
  /** La bibliothèque des messages RCS (lot 7 du CSM, livraison 7.6). */
  messagesRcs: '/rcs-messages',
  modeles: '/templates',
  numero: '/connecter-whatsapp',
  offre: '/offre',
  parametres: '/parametres',
  scenarios: '/workflows',
  /** Sécurité > IA (l'annonce d'IA) ; la promesse de transfert se règle par agent depuis 0330 (outil « Passer la main »). */
  securiteIa: '/securite/ia',
  /** Sécurité > Consentement, où vit l'appel prévenu à chaque désabonnement (`set_optout_push`). */
  consentement: '/securite/consentement',
  webhooks: '/developers/evenements',
  /** Tools > Webhooks : les webhooks ENTRANTS, qu'un outil tiers appelle (B10, livraison 7a). */
  webhooksEntrants: '/webhooks',
  /** Tools > E-mail SMTP : les boîtes d'envoi du bloc « Envoi de mail » (B10, livraison 7b). */
  boitesEmail: '/settings/email',
  /** Contenu > Modèles d'e-mail (B10, livraison 7b). */
  modelesEmail: '/email-templates',
  /** Contenu > Formulaires : les formulaires WhatsApp (B10, livraison 7c). */
  formulaires: '/flows',
  /** Scénario > Automation > Autres : les automations qui lancent un scénario sur un événement (B10, livraison 7d). */
  automations: '/automations',
  widgets: '/widgets',
  /** Paramètres > Médias : la médiathèque des scénarios et du RCS (B10, livraison 7e-2). */
  medias: '/parametres/medias',
  /** Le menu Chaîne : la chaîne WhatsApp, ses liens et ses posts (lot 7 du CSM, livraison 7.11). */
  chaine: '/chaine',
  /** Analytics > Mes tableaux : les tableaux enregistrés d'un scénario (lot 7 du CSM, livraison 7.12). */
  tableaux: '/dashboard/tableaux',
  /** Le menu Publicités : les pubs Click-to-WhatsApp et leurs brouillons (lot 7 du CSM, livraison 7.14). */
  publicites: '/publicites',
} as const;

/**
 * Les écrans qui ouvrent un objet précis, d'après les paramètres que lisent leurs pages. ⚠️ Un outil sur un contact renvoie
 * à la liste : la page des contacts n'ouvre une fiche que par `?contact=` (parité des deux CSM, lot 7), que seul le CSM de
 * la console emploie (`CHEMIN_CSM.contact`) ; un lien `/contacts?c=` ouvre la liste.
 */
export const ECRANS = {
  /** `perimetre` : l'onglet « Périmètre et garde-fous », où le contact inconnu s'ouvre (B10, livraison 7g-2). */
  agent: (agentId: unknown, onglet?: 'connaissance' | 'outils' | 'perimetre'): string => {
    const a = ident(agentId);
    return a === null ? LISTES.agents : `/agents?id=${a}${onglet === undefined ? '' : `&tab=${onglet}`}`;
  },
  /** L'onglet de l'agent de Meta que lit sa page (`ONGLETS` de `web/app/mba/parametres/page.tsx`). */
  agentMeta: (onglet: 'business' | 'faq' | 'competences' | 'test' | 'messages_interactifs' | 'sites' | 'fichiers' | 'apercu' | 'activation' | 'outils'): string => `${LISTES.agentMeta}?tab=${onglet}`,
  conversation: (conversationId: unknown): string => {
    const c = ident(conversationId);
    return c === null ? LISTES.inbox : `/inbox?c=${c}`;
  },
  scenario: (scenarioId: unknown): string => {
    const s = ident(scenarioId);
    return s === null ? LISTES.scenarios : `/workflows?open=${s}`;
  },
  /** La page du oui de mise en ligne (CSM, B2) : le récapitulatif et le bouton qu'un admin clique. */
  miseEnLigne: (id: unknown): string => {
    const m = ident(id);
    return m === null ? LISTES.scenarios : `/mise-en-ligne?id=${m}`;
  },
} as const;

/** Lit un champ d'un résultat d'outil (l'objet rendu à l'agent), sans rien supposer de sa forme. */
export function lire(resultat: unknown, ...chemin: readonly string[]): unknown {
  let v: unknown = resultat;
  for (const cle of chemin) {
    if (typeof v !== 'object' || v === null || !Object.hasOwn(v, cle)) return undefined;
    v = (v as Record<string, unknown>)[cle];
  }
  return v;
}

/** L'adresse complète d'un écran de la console. */
export const adresseEcran = (chemin: string): string => `${config.APP_URL.replace(/\/+$/, '')}${chemin}`;

/** Le même écran, dans CET espace : la page y entre d'abord (`web/app/ouvrir`). `agence` : l'espace de l'agence, où l'écran sait revenir. */
export const lienDansLEspace = (agence: string, espace: string, chemin: string): string =>
  adresseEcran(`/ouvrir?${new URLSearchParams({ e: espace, de: agence, vers: chemin }).toString()}`);

/** Les pages qui demandent une session. Toute autre adresse à nous porte son propre jeton, et part telle quelle. */
const PAGES_DE_SESSION: ReadonlySet<string> = new Set([...Object.values(LISTES), '/mise-en-ligne', '/clients', '/agence', '/support', '/dashboard'].map((c) => c.split(/[/?]/)[1]!));

/** Un texte d'outil dont chaque lien d'écran s'ouvre dans CET espace. */
export function liensDansLEspace(texte: string, agence: string, espace: string): string {
  const base = adresseEcran('/');
  if (!texte.includes(base)) return texte;
  const motif = new RegExp(`${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^\\s"'\\\\<>()]*`, 'g');
  return texte.replace(motif, (adresse) => {
    const fin = /[.,;:!?»]*$/.exec(adresse)![0];
    const chemin = adresse.slice(base.length - 1, adresse.length - fin.length);
    return PAGES_DE_SESSION.has(chemin.split(/[/?#]/)[1]!) ? lienDansLEspace(agence, espace, chemin) + fin : adresse;
  });
}
