# Un appel de webhook entrant compte comme un appel d'API

Décision de Julien du 2026-12-30. Un scénario branché sur un webhook entrant démarrait au plus 200 fois par heure, dans toutes les formules ;
au-delà, l'appel répondait « publié » et rien ne partait. Le plafond bridait une Entreprise et ne disait rien à personne, alors que chaque
formule vend déjà ses appels par heure (`Limites.appelsHeure`, `appelsJour`).

## Ce qui change

1. **Un appel de webhook prend un appel à l'espace** (`PlafondEspace.consommer`, famille `webhook`), sous les mêmes clés que l'API et le MCP :
   250 par heure et 5 000 par jour en Solo, 1 000 par heure en Pro, 3 000 en Business. Compté après le secret : une adresse qui a fuité sans
   son secret ne vide pas les appels du client.
2. **L'Entreprise n'a aucun plafond.** Ses webhooks ne prennent rien non plus à l'heure de l'API, que la configuration borne à 1 000.
3. **Au-delà, un vrai refus** : 429, `retry-after`, la formule qui en ouvre plus. L'outil du client le voit et peut réessayer.
4. **Le plafond de 200 ne vaut plus pour un webhook** (`plafondHoraireDe`). Il reste sur les autres déclencheurs, et il se dit désormais au
   journal des erreurs de la console, une ligne par heure.
5. Les e-mails de limite, `/ops` « Appels » et la ligne des outils suivent sans rien ajouter : mêmes clés. Leurs textes et la
   FAQ ne nomment pas les webhooks : un texte de limite ne dit que la formule qui en ouvre plus (tests existants, gardés). La référence
   de l'API et la fiche d'aide des webhooks le disent.

## Ce qui ne change pas

Les 120 appels par minute et par webhook, pour tous. La fenêtre par minute de l'API ne s'applique pas à un webhook : un CRM envoie par rafales,
et 60 par minute refuserait ce qui passe aujourd'hui. Le plafond de la plateforme non plus : ces appels n'y entraient pas.

## Tests

La famille `webhook` formule par formule (partage du compte avec l'API, Entreprise sans plafond ni prise sur l'API, minute ignorée, refus de
l'heure et du jour) ; la route (compté après le secret, rien d'écrit ni publié sur un refus) ; le moteur (webhook au-delà de 200, autre
déclencheur refusé et journalisé). Chaque garde vérifiée dans les deux sens.

## Méthode de livraison

Implémenteur seul, puis UNE relecture indépendante du diff : la production emprunte ce chemin (les envois d'un client passent par ses webhooks)
et le compteur porte des invariants invisibles (clés partagées, `null` qui ne veut pas dire la même chose pour l'heure et pour le jour).
Sans migration ; un retour arrière d'image suffit. Essai réel qui clôt le lot : un appel réel au webhook d'un espace d'essai, lu dans le
compteur par sonde.
