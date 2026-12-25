/**
 * Source unique des noms de files pg-boss (files de base, convention DLQ, cadences), pour que /ops, la création
 * des files et le worker ne divergent pas. `tests/queue-names.test.ts` garde l'invariant.
 */

/**
 * Les files travaillées par le worker. `analyze-conversation` et `push-analysis` ne sont enregistrées que si la
 * fonction est activée, mais la file existe côté /ops même désactivée : on les liste inconditionnellement.
 */
export const BASE_QUEUES = ['webhook', 'webhook-status', 'campaign-run', 'analyze-conversation', 'push-analysis', 'hubspot-catchup', 'push-handoff', 'automation-event', 'agent-turn', 'optout-poussee', 'hubspot-stop', 'signaux-batch', 'evenements-distribution', 'evenements-envoi', 'emails-produit', 'application-entrant', 'shopify-oubli-modele', 'application-premier-message', 'shopify-preuve-utm', 'conversions-meta', 'agent-evenement-issue', 'shopify-sans-whatsapp', 'shopify-reprise', 'shopify-collections', 'shopify-etiquettes', 'mba-retrait-stop', 'audience-push', 'klaviyo-segments', 'signaux-klaviyo', 'google-sheets', 'woocommerce-branchement', 'woocommerce-reprise', 'chat-site-entrant'] as const;

/**
 * Le nom de la DLQ d'une file, défini une seule fois : `PgBossQueue.ensure()` l'importe pour la créer, donc le nom
 * lu par /ops et le nom créé ne peuvent pas diverger.
 */
export function dlqName(queue: string): string {
  return `${queue}-dlq`;
}

/** Chaque file de base plus sa DLQ, pour `PgOpsStore.getQueueLoad`. Le compte se dérive, il ne s'écrit pas. */
export const ALL_QUEUES: string[] = BASE_QUEUES.flatMap((q) => [q, dlqName(q)]);

/**
 * Cadence de sondage par file, en secondes. Le défaut de pg-boss (2 s par file) coûte cher sur un Postgres managé
 * facturé à l'egress : un sondage à vide est du pur surcoût. On règle donc sur la latence utile :
 * - `webhook`, `agent-turn` : un contact attend sa réponse -> 2 s.
 * - `campaign-run` (l'opérateur regarde l'écran), `automation-event` (démarrage de scénario) -> 5 s.
 * - `webhook-status` : les accusés de Meta, qu'aucun contact n'attend (la remise d'un fil à l'agent de Meta, si, d'où
 *   son vidage continu) et qui arrivent en rafale (trois par destinataire) ; sur leur propre file pour ne pas
 *   retarder les entrants -> 30 s.
 * - `analyze-conversation`, `push-analysis`, `hubspot-catchup`, `optout-poussee` (le refus est déjà écrit quand
 *   le job est enfilé), `signaux-batch` : traitements de fond -> 30 s. La promesse « dans la minute » des signaux
 *   de geste tient à leur priorité (`PRIORITE_SIGNAL`), pas à cette cadence.
 * - `evenements-distribution`, `evenements-envoi` (webhooks sortants, lot 12) : l'application d'un client réagit à un
 *   message reçu, parfois pour répondre -> 5 s, et notifiées. Les accusés n'y entrent que pour une adresse qui les a
 *   cochés (décochés par défaut), et partent en priorité basse.
 * - `emails-produit` (lot 7) : une alerte ou un e-mail à un admin ; quelques secondes ne se ressentent pas -> 10 s.
 * - `application-entrant` (filière application, plan 2026-10-22) : un message reçu, le même chemin que `webhook` -> 2 s.
 * - `chat-site-entrant` (chat du site, lot 2) : un message écrit par un visiteur qui regarde le panneau -> 2 s.
 * - `push-handoff` (reprise humaine dans HubSpot, 2026-10-23) : la tâche d'un client qui attend un humain doit arriver
 *   dans HubSpot en moins d'une minute, mais pas à la seconde ; le volume est celui des escalades -> 10 s.
 */
