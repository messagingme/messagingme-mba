# CSM virtuel, lot 7 : les publicités Click-to-WhatsApp en outils (livraison 7.14), la fin du lot 7

Dernière famille du lot 7 (`tests/parite/offres-superieures.ts`, `PUBS` et `AUDIENCES_SEGMENT`) : 24 routes de la fonction
d'offre `publicites`, le menu Publicités. Après elle, plus aucune route Business ou Entreprise n'attend d'outil.

## Décisions de Julien (2026-12-09, AskUserQuestion)

1. **Publier une pub et relancer une pub en pause restent des boutons de la console** : ce sont les deux gestes qui font
   dépenser le budget publicitaire du client chez Meta. Ni outil direct, ni page du oui. La **mise en pause**, qui arrête la
   dépense, est directe.
2. **Créer une audience Meta depuis un segment reste à la console** : elle envoie les numéros des contacts (hachés) chez
   Meta. Claude lit les audiences du compte et le suivi des audiences déjà poussées.
3. **Claude prépare des brouillons sans visuel** : l'admin ajoute l'image ou la vidéo dans la console avant de publier.
   Donc ni création de publicité (elle exige un visuel), ni dépôt de vidéo depuis Claude.

Réglés par précédent, sans arbitrage :
- la connexion du compte publicitaire est une connexion Facebook (son code, puis le choix du compte et de la Page dans la
  fenêtre de Meta) : elle reste à la console, comme le lien d'installation de HubSpot ;
- la **déconnexion** reste aussi à la console : la route n'a aucune garde, et sans connexion le bouton pause d'une pub qui
  diffuse ne marche plus ; l'écran le montre, Claude ne le verrait pas ;
- ranger une pub (archiver, désarchiver) est direct, comme la console : rien ne part chez Meta, et une pub qui peut
  diffuser est refusée (« mettez-la d'abord en pause »).

## Livraison 7.14 : douze outils, fonction `publicites`, au nom d'une personne

| Outil | Route servie | Nature |
|---|---|---|
| `get_ads_state` | `GET /pubs/connexion` | lecture : la connexion (compte, Page, devise) et l'état du compte chez Meta (statut, moyen de paiement), jamais un jeton |
| `list_ads` | `GET /pubs` | lecture : les publicités, leur état, leur statut chez Meta, leur dépense et leurs chiffres |
| `get_ad` | `GET /pubs/:id` | lecture : une publicité et son entonnoir (dépense, impressions, clics, prospects, qualifiés, non pris en charge) |
| `pause_ad` | `POST /pubs/:id/pause` | écriture directe : la dépense s'arrête |
| `set_ad_archived` | `POST /pubs/:id/archiver`, `/desarchiver` | écriture directe : le rangement d'écran ; refusé sur une pub qui peut diffuser |
| `list_ad_audiences` | `GET /pubs/audiences` | lecture chez Meta : les audiences personnalisées du compte, utilisables ou non |
| `list_segment_audiences` | `GET /pubs/audiences/listes` | lecture : les audiences construites depuis un segment, et leur poussée |
| `list_ad_drafts` | `GET /pubs/brouillons` | lecture : les brouillons, sans leurs octets (`has_visual`) |
| `get_ad_draft` | `GET /pubs/brouillons/:id` | lecture : un brouillon entier, sans ses octets |
| `create_ad_draft` | `POST /pubs/brouillons` | écriture : un brouillon SANS visuel |
| `update_ad_draft` | `PUT /pubs/brouillons/:id` | écriture : seuls les champs donnés changent ; le visuel posé par l'admin reste |
| `delete_ad_draft` | `DELETE /pubs/brouillons/:id` | écriture : le brouillon retiré |

Onze routes sortent par une exclusion écrite qui cite la décision : l'échange du code et le choix du compte, la
déconnexion, la création d'une publicité, sa publication et sa relance, les quatre routes du dépôt d'une vidéo, et la
création d'une audience depuis un segment.

### Les mêmes fonctions que la console

- Le corps d'un brouillon se lit par UNE fonction, sortie des deux handlers (`champsDuBrouillon`, `src/http/pubs.ts`) : le
  schéma de la route, ses refus (deux visuels, une audience incluse et exclue) et sa conversion. L'outil traduit ses clés
  anglaises vers ce corps, sans `image` ni `video` : absents, le magasin garde le visuel (`mettreAJour`, « absent = ne pas
  toucher »). Une modification relit le brouillon et réécrit ses champs de texte, les seuls que le corps remplace toujours.
- Les champs prennent la forme que le formulaire de la console relit : les pays en codes à deux lettres séparés par des
  virgules, les dates en `AAAA-MM-JJTHH:mm` (le champ date et heure de l'écran), l'âge minimum entre les bornes
  d'Advantage+ (`AGE_MIN_ADVANTAGE_BAS` et `_HAUT`), le budget en nombre, le bouton dans `BOUTONS_PUB`.
- Un échec chez Meta se traduit par UNE fonction, sortie de `repondreEchec` (`issueDeLEchecPub`) : pas de connexion et
  connexion incomplète, refus de Meta avec son message, panne opaque.
- Le rangement d'une pub passe par `publicites.archiver`, la pause par `basculerPub` après avoir vérifié que la pub est
  de l'espace (`lirePub`) : la route rendait une panne opaque pour un identifiant inconnu, l'outil dit « introuvable ».
- La pause et la lecture des audiences chez Meta consomment le plafond coûteux, comme leurs routes.
- Le câblage sort l'objet des routes en constante (`depsPubs`), le MÊME pour la route et pour les outils.

## Tests

- `tests/mcp-publicites.test.ts` : l'état sans jeton, et lisible quand Meta ne répond pas ; la liste et la fiche ; la pause
  qui vérifie la pub d'abord, et ses refus traduits ; le rangement refusé sur une pub qui diffuse ; les deux lectures
  d'audiences ; un brouillon créé sans visuel, modifié en gardant le visuel de l'admin et ses autres champs, supprimé ;
  chaque refus de champ ; un identifiant d'un autre espace inconnu.
- Les routes gardent leurs tests (`tests/http-pubs*.test.ts`), sur les fonctions sorties.
- Les registres habituels, et les onze exclusions dans la table des offres supérieures.

## Méthode de livraison

**Implémenteur** (moi), une relecture indépendante et des mutations, parce que la pause est le bouton d'arrêt d'une
dépense réelle et que les brouillons se rouvrent dans le formulaire qui publie : un champ mal formé ou un visuel effacé se
verrait au moment de dépenser. L'essai réel, sur la SANDBOX : l'état de la connexion lu ; un brouillon créé par Claude,
rouvert dans la console (Publicités, le brouillon s'affiche avec ses champs), modifié, puis supprimé. La pause et le
rangement ne se jouent que sur une pub de test déjà en pause ; sans pub existante, ils restent prouvés par les tests.
