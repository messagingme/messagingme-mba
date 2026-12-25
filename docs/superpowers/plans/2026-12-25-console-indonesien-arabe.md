# Deux langues de plus : l'indonésien partout, l'arabe à l'arrivée

Demande de Julien du 2026-12-25 : « dans le tunnel de la console, possible de rajouter 2 autres langues, indonesien et
arabe ? ». Sur l'étendue de l'arabe, il a choisi « Tunnel d'abord ».

## Ce qui est décidé

- **L'indonésien (`id`)** : toute la console et tous nos e-mails, comme les cinq langues du 22 décembre.
- **L'arabe (`ar`)** : l'inscription, la connexion, le tunnel du numéro, la fenêtre de bienvenue et nos e-mails, de droite à
  gauche. Le menu, l'entête et le reste de la console s'affichent en anglais.
- **La langue d'ouverture** : l'Indonésie ouvre en indonésien ; l'Arabie saoudite, l'Égypte, la Jordanie et leurs voisins en arabe.
  Les Émirats, le Qatar, le Koweït et Bahreïn ouvrent en anglais, sauf navigateur en arabe.
- **Un navigateur en arabe au Maroc, en Algérie ou en Tunisie ouvre en français** : une console entière dans une langue vaut
  mieux qu'un tunnel en arabe suivi d'une console en anglais.
- **Les chiffres restent 0 à 9 en arabe**, ceux des numéros de téléphone et des codes de Meta.
- **Les boutons de la fenêtre de Meta se citent en anglais** dans les deux langues, comme en turc : nous n'avons pas relevé ses
  écrans dans ces langues.

## Interfaces

- `web/lib/partage/langues.ts` : `LANGUES` à neuf, `estPartielle(l)` et `sensDe(l)`.
- `web/lib/i18n.tsx` : `ZoneLangue` écrit le contenu d'une page de l'arrivée dans la langue partielle et dans son sens ;
  `HorsZoneLangue` garde la coquille en anglais. `web/lib/locale.ts` : `pageDeLArrivee(chemin)`.
- Les composants de l'arrivée posent leurs marges par le sens de lecture (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`).
- Migration 0391 : quatre contraintes de langue élargies, sans donnée touchée.

## Tests

- Unitaires : la règle d'ouverture (l'arabe cède au pays francophone), les pages de l'arrivée, chaque e-mail dans chaque langue,
  un numéro de téléphone isolé dans une phrase arabe.
- De bout en bout : l'inscription et le tunnel en arabe à 360, 768 et 1 280 px, le menu resté en anglais, l'Indonésie.

## Déploiement

1. Le code entier, les deux langues ABSENTES du choix de la console (`PAS_ENCORE`, `web/lib/locale.ts`) : Vercel publie au push,
   et l'API d'avant refuserait une inscription en indonésien.
2. L'API et les workers, migration 0391 en `avant` : l'ancien code n'écrit que les sept langues d'avant.
3. La console propose les deux langues, avec la documentation.

## Méthode de livraison

**En direct, avec une relecture indépendante du diff en fin de lot.** La production emprunte l'inscription et le tunnel, mais
le changement ajoute deux langues sans modifier celles d'avant, et se retire en les ôtant du choix.

**L'essai réel qui la clôt** : sur un téléphone réglé en arabe puis en indonésien, une inscription complète jusqu'au choix de la
formule, l'e-mail de confirmation lu dans la langue, et la fenêtre de Meta ouverte. Et une relecture par une personne dont
c'est la langue : aucun de ces textes n'a été relu par un locuteur.
