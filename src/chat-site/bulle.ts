import type { PositionWidget } from '../../web/lib/partage/widgets';
import { CSS, DEPART, enJson, FONCTIONS_BULLE, textesServis } from '../widgets/script';

/**
 * LA BULLE QUI OUVRE LE CHAT SUR LE SITE MÊME, servie par la même balise que celle de WhatsApp (`src/http/widget-public.ts`), avec
 * les mêmes règles : la page est celle du client, une liste explicite de champs, tout entre comme une donnée (`src/widgets/script.ts`).
 *
 * Le panneau est une page à nous, dans un cadre créé au premier clic (`src/http/chat-site.ts`). La bulle ne fait que trois choses :
 * l'ouvrir, le fermer, et garder le jeton du visiteur dans le stockage du SITE. Safari efface celui d'un cadre tiers dès qu'on le ferme.
 */
export interface BulleDuChat {
  /** L'adresse du panneau. */
  page: string;
  /** La clé sous laquelle le jeton du visiteur se range : une par espace (`cleDeStockage`). */
  cle: string;
  /** Le secours d'un site qui interdit les cadres étrangers ; `null` : le client ne propose pas WhatsApp, ou n'a pas de numéro. */
  lien: string | null;
  svgQr: string | null;
  couleur: string;
  position: PositionWidget;
  libelle: string | null;
  avatarUrl: string | null;
  badge: string | null;
}

const textes = (badge: string | null) => {
  const { fr, en } = textesServis(badge);
  return {
    fr: { ...fr, ouvrir: 'Ouvrir le chat', titre: 'Chat', indisponible: 'Le chat est momentanément indisponible' },
    en: { ...en, ouvrir: 'Open the chat', titre: 'Chat', indisponible: 'The chat is temporarily unavailable' },
  };
};

/** Combien de temps attendre que le panneau dise « prêt » : un site qui interdit les cadres étrangers n'en dit rien. */
const DELAI_DU_CADRE_MS = 8000;

export function construireBulleDuChat(b: BulleDuChat): string {
  const donnees = {
    page: b.page, cle: b.cle, lien: b.lien, qr: b.svgQr, couleur: b.couleur, position: b.position, libelle: b.libelle, avatar: b.avatarUrl, badge: b.badge !== null,
  };
  return `(function () {\n'use strict';\nvar D = ${enJson(donnees)};\nvar TEXTES = ${enJson(textes(b.badge))};\n${CORPS}})();\n`;
}

/** Au téléphone, le panneau prend tout l'écran : il porte lui-même son bouton de fermeture. */
const CSS_DU_CHAT = CSS + [
  'button.ligne{border:0;padding:0;background:none;font:inherit;text-align:left}',
  '.cadre{display:block;width:380px;height:600px;max-width:calc(100vw - 40px);max-height:calc(100vh - 120px);border:0;border-radius:16px;background:#fff;box-shadow:0 8px 40px rgba(0,0,0,.25)}',
  '.cadre[hidden],.ouverte .etiquette,.ouverte>.badge{display:none}',
  '@media (max-width:640px){.cadre{position:fixed;top:0;left:0;width:100%;height:100%;max-width:none;max-height:none;border-radius:0;box-shadow:none}}',
].join('');

/**
 * - Rien ne se range avant le premier message : c'est le panneau qui rend un jeton, et l'état « ouvert » ne se retient qu'avec lui.
 * - 🔴 Le panneau n'est cru que s'il parle depuis NOTRE adresse et depuis NOTRE cadre ; le jeton ne part que vers elle.
 * - Un stockage refusé par le navigateur : le jeton vit le temps de la page.
 * - Un autre onglet vient d'ouvrir la conversation : son jeton arrive par l'événement \`storage\`, et ce panneau la rejoint au lieu
 *   d'en ouvrir une seconde.
 */
