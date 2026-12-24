# L'Inbox montre le template tel que le client l'a reçu

## Le constat

Dans le fil, un template envoyé n'affiche que « Template « nom » » : ni son texte, ni ses valeurs, ni son PDF. Un conseiller à qui le
client répond « c'est quoi ce document ? » ne sait pas de quoi il parle, et l'agent IA non plus (il lit une note « texte exact inconnu »).
Vu à l'essai 427 ; le point attendait au backlog depuis le 2026-12-03. Accord de Julien le 2026-12-24.

## Ce que le lot fait

- À l'envoi, le contenu rendu part dans `conversation_messages.contenu`, la colonne du chat du site (migration 0375, déjà
  appliquée) : corps avec ses valeurs, en-tête texte, pied, genre et nom du fichier, libellés des boutons, cartes.
- Trois écrivains : le bloc de scénario (ses deux branches), le moteur des campagnes (campagne, envoi à une personne, Shopify,
  HubSpot), l'envoi à la main (Inbox et carte HubSpot).
- Trois lecteurs : la bulle de l'Inbox, la mémoire de l'agent IA, `get_messages` (Claude et le CSM).

## Interfaces

- `contenuDuModeleEnvoye(affichage, components)` (`src/inbox/contenu-modele.ts`), sur le rendu du chat du site (`contenuDuModele`).
  Totale : elle rend `null` plutôt que de lever, elle tourne après un envoi accepté par Meta.
- `ConversationMessage.modele` : le contenu et le nom du template, `null` pour tout le reste.

## Ce qui ne change pas

- `body` reste le libellé : l'analyse, la carte et l'Inbox de HubSpot, l'API publique et la frise le lisent.
- Aucun lien ni adresse de fichier n'est gardé : un bouton tracé porte le jeton du contact, un clic de conseiller compterait pour lui.
- Un template déjà envoyé garde son affichage : son texte n'a pas été conservé.
- L'agent lit toujours une NOTE, jamais un message à lui : le texte y entre en donnée, borné, et la garde de sortie le reconnaît.

## Méthode de livraison

En direct, sans agent, puis une relecture indépendante du diff : les trois chemins d'envoi sont ceux de la production, le changement
y est une écriture de plus après l'accord de Meta. Aucune migration.

L'essai réel qui clôt le lot : rejouer l'essai 427 (SANDBOX, téléphone de Julien), voir dans l'Inbox le texte reçu et le nom du PDF,
puis demander à un agent IA « c'est quoi ce document ? ».

## Tests

- `tests/inbox-contenu-modele.test.ts` : le rendu, les liens et adresses absents, jamais une levée.
- `tests/workflow-envois-bloc*.test.ts`, `tests/campaign-engine.test.ts`, `tests/inbox-envoi-operateur.test.ts` : chaque écrivain le
  passe, une lecture en échec n'empêche ni l'envoi ni le journal.
- `tests/agent-memoire.test.ts` : la note porte le texte, bornée ; sans contenu, elle est celle d'avant au caractère près.
- Intégration : l'aller-retour en base par `recordOutbound` et `recordOutboundByWaId`, un message du site ne sort pas en `modele`.
- `web/e2e/inbox-template-recu.spec.ts` : la bulle, avec et sans contenu.

## Déploiement

`migration=aucune`. L'ordre avec la console est libre : sans `modele`, la bulle garde l'affichage d'avant.
