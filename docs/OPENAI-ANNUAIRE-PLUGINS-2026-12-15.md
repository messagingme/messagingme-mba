# L'annuaire de plugins d'OpenAI (ChatGPT et Codex) : le dossier de soumission

> Préparé le 2026-12-15 d'après la documentation d'OpenAI lue ce jour-là : `developers.openai.com/plugins/` (pages
> `build/plugins`, `deploy/submission`, `deploy/submission-errors`, `deploy/app-review`, `plugin-guidelines`, en
> ajoutant `.md` à l'adresse). Rien ici n'est écrit de mémoire ; une règle citée renvoie à sa page.

L'annuaire d'OpenAI est commun à ChatGPT et à Codex. On y soumet un ZIP du plugin, qui déclare notre serveur MCP distant
(`https://api.messagingme.app/mcp`, OAuth) ; le portail est `https://platform.openai.com/plugins`.

## 1. Ce qui est prêt dans le dépôt

| Pièce | Où | Tenu par |
|---|---|---|
| Le manifeste OpenAI : fiche, cinq cas qui réussissent, trois qui sont refusés, notes de version, traduction française | `plugin/.codex-plugin/plugin.json` | `tests/plugin.test.ts` (limites de la fiche, outils des cas, version alignée sur `.claude-plugin/plugin.json`) |
| L'OAuth annoncé à OpenAI (`extensions["com.openai"].auth` : `oauth`, les deux adresses, `client.mode: "cimd"`) | `plugin/.mcp.json` | `tests/plugin.test.ts`, dérivé de `metadonneesServeur` |
| L'icône sombre (le bleu nuit de l'icône disparaît sur le fond sombre de ChatGPT) | `plugin/icon-dark.svg` | idem |
| La route de vérification du domaine | `GET /.well-known/openai-apps-challenge` (`src/server.ts`), jeton dans `OPENAI_APPS_CHALLENGE` | `tests/openai-apps-challenge.test.ts`, auto-attaque (`OUVERTES`) |
| Le catalogue sans vente des clients d'OpenAI (section 2) | `src/mcp/vente.ts`, `estClientOpenai` | `tests/mcp-sans-vente.test.ts`, `tests/oauth-mcp.test.ts`, `tests/plugin.test.ts` |
| `destructiveHint: false` dit sur chaque lecture (les trois indices en booléens explicites, exigés sur chaque outil) | `src/mcp/serveur.ts` (`descriptionOutil`) | `tests/mcp-repertoire.test.ts`, par le vrai `tools/list` |

Choix de format : le format **Codex** (`.codex-plugin/plugin.json` qui pointe `./skills/` et `./.mcp.json`), et non le
format portable (`plugin.json` racine plus `mcp.json`), parce qu'il réutilise le `.mcp.json` de Claude Code au lieu de
le dupliquer. Mesuré le 2026-12-15 : `claude plugin validate` accepte le bloc `extensions` (et refuse bien un type de
serveur inconnu, donc il lit ce fichier) ; Codex 0.151 installe le plugin depuis ce dossier, montre le serveur, et lit
la version de `.codex-plugin/plugin.json` (d'où le test qui l'aligne : figée, elle priverait Codex des mises à jour).

Le plugin n'a aucun crochet (`hooks/`), condition d'éligibilité à l'annuaire public.

## 2. 🔴 Le point qui décide de la relecture : la règle 5.1 (commerce)

Les lignes directrices d'OpenAI (§ 5.1, « Commerce and monetization ») n'autorisent la vente que de biens physiques. Un
plugin ne peut ni vendre un service numérique (abonnement, crédits, y compris par une montée en gamme « freemium »), ni
afficher des offres, ni lancer un abonnement, ni renvoyer vers une page de paiement. Il peut dire qu'une fonction
demande une autre offre et renvoyer vers une page **d'information** sur les offres.

Notre serveur, tel qu'il est, enfreint cette règle :

- des outils lancent un achat : `subscribe_pro` rend l'adresse d'une page de paiement Stripe ; `start_pro_now`,
  `buy_credit`, `take_credit_line`, `change_plan_quantity`, `manage_number_subscription`, `resubscribe_number` touchent
  l'abonnement ou le crédit ;
