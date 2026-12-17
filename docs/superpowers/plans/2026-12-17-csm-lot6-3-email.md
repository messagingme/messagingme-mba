# Plan : l'e-mail du suivi à l'administrateur, et l'alerte de la clé maison (lot 6, livraison 6.3)

## Ce que la livraison fait

Quand la 6.2 conclut un constat du suivi après séance, un e-mail du produit (catégorie `service`, français et anglais)
part à l'administrateur qui avait cliqué la mise en ligne : l'objet en défaut, le défaut en clair, et soit le lien de la
correction prête sur la page du oui avec l'heure où son bouton expire (24 heures), soit ce qu'il reste à faire dans la
console. Sans cet e-mail, aucune correction préparée n'est vue : aucun écran ne liste les mises en ligne proposées.

S'y ajoute l'alerte de la clé maison de la passerelle (`AI_GATEWAY_API_KEY`), dont Julien garde le plafond à 30 $
(décision du 2026-12-17) : la veille Vercel du worker prévient à 80 et 95 % du plafond de la clé, et l'API prévient au
premier refus. Le plan du lot : `docs/superpowers/plans/2026-12-16-csm-lot6-suivi-apres-seance.md`.

## Les décisions

1. **L'e-mail part à la conclusion**, juste après `conclure` dans `runCorrectionSweep`, par l'émetteur des e-mails du
   produit (`src/emails-produit/emission.ts`). Son occasion est `csm_suivi:<id du constat>` : une par mise en ligne et
   par jalon, tenue par la contrainte unique du journal des envois. Aucune migration.
2. **Le destinataire** : l'administrateur qui avait cliqué (`ConstatReclame.admin`). Pour `admin_perdu`, les
   administrateurs connectés de l'espace : le défaut reste réel.
3. **Quatre modèles**, au vouvoiement, sans donnée de contact (seulement l'espace, des noms d'objets, des textes de défaut
   déjà masqués par la 6.1, des dates et des liens de la console) :
   - `suivi_correction_prete` (`corrige`) : les défauts, le bouton vers `/mise-en-ligne?id=<correction>`, l'expiration ;
   - `suivi_sans_credit` (`budget_credit`) : recharger le crédit IA, puis demander la correction au CSM de la console ;
   - `suivi_sans_correction_claude` (`offre`, une Free : elle n'a pas de console) : demander la correction à Claude, sans
     bouton ;
   - `suivi_sans_correction` (toutes les autres causes qui se disent) : le CSM n'a pas pu la préparer seul, la reprendre
     dans la console.
4. **Ce qui ne se dit pas** : `deja_corrige` (l'e-mail de la correction l'a dit), `anterieur` (posé par la migration
   0362, jamais par la passe), des défauts illisibles, et un J+7 `sans_correction` dont chaque défaut était déjà dans
   l'e-mail du J+1 de la même mise en ligne (la 6.3 ne redit pas deux fois le même défaut).
5. **Aucun rattrapage** : un constat conclu avant le déploiement de la 6.3 n'a pas d'e-mail (la 6.3 n'écrit que pour
   un constat récent). Une séance coupée deux fois finit `interrompue` par la reprise, sans e-mail : le J+7 redira le
   défaut s'il demeure. Écrit au manuel comme une limite.
6. **L'alerte avant la coupure** : la veille Vercel (`creerVeilleVercel`, horaire, worker principal) juge aussi chaque
   budget de clé actif dont la période n'est pas `none` (celles des espaces sont prépayées et tenues par l'application)
   contre SON plafond, aux mêmes seuils, une fois par mois, par clé et par plafond, par le même compteur partagé.
