// scripts/vitrine/fenetres-tunnel.ts
// Ce que la console MONTRE à côté des questions du tunnel, et que la vitrine ne montrait pas (Julien, 2026-12-30 : « le
// tunnel du site n'est pas exactement le même que dans la console, on ne voit pas l'image du téléphone ») : l'iPhone de
// « Utilisez-vous l'application WhatsApp Business ? » et ses quatre fenêtres d'explication.
//
// 🔴 Aucun mot n'est écrit ici : ils viennent tous de `web/lib/questions-numero.ts`, que la console affiche. Seul le dessin
// est repris (`MaquettesTelephone.tsx`, `FenetresExplication.tsx`), en HTML : retouché là-bas, il se retouche ici.
import { dateDeLaGrille, GRILLE_META_FRANCE, prixEnEuros } from '../../web/lib/grille-meta';
import { AIDE_COMPTE_META_BUSINESS, AIDE_PAYER_META } from '../../web/lib/partage/aide-connexion';
import {
  BULLE_WHATSAPP_BUSINESS, FENETRE_COMPTE_META, FENETRE_NOM, FENETRE_PAIEMENT, IPHONE_WHATSAPP_BUSINESS, MAGASINS_APPLICATION,
} from '../../web/lib/questions-numero';
import type { Langue } from './cas-textes';
import { dimensionsWebp, versionnee } from './images';
import { LOGOS_ASSISTANTS } from './logos-assistants';
import { lienHtml, type Fenetre } from './tunnel-textes';

const LOGO_APPLICATION = '/img/logos/whatsapp-business.png';
const CAPTURE_COMPTE = '/img/demarrer/compte-meta-business.webp';
const POLICE = 'font-family="system-ui, sans-serif"';
const icone = (nom: string, classe = 'ic'): string => `<svg class="${classe}" aria-hidden="true"><use href="#${nom}"/></svg>`;

/** Les icônes neutres de l'écran d'accueil : des couleurs d'applications, sans marque. */
const NEUTRES = ['#f2c14e', '#7aa6e8', '#e8836f', '#9ad1a6', '#b79ae8', '#f0a6c8', '#8fd3e8', '#c9c9cf', '#f5b971', '#a3b8f0', '#e6d98c', '#94a3b8'];

/** Le châssis d'un iPhone (titane, îlot, heure) autour d'un écran de 180 sur 380, dans un `<svg>` de 200 sur 400. */
const chassis = (fond: string, encre: string, ecran: string): string => [
  '<rect x="1" y="1" width="198" height="398" rx="36" fill="#9a9a9f"/><rect x="4" y="4" width="192" height="392" rx="33" fill="#1c1c1e"/>',
  `<rect x="10" y="10" width="180" height="380" rx="28" fill="${fond}"/>${ecran}<rect x="72" y="18" width="56" height="16" rx="8" fill="#000"/>`,
  `<text x="34" y="31" font-size="11" font-weight="600" fill="${encre}" ${POLICE}>9:41</text>`,
].join('');