export const QUEUE_POLLING_SECONDS: Record<(typeof BASE_QUEUES)[number], number> = {
  webhook: 2,
  'webhook-status': 30,
  'campaign-run': 5,
  'automation-event': 5,
  'analyze-conversation': 30,
  'push-analysis': 30,
  'hubspot-catchup': 30,
  'push-handoff': 10,
  'agent-turn': 2,
  'optout-poussee': 30,
  'hubspot-stop': 30,
  'signaux-batch': 30,
  'signaux-klaviyo': 30, // le second adaptateur des signaux (intégration Klaviyo, lot C), la cadence de Batch
  'evenements-distribution': 5,
  'evenements-envoi': 5,
  'emails-produit': 10,
  'application-entrant': 2,
  'chat-site-entrant': 2,
  // Le ménage des templates de bloc remplacés dans une automation : un travail différé d'un quart d'heure, personne n'attend.
  'shopify-oubli-modele': 60,
  'shopify-preuve-utm': 60,
  // Les premiers messages de la filière application (2026-10-23) : chacun attend son créneau, espacé d'au moins 30 s ;
  // quelques secondes de plus ne se ressentent pas.
  'application-premier-message': 5,
  // Les conversions de nos publicités envoyées à Meta (pixel, lot 2) : personne n'attend, Meta accepte sept jours.
  'conversions-meta': 60,
  // L'issue d'un événement envoyé à l'agent de Meta (2026-11-10) : relue 20 s après l'envoi, une relance éventuelle
  // fait répondre un client qui attend -> 5 s.
  'agent-evenement-issue': 5,
  // La suppression d'une fiche née d'un envoi Shopify, au premier 131026 (segments Shopify, lot 2a) : personne n'attend,
  // la place revient dans la minute.
  'shopify-sans-whatsapp': 60,
  // Le rattrapage des commandes Shopify (segments Shopify, lot 5) : le marchand vient de cliquer et regarde la carte ;
  // dix secondes avant le premier passage ne se ressentent pas, et les passages suivants partent à leur heure.
  'shopify-reprise': 10,
  'woocommerce-reprise': 10,
  // La lecture des collections des produits achetés (segments Shopify, lot 6a) : enfilée quand le marchand ouvre le volet
  // Shopify des filtres ; dix secondes avant le premier lot ne se ressentent pas, la console dit « lecture en cours ».
  'shopify-collections': 10,
  // La synchronisation des étiquettes Shopify (segments Shopify, lot 6b) : lancée par le marchand (carte, outil) ou par la
  // relecture quotidienne ; dix secondes avant le premier lot ne se ressentent pas, la carte dit « en cours ».
  'shopify-etiquettes': 10,
  // Le retrait de la liste de l'agent de Meta 2 minutes après un STOP (2026-11-26) : personne n'attend, quelques
  // dizaines de secondes de plus ne changent rien.
  'mba-retrait-stop': 30,
  // La poussee d'un segment en audience Meta (2026-12-01) : un job par paquet de 10 000 empreintes, qui se reenfile.
  // Cinq secondes decident donc du DEBIT de la poussee, pas d'une latence ressentie : personne ne regarde l'ecran.
  'audience-push': 5,
  // La synchronisation des segments Klaviyo (intégration Klaviyo, lot B) : lancée par le marchand (branchement, choix des
  // segments, « maintenant ») ou par la relecture quotidienne ; dix secondes avant la première page ne se ressentent pas.
  'klaviyo-segments': 10,
  // Les écritures dans Google Sheets (intégration Google Sheets) : une ligne par passage d'un parcours, que personne ne
  // regarde arriver ; cinq secondes ne se ressentent pas, et le débit de Google (60 par minute et par compte) borne le reste.
  'google-sheets': 5,
  // La finalisation d'un branchement WooCommerce (lot 1, 2026-12-05) : le marchand vient de cliquer « Approuver » et
  // regarde la carte ou Claude Code, qui relit l'état ; rare (un job par branchement) -> 2 s, et notifiée.
  'woocommerce-branchement': 2,
};

/**
 * Files réveillées par LISTEN/NOTIFY, celles dont la latence se ressent.
 *
 * pg-boss émet un `pg_notify` dans la transaction qui insère le job et réveille le worker à l'instant ; sa boucle
 * saute alors son délai, donc une rafale se vide au rythme du traitement et non de l'horloge. La notification
 * passe le pooler Supabase en mode session (port 5432), pas en mode transaction (6543).
 * Les files de fond restent lentes exprès : réveiller les accusés à l'instant laisserait une rafale affamer la
 * réponse à un vrai client. Même règle que `QUEUE_POLLING_SECONDS` : « la latence se ressent-elle ? ».
 */