7. **L'alerte au refus** : `gatewayAide`, enveloppé dans l'API, alerte Telegram au premier `PlafondModeleAtteint`
   (la clé maison est à sec : le CSM, l'aide et les assistants de tous les clients sont coupés), au plus une fois par
   demi-heure par le compteur partagé, et relance l'erreur telle quelle.

## Interfaces

- `DepsCorrection.prevenir(c: ConstatReclame, fin: FinDeCorrection, defauts: readonly DefautLu[]): Promise<void>`,
  requis (aucune dépendance optionnelle) ; une erreur d'émission se journalise et n'annule pas la conclusion.
- `emailDuSuivi(...)` : fonction pure, la fin, le constat, ses défauts et ceux du J+1 déjà dits, vers `null` ou
  `{ cle, occasion, valeurs, a }`.
- `MagasinDesCorrections` gagne la lecture du constat J+1 de la même mise en ligne (état, cause, défauts), dans l'espace.
- Le catalogue gagne quatre entrées (`src/emails-produit/catalogue.ts`), avec leurs variables et leurs exemples pour `/ops`.
- `ConsommationEquipe` gagne les budgets de clé à période (plafond, dépense, identifiant s'il est rendu) ; le schéma
  Zod accepte l'identifiant absent.

## Tests

- La correspondance fin et cause vers modèle, destinataires et occasion ; aucun e-mail pour les cas de la décision 4 ;
  la conclusion tient même si l'émission lève.
- Le rendu des trois modèles dans les deux langues : variables remplies, aucune donnée de contact, aucun tiret long ;
  les tests du catalogue restent verts (`/ops` les montre).
- La veille : une clé à 80 puis 95 % alerte une fois par mois et par plafond ; une clé `none` n'alerte jamais ; le
  budget d'équipe garde son comportement.
- L'enveloppe de `gatewayAide` : un refus de plafond alerte puis relance, deux refus dans la demi-heure n'alertent
  qu'une fois, toute autre erreur passe sans alerte.
- Chaque garde vue rouge sans elle (mutation, dans les deux sens).

## Méthode de livraison

Implémenteur par lot et revue humaine du diff, car la livraison écrit aux clients (un e-mail de service qui part
toujours) et touche l'alerte qui protège tous les clients d'une coupure de l'IA. Les critères se testent : fonctions
pures, rendu des modèles, veille et enveloppe avec de faux transports, mutations dans les deux sens. L'essai réel décrit plus bas clôt la livraison.

## Déploiement

Sans migration : `migration=aucune`, épinglé, après le déploiement de la 6.2. Dans `web/`, la page du oui bascule sur
l'espace du lien de l'e-mail (`/mise-en-ligne?id=…&e=…`) avant de lire la mise en ligne, par `EspaceDuLien`, rendu
paramétrable (les messages de l'Inbox restent son défaut), sans route neuve : la console publiée au push ne casse rien en
attendant l'API, et un lien qui porte `e` n'existe qu'une fois l'API déployée. `features.md` dit le suivi après séance côté
usage, dans une section neuve que reprend la fiche NON publique `recevoir-les-e-mails-de-messaging-me` (une seconde source,
son empreinte) : `npm run aide:charger` en production après le push, pour que le bot d'aide la lise. La fiche publique
`se-faire-accompagner` le dira avec le lot 2 de la parité (même fiche, une seule régénération de la vitrine), ce que le
journal note.

## L'essai réel qui clôt le lot

Sur la SANDBOX, le jour du déploiement : le scénario « Essai suivi 6.3 (à dépublier) », mis en ligne par la page du oui
(le clic de Julien). Un rappel `rdv_rappel_veille_boutons` à deux réponses rapides, dont chacune mène à `rdv_confirmation`,
sa variable prise d'un champ vide (`essai_suivi`). Deux passages sur la fiche du +33633921577 (le clic d'envoi et l'appui
« Je confirme » de Julien) : deux envois refusés sur une réponse, consignés. 🔴 Un bloc « Fonction JS » qui échoue ne
convient pas : il vide son champ et le parcours continue, sans rien consigner, donc jamais un défaut. Le lendemain, à J+1,
la correction est préparée et l'e-mail arrive à Julien avec le défaut en clair et le lien ; il clique dans les 24 heures,
et le passage suivant envoie la confirmation. Remettre : le scénario d'essai dépublié, le champ `essai_suivi` effacé.
