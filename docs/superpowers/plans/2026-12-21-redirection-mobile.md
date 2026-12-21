# La connexion du numéro sur téléphone, par redirection (2026-12-21)

**Pourquoi.** Sur téléphone, la fenêtre de Meta s'ouvre dans un autre onglet, et le code de réussite doit revenir à
notre page par le lien entre les deux onglets. Quand le client passe dans WhatsApp Business (confirmer, saisir le code
d'accès de la coexistence), ce lien casse, ou le téléphone recharge notre onglet en arrière-plan : le code n'arrive
nulle part. La connexion aboutit moins souvent sur téléphone que sur ordinateur, et la majorité des échecs sont des
« sans retour », AVANT la fin chez Meta. La cause est donc le passage d'un onglet à l'autre, pas Meta.

**Ce qu'on fait.** Sur téléphone, plus de fenêtre : notre page envoie l'onglet lui-même vers la boîte de dialogue de
Meta (`/dialog/oauth`, la même configuration, `response_type=code`, les mêmes `extras` que la fenêtre), avec une adresse
de retour sur NOTRE API. À la fin, Meta y renvoie l'onglet avec le code : le serveur l'échange tout de suite (le code
vit 30 s) avec la même adresse de retour, relie le numéro par le chemin d'aujourd'hui (`connecterNumero`), et renvoie
le client sur la console avec l'issue. L'espace voyage dans un paramètre `state` signé et daté.

## Méthode de livraison

**Implémenteur par lot (moi) et une relecture indépendante du diff**, parce que le lot ouvre une route publique qui relie
un numéro à un espace (le chemin que la production emprunte pour connecter un client) et touche le câblage partagé
(`src/server.ts`, `src/index.ts`). L'essai réel qui clôt le lot est décrit à la fin.

## Tâches

1. **L'échange du code avec l'adresse de retour** : `exchangeCode(code, redirectUri?)` ajoute `redirect_uri` quand il est
   donné ; `connecterNumero` le transmet. Sans lui, rien ne change pour la fenêtre.
2. **Le lien de départ** : `GET /tenants/:tenantId/embedded-signup/lien?coexistence=0|1`, session d'admin SEULE (pas le
   lien de Claude Code, que le retour sur `/connecter-whatsapp` ne peut pas suivre), rend l'adresse de la boîte de
   dialogue de Meta avec le `state` signé (espace, membre, coexistence, échéance 1 h, aléa ; HMAC sur `AUTH_SECRET`,
   préfixé). Pas pour la ligne de crédit (sa fenêtre est celle du partenaire).
3. **La route de retour** : `GET /embedded-signup/retour`, module à part de classe `code-url` (le `state` signé autorise).
   État faux ou échu, ou membre qui n'est plus admin actif de l'espace (relu au retour) : retour à la console « lien
   invalide », rien relié. `error` de Meta (le client a quitté) : la trace `numero.fenetre_annulee` et l'aide. Sinon
   `connecterNumero`, mêmes traces que `/complete` marquées `redirection`, avec l'événement de fin de la coexistence
   quand le départ était en coexistence (sinon un `/register` interdit pouvait partir), puis 303 vers
   `/connecter-whatsapp?connexion=<issue>` (`ISSUES_RETOUR`). Un retour rejoué sur un espace déjà relié dit « relié ».
4. **La console** : sur téléphone (agent utilisateur), et pendant l'essai seulement quand l'onglet porte la marque
   d'essai (`?essai=redirection`, gardée pour la session), le bouton demande le lien et y envoie l'onglet. Le signal
   `fenetre_ouverte` porte `redirection: true`. Au retour, la page dit l'issue.
5. **Coexistence sur téléphone : un écran de préparation** avant de partir chez Meta : « À la fin, Meta vous montrera un
   code. Ouvrez WhatsApp Business : Paramètres, Compte, Plateforme Business, saisissez le code. Puis revenez dans votre
   navigateur pour terminer. » (Le client ne « garde » pas d'onglet : il revient à son navigateur.)

## Ce qui reste incertain, et que l'essai tranche

- La page de Meta reprend-elle là où elle en était si le téléphone la recharge pendant le passage dans WhatsApp Business ?
- Meta accepte-t-il les `extras` de la coexistence dans l'adresse de la boîte de dialogue ?
- L'adresse de retour doit être déclarée chez Meta (réglage de Julien, « Valid OAuth Redirect URIs ») :
  `https://api.messagingme.app/embedded-signup/retour`.

## Tests

- `state` : signé, refusé falsifié, échu ou d'un autre espace ; l'adresse de Meta porte `redirect_uri`, `config_id`,
  `extras` de la coexistence.
- Retour : code échangé avec la même adresse ; `error` de Meta ; état invalide ; issue rendue à la console.
- `exchangeCode` sans adresse : la requête d'aujourd'hui, inchangée.
- Auto-attaque : la nouvelle route publique dans le registre.

## Déploiement

API d'abord (sans migration), console ensuite : la console n'envoie vers la redirection que sur la marque d'essai, et
une API ancienne rendrait 404 au lien, que la page traite en revenant à la fenêtre.

## Essai réel qui clôt le lot

Sur l'espace d'essai, depuis le téléphone de Julien, avec `?essai=redirection` : connecter un numéro en coexistence. Le
numéro est relié, la console le dit au retour, le journal porte l'ouverture `redirection: true` puis `numero.connecte`.
Ensuite seulement, la redirection s'ouvre à tous les téléphones.