export const FILES_NOTIFIEES: Record<(typeof BASE_QUEUES)[number], boolean> = {
  webhook: true, // un contact attend sa réponse
  'agent-turn': true, // idem, c'est le même chemin conversationnel
  'campaign-run': true, // l'opérateur vient de cliquer et regarde l'écran
  'automation-event': true, // démarrage de scénario sur mot-clé / tag, chemin conversationnel
  'webhook-status': false, // accusés Meta : un paquet attend la lecture suivante (30 s), puis se vide en continu ; sa concurrence bornée protège les entrants
  'analyze-conversation': false, // traitement de fond
  'push-analysis': false, // traitement de fond
  'hubspot-catchup': false, // traitement de fond
  'push-handoff': false, // la tâche HubSpot d'un passage à l'équipe : dix secondes ne se ressentent pas (2026-10-23)
  'optout-poussee': false, // le refus est deja ecrit ; sa diffusion peut attendre le tour d'horloge
  'hubspot-stop': false, // le consentement est deja ecrit ; la case HubSpot peut attendre le tour d'horloge (2026-11-12)
  'signaux-batch': false, // traitement de fond, et une rafale d'accusés en produit autant : l'espacer protège la base
  'signaux-klaviyo': false, // idem, l'autre adaptateur des signaux (intégration Klaviyo, lot C, 2026-12-04)
  'evenements-distribution': true, // l'application d'un client attend le message reçu (lot 12)
  'evenements-envoi': true, // idem, et un réessai différé n'est pris qu'à son heure (`startAfter`)
  'emails-produit': false, // un e-mail à un admin : personne ne regarde l'horloge à la seconde (lot 7)
  'application-entrant': true, // un message reçu par la filière application : un contact attend sa réponse (plan 2026-10-22)
  'chat-site-entrant': true, // un message écrit sur le site : le visiteur regarde le panneau (chat du site, lot 2)
  'shopify-oubli-modele': false, // le ménage des templates de bloc remplacés, différé d'un quart d'heure : personne n'attend
  'shopify-preuve-utm': false, // la preuve par UTM d'une vente, relue 30 minutes après la commande : personne n'attend (2026-10-28)
  'application-premier-message': false, // un premier message part à son créneau (`startAfter`), qu'aucun réveil n'avance (2026-10-23)
  'conversions-meta': false, // une conversion de nos publicités : Meta l'accepte pendant sept jours, personne n'attend (pixel, lot 2)
  'agent-evenement-issue': false, // relue à son heure (`startAfter`, 20 s après l'envoi), qu'aucun réveil n'avance (2026-11-10)
  'shopify-sans-whatsapp': false, // une fiche morte supprimée : la place revient dans la minute, personne n'attend (2026-11-23)
  'shopify-reprise': false, // le rattrapage des commandes : un travail de fond de plusieurs minutes, sa cadence suffit (2026-11-23)
  'woocommerce-reprise': false, // le même rattrapage, pour une boutique WooCommerce (lot 3, 2026-12-07)
  'shopify-collections': false, // la lecture des collections : un travail de fond, sa cadence suffit (2026-11-24)
  'shopify-etiquettes': false, // la synchronisation des étiquettes Shopify : un travail de fond, sa cadence suffit (2026-11-24)
  'mba-retrait-stop': false, // part à son heure (`startAfter`, 2 min après le STOP), qu'aucun réveil n'avance (2026-11-26)
  'audience-push': false, // travail de fond servi par le role `analyse`, qui n'ecoute pas les notifications (2026-12-01)
  'klaviyo-segments': false, // la synchronisation des segments Klaviyo : un travail de fond, sa cadence suffit (2026-12-04)
  'google-sheets': false, // une ligne écrite dans une Sheet : personne n'attend derrière, sa cadence suffit (2026-12-05)
  'woocommerce-branchement': true, // le marchand vient de cliquer « Approuver » et attend que sa boutique soit branchée (2026-12-05)
};

/**
 * Combien de temps une file garde un travail FINI (`deleteAfterSeconds` de pg-boss, 7 jours sinon) : au plus court pour
 * une file dont les travaux portent des données personnelles sortantes (le téléphone, un nom, un résumé de conversation,
 * vers Google Sheets). Posé à chaque préparation de la file (`src/queue/pgboss.ts`), comme le battement de cœur.
 */
export const CONSERVATION_APRES_FIN_SECONDES: Partial<Record<(typeof BASE_QUEUES)[number], number>> = {
  'google-sheets': 3600,
};
export function conservationApresFin(queue: string): number | null {
  return CONSERVATION_APRES_FIN_SECONDES[queue as (typeof BASE_QUEUES)[number]] ?? null;
}

