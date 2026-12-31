---
ecran: perf-synthese
source_section: Analytics (menu Analytics)
source_empreinte: 88a535
---
# Lire mes résultats dans le Performance Lab

L'onglet Performance Lab rassemble quatre pages : **Synthèse**, **Quantitatif**, **Analyse des
conversations** et **Mes tableaux**.

**La Synthèse** répond à la question qu'on se pose en arrivant : ce que coûte un engagement. Une ligne par
campagne ayant envoyé sur la période, avec ses envoyés, ses engagés et son coût par engagé. Est compté comme
engagement toute réaction du contact, un clic mais aussi une réponse : une campagne qui démarre un scénario
n'a pas de lien tracé et fait pourtant réagir des gens.

Le coût affiché est une **estimation, pas une facture**, et l'écran le dit : il se recalcule à partir des
envois et des tarifs que Meta donne pour la période. Un message que Meta signale en échec n'y entre pas, puisqu'il ne le facture pas. Trois cases restent volontairement **vides** plutôt
que d'afficher un zéro, avec leur raison au survol : le coût quand Meta ne donne aucun tarif, le nombre
d'engagés quand rien ne permet de le rattacher à la campagne, et le rapport dès qu'un des deux manque. Un
zéro affirmerait « ça n'a rien coûté » ou « personne n'a réagi ». Le tableau montre au plus cinquante
campagnes, les plus grosses, et vous dit quand la période en compte davantage.

**Cliquez une ligne** pour ouvrir la fiche de la campagne : ce qu'elle a coûté et ce que les gens en ont
fait, étape par étape pour une campagne à scénario (les clics, les boutons tapés et les réponses écrites,
en gestes et en personnes). Deux choses à savoir : le coût de référence est le **lancement**, c'est-à-dire
le premier message envoyé à chaque destinataire, les modèles qu'un scénario renvoie ensuite étant comptés à
part ; et cette fiche couvre **toute la vie de la campagne**, pas la période choisie en haut, ce qui explique
qu'elle puisse différer de la ligne du tableau. Les échecs sont montrés séparément.

**La ligne « Coût de l'IA »** additionne tout ce que votre crédit IA a payé sur la période (les réponses des agents
IA, leurs essais, la mise en fiches de la connaissance, la transcription des vocaux, la traduction, et l'analyse des conversations en offre Business), détaillé sous le
total, plus une estimation du MBA, le répondeur de Meta, au prix public : sa facture chez Meta fait foi.

À droite, le **nuage « urgence et satisfaction »** place une conversation par point, la satisfaction en
abscisse et l'urgence en ordonnée : le coin qui alarme tombe en haut à gauche. Il se remplit au fil des
jours, puisque seules les conversations analysées depuis la mise en service de ces deux notes en portent.
Les analyses qui n'en ont pas sont comptées à part sous le graphe, elles ne valent pas zéro.

