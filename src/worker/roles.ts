import { FILES_NOTIFIEES, type BASE_QUEUES } from '../queue/names';
import type { OptionsTache, RegistreDeTaches } from './taches';

/**
 * LES DEUX RÔLES DU WORKER (plan `docs/superpowers/plans/2026-10-02-deux-workers-et-banc-deux-api.md`).
 *
 * Ce n'est PAS un microservice : le même programme, la même image, le même schéma, le même pg-boss, lancé
 * avec deux responsabilités. Ce qu'on achète est l'ISOLATION, pas du débit : un appel LLM lent, un parsing
 * lourd ou un redémarrage de l'analyse ne doit pas retarder les messages entrants et les campagnes.
 *
 * 🔴 `all` EST LE DÉFAUT, ET IL REPRODUIT EXACTEMENT LE COMPORTEMENT D'AUJOURD'HUI. Un déploiement qui ne
 * pose pas `WORKER_ROLE` ne change rien, ce qui permet de livrer le code puis de découper en deux temps,
 * plutôt que de faire les deux le même soir.
 */
export type RoleWorker = 'principal' | 'analyse' | 'all';

/**
 * À qui appartient une file ou une minuterie.
 *
 * 🔴 `tous` N'EST PAS UNE FACILITÉ, C'EST UNE NÉCESSITÉ, et l'oublier serait pire que de ne pas découper.
 * Une minuterie d’INFRASTRUCTURE DU PROCESSUS (son heartbeat, les attentes de SON pool) decrit le processus
 * qui la porte : la donner a un seul role laisserait l’autre sans battement. C’est le seul cas ou `tous`
 * est juste.
 *
 * 🔴 MAIS `tous` NE SUFFIT PAS AUJOURD’HUI, ET C’EST UN BLOQUEUR DE DEPLOIEMENT DU DECOUPAGE (mesure le
 * 2026-10-03). `worker_heartbeat` est une ligne UNIQUE, `id = 'worker'` ECRIT EN DUR
 * (`src/ops/heartbeat-store.pg.ts`) : deux roles l’ecriraient tous les deux, le survivant rafraichirait la
 * ligne du mort, et `/ops` la lirait vivante. Le decoupage rendrait donc la surveillance STRICTEMENT PIRE
 * qu’aujourd’hui, ou un worker unique et une ligne unique sont honnetes. Il faut CLEFER le battement par
 * role (migration), le lire par role dans `/ops` et alerter par role, AVANT de lancer deux services.
 */
export type Appartenance = 'principal' | 'analyse' | 'tous';

type NomDeFile = (typeof BASE_QUEUES)[number];

/**
 * 🔴 LA RÈGLE DE PARTAGE EST « PAR DÉFAUT `principal` », ET `analyse` DOIT JUSTIFIER CHAQUE PRISE. Entre les
 * deux erreurs possibles, une seule se rattrape : laisser une analyse sur le principal coûte de la latence
 * d'analyse, que personne n'attend ; déplacer par erreur un chemin du produit coûte un message en retard.
 */
