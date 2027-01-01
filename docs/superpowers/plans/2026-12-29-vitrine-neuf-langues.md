# La vitrine dans les neuf langues de la console, et chacun arrive dans la sienne

> **Pour l'agent qui exécute :** superpowers:executing-plans, lot par lot, sur la tête d'`origin/main` (l'arbre partagé a des centaines de commits de retard).

**Demande** (Julien, 2026-12-29) : traduire app.messagingme.fr dans les langues de la console, sauf le français, l'anglais et le portugais déjà faits. Selon l'IP,
chacun arrive dans la bonne langue : Amérique du Sud et centrale (sauf Brésil) en espagnol, Asie en anglais sauf l'Indonésie, Afrique francophone en français, reste
de l'Afrique en anglais. « Sois rigoureux là-dessus aussi. »

**Langues à ajouter** (`LANGUES`, `web/lib/partage/langues.ts`) : espagnol, allemand, italien, indonésien, turc, puis arabe.

## Ce qui existe

- Trois langues : le français à la racine, `/en/`, `/pt/`. **Aucune redirection par pays** : tout visiteur qui tape app.messagingme.fr arrive en français.
- 132 pages publiques par langue. Les pages portugaises sont générées depuis les françaises (`scripts/vitrine/portugais.ts` et ses dictionnaires).
- Vercel connaît le pays du visiteur (`x-vercel-ip-country`) ; les règles de `/prix.json` s'en servent déjà en production.
- La console a une carte pays vers langue (`langueDuPays`), proche de celle-ci, mais qui ne sert qu'à défaut du navigateur. Elle ne change pas.

**Volume, mesuré sur le portugais** : 7 324 textes, 715 000 caractères par langue, dont 58 % pour le centre d'aide.

## Approches

**Rediriger**

| | Pour | Contre |
|---|---|---|
| **A. Retenue : règles Vercel sur l'accueil, `site.js` sur les pages intérieures** | Accueil dans la bonne langue sans rien voir ; aucun serveur à nous dans le chemin ; mécanisme déjà en production | Deux endroits, une seule table |
| B. Un middleware Vercel | Tout au même endroit | Du code exécuté avant chaque page française ; en panne, le site l'est aussi |
| C. `site.js` partout | Le plus court | L'accueil s'affiche en français, puis saute |

**Traduire** : le générateur portugais est généralisé à toutes les langues. Une traduction automatique dans le navigateur est écartée (rien pour Google).

## La carte des pays

Une seule table, `langueDuSite(pays, navigateur)` (`scripts/vitrine/langue.ts`). Elle couvre les 250 codes de pays. **Décision de Julien (2026-12-29) : la langue
officielle** là où la règle par continent la contredisait (20 pays).

| Langue | Pays |
|---|---|
| Français (37) | FR MC, GP MQ GF RE YT BL MF PM NC PF WF TF, HT, MA DZ TN EH MR SN CI ML BF NE TG BJ GN GA CG CD CF TD DJ KM BI MG |
| Espagnol (23) | ES AD, MX GT HN SV NI CR PA, CU DO PR, CO VE EC PE BO CL AR UY PY SR, GQ |
| Portugais (8) | BR PT, AO MZ CV GW ST, TL |
| Allemand | DE AT LI |
| Italien | IT SM VA |
| Turc | TR |
| Indonésien | ID |
| Arabe (10) | SA OM JO IQ SY YE PS EG LY SD |
| La première langue du navigateur choisit | BE (fr, sinon en), CH (de, fr, it, sinon en), LU (fr, de, sinon fr), CA MU SC RW VU (fr, sinon en), CM (en, sinon fr) |
| Anglais | tous les autres : reste de l'Asie, du Golfe, de l'Afrique, de l'Europe, États-Unis, Océanie, et tout pays inconnu |

La Guyane (GF) est française : elle échappe à la règle « Amérique du Sud ». Une langue pas encore en ligne retombe sur l'anglais.

## Quand on redirige

1. Seulement **à l'arrivée**, sur une adresse **française** (sans préfixe). `/en/tarifs` partagé par quelqu'un reste en anglais.
2. **Le choix l'emporte** : un clic sur la planète est retenu (cookie `mm-langue`, un an, posé au clic seulement) et n'est plus jamais contredit.
3. Jamais pendant la navigation dans le site, ni depuis la console (la page précédente est chez nous) : un lien de la console vers le site ne porte plus `noreferrer`.
4. **Jamais pour un robot** (Google, assistants IA, aperçus de liens). Googlebot lit surtout depuis les États-Unis : redirigé, il ne verrait plus l'accueil français.
5. Redirection temporaire (307), avec les paramètres gardés (`utm_*`, `fbclid`, `src`) : sans eux, les publicités perdent leur attribution.
6. Pages intérieures : `site.js` demande `/langue.json` (servi par pays, fermé dans `robots.txt` comme `/prix.json`) et suit le `hreflang` de la page. Le site d'avant passe dans l'adresse
   (`depuis`), sinon la provenance et Google Analytics ne verraient que nous.

## Méthode de livraison

**En direct, lot par lot, avec une relecture indépendante en fin de lot.** Pages statiques, réversibles par un revert, critères mécaniques. Les traductions partent
en agents, **deux à la fois au plus**, sans workflow. Chaque langue est relue par un second agent, l'argent, les résiliations et les consentements d'abord.

L'essai réel qui clôt : le site ouvert depuis le Maroc, Dubaï et la France, puis chaque langue sur le téléphone de Julien (détail en fin de plan).

**Coût, en ordre de grandeur** : un million de jetons par langue (traduction et relecture), donc cinq à six millions en tout. Quatre à six heures de travail de
Claude, CI comprise, hors approbations de Julien.

## Lot 1 : la redirection, avec les trois langues d'aujourd'hui

Rien à traduire, et l'effet est immédiat pour tous les pays anglophones et le Brésil.

- `scripts/vitrine/langue.ts` (`npm run vitrine:langue`), sur le modèle de `prix.ts` : la carte (la console n'en a pas l'usage, elle n'y entre pas), et elle écrit les règles de `site/vercel.json` et `site/langue/*.json`.
- `site/site.js` : le choix retenu au clic, le saut des pages intérieures. `site/robots.txt` : `/langue.json` fermé.
- **Tests** : les règles rejouées sur les 250 codes, sans pays, avec cookie, venant du site, pour chaque robot connu, et pour chaque navigateur des pays à plusieurs
  langues ; chaque code dans une ligne et une seule ; les pages `/en/` et `/pt/` jamais redirigées ; paramètres gardés.
- **Vérifié en ligne** : France et États-Unis, avec et sans agent de robot, paramètres compris.

## Lot 2 : l'outillage pour N langues (écrit le 2026-12-30)

- Le registre `langues-traduites.ts` : une langue = une configuration, un dossier de dictionnaires, une table d'adresses. La compilation et les tests
  disent ce qui lui manque ; la marche à suivre est dans `documentation.md` (« Ajouter une langue au site »).
- La planète et les `hreflang` se génèrent partout, l'en-tête d'une langue neuve aussi, depuis le français.
- **Vitesse** : 132 pages portugaises en 17 s au lieu de plus de 170, hors chargement des modules (payé une fois pour toutes les langues).
- **Critère tenu** : les 45 pages anglaises, les 132 portugaises et les 397 en-têtes ressortent identiques à l'octet près.
- **Liens français** : ceux de nos e-mails et de `get_setup_state` portent `?langue=fr`. Pas ceux du CSM ni du plugin, contrairement à ce qui était prévu :
  ils donnent la même adresse française à quelqu'un qui parle anglais ou turc, et la redirection le sert mieux.
- API : les neuf langues et leurs pages de retour sont connues. **À déployer avant la première langue.** Les adresses `/es/contacto/`, `/de/kontakt/`… y sont fixées.

## Lots 3 à 7 : espagnol, allemand, italien, indonésien, turc

**Espagnol écrit le 2026-12-30** : 133 pages publiées en une fois, centre d'aide compris. Turc : pas commencé.

**Allemand écrit le 2026-12-30** (demande de Julien : « Lance l'allemand ») : 133 pages, même méthode, prix de Meta en Allemagne.

**Italien écrit le 2026-12-30** (demande de Julien : « Lance l'italien ») : 133 pages, même méthode, prix de Meta en Italie.

**Indonésien écrit le 2027-01-01** (demande de Julien : « Lance l'indonésien ») : 134 pages, même méthode, prix de Meta en Indonésie.

L'espagnol d'abord, il ouvre 25 pays. Chaque langue se publie en deux temps : les pages commerciales (68), puis le centre d'aide (64) ; entre les deux, les liens
d'aide mènent à l'anglais.

- **Ton** : celui de la console (usted, Sie, siz, Anda ; l'italien se relève dans `it.json`). Espagnol neutre, lisible en Espagne et en Amérique latine.
- **Un écran de la console se cite avec son libellé réel**, pris dans `web/lib/langues/<langue>.json`, jamais retraduit.
- Images et films : ceux de l'anglais, comme le portugais. Aucun fait propre à la France n'est transposé ni inventé.
- À l'ouverture : la langue entre dans la liste en ligne (la redirection suit seule) et dans `VITRINE` (`web/lib/locale.ts`) ; plan du site, `llms.txt`, liens
  d'aide de la console et des e-mails ; phrases qui comptent les langues dans `features.md`, `documentation.md` et les fiches d'aide.
- **Tests, par langue** : page égale à sa génération, aucun français resté (JSON-LD compris), aucune entrée morte, `hreflang` réciproque, menu et pied complets,
  console ouverte dans la bonne langue, prix convertis dans chaque devise.
- **Vu par Claude avant de pousser** : accueil, tarifs, une page d'aide, bureau et téléphone. L'allemand et l'indonésien débordent plus vite que le français.

## Lot 8 : l'arabe

À part, parce que le site se lit alors de droite à gauche : une centaine de règles de `site.css` nomment la gauche ou la droite. Numéros, codes et prix isolés dans
le texte. Les captures restent en anglais, et la console n'est en arabe que jusqu'à la connexion du numéro : la page le dit.

## Ce que ça coûte ensuite

🔴 **Chaque phrase française retouchée devra partir en huit langues au lieu de deux**, sinon la CI est rouge. `vitrine:langues` en fait une passe, mais toute session qui
touche le site ou une fiche d'aide publique paie ce surcoût. La règle entre dans `CLAUDE.md` au lot 2.

Personne dont c'est la langue n'aura relu : à demander avant de faire de la publicité dans un pays.

## Essai réel qui clôt

- Lot 1 : Rania ouvre app.messagingme.fr au Maroc (français), Stan à Dubaï (anglais), Julien en France ; chacun change de langue, ferme, revient.
- Par langue : Julien ouvre sur son téléphone l'accueil, les tarifs, une page d'aide, et envoie le formulaire de contact.