/**
 * Seuil de rafale : au-delà de ce nombre de jobs prêts, la file cesse d'attendre entre deux prises et se vide à
 * plein régime. Sans lui, `webhook-status` (une prise toutes les 30 s) mettrait des jours à absorber les accusés
 * d'une grosse campagne, compteurs faux pendant ce temps.
 *
 * pg-boss ne remet le délai à zéro que si la file a du retard et que la prise précédente a ramené un job : aucun
 * tour à vide, donc aucun egress ajouté au repos. La concurrence, elle, ne bouge pas : c'est elle qui protège
 * les entrants. Le compte de jobs prêts est mis en cache 60 s par pg-boss (`queueCacheIntervalSeconds`), une
 * rafale peut donc mettre une minute à s'engager.
 */
export const SEUIL_RAFALE = 20;

/**
 * Seuil de rafale par file, quand le défaut ne convient pas. Absente d'ici = `SEUIL_RAFALE`.
 *
 * L'usage ordinaire de `webhook-status` n'est pas une avalanche mais un paquet (Meta rend trois accusés par
 * message) : sous le seuil par défaut, il se viderait à un job toutes les 30 s.
 * La comparaison de pg-boss est stricte (`getReadyCount() > burstWhenReadyExceeds`) : `2` veut dire « à partir de
 * trois en attente ». Un seuil bas reste sûr grâce à la garde de pg-boss (une prise à vide coupe la rafale) :
 * l'egress au repos est inchangé, et la concurrence (`WEBHOOK_STATUS_CONCURRENCY`) borne la file en connexions.
 * Les autres files de fond restent au défaut tant que leurs paquets n'ont pas été mesurés.
 * ⚠️ Ce seuil ne suffisait pas, mesuré en production (le compte qu'il compare est en cache 60 s) : depuis le
 * 2026-10-21, c'est le vidage continu (`FILES_VIDEES_EN_CONTINU`) qui vide le paquet. Gardé : inoffensif, et il
 * reprendrait la main si la file sortait du vidage.
 */
export const SEUILS_RAFALE: Partial<Record<(typeof BASE_QUEUES)[number], number>> = {
  'webhook-status': 2,
};

/** Le seuil de rafale d'une file : le sien s'il existe, le défaut sinon. Point de passage unique. */
export function seuilRafalePour(nom: string): number {
  return SEUILS_RAFALE[nom as (typeof BASE_QUEUES)[number]] ?? SEUIL_RAFALE;
}

/**
 * Filet de sondage, en secondes, quand la notification est active.
 *
 * Dans pg-boss, chaque unité de concurrence a sa propre boucle de sondage : la cadence d'une file vaut
 * `concurrence / pollingIntervalSeconds`, et les files à forte concurrence tapaient la base à vide plusieurs fois
 * par seconde (principale cause d'egress). Ce filet ne coûte aucune latence : `worker.notify()` annule le sommeil
 * en cours. Le repli est automatique : pg-boss réévalue `isNotifyActive()` à chaque tour et retombe sur
 * `pollingIntervalSeconds` si l'écouteur n'a pas pu s'ouvrir (après les nouvelles tentatives de `PgBossQueue.start`).
 * Un écouteur établi qui tombe compte encore comme actif : pg-boss le rouvre, puis réveille les boucles, et ce filet
 * s'applique pendant la coupure. ⚠️ « Aucune latence » tant qu'un réveil arrive : une notification
 * ne réveille chaque boucle que pour UNE lecture, et ce qui reste en file attend ce filet (`FILES_VIDEES_EN_CONTINU`).
 */
export const SONDAGE_FILET_NOTIFIE = 60;

/**
 * 🔴 LES FILES QUI NE SONT PAS VIDÉES EN CONTINU, chacune avec sa raison (2026-12-01). Toute autre l'est
 * (`FILES_VIDEES_EN_CONTINU`). Le vidage enregistre une boucle de concurrence 1 par unité de concurrence, et pg-boss
 * REFUSE au démarrage un plafond par groupe supérieur à la concurrence de la boucle (`localGroupConcurrency (4) cannot
 * exceed localConcurrency (1)`) : vider ces deux files ferait planter le worker principal en boucle, ce qu'aucun
 * typecheck ne voit (mesuré au banc le 2026-12-01). `PgBossQueue.work` retombe de toute façon sur l'enregistrement normal
 * pour un tel plafond. Leur défaut reste (un job de plus que le plafond attend une minute) : `todo.md`.
 */
