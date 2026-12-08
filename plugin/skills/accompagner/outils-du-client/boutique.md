<!-- GÉNÉRÉ depuis src/csm/ par scripts/csm/consigne.ts (dépôt messagingme-mba) : ne pas modifier à la main. -->

### Les boutiques en ligne

#### Shopify : en direct

- Comment il prévient : Branché par Messaging Me lui-même, sans webhook à poser : l’application de la boutique, que la compétence `shopify` installe, remonte les paniers abandonnés et les commandes.
- Le secret d’en-tête : Sans objet : c’est notre propre branchement.
- Le numéro de portable : Celui que le client a donné à la boutique.
- Le panier et la commande : La compétence `shopify` règle la relance du panier et les messages de commande.
- Par une passerelle : Aucune.
- Vérifié le 2026-12-04 : https://app.messagingme.fr/shopify/console/.

#### WooCommerce : en direct

- Comment il prévient : Branché par Messaging Me lui-même depuis le 2026-12-06 : la compétence `woocommerce`, ou Tools > Intégrations > WooCommerce, ouvre l’écran « Approuver » de WordPress, sans extension ni clé à copier ; « Commande payée » et « Commande expédiée » se règlent dans Scénario > Automation > WooCommerce. Pour un autre usage, ses commandes partent aussi en webhook (« WooCommerce », « Settings », « Advanced », « Webhooks » : « Name », « Status », « Topic », « Delivery URL », « Secret »), en JSON complet, et son appel d’essai à l’activation, en formulaire, est lu depuis le 2026-12-04. Le panier abandonné n’a aucun webhook dans WooCommerce : l’extension gratuite « Cart Abandonment Recovery » (CartFlows) en envoie un, en formulaire, avec le téléphone et le lien du panier (« WooCommerce », « Cart Abandonment », « Integrations », « Webhook », « Enable Webhook »).
- Le secret d’en-tête : Non : ni l’écran de WooCommerce ni CartFlows ne posent d’en-tête à soi. En direct, sans secret ; avec le secret, une passerelle.
- Le numéro de portable : « billing.phone » de la commande, tel que saisi ; chez CartFlows, « phone_number », seulement si le client l’a tapé au paiement.
- Le panier et la commande : La commande : son statut (« processing » ou « completed » pour une commande payée) et son lien de paiement (« payment_url ») ; le panier de CartFlows : son lien de reprise (« checkout_url »), son total, ses produits.
- Par une passerelle : Pour le secret seulement. Commande : Make (« New Event », instantané, ou « Watch Orders »), n8n (« WooCommerce Trigger »), Zapier (« Order », avec l’extension payante « WooCommerce Zapier »). Panier : le webhook de CartFlows vers Make (« Custom webhook ») ou n8n (« Webhook »).
- Ce qui surprend :
  - Une commande créée l’est avant le paiement (statut « pending ») : une commande payée se lit à son statut.
  - CartFlows compte un panier abandonné au bout de 10 minutes au moins, et peut envoyer deux fois la commande finie.
  - Le webhook de WooCommerce se désactive après cinq échecs de suite.
- Vérifié le 2026-12-04 : https://woocommerce.com/document/webhooks/, https://wordpress.org/plugins/woo-cart-abandonment-recovery/, https://cartflows.com/docs/configuring-cart-abandonment-recovery-settings/, https://woocommerce.com/document/automatewoo/abandoned-cart/.

#### PrestaShop : par une passerelle

- Comment il prévient : Aucun webhook dans PrestaShop : les paniers abandonnés ne se voient que dans « Commandes », « Paniers », et le module communautaire « ps_webhooks » poste ses objets sans téléphone ni abandon. Par une passerelle qui interroge la boutique (sa clé de Webservice) et relit l’adresse du client.
- Le secret d’en-tête : Par la passerelle.
- Le numéro de portable : Dans l’adresse du client (« phone », « phone_mobile »), tel que saisi, pas dans la commande.
- Le panier et la commande : Un panier sans commande se juge abandonné dans la passerelle : PrestaShop ne le dit pas.
- Par une passerelle : Make (« Watch Orders », « Watch Carts »), n8n (« Schedule Trigger » et « HTTP Request » sur le Webservice).
- Ce qui surprend :
  - Chaque modification d’un panier fait un appel : l’abandon se calcule dans la passerelle.
- Vérifié le 2026-12-04 : https://docs.prestashop-project.org/1.7-documentation/user-guide/selling/managing-orders/shopping-carts, https://github.com/prestaalba/ps_webhooks, https://apps.make.com/prestashop.

#### Wix (boutique) : par une passerelle

- Comment il prévient : Par une automation Wix (« Automations », « + Create Automation », déclencheur « An order is placed » ou « The Checkout page is abandoned », action « Send HTTP request », « Webhook URL ») ; le type du corps n’est pas documenté : à essayer en direct, sinon une passerelle.
- Le secret d’en-tête : Aucun en-tête décrit : sans secret, ou par une passerelle.
- Le numéro de portable : « contactDetails.phone » dans le panier abandonné, sans forme imposée ; sa présence dans l’automation n’est pas vérifiée.
- Le panier et la commande : Le lien de reprise du panier (« checkoutUrl ») existe ; sa présence dans l’automation n’est pas vérifiée.
- Par une passerelle : Zapier (« Checkout abandoned », « Order placed »), Make (« Watch Orders »).
- Ce qui surprend :
  - Un panier compte comme abandonné après une heure sans changement, et seulement si Wix a l’e-mail du client : il n’a pas toujours le téléphone.
- Vérifié le 2026-12-04 : https://support.wix.com/en/article/wix-stores-managing-abandoned-carts, https://support.wix.com/en/article/the-new-automation-builder-sending-data-via-webhook, https://zapier.com/apps/wix/integrations.
