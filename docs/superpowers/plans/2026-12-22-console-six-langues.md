# La console en six langues, choisie dès la fenêtre de bienvenue

Demande de Julien du 2026-12-22 : dans la fenêtre qui s'ouvre quand un espace vient d'être créé, une première question
en haut, « Choisissez votre langue », avec de petits drapeaux ; français, anglais, espagnol, portugais, allemand, italien.

Le même jour, Julien y a ajouté le **turc** : la console en parle donc sept. Là où ce plan dit « six » ou « quatre langues
neuves », il décrit les lots 1 et 2, livrés avant lui.

## Ce qui est décidé

- **Toute la console** est traduite dans les quatre langues neuves (lots 1 et 2). La doc développeurs et `/ops` restent en
  français et en anglais.
- **Le portugais est celui du Brésil**, comme la vitrine `/pt/` et l'aide `/pt/ajuda/`.
- **La langue d'ouverture** : un lien `?lang=`, puis le choix mémorisé, puis la langue du navigateur si c'est l'une des
  six, puis le pays de l'adresse IP, puis l'ANGLAIS. Un navigateur muet ouvrait en français : il ouvre en anglais.
- **Les e-mails suivent** la langue choisie dans la fenêtre : français ou anglais dès le lot 1 (les quatre autres les
  reçoivent en anglais), les six au lot 3.
- Le film de bienvenue reste en anglais pour les quatre langues neuves.

## Approches

1. **Un dictionnaire par langue, cherché par le texte anglais** (retenue). Les appels `t('fr', 'en')` ne changent pas ; un
   texte sans traduction s'affiche en anglais, donc un lot voisin qui ajoute un texte ne casse rien.
2. Une troisième, quatrième… chaîne à chaque appel : illisible, et chaque session devrait écrire six langues.
3. Une bibliothèque d'internationalisation et des clés : des milliers d'appels à réécrire, pour le même écran.

## Comment c'est fait

- `web/lib/locale.ts` : `Langue` (les six) et `Locale` (la BASE, `fr` ou `en`). `useLocale().locale` reste la base : tout
  `locale === 'en' ? … : …` existant rend l'anglais pour les quatre langues neuves, sans qu'on y touche.
- `web/lib/dictionnaire.ts` : la recherche (texte exact, puis motif pour un texte à trous, puis l'anglais).
- `web/lib/langues/<langue>.json` : les traductions, chargées seulement quand la langue est choisie.
- `web/app/pays/route.ts` : rend le PAYS que Vercel déduit de l'IP (`x-vercel-ip-country`), jamais l'IP. Appelée seulement
  si ni le lien, ni le choix, ni le navigateur ne donnent l'une des six ; gardé le temps de l'onglet, jamais en base.
- `web/components/ChoixLangue.tsx` et `Drapeau.tsx` : les six drapeaux, dessinés (Windows n'affiche pas les emojis
  drapeaux). Dans la fenêtre de bienvenue ; ailleurs, la planète de
  `LocaleToggle.tsx` : à gauche du logo dans l'en-tête, en haut à droite des pages sans session (demande de Julien en cours
  de lot, la langue quitte le menu du compte).
- `scripts/langues.mts` (`npm run console:langues`) : relève les textes de la console, dit ce qui manque et ce qui ne sert
  plus. Un manque n'est PAS un rouge de CI : il s'affiche en anglais.

## Lots

1 et 2, en UNE mise en ligne : le mécanisme, la question, la langue d'ouverture, et toute la console traduite, l'assistant de
   campagne compris (il n'était écrit qu'en français). Les liens `?lang=en` de la vitrine portugaise passent à `?lang=pt`.
   Console et vitrine seules, aucune API.
   Puis le turc, en une seconde mise en ligne de la console seule : une entrée de plus dans `LANGUES`, un dictionnaire, un
   drapeau, un pays.
3. Les e-mails, et « Traduire les messages reçus » dans les sept langues (`LangueConsole`, `src/traduction/traduire.ts`) : contrainte de langue élargie (`identities`, `inscriptions_attente`, `emails_produit_textes`), textes en
   six langues, la langue de l'inscription envoyée telle quelle. Migration `avant`, puis l'API, puis la console.

## Tests

- Unitaires : la règle d'ouverture (les cinq sources dans l'ordre, l'anglais à la fin), la recherche (exact, homonyme, motif,
  repli), la parité des trous `{0}` entre l'anglais et chaque traduction, aucune traduction vide.
- De bout en bout : la question dans la fenêtre, un clic change l'écran et les e-mails, un navigateur allemand ouvre en
  allemand, un navigateur néerlandais au Brésil en portugais, un néerlandais aux Pays-Bas en anglais.

## Méthode de livraison

**En direct**, avec une relecture indépendante par lot : aucun chemin d'envoi ni de facturation n'est touché, le retour
arrière est un push, et les critères se vérifient par des tests. Le lot 3 touche une migration : relecture humaine du diff.

**L'essai réel qui clôt la feature** : Julien crée un espace avec un navigateur en espagnol, voit la fenêtre en espagnol,
passe à l'italien d'un clic, et relie un numéro sans rencontrer de français.