export const FILES_PAR_ROLE: Record<NomDeFile, Appartenance> = {
  // Ce que la production emprunte maintenant : un client attend derrière.
  webhook: 'principal',
  'webhook-status': 'principal',
  'campaign-run': 'principal',
  'automation-event': 'principal',
  'agent-turn': 'principal',
  'optout-poussee': 'principal',
  // Le désabonnement WhatsApp vers HubSpot (2026-11-12), à côté de la poussée du refus vers le système du client.
  'hubspot-stop': 'principal',
  'signaux-batch': 'principal',
  // Le second adaptateur des signaux (intégration Klaviyo, lot C) : le travail de Batch, vers un autre outil.
  'signaux-klaviyo': 'principal',
  // Les webhooks sortants (lot 12) : l'application d'un client attend derrière.
  'evenements-distribution': 'principal',
  'evenements-envoi': 'principal',
  // Les e-mails du produit (lot 7) : une alerte de crédit ou de numéro attend derrière.
  'emails-produit': 'principal',
  // Les conversions de nos publicités envoyées à Meta (pixel, lot 2) : à côté des e-mails, rien d'analytique.
  'conversions-meta': 'principal',
  // L'issue d'un événement envoyé à l'agent de Meta (2026-11-10) : un client attend la réponse derrière.
  'agent-evenement-issue': 'principal',
  // Le retrait de la liste de l'agent de Meta 2 minutes après un STOP (2026-11-26) : à côté de l'issue des événements.
  'mba-retrait-stop': 'principal',
  // Les messages reçus par la filière application (2026-10-22) : un client attend la réponse derrière.
  'application-entrant': 'principal',
  // Les messages écrits sur un site (chat du site, lot 2) : le visiteur attend devant le panneau.
  'chat-site-entrant': 'principal',
  // Les premiers messages de la filière application (2026-10-23) : une commande payée, un panier, attendent derrière.
  'application-premier-message': 'principal',
  // Le ménage des templates de bloc remplacés dans une automation : un appel à Meta par template, rare.
  'shopify-oubli-modele': 'principal',
  'shopify-preuve-utm': 'principal',
  // La fiche née d'un envoi Shopify, supprimée au premier 131026 (segments Shopify, lot 2a) : la limite de contacts attend.
  'shopify-sans-whatsapp': 'principal',
  // La finalisation d'un branchement WooCommerce (lot 1, 2026-12-05) : le marchand vient de cliquer « Approuver » et
  // attend sa boutique branchée ; un job par branchement, quelques appels à sa boutique.
  'woocommerce-branchement': 'principal',
  // Le passage à l'équipe poussé à HubSpot (2026-10-23) : un client attend un humain derrière, pas une analyse.
  'push-handoff': 'principal',
  // L'analyse et ce qu'elle alimente : personne n'attend derrière, et c'est ce qui appelle les modèles.
  'analyze-conversation': 'analyse',
  // Le rattrapage des commandes Shopify (segments Shopify, lot 5) : des passages de deux minutes qui appellent Shopify
  // page après page ; personne n'attend derrière, et un passage lent ne doit pas retarder un message entrant.
  'shopify-reprise': 'analyse',
  'woocommerce-reprise': 'analyse',
  // La lecture des collections des produits achetés (segments Shopify, lot 6a) : des lots de produits lus chez Shopify,
  // personne n'attend derrière, et un lot lent ne doit pas retarder un message entrant.
  'shopify-collections': 'analyse',
  // La synchronisation des étiquettes Shopify (segments Shopify, lot 6b) : des lots de clients lus chez Shopify, personne
  // n'attend derrière, et un lot lent ne doit pas retarder un message entrant.
  'shopify-etiquettes': 'analyse',
  // La poussée d'un segment en audience Meta (2026-12-01) : des paquets de 10 000 empreintes envoyés à Meta l'un
  // après l'autre, exactement la famille de `shopify-reprise`. Personne n'attend derrière, et un paquet lent ne doit
  // pas retarder un message entrant.
  'audience-push': 'analyse',
  // La synchronisation des segments Klaviyo (intégration Klaviyo, lot B) : des pages de profils lues chez Klaviyo, personne
  // n'attend derrière, et une page lente ne doit pas retarder un message entrant.
  'klaviyo-segments': 'analyse',
  // Les écritures dans Google Sheets (intégration Google Sheets) : des appels à Google, une ligne à la fois par Sheet ;
  // personne n'attend derrière, et une Sheet lente ne doit pas retarder un message entrant.
  'google-sheets': 'analyse',
  'push-analysis': 'analyse',
  'hubspot-catchup': 'analyse',
};

/**
 * Les minuteries, par leur nom exact passé à `taches.programmer`.
 *
 * 🔴 `agregats-analyse` RESTE SUR LE PRINCIPAL, CONTRE CE QUE L'AUDIT DU 2026-10-02 PROPOSAIT, et c'est le
 * point le plus important de ce fichier. `agregats-analyse` et `retention-conversations` se parlent par un
 * DRAPEAU EN MÉMOIRE (`agregatsAJour`, initialisé à `false`) : la purge renonce tant que les agrégats ne sont
 * pas à jour. Les séparer en deux processus mettrait ce drapeau dans deux espaces mémoire distincts, celui du
 * principal resterait `false` pour toujours, et **la purge RGPD s'arrêterait définitivement, en silence** :
 * l'alerte existante surveille l'ÉCHEC des agrégats, pas l'ABSENCE de purge. Les deux restent donc ensemble.
 * Le jour où l'analyse devra vraiment les porter, ce drapeau devra d'abord devenir un fait partagé, en base.
 */
