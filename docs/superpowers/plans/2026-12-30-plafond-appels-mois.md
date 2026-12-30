# Plafond d'appels par mois : 10 000 en Free, 50 000 en Solo

Décision de Julien du 2026-12-30 : 10 000 appels par mois en Free et 50 000 en Solo, comptés à partir du 1er janvier 2027.
Les petits usages restent gratuits, les intégrations qui tournent toute la journée passent au Solo.

**Mesuré avant d'écrire** (production, lecture seule, deux jours pleins, 28 et 29 décembre) : sur 42 espaces Free qui
appellent, 30 restent sous 10 000 par mois à leur rythme, 12 passent au-dessus, dont la moitié butent déjà sur leurs 1 000
par jour. Aucun au-dessus de 50 000. À 1 000 par jour au plus, personne n'est bloqué avant le 10 du mois.

## Méthode de livraison

**En direct, puis UNE relecture indépendante du diff.** Le chemin est celui de chaque appel à l'API et au MCP : une erreur
y coupe des intégrations, et un refus à tort ne se rattrape pas. Mais le mois se pose sur un mécanisme qui existe (le
jour), ses critères sont tous testables, et un levier l'éteint sans déployer (`API_PLAFOND_JOUR=0`).

**L'essai réel qui clôt le lot** : les premiers vrais cas, relus par sonde (essai 472). À 1 000 appels par jour, personne
n'atteint 10 000 avant le 10 janvier : vers cette date, le premier espace refusé doit voir son compte s'arrêter à 10 000,
avoir reçu l'e-mail des 80 % puis celui du plafond, une fois chacun, et pouvoir encore lire et prendre une formule.

## Ce qui est décidé

1. **La grille** : `Limites.appelsMois`, `null` au-delà du Solo et dans une relation d'agence.
2. **Le compte** : mois civil de Paris, au compte (partagé par ses numéros). Il ne compte QUE les appels servis : ni ceux
   que la minute, l'heure ou le jour refusent (une boucle bloquée chaque jour ne vide pas son mois), ni ceux qu'il refuse
   lui-même (une Free bloquée qui passe en Solo ne paie pas ses refus). Il se compte donc dans une seconde instruction,
   sous son plafond, pour les seuls espaces plafonnés. Un compteur muet laisse passer.
3. **Le refus** : 429 `quota_exceeded`, `limite: 'appelsMois'`, `x-monthly-*`, `retry-after` jusqu'au 1er ; sur `/mcp`, un
   résultat d'outil que l'assistant redit.
4. **L'achat reste possible** : `get_plan`, `subscribe_pro`, `get_billing` et `contact_support` répondent même plafond
   atteint (l'heure, le jour ou le mois). Sans eux, l'assistant d'un espace bloqué jusqu'au 1er ne pourrait plus payer.
5. **Le préavis** : la ligne de chaque résultat d'outil dit le mois, et demande à l'IA de prévenir la personne à 80 % ; un
   e-mail à 80 % et un au plafond, en neuf langues. Le mois atteint fait taire les e-mails du jour et de l'heure, dont le
   « jusqu'à minuit » serait faux.
6. **L'annonce** aux espaces qui dépassent à leur rythme actuel : le texte et la liste sont montrés à Julien, qui dit oui
   avant tout envoi.
7. **Le suivi** : `/ops`, onglet « Appels », dit le compte du mois et son plafond.

## Tests

`tests/plafond-mois.test.ts` (le refus, le jour qui n'entame pas le mois, minuit de Paris, avant la date, le levier, la
panne), et les tests du jour étendus : MCP, instructions, e-mails, `/ops`, grille, vue de l'offre, doc publique.

## Déploiement

Sans migration. API et workers avant le 1er janvier, puis le plugin (sa FAQ), puis `aide:charger`. La console se publie
au `git push` : ses champs neufs sont facultatifs, elle tolère l'API d'avant.

## Cas connu, laissé tel quel

Un Solo qui redescend en Free au milieu du mois, au-dessus de 10 000 appels, attend le 1er : la même règle que son quota
de modèles du mois.