export const FILES_NON_VIDEES: Partial<Record<(typeof BASE_QUEUES)[number], string>> = {
  'agent-turn': 'plafond de 4 tours par espace, que le vidage (boucles de concurrence 1) ne sait pas porter',
  'evenements-envoi': 'plafond de 4 envois par groupe, même raison',
};

/**
 * 🔴 LES FILES VIDÉES EN CONTINU : chaque message traité réveille toutes les boucles de sa file, qui relisent jusqu'à
 * ce qu'une lecture revienne vide (`PgBossQueue.work`, par `notifyWorker`, l'API publique de pg-boss).
 *
 * Sans lui, une notification ne réveille chaque boucle que pour UNE lecture (plusieurs notifications reçues pendant
 * un traitement se fondent en un seul drapeau), et une boucle qui a traité un message repart dormir son filet si rien
 * ne l'a notifiée entre-temps. Ce qui arrive plus vite que le worker ne traite restait donc en file jusqu'au filet,
 * et la rafale de pg-boss ne s'engage que sur un compte MIS EN CACHE, vieux de plusieurs dizaines de secondes. Mesuré
 * sur le banc des trente espaces le 2026-10-03 : 120 messages d'un coup, 114 au-delà de 30 s, le pire à 67 s ; avec
 * un filet de 5 s et une rafale à 1, encore 37 s. Coût : au plus une lecture à vide par boucle après le dernier
 * message d'une série. ⚠️ Pas `burstWhenBatchFull`, le vidage instantané de pg-boss : il exige des lots de deux,
 * et `batchSize: 1` est ce qui empêche une tâche en échec de faire rejouer sa voisine réussie.
 *
 * `webhook-status` (2026-10-21) : Meta rend ses accusés par paquets de trois ou quatre, que le compte en cache ne voit
 * pas assez tôt pour rafaler. La file les prenait un par lecture de 30 s : 98 s d'attente pour le dernier d'un paquet,
 * 95 % sous 65 s seulement, mesuré du 15 au 21 octobre (`pgboss.job`), et la remise d'une conversation à l'agent de Meta
 * attend l'accusé. Le vidage ne la réveille pas à l'arrivée (elle reste hors de `FILES_NOTIFIEES`, sa cadence de 30 s
 * reste la même) : il vide le paquet une fois la première lecture faite. Sa concurrence est bornée
 * (`WEBHOOK_STATUS_CONCURRENCY`, un job par contact), donc ses connexions aussi. ⚠️ Un accusé en échec est
 * rejoué 10 à 20 s plus tard (`DELAI_REJEU_VIDAGE_SECONDES`), donc APRÈS les suivants, là où il repassait devant
 * eux. Les statuts le supportent : ils ne reculent pas et un échec est définitif, sur le message comme sur le
 * destinataire de campagne et son journal (`updateDeliveryByMessageId`, `src/campaign/store.pg.ts` ; la garde des
 * deux derniers est posée le même jour, `tests/integration/stores.integration.test.ts`). Une relance de campagne n'en
 * souffre pas : elle remet le statut à zéro et part sous un nouvel identifiant (`resetForRetry`, `basculerEtage`).
 *
 * `analyze-conversation` (2026-11-05) : une analyse à la fois par espace (`groupConcurrency: 1`, `src/worker.ts`), puis
 * le prochain tour de 30 s. Mesuré le 2026-11-04 (`pgboss.job`) : vingt conversations d'un espace prêtes à 11:43:54,
 * analysées une toutes les 30 s jusqu'à 11:53:46, pour 2,5 s de travail chacune. Le vidage garde les deux plafonds (un
 * par espace, que pg-boss suit par NOM de file sur toutes les boucles, et `ANALYZE_CONVERSATION_CONCURRENCY` en tout) :
 * il ne retire que l'attente entre deux analyses. ⚠️ Le débit maximal passe d'environ 6 à 70 analyses par minute, sur
 * NOTRE clé Anthropic, sans plafond de dépense : une rafale se paie en une heure au lieu de plusieurs jours, pour le même
 * total. Pas de réveil à l'arrivée (hors de `FILES_NOTIFIEES`, le worker d'analyse n'écoute pas) ni de changement de
 * cadence : la première analyse d'une rafale attend toujours son tour, les suivantes plus.
 *
 * `shopify-sans-whatsapp` (2026-11-26) : une fiche Shopify morte supprimée par job, en 0 s, sondée toutes les 60 s.
 * Mesuré le même jour (instantané de la veille de charge) : 18 jobs en 15 min pendant une campagne, le plus vieux prêt
 * à 318 s, traitement p95 0,0 s ; avec 4 prêts, la rafale (au-delà de 20) ne partait pas, et la file avançait d'un job par
 * minute. Le vidage ne change ni la cadence de 60 s ni le réveil (hors de `FILES_NOTIFIEES`) : une seule boucle, donc une
 * purge et un appel à l'agent de Meta à la fois, sans connexion de plus. Il ne retire que l'attente entre deux purges.
 *
 * `automation-event` (2026-12-01) : le démarrage d'un scénario (tag posé, action d'un agent, webhook entrant, date),
 * notifiée, six boucles, un job à la fois par espace (`groupConcurrency: 1`, `src/worker.ts`). Mesuré le même jour
 * (instantané de la veille de charge, incident 8) : 402 jobs en 15 min pendant une campagne, 5 prêts, le plus vieux à
 * 325 s, traitement p95 0,1 s, attente p95 31,6 s. Une notification ne réveille qu'une lecture, une boucle qui tombe sur
 * l'espace déjà servi revient à vide (pg-boss rend le job en trop à la file), et le reste attendait le filet de 60 s :
 * la rafale (au-delà de 20 prêts) ne partait pas. Le vidage garde les deux plafonds (un job par espace, suivi par NOM de
 * file sur toutes les boucles, donc l'ordre des événements d'un espace ; six en tout, donc les mêmes connexions) et le
 * réveil à l'arrivée. ⚠️ Un événement en échec est rejoué 10 à 20 s plus tard (`DELAI_REJEU_VIDAGE_SECONDES`, il
 * l'était aussitôt), donc après les suivants du même espace : un démarrage de scénario ne dépend pas du précédent, et
 * le délai de refroidissement du scénario reste la garde contre un double départ.
 *
 * `push-analysis` (2026-11-21) : la suite de `analyze-conversation`, une boucle (concurrence 1). Mesuré le 2026-11-21
 * (`pgboss.job`) : vingt jobs de 0 s prêts vers 10:20, pris un par tour de 30 s, jusqu'à 539 s d'attente, et
 * l'alerte de retard de file. La rafale de pg-boss ne s'engage qu'AU-DELÀ de 20 prêts (`> SEUIL_RAFALE`) : 21 jobs
 * partaient en quelques secondes, 20 en dix minutes. Le vidage traite les petits paquets comme les gros, sans régime
 * nouveau : une boucle, un envoi à la fois au connecteur HubSpot, un 429 rejoué par `postAnalysis` et un échec par
 * `DELAI_REJEU_VIDAGE_SECONDES`.
 *
 * 🔴 TOUTES LES FILES, SAUF CELLES DE `FILES_NON_VIDEES` (2026-12-01, incident 8). Six fois une file a été ajoutée ici
 * APRÈS avoir sonné, et le défaut était chaque fois ailleurs. Rejouées le même jour une par une avec leurs vrais réglages
 * (10 jobs d'un même groupe d'un coup, trafic calme), 21 files sur 27 l'avaient : un job par cadence pour une boucle
 * seule, un job par MINUTE et par groupe pour plusieurs boucles sous un plafond par groupe (réveillées ensemble, une
 * seule passe, les autres rendent le job et se rendorment le filet). Pires : `application-entrant`, `campaign-run` et
 * `evenements-distribution` 480 s, `conversions-meta` et deux files Shopify 597 s, les trois poussées du STOP 297 s.
 * Coût mesuré sur le banc d'un worker complet (pool pg-boss de 2, 10 ms d'aller-retour) : au repos, rien (342 requêtes
 * par minute contre 344) ; sous une rafale de 22 000 jobs, 2,5 % de requêtes en plus, 10 % sur une rafale d'un seul
 * espace, aucune incidence sur les entrants (`webhook` 0,13 s au pire), aucune file créée. Au-delà de 20 prêts, la
 * rafale de pg-boss vidait déjà : le vidage ne change que les petits paquets.
 */
