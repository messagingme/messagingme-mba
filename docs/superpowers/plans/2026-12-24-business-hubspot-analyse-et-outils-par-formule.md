# Le Business ouvre HubSpot et l'analyse ; les outils se comptent par formule

Demandes de Julien, 2026-12-24 : « Oui, les ouvrir » (la vitrine promet les deux au Business depuis le 2026-10-27), puis
« parler du nombre d'outils MCP/API disponibles par formule [...] et que ça pointe vers un tableau très clair ».
Spec : `docs/superpowers/specs/2026-10-27-offre-business-design.md`, lot 2.

## Ce que le lot fait

- `crm` se scinde : `hubspot` (Business et Entreprise), `crm` garde Salesforce, Dynamics et Batch (Entreprise).
- `analyse` se scinde : `analyse` calcule et montre l'analyse d'une conversation (Business et Entreprise), `analyse_avancee`
  s'en sert ailleurs (automations, ciblage, statistiques : Entreprise).
- Le Business paie chaque analyse sur son Crédit IA, au coût réel et au prix client. Sans crédit, la conversation est écartée
  et repart au message suivant. L'Entreprise ne change pas.
- Les cartes du tunnel disent le nombre d'outils MCP et de points d'API, avec ce que la formule ajoute ; y toucher ouvre un
  tableau par famille et par formule, aussi dans la doc publique (`/developers/mcp#par-formule`), où mènent les tarifs.

Hors du lot : « Mes tableaux » au Business et le plafond mensuel de l'analyse d'une Entreprise (`todo.md`).

## Méthode de livraison

En direct, puis UNE relecture indépendante du diff : la production emprunte ces chemins (débit, gardes d'offre), et le débit
porte un invariant (jamais rejoué). Aucun espace n'est en Business à ce jour : aucun crédit ne bouge au déploiement.

L'essai réel qui clôt le lot : passer la SANDBOX en Business, y relier HubSpot, écrire au numéro, laisser l'analyse tourner,
et voir l'analyse sur la fiche, sa ligne dans la carte des coûts et le solde descendre d'autant.

## Tests

- `tests/offres-fonctions.test.ts` : un Business passe HubSpot et reçoit 402 sur Salesforce et Batch.
- `tests/analysis-job.test.ts` : l'accès lu avant l'appel, le débit après l'enregistrement, l'Entreprise jamais débitée.
- `tests/integration/analysis.integration.test.ts` : le Business réclamé, écarté sans crédit.
- `tests/outils-par-formule.test.ts` : la table émise à jour, chaque nombre égal à ce que la grille ouvre.
- `web/lib/offre.test.ts` : une API d'avant la scission garde HubSpot à l'Entreprise.
- `web/e2e/choix-offre.spec.ts`, `integrations.spec.ts`, `hubspot-interrupteur.spec.ts`, `contact-bilan.spec.ts`.

## Déploiement

`migration=aucune`. Un seul push : la console neuve sait lire l'ancienne API (`apiSansHubspot`), puis l'API et les workers.
`LLM_MODEL` a un prix connu dans le conteneur et sur la machine, à vérifier avant : sinon le démarrage est refusé.
