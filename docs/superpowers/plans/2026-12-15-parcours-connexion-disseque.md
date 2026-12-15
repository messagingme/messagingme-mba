# Le parcours de connexion du numéro, disséqué

**But.** Savoir, pour chaque client, par où il passe pour connecter son numéro (la console, le lien de Claude Code,
Claude lui-même), à quelle étape il bute et ce que Meta lui a répondu. Le 2026-12-15, deux échecs de la fenêtre de
Meta (Geral la veille, p1xel le soir) ne se lisaient qu'en recoupant une alerte Telegram, le journal de l'espace et une
sonde en production ; et Claude, qui attendait dans le terminal, ne voyait rien de l'échec.

## Lot 1 : l'échec de la fenêtre, dit par Claude

1. **État** (`src/otp/etat-connexion.ts`). `EtatConnexion.fenetreSansRetour` : l'heure de la dernière fenêtre de Meta
   rendue sans retour (`numero.contact_perdu`) dans l'heure, dite seulement tant qu'aucun numéro de Meta n'est relié (ou
   que sa coexistence est coupée). Dépendance requise `fenetreSansRetour(tenantId)`, lue au journal de l'espace
   (`PgAuditStore.derniere`, index `(tenant_id, at desc)`). L'empreinte la porte : l'attente se réveille à chaque
   nouvel échec, et une seule fois.
2. **Claude** (`src/mcp/connexion-numero.ts`). Tant qu'un code n'est pas arrivé après l'échec, la suite de
   `watch_whatsapp_connection` dit à la personne d'aller au bout de la fenêtre si elle est ouverte, puis « Reprendre la
   connexion » sur la page (le libellé de `ContactPerdu.tsx`, tenu égal par un test), sans redémarrer ni tout refaire ;
   un lien neuf si la page est fermée ou l'heure passée. La vue de l'état porte `fenetre_sans_retour_le`.
3. **Câblage** (`src/index.ts`) : l'état du MCP et la route `GET /connexion-numero` (la même lecture).
4. **Tests** : l'état (dit, borné à l'heure par la dépendance, tu quand le numéro est relié), l'empreinte (change avec
   l'échec, stable ensuite), la suite (avant un code, pas après), le libellé égal à celui de la page.

## Lot 2 : chaque étape tracée, et sa frise dans /ops

1. **Les étapes de la page** : `POST /embedded-signup/etape` (même garde que la connexion, console ou lien), une liste
   fermée : page ouverte (sans numéro relié, une fois par demi-heure), fenêtre de Meta ouverte, annulée par Meta (avec
   l'écran où elle l'a été), erreur de Meta (son code). Chacune au journal de l'espace, qui dit déjà le lien de Claude
   Code. Pas de « fenêtre bloquée » : la minuterie de la page part à presque chaque connexion (relecture du lot).
2. **Les étapes du serveur** : l'échec de l'enregistrement après la fenêtre (son statut seul). Les outils de Claude y
   sont déjà (`mcp.ecriture`, l'outil en cible) ; le code capté d'un numéro fourni reste hors du lot.
3. **La frise** : l'onglet « Connexions » de /ops, par espace, le parcours de connexion du numéro, étape par étape, avec
   l'heure, le passage (console, lien de Claude Code, Claude) et le détail ; les espaces qui ont commencé sans finir en tête.
4. **Tests** : la liste fermée (une étape inconnue refusée), le journal de chaque étape, la frise sur un parcours
   fictif, la garde d'un autre espace.

## Méthode de livraison

**Implémenteur par lot + revue humaine du diff**, une relecture indépendante en fin de chaque lot : la connexion du
numéro est le chemin que chaque nouveau client emprunte, et `watch_whatsapp_connection` parle à la personne au moment
où elle bute ; une consigne fausse la ferait tourner en rond. Aucune migration (le journal et son index existent).

**L'essai réel qui clôt le lot 1.** Sur la SANDBOX, par Claude Code : `start_whatsapp_connection` en coexistence, ouvrir
le lien, fermer la fenêtre de Meta par la croix ; l'attente en cours se réveille et dit « Reprendre la connexion ».
**Celui du lot 2** : le même parcours, puis la frise de la SANDBOX dans /ops montre chaque étape et le lien de Claude Code.
