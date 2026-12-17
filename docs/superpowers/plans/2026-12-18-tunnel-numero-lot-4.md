# Le tunnel du numéro, lot 4 : l'aide pendant la connexion : plan

> **Pour qui exécute :** sous-skill requise : superpowers:executing-plans (méthode de Julien : un implémenteur, une
> relecture indépendante en fin de lot). Les étapes se cochent (`- [ ]`).

**But :** un client bloqué pendant la connexion de son numéro nous écrit sans quitter la page : « Besoin d'aide ?
Écrivez-nous », un champ « Où bloquez-vous ? », jusqu'à trois captures collées, glissées ou choisies, et la promesse
« Réponse sous 4 h ouvrées ». L'e-mail arrive au support avec ses captures, ses réponses du tunnel, l'état de son espace
et l'historique de sa connexion, que le serveur lit lui-même.

**Architecture :** une route neuve, `POST /tenants/:tenantId/support/connexion`, à côté de celle du support
(`src/http/support.ts`), dans le même module et sous la même garde. Elle valide le corps par Zod, vérifie chaque image par
ses premiers octets, lit côté serveur l'état de l'espace et les étapes du journal du parcours, envoie par Resend avec les
captures en pièces jointes, et trace `numero.support_ecrit`. Côté console, une fenêtre dans la modale unique (`Modale`),
ouverte par un lien sous la zone de la fenêtre de Meta et par la bulle d'aide de la page (un événement que la page
écoute) ; les images se réduisent dans le navigateur avant l'envoi.

**Technique :** Fastify, Zod, Resend (le client du dépôt gagne les pièces jointes), Next.js, Vitest, Playwright.

**Conception :** `docs/superpowers/specs/2026-12-17-tunnel-numero-accompagne-design.md`, § 10 et § 11, validée par Julien
le 2026-12-17. Le lot 3 (le panneau à côté de la fenêtre de Meta) n'est pas fait : le lien « en pied du panneau » attend
ce lot, les deux autres entrées suffisent.

## Méthode de livraison

