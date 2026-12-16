# Plan : le modèle illisible chez Meta a sa propre raison (2026-12-16)

## Ce que le lot fait

La garde marketing d'un parcours (`apply`, `src/workflow/executor.ts`) lit la catégorie d'un modèle avant de l'envoyer.
Illisible (`null` : le modèle supprimé ou renommé chez Meta, WhatsApp injoignable, la catégorie absente), elle le traite
comme un Marketing, par prudence : chez un contact sans accord marketing, il ne part pas. Mais la raison rendue est alors
`MOTIF_SANS_ACCORD_MARKETING`, la même qu'un vrai Marketing refusé, que le journal des automations non parties
(`src/automation/refus-de-depart.ts`) range parmi les refus normaux : une automation dont le modèle a disparu chez Meta,
dans un espace où personne n'a l'accord, meurt sans rien écrire. Trouvé par la relecture du lot « automations non
parties » ; Julien a dit d'enchaîner le 2026-12-16.

Le lot donne à ce cas sa propre raison, avec le nom du modèle : « template « X » : modèle introuvable ou illisible chez Meta
(supprimé, renommé, ou WhatsApp injoignable) : il ne part pas, choisissez un modèle existant dans le bloc ». Elle dit le bon
geste, jamais l'accord : cocher l'attestation de l'automation inscrirait chaque contact comme consentant pour rien. Un espace
sans compte WhatsApp relié garde le motif normal (`categorieDuModele` rend `marketing`, par la même prudence). Rien d'autre ne
change dans le parcours : le modèle ne part toujours pas (la prudence reste), et les quatre lecteurs du motif dans
l'exécuteur (la fenêtre sans objet, le réveil, l'avance, le saut « Aller à ») traitent les deux raisons de la même façon,
par un prédicat unique. Ce qui change, c'est ce qui se lit : le journal des erreurs de la console (le départ refusé d'une
automation), l'échec d'un destinataire de campagne, et le contrôle du suivi après séance, qui le comptent comme un défaut.

## Tâches et interfaces

1. `src/campaign/guardrails.ts` : `MOTIF_MODELE_ILLISIBLE`, `refusDeModeleIllisible(nom)`, et le prédicat
   `estUnRefusDAccordMarketing(raison)` (le motif d'accord, ou une raison qui finit par celui du modèle illisible).
2. `src/workflow/executor.ts` : la garde rend `refusDeModeleIllisible(nom)` quand la catégorie est illisible ; les quatre
   lecteurs passent par le prédicat.
3. Rien dans `refus-de-depart.ts` ni dans le contrôle du suivi : la nouvelle raison n'est dans aucune liste de refus
   normaux, c'est voulu.

## Méthode de livraison

En direct, puis une relecture indépendante du diff, car le lot touche le chemin d'envoi de chaque scénario (la garde
marketing d'`apply`) et ses quatre lecteurs, que la production emprunte à chaque message ; les critères se testent (la
garde et ses lecteurs sur le vrai exécuteur, mutations), et l'essai réel clôt le lot.

## Tests

- La garde : une catégorie illisible chez un contact sans accord rend la nouvelle raison, avec le nom du modèle, et rien
  ne part ; un vrai Marketing rend toujours `MOTIF_SANS_ACCORD_MARKETING` ; avec l'accord, le modèle illisible part
  tenter sa chance (le refus d'envoi dit alors « introuvable »), comme avant.
- Les quatre lecteurs : le même parcours (clos sans escalade, la main rendue à l'agent de Meta) pour les deux raisons.
- Le journal des automations : la nouvelle raison s'écrit, l'ancienne non ; le suivi la compte comme un défaut.
- Chaque garde vue rouge sans elle.

## Déploiement

Aucune migration. API et worker (`deploy-scaleway.yml`, `migration=aucune`).

## Essai réel qui clôt le lot

Sur la SANDBOX, dans le prolongement de l'essai 385 : une automation « étiquette posée » dont le scénario ouvre par un
modèle au nom inexistant chez Meta (le bloc pointe un modèle supprimé), une fiche SANS accord marketing, l'étiquette posée
depuis la fiche de la console. Le journal des erreurs montre « automation « … » : template « … » : modèle introuvable ou
illisible chez Meta … ». Deux pièges : le cache de cinq minutes de `templateVarInfo` (poser l'étiquette plus de cinq minutes après toute
lecture du modèle, sinon la catégorie en cache rend le motif normal), et la déduplication à l'heure (un second essai dans
l'heure n'écrit pas de seconde ligne). Un espace sans compte WhatsApp relié rend le refus normal, c'est voulu. Remettre :
l'automation éteinte, l'étiquette retirée.
