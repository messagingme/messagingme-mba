# Le budget mensuel des messages WhatsApp : le plan (2026-12-15)

> **Pour l'implémenteur :** une tâche après l'autre, cases à cocher. Ce plan suit la spec
> [`docs/superpowers/specs/2026-12-15-budget-messages-meta-design.md`](../specs/2026-12-15-budget-messages-meta-design.md),
> à lire avant : elle porte les décisions de Julien et les limites de la promesse.

**Le but :** un client dont Meta facture les messages sur sa carte fixe un budget mensuel en euros HT ; Messaging Me
n'envoie plus rien de facturé qui le dépasserait.

**L'architecture :** la garde existante du Crédit WhatsApp (`src/credit-whatsapp/garde.ts`, posée par la fabrique
d'envoi autour de chaque envoi Meta) gagne un second régime. Un numéro qui n'est pas sur la ligne de crédit, dans un
espace qui a un budget, réserve chaque message au prix de la grille de Meta, sans commission, sur un compteur mensuel
atomique. Le refus est un `CreditWhatsappRefus` de motif `budget` : tous les chemins d'envoi le traitent déjà.

**Pour le client du support : la livraison de demain, ce sont les lots 1 à 4.** Le lot 5 (la console) et le lot 6 (les
envois partis sans nous, comptés le lendemain) suivent.

## Ce que le plan précise par rapport à la spec (choix de Claude, à relire)

- **Le budget a ses propres tables**, il n'écrit pas dans `credit_whatsapp_provisions`. Une douzaine de requêtes de la
  ligne de crédit lisent cette table sans filtre de régime (la régularisation, `/ops`, l'historique, le coût des leviers
  Shopify). Les y mêler obligeait à toutes les retoucher, alors que l'échec numéro un de la spec est une régression de
  la ligne. La garde, le refus et les chemins d'envoi restent communs, comme décidé (approche A).
- **Le visible dit « budget mensuel des messages WhatsApp »**, pas « messages Meta » : le client pense en messages.
- **Une clé d'API ne peut que resserrer.** Elle peut poser un budget ou le baisser, jamais le relever ni le retirer : ces
  deux gestes exigent un administrateur, par Claude ou par la console. Sans cela, un client Free qui ne passe que par
  l'API (le cas du support) ne pourrait pas le poser du tout.
- **La page Offre de la Free lui reste ouverte** (`MODULES_OUVERTS_AU_FREE`) : le bloc du lot 5 s'y affiche aussi, et
  non seulement en Pro, Business et Entreprise comme la spec le disait sur la foi d'une Free sans console.
- **À solde nul sur la ligne de crédit**, seul l'utilitaire en fenêtre ouverte devient permis. Un message de service
  compté dans la franchise reste refusé, comme Julien l'a décidé le 2026-10-30 (« tout s'arrête à zéro »). Dans le
  régime budget, tout message à 0 € passe.
- **La fenêtre est tenue pour ouverte jusqu'à 23 h 50** après le dernier message entrant WhatsApp du contact, pas 24 h :
  cette marge de dix minutes couvre l'écart d'horloge avec Meta. Au-delà, le message est compté au prix plein.

## Contraintes de tout le plan

- Les montants sont en micro-euros entiers (`bigint`), chiffrés par `prixMessage` (`src/credit-whatsapp/grille.ts`)
  avec `commissionPct` à 0. Ils ne sont jamais recalculés à côté.
- Le mois du budget est le mois de Paris, sous la forme `'AAAA-MM'`. La franchise de service garde son mois UTC
  (`serviceDuMois`, inchangé).
- Le refus porte le code `whatsapp_budget_reached`, en 402, sur toute route, jamais en 5xx (Cloudflare remplacerait le
  corps).
- Le texte visible dit « HT » partout où il donne un montant, et jamais « garanti ».
- Les comptes 360dialog sont hors du périmètre : la fabrique ne pose pas la garde sur eux, et le réglage leur est refusé.
- Aucune requête existante sur `credit_whatsapp_provisions`, `credits_whatsapp` ou `credit_whatsapp_regularisations`
  ne change.
