# L'alarme du quota Resend (2026-12-15)

## Le problème

Tous nos e-mails partent par Resend, avec une seule clé, depuis l'API et les workers. Au-delà du quota de l'offre
(Free : 100 par jour et 3 000 par mois), Resend répond 429 (`daily_quota_exceeded`, `monthly_quota_exceeded`), ne garde
pas l'e-mail et ne réessaie pas. Aujourd'hui personne n'est prévenu : les e-mails du produit sont réessayés 4 h 20 puis
jetés, le lien d'inscription rend une erreur à la personne, et le lien de mot de passe oublié se perd sans une ligne de
journal (`.catch(() => {})`). Notre offre Resend n'est écrite nulle part.

Mesuré en production le 2026-12-15 (sonde en lecture seule du registre) : 355 e-mails du produit depuis le 20 octobre,
39 au plus en un jour, aucun refus de Resend. Le risque est devant nous, pas derrière : on veut le savoir avant.

## Ce que fait le lot

1. **La veille de Resend** (`src/support/resend-veille.ts`, nouveau) : la porte de sortie (`ResendClient.send`) lui
   passe chaque réponse. Elle lit les compteurs que Resend renvoie (`x-resend-daily-quota`, envoyé aux seuls comptes
   Free, et `x-resend-monthly-quota`) et prévient sur Telegram :
   - à 80 % du jour (Free) ou du mois (quota de la Free si Resend envoie le compteur du jour, sinon celui de la plus
     petite offre payante, 50 000) ;
   - à chaque refus de Resend (429 de quota ou de débit, 401 ou 403 de clé ou de domaine, 5xx, panne réseau ou délai),
     avec le `name` de l'erreur et ce que chaque voie perd.
   Une alerte par sujet et par demi-heure, par processus. Elle ne lève jamais et n'attend rien : un envoi ne dépend
   jamais d'elle. Les adresses e-mail sont masquées dans le texte de l'alerte. Chaque envoi réussi écrit ses compteurs
   au journal (`resend_compteurs`).
2. **Le mot de passe oublié** : son échec d'envoi écrit `reinitialisation_envoi_echec` au journal, sans rien changer à
   la réponse de la route (200 générique, anti-énumération).
3. **La doc** : le manuel (§ les e-mails du produit), le journal technique, le backlog.

Hors périmètre, au backlog : la jauge du jour et du mois dans `/ops`. Elle demande de garder les compteurs en base (une
table, donc une migration) et un écran ; elle part avec l'étape « la ville et la poste dans /ops ».

## Interfaces

- `creerVeilleResend({ alerter, maintenant? })` rend `{ apresEnvoi(compteurs), apresRefus({ statut, nom, message, compteurs }) }`.
- `lireCompteurs(lire)` rend `{ jour, mois }`, `null` pour un en-tête absent ou illisible.
- `ResendClient` prend une veille facultative (quatrième paramètre) ; `creerEnvoisResend` lui donne celle qui alerte sur
  Telegram. Aucun câblage ne change (`src/socle.ts`, `src/index.ts`, `src/worker.ts` intacts).

## Tests

- `tests/resend-veille.test.ts` : lecture des compteurs, seuils de la Free et d'une offre payante, repos d'une
  demi-heure, chaque refus, adresse masquée, alerteur qui lève.
- `tests/support.test.ts` : la porte de sortie passe les compteurs d'une réponse, le statut et le `name` d'un refus, une
  panne réseau, et garde son contrat d'erreur ; une réponse sans en-têtes reste servie.
- `tests/resend-cablage.test.ts` : sans veille donnée, `creerEnvoisResend` branche celle qui alerte sur Telegram (le câblage
  de production, que les autres tests ne voient pas).
- `tests/auth-signup-reset.test.ts` : un envoi raté du mot de passe oublié écrit sa ligne, la réponse reste 200.
- Chaque test vérifié dans les deux sens (le code retiré, il rougit sur le bon symptôme).

## Méthode de livraison

**Implémenteur par lot, puis une relecture indépendante du diff**, parce que le lot touche la porte par laquelle passe
chaque e-mail de la production, et la route du mot de passe oublié, qui porte un invariant invisible (l'anti-énumération :
la réponse ne dépend jamais de l'envoi). Les critères sont vérifiables par des tests sur des réponses simulées et le lot
est réversible (aucune migration) : pas besoin de plus lourd.

**L'essai réel qui clôt la feature** : après le déploiement, le premier e-mail envoyé (l'essai de la section E-mails de
`/ops` vers sa propre adresse, ou le prochain e-mail du produit) écrit `resend_compteurs` au journal avec les vrais
compteurs : leur présence prouve que Resend les envoie et que la veille les lit, et le compteur du jour dit enfin si
notre offre est la Free. Le chemin d'alerte lui-même ne se déclenche pas en vrai sans dépasser un quota : il est prouvé
par les tests.

## Déploiement

API et workers, sans migration : `gh workflow run deploy-scaleway.yml --ref main -f migration=aucune`, puis
l'approbation de Julien. Rien côté console ni vitrine.
