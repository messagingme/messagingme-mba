// scripts/vitrine/anglais.ts
// La vitrine anglaise, GÉNÉRÉE depuis la française (2026-10-16, plan docs/superpowers/plans/2026-10-16-vitrine-en-anglais.md).
//
// Chaque page anglaise est sa jumelle française passée aux dictionnaires de `anglais/` : une entrée `{ fr, en }`
// remplace un fragment ENTIER (nœud de texte, attribut lisible, chaîne du JSON-LD), du plus long au plus court ; une
// entrée `{ contexte, en }` remplace un extrait exact, tel quel. Puis la langue, les adresses internes vers leur jumelle,
// la console en `lang=en`, les films et la bulle anglais, le bloc hreflang ; l'en-tête et le pied de page ne sont pas
// traduits, `pageAvecEntete` (entete.ts) les écrit. `npm run vitrine:anglais` réécrit les pages de `GENEREES` et dit ce
// qui reste de français ; `tests/vitrine-anglais.test.ts` exige que chaque page soit égale à sa génération.
//
// 🔴 Une page française retouchée se traduit ICI : le texte neuf entre dans un dictionnaire, puis on régénère. Retoucher
// la page anglaise à la main serait défait à la génération suivante, et le test le refuse.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ADRESSES_CLAUDE_FR, jumellesAide } from './aide-pages';
import { pageAvecEntete } from './entete';
import { versionnee } from './images';
import { JUMELLES_PT } from './jumelles-pt';
import { FICHIER_GRILLE, type GrilleVitrine } from './grille-whatsapp';
import { TABLEAU_GRILLE, tableauGrille, type LangueTableau } from './tableau-grille';

const ORIGINE = 'https://app.messagingme.fr';
const SITE = fileURLToPath(new URL('../../site/', import.meta.url));

