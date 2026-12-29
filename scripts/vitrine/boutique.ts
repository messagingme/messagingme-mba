// scripts/vitrine/boutique.ts
// Les pages « boutique » de la rubrique Solutions (la première : Boutiques Shopify, 2026-10-24), dans les deux langues,
// depuis `boutique-textes.ts`, écrites par `npm run vitrine:cas` avec les autres pages de la rubrique.
// L'ordre de la page est celui de Julien (2026-12-04) : vendre d'abord (« Augmentez vos ventes », ce que nous faisons),
// le pilotage par MCP dans Claude Code ensuite, puis « Comment commencer ? » en deux solutions dépliables, chacune avec
// son bouton « Démarrer », et le bouton « Démo ». « Démarrer » mène au tunnel du numéro (`tunnel.ts`, `#numero`), le même
// que celui du bouton « Démarrer » de l'en-tête, gardé sur la page parce que sa demande à coller parle de la boutique ;
// depuis une solution, l'offre y arrive déjà choisie (`?offre=`, lu par `site.js`).
import { ACCUEIL, fichierDe, fil, page } from './cas';
import type { Langue } from './cas-textes';
import { insecables } from './guide-meta';
import { versionnee } from './images';
import { etiquetteDOffre } from './offres-outils';
import { TEXTES_BOUTIQUES, type Carte, type Solution, type TexteBoutique } from './boutique-textes';
import { sectionTunnel } from './tunnel';
import { ENTREES, type EntreeVitrine } from '../../web/lib/registre-vitrine';

const ORIGINE = 'https://app.messagingme.fr';
const CONSOLE = 'https://console.messagingme.app';
const TARIFS: Readonly<Record<Langue, string>> = { fr: '/tarifs/', en: '/en/pricing/' };
const PAGE_CSM: Readonly<Record<Langue, string>> = { fr: '/fonctionnalites/csm-virtuel/', en: '/en/features/virtual-csm/' };
/**
 * Le bouton « Démo » : le formulaire de contact, son message pré-rempli « démo Shopify de 15 minutes » (`site.js`,
 * `DEMOS`). Julien a choisi le 2026-12-04 une page de réservation de 15 minutes : son adresse remplacera celle-ci,
 * ici seulement.
 */
export const DEMO_SHOPIFY: Readonly<Record<Langue, string>> = { fr: '/contact/?demo=shopify#formulaire', en: '/en/contact/?demo=shopify#formulaire' };
/**
 * « Démarrer » : le tunnel de la page ; depuis une solution, avec son offre déjà choisie, par l'adresse entière de la page
 * (un chemin relatif sous `/en/` est refusé par `tests/vitrine-langues.test.ts`).
 */
export const demarrer = (adresse: string, offre?: Solution['offre']): string => (offre ? `${adresse}?offre=${offre}#numero` : '#numero');
/** La documentation publique du serveur MCP, dans la console (publique depuis le 2026-09-25). */
const DOC_MCP: Readonly<Record<Langue, string>> = { fr: `${CONSOLE}/developers/mcp`, en: `${CONSOLE}/developers/mcp?lang=en` };
/** Le texte brut d'un fragment : sans balises ni entités, pour une méta ou un JSON-LD. */
const brut = (h: string): string => h.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const fleche = '<svg class="ic" aria-hidden="true"><use href="#i-fleche"/></svg>';
const deux = (l: readonly [string, string]) => `${l[0]} <span class="sec-accent">${l[1]}</span>`;

