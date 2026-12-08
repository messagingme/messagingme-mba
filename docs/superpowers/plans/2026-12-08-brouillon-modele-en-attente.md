# Le brouillon d'un scénario dont le modèle attend Meta (2026-12-08)

Décision de Julien du 2026-12-08 (« Oui, l'accepter »), sur un constat du banc du CSM (séance `relance_devis`) :
Claude écrit le brouillon d'un scénario dont un modèle est encore en validation chez Meta ; seule la mise en ligne
attend son approbation. Avant, l'écriture entière était refusée, et la construction attendait Meta (quelques minutes à
quelques heures).

## Ce qui change

1. **Le brouillon accepte un modèle en validation** (`src/workflow/scenarios-api.ts`). En brouillon seulement
   (`create_scenario` et `update_scenario` avec `brouillon: true`), un template `PENDING` ou `IN_APPEAL` se juge comme
   s'il était approuvé : sa forme, sa catégorie, ses variables et ses boutons (`verdictModele`, la lecture de
   `/v1/sends`). Refusé, en pause ou désactivé, il reste refusé. Sans brouillon (l'API publique, une écriture qui
   publie), rien ne change : un template non approuvé fait refuser l'appel.
2. **Le oui garde la mise en ligne sur l'approbation** (`src/mise-en-ligne/mise-en-ligne.ts`, `relever`). Chaque
   template d'une publication ou d'une restauration qui n'est pas un template de bloc se relit chez Meta hors de tout
   cache (`statutModele`, la lecture du filet), à la préparation ET au clic. En validation : refus qui le dit, et au
   clic le même bouton resservira. Meta injoignable : 503, le bouton reste valable. Seule l'attente se juge (relecture :
   refusé, en pause ou supprimé passe comme avant, sinon une restauration de secours buterait sur un template sans
   rapport). Un template de bloc n'y passe pas : « Publier » le juge déjà et PROGRAMME la mise en ligne
   (`jugerPublication`), ce qui ne change pas.
3. **Les textes** : la forme d'une étape annoncée par `create_scenario` et `update_scenario` (`FORME_ETAPE`), la
   description de `propose_go_live`, la leçon de la méthode du CSM (à longueur égale : le `SKILL.md` publié fait
   19 977 caractères sur 20 000), la doc générée qui les reprend, `documentation.md`.
4. Avec le lot, un jaune du backlog : le juge du banc rejoué une fois quand son verdict est illisible.

## Tests

- `tests/workflow-scenarios-api.test.ts` : un brouillon au template `PENDING` ou `IN_APPEAL` est écrit ; le même sans
  brouillon est refusé ; `REJECTED` reste refusé en brouillon ; la forme (catégorie, variables, boutons) se juge
  comme pour un approuvé.
- `tests/mise-en-ligne.test.ts` : la préparation refusée tant qu'un template attend Meta ; le clic refusé si le
  template est repassé en validation depuis (rien de publié, le même bouton resservira) ; Meta injoignable rend 503 et
  garde le bouton ; un template de bloc n'est pas relu (sa programmation ne change pas), y compris dans un scénario
  mixte ; refusé, en pause ou supprimé passe comme avant.
- Chaque garde vérifiée dans les deux sens (mutation, puis restauration comparée).

## Déploiement

L'API seule, `migration=aucune`. Puis le plugin (la méthode régénérée, sa version montée), après l'API : publié
avant, il annoncerait un brouillon que la production refuse encore.

## Méthode de livraison

**Implémenteur par lot + revue humaine du diff**, parce que le lot touche deux chemins que la production emprunte
(l'écriture d'un scénario par Claude et le clic de mise en ligne) et un invariant invisible : le jugement des
templates de bloc, qui programme au lieu de refuser, ne doit pas bouger. Je l'écris moi-même ; une relecture
indépendante relit le diff en fin de lot. L'essai réel qui clôt la feature, sur la SANDBOX : créer un modèle (en
validation chez Meta), écrire en brouillon un scénario qui l'envoie (accepté), voir `propose_go_live` refuser tant
qu'il attend, puis préparer le bouton une fois le modèle approuvé.
