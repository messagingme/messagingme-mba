// site/globe/globe.js
// Le globe des clients (/nos-clients-dans-le-monde/ et ses jumelles) : la Terre en points, le côté où il fait jour, et
// le nom de chaque pays où une entreprise a relié son numéro, planté dans le sol. On la tourne à la main.
//
// Les pays viennent de l'API (`GET /vitrine/pays`), relue chaque minute tant que la page est visible : des pays, jamais un
// nombre de clients. Sans réponse, le titre écrit dans la page reste, la Terre tourne sans lumières. La Terre se dessine en
// WebGL, sans librairie ; les tiges et les noms sur un second canevas, par-dessus. La liste sous le titre dit la même
// chose à qui ne voit pas le globe, région par région.
(function () {
  'use strict';
  var API = 'https://api.messagingme.app/vitrine/pays';
  var RAD = Math.PI / 180;

  // ---- Les calculs, sans page (tests/vitrine-globe.test.ts) --------------------------------------------------------

  /** Le point de la sphère unité d'une longitude et d'une latitude : x vers 90° est, y vers le nord, z vers Greenwich. */
  function point(lon, lat) {
    var c = Math.cos(lat * RAD);
    return [c * Math.sin(lon * RAD), Math.sin(lat * RAD), c * Math.cos(lon * RAD)];
  }

  /** Où le soleil est au zénith à cet instant (formules de l'Almanach astronomique, au centième de degré près). */
  function soleil(ms) {
    var j = ms / 864e5 + 2440587.5 - 2451545;
    var g = (357.529 + 0.98560028 * j) * RAD;
    var l = (280.459 + 0.98564736 * j + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
    var e = 23.437 * RAD;
    var ascension = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)) / RAD;
    var sideral = (18.697374558 + 24.06570982441908 * j) * 15;
    return { lon: ((((ascension - sideral) % 360) + 540) % 360) - 180, lat: Math.asin(Math.sin(e) * Math.sin(l)) / RAD };
  }

  /** Les points de la sphère, un tous les `pas` degrés dans les deux sens, en quinconce : [lon, lat, lon, lat…]. */
  function treillis(pas) {
    var points = [];
    for (var r = 0, lat = -90 + pas / 2; lat < 90; r++, lat += pas * 0.866) {
      var n = Math.max(1, Math.round(360 * Math.cos(lat * RAD) / pas));
      for (var i = 0; i < n; i++) points.push(-180 + (i + (r % 2) / 2) * 360 / n, lat);
    }
    return points;
  }

  /** Les points de terre, et le pays de chacun : la carte dit, à la suite, à qui sont les points du treillis. */
  function grille(carte, pas) {
    var tous = treillis(pas); var points = []; var isos = []; var i = 0;
    carte.replace(/([A-Z]{2}|\.)([0-9a-z]*)/g, function (_, iso, n) {
      for (var k = n ? parseInt(n, 36) : 1; k > 0; k--, i += 2) if (iso !== '.') { points.push(tous[i], tous[i + 1]); isos.push(iso); }
    });
    return { points: points, isos: isos };
  }

  var REGIONS = ['europe', 'ameriques', 'afrique', 'asie', 'oceanie'];
  var CONTINENTS = { Europe: 'europe', America: 'ameriques', Africa: 'afrique', Asia: 'asie', Australia: 'oceanie', Pacific: 'oceanie' };
  // Les îles dont le fuseau porte un océan, et Chypre, que le sien range en Asie.
  var ILES = {
    CY: 'europe', FO: 'europe', IS: 'europe', SJ: 'europe', BM: 'ameriques', FK: 'ameriques', AC: 'afrique', CV: 'afrique', SH: 'afrique', TA: 'afrique',
    KM: 'afrique', MG: 'afrique', MU: 'afrique', RE: 'afrique', SC: 'afrique', YT: 'afrique', IO: 'asie', MV: 'asie', CC: 'oceanie', CX: 'oceanie',
  };
  /** La région où la liste range un pays, d'après son fuseau. */
  function region(iso, fuseau) { return ILES[iso] || CONTINENTS[fuseau.split('/')[0]]; }

  /** Le milieu de plusieurs lieux de la Terre : la moyenne de leurs points, et non de leurs longitudes, que le Pacifique coupe. */
  function milieu(lieux) {
    var m = [0, 0, 0];
    lieux.forEach(function (l) { point(l.lon, l.lat).forEach(function (x, i) { m[i] += x; }); });
    return { lon: Math.atan2(m[0], m[2]) / RAD, lat: Math.atan2(m[1], Math.hypot(m[0], m[2])) / RAD };
  }

  /** Où regarder pour voir plusieurs lieux à la fois : à égale distance des plus éloignés, et non là où ils sont nombreux. */
  function cadrer(lieux) {
    var points = lieux.map(function (l) { return point(l.lon, l.lat); });
    var m = milieu(lieux); var c = point(m.lon, m.lat);
    var pres = function (p) { return p[0] * c[0] + p[1] * c[1] + p[2] * c[2]; };
    for (var i = 2; i < 80; i++) {
      var loin = points.reduce(function (a, b) { return pres(b) < pres(a) ? b : a; });
      c = c.map(function (x, k) { return x + (loin[k] - x) / i; });
    }
    return { lon: Math.atan2(c[0], c[2]) / RAD, lat: Math.atan2(c[1], Math.hypot(c[0], c[2])) / RAD };
  }

  /** Où planter le nom d'un pays : sur celui de ses points qui est le plus près de son milieu. `null` s'il n'en a aucun. */
  function coeur(g, iso) {
    var siens = [];
    g.isos.forEach(function (x, i) { if (x === iso) siens.push({ lon: g.points[2 * i], lat: g.points[2 * i + 1] }); });
    if (!siens.length) return null;
    var m = milieu(siens); var c = point(m.lon, m.lat);
    var pres = function (l) { var p = point(l.lon, l.lat); return p[0] * c[0] + p[1] * c[1] + p[2] * c[2]; };
    return siens.reduce(function (a, b) { return pres(b) > pres(a) ? b : a; });
  }

  /**
   * De combien la Terre se penche quand elle tourne seule : vers les pays allumés de la longitude qu'elle montre. Sans ça,
   * elle passe devant l'Amérique du Sud en regardant l'Atlantique nord.
   */
  function pencher(pays, lon) {
    var total = 1; var somme = 20;
    pays.forEach(function (p) {
      var e = (((p.lon - lon) % 360) + 540) % 360 - 180;
      var poids = Math.exp(-e * e / 1250);
      total += poids; somme += poids * p.lat;
    });
    return somme / total * 0.8;
  }

  /**
   * Ce que l'API a répondu, ramené à ce qu'on sait dessiner : un pays inconnu de la table, un doublon ou un corps abîmé se
   * laissent de côté. `null` quand il n'y a rien à lire.
   */
  function lirePays(corps, lieux) {
    if (!corps || !Array.isArray(corps.pays)) return null;
    var vus = {};
    var pays = [];
    corps.pays.forEach(function (p) {
      if (!p || typeof p.iso !== 'string') return;
      var lieu = Object.prototype.hasOwnProperty.call(lieux, p.iso) ? lieux[p.iso] : null;
      if (!lieu || vus[p.iso]) return;
      vus[p.iso] = true;
      pays.push({ iso: p.iso, lon: lieu[0], lat: lieu[1], fuseau: lieu[2], region: region(p.iso, lieu[2]) });
    });
    return { pays: pays, dernier: typeof corps.dernier === 'string' && vus[corps.dernier] ? corps.dernier : null };
  }

  /**
   * Les pays à annoncer : ceux que cette page n'a encore jamais vus allumés, le dernier arrivé en fin de liste. `connus`
   * vaut `null` à la première lecture : la page découvre des clients déjà là.
   * 🔴 Un « dernier arrivé » qui change ne s'annonce pas : il recule aussi quand un numéro se délie, et une autre copie de
   * l'API peut rendre une lecture d'il y a une minute. Ce serait un client inventé.
   */
  function arrivees(connus, lu) {
    if (!connus) return [];
    return lu.pays.filter(function (p) { return !connus[p.iso]; })
      .sort(function (a, b) { return (a.iso === lu.dernier) - (b.iso === lu.dernier); });
  }

  var calculs = { API: API, point: point, soleil: soleil, treillis: treillis, grille: grille, coeur: coeur, region: region, milieu: milieu, cadrer: cadrer, pencher: pencher, lirePays: lirePays, arrivees: arrivees };
  if (typeof module === 'object' && module.exports) { module.exports = calculs; return; }

  // ---- La page -----------------------------------------------------------------------------------------------------

  var DONNEES = window.GLOBE;
  var scene = document.querySelector('.gl-scene');
  if (!DONNEES || !scene) return;
  var q = function (s) { return document.querySelector(s); };
  var LANGUE = document.documentElement.lang || 'fr';
  var titre = q('.gl-titre');
  var ligne = q('.gl-direct');
  var dernierBouton = q('.gl-dernier');
  var liste = q('.gl-regions');
  var fiche = q('.gl-fiche');
  var annonce = q('.gl-annonce');
  var pause = q('.gl-pause');
  var geste = q('.gl-geste');
  var CALME = window.matchMedia('(prefers-reduced-motion:reduce)');

  // Un vieux navigateur n'a pas ces noms, ou pas ce fuseau : il montre le code du pays, sans l'heure.
  var NOMS = typeof Intl.DisplayNames === 'function';
  var noms = NOMS && new Intl.DisplayNames([LANGUE], { type: 'region' });
  var nomsCourts = NOMS && new Intl.DisplayNames([LANGUE], { type: 'region', style: 'short' });
  /** Hong Kong et Macao ont un nom long administratif ; partout ailleurs, le nom court abrège (« R.-U. »). */
  function nomDuPays(iso) { return NOMS ? (iso === 'HK' || iso === 'MO' ? nomsCourts : noms).of(iso) : iso; }
  function heure(fuseau) {
    try {
      var h = new Intl.DateTimeFormat(LANGUE, { hour: 'numeric', minute: '2-digit', timeZone: fuseau }).format(new Date());
      return scene.dataset.heure.replace('{h}', LANGUE === 'fr' ? h.replace(':', ' h ') : h);
    } catch (e) { return ''; }
  }

  var etat = null; // La dernière lecture de l'API.
  var connus = null; // Les pays déjà vus allumés sur cette page.
  var TITRE = titre.textContent; // Celui de la page, sans compte.
  var vise = null; // Le pays que la Terre montre.
  var vers = null; // Le pays ou la région où amener la Terre ; `null` la laisse où elle est.
  var repos = 0; // Jusqu'à quand elle reste où une main l'a laissée.
  var vue = { lon: 24, lat: 20 };
  var elan = { lon: 0, lat: 0 };
  var tenu = null; // La main qui tourne le globe.
  var arrete = CALME.matches;
  var ondes = []; // { p: point, t0 } : ce qui se propage après une arrivée.
  var debut = 0; // Le lever : les terres apparaissent depuis Paris.
  var PARIS = point(2.35, 48.86);

  // ---- La Terre (WebGL) --------------------------------------------------------------------------------------------

  var terre = q('.gl-terre');
  var gl = terre.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' });
  var OUTILS = 'precision highp float;uniform mat3 u_r;uniform vec3 u_s;uniform vec2 u_e;uniform vec2 u_c;';
  var SPHERE_V = 'attribute vec2 a;varying vec2 v;' + OUTILS + 'void main(){v=(a-u_c)/u_e;gl_Position=vec4(a,0.,1.);}';
  // L'océan : bleu nuit, plus clair là où il fait jour, un liseré d'atmosphère, un reflet du soleil.
  var SPHERE_F = OUTILS + 'varying vec2 v;uniform float u_px;' +
    'void main(){float r=length(v);vec3 n=vec3(v,sqrt(max(0.,1.-r*r)));vec3 s=u_r*u_s;' +
    'float j=smoothstep(-.18,.3,dot(n,s));' +
    'vec3 c=mix(vec3(.010,.032,.215),vec3(.055,.150,.620),j);' +
    'float b=pow(1.-n.z,3.2);c+=b*mix(vec3(.05,.10,.42),vec3(.24,.52,.98),j);' +
    'c+=vec3(.55,.75,1.)*pow(max(0.,dot(n,normalize(s+vec3(0.,0.,1.)))),70.)*.20*j;' +
    'float d=1.-smoothstep(1.-u_px,1.+u_px,r);' +
    'float h=pow(clamp(1.-(r-1.)/.17,0.,1.),2.6);float k=smoothstep(-.5,.7,dot(normalize(vec3(v,.0001)),s));' +
    'vec4 halo=vec4(vec3(.20,.42,1.)*h*(.16+.42*k),0.);' +
    'gl_FragColor=mix(halo,vec4(c,1.),d);}';
  // Une terre : un point rond, éteint la nuit, clair le jour, vert autour d'un pays allumé et sur une onde.
  var TERRE_V = 'attribute vec3 a;attribute float l;' + OUTILS +
    'uniform float u_t;uniform vec4 u_o[3];uniform vec3 u_paris;uniform float u_lever;varying vec4 v;varying float t;' +
    'float ecart(vec3 x,vec3 y){return acos(clamp(dot(x,y),-1.,1.));}' +
    'void main(){vec3 p=u_r*a;float j=smoothstep(-.13,.24,dot(a,u_s));' +
    'vec3 c=mix(vec3(.24,.33,.78),vec3(.74,.88,1.),j);float o=mix(.62,1.,j);' +
    'float d=ecart(a,u_paris);float vu=step(d,u_lever);float e=vu*(1.-smoothstep(0.,.2,u_lever-d));' +
    'for(int i=0;i<3;i++){float f=u_o[i].w;if(f>0.){float g=f-ecart(a,u_o[i].xyz);' +
    'e=max(e,smoothstep(-.02,.0,g)*(1.-smoothstep(0.,.16,g))*max(0.,1.-f/1.5));}}' +
    'c=mix(c,vec3(.23,.93,.47),l);o=mix(o,1.,l);c=mix(c,vec3(.55,1.,.72),e);o=max(o,e);' +
    'v=vec4(c,o*vu*smoothstep(.02,.26,p.z));t=u_t*(.5+.5*p.z)*(1.+l*.22+e*.55);gl_PointSize=t+1.;' +
    'gl_Position=p.z<0.?vec4(9.,9.,0.,1.):vec4(p.xy*u_e+u_c,0.,1.);}';
  var TERRE_F = 'precision mediump float;varying vec4 v;varying float t;' +
    'void main(){float d=length(gl_PointCoord-.5)*(t+1.);float o=v.a*clamp(t*.5+.5-d,0.,1.);gl_FragColor=vec4(v.rgb*o,o);}';

  function programme(v, f) {
    var p = gl.createProgram();
    [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]].forEach(function (x) {
      var s = gl.createShader(x[0]);
      gl.shaderSource(s, x[1]);
      gl.compileShader(s);
      gl.attachShader(p, s);
    });
    // L'attribut 0 est toujours lu : un pilote le réclame même quand le programme ne s'en sert pas.
    gl.bindAttribLocation(p, 0, 'a');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
    return { p: p, u: function (nom) { return gl.getUniformLocation(p, nom); } };
  }

  var sphere; var terres; var uS; var uT;
  var sol = grille(DONNEES.CARTE, DONNEES.PAS);
  var nombre = sol.isos.length;
  var xyz = new Float32Array(nombre * 3);
  for (var i = 0; i < nombre; i++) xyz.set(point(sol.points[2 * i], sol.points[2 * i + 1]), 3 * i);
  var tampons = {};

  /** Pose les programmes et les points. Rejouée quand le navigateur rend une carte graphique qu'il avait reprise. */
  function preparer() {
    sphere = programme(SPHERE_V, SPHERE_F);
    terres = programme(TERRE_V, TERRE_F);
    if (!sphere || !terres) return false;
    uS = {}; uT = {};
    ['u_r', 'u_s', 'u_e', 'u_c', 'u_px'].forEach(function (n) { uS[n] = sphere.u(n); });
    ['u_r', 'u_s', 'u_e', 'u_c', 'u_t', 'u_o', 'u_paris', 'u_lever'].forEach(function (n) { uT[n] = terres.u(n); });
    tampons.a = gl.createBuffer(); tampons.p = gl.createBuffer(); tampons.l = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, tampons.a);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, tampons.p);
    gl.bufferData(gl.ARRAY_BUFFER, xyz, gl.STATIC_DRAW);
    eclairer();
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    return true;
  }

  /** Chaque pays allumé l'est sur toute sa surface ; quand la Terre en montre un, les autres baissent. */
  function eclairer() {
    if (!gl) return;
    var forces = {};
    (etat ? etat.pays : []).forEach(function (p) { forces[p.iso] = !vise || p === vise ? 1 : 0.4; });
    gl.bindBuffer(gl.ARRAY_BUFFER, tampons.l);
    gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from(sol.isos, function (iso) { return forces[iso] || 0; }), gl.STATIC_DRAW);
  }

  // ---- Le cadre ----------------------------------------------------------------------------------------------------

  var plan = q('.gl-plan');
  var ctx = plan.getContext('2d');
  var cadre = { l: 0, h: 0, x: 0, y: 0, r: 0, dpr: 1 };
  function mesurer() {
    var l = scene.clientWidth;
    var h = scene.clientHeight;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    cadre = { l: l, h: h, x: l / 2, y: h / 2 + h * 0.015, r: Math.min(l / 2 / 1.13, h / 2 / 1.17), dpr: dpr };
    [terre, plan].forEach(function (c) { c.width = Math.round(l * dpr); c.height = Math.round(h * dpr); });
  }

  /** La rotation qui met `vue` au centre, en colonnes (l'ordre de WebGL). */
  function rotation() {
    var a = vue.lon * RAD; var b = vue.lat * RAD;
    var ca = Math.cos(a); var sa = Math.sin(a); var cb = Math.cos(b); var sb = Math.sin(b);
    return [ca, -sb * sa, cb * sa, 0, cb, sb, -sa, -sb * ca, cb * ca];
  }
  function tourner(r, p) {
    return [r[0] * p[0] + r[3] * p[1] + r[6] * p[2], r[1] * p[0] + r[4] * p[1] + r[7] * p[2], r[2] * p[0] + r[5] * p[1] + r[8] * p[2]];
  }

  function dessinerTerre(r, ms) {
    var s = soleil(Date.now());
    var ps = point(s.lon, s.lat);
    var e = [cadre.r / (cadre.l / 2), cadre.r / (cadre.h / 2)];
    var c = [cadre.x / cadre.l * 2 - 1, 1 - cadre.y / cadre.h * 2];
    gl.viewport(0, 0, terre.width, terre.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    var poser = function (prog, u) {
      gl.useProgram(prog.p);
      gl.uniformMatrix3fv(u.u_r, false, r);
      gl.uniform3fv(u.u_s, ps);
      gl.uniform2fv(u.u_e, e);
      gl.uniform2fv(u.u_c, c);
    };
    poser(sphere, uS);
    gl.uniform1f(uS.u_px, 0.75 / (cadre.r * cadre.dpr));
    gl.bindBuffer(gl.ARRAY_BUFFER, tampons.a);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    poser(terres, uT);
    gl.uniform1f(uT.u_t, DONNEES.PAS * RAD * cadre.r * 0.6 * cadre.dpr);
    gl.uniform3fv(uT.u_paris, PARIS);
    gl.uniform1f(uT.u_lever, lever(ms));
    var o = new Float32Array(12);
    ondes.slice(-3).forEach(function (x, i) { o.set(x.p, 4 * i); o[4 * i + 3] = Math.max(0.001, (ms - x.t0) / 1000 * 0.55); });
    gl.uniform4fv(uT.u_o, o);
    var lueur = gl.getAttribLocation(terres.p, 'l');
    gl.bindBuffer(gl.ARRAY_BUFFER, tampons.p);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, tampons.l);
    gl.enableVertexAttribArray(lueur);
    gl.vertexAttribPointer(lueur, 1, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.POINTS, 0, nombre);
  }
  /** Jusqu'où les terres sont levées, en radians depuis Paris. */
  function lever(ms) { return CALME.matches ? 4 : (ms - debut) / 1000 * 1.5; }

  // ---- Les tiges et les noms ---------------------------------------------------------------------------------------

  var lampe = document.createElement('canvas');
  lampe.width = lampe.height = 64;
  (function () {
    var c = lampe.getContext('2d');
    var g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(120,255,170,.85)'); g.addColorStop(0.25, 'rgba(59,232,116,.42)'); g.addColorStop(1, 'rgba(23,199,78,0)');
    c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  })();

  /** À chaque pays, une hauteur de tige que ses voisins n'ont pas : sinon les noms de l'Europe se couvrent. */
  function planter(pays) {
    var HAUTEURS = [0.1, 0.2, 0.3, 0.15, 0.25, 0.35];
    pays.forEach(function (p, i) {
      p.p = point(p.lon, p.lat);
      var prises = pays.slice(0, i).filter(function (v) {
        return v.p[0] * p.p[0] + v.p[1] * p.p[1] + v.p[2] * p.p[2] > Math.cos(13 * RAD);
      }).map(function (v) { return v.h; });
      p.h = HAUTEURS.find(function (h) { return prises.indexOf(h) < 0; }) || HAUTEURS[i % HAUTEURS.length];
      if (p.alpha === undefined) p.alpha = 0;
    });
  }

  var COTES = [[0, -1], [1, 0], [-1, 0], [0.8, -0.8], [-0.8, -0.8], [0.8, 0.8], [-0.8, 0.8], [0, 1]];
  var LOINS = [0, 20, 42, 66];
  /**
   * Où écrire le nom : dans le prolongement de la tige, sinon autour, puis de plus en plus loin, relié par un trait, sans
   * sortir du cadre. Près de l'horizon, un nom qui ne tient pas au bout de sa tige ne s'écrit pas.
   * La place déjà prise s'essaie d'abord, pour qu'un nom ne saute pas d'une image à l'autre. `null` : nulle part.
   */
  function placer(p, boites) {
    var l = p.large / 2; var h = p.taille * 0.45;
    var essayer = function (ou) {
      var c = COTES[ou % 8]; var loin = LOINS[Math.floor(ou / 8)] + 6;
      var x = p.tete[0] + c[0] * (l + loin); var y = p.tete[1] + c[1] * (h + loin);
      var b = [x - l - 4, y - h - 3, x + l + 4, y + h + 3];
      if (b[0] < 0 || b[1] < 0 || b[2] > cadre.l || b[3] > cadre.h) return null;
      return boites.some(function (o) { return b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]; }) ? null : { ou: ou, b: b, x: x, y: y };
    };
    // Vue de face, une tige n'a pas de côté : le nom se met au-dessus.
    var dx = p.tete[0] - p.pied[0]; var dy = p.tete[1] - p.pied[1] - 9;
    var pente = function (i) { return COTES[i][0] * dx + COTES[i][1] * dy; };
    var cotes = COTES.map(function (c, i) { return i; }).sort(function (a, b) { return pente(b) - pente(a); });
    var loins = p.z > 0.3 ? LOINS.length : 1;
    var place = p.ou === undefined || p.ou >= 8 * loins ? null : essayer(p.ou);
    for (var i = 0; !place && i < 8 * loins; i++) place = essayer(8 * Math.floor(i / 8) + cotes[i % 8]);
    return place;
  }

  function dessinerPays(r, ms, dt) {
    ctx.setTransform(cadre.dpr, 0, 0, cadre.dpr, 0, 0);
    ctx.clearRect(0, 0, cadre.l, cadre.h);
    if (!etat) return;
    var front = lever(ms);
    var vus = [];
    etat.pays.forEach(function (p) {
      var v = tourner(r, p.p);
      var bord = Math.hypot(v[0], v[1]);
      p.z = v[2];
      p.pied = [cadre.x + v[0] * cadre.r, cadre.y - v[1] * cadre.r];
      p.tete = [cadre.x + v[0] * cadre.r * (1 + p.h), cadre.y - v[1] * cadre.r * (1 + p.h)];
      // Derrière l'horizon, la tige ne se voit que là où elle dépasse du globe : les noms se lèvent et se couchent.
      p.visible = front > Math.acos(Math.min(1, p.p[0] * PARIS[0] + p.p[1] * PARIS[1] + p.p[2] * PARIS[2]))
        && (v[2] >= 0 || bord * (1 + p.h) > 1.012);
      p.depart = v[2] >= 0 ? p.pied : [cadre.x + v[0] * cadre.r / bord, cadre.y - v[1] * cadre.r / bord];
      if (p.visible) vus.push(p); else p.alpha = 0;
    });
    // Le pays montré d'abord, puis ceux déjà écrits, puis les plus proches de nous : un nom ne clignote pas.
    vus.sort(function (a, b) { return (b === vise) - (a === vise) || (b.alpha > 0.5) - (a.alpha > 0.5) || b.z - a.z; });
    // Une lampe de face garde sa place : un nom ne se pose pas dessus.
    var boites = vus.filter(function (p) { return p.z > 0.1; }).map(function (p) { return [p.pied[0] - 4, p.pied[1] - 4, p.pied[0] + 4, p.pied[1] + 4]; });
    vus.forEach(function (p) {
      var profondeur = Math.max(0, Math.min(1, (p.z + 0.2) / 0.75));
      p.taille = (cadre.l < 560 ? 11 : 13) + 3 * profondeur;
      ctx.font = '700 ' + p.taille.toFixed(1) + 'px "Plus Jakarta Sans",system-ui,sans-serif';
      p.large = ctx.measureText(p.nom).width;
      var libre = p === vise ? null : placer(p, boites);
      if (libre) {
        boites.push(libre.b); p.ou = libre.ou;
        // Un nom qui change de place y glisse, au bout de sa tige qui bouge.
        var dx = libre.x - p.tete[0]; var dy = libre.y - p.tete[1];
        var k = p.alpha < 0.05 || !p.ecart ? 1 : Math.min(1, dt * 10);
        p.ecart = p.ecart ? [p.ecart[0] + (dx - p.ecart[0]) * k, p.ecart[1] + (dy - p.ecart[1]) * k] : [dx, dy];
      }
      if (p.ecart) p.texte = [p.tete[0] + p.ecart[0], p.tete[1] + p.ecart[1]];
      var but = libre ? 0.4 + 0.6 * profondeur : 0;
      p.alpha += (but - p.alpha) * Math.min(1, dt * (CALME.matches ? 60 : 9));
    });
    // Du fond vers nous.
    vus.sort(function (a, b) { return a.z - b.z; });
    var estompe = vise ? 0.45 : 1;
    vus.forEach(function (p) {
      var fort = p === vise;
      var ombre = fort ? 1 : estompe * Math.max(0.3, Math.min(1, (p.z + 0.35) / 0.8));
      if (p.z > 0) {
        var t = (fort ? 58 : 38) * (0.55 + 0.45 * p.z) * Math.min(1, cadre.r / 300);
        ctx.globalAlpha = ombre;
        ctx.globalCompositeOperation = 'lighter';
        ctx.drawImage(lampe, p.pied[0] - t / 2, p.pied[1] - t / 2, t, t);
        ctx.globalCompositeOperation = 'source-over';
      }
      var g = ctx.createLinearGradient(p.pied[0], p.pied[1], p.tete[0], p.tete[1]);
      g.addColorStop(0, 'rgba(59,232,116,1)'); g.addColorStop(1, 'rgba(190,255,214,.85)');
      ctx.globalAlpha = ombre * (p.alpha > 0.05 || fort ? 1 : 0.55);
      ctx.strokeStyle = g; ctx.lineWidth = fort ? 2.4 : 1.6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(p.depart[0], p.depart[1]); ctx.lineTo(p.tete[0], p.tete[1]); ctx.stroke();
      if (p.z > 0) {
        ctx.fillStyle = '#E9FFF0';
        ctx.beginPath(); ctx.arc(p.pied[0], p.pied[1], fort ? 4 : 2.7, 0, 7); ctx.fill();
      }
      if (p.alpha > 0.02 && p.texte) {
        ctx.globalAlpha = p.alpha * estompe;
        // Le trait qui mène au nom, quand il a dû s'écarter : il s'arrête au bord de son texte.
        var bx = Math.max(p.texte[0] - p.large / 2 - 3, Math.min(p.texte[0] + p.large / 2 + 3, p.tete[0]));
        var by = Math.max(p.texte[1] - p.taille * 0.6, Math.min(p.texte[1] + p.taille * 0.6, p.tete[1]));
        if (Math.hypot(bx - p.tete[0], by - p.tete[1]) > 10) {
          ctx.strokeStyle = 'rgba(190,255,214,.55)'; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(p.tete[0], p.tete[1]); ctx.lineTo(bx, by); ctx.stroke();
        }
        ctx.font = '700 ' + p.taille.toFixed(1) + 'px "Plus Jakarta Sans",system-ui,sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'; ctx.lineWidth = 4.5; ctx.strokeStyle = 'rgba(1,6,48,.8)';
        ctx.strokeText(p.nom, p.texte[0], p.texte[1]);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(p.nom, p.texte[0], p.texte[1]);
      }
    });
    ctx.globalAlpha = 1;
    if (vise && vise.tete) suivre(fiche, vise);
    // Le pays qui arrive est peut-être de l'autre côté : son annonce se lit alors en haut du globe.
    if (annonce.pays && annonce.pays.tete) suivre(annonce, annonce.pays.visible ? annonce.pays : { tete: [cadre.x, 72], pied: [cadre.x, 72], visible: true });
  }

  /** Une étiquette de la page au bout de la tige de son pays, sans sortir du cadre. */
  function suivre(el, p) {
    var l = el.offsetWidth; var h = el.offsetHeight;
    var x = Math.max(8, Math.min(cadre.l - l - 8, p.tete[0] - l / 2));
    // Au-dessus de la lumière aussi : vue de face, une tige est si courte que l'étiquette couvrirait son pays.
    var y = Math.max(8, Math.min(p.tete[1], p.pied[1] - 22) - h - 8);
    el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
    el.classList.toggle('cache', !p.visible);
  }

  // ---- Le mouvement ------------------------------------------------------------------------------------------------

  var TOUR = -6; // Degrés par seconde : la Terre tourne vers l'est, un tour par minute.
  var POLE = 88; // Jusqu'où elle se penche : au-delà, elle passerait la tête en bas.
  var REPOS = 20000; // Combien de temps elle reste où une main l'a laissée.
  var allure = 0;
  function bouger(dt) {
    if (tenu) return;
    if (vers) {
      var k = CALME.matches ? 1 : 1 - Math.exp(-dt * 4.2);
      // Un pays se montre un peu sous le centre, sa fiche au-dessus ; une région, en plein centre.
      var lat = vers.iso ? Math.max(-38, Math.min(46, vers.lat * 0.72)) : vers.lat;
      vue.lon += (((vers.lon - vue.lon + 540) % 360) - 180) * k;
      vue.lat += (lat - vue.lat) * k;
      elan.lon = elan.lat = 0; allure = 0;
      return;
    }
    var frein = Math.exp(-dt * 1.9);
    elan.lon *= frein; elan.lat *= frein;
    // La rotation reprend doucement, et s'arrête de même sous le pointeur. Tournée à la main, la Terre reste où on l'a
    // laissée le temps de regarder : elle ne se redresse que lorsqu'elle repart.
    var seule = !(arrete || vise || survol || performance.now() < repos);
    allure += ((seule ? TOUR : 0) - allure) * Math.min(1, dt * 1.6);
    vue.lon += (elan.lon + allure) * dt;
    vue.lat = Math.max(-POLE, Math.min(POLE, vue.lat + elan.lat * dt));
    if (seule) vue.lat += (pencher(etat ? etat.pays : [], vue.lon) - vue.lat) * Math.min(1, dt * 0.5) * allure / TOUR;
  }

  var visible = true; var perdu = false; var boucle = 0; var avant = 0;
  function image(ms) {
    boucle = 0;
    // Une étape bornée : un onglet qui revient ne fait pas sauter la Terre.
    var dt = Math.min(0.05, (ms - avant) / 1000); avant = ms;
    if (!debut) debut = ms;
    ondes = ondes.filter(function (o) { return ms - o.t0 < 2800; });
    bouger(dt);
    vue.lon = ((vue.lon + 540) % 360) - 180;
    var r = rotation();
    dessinerTerre(r, ms);
    dessinerPays(r, ms, dt);
    relancer();
  }
  function relancer() { if (!boucle && visible && !perdu && !document.hidden) boucle = requestAnimationFrame(image); }

  // ---- Montrer un pays ---------------------------------------------------------------------------------------------

  var survol = false;
  /** Montre un pays ou une région (`null` : plus rien). `tourne` amène la Terre dessus ; sinon elle s'arrête où elle est. */
  function montrer(x, tourne) {
    vise = x && x.iso ? x : null;
    vers = tourne ? x : null;
    fiche.classList.toggle('on', !!vise);
    liste.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', !!x && (x.iso ? b.dataset.iso === x.iso : b.dataset.region === x.region)); });
    eclairer();
    if (x && tourne) taire();
    if (!vise) return;
    fiche.querySelector('strong').textContent = vise.nom;
    fiche.querySelector('small').textContent = heure(vise.fuseau);
  }
  function trouver(iso) { return etat ? etat.pays.find(function (p) { return p.iso === iso; }) || null : null; }

  var fin = 0;
  function taire() { annonce.classList.remove('on'); annonce.pays = null; clearTimeout(fin); }
  /** Un client de plus, à l'instant : la Terre va le chercher, sauf si quelqu'un l'a arrêtée, la tourne ou regarde un pays. */
  function annoncer(p) {
    var amene = !arrete && !survol && !tenu && !vise && !vers && performance.now() > repos;
    if (amene) { montrer(p, true); fiche.classList.remove('on'); }
    annonce.textContent = scene.dataset.nouveau.replace('{n}', p.nom);
    annonce.pays = p;
    annonce.classList.add('on');
    clearTimeout(fin);
    // Quelqu'un choisit un pays entre-temps : `montrer` se tait, et ce rappel avec.
    fin = setTimeout(function () { taire(); if (amene && vise === p) montrer(null); }, 6500);
    if (!CALME.matches) setTimeout(function () { ondes.push({ p: p.p, t0: performance.now() }); }, 900);
  }

  // ---- La liste ----------------------------------------------------------------------------------------------------

  function bouton(classe, cle, valeur, texte) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = classe; b.dataset[cle] = valeur; b.textContent = texte;
    return b;
  }
  /** Les rangs d'une liste, dans l'ordre voulu. Seul ce qui change bouge : un bouton recréé perdrait le clavier de qui s'y trouve. */
  function ranger(ul, rangs) {
    Array.from(ul.children).forEach(function (li) { if (rangs.indexOf(li) < 0) li.remove(); });
    rangs.forEach(function (li, i) { if (ul.children[i] !== li) ul.insertBefore(li, ul.children[i] || null); });
  }
  var regions = REGIONS.map(function (cle) {
    var g = { region: cle, li: document.createElement('li'), ul: document.createElement('ul') };
    g.li.append(bouton('gl-region', 'region', cle, liste.dataset[cle]), g.ul);
    return g;
  });
  /** La liste et le titre. */
  function ecrire() {
    ranger(liste, regions.filter(function (g) {
      var pays = etat.pays.filter(function (p) { return p.region === g.region; }).sort(function (a, b) { return a.nom.localeCompare(b.nom, LANGUE); });
      if (!pays.length) return false;
      var m = cadrer(pays); g.lon = m.lon; g.lat = m.lat;
      ranger(g.ul, pays.map(function (p) {
        if (!p.li) { p.li = document.createElement('li'); p.li.append(bouton('gl-pays', 'iso', p.iso, p.nom)); }
        return p.li;
      }));
      return true;
    }).map(function (g) { return g.li; }));
    var n = etat.pays.length;
    liste.hidden = n === 0;
    // « 1 pays » ne dirait rien de beau, et la phrase ne se met pas au singulier dans les trois langues.
    titre.textContent = n > 1 ? titre.dataset.compte.replace('{n}', String(n)) : TITRE;
    var d = trouver(etat.dernier);
    ligne.hidden = !d;
    if (d) { dernierBouton.textContent = d.nom; dernierBouton.dataset.iso = d.iso; }
  }

  var attente = 0;
  var clavier = null;
  /** La liste et « dernier arrivé » mènent la Terre à leur pays ou à leur région : au survol, au clavier et au toucher. */
  function brancher(zone) {
    var cible = function (e) {
      var b = e.target.closest('button');
      if (!b) return null;
      return b.dataset.iso ? trouver(b.dataset.iso) : regions.find(function (g) { return g.region === b.dataset.region; }) || null;
    };
    zone.addEventListener('pointerover', function (e) {
      if (e.pointerType !== 'mouse') return;
      var p = cible(e);
      clearTimeout(attente);
      // Un temps d'arrêt : traverser la liste ne secoue pas la Terre.
      if (p) attente = setTimeout(function () { montrer(p, true); }, 110);
    });
    zone.addEventListener('pointerleave', function (e) {
      if (e.pointerType !== 'mouse') return;
      clearTimeout(attente);
      montrer(null);
    });
    zone.addEventListener('focusin', function (e) { if (e.target.matches(':focus-visible')) { clavier = cible(e); montrer(clavier, true); } });
    // Seul ce que le clavier a montré s'en va avec lui : au doigt, toucher le globe retire aussi le focus d'un bouton de la liste.
    zone.addEventListener('focusout', function () { if (clavier && clavier === vers) montrer(null); clavier = null; });
    zone.addEventListener('click', function (e) {
      var p = cible(e);
      if (!p) return;
      montrer(p, true);
      var b = scene.getBoundingClientRect();
      if (b.top < 60 || b.bottom > window.innerHeight + 60) scene.scrollIntoView({ block: 'center', behavior: CALME.matches ? 'auto' : 'smooth' });
    });
  }

  // ---- La main sur le globe ----------------------------------------------------------------------------------------

  function sous(e) {
    var b = scene.getBoundingClientRect();
    var x = e.clientX - b.left; var y = e.clientY - b.top;
    var proche = null; var d = e.pointerType === 'mouse' ? 16 : 26;
    (etat ? etat.pays : []).forEach(function (p) {
      if (!p.visible) return;
      var m = p.z > 0 ? Math.hypot(x - p.pied[0], y - p.pied[1]) : 99;
      // Un nom se touche sur toute sa longueur, celui du pays montré aussi : effacé derrière sa fiche, il garde sa place.
      if (p.texte && (p.alpha > 0.1 || p === vise)) m = Math.min(m, Math.hypot(Math.max(0, Math.abs(x - p.texte[0]) - p.large / 2), y - p.texte[1]));
      if (m < d) { d = m; proche = p; }
    });
    return proche || surface((x - cadre.x) / cadre.r, (cadre.y - y) / cadre.r);
  }
  /** Le pays allumé dont on touche la surface : celui du point de terre le plus près. */
  function surface(x, y) {
    var z2 = 1 - x * x - y * y;
    if (z2 <= 0) return null;
    var r = rotation(); var z = Math.sqrt(z2);
    // La rotation à l'envers : du plan de l'écran au point de la Terre.
    var p = [r[0] * x + r[1] * y + r[2] * z, r[3] * x + r[4] * y + r[5] * z, r[6] * x + r[7] * y + r[8] * z];
    var ou = -1; var d = Math.cos(DONNEES.PAS * RAD);
    for (var i = 0; i < nombre; i++) {
      var c = xyz[3 * i] * p[0] + xyz[3 * i + 1] * p[1] + xyz[3 * i + 2] * p[2];
      if (c > d) { d = c; ou = i; }
    }
    return ou < 0 ? null : trouver(sol.isos[ou]);
  }
  plan.addEventListener('pointerdown', function (e) {
    if (e.button) return;
    // Un doigt tremble plus qu'une souris : en deçà du seuil, c'est un appui et non un glissé.
    tenu = { x: e.clientX, y: e.clientY, t: performance.now(), bouge: 0, seuil: e.pointerType === 'mouse' ? 6 : 14 };
    elan.lon = elan.lat = 0; allure = 0;
    plan.setPointerCapture(e.pointerId);
    plan.classList.add('tenu');
  });
  plan.addEventListener('pointermove', function (e) {
    if (!tenu) {
      if (e.pointerType !== 'mouse') return;
      var p = sous(e);
      survol = true;
      plan.classList.toggle('sur', !!p);
      if (p !== vise) montrer(p);
      return;
    }
    var dx = e.clientX - tenu.x; var dy = e.clientY - tenu.y; var t = performance.now();
    var dt = Math.max(0.008, (t - tenu.t) / 1000);
    tenu.x = e.clientX; tenu.y = e.clientY; tenu.t = t; tenu.bouge += Math.abs(dx) + Math.abs(dy);
    if (tenu.bouge > tenu.seuil) { if (vise || vers) montrer(null); geste.classList.add('fait'); }
    var k = 1 / (cadre.r * RAD);
    vue.lon -= dx * k; vue.lat = Math.max(-POLE, Math.min(POLE, vue.lat + dy * k));
    elan.lon = elan.lon * 0.6 - dx * k / dt * 0.4; elan.lat = elan.lat * 0.6 + dy * k / dt * 0.4;
  });
  function lacher(e) {
    if (!tenu) return;
    var t = tenu; tenu = null;
    plan.classList.remove('tenu');
    if (performance.now() - t.t > 90 || CALME.matches) elan.lon = elan.lat = 0;
    if (t.bouge > t.seuil) repos = performance.now() + REPOS;
    else if (e.type === 'pointerup') montrer(sous(e), true);
  }
  plan.addEventListener('pointerup', lacher);
  plan.addEventListener('pointercancel', lacher);
  // Un doigt qui se lève « quitte » le globe aussitôt : ce qu'il vient de toucher doit rester montré.
  plan.addEventListener('pointerleave', function (e) {
    if (e.pointerType !== 'mouse' || tenu) return;
    survol = false; plan.classList.remove('sur');
    if (vise) montrer(null);
  });

  pause.addEventListener('click', function () { arrete = !arrete; direPause(); });
  function direPause() { pause.textContent = arrete ? pause.dataset.reprendre : pause.dataset.arreter; }

  // ---- En direct ---------------------------------------------------------------------------------------------------

  function relire() {
    if (document.hidden) return;
    if (vise) fiche.querySelector('small').textContent = heure(vise.fuseau);
    fetch(API, { credentials: 'omit' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (corps) {
      var lu = lirePays(corps, DONNEES.LIEUX);
      if (!lu) return;
      var cle = function (x) { return x.dernier + x.pays.map(function (p) { return p.iso; }); };
      if (etat && cle(lu) === cle(etat)) return;
      var neufs = arrivees(connus, lu);
      // Un pays garde son objet d'une lecture à l'autre : la fiche, la pastille et le bouton qui le montrent le suivent.
      lu.pays = lu.pays.map(function (p) { return trouver(p.iso) || Object.assign(p, coeur(sol, p.iso)); });
      connus = connus || {};
      lu.pays.forEach(function (p) { connus[p.iso] = true; p.nom = nomDuPays(p.iso); });
      planter(lu.pays);
      etat = lu;
      if (vise && !trouver(vise.iso)) montrer(null);
      if (vers && vers.region && !vers.iso && !lu.pays.some(function (p) { return p.region === vers.region; })) montrer(null);
      if (annonce.pays && !trouver(annonce.pays.iso)) taire();
      ecrire();
      eclairer();
      // Un seul à la fois : les autres sont déjà allumés dans la liste et sur le globe.
      if (neufs.length) annoncer(trouver(neufs[neufs.length - 1].iso));
    }).catch(function () { /* L'API ne répond pas : la page garde ce qu'elle montre, et relit dans une minute. */ });
  }

  if (!gl || !preparer()) {
    // Sans WebGL, la liste reste : elle dit les mêmes pays.
    gl = null;
    scene.hidden = true;
  } else {
    terre.addEventListener('webglcontextlost', function (e) { e.preventDefault(); perdu = true; });
    terre.addEventListener('webglcontextrestored', function () { perdu = !preparer(); relancer(); });
    new ResizeObserver(mesurer).observe(scene);
    mesurer();
    new IntersectionObserver(function (v) { visible = v[v.length - 1].isIntersecting; relancer(); }).observe(scene);
    relancer();
    direPause();
    pause.hidden = geste.hidden = false;
  }
  brancher(liste);
  brancher(ligne);
  relire();
  setInterval(relire, 60000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { relire(); relancer(); } });
})();