const CORPS = `var CSS = ${JSON.stringify(CSS_DU_CHAT)};
${FONCTIONS_BULLE}function monter() {
  if (!document.body || typeof document.body.attachShadow !== 'function') return;
  var T = TEXTES[langue()];
  var coin = Object.prototype.hasOwnProperty.call(COINS, D.position) ? COINS[D.position] : COINS.bas_droite;
  var ORIGINE = new URL(D.page).origin;
  var cadre = null, pret = false, ouvert = false, attente = null, memoire = null, geste = false;
  function lire(magasin, cle) { try { return window[magasin].getItem(cle); } catch (e) { return null; } }
  function ranger(magasin, cle, valeur) {
    try { if (valeur === null) window[magasin].removeItem(cle); else window[magasin].setItem(cle, valeur); } catch (e) { /* refusé : la page s'en souvient */ }
  }
  function jeton() { return lire('localStorage', D.cle) || memoire; }
  function dire(m) { if (pret) cadre.contentWindow.postMessage(m, ORIGINE); }

  var hote = document.createElement('div');
  hote.style.position = 'fixed';
  hote.style.zIndex = '2147483000';
  hote.style.setProperty('display', 'block', 'important');
  hote.style.setProperty(coin[0], '20px');
  hote.style.setProperty(coin[1], '20px');
  var racine = hote.attachShadow({ mode: 'closed' });
  var style = document.createElement('style');
  style.textContent = CSS;
  racine.appendChild(style);
  var boite = document.createElement('div');
  var classe = 'boite' + (coin[0] === 'top' ? ' haut' : '') + (coin[1] === 'left' ? ' gauche' : '');
  boite.className = classe;
  racine.appendChild(boite);
  var zone = document.createElement('div');
  boite.appendChild(zone);
  var secours = document.createElement('div');
  secours.className = 'panneau';
  secours.hidden = true;
  zone.appendChild(secours);

  function secourir() {
    cadre.remove();
    var titre = document.createElement('p');
    titre.className = 'titre';
    titre.textContent = D.lien === null ? T.indisponible : (D.qr === null || tactile() ? '' : T.scanner);
    secours.appendChild(titre);
    if (D.lien !== null) {
      if (D.qr !== null && !tactile()) {
        var qr = document.createElement('img');
        qr.className = 'qr';
        qr.alt = T.qr;
        qr.src = 'data:image/svg+xml,' + encodeURIComponent(D.qr);
        secours.appendChild(qr);
      }
      var web = document.createElement('a');
      web.className = 'web';
      versOnglet(web, D.lien);
      web.textContent = tactile() ? T.discuter : T.ordinateur;
      secours.appendChild(web);
    }
    cadre = secours;
    cadre.hidden = !ouvert;
  }
  function montrer(oui) {
    ouvert = oui;
    if (oui && cadre === null) {
      cadre = document.createElement('iframe');
      cadre.className = 'cadre';
      cadre.title = T.titre;
      cadre.src = D.page;
      zone.appendChild(cadre);
      attente = window.setTimeout(secourir, ${DELAI_DU_CADRE_MS});
    }
    cadre.hidden = !oui;
    boite.className = oui ? classe + ' ouverte' : classe;
    ligne.setAttribute('aria-expanded', oui ? 'true' : 'false');
    dire(oui ? { mm: 'ouvrir', jeton: jeton(), geste: geste } : { mm: 'fermer' });
    if (!oui) ligne.focus();
    ranger('sessionStorage', D.cle, oui && jeton() ? '1' : null);
  }

  var ligne = document.createElement('button');
  ligne.type = 'button';
  ligne.className = 'ligne';
  ligne.setAttribute('aria-label', T.ouvrir);
  ligne.setAttribute('aria-expanded', 'false');
  if (D.libelle !== null || D.avatar !== null) {
    var etiquette = document.createElement('span');
    etiquette.className = 'etiquette';
    if (D.avatar !== null) {
      var avatar = document.createElement('img');
      avatar.className = 'avatar';
      avatar.alt = '';
      avatar.src = D.avatar;
      etiquette.appendChild(avatar);
    }
    if (D.libelle !== null) {
      var texte = document.createElement('span');
      texte.textContent = D.libelle;
      etiquette.appendChild(texte);
    }
    ligne.appendChild(etiquette);
  }
  var bulle = document.createElement('span');
  bulle.className = 'bulle';
  bulle.style.backgroundColor = D.couleur;
  bulle.appendChild(icone());
  ligne.appendChild(bulle);
  ligne.addEventListener('click', function () { geste = true; montrer(!ouvert); });
  boite.appendChild(ligne);
  if (D.badge) {
    var badge = document.createElement('p');
    badge.className = 'badge';
    badge.textContent = T.badge;
    boite.appendChild(badge);
  }

  window.addEventListener('message', function (e) {
    if (cadre === null || cadre === secours || e.source !== cadre.contentWindow || e.origin !== ORIGINE || !e.data) return;
    if (e.data.mm === 'pret') {
      pret = true;
      window.clearTimeout(attente);
      if (ouvert) dire({ mm: 'ouvrir', jeton: jeton(), geste: geste });
    } else if (e.data.mm === 'jeton' && typeof e.data.jeton === 'string') {
      memoire = e.data.jeton;
      ranger('localStorage', D.cle, memoire);
      ranger('sessionStorage', D.cle, '1');
    } else if (e.data.mm === 'oublier') {
      memoire = null;
      ranger('localStorage', D.cle, null);
    } else if (e.data.mm === 'fermer') montrer(false);
  });
  window.addEventListener('storage', function (e) {
    if (e.key === D.cle && e.newValue && ouvert) dire({ mm: 'ouvrir', jeton: e.newValue });
  });

  document.body.appendChild(hote);
  if (lire('sessionStorage', D.cle) && jeton()) montrer(true);
}
${DEPART}`;
