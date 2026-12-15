# La fenêtre de Meta ouverte par nous, retour sur notre domaine (parade C)

> 🔴 **ABANDONNÉ LE 2026-12-15 : le lot 0 a répondu non.** Ouverte en pleine page par l'adresse du dialogue (lien
> ordinaire de l'essai 378, `redirect_uri` sur `https://console.messagingme.app/`), la fenêtre de Meta déroule tout
> l'Embedded Signup (« Your account is connected to Messaging Me »), puis « Continue to feature setup » mène sur SA
> page `business.facebook.com/latest/whatsapp_manager/setup_guidance/?…&nav_ref=whatsapp_embedded_signup` : l'adresse
> de retour est ignorée, aucun code ne revient. Sans code, le serveur ne peut rien rattacher. Le lien coexistence n'a
> pas été joué (même mécanique). Ce qui reste en place : la parade A (« Reprendre la connexion », `a85387aec`). Le
> reste de ce plan est gardé pour mémoire, il ne se livre pas.
>
> Au passage, la mesure conforte la cause : la fin du parcours de Meta navigue vers `business.facebook.com`, servi avec
> `cross-origin-opener-policy: same-origin-allow-popups`, la page qui coupe le lien entre la fenêtre et la console.

**But.** La connexion d'un numéro ne dépend plus du lien entre la fenêtre de Meta et la page qui l'a ouverte. Une page de
Meta servie avec `cross-origin-opener-policy: same-origin-allow-popups` coupe ce lien. Le SDK de Facebook croit alors la
fenêtre fermée et rend sa réponse sans code (`_popupMonitor`, mesuré le 2026-12-15). La parade A (« Reprendre la
connexion », `a85387aec`) fait refaire le geste. C rend le geste unique.

**Principe.** La console ouvre elle-même la fenêtre de Meta (`window.open` sur `https://www.facebook.com/<version>/dialog/oauth`)
avec `redirect_uri` sur une page de la console. Meta y renvoie le code (`?code=…&state=…`). C'est cette page, sur notre
domaine, qui poste `/embedded-signup/complete` avec l'autorité de l'onglet, puis prévient l'onglet par `BroadcastChannel`
(même domaine, indépendant du lien coupé). L'onglet relit l'état (`GET /connexion-numero`) avant de dire « connecté ».

## Ce qui reste à établir AVANT d'écrire du code (lot 0, essai réel)

1. Meta applique-t-il les options de la fenêtre passées dans l'adresse (`extras` en JSON : `setup`, `featureType`
   `whatsapp_business_app_onboarding`, `sessionInfoVersion`, `setup.solutionID`) comme par le SDK ? À mesurer sur un
   espace de test, pour chacune des trois ouvertures (ordinaire, coexistence, fenêtre du partenaire).
2. L'adresse de retour exacte déclarée chez Meta (« Valid OAuth Redirect URIs » de la connexion Facebook) ; l'échange du
   code doit passer le MÊME `redirect_uri` (`ClientGraph.exchangeCode`, `src/meta/graph.ts`, ne le passe pas aujourd'hui).
3. La page de retour peut-elle lire l'autorité de l'onglet ? La session de la console : oui (même domaine). Le jeton du
   lien de Claude Code (`/brancher`) vit dans le stockage de l'onglet : à transmettre par `localStorage` sous la clé du
   `state`, effacée au retour.

La coexistence ne dépend plus de l'événement de la fenêtre : le serveur lit déjà `is_on_biz_app` chez Meta
(`surApplication`, `src/account/connexion-numero.ts`). Les identifiants du compte et du numéro non plus : le serveur les
retrouve à partir du jeton.

## Tâches

1. **Serveur.** `exchangeCode(code, redirectUri?)` ; `POST /embedded-signup/complete` accepte `redirectUri`, validé
   contre une liste fermée tirée de `APP_URL` (jamais une adresse libre). Test : l'échange passe l'adresse, une adresse
   hors liste est refusée.
2. **Console : ouverture.** `ouvrirFenetreMetaParNous(options)` construit l'adresse du dialogue (mêmes options que
   `optionsFenetreMeta`), un `state` aléatoire gardé en `localStorage` avec l'autorité et les options, et ouvre la fenêtre
   dans le geste du clic (Safari). Tests unitaires de l'adresse construite.
3. **Console : page de retour** `/connecter-whatsapp/retour`. Lit `code` et `state`, refuse un `state` inconnu, poste la
   fin, annonce l'issue par `BroadcastChannel`, se ferme ; sans onglet ouvreur vivant, affiche l'issue elle-même.
4. **Console : bascule.** D'abord en secours : la réponse sans code (le cas « contact perdu » de A) propose « Reprendre »
   par ce chemin. Puis, si l'essai réel est bon, ce chemin devient le chemin normal et le SDK ne sert plus qu'en repli.
5. **e2e** : faux dialogue de Meta qui redirige vers la page de retour, sur `/brancher` et `/connecter-whatsapp`,
   avec et sans lien coupé (la page de retour finit seule).
6. **Doc** : manuel (le chemin du code), journal, fiche d'aide si le texte vu par le client change ; les jaunes de A
   (`todo.md`, 2026-12-15) partent avec ce lot.

## Méthode de livraison

**Implémenteur par lot + revue humaine du diff.** La connexion du numéro est un chemin que la production emprunte à
chaque nouvel espace ; elle touche l'échange d'un jeton chez Meta et une adresse de retour (invariant invisible :
`redirect_uri` identique des deux côtés, liste fermée). Lot 0 (l'essai réel des trois ouvertures) avant toute ligne de
code ; puis tâches 1 à 3 en un lot, 4 et 5 en un second, une relecture indépendante par lot.

## L'essai réel qui clôt

Connecter un numéro de test par `/brancher` (lien de Claude Code), une fois en ouverture ordinaire et une fois en
coexistence, sur un navigateur SANS session Facebook ouverte : la connexion aboutit en un seul passage dans la fenêtre,
et l'onglet dit « connecté » sans rechargement.
