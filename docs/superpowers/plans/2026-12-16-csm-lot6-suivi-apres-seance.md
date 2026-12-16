# Plan : le suivi après séance (CSM virtuel, lot 6)

## Ce que le lot fait

À J+1 puis à J+7 de chaque mise en ligne faite par la page du oui (`mises_en_ligne` à l'état `faite`, depuis le CSM de la
console ou depuis Claude), un contrôle cherche des défauts sur ce qu'elle a mis en ligne. S'il en trouve, le CSM prépare
la correction sans le client et la dépose sur la page du oui ; un e-mail part à l'administrateur qui avait cliqué, avec
le défaut dit en clair et le lien. Rien ne part sans défaut.

Les sept décisions de Julien (15 et 16 décembre 2026, mémoire `csm-lot6-suivi`) : l'e-mail (catégorie `service`) ; la
correction prête sur la page du oui ; toutes les mises en ligne du oui ; payé comme la séance (enveloppe de l'espace, puis
crédit IA au prix client) ; rien sans défaut ; un scénario sans passage n'est pas un défaut ; le bouton de la correction
garde ses 24 heures (l'e-mail le dit, et au-delà le CSM de la console la reprépare).

## Les défauts, et ce qui n'en est pas un

Un défaut est un fait consigné depuis la mise en ligne sur un objet qu'elle a mis en ligne (`src/csm/suivi/controle.ts`) :
- un échec consigné du scénario (`workflow_advance_failures`), compté par texte et jugé contre les contacts à qui le
  scénario a envoyé au moins un message (`workflow_node_events`) : un bloc qui échoue à chaque passage pèse la moitié,
  quel que soit le nombre de messages du scénario ;
- un modèle refusé, en pause ou désactivé, vu par les envois qu'il fait échouer (`non envoyable chez Meta (statut …)`,
  codes 132xxx) : la v1 ne relit pas le statut chez Meta ;
- un appel d'un bloc « Appel API » du scénario PUBLIÉ en erreur ou sans réponse (`agent_tool_calls`, source `scenario`,
  par le libellé de la requête), jugé contre les réussites du même appel ;
- un échec d'une campagne, à l'envoi ou à la livraison (`campaign_recipients`), par code ;
- un outil de l'agent du répondeur en erreur ou sans réponse (`agent_tool_calls` de ses sessions) ;
- une relance Calendly suspendue ou abandonnée pour une cause que le client corrige (jeton refusé, abonnement inactif,
  aucun compte), jugée contre les relances parties.

**La règle unique** (`estUnDefaut`) : un groupe d'échecs est un défaut quand il revient (au moins 2) et pèse au moins un
dixième de ce qui a été tenté. Un échec seul n'en est jamais un, même sans réussite à côté (un scénario peu fréquenté le
jour d'une panne). La correction coûte une séance au client.

N'en sont pas, listes fermées et chacune avec sa raison, tenues par un test : un réglage de l'espace ou de son offre (ligne
de crédit, budget, place, budget d'une campagne, numéro délié ou suspendu, limite d'offre, espace sans numéro, reconnus à
leur texte importé de la source), le texte commun du bloc « Envoyer au MBA » (un STOP s'y mêle à un refus de Meta), nos
pannes passagères et celles de Meta, les codes de Meta de la vie normale d'un envoi ou du compte (131026, 131049, 131050,
130429, 131016, 131056, 131000, 131042, 131031, 130497, 131048), un appel resté en `refuse` (le journal l'écrit à
l'ouverture ; les gardes de l'agent refusent à dessein), une relance `non_partie` (le filtrage normal du lanceur) ou
suspendue pour une cause passagère, un scénario sans passage. Le STOP et l'accord marketing absent ne sont jamais
consignés comme échecs ailleurs. Aucune donnée de contact dans un défaut : ni numéro, ni adresse
(`sansDonneeDeContact`), ni le texte de réponse d'un tiers.

Un contrôle qui échoue s'écrit `non_controle`, terminal : une mise en ligne qui ferait échouer chaque passe n'alerte
qu'une fois, et ne bloque pas les autres.

**Limites de la v1**, écrites pour ne pas les promettre : l'échec de livraison asynchrone d'un message de scénario (le
webhook de statut) n'est rattaché à aucun scénario ; les blocs e-mail et Google Sheets ne sont pas lus ; le départ refusé
d'une automation ordinaire n'est écrit qu'au journal du conteneur (seule la relance Calendly a le sien) ; les gestes
`publication_mba`, `publication_formulaire`, `configuration_webhook` et `configuration_connecteur` n'ont pas d'objet
suivi ; une requête partagée par deux scénarios compte pour les deux.

**Ce que la 6.2 et la 6.3 devront tenir** : la 6.2 ne prend que les constats écrits depuis son propre déploiement ; une
correction est elle-même une mise en ligne, suivie à son tour, donc aucune correction automatique d'une correction ; deux
mises en ligne sur le même objet donnent deux constats pour un défaut : une correction par objet ; le J+7 d'une mise en
ligne corrigée entre-temps ne se corrige pas une seconde fois. La 6.3 n'écrit que pour un constat récent et ne redit pas
deux fois le même défaut.

