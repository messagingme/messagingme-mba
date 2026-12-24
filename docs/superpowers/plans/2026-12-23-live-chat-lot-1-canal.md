# Le chat sur le site, lot 1 : le canal

> **Pour l'agent qui exécute :** superpowers:executing-plans, tâche par tâche, un test rouge avant chaque code.

**But** : le produit sait qu'une conversation peut vivre sur le site du client. Un parcours, un agent IA et la remise à qui
répond y fonctionnent, et rien ne part chez Meta ni en RCS vers un visiteur. Aucun écran, aucune porte publique.

**Conception** : [2026-12-23-live-chat-site-design.md](../specs/2026-12-23-live-chat-site-design.md), approuvée par Julien le
2026-12-23. Ce plan ne redit pas ses raisons.

**Principe** : le canal se lit sur l'ADRESSE du fil (`wa_id` en `site_…`), jamais sur un réglage ni sur la fiche. Chaque
fonction partagée se décide sur l'adresse qu'elle reçoit déjà ; aucun appelant n'a à y penser.

## Contraintes de tout le lot

- 🔴 Les tests existants de la réception WhatsApp, du moteur, de la remise et de l'agent passent **sans être modifiés**. Un
  test qui change de résultat est un défaut du lot, pas un test à corriger. Seule exception : ceux qui recopient un texte SQL
  mot pour mot, et ceux qui énumèrent des colonnes.
- `tenant_id = $1` sur chaque requête touchée.
- Un visiteur n'existe pas encore en production : tout ce lot est éteint par construction, sauf le prédicat commun de
  l'identité, que chaque message WhatsApp emprunte.
- La règle de l'espace plein ne change pas (décision 6) : `inconnusRefuses` et `faireDeLaPlace` ne sont pas touchés.
- La documentation publique (API, webhooks, aide, vitrine) n'annonce pas le canal `site` : lot 6.

## Tâche 1 : la base

Trois fichiers, numéros lus au moment du commit (`npm run migrations`).

- `contacts.visiteur_id text`, et `contacts_identity_present` élargie à elle (`not valid` : relâcher ne rend fausse aucune
  ligne).
- `conversation_messages.contenu jsonb`, à part : les deux tables sont sur le chemin de chaque message, un seul verrou
  exclusif à la fois.
