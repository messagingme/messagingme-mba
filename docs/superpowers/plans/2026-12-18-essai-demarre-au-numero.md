# L'essai sans carte démarre à la connexion du numéro : plan

> **Pour qui exécute :** sous-skill requise : superpowers:executing-plans (un implémenteur, une relecture indépendante).

**But :** Julien, 2026-12-18 : « le démarrage de l'essai, qu'il soit Solo ou Pro, démarre quand il a branché un numéro, pas
avant ! Et donc tant qu'il est dans le tunnel, on peut lui laisser changer de formule. Une fois l'essai enclenché, on ne
peut en avoir qu'un seul. » Aujourd'hui l'essai part au clic sur « Essayer », et « Changer de formule » mène à la page
Offre au lieu des trois cases.

**Architecture :** aucune migration. Un essai choisi sans numéro rattaché a pour fin `'infinity'` (Postgres la stocke) :
`offre_de_l_espace` le voit en cours (la formule choisie), le balayage de fin et les rappels l'ignorent (leurs conditions
de date ne l'atteignent jamais). La tâche `essais-sans-carte` du worker (chaque minute) LANCE l'essai en attente dès que
l'espace a un numéro (`phone_numbers`) : début maintenant, fin dans 7 ou 14 jours. Un seul endroit pour tous les chemins de
connexion (fenêtre de Meta, du partenaire, rattachement par code). Un essai choisi quand le numéro est déjà là part tout
de suite. En attente, la formule se change (`POST …/offre/essai`) ou s'abandonne (`DELETE …/offre/essai`, le retour en
Free) ; lancé, l'essai est unique, comme avant.

**Conception :** `docs/superpowers/specs/2026-12-17-essai-sans-carte-design.md`, amendée par la phrase de Julien ci-dessus.

## Méthode de livraison

**Implémenteur par lot, relecture indépendante du diff**, en deux livraisons : le serveur d'abord (déploiement de l'API,
`migration=aucune`, approuvé par Julien), la console ensuite (elle appelle la route neuve et suppose le nouveau sens de
`finLe`). C'est l'offre, un chemin que la production emprunte, avec ses invariants (un essai par espace, le balayage qui
rend la Free).

**Essai réel qui clôt le lot :** sur un espace de test sans numéro, choisir Solo, « Changer de formule », choisir Pro,
puis Free, puis Pro : les trois cases reviennent chaque fois, la page dit « l'essai démarrera à la connexion du numéro ».
Connecter un numéro : dans la minute, le bandeau dit « essai jusqu'au <date> » ; « Changer de formule » mène alors à la
page Offre.

## Points à tenir

- 🔴 **Retour arrière d'image** : une image d'AVANT ce lot lit la fin `'infinity'` en nombre et lève sur chaque espace dont
  l'essai attend (son offre en 500). Avant de redéployer une image antérieure : `update tenants set essai_fin_le =
  essai_debut_le + case when essai_formule = 'solo' then interval '7 days' else interval '14 days' end where essai_fin_le
  = 'infinity'` (les essais en attente deviennent des essais lancés).
- 🔴 Une ligne de crédit prise pendant un essai Pro en attente le retient (ni Solo, ni Free, code `ligne_de_credit`) :
  `finisAvecOption` ne la retrouve qu'à la fin d'un essai Pro (relecture).

- Un essai en attente n'expire jamais, ne déclenche ni rappel ni e-mail de fin, ne libère pas de ligne de crédit.
- Payer une formule pendant l'attente termine l'essai (`terminer`, comme aujourd'hui).
- Le numéro fourni pendant un essai Pro EN ATTENTE se paie 3,50 € comme pendant l'essai (il est en cours).
- `finLe` devient `null` pour un essai en attente, partout où il sort (route, MCP `subscribe_pro`, la vue de l'offre).

### Tâche 1 : le serveur

**Fichiers :** `src/offres/essai.pg.ts` (`demarrer`, `essaiDe`, `abandonner`, `lancerEnAttente`), `src/offres/essai.ts`
(`ouvrirEssai`, `abandonnerEssai`), `src/offres/fin-essai.ts`, `src/offres/vue.ts` (`essai.enAttente`), `src/http/offre-paiement.ts`
(DELETE), `src/index.ts`, `src/mcp/outils-offre.ts` (description), tests unitaires, intégration (banc PGlite), parité.

### Tâche 2 : la console

**Fichiers :** `web/lib/offre.ts`, `web/lib/api/offre.ts`, `ChoixOffre.tsx`, `app/connecter-whatsapp/page.tsx`,
`BandeauEssai.tsx`, `EssaiOffre.tsx`, e2e ; `features.md`, fiche « Choisir mon offre », journal, essai réel.
