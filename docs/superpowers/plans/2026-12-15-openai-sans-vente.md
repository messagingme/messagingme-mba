# Le plugin dans ChatGPT et Codex ne vend rien (règle 5.1 de l'annuaire d'OpenAI)

> Décision de Julien du 2026-12-15 : « fais-le pour OpenAI seulement ». Contexte : `docs/OPENAI-ANNUAIRE-PLUGINS-2026-12-15.md`
> § 2. Claude, Claude Code, la console et l'API ne changent pas.

## Ce qui change

1. **Le client OAuth remonte jusqu'au MCP** : `resoudreAcces` lit aussi `client_id` et `client_hote` de l'autorisation
   (`src/oauth/store.pg.ts`), la garde les pose sur la requête (`src/auth/api-key.ts`), `/mcp` en déduit
   `ContexteMcp.sansVente` (`src/http/mcp.ts`). Un client d'OpenAI : l'hôte de sa fiche d'identité ou de son adresse de
   retour est `openai.com`, `chatgpt.com` ou l'un de leurs sous-domaines (`estClientOpenai`, `src/oauth/clients.ts`).
2. **Le catalogue sans vente** (`src/mcp/vente.ts`) : les outils qui lancent un paiement ou touchent un abonnement
   (`subscribe_pro`, `start_pro_now`, `buy_credit`, `take_credit_line`, `change_plan_quantity`, `set_pro_cancellation`,
   `manage_number_subscription`, `resubscribe_number`, `return_number_at_plan_end`) et ceux qui affichent la grille des
   offres ou les factures à régler (`get_plan`, `get_billing`, `get_number_subscription`) ne sont ni listés ni appelables.
3. **Les modes payants de la connexion du numéro** (relecture du lot) : `start_whatsapp_connection` et
   `watch_whatsapp_connection` n'annoncent ni n'acceptent `fourni` et `fourni_application`, dont la page fait payer le
   numéro avant de le donner ; la personne branche son propre numéro, ou prend un numéro fourni dans la console. Codex en
   ligne de commande, client enregistré en boucle locale, est reconnu à son nom déclaré.
4. **Les liens** : dans une réponse à un client sans vente, l'adresse de l'Offre de la console (où l'on paie) devient la
   page publique des tarifs de la vitrine, qui informe sans vendre ; les rappels de l'abonnement du numéro disent de
   régler dans la console, sans nommer d'outil ni de prix.
5. **Le ZIP d'OpenAI** ne porte pas les skills qui affichent les offres ou conduisent à un achat (`demarrer`,
   `mise-en-service`, `faq`, `accompagner`) : `scripts/plugin/zip-openai.ts` le construit, un test vérifie que les skills
   livrées ne nomment aucun outil de vente ni prix. `review.commerce` le déclare en clair.

## Méthode de livraison

**Implémenteur par lot, relecture indépendante du diff**, parce que le changement passe par la garde de `/mcp` et par
`tools/list`, que toute la production emprunte : une erreur de classement retirerait des outils à Claude. Les critères
sont mécaniques (listes d'outils, liens réécrits), donc tenus par des tests vérifiés dans les deux sens, dont un qui
exige que Claude garde exactement le catalogue d'avant.

**L'essai réel qui clôt la feature** : quand Julien connecte le serveur dans le portail d'OpenAI, relire en base le
`client_id` et le `client_hote` de l'autorisation créée, vérifier que `estClientOpenai` les reconnaît, et que le scan
du portail ne liste aucun outil de vente. Sans cette vérification réelle, la soumission en relecture attend.
