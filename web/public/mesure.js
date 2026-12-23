// LE CADRE DE LA MESURE (plan docs/superpowers/plans/2026-12-22-mesure-des-inscriptions.md) : Google Analytics 4 et le pixel
// de Meta tournent ICI, dans une page vide montée par `components/MesureEntree.tsx`, jamais dans la console. L'adresse des
// vraies pages porte des secrets (le jeton d'un lien d'inscription, une demande d'autorisation) que les deux outils
// enverraient tels quels ; et un script chargé dans la console suivrait la personne jusque dans ses conversations. Le cadre
// retiré, tout s'arrête.
// 🔴 Rien ne part sans l'accord, relu ici dans le navigateur, usage par usage, jamais dans l'adresse du cadre.
// Les identifiants sont ceux de la vitrine (`site/site.js`) : `tests/mesure-entree.test.ts` les compare.
(function () {
  var PIXEL = '430064039366684', GA = 'G-F4KVJ1Z8MR';
  var CLE = 'mm-consentement', ETAPES = 'mm-etapes', DUREE = 183 * 864e5;
  var PAGES = {
    '/login': 'InscriptionVue', '/signup': 'InscriptionVue', '/signup/confirm': 'InscriptionVue',
    '/autoriser': 'InscriptionVue', '/connecter-whatsapp': 'ConnexionNumeroVue',
    '/brancher': 'ConnexionNumeroVue'
  };
  var NOMS = ['lien_demande', 'inscription', 'numero_connecte'];
  // L'étape que Meta reçoit d'ici : l'adresse laissée, compte pas encore créé. Les deux autres partent du serveur.
  var META = { lien_demande: 'Lead' };
  // Ouvert seul, hors de la console : rien.
  if (window.parent === window) return;
  var p = new URLSearchParams(location.search), page = p.get('page');
  if (!Object.prototype.hasOwnProperty.call(PAGES, page)) return;
  var choix = null;
  try {
    var c = JSON.parse(localStorage.getItem(CLE) || 'null');
    if (c && Date.now() - Date.parse(c.le) < DUREE) choix = c;
  } catch (e) {}
  if (!choix) return;
  var charger = function (src) {
    var s = document.createElement('script');
    s.async = true; s.src = src;
    document.head.appendChild(s);
  };

  if (choix.pub === true) {
    // Les identifiants du clic sur la vitrine, posés avant le pixel pour qu'il reconnaisse le même visiteur.
    ['fbc', 'fbp'].forEach(function (n) {
      var v = p.get(n) || '';
      if (v.length > 500 || !/^fb\.[0-9]+\.[0-9]+\.[A-Za-z0-9_.-]+$/.test(v)) return;
      var domaine = /(^|\.)messagingme\.app$/.test(location.hostname) ? '; domain=.messagingme.app' : '';
      document.cookie = '_' + n + '=' + v + '; path=/; max-age=7776000; SameSite=Lax; Secure' + domaine;
    });
    var f = window.fbq = function () { if (f.callMethod) f.callMethod.apply(f, arguments); else f.queue.push(arguments); };
    window._fbq = f;
    f.push = f; f.loaded = true; f.version = '2.0'; f.queue = [];
    charger('https://connect.facebook.net/en_US/fbevents.js');
    f('init', PIXEL);
    f('track', 'PageView');
    f('trackCustom', PAGES[page], { page: page });
  }

  var gtag = null;
  if (choix.mesure === true) {
    gtag = function () { (window.dataLayer = window.dataLayer || []).push(arguments); };
    var campagne = p.get('campagne') || '';
    gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
    // `_gl`, que la vitrine a mis dans le lien : la même visite, d'un domaine à l'autre.
    gtag('set', 'linker', { accept_incoming: true });
    gtag('js', new Date());
    gtag('config', GA, {
      allow_google_signals: false, allow_ad_personalization_signals: false,
      page_location: location.origin + page + (campagne ? '?' + campagne : ''),
      page_title: 'Console ' + page, page_referrer: p.get('referent') || ''
    });
    charger('https://www.googletagmanager.com/gtag/js?id=' + GA);
  }

  // Chaque étape attend dans l'onglet. Elle part une fois chez Meta (`meta`, noté dans la file ; `eventID` : le même événement s'il
  // repartait), et quitte la file quand GA4 l'a prise : si le cadre part avant, celui de la page suivante la renvoie.
  var parties = {};
  var lireFile = function () { try { return JSON.parse(sessionStorage.getItem(ETAPES) || '[]'); } catch (e) { return []; } };
  var ecrireFile = function (file) { try { sessionStorage.setItem(ETAPES, JSON.stringify(file)); } catch (e) {} };
  var vider = function () {
    var file = lireFile();
    var neuves = file.filter(function (e) { return e && NOMS.indexOf(e.nom) >= 0 && !parties[e.id]; });
    neuves.forEach(function (e) {
      parties[e.id] = true;
      if (choix.pub !== true || !META[e.nom] || e.meta) return;
      e.meta = true;
      window.fbq('track', META[e.nom], {}, { eventID: String(e.id) });
    });
    // Sans GA4, rien ne reste à attendre. Écrite AVANT lui : sa réponse retire l'étape de cette file.
    ecrireFile(gtag ? file : []);
    if (gtag) neuves.forEach(function (e) {
      var details = { event_callback: function () { ecrireFile(lireFile().filter(function (x) { return x.id !== e.id; })); } };
      Object.keys(e.details || {}).forEach(function (k) { details[k] = String(e.details[k]); });
      gtag('event', e.nom, details);
    });
  };
  vider();
  window.addEventListener('message', function (m) {
    if (m.source === window.parent && m.origin === location.origin && m.data === ETAPES) vider();
  });
})();