/** Chaque page française et sa jumelle anglaise : les liens internes d'une page anglaise y passent. */
export const JUMELLES: Readonly<Record<string, string>> = {
  '/': '/en/',
  '/fonctionnalites/whatsapp-et-rcs/': '/en/features/whatsapp-and-rcs/',
  '/fonctionnalites/campagnes-et-scenarios/': '/en/features/campaigns-and-scenarios/',
  '/fonctionnalites/csm-virtuel/': '/en/features/virtual-csm/',
  '/fonctionnalites/chaines-whatsapp/': '/en/features/whatsapp-channels/',
  '/fonctionnalites/conversations-en-actions/': '/en/features/conversations-into-actions/',
  '/fonctionnalites/publicites-click-to-whatsapp/': '/en/features/click-to-whatsapp-ads/',
  '/fonctionnalites/pilotage-des-couts/': '/en/features/cost-control/',
  '/fonctionnalites/inbox-partagee/': '/en/features/shared-inbox/',
  '/solutions/': '/en/solutions/',
  '/tarifs/': '/en/pricing/',
  // Le tunnel du numéro WhatsApp (2026-10-30) : ses deux langues viennent de `tunnel-textes.ts` (npm run vitrine:cas).
  '/demarrer/': '/en/get-started/',
  '/integrations/': '/en/integrations/',
  // La page « Avec votre IA » (écrite à la main dans ses deux langues), et depuis le 2026-12-16 le carrefour de la doc
  // développeurs, qui a repris l'adresse /developpeurs/ (traduit par l'outil).
  '/buildwithyourai/': '/en/buildwithyourai/',
  '/developpeurs/': '/en/developers/',
  '/developpeurs/compte-meta-business/': '/en/developers/meta-business-account/',
  '/solutions/saas-et-app-builders/': '/en/solutions/saas-and-app-builders/',
  '/solutions/transport-et-mobilites/': '/en/solutions/transport-and-mobility/',
  '/solutions/enseignement-superieur/': '/en/solutions/higher-education/',
  '/solutions/assurance/': '/en/solutions/insurance/',
  '/solutions/voyage-et-tourisme/': '/en/solutions/travel-and-tourism/',
  '/solutions/shopify/': '/en/solutions/shopify-stores/',
  '/solutions/deep-hubspot-integration/': '/en/solutions/deep-hubspot-integration/',
  '/solutions/salesforce/': '/en/solutions/salesforce/',
  '/solutions/dynamics-365/': '/en/solutions/dynamics-365/',
  '/solutions/klaviyo/': '/en/solutions/klaviyo/',
  '/solutions/woocommerce-prestashop/': '/en/solutions/woocommerce-prestashop/',
  '/cas-d-usage/rappels-rendez-vous/': '/en/use-cases/appointment-reminders/',
  '/cas-d-usage/notifications-de-commande/': '/en/use-cases/order-notifications/',
  '/cas-d-usage/prise-de-rendez-vous/': '/en/use-cases/appointment-booking/',
  '/cas-d-usage/accueil-activation-saas/': '/en/use-cases/saas-onboarding-activation/',
  '/cas-d-usage/relance-paiement-echoue/': '/en/use-cases/failed-payment-recovery/',
  '/cas-d-usage/support-ia-relais-humain/': '/en/use-cases/ai-support-human-handover/',
  '/cas-d-usage/bulle-whatsapp-site-lovable/': '/en/use-cases/whatsapp-bubble-lovable-site/',
  '/contact/': '/en/contact/',
  '/contact/merci/': '/en/contact/thanks/',
  // Le livre blanc des écoles (2026-10-28) : le PDF reste en français, la page anglaise le dit.
  '/livre-blanc/whatsapp-education/': '/en/white-paper/whatsapp-education/',
  '/livre-blanc/whatsapp-education/merci/': '/en/white-paper/whatsapp-education/thanks/',
  // Où Shopify mène le marchand après « Installer » (l'`application_url` de l'app que la skill shopify crée).
  '/shopify/installe/': '/en/shopify/installed/',
  // La même page pour le parcours de la console (conception 2026-10-22) : « revenez dans votre console ».
  '/shopify/console/': '/en/shopify/console/',
  // Le Centre de confiance (2026-11-12) : sécurité, RGPD, AI Act et sous-traitants.
  '/confiance/': '/en/trust/',
  '/confiance/rgpd/': '/en/trust/gdpr/',
  '/confiance/ia/': '/en/trust/ai-act/',
  '/confiance/sous-traitants/': '/en/trust/subprocessors/',
  // Les guides (2026-11-24, plan docs/superpowers/plans/2026-11-24-guides-vitrine.md) : le hub et ses articles.
  '/guides/': '/en/guides/',
  '/comparatif-rcs-sms-whatsapp/': '/en/rcs-sms-whatsapp-comparison/',
  '/opt-in-whatsapp/': '/en/whatsapp-opt-in/',
  '/facturation-messages-whatsapp/': '/en/whatsapp-message-pricing/',
  '/api-whatsapp-gratuite/': '/en/free-whatsapp-api/',
  '/coexistence-whatsapp/': '/en/whatsapp-coexistence/',
  // Le guide MCP WhatsApp (2026-12-15, recherche de mots-clés OpenSEO : « mcp whatsapp »).
  '/mcp-whatsapp/': '/en/whatsapp-mcp/',
  // Le guide Chatbot WhatsApp (2026-12-15, même recherche : « bot whatsapp », « chatbot whatsapp »).
  '/chatbot-whatsapp/': '/en/whatsapp-chatbot/',
  // Le guide Serveur MCP (2026-12-16, recherche OpenSEO : « mcp server » et « serveur mcp », difficulté 3 en France).
  '/serveur-mcp/': '/en/mcp-server/',
  // Le comparatif Evolution API, Z-API ou API officielle (2026-12-16, pilote portugais : « evolution api » 22 200 recherches au Brésil).
  '/evolution-api-z-api/': '/en/evolution-api-z-api/',
  // La page produit de l'API (lot 3) : dans Ressources, juste après la documentation développeurs.
  '/api-whatsapp-business/': '/en/whatsapp-business-api/',
  // L'offre marque blanche (2026-12-24) : la page des agences, qui mène à l'inscription (`signup?offre=agence`).
  '/agences/': '/en/agencies/',
  '/tarifs/agences/': '/en/pricing/agencies/',
  // Les outils gratuits (2026-12-15) : lien wa.me, QR code et bulle, calculés dans le navigateur.
  '/outils/lien-whatsapp/': '/en/tools/whatsapp-link/',
  // Une page par recherche (2026-12-15, volumes OpenSEO : « qr code whatsapp » 720, « widget whatsapp » 90), même outil.
  '/outils/qr-code-whatsapp/': '/en/tools/whatsapp-qr-code/',
  '/outils/widget-whatsapp/': '/en/tools/whatsapp-widget/',
  // Le simulateur de coûts (2026-12-15) : la grille de Meta en euros, copie datée (npm run vitrine:grille).
  '/outils/simulateur-couts-whatsapp/': '/en/tools/whatsapp-cost-calculator/',
  // Le carrefour des outils gratuits (2026-12-16), en tête de leur cascade dans Ressources.
  '/outils/': '/en/tools/',
  // Le globe des clients (2026-12-25) : les pays allumés viennent de l'API, en direct ; le lien est en pied de page.
  '/nos-clients-dans-le-monde/': '/en/our-customers-worldwide/',
  // Le centre d'aide : ses deux langues viennent des fiches et de leur version anglaise (npm run vitrine:aide).
  ...jumellesAide(),
};

