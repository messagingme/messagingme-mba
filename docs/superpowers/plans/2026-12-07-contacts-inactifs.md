# Effacer les contacts sans message depuis X jours (Business et Entreprise)

Décisions de Julien du 2026-12-07, prises en cadrage. Aujourd'hui, les conversations s'effacent seules au-delà de la
conservation de l'offre (30 jours en Free, 60 en Pro, 90 en Business et en Entreprise, réglable dans `/ops` pour
l'Entreprise), mais la fiche du contact reste et compte dans la limite. La seconde règle efface la fiche avec sa
conversation.

## Décisions

- **La règle** : au-delà de X jours sans message, ni reçu ni envoyé, la conversation est effacée et le contact avec elle.
  La date est celle que la purge des conversations lit déjà (`conversations.last_message_at`) : une campagne écrit dans
  la conversation, donc un contact qui reçoit les campagnes reste. Un contact à plusieurs conversations part quand la plus
  récente dépasse X jours.
- **Un contact sans aucune conversation** (importé, jamais contacté) part X jours après sa création.
- **Personne n'est épargné.** L'effacement est la purge existante (`purgerDans`) : un contact en STOP reste STOP s'il
  revient (liste de refus), un numéro effacé n'est jamais recréé par le rattrapage Shopify.
- **Business et Entreprise seulement**, comme « le plus ancien laisse sa place » (`offreRemplaceLesAnciens`). Les deux
  options se cumulent : cases indépendantes. Un espace redescendu en Pro ou en Free garde son réglage, sans effet.
- **X va de 1 jour à la conservation de l'offre** (90 jours au plus en Business ; la durée posée dans `/ops` en
  Entreprise ; 3 650 quand la conservation est « jamais »). La conversation part de toute façon à la fin de la
  conservation : l'effet réel est le plus court des deux.
- **Qui règle** : un administrateur dans Paramètres (case et nombre, confirmation qui dit l'irréversible et le nombre de
  contacts qui partiront), et l'exploitation dans la fiche d'offre de `/ops` (bornée de 1 à 3 650 jours, tracée).
- **À l'activation**, les contacts déjà au-delà partent au passage suivant de la purge (toutes les heures). Raccourcir X
  marche de même. Chaque passage entre au journal des actions de l'espace : le nombre et les identifiants internes,
  jamais un numéro ni un nom.
- **Claude** : comme l'autre option, la route reste hors des outils MCP (`lot7`, `tests/parite/adresses.ts`).

## Méthode de livraison

**Implémenteur par lot, puis une relecture indépendante et la revue humaine du DIFF**, parce que le lot est une purge
irréversible sur un chemin que la production emprunte (le balayage horaire du worker) et qu'il porte des invariants
invisibles : le verrou d'avis par espace partagé avec `faireDeLaPlace`, la règle contact et conversation de
`matchWaIdPredicat`, le drapeau `agregatsAJour` qui suspend toute purge de conversations.

**Essai réel qui clôt le lot** : sur un espace de test passé en Entreprise par `/ops`, régler X à 1 jour dans Paramètres.
La confirmation doit annoncer le nombre de contacts concernés. Au passage suivant du balayage, ces contacts doivent
disparaître de la liste, l'entrée « contacts sans message effacés » apparaître au journal des actions sans numéro, et un
contact qui a écrit dans la journée rester. Le cas du contact importé jamais contacté se joue avec une fiche créée la
veille par import.

## Livraisons

- **C0, la migration seule** (`avant`) : `tenant_settings.contacts_inactifs_jours integer`, nulle par défaut (règle
  éteinte), CHECK de 1 à 3 650. L'ancien code y survit (il ne la nomme pas). Le nouveau code ne survit PAS sans elle : le
  balayage du worker et la route de Paramètres la lisent. Elle part donc seule, appliquée avant que le code n'arrive sur
  `main`.
- **C1, le code** (`aucune`, la migration est en base), en un commit : API, worker, console et `/ops`. La console
  tolère l'absence de la route (404 : la section ne s'affiche pas), donc le push avant le déploiement de l'API ne casse rien.

## Tâches

1. **Magasin des contacts** (`src/crm/contact-store.pg.ts`) : `espacesAContactsInactifs()` (les espaces dont la règle est
   réglée et l'offre Business ou Entreprise, tous espaces : l'exception des purges), `compterInactifs(espace, jours)` pour
   la confirmation, et `purgerInactifs(espace, jours, max)` : une transaction, le verrou `contacts-place:<espace>`, le
   choix des fiches actives sous le verrou, `purgerDans`, puis le rendu des identifiants et des lignes de la liste de
   l'agent. Les conversations récentes se lisent une fois par lot, puis s'excluent par égalité (chiffres du numéro, BSUID),
   la décomposition de `matchWaIdPredicat` qui permet une jointure par hachage.
2. **Le balayage** (`src/crm/contacts-inactifs.ts`) : espace par espace, lots enchaînés tant qu'ils sont pleins, dans un
   budget par passe ; après chaque lot, le retrait chez Meta et la trace `contacts.inactifs_effaces`. Un espace en échec
   n'arrête pas les autres ; le premier échec remonte à la tâche, qui alerte.
3. **Le worker** : la tâche `retention-contacts-inactifs`, toutes les heures, rôle `principal`, suspendue comme la purge
   des conversations tant que les agrégats ne sont pas à jour (`agregatsAJour`).
4. **Le réglage** : `PgTenantSettingsStore` lit et écrit la colonne ; `GET` et `PATCH
   /tenants/:tenantId/settings/contacts-inactifs` (administrateur, 409 `offre_business_requise` pour régler hors Business
   et Entreprise, éteindre passe toujours, 400 hors de 1 à la conservation ; `?jours=N` rend le nombre de contacts qui
   partiraient). Trace `settings.contacts_inactifs`.
5. **`/ops`** : `contactsInactifsJours` dans la fiche d'offre (absent = inchangé, `null` = éteinte, réservé au Business et
   à l'Entreprise sur l'état effectif), lu et écrit par `PgOffresStore`, tracé dans `ops.offre_posee`.
6. **La console** : une section dans Paramètres sous celle du plus ancien, et le champ dans la fiche d'offre de `/ops`.
   Libellés des deux traces au journal des actions.
7. **Docs** : `features.md`, `documentation.md` (§ du plus ancien), le journal, la fiche d'aide qui parle de l'option.

## Tests

- Unitaires : le balayage (lots, budget, espace en échec, suite après chaque lot), la route (droits, offre, bornes,
  trace, aperçu), `/ops` (offre effective, trace), la répartition de la tâche (`tests/worker-roles`), la parité.
- Intégration sur le vrai `pg` (banc PGlite, puis job `integration`) : un contact sans message depuis X jours part avec
  ses conversations ; un contact qui a écrit, ou reçu une campagne, dans les X jours reste ; un contact importé part X
  jours après sa création, pas avant ; la correspondance par chiffres du numéro et par BSUID ; un espace en Pro ou sans
  réglage n'est pas touché ; une fiche déjà purgée ne compte plus.
