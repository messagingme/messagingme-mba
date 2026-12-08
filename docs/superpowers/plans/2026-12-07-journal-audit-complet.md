# Le journal d'audit complet : qui, d'où, par où, et rien qui ne disparaisse

Demande de Julien du 2026-12-07, pour le RSSI de la MAAF. Constat : `docs/prive/AUDIT-JOURNAL-AUDIT-2026-12-07.md`
(non versionné). Décisions du même jour : l'adresse IP et le navigateur gardés **12 mois** (le reste de la ligne,
2 ans) ; le journal d'un espace supprimé **archivé un an**.

## Méthode de livraison

**Implémenteur par lot + revue humaine du diff**, parce que le chantier touche des chemins que la production emprunte
(chaque connexion, chaque écriture du journal, la suppression d'un espace) et porte des invariants invisibles : une
migration qui doit précéder le code qui écrit ses colonnes, une clé étrangère en cascade qui efface aujourd'hui le
journal, un journal écrit au mieux qui ne doit jamais faire échouer l'action qu'il observe. Une relecture indépendante
en fin de chaque lot. **L'essai réel** qui clôt le chantier : Julien se connecte à un espace de test, change son mot de
passe, exporte des contacts, puis ouvre Sécurité > Journal d'audit : chaque geste y figure, avec son adresse IP, son
navigateur et son canal, et l'export CSV d'une période les contient.

## Lot J1 : qui, d'où, par où

- **Migration 0351, appliquée AVANT le code** (`migration=avant`) : `audit_log.ip` (`inet`), `agent_utilisateur`
  (texte borné), `canal` (`console`, `api`, `mcp`, `ops`, `systeme`), toutes trois facultatives (les lignes anciennes
  n'en ont pas).
- **Un contexte de requête** (`AsyncLocalStorage`) posé par un crochet `onRequest` de `src/server.ts` : l'IP du client
  (`ipIndicative`, l'en-tête de Cloudflare), le navigateur, le canal déduit du chemin par une liste blanche (`/tenants`,
  `/auth` et le consentement OAuth : console ; `/v1` api ; `/mcp` ; `/ops`). `PgAuditStore.record` le lit : aucun des
  appelants ne change. Tout autre chemin (routes publiques, webhooks) et tout ce qui tourne hors requête : `systeme`,
  sans IP ni navigateur, puisque ces routes reçoivent des machines ou les contacts d'un client.
- **L'IP et le navigateur s'effacent à 12 mois** : la purge quotidienne du journal les vide sur les lignes plus vieilles,
  le reste de la ligne vit ses 2 ans.
- **La connexion réussie** (`connexion.reussie`) au point unique `marquerConnexion`, avec sa méthode (mot de passe,
  Google, choix de l'espace, changement d'espace, invitation acceptée).
- **Le mot de passe** : lien demandé (compte existant seulement, la réponse reste la même), réinitialisé, changé, dans
  chaque espace de l'identité.
- **La console** montre l'IP, le navigateur et le canal, et les met dans l'export CSV.
- Tests : le contexte arrive dans les paramètres de l'`insert` (muté dans les deux sens), chaque chemin de session
  écrit sa ligne, l'effacement à 12 mois vise les bonnes lignes.

## Lot J2 : les gestes qui manquent

Campagnes (lancer, programmer, annuler la programmation, suspendre, arrêter, supprimer), création et suppression
d'un agent IA, blocage d'un contact, HubSpot (lien d'installation, déconnexion, import), la page Offre et l'achat de
crédit, l'identifiant de l'accès dans `mcp.ecriture`, l'ancien rôle dans `utilisateur.role_change`, le canal dans
`get_audit_log`, la méthode et le second facteur gardés au choix d'un espace, l'inventaire des `signSession(`.

**Écart au plan, décidé à l'implémentation** : le paiement s'écrit au CLIC de l'administrateur, pas au webhook de
Stripe. Le webhook ne connaît aucune personne (la ligne n'aurait pas d'auteur), la confirmation vit déjà dans les
tables d'abonnement et de crédit, et le traitement des abonnements (plus de mille lignes, quatre produits) est le chemin
de l'argent : y ajouter une écriture pour une trace sans auteur ne valait pas le risque. Les lignes s'écrivent à la
ROUTE de la console, jamais dans la fonction métier qu'elle partage avec le MCP, qui laisse déjà `mcp.ecriture`.

## Lot J3 : rien ne disparaît

- La suppression d'un espace copie d'abord son journal dans `audit_log_archive` (sans clé étrangère), avec une ligne
  « espace supprimé, par qui », purgée un an après.
- Un déclencheur refuse `UPDATE` et `DELETE` sur `audit_log` hors des fonctions de purge.
- L'export du journal par période, paginé côté serveur, au-delà des 1 000 dernières lignes.

**Tel que fait** : l'archive se fait DANS le déclencheur (une ligne supprimée par la cascade d'un espace disparu y est
copiée), donc aucun chemin de suppression ne peut l'oublier ; les purges passent par un drapeau de transaction
(`mba.purge_journal`, `set_config` local) ; la seule modification permise vide l'IP et le navigateur. Avec les deux
jaunes de la relecture de J2 (« Reprendre » s'écrit `campagne.reprise`, le choix d'espace après Google testé).

## Lot J4 : ce qu'on en dit

Politique de confidentialité (IP gardée 12 mois, journaux techniques et leur durée), Centre de confiance (« nominatif »
au lieu de « signé »), DPA v4.0 (l'archive d'un an après la fin du contrat), `documentation.md` et `features.md`.

**Tel que fait** (2026-12-08) : le Centre de confiance (« nominatif et inaltérable », la ligne de l'IP et celle de
l'archive dans le tableau des durées RGPD, leurs pages anglaises), le DPA v4.0 régénéré et redéposé dans le Drive
(annexes A et B, article 12.2, historique), `features.md` et la fiche « Retrouver qui a fait quoi » (non publique, son
empreinte), le sous-titre du journal dans la console. La politique de confidentialité vit sur www.messagingme.fr, hors
du dépôt : son paragraphe est à coller par Julien.

## Déploiement

J1 : la migration 0351 poussée seule et déployée (`migration=avant`), puis le code. J2 et J4 sans migration.

**J3 : la migration 0354 et son code dans UN push, déployés en `migration=avant`**, écart voulu à la règle « poussée
seule » : seule, elle rendrait la CI rouge (le test de rétention de l'ancien code supprime sans le drapeau, et le
déclencheur refuse), et bloquerait les pairs. Le déploiement applique la migration avant le `up` de l'API et des workers,
donc le code neuf ne tourne jamais sans elle. Entre le push et le déploiement, un déploiement d'un pair en
`migration=aucune` ferait tourner sans table deux étapes de la purge quotidienne (isolées par `etape`, une alerte) et
ferait échouer une suppression d'espace APRÈS ses étapes chez les tiers (clé Vercel, agent de Meta, compte WhatsApp,
numéro), donc un espace à moitié supprimé, rejouable une fois la migration appliquée. D'où : aucune suppression d'espace
entre le push et le déploiement, déploiement dans la foulée du push, pairs prévenus.
