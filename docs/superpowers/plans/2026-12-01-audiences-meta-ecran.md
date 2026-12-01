# Lot 3 : créer une audience Meta depuis la console

Les deux routes du lot 1 sont déployées, l'entretien du lot 2 tourne, et personne ne peut s'en servir : il n'existe
aucun écran. Ce lot ajoute le geste là où le client regarde déjà ses audiences, dans le formulaire de publicité.

## Ce que l'écran dit aujourd'hui, et qui devient faux

`SectionAudiences` (`web/components/PubFormulaire.tsx`) affiche, quand le compte publicitaire n'a aucune audience :
« Aucune audience dans ce compte publicitaire. **Elles se créent dans le Gestionnaire de Meta.** » C'est précisément
ce que ce lot rend faux, et la phrase se corrige dans le même commit (règle du dépôt : un comportement ajouté ou
retiré se cherche dans le TEXTE de la console).

## Le geste, dans sa plus petite version qui marche

Un bouton **« Créer une audience depuis vos contacts »** sous la liste des audiences du compte, qui ouvre la modale
unique du repo (taille `petite`) :

- un champ pour le nom, celui que le client verra dans son Gestionnaire de publicités ;
- une phrase qui dit QUI partira et qui ne partira pas, en reprenant les trois exclusions du lot 1 (qui a répondu
  STOP, un contact bloqué, une fiche sans numéro) ;
- le bouton de création, puis le suivi.

🔴 **Le segment est « tous vos contacts joignables », et c'est délibéré pour ce lot.** C'est la question que Julien a
posée (« quelqu'un est venu nous parler »), et la route accepte déjà des critères fins. Embarquer le panneau de
filtres du mini-CRM dans cette modale est un chantier à part, qui n'apporte rien tant que personne n'a utilisé le
geste simple. Le lot 4 le fera en réutilisant `ContactFilterPanel`, pas en réécrivant un sélecteur.

Sous la liste, le **suivi** des audiences déjà construites (`GET /pubs/audiences/listes`) : leur nom, ce que Meta a
reçu, leur statut, et la cause d'une erreur d'entretien. ⚠️ Le compte que Meta rend pour une audience est un plancher
d'affichage (mesuré le 2026-12-01, 1000 pour 26 001 empreintes) : l'écran montre ce que NOUS avons poussé et ce que
Meta a dit avoir reçu, jamais un « nombre de personnes reconnues », qui n'existe pas.

## Méthode de livraison

**Implémenteur par lot, avec revue humaine du diff ET essai au navigateur.** Pas feature-loop : la règle du dépôt
exclut l'UI de la boucle, et surtout un test d'interface est écrit par celui qui a écrit le composant, donc il vérifie
ce que son auteur a pensé à vérifier. Le chemin, lui, fait sortir des numéros de contacts vers Meta sous le jeton du
client : ce que l'écran annonce doit être exactement ce que la route fait.

L'**essai réel qui clôt le lot** : ouvrir la console en local contre l'API de production ou un espace de test,
cliquer sur le bouton, créer une audience, voir le suivi se remplir, puis la retrouver dans la liste des audiences du
compte publicitaire au rechargement. Une capture de l'écran rempli accompagne le lot.

## Ce que le lot touche

- `web/components/AudienceDepuisSegment.tsx` : le bouton, la modale, le suivi. Isolé, parce que `PubFormulaire.tsx`
  fait déjà 1 206 lignes.
- `web/components/PubFormulaire.tsx` : le montage dans `SectionAudiences`, et la phrase corrigée.
- `web/lib/api.ts` (ou l'appelant équivalent) : les deux appels.
- `web/e2e/` : un parcours qui crée une audience et lit le suivi, avec l'API bouchonnée.

⚠️ **Un push de `web/` lance la CI front, 16 minutes**, et bloque les sessions voisines d'autant : le lot part en une
fois, pas en retouches successives.

⚠️ **Le bouton est visible pour tout le monde, comme le reste du formulaire de publicité**, dont la création est déjà
réservée aux admins par l'API seule. Proposer un geste qui échouera est un défaut, mais il est celui de l'écran
entier : le traiter pour mon seul bouton créerait une incohérence. C'est un 🟡 pour le backlog, à régler d'un coup
pour tout le formulaire.
