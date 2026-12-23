# Garder et relancer les adresses laissées à l'inscription

Demande de Julien du 2026-12-23 : « garde les adresses et relance-les, et j'espère qu'ils tombent dans le pixel, GA, etc. »

## Ce qui manque

1. Une adresse saisie sur `/signup` dont le lien n'est jamais ouvert était effacée au bout de 24 heures, avec la
   demande : ni relance, ni trace.
2. Rien ne la montrait à l'équipe.
3. Google Analytics compte ce moment (`lien_demande`). Le pixel de Meta n'en voyait qu'une visite de la page.

## Les décisions

- **Deux relances, pas plus, par adresse** : trois heures après la demande, puis trois jours après. Chacune porte un lien
  NEUF, valable sept jours (le jeton d'origine n'est gardé nulle part, seule son empreinte l'est). La seconde dit que c'est
  la dernière. Une nouvelle demande de la même adresse ne rouvre pas le compteur.
- **Arrêt** : l'adresse a un compte (par le lien ou par Google), la personne clique « Ne plus recevoir ces e-mails »
  (son adresse est effacée), l'e-mail rebondit ou part en indésirable (effacée aussi).
- **Garde trois ans**, la durée que notre politique de confidentialité annonce déjà pour les prospects (RGPD, article
  5.1.e : une durée limitée et annoncée). Les identifiants publicitaires partent au bout de 90 jours, la vie de leurs cookies.
- **Vingt relances par jour au plus** (`INSCRIPTION_RELANCES_PAR_JOUR`, 0 = éteint) : notre compte d'envoi est partagé
  avec les mots de passe oubliés, qu'une rafale ne doit pas priver.
- **Meta reçoit `Lead`**, l'événement standard, dans le navigateur, avec le même accord que le reste. Sans adresse : elle
  n'est pas prouvée.
- **`/ops`, onglet « Activation »** : la liste de ces adresses, leur provenance et leurs relances. L'annonce Telegram d'un
  espace né après une relance le dit.

## Le dessin

- La table `inscriptions_attente` garde tout : `expire_le` ne dit plus que la vie du LIEN, plus celle de la ligne.
  Migration 0378 : `relance` (1 ou 2, `null` pour une demande de la personne) et un index unique partiel
  `(lower(email), relance)`. Une relance est une ligne de plus, copiée de la dernière demande : la réservation est donc en
  base, et la confirmation, qui efface toutes les lignes de l'adresse, n'a pas à changer.
- Le balayage du worker (`src/auth/relance-inscription.ts`, toutes les dix minutes) réserve, envoie, et rend la réservation
  si l'envoi n'a pas pu partir.
- Le lien d'arrêt passe par la route de désinscription qui existe, avec un sujet de plus (`inscription`).

## Le déploiement

Migration en `avant` : l'ancien code ignore la colonne, le neuf la lit. La console peut partir en premier, elle
tolère l'absence de la route. Retour arrière : l'ancienne image efface de nouveau toute demande échue, donc les
adresses gardées (`DEPLOY.md`).

## Méthode de livraison

En direct, puis une relecture indépendante du diff : peu de fichiers, mais un chemin que la production emprunte (des
e-mails vers des adresses saisies par n'importe qui) et une rétention qui change de sens.

**L'essai réel qui clôt le lot** : une adresse sans compte laissée sur `/signup`, lien non ouvert. Elle apparaît dans `/ops`, reçoit
son rappel trois heures plus tard, et le lien de ce rappel crée l'espace.

## Ce qui ferait échouer le lot même s'il marche

- Une relance à quelqu'un qui a déjà son espace, ou une troisième.
- Un mot de passe oublié qui ne part plus parce que les relances ont pris le quota.

## L'essai réel qui clôt

Demander un lien avec une adresse neuve, ne pas l'ouvrir : elle paraît dans `/ops`, la relance arrive trois heures plus
tard, son lien crée l'espace, et l'annonce Telegram dit « après une relance ». Dans le gestionnaire d'événements de Meta,
`Lead` paraît.
