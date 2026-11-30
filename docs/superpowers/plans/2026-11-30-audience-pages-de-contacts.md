# Audience de campagne : les pages du mini CRM, et la page se coche d'un geste

Demande de Julien (2026-11-30) : à l'étape Audience, voir les contacts PAR PAGES « comme dans le mini
CRM », et pouvoir cocher ou décocher une page entière.

## L'état d'avant

Le mini CRM a reçu ses pages le 2026-11-24 (`edd0efec4`) : 20, 50 ou 100 par page, un pied de liste
(« Afficher N contacts par page », « 1 à 20 sur 412 », Précédent / Suivant) écrit DANS
`web/app/contacts/page.tsx`, et un `basculerLignesAffichees` qui, en sélection par liste, n'ajoute ou ne
retire que les lignes de la page. L'étape Audience, elle, ramenait 500 lignes d'un bloc, sans page, et
**recochait tout à chaque chargement**.

## Méthode de livraison

**En direct, un lot, puis UNE relecture du diff** (`/revue`), parce que l'audience décide QUI reçoit un
message : c'est un chemin que la production emprunte, et un message parti ne se rappelle pas. Le lot
reste petit (un composant extrait, un écran, une fonction de sélection), sans migration ni route, donc
ni feature-loop ni workflow : leur porte est la complétude mécanique, or ce qui compte ici est ce qu'un
œil voit à l'écran et ce qui PART dans la requête de création.

L'**essai réel** qui clôt la feature : sur `console.messagingme.app`, espace SANDBOX, créer une campagne,
aller à l'étape Audience, décocher la page 1, passer à la page 2, revenir, vérifier que le compte retenu
a baissé du nombre de lignes de la page 1 et que les décochages ont tenu, puis lancer sur un contact de
test et voir le message arriver. Les e2e ne prouvent que ce que leur auteur a pensé à vérifier.

## Ce que fait le lot

1. `web/components/Pagination.tsx` : le pied de liste du mini CRM EXTRAIT, à l'identique (mêmes mots,
   mêmes `data-testid`, même échelle 20/50/100), partagé par les deux écrans. Le recopier aurait donné
   deux paginations à tenir d'accord, donc deux échelles le jour où l'une gagne une taille.
   Son seul réglage, `nommerLesPages`, nomme les pas « Page d'avant » et « Page d'après » dans
   l'assistant, qui a déjà un bouton « Suivant » à côté (deux e2e sont tombés sur l'ambiguïté).
2. `web/lib/selection-contacts.ts` : en mode « tout ce qui correspond », l'en-tête n'EXCLUT plus que sa
   page au lieu de vider toute la sélection. C'est le défaut que le lot du 2026-11-24 a fermé dans
   l'autre mode, vu de ce côté-ci ; il vaut donc aussi pour le mini CRM, dont la case d'en-tête lit
   désormais l'état de la page seule.
3. `ListeDestinataires` : page et taille dans `useContactsFiltres`, passées à `queryContacts`
   (`limit`, `offset`, déjà servis par l'API) ; **un changement de page ne touche PAS la sélection**,
   seul un changement d'ensemble (espace ou filtres) la remet à zéro ; la sélection d'un brouillon repris
   n'est élaguée que si la page montre tout l'ensemble.
4. Les e2e de l'audience : les pages, le décalage réellement envoyé, le décochage qui survit au
   changement de page, et ce qui PART (filtres moins les exclusions, jamais une liste de la fenêtre).
5. La capture de la fiche d'aide « Lancer une campagne » (étape 4) refaite, sa page regénérée.

## Les contrôles avant le push

Dans une copie à part sur `origin/main` (l'arbre partagé portait le travail en cours d'une autre
session) : `tsc`, la suite unitaire de la console, la suite racine entière (des tests de la racine lisent
`web/` et `site/`), les e2e de l'audience, des brouillons, de la robustesse et des pages du mini CRM.
Push en plomberie sur `origin/main`, sans toucher à l'arbre partagé.