/**
 * Les pages françaises que l'outil traduit. Les pages développeurs n'y sont pas : la jumelle de `/buildwithyourai/` (la page « Avec votre IA ») est
 * écrite à la main (lot 18), et le guide Meta reçoit ses étapes dans les deux langues de `etapes-meta.ts`.
 */
const ECRITES_A_LA_MAIN = new Set(['/buildwithyourai/', '/developpeurs/compte-meta-business/']);
/** Les pages de Solutions écrites à la main en français seulement, que l'outil traduit : les pages CRM de `hubspot-textes.ts`. */
const SOLUTIONS_A_TRADUIRE = new Set(['/solutions/deep-hubspot-integration/', '/solutions/salesforce/', '/solutions/dynamics-365/', '/solutions/klaviyo/', '/solutions/woocommerce-prestashop/']);
/**
 * Les pages de cas et leur carrefour ont leurs deux langues dans `scripts/vitrine/cas-textes.ts`, la page « Démarrer »
 * dans `tunnel-textes.ts` (npm run vitrine:cas) ;
 * le centre d'aide, dans les fiches et leur version anglaise (npm run vitrine:aide).
 */
const hors = (p: string): boolean => ECRITES_A_LA_MAIN.has(p) || p === '/demarrer/' || p.startsWith('/cas-d-usage/') || (p.startsWith('/solutions/') && !SOLUTIONS_A_TRADUIRE.has(p))
  || p.startsWith('/aide/') || ADRESSES_CLAUDE_FR.has(p);
export const GENEREES: readonly string[] = Object.keys(JUMELLES).filter((p) => !hors(p));

/**
 * Les noms qu'une page traduite garde exprès (un prénom, un client, ce qu'une capture française montre) : le détecteur de
 * français ne les lit pas.
 */
export const FRANCAIS_VOULU: readonly string[] = ['Léa', 'Mieux Assuré', 'Ski et spa', 'Alpe d’Huez', 'Boréale'];

/** Une entrée d'un dictionnaire, dans la langue `K` (`en`, `pt`) : un fragment entier, ou un extrait exact. */
export type EntreeDe<K extends string> = ({ fr: string } | { contexte: string }) & { [k in K]: string };
export type Entree = EntreeDe<'en'>;

/**
 * Une langue que l'outil produit depuis le français : l'anglais (2026-10-16) et le portugais du Brésil (2026-12-16,
 * `portugais.ts`). Le portugais garde les images, les films et la bulle de l'anglais, ouvre la console en portugais
 * (2026-12-22), et un lien vers une page française sans jumelle portugaise mène à sa jumelle anglaise (`repli`).
 */
export interface Cible<K extends string> {
  cle: K;
  jumelles: Readonly<Record<string, string>>;
  repli?: Readonly<Record<string, string>>;
  /** `<html lang>`, `og:locale` et `inLanguage` du JSON-LD. */
  lang: string;
  locale: string;
  inLanguage: string;
  /** Ce qui a encore l'air français dans un texte de cette langue. */
  francais: RegExp;
  /** Un dernier passage sur le corps traduit, avant le contrôle des restes : la typographie de la langue. */
  finition?: (corps: string) => string;
  /** Le français que cette langue cite exprès (un écran de la console encore en français), en plus de `FRANCAIS_VOULU`. */
  voulu?: readonly string[];
}

const ENTETE = /<header class="cadre entete">[\s\S]*?<\/header>/;
const PIED = /<footer class="pied">[\s\S]*?<\/footer>/;
const echapper = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Les élisions (l’, d’, qu’) et d'autres petits mots comptent aussi : « l’API WhatsApp officielle » et « Faut-il savoir
// coder ? » n'avaient ni accent ni mot de la liste, et ils sont restés en français dans trois pages anglaises jusqu'au
// 2026-12-16 (vus en écrivant le détecteur du portugais).
const FRANCAIS = /[éèêàçùôîûœ]|\b(le|la|les|des|un|une|du|au|aux|il|ce|ou|ni|ne|sur|mais|faut|vous|votre|vos|pour|avec|sans|dans|chaque|qui|est|sont|et)\b|(?<!\p{L})(?:[ldjnmst]|qu)’/iu;
export const ANGLAIS: Cible<'en'> = { cle: 'en', jumelles: JUMELLES, lang: 'en', locale: 'en_US', inLanguage: 'en-US', francais: FRANCAIS };

