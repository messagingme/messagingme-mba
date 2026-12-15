# La ville Scaleway et la poste des e-mails dans /ops (2026-12-15)

## Le besoin

Julien veut retrouver dans `/ops` les deux jouets de simulation faits en artifacts : « La ville Scaleway » (l'hébergement,
ses coûts, ses bancs et incidents) et « La poste des e-mails » (qui reçoit quel e-mail, quand, et ce qui casse quand Resend
refuse). Aujourd'hui ce sont deux pages claude.ai privées à son compte.

## La contrainte qui décide de la forme

Le dépôt est PUBLIC. La ville porte la facture Scaleway, des coûts, des noms de clients et le récit des incidents : elle ne
peut entrer ni dans le dépôt, ni dans `web/public`, ni dans la vitrine, ni dans le paquet JavaScript de la console (que
n'importe qui télécharge). Les pages vivent donc EN BASE, chargées par une session d'exploitation, et l'API ne les rend
qu'à une session d'exploitation.

## Ce que fait le lot (première étape)

1. **La table `ops_pages`** (migration 0357) : une ligne par page (clé, HTML, note, auteur, date), le HTML borné à 3 Mo.
2. **Les routes `/ops/pages`** (`src/http/ops-pages.ts`, classe `session-ops`, même garde que le reste de `/ops`) :
   - `GET /ops/pages` : les pages connues (liste fermée dans le code), chargées ou non, avec leur taille, auteur et date ;
   - `GET /ops/pages/:cle` : le HTML d'une page chargée, `Cache-Control: no-store` ;
   - `PUT /ops/pages/:cle` : charger une version (un document HTML complet), avec la note obligatoire de `/ops`, signée
     de l'adresse de l'exploitant et journalisée.
3. **L'onglet « Villes » de la console `/ops`** (`web/components/OpsVillesCard.tsx`) : la liste des deux pages, « Ouvrir »
   affiche la page dans un cadre isolé (`sandbox="allow-scripts"`, sans `allow-same-origin` : elle ne voit ni le jeton
   ni le stockage de la console), « Charger une version » prend un fichier `.html` et une note. L'onglet tolère l'absence
   de la route (une console publiée avant l'API dit que la route n'est pas encore en production).
4. **La doc** : le manuel (§ `/ops`), le journal, le backlog.

Le contenu initial se charge par l'onglet : `docs/prive/ville-scaleway.html` et `docs/prive/poste-des-emails.html`
(non versionnés). Les polices manuscrites ne chargent pas dans la console (sa CSP refuse Google Fonts) : les pages
tombent sur leurs polices de repli, sans rien perdre d'autre.

Hors périmètre, au backlog : nourrir les pages des vrais chiffres (registre, files, pool, compteurs de Resend) au lieu
des valeurs relevées ; c'est la seconde étape.

## Interfaces

- `PgOpsPagesStore` : `lister()`, `lire(cle)`, `ecrire(cle, html, note, par)`.
- `registerOpsPages(app, { store }, garde)` ; `PAGES_OPS` : la liste fermée des pages (clé, titre, résumé).
- Console : `lirePagesOps`, `lirePageOps`, `chargerPageOps` dans `web/lib/api/compte.ts`.

## Tests

- `tests/ops-pages.test.ts` : sans session d'exploitation, 401 sur les trois routes ; une clé hors de la liste, 404 ;
  la note manquante, 400 ; un corps qui n'est pas un document HTML, 400 ; trop gros, refusé ; un chargement réussi passe
  l'auteur au magasin ; une page jamais chargée, 404 ; la réponse porte `no-store`.
- L'auto-attaque (`FAUSSES_AUTORITES`) et `tests/scope-tenant.test.ts` voient le module neuf.
- Chaque test vérifié dans les deux sens.

## Méthode de livraison

**Implémenteur par lot, puis une relecture indépendante du diff**, parce que le lot touche la frontière de sécurité de
`/ops` (une garde d'exploitation, une page fournie par un humain affichée dans la console) et deux fichiers de câblage
partagés (`src/server.ts`, `src/index.ts`), avec une migration en production. Les critères de l'API se vérifient par des
tests ; l'onglet demande un œil.

**L'essai réel qui clôt la feature** : après le déploiement de l'API (migration `avant`), Julien charge les deux pages
par l'onglet « Villes » de `/ops`, les ouvre, et vérifie qu'elles s'animent dans leur cadre ; puis on relit en base
(`ops_pages`, deux lignes, leur taille et leur auteur).

Fait le 2026-12-15 : les deux pages chargées par Julien, relues en base, leur affichage vérifié sous la CSP réelle de la
console (le journal technique, même date).

## Déploiement

Migration 0357 en `avant` (une table neuve que seul le code neuf lit) : `gh workflow run deploy-scaleway.yml --repo
messagingme/messagingme-mba --ref main -f migration=avant -f commit=<sha>`, puis l'approbation de Julien. La console part
avec le push et dit « pas encore en production » tant que l'API n'a pas la route.
