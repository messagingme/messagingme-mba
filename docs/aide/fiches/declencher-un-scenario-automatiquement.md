---
ecran: automations
source_section: Automation (menu « Scénario » > Automation > Autres) | Rappels avant ou après une date (menu « Scénario » > Automation > Autres) | Automatisations (menu « Scénario », ex-« Flow ») | Calendly : relancer les invités qui n'ont pas réservé (pilote Calendly du CSM)
source_empreinte: d95e51 | 19c9db | 814037 | 52f764
---
# Lancer un scénario tout seul, sans campagne

Une automation relie un **événement** à un **scénario** : quand l'événement se produit, le scénario part,
pour la personne concernée, sans que vous ayez rien à lancer.

L'écran Scénario > Automation > Autres liste ce que vous avez monté : le nom que vous lui avez donné, le déclencheur
écrit en clair, le scénario visé, et si c'est allumé ou non.

**Les déclencheurs que vous pouvez choisir :**

- **Le client envoie un mot-clé** : vous listez des mots séparés par des virgules, et vous choisissez si le
  message doit contenir le mot ou lui être exactement égal. La casse et les accents sont ignorés.
- **Un nouveau contact écrit pour la première fois** : rien à régler.
- **Un tag est posé sur un contact** : vous saisissez le tag qui déclenche.
- **Une conversation vient d'être analysée** : vous filtrez par ressenti du client, et vous pouvez n'agir
  que sur les demandes restées sans solution. Vous pouvez ajouter d'autres filtres sur l'analyse, les mêmes
  que dans la liste des contacts : intention, urgence ou satisfaction au-dessus ou en dessous d'une note,
  action suggérée, demande résolue ou non.
- **La dernière analyse d'un contact change** : vous choisissez un champ et ce qu'il doit devenir, par exemple
  « le sentiment devient négatif » ou « l'urgence passe à 7 ou plus ». Le scénario part quand une analyse fait
  passer le contact dans ce cas, pas quand il y était déjà. La première analyse d'un contact compte.
- **Un deal HubSpot atteint une étape** : ce déclencheur a quitté les Autres. Il se règle dans Scénario > Automation >
  HubSpot, avec les rendez-vous et les scénarios lancés par un workflow (voir « Intégrer WhatsApp à HubSpot »).
- **Un délai avant ou après une date enregistrée** : de quoi faire un rappel. Vous dites combien de temps
  (en minutes, en heures ou en jours), de quel côté de la date, et sur quel champ. Il vous faut pour cela un
  champ « date et heure » dans votre espace ; sinon l'écran vous le dit et vous propose d'en créer un.
- **Le contact arrive d'une publicité WhatsApp** : l'identifiant de la publicité est facultatif. Laissé vide,
  le scénario part pour toute personne arrivant par une publicité, **sauf celles que vous pilotez depuis
  l'écran Publicités** : ces campagnes-là disent elles-mêmes qui répond à leurs prospects.