/** Les dictionnaires de `anglais/`, dans l'ordre de leurs noms. */
export function dictionnaires(): Entree[] {
  const dossier = fileURLToPath(new URL('anglais/', import.meta.url));
  return readdirSync(dossier).filter((f) => f.endsWith('.json')).sort()
    .flatMap((f) => JSON.parse(readFileSync(dossier + f, 'utf8')) as Entree[]);
}

export interface Traduction<K extends string = 'en'> {
  html: string;
  /** Les entrées qui ont servi sur cette page (un dictionnaire n'en garde aucune morte). */
  servies: Set<EntreeDe<K>>;
  /** Le texte du corps qui a encore l'air français, les noms de `FRANCAIS_VOULU` mis à part. */
  restes: string[];
}

/** La page anglaise de la page française `fr` (son adresse, `/contact/`), depuis son HTML. */
export const pageAnglaise = (html: string, fr: string, entrees: readonly Entree[]): Traduction => pageTraduite(html, fr, entrees, ANGLAIS);

/** Le bloc hreflang d'une page et de ses jumelles : toutes ses langues, réciproque, le français par défaut. */
export function blocHreflang(fr: string): string {
  const langues = [['fr', fr], ['en', JUMELLES[fr]], ['pt-BR', JUMELLES_PT[fr]], ['x-default', fr]] as const;
  return langues.filter(([, a]) => a !== undefined)
    .map(([l, a]) => `<link rel="alternate" hreflang="${l}" href="${ORIGINE}${a}">`).join('\n');
}

