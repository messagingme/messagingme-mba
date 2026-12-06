---
ecran: integrations
source_section: Boutique WooCommerce : les messages de commande sur WhatsApp (console ou Claude Code, 2026-12-06)
source_empreinte: bd417b
---
# Brancher ma boutique WooCommerce

Vos clients WooCommerce reçoivent sur WhatsApp un message quand leur **commande est payée**, puis quand elle passe en
**« Terminée »**. Rien à installer sur votre site, aucune clé à copier.

**1. Brancher la boutique.** Dans Tools > Intégrations, dépliez WooCommerce, tapez l'adresse de votre site (celle que vos
clients visitent, avec son dossier si WordPress est installé dans un dossier), puis « Brancher la boutique ». L'écran
« Approuver » de votre WordPress s'ouvre : connecté en administrateur, vérifiez qu'il nomme votre espace Messaging Me,
puis cliquez « Approuver ». Le lien vaut 30 minutes. La carte affiche ensuite l'adresse de la boutique, « branchée le »
avec la date, et « Les commandes de la boutique arrivent à Messaging Me. » ; un e-mail de sécurité part à l'adresse de
votre boutique.

Un refus dit quoi corriger : les permaliens réglés sur « Simple » (choisissez un autre réglage dans Réglages >
Permaliens), WooCommerce désactivé, ou l'API de WordPress fermée aux visiteurs par une extension de sécurité.

**2. Attester le consentement de vos clients.** Dans Scénario > Automation > WooCommerce, cochez la case : vous attestez
que vos clients ont accepté de recevoir vos messages WhatsApp. Vos deux messages standard partent alors en validation
chez Meta, en général en quelques minutes.

**3. Allumer vos messages.** Une ligne par message : « Commande payée » (une commande « En cours » ou « Terminée » ; une
commande « En attente », par virement, ne l'est pas encore) et « Commande expédiée ». Allumez chacun quand il est prêt.
Son texte et la suite de son scénario se règlent en cliquant sa ligne.

Une commande payée avant le branchement ne fait rien partir, ni un paiement ou un passage en « Terminée » de plus de
6 heures (après une panne, par exemple). Chaque message part une fois par commande, même si WooCommerce l'envoie
plusieurs fois. Toutes les 15 minutes, Messaging Me relit les
commandes de votre boutique pour rattraper ce qui aurait manqué.

**Débrancher.** Dans Tools > Intégrations > WooCommerce, « Débrancher » arrête les messages ; vos contacts et leurs
commandes restent. Supprimez ensuite la clé que la carte nomme dans WooCommerce > Réglages > Avancé > API REST.
