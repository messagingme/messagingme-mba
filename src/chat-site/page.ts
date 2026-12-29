import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { adresseDuBadge, enJson } from '../widgets/script';
import type { ContenuDuSite } from './contenu';

/**
 * LA PAGE DU PANNEAU DU CHAT, que la bulle ouvre dans un cadre sur le site du client (`src/http/chat-site.ts`). Son script et sa
 * feuille de style sont deux fichiers simples, lus au démarrage et écrits dans la page : rien d'autre à servir, rien à construire.
 *
 * 🔴 Ce qui varie entre comme une DONNÉE, dans un bloc JSON que le script relit (`enJson` : ni `</script>` ni `<!--` n'y survivent).
 */
export interface ConfigDuPanneau {
  /** `false` : le panneau dit que le chat est indisponible, et rien d'autre. */
  ouvert: boolean;
  nom: string | null;
  accueil: string | null;
  phrases: string[];
  /** Le premier message du scénario du widget, montré avant que le visiteur n'ait rien dit (`src/chat-site/ouverture.ts`). */
  ouverture: ContenuDuSite | null;
  couleur: string;
  /** Le nom au bas du panneau (« Propulsé par … ») ; `null` : aucun. */
  badge: string | null;
  /** L'icône WhatsApp, pour qui n'a encore rien dit : le message du widget et son QR code ; `null` : le client ne la veut pas, ou n'a pas de numéro. */
  whatsapp: { lien: string; qr: string | null } | null;
  confidentialite: string | null;
  /** La clé publique de Turnstile, pour le premier message ; `null` : pas de défi. */
  defi: string | null;
  /** Ce qu'il peut joindre (`src/chat-site/pieces.ts`) ; `null` : l'envoi de fichiers est fermé. */
  fichiers: { accepte: string; max: number } | null;
}

/** Le contenu d'un fichier voisin. En LF : une copie de travail Windows changerait l'empreinte sans changer le texte. */
const lire = (nom: string): string => readFileSync(new URL(`./${nom}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const SCRIPT = lire('panneau.client.js');
const STYLE = lire('panneau.css');

const empreinte = (texte: string): string => `'sha256-${createHash('sha256').update(texte, 'utf8').digest('base64')}'`;
const CLOUDFLARE = 'https://challenges.cloudflare.com';

/**
 * Les en-têtes de la page, à la place de ceux de l'API (`config.entetes`, `src/server.ts`). 🔴 La seule réponse de l'API qu'un autre
 * site peut mettre dans un cadre. Aucun script en ligne n'y passe, hors le nôtre, par son empreinte ; les images et les vidéos sont
 * celles de notre porte, plus la photo qu'il vient de choisir (`blob:`). Le référent ne porte que notre adresse, sans le chemin : Turnstile demande sur quel site il tourne.
 */
export const ENTETES_DU_PANNEAU: Readonly<Record<string, string | null>> = Object.freeze({
  'content-security-policy': [
    "default-src 'none'",
    `script-src ${empreinte(SCRIPT)} ${CLOUDFLARE}`,
    `style-src ${empreinte(STYLE)}`,
    `frame-src ${CLOUDFLARE}`,
    "img-src 'self' data: blob:",
    "media-src 'self'",
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    'frame-ancestors *',
  ].join('; '),
  'x-frame-options': null,
  'referrer-policy': 'strict-origin',
});

export function pageDuPanneau(config: ConfigDuPanneau): string {
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Chat</title>
<style>${STYLE}</style>
</head>
<body>
<script type="application/json" id="config">${enJson({ ...config, site: adresseDuBadge(config.badge) })}</script>
<script>${SCRIPT}</script>
</body>
</html>
`;
}

/** Ce que rend un code sans chat : inconnu, éteint, qui ouvre WhatsApp, ou d'un espace sans chat. La page ne dit pas lequel. */
export const PAGE_INDISPONIBLE = pageDuPanneau({
  ouvert: false, nom: null, accueil: null, phrases: [], ouverture: null, couleur: '#1f2937', badge: null, whatsapp: null, confidentialite: null, defi: null, fichiers: null,
});

/**
 * La page d'essai : une page à nous qui porte la balise du widget, pour lui parler avant de le poser sur son site. La bulle y écrit sa
 * feuille de style en ligne, comme sur le site d'un client ; aucun script en ligne. Adresse relative : elle vaut sous tout préfixe.
 */
export const ENTETES_DE_L_ESSAI: Readonly<Record<string, string | null>> = Object.freeze({
  'content-security-policy': [
    "default-src 'none'", "script-src 'self'", "style-src 'unsafe-inline'", "frame-src 'self'", 'img-src https: data:',
    "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
  ].join('; '),
});

export function pageDeLEssai(code: string): string {
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Essai du Live Chat</title>
<style>body{margin:0;padding:48px 24px;font:16px/1.6 system-ui,sans-serif;color:#1f2937}main{max-width:560px;margin:auto}</style>
</head>
<body>
<main>
<h1>Essayez votre Live Chat</h1>
<p>Cette page tient la place de votre site : cliquez sur la bulle et parlez-lui comme un visiteur. Vos messages arrivent dans votre Inbox.</p>
</main>
<script src="../../widget/${code}.js" async></script>
</body>
</html>
`;
}
