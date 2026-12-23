# Mesurer les inscriptions : GA4 et le pixel sur les pages d'entrée de la console

Décidé avec Julien le 2026-12-22. Suite de `2026-10-30-pixel-meta.md` et de `2026-11-06-ga4-vitrine.md`. HubSpot est hors
du sujet (Julien : « on s'en tape »).

## Ce qui manque

1. La mesure s'arrête au clic vers la console : ni GA4 ni le pixel n'y tournent.
2. Le « Se connecter » du haut de chaque page de la vitrine mène à `/login`, où l'accord n'est jamais demandé, et où Google crée pourtant un compte.
3. `fbc` et `fbp` se perdent de `/login` à `/signup` : aucun compte n'en porte.
4. Rien ne dit d'où vient une inscription.
5. Nos propres adresses partent chez Meta comme des clients.

## Les décisions

> 🔴 **Remplacé le 2026-12-23 (Julien)** : la console ne pose plus aucune question et n'a plus de case ; le clic
> qui crée l'espace vaut accord, et la ligne sous le bouton le dit. Ce qui suit décrit le premier dessin.

- **Périmètre** : `/login`, `/signup`, le lien reçu par e-mail, `/autoriser`, « Connecter WhatsApp » tant qu'aucun numéro
  n'est relié, et `/brancher`, la même étape ouverte depuis Claude Code. Aucun autre écran : ni bannière, ni script.
- **Une seule question.** La bannière de la vitrine couvre désormais l'inscription (texte élargi, choix gardé avec `v: 2`).
  « Tout accepter » vaut pour la console et pour le compte créé : la case n'y paraît plus. Un accord donné sur l'ancien
  texte ne couvre pas l'inscription : la console pose alors sa propre question, la même, au bas de la page.
- **La case reste** pour qui n'a pas accepté la bannière : non cochée, comme aujourd'hui.
- **Une barre, pas un pavé** (Julien, 2026-12-22) : une phrase, l'accord mis en avant, le refus à côté en un clic, le détail
  derrière « Personnaliser ». Rien n'est coché d'avance.
- `/login` ne pose la question qu'à qui arrive de nos sites : un client qui se connecte chaque matin ne la voit pas.

## Le dessin

- **Les deux outils tournent dans un cadre à part** : `web/public/mesure.html` et `mesure.js`, une page vide de la même
  origine, montée par `components/MesureEntree.tsx`. Trois raisons : l'adresse de la vraie page porte des secrets
  (`/signup/confirm/<jeton>`, `?demande=`) que les deux outils enverraient tels quels ; un script chargé survit à la
  navigation de Next et suivrait la personne dans l'Inbox ; la CSP de la console ne s'ouvre pas à Google Analytics, seule
  celle du cadre le fait. Le cadre relit lui-même l'accord dans le stockage du navigateur, jamais dans son adresse.
- **`lib/arrivee.ts`** lit UNE fois, au premier chargement, ce que la vitrine a mis dans l'adresse (`accord`, `fbc`, `fbp`,
  `_gl`, `src`) et le garde en mémoire : les navigations internes ne le perdent plus. `accord` n'est cru que si la page
  précédente est la vitrine (`document.referrer`) : un lien forgé ne donne pas l'accord d'autrui.
- **GA4** : même propriété, même visiteur d'un domaine à l'autre (le `linker` de gtag). Événements `lien_demande`,
  `inscription` (`methode`), `numero_connecte`.
- **Meta** : `PageView` et `InscriptionVue` ou `ConnexionNumeroVue` dans le navigateur. Les conversions restent au serveur.
- **La provenance** : la vitrine passe `src`, « source | page d'entrée » (`utm`, sinon le site d'où vient la visite). Gardée
  sur l'espace, montrée dans `/ops` et dans l'annonce Telegram.

## Les lots

1. **API** : migration (`provenance text` nullable sur `tenants` et `inscriptions_attente`, `migration=avant`), les trois
   routes de création, `/ops`, l'annonce Telegram ; une conversion d'une adresse `@messagingme.fr` est ignorée (`interne`).
2. **Console** : `lib/arrivee.ts`, `lib/mesure.ts`, le cadre, `MesureEntree`, les six pages, « Mon compte ». Elle tolère
   l'API d'avant (un champ de plus dans le corps, ignoré).
3. **Vitrine** : le texte de la bannière en trois langues, `v: 2`, ce que porte le lien vers la console.

🔴 Dans cet ordre. L'API d'abord : elle seule sait que l'accord d'une bannière (`banniere: true`) ne vaut que pour un compte
qui naît ; l'API d'avant l'enregistrerait aussi à une simple connexion Google, et rouvrirait un partage coupé dans « Mon
compte ». La vitrine en dernier : la console seule sait lire ce qu'elle envoie.

## Méthode de livraison

Implémenteur par lot, puis une relecture indépendante de l'ensemble : l'inscription est un chemin que la production emprunte
chaque jour, et un accord mal lu enverrait à Meta l'adresse de quelqu'un qui a dit non. Migration avant le code. L'essai réel (n° 412) est
décrit plus bas.

## Ce qui ferait échouer le lot même s'il marche

- Un seul appel à Google ou à Meta sans accord, ou depuis un écran de travail.
- Un jeton (inscription, demande d'autorisation) dans une adresse envoyée à un tiers.
- Une bannière qui couvre le bouton d'inscription au téléphone.

## L'essai réel qui clôt

Au téléphone, depuis une page de la vitrine : accepter, créer un espace par Google, ouvrir « Connecter WhatsApp ». Attendu :
la même visite dans le temps réel de GA4 de la page d'entrée à `inscription` ; `CompleteRegistration` chez Meta avec `fbp` ;
la provenance dans `/ops` et sur Telegram.

## Hors de portée du code

La politique de cookies de www (Nawel) doit nommer les pages d'entrée de la console. `inscription` et `numero_connecte` se
marquent « événements clés » dans GA4 (Julien).
