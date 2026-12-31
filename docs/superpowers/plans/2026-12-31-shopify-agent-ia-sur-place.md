# Shopify : l'agent IA créé sur place et l'agent IA sur les messages entrants, plan

**But :** un marchand ouvre ses scénarios en accordéon sous leur ligne, crée son agent IA sans quitter Scénario >
Automation > Shopify, et y fait répondre un agent IA à ses clients, à toute heure ou seulement quand il est fermé.

**Architecture :** trois lots livrables seuls. La console réemploie `AgentSimple` et `ScenarioDeLAutomation` dans un cadre
d'accordéon commun. Les heures entrent dans le réglage existant « Qui répond au client » (une colonne, lue par la remise
« personne ne suit ») : la ligne Shopify et la carte de l'Accueil sont deux vues de ce réglage.

**Cadrage :** `docs/superpowers/specs/2026-12-31-shopify-agent-ia-sur-place-design.md` (décisions de Julien du 2026-12-31).

## Contraintes de tout le plan

- Travail dans une copie à part du code, à jour d'origin (accord de Julien) ; publication en plomberie sur `main`.
- Aucun envoi ne part parce qu'une fenêtre s'est ouverte : seul l'interrupteur allume.
- Un seul réglage du répondeur : aucune table ni route parallèle pour la cinquième ligne.
- Textes de la console en français et en anglais dans `t()`, puis les sept dictionnaires (`npm run console:langues`).
- Vouvoiement, pas de tiret long, trois rayons (`tests/web-formes.test.ts`), icônes de la famille
  (`tests/web-icones.test.ts`).
- Avant chaque push : `npm run typecheck`, `npm run lint`, `npm test`, `npx tsx scripts/auto-attaque.mts`, et la CI lue
  job par job après.

## Méthode de livraison

- **Lot 1, en direct** : console seule, quelques fichiers, réversible ; ses critères se vérifient par e2e et à l'œil.
- **Lot 2, en direct, relu en fin de lot** : un écran et un geste serveur étroit dans `reglerLigne` (il ne peut pas
  allumer une ligne). Une relecture indépendante du diff avant le déploiement.
- **Lot 3, implémenteur par lot et revue humaine du diff** : il touche le chemin que la production emprunte (la remise des
  messages entrants), une migration et des invariants invisibles (`dejaEnVigueur`, le bouton du oui de MCP). Tests dans
  les deux sens sur la remise, une relecture indépendante, migration « avant » relue en base.

**L'essai réel qui clôt :** celui du cadrage, sur l'espace d'essai et sa boutique de test, inscrit dans
`docs/prive/ESSAIS-REELS.md`.

## Ce que la relecture doit chercher

1. Changer SEULEMENT la plage (agent inchangé) doit s'écrire : `dejaEnVigueur` et `memeReglage` la comparent. Test dans
   `tests/repondeur-reglage.test.ts`.
2. Une demande sans plage (console ancienne, outil MCP) ne remet pas `ferme` à `toujours` quand le mode reste `agent`, et
   repart de `toujours` quand on vient d'un autre mode. Même fichier de test.
3. Un répondeur préparé depuis Claude (`set_default_responder`, le bouton du oui) ne porte PAS de plage : au clic, celle
   en vigueur vaut (`dejaEnVigueur`, `plageEcrite`), et l'empreinte des boutons déjà préparés ne change pas.
4. L'agent désigné par une CAMPAGNE répond à toute heure, plage `ferme` ou non. Test dans
   `tests/fil-plage-agent.test.ts`.
5. Un fil que l'équipe tient depuis moins que son délai reste à l'équipe, fermé ou non ; passé le délai et fermé, l'agent
   le prend ; le passage « ouvert » ne pose pas la marque d'escalade. Même fichier.

---

## Lot 1 : l'accordéon sous la ligne (console seule)

**Fichiers**
- Créer `web/components/AccordeonDeLigne.tsx` : le cadre (bordure et bandeau à la couleur de la marque, titre, bouton
  « Fermer » plein dans un bandeau collé en haut, second « Fermer » en pied).
- Modifier `web/components/ScenarioOuvert.tsx` : `ScenarioDeLAutomation` se rend dans ce cadre. Ses identifiants
  `scenario-ouvert`, `scenario-ouvert-nom`, `scenario-ouvert-fermer` restent ; le pied porte `scenario-ouvert-fermer-pied`.
