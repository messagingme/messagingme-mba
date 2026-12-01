# Pousser un segment de contacts en audience personnalisée Meta

**Le besoin, en une phrase** : qu'un client puisse dire « les gens qui m'ont parlé » (ou tout autre segment du
mini-CRM) et retrouver cette liste comme audience ciblable dans son compte publicitaire, sans export de fichier.

Ce que Meta ne sait pas faire seul : segmenter sur NOS données (tag, scénario fini, commande Shopify, inactivité).
L'audience native « a écrit à votre entreprise » est au mieux en retrait chez Meta, et ne porte aucun de ces critères.

## Ce qui est déjà en place (rien à écrire)

- La connexion publicitaire de l'espace et son jeton : `src/pubs/connexion.ts`, `avecConfiguration` donne le compte,
  la Page et le seul chemin vers le jeton.
- La lecture des audiences du compte chez Meta : `MetaPubsCreationClient.audiences` / `etatAudiences`.
- Le ciblage par segment en SQL : `buildContactWhere` (exporté par `src/crm/contact-store.pg.ts`) et les critères
  de `src/crm/segments.ts`.

## Mesuré avant d'écrire (2026-12-01, espace SANDBOX, notre compte publicitaire)

| Question | Réponse mesurée |
|---|---|
| Les Conditions audiences du portefeuille bloquent-elles la création ? | Non, `POST /act_.../customaudiences` rend 200 |
| Notre jeton écrit-il ? | Oui, création, remplissage et suppression (`success: true`) |
| Taille de paquet acceptée par `/users` ? | 1, 1 000, 5 000 et **20 000** passent, `num_received` exact, 0 invalide |
| Le compte rendu par Meta dit-il la correspondance ? | **Non** : 26 001 empreintes factices poussées, l'arête répond `approximate_count_lower_bound: 1000`, un plancher d'affichage. L'écran ne présentera jamais ce chiffre comme un taux de reconnaissance |

Reste non mesuré, et assumé : le droit d'écriture sur un compte publicitaire **partagé par un client** dépend du rôle
qu'il nous accorde, pas de notre jeton. Le code le traite comme un refus lisible, pas comme une panne.

## Méthode de livraison

**Implémenteur par lot, avec revue humaine du diff**, parce que ce chemin fait sortir des données personnelles de
clients vers Meta sous le jeton du client : un envoi ne se rappelle pas, et aucun test ne juge si on a poussé les
bonnes personnes. Les critères ne sont pas mécaniquement testables de bout en bout (il faut un œil sur « qui entre
dans la liste »), donc pas feature-loop.

L'**essai réel qui clôt la feature** : sur un vrai espace, créer une audience depuis un segment qui a de vrais
contacts, vérifier dans le Gestionnaire de publicités de Meta que l'audience apparaît, qu'elle est utilisable comme
ciblage, puis la cibler dans une vraie publicité en exclusion. Tant que ce geste n'a pas été fait, la feature est
verte, pas éprouvée.

## Lot 1, le socle serveur (ce plan)

1. **Migration 0332**, table `audiences_pub` : l'audience chez Meta, son segment, son curseur de poussée, ses
   comptes. `migration=avant`, parce que le code neuf l'écrit.
2. **`src/pubs/audience-liste.ts`** : les décisions pures. Normalisation du numéro puis empreinte SHA-256, découpage
   en paquets, schéma du job. Point de passage unique de l'empreinte : deux normalisations différentes font deux
   audiences qui ne correspondent à personne.
3. **`MetaPubsCreationClient`** : `creerAudienceListe` et `ajouterEmpreintes`, qui LISENT `num_received` et
   `num_invalid_entries` (un 200 ne dit pas que les lignes sont entrées).
4. **`src/pubs/audiences.pg.ts`** : le store, dont la lecture paginée des numéros d'un segment, construite sur
   `buildContactWhere`. Exclut les désabonnés (`opt_out_at`), les bloqués et les fiches sans numéro.
5. **File `audience-push`** : un job par paquet, qui avance le curseur et se réenfile tant qu'il reste des contacts.
6. **Routes** `POST /tenants/:tenantId/pubs/audiences` (sous le plafond coûteux) et `GET .../audiences/suivi`.

🔴 Décision : **qui a dit STOP ne part jamais dans une audience publicitaire.** Le refus vaut pour tous les canaux,
pas seulement pour nos envois. C'est un filtre SQL, pas une option d'écran.

## Lots suivants (hors de ce plan)

- **Lot 2, l'entretien** : un balayage pousse les nouveaux arrivants d'un segment déjà poussé. Une audience figée
  meurt ; c'est ce lot qui fait la différence avec un export de fichier.
- **Lot 3, l'écran** : le bouton dans le formulaire de publicité. 🔴 Poussé APRÈS le déploiement de l'API, sinon
  l'écran appelle une route que la production n'a pas.
