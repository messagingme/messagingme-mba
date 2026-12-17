# L'essai gratuit sans carte, Solo et Pro : conception

> **Décision** = tranché par Julien (2026-12-17, deux rondes de questions) ; **choix de Claude** = un défaut proposé, à
> relire.

## Pourquoi

Aujourd'hui, essayer le Pro ouvre la page de Stripe et demande une carte avant d'avoir vu le produit ; le Solo n'a pas
d'essai et se paie d'entrée. Julien : « sans carte, sans écran Stripe, le mec choisit sa formule, une semaine gratuite pour
le Solo, deux semaines pour le Pro, on note la date, et quand on arrive à la date » l'espace sort de l'essai. Le but :
enlever l'écran de paiement du chemin d'un client qui découvre, sans casser ce qui marche pour ceux qui paient.

## Ce que voit le client

1. **Le choix de la formule** (le carrousel de la console, et Claude Code) : « Essayer Solo 7 jours », « Essayer Pro 14
   jours ». Un clic, et l'espace est en Solo ou en Pro tout de suite. Aucun écran de paiement, aucune carte.
2. **Pendant l'essai** : l'étape 1 verte dit « Formule Pro, essai gratuit jusqu'au 31 décembre » ; un bandeau, dans toute
   la console, dit la fin et porte le bouton « Payer la formule Pro » (**décision** : bandeau + deux e-mails).
3. **Payer**, à tout moment pendant l'essai ou après : la page de Stripe, sans essai, la formule prélevée tout de suite.
4. **Deux e-mails** : deux jours avant la fin, puis le jour du retour en Free.
5. **À la fin sans paiement** : l'espace **revient en Free** (**décision**), comme à la fin d'un Pro aujourd'hui : il garde
   ce que permet la Free (Claude Code, l'API), la console se referme, les membres en trop sont suspendus. Rien n'est
   effacé ; payer rouvre tout. L'écran qui pousse à payer est celui d'aujourd'hui (la page Offre) ; Julien en définira le
   détail après.

## Les règles

- **Un seul essai par espace, Solo OU Pro** (**décision**) : un espace qui a déjà eu un essai, ou un abonnement d'offre,
  n'en a plus ; il paie dès le départ.
- **Le numéro fourni pendant un essai Pro se paie 3,50 € HT par mois** (**décision**), et ces 3,50 € sont déduits du
  premier paiement du Pro : la remise « une fois » qui existe (`STRIPE_COUPON_NUMERO_ESSAI`) part DANS la session de Stripe
  du paiement (`discounts`), et l'abonnement du numéro seul s'arrête alors sans avoir (la règle de `surPassageEnPro`, qui
  lit la remise sur la facture). Pendant un essai Solo, le numéro se paie 3,50 €, comme en Solo payé : rien n'est déduit.
- **La ligne de crédit se prend pendant un essai Pro** (**décision**), payée à part, comme aujourd'hui pour un Pro en essai.
- **Les essais Pro déjà ouverts chez Stripe** (avec carte) **finissent comme prévu** (**décision**) : leur code reste, pour
  eux seuls. Plus aucun nouvel essai ne s'ouvre chez Stripe.

## Comment (choix de Claude)

- **L'essai vit sur l'espace**, en base : la formule essayée, son début et sa fin (une migration, trois colonnes). Tant que
  la fin est à venir, l'offre de l'espace se lit Solo ou Pro, avec ses droits ; c'est le seul endroit où l'offre se décide.
- **Une tâche du worker** sort chaque minute les essais échus : l'offre revient en Free par le même chemin que la fin d'un
  Pro (suspension des membres en trop, campagnes, avis), puis l'e-mail du retour. Une seconde tâche, quotidienne, envoie
  l'e-mail de J-2. Les deux sont rejouables (une marque par envoi), sans rien recompter.
- **Payer pendant l'essai** termine l'essai à la confirmation de Stripe (le webhook de la session), sans trou entre les
  deux : l'offre reste celle de l'essai jusque-là.
- **Claude Code** : `subscribe_pro` ouvre l'essai quand l'espace y a droit (rien à payer, il le dit), sinon rend le lien de
  paiement ; `get_plan` dit l'essai et sa fin. La skill de mise en service et la vitrine (le tunnel, les tarifs, les
  fiches) disent « essai gratuit, sans carte ».
- Le travail laissé en cours ce jour (un essai Solo ouvert CHEZ STRIPE) est abandonné ; ses deux gardes restent, inoffensives :
  la fin d'un essai Stripe n'arrête le numéro seul que pour un Pro, et `enEssai` ne lit que les Pro.

## Ce que ça ne fait pas

- Pas d'écran de blocage nouveau : le retour en Free est celui d'aujourd'hui ; l'écran qui pousse à payer viendra après.
- Pas de second essai, pas d'essai pour Business ou Entreprise (l'essai du Business reste celui posé à la main dans `/ops`).

## Les risques à tenir par des tests

1. Un essai Pro et le numéro fourni : 3,50 € payés, puis le Pro payé : la remise sur la facture, l'abonnement du numéro
   arrêté SANS avoir ; jamais la remise et l'avoir, jamais aucun des deux.
2. La fin de l'essai rejouée, ou concurrente d'un paiement qui arrive : jamais un retour en Free d'un espace qui vient de
   payer.
3. Un espace qui a déjà eu un essai ou un abonnement : aucun second essai, par la console comme par Claude ou l'API.
4. Les essais Stripe en cours : rien ne change pour eux.

## Essai réel qui clôt la feature

Julien, sur un espace neuf : « Essayer Pro 14 jours » sans aucun écran de paiement, la console ouverte ; un numéro fourni
pris (3,50 €) ; la fin de l'essai avancée à la main en base : le retour en Free et l'e-mail ; puis payer le Pro : la
facture à 45,50 € HT, le numéro seul arrêté sans avoir. Le même chemin en Solo (7 jours, 15 € HT, le numéro reste payé à
part).
