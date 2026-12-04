# Le webhook entrant lit aussi un formulaire (2026-12-04)

Décision de Julien du 2026-12-04 (« Oui, maintenant »), à la lecture de la table des outils du client du CSM :
WooCommerce (son appel d'essai à l'activation), l'extension CartFlows (le panier abandonné, avec le téléphone et le
lien de reprise), Sellsy et Elementor postent en `application/x-www-form-urlencoded`, que la route `POST /w/:code`
refuse aujourd'hui (415). Leurs clients doivent mettre Make ou Zapier entre les deux.

## Ce qui change

- La route lit un corps en formulaire comme un objet, les crochets à la façon de PHP (`a[b]=1`, `a[0]=1`, `a[]=1`),
  toutes les valeurs en texte : le mapping s'écrit avec les mêmes chemins qu'en JSON. Le lecteur n'existe que sur
  cette route (`routesDeFormulaire`, déjà là pour la vitrine) : ailleurs, un formulaire reste refusé (415).
- Rien d'autre ne bouge : le secret, les plafonds, la taille maximale, le mapping, la réponse 200 qui dit ce qui
  s'est passé. Un multipart (Jotform) reste refusé.

## Tâches

1. `src/webhook-entrant/formulaire.ts` : `lireFormulaire`, pur et sans levée ; les clés `__proto__`, `constructor` et
   `prototype` ignorées ; la profondeur bornée ; aucune liste creuse.
2. `src/http/webhook-entrant.ts` : la route montée par `routesDeFormulaire`, avec la borne de taille du webhook ; la
   validation du corps selon son type.
3. Les textes : les descriptions des outils MCP du webhook, l'écran Webhooks de la console, la fiche d'aide publique
   (en français et en anglais, sa page de la vitrine régénérée), `features.md`, `documentation.md`, la table des
   outils du client du CSM (WooCommerce, CartFlows et Elementor passent en direct), le backlog.

## Tests

- `lireFormulaire` : crochets, listes, doublons, clés dangereuses sans pollution, profondeur, liste creuse.
- La route : un formulaire à la CartFlows écrit le contact et publie ; l'appel d'essai de WooCommerce
  (`webhook_id=1`) rend 200 ; les crochets se lisent par le mapping ; le secret reste exigé ; un corps vide est
  refusé ; une autre route refuse toujours un formulaire (415).
- Chaque test vu dans les deux sens : le lecteur retiré, il échoue.

## Déploiement

L'API seule, `migration=aucune`, sur le clic de Julien ; puis `aide:charger` (la fiche publique). La console et la
vitrine partent avec le push. Le plugin ne change pas.

## Essai réel

Sur la SANDBOX : un webhook d'essai sans scénario, un POST en formulaire à la façon de CartFlows avec le numéro
d'essai de Julien (le contact écrit, rien n'est envoyé), puis l'appel d'essai de WooCommerce (200), le contenu reçu
relu par `get_incoming_webhook`, et le webhook supprimé.

## Méthode de livraison

En direct, sans agent implémenteur, avec une relecture indépendante du diff : le chemin est emprunté par la
production (les webhooks des clients), mais le changement est petit, réversible et entièrement testable, et la
relecture regarde ce que la route suppose ailleurs (le parser JSON global et son `rawBody`, la portée du lecteur).
L'essai réel qui clôt le lot est celui de la section du même nom, sur la production, après le déploiement.
