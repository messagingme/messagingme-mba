/**
 * LA PARITÉ DES LECTURES : CHAQUE CLÉ DE SA REQUÊTE QU'UNE ROUTE SERVIE PAR UN OUTIL LIT, ET CE QUI LA SERT (lot 1 du CSM
 * virtuel, B10, livraison 8a).
 *
 * 🔴 UNE ROUTE `outil(...)` NE PREND PAS FORCÉMENT LES FILTRES DE SA ROUTE. La parité des adresses dit qu'une route est
 * servie, celle des champs compare le CORPS des écritures : la requête d'une route (`?urgentes=1`, `?traduire=fr`) n'était
 * vue par aucune. `tests/parite-lectures.test.ts` relève, au montage de l'inventaire, chaque clé de `req.query` que le
 * handler lit (`lecturesDeConsole`, la sonde et sa limite dans `tests/parite/inventaire.ts`), et exige ici une entrée pour
 * chacune, sur chaque route ouverte au Pro que la table des adresses donne à un outil, et aucune autre : une clé lue
 * sans décision casse la CI. Une route sans outil (humaine, exclue) n'a rien à déclarer, sa décision vaut pour toute sa
 * requête : elle entre ici le jour où un outil la sert, et ses clés avec elle.
 *
 * Trois décisions :
 * - `outil` : l'outil de la route et ses arguments qui servent la clé, vérifiés dans son code (le test exige qu'ils
 *   existent dans son entrée) ;
 * - `critere` : un critère de la cible des contacts, que tient la parité des critères (`tests/parite/criteres.ts`) ;
 * - `exclue` : pas d'argument, exprès, et pourquoi (pagination d'écran, sondage, tri d'affichage...).
 * 🔴 Le lot 1 est fini (B10, livraison 8e) : aucune clé ne reste `aFaire` (ce que l'outil devait encore prendre, comblé par
 * la 8b), et la forme a quitté le type ; `tests/parite-lectures.test.ts` tient ce que le compilateur ne voit pas. Une clé
 * qu'une route servie apprend à lire prend tout de suite l'argument de son outil, ou son exclusion motivée.
 */

export type DecisionLecture =
  | { readonly outil: string; readonly arguments: readonly string[] }
  | { readonly critere: true }
  | { readonly exclue: string };

const outil = (nom: string, ...args: string[]): DecisionLecture => ({ outil: nom, arguments: args });
const exclue = (raison: string): DecisionLecture => ({ exclue: raison });
const CRITERE: DecisionLecture = { critere: true };

/** La cible des contacts, sous ses noms de requête (`CONTACT_FILTER_QUERY_KEYS`) : la parité des critères la tient. */
const CIBLE_DES_CONTACTS = {
  tags: CRITERE, tagMode: CRITERE, tagsExclude: CRITERE, optIn: CRITERE, phonePrefix: CRITERE, phoneContains: CRITERE,
  nameSearch: CRITERE, joignabilite: CRITERE, risque: CRITERE, fields: CRITERE,
};

/**
 * La période des chiffres (`parseRange`) : les outils la lisent par `du` et `au` (`lirePeriode`, le même `parseRange`),
 * et « les N derniers jours » (`days`) se dit par les deux.
 */
const periode = (nom: string): Readonly<Record<string, DecisionLecture>> => ({
  days: outil(nom, 'du', 'au'), from: outil(nom, 'du'), to: outil(nom, 'au'),
});