- **Un agent IA déclenche une action** : vous choisissez l'action, parmi celles de vos agents IA (onglet Outils de
  l'agent, « Déclencher une action »). Ce déclencheur n'apparaît que si un agent porte une action. Le scénario part
  pendant que l'agent parle au client : faites-le d'actions (poser un tag, prévenir l'équipe par e-mail), car un
  scénario qui écrit au client est refusé, ou interrompt l'agent.
- **Le risque de désengagement d'un contact devient élevé** : rien à régler. Le calcul de nuit fait passer un
  contact en risque élevé, et le scénario part pour lui, une seule fois : un contact qui reste en risque élevé
  ne relance rien la nuit suivante, et un même contact ne relance pas le scénario avant 30 jours, même s'il
  ressort puis repasse en risque élevé.
- **Pas de rendez-vous Calendly après une invitation** : la relance de ceux qui n'ont pas réservé, offerte dès qu'un
  compte Calendly est branché. Vous choisissez le scénario qui envoie l'invitation, son bloc qui porte le bouton
  Calendly (un modèle ou un message rapide), le délai, de 5 minutes à 30 jours, puis le scénario de relance, qui doit
  être un autre que celui de l'invitation. Sur une relance allumée, changer le délai ou le bloc déplace l'échéance des
  invitations en attente : l'écran dit ce qu'elles deviennent. Juste avant chaque relance, Messaging Me
  relit l'agenda chez Calendly : si son état n'est pas sûr (un compte débranché, des réservations encore en route),
  la relance attend, et repart dès qu'il l'est. Un contact qui a réservé depuis l'invitation, qui a un rendez-vous à
  venir, qui a répondu STOP ou qui est bloqué n'est pas relancé, et une automation ne relance un contact qu'une fois
  tant qu'il n'a pas réservé. Seules comptent les réservations faites par un bouton de Messaging Me. Le scénario qui
  envoie l'invitation ne se supprime pas tant qu'une relance le vise : la suppression est refusée, et nomme la relance.
  Ce que les relances ont décidé (relancées, écartées et pourquoi, suspendues et leur cause) se lit sur la carte Calendly,
  dans Tools > Intégrations.

Pour chaque automation, vous réglez aussi le délai avant de relancer le scénario pour un même contact : le
délai par défaut (une heure, sept jours pour « la dernière analyse change », trente jours pour « le risque
devient élevé »), ou une heure, six heures, un jour, trois jours, sept jours.

**La case « J'atteste avoir l'accord marketing des contacts que cette automation touche »** est décochée par
défaut. Cochez-la seulement si vous avez bien l'accord de ces personnes pour recevoir vos messages marketing :
chaque contact qui déclenche l'automation est alors enregistré comme ayant donné son accord, avec l'automation
pour origine. Messaging Me garde qui l'a cochée et quand, et vous le rappelle sous la case quand vous rouvrez
l'automation ; la décocher retire l'attestation. Un contact qui a répondu STOP reste désabonné, case cochée ou non.

Sans cet accord, un modèle **Marketing** du scénario ne part pas : comme une campagne, une automation ne l'envoie
qu'aux contacts qui ont donné leur accord, et pour les autres le scénario s'arrête là, sans passer la conversation à
votre équipe. Un modèle **Service** part toujours. L'accord est relu au moment d'envoyer, même après une attente.

Trois de ces déclencheurs demandent une précision, parce qu'ils surprennent :

**Sur le délai autour d'une date**, une échéance déjà passée n'envoie rien. Un rappel qui part en retard dit
quelque chose de faux au client. Si la date change sur la fiche, le rappel repart sur la nouvelle. Et cela
vaut aussi pour « après » : allumer l'automation ne rattrape pas les dates déjà dépassées, sinon tous vos
contacts concernés partiraient d'un coup. Si vous changez le délai, le côté ou le champ d'un rappel, les contacts déjà
prévenus pour leur date le sont de nouveau, à la nouvelle heure ; sur un rappel allumé, l'écran vous le rappelle avant
d'enregistrer. Tant que le réglage ne change pas, personne n'est prévenu deux fois pour la même date.

**Sur l'arrivée par une publicité**, le contact vient de vous écrire : la fenêtre de vingt-quatre heures est
donc ouverte, et ce scénario peut commencer par un message rapide, sans modèle à faire approuver. C'est le
seul déclencheur qui vous laisse ouvrir librement.

Il y a une seconde chose à savoir, et elle compte si vous créez vos publicités ici. **Une publicité pilotée
depuis l'écran Publicités choisit elle-même qui répond à ses prospects** : le scénario que vous lui avez
désigné, ou le répondeur automatique. Pour ces prospects-là, aucune autre automation ne part, ni « toute personne
arrivant par une publicité », ni « un nouveau contact écrit pour la première fois ». C'est ce qui garantit
qu'un clic que vous avez payé reçoit la réponse que vous aviez prévue, et une seule. Les publicités que vous
continuez de gérer dans le Gestionnaire de Meta, elles, ne changent pas : leurs prospects passent par les
automations de cet écran, comme avant.

**Sur le risque élevé**, le scénario part vers des contacts qui ne vous ont pas écrit : il doit commencer
par un envoi de modèle. Il ne part jamais la nuit : le calcul se fait vers 3 heures, et le scénario attend
l'ouverture de votre espace (vos heures d'ouverture dans Paramètres, du lundi au vendredi de 9 heures à
18 heures tant que vous n'avez rien réglé). Comme le calcul porte sur toute votre base, il est plafonné à
200 contacts par jour ; au-delà, le niveau est bien noté sur leur fiche, mais le scénario ne part pas pour
eux. Un contact désabonné ou bloqué ne déclenche jamais rien.

**Sur « la dernière analyse change »**, un changement manqué ne se rattrape pas. Si le scénario ne part pas
à ce moment-là (un membre de l'équipe ou l'agent de Meta tient la conversation, ou le délai de relance court
encore), il ne repartira qu'au prochain vrai changement. Le client n'écrivant plus quand l'analyse tourne,
le scénario doit commencer par un envoi de modèle.

**Un avertissement en jaune sous une automation** dit que son scénario enverrait un message libre (message rapide,
question, formulaire, agent IA) avant toute réponse du client : un déclencheur qui ne naît pas d'un message (une date,
une étiquette, un webhook) lance le scénario conversation close, et WhatsApp le refuserait. L'enregistrement passe
quand même ; faites commencer le scénario par un modèle, ou choisissez un autre bloc de départ.

**Une automation neuve est toujours créée éteinte.** Vous la relisez, puis vous l'allumez d'un clic sur son
badge. Pour la changer, cliquez sur « Modifier » sur sa ligne : le formulaire se rouvre tel que vous l'avez
rempli. Elle garde son état : si elle est allumée, vos changements s'appliquent dès l'enregistrement.

Attention à un point qui surprend : un tag posé en masse sur une sélection de contacts **ne déclenche rien**.
Seul un tag posé sur une fiche, une par une, lance l'automation. Sans cette limite, cocher cinq mille
contacts enverrait cinq mille messages d'un coup. Pour toucher une liste entière, c'est une campagne.