function telephone(t: TexteBoutique['telephone']): string[] {
  const bulle = (b: TexteBoutique['telephone']['bulles'][number]) => `            <li class="bulle ${b.envoye ? 'envoye' : 'recu'}"><p>${b.texte}${b.pied ? `<span class="bt-pied">${b.pied}</span>` : ''}<span class="heure">${b.heure}${b.envoye ? ' <svg class="ic" aria-hidden="true"><use href="#i-coches"/></svg>' : ''}</span></p>${b.bouton ? `<span class="ia-wa-boutons"><span>${b.bouton}</span></span>` : ''}</li>`;
  return [
    `    <figure class="bt-tel" role="img" aria-label="${t.aria}">`,
    '      <div class="tel tel-wa">',
    '        <i class="btn b1"></i><i class="btn b2"></i><i class="btn b3"></i><i class="btn b4"></i>',
    '        <div class="ecran">',
    '          <div class="ios" aria-hidden="true"><span>18:14</span><span class="ilot"></span><span class="etat"><svg class="ic"><use href="#i-signal"/></svg><svg class="ic"><use href="#i-wifi"/></svg><svg class="ic pile"><use href="#i-pile"/></svg></span></div>',
    `          <div class="wa-tete" aria-hidden="true"><svg class="ic"><use href="#i-caret-left"/></svg><span class="avatar">VB</span><span class="qui"><strong>${t.boutique}</strong><small>${t.compte}</small></span></div>`,
    '          <ol class="wa-fil" aria-hidden="true">',
    `            <li class="jour">${t.jour}</li>`,
    ...t.bulles.map(bulle),
    '          </ol>',
    '          <div class="saisie" aria-hidden="true"><svg class="ic"><use href="#i-plus"/></svg><span class="champ"></span><svg class="ic"><use href="#i-camera"/></svg><svg class="ic"><use href="#i-micro"/></svg></div>',
    '        </div>',
    '      </div>',
    '    </figure>',
  ];
}

const icone = (nom: string) => `<span class="bt-ic"><svg class="ic" aria-hidden="true"><use href="#${nom}"/></svg></span>`;

/** Une carte de « Ce que nous faisons » ; celle qui n'existe qu'en Pro porte son étiquette (`bt-payante`). */
const carte = (langue: Langue) => (c: Carte) => c.pro
  ? `        <li class="bt-payante"><div class="bt-carte-tete">${icone(c.icone)}${etiquetteDOffre('pro', langue)}</div><h3>${c.titre}</h3><p>${c.texte}</p></li>`
  : `        <li>${icone(c.icone)}<h3>${c.titre}</h3><p>${c.texte}</p></li>`;

/**
 * La vraie capture du volet Shopify du mini CRM, celle de l'étape 10 de la fiche d'aide « Brancher ma boutique
 * Shopify » (`npm run aide:captures`) : refaite là-bas, elle change ici à la génération suivante (`versionnee`).
 */
const CAPTURE_SEGMENTS: Readonly<Record<Langue, string>> = {
  fr: '/img/aide/brancher-ma-boutique-shopify/etape-10.webp', en: '/img/aide/brancher-ma-boutique-shopify/etape-10-en.webp',
};

/** Les segments : ceux importés de Shopify, ceux créés ici, la capture du volet ; l'étiquette de l'offre qui les ouvre. */
const segments = (t: TexteBoutique, langue: Langue): string[] => {
  const s = t.segments;
  const coche = '<svg class="ic" aria-hidden="true"><use href="#i-check"/></svg>';
  return [
    '  <section class="f-bloc" id="segments">',
    '    <div class="cadre">',
    `      <p class="f-surtitre">${s.surtitre}</p>`,
    `      <h2 class="f-titre">${deux(s.titre)}</h2>`,
    `      <p class="f-texte">${s.texte}</p>`,
    '      <div class="bt-segments">',
    '        <div>',
    `          <h3>${s.importes.titre}</h3>`,
    '          <ul class="bt-importes">',
    ...s.importes.liste.map((x) => `            <li>${coche}${x}</li>`),
    '          </ul>',
    '        </div>',
    '        <div>',
    `          <h3>${s.crees.titre}</h3>`,
    '          <ul class="bt-criteres">',
    ...s.crees.liste.map((x) => `            <li>${x}</li>`),
    '          </ul>',
    '        </div>',
    '      </div>',
    `      <p class="bt-note">${etiquetteDOffre('pro', langue)} ${s.note}</p>`,
    // En pleine largeur : à côté des listes, l'écran de la console ne se lisait pas.
    `      <figure class="bt-segments-capture"><span class="bt-fenetre"><img src="${versionnee(CAPTURE_SEGMENTS[langue])}" alt="${s.capture}" width="1280" height="800" loading="lazy"></span></figure>`,
    '    </div>',
    '  </section>',
  ];
};

/** Les deux boutons de la page : « Démarrer » (le tunnel) et « Démo ». */
const appels = (t: TexteBoutique, langue: Langue, retrait: string): string[] => [
  `${retrait}<div class="appels">`,
  `${retrait}  <a class="bouton bouton-plein" href="${demarrer('')}">${t.demarrer}</a>`,
  `${retrait}  <a class="bouton bouton-trait" href="${DEMO_SHOPIFY[langue]}">${t.demo}</a>`,
  `${retrait}</div>`,
];

