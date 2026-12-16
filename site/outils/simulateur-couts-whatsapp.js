// site/outils/simulateur-couts-whatsapp.js
// L'outil gratuit « simulateur de coûts WhatsApp » (/outils/simulateur-couts-whatsapp/ et sa jumelle anglaise).
//
// Ce que Meta facture par mois, selon le pays des destinataires et le volume de chaque catégorie de message, au tarif de
// base de sa grille en euros. La grille est une copie datée (`/outils/grille-whatsapp.json`, écrite par
// `npm run vitrine:grille`). Tout se calcule dans le navigateur ; les textes visibles sont dans la page, et les noms de
// pays viennent du navigateur (`Intl.DisplayNames`), dans la langue de la page.
(function () {
  'use strict';

  /**
   * Le taux de conversion en dollars : le taux de référence de la BCE, daté, à rafraîchir avec la grille (chaque
   * trimestre, `npm run vitrine:grille`). La conversion est une indication : Meta facture dans la devise du compte.
   */
  var USD_PAR_EUR = { taux: 1.0733, le: '2026-12-15' };

  /** Un montant en micro-euros, en euros ou en dollars (`USD`), en unités de cette devise. */
  function enDevise(microEuros, devise) { return microEuros / 1e6 * (devise === 'USD' ? USD_PAR_EUR.taux : 1); }

  /** Les réponses offertes par Meta, par numéro et par mois, avant que le service soit facturé. */
  var SERVICE_OFFERT_PAR_NUMERO = 1000;
  var CATEGORIES = ['marketing', 'utility', 'authentication', 'service'];

  /**
   * Le coût d'un mois, en micro-euros, pour un marché de la grille (`prix`). `volumes` donne le nombre de messages par
   * catégorie ; le service n'est facturé qu'au-delà des réponses offertes (1 000 par numéro) ; l'authentification prend
   * le tarif international quand il est demandé et que le marché en a un.
   */
  function calculer(prix, volumes, numeros, authInternationale) {
    var lignes = {}, total = 0;
    CATEGORIES.forEach(function (c) {
      var volume = Math.max(0, Math.floor(Number(volumes[c]) || 0));
      var unitaire = c === 'authentication' && authInternationale && prix.authentication_international !== undefined
        ? prix.authentication_international : prix[c];
      var offerts = c === 'service' ? Math.min(volume, SERVICE_OFFERT_PAR_NUMERO * Math.max(1, Math.floor(Number(numeros) || 1))) : 0;
      var cout = (volume - offerts) * unitaire;
      lignes[c] = { volume: volume, offerts: offerts, unitaire: unitaire, cout: cout };
      total += cout;
    });
    return { lignes: lignes, total: total };
  }

  /** Le marché de la grille qui facture un pays (ISO 3166) ; un pays absent va à « other », comme chez Meta. */
  function marcheDuPays(grille, pays) {
    for (var cle in grille.marches) if (grille.marches[cle].pays.indexOf(pays) >= 0) return cle;
    return 'other';
  }

  var outils = { calculer: calculer, marcheDuPays: marcheDuPays, SERVICE_OFFERT_PAR_NUMERO: SERVICE_OFFERT_PAR_NUMERO, USD_PAR_EUR: USD_PAR_EUR,
    enDevise: enDevise };
  if (typeof module === 'object' && module.exports) { module.exports = outils; return; }

  // ---- La page ----------------------------------------------------------------------------------------------------
  var racine = document.querySelector('[data-outil-couts]');
  if (!racine) return;
  var $ = function (nom) { return racine.querySelector('[data-o="' + nom + '"]'); };
  var langue = document.documentElement.lang || 'fr';
  var nombres = new Intl.NumberFormat(langue);
  var formats = {};
  /** Les deux formats d'une devise : le montant, et le prix unitaire à quatre décimales. */
  function formatsDe(devise) {
    return formats[devise] || (formats[devise] = {
      montant: new Intl.NumberFormat(langue, { style: 'currency', currency: devise }),
      unitaire: new Intl.NumberFormat(langue, { style: 'currency', currency: devise, minimumFractionDigits: 4, maximumFractionDigits: 4 }),
    });
  }
  var champPays = $('pays'), champNumeros = $('numeros'), champIntl = $('auth-intl'), blocIntl = $('bloc-auth-intl');
  var grille = null;

  function majour() {
    if (!grille) return;
    var cle = champPays.value === 'other' ? 'other' : marcheDuPays(grille, champPays.value);
    var prix = grille.marches[cle].prix;
    blocIntl.hidden = prix.authentication_international === undefined;
    var volumes = {};
    CATEGORIES.forEach(function (c) { volumes[c] = $('volume-' + c).value; });
    var r = calculer(prix, volumes, champNumeros.value, champIntl.checked && !blocIntl.hidden);
    var eur = formatsDe('EUR'), usd = formatsDe('USD');
    // Chaque prix et chaque coût en euros, et dessous en dollars : les deux à la fois, jamais l'un à la place de l'autre.
    var deux = function (el, microEuros, cle) {
      el.textContent = eur[cle].format(enDevise(microEuros, 'EUR'));
      var d = document.createElement('small');
      d.className = 'simu-usd';
      d.textContent = usd[cle].format(enDevise(microEuros, 'USD'));
      el.appendChild(d);
    };
    CATEGORIES.forEach(function (c) {
      var l = r.lignes[c];
      deux($('unitaire-' + c), l.unitaire, 'unitaire');
      deux($('cout-' + c), l.cout, 'montant');
    });
    var offerts = r.lignes.service.offerts;
    $('offerts').hidden = offerts === 0;
    $('offerts-nombre').textContent = nombres.format(offerts);
    $('total').textContent = eur.montant.format(enDevise(r.total, 'EUR'));
    $('total-usd').textContent = usd.montant.format(enDevise(r.total, 'USD'));
    var messages = CATEGORIES.reduce(function (s, c) { return s + r.lignes[c].volume; }, 0);
    var moyen = messages > 0 ? r.total / messages : 0;
    $('moyen').textContent = eur.unitaire.format(enDevise(moyen, 'EUR')) + ' (' + usd.unitaire.format(enDevise(moyen, 'USD')) + ')';
  }

  function remplirPays() {
    var noms = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames([langue], { type: 'region' }) : null;
    var pays = [];
    for (var cle in grille.marches) grille.marches[cle].pays.forEach(function (p) { pays.push({ code: p, nom: (noms && noms.of(p)) || p }); });
    pays.sort(function (a, b) { return a.nom.localeCompare(b.nom, langue); });
    var autre = champPays.querySelector('option[value="other"]');
    pays.forEach(function (p) {
      var o = document.createElement('option');
      o.value = p.code; o.textContent = p.nom;
      champPays.insertBefore(o, autre);
    });
    champPays.value = 'FR';
  }

  fetch('/outils/grille-whatsapp.json').then(function (r) { return r.json(); }).then(function (g) {
    grille = g;
    var d = new Date(g.enVigueurLe + 'T12:00:00Z');
    var date = new Intl.DateTimeFormat(langue, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d);
    // En français, le premier du mois s'écrit « 1er », ce que Intl ne fait pas.
    $('date-grille').textContent = langue === 'fr' ? date.replace(/^1 /, '1er ') : date;
    $('date-grille').setAttribute('datetime', g.enVigueurLe);
    remplirPays();
    var dateTaux = new Intl.DateTimeFormat(langue, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(USD_PAR_EUR.le + 'T12:00:00Z'));
    $('taux-date').textContent = dateTaux;
    $('taux-date').setAttribute('datetime', USD_PAR_EUR.le);
    $('taux-valeur').textContent = new Intl.NumberFormat(langue, { minimumFractionDigits: 4 }).format(USD_PAR_EUR.taux);
    racine.classList.remove('outil-attente');
    majour();
  }).catch(function () { $('erreur').hidden = false; });
  racine.addEventListener('input', majour);
  racine.addEventListener('change', majour);
})();
