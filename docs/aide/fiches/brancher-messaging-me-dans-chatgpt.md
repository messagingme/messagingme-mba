---
description: Brancher Messaging Me dans ChatGPT, écran par écran : ajouter le serveur, l'autoriser sur votre espace, puis tout demander en une phrase.
publique: oui
rubrique: demarrer-claude
rang: 2
offre: non
---
# Brancher Messaging Me dans ChatGPT

ChatGPT peut piloter votre espace Messaging Me : relier votre numéro WhatsApp, lire vos conversations, préparer un modèle
ou une campagne. Vous lui donnez une adresse, une seule fois. Aucune clé à copier.

**1. Ouvrir l'ajout d'un serveur.** Sur chatgpt.com ou dans l'application pour ordinateur, ouvrez « Plugins » dans le menu
de gauche. Cliquez sur « + » (« Ajouter » dans l'application), puis sur « Ajouter un serveur MCP personnalisé ».

L'ajout se fait sur ordinateur, pas sur téléphone. OpenAI décide quelles formules ChatGPT ont cette option (relevé de
décembre 2026) :

- **Business, Enterprise et Edu** : OpenAI l'annonce. L'administrateur de votre compte ChatGPT peut devoir vous l'ouvrir.
- **Abonnement personnel payant** : OpenAI ne l'annonce pas, mais nous l'avons essayé. Messaging Me y lit vos
  conversations et y envoie vos réponses.
- **Compte gratuit** : OpenAI ne l'annonce pas, et nous ne l'avons pas essayé. Regardez si l'option s'affiche.

Elle n'y est pas ? La même adresse marche dans Claude, même avec un compte gratuit, et dans Codex, inclus dans les formules
ChatGPT.

**2. Donner l'adresse de Messaging Me.** Dans « Nom », écrivez Messaging Me. Dans « URL du serveur », collez
**https://api.messagingme.app/mcp** et choisissez OAuth comme authentification. Laissez le reste tel quel.

**3. Créer le plugin.** Cochez « Je comprends et souhaite continuer », puis cliquez sur « Créer en tant que plugin ».

ChatGPT affiche cet avertissement pour tout serveur ajouté à la main.

**4. Connecter Messaging Me.** Une fenêtre « Messaging Me » s'ouvre dans ChatGPT : cliquez sur « Connecter Messaging Me ».
Notre page s'ouvre alors dans votre navigateur.

**5. Autoriser l'accès à votre espace.** Continuez avec Google ou avec votre adresse e-mail : sans compte, votre espace se
crée à ce moment-là, gratuitement. Cliquez ensuite sur « Autoriser dans », suivi du nom de votre espace.

Ce dernier clic compte : sans lui, ChatGPT n'a accès à rien. Seul un administrateur de l'espace peut le faire. La page dit
ce que ChatGPT pourra lire et faire, et ce qui attendra votre clic. Elle vaut dix minutes : si elle affiche
« Demande expirée », recommencez depuis « Connecter Messaging Me » dans ChatGPT.

**6. Demander en une phrase.** Dans une conversation, tapez « @ », choisissez Messaging Me, puis écrivez « Connecte mon
numéro WhatsApp ». ChatGPT vous donne un lien : la page pose quelques questions, puis ouvre la fenêtre de Meta.

La suite est la même que depuis la console : voir « Connecter mon numéro WhatsApp ». Le reste se demande de la même façon :
« Montre-moi mes dernières conversations », « Prépare un modèle de rappel de rendez-vous ».

Pour valider chaque message avant son envoi, ouvrez les réglages de ChatGPT, « Plugins », puis Messaging Me, et n'autorisez
sans accord que les outils en lecture seule. Par défaut, ChatGPT laisse aussi passer ceux qu'il juge à faible risque.

**Bon à savoir.** Depuis ChatGPT, une formule, une ligne de crédit et un numéro fourni se prennent dans la console. Pour
retirer l'accès de ChatGPT à votre espace : dans la console, Developers, « Clés d'API », « Applications autorisées ».