- Modifier `web/components/AutomationsShopify.tsx`, `AutomationsHubspot.tsx`, `AutomationsWoocommerce.tsx` : le scénario
  ouvert se rend dans la liste, dans un `<li>` juste après celui de sa ligne. Le lien de la ligne garde son identifiant et
  son adresse, porte `aria-expanded`, dit « Fermer le scénario » quand il est ouvert, et le referme.
- Dictionnaires `web/lib/langues/*`.

**Interface produite :** `AccordeonDeLigne({ titre, testid, onFermer, children })`, réemployé par le lot 2.

**Tests**
- `web/e2e/shopify.spec.ts`, le cas « Ouvrir le scénario » : le cadre ouvert est le voisin suivant de sa ligne dans la
  liste, la ligne suivante est plus bas que lui, un seul ouvert à la fois, recliquer le lien referme, le bouton du pied
  referme, l'adresse du lien reste pour un nouvel onglet.
- `web/e2e/hubspot-automations.spec.ts` : le cadre suit sa ligne (WooCommerce n'a pas d'e2e : vérifié à l'œil).

**Livraison :** push de la console seule, après la suite racine entière (un lot `web/` la lance quand même).

## Lot 2 : la fenêtre « Votre agent IA »

**Serveur**
- `src/shopify/lignes-gestion.ts`, `reglerLigne` : sur `checkout_abandoned_agent`, `{ actif: false, agentId, preparer:
  true }` PRÉPARE la ligne (agent vérifié actif par `agentChoisi`, `assurerLigne`, `proposerMessageStandard` avec
  l'agent, `poserLAgent`) et la laisse éteinte ; une ligne allumée n'est pas touchée. `preparer` est une clé à part, que
  seule la route de la console porte (`corpsLigne`) : sans elle, `{ actif: false, agentId }` reste un simple « éteindre »,
  et l'outil MCP `set_shopify_message` ne change pas. Ni l'attestation ni la filière ne sont exigées, comme au branchement.
- Tests `tests/shopify-ligne-agent.test.ts` : préparer crée la ligne éteinte avec son bloc Agent IA ; préparer deux fois ne
  double rien ; un agent inactif est refusé en 422 ; préparer n'allume jamais et n'éteint pas l'autre relance.

**Console**
- `web/components/AgentSimple.tsx` : deux props facultatives. `fin?: string` remplace la phrase de fin générale ;
  `onActif?: (agent) => void` est appelé une fois, dès l'activation, pour que l'écran hôte enchaîne. Sans elles, rien ne
  change dans Agent IA.
- `web/components/AutomationsShopify.tsx` : « Créer un agent IA » (sans agent actif) et « Créer un autre agent » (avec)
  ouvrent `AgentSimple` dans l'`AccordeonDeLigne` de la ligne, avec un lien « Toutes les options » vers `/agents`. À la
  fin : les agents sont relus, la ligne est préparée avec le nouvel agent si elle n'a pas encore de scénario, et son
  scénario s'affiche sous le dialogue. Une ligne qui a déjà son agent n'est pas touchée : le nouvel agent arrive
  présélectionné dans « Changer d'agent ».
- `web/lib/api-shopify.ts` : rien de neuf, le corps existant suffit.
- Tests `web/e2e/shopify.spec.ts` : sans agent, la fenêtre s'ouvre sous la ligne et le lien ne quitte plus la page ; la
  fin du dialogue prépare la ligne (corps `{ actif: false, agentId, preparer: true }`) et montre le scénario ; l'interrupteur reste
  éteint ; « Créer un autre agent » sur une ligne allumée n'envoie aucun réglage. Les e2e du mode Simple restent verts.

**Livraison :** API d'abord (`migration=aucune`), console ensuite. Une console poussée avant l'API verrait `preparer`
refusé en 400 (`corpsLigne` est strict) : elle le tolère (le scénario n'apparaît pas, l'allumage marche comme avant).

## Lot 3 : la plage du répondeur et la cinquième ligne

**Base**
- Migration, numéro lu sur origin au moment de l'écrire : `tenant_settings.repondeur_agent_plage text not null default
  'toujours'`, CHECK nommé `tenant_settings_repondeur_agent_plage_chk` sur `('toujours', 'ferme')`, `lock_timeout` de 5 s.
  Déployée en « avant ». Sa déclaration dans les tests dérivés du schéma, jouée seule d'abord.

**Serveur**
- `web/lib/partage/repondeur-modes.ts` : `PLAGES_AGENT = ['toujours', 'ferme']`, `PlageAgent`, `estPlageAgent`.
  `modeEffectif` ne change pas.
- `src/settings/store.pg.ts` : lit `repondeurAgentPlage` ; `setRepondeur` l'écrit.
- `src/repondeur/reglage.ts` : `ChoixRepondeur` du mode `agent` gagne `plage?: PlageAgent` ; règle d'écriture : donnée,
  elle s'écrit ; absente et mode déjà `agent`, inchangée ; sinon `toujours` ; tout autre mode la remet à `toujours`.
  `EtatRepondeur.agentPlage`. `dejaEnVigueur` et `memeReglage` la comparent. Le récapitulatif d'un changement la dit.
- `src/inbox/fil.ts`, `remettreSiPersonneNeSuit`, mode `agent` : pour l'agent de l'ESPACE (pas celui d'une campagne),
  plage `ferme` et espace ouvert à cet instant (`withinBusinessHours`, fuseau et heures de l'espace) : `aLEquipe` sous
  une cause neuve, SANS escalade, avant `reprendreALEquipe`. Des heures illisibles valent « fermé » : l'agent répond.
- `src/http/agents.ts` : `corpsQuiRepond` accepte `plage` avec le mode `agent` ; `GET` la rend.
- `src/mise-en-ligne/repondeur.ts` : le bouton du oui compare par `dejaEnVigueur` (le choix gardé d'un agent n'a pas de
  plage). 🔴 Le paramètre `plage_agent` de `set_default_responder` est REPORTÉ à un lot à part (décidé en construisant, le
  2026-12-31) : le choix préparé entre dans l'empreinte d'un bouton que l'administrateur n'a pas encore cliqué, et sa
  description régénère la doc, la vitrine et le plugin. D'ici là, depuis Claude, un agent répondeur garde la plage en
  vigueur ; elle se règle dans la console.
- Tests : ceux de « Ce que la relecture doit chercher », `tests/migration-<numéro>.test.ts`, la route
  (`tests/http-agents.test.ts`), et la remise mutée dans les deux sens (retirer la garde de plage fait échouer le cas
  « ouvert »).

**Console**
- `web/lib/repondeur.ts` et `web/lib/api-agent.ts` : `agentPlage`, et `plage` dans la demande.
- `web/components/QuiRepond.tsx` : sous « Un agent IA », le choix « à toute heure » ou « seulement quand vous êtes
  fermés », avec les heures de l'espace et le lien vers Paramètres.
- Créer `web/components/LigneAgentEntrants.tsx`, rendu en cinquième ligne par `AutomationsShopify.tsx` : état, choix de
  l'agent et de la plage à l'allumage, confirmation quand un autre répondeur est en place (`confirmationQuitterMba` pour
  l'agent de Meta), « Créer un agent IA » par la fenêtre du lot 2, éteindre = mode `equipe`, cible disparue dite comme
  l'Accueil. Lecture refusée (non admin) : la ligne ne s'affiche pas.
- Tests : `web/lib/repondeur.test.ts`, `web/e2e/accueil-qui-repond.spec.ts`, `web/e2e/shopify.spec.ts` (allumer en
  `ferme` envoie `{ mode: 'agent', agentId, plage: 'ferme' }` ; un autre répondeur en place demande confirmation ;
  éteindre envoie `{ mode: 'equipe' }` ; l'état relu d'un changement fait à l'Accueil s'affiche).

**Ce qui part avec la fonction**
- `features.md` et l'empreinte de sa fiche (`tests/aide-proposer.test.ts`), `documentation.md`, les fiches d'aide de la
  boutique Shopify et de « Qui répond au client » avec leurs captures, `npm run vitrine:aide`, les versions traduites,
  `npm run aide:carte` si la barre bouge, la skill `shopify` du plugin et sa version, `todo.md` (le besoin « Répondre
  hors horaires » du CSM à réécrire sur la plage).

**Livraison :** les lots 2 et 3 partent ENSEMBLE, sur un arbre réuni : un commit du serveur (la migration, le geste
`preparer`, la plage) déployé en `migration=avant` et relu en base point par point, puis un commit de la console poussé
après le déploiement ; une seule approbation de Julien. `aide:charger` et le plugin après. Le journal reçoit le récit de
la migration dans le commit qui la déploie.