export const FILES_VIDEES_EN_CONTINU: readonly (typeof BASE_QUEUES)[number][] = BASE_QUEUES.filter((q) => !(q in FILES_NON_VIDEES));

export function videeEnContinu(queue: string): boolean {
  return (FILES_VIDEES_EN_CONTINU as readonly string[]).includes(queue);
}

/**
 * 🔴 Le délai avant de rejouer une tâche en échec d'une file vidée en continu (pg-boss le double à chaque tentative).
 * Les files sont créées sans délai (`retry_delay = 0`) : une tâche en échec est remise en file aussitôt. Une boucle
 * qui dort son filet l'étalait jusqu'ici sur plusieurs minutes ; le vidage continu la relit tout de suite, et les six
 * tentatives s'enchaîneraient en une seconde jusqu'à la file d'échec, pendant une simple panne passagère de la base
 * (relevé par la relecture du 2026-10-04). Environ 10, 20, 40, 80 puis 160 s : la fenêtre d'avant.
 */
export const DELAI_REJEU_VIDAGE_SECONDES = 10;

/**
 * 🔴 LE REJEU DANS LE GROUPE (incident 8, 2026-12-01), pour les files où l'ORDRE des jobs d'un même groupe compte : les
 * messages reçus d'un contact. Un job en échec y est retenté sur place, après chaque attente de la liste, pendant que son
 * groupe reste tenu ; il ne rend la main à pg-boss (et à `DELAI_REJEU_VIDAGE_SECONDES`) qu'ensuite.
 *
 * Sans lui, un job en échec quitte son groupe pour sa file de rejeu, et le job SUIVANT du même groupe passe devant.
 * Mesuré sur le banc le même jour, avec le vrai `PgBossQueue` : un contact envoie 3 messages, le 1er échoue une fois,
 * et `webhook` les traitait dans l'ordre 2, 3, puis 1 (18,5 s) ; un scénario qui attend « Oui » ou « Non » aurait reçu
 * le 2e message pour réponse. Avec 1 s puis 3 s : 1, 2, 3 en 1,1 s.
 *
 * 4 s au plus, décision de Julien du même jour : une panne passagère (la base qui hoquette) se rattrape sans désordre, et
 * un message qui échoue DURABLEMENT ne bloque les suivants de son contact que 4 s, puis les laisse passer et repart dans
 * les rejeux de pg-boss. Plus long, un contact attendrait d'autant à chaque panne ; moins long, l'ordre céderait plus tôt.
 * ⚠️ Le traitement est rejoué tel quel, exactement comme un rejeu de pg-boss : ce qu'il a écrit avant d'échouer, il le
 * retrouve (gardes « déjà reçu » des deux chemins). Aucune file hors de cette liste n'en a besoin, vérifié file par
 * file le même jour : les poussées du STOP relisent un ÉTAT, les webhooks sortants ont leur propre calendrier d'essais,
 * les campagnes leur verrou applicatif, le reste est idempotent.
 */
