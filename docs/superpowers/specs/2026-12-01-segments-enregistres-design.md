# Segments enregistrés du mini CRM (design court, 2026-12-01)

Validé par Julien le 2026-12-01.

## Le besoin

Un utilisateur compose dans le mini CRM des filtres parfois complexes (« ceux qui ont commandé et dont le numéro
commence par 06 »). Il veut les **enregistrer sous un nom** (un « segment ») et les **réappliquer d'un clic**, dans le
mini CRM et à l'étape Audience d'une campagne, au lieu de tout recomposer à chaque fois.

## Ce qui existe

- Le mini CRM (`web/app/contacts/page.tsx`) et l'étape Audience d'une campagne (`EtapeAudience`, source « Liste de
  contacts ») montent le **même panneau** `ContactFilterPanel`, qui édite le **même objet** `ContactFilters`
  (`web/lib/partage/contact-filters.ts`). Le serveur le valide par `lireFiltres` (`src/crm/contact-filters.ts`) et le
  traduit en SQL par `buildContactWhere`.
- Aucune sauvegarde de filtres n'existe. Le mot « segment » désigne déjà, dans le code, les critères d'achats et
  d'activité (`fieldFilters` à clé `segment_*`), et à l'écran le volet « Segments Shopify ».
- Le filtre « numéro commence par » compare tel quel à `phone_e164` (`+336…`) : `06` ne trouve personne.

## Approches considérées

1. **Retenue : le segment enregistre l'objet `ContactFilters`** (JSON) sous un nom, par espace. Il marche aux deux
   endroits sans rien réécrire, puisque les deux montent le même panneau, et il reste vivant : « ceux qui ont commandé »
   inclut les acheteurs de demain.
2. Écartée : enregistrer la **liste des contacts** au moment de l'enregistrement. Figée, elle vieillit le jour même et
   double le stockage ; une campagne fige déjà sa liste au lancement.
3. Écartée : des filtres **dans l'adresse** (favoris du navigateur). Personnels, sans nom partagé dans l'équipe, et
   absents à l'étape Audience.

## Décisions

- **Le segment garde des filtres, jamais des contacts.** Il se réévalue à chaque application ; une campagne fige sa
  liste au lancement, comme aujourd'hui.
- **Partagé par tout l'espace.** Créer, renommer, remplacer et supprimer sont réservés aux admins (règle des écritures) ;
  tout membre qui voit le panneau peut appliquer.
- **Nom unique par espace** (insensible à la casse), borné en longueur ; un nombre maximal de segments par espace.
- **Appliquer remplit le panneau** avec les filtres du segment ; on peut encore les ajuster sans toucher au segment.
  « Remplacer » réécrit le segment appliqué avec les filtres courants.
- **Les filtres sont revalidés par `lireFiltres` à l'enregistrement ET à la lecture.** Un segment devenu illisible
  (critère retiré, boutique débranchée) est **signalé et refusé**, jamais appliqué à vide : des filtres vides visent
  tout l'espace.
- **Le préfixe de numéro national se convertit côté serveur** : `06` devient `+336`, `0033 6` devient `+336` (pays par
  défaut France, celui de `normalizePhone`). Conversion faite là où le SQL se construit, donc valable aussi pour le MCP.
- **À l'écran** : en tête de `ContactFilterPanel`, un sélecteur « Segments enregistrés » et un bouton « Enregistrer
  comme segment » visible quand un filtre est posé. Le libellé dit « Segments enregistrés » pour ne pas se confondre
  avec « Segments Shopify ».
- **La campagne garde le nom du segment appliqué** dans son brouillon, pour l'afficher ; la cible reste les filtres.

## Hors de ce lot

- Les segments dans les outils Claude (MCP) : `find_contacts` et `prepare_campaign` pourront prendre un segment ensuite.
- Les segments comme source des audiences publicitaires Meta (plan `2026-12-01-audiences-meta-depuis-segment.md`).
- Un compteur de contacts par segment dans la liste (une requête par segment : à mesurer avant).

## Laissé au constructeur

Noms des routes et du composant, forme exacte des messages d'erreur, ordre de la liste (par nom).
