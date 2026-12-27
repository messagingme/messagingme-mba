# Plafonds d'appels de la Free et du Solo : par jour, et par heure

Décisions de Julien du 2026-12-27, après le relevé d'activité des espaces Free reliés :

- **Par jour** : 1 000 appels en Free, 5 000 en Solo. Pro, Business et Entreprise : pas de plafond par jour.
- **Par heure** : 100 appels en Free (500 avant), 250 en Solo (500 avant). Un espace créé depuis moins de 24 heures
  garde 500 par heure : mesuré sur sept jours, un espace neuf sur quatre dépassait 100 par heure pendant que son IA
  l'installait, parfois avant d'avoir relié son numéro. Le plafond du jour, lui, vaut dès la première minute.
- **Ce qui compte** : tous les appels, `/v1` et les appels d'outils de `/mcp` confondus, comme le plafond par minute
  et par heure. Les messages de protocole de `/mcp` restent comptés à part.
- **Qui** : tous les espaces, ceux d'avant compris.
- **Le préavis** : un e-mail aux espaces qui dépassent déjà le plafond, la veille de son application. Date
  d'application : le mardi 29 décembre 2026 à minuit, heure de Paris (Julien avait d'abord retenu trois jours, puis
  jugé le 31 trop tard).
- **Les rappels** : un e-mail à 80 % (une fois par mois) et un à 100 % (une fois par semaine au plus), chacun avec le
  lien de la page Offre.

Pourquoi un plafond par jour : relire une liste une fois par minute fait 1 440 appels par jour sans jamais toucher le
plafond horaire. C'est la seule limite que touche un espace qui intègre l'API, et aujourd'hui le Solo a les mêmes
plafonds d'appels que la Free.

## Méthode de livraison

**Implémenteur par lot, puis revue humaine du diff.** Le plafond se pose sur le chemin de chaque appel à l'API et au
MCP en production : une erreur y coupe les intégrations de tous les espaces, et un refus à tort ne se rattrape pas
(le bot d'un client s'est tu). Les critères sont testables, mais le code touché porte des invariants que le
compilateur ne voit pas (les fenêtres comptées dans une seule instruction, l'ordre des clés du compteur, le levier
d'urgence à 0). Une relecture indépendante en fin de lot.

**L'essai réel qui clôt le lot** : sur un espace Free de test, faire 1 000 appels, voir le 1 001e refusé avec la phrase
et le lien, recevoir l'e-mail de 100 % avec son bouton, puis voir le compteur repartir à minuit, heure de Paris. Après
la date d'application, relire en production que les espaces au-dessus du plafond ont bien été refusés et prévenus.

## Tâches

**Lot 1, serveur**

1. La grille : `Limites.appelsJour` (`base` 1 000, `solo` 5 000, les autres `null` = aucun plafond par jour), et
   `appelsHeure` à 100 en `base` et 250 en `solo`. Jusqu'à la date d'application, les deux gardent leurs 500 par
   heure (code de transition, à retirer ensuite). Les 24 premières heures d'un espace : 500 par heure.
2. Le plafond : une troisième fenêtre « jour » dans `PlafondEspace.consommer`, comptée dans la même instruction que la
   minute et l'heure. Jour civil de Paris, comme les quotas (`src/api/quotas.ts`). Elle ne s'applique qu'à partir de la
   date d'application, écrite une fois dans le code, et `API_PLAFOND_JOUR=0` l'éteint pour tous (levier d'urgence).
3. Le refus, du jour comme de l'heure : un 429 qui dit le plafond, l'heure de la remise à zéro, et la formule suivante avec son prix et
   l'adresse de la page Offre (`src/offres/refus.ts` sait déjà la nommer). `retry-after` vaut l'attente jusqu'à
   minuit. 🔴 Aucun texte du lot (refus, e-mails, annonce) n'indique comment rester sous le plafond sans payer
   (décision de Julien du 2026-12-27) : la seule sortie nommée est la formule payante.
4. Le MCP : au plafond du jour, un appel d'outil reçoit un résultat d'outil en erreur qui porte la même phrase, pour
   que l'assistant la redise à la personne. Un client qui ne doit pas recevoir d'offre (`sansVente`) reçoit la phrase
   sans la formule.
5. Les e-mails : cinq modèles au catalogue (l'annonce, 80 % et 100 % en Free, 80 % et 100 % en Solo), en français et
   en anglais, plus les sept traductions. Le balayage des limites lit le compte du jour. Occasions : le mois pour
   80 %, la semaine pour 100 %. Une alerte Telegram la première fois du jour où un espace bute.
6. Ce que l'espace voit : la vue de l'offre et `get_plan` disent le plafond du jour et ce qui en est consommé.
7. Le suivi dans `/ops` (demande de Julien) : les appels se comptent pour tous les espaces, plafonnés ou non, et se
   gardent (35 jours pour le jour, 8 pour l'heure). Une route `/ops/appels` rend par espace la moyenne par jour, le
   pic sur une heure, et les dépassements des sept derniers jours.
8. La documentation : `documentation.md` (les plafonds), `features.md` et la fiche d'aide de l'offre, la doc publique
   de l'API.

**Lot 2, console** (poussé après le déploiement de l'API) : un écran « Appels » dans `/ops`, lu sur `/ops/appels`, et la
page Offre, qui montre « appels par heure » et « appels par jour » sur les cartes Free et Solo, dans les neuf langues. C'est la page où mène le lien des e-mails : elle doit montrer la différence.
Montrée en capture à Julien avant d'être poussée.

**L'annonce** : un script ponctuel, non versionné, lancé dans l'image en service. À blanc d'abord (il liste les
espaces et le nombre de destinataires), puis l'envoi après l'accord de Julien sur le texte et sur la liste.

## Tests

- `tests/offres.test.ts` : la grille.
- `tests/plafond-espace-api.test.ts` : le 1 001e appel refusé ; un message de protocole ne consomme pas le jour ;
  `API_PLAFOND_JOUR=0` ouvre tout ; avant la date, rien n'est compté ni refusé ; un Pro n'a pas de fenêtre du jour ;
  la phrase porte l'adresse de l'offre ; le Solo n'est pas proposé quand il n'est pas en vente.
- Intégration (CI) : la fenêtre du jour sur un vrai Postgres, et sa remise à zéro à minuit de Paris.
- `tests/emails-produit-alertes.test.ts` : 80 % une fois par mois, 100 % une fois par semaine.
- Chaque test de non-régression vérifié dans les deux sens.
- Rayon de souffle : qui suppose deux fenêtres (l'écran des limites de `/ops`, les en-têtes `x-ratelimit-*`, les
  tests qui lisent la fenêtre annoncée), l'auto-attaque, le lint.

## Déploiement

- `migration=aucune`. L'API et les workers prennent la même image.
- L'ordre : déployer le lot 1 (plafond endormi jusqu'à sa date), envoyer l'annonce le jour même, relire
  en production le premier jour d'application. La console part après l'API.
- Retour arrière : `API_PLAFOND_JOUR=0` dans le conteneur et sur la machine des workers.

## Ce qui reste hors du lot

- Un réglage du plafond du jour par espace dans `/ops` (il demande une migration). En attendant, l'offre d'un espace
  se change dans `/ops`.
- La page des tarifs de la vitrine.
- Une ligne d'avertissement à 80 % dans les réponses des outils MCP.