- Hors transaction : l'index unique partiel `contacts_tenant_visiteur_uidx (tenant_id, visiteur_id) where visiteur_id is not
  null`.

🔴 Le nouveau code ne survit pas sans elle : le prédicat commun nomme `visiteur_id`. Poussée SEULE et appliquée avant que le
code n'arrive sur `main`.

**Tests** : une fiche sans numéro ni BSUID entre avec un identifiant de visiteur, et reste refusée sans lui ; deux fiches d'un
espace ne partagent pas un identifiant, deux espaces oui (intégration).

## Tâche 2 : le canal et l'identité

**Fichiers** : créer `web/lib/partage/canaux.ts` ; modifier `src/crm/identity.ts`, `src/meta/types.ts`, `src/rcs/sender.ts`,
`src/crm/contact-store.pg.ts`, les copies de l'identité et les lectures de canal de l'annexe de la conception.

**Interfaces produites**
- `CANAUX`, `type Canal`, `estCanal(v): v is Canal`, `canalLu(v: string | null | undefined): Canal` : vide = `whatsapp` (les
  lignes d'avant la colonne), toute autre valeur rendue telle quelle.
- `estAdresseDeVisiteur(adresse): boolean` ; `canalDuFil(waId, sinon = 'whatsapp'): Canal` ;
  `classifyWaId(waId): { phoneE164?, bsuid?, visiteurId? }`.
- `waIdOf(phoneE164, bsuid, visiteurId)` : troisième paramètre REQUIS, pour que le compilateur nomme chaque appelant. Ordre :
  numéro, BSUID, visiteur.
- `CLE_VISITEUR = 'visiteur_id'`, réservée comme `CLE_LIEN_CONVERSATION`, hors de `SYSTEM_FIELD_KEYS`.

**Ce que ça fait**
- `messagingTarget` lève sur un visiteur, et l'envoi RCS le rend « injoignable » (`not_rcs_reachable`) sans appeler le
  fournisseur. Import, API et console refusent un `bsuid` en `site_`.
- Le magasin des contacts : prédicat commun, naissance depuis un entrant, purge (fils, webhooks, documents, échecs), contacts
  inactifs, lecture de l'adresse d'une fiche.
- Le magasin des messages écrit `site` dès que l'adresse est celle d'un visiteur, quoi que passe l'appelant.
- STOP ne fait taire personne sur le site : `estDesabonneParWaId` rend faux pour une adresse de visiteur. Le blocage, lui, vaut.
- HubSpot ne reçoit ni passage à l'équipe ni analyse d'un visiteur.

**Tests** : `canalLu` ne rend jamais `whatsapp` pour une valeur inconnue ; une fiche qui a un numéro ET un identifiant garde
l'adresse du numéro ; un inventaire automatique des envois (`tests/visiteur-chemins.test.ts`, sur le modèle de
`tests/optout-chemins.test.ts`) ; une campagne ne retient aucun visiteur ; purge et naissance (intégration).

## Tâche 3 : écrire à un visiteur

**Fichiers** : créer `src/chat-site/contenu.ts` (la forme du message, fonctions pures) et `src/chat-site/envois.ts` ; modifier
`src/workflow/envois-bloc.ts` (`TplInfo` porte ce qui s'affiche), `src/workflow/wiring.ts`, `src/inbox/store.pg.ts`,
`src/inbox/repondre.ts`.

**Interfaces produites**
- `ContenuDuSite` : `texte`, et selon le message `fichier`, `pied`, `boutons`, `liste`, `cartes`. Les identifiants de bouton et
  de ligne sont ceux de WhatsApp (`btn:<i>`, `row:<i>`, `card:<c>:btn:<b>`), l'index d'origine gardé.
- `creerEcrireAuVisiteur(inbox): EcrireAuVisiteur` ; `creerEnvoisDuSite(whatsapp, deps): EnvoisDeBloc`, qui rejoue
  `creerEnvoisDeBloc` avec un client qui écrit dans le fil ; `envoisSelonLAdresse(whatsapp, site): EnvoisDeBloc`.
- `recordOutboundByWaId` reçoit `contenu?`.

**Ce que ça fait** : envoyer, c'est écrire en base, et une écriture qui échoue est un envoi qui échoue. Mêmes refus que sur
WhatsApp (texte vide, bouton de lien, variable sans valeur, template introuvable ou non approuvé). Un formulaire est refusé par
son nom jusqu'au lot 3. Une réponse en texte de l'équipe, de l'API ou de Claude s'écrit dans le fil du visiteur ; un fichier, un
message au format de Meta ou un modèle est refusé par son nom. « Effacer le contenu » et la purge emportent `contenu` avec la
ligne.

**Tests** : une paire par bloc, WhatsApp et site, mêmes boutons, mêmes refus ; écriture qui échoue = refus ; DRY_RUN n'écrit rien.

## Tâche 4 : le moteur

**Fichiers** : `src/workflow/executor.ts`, `src/automation/runner.ts`, `src/automation/match.ts`, `src/automation/event-job.ts`.

- Le parcours naît sur le canal de son adresse et n'en change jamais sur le site : template, question et formulaire ne le
  ramènent pas sur WhatsApp.
- Un message reçu sur le site vaut un message WhatsApp : réponse prouvée, texte hors script rendu au répondeur, réveil.
- Ni fenêtre de 24 heures, ni numéro à vérifier, ni accord marketing sur le site.
- « Message RCS » prend sa sortie « injoignable » sans appeler le fournisseur ; « Envoyer au MBA » mène à l'équipe.

**Tests** : le même scénario joué par les deux canaux suit les mêmes blocs (boutons, liste, texte hors script, attente, agent,
condition, transfert), dans un fichier neuf, `tests/workflow-site.test.ts`.

## Tâche 5 : qui répond, et l'agent IA

**Fichiers** : `src/inbox/fil.ts`, `src/repondeur/demarrer.ts`, `src/worker.ts` (balayage), `src/agent/run-turn.ts`,
`src/agent/prompt.ts`, `src/agent/variables.ts`, `src/agent/completer-arguments.ts`, `src/agent/resolvers/http.ts`.

- Pour un visiteur, le mode `mba` et une campagne qui désigne l'agent de Meta se lisent `equipe`, dans la remise, « rendre la
  main » et le balayage. Numéro bloqué, crédit WhatsApp et numéro absent ne l'arrêtent pas.
- 🔴 Un appel API ou un outil qui utilise le numéro ou le WhatsApp ID de la fiche est refusé, requis ou non.
- La consigne dit que la personne écrit depuis le site, n'est pas identifiée, et que ce qu'elle tape ne prouve rien.

**Tests** : chaque mode, pour un visiteur et pour un contact WhatsApp ; un appel qui porte `{{wa_id}}` ne part pas.

## Tâche 6 : Google Sheets

`src/workflow/wiring.ts`, `src/google/ecriture-scenario.ts`, `src/google/reperage.ts` : l'identifiant du visiteur tient lieu de
numéro, comparé tel quel. **Test** : deux passages du même visiteur, une seule ligne.

## Ce que les tests ci-dessus ne disent pas, et qui mordrait

1. Une fiche reliée plus tard (numéro ET identifiant) recevrait ses campagnes dans le panneau : `waIdOf` (tâche 2).
2. Un visiteur effacé pendant que son parcours dort : le parcours part avec la fiche (tâche 2, purge).
3. Un opérateur envoie un fichier ou un modèle à un visiteur : un refus en clair, jamais un appel à Meta (tâche 3).
4. Le prédicat élargi perd son index et chaque message WhatsApp balaie la table : lire le plan d'exécution (tâche 2, base).
5. Un visiteur bloqué pendant que l'agent réfléchit : il ne reçoit rien (tâche 5).

## Méthode de livraison

**Implémenteur par lot et une relecture du diff**, parce que la production emprunte ces chemins (moteur, remise, agent,
prédicat commun des contacts), qu'un message parti ne se rappelle pas, et que leurs invariants ne se voient pas du
compilateur. Un seul implémenteur, cette session ; un relecteur neuf en fin de lot ; pas de relecture des correctifs.

**L'essai réel qui clôt le lot** : un scénario WhatsApp à boutons, liste, attente et agent IA, rejoué en SANDBOX depuis le
téléphone de Julien. Aucune différence.

## Déploiement

1. La migration seule sur `main`, CI verte, `deploy-scaleway.yml` avec `migration=avant`, puis relue en base : colonnes,
   contrainte, `indisvalid`, plan d'exécution du prédicat élargi.
2. Le code, CI verte, `migration=avant` : 0379 part avec lui, deux colonnes de `widgets` que seul le lot 2 lira et dont son code ne
   peut pas se passer (la réception les nommera).

**Retour arrière** : l'image d'avant. L'ancien code ignore les deux colonnes et la contrainte relâchée.
