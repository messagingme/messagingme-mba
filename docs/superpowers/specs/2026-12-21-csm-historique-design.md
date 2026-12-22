# Historique et recherche des séances du CSM de la console

Conception courte, validée avec Julien le 2026-12-21.

## Intention

Dans le panneau du CSM, le bouton « + » ferme la séance en cours et en ouvre une neuve. La séance fermée reste en base
(`csm_seances.ouverte = false`) jusqu'à 30 jours sans activité, mais rien ne permet de la retrouver : elle disparaît de
la vue. Julien veut retrouver ses anciennes conversations, les relire, les continuer, et chercher un mot dedans.

## Décisions de Julien (2026-12-21)

- **Relire et continuer** : un clic sur une ancienne conversation la rouvre, fiche de besoin comprise, et on peut y
  écrire de nouveau. La séance en cours passe alors dans l'historique.
- **Rétention inchangée** : 30 jours sans activité (`CSM_SEANCES_RETENTION_DAYS`), pour la raison d'origine (un fil peut
  porter ce que les outils ont lu d'un contact).
- **La recherche porte sur le texte visible** : les messages de la personne et les réponses du CSM, jamais les résultats
  bruts des outils.
- **Chacun ses séances** : un admin ne voit que les siennes, filtrées par espace ET par personne, comme toutes les routes
  du CSM.

## Approches considérées

- **A, retenue : dans le panneau, recherche faite par le serveur.** Une icône « Historique » à côté du « + » remplace le
  fil par la liste et son champ de recherche. Deux routes, aucune migration.
- **B : une page « Historique du CSM ».** Plus de place, mais on quitte l'écran que le panneau accompagne, et rouvrir une
  conversation obligerait à repasser par le panneau.
- **C : A plus une recherche plein texte en base** (`french_sans_accent`, index GIN). Trouverait « campagne » pour
  « campagnes », au prix d'une migration et d'un index recalculé à chaque pas du CSM, qui réécrit le fil. Démesuré pour
  quelques dizaines de séances par personne sur 30 jours.

## Ce qui se construit

**Serveur**

- `SeanceCsmStore.historique(tenantId, userId)` : les séances de la personne qui portent au moins un message d'elle, les
  plus récentes d'abord (`maj_le`), bornées en nombre, avec seulement leurs textes visibles extraits en SQL (rôles
  `client` et `csm`, texte non nul). Jamais le fil entier.
- `SeanceCsmStore.rouvrir(tenantId, userId, id)` : dans une transaction, ferme la séance ouverte de la personne (si
  c'est une autre), rouvre la cible et pose `maj_le = now()` (sa rétention repart de zéro). L'index partiel unique
  `csm_seances_une_ouverte` impose l'ordre : fermer, puis ouvrir. Le bail n'est pas touché : une séance fermée en plein
  pas garde le sien jusqu'à son échéance, et deux pas ne tournent jamais ensemble.
- `GET /tenants/:tenantId/csm/seances?q=` rend `{ seances: [{ id, titre, maj_le, ouverte, extrait, entree_id }] }`.
  `q` est validé par Zod (`safeParse`, borné). La comparaison ignore les accents et la casse, et se fait sur le texte
  débarrassé de sa mise en forme (`**`, `` ` ``, `[phrase](repere:cle)` réduit à « phrase »). Le titre est le premier
  message de la personne, coupé. L'extrait entoure l'occurrence, et `entree_id` désigne le message qui la porte.
- `POST /tenants/:tenantId/csm/seance/:id/rouvrir` rend la vue de la séance, comme les autres routes du CSM ; une
  séance introuvable rend 404 `introuvable`.
- Les deux routes entrent dans `tests/parite/adresses.ts` sous `CSM_DE_LA_CONSOLE`.

**Console (`web/components/PanneauCsm.tsx`)**

- Une icône « Historique » (nouvelle entrée de `Icone`, de la même famille) à côté du « + ».
- La vue liste remplace le fil : un champ de recherche (requête après une courte pause de frappe), puis la liste (titre,
  date du dernier échange, extrait avec le mot trouvé en gras, mention « en cours » sur la séance ouverte). Elle dit
  quand l'historique est vide et quand rien ne correspond.
- Un clic rouvre la séance (sauf celle en cours), remet à zéro l'état local comme le « + » (pause, repères, cadre),
  revient au fil, le fait défiler jusqu'au message trouvé et le surligne quelques secondes. Une séance fermée
  en plein travail ne reprend pas toute seule : elle attend un message (décision de Julien du 2026-12-22, qui remplace la
  reprise automatique de la première version).

**Ordre de livraison** : l'API d'abord, déployée, puis la console (un écran qui appelle une route neuve casse dès le
push). À défaut, la console tolère la route absente (404 sans code) : l'icône dit que l'historique n'est pas encore
ouvert.

**Documentation** : `features.md` (le paragraphe « La séance » du CSM), la fiche d'aide publique
`se-faire-accompagner` (donc `vitrine:aide`, ses versions anglaise et portugaise, puis `aide:charger` en production),
`documentation.md` (les deux routes), le journal.

## Non-objectifs

- Renommer, épingler ou supprimer une conversation à la main.
- Chercher dans les résultats d'outils.
- Changer la rétention.
- Un historique partagé entre les admins d'un espace.
- Un outil MCP pour le CSM de Claude Code.

## Essai réel qui clôt

Dans l'espace « Test CSM Vrtuel » : écrire au CSM, appuyer sur « + », écrire autre chose. Ouvrir l'historique, chercher
sans accent un mot de la première séance, l'ouvrir : le message trouvé est surligné. Y écrire : le CSM répond en
tenant compte de ce qui s'est dit avant, et la seconde séance est dans l'historique.

## Laissé au constructeur (mes choix, à corriger au besoin)

- Le nom et le dessin de l'icône, la durée de la pause de frappe, le nombre maximal de séances listées, la longueur du
  titre et de l'extrait.
- Quand plusieurs messages portent le mot, l'extrait vient du plus récent.
