# La fenêtre de Meta sans retour, signalée au serveur et à Julien

**But.** Quand la fenêtre de Meta rend sans code et sans annonce (`issueSansCode` = `contact_perdu`, parade A du
2026-12-15), la page le dit au client, mais rien n'en arrive chez nous : le 2026-12-15, la production ne montrait aucune
trace des échecs que racontait un utilisateur de Claude Code, et la liste des espaces à relancer s'est faite à l'aveugle.
Désormais la page le signale au serveur, qui le journalise, l'inscrit au journal d'audit de l'espace et alerte Julien
sur Telegram, une fois par espace et par demi-heure.

⚠️ Une fenêtre fermée par la croix tombe aussi en `contact_perdu` (essai 377 : Meta n'annonce rien) : l'alerte dit
« sans retour », jamais « perdue », et la retenue d'une demi-heure par espace borne le bruit.

## Tâches

1. **Serveur** (`src/http/embedded-signup.ts`). `POST /tenants/:tenantId/embedded-signup/contact-perdu`, sans corps,
   même garde que la connexion (`adminOuLien` : la console et le lien de Claude Code). `signalerContactPerdu` : ligne de
   journal, trace d'audit `numero.contact_perdu` (dit `viaLien`), alerte Telegram retenue par `verrous` (clé par espace,
   30 min), la retenue rendue si Telegram n'a pas reçu, comme `fenetreRefuseeParLaLigne`. Ne lève jamais : 204.
   Dépendance `alerter` requise, câblée sur `envoyerTelegram` (`src/index.ts`). Libellé du journal dans
   `web/lib/partage/actions-journal.ts` ; décision de parité « plomberie d'écran » (`tests/parite/adresses.ts`).
2. **Console** (`web/lib/connexion-numero.ts`). Au `contact_perdu`, `api.signalerContactPerdu()` sans attendre, toute
   erreur avalée : la console part au push avant l'API (Vercel), un 404 n'y change rien pour le client.
3. **Tests** : la route (204, audit, alerte une fois en une demi-heure, retenue rendue si Telegram n'a pas reçu, autre
   espace refusé par la garde existante), le hook (signalement au contact perdu, jamais à une annulation), l'e2e de
   `/brancher` (le POST part).

## Méthode de livraison

**Implémenteur par lot + revue humaine du diff**, en un seul lot avec une relecture indépendante. Le chemin est emprunté
par la production (chaque connexion de numéro) et touche un fichier de câblage partagé ; le risque principal est le
bruit d'alerte et une route publique de plus, pas une donnée. Pas de migration (verrous et audit existent).

**L'essai réel qui clôt.** Sur l'Accueil de la SANDBOX, « Renouveler la connexion Meta », fermer la fenêtre par la croix : l'encadré paraît, une
alerte Telegram arrive (espace nommé), une ligne `numero.contact_perdu` est au journal de l'espace ; refaire aussitôt :
pas de seconde alerte.
