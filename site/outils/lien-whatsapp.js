// site/outils/lien-whatsapp.js
// L'outil gratuit « lien, QR code et bulle WhatsApp » (/outils/lien-whatsapp/ et sa jumelle anglaise).
//
// Tout se calcule dans le navigateur : aucun appel réseau, rien ne quitte la page. Le QR code est encodé ici (mode
// octet, correction L, M, Q ou H), d'après l'algorithme public de Nayuki (MIT) ; `tests/vitrine-outil-lien.test.ts` le compare
// module par module à la bibliothèque `qrcode` du dépôt. Les textes visibles sont dans la page (le dictionnaire
// anglais les traduit), jamais dans ce fichier.
(function () {
  'use strict';

  // ---- Le QR code -------------------------------------------------------------------------------------------------
  // Par niveau de correction : octets de correction par bloc et nombre de blocs, par version (1 à 40), et les deux bits
  // du niveau dans l'information de format. M par défaut ; H (30 % des mots récupérables) quand un logo cache le centre.
  var NIVEAUX = {
    L: { format: 1,
      ecc: [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
      blocs: [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25] },
    M: { format: 0,
      ecc: [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
      blocs: [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49] },
    Q: { format: 3,
      ecc: [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
      blocs: [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68] },
    H: { format: 2,
      ecc: [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
      blocs: [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81] },
  };

  function modulesBruts(v) {
    var r = (16 * v + 128) * v + 64;
    if (v >= 2) {
      var n = Math.floor(v / 7) + 2;
      r -= (25 * n - 10) * n - 55;
      if (v >= 7) r -= 36;
    }
    return r;
  }
  function octetsDeDonnees(v, n) { return Math.floor(modulesBruts(v) / 8) - n.ecc[v] * n.blocs[v]; }
  function bit(x, i) { return ((x >>> i) & 1) !== 0; }

  function mulGF(x, y) {
    var z = 0;
    for (var i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11d);
      z ^= ((y >>> i) & 1) * x;
    }
    return z;
  }
  function diviseurRS(degre) {
    var r = [];
    for (var i = 0; i < degre - 1; i++) r.push(0);
    r.push(1);
    var racine = 1;
    for (i = 0; i < degre; i++) {
      for (var j = 0; j < r.length; j++) {
        r[j] = mulGF(r[j], racine);
        if (j + 1 < r.length) r[j] ^= r[j + 1];
      }
      racine = mulGF(racine, 0x02);
    }
    return r;
  }
  function resteRS(donnees, diviseur) {
    var r = diviseur.map(function () { return 0; });
    donnees.forEach(function (b) {
      var f = b ^ r.shift();
      r.push(0);
      diviseur.forEach(function (c, i) { r[i] ^= mulGF(c, f); });
    });
    return r;
  }

  /**
   * La matrice du QR code de `texte` (UTF-8, mode octet) : un tableau de lignes de booléens. `niveau` est la correction
   * d'erreur, `L`, `M` (le défaut), `Q` ou `H`.
   */
  function qrMatrice(texte, masqueImpose, niveau) {
    var nv = NIVEAUX[niveau || 'M'];
    if (!nv) throw new Error('niveau de correction inconnu');
    var octets = Array.prototype.slice.call(new TextEncoder().encode(texte));
    var v = 1;
    for (; ; v++) {
      if (v > 40) throw new Error('texte trop long pour un QR code');
      var compte = v <= 9 ? 8 : 16;
      if (octets.length < (1 << compte) && 4 + compte + 8 * octets.length <= octetsDeDonnees(v, nv) * 8) break;
    }
    var bits = [];
    var ajouter = function (val, n) { for (var i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
    ajouter(4, 4);
    ajouter(octets.length, v <= 9 ? 8 : 16);
    octets.forEach(function (b) { ajouter(b, 8); });
    var capacite = octetsDeDonnees(v, nv) * 8;
    ajouter(0, Math.min(4, capacite - bits.length));
    ajouter(0, (8 - bits.length % 8) % 8);
    for (var bourrage = 0xec; bits.length < capacite; bourrage ^= 0xec ^ 0x11) ajouter(bourrage, 8);
    var donnees = [];
    for (var i = 0; i < bits.length; i += 8) {
      var o = 0;
      for (var j = 0; j < 8; j++) o = (o << 1) | bits[i + j];
      donnees.push(o);
    }

    // Les blocs, leur correction, puis l'entrelacement
    var nb = nv.blocs[v], ecc = nv.ecc[v], brut = Math.floor(modulesBruts(v) / 8);
    var courts = nb - brut % nb, longCourt = Math.floor(brut / nb), div = diviseurRS(ecc), blocs = [];
    for (i = 0, j = 0; i < nb; i++) {
      var d = donnees.slice(j, j + longCourt - ecc + (i < courts ? 0 : 1));
      j += d.length;
      var e = resteRS(d, div);
      if (i < courts) d.push(0);
      blocs.push(d.concat(e));
    }
    var mots = [];
    for (i = 0; i < blocs[0].length; i++) {
      for (j = 0; j < blocs.length; j++) if (i !== longCourt - ecc || j >= courts) mots.push(blocs[j][i]);
    }

    // La matrice et ses motifs fixes
    var taille = v * 4 + 17, m = [], fixe = [];
    for (i = 0; i < taille; i++) { m.push(new Array(taille).fill(false)); fixe.push(new Array(taille).fill(false)); }
    var poser = function (x, y, noir) { m[y][x] = noir; fixe[y][x] = true; };
    for (i = 0; i < taille; i++) { poser(6, i, i % 2 === 0); poser(i, 6, i % 2 === 0); }
    [[3, 3], [taille - 4, 3], [3, taille - 4]].forEach(function (c) {
      for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) {
        var dist = Math.max(Math.abs(dx), Math.abs(dy)), x = c[0] + dx, y = c[1] + dy;
        if (x >= 0 && x < taille && y >= 0 && y < taille) poser(x, y, dist !== 2 && dist !== 4);
      }
    });
    var alignements = [];
    if (v > 1) {
      var na = Math.floor(v / 7) + 2, pas = Math.floor((v * 8 + na * 3 + 5) / (na * 4 - 4)) * 2;
      alignements = [6];
      for (var p = taille - 7; alignements.length < na; p -= pas) alignements.splice(1, 0, p);
    }
    alignements.forEach(function (ax, a) {
      alignements.forEach(function (ay, b) {
        var dernier = alignements.length - 1;
        if ((a === 0 && b === 0) || (a === 0 && b === dernier) || (a === dernier && b === 0)) return;
        for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) poser(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      });
    });
    var format = function (masque) {
      var dat = (nv.format << 3) | masque, r = dat;
      for (var k = 0; k < 10; k++) r = (r << 1) ^ ((r >>> 9) * 0x537);
      var f = ((dat << 10) | r) ^ 0x5412;
      for (k = 0; k <= 5; k++) poser(8, k, bit(f, k));
      poser(8, 7, bit(f, 6)); poser(8, 8, bit(f, 7)); poser(7, 8, bit(f, 8));
      for (k = 9; k < 15; k++) poser(14 - k, 8, bit(f, k));
      for (k = 0; k < 8; k++) poser(taille - 1 - k, 8, bit(f, k));
      for (k = 8; k < 15; k++) poser(8, taille - 15 + k, bit(f, k));
      poser(8, taille - 8, true);
    };
    format(0);
    if (v >= 7) {
      var r = v;
      for (i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
      var vb = (v << 12) | r;
      for (i = 0; i < 18; i++) {
        var a = taille - 11 + i % 3, b = Math.floor(i / 3);
        poser(a, b, bit(vb, i)); poser(b, a, bit(vb, i));
      }
    }

    // Les données, en zigzag
    var n = 0;
    for (var droite = taille - 1; droite >= 1; droite -= 2) {
      if (droite === 6) droite = 5;
      for (var vert = 0; vert < taille; vert++) for (j = 0; j < 2; j++) {
        var x = droite - j, y = ((droite + 1) & 2) === 0 ? taille - 1 - vert : vert;
        if (!fixe[y][x] && n < mots.length * 8) { m[y][x] = bit(mots[n >>> 3], 7 - (n & 7)); n++; }
      }
    }

    var masquer = function (k) {
      for (var y = 0; y < taille; y++) for (var x = 0; x < taille; x++) {
        var inv;
        switch (k) {
          case 0: inv = (x + y) % 2 === 0; break;
          case 1: inv = y % 2 === 0; break;
          case 2: inv = x % 3 === 0; break;
          case 3: inv = (x + y) % 3 === 0; break;
          case 4: inv = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
          case 5: inv = x * y % 2 + x * y % 3 === 0; break;
          case 6: inv = (x * y % 2 + x * y % 3) % 2 === 0; break;
          default: inv = ((x + y) % 2 + x * y % 3) % 2 === 0;
        }
        if (inv && !fixe[y][x]) m[y][x] = !m[y][x];
      }
    };
    var penalite = function () {
      var total = 0, noirs = 0;
      var compter = function (h) {
        var c = h[1], coeur = c > 0 && h[2] === c && h[3] === c * 3 && h[4] === c && h[5] === c;
        return (coeur && h[0] >= c * 4 && h[6] >= c ? 1 : 0) + (coeur && h[6] >= c * 4 && h[0] >= c ? 1 : 0);
      };
      var historique = function (lg, h) { if (h[0] === 0) lg += taille; h.pop(); h.unshift(lg); };
      for (var sens = 0; sens < 2; sens++) {
        for (var a = 0; a < taille; a++) {
          var couleur = false, lg = 0, h = [0, 0, 0, 0, 0, 0, 0];
          for (var b = 0; b < taille; b++) {
            var c = sens === 0 ? m[a][b] : m[b][a];
            if (c === couleur) {
              lg++;
              if (lg === 5) total += 3; else if (lg > 5) total++;
            } else {
              historique(lg, h);
              if (!couleur) total += compter(h) * 40;
              couleur = c; lg = 1;
            }
          }
          if (couleur) { historique(lg, h); lg = 0; }
          lg += taille;
          historique(lg, h);
          total += compter(h) * 40;
        }
      }
      for (var y = 0; y < taille; y++) for (var x = 0; x < taille; x++) {
        if (m[y][x]) noirs++;
        if (y < taille - 1 && x < taille - 1) {
          var c0 = m[y][x];
          if (c0 === m[y][x + 1] && c0 === m[y + 1][x] && c0 === m[y + 1][x + 1]) total += 3;
        }
      }
      var cases = taille * taille;
      return total + (Math.ceil(Math.abs(noirs * 20 - cases * 10) / cases) - 1) * 10;
    };
    var meilleur = masqueImpose, min = Infinity;
    if (meilleur === undefined) {
      for (var k = 0; k < 8; k++) {
        masquer(k); format(k);
        var pen = penalite();
        if (pen < min) { meilleur = k; min = pen; }
        masquer(k);
      }
    }
    masquer(meilleur);
    format(meilleur);
    return { version: v, niveau: niveau || 'M', masque: meilleur, modules: m };
  }

  /** Le côté du logo, en modules : impair, un peu plus d'un cinquième du QR code, jamais moins de cinq. */
  function coteLogo(t) { var c = Math.max(5, Math.round(t * 0.22)); return c % 2 ? c : c + 1; }

  /**
   * Le QR code en SVG, avec sa marge blanche de quatre modules. `options.couleur` teinte les modules (`#rrggbb`, sinon
   * noir) ; `options.logo` pose au centre soit un symbole blanc sur un disque (`{ trace, fond }`, le tracé `d` d'un
   * symbole de 256 de côté), soit une image (`{ image }`, une adresse `data:image/…;base64,`). Sous le logo et sur un
   * module autour, aucun module n'est dessiné : ce sont des mots perdus, que la correction H (à demander à `qrMatrice`)
   * récupère. Une couleur ou une image d'une autre forme est ignorée : rien de ce que l'outil reçoit n'entre tel quel.
   */
  function qrSvg(matrice, options) {
    var o = options || {}, t = matrice.length, d = [];
    var couleur = /^#[0-9a-f]{6}$/i.test(o.couleur || '') ? o.couleur : '#000';
    var logo = o.logo && ((o.logo.trace && /^[MmLlHhVvCcSsQqTtAaZz0-9.,\s-]+$/.test(o.logo.trace))
      || (o.logo.image && /^data:image\/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(o.logo.image))) ? o.logo : null;
    var c = coteLogo(t), trou = logo ? (t - c - 2) / 2 : -1;
    for (var y = 0; y < t; y++) for (var x = 0; x < t; x++) {
      if (logo && x >= trou && x < trou + c + 2 && y >= trou && y < trou + c + 2) continue;
      if (matrice[y][x]) d.push('M' + (x + 4) + ',' + (y + 4) + 'h1v1h-1z');
    }
    var dessin = '';
    if (logo) {
      var x0 = trou + 5, centre = x0 + c / 2;
      dessin = logo.trace
        ? '<circle cx="' + centre + '" cy="' + centre + '" r="' + c / 2 + '" fill="' + (/^#[0-9a-f]{6}$/i.test(logo.fond || '') ? logo.fond : '#25D366') + '"/>'
          + '<svg x="' + (x0 + c * 0.18) + '" y="' + (x0 + c * 0.18) + '" width="' + c * 0.64 + '" height="' + c * 0.64 + '" viewBox="0 0 256 256">'
          + '<path fill="#fff" d="' + logo.trace + '"/></svg>'
        : '<image x="' + x0 + '" y="' + x0 + '" width="' + c + '" height="' + c + '" preserveAspectRatio="xMidYMid meet" href="' + logo.image + '"/>';
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + (t + 8) + ' ' + (t + 8) + '" shape-rendering="crispEdges">'
      + '<rect width="100%" height="100%" fill="#fff"/><path fill="' + couleur + '" d="' + d.join('') + '"/>' + dessin + '</svg>';
  }

  /**
   * Le contraste d'une couleur `#rrggbb` avec le blanc du fond, au sens du WCAG (de 1 à 21). Sous 4, un lecteur de QR
   * code risque de ne pas distinguer les modules : la page le dit.
   */
  function contrasteSurBlanc(hex) {
    var canal = function (i) { var v = parseInt(hex.substr(i, 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    var l = 0.2126 * canal(1) + 0.7152 * canal(3) + 0.0722 * canal(5);
    return 1.05 / (l + 0.05);
  }

  // ---- Le numéro et le lien ---------------------------------------------------------------------------------------
  /**
   * Les pays du sélecteur : leur code ISO (le nom vient d'`Intl.DisplayNames`, dans la langue de la page) et leur
   * indicatif. Europe, Maghreb, Afrique francophone, outre-mer, puis les grands pays des autres continents.
   */
  var PAYS = [['FR', '33'], ['BE', '32'], ['CH', '41'], ['LU', '352'], ['MC', '377'], ['DE', '49'], ['ES', '34'], ['IT', '39'],
    ['PT', '351'], ['GB', '44'], ['IE', '353'], ['NL', '31'], ['AT', '43'], ['PL', '48'], ['RO', '40'], ['GR', '30'], ['SE', '46'],
    ['NO', '47'], ['DK', '45'], ['FI', '358'], ['CZ', '420'], ['HU', '36'], ['BG', '359'], ['HR', '385'], ['UA', '380'],
    ['MA', '212'], ['DZ', '213'], ['TN', '216'], ['EG', '20'], ['SN', '221'], ['CI', '225'], ['CM', '237'], ['ML', '223'],
    ['BF', '226'], ['GA', '241'], ['CG', '242'], ['CD', '243'], ['MG', '261'], ['MU', '230'], ['NG', '234'], ['GH', '233'],
    ['KE', '254'], ['ZA', '27'], ['RE', '262'], ['GP', '590'], ['MQ', '596'], ['GF', '594'], ['NC', '687'], ['PF', '689'],
    ['US', '1'], ['CA', '1'], ['MX', '52'], ['BR', '55'], ['AR', '54'], ['CO', '57'], ['CL', '56'], ['PE', '51'],
    ['AE', '971'], ['SA', '966'], ['QA', '974'], ['KW', '965'], ['IL', '972'], ['LB', '961'], ['TR', '90'], ['IN', '91'],
    ['CN', '86'], ['JP', '81'], ['KR', '82'], ['SG', '65'], ['HK', '852'], ['TH', '66'], ['VN', '84'], ['ID', '62'],
    ['PH', '63'], ['AU', '61'], ['NZ', '64']];

  /**
   * Le numéro au format international, chiffres seuls, ou null s'il ne peut pas en être un. « +33 6 12… » et
   * « 0033 6 12… » gardent leur indicatif, quel que soit le pays choisi. Sinon l'`indicatif` du pays choisi (33 par
   * défaut) se pose devant : le zéro national tombe (« 06 12… » en France), sauf en Italie où il fait partie du numéro.
   * Un numéro qui commence déjà par l'indicatif et compte au moins neuf chiffres après lui (« 33612345678 ») est pris
   * tel quel : un numéro national n'a jamais cette forme assez longue. Sauf au Brésil, où un numéro national fait 10 ou
   * 11 chiffres et où l'indicatif régional 55 existe : « (55) 99123-4567 » reste national, il en faut dix après le 55.
   */
  function numeroInternational(saisie, indicatif) {
    var s = String(saisie).trim(), chiffres = s.replace(/\D/g, ''), code = String(indicatif || '33').replace(/\D/g, '');
    if (/^\+/.test(s)) { /* déjà international */ }
    else if (/^00/.test(chiffres)) chiffres = chiffres.slice(2);
    else if (/^0[1-9]/.test(chiffres)) chiffres = code + (code === '39' ? chiffres : chiffres.slice(1));
    else if (!(chiffres.indexOf(code) === 0 && chiffres.length >= code.length + (code === '55' ? 10 : 9))) chiffres = code + chiffres;
    return /^[1-9]\d{7,14}$/.test(chiffres) ? chiffres : null;
  }


  /**
   * Le pays proposé d'abord : celui de la première langue du navigateur qui en nomme un de la liste (« fr-BE »), sinon
   * celui de la page.
   */
  var PAYS_DE_LA_PAGE = { en: 'GB', pt: 'BR', es: 'ES', de: 'DE', it: 'IT', id: 'ID', tr: 'TR', ar: 'SA' };
  function paysParDefaut(langues, languePage) {
    for (var i = 0; i < (langues || []).length; i++) {
      var region = (/^[a-z]{2,3}-([A-Z]{2})\b/i.exec(langues[i]) || [])[1];
      if (region && PAYS.some(function (p) { return p[0] === region.toUpperCase(); })) return region.toUpperCase();
    }
    return PAYS_DE_LA_PAGE[(languePage || '').slice(0, 2).toLowerCase()] || 'FR';
  }
  function lienWhatsApp(numero, message) {
    var texte = String(message || '').trim();
    return 'https://wa.me/' + numero + (texte ? '?text=' + encodeURIComponent(texte) : '');
  }

  var echapperAttr = function (s) { return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'); };
  var echapperTexte = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); };

  /**
   * Le code de la bulle à coller avant `</body>`, sans script ni dépendance : un lien rond, fixe, en bas à droite, avec
   * l'icône choisie (le tracé `d` d'un symbole de 256 de côté), et sous lui la mention « Propulsé par Messaging Me »,
   * qui mène à cet outil. Le libellé et la mention viennent de la page, donc de sa langue.
   */
  function codeBulle(lien, libelle, icone, mention) {
    return '<div style="position:fixed;right:20px;bottom:20px;z-index:2147483000;display:flex;flex-direction:column;align-items:center;gap:6px">'
      + '<a href="' + echapperAttr(lien) + '" target="_blank" rel="noopener" aria-label="' + echapperAttr(libelle) + '"'
      + ' style="width:60px;height:60px;border-radius:50%;background:#25D366;display:flex;align-items:center;justify-content:center;'
      + 'box-shadow:0 4px 14px rgba(0,0,0,.25)">'
      + '<svg width="32" height="32" viewBox="0 0 256 256" fill="#fff" aria-hidden="true"><path d="' + echapperAttr(icone) + '"/></svg></a>'
      + '<a href="' + echapperAttr(mention.lien) + '" target="_blank" rel="noopener"'
      + ' style="font:500 11px/1.3 system-ui,-apple-system,\'Segoe UI\',sans-serif;color:#54656F;background:#fff;padding:3px 8px;'
      + 'border-radius:999px;box-shadow:0 1px 4px rgba(0,0,0,.15);text-decoration:none;white-space:nowrap">'
      + echapperTexte(mention.texte) + '</a></div>';
  }

  // ---- L'aperçu du téléphone --------------------------------------------------------------------------------------
  /** Le numéro tel que WhatsApp l'affiche : « +33 6 12 34 56 78 » pour un numéro français, sinon « +<chiffres> ». */
  function numeroAffiche(chiffres) {
    var fr = /^33(\d)(\d{8})$/.exec(chiffres);
    return fr ? '+33 ' + fr[1] + ' ' + fr[2].replace(/(\d\d)(?=\d)/g, '$1 ') : '+' + chiffres;
  }

  /**
   * Le message mis en forme comme WhatsApp l'affiche, en HTML : `*gras*`, `_italique_`, `~barré~`, et ```code``` dont
   * le contenu reste tel quel. Le texte est échappé AVANT toute balise : le HTML ne sort que de ces quatre règles. Comme
   * chez WhatsApp, un marqueur ne compte que collé au texte qu'il entoure et hors d'un mot (« 2*3*4 » reste tel quel).
   */
  function miseEnForme(texte) {
    var balises = { '*': 'b', '_': 'i', '~': 's' }, lettre = '0-9A-Za-zÀ-ÖØ-öø-ÿ';
    return String(texte).split(/(```[\s\S]+?```)/).map(function (morceau, i) {
      if (i % 2) return '<code>' + echapperTexte(morceau.slice(3, -3)) + '</code>';
      var html = echapperTexte(morceau);
      Object.keys(balises).forEach(function (m) {
        var e = '\\' + m;
        // Ni lettre ni chiffre de part et d'autre du marqueur : une ponctuation, un emoji ou une balise déjà posée, oui.
        html = html.replace(new RegExp('(^|[^' + lettre + '])' + e + '(\\S(?:[^' + e + '\\n]*?\\S)?)' + e + '(?![' + lettre + '])', 'g'),
          '$1<' + balises[m] + '>$2</' + balises[m] + '>');
      });
      return html;
    }).join('').replace(/\n/g, '<br>');
  }

  var outils = { qrMatrice: qrMatrice, qrSvg: qrSvg, numeroInternational: numeroInternational, lienWhatsApp: lienWhatsApp, codeBulle: codeBulle,
    numeroAffiche: numeroAffiche, miseEnForme: miseEnForme, contrasteSurBlanc: contrasteSurBlanc, PAYS: PAYS, paysParDefaut: paysParDefaut };
  if (typeof module === 'object' && module.exports) { module.exports = outils; return; }

  // ---- La page ----------------------------------------------------------------------------------------------------
  var racine = document.querySelector('[data-outil-lien]');
  if (!racine) return;
  var $ = function (nom) { return racine.querySelector('[data-o="' + nom + '"]'); };
  var champIndicatif = $('indicatif'), champNumero = $('numero'), champMessage = $('message'), erreur = $('erreur'), resultat = $('resultat');
  var sortieLien = $('lien'), ouvrir = $('ouvrir'), qr = $('qr'), sortieCode = $('code'), apercu = $('apercu-bulle');
  var iconeApercu = $('apercu-icone'), mention = $('mention'), telNumero = $('tel-numero'), telMessage = $('tel-message');
  // L'heure de la barre d'état de l'iPhone : celle du visiteur.
  $('tel-heure').textContent = new Date().toTimeString().slice(0, 5);
  var emojis = racine.querySelector('.outil-emojis');
  var champCouleur = $('qr-couleur'), blocFichier = $('qr-fichier-bloc'), champFichier = $('qr-fichier');
  var noteLogo = $('qr-note-logo'), alerteQr = $('qr-alerte'), erreurFichier = $('qr-fichier-erreur');
  var imageLogo = '';
  var TYPES_IMAGE = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];

  /** Ce qui se pose au centre du QR code : rien, le symbole WhatsApp de la page sur son vert, ou l'image choisie. */
  function logoChoisi() {
    var coche = racine.querySelector('input[name="o-logo"]:checked'), choix = coche ? coche.value : '';
    if (choix === 'whatsapp') {
      var chemin = document.querySelector('#oi-whatsapp path');
      return chemin ? { trace: chemin.getAttribute('d'), fond: '#25D366' } : null;
    }
    return choix === 'image' && imageLogo ? { image: imageLogo } : null;
  }
  var svgCourant = '';

  /**
   * Le choix de l'indicatif : un bouton (le drapeau et l'indicatif du pays choisi) qui ouvre une liste à drapeaux, les
   * pays par leur nom dans la langue de la page (`Intl.DisplayNames`), triés. Une liste maison et non un `<select>` :
   * Windows n'affiche pas les drapeaux emoji (des lettres à la place), et un `<option>` ne porte pas d'image. Les
   * drapeaux sont ceux de flag-icons (`/img/drapeaux/`, MIT), chargés à l'ouverture. Le pays du navigateur est choisi
   * d'office ; la page porte la France pour un navigateur sans script.
   */
  var langue = document.documentElement.lang || 'fr';
  // L'exemple montré tant que rien n'est tapé : un portable du pays de la page, français en français et en anglais.
  var EXEMPLES = { pt: '5511912345678', es: '34612345678', de: '4915123456789', it: '393123456789', id: '6281234567890', tr: '905321234567', ar: '966512345678' };
  var EXEMPLE = EXEMPLES[langue.slice(0, 2)] || '33612345678';
  var noms = typeof Intl === 'object' && Intl.DisplayNames ? new Intl.DisplayNames([langue], { type: 'region' }) : null;
  var liste = $('indicatif-liste'), drapeauChoisi = $('indicatif-drapeau'), codeChoisi = $('indicatif-code');
  var libelleListe = liste.getAttribute('aria-label');
  var sansAccent = function (t) { return t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); };
  var image = function (iso) { return '/img/drapeaux/' + iso.toLowerCase() + '.svg'; };
  var paysTries = PAYS.map(function (p) { return { iso: p[0], code: p[1], nom: (noms && noms.of(p[0])) || p[0] }; })
    .sort(function (a, b) { return a.nom.localeCompare(b.nom, langue); });
  paysTries.forEach(function (p) {
    var li = document.createElement('li'), img = document.createElement('img'), nom = document.createElement('span'), code = document.createElement('span');
    li.id = 'o-pays-' + p.iso;
    li.setAttribute('role', 'option');
    li.setAttribute('data-pays', p.iso);
    img.alt = ''; img.width = 24; img.height = 18; img.loading = 'lazy'; img.decoding = 'async'; img.src = image(p.iso);
    nom.textContent = p.nom;
    code.className = 'outil-pays-code';
    code.textContent = '+' + p.code;
    li.appendChild(img); li.appendChild(nom); li.appendChild(code);
    liste.appendChild(li);
  });
  var options = Array.prototype.slice.call(liste.children);

  function choisirPays(iso) {
    var p = paysTries.filter(function (x) { return x.iso === iso; })[0] || paysTries.filter(function (x) { return x.iso === 'FR'; })[0];
    champIndicatif.setAttribute('data-pays', p.iso);
    drapeauChoisi.src = image(p.iso);
    codeChoisi.textContent = '+' + p.code;
    // L'espace avant les deux-points est française : l'anglais n'en met pas.
    champIndicatif.setAttribute('aria-label', libelleListe + (langue === 'fr' ? ' : ' : ': ') + p.nom + ', +' + p.code);
    options.forEach(function (o) { o.setAttribute('aria-selected', o.getAttribute('data-pays') === p.iso ? 'true' : 'false'); });
  }
  function indicatifChoisi() {
    var p = PAYS.filter(function (x) { return x[0] === champIndicatif.getAttribute('data-pays'); })[0];
    return p ? p[1] : '33';
  }

  var actif = -1, saisie = '', minuterie = null;
  function marquer(i) {
    actif = Math.max(0, Math.min(options.length - 1, i));
    options.forEach(function (o, k) { o.classList.toggle('actif', k === actif); });
    liste.setAttribute('aria-activedescendant', options[actif].id);
    options[actif].scrollIntoView({ block: 'nearest' });
  }
  function ouvrirListe() {
    liste.hidden = false;
    champIndicatif.setAttribute('aria-expanded', 'true');
    liste.focus();
    marquer(options.map(function (o) { return o.getAttribute('data-pays'); }).indexOf(champIndicatif.getAttribute('data-pays')));
  }
  function fermerListe(rendreLeFocus) {
    if (liste.hidden) return;
    liste.hidden = true;
    champIndicatif.setAttribute('aria-expanded', 'false');
    if (rendreLeFocus) champIndicatif.focus();
  }
  function valider(i) { choisirPays(options[i].getAttribute('data-pays')); fermerListe(true); majour(); }

  champIndicatif.addEventListener('click', function () { if (liste.hidden) ouvrirListe(); else fermerListe(true); });
  champIndicatif.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); ouvrirListe(); }
  });
  liste.addEventListener('click', function (e) {
    var li = e.target.closest && e.target.closest('li[role="option"]');
    if (li) valider(options.indexOf(li));
  });
  liste.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); marquer(actif + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); marquer(actif - 1); }
    else if (e.key === 'Home') { e.preventDefault(); marquer(0); }
    else if (e.key === 'End') { e.preventDefault(); marquer(options.length - 1); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); valider(actif); }
    else if (e.key === 'Escape') { e.preventDefault(); fermerListe(true); }
    else if (e.key === 'Tab') fermerListe(false);
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // Les premières lettres d'un pays y mènent, comme dans un sélecteur natif.
      clearTimeout(minuterie);
      saisie += sansAccent(e.key);
      minuterie = setTimeout(function () { saisie = ''; }, 700);
      var trouve = paysTries.map(function (p) { return sansAccent(p.nom); }).findIndex(function (n) { return n.indexOf(saisie) === 0; });
      if (trouve >= 0) marquer(trouve);
    }
  });
  document.addEventListener('click', function (e) {
    if (!liste.hidden && !e.target.closest('.outil-pays')) fermerListe(false);
  });
  choisirPays(paysParDefaut(navigator.languages || [navigator.language], langue));

  /**
   * Remplace la sélection du message par `avant + sélection + apres`, puis relance l'aperçu. Pour une mise en forme, le
   * texte entouré reste sélectionné (vide, le curseur attend entre les deux marqueurs) ; pour un emoji, le curseur passe
   * après lui. Rien ne bouge si le message dépasserait sa longueur maximale.
   */
  function inserer(avant, apres, garderSelection) {
    var t = champMessage, debut = t.selectionStart, fin = t.selectionEnd, choisi = t.value.slice(debut, fin);
    // Les espaces d'une sélection restent dehors : WhatsApp n'applique pas « * gras * ».
    var bords = /^(\s*)([\s\S]*?)(\s*)$/.exec(choisi);
    var neuf = bords[1] + avant + bords[2] + apres + bords[3];
    if (t.value.length - choisi.length + neuf.length > t.maxLength) return;
    t.value = t.value.slice(0, debut) + neuf + t.value.slice(fin);
    var d = debut + bords[1].length + avant.length;
    t.focus();
    if (garderSelection) t.setSelectionRange(d, d + bords[2].length); else t.setSelectionRange(d + bords[2].length + apres.length, d + bords[2].length + apres.length);
    t.dispatchEvent(new Event('input', { bubbles: true }));
  }

  /** L'icône cochée : son nom (`whatsapp`, `bulle`…) et le tracé de son symbole `#oi-<nom>`, posé dans la page. */
  function iconeChoisie() {
    var coche = racine.querySelector('input[name="o-icone"]:checked');
    var nom = coche ? coche.value : 'whatsapp';
    var chemin = document.querySelector('#oi-' + nom + ' path');
    return { nom: nom, trace: chemin ? chemin.getAttribute('d') : '' };
  }

  function majour() {
    var brut = champNumero.value.trim(), numero = numeroInternational(brut, indicatifChoisi());
    erreur.hidden = !brut || !!numero;
    champNumero.setAttribute('aria-invalid', brut && !numero ? 'true' : 'false');
    resultat.classList.toggle('outil-attente', !numero);
    var lien = lienWhatsApp(numero || EXEMPLE, champMessage.value);
    sortieLien.textContent = lien;
    ouvrir.href = lien;
    var coche = racine.querySelector('input[name="o-logo"]:checked'), logo = logoChoisi();
    blocFichier.hidden = !coche || coche.value !== 'image';
    noteLogo.hidden = !logo;
    alerteQr.hidden = contrasteSurBlanc(champCouleur.value) >= 4;
    // Un logo cache des modules : la correction H les récupère. Sans logo, M garde le QR code plus simple.
    svgCourant = qrSvg(qrMatrice(lien, undefined, logo ? 'H' : 'M').modules, { couleur: champCouleur.value, logo: logo });
    qr.innerHTML = svgCourant;
    var icone = iconeChoisie();
    iconeApercu.setAttribute('href', '#oi-' + icone.nom);
    sortieCode.textContent = codeBulle(lien, apercu.getAttribute('aria-label'), icone.trace,
      { lien: mention.getAttribute('href'), texte: mention.textContent.trim() });
    apercu.href = lien;
    telNumero.textContent = numeroAffiche(numero || EXEMPLE);
    telMessage.innerHTML = miseEnForme(champMessage.value.trim());
  }

  function telecharger(nom, url) {
    var a = document.createElement('a');
    a.href = url; a.download = nom;
    document.body.appendChild(a); a.click(); a.remove();
  }

  // L'image du logo se lit ici, dans le navigateur, en adresse `data:` : elle n'est envoyée nulle part.
  champFichier.addEventListener('change', function () {
    var f = champFichier.files && champFichier.files[0];
    imageLogo = '';
    erreurFichier.hidden = true;
    if (!f) { majour(); return; }
    if (TYPES_IMAGE.indexOf(f.type) < 0 || f.size > 1024 * 1024) { erreurFichier.hidden = false; champFichier.value = ''; majour(); return; }
    var lecteur = new FileReader();
    lecteur.onload = function () { imageLogo = String(lecteur.result); majour(); };
    lecteur.readAsDataURL(f);
  });
  racine.addEventListener('input', majour);
  racine.addEventListener('change', majour);
  racine.addEventListener('click', function (e) {
    var f = e.target.closest && e.target.closest('button[data-format], button[data-emoji]');
    if (f) {
      var m = f.getAttribute('data-format');
      if (m) inserer(m, m, true);
      else { inserer('', f.getAttribute('data-emoji'), false); emojis.open = false; }
      return;
    }
    var b = e.target.closest && e.target.closest('button[data-action]');
    if (!b) return;
    var action = b.getAttribute('data-action');
    if (action === 'copier-lien' || action === 'copier-code') {
      var texte = (action === 'copier-lien' ? sortieLien : sortieCode).textContent;
      var initial = b.getAttribute('data-initial') || b.textContent;
      b.setAttribute('data-initial', initial);
      var fait = function () { b.textContent = b.getAttribute('data-copie'); setTimeout(function () { b.textContent = initial; }, 1800); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(texte).then(fait, function () {});
    } else if (action === 'svg') {
      telecharger('qr-whatsapp.svg', 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgCourant));
    } else if (action === 'png') {
      var img = new Image();
      img.onload = function () {
        var c = document.createElement('canvas');
        c.width = c.height = 1024;
        var ctx = c.getContext('2d');
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, 0, 0, 1024, 1024);
        telecharger('qr-whatsapp.png', c.toDataURL('image/png'));
      };
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgCourant);
    }
  });
  majour();
})();