- Le partenaire de la ligne de crédit n'est nommé nulle part : `git grep -i sanuker` doit rester vide.
- Annoncer aux sessions voisines avant d'éditer un fichier de câblage partagé (`src/socle.ts`, `src/index.ts`,
  `src/server.ts`, `src/worker.ts`), et le commiter en plomberie (CLAUDE.md du dépôt).
- Avant chaque push : `npm run typecheck`, `npm test`, `npm run lint`, `npx tsx scripts/auto-attaque.mts`. Les tests
  d'intégration passent d'abord par le banc PGlite (recette dans `brain/LEARNINGS.md`, 2026-11-17). Un lot qui touche
  `web/` ou le catalogue MCP lance aussi `cd web && npm run doc:md && npx vitest run`.

## Ce qui mordra un client si on l'oublie

1. **Un message qui part à 23 h 59 le dernier jour du mois** : il est compté sur l'ancien mois. Le rendre ou le corriger
   ensuite ne touche pas le compteur du nouveau mois (lot 2, test d'intégration 3).
2. **Deux envois simultanés, l'un dans l'API et l'autre dans le worker**, sur un restant qui n'en couvre qu'un : un seul
   passe (lot 2, test d'intégration 1).
3. **Un budget plus petit que le prix d'un seul modèle** (5 centimes face à un marketing plus cher) : tout modèle est
   refusé, avec le message qui dit quoi faire, et les réponses gratuites passent (lot 2, tests 3 et 4).
4. **Meta reclasse un utilitaire en marketing après l'envoi** : la correction fait monter le consommé au-delà du budget,
   ce qui est accepté, et l'envoi suivant est refusé (lot 2, test d'ajustement 2).
5. **Le budget relevé après une campagne arrêtée** : les destinataires « budget atteint » ne repartent pas seuls, mais
   `retry_campaign_recipient` les renvoie (lot 3, test 6).

---

### Lot 0 : les mesures chez Meta (lecture seule, aucun code livré)

Il ne bloque pas les lots 1 à 5 : seul le lot 6 en dépend.

- [ ] Sur un compte WhatsApp payé par carte (`get_setup_state` dit lequel ; la SANDBOX si c'est elle), par la machine
  des workers (sonde CJS, `DEPLOY.md`), lire `pricing_analytics` sur deux jours : l'heure à laquelle une demi-heure
  devient complète, la devise rendue, la présence des messages envoyés depuis l'application en coexistence et par
  l'agent de Meta, et s'ils sont facturés.
- [ ] Écrire la mesure au journal technique. Si elle change les limites 2 ou 5 de la promesse, corriger la spec et le
  lot 6 avant de l'ouvrir.

### Lot 1 : la migration (poussée seule, déployée avant tout code)

**Fichiers :**
- Créer : `db/migrations/<prochain>_budget_messages_meta.sql`. Le numéro se lit par `npm run migrations` dans une copie
  à jour d'origin, jamais dans l'arbre partagé.
- Créer : `tests/migration-budget-messages-meta.test.ts`

**Le schéma** (invoquer la skill `migrations-postgres` avant d'écrire) :

- `budgets_messages_meta` : `tenant_id` (clé primaire, référence `tenants`, `on delete cascade`),
  `montant_micro_eur bigint not null check (> 0)`, `pose_le timestamptz not null default now()`, `mois text not null`
  (format `^[0-9]{4}-[0-9]{2}$`), `consomme_micro_eur bigint not null default 0`, `alerte_seuil_mois text`,
  `alerte_atteint_mois text`, `modifie_le timestamptz not null default now()`, `modifie_par text`. Pas de budget, pas
  de ligne : retirer un budget supprime sa ligne.
- `budget_meta_reservations` : `id uuid` (clé primaire), `tenant_id` (référence `tenants`, `on delete cascade`),
  `phone_number_id text not null`, `wamid text`, `pays text`, `categorie text not null` (les valeurs de
  `CATEGORIES_META`), `montant_micro_eur bigint not null check (>= 0)`, `mois text not null` (le mois du compteur qu'elle
  a consommé), `etat text not null default 'reserve'` (`'reserve'`, `'rendu'`, `'ajuste'`),
  `cree_le timestamptz not null default now()`, `livre_le timestamptz`. Un index unique partiel `(tenant_id, wamid)
  where wamid is not null`, et un index `(tenant_id, cree_le)`.
- Des tables neuves seulement, toutes en `if not exists` : l'ancien code ne les nomme pas, la migration part donc
  `avant` sans risque.

- [ ] **Le test qui échoue** : `tests/migration-budget-messages-meta.test.ts` lit le fichier. Il vérifie : les deux
  `create table if not exists`, la cascade sur `tenants`, les CHECK (montant strictement positif ; état parmi les trois
  valeurs ; catégorie égale à la liste de `CATEGORIES_META`, dérivée de la constante et pas recopiée), l'index unique
  partiel avec son prédicat exact.
- [ ] L'écrire, le voir passer, puis le voir échouer en retirant la cascade, et le remettre.
- [ ] Vérifier que la suppression d'un espace n'a rien à ajouter : la cascade suffit, mais
  `tests/integration/suppression-espace.integration.test.ts` doit le confirmer.
- [ ] Commit seul (`git commit --only`), push, puis
  `gh workflow run deploy-scaleway.yml --ref main -f migration=avant`. Julien approuve. Relire en base, point par point,
  par la machine des workers.

### Lot 2 : la garde, le refus, l'ajustement et les alertes

**Fichiers :**
- Créer : `src/budget-meta/budget.ts` (pur), `src/budget-meta/budget.pg.ts`, `src/budget-meta/alertes.ts`
- Modifier : `src/credit-whatsapp/garde.ts`, `src/credit-whatsapp/refus.ts`, `src/credit-whatsapp/ajustement.ts`,
  `src/credit-whatsapp/credit.pg.ts` (la seule condition de `provisionner`), `src/socle.ts` (câblage), le magasin de
  l'Inbox qui porte `getWindowOpenByWaIds`, `src/api/erreurs.ts`, `src/api/openapi/registre.ts` (liste `NUMERO`),
  `src/mcp/saisie.ts`, `src/mcp/outils.ts`, `src/mcp/outils-campagnes.ts`, `src/mise-en-ligne/envois.ts`,
  `web/lib/api-exemples.ts`, `web/lib/erreurs-gestes.ts`
- Tests : `tests/budget-meta-garde.test.ts`, `tests/budget-meta-ajustement.test.ts`,
  `tests/integration/budget-meta.integration.test.ts` ; `tests/credit-whatsapp-garde.test.ts` reste vert, et seul son
  cas « utilitaire à solde nul » change

**Interfaces produites :**
- `budget.ts` :
  - `moisDeParis(d: Date): string`
  - `FENETRE_GRATUITE_MS = 24 * 3_600_000 - 10 * 60_000`
  - `fenetreOuverte(dernierEntrant: Date | null, maintenant: Date): boolean`
  - `interface BudgetMeta { tenantId: string; montantMicroEur: number; poseLe: Date; mois: string; consommeMicroEur: number }`
  - `restantDuMois(b: BudgetMeta, mois: string): number`, où le consommé d'un autre mois compte pour zéro.
  - `franchitLeSeuil(avantMicroEur: number, apresMicroEur: number, budgetMicroEur: number): boolean`, vrai quand
    `avant < 80 % du budget <= après`.
- `PgBudgetMetaStore` :
  - `lire(tenantId): Promise<BudgetMeta | null>`
  - `reserver(r: ReservationBudget): Promise<IssueReservationBudget>`, avec
    `ReservationBudget = { tenantId; phoneNumberId; pays: string | null; categorie: CategorieMeta; montantMicroEur: number; mois: string }`
    et `IssueReservationBudget = { ok: true; reservationId: string; avantMicroEur: number; apresMicroEur: number; montantBudgetMicroEur: number } | { ok: false; restantMicroEur: number } | { ok: false; sansBudget: true }`
  - `rattacher(id, wamid)`, `rendre(id)`
  - `reservationDuWamid(tenantId, wamid)`, `rendreParWamid(tenantId, wamid)`,
    `corrigerParWamid(tenantId, wamid, categorie, montant)`, `marquerLivre(tenantId, wamid, livreLe)`
  - `serviceDuMois(phoneNumberId, mois, plafond)`
  - `espaceDuNumero(phoneNumberId): Promise<string | null>` : l'espace du numéro s'il a un budget, gardé 60 s par
    processus, absence comprise.
  - `marquerAlerte(tenantId, quoi: 'seuil' | 'atteint', mois): Promise<boolean>` : vrai seulement la première fois du
    mois.
- **La réservation est UNE instruction** (une CTE, comme `provisionner`). Elle remet le compteur à zéro si `mois` a
  changé, puis ajoute le montant seulement si `montant − consommé − prix >= 0`, ou si le prix est nul. Elle insère la
  réservation dans la même instruction. `rendre` et `corriger` ne bougent le compteur que si le `mois` de la réservation
  est encore celui du budget.
- Garde (`DepsGardeCredit`, toutes requises) : `budget` (le magasin ci-dessus),
  `dernierEntrant(tenantId: string, destinataire: string): Promise<Date | null>` (un identifiant Meta sans numéro rend
  `null`), `alertesBudget: { surSeuil(tenantId: string): Promise<void>; surAtteint(tenantId: string): Promise<void> }`.
- Le jeton rendu par `avant` reste une chaîne opaque pour la fabrique. Une réservation de budget s'écrit `b:<uuid>`, et
  `apres` et `surEchec` aiguillent sur ce préfixe.
- `MotifRefusCredit = 'solde' | 'ligne_inactive' | 'budget'` ; `CODE_REFUS_CREDIT.budget = 'whatsapp_budget_reached'` ;
  `statusCode` vaut 402 pour `solde` et `budget`. Message exact : « Budget mensuel des messages WhatsApp atteint : ce
  message n’est pas parti. Un administrateur peut relever le budget en le demandant à Claude, sinon les envois
  reprennent le 1er du mois. » Le lot 5 y ajoute la console.
- Chaque traduction binaire du motif (`motif === 'solde' ? … : …` dans `engine.ts`, `outils.ts`,
  `outils-campagnes.ts`, `envois.ts`) devient une table `Record<MotifRefusCredit, …>` : le compilateur refuse alors un
  motif oublié.

**Le comportement de `avant`, dans l'ordre :**
1. Le numéro est sur la ligne : chemin d'aujourd'hui. Seule nouveauté, un utilitaire en fenêtre ouverte vaut 0 € et
   passe à solde nul (la condition de `provisionner` admet un montant nul).
2. Pas de ligne et pas de budget : `provisionId: null`, comme aujourd'hui, sans lecture de grille.
3. Pas de ligne, avec un budget : sans grille, refus `budget`. Sinon, le prix de `prixMessage(grille, pays, catégorie, 0)`.
   Il vaut 0 pour un utilitaire en fenêtre ouverte et pour un service dans la franchise (`budget.serviceDuMois`).
   L'open bar de l'Entreprise n'est jamais lue. Puis `reserver` ; un refus lève `budget` et appelle `surAtteint`, un
   passage au-delà de 80 % appelle `surSeuil`, tous deux sans être attendus.

`bloque` et `refusAvantEffets` ne refusent jamais au titre du budget. `refusPourMessage` refuse quand le restant du
mois ne couvre pas le premier message.

- [ ] **Les tests qui échouent**, `tests/budget-meta-garde.test.ts` (faux magasins, grille de test) :
  1. un numéro à carte sans budget rend `provisionId: null`, sans lire la grille ;
  2. avec un budget qui couvre, un marketing allemand est réservé au tarif DE de la grille, même quand la commission de
     l'espace vaut 20, et le jeton commence par `b:` ;
  3. un budget insuffisant lève `CreditWhatsappRefus` de motif `budget`, code `whatsapp_budget_reached`, statut 402,
     sans rien réserver ;
  4. un utilitaire au contact entré il y a 23 h 49 passe à 0 avec le budget atteint ; à 23 h 51, il est refusé ;
  5. une catégorie illisible est réservée au plus cher des modèles ;
  6. une Entreprise à carte (`openBar` vrai) est plafonnée ;
  7. avec le budget atteint, `bloque` rend faux et `refusAvantEffets` rend `null` ;
  8. `refusPourMessage` refuse quand le restant est sous le prix du premier message ;
  9. sur la ligne de crédit à solde nul, un utilitaire en fenêtre ouverte passe, et un service dans la franchise reste
     refusé.
- [ ] **`tests/integration/budget-meta.integration.test.ts`** (Postgres de la CI, d'abord le banc PGlite) :
  1. deux réservations simultanées sur un restant qui n'en couvre qu'une : une seule passe ;
  2. au changement de mois, le compteur repart de zéro ;
  3. rendre une réservation du mois précédent ne touche pas le compteur du mois ;
  4. `corrigerParWamid` bouge le compteur de l'écart, une seule fois ;
  5. un montant nul passe avec le budget baissé sous le consommé ;
  6. `marquerAlerte` rend vrai une fois par mois et par sorte.
- [ ] **`tests/budget-meta-ajustement.test.ts`** :
  1. un accusé `failed` rend la réservation ;
  2. un reclassement en marketing corrige au tarif exact, sans commission ;
  3. un numéro sans budget ne coûte que la lecture en cache de `espaceDuNumero`.
- [ ] Implémenter ; écrire les alertes (`alertes.ts`, sur le modèle de `creerAlertesCreditWhatsapp` : un e-mail aux
  administrateurs à 80 % et au premier refus, une fois par mois chacun). Câbler dans `src/socle.ts` après l'annonce aux
  voisins.
- [ ] Vérifier chaque test dans les deux sens : remettre le code fautif, voir l'échec et son symptôme, restaurer.
- [ ] Suite racine, `typecheck`, `lint`, auto-attaque, `web/` (les exemples et les gestes de l'API), puis commit en
  plomberie pour `src/socle.ts`.

### Lot 3 : la campagne et l'envoi groupé

**Fichiers :**
- Modifier : `src/campaign/engine.ts`, `src/campaign/schedule-sweep.ts`, `src/credit-whatsapp/estimation.ts`, la route
  de lancement d'une campagne, `src/mcp/outils-campagnes.ts`, `src/api/envoi-public.ts`
- Test : `tests/budget-meta-campagne.test.ts` ; `tests/credit-whatsapp-estimation.test.ts` reste vert

**Interfaces :**
- `EstimationCredit` devient une union : `{ regime: 'ligne'; montantMicroEur; soldeMicroEur; manqueMicroEur }` ou
  `{ regime: 'budget'; montantMicroEur; restantMicroEur; destinataires: number; servisEstimes: number }`, où
  `servisEstimes = destinataires` si le montant tient, sinon `floor(destinataires × restant / montant)`.
- `messageEstimationBudget(e): string | null` : « Environ N destinataires sur M seront servis avant votre budget mensuel
  des messages WhatsApp. », `null` quand tous le sont.
- `engine.ts` : `terminerSurBudget(err: CreditWhatsappRefus): Promise<RunReport>`. Il résout en `failed`, avec le
  message du refus, le destinataire courant et chaque destinataire encore sur un étage WhatsApp. Il laisse partir les
  autres (repli RCS) et sort par le statut habituel, sans pause et sans porte de qualité. Les deux chemins qui attrapent
  le refus de crédit (envoi direct, et `scenarioSurCredit`) y mènent pour le motif `budget`.

- [ ] **Les tests qui échouent** :
  1. une campagne de trois destinataires avec un budget pour un : un `sent`, deux `failed` dont l'erreur est le message
     du refus, campagne terminée et jamais `paused` ;
  2. une campagne RCS avec repli WhatsApp : les destinataires RCS continuent ;
  3. un refus après un effet de scénario : ce destinataire passe en `failed`, sans que l'effet soit rejoué ;
  4. l'estimation rend `servisEstimes` 2 sur 5 pour un restant qui couvre deux messages ;
  5. le départ d'une campagne programmée n'est jamais mis en pause sur le budget ;
  6. après le budget relevé, `retry_campaign_recipient` renvoie un destinataire « budget atteint » ;
  7. sur la ligne de crédit, la pause `credit_whatsapp_epuise` est inchangée.
- [ ] Implémenter, vérifier dans les deux sens, suite complète, commit.

### Lot 4 : le réglage par Claude et par l'API, et tout ce que la fonction embarque

**Fichiers :**
- Créer : `src/budget-meta/reglage.ts`, les deux outils MCP (dans le module d'outils de l'offre), la route `/v1`
- Modifier : `web/lib/partage/catalogue-mcp.ts`, `web/lib/mcp-outils.ts`, `web/lib/partage/familles-outils.ts`,
  `web/lib/partage/actions-journal.ts`, `src/api/erreurs.ts`, `src/api/openapi/registre.ts`, `web/lib/api-exemples.ts`,
  `web/lib/erreurs-gestes.ts` (le code `budget_raise_forbidden`), `get_setup_state`, `tests/mcp-serveur.test.ts`
  (`FONCTION_DES_OUTILS`), `site/tarifs/index.html` et `scripts/vitrine/anglais/tarifs.json` (le nombre d'outils de
  chaque offre), `scripts/plugin/faq.ts`, la version de `plugin.json`
- Test : `tests/budget-meta-reglage.test.ts`

**Interfaces :**
- `lireBudget(tenantId): Promise<VueBudget>`, avec `VueBudget = { montantEuros: number | null; mois: string;
  consommeEuros: number; restantEuros: number | null; depuis: string | null; numero: 'carte' | 'ligne' | '360dialog' |
  'aucun' }`.
- `fixerBudget(tenantId, montantEuros: number | null, auteur: { userId: string | null; email: string | null; admin: boolean })`.
  Bornes : de 0,01 € à 100 000 € HT, deux décimales. `null` retire le budget. Un espace 360dialog est refusé avec sa
  phrase. Sans `admin`, relever ou retirer est refusé (code `budget_raise_forbidden`, 403). Chaque changement entre au
  journal d'audit (`budget_messages.fixe`, avec l'avant et l'après).
- MCP : `get_message_budget` (lecture) et `set_message_budget` (`amount_eur: number | null`). Leurs descriptions, en
  anglais, portent les cinq limites de la spec.
- API : `GET /v1/message-budget` et `PUT /v1/message-budget` (`{ "amount_eur": 5 }`), où une clé ne fait que
  resserrer. Les deux routes entrent dans un module `/v1` existant ; un module neuf déclarerait sa fausse autorité
  (`FAUSSES_AUTORITES`, auto-attaque).
- `get_setup_state` signale le budget quand un numéro est à carte.

- [ ] **Les tests qui échouent** :
  1. un non-administrateur peut poser un premier budget ou le baisser, mais relever ou retirer lui est refusé en 403 ;
  2. un espace 360dialog est refusé avec sa phrase ;
  3. les bornes 0 et 100 000,01 sont refusées ;
  4. après le retrait, le comportement d'aujourd'hui revient (le test 1 du lot 2, rejoué) ;
  5. le journal d'audit porte l'avant et l'après ;
  6. `PUT /v1/message-budget` qui relève est refusé, et qui baisse est accepté.
- [ ] Implémenter. Puis, dans l'ordre de `docs/aide` et de la mémoire du projet : `features.md` et ses empreintes
  (`tests/aide-proposer.test.ts` vert avant le push), `documentation.md`, le journal, une fiche d'aide PUBLIQUE en
  français et en anglais (« Fixer un budget mensuel pour vos messages WhatsApp », avec la promesse et ses cinq
  limites), `npm run vitrine:aide`, `npm run doc:md`, `npm run vitrine:cas`, `npm run plugin:generer`.
- [ ] La FAQ du plugin s'écrit aussi sur la page Développeurs de la vitrine : c'est une nouveauté publique, donc
  l'accord de Julien d'abord.
- [ ] Suite racine, suite de `web/`, auto-attaque (la route `/v1` neuve), commit.

### Lot 5 : la console

- [ ] Sur la page Offre, à l'onglet de la ligne de crédit (`/offre?tab=whatsapp`), un bloc « Budget mensuel des
  messages WhatsApp » pour tout espace dont un numéro est à carte, Free comprise : le montant HT, le consommé du mois,
  la date de départ, le restant, le geste de modifier (admin), et les limites en une phrase chacune. Une route console
  `GET` et `PUT /tenants/:tenantId/budget-messages`, qui entre dans `MODULES_OUVERTS_AU_FREE`.
- [ ] La boîte de lancement d'une campagne affiche `messageEstimationBudget`. Le bandeau « Ajoutez votre carte chez
  Meta » et le guide du numéro proposent le budget une fois la carte posée. Le message du refus ajoute « ou dans
  Paramètres > Offre ».
- [ ] Les tests : vitest de `web/`, un e2e `web/e2e/offre-budget-messages.spec.ts`, le vouvoiement
  (`tests/web-vouvoiement.test.ts`), puis `grep` des textes changés dans `web/e2e`.
- [ ] Pousser la console APRÈS le déploiement de l'API qui porte sa route.

### Lot 6 : les envois partis sans nous (après le lot 0)

- [ ] Une migration poussée seule : `budget_meta_regularisations` (`tenant_id`, `jour`, `meta_micro_eur`,
  `nous_micro_eur`, `ecart_micro_eur`, `detail jsonb`, `calcule_le`, `alerte_le`, clé `(tenant_id, jour)`).
- [ ] La passe de régularisation existante (`src/credit-whatsapp/regularisation.ts`) gagne les espaces à budget dont
  le compte n'est pas sur la ligne. Elle ne prend que les jours de Paris clos et entièrement postérieurs à `pose_le`. Ses
  volumes de Meta sont chiffrés par `prixMessage` à commission nulle, puis comparés aux réservations non rendues du jour
  de livraison. L'écart remplace celui du même jour, et le compteur ne bouge que de la différence, et seulement pour le
  mois du budget. Un écart positif envoie un e-mail aux administrateurs, une fois par jour.
- [ ] Ses tests reprennent ceux de `tests/credit-whatsapp-regularisation.test.ts`, avec en plus : un jour antérieur à
  la pose n'est jamais compté. Ensuite seulement, l'aide et la FAQ disent que les envois hors de Messaging Me comptent
  le lendemain.

## Méthode de livraison

**Implémenteur par lot, puis une relecture indépendante du diff en fin de lot**, parce que la garde est sur le chemin
de chaque envoi Meta en production et qu'elle porte des invariants invisibles : une réservation atomique, un compteur
qui change de mois, une ligne de crédit à ne pas régresser. Un budget mal compté coupe un client, ou laisse passer ce
qu'il a interdit. Un rouge de la relecture se corrige avec son test vérifié dans les deux sens, sans relecture de
relecture.

**L'essai réel qui clôt la feature** : sur un espace dont le numéro est payé par carte chez Meta, poser par Claude un
budget de quelques centimes. Un modèle part, le second est refusé avec la bonne phrase par l'API et par Claude. Une
campagne de trois destinataires s'arrête au budget. Un utilitaire envoyé à un contact qui vient d'écrire passe malgré
le budget atteint. Une fois le budget relevé, l'envoi repart. Puis on relit la ligne de crédit sur un espace qui l'a :
rien n'a bougé, sauf l'utilitaire en fenêtre ouverte qui passe à solde nul.

## Déploiement

1. **Lot 1 seul** : push, `gh workflow run deploy-scaleway.yml --ref main -f migration=avant`, l'approbation de Julien,
   puis la relecture en base.
2. **Lots 2 à 4** : la CI lue job par job, puis le déploiement `-f migration=aucune` et l'approbation de Julien. Ensuite
   `gh workflow run plugin.yml --ref main` (version montée), `aide:charger` sur l'image déployée, la vitrine (avec
   l'accord de Julien) et l'essai réel. **C'est la livraison promise au client pour demain.**
3. **Lot 5** : la console, poussée après le déploiement de l'API qui porte sa route.
4. **Lot 6** : sa migration seule, puis son code, comme au point 1.

Un retour arrière d'image avant le lot 2 n'a rien à défaire : les tables neuves restent vides et personne ne les lit.