export const REJEU_DANS_LE_GROUPE_MS: Partial<Record<(typeof BASE_QUEUES)[number], readonly number[]>> = {
  webhook: [1_000, 3_000],
  'application-entrant': [1_000, 3_000],
  'chat-site-entrant': [1_000, 3_000],
};

/** Les attentes du rejeu dans le groupe d'une file ; aucune (liste vide) pour une file hors de `REJEU_DANS_LE_GROUPE_MS`. */
export function rejeuDansLeGroupe(nom: string): readonly number[] {
  return REJEU_DANS_LE_GROUPE_MS[nom as (typeof BASE_QUEUES)[number]] ?? [];
}

/**
 * Le filet d'une file où le relâcher à 60 s coûte un contact qui attend, quand le défaut ne convient pas.
 *
 * `webhook` : la ceinture du vidage continu, si un réveil se perd quand même (une tâche remise en file parce que son
 * contact avait déjà un message en cours, par exemple). Coût au repos : trois boucles (sa concurrence), une lecture à
 * vide chacune toutes les 5 s. ⚠️ `agent-turn` reste au défaut, délibérément : douze boucles, plus de
 * 200 000 lectures à vide par jour à 5 s, et ses arrivées (une par message d'une conversation tenue par un agent) ne
 * dépassent pas son débit.
 */
export const FILETS_NOTIFIES: Partial<Record<(typeof BASE_QUEUES)[number], number>> = {
  webhook: 5,
};