export const LECTURES: Readonly<Record<string, Readonly<Record<string, DecisionLecture>>>> = {
  // Les contacts (import) : la cible commune, et la page de la liste.
  'GET /contacts': {
    ...CIBLE_DES_CONTACTS,
    // L'étiquette seule du chemin historique (sans critère avancé) : `tags` la dit, une étiquette ou plusieurs.
    tag: outil('find_contacts', 'tags'),
    limit: outil('find_contacts', 'limit'),
    // Feuilleter au-delà de la première page (B10, livraison 8b), par le même décalage du magasin (`contacts.query`).
    offset: outil('find_contacts', 'offset'),
  },
  'GET /contacts/count': CIBLE_DES_CONTACTS,
  // Les sélecteurs du volet Shopify des contacts (B10, livraison 7f-2) : le même texte cherché, dans les trois listes.
  'GET /contacts/segments/produits': { q: outil('get_shopify_state', 'search') },
  'GET /contacts/segments/collections': { q: outil('get_shopify_state', 'search') },
  'GET /contacts/segments/etiquettes-shopify': { q: outil('get_shopify_state', 'search') },

  // L'Inbox : les dossiers et la loupe de la liste, la traduction du fil.
  'GET /conversations': {
    limit: outil('list_conversations', 'limit'),
    aTraiter: outil('list_conversations', 'a_traiter'),
    // Le point de reprise de la page suivante : le curseur rendu (`next_cursor`) porte ses trois moitiés.
    beforeAt: outil('list_conversations', 'cursor'),
    beforeId: outil('list_conversations', 'cursor'),
    beforeUrgente: outil('list_conversations', 'cursor'),
    id: exclue('le lien « Ouvrir la conversation » du mini-CRM, vers un fil hors de la première page : get_conversation lit une conversation par son identifiant'),
    // Les dossiers, le membre et la loupe (B10, livraison 8b) : les options mêmes du magasin, sous les noms anglais des
    // marques que pose `update_conversation`.
    urgentes: outil('list_conversations', 'urgent'),
    repondues: outil('list_conversations', 'customer_replied'),
    signalees: outil('list_conversations', 'flagged'),
    archivees: outil('list_conversations', 'archived'),
    // Le dossier d'un groupe (lot 3 des groupes de l'Inbox) : l'identifiant que `list_groups` rend.
    groupe: outil('list_conversations', 'group_id'),
    traitees: outil('list_conversations', 'done'),
    enAttente: outil('list_conversations', 'pending'),
    affectee: outil('list_conversations', 'assigned_to'),
    q: outil('list_conversations', 'q'),
  },
  'GET /conversations/:conversationId/messages': {
    afterAt: exclue('sondage : le fil ouvert se rafraîchit toutes les 4 secondes depuis le dernier message affiché ; get_messages rend les plus récents'),
    afterId: exclue('sondage : l’autre moitié du point de reprise du fil ouvert'),
    // La traduction de la page lue (B10, livraison 8b), par l'étape de traduction de la lecture de l'écran, sur le crédit IA.
    traduire: outil('get_messages', 'translate_to'),
  },

  // Les agents IA
  'GET /agents': {
    statut: exclue('pas d’argument, exprès : list_agents rend toujours la liste entière (brouillons, actifs et désactivés), chacun avec son statut ; sans statut=tous, la route ne rend que les actifs, pour le choix d’un agent dans le Builder'),
  },
  'GET /historique': {
    surface: outil('get_settings_history', 'surface'),
    agentId: outil('get_settings_history', 'agent_id'),
    limite: outil('get_settings_history', 'limit'),
  },

  // Les scénarios
  'GET /workflows': {
    // Les trois rayons (B10, livraison 8b), par la fonction de la route (`scenariosDesRayons`).
    rayons: outil('list_scenarios', 'rayons'),
  },

  // Les campagnes
  'GET /campaigns': { archived: outil('list_campaigns', 'archived') },

  // Les modèles : le rattachement des variables d'une langue (B10, livraison 7e-2).
  'GET /templates/:templateName/param-hints': { language: outil('get_template_status', 'language') },

  // Les étiquettes : celle à supprimer passe dans la requête.
  'DELETE /tags': { tag: outil('delete_tag', 'tag') },

  // L'historique d'une agence : la période, et la page suivante.
  'GET /agence/historique': {
    depuis: outil('get_agency_history', 'from'),
    jusqua: outil('get_agency_history', 'to'),
    avantAt: outil('get_agency_history', 'before_at'),
    avantId: outil('get_agency_history', 'before_id'),
  },
  // Ce que ses clients lui ont coûté, sur une période.
  'GET /agence/couts': {
    depuis: outil('get_agency_billing', 'from'), jusqua: outil('get_agency_billing', 'to'),
    avantAt: exclue('lue par le lecteur commun des périodes, sans effet : les coûts se rendent en une fois'),
    avantId: exclue('lue par le lecteur commun des périodes, sans effet : les coûts se rendent en une fois'),
  },

  // Les webhooks sortants : le journal des envois d'une adresse, page par page.
  'GET /evenements/adresses/:adresseId/envois': {
    avant: outil('get_webhook_deliveries', 'before'),
    limite: outil('get_webhook_deliveries', 'limit'),
  },

  // Le journal d'audit et les erreurs (encadrement)
  'GET /audit': {
    limit: outil('get_audit_log', 'limit'),
    q: outil('get_audit_log', 'q'),
    acteur: outil('get_audit_log', 'actor'),
    targetId: outil('get_audit_log', 'target_id'),
    telephone: outil('get_audit_log', 'telephone'),
    // L'export par période (lot J3) : la console relit le journal page après page pour un fichier CSV ; l'outil rend les
    // dernières lignes et ses filtres, Claude n'exporte pas de fichier.
    depuis: exclue('l’export CSV par période de la console ; get_audit_log rend les dernières lignes'),
    jusqua: exclue('l’export CSV par période de la console ; get_audit_log rend les dernières lignes'),
    avantAt: exclue('la page suivante de l’export CSV de la console'),
    avantId: exclue('la page suivante de l’export CSV de la console'),
  },
  'GET /erreurs-livraison': {
    limit: outil('list_delivery_errors', 'limit'),
    q: outil('list_delivery_errors', 'q'),
    telephone: outil('list_delivery_errors', 'telephone'),
    code: outil('list_delivery_errors', 'code'),
  },
  'GET /erreurs-systeme': { limit: outil('list_system_errors', 'limit') },

  // Les chiffres (B10, livraison 7f-1) : la période, et les filtres de chaque tableau.
  'GET /stats': periode('get_message_stats'),
  'GET /stats/templates': periode('get_template_stats'),
  'GET /stats/campaign-funnel': { campaignId: outil('get_campaign_stats', 'campaign_id') },
  'GET /stats/errors': { ...periode('get_error_stats'), templateName: outil('get_error_stats', 'template_name') },
  'GET /stats/errors/:code/contacts': {
    ...periode('list_error_contacts'),
    campaignIds: outil('list_error_contacts', 'campaign_ids'),
    templateNames: outil('list_error_contacts', 'template_names'),
  },
  // La série du coût, filtrée comme le graphe de la console (B10, livraison 8b, `filtreDesListes`) : le reste des chiffres
  // de `get_message_stats` vaut pour tout l'espace, comme à l'écran.
  'GET /stats/cost': {
    ...periode('get_message_stats'),
    campaignIds: outil('get_message_stats', 'campaign_ids'),
    templateNames: outil('get_message_stats', 'template_names'),
  },
  'GET /stats/cost/campaigns': {
    ...periode('get_campaign_stats'),
    archivees: outil('get_campaign_stats', 'include_archived'),
  },
  'GET /stats/cost/messages': periode('get_message_stats'),
  'GET /stats/cost/ia': periode('get_ai_stats'),
  'GET /stats/performance': periode('get_team_performance'),
  'GET /stats/equipe': periode('get_assignment_performance'),
  'GET /stats/ventes': periode('get_revenue_stats'),
  'GET /stats/roi': periode('get_roi_stats'),
  'GET /stats/joignabilite': periode('get_reachability_stats'),
};