/** La page de la langue `cible` de la page française `fr`, depuis son HTML. */
export function pageTraduite<K extends string>(html: string, fr: string, entrees: readonly EntreeDe<K>[], cible: Cible<K>): Traduction<K> {
  const en = cible.jumelles[fr];
  if (!en) throw new Error(`page sans jumelle : ${fr}`);
  const t = (e: EntreeDe<K>): string => e[cible.cle];
  const servies = new Set<EntreeDe<K>>();
  // L'en-tête et le pied ne se traduisent pas : `pageAvecEntete` les réécrit à la fin.
  const entete = html.match(ENTETE)?.[0], pied = html.match(PIED)?.[0];
  if (!entete || !pied) throw new Error(`${fr} : en-tête ou pied de page introuvable`);
  // Le tableau des prix par pays non plus : il se refait dans la langue, depuis la grille (`tableau-grille.ts`).
  const tableau = TABLEAU_GRILLE.test(html) ? tableauGrille(JSON.parse(readFileSync(FICHIER_GRILLE, 'utf8')) as GrilleVitrine, cible.cle as LangueTableau) : '';
  let h = html.replace(ENTETE, '\u0002E\u0002').replace(PIED, '\u0002P\u0002').replace(TABLEAU_GRILLE, '\u0002T\u0002');

  // 1. Les contextes exacts, d'abord
  for (const e of entrees) {
    if (!('contexte' in e) || !h.includes(e.contexte)) continue;
    servies.add(e);
    h = h.split(e.contexte).join(t(e));
  }
  // Seules les entrées dont le texte est dans la page (aux blancs près) peuvent y servir : les autres ne sont pas essayées.
  // Sans ce tri, 123 pages portugaises fois 4 500 entrées prenaient plus de cinq minutes (2026-12-17). La page lue est
  // celle d'après les contextes et AVANT le masquage des scripts : le JSON-LD compte, et un texte qu'un contexte aurait
  // fait apparaître aussi.
  const blancs = (s: string): string => s.replace(/\s+/g, ' ');
  const page = blancs(h);
  const fragments = entrees.filter((e): e is { fr: string } & EntreeDe<K> => 'fr' in e && (h.includes(e.fr) || page.includes(blancs(e.fr))))
    .sort((a, b) => b.fr.length - a.fr.length);
  // 2. Les fragments entiers, du plus long au plus court, hors <script> (sauf le JSON-LD), <style> et commentaires
  const morceaux: string[] = [];
  h = h.replace(/<script\b[^>]*>[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<!--[\s\S]*?-->/g, (m) => {
    morceaux.push(m);
    return `\u0001${morceaux.length - 1}\u0001`;
  });
  for (const e of fragments) {
    const avant = h;
    h = h.replace(new RegExp(`(>\\s*)${echapper(e.fr).replace(/ /g, '\\s+')}(\\s*<)`, 'g'), (_, a: string, b: string) => a + t(e) + b);
    h = h.replace(new RegExp(`(\\s(?:alt|title|aria-label|placeholder|data-copie|data-echec|content)=")${echapper(e.fr)}(")`, 'g'), (_, a: string, b: string) => a + t(e) + b);
    if (h !== avant) servies.add(e);
  }
  h = h.replace(/\u0001(\d+)\u0001/g, (_, i: string) => {
    let m = morceaux[Number(i)]!;
    if (!/type="application\/ld\+json"/.test(m)) return m;
    for (const e of fragments) {
      if (!m.includes(`"${e.fr}"`)) continue;
      // Une valeur de `@type` (« Question », « Answer ») est un mot de schema.org : elle ne se traduit jamais (le
      // portugais en avait fait « Pergunta » sur 39 pages jusqu'au 2026-12-17, relecture du lot A).
      const avant = m;
      m = m.replace(new RegExp(`("@type":\\s*)?"${echapper(e.fr)}"`, 'g'), (tout, type?: string) => (type ? tout : `"${t(e)}"`));
      if (m !== avant) servies.add(e);
    }
    return m;
  });

  // 3. La langue et les adresses
  h = h.replace('<html lang="fr">', `<html lang="${cible.lang}">`);
  h = h.replace('<meta property="og:locale" content="fr_FR">', `<meta property="og:locale" content="${cible.locale}">\n<meta property="og:locale:alternate" content="fr_FR">`);
  const versEn = (chemin: string): string | null => {
    const [, page, suite] = /^([^?#]*)([?#].*)?$/.exec(chemin)!;
    const v = cible.jumelles[page!] ?? cible.repli?.[page!];
    return v ? v + (suite ?? '') : null;
  };
  h = h.replace(/href="(\/[^"]*)"/g, (tout, c: string) => { const v = versEn(c); return v ? `href="${v}"` : tout; });
  h = h.replace(new RegExp(`${echapper(ORIGINE)}(\\/[^"\\s<]*)`, 'g'), (tout, c: string) => { const v = versEn(c); return v ? ORIGINE + v : tout; });
  h = h.replace(/https:\/\/console\.messagingme\.app\/[^"\s<]*/g, (u) => (/[?&]lang=/.test(u) ? u
    : u.replace(/^([^#]*)(#.*)?$/, (_, a: string, b?: string) => `${a}${a.includes('?') ? '&' : '?'}lang=${cible.cle}${b ?? ''}`)));
  // Un chemin relatif se lit depuis la page : sous /en/, il viserait un fichier qui n'existe pas. On le rend absolu.
  const absolu = (c: string): string => {
    if (!c || /^([a-z][a-z0-9+.-]*:|\/|#|\{)/i.test(c)) return c;
    const u = new URL(c, ORIGINE + fr);
    return u.pathname + u.search + u.hash;
  };
  h = h.replace(/\s(src|href|poster|data-vertical|data-affiche-verticale)="([^"]*)"/g, (_, a: string, c: string) => ` ${a}="${absolu(c)}"`);
  h = h.replace(/\ssrcset="([^"]*)"/g, (_, v: string) => ` srcset="${v.split(',').map((p) => p.trim().replace(/^\S+/, absolu)).join(', ')}"`);
  h = h.replace(/url\((['"]?)([^)'"]+)\1\)/g, (_, q: string, c: string) => `url(${q}${absolu(c)}${q})`);
  // Une image ou un film qui a sa version anglaise (`<nom>-en.<ext>`, `<nom>-en-9x16.<ext>`, à côté de la française) la
  // prend, sans le `?v=` de la française ; les autres restent français. Un sous-dossier compte aussi (`/img/aide/<fiche>/`,
  // `/img/partage/`) : la page Inbox partagée montre les captures des fiches d'aide, qui ont leur version anglaise.
  h = h.replace(/\/(films|img)\/([\w/-]+?)(-9x16)?\.(mp4|webp|png|jpg)(\?v=\w+)?(?=["')\s,])/g,
    (tout, dossier: string, nom: string, vertical: string | undefined, ext: string, version: string | undefined) => {
      const anglais = `${dossier}/${nom}-en${vertical ?? ''}.${ext}`;
      if (!existsSync(SITE + anglais)) return tout;
      // Une française versionnée par empreinte (`?v=<hex>`, `versionnee`) : l'anglaise garde la sienne, sinon une capture
      // refaite resterait en cache sur la page traduite. Un `?v=` en chiffres (posé à la main) tombe, comme avant.
      return version && !/^\?v=\d+$/.test(version) ? versionnee(`/${anglais}`) : `/${anglais}`;
    });
  // Une capture d'aide sans version `-en` montrerait un écran en français : la page traduite s'en passe, comme l'anglaise du
  // centre d'aide (`captureExiste`, `./aide.ts`).
  h = h.replace(/(<div class="aide-etape)("[^\n]*?)<a class="aide-capture" href="[^"]*\/etape-\d+(?:-console)?\.webp[^\n]*?<\/a>(<\/div>)/g, '$1 sans-capture$2$3');
  // La langue que le JSON-LD déclare, pour la page comme pour ses films.
  // Le JSON-LD écrit à la main est parfois compact (`"inLanguage":"fr-FR"`) : l'espace est gardé tel quel.
  h = h.replace(/"inLanguage":(\s*)"fr-FR"/g, (_, espace: string) => `"inLanguage":${espace}"${cible.inLanguage}"`);

  // 4. hreflang, réciproque dans toutes les langues : `pageAvecEntete` y lit les jumelles des drapeaux
  h = h.replace(/<link rel="alternate" hreflang="[^"]*" href="[^"]*">\n?/g, '');
  h = h.replace(/(<link rel="canonical" href="[^"]*">)/, `$1\n${blocHreflang(fr)}`);

  if (cible.finition) h = cible.finition(h);

  // Ce qui a encore l'air français dans le corps, avant d'y remettre l'en-tête et le pied
  // La ligne de retour vers messagingme.fr est réécrite par `pageAvecEntete`, dans la langue de la page : hors du contrôle.
  const nu = h.replace(/<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<!--[\s\S]*?-->|<nav class="cadre retour-site"[\s\S]*?<\/nav>/g, '');
  const francais = (s: string): boolean => cible.francais.test([...FRANCAIS_VOULU, ...(cible.voulu ?? [])].reduce((t, nom) => t.split(nom).join(' '), s.replace(/&[a-z]+;/g, ' ')));
  const restes = new Set<string>();
  for (const [, t] of nu.matchAll(/>([^<>]+)</g)) {
    const texte = t!.replace(/\s+/g, ' ').trim();
    if (texte && francais(texte)) restes.add(texte);
  }
  // `data-progression` et `data-fin` : le compteur du tunnel, que site.js écrit (2026-12-17, resté en français en portugais).
  for (const [, v] of nu.matchAll(/\s(?:alt|title|aria-label|placeholder|content|data-progression|data-fin)="([^"]*)"/g)) {
    if (/\s/.test(v!) && francais(v!)) restes.add(v!);
  }

  h = h.replace('\u0002E\u0002', () => entete).replace('\u0002P\u0002', () => pied).replace('\u0002T\u0002', () => tableau);
  return {
    html: pageAvecEntete(h, `${en.slice(1)}index.html`),
    servies,
    restes: [...restes],
  };
}

function main(): void {
  const site = SITE;
  const entrees = dictionnaires();
  const servies = new Set<Entree>();
  let reecrites = 0;
  for (const fr of GENEREES) {
    const t = pageAnglaise(readFileSync(`${site}${fr.slice(1)}index.html`, 'utf8'), fr, entrees);
    const sortie = `${site}${JUMELLES[fr]!.slice(1)}index.html`;
    let avant = '';
    try { avant = readFileSync(sortie, 'utf8'); } catch { /* page neuve */ }
    if (t.html !== avant) { mkdirSync(dirname(sortie), { recursive: true }); writeFileSync(sortie, t.html); reecrites++; }
    t.servies.forEach((e) => servies.add(e));
    for (const r of t.restes) console.log(`${fr} : reste en français : ${r}`);
  }
  const mortes = entrees.filter((e) => !servies.has(e));
  for (const e of mortes) console.log(`entrée qui ne sert plus : ${'fr' in e ? e.fr : e.contexte}`);
  console.log(`${GENEREES.length} pages générées, ${reecrites} réécrites`);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main();