export const TACHES_PAR_ROLE: Record<string, Appartenance> = {
  // Infrastructure du processus : chaque rôle décrit le sien (voir `Appartenance`).
  heartbeat: 'tous',
  'pool-attentes': 'tous',
  // L'analyse proprement dite.
  'analyse-conversations': 'analyse',
  'hubspot-rattrapage': 'analyse',
  // Tout le reste : le produit, ses reprises, ses purges, son exploitation.
  'abonnements-numero': 'principal',
  // L'essai sans carte (2026-12-17) : ses e-mails de rappel et de fin, à côté des abonnements.
  'essais-sans-carte': 'principal',
  // Le crédit des agences (0389) : le mois de chacun de leurs clients, débité ou fini.
  'mois-agence': 'principal',
  // L'import de l'historique WhatsApp (2026-12-22) : la demande à Meta tient en 24 heures après la connexion.
  'historique-whatsapp': 'principal',
  // La reprise des numéros fournis qui n'ont jamais servi (plan du 2026-11-18), à côté des abonnements du numéro.
  'numeros-inutilises': 'principal',
  // L'intégration Calendly (plan 2026-12-04-integration-calendly.md) : la surveillance des abonnements et le rattrapage.
  'calendly-surveillance': 'principal',
  // La clôture des tâches HubSpot et la relance (lot 2b de la reprise humaine, 2026-10-26).
  'hubspot-clotures': 'principal',
  // L'Inbox HubSpot : les messages des espaces branchés partent au connecteur (2026-11-06).
  'hubspot-inbox': 'principal',
  // L'e-mail d'aide à la connexion, au texte de l'échec (2026-12-22).
  'aide-connexion-email': 'principal',
  'fini-chez-meta-alerte': 'principal',
  // L'e-mail d'une coexistence coupée par Meta qui tient encore trente minutes après (2026-12-28).
  'coexistence-coupee-email': 'principal',
  // Les adresses laissées à l'inscription sans suite : deux rappels (2026-12-23).
  'inscription-relance': 'principal',
  // La mise en sommeil des comptes de l'application WhatsApp Business (2026-10-22).
  'application-sommeil': 'principal',
  'agregats-analyse': 'principal',
  'retention-conversations': 'principal',
  // Les contacts sans message depuis X jours (2026-12-07) : suspendus par le même drapeau en mémoire que la purge des
  // conversations (`agregatsAJour`), ils restent donc dans le même processus qu'elle et que les agrégats.
  'retention-contacts-inactifs': 'principal',
  'auto-relance-echecs': 'principal',
  'automations-avant-date': 'principal',
  // La relance des invités Calendly qui n'ont pas réservé (pilote Calendly du CSM, lot A), au pas du rappel de date.
  'calendly-relances': 'principal',
  // Le suivi après séance du CSM (lot 6) : le contrôle de J+1 et de J+7 des mises en ligne faites, une seule copie.
  'csm-suivis': 'principal',
  'campagnes-gelees': 'principal',
  'campagnes-programmees': 'principal',
  'campagnes-reprise-plafond': 'principal',
  // Le filet de la reprise du Crédit WhatsApp (tâche 11) : une passe par heure.
  'credit-whatsapp-reprise': 'principal',
  // La régularisation du Crédit WhatsApp sur les volumes de Meta (lot E) : une passe par heure, une seule copie.
  'credit-whatsapp-regularisation': 'principal',
  // Le plafond de sécurité de l'IA des Entreprises (Entreprise illimitée, lot B) : clés remontées, alertes à Julien.
  'plafond-ia-entreprises': 'principal',
  'compteurs-debit': 'principal',
  'consommation-vercel': 'principal',
  'emails-produit-reprise': 'principal',
  // L'entretien des audiences Meta (lot 2) : des appels a Meta par audience, personne n'attend derriere, comme la
  // file qu'il alimente (`audience-push`, role analyse).
  'audiences-entretien': 'analyse',
  'conversions-meta-reprise': 'principal',
  'emails-produit-limites': 'principal',
  // Les plafonds d'appels atteints (2026-12-27) : un e-mail dans les cinq minutes, comme les limites, sur le principal.
  'emails-produit-appels': 'principal',
  'emails-produit-effacement': 'principal',
  'emails-produit-accompagnement': 'principal',
  'files-echec': 'principal',
  'handoff-mba': 'principal',
  'audience-mba': 'principal',
  'idempotence-api': 'principal',
  // Ce qu'un envoi au oui gardait de son destinataire, effacé une fois le bouton expiré (B8, une passe par heure).
  'mises-en-ligne-expurgees': 'principal',
  // La latence des files heure par heure (refonte de /ops, lot 1) : une seule copie la relève.
  'mesures-files': 'principal',
  // Chaque worker relève SA mémoire : sur un seul rôle, l'autre serait sans courbe.
  'memoire-workers': 'tous',
  reclaim: 'principal',
  'reprise-controle': 'principal',
  'retention-evenements-meta': 'principal',
  'retention-generale': 'principal',
  'retention-oauth': 'principal',
  'retention-payloads-webhooks': 'principal',
  'reveil-parcours': 'principal',
  'risque-desengagement': 'principal',
  'shopify-evenements': 'principal',
  // La relecture quotidienne des segments Klaviyo (lot B) : elle enfile, la file `klaviyo-segments` (rôle analyse) lit.
  'klaviyo-relecture': 'principal',
  'statut-numeros': 'principal',
  'suivi-pubs': 'principal',
  'tours-agent-bloques': 'principal',
  'veille-charge': 'principal',
  vectorisation: 'principal',
  'webhooks-muets': 'principal',
};