/** L'iPhone : WhatsApp barrée, WhatsApp Business entourée, et laquelle est la bonne, en deux lignes dessous. */
export function iphone(langue: Langue): string {
  const t = IPHONE_WHATSAPP_BUSINESS;
  const T = 34;
  const cellule = (i: number) => ({ x: 19 + (i % 4) * 42, y: 58 + Math.floor(i / 4) * 58 });
  const [wa, wab] = [cellule(4), cellule(6)];
  const trait = (x1: number, x2: number) => `<line x1="${x1}" y1="${wa.y - 4}" x2="${x2}" y2="${wa.y + T + 4}" stroke="#e03131" stroke-width="4.5" stroke-linecap="round"/>`;
  const nom = (p: { x: number; y: number }, mot: string, gras: string) =>
    `<text x="${p.x + T / 2}" y="${p.y + T + 11}" font-size="8" text-anchor="middle" fill="#fff"${gras} ${POLICE}>${mot}</text>`;
  const ecran = [
    ...NEUTRES.map((c, i) => {
      const p = cellule([0, 1, 2, 3, 5, 7, 8, 9, 10, 11, 12, 13][i]!);
      return `<rect x="${p.x}" y="${p.y}" width="${T}" height="${T}" rx="8" fill="${c}" opacity="0.9"/>`;
    }),
    `<rect x="${wa.x}" y="${wa.y}" width="${T}" height="${T}" rx="8" fill="#25d366"/>`,
    `<svg x="${wa.x}" y="${wa.y}" width="${T}" height="${T}" viewBox="${LOGOS_ASSISTANTS.whatsapp.viewBox}">${LOGOS_ASSISTANTS.whatsapp.corps}</svg>`,
    trait(wa.x - 4, wa.x + T + 4), trait(wa.x + T + 4, wa.x - 4), nom(wa, 'WhatsApp', ''),
    `<circle class="bt-iphone-anneau" cx="${wab.x + T / 2}" cy="${wab.y + T / 2}" r="25" fill="none" stroke="#ffd43b" stroke-width="3.5"/>`,
    `<image href="${LOGO_APPLICATION}" x="${wab.x}" y="${wab.y}" width="${T}" height="${T}"/>`, nom(wab, 'WA Business', ' font-weight="700"'),
    '<rect x="76" y="376" width="48" height="4" rx="2" fill="#fff" opacity="0.8"/>',
  ].join('');
  return [
    `<figure class="bt-iphone"><svg viewBox="0 0 200 400" role="img" aria-label="${t.alt[langue]}">`,
    '<defs><linearGradient id="fond-iphone" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3b5bdb"/><stop offset="1" stop-color="#9c36b5"/></linearGradient></defs>',
    `${chassis('url(#fond-iphone)', '#fff', ecran)}</svg>`,
    `<figcaption><span class="bt-plus">${icone('i-check')}${t.oui[langue]}</span><span class="bt-moins">${icone('i-x')}${t.non[langue]}</span></figcaption></figure>`,
  ].join('');
}

/** La liste des conversations de WhatsApp vue par un client : la première porte `nom`, les autres sont floues. */
const conversations = (langue: Langue, titre: string, nom: string): string => {
  const floues = [0, 1, 2, 3, 4].map((i) => `<g opacity="0.45"><circle cx="34" cy="${150 + i * 46}" r="13" fill="#dfe6e9"/><rect x="53" y="${140 + i * 46}" width="${80 - (i % 3) * 12}" height="8" rx="4" fill="#cfd8dc"/><rect x="53" y="${154 + i * 46}" width="${104 - (i % 2) * 20}" height="6" rx="3" fill="#e5eaec"/></g>`).join('');
  const ecran = [
    `<text x="24" y="66" font-size="17" font-weight="700" fill="#111" ${POLICE}>${langue === 'fr' ? 'Discussions' : 'Chats'}</text>`,
    `<circle cx="34" cy="100" r="13" fill="#dfe6e9"/><text x="53" y="97" font-size="11" font-weight="700" fill="#111" ${POLICE}>${nom}</text>`,
    `<text x="53" y="111" font-size="8" fill="#667781" ${POLICE}>${FENETRE_NOM.message[langue]}</text>`,
    `<text x="184" y="90" font-size="7" text-anchor="end" fill="#25d366" ${POLICE}>9:40</text><circle cx="178" cy="107" r="5.5" fill="#25d366"/><text x="178" y="109.5" font-size="7" text-anchor="middle" fill="#fff" ${POLICE}>1</text>${floues}`,
  ].join('');
  return `<figure class="bt-fen-tel"><figcaption>${titre}</figcaption><svg viewBox="0 0 200 400" role="img" aria-label="${titre}, ${nom}">${chassis('#ffffff', '#111', ecran)}</svg></figure>`;
};