/**
 * 🔴 LE BATTEMENT DE CŒUR DES TÂCHES. Sans lui, une tâche dont le worker meurt (crash, mémoire, `docker kill`) reste
 * « active » jusqu'à son délai d'expiration, 15 min par défaut, avant d'être rejouée : mesuré sur le banc des trente
 * espaces le 2026-10-03, 932 s pour le message en cours. pg-boss rafraîchit le battement SEUL pendant le
 * traitement (toutes les `RAFRAICHISSEMENT_BATTEMENT_SECONDES`), et sa surveillance rejoue une tâche dont le
 * battement s'est tu depuis `BATTEMENT_SECONDES` : il reconnaît un worker MORT sans tuer une tâche LENTE, ce qu'un
 * délai d'expiration court ferait (et la rejouerait en parallèle de celle qui tourne encore).
 * ⚠️ Quatre battements manqués avant de déclarer la tâche orpheline : un battement en retard (pool de pg-boss
 * occupé) ne doit pas la faire rejouer pendant qu'elle tourne. 10 s est le minimum de pg-boss.
 */
export const BATTEMENT_SECONDES = 20;
export const RAFRAICHISSEMENT_BATTEMENT_SECONDES = 5;

/**
 * La cadence de la supervision de pg-boss (tâches expirées ou muettes, comptes des files), sur le seul worker
 * principal (`superviseLesFiles`, `src/worker/roles.ts`). Le défaut, 60 s, ajoutait jusqu'à deux minutes au
 * battement avant de rejouer une orpheline. Le MONITEUR qu'elle lance a sa propre cadence, une seconde de moins :
 * pg-boss compare strictement (`> secondes`), et à cadence égale un passage sur deux serait sauté.
 * ⚠️ Le cache des files de chaque processus (`queueCacheIntervalSeconds`) reste à son défaut de 60 s : chaque
 * rafraîchissement relit toutes les lignes de `pgboss.queue`, et le passer à 10 s sur deux workers coûtait de
 * l'ordre de 150 Mo d'egress par jour (relecture du 2026-10-04). Le vidage continu n'en dépend pas.
 */
export const SURVEILLANCE_FILES_SECONDES = 10;
export const MONITEUR_FILES_SECONDES = SURVEILLANCE_FILES_SECONDES - 1;

/**
 * Le filet d'une file, jamais plus court que sa cadence de base : pg-boss refuse au démarrage un filet plus court
 * (`assert notifyPollingInterval >= pollingInterval`), le worker planterait au boot.
 */
export function filetNotifieSecondes(queue: string): number {
  return Math.max(FILETS_NOTIFIES[queue as (typeof BASE_QUEUES)[number]] ?? SONDAGE_FILET_NOTIFIE, pollingSecondsFor(queue));
}

/**
 * Une file est-elle réveillée par notification ? Ni une DLQ (personne ne la travaille) ni une file inconnue : se
 * tromper doit coûter de la latence, jamais un réveil non voulu sur un chemin de fond.
 */
export function notifieePour(queue: string): boolean {
  if (BASE_QUEUES.some((q) => dlqName(q) === queue)) return false;
  return FILES_NOTIFIEES[queue as (typeof BASE_QUEUES)[number]] ?? false;
}

/**
 * Le seuil d'alerte de `/ops` sur la latence d'une file (p95 de l'attente et de bout en bout, sur 24 h). 30 s, le SLO
 * d'un message entrant ; mais une file LENTE PAR CONSTRUCTION (`webhook-status`, les traitements de fond, sondés toutes
 * les 30 s) attend jusqu'à une cadence avant même d'être vue, et passait au rouge en marchant comme prévu : trois
 * cadences pour elle. DÉRIVÉ de la cadence, jamais recopié : une file ajoutée reçoit le seuil de sa classe.
 */
export const SEUIL_LATENCE_SECONDES = 30;
export function seuilLatenceSecondes(queue: string): number {
  return Math.max(SEUIL_LATENCE_SECONDES, 3 * pollingSecondsFor(queue));
}

/**
 * Cadence de sondage d'une file, DLQ comprise. Une DLQ n'est qu'un dépôt inspecté par /ops -> 60 s. Une file
 * inconnue retombe sur 5 s : assez lent pour l'egress, assez vif pour un chemin interactif non déclaré.
 */
export function pollingSecondsFor(queue: string): number {
  // Une DLQ se reconnaît par `dlqName`, jamais par un `-dlq` réécrit ici.
  if (BASE_QUEUES.some((q) => dlqName(q) === queue)) return 60;
  return QUEUE_POLLING_SECONDS[queue as (typeof BASE_QUEUES)[number]] ?? 5;
}
