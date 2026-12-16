# Pilote portugais du Brésil de la vitrine (2026-12-16)

Décidé par Julien le 2026-12-16 (« Oui, lance-le »), après la recherche OpenSEO par pays : au Brésil, « api whatsapp »
9 900 recherches par mois, « api oficial whatsapp » 5 400, « chatbot whatsapp » 9 300, « gerador de link whatsapp »
33 100, « qr code whatsapp » 22 200, « evolution api » 22 200, « z-api » 14 800, « mcp server » 4 400, toutes à faible
difficulté. Aucune page portugaise jusque-là.

## Tâches

1. Rendre la vitrine trilingue : `pageAnglaise` généralisée en `pageTraduite` (une `Cible` par langue), le bloc
   hreflang commun (`blocHreflang`), `entete.ts` connaît `pt` (gabarits `entete.pt.html` et `pied.pt.html`, menu réduit
   aux pages du pilote, drapeau du Brésil sur les pages françaises et anglaises qui ont une jumelle portugaise), la
   bannière des cookies et le pays par défaut de l'outil de lien en portugais.
2. Dix pages traduites (`scripts/vitrine/portugais/`) : accueil, prix, développeurs, API, coexistence, chatbot, MCP
   WhatsApp, serveur MCP, lien et QR code. Faits adaptés au Brésil : le prix Meta d'une réponse (grille du 2026-10-01),
   le numéro fourni dit britannique. Prix en euros, ni support en portugais ni LGPD promis.
3. Le comparatif « Evolution API, Z-API ou API officielle » en français, généré en anglais et en portugais, chaque fait
   tiré des pages officielles (docs Evolution API, docs et page de prix Z-API, conditions de WhatsApp).
4. Mesure : un projet OpenSEO Brésil et son suivi de positions hebdomadaire. Point de décision mi-mars 2027.

## Interfaces

- `JUMELLES_PT` (`scripts/vitrine/jumelles-pt.ts`) : la liste des pages du pilote, lue par l'outil anglais (hreflang)
  et l'outil portugais.
- `npm run vitrine:portugais` réécrit les pages et dit ce qui reste de français.

## Tests

- `tests/vitrine-portugais.test.ts` : chaque page égale à sa génération, rien de français, aucune entrée morte,
  hreflang réciproques sur les trois langues, drapeaux, liens, console en anglais, bulle anglaise, menu et pied.
- Les tests qui supposaient deux langues (langues, en-tête, aide, boutique, tunnel, consentement) laissent le pilote
  à son test ou l'acceptent.
- Les pages anglaises sortent identiques, à part la ligne hreflang pt-BR et le drapeau : contrôlé par diff avant/après.

## Déploiement

Vitrine seule (Vercel au push). Aucune route d'API, aucune migration.

## Méthode de livraison

En direct, sans agent d'implémentation, avec une relecture indépendante en fin de lot : la production emprunte ces
pages, mais c'est du HTML statique réversible par un revert, les critères sont mécaniques (génération identique,
aucun français resté, pages anglaises inchangées), et le seul invariant invisible, la réciprocité des hreflang, est
tenu par un test. Les traductions ont été confiées à deux agents, vérifiées par script (clés à l'octet, balises,
longueurs, tirets) puis relues.

Essai réel qui clôt le pilote : Julien ouvre trois pages portugaises sur son téléphone et clique « Começar grátis »,
puis le test Claude Code en portugais avec une adresse neuve.
