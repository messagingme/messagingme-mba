import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dirname = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const backend = process.env.BACKEND_URL || 'http://localhost:8095';

/**
 * L'ORIGINE DE L'API QUAND LE NAVIGATEUR L'APPELLE EN DIRECT, lue sur la MÊME variable que `BASE` (`lib/http.ts`) et
 * figée au même moment, le build. Sur Vercel, `NEXT_PUBLIC_API_URL` vaut `https://api.messagingme.app` : la console
 * appelle une AUTRE origine que la sienne, que `connect-src 'self'` ne couvre pas. Sans la variable (VPS), l'API passe
 * par le rewrite `/api/backend` de la même origine, et `'self'` suffit. Une valeur relative reste sur la même origine.
 */
const brute = process.env.NEXT_PUBLIC_API_URL ?? '';
const origineApi = /^https?:\/\//.test(brute) ? new URL(brute).origin : null;

/**
 * OÙ LES NAVIGATEURS ENVOIENT LEURS RAPPORTS DE VIOLATION : le collecteur de l'API (`POST /csp-rapports`), sur la même
 * base que `BASE` (`lib/http.ts`) : `https://api.messagingme.app/csp-rapports` sur Vercel, `/api/backend/csp-rapports`
 * sur le VPS. ⚠️ L'adresse doit être EXACTE : le navigateur l'envoie sans suivre de redirection, une barre de trop ou un
 * `http` perdraient tous les rapports sans bruit. `scripts/verifier-base-api.mjs` la vérifie sur le build de Vercel.
 */
const rapportsCsp = `${brute.replace(/\/+$/, '') || '/api/backend'}/csp-rapports`;

/**
 * LE DOMAINE DES AGENCES (marque blanche), vide sans elles. Hors de nos adresses, la politique nomme l'API neutre à la
 * place de la nôtre, comme `BASE` (`lib/http.ts`) : sinon chaque appel y serait bloqué.
 */
const domaineAgences = process.env.NEXT_PUBLIC_DOMAINE_AGENCES ?? '';
if (domaineAgences !== '' && !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domaineAgences)) {
  throw new Error('NEXT_PUBLIC_DOMAINE_AGENCES : un nom de domaine nu est attendu');
}
const apiNeutre = `https://api.${domaineAgences}`;
/** NOS adresses (`NOS_HOTES`, `lib/marque.ts`) : une règle d'agence vaut partout AILLEURS (`missing`). */
const chezNous = [{ type: 'host', value: '(?:localhost|127\\.0\\.0\\.1|(?:[a-z0-9-]+\\.)*messagingme\\.app|[a-z0-9-]+\\.vercel\\.app)' }];
/** Nos adresses et celles du domaine des agences, un seul niveau : tout ce que NOUS tenons. */
const tenuesParNous = [{ type: 'host', value: `(?:${chezNous[0].value}|[a-z0-9-]+\\.${domaineAgences.replaceAll('.', '\\.')})` }];