## Les livraisons

1. **Le contrôle (6.1), dans le worker, sans IA.** Une table `csm_suivis` (migration 0359, `migration=avant` : rien ne la
   lit avant le code) : une ligne par mise en ligne et par jalon (`j1`, `j7`), réclamée par l'insertion (clé unique), avec
   les défauts trouvés (sans nom ni numéro de contact) et son état. Une minuterie du worker la remplit ; la décision est
   une fonction pure (IO injectée). Rien n'est envoyé ni proposé.
2. **La correction (6.2), dans l'API, avec le CSM.** Pour un suivi qui a des défauts : une séance de suivi, distincte de
   la conversation de l'administrateur (l'index unique des séances ouvertes ne bouge pas, l'ancien code doit survivre),
   au nom de l'administrateur qui avait cliqué ; le défaut lui est donné en message, puis des pas jusqu'à une proposition
   sur la page du oui, sous les bornes de la séance (pas, budget, durée). Un refus de budget, ou un accord que seul
   l'administrateur peut donner, laisse le suivi sans correction, avec sa cause.
3. **L'e-mail (6.3).** Un e-mail produit `service`, français et anglais, à l'administrateur qui avait cliqué : l'objet, le
   défaut en clair, le lien de la page du oui et sa validité de 24 heures, ou, sans correction, ce qu'il reste à faire
   dans la console. Une occasion par mise en ligne et par jalon.

## L'ordre, décidé par Julien le 2026-12-16

La 6.1 est en production (run 49766592493). La 6.2 et la 6.3 attendent le lot 1 du chantier « parité des deux CSM »
(`docs/superpowers/specs/2026-12-16-parite-des-deux-csm-design.md`), qui refond le moteur du CSM de la console que la séance
de suivi réutilise. Sa spec garde, § Coordination, ce dont la 6.2 dépend : les contrats de `unPas`, `ecrireMessage` et
`SeanceCsmStore`, l'état `a_accorder` du fil, et `propose_go_live` dans le socle (« jamais une écriture sans son écran » ne
vaut que pour une séance où une personne regarde la console). En attendant, la 6.1 écrit ses constats sans rien envoyer.

## Méthode de livraison

En direct, puis une relecture indépendante du diff de chaque livraison, car le lot emprunte des chemins de production
(un e-mail au client, une dépense de crédit, une proposition préparée seule) et porte des invariants invisibles (une
seule correction payée par jalon, l'index unique des séances ouvertes, la liste fermée de ce qui n'est pas un défaut).
Les critères se testent (décisions pures, banc PGlite pour la table et ses requêtes, mutations) ; l'essai réel clôt le
lot.

## Tests

- La décision du contrôle : chaque source de défaut, chaque échec qui n'en est pas un, la date de la mise en ligne
  respectée, l'isolation par espace, rien deux fois pour un même jalon.
- La table et ses requêtes : les jalons dus (fenêtre de rattrapage, état, constat déjà écrit), la réclamation unique dans
  son espace, chaque lecture bornée à sa période, à son objet et à son espace, l'effacement avec la mise en ligne (banc
  PGlite, toutes les migrations). Aucune donnée de contact en table : la purge RGPD n'a rien à y prendre.
- La correction : la séance de suivi ne touche pas la conversation ouverte, le budget et l'accord manquants laissent une
  cause, une seule correction par suivi.
- L'e-mail : les deux langues, ses variables, aucune donnée de contact, l'occasion unique.
- Chaque garde vue rouge sans elle.

## Déploiement

6.1 : la migration et son code poussés ensemble, déployés d'un seul lancement `migration=avant`. La minuterie n'est ni un
chemin chaud ni la purge : un pair qui déploierait la tête avec `migration=aucune` entre les deux ne ferait qu'échouer la
passe (alerte du worker), sans effet pour un client. La minuterie déclarée dans `TACHES_PAR_ROLE`. 6.2 et 6.3 ensuite,
sans migration si la séance de suivi tient dans les tables existantes.

## Essai réel qui clôt le lot

La 6.1 seule : le lendemain de son déploiement, une sonde en lecture seule relit les constats écrits en production
(combien, lesquels à corriger, leurs défauts) ; aucun faux défaut sur les mises en ligne réelles, sinon la règle se
resserre avant la 6.2.

Le lot :

Sur la SANDBOX : une mise en ligne d'un scénario dont l'appel de connecteur échoue (une adresse qui rend une erreur),
quelques passages réels depuis le +33633921577. Le lendemain, l'e-mail arrive à Julien avec le défaut en clair et le lien
de la correction ; il clique dans les 24 heures, et le passage suivant réussit. Remettre : le scénario d'essai dépublié.
