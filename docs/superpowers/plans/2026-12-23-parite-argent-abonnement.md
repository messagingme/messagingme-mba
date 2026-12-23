# Parité des deux CSM, lot 12 : l'argent, l'abonnement, et la marque « un document par destinataire »

## Le constat

Après le lot 11, neuf écritures restent dans `ECRITURES_A_CARTOGRAPHIER` : huit engagent une dépense ou l'abonnement, la
neuvième (`set_template_per_recipient_document`) n'a pas d'écran. Ce lot vide la liste : le CSM de la console fait alors tout ce
que fait Claude Code, hors les exclusions, dont il entoure le bouton.

Deux défauts de `subscribe_pro`, déjà permis, se corrigent ici :

- 🔴 un espace qui a un abonnement Solo passe en Pro **aussitôt**, la différence prélevée sur sa carte, et le panneau ne demande
  rien. Dans Claude Code, c'est l'autorisation de l'outil qui tient lieu de clic ; la console n'en a pas ;
- l'adresse de Stripe, longue de plusieurs centaines de caractères, est recopiée par le modèle dans son message.

## Tâche 1 : le bouton de la page de Stripe

Une écriture qui rend une page de Stripe (`subscribe_pro`, `buy_credit`, `take_credit_line`, `manage_number_subscription`,
`resubscribe_number`) fait paraître **un bouton sous sa ligne, « Ouvrir la page de Stripe »**, dans un autre onglet, comme la
page de rendez-vous du Support. L'adresse vient du résultat de l'outil, jamais du texte du modèle, qui lit à sa place le nom du
bouton. Pas de bouton quand il n'y a rien à ouvrir (essai sans carte, montée déjà payée, descente programmée), ni quand la page
n'existe plus chez Stripe : vingt-quatre heures pour un paiement, cinq minutes pour le portail.

La page publique « paiement reçu » dit « Retournez dans Claude » : elle dira de revenir à sa conversation, vrai des deux côtés.

## Tâche 2 : les accords

| Écriture | Ce qui tient lieu d'accord |
|---|---|
| `buy_credit`, `take_credit_line`, `resubscribe_number`, `manage_number_subscription` | la page de Stripe : rien ne part sans elle |
| `change_plan_quantity`, `start_pro_now`, `set_pro_cancellation` | la page du oui que l'outil prépare, avec son montant |
| `return_number_at_plan_end` | **un accord du panneau** (`abonnement`), une phrase par sens : rendu, gardé et facturé |
| `subscribe_pro` sur un espace qui a déjà l'autre abonnement | **un accord du panneau** (`abonnement`), qui dit la formule, sa période et son prix, lus en base au moment de l'appel ; une lecture en panne le demande |
| `subscribe_pro` ailleurs | rien : l'essai est gratuit et sans carte, le paiement se fait chez Stripe |
| `set_template_per_recipient_document` | rien : la marque se retire d'un mot, sans repasser chez Meta |

Un accord de plus devant une page de paiement ou du oui ferait cliquer deux fois pour le même geste.

## Tâche 3 : les cartographier

| Écriture | Écran | Entouré |
|---|---|---|
| une recharge de crédit IA | Offre, onglet Crédit IA | le bouton du montant demandé |
| une recharge de la ligne de crédit | Offre, onglet Ligne de crédit | le bouton du montant demandé |
| l'option Ligne de crédit | Offre, onglet Ligne de crédit | son bloc (le bouton prendrait un seul numéro) |
| une quantité, un démarrage, une résiliation | la page du oui | son bouton |
| le numéro fourni à la fin du Pro | Offre | son bloc, qui dit le choix même sans fin prévue |
| l'abonnement du numéro | Offre | son bloc |
| le numéro à renouveler | Offre | le bandeau de l'abonnement, en haut de page |
| un document par destinataire | Modèles | la ligne du modèle, qui porte la marque |

L'écran Modèles montre la marque « Un document par destinataire » à côté du nom, lue avec la liste.

## Tâche 4 : la méthode

La variante console dit que l'argent et l'abonnement passent par ces outils, que la personne paie toujours elle-même, et de
relire `get_plan` ou `get_credit` avant d'annoncer un paiement. La variante de Claude Code ne change pas.

## Tests

Les cibles et l'inventaire (la liste vide), les accords dans les deux sens de `subscribe_pro`, la panne de lecture qui échoue
fermée, l'adresse absente du texte du modèle, le bouton absent sans page à ouvrir et passé un jour, la marque des modèles, un
e2e des repères et du bouton. Gardes vues rouges par mutation ; avant le push : typecheck, lint, auto-attaque, la suite racine,
la suite et l'e2e de `web/`.

## Déploiement

Sans migration : l'API et la console. L'écran part au push, avant l'API, et tolère l'API d'avant (la marque et la page de Stripe
y sont absentes). Le plugin ne change pas.

## Méthode de livraison

**Implémenteur par lot, avec une relecture indépendante et la revue du diff**, parce que le lot touche à l'argent des clients et
que la production emprunte ces chemins.

**Essai réel qui clôt :** Julien, dans la console de la SANDBOX, sans rien payer : « recharge mon crédit IA de 5 euros » (le
bouton ouvre Stripe, il ferme la page), « résilie mon Pro » (la page du oui s'ouvre, il ne clique pas), « marque mon modèle de
devis : un document par destinataire » ; à chaque fois le bon écran s'ouvre et le bon élément est entouré.