/** Ce rôle porte-t-il ce qui appartient à `a` ? */
export function assume(role: RoleWorker, a: Appartenance): boolean {
  return role === 'all' || a === 'tous' || a === role;
}

/**
 * Le registre de tâches du rôle : il ne programme que ce qui lui appartient.
 *
 * 🔴 UN SEUL POINT DE PASSAGE, ET C'EST TOUT L'INTÉRÊT. Filtrer aux 27 appels de `programmer` ferait 27
 * endroits où l'oublier, et la 28e minuterie ajoutée demain ne l'aurait pas. ⚠️ Une minuterie INCONNUE de la
 * table LÈVE au lieu d'être ignorée : un nom qu'on n'a pas rangé est une décision qu'on n'a pas prise, et le
 * silence la trancherait au hasard du rôle qui tourne.
 */
export function tachesDuRole(registre: RegistreDeTaches, role: RoleWorker): RegistreDeTaches {
  return {
    programmer(nom: string, intervalMs: number, passe: () => void | number | Promise<void | number>, options?: OptionsTache): void {
      if (!minuterieDuRole(nom, role)) return;
      registre.programmer(nom, intervalMs, passe, options);
    },
    arreterTout: () => registre.arreterTout(),
    noms: () => registre.noms(),
  };
}

/** Ce rôle consomme-t-il cette file ? Même exigence que ci-dessus : une file inconnue lève. */
export function fileDuRole(nom: string, role: RoleWorker): boolean {
  const a = (FILES_PAR_ROLE as Record<string, Appartenance | undefined>)[nom];
  if (a === undefined) throw new Error(`file « ${nom} » sans rôle : la ranger dans FILES_PAR_ROLE (src/worker/roles.ts)`);
  return assume(role, a);
}

/**
 * Ce rôle porte-t-il cette minuterie ? Même exigence que `fileDuRole` : un nom inconnu lève.
 *
 * 🔴 SERT AUSSI À CE QUI TOURNE HORS DU REGISTRE, et c'est la raison de son existence (relecture du 2026-10-03).
 * Le balayage d'agrégats du DÉMARRAGE n'est pas une minuterie, il est appelé une fois avant elle : le filtre de
 * `tachesDuRole` ne l'atteint donc pas, et il tournait aussi dans le rôle `analyse`, en production, où il écrivait
 * un drapeau que personne ne lit. Le garder par le NOM de la minuterie qu'il précède, et non par un rôle écrit en
 * dur, le fait suivre automatiquement le jour où la table la déplace.
 */
export function minuterieDuRole(nom: string, role: RoleWorker): boolean {
  const a = TACHES_PAR_ROLE[nom];
  if (a === undefined) throw new Error(`minuterie « ${nom} » sans rôle : la ranger dans TACHES_PAR_ROLE (src/worker/roles.ts)`);
  return assume(role, a);
}

/**
 * Le nom sous lequel ce processus se signale : les attentes de pool de `/ops` et les alertes Telegram.
 *
 * 🔴 UN NOM PAR RÔLE, sinon les deux workers fusionnent dans la même courbe d'attentes de pool, et le signal
 * « pool saturé » ne dit plus de quel processus il vient : celui de l'analyse, à 3 connexions, saturerait plus
 * souvent que le principal, et on accuserait le chemin chaud. `all` garde `worker`, le nom d'avant.
 */
/**
 * 🔴 QUI SUPERVISE LES FILES : le worker principal (ou l'unique, `all`), pas celui de l'analyse. La supervision de
 * pg-boss couvre TOUTES les files depuis n'importe quel processus (elle rejoue aussi les orphelines de l'analyse), et
 * chaque passage relit la liste entière des files : la doubler sur deux workers doublait cet egress pour rien
 * (relecture du 2026-10-04). Un principal tombé est relancé en quelques secondes (`restart: unless-stopped`).
 */
export function superviseLesFiles(role: RoleWorker): boolean {
  return role !== 'analyse';
}

/**
 * QUI ÉCOUTE LES NOTIFICATIONS : un rôle qui consomme au moins une file réveillée par notification (`FILES_NOTIFIEES`).
 * L'écouteur tient une connexion de session permanente ; celui de l'analyse ne servait à rien, aucune de ses files
 * n'étant notifiée (audit du 2026-10-26). Dérivé des deux tables plutôt qu'écrit par rôle : une file notifiée
 * confiée demain à l'analyse lui rend son écouteur sans qu'on y pense.
 */
export function ecouteLesFiles(role: RoleWorker): boolean {
  return Object.entries(FILES_NOTIFIEES).some(([nom, notifiee]) => notifiee && fileDuRole(nom, role));
}

export function nomDuProcessus(role: RoleWorker): string {
  return role === 'all' ? 'worker' : `worker-${role}`;
}
