# Le script de Facebook bloqué par le navigateur : dire quoi faire (2026-12-23)

**Pourquoi.** Un espace neuf, sur ordinateur, a cliqué cinq fois en un quart d'heure sur « Ouvrir la fenêtre de Meta » : son
navigateur refusait le script de Facebook (`sdk_bloque`), et la page répondait « chargement du SDK Facebook impossible
(bloqueur de pub ?) ». Vérifié le même jour : la CSP de la console laisse passer le script, et il se charge depuis notre
page. Le blocage est du côté du navigateur ou du réseau du client.

## Ce qu'on fait

1. **Le message dit le geste**, le même pour un script refusé et pour un script vidé par le bloqueur : désactiver le
   blocage pour la page et recharger, sinon recommencer dans un autre navigateur ou sur une autre connexion. Dans `web/lib/fb-sdk.ts`, donc l'écran des publicités en
   profite aussi. Sept langues.
2. **La redirection comme secours sur ordinateur, sous la marque d'essai** (`?essai=redirection`, gardée pour l'onglet) :
   elle se passe du script. L'application gardée seulement, comme sur téléphone.

🔴 **Pourquoi pas pour tous.** L'essai 378 (2026-12-15, ouverture ordinaire, compte déjà relié) a vu Meta dérouler tout le
parcours en pleine page puis finir sur son WhatsApp Manager, sans rendre le code. La redirection du téléphone, elle,
aboutit (essai du 2026-12-22, application gardée). Trois choses diffèrent entre les deux, et on ne sait pas laquelle
compte. Un client qui va au bout pour rien est plus mal servi que par un message clair.

## Méthode de livraison

**Implémenteur par lot (moi) et une relecture indépendante du diff**, parce que la production emprunte ce chemin à chaque
numéro connecté, et que le départ par redirection du téléphone passe désormais par la fonction extraite. L'essai réel,
décrit à la fin, décide seul de l'ouverture du secours à tous.

## Tests

- Unitaire : les deux raisons portent le geste à faire.
- e2e : script bloqué sur ordinateur, le message s'affiche et l'onglet ne part pas ; sous la marque, il part, l'échec de la
  fenêtre signalé AVANT la nouvelle ouverture ; un départ refusé ne se rejoue pas. Ceux du téléphone, inchangés.

## Déploiement

La console seule, au push. Ni API ni migration : `GET /embedded-signup/lien` est déjà en production.

## Essai réel qui clôt le lot

Sur un ordinateur, déjà connecté à la console (une page de connexion perdrait la marque), un bloqueur actif,
`/connecter-whatsapp?essai=redirection` : connecter un numéro en
gardant l'application. **Relié** : la marque tombe, le secours s'ouvre à tous, et le texte de `plusieurs_comptes` (« refaites
la connexion depuis un ordinateur ») se relit, il serait faux là. **Fini sur le WhatsApp Manager** : le secours se retire.
