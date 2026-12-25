import type { PositionWidget } from '../../web/lib/partage/widgets';
import { CSS, DEPART, enJson, FONCTIONS_BULLE, textesServis } from '../widgets/script';

/**
 * LA BULLE QUI OUVRE LE CHAT SUR LE SITE MÊME, servie par la même balise que celle de WhatsApp (`src/http/widget-public.ts`), avec
 * les mêmes règles : la page est celle du client, une liste explicite de champs, tout entre comme une donnée (`src/widgets/script.ts`).
 *
 * Le panneau est une page à nous, dans un cadre (`src/http/chat-site.ts`) créé au premier clic, ou caché dès la page chargée pour qui
 * a déjà parlé. La bulle l'ouvre, le ferme, montre qu'un message attend, et garde le jeton du visiteur dans le stockage du SITE :
 * Safari efface celui d'un cadre tiers dès qu'on le ferme.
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

/** Une fois ouvert, combien de temps attendre que le panneau dise « prêt » : un site qui interdit les cadres étrangers n'en dit rien. */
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
  '.cadre[hidden],.etiquette[hidden],.pastille[hidden],.ouverte .etiquette,.ouverte>.badge{display:none}',
  '.bulle{position:relative}',
  '.pastille{position:absolute;top:-4px;right:-4px;box-sizing:border-box;min-width:20px;height:20px;padding:0 5px;border-radius:10px;background:#dc2626;color:#fff;font-size:12px;font-weight:600;line-height:20px;text-align:center}',
  '.apercu{border-radius:16px}',
  '.apercu span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere}',
  '.annonce{position:absolute;width:1px;height:1px;margin:0;overflow:hidden;clip-path:inset(50%)}',
  '@media (max-width:640px){.cadre{position:fixed;z-index:1;top:0;left:0;width:100%;height:100%;max-width:none;max-height:none;border-radius:0;box-shadow:none}}',
].join('');

/**
 * - Rien ne se range avant le premier message : c'est le panneau qui rend un jeton, et l'état « ouvert » ne se retient qu'avec lui.
 * - 🔴 Le panneau n'est cru que s'il parle depuis NOTRE adresse et depuis NOTRE cadre ; le jeton ne part que vers elle.
 * - Un stockage refusé par le navigateur : le jeton vit le temps de la page.
 * - Un autre onglet vient d'ouvrir la conversation : son jeton arrive par l'événement \`storage\`, et ce panneau la rejoint au lieu
 *   d'en ouvrir une seconde.
 * - 🔴 Qui n'a jamais écrit ne charge rien : le panneau ne veille, caché, que pour qui a un jeton, et après la page du client.
 * - Au panneau, le chemin de la page, jamais ce qui suit « ? » : un site y met des jetons et des adresses.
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
  function dire(m) {
    if (!pret) return;
    m.page = window.location.pathname;
    cadre.contentWindow.postMessage(m, ORIGINE);
  }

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
  function encadrer() {
    cadre = document.createElement('iframe');
    cadre.className = 'cadre';
    cadre.title = T.titre;
    cadre.hidden = !ouvert;
    cadre.src = D.page;
    zone.appendChild(cadre);
  }
  function veiller(j) {
    if (ouvert || !j) return;
    if (cadre === null) encadrer();
    else dire({ mm: 'veiller', jeton: j });
  }
  function annoncer(combien, texte) {
    var rien = combien === 0;
    pastille.hidden = apercu.hidden = rien;
    if (etiquette) etiquette.hidden = !rien;
    pastille.textContent = rien ? '' : combien > 9 ? '9+' : String(combien);
    debut.textContent = texte;
    if (annonce.textContent !== texte) annonce.textContent = texte;
    ligne.setAttribute('aria-label', rien ? T.ouvrir : T.ouvrir + '. ' + texte);
  }
  function montrer(oui) {
    ouvert = oui;
    if (oui && cadre === null) encadrer();
    if (oui && !pret && attente === null) attente = window.setTimeout(secourir, ${DELAI_DU_CADRE_MS});
    if (oui) annoncer(0, '');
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
  var apercu = document.createElement('span');
  apercu.className = 'etiquette apercu';
  var debut = document.createElement('span');
  apercu.appendChild(debut);
  ligne.appendChild(apercu);
  var bulle = document.createElement('span');
  bulle.className = 'bulle';
  bulle.style.backgroundColor = D.couleur;
  bulle.appendChild(icone());
  var pastille = document.createElement('span');
  pastille.className = 'pastille';
  bulle.appendChild(pastille);
  ligne.appendChild(bulle);
  ligne.addEventListener('click', function () { geste = true; montrer(!ouvert); });
  boite.appendChild(ligne);
  var annonce = document.createElement('p');
  annonce.className = 'annonce';
  annonce.setAttribute('role', 'status');
  boite.appendChild(annonce);
  annoncer(0, '');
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
      else veiller(jeton());
    } else if (e.data.mm === 'jeton' && typeof e.data.jeton === 'string') {
      memoire = e.data.jeton;
      ranger('localStorage', D.cle, memoire);
      if (ouvert) ranger('sessionStorage', D.cle, '1');
    } else if (e.data.mm === 'oublier') {
      memoire = null;
      ranger('localStorage', D.cle, null);
      annoncer(0, '');
    } else if (e.data.mm === 'nonvus') {
      var n = e.data.combien, t = e.data.texte;
      if (!ouvert && typeof n === 'number' && n >= 0 && typeof t === 'string') annoncer(n, n > 0 ? t : '');
    } else if (e.data.mm === 'page') dire({ mm: 'page' });
    else if (e.data.mm === 'fermer') montrer(false);
  });
  window.addEventListener('storage', function (e) {
    if (e.key !== D.cle || !e.newValue) return;
    if (ouvert) dire({ mm: 'ouvrir', jeton: e.newValue });
    else veiller(e.newValue);
  });

  document.body.appendChild(hote);
  if (lire('sessionStorage', D.cle) && jeton()) montrer(true);
  else if (document.readyState === 'complete') veiller(jeton());
  else window.addEventListener('load', function () { veiller(jeton()); });
}
${DEPART}`;