**Implémenteur par lot, avec une relecture humaine du diff**, en deux livraisons : la route d'abord, l'écran ensuite. La
route est un chemin de production (elle reçoit des fichiers d'un client et envoie un e-mail) : son diff se relit avec le
soin d'un webhook, et un relecteur indépendant la relit en fin de livraison. L'écran est de l'interface, jugée à l'œil sur
captures. Ni feature-loop (l'écran ne s'y prête pas) ni workflow.

**Ordre :** l'API se déploie AVANT que l'écran soit poussé (approbation de Julien) ; l'écran tolère une route absente
(404) en renvoyant vers la page Support.

**Essai réel qui clôt le lot :** Julien, sur un espace de test en production, ouvre la fenêtre de Meta, la ferme, clique
« Besoin d'aide ? Écrivez-nous », colle une capture (Ctrl+V), en glisse une seconde, envoie : l'e-mail arrive dans la
boîte du support avec les deux captures, ses réponses du tunnel et l'historique de sa connexion ; la frise de `/ops`
(Connexions) montre « Support écrit ».

## Contraintes globales

- Aucun cadratin ni demi-cadratin. Vouvoiement. Français et anglais pour chaque texte de la console.
- Zod `safeParse` sur le corps ; jamais de `as` sur ce que le client envoie ; l'adresse de réponse lue en base, jamais
  dans le corps ; l'état de l'espace et l'historique lus par le serveur, jamais pris du corps.
- Une image se reconnaît à ses premiers octets (PNG, JPEG, WebP), pas au type déclaré ; 2 Mo au plus une fois décodée,
  trois au plus ; le nom de fichier joint est fabriqué par le serveur (`capture-1.png`), jamais celui du client.
- Limite de corps propre à la route (9 Mo), cinq demandes par minute et par personne, comme la route du support.
- Refus et pannes en 422 avec un message affichable (Cloudflare remplace le corps d'une 5xx), journalisés avant d'être
  masqués ; le journal ne garde ni le message ni les images.
- Une modale, trois rayons, une famille d'icônes (`tests/web-formes.test.ts`, `tests/web-icones.test.ts`).

## Points à tenir (non couverts autrement)

- Une image de 2 Mo en base64 pèse 2,7 Mo : la limite de corps se compte sur le base64, la borne de 2 Mo sur les octets
  décodés. Les deux se testent à leur frontière.
- Un fichier renommé en `.png` qui n'en est pas un (un exécutable, du HTML, un SVG) est refusé, et rien ne part.
- Un envoi qui réussit sans ses pièces jointes serait un succès trompeur : si Resend refuse une pièce jointe, tout
  l'envoi échoue et l'écran le dit.
- Le contexte déclaré par le navigateur est du texte libre d'un client : borné champ par champ, rendu tel quel dans le
  corps de l'e-mail en texte brut, jamais en HTML.
- L'écran ouvert sur une API d'avant (404) : la fenêtre renvoie à la page Support, le message déjà saisi gardé.

### Tâche 1 : les pièces jointes dans le client Resend

**Fichiers :** le client Resend du dépôt (celui que `sendSupport` appelle, `src/index.ts`), son test.

- [ ] Test : un envoi avec deux pièces jointes poste `attachments` (nom, contenu en base64) ; sans pièce jointe, le
  corps est celui d'aujourd'hui, à l'octet près.
- [ ] Le client accepte `piecesJointes?: { nom: string; contenu: Buffer }[]`.

### Tâche 2 : reconnaître une image, borner le contexte

**Fichiers :** créer `src/http/support-connexion.ts` (le schéma et les deux fonctions pures), `tests/support-connexion.test.ts`.

- [ ] Tests : `imageReconnue(octets)` rend `png`, `jpeg`, `webp` ou `null` (un PNG tronqué, un GIF, du HTML, un SVG, un
  fichier vide) ; `corpsConnexion` accepte 0 à 3 captures, refuse la quatrième, un message vide, un message de 5 001
  caractères, une capture de plus de 2 Mo décodée, un champ de contexte trop long.
- [ ] Écrire le schéma (`message`, `captures`, `contexte`) et `imageReconnue`.

### Tâche 3 : la route

**Fichiers :** `src/http/support.ts` (la route à côté de celle du support), `src/server.ts` (rien : même module),
`src/index.ts` (les dépendances), `tests/http-support-connexion.test.ts`, `tests/parite/adresses.ts` et `champs.ts`,
`scripts/auto-attaque.mts`, `tests/routes-inertes.ts`, `web/lib/partage/actions-journal.ts`.

**Interfaces :** `SupportRouteDeps` gagne `etatDeLEspace(tenantId): Promise<string>` (la lecture de `get_setup_state`,
en texte), `historiqueDeConnexion(tenantId): Promise<string[]>` (les étapes du journal du parcours, 30 jours), et
`sendSupport` accepte `piecesJointes`. La route rend `{ ok: true }`.

- [ ] Tests (rouges d'abord) : l'e-mail part avec le sujet « [Support MBA] [Connexion du numéro] <nom de l'espace> », le
  préfixe prioritaire d'un Business, l'adresse de réponse lue en base, l'état et l'historique lus par le serveur, les
  captures jointes sous des noms fabriqués ; une image qui n'en est pas une : 422, rien ne part ; la sixième demande de
  la minute : 429 ; le support non configuré : 503 ; une session d'un autre espace : 403 (`tests/scope-tenant.test.ts`
  la couvre par le registre) ; l'envoi qui échoue : 422, journalisé sans le message ; `numero.support_ecrit` au journal.
- [ ] Écrire la route, câbler, déclarer la parité (un geste humain, sans outil MCP : `contact_support` reste l'outil).
- [ ] `npx tsc --noEmit`, `npm run lint`, `npx tsx scripts/auto-attaque.mts`, la suite racine.
- [ ] Relecture indépendante de la route, puis push, CI, déploiement (`migration=aucune`), approbation de Julien.

### Tâche 4 : la fenêtre « Écrivez-nous »

**Fichiers :** créer `web/components/EcrireAuSupport.tsx`, `web/lib/reduire-image.ts` et son test ; modifier
`web/components/ParcoursNumero.tsx` (le lien sous la zone de la fenêtre de Meta), `web/components/BoutonAide.tsx` (le lien
« la page Support » émet l'événement sur `/connecter-whatsapp`), `web/lib/api/` (l'appel), `web/lib/partage/tunnel-csm.ts`
(la zone du lien), `web/e2e/connecter-whatsapp.spec.ts`.

- [ ] Test unitaire : `reduireImage` ramène une image à 1 600 px au plus et rend du JPEG ou du WebP.
- [ ] e2e (rouges d'abord) : le lien ouvre la fenêtre ; une capture collée puis une choisie donnent deux vignettes, le
  retrait en enlève une, la quatrième est refusée ; « Ce que nous joignons » liste les réponses du tunnel ; l'envoi poste
  le message, les captures et le contexte, puis « Message envoyé. Nous vous répondons sous 4 h ouvrées, à <adresse> » ;
  un refus se dit sans perdre le message ; sur une API d'avant (404), le lien vers la page Support.
- [ ] Écrire la fenêtre et ses deux entrées ; captures d'écran pour Julien.

### Tâche 5 : la doc, la vérification, la publication

- [ ] `features.md` (et l'empreinte des fiches qui citent la section), `documentation.md`, le journal, `wip.md`, la fiche
  « Connecter mon numéro » (trois langues), l'essai réel dans `docs/prive/ESSAIS-REELS.md`.
- [ ] Web : `tsc`, lint, vitest, les e2e de la connexion ; racine : la suite entière. Relecture indépendante de l'écran.
- [ ] Push de l'écran APRÈS le déploiement de la route, lecture des deux CI.