/** Les quatre fenêtres : leur titre, puis leur contenu, ligne par ligne. Le lien de la fiche s'ouvre dans un autre onglet. */
const CONTENUS: Readonly<Record<Fenetre, (l: Langue) => { titre: string; corps: readonly string[] }>> = {
  paiement: (l) => {
    const F = FENETRE_PAIEMENT;
    const prix = (c: keyof typeof GRILLE_META_FRANCE.prix) => prixEnEuros(GRILLE_META_FRANCE.prix[c], l);
    return { titre: F.titre[l], corps: [
      `<p>${F.tete[l]}</p>`,
      `<p class="bt-fen-inter">${F.premier[l]}</p>`,
      `<ul class="bt-fen-prix">${F.categories.map((c) => `<li><strong>${c.nom[l]}</strong><small>${c.exemples[l]}</small><b>${prix(c.cle)}</b></li>`).join('')}</ul>`,
      `<p class="bt-fen-inter">${F.reponse[l]}</p>`,
      `<p class="bt-fen-franchise">${F.franchise[l].replace('{prix}', prix('service'))}</p>`,
      `<p>${F.sansCarte[l]}</p>`,
      `<p>${F.ligne[l]}</p>`,
      `<p class="bt-fen-pied"><small>${F.date[l].replace('{date}', dateDeLaGrille(GRILLE_META_FRANCE.enVigueurLe, l))}</small><a href="${new URL(AIDE_PAYER_META[l]).pathname}" target="_blank" rel="noopener">${F.lien[l]}</a></p>`,
    ] };
  },
  compte: (l) => {
    const F = FENETRE_COMPTE_META;
    const { largeur, hauteur } = dimensionsWebp(CAPTURE_COMPTE);
    return { titre: F.titre[l], corps: [
      // Un rond sur le nom du compte, une flèche sur son menu, en pourcentages de l'image : ils suivent sa taille.
      `<div class="bt-fen-capture"><img src="${versionnee(CAPTURE_COMPTE)}" alt="${F.alt[l]}" width="${largeur}" height="${hauteur}" loading="lazy" decoding="async"><span class="bt-fen-rond" aria-hidden="true"></span><span class="bt-fen-fleche" aria-hidden="true">${icone('i-fleche')}</span></div>`,
      `<ul class="bt-fen-lignes">${F.lignes.map((x) => `<li class="bt-plus">${icone('i-check')}<span>${x[l]}</span></li>`).join('')}</ul>`,
      `<p><a href="${new URL(AIDE_COMPTE_META_BUSINESS[l]).pathname}" target="_blank" rel="noopener">${F.lien[l]}</a></p>`,
    ] };
  },
  nom: (l) => ({ titre: FENETRE_NOM.titre[l], corps: [
    `<div class="bt-fen-tels">${conversations(l, FENETRE_NOM.application[l], FENETRE_NOM.numero)}${conversations(l, FENETRE_NOM.api[l], FENETRE_NOM.nom)}</div>`,
    `<p class="bt-fen-legende">${FENETRE_NOM.legende[l]}</p>`,
  ] }),
  'whatsapp-business': (l) => ({ titre: BULLE_WHATSAPP_BUSINESS.terme[l], corps: [
    `<p class="bt-fen-logo"><img src="${LOGO_APPLICATION}" alt="" width="52" height="52" loading="lazy"><span>${BULLE_WHATSAPP_BUSINESS.texte[l]}</span></p>`,
    `<p class="bt-liens">${MAGASINS_APPLICATION.map((m) => lienHtml({ libelle: m.libelle[l], href: m.href })).join('')}</p>`,
  ] }),
};

/**
 * Les fenêtres, posées après le tunnel : `site.js` les ouvre (`data-fenetre`), leur croix les ferme sans script. Elles
 * restent HORS du tunnel, donc hors de `data-prix` : les prix de Meta sont ceux de la France, en euros, pour tous.
 */
export const fenetres = (langue: Langue, fermer: string): string[] => (Object.keys(CONTENUS) as Fenetre[]).flatMap((cle) => {
  const { titre, corps } = CONTENUS[cle](langue);
  return [
    `      <dialog class="bt-fen" id="fenetre-${cle}" aria-labelledby="fenetre-${cle}-titre">`,
    `        <form method="dialog"><button class="bt-fen-fermer" aria-label="${fermer}">${icone('i-x')}</button></form>`,
    `        <p class="bt-fen-titre" id="fenetre-${cle}-titre">${titre}</p>`,
    ...corps.map((c) => `        ${c}`),
    '      </dialog>',
  ];
});