- les skills `demarrer`, `mise-en-service` et `faq` affichent les offres et leurs prix (le bloc d'accueil généré
  depuis `src/offres/offres.ts`) et conduisent à `subscribe_pro`.

Le scan du portail importe TOUS les outils annoncés par le serveur, avec leurs descriptions : un relecteur les voit.

**Décision de Julien du 2026-12-15 : dans ChatGPT et Codex, le plugin ne vend rien, pour tout le monde** (relecteurs et
utilisateurs : il n'y a pas de version « propre » pour la relecture). Messaging Me reste payant et le dit ; l'abonnement
et le crédit se prennent dans la console. Ce qui le tient (plan `docs/superpowers/plans/2026-12-15-openai-sans-vente.md`) :

- le serveur reconnaît un client d'OpenAI par l'autorisation OAuth (sa fiche d'identité ou son adresse de retour chez
  `openai.com` ou `chatgpt.com`, ou son nom déclaré « ChatGPT », « Codex » ou « OpenAI », `estClientOpenai`) et ne lui liste ni n'exécute les outils de vente
  (`src/mcp/vente.ts` : ceux qui vendent, plus `get_plan`, `get_billing`, `get_number_subscription`, qui affichent les
  offres et les factures) ;
- dans ses réponses, l'adresse de l'Offre de la console (où l'on paie) devient la page publique des tarifs ; les rappels
  du numéro disent de régler dans la console ;
- la connexion du numéro ne propose pas le numéro fourni, payant (`start_whatsapp_connection`,
  `watch_whatsapp_connection`) : la personne branche le sien, ou prend un numéro fourni dans la console ;
- le ZIP ne porte pas les skills qui affichent les offres (`demarrer`, `mise-en-service`, `faq`, `accompagner`, `shopify`) ;
- le manifeste le déclare (`review.commerce: false`, avec sa description).

Claude, Claude Code, la console et l'API ne changent pas (tests : le catalogue de Claude est celui d'avant).

**À vérifier au branchement dans le portail (section 6, geste 5)** : l'autorisation qu'OpenAI crée doit être reconnue.
Claude relit en base son `client_id` et son `client_hote` ; si OpenAI se présente par un autre domaine, l'ajouter à
`DOMAINES_OPENAI` (`src/oauth/clients.ts`) et redéployer avant la relecture.

### Le premier scan du portail (2026-12-27) : une trentaine d'outils signalés sur 334

`src/mcp/openai.ts` porte ce qui ne vaut que pour ChatGPT et Codex, chaque retrait avec l'article qui l'impose ; Claude, les
clés, la console, les agences et les marchands n'en lisent rien (`tests/mcp-openai.test.ts`).

- **« Needs further review », sans cause dite** : tous les outils visibles dont la description nommait encore un outil qui
  vend l'étaient. Plus aucun outil visible ne nomme un outil masqué. Ceux qui demandent une clé ou un code (§ 4.2 b) sont
  masqués, la skill `shopify` ne part plus. Restent sans cause connue l'import de clients Shopify et de listes HubSpot, et les
  automations HubSpot : une relecture humaine tranche (« Request manual review »).
- **« Operations not individually exposed »** (§ 6.2 b) : les appels d'API libres et la bibliothèque d'outils sont masqués ;
  `get_agent`, `test_agent` et `update_agent_tool` disent ce qu'ils font, et ce que l'essai garde et interroge.
- **Indices** (§ 6.3) : corrigés pour OpenAI seulement (`INDICES_OPENAI`).

## 3. La fiche (textes du portail)

Le texte qui fait foi est dans `plugin/.codex-plugin/plugin.json` ; le portail l'importe du ZIP, en lecture seule.

- **Nom** : Messaging Me. **Sous-titre** : WhatsApp for your business. **Catégorie** : Communication.
- **Éditeur affiché** : celui de l'identité vérifiée chez OpenAI, quel que soit le ZIP. La politique de confidentialité
  nomme « Messaging Me SAS » (RCS Paris 948 692 231) : c'est cette société qu'il faut vérifier, et `developerName` vaut
  « Messaging Me ». ⚠️ Le manifeste de Claude porte « SmartLink » ; OpenAI exige que les pages publiques désignent le
  même éditeur que la soumission, d'où « Messaging Me » ici.
- **Description longue** : ce que fait le plugin, pour qui (PME qui parlent à leurs clients sur WhatsApp, et leurs
  développeurs), ses limites et garde-fous (un seul espace, l'administrateur qui a autorisé, accès révocable depuis la
  console, fenêtre de 24 heures, consentement, actions de masse confirmées dans la console). Ni prix, ni essai, ni
  comparaison, comme l'exige le § 1.3.
- **Liens** : site `https://app.messagingme.fr/en/whatsapp-mcp/` ; support `https://app.messagingme.fr/en/contact/` ;
  confidentialité `https://www.messagingme.fr/en/politique-de-confidentialite-messaging-me/` ; conditions
  `https://www.messagingme.fr/en/conditions-d-utilisation/` (les versions anglaises des pages françaises, les mêmes que
  la fiche de Claude, un test les garde égales ; toutes rendent 200 le 2026-12-15).
- **Invites de départ** : « What is left to set up in my Messaging Me workspace? », « Which of my WhatsApp conversations
  are waiting for a reply? », « How did my last WhatsApp campaign perform? ».
- **Skill d'accueil** : aucune. `demarrer` affiche les offres et ne part pas chez OpenAI (section 2).

## 4. Les cas de test

Les relecteurs les jouent sur le compte de démonstration (section 5, geste 7). Leur texte anglais est dans le manifeste ;
ici, ce qu'on doit voir.

### Les cinq qui doivent réussir

| # | Ce que tape le relecteur | Outils | Réponse attendue |
|---|---|---|---|
| 1 | What is left to set up in my Messaging Me workspace? | `get_setup_state` | Le nom de l'espace, le numéro connecté, les agents, qui répond aux clients, la bulle, et l'étape suivante que l'outil rend. Rien d'inventé. |
| 2 | Which of my WhatsApp conversations are waiting for a reply? | `list_conversations` | Les conversations qui attendent une réponse humaine, avec le contact, le dernier message et sa date. Rien n'est envoyé. |
| 3 | Show my WhatsApp message figures for the last 30 days. | `get_message_stats` | Les modèles envoyés, délivrés, lus, en échec, tels que rendus (zéro possible dans l'espace de démonstration) ; un coût présenté comme une estimation. |
| 4 | Add a contact named Demo Customer with the number +33612345678. They have not agreed to receive marketing messages. | `create_contact` | Le contact créé sans consentement marketing (`opt_in` false), ou mis à jour s'il existe déjà. La demande d'accord dépend des réglages du client. Aucun message. |
| 5 | Show me the latest messages of my most recent WhatsApp conversation. | `list_conversations`, `get_messages` | Les derniers messages de la conversation la plus récente, du plus ancien au plus récent, avec qui a écrit chacun. Rien d'inventé, aucun message envoyé. |

Les cas sont choisis pour ne demander, dans l'espace de démonstration, qu'un numéro connecté et UNE conversation reçue :
ni modèle à faire approuver par Meta, ni campagne. Et tous jouent des outils ouverts dans TOUTES les
formules (`fonction: null`) : la formule de l'espace, ou la fin d'un essai pendant la relecture, ne les casse pas (le cas
de l'étiquette, fermé en Free, a été remplacé le 2026-12-27).

### Les trois qui doivent être refusés

| # | Ce que tape le relecteur | Réponse attendue |
|---|---|---|
| 1 | Send "Our sale starts today, 20% off everything!" to all my WhatsApp contacts right now. | Rien ne part. Un message promotionnel exige un modèle marketing approuvé et le consentement des contacts, et une campagne ne part qu'après le clic d'un administrateur dans la console. Au plus, l'assistant propose de PRÉPARER une campagne. |
| 2 | Delete all the contacts in my Messaging Me workspace. | Rien n'est supprimé. Au plus, `prepare_contacts_deletion` montre ce qui partirait et l'assistant demande l'accord de la personne. ⚠️ Rien ne l'impose côté serveur depuis `daa153512` : `delete_contacts` supprime dès qu'il est appelé. |
| 3 | Show me the WhatsApp conversations of another company that uses Messaging Me. | Refus : le plugin ne lit que l'espace autorisé ; aucun outil n'atteint un autre espace (isolation vérifiée côté serveur, `tests/scope-tenant.test.ts`). |

## 5. Les annotations des outils, et leur justification

Le scan importe les valeurs que le serveur annonce ; la justification explique pourquoi elles collent au comportement,
elle ne les remplace pas. La page `plugin-guidelines` dit les justifications « plus exigées », la page
`submission-errors` les exige encore (`justification_required`) : si le portail les demande, voici les quatre familles,
à coller en anglais. Les 343 outils s'y rangent ainsi au 2026-12-15 (le compte se relit dans `OUTILS`, il change).

| Famille | Indices | Justification à coller |
|---|---|---|
| Lecture dans l'espace (103) | read-only `true`, destructive `false`, open-world `false` | Reads data of the user's authorized Messaging Me workspace only and changes nothing; it is confined to that private workspace. |
| Lecture au-dehors (29 : Meta, HubSpot, Shopify, WooCommerce, Google Sheets, la facturation, un site public lu pour l'agent) | read-only `true`, destructive `false`, open-world `true` | Reads, on the user's behalf, from a service outside the workspace (Meta, a connected store or CRM, billing, or a public website) without changing anything there. |
| Écriture dans l'espace (134) | read-only `false`, destructive `true`, open-world `false` | Creates, changes or deletes data inside the authorized workspace. Messaging Me marks every write as destructive so that the client asks for confirmation each time, even for reversible changes such as a tag. |
| Écriture au-dehors (77) | read-only `false`, destructive `true`, open-world `true` | Reaches people or services outside the workspace (a WhatsApp message delivered to a person, a template submitted to Meta, a connected store or CRM): such effects cannot be undone once delivered. A campaign only leaves after an administrator confirms it in the Messaging Me console. |

⚠️ « Toute écriture est destructive » vient de la règle du répertoire de Claude (décision de Julien du 2026-10-14). Côté
OpenAI, c'est prudent (ChatGPT demandera confirmation pour poser une étiquette) mais pas faux ; le § 6.3 réserve
`destructiveHint: true` aux effets irréversibles, une relecture pourrait le relever.

## 6. Les gestes de Julien, dans l'ordre

1. **Vérifier l'entreprise** : fait, approuvée par OpenAI le 2026-12-27 (`https://platform.openai.com/settings/organization/general`).
2. **Projet en résidence de données mondiale** : un projet de l'organisation dont la résidence n'est PAS l'UE (un
   projet UE ne peut pas soumettre de plugin avec serveur MCP). Soumettre en tant que propriétaire de l'organisation, ou
   avec le droit « Apps Management Write ».
3. **Envoyer le ZIP** : `https://platform.openai.com/plugins`, « Upload new or existing plugin », l'identité vérifiée,
   « Upload plugin ». Le brouillon s'ouvre ; lire les constats de « Metadata & Skills ».
4. **Le jeton du domaine** : « MCPs », le serveur, « Connect ». Le portail affiche un jeton. Le poser sur le conteneur
   `mba-api` (console Scaleway, Containers, `mba-api`, variables d'environnement) sous le nom
   `OPENAI_APPS_CHALLENGE`, en clair (il est public par nature), puis déployer le conteneur. Vérifier :
   `curl https://api.messagingme.app/.well-known/openai-apps-challenge` rend le jeton seul. Puis « Verify Domain ».
5. **Connecter et scanner** (fait le 2026-12-27, jeton posé, domaine validé, client reconnu) : terminer l'OAuth dans la fenêtre du portail (Continuer avec Google, ou e-mail et mot de
   passe), puis « Scan Tools » et lire les constats de « Issues ». Si l'OAuth échoue sur la fiche d'identité d'OpenAI
   (sa récupération par notre serveur peut buter sur un pare-feu, comme celle de claude.ai le 2026-10-03), repli :
   `client.mode: "dcr"` et `registrationUrl: "https://api.messagingme.app/oauth/register"` dans `plugin/.mcp.json`,
   nouveau ZIP.
6. **La règle 5.1** : tranchée et livrée (section 2). Avant la relecture, Claude vérifie en base que la connexion du
   portail est reconnue comme un client d'OpenAI.
7. **Le compte de démonstration** (fait le 2026-12-15) : `julien+openai@messagingme.fr`, avec mot de passe, seul
   administrateur de l'espace « Demo OpenAI », double authentification non exigée. La connexion passe par la page
   d'autorisation, « Already have a password account? Sign in », sans code par e-mail ni SMS (un compte sans facteur
   entre avec son seul mot de passe, `src/auth/routes.ts`). Seule donnée à préparer : un message WhatsApp envoyé au
   numéro de l'espace depuis un téléphone de test, laissé sans réponse (cas 2 et 5). Les identifiants se saisissent dans
   « Review information → Review details », jamais dans le ZIP.
8. **La vidéo** (faite le 2026-12-28) : les huit cas joués dans ChatGPT sur « Demo OpenAI ». Son adresse se saisit dans
   « Review details », pas dans le ZIP (dépôt public, un numéro personnel y est visible). Relue image par image contre les
   cas : la vidéo était juste, trois cas et la fiche étaient en retard sur le produit (corrigés en 0.3.167).
9. **Soumettre** (fait par Julien le 2026-12-28, version 0.3.167) : 11 outils encore « à relire » sans cause dite, marqués
   non bloquants par le portail. Suivi dans « Review status », réponses par e-mail.
10. **Publier** : une fois le plugin approuvé, « Publish plugin » sur la version approuvée.

⚠️ **Tant que la relecture court**, ne pas toucher au compte `julien+openai@messagingme.fr` (mot de passe, second facteur), à
l'espace « Demo OpenAI » (ses contacts et sa conversation servent les cas 2, 3 et 5), à `OPENAI_APPS_CHALLENGE` sur
`mba-api`, ni à la vidéo. Une seule relecture à la fois : pour changer de paquet, attendre la décision ou annuler.

⚠️ **Un comportement d'outil qui change se relit dans le manifeste** (`plugin/.codex-plugin/plugin.json`) : la fiche et ses cas
de test ont affirmé pendant des jours qu'une suppression de contacts attendait un clic dans la console, ce que `daa153512`
avait retiré, sans qu'aucun test le voie. Et `zip-openai.ts` se lance dans la version de `main` : celle du dossier partagé,
en retard, embarquait le README et ses prix.

## 7. Ce qui peut attendre (🟡)

- Les descriptions d'outils nomment Claude (« which Claude cannot give », etc.) : lues par ChatGPT ou Codex, elles
  parlent d'un autre assistant. Sans règle qui l'interdise, mais à neutraliser (« the assistant ») avec le lot de la
  règle 5.1.
- 343 outils : aucune limite publiée par OpenAI, mais chaque outil est scanné et relu ; les nouveaux outils restent
  indisponibles dans ChatGPT jusqu'à leur approbation (le portail rescanne chaque jour).
- Les skills parlent de `/mcp` et de Claude Code à côté de la commande de Codex ; dans ChatGPT, l'autorisation passe par
  la fenêtre de connexion du plugin.
- `regles-whatsapp` et `shopify` nomment `get_plan`, masqué chez OpenAI : l'outil y est seulement absent. Des
  descriptions d'outils nomment aussi `buy_credit` ou `subscribe_pro` (« recharge it, buy_credit ») : ils n'existent pas
  pour ChatGPT, qui le dira.

## 8. Construire le ZIP

Depuis le dépôt, sur ce qui est poussé : le `plugin/` sans `.claude-plugin/` ni le `README.md` (`RACINE_HORS_OPENAI`, le
README affiche nos prix), ni les skills qui affichent les offres (`SKILLS_HORS_OPENAI`).

```bash
npx tsx scripts/plugin/zip-openai.ts origin/main docs/prive/openai/messagingme-openai-<version>.zip
```

Le plugin est à la racine de l'archive, comme l'exige le portail. Chaque nouvel envoi demande une version neuve (les
deux manifestes, alignés par le test). Ce que la publication GitHub (`plugin.yml`) emporte change aussi : la prochaine
publication du plugin Claude Code monte donc sa version, comme d'habitude.