**Le Quantitatif** porte les volumes, les coûts et les funnels, sur une plage libre (7, 30 ou 90 jours, ou
des dates que vous choisissez). Vous y trouvez vos contacts (au choix **cumulés**, la courbe historique qui
ne baisse jamais, ou **actifs**, ce qu'il vous reste après vos suppressions), les messages envoyés et
échangés, le coût estimé par jour, filtrable par campagne ou par modèle, et les erreurs de Meta par code et
par modèle. Un tableau dit aussi **qui a écrit les messages de service** : l'IA, un scénario, ou une
personne de votre équipe, avec le détail de l'IA (votre agent, celui de Meta, un agent tiers).

La page **Quantitatif > Shopify** (si votre boutique est branchée) met en face ce que vos messages ont **coûté** et
ce qu'ils ont **ramené** : deux courbes cumulées sur la période, chacune sur son échelle, et le **ROI en
pourcentage**. Le coût ne compte que ce qui peut amener une vente (campagnes, relances de panier, scénarios, agent
IA, avec ses réponses, et agent de Meta), jamais les confirmations de commande. C'est le coût réel pour les messages
passés par la ligne de crédit, une estimation pour les autres, et l'écran le dit. Le ROI se calcule dans la devise
de votre boutique ; un coût dans une autre devise est montré à part. Le tableau « Par source » montre aussi les
campagnes qui n'ont rien vendu.

En bas de la même page, la carte **Joignabilité WhatsApp** dit combien de vos **commandes expédiées** ont reçu au
moins un WhatsApp **livré** (la confirmation ou l'avis d'expédition, reçu par le téléphone et pas seulement accepté
par Meta). Le taux se compte en commandes : une commande qui a reçu ses deux messages compte une fois. Les autres
commandes se rangent en cinq lignes : sans numéro, numéro invalide ou fixe, échec avec contact supprimé (le numéro
ne recevait pas WhatsApp), en attente d'accusé (un message parti, pas encore reçu), et pas de message livrable (aucun
message n'est parti, par exemple une automation éteinte ou un STOP, ou il a échoué). Sans commande expédiée sur la période, la carte ne donne pas de
pourcentage. Les commandes de test sont annoncées à part, hors du taux. La carte compte les commandes payées depuis
sa mise en service, le 23 novembre 2026.

La page **Quantitatif > Performance** mesure votre équipe sur les conversations qu'un robot lui a passées (un
scénario, un agent IA, l'agent de Meta, ou la réponse à une campagne qui arrive dans l'Inbox), et sur celles qu'un
client rouvre en réécrivant après « Traité » ou un archivage, tant que votre équipe les tient. Le chrono part quand
le client a écrit : un destinataire de campagne qui ne répond jamais ne compte pas, et celui qui répond deux jours
plus tard compte à partir de sa réponse. Le **temps de réponse** va jusqu'au premier message écrit dans l'Inbox par
un collaborateur, et le **temps de résolution** jusqu'au premier « Traité », archivage ou retour à un robot ; si
personne ne clique « Traité » et que la console rend la conversation au robot après le délai de reprise, la
résolution s'arrête à la dernière réponse de l'équipe. Vous y lisez la médiane et le 90e centile de chacun, la
courbe par jour et un tableau par collaborateur (la réponse à celui qui a répondu le premier, la résolution à celui
qui a clos, et toutes les demandes qu'il a closes, avec ou sans réponse). Les durées se comptent **en heures
d'ouverture** de votre espace, réglées dans Paramètres, et s'écrivent alors en heures, jamais en jours : une
demande arrivée vendredi soir et répondue lundi matin n'a pas attendu tout le week-end. Un chiffre qu'on ne connaît
pas encore s'écrit « non disponible », jamais zéro ; les demandes closes sans aucune réponse sont comptées à part ;
« encore ouvertes » compte toutes les demandes ouvertes en ce moment, quelle que soit la période choisie ; et la
mesure démarre à sa mise en service, que la page date.

Juste à côté, **Quantitatif > Team performance** regarde les mêmes demandes par **personne affectée** : combien de
conversations chacun reçoit, en combien de temps il y répond lui-même, en combien de temps il les clôt. La fiche « Suivre la
performance de mon équipe » explique chaque chiffre, et ce que l'écran ne compte pas.

Le **funnel par campagne** va de l'envoi à la réponse. Il ne suit pas le sélecteur de période, il porte
toujours sur la totalité de la campagne choisie. « Délivrés » et « lus » affichent un tiret quand Meta n'a
rendu aucun accusé, ce qui est le cas par construction d'une campagne qui envoie un scénario.

**L'Analyse des conversations** montre ce que vos conversations disent, classées par une IA : sentiment,
intention, action suggérée, taux de résolution, sujets fréquents. Seules les conversations où le client a écrit
y entrent : une campagne restée sans réponse n'est pas analysée. Quand il répond à un template reçu depuis
l'analyse précédente, l'IA en lit aussi le texte (templates envoyés depuis le 24 décembre 2026). Tout y est cliquable : un chiffre ouvre la
liste des conversations concernées, une ligne ouvre une fiche avec le résumé et un bouton vers l'Inbox, et
la liste s'exporte en CSV comme en PDF. L'écran annonce la durée pendant laquelle votre espace conserve ses
conversations : au-delà, une conversation n'est plus consultable, donc une liste plus courte que la période
demandée n'est pas une anomalie.

**Mes tableaux** sert à construire vos propres mesures sur un scénario, du Builder ou d'une automation Shopify
ou HubSpot : il s'affiche tel que vous l'avez
dessiné, et un clic sur un bloc de message choisit ce que vous voulez compter (envoyés, lus, chaque choix
cliqué, le clic sur un lien, « a répondu sans cliquer », « a répondu STOP », et « a envoyé un fichier » sur une
question qui attend un fichier). Un STOP se compte à part : il n'entre pas dans « a répondu sans cliquer ». Le tableau se nomme, s'enregistre et se rouvre,
rendu en histogramme. En offre Business, quatre tableaux se gardent à la fois : l'écran dit combien il en reste, ou
combien en supprimer pour en créer un autre. En Entreprise, leur nombre est sans limite.

Le bouton de lien d'un message rapide se mesure lui aussi, depuis le 15 décembre 2026 : « a cliqué sur le lien », sous
son libellé. Deux boutons n'ont pas cette mesure, parce que leur adresse part telle quelle : une adresse qui contient
une variable, et une page Calendly. Deux blocs qui mènent à la même page affichent le même total.

Deux derniers points qui évitent des surprises : la **période ne suit pas d'une page à l'autre**, chacune
repart de son défaut de trente jours ; et **un essai lancé par « Tester le scénario » compte comme une vraie
conversation**, dans les chiffres comme dans l'analyse. Seules les conversations de test d'avant le
3 octobre 2026 restent écartées.
