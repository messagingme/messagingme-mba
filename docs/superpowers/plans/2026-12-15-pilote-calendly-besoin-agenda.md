# Plan : le besoin « agenda » propose la relance de qui n'a pas réservé (pilote Calendly du CSM, lot F)

## Ce qui change

La demande type du brief (« relancez ceux qui n'ont pas réservé 24 heures après le premier message ») n'était connue du
CSM que par la description de `create_automation` : son catalogue ne la proposait pas. Le besoin « agenda »
(`src/csm/besoins/agenda.ts`) la porte désormais au niveau Suivi, avec Calendly : une question de découverte (relancer,
et au bout de combien de temps), la phrase de la solution, la façon de la construire (délai compté depuis l'invitation
envoyée et fait confirmer, scénario de relance distinct qui commence par un modèle, ce que la relance ne voit pas), et
sa limite. La compétence `accompagner` du plugin se régénère (`npm run plugin:generer`), version 0.3.131 des deux
manifestes ; le CSM de la console lit le même catalogue.

## Méthode de livraison

En direct, car c'est un texte du catalogue, sans code, relu par Julien avant la publication. Les tests du catalogue et
du plugin le tiennent (outils servis, fiche existante, compétence égale à sa génération) ; l'essai réel ci-dessous clôt
le lot.

## Déploiement

L'API d'abord (le CSM de la console lit le catalogue), sans migration ; puis le plugin (`gh workflow run plugin.yml`).

## Essai réel qui clôt le lot

Julien écrit au CSM, sur la SANDBOX : « Je veux que les gens prennent rendez-vous. Rappelez-leur 24 heures avant.
Relancez ceux qui n'ont pas réservé 24 heures après le premier message. » Attendu : le niveau Suivi avec Calendly, la
relance comptée depuis l'invitation et ce point confirmé, une question à la fois.
