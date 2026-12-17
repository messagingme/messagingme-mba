# La vitrine portugaise complète (2026-12-17)

Julien, le 2026-12-17 : « il faut qu'on ait le site vitrine similaire en portugais que dans les autres langues ; pour les
vidéos, prends les vidéos en anglais ; sinon les clients vont pas comprendre s'il manque des trucs ». Le pilote
(`2026-12-16-vitrine-portugais.md`) avait onze pages ; l'anglais en a 123.

## Ce qui change

- **Lot A, les pages commerciales (52 pages)** : fonctionnalités, solutions, cas d'usage, intégrations, guides,
  comparatif, opt-in, la doc développeurs (dont les pages « Depuis Claude Code »), Démarrer, la confiance, les outils,
  le contact, le livre blanc, les pages Shopify. Adresses portugaises dans `jumelles-pt.ts`.
- **Lot B, le centre d'aide (60 pages)** : `/pt/ajuda/`, même mécanique, plus les mots de la recherche (`data-mots`).
  Livré le même jour, en huit lots de traduction ; le français que l'aide cite exprès (`FRANCAIS_CITE_PT`).
- Même outil que le pilote : chaque page portugaise est sa jumelle française passée aux dictionnaires de `portugais/`.
  Elle prend les images, les **films** et la bulle de l'anglais, et la console en anglais.
- Le menu et le pied portugais deviennent complets, comme l'anglais.
- Les jumelles française et anglaise générées par `cas.ts` et `aide.ts` déclarent leur jumelle portugaise (hreflang),
  le sitemap et `llms.txt` listent les pages portugaises.
- Le formulaire de contact portugais revient sur ses pages portugaises (`src/http/contact-vitrine.ts`, un
  déploiement de l'API) ; `site.js` a ses phrases de démo en portugais.

## Traduction

Les unités à traduire sont extraites de chaque page française (texte, attributs, JSON-LD, avec la phrase entière et
la traduction anglaise en regard), par lots d'environ 40 000 caractères. Deux agents traduisent à la fois, sur la
consigne commune (vouvoiement en « você », terminologie du pilote, pas de tiret cadratin, faits propres à la France
signalés et non inventés). Un script rebâtit les dictionnaires ; le générateur dit ce qui reste en français.

## Méthode de livraison

**En direct, par lot, avec une relecture indépendante en fin de lot.** Pages statiques, réversibles par un revert, et
critères mécaniques (aucun reste de français, chaque entrée sert, chaque page égale à sa génération, hreflang
réciproque) ; seule la qualité de la langue demande un œil, d'où la relecture.

L'essai réel qui clôt : Julien ouvre les pages portugaises sur son téléphone et envoie le formulaire de contact portugais
(détail ci-dessous).

## Tests

`tests/vitrine-portugais.test.ts` couvre déjà la génération, les restes et les entrées mortes, pour toute page de
`JUMELLES_PT`. Il gagne le menu complet et le retour du formulaire. Les tests qui supposaient le pilote s'adaptent.

## Essai réel qui clôt

Julien ouvre sur son téléphone l'accueil portugais, une page de fonctionnalité avec son film, une page de solution et
une page d'aide, passe d'une langue à l'autre par les drapeaux, et envoie le formulaire de contact portugais.
