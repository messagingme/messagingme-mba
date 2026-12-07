---
description: Brancher une boutique WooCommerce à WhatsApp depuis la console : la confirmation de la commande payée, puis l'avis d'expédition.
ecran: integrations
source_section: Boutique WooCommerce : les messages de commande sur WhatsApp (console ou Claude Code, 2026-12-06)
source_empreinte: bd417b
publique: oui
rubrique: parler-aux-clients
rang: 27
prerequis: connecter-mon-numero-whatsapp
bouton_console: Brancher WooCommerce dans la console
ancre_console: integration-woocommerce
---
# Brancher ma boutique WooCommerce

Vos clients WooCommerce reçoivent sur WhatsApp un message quand leur **commande est payée**, puis quand elle passe en
**« Terminée »**. Rien à installer sur votre site, aucune clé à copier.

**1. Taper l'adresse de la boutique.** Dans Tools > Intégrations, dépliez WooCommerce, tapez l'adresse de votre site,
celle que vos clients visitent, puis « Brancher la boutique ».

Si WordPress est installé dans un dossier, l'adresse le porte (https://maboutique.fr/boutique). Un refus dit quoi
corriger : les permaliens réglés sur « Simple » (choisissez un autre réglage dans Réglages > Permaliens), WooCommerce
désactivé, ou l'API de WordPress fermée aux visiteurs par une extension de sécurité.

**2. Approuver dans WordPress.** L'écran « Approuver » de votre WordPress s'ouvre : connecté en administrateur, vérifiez
qu'il nomme votre espace Messaging Me, puis cliquez « Approuver ». La carte affiche ensuite la boutique, sa date de
branchement et « Les commandes de la boutique arrivent à Messaging Me. »

Le lien vaut 30 minutes. Un e-mail de sécurité part à l'adresse de votre boutique.

**3. Attester le consentement de vos clients.** Dans Scénario > Automation > WooCommerce, cochez la case : vous attestez
que vos clients ont accepté de recevoir vos messages WhatsApp. Vos deux messages standard partent alors en validation
chez Meta, en général en quelques minutes.

**4. Allumer vos messages.** Une ligne par message, « Commande payée » et « Commande expédiée » : allumez chacun quand
Meta l'a validé. Son texte et la suite de son scénario se règlent en cliquant sa ligne.

« Commande payée » part pour une commande « En cours » ou « Terminée » ; une commande « En attente », payée par virement,
ne l'est pas encore. « Commande expédiée » part quand la commande passe en « Terminée ».

**Bon à savoir.** Une commande payée avant le branchement ne fait rien partir, ni un paiement ou un passage en
« Terminée » de plus de 6 heures (après une panne, par exemple). Chaque message part une fois par commande, même si
WooCommerce l'envoie plusieurs fois. Toutes les 15 minutes, Messaging Me relit les commandes de la boutique pour
rattraper ce qui aurait manqué. « Débrancher », dans Tools > Intégrations > WooCommerce, arrête les messages ; vos
contacts et leurs commandes restent. Supprimez ensuite la clé que la carte nomme dans WooCommerce > Réglages > Avancé >
API REST.
