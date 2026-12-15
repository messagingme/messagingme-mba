// site/outils/lien-whatsapp.js
// L'outil gratuit « lien, QR code et bulle WhatsApp » (/outils/lien-whatsapp/ et sa jumelle anglaise).
//
// Tout se calcule dans le navigateur : aucun appel réseau, rien ne quitte la page. Le QR code est encodé ici (mode
// octet, correction M), d'après l'algorithme public de Nayuki (MIT) ; `tests/vitrine-outil-lien.test.ts` le compare
// module par module à la bibliothèque `qrcode` du dépôt. Les textes visibles sont dans la page (le dictionnaire
// anglais les traduit), jamais dans ce fichier.
(function () {
  'use strict';

  // ---- Le QR code -------------------------------------------------------------------------------------------------
  // Correction M : octets de correction par bloc et nombre de blocs, par version (1 à 40).
  var ECC = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28];
  var BLOCS = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49];

  function modulesBruts(v) {
    var r = (16 * v + 128) * v + 64;
    if (v >= 2) {
      var n = Math.floor(v / 7) + 2;
      r -= (25 * n - 10) * n - 55;
      if (v >= 7) r -= 36;
    }
    return r;
  }
  function octetsDeDonnees(v) { return Math.floor(modulesBruts(v) / 8) - ECC[v] * BLOCS[v]; }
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

  /** La matrice du QR code de `texte` (UTF-8, mode octet, correction M) : un tableau de lignes de booléens. */
  function qrMatrice(texte, masqueImpose) {
    var octets = Array.prototype.slice.call(new TextEncoder().encode(texte));
    var v = 1;
    for (; ; v++) {
      if (v > 40) throw new Error('texte trop long pour un QR code');
      var compte = v <= 9 ? 8 : 16;
      if (octets.length < (1 << compte) && 4 + compte + 8 * octets.length <= octetsDeDonnees(v) * 8) break;
    }
    var bits = [];
    var ajouter = function (val, n) { for (var i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
    ajouter(4, 4);
    ajouter(octets.length, v <= 9 ? 8 : 16);
    octets.forEach(function (b) { ajouter(b, 8); });
    var capacite = octetsDeDonnees(v) * 8;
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
    var nb = BLOCS[v], ecc = ECC[v], brut = Math.floor(modulesBruts(v) / 8);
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
      var dat = (0 << 3) | masque, r = dat; // correction M : 00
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
    return { version: v, masque: meilleur, modules: m };
  }

  /** Le QR code en SVG, avec sa marge blanche de quatre modules. */
  function qrSvg(matrice) {
    var t = matrice.length, d = [];
    for (var y = 0; y < t; y++) for (var x = 0; x < t; x++) if (matrice[y][x]) d.push('M' + (x + 4) + ',' + (y + 4) + 'h1v1h-1z');
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + (t + 8) + ' ' + (t + 8) + '" shape-rendering="crispEdges">'
      + '<rect width="100%" height="100%" fill="#fff"/><path fill="#000" d="' + d.join('') + '"/></svg>';
  }

  // ---- Le numéro et le lien ---------------------------------------------------------------------------------------
  /**
   * Le numéro au format international, chiffres seuls, ou null s'il ne peut pas en être un. « +33 6 12… » et
   * « 0033 6 12… » gardent leur indicatif ; « 06 12… », un seul zéro devant, se lit comme un numéro français.
   */
  function numeroInternational(saisie) {
    var s = String(saisie).trim(), chiffres = s.replace(/\D/g, '');
    if (/^\+/.test(s)) { /* déjà international */ }
    else if (/^00/.test(chiffres)) chiffres = chiffres.slice(2);
    else if (/^0[1-9]/.test(chiffres)) chiffres = '33' + chiffres.slice(1);
    return /^[1-9]\d{7,14}$/.test(chiffres) ? chiffres : null;
  }
  function lienWhatsApp(numero, message) {
    var texte = String(message || '').trim();
    return 'https://wa.me/' + numero + (texte ? '?text=' + encodeURIComponent(texte) : '');
  }

  var ICONE = 'M187.58,144.84l-32-16a8,8,0,0,0-8,.5l-14.69,9.8a40.55,40.55,0,0,1-16-16l9.8-14.69a8,8,0,0,0,.5-8l-16-32A8,8,0,0,0,104,64a40,40,0,0,0-40,40,88.1,88.1,0,0,0,88,88,40,40,0,0,0,40-40A8,8,0,0,0,187.58,144.84ZM152,176a72.08,72.08,0,0,1-72-72A24,24,0,0,1,99.29,80.46l11.48,23L101,118a8,8,0,0,0-.73,7.51,56.47,56.47,0,0,0,30.15,30.15A8,8,0,0,0,138,155l14.61-9.74,23,11.48A24,24,0,0,1,152,176ZM128,24A104,104,0,0,0,36.18,176.88L24.83,210.93a16,16,0,0,0,20.24,20.24l34.05-11.35A104,104,0,1,0,128,24Zm0,192a87.87,87.87,0,0,1-44.06-11.81,8,8,0,0,0-6.54-.67L40,216,52.47,178.6a8,8,0,0,0-.66-6.54A88,88,0,1,1,128,216Z';
  var echapperAttr = function (s) { return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'); };

  /** Le code de la bulle à coller avant `</body>` : un lien rond, fixe, en bas à droite, sans script ni dépendance. */
  function codeBulle(lien, libelle) {
    return '<a href="' + echapperAttr(lien) + '" target="_blank" rel="noopener" aria-label="' + echapperAttr(libelle) + '"'
      + ' style="position:fixed;right:20px;bottom:20px;z-index:2147483000;width:60px;height:60px;border-radius:50%;'
      + 'background:#25D366;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 14px rgba(0,0,0,.25)">'
      + '<svg width="34" height="34" viewBox="0 0 256 256" fill="#fff" aria-hidden="true"><path d="' + ICONE + '"/></svg></a>';
  }

  var outils = { qrMatrice: qrMatrice, qrSvg: qrSvg, numeroInternational: numeroInternational, lienWhatsApp: lienWhatsApp, codeBulle: codeBulle };
  if (typeof module === 'object' && module.exports) { module.exports = outils; return; }

  // ---- La page ----------------------------------------------------------------------------------------------------
  var racine = document.querySelector('[data-outil-lien]');
  if (!racine) return;
  var $ = function (nom) { return racine.querySelector('[data-o="' + nom + '"]'); };
  var champNumero = $('numero'), champMessage = $('message'), erreur = $('erreur'), resultat = $('resultat');
  var sortieLien = $('lien'), ouvrir = $('ouvrir'), qr = $('qr'), sortieCode = $('code'), apercu = $('apercu-bulle');
  var svgCourant = '';

  function majour() {
    var brut = champNumero.value.trim(), numero = numeroInternational(brut);
    erreur.hidden = !brut || !!numero;
    champNumero.setAttribute('aria-invalid', brut && !numero ? 'true' : 'false');
    resultat.classList.toggle('outil-attente', !numero);
    var lien = lienWhatsApp(numero || '33612345678', champMessage.value);
    sortieLien.textContent = lien;
    ouvrir.href = lien;
    svgCourant = qrSvg(qrMatrice(lien).modules);
    qr.innerHTML = svgCourant;
    sortieCode.textContent = codeBulle(lien, apercu.getAttribute('aria-label'));
    apercu.href = lien;
  }

  function telecharger(nom, url) {
    var a = document.createElement('a');
    a.href = url; a.download = nom;
    document.body.appendChild(a); a.click(); a.remove();
  }

  racine.addEventListener('input', majour);
  racine.addEventListener('click', function (e) {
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