/**
 * Une solution de « Comment commencer ? » : son nom et son prix toujours visibles, ce qu'elle contient replié dessous (un
 * `<details>`, qui se lit sans script), son bouton « Démarrer » en bas. Une ligne par élément : un test lit les phrases
 * ligne par ligne (« l'agent IA n'est jamais dit gratuit »).
 */
const solution = (t: TexteBoutique, adresse: string) => (s: Solution): string[] => [
  '        <li>',
  `          <p class="bt-solution-num">${s.numero}</p>`,
  `          <h3>${s.nom}</h3>`,
  `          <p class="bt-montant"><strong>${s.prix}</strong><span>${s.detail}</span></p>`,
  '          <details class="bt-dedans">',
  `            <summary>${t.commencer.dedans}</summary>`,
  ...(s.intro ? [`            <p>${s.intro}</p>`] : []),
  '            <ul>',
  ...s.liste.map((x) => `              <li>${x}</li>`),
  '            </ul>',
  '          </details>',
  `          <a class="bouton bouton-plein" href="${demarrer(adresse, s.offre)}">${t.demarrer}</a>`,
  '        </li>',
];

function mainBoutique(t: TexteBoutique, langue: Langue, adresse: string): string {
  const m = t.mcp;
  const c = t.commencer;
  const f = `/films/${m.film.nom}${langue === 'fr' ? '' : '-en'}`;
  return [
    '<main>',
    '  <section class="cadre f-une bt-une">',
    '    <div>',
    `      <h1><span class="f-surtitre"><svg class="ic" aria-hidden="true"><use href="#${t.icone}"/></svg>${t.surtitre}</span> ${deux(t.h1)}</h1>`,
    `      <p class="chapeau">${t.chapeau}</p>`,
    ...appels(t, langue, '      '),
    // La phrase d'abord, le logo ensuite : « se branche à votre boutique [Shopify] », jamais un logo en sujet, qui ferait badge.
    `      <p class="bt-compat"><span>${t.compat}</span><span class="bt-compat-logo"><img class="logo-shopify" src="/img/logos/shopify-noir.svg" width="105" height="30" alt="Shopify"></span></p>`,
    '    </div>',
    ...telephone(t.telephone),
    '  </section>',
    '',
    '  <section class="f-bloc bande-claire" id="ventes">',
    '    <div class="cadre">',
    `      <p class="f-surtitre">${t.ventes.surtitre}</p>`,
    `      <h2 class="f-titre">${deux(t.ventes.titre)}</h2>`,
    '      <ul class="bt-cartes">',
    ...t.ventes.cartes.map(carte(langue)),
    '      </ul>',
    '    </div>',
    '  </section>',
    '',
    ...segments(t, langue),
    '',
    '  <section class="f-bloc f-film" id="claude">',
    '    <div class="cadre">',
    `      <p class="f-surtitre">${m.surtitre}</p>`,
    `      <h2 class="f-titre">${deux(m.titre)}</h2>`,
    `      <p class="f-texte">${m.texte}</p>`,
    '      <ul class="bt-exemples">',
    ...m.exemples.map((x) => `        <li>${x}</li>`),
    '      </ul>',
    `      <video class="f-video" src="${f}.mp4?v=1" poster="${f}.webp?v=1" data-vertical="${f}-9x16.mp4?v=1" data-affiche-verticale="${f}-9x16.webp?v=1" width="1280" height="720" controls muted playsinline preload="none" aria-label="${m.film.aria}"></video>`,
    `      <p class="bt-note"><a href="${DOC_MCP[langue]}" rel="noopener">${m.doc}</a> ${fleche}</p>`,
    '    </div>',
    '  </section>',
    '',
    '  <section class="f-bloc" id="csm">',
    '    <div class="cadre agences-duo">',
    '      <div>',
    `        <p class="f-surtitre">${t.csm.surtitre}</p>`,
    `        <h2 class="f-titre">${deux(t.csm.titre)}</h2>`,
    `        <p class="f-texte">${t.csm.texte}</p>`,
    `        <div class="appels"><a class="bouton bouton-texte" href="${PAGE_CSM[langue]}">${t.csm.lien} ${fleche}</a></div>`,
    '      </div>',
    '      <ul class="csm-phrases">',
    ...t.csm.phrases.map((x) => `        <li>${x}</li>`),
    '      </ul>',
    '    </div>',
    '  </section>',
    '',
    '  <section class="f-bloc bande-claire" id="commencer">',
    '    <div class="cadre">',
    `      <p class="f-surtitre">${c.surtitre}</p>`,
    `      <h2 class="f-titre">${deux(c.titre)}</h2>`,
    '      <ul class="bt-prix bt-solutions" data-prix>',
    ...c.solutions.flatMap(solution(t, adresse)),
    '      </ul>',
    '      <div class="appels">',
    `        <a class="bouton bouton-trait" href="${DEMO_SHOPIFY[langue]}">${t.demo}</a>`,
    '      </div>',
    `      <p class="bt-note">${c.note} <a href="${TARIFS[langue]}">${c.tarifs}</a></p>`,
    '    </div>',
    '  </section>',
    '',
    ...sectionTunnel(langue, 'shopify'),
    '',
    '  <section class="f-bloc tarifs-faq-bloc" id="faq">',
    '    <div class="cadre">',
    `      <h2 class="f-titre">${t.faq.titre}.</h2>`,
    '      <div class="dev-faq" data-prix>',
    ...t.faq.questions.map((q) => `        <details id="${q.id}"><summary>${q.q}</summary><p>${q.r}</p></details>`),
    '      </div>',
    '    </div>',
    '  </section>',
    '',
    '  <section class="f-appel">',
    '    <div class="cadre">',
    `      <h2 class="f-titre">${t.appel.titre}</h2>`,
    `      <p class="f-texte" data-prix>${t.appel.texte}</p>`,
    ...appels(t, langue, '      '),
    '    </div>',
    '  </section>',
    '</main>',
  ].join('\n');
}