const nextConfig = {
  // Build autonome pour un conteneur léger (server.js + deps minimales).
  output: 'standalone',
  // web/ EST la racine de tracing (sinon Next détecte le package.json parent et niche la sortie
  // sous .next/standalone/web/). Ainsi server.js reste à .next/standalone/server.js.
  outputFileTracingRoot: dirname,
  // Proxy vers l'API Fastify : le navigateur appelle /api/backend/* (même origine, zéro CORS),
  // Next relaie vers le backend en forwardant l'en-tête Authorization.
  /**
   * Les en-tetes de securite de la console (plan RSSI du 2026-09-09, livres le 2026-09-10).
   *
   * 🔴 LA CSP BLOQUE DEPUIS LE 2026-11-03, APRES TROIS SEMAINES D OBSERVATION. Elle a d abord ete posee en
   * Report-Only (2026-09-10) : la console charge le SDK Meta (`connect.facebook.net`) et Google Sign-In
   * (`accounts.google.com`), et une politique bloquante posee sans mesure aurait pu casser la connexion des
   * clients, c est-a-dire la porte d entree du produit. Les rapports des vrais navigateurs (`csp_rapports`) ont
   * montre ce qu elle aurait coupe : les appels du SDK Meta vers `www.facebook.com` et `connect.facebook.net`
   * depuis `/brancher` et `/accueil`, soit la connexion d un numero. Les deux sont autorises ci-dessous.
   *
   * ⚠️ UN TIERS AJOUTE A LA CONSOLE se mesure AVANT d etre pousse : un e2e le simule, un vrai navigateur seul dit
   * ce qu il appelle. Les rapports continuent d arriver (`report-uri`), avec la disposition `enforce` : ce qui est
   * bloque a tort s y lit.
   *
   * ⚠️ `Strict-Transport-Security` n est PAS ici : Vercel le pose deja sur ce domaine (mesure le
   * 2026-09-10, `max-age=63072000`). Deux sources pour une meme valeur finissent par diverger.
   */
  async headers() {
    const politique = (origineDeLApi, rapports) => [
      "default-src 'self'",
      // Next injecte des scripts en ligne (hydratation, chargeur). `unsafe-inline` reste le premier relachement a
      // retirer, le jour ou on passera aux nonces (ils imposent le rendu a la demande de chaque page sur Vercel).
      // `apis.google.com` : le chargeur du sélecteur de fichiers de Google (`api.js`, puis son module `picker`), ouvert par la
      // carte Google Sheets de Tools > Intégrations. Mesuré dans un vrai navigateur le 2026-12-05, sous cette politique : sans
      // lui, `api.js` est bloqué ; avec lui et `docs.google.com` en `frame-src`, aucune violation et le sélecteur s'affiche.
      "script-src 'self' 'unsafe-inline' https://connect.facebook.net https://accounts.google.com https://challenges.cloudflare.com https://apis.google.com",
      // La feuille de style du bouton Google Sign-In, à l'adresse que Google documente pour une CSP. Vue dans un vrai
      // navigateur sur la page de connexion : les e2e simulent Google et ne la chargent jamais.
      "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
      "img-src 'self' data: blob: https:",
      // L'apercu d'une video de publicite lit le fichier choisi par une adresse locale `blob:` ; sans cette ligne,
      // `media-src` retombe sur `default-src 'self'`, qui ne couvre pas `blob:`. L'apercu d'un modele a en-tete video
      // lit son adresse sur le CDN de Meta (`headerMediaUrl`) : les memes hotes que `estCdnDeMeta`
      // (`src/meta/template-media.ts`). ⚠️ Une video d'en-tete posee ailleurs (une adresse saisie a la main) n'a pas
      // d'apercu : seul l'apercu manque, l'envoi ne passe pas par le navigateur.
      "media-src 'self' blob: https://lookaside.fbsbx.com https://*.whatsapp.net https://*.fbcdn.net",
      // `connect-src` : l'API (son origine quand la console l'appelle en direct, cf. `origineApi`), puis
      // l'embarquement Meta et la connexion Google. 🔴 Sans l'origine de l'API, cette politique couperait chaque
      // appel de la console servie par Vercel. 🔴 Sans `www.facebook.com` et `connect.facebook.net`, elle couperait
      // les appels du SDK Meta pendant la connexion d'un numero (rapports des vrais navigateurs, `/brancher` et
      // `/accueil`, du 2026-10-14 au 2026-10-29 ; les e2e simulent le SDK et ne les voient pas). `e2e/aide/test.ts` fait échouer
      // tout e2e qui la viole, et la CI les joue dans les DEUX topologies.
      `connect-src 'self'${origineDeLApi ? ` ${origineDeLApi}` : ''} https://graph.facebook.com https://www.facebook.com https://connect.facebook.net https://accounts.google.com`,
      // Le défi Turnstile de l'inscription (lot identité B) : son script et son cadre, les deux valeurs que Cloudflare
      // documente pour une CSP sans nonce (developers.cloudflare.com/turnstile/reference/content-security-policy).
      // `docs.google.com` : le cadre du sélecteur de fichiers de Google (`docs.google.com/picker`), carte Google Sheets.
      // `'self'` : le cadre de la mesure des pages d'entrée (`/mesure.html`, seule page de la console qui se laisse encadrer).
      "frame-src 'self' https://connect.facebook.net https://accounts.google.com https://business.facebook.com https://challenges.cloudflare.com https://docs.google.com",
      "font-src 'self' data:",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      // `report-uri` et pas `report-to` : compris de tous les navigateurs, sans en-tête `Reporting-Endpoints` ni
      // requête préliminaire CORS. Les rapports se lisent dans `csp_rapports` (documentation.md, la CSP de la console).
      `report-uri ${rapports}`,
    ].join('; ');
    /**
     * LE CADRE DE LA MESURE (`public/mesure.html`, plan 2026-12-22) : Google Analytics et le pixel de Meta n'ont le droit de
     * tourner QUE là, dans une page vide. La politique de la console, elle, n'autorise toujours pas Google Analytics. Posée
     * APRÈS la règle générale : Next garde la dernière valeur d'un même en-tête.
     */
    const politiqueDeMesure = (rapports) => [
      "default-src 'none'",
      "script-src 'self' https://www.googletagmanager.com https://connect.facebook.net",
      "connect-src https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com https://www.facebook.com https://connect.facebook.net",
      "img-src https://*.google-analytics.com https://*.googletagmanager.com https://www.facebook.com",
      "base-uri 'none'",
      "form-action https://www.facebook.com",
      "frame-ancestors 'self'",
      `report-uri ${rapports}`,
    ].join('; ');
    return [{
      source: '/:path*',
      headers: [
        { key: 'Content-Security-Policy', value: politique(origineApi, rapportsCsp) },
        // Ceux-la ont ete ENFORCANTS des le premier jour : ils ne peuvent rien casser dans une application qui n est
        // jamais encadree, ne devine jamais un type MIME et n a besoin d aucune capacite materielle.
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
      ],
    }, ...(domaineAgences === '' ? [] : [{
      // Après la règle générale : Next garde la dernière valeur d'un même en-tête.
      source: '/:path*',
      missing: chezNous,
      headers: [{ key: 'Content-Security-Policy', value: politique(apiNeutre, `${apiNeutre}/csp-rapports`) }],
    }]), {
      source: '/mesure.html',
      headers: [
        { key: 'Content-Security-Policy', value: politiqueDeMesure(rapportsCsp) },
        { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
      ],
    }, ...(domaineAgences === '' ? [] : [{
      source: '/mesure.html',
      missing: chezNous,
      headers: [{ key: 'Content-Security-Policy', value: politiqueDeMesure(`${apiNeutre}/csp-rapports`) }],
    }])];
  },

  /**
   * LES ADRESSES HISTORIQUES DE LA CONSOLE, gardées pour les liens partagés, les signets et les specs qui les citent : un
   * 404 se lit comme une panne, une redirection emmène là où l'écran vit maintenant. Côté serveur (307), et non plus par
   * une page qui faisait `router.replace` : rien ne clignote, et le bouton « précédent » ne ramène pas sur une page qui
   * repart aussitôt. `/outils` : les outils de l'agent de Meta sont un onglet de ses paramètres (spec
   * 2026-09-21-outils-maison-mba, § 9.5). `/agents/credit` : le crédit IA paie les agents ET la traduction, c'est un
   * réglage de l'espace (2026-09-29). `/mba` : le guide qui vivait là est retiré (2026-09-29), le menu mène droit aux
   * paramètres. `/dashboard/erreurs` : le journal des erreurs a rejoint le centre de Sécurité (2026-09-17).
   * `/parametres/credit` : le crédit IA est l'onglet « Crédit IA » de la page Offre (2026-10-26). 🔴 C'est l'adresse où Stripe
   * ramène après une recharge (`pageCredit`, `src/index.ts`) et celle des e-mails « crédit épuisé » : sa requête
   * (`?paiement=recu`) passe avec elle, Next la joint à celle de la destination.
   */
  async redirects() {
    return [
      // 🔴 AUCUNE PAGE NE SE SERT SOUS UN NOM QUE NOUS NE TENONS PAS, le domaine propre d'une agence (0383) compris : une session vit
      // dans le stockage de l'adresse qui l'a ouverte, et le DNS de celle-là est à un tiers. Vercel y renvoie déjà vers l'adresse de
      // l'agence (`src/agences/vercel.ts`) ; ceci tient sans lui, vers l'adresse neutre commune. EN PREMIER : la première règle gagne.
      ...(domaineAgences === '' ? [] : [
        { source: '/:path*', missing: tenuesParNous, destination: `https://connexion.${domaineAgences}/:path*`, permanent: false },
      ]),
      { source: '/outils', destination: '/mba/parametres?tab=outils', permanent: false },
      { source: '/agents/credit', destination: '/offre?tab=credit', permanent: false },
      { source: '/parametres/credit', destination: '/offre?tab=credit', permanent: false },
      { source: '/mba', destination: '/mba/parametres', permanent: false },
      { source: '/dashboard/erreurs', destination: '/securite/erreurs', permanent: false },
      // 🔴 SOUS L'ADRESSE D'UNE AGENCE, les pages qui n'existent qu'à notre nom : l'exploitation, l'inscription libre, la vente,
      // les documentations publiques (leurs liens y sont masqués, `app/globals.css`). Et notre icône, que chaque page appelle.
      ...(domaineAgences === '' ? [] : [
        ...['/ops', '/signup', '/demarrer', '/paiement-recu', '/tuto-hubspot', '/tuto-salesforce', '/developers/api/:reste*', '/developers/mcp', '/llms:reste(.*)']
          .map((source) => ({ source, missing: chezNous, destination: '/accueil', permanent: false })),
        { source: '/icon.svg', missing: chezNous, destination: '/icone-neutre.svg', permanent: false },
      ]),
    ];
  },

  async rewrites() {
    return [
      { source: '/api/backend/:path*', destination: `${backend}/:path*` },
      // Redirection des liens tracés des templates. Chemin COURT et sans `/api` parce qu'il voyage dans un
      // message WhatsApp : c'est l'adresse qu'un destinataire voit s'ouvrir, et elle compte dans les 2000
      // caractères que Meta accepte pour une URL de bouton.
      //
      // ⚠️ Servi par le backend, qui répond une 302. NPM ne route que mba-web et l'API n'a aucun port hôte
      // publié : ce rewrite est le SEUL chemin qui les relie. Le modifier casse des liens DÉJÀ LIVRÉS dans
      // des messages, qu'on ne peut plus corriger.
      { source: '/r/:code', destination: `${backend}/r/:code` },
      // 🔴 LA FORME ATTRIBUÉE, ET IL EN FAUT DEUX. Un rewrite `/r/:code` ne capture QU'UN segment : sans
      // cette seconde ligne, `/r/<code>/<jeton>` n'atteint jamais le backend et Next rend une 404. Découvert
      // en production le 2026-09-02, sur un template déjà APPROUVÉ par Meta portant `/r/<code>/{{1}}` : le
      // lien aurait été mort pour tous ses destinataires au premier envoi. `tests/web-rewrites-liens.test.ts`
      // garde la parité entre les routes montées et les rewrites.
      { source: '/r/:code/:jeton', destination: `${backend}/r/:code/:jeton` },
      // Visuels des messages RCS. Chemin COURT et sans `/api` pour la même raison que `/r/` : c'est une
      // adresse que l'OPÉRATEUR TÉLÉCOM va chercher, et qui doit finir par `.jpg`/`.png`/`.gif` pour qu'il
      // accepte l'envoi. ⚠️ Servi par le backend, qui n'a aucun port hôte publié : ce rewrite est le SEUL
      // chemin qui les relie. Le modifier casse les visuels de messages DÉJÀ ENVOYÉS.
      { source: '/m/:fichier', destination: `${backend}/m/:fichier` },
      // Serveur MCP. Chemin COURT et sans `/api` parce que c'est l'adresse qu'un intégrateur tape dans sa
      // commande `claude mcp add --transport http mba https://api.messagingme.app/mcp` : elle est destinée
      // à être lue et recopiée par un humain, pas à être construite par notre front.
      //
      // ⚠️ Servi par le backend, qui n'a aucun port hôte publié : ce rewrite est le SEUL chemin qui les
      // relie. Comme `/r/` et `/m/`, il est GELÉ AU BUILD de l'image web : toute modification de ce fichier
      // exige `up -d --build`, un simple `up -d` laisserait le proxy dans son état d'avant.
      { source: '/mcp', destination: `${backend}/mcp` },
    ];
  },
};

export default nextConfig;
