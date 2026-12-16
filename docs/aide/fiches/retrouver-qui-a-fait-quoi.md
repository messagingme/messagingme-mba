---
ecran: securite-audit
source_section: Journaux et traces (menu Sécurité)
source_empreinte: 8140c5
---
# Retrouver qui a fait quoi, et pourquoi un message n'est pas parti

Le menu Sécurité porte deux journaux, qui ne répondent pas à la même question.

**Le journal des actions** dit qui a fait quoi, et quand. Les gestes sur vos contacts d'abord : qui a
ajouté, supprimé, effacé, ou basculé un consentement. Mais aussi les **accès et les portes** : qui a invité
un collaborateur, changé son rôle, révoqué ou supprimé son compte ; qui a créé ou révoqué une clé d'API ;
qui a autorisé Claude dans l'espace, et qui a révoqué cet accès ; les échecs de connexion ; qui a créé,
modifié ou supprimé un webhook entrant ou un connecteur, et qui a touché à leur secret ; qui a rattaché un
numéro WhatsApp ; et qui a exporté l'historique d'un contact. Et, depuis le 10 octobre, les **réglages
sensibles** (une boîte d'envoi e-mail, le canal RCS, la mention « je suis une IA », le modèle ou la phrase
d'un agent) et **les gestes de Messaging Me** sur votre espace (offre, verrou, crédit, clé du modèle, connexion
publicitaire, risque recalculé, ouverture d'une consultation), signés de l'adresse de la personne qui a agi.
Depuis décembre 2026, il garde aussi **les connexions réussies** et **les gestes sur le mot de passe**, et les gestes
de la console qui lui manquaient : **les campagnes** (lancer, programmer, suspendre, reprendre, arrêter, supprimer),
un **agent IA** créé ou supprimé, un **contact bloqué** ou débloqué, **HubSpot** (installation, déconnexion, import d'une
liste), la **page Offre** (paiement, utilisateurs, packs de contacts, résiliation) et l'**achat de crédit IA**.

**Chaque ligne dit d'où et par où** : l'adresse IP et le navigateur de son auteur, effacés au bout de 12 mois, et son
canal, la console, l'API, Claude, l'équipe Messaging Me ou le système. Une action faite depuis claude.ai montre l'adresse
d'Anthropic, d'où part l'appel, pas la vôtre.

**Personne ne peut modifier ni supprimer une ligne**, pas même notre code : la base le refuse. La ligne vit deux ans. Si
votre espace est supprimé, son journal est archivé un an chez nous, puis effacé. Cela dicte aussi ce qu'il contient :

- **Les contacts y figurent par identifiant interne, jamais par numéro.** Y écrire un numéro annulerait la
  suppression d'un contact, puisque la ligne, elle, ne s'efface pas.
- **Il ne porte aucune adresse e-mail** (sauf celle de l'auteur de l'action), **aucun numéro, aucun texte de
  message**, ni le code d'un webhook, ni le secret d'un connecteur, ni une clé d'API. Un champ interdit est
  retiré avant l'écriture, et la ligne dit qu'il a été retiré plutôt que de le taire.
- **Les échecs de connexion ne sont enregistrés que pour des comptes qui existent.** Une tentative sur une
  adresse inventée n'appartient à aucun espace, elle ne peut donc pas y figurer.

**Vérifier un effacement**, sous le journal, répond à la personne qui vous demande si ses données ont bien été
effacées. Saisissez son numéro : l'écran dit la date et l'heure de l'effacement, son **numéro d'effacement**, la ligne
du journal qui porte ce même numéro, et que son numéro n'apparaît plus dans les tables vérifiées : fiches, conversations,
parcours, événements reçus de Meta, échecs d'envoi, campagnes, liste de l'agent de Meta, paniers Shopify (ou qu'il est
revenu depuis, s'il vous a réécrit). Il dit aussi quand il est sorti de nos sauvegardes, 7 jours après. Le numéro saisi n'est enregistré
nulle part. La trace des effacements commence le 24 novembre 2026 et dure 25 mois.

**Le journal des erreurs**, juste en dessous, répond à l'autre question, en deux parties.

**Les erreurs de livraison** disent ce que Meta, ou pour un RCS le fournisseur RCS, a répondu quand un
message n'est pas parti, ou n'est pas arrivé. Le code, sa signification en français pour les plus courants,
la campagne, le numéro, et surtout **d'où vient l'échec** :

- « jamais parti » : notre appel a été refusé ;
- « parti, non délivré » : le téléphone d'en face n'a pas reçu un message de campagne ;
- « échec de scénario » : un parcours n'a pas pu faire ce qu'il devait. La colonne du message dit lequel : un
  envoi refusé sur la réponse d'un contact ou au réveil d'une attente (avec le bloc en cause, la raison et ce qui a
  suivi), un « Aller à » qui n'a pas eu lieu, un bloc « Envoyer au MBA » qui n'a pas pu confier le contact, un champ
  HubSpot refusé, un message reçu que nous n'avons pas pu traiter, ou une automation dont le scénario n'a pas démarré
  (un bloc de départ supprimé, une ouverture impossible hors de la fenêtre de 24 h, un modèle que nous n'envoyons pas ;
  jamais un STOP, une conversation que votre équipe tient ou une limite de votre offre, et une fois par heure pour une
  même raison dans un même scénario, le premier contact touché nommé) ;
- « message non délivré » ou « RCS non délivré » : un message envoyé hors campagne n'est pas arrivé, et sa
  provenance est dite entre parenthèses (réponse d'un opérateur, envoi par l'API, bloc de scénario, agent
  IA, agent de Meta, agent branché par MCP).

Chercher au mauvais endroit coûte cher, alors cette colonne est la première à regarder. Cette partie **porte
les numéros**, contrairement au journal des actions : savoir quel message n'est pas arrivé sans savoir à qui
ne répond à rien. Elle n'a rien d'immuable, et elle disparaît avec le contact quand vous supprimez celui-ci.

**Les erreurs système** disent quels appels la console a passés vers VOS systèmes sans qu'ils aboutissent :
qui appelait (un agent IA, le bloc « Appel HTTP » d'un scénario, la poussée d'un désabonnement, l'agent de
Meta, ou la remontée des signaux vers l'outil branché dans Tools > Intégrations) et ce que votre système
a répondu.

**On cherche dans les deux** par mot-clé, par utilisateur ou par numéro de client, et les deux s'exportent
en CSV. Le journal des actions s'exporte sur une période : choisissez « Du » et « au » à côté du bouton
**Exporter en CSV** (100 000 lignes au plus ; au-delà, l'écran vous demande une période plus courte). Une nuance dans le journal des actions : chercher par numéro passe par la fiche du contact, donc un
contact effacé ne s'y retrouve plus, même si ses actions y figurent toujours. L'écran le dit sous le
résultat vide, pour que vous ne concluiez pas qu'il ne s'est rien passé.