function pageBoutique(e: EntreeVitrine, langue: Langue): { chemin: string; contenu: string } {
  const brute = TEXTES_BOUTIQUES[e.cle]?.[langue];
  if (!brute) throw new Error(`${e.cle} : boutique en ligne sans ses textes (scripts/vitrine/boutique-textes.ts)`);
  const p = langue === 'fr' ? e.fr : e.en;
  const autre = langue === 'fr' ? e.en : e.fr;
  // En français, la ponctuation haute et les guillemets gardent leur espace insécable.
  const html = mainBoutique(brute, langue, p.adresse);
  const main = langue === 'fr' ? insecables(html) : html;
  const film = brute.mcp.film;
  const affiche = `/films/${film.nom}${langue === 'fr' ? '' : '-en'}`;
  const ld = {
    '@context': 'https://schema.org',
    '@graph': [
      fil(langue, [ACCUEIL[langue], [p.titre, p.adresse]]),
      {
        '@type': 'VideoObject', name: film.aria, description: brut(film.texte),
        thumbnailUrl: `${ORIGINE}${affiche}.webp`, contentUrl: `${ORIGINE}${affiche}.mp4`, uploadDate: film.publie, duration: film.duree,
        inLanguage: langue === 'fr' ? 'fr-FR' : 'en-US', publisher: { '@id': 'https://www.messagingme.fr/#organisation' },
      },
      {
        '@type': 'FAQPage', inLanguage: langue === 'fr' ? 'fr-FR' : 'en-US',
        mainEntity: brute.faq.questions.map((q) => ({ '@type': 'Question', name: brut(q.q), acceptedAnswer: { '@type': 'Answer', text: brut(q.r) } })),
      },
    ],
  };
  return {
    chemin: fichierDe(p.adresse),
    contenu: page(langue, {
      adresse: p.adresse, jumelle: autre.adresse, titre: brute.titre, description: brut(brute.description), ldJson: ld,
      affiche: `${affiche}.webp?v=1`,
    }, main,
      `Page « ${e.fr.titre} », GÉNÉRÉE par npm run vitrine:cas depuis scripts/vitrine/boutique-textes.ts : ne pas modifier à la main.`),
  };
}

/** Les pages boutique EN LIGNE au registre, dans les deux langues. */
export function pagesBoutiques(): Array<{ chemin: string; contenu: string }> {
  return ENTREES.filter((e) => e.enLigne && e.nature === 'boutique').flatMap((e) => (['fr', 'en'] as const).map((l) => pageBoutique(e, l)));
}
