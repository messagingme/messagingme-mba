# L'essai gratuit sans carte, Solo et Pro : plan

> **Pour qui exécute :** sous-skill requise : superpowers:executing-plans (un implémenteur par lot, une relecture
> indépendante en fin de lot, la revue du diff par Julien). Les étapes se cochent (`- [ ]`).

**But :** « Essayer Solo 7 jours » et « Essayer Pro 14 jours » ouvrent la formule tout de suite, sans carte ni écran de
Stripe ; à la fin sans paiement, l'espace revient en Free ; payer passe par Stripe, sans essai, quand le client le veut.

**Architecture :** l'essai vit sur l'espace (trois colonnes) et entre dans `offre_de_l_espace`, la seule fonction qui
décide l'offre : à la date de fin, l'espace redevient Free sans que rien ne le bascule. Une tâche du worker ne fait que les
à-côtés (les deux e-mails, la ligne de crédit à résilier, l'alerte). Les essais Stripe déjà ouverts gardent leur code.

**Spec :** `docs/superpowers/specs/2026-12-17-essai-sans-carte-design.md` (les six décisions de Julien du 2026-12-17).

## Global Constraints

- Solo : 7 jours (`ESSAI_SOLO_JOURS`) ; Pro : 14 jours (`ESSAI_PRO_JOURS`). Un seul essai par espace, Solo OU Pro ; jamais
  après un abonnement d'offre, ni en Business ou en Entreprise.
- Plus aucun nouvel essai chez Stripe : une session de paiement n'a jamais `trial_period_days`. Les essais Stripe ouverts
  avant le déploiement finissent comme prévu, leur code inchangé.
- Numéro fourni pendant un essai Pro : 3,50 € HT par mois, déduits du premier paiement du Pro par la remise
  `STRIPE_COUPON_NUMERO_ESSAI` dans la session (`discounts`) ; jamais la remise ET l'avoir, jamais aucun des deux.
- La ligne de crédit se prend pendant un essai Pro ; à la fin sans paiement, elle se résilie (`option.finDeDroit`).
- Textes : vouvoiement, « formule Pro » / « formule Solo », « ligne de crédit », aucun tiret cadratin.

## Méthode de livraison

**Implémenteur par lot, relecture indépendante par lot, revue humaine du diff**, parce que le lot A change la fonction
qui décide l'offre de chaque espace (toutes les gardes la lisent) et le paiement en production (une remise, un avoir, un
abonnement Stripe), avec des invariants invisibles qu'aucun compilateur ne voit. Ordre de déploiement : le lot A et sa
migration (`migration=avant` : elle ajoute des colonnes que le nouveau code lit, l'ancien les ignore), PUIS les lots B et C
poussés (la console appelle une route neuve).

**Essai réel qui clôt la feature :** celui de la spec (un espace neuf, l'essai Pro sans écran de paiement, un numéro
fourni à 3,50 €, la fin avancée à la main en base, le retour en Free et ses e-mails, puis le Pro payé : 45,50 € HT, le
numéro seul arrêté sans avoir ; le même en Solo).

## Review Focus

1. Un essai qui finit pendant que le paiement du Pro arrive : jamais un espace payé remis en Free ni un e-mail « retour
   en Free » à un client qui vient de payer (la fonction SQL fait gagner l'abonnement ; l'e-mail relit l'offre).
2. Deux clics « Essayer » (deux onglets, Claude et la console) : un seul essai, la fin non repoussée.
3. Le numéro fourni payé pendant un essai Pro, puis le Pro payé SANS essai Stripe : la remise sur la facture, le numéro
   arrêté sans avoir (le chemin de `checkout.session.completed`, qui passe aujourd'hui `arreterLeNumeroSeul` sans facture).
4. Un espace en essai Solo qui paie le Pro, ou l'inverse : l'essai se termine, un seul abonnement, rien de déduit en Solo.
5. Un ancien essai Stripe en cours : `enEssai`, la remise de l'essai et la fin de l'essai inchangés pour lui.

---

## Lot A : l'essai côté serveur (déployé seul, avec sa migration)

### Tâche A1 : la migration et la fonction de l'offre

**Files :** Create `db/migrations/0363_essai_sans_carte.sql` (le numéro se relit par `npm run migrations` le jour même) ;
Test `tests/integration/offres.integration.test.ts`.

- `tenants` gagne `essai_formule text check (essai_formule in ('solo','pro'))`, `essai_debut_le timestamptz`,
  `essai_fin_le timestamptz`, `essai_rappel_le timestamptz` (l'e-mail de J-2 parti), `essai_fin_traitee_le timestamptz`
  (la fin traitée) ; un CHECK : les trois premières posées ensemble ou aucune.
- `offre_de_l_espace` : après les abonnements vivants (qui gagnent toujours), `when t.essai_fin_le > now() then
  t.essai_formule`. Rien d'autre ne change dans la fonction.
- [ ] Test (intégration) : un essai Pro à venir → `pro` ; échu → `base` ; un abonnement Solo vivant plus un essai Pro →
  `solo` ; Business posé + essai → `business`. Le voir rouge sur la fonction de 0360, vert sur 0363.

### Tâche A2 : le store et la route qui ouvrent l'essai

**Files :** Create `src/offres/essai.ts` (règle pure) et `src/offres/essai.pg.ts` (store) ; Modify `src/http/offre.ts`
(la route), `src/server.ts` (registre, si un module neuf), `src/index.ts` (câblage) ; Test `tests/offre-essai.test.ts`,
`tests/integration/offres.integration.test.ts`.

**Interfaces (Produces) :**
- `peutEssayer(e: { offre: Offre; dejaEuUnAbonnement: boolean; dejaEuUnEssai: boolean }): boolean`
- `PgEssaisStore.demarrer(tenantId, formule: 'solo' | 'pro', jours: number): Promise<{ finLe: Date } | 'deja'>` : un seul
  `update ... where essai_formule is null` (deux clics, un essai) ; `essaiDe(tenantId)` ; `terminer(tenantId)` (fin
  ramenée à maintenant, à la confirmation d'un paiement).
- `POST /tenants/:tenantId/offre/essai` `{ formule: 'solo' | 'pro' }` (admin, Zod strict) → `{ finLe }` ; 409
  `essai_deja_pris` / `deja_abonne` / `offre_manuelle` ; journal d'audit ; le cache de l'offre invalidé.
- [ ] Tests : chaque refus, l'idempotence (deux appels, un essai, la même fin), la session d'un autre espace refusée
  (`tests/scope-tenant.test.ts` le couvre si la route est `:tenantId`).

### Tâche A3 : le paiement pendant ou après l'essai

**Files :** Modify `src/stripe/pro.ts`, `src/stripe/client.ts` (`discounts` dans `creerSessionAbonnement`),
`src/stripe/traitement-abonnements.ts`, `src/offres/numero-inclus.ts`, `src/index.ts` ; Test `tests/stripe-pro.test.ts`,
`tests/webhook-pro.test.ts`, `tests/numero-inclus.test.ts`.

- `ouvrirPro` : plus jamais `essaiJours` (les nouveaux essais ne passent plus par Stripe) ; `dejaEuUnPro` compte aussi un
  essai pris ; pendant un essai PRO avec un abonnement de numéro seul vivant, la session porte `discounts` (la remise de
  l'essai), et le Solo jamais. Retirer le travail du 2026-12-17 qui ouvrait un essai Solo chez Stripe (`ESSAI_SOLO_JOURS`
  garde son sens : la durée de l'essai chez nous).
- Le passage en Pro à la session payée (`checkout.session.completed`) transmet la facture de la session (`factureId`),
  pour que `surPassageEnPro` lise la remise : sans elle, il ajouterait l'avoir au prorata (rembourser deux fois).
- `payePendantLEssai` reconnaît l'essai chez nous (le numéro payé après `essai_debut_le`) ; `enEssai` / `essaiPro` (le
  numéro non inclus et le texte « déduits du premier mois ») lisent l'essai Pro chez nous OU chez Stripe ; `proEnEssai`
  (la remise posée sur l'abonnement du Pro) reste réservé aux essais Stripe : chez nous, la remise part dans la session.
- L'abonnement enregistré (Solo ou Pro) termine l'essai de l'espace (`terminer`).
- Les deux gardes du 2026-12-17 restent : la fin d'un essai Stripe n'arrête le numéro seul que pour un Pro ; `enEssai`
  ne lit que les Pro.
- [ ] Tests (les voir rouges d'abord) : la session pendant un essai Pro avec numéro porte la remise, sans numéro non, en
  Solo jamais ; aucune session n'a d'essai ; la session payée transmet sa facture ; numéro payé pendant l'essai chez nous
  puis Pro payé → arrêt SANS avoir ; payé avant tout essai → avoir ; un essai Stripe ancien : comportement inchangé.

### Tâche A4 : la ligne de crédit et les droits pendant l'essai

**Files :** Modify `src/offres/formule-payee.ts`, `src/index.ts` ; Test `tests/formule-payee.test.ts` (ou celui qui la
tient).

- `optionPrenable` : un essai Pro chez nous permet la ligne de crédit (décision), comme un Pro Stripe en essai.
  `formulePayee` reste FAUX pendant l'essai (rien n'est payé).
- [ ] Tests : essai Pro chez nous → prenable ; essai Solo → non ; essai échu → non.

### Tâche A5 : la fin de l'essai et les deux e-mails (worker)

**Files :** Create `src/offres/fin-essai.ts` ; Modify `src/worker.ts`, `src/queue/names.ts` (`BASE_QUEUES`),
`src/emails-produit/catalogue.ts` (deux gabarits) ; Test `tests/fin-essai.test.ts`, `tests/queue-names.test.ts`.

- Chaque minute : les essais échus non traités (`essai_fin_le <= now() and essai_fin_traitee_le is null`), réclamés un par
  un (`update ... returning`), et pour chacun SI l'offre relue est `base` : l'option du Crédit WhatsApp à son droit
  (`option.finDeDroit`), l'e-mail « votre essai est fini, vous êtes en Free », l'alerte Telegram ; sinon (il a payé),
  seulement la marque.
- Chaque jour : l'e-mail de J-2 (`essai_fin_le` dans moins de 48 h, `essai_rappel_le` nul), avec le bouton « Payer ».
- [ ] Tests : rejouée, la fin n'envoie rien deux fois ; un espace qui vient de payer ne reçoit pas « retour en Free » ;
  la nouvelle file est dans `BASE_QUEUES`.

### Tâche A6 : Claude (MCP) et la vue de l'offre

**Files :** Modify `src/mcp/outils-offre.ts`, `src/offres/vue.ts`, `web/lib/offre.ts` (la lecture), le catalogue MCP et
sa doc générée (`npm run doc:md`, `vitrine:cas`, la mémoire « catalogue-mcp-doc-md ») ; Test `tests/mcp-offre.test.ts`.

- `subscribe_pro` : l'espace y a droit → il ouvre l'essai (`formule`), rend `{ essai: true, finLe }` et rien à payer ;
  sinon le lien de paiement, comme aujourd'hui. `get_plan` dit l'essai (formule, fin) ; la description le dit.
- La vue de l'offre : `essai: { possible, formule, finLe, joursSolo, joursPro }`, lue par la console.
- [ ] Tests : `subscribe_pro` ouvre l'essai une fois, puis rend le lien ; `get_plan` le dit.

**Fin du lot A :** typage, lint, auto-attaque, tests racine ciblés, banc PGlite pour la migration ; relecture
indépendante ; push ; CI lue job par job ; déploiement `migration=avant` ; relecture en base de la colonne, du CHECK et de
la fonction (`pg_get_functiondef`) ; une sonde de `offre_de_l_espace` sur un espace sans essai (inchangée).

## Lot B : la console (poussé APRÈS le déploiement du lot A)

### Tâche B1 : essayer depuis le carrousel

**Files :** Modify `web/components/ChoixOffre.tsx`, `web/lib/api/offre.ts` (`demarrerEssai`), `web/lib/questions-numero.ts`
(les badges « 7 jours d'essai gratuit », « 14 jours d'essai gratuit », sans carte), `web/app/connecter-whatsapp/page.tsx` ;
Test `web/e2e/choix-offre.spec.ts`.

- « Essayer Solo 7 jours » / « Essayer Pro 14 jours » (espace qui y a droit) : l'appel, puis la même transition que la
  Free (la carte au milieu, verte, devient l'étape 1) ; sinon « Passer en Solo / en Pro » et Stripe, comme aujourd'hui.
- L'étape 1 : « Formule Pro, essai gratuit jusqu'au 31 décembre », « Changer de formule » dessous.
- [ ] e2e : chaque formule essayée sans aucune page de Stripe, l'appel fait une fois, l'étape 1 ; l'essai déjà pris :
  le bouton de paiement.

### Tâche B2 : le bandeau et la page Offre

**Files :** Create `web/components/BandeauEssai.tsx` ; Modify `web/components/AppShell.tsx` (ou l'en-tête qui porte les
bandeaux), `web/components/AbonnementPro.tsx` / la page Offre, `web/components/ParcoursNumero.tsx` (le texte du numéro
fourni pendant un essai Pro chez nous, `ESSAI_PRO_PAIEMENT`) ; Test un e2e du bandeau.

- Pendant l'essai, partout : « Essai gratuit de la formule Pro jusqu'au 31 décembre », bouton « Payer la formule Pro »
  (Stripe, sans essai). Le lendemain de la fin, rien (l'espace est en Free, la page Offre le dit déjà).

## Lot C : la vitrine, Claude, l'aide

- `scripts/vitrine/tunnel-textes.ts` : les badges « sans carte », le chemin console (« Une fois votre espace créé, la
  page de Stripe ouvre vos 14 jours… la carte y est demandée » devient l'essai sans carte), trois langues et
  dictionnaires ; la grille des tarifs (`site/tarifs/`, `en/pricing/`, `pt/`) ; `scripts/plugin/generer.ts` (la mention
  de l'essai) ; la consigne du CSM (`src/csm/consigne.ts`).
- La skill `mise-en-service` (l'essai sans carte, Solo 7 jours, Pro 14 jours, `subscribe_pro` qui l'ouvre) ; la FAQ du
  plugin si elle dit la carte ; le plugin publié après l'API.
- Fiches (« Choisir mon offre », « Connecter mon numéro », « Numéro fourni »), `features.md`, `documentation.md`, le
  journal.
