# Parité des deux CSM, lot 5 : les synchronisations des outils branchés, au service des audiences

## Le constat

La recette « Mener une campagne » (lot 4, en production le 2026-12-18) affine l'audience par Shopify, WooCommerce,
Klaviyo et HubSpot quand ils sont branchés. Mais dans la console, les écritures qui rendent ces critères disponibles
restent fermées au CSM (`ECRITURES_A_CARTOGRAPHIER`) : il les fait faire à la personne, et la recette dit seulement
« une fois leur synchronisation faite ». Claude Code, lui, les mène (`boutique_shopify`). Ce sont :
`sync_shopify_customer_tags`, `sync_klaviyo_segments`, `import_shopify_order_history`,
`import_woocommerce_order_history`, `import_shopify_customers`, `import_hubspot_list`, et `resume_shopify_store`
(une boutique en pause ne note plus ses commandes).

## Tâche 1 : les cartographier (`src/csm/console/cibles.ts`)

Chaque écriture mène à l'écran où se voit son effet (la carte de son outil sur `/integrations`, la liste des contacts pour
une liste HubSpot importée), avec le repère qui convient ; un repère neuf dans `web/` s'ajoute avec son test et son e2e.
🔴 Celles qui créent des fiches consentantes (`import_shopify_customers`, `import_shopify_order_history`,
`import_woocommerce_order_history`, `sync_klaviyo_segments`, `import_hubspot_list`) attendent TOUJOURS l'accord de
l'admin dans le panneau, fil vide ou non (`IMPORTS_AU_OUI`, raison `import`), et l'accord dit leur effet en clair : des
fiches créées, déclarées consentantes sous l'attestation de la boutique ou de l'outil, des places de l'offre prises.
Décision de Julien du 2026-11-24, toujours valable : l'attestation du marchand suffit, on ne repose pas le consentement
client par client ; `import_shopify_customers` garde donc son `declared` par défaut. `customers_consent_attested` d'un
rattrapage coche l'attestation légale : seulement sur la parole de la personne, l'accord le montre à part, et son origine
dérive de `via` (`console` pour le CSM de la console). Un aperçu avant l'import (`preview_shopify_customers`,
`preview_shopify_order_history`, `preview_woocommerce_order_history`) se lit d'abord et se dit, chiffres compris
(`oldest_deleted`, `fills_free_places`) ; les aperçus et le suivi des imports sont des lectures sans tiers.

**Pourquoi HubSpot et Klaviyo n'ont pas d'argument de consentement.** Une liste HubSpot arrive consentante parce que le
consentement est géré et prouvé dans HubSpot (source `hubspot_list`), comme l'import de la console ; un segment Klaviyo
suivi crée ses fiches sur l'attestation donnée au branchement de Klaviyo (`connect_klaviyo`, un geste de la personne et
une exclusion de la console). Aucun des deux n'a donc de valeur à dire dans l'appel : l'accord obligatoire les couvre, et
`tests/csm-cibles.test.ts` classe chaque argument de consentement d'une écriture cartographiée (`opt_in` compris), pour
qu'un argument neuf ne passe pas sans décision.

🔴 `import_shopify_customers` efface les plus anciens contacts d'un espace plein (l'option « le plus ancien laisse sa
place ») : comme `import_contacts` et `import_hubspot_list`, il refuse au-delà de `delete_oldest`, le nombre accepté.

## Tâche 2 : la recette de campagne les nomme

`src/csm/besoins/campagne.ts`, étape 3 : un outil branché mais pas encore lu (des étiquettes Shopify jamais
synchronisées, aucun segment Klaviyo suivi, l'historique des commandes pas rattrapé) se propose d'abord, avec son
aperçu et le oui de la personne, puis l'audience se compte sur ses critères. Les outils entrent dans les niveaux qui s'en
servent ; la compétence `accompagner` reste sous ses 20 000 caractères (la ligne d'index ne change pas).

## Tests

Les cibles et leurs gardes (`tests/csm-cibles.test.ts`), la garde du consentement identique à celle d'`import_contacts`,
la recette (ses outils, l'aperçu avant l'import). Gardes vues rouges par mutation ; avant le push : typecheck, lint,
auto-attaque, la suite, et `web/` si un repère y change.

## Déploiement

Sans migration : l'API, puis le plugin (la recette de campagne change), sans fiche d'aide touchée sauf nécessité.

## Méthode de livraison

**Implémenteur par lot, avec une relecture indépendante et la revue du diff**, parce que ces écritures créent des fiches
de contacts, déclarent un consentement et lancent des lectures longues chez des tiers : des invariants que le compilateur
ne voit pas (l'attestation jamais déclarée à la place de la personne, l'aperçu avant l'import).

**Essai réel qui clôt :** sur un espace de test qui a une boutique Shopify de test branchée, Julien demande au CSM de la
console « une campagne pour mes clients VIP de Shopify » : le CSM propose la synchronisation des étiquettes, la lance sur
son oui, puis propose l'audience « VIP » avec son nombre. Pas de mesure au banc.
