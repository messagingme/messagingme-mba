// Commun aux pages de la vitrine : l'en-tête collant et ses menus. Puis, page par page, ce qui ne
// sert qu'à une page (chaque bloc ne fait rien si la page n'a pas l'élément qu'il vise).
(function () {
  // L'en-tête prend son fond dès que la sentinelle du haut de page sort de l'écran (jamais d'écouteur de défilement).
  var barre = document.querySelector('.barre'), sentinelle = document.querySelector('.sentinelle');
  if (barre && sentinelle) {
    if (!('IntersectionObserver' in window)) barre.classList.add('defile');
    else new IntersectionObserver(function (e) { barre.classList.toggle('defile', !e[0].isIntersecting); }).observe(sentinelle);
  }
  // Le menu est un <details> : il s'ouvre et se ferme sans script, au clavier compris. Ceci le referme seulement
  // au clic hors du menu, et à Échap en rendant le focus à son bouton.
  var menus = [].slice.call(document.querySelectorAll('details.menu, details.burger, details.langues'));
  document.addEventListener('click', function (e) {
    var lien = e.target.closest && e.target.closest('a[href]');
    menus.forEach(function (m) { if (m.open && (!m.contains(e.target) || lien)) m.open = false; });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    menus.forEach(function (m) { if (m.open) { m.open = false; m.querySelector('summary').focus(); } });
  });
  // La planète des langues (2026-12-17) : un <details> aussi, qui s'ouvre au clic et au clavier sans script. À la souris,
  // elle s'ouvre au survol et se referme quand la souris quitte la planète ET sa liste : le pont invisible de la liste
  // (site.css) couvre le vide entre les deux, la souris qui descend vers la liste ne la quitte donc jamais. Le clic qui
  // suit un survol laisse la liste ouverte, comme les cascades.
  document.querySelectorAll('details.langues').forEach(function (l) {
    l.addEventListener('pointerenter', function (e) {
      if (e.pointerType !== 'mouse' || l.open) return;
      l.open = true; l.dataset.survol = '';
    });
    l.addEventListener('pointerleave', function (e) {
      if (e.pointerType === 'mouse' && 'survol' in l.dataset) { l.open = false; delete l.dataset.survol; }
    });
    l.querySelector('summary').addEventListener('click', function (e) {
      if (l.open && 'survol' in l.dataset) e.preventDefault();
      delete l.dataset.survol;
    });
  });
  // Les entrées en cascade (Solutions, Ressources) : une seule ouverte à la fois, même là où `details[name]` n'existe pas
  // (Safari avant 17.2). À la souris, une entrée s'ouvre aussi au survol, après un arrêt : 150 ms quand rien n'est
  // ouvert, 400 ms quand une voisine l'est, car la souris qui part en diagonale vers le panneau ouvert traverse alors
  // la ligne voisine, et la déplier fermerait le panneau visé sous le pointeur (mesuré : 150 ms ne suffisaient pas).
  // Une entrée qui a sa page (Documentation développeurs, Outils gratuits, Guides : `data-page`, Julien, 2026-12-16)
  // mène à cette page au clic, au bureau comme dans le burger ; au bureau, le survol déplie toujours sa cascade.
  // Sans script, l'entrée se déplie comme les autres.
  document.querySelectorAll('details[data-page] > summary').forEach(function (s) {
    s.addEventListener('click', function (e) { e.preventDefault(); window.location.href = s.parentNode.dataset.page; });
  });
  document.querySelectorAll('details.menu-cascade').forEach(function (c) {
    var attente;
    var soeurs = function () { return [].filter.call(c.parentNode.children, function (s) { return s !== c && s.matches('details.menu-cascade'); }); };
    c.addEventListener('toggle', function () {
      if (c.open) soeurs().forEach(function (s) { s.open = false; });
    });
    c.addEventListener('pointerenter', function (e) {
      if (e.pointerType !== 'mouse' || c.open) return;
      var voisineOuverte = soeurs().some(function (s) { return s.open; });
      attente = setTimeout(function () { c.open = true; c.dataset.survol = ''; }, voisineOuverte ? 400 : 150);
    });
    // Le clic qui suit un survol arrive presque toujours après l'ouverture : il refermerait le panneau sous le pointeur.
    // Le premier clic sur une entrée ouverte par le survol la laisse donc ouverte ; le suivant la referme.
    c.querySelector('summary').addEventListener('click', function (e) {
      clearTimeout(attente);
      if (c.open && 'survol' in c.dataset) e.preventDefault();
      delete c.dataset.survol;
    });
    c.addEventListener('pointerleave', function () { clearTimeout(attente); });
  });
})();

// La une de l'accueil : ses deux téléphones penchent un peu vers la souris, celui de devant plus que celui du fond
// (la profondeur). Leur pose de repos est `rotate:5 -14 .6 14.9deg` (site.css), soit à peu près 5°, -14° et 0,6° autour
// de x, y et z : pour de petits angles les rotations s'ajoutent, on écrit donc l'axe et l'angle de la somme. Souris
// seulement, et rien pour qui a demandé moins de mouvement.
(function () {
  var scene = document.querySelector('.une .scene');
  if (!scene || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var tels = [].slice.call(scene.querySelectorAll('.tel')), image = 0;
  var pencher = function (x, y) {
    tels.forEach(function (t) {
      var force = t.classList.contains('tel-wa') ? 5 : 3;
      var rx = 5 - y * force, ry = -14 + x * force;
      t.style.rotate = rx + ' ' + ry + ' .6 ' + Math.sqrt(rx * rx + ry * ry + .36).toFixed(2) + 'deg';
    });
  };
  window.addEventListener('pointermove', function (e) {
    if (e.pointerType !== 'mouse' || image) return;
    image = requestAnimationFrame(function () {
      image = 0;
      var r = scene.getBoundingClientRect();
      var x = (e.clientX - r.left - r.width / 2) / innerWidth, y = (e.clientY - r.top - r.height / 2) / innerHeight;
      pencher(Math.max(-1, Math.min(1, x * 2)), Math.max(-1, Math.min(1, y * 2)));
    });
  });
  document.documentElement.addEventListener('pointerleave', function () { tels.forEach(function (t) { t.style.rotate = ''; }); });
})();

// La 404 sert toutes les adresses : sous /en/, elle montre son texte anglais (qui porte son propre lang="en" : l'en-tête et le
// pied, eux, restent français) et son titre anglais (`data-titre`) ; de même sous le préfixe de chaque langue du site.
(function () {
  var fr = document.querySelector('[data-langue="fr"]');
  var langue = (/^\/([a-z]{2})\//.exec(location.pathname) || [])[1];
  var autre = langue && document.querySelector('[data-langue="' + langue + '"]');
  if (!fr || !autre || autre === fr) return;
  fr.hidden = true; autre.hidden = false;
  document.title = autre.getAttribute('data-titre');
})();

// Chacun arrive dans sa langue (2026-12-29, `scripts/vitrine/langue.ts`). Vercel redirige l'accueil ; ici, les autres pages
// françaises suivent leur `hreflang`, d'après `/langue.json`, que Vercel sert selon le pays (en français à un robot). Seulement à
// l'arrivée, jamais depuis le site ni la console. Un clic sur la planète est retenu un an et l'emporte sur le pays.
(function () {
  document.querySelectorAll('a.langue[hreflang]').forEach(function (a) {
    a.addEventListener('click', function () {
      document.cookie = 'mm-langue=' + a.getAttribute('hreflang').slice(0, 2) + '; path=/; max-age=31536000; SameSite=Lax; Secure';
    });
  });
  // Le retour d'un formulaire arrive sans page d'avant (l'API n'en envoie pas) : il reste dans la langue du formulaire.
  // Un lien de nos e-mails dit sa langue (`?langue=fr`) : écrit à quelqu'un qui lit le français, il la garde où qu'il soit.
  if (document.querySelector('.c-merci') || /[?&](erreur|langue)=/.test(location.search)) return;
  if (document.documentElement.lang !== 'fr' || /^https:\/\/(app\.messagingme\.fr|console\.messagingme\.app)\//.test(document.referrer)) return;
  var aller = function (langue) {
    var jumelle = langue !== 'fr' && document.querySelector('link[rel="alternate"][hreflang^="' + langue + '"]');
    if (!jumelle) return;
    // Le site d'avant passe dans l'adresse (`depuis`) : la page d'arrivée ne verrait que celle-ci, et la provenance serait perdue.
    var recherche = location.search, avant = 'direct';
    try { avant = new URL(document.referrer).hostname; } catch (e) {}
    recherche += (recherche ? '&' : '?') + 'depuis=' + encodeURIComponent(avant);
    location.replace(new URL(jumelle.getAttribute('href')).pathname + recherche + location.hash);
  };
  var choix = /(?:^|; )mm-langue=([a-z]{2})(?:;|$)/.exec(document.cookie);
  if (choix) aller(choix[1]);
  else if (window.fetch) fetch('/langue.json').then(function (r) { return r.ok ? r.json() : 'fr'; }).then(aller).catch(function () {});
})();

// Pages fonctionnalités. Chaque bloc ne fait rien si la page n'a pas l'élément qu'il vise.
(function () {
  // Au téléphone, un film qui a une version verticale (data-vertical) la prend, avec son affiche. Même seuil que
  // la règle « .js .f-video[data-vertical] » de site.css, qui donne au cadre sa forme dès le premier affichage.
  if (matchMedia('(max-width: 640px)').matches) {
    document.querySelectorAll('.f-video[data-vertical]').forEach(function (v) {
      v.src = v.dataset.vertical; v.poster = v.dataset.afficheVerticale;
    });
  }

  if (!('IntersectionObserver' in window)) return;
  var calme = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Le film part, muet, quand il est à moitié à l'écran, et s'arrête quand il en sort. Pour qui a demandé moins
  // de mouvement, rien ne démarre seul : les commandes restent là. Sauf un film du centre d'aide (`.aide-film`) : une
  // page qu'on rouvre souvent ne recharge pas quatre ou cinq mégaoctets à chaque visite, on le lance soi-même.
  document.querySelectorAll('.f-video:not(.aide-film)').forEach(function (v) {
    if (calme) return;
    new IntersectionObserver(function (e) {
      if (e[0].isIntersecting) { v.muted = true; var p = v.play(); if (p && p.catch) p.catch(function () {}); }
      else if (!v.paused) v.pause();
    }, { threshold: 0.5 }).observe(v);
  });

  // Les vignettes de la page chapeau : le film du cas joue au survol, s'arrête à la sortie.
  document.querySelectorAll('.hub-carte').forEach(function (a) {
    var v = a.querySelector('.hub-mini');
    if (!v || calme) return;
    a.addEventListener('mouseenter', function () { var p = v.play(); if (p && p.catch) p.catch(function () {}); });
    a.addEventListener('mouseleave', function () { v.pause(); });
  });

  // L'écran collant suit l'étape la plus proche du milieu de la fenêtre. On la RECALCULE à chaque signal plutôt
  // que de suivre le franchissement d'une ligne : un saut (ancre, retour en haut) ne laisse pas d'état périmé.
  document.querySelectorAll('.f-pas').forEach(function (bloc) {
    var etapes = [].slice.call(bloc.querySelectorAll('.f-etape')), images = [].slice.call(bloc.querySelectorAll('.f-ecran img'));
    var courant = 0;
    var choisir = function () {
      var milieu = window.innerHeight / 2, meilleur = 0, ecart = Infinity;
      etapes.forEach(function (li, k) {
        var r = li.getBoundingClientRect(), d = Math.abs((r.top + r.bottom) / 2 - milieu);
        if (d < ecart) { ecart = d; meilleur = k; }
      });
      if (meilleur === courant) return;
      courant = meilleur;
      etapes.forEach(function (li, k) { li.classList.toggle('actif', k === courant); });
      images.forEach(function (img, k) { img.classList.toggle('actif', k === courant); });
    };
    var seuils = [];
    for (var s = 0; s <= 20; s++) seuils.push(s / 20);
    var io = new IntersectionObserver(choisir, { threshold: seuils });
    etapes.forEach(function (li) { io.observe(li); });
  });

  // Les marches de l'entonnoir et le nombre de la page Chaînes s'animent une fois, à leur arrivée.
  var revele = new IntersectionObserver(function (entrees) {
    entrees.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('vu'); revele.unobserve(e.target); } });
  }, { threshold: 0.35 });
  document.querySelectorAll('.f-revele').forEach(function (el) { revele.observe(el); });
})();

// Page développeurs (lot 18) : le bouton « Copier » de la commande, et le terminal qui rejoue sa séance en boucle,
// SEULEMENT quand il est à l'écran. Le minutage des lignes est dans leur `--t`. Rien ne tourne pour qui a demandé
// moins de mouvement : la séance y reste affichée, finie.
(function () {
  // Le bouton ne se montre que si le navigateur sait copier ; le résultat, réussi ou non, est dit au bouton et à la
  // zone de statut qui le suit, pour un lecteur d'écran.
  document.querySelectorAll('.dev-copier').forEach(function (b) {
    var cible = document.getElementById(b.getAttribute('aria-controls')), libelle = b.textContent;
    var statut = b.nextElementSibling && b.nextElementSibling.classList.contains('dev-statut') ? b.nextElementSibling : null;
    if (!cible || !navigator.clipboard) return;
    b.classList.add('pret');
    var dire = function (texte) {
      b.textContent = texte;
      if (statut) statut.textContent = texte;
      setTimeout(function () { b.textContent = libelle; if (statut) statut.textContent = ''; }, 2000);
    };
    b.addEventListener('click', function () {
      navigator.clipboard.writeText(cible.textContent.trim()).then(function () { dire(b.dataset.copie); }, function () { dire(b.dataset.echec); });
    });
  });

  // « Avec votre IA » : les volets Build et Run (2026-11-18). Dans chaque colonne, le volet ouvert rejoue sa séance
  // (chaque ligne à son `--t`, la fenêtre suit la dernière), sa barre court, puis le volet suivant s'ouvre. Survol ou
  // focus : pause, la séance affichée finie. Un clic choisit un volet et arrête la colonne. Rien ne tourne hors de
  // l'écran. Sans IntersectionObserver ou pour qui a demandé moins de mouvement : volets finis, titre « votre IA ».
  var colonnes = [].slice.call(document.querySelectorAll('.ia-colonne'));
  if (!colonnes.length || matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) return;
  document.documentElement.classList.add('ia-anime');
  var noms = [].slice.call(document.querySelectorAll('.ia-moteur > .ia-nom')), n = 0;
  if (noms.length) setInterval(function () {
    var avant = noms[n]; n = (n + 1) % noms.length;
    avant.classList.remove('actif'); avant.classList.add('sort');
    noms[n].classList.remove('sort'); noms[n].classList.add('actif');
  }, 2400);
  var quand = function (li) { return (parseFloat(li.style.getPropertyValue('--t')) || 0) * 1000; };
  colonnes.forEach(function (col) {
    var volets = [].slice.call(col.querySelectorAll('details.ia-volet'));
    var minuteries = [], courant = null, visible = false, choisi = false, enPause = false;
    var arreter = function () { minuteries.forEach(clearTimeout); minuteries = []; };
    var enBas = function (v, doux) { var d = v.querySelector('.ia-demo'); d.scrollTo({ top: d.scrollHeight, behavior: doux ? 'smooth' : 'auto' }); };
    var suivant = function (v) { return volets[(volets.indexOf(v) + 1) % volets.length]; };
    // La barre court sur `duree` puis le volet suivant s'ouvre, sauf si l'on a choisi un volet.
    var avancer = function (v, duree) {
      v.style.setProperty('--duree', duree + 'ms');
      v.classList.remove('joue'); void v.offsetWidth; v.classList.add('joue');
      if (!choisi) minuteries.push(setTimeout(function () { suivant(v).open = true; }, duree));
    };
    var jouer = function (v) {
      arreter(); courant = v;
      volets.forEach(function (w) { if (w !== v) w.classList.remove('joue', 'rejoue'); });
      var lignes = [].slice.call(v.querySelectorAll('.ia-seance > li'));
      lignes.forEach(function (li) { li.classList.remove('vu'); });
      v.classList.add('rejoue'); enBas(v, false);
      lignes.forEach(function (li) { minuteries.push(setTimeout(function () { li.classList.add('vu'); enBas(v, true); }, quand(li))); });
      var fin = Math.max.apply(null, lignes.map(quand));
      minuteries.push(setTimeout(function () { v.classList.remove('rejoue'); }, fin + 300));
      avancer(v, fin + 2800);
    };
    volets.forEach(function (v) {
      v.addEventListener('toggle', function () {
        if (!v.open) return;
        volets.forEach(function (w) { if (w !== v) { w.open = false; w.classList.remove('joue', 'rejoue'); } });
        if (visible && !enPause) jouer(v);
        else { courant = v; v.querySelectorAll('.ia-seance > li').forEach(function (li) { li.classList.add('vu'); }); }
      });
      // Le volet ouvert ne se referme pas sur lui-même : une colonne en montre toujours un.
      v.querySelector('summary').addEventListener('click', function (e) {
        choisi = true;
        if (v.open) e.preventDefault();
      });
    });
    var pause = function () {
      if (enPause || !courant) return;
      enPause = true; arreter(); col.classList.add('pause');
      courant.classList.remove('rejoue');
      courant.querySelectorAll('.ia-seance > li').forEach(function (li) { li.classList.add('vu'); });
    };
    var reprise = function () {
      if (!enPause) return;
      enPause = false; col.classList.remove('pause');
      if (courant && visible) { courant.classList.remove('joue'); avancer(courant, 2800); }
    };
    col.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') pause(); });
    col.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') reprise(); });
    col.addEventListener('focusin', pause);
    col.addEventListener('focusout', function (e) { if (!col.contains(e.relatedTarget)) reprise(); });
    new IntersectionObserver(function (e) {
      visible = e[0].isIntersecting;
      if (!visible) { arreter(); return; }
      if (enPause) return;
      var ouvert = volets.filter(function (v) { return v.open; })[0];
      if (ouvert) jouer(ouvert); else volets[0].open = true;
    }, { threshold: 0.3 }).observe(col);
  });
})();

// Page contact. Le formulaire part SANS script (formulaire HTML natif, l'API répond par une redirection) ; ceci
// ajoute seulement le message d'erreur au retour, le brouillon gardé le temps de l'onglet, et le bouton désactivé
// pendant l'envoi. Le stockage peut être refusé (navigation privée) : tout est dans des try.
(function () {
  // Un brouillon PAR formulaire : le contact et le livre blanc ont des champs du même nom (`nom`, `email`) qui ne
  // veulent pas dire la même chose (« Nom et prénom » d'un côté, le nom de famille de l'autre).
  var CLES = ['engageme-contact', 'engageme-livre-blanc'];
  if (document.querySelector('.c-merci')) { try { CLES.forEach(function (k) { sessionStorage.removeItem(k); }); } catch (e) {} return; }
  var form = document.querySelector('form.c-form');
  if (!form) return;
  var CLE = /\/vitrine\/livre-blanc$/.test(form.getAttribute('action') || '') ? CLES[1] : CLES[0];
  var champs = [].slice.call(form.querySelectorAll('input[name]:not([name="site"]), textarea[name]'));
  // Une case se garde par `checked`, jamais par sa valeur (toujours « oui ») : sinon un retour en erreur la décoche,
  // et le visiteur qui avait accepté WhatsApp repart sans, sans le voir.
  try {
    var brouillon = JSON.parse(sessionStorage.getItem(CLE) || '{}');
    champs.forEach(function (c) {
      if (c.type === 'checkbox') { if (typeof brouillon[c.name] === 'boolean') c.checked = brouillon[c.name]; }
      else if (typeof brouillon[c.name] === 'string' && !c.value) c.value = brouillon[c.name];
    });
  } catch (e) {}
  // Venu d'un bouton « Demander une démo » : le message est pré-rempli avec la fonctionnalité, si rien n'est déjà
  // écrit. Seules les pages connues : aucun texte n'est recopié de l'adresse. La page anglaise
  // (`<html lang="en">`) a ses phrases, la portugaise aussi (`pt-BR`, 2026-12-17) ; les clés restent les adresses
  // françaises, que leurs liens gardent.
  // Les langues d'après portent leurs textes dans leur propre fichier (`/textes/<langue>.js`), chargé par leurs seules pages.
  var L = window.MM_TEXTES;
  var EN = document.documentElement.lang === 'en';
  var PT = document.documentElement.lang === 'pt-BR';
  var DEMOS = L ? L.demos : PT ? {
    'csm-virtuel': 'CSM virtual',
    'campagnes-et-scenarios': 'Campanhas e cenários',
    'publicites-click-to-whatsapp': 'Anúncios Click-to-WhatsApp',
    'chaines-whatsapp': 'Canais do WhatsApp',
    'conversations-en-actions': 'Análise das conversas',
    'whatsapp-et-rcs': 'WhatsApp e RCS',
    'pilotage-des-couts': 'Controle de custos',
    'inbox-partagee': 'Inbox compartilhada',
    'hubspot': 'Integração com HubSpot',
    'salesforce': 'Salesforce',
    'dynamics': 'Dynamics 365',
    'klaviyo': 'Klaviyo'
  } : EN ? {
    'csm-virtuel': 'Virtual CSM',
    'campagnes-et-scenarios': 'Campaigns and scenarios',
    'publicites-click-to-whatsapp': 'Click-to-WhatsApp ads',
    'chaines-whatsapp': 'WhatsApp Channels',
    'conversations-en-actions': 'Conversation analysis',
    'whatsapp-et-rcs': 'WhatsApp and RCS',
    'pilotage-des-couts': 'Cost control',
    'inbox-partagee': 'Shared inbox',
    'hubspot': 'HubSpot integration',
    'salesforce': 'Salesforce',
    'dynamics': 'Dynamics 365',
    'klaviyo': 'Klaviyo'
  } : {
    'csm-virtuel': 'CSM virtuel',
    'campagnes-et-scenarios': 'Campagnes et scénarios',
    'publicites-click-to-whatsapp': 'Publicités Click-to-WhatsApp',
    'chaines-whatsapp': 'Chaînes WhatsApp',
    'conversations-en-actions': 'Analyse de conversations',
    'whatsapp-et-rcs': 'WhatsApp et RCS',
    'pilotage-des-couts': 'Pilotage des coûts',
    'inbox-partagee': 'Inbox partagée',
    'hubspot': 'Intégration HubSpot',
    'salesforce': 'Salesforce',
    'dynamics': 'Dynamics 365',
    'klaviyo': 'Klaviyo'
  };
  var cle = new URLSearchParams(location.search).get('demo');
  var demo = DEMOS[cle];
  var message = form.querySelector('textarea[name="message"]');
  // La démo Shopify dure 15 minutes et commence par la boutique (Julien, 2026-12-04) : le message le dit, et laisse
  // l'adresse de la boutique à écrire.
  if (cle === 'shopify' && message && !message.value) message.value = L ? L.demoShopify : PT ? 'Olá, gostaria de uma demonstração de 15 minutos da Messaging Me para Shopify. Minha loja: ' : EN ? 'Hello, I would like a 15-minute Shopify demo of Messaging Me. My store: ' : 'Bonjour, je souhaite une démo Shopify de Messaging Me, de 15 minutes. Ma boutique : ';
  else if (demo && message && !message.value) message.value = L ? L.demo.replace('{demo}', demo) : PT ? 'Olá, gostaria de uma demonstração da Messaging Me: ' + demo + '.'
    : EN ? 'Hello, I would like a demo of Messaging Me: ' + demo + '.' : 'Bonjour, je souhaite une démo de Messaging Me : ' + demo + '.';
  // Venu du centre d'aide (« Une question sans réponse ? ») : le message cite l'adresse de la page. Seul un NOM de page
  // passe (lettres, chiffres, tirets), jamais un texte libre recopié de l'adresse, comme pour les démos.
  var aide = new URLSearchParams(location.search).get('aide');
  if (aide && /^[a-z0-9-]{1,80}$/.test(aide) && message && !message.value) {
    // Le nom est celui de la page française : hors de l'anglais, le message cite donc son adresse française, qui existe.
    message.value = L
      ? L.aide.replace('{page}', location.origin + '/aide/' + aide + '/')
      : PT
      ? 'Olá, tenho uma pergunta sobre a página de ajuda ' + location.origin + '/aide/' + aide + '/: '
      : EN
      ? 'Hello, I have a question about the help page ' + location.origin + '/en/help/' + aide + '/: '
      : 'Bonjour, j’ai une question sur la page d’aide ' + location.origin + '/aide/' + aide + '/ : ';
  }
  form.addEventListener('input', function () {
    var b = {};
    champs.forEach(function (c) { b[c.name] = c.type === 'checkbox' ? c.checked : c.value; });
    try { sessionStorage.setItem(CLE, JSON.stringify(b)); } catch (e) {}
  });

  var MESSAGES = L ? L.erreurs : PT ? {
    champs: 'Um campo está faltando ou não é válido. Confira o formulário e envie de novo.',
    trop: 'Muitas mensagens neste momento: tente de novo em alguns minutos, ou escreva para ',
    envoi: 'Não foi possível enviar sua mensagem. Tente de novo, ou escreva para '
  } : EN ? {
    champs: 'A field is missing or invalid. Check the form, then send it again.',
    trop: 'Lots of messages right now: try again in a few minutes, or write to us at ',
    envoi: 'Your message could not be sent. Try again, or write to us at '
  } : {
    champs: 'Un champ manque ou n’est pas valide. Vérifiez le formulaire, puis renvoyez-le.',
    trop: 'Beaucoup de messages en ce moment : réessayez dans quelques minutes, ou écrivez-nous à ',
    envoi: 'Votre message n’a pas pu partir. Réessayez, ou écrivez-nous à '
  };
  var code = new URLSearchParams(location.search).get('erreur');
  var zone = form.querySelector('.c-erreur');
  if (zone && MESSAGES[code]) {
    zone.textContent = MESSAGES[code];
    if (code !== 'champs') {
      var a = document.createElement('a');
      a.href = 'mailto:contact@messagingme.fr';
      a.textContent = 'contact@messagingme.fr';
      zone.appendChild(a);
      zone.appendChild(document.createTextNode('.'));
    }
    zone.hidden = false;
  }

  // Un seul envoi par clic ; le bouton revient si la page est rouverte par le bouton « Retour » du navigateur.
  var bouton = form.querySelector('button[type="submit"]');
  form.addEventListener('submit', function () { setTimeout(function () { bouton.disabled = true; }, 0); });
  window.addEventListener('pageshow', function () { bouton.disabled = false; });
})();

// Centre d'aide : le filtre du menu. La saisie passe par la même normalisation que les mots de chaque entrée
// (`motsDeRecherche`, scripts/vitrine/aide.ts) : minuscules, sans accents, sans ponctuation. Une rubrique vide se masque.
// Sur l'accueil, la même recherche filtre les cartes : le carrousel s'efface pendant qu'on cherche, et une phrase dit
// quand plus rien ne correspond.
(function () {
  var champ = document.querySelector('.aide-recherche');
  if (!champ) return;
  var normaliser = function (t) {
    // Les accents décomposés par NFD (U+0300 à U+036F), sans `\p{M}` : un navigateur sans échappement de propriété
    // Unicode refuserait d'analyser TOUT site.js, et chaque page perdrait ses scripts (relecture du lot 3).
    return t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  };
  var rubriques = [].slice.call(document.querySelectorAll('.aide-rubrique'));
  var videos = document.querySelector('.aide-videos');
  var aucun = document.querySelector('.aide-aucun');
  champ.addEventListener('input', function () {
    var mots = normaliser(champ.value).split(' ').filter(Boolean);
    var total = 0;
    rubriques.forEach(function (r) {
      var visibles = 0;
      [].slice.call(r.querySelectorAll('[data-mots]')).forEach(function (a) {
        var dedans = a.getAttribute('data-mots');
        var garde = mots.every(function (m) { return dedans.indexOf(m) >= 0; });
        a.hidden = !garde;
        if (garde) visibles++;
      });
      r.hidden = visibles === 0;
      total += visibles;
    });
    if (videos) videos.hidden = mots.length > 0;
    if (aucun) aucun.hidden = total > 0;
  });
})();

// Accueil du centre d'aide : la barre latérale. Choisir une section garde son ancre (la page défile jusqu'à elle) et
// déplie la liste de ses guides en repliant les autres ; une adresse arrivée avec une ancre déplie la sienne.
(function () {
  var liens = [].slice.call(document.querySelectorAll('.aide-sections .aide-section-lien'));
  if (!liens.length) return;
  var ouvrir = function (ancre) {
    liens.forEach(function (a) {
      var section = a.parentNode.classList.contains('aide-section') ? a.parentNode : null;
      if (!section) return;
      var ouverte = a.getAttribute('href') === ancre;
      section.classList.toggle('ouverte', ouverte);
      a.setAttribute('aria-expanded', String(ouverte));
    });
  };
  liens.forEach(function (a) { a.addEventListener('click', function () { ouvrir(a.getAttribute('href')); }); });
  window.addEventListener('hashchange', function () { ouvrir(location.hash); });
  ouvrir(location.hash);
})();

// Accueil du centre d'aide : le carrousel des films. Les boutons avancent d'un film, s'éteignent aux deux bouts ; un
// seul film joue à la fois, et celui qui sort de l'écran s'arrête.
(function () {
  var piste = document.querySelector('.aide-carrousel');
  if (!piste) return;
  var boutons = [].slice.call(document.querySelectorAll('.aide-carrousel-bouton'));
  var pas = function () {
    var diapo = piste.querySelector('.aide-diapo');
    return diapo ? diapo.getBoundingClientRect().width + (parseFloat(getComputedStyle(piste).columnGap) || 0) : piste.clientWidth;
  };
  var bornes = function () {
    boutons.forEach(function (b) {
      b.disabled = b.getAttribute('data-sens') === '-1'
        ? piste.scrollLeft <= 1
        : piste.scrollLeft + piste.clientWidth >= piste.scrollWidth - 1;
    });
  };
  boutons.forEach(function (b) {
    b.addEventListener('click', function () {
      piste.scrollBy({ left: Number(b.getAttribute('data-sens')) * pas(), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    });
  });
  piste.addEventListener('scroll', bornes, { passive: true });
  window.addEventListener('resize', bornes);
  bornes();
  var films = [].slice.call(piste.querySelectorAll('video'));
  films.forEach(function (v) {
    v.addEventListener('play', function () { films.forEach(function (f) { if (f !== v && !f.paused) f.pause(); }); });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (e) { if (!e[0].isIntersecting && !v.paused) v.pause(); }, { threshold: 0.3 }).observe(v);
    }
  });
})();

// Le dépannage du numéro (lot 4a de l'aide à la connexion) : « Claude Code ou Codex, ou la console ? » ne laisse que les
// symptômes du lieu choisi (`data-ou-pour`, la règle de `site.css`), « Tout voir » les rend tous, et le compte s'annonce.
// Sans script, le filtre reste caché et la liste entière se lit.
(function () {
  [].slice.call(document.querySelectorAll('[data-depannage]')).forEach(function (d) {
    var filtre = d.querySelector('[data-filtre]');
    if (!filtre) return;
    filtre.hidden = false;
    var choix = [].slice.call(filtre.querySelectorAll('[data-ou-choix]'));
    var compte = filtre.querySelector('[data-compte]');
    var symptomes = [].slice.call(d.querySelectorAll('[data-ou-pour]'));
    choix.forEach(function (b) {
      b.addEventListener('click', function () {
        var ou = b.getAttribute('data-ou-choix');
        if (ou) d.setAttribute('data-ou', ou); else d.removeAttribute('data-ou');
        choix.forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
        var n = symptomes.filter(function (s) { return !ou || (' ' + s.getAttribute('data-ou-pour') + ' ').indexOf(' ' + ou + ' ') >= 0; }).length;
        if (compte) compte.textContent = compte.getAttribute('data-compte').replace('{n}', n).replace('{total}', symptomes.length);
      });
    });
  });
})();

// Centre d'aide : la voie (2026-11-11). Ouverte depuis un « Démarrer » (?ou=claude ou ?ou=console), une page ne montre que
// ce qui sert cette voie (`data-voie`, la règle de site.css), son menu n'allume que l'entrée de cette section, le
// dépannage se filtre sur elle, et les liens vers les autres pages d'aide la gardent. Toute autre valeur est ignorée.
(function () {
  var ou = new URLSearchParams(location.search).get('ou');
  if (ou !== 'claude' && ou !== 'console') return;
  document.documentElement.setAttribute('data-ou', ou);
  var actifs = [].slice.call(document.querySelectorAll('.aide-nav a.actif'));
  if (actifs.length > 1) {
    actifs.forEach(function (a) {
      if (a.getAttribute('href').indexOf('ou=' + ou) < 0) { a.classList.remove('actif'); a.removeAttribute('aria-current'); }
    });
  }
  [].slice.call(document.querySelectorAll('main a[href^="/aide/"], main a[href^="/en/help/"]')).forEach(function (a) {
    var h = a.getAttribute('href');
    if (h.indexOf('?') >= 0 || /^\/(aide|en\/help)\/(#|$)/.test(h)) return;
    var i = h.indexOf('#');
    a.setAttribute('href', i < 0 ? h + '?ou=' + ou : h.slice(0, i) + '?ou=' + ou + h.slice(i));
  });
  var choix = document.querySelector('[data-depannage] [data-ou-choix="' + ou + '"]');
  if (choix) choix.click();
})();

// Le tunnel du numéro WhatsApp (la page « Démarrer », Boutiques Shopify, SaaS) : l'arbre de Julien (2026-10-30). Sans script,
// les questions restent cachées et toutes les issues se lisent en liste, chacune avec la situation qu'elle sert et les
// boutons de chaque offre. Avec lui, la question en cours s'affiche en grand sous l'étape et sa jauge ; chaque réponse
// (`data-vers`, ou la carte qui la porte) reste affichée, mise en évidence, et la suivante ou une issue apparaît plus bas
// (Julien, 2026-10-30 : « on garde le carré sélectionné et on passe à la question suivante plus bas ») ; une autre réponse
// cliquée sur une question déjà répondue efface tout ce qui la suivait et ouvre son chemin ; la réponse qui choisit
// l'offre (`data-offre`) ne laisse aux issues que les boutons de cette offre ; une réponse sans `data-vers` (« Je ne sais
// pas ») déplie l'aide de sa question ; « Copier » met la demande à coller dans Claude Code dans le presse-papiers ; une
// explication (`data-fenetre`) s'ouvre en fenêtre, par-dessus le tunnel ; `?offre=` dans l'adresse (free, pro, business, entreprise : les offres de la page Tarifs)
// répond à la première question à l'ouverture, sans prendre le focus. Depuis le 2026-11-13 (Julien : « quand le mec choisit
// une option, les autres disparaissent et celle qu'il a choisie vient au milieu »), une question répondue ne garde que sa
// réponse, au milieu et en blanc, reliée à la suivante par un fil ; recliquer cette réponse rouvre la question.
(function () {
  [].slice.call(document.querySelectorAll('[data-guide-numero]')).forEach(function (g) {
    var questions = g.querySelector('.bt-questions');
    var recommencer = g.querySelector('[data-recommencer]');
    var premiere = g.querySelector('[data-question]');
    var chemins = [].slice.call(g.querySelectorAll('.bt-chemin'));
    var progression = g.querySelector('[data-progression]');
    if (!questions || !recommencer || !premiere) return;
    var parcours = [premiere];
    // Le tunnel : « Question n », sa jauge sur le plus long parcours (`data-max`, calculé depuis l'arbre), l'issue en
    // dernière étape ; au bout, la jauge disparaît.
    var avancer = function (fin) {
      if (!progression) return;
      // Au bout des questions, plus de jauge (Julien, 2026-11-13) : l'issue se lit seule.
      progression.hidden = Boolean(fin);
      if (fin) return;
      var max = Number(progression.getAttribute('data-max')) || 1;
      progression.querySelector('[data-etape]').textContent = fin
        ? progression.getAttribute('data-fin')
        : progression.getAttribute('data-progression').replace('{n}', String(parcours.length));
      progression.querySelector('[data-jauge]').style.width = (fin ? 100 : Math.min(parcours.length, max) / (max + 1) * 100) + '%';
    };
    var montrer = function (cle) {
      chemins.forEach(function (c) { c.classList.toggle('actif', c.getAttribute('data-chemin') === cle); });
    };
    var effacer = function (q) {
      q.classList.remove('repondue', 'rouverte');
      // La question de l'offre effacée : plus d'offre choisie, les issues retrouvent les boutons des deux.
      if (q.querySelector('[data-offre]')) g.removeAttribute('data-offre');
      [].slice.call(q.querySelectorAll('[data-vers]')).forEach(function (b) { b.setAttribute('aria-pressed', 'false'); });
      var aide = q.querySelector('.bt-aide');
      var bouton = q.querySelector('[data-aide]');
      if (aide) aide.hidden = true;
      if (bouton) bouton.setAttribute('aria-expanded', 'false');
      [].slice.call(q.querySelectorAll('.bt-note-reponse')).forEach(function (n) { n.hidden = true; });
    };
    // Retire du parcours tout ce qui suit la question `q` : une réponse changée plus haut ouvre une autre branche.
    var couper = function (q) {
      parcours.splice(parcours.indexOf(q) + 1).forEach(function (x) { x.hidden = true; effacer(x); });
      montrer(null);
    };
    questions.hidden = false;
    g.setAttribute('data-pret', '');
    avancer(false);
    // « Copier » n'a de sens qu'avec le script : sans lui, la demande se sélectionne à la main.
    [].slice.call(g.querySelectorAll('[data-copier]')).forEach(function (b) { b.hidden = false; });
    var selectionner = function (cible) {
      var plage = document.createRange();
      plage.selectNodeContents(cible);
      var choix = window.getSelection();
      choix.removeAllRanges();
      choix.addRange(plage);
    };
    var doux = !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    // Le premier arrêt du focus dans une issue, quelle que soit l'offre : son titre (`tabindex="-1"`). Un lecteur d'écran
    // l'annonce, puis lit l'issue depuis le début (ce qu'elle dit, puis les étapes ou les boutons de l'offre choisie) ; au
    // clavier, la touche Tab mène ensuite à ses liens et boutons, dans l'ordre.
    var premierArret = function (issue) { return issue && issue.querySelector('h3[tabindex]'); };
    // La réponse choisie (2026-11-13) : les autres s'effacent, puis la question se replie (`repondue`) et la choisie glisse
    // de sa place au milieu. Une transformation rejoue l'écart entre sa position d'avant et celle d'après (FLIP) ; sans
    // animation (mouvement réduit, `?offre=` à l'ouverture), la question se replie tout de suite.
    var choisir = function (q, b, anime, suite) {
      var cible = b.closest('.bt-voie-choix') || b;
      if (!anime || !cible.animate) { q.classList.add('repondue'); suite(); return; }
      var autres = [].slice.call(q.querySelectorAll('.bt-voie-choix, .bt-reponses > .bouton')).filter(function (x) {
        return x !== cible && x.offsetParent !== null;
      });
      q.setAttribute('data-anime', '');
      var effaces = autres.map(function (x) {
        return x.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.94)' }], { duration: 200, easing: 'ease-in', fill: 'forwards' });
      });
      var replier = function () {
        var avant = cible.getBoundingClientRect();
        q.classList.add('repondue');
        effaces.forEach(function (a) { a.cancel(); });
        var apres = cible.getBoundingClientRect();
        if (apres.width > 0 && apres.height > 0) {
          cible.animate([
            { transformOrigin: '0 0', transform: 'translate(' + (avant.left - apres.left) + 'px,' + (avant.top - apres.top) + 'px) scale(' + (avant.width / apres.width) + ',' + (avant.height / apres.height) + ')' },
            { transformOrigin: '0 0', transform: 'none' },
          ], { duration: 560, easing: 'cubic-bezier(.2,.8,.2,1)' });
        }
        q.removeAttribute('data-anime');
        suite();
      };
      if (effaces.length === 0) replier(); else setTimeout(replier, 200);
    };
    // Une réponse donnée : sa question reste affichée, la réponse en évidence, et la suivante (ou l'issue) apparaît
    // dessous. `focus` vaut faux à l'ouverture de la page, quand l'adresse choisit l'offre : le focus et le défilement
    // restent au visiteur.
    var repondre = function (b, q, focus) {
      var vers = b.getAttribute('data-vers');
      couper(q);
      [].slice.call(q.querySelectorAll('[data-vers]')).forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      // Une réponse peut porter une note (où vérifier son compte Meta Business) : seule la sienne s'affiche.
      [].slice.call(q.querySelectorAll('.bt-note-reponse')).forEach(function (n) { n.hidden = n.id !== b.getAttribute('data-note'); });
      if (b.hasAttribute('data-offre')) g.setAttribute('data-offre', b.getAttribute('data-offre'));
      q.classList.remove('rouverte');
      var aideOuverte = q.querySelector('.bt-aide');
      if (aideOuverte) aideOuverte.hidden = true;
      recommencer.hidden = false;
      choisir(q, b, focus && doux, function () { suivre(vers, focus); });
    };
    // Ce qui vient après une réponse : la question suivante plus bas, ou l'issue.
    var suivre = function (vers, focus) {
      var suivante = g.querySelector('[data-question="' + vers + '"]');
      if (suivante) {
        // Une question partagée par deux branches suit celle qui y mène : on l'affiche à la suite du parcours, avant
        // « Recommencer », quel que soit son rang dans la page.
        questions.insertBefore(suivante, recommencer);
        suivante.hidden = false;
        parcours.push(suivante);
        avancer(false);
        // La question suivante apparaît plus bas : le focus va à sa première réponse, qu'un lecteur d'écran l'entende, et
        // elle glisse en vue.
        if (!focus) return;
        suivante.querySelector('[data-vers]').focus({ preventScroll: true });
        suivante.scrollIntoView({ block: 'center', behavior: doux ? 'smooth' : 'auto' });
      } else {
        montrer(vers);
        avancer(true);
        if (!focus) return;
        // L'issue est la fin du tunnel : le focus va à son titre (`premierArret`), et elle se montre en entier.
        var issue = g.querySelector('[data-chemin="' + vers + '"]');
        var arret = premierArret(issue);
        if (arret) arret.focus({ preventScroll: true });
        if (issue) issue.scrollIntoView({ block: 'nearest', behavior: doux ? 'smooth' : 'auto' });
      }
    };
    g.addEventListener('click', function (e) {
      var copier = e.target.closest && e.target.closest('[data-copier]');
      if (copier) {
        var demande = document.getElementById(copier.getAttribute('data-copier'));
        if (!demande) return;
        var copie = function () { copier.textContent = copier.getAttribute('data-copie'); };
        // Sans presse-papiers (page non sécurisée, refus du navigateur), la demande se sélectionne : un Ctrl+C suffit.
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(demande.textContent).then(copie, function () { selectionner(demande); });
        } else {
          selectionner(demande);
        }
        return;
      }
      var aide = e.target.closest && e.target.closest('[data-aide]');
      if (aide) {
        var texte = aide.closest('[data-question]').querySelector('.bt-aide');
        if (texte) texte.hidden = !texte.hidden;
        aide.setAttribute('aria-expanded', String(Boolean(texte) && !texte.hidden));
        return;
      }
      // Une explication (« Pourquoi un moyen de paiement ? », « Voir », 2026-12-30) : sa fenêtre s'ouvre sur place, sans
      // quitter le tunnel ni choisir la carte ; un navigateur sans fenêtre native suit le lien.
      var info = e.target.closest && e.target.closest('[data-fenetre]');
      if (info) {
        var fenetre = document.getElementById('fenetre-' + info.getAttribute('data-fenetre'));
        if (fenetre && fenetre.showModal) { e.preventDefault(); fenetre.showModal(); }
        return;
      }
      // Un lien de la carte s'ouvre dans un autre onglet sans la choisir (jaune 1 de la relecture du lot 3a) : sans ce
      // retour, le clic la choisissait puis quittait la page.
      if (e.target.closest && e.target.closest('.bt-voie-liens a[href]')) return;
      // Une carte se choisit d'un clic n'importe où sur elle, comme son bouton (le texte reste sélectionnable au clavier).
      var carte = e.target.closest && e.target.closest('.bt-voie-choix');
      var b = (e.target.closest && e.target.closest('[data-vers]')) || (carte && carte.querySelector('[data-vers]'));
      // Une carte grisée pour la formule choisie (`data-sauf`, la ligne de crédit en Free) ne se choisit pas d'un clic.
      var guide = b && b.closest('.bt-guide');
      if (b && guide && (' ' + (b.getAttribute('data-sauf') || '') + ' ').indexOf(' ' + guide.getAttribute('data-offre') + ' ') >= 0) return;
      if (b) {
        var q = b.closest('[data-question]');
        if (q.hasAttribute('data-anime')) return;
        // La réponse déjà choisie, recliquée, rouvre sa question (ou la referme) pour en changer ; une autre réponse change
        // le chemin à partir de cette question.
        if (b.getAttribute('aria-pressed') === 'true') {
          if (q.classList.contains('repondue')) q.classList.toggle('rouverte');
          return;
        }
        repondre(b, q, true);
        return;
      }
      if (e.target.closest && e.target.closest('[data-recommencer]')) {
        couper(premiere);
        effacer(premiere);
        recommencer.hidden = true;
        avancer(false);
        // « Recommencer » se cache : le focus revient à la première question plutôt que de se perdre.
        premiere.querySelector('[data-vers]').focus();
      }
    });
    // Un clic à côté d'une fenêtre d'explication la ferme, comme sa croix.
    [].slice.call(document.querySelectorAll('.bt-fen')).forEach(function (f) {
      f.addEventListener('click', function (e) { if (e.target === f) f.close(); });
    });
    var offre = (location.search.match(/[?&]offre=(free|solo|pro|business|entreprise)(?:&|$)/) || [])[1];
    var choisie = offre && premiere.querySelector('[data-vers][data-offre="' + offre + '"]');
    if (choisie) repondre(choisie, premiere, false);
  });
})();

// Les prix dans la monnaie du visiteur (2026-12-27). Les pages sont écrites en euros. Vercel répond à /prix.json par la
// table du pays du visiteur (vercel.json, `npm run vitrine:prix`), vide en euros : sans réponse, la page ne change pas.
// `data-prix` marque une zone où tout montant de la grille est un prix à nous ; ailleurs, seuls les chiffres des prix de nos
// formules (`data-offre`) changent. Un crédit, un tarif de Meta, un exemple restent en euros. `?devise=try` montre une monnaie.
(function () {
  var CHIFFRES = '[data-offre*=".prix-"],[data-offre*=".siege-"],[data-offre*=".pack-contacts-"]';
  if (!window.fetch || !document.querySelector('[data-prix],' + CHIFFRES)) return;
  var voulue = /[?&]devise=(eur|usd|gbp|brl|try)(&|$)/.exec(window.location.search);
  fetch(voulue ? '/prix/' + voulue[1] + '.json' : '/prix.json').then(function (r) { return r.ok ? r.json() : {}; }).then(function (tables) {
    var langue = document.documentElement.lang.slice(0, 2), prix = tables[langue];
    if (!prix) return;
    var euros = langue === 'en' ? /€(\d+(?:\.\d\d)?)(?![\d.,]*\d)/g : /(\d+(?:[.,\s]\d{3})*(?:,\d\d)?)\s€/g;
    // Le chiffre a sa balise, et « € » est dans le texte voisin : après lui en français et en portugais, avant en anglais.
    document.querySelectorAll(CHIFFRES).forEach(function (c) {
      var p = prix[c.textContent], avant = c.previousSibling, apres = c.nextSibling;
      if (!p) return;
      if (apres && /^\s€/.test(apres.data)) apres.data = apres.data.slice(2);
      else if (avant && /€$/.test(avant.data)) avant.data = avant.data.slice(0, -1);
      else return;
      c.textContent = p;
    });
    document.querySelectorAll('[data-prix]').forEach(function (zone) {
      var textes = document.createTreeWalker(zone, NodeFilter.SHOW_TEXT), t;
      while ((t = textes.nextNode())) {
        var ecrit = t.data.replace(euros, function (tout, n) { return prix[n] || tout; });
        if (ecrit !== t.data) t.data = ecrit;
      }
    });
  }).catch(function () {});
})();

// Les cookies de la vitrine : deux usages, chacun seulement avec l'accord du visiteur, et rien avant (ni script ni cookie).
// - `mesure` : Google Analytics 4, la propriété de www.messagingme.fr (plan docs/superpowers/plans/2026-11-06-ga4-vitrine.md).
//   Ses cookies `_ga*` sont posés sur messagingme.fr : www et app y lisent le même visiteur. Aucune fonction publicitaire.
//   Trois événements, que Julien marque « clés » dans GA4 : `clic_console`, `contact_envoye`, `interet_developpeur`.
// - `pub` : le pixel de Meta (spec docs/superpowers/specs/2026-10-30-pixel-meta-design.md). Il n'envoie que `PageView` :
//   les segments se font chez Meta, par l'adresse de la page, et les conversions partent de notre serveur. Après accord, un
//   clic vers la console lui passe `fbc` et `fbp` dans l'adresse, pour que Meta relie une inscription au clic sur sa
//   publicité. Rien du `fbclid` n'est gardé avant l'accord : un visiteur qui accepte sur sa deuxième page perd
//   l'attribution de son clic.
// La bannière propose « Tout refuser » et « Tout accepter », chacun en un clic et au même endroit (c'est ce que la loi demande ;
// l'accord peut être mis en avant, Julien, 2026-12-22), et « Personnaliser », qui montre une case par usage. Le choix est retenu
// six mois, puis redemandé ; « Gérer les cookies » du pied rouvre la bannière. Un choix gardé avant la mesure
// (`{ choix, le }`, le pixel seul) vaut encore pour le pixel, et la bannière revient poser la question de la mesure,
// usage nouveau. Le stockage peut être refusé (navigation privée) : tout est dans des try, et la bannière revient alors à
// chaque page. `tests/vitrine-cookies.test.ts` exécute ce bloc sur un faux document.
// UNE SEULE QUESTION POUR LE SITE ET L'INSCRIPTION (plan docs/superpowers/plans/2026-12-22-mesure-des-inscriptions.md) : le
// texte couvre aussi les pages d'entrée de la console et le compte créé, et le choix gardé le dit (`v: 2`). Un lien vers la
// console lui passe ce choix (`accord`) et d'où vient la visite (`src`). Un accord plus ancien vaut encore ici, mais ne
// couvre pas l'inscription : il ne voyage pas, et la console ne pose pas la question : le clic qui crée l'espace y vaut accord (`web/lib/mesure.ts`).
(function () {
  // Le site d'avant une page suivie dans une autre langue (plus haut), ou « direct ». Lu, puis retiré de l'adresse : copiée, elle
  // attribuerait les visites suivantes à ce site.
  var DEPUIS = new URLSearchParams(location.search).get('depuis');
  if (DEPUIS) try {
    var propre = new URL(location.href);
    propre.searchParams.delete('depuis');
    history.replaceState(history.state, '', propre.pathname + propre.search + propre.hash);
  } catch (e) {}
  // Les identifiants, publics par nature (la vitrine n'a aucune variable).
  var PIXEL = '430064039366684', GA = 'G-F4KVJ1Z8MR';
  var pied = document.querySelector('[data-cookies]');
  var CLE = 'mm-consentement', DUREE = 183 * 864e5, CONSOLE = 'console.messagingme.app';
  // La 404 traduite dans une langue sans textes ici (elle ne charge que ce fichier) parle anglais.
  var francais = document.querySelector('[data-langue="fr"]');
  var EN = document.documentElement.lang === 'en' || location.pathname.indexOf('/en/') === 0 || !!(francais && francais.hidden);
  // Le pilote portugais du Brésil (2026-12-16) : ses pages sous /pt/, en `lang="pt-BR"`, et la politique en anglais.
  var PT = document.documentElement.lang === 'pt-BR' || location.pathname.indexOf('/pt/') === 0;
  var T = window.MM_TEXTES ? window.MM_TEXTES.cookies : PT ? {
    texte: 'Cookies do Google e da Meta: audiência, cadastro e anúncios direcionados.',
    avis: 'Você pode mudar de ideia a qualquer momento em “Gerenciar cookies”, no rodapé.',
    politique: 'Política de cookies (em inglês)', lien: 'https://www.messagingme.fr/en/politique-de-cookies-ue-messaging-me/',
    refuser: 'Recusar tudo', accepter: 'Aceitar tudo', personnaliser: 'Personalizar', enregistrer: 'Salvar minhas escolhas',
    usages: [
      ['mesure', 'Medição de audiência:', 'o Google Analytics conta as visitas, as páginas vistas e as etapas do cadastro.'],
      ['pub', 'Publicidade:', 'o pixel da Meta informa à Meta as páginas que você visita. Com uma conta, ela também recebe o seu cadastro, a conexão do seu primeiro número de WhatsApp e o seu primeiro pagamento, com o seu e-mail em formato ilegível. Isso serve para medir nossos anúncios, mostrá-los a você e a pessoas com perfil parecido.']
    ]
  } : EN ? {
    texte: 'Google and Meta cookies: audience, sign-up and targeted ads.',
    avis: 'You can change your mind at any time with “Manage cookies”, at the bottom of the page.',
    politique: 'Cookie policy', lien: 'https://www.messagingme.fr/en/politique-de-cookies-ue-messaging-me/',
    refuser: 'Decline all', accepter: 'Accept all', personnaliser: 'Customize', enregistrer: 'Save my choices',
    usages: [
      ['mesure', 'Audience measurement:', 'Google Analytics counts the visits, the pages viewed and the sign-up steps.'],
      ['pub', 'Advertising:', 'the Meta pixel tells Meta which pages you visit. With an account, Meta also receives your sign-up, the connection of your first WhatsApp number and your first payment, with your e-mail address in an unreadable form. This serves to measure our ads, show them to you and to people with a similar profile.']
    ]
  } : {
    texte: 'Cookies de Google et Meta : audience, inscription et publicités ciblées.',
    avis: 'Vous pouvez changer d’avis à tout moment par « Gérer les cookies », en bas de page.',
    politique: 'Politique de cookies', lien: 'https://www.messagingme.fr/politique-de-cookies-ue-messaging-me/',
    refuser: 'Tout refuser', accepter: 'Tout accepter', personnaliser: 'Personnaliser', enregistrer: 'Enregistrer mes choix',
    usages: [
      ['mesure', 'Mesure d’audience :', 'Google Analytics compte les visites, les pages vues et les étapes de l’inscription.'],
      ['pub', 'Publicité :', 'le pixel de Meta lui transmet les pages que vous visitez. Avec un compte, Meta reçoit aussi votre inscription, la connexion de votre premier numéro WhatsApp et votre premier paiement, avec votre adresse e-mail sous une forme non lisible. Cela sert à mesurer nos publicités, à vous les montrer et à les montrer à des personnes au profil proche.']
    ]
  };
  // Le choix gardé : `{ mesure, pub, complet, v }`, ou null s'il n'y en a pas, s'il a plus de six mois ou s'il est illisible.
  // `complet` faux : un choix d'avant la mesure, qui ne disait rien d'elle.
  var lire = function () {
    try {
      var c = JSON.parse(localStorage.getItem(CLE) || 'null');
      if (!c || !(Date.now() - Date.parse(c.le) < DUREE)) return null;
      if (typeof c.mesure === 'boolean' && typeof c.pub === 'boolean') return { mesure: c.mesure, pub: c.pub, complet: true, v: c.v };
      if (c.choix === 'accepte' || c.choix === 'refuse') return { mesure: false, pub: c.choix === 'accepte', complet: false };
    } catch (e) {}
    return null;
  };
  // Le choix fait sur cette page : le stockage peut être refusé.
  var fait = null;
  var ecrire = function (choix) {
    fait = { mesure: choix.mesure, pub: choix.pub, v: 2 };
    try { localStorage.setItem(CLE, JSON.stringify({ mesure: choix.mesure, pub: choix.pub, le: new Date().toISOString(), v: 2 })); } catch (e) {}
  };
  var cookie = function (nom) {
    var m = document.cookie.match(new RegExp('(?:^|; )' + nom + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : '';
  };
  var effacer = function (garder) {
    var domaine = location.hostname.split('.').slice(-2).join('.');
    document.cookie.split(';').forEach(function (c) {
      var n = c.split('=')[0].trim();
      if (!garder(n)) return;
      document.cookie = n + '=; Max-Age=0; path=/';
      document.cookie = n + '=; Max-Age=0; path=/; domain=.' + domaine;
    });
  };
  // Ce qui tourne sur cette page.
  var actif = { mesure: false, pub: false };

  // D'où vient la visite : « source | page d'entrée » (une campagne `utm`, sinon le site d'avant). Gardé pour l'onglet
  // seulement si la mesure est acceptée ; sinon, ce que cette page en sait. Passé à la console, qui le garde avec l'espace.
  var PROVENANCE = 'mm-provenance';
  var provenance = function () {
    try { var g = sessionStorage.getItem(PROVENANCE); if (g) return g; } catch (e) {}
    var q = new URLSearchParams(location.search), avant = '';
    try { avant = DEPUIS || (document.referrer ? new URL(document.referrer).hostname : ''); } catch (e) {}
    var utm = ['utm_source', 'utm_medium', 'utm_campaign'].map(function (n) { return q.get(n); }).filter(Boolean).join('/');
    var v = ((utm || (q.get('fbclid') ? 'facebook' : '') || (avant === location.hostname ? 'site' : avant) || 'direct') + ' | ' + location.pathname).slice(0, 200);
    if (actif.mesure) try { sessionStorage.setItem(PROVENANCE, v); } catch (e) {}
    return v;
  };

  // La mesure. La file de gtag reçoit `arguments` tel quel, la forme que gtag.js lit en arrivant.
  var gtag = function () { (window.dataLayer = window.dataLayer || []).push(arguments); };
  var gaCharge = false;
  var evenement = function (nom, details) { if (actif.mesure) gtag('event', nom, details || {}); };
  var chargerMesure = function () {
    actif.mesure = true;
    provenance();
    window['ga-disable-' + GA] = false;
    if (gaCharge) { gtag('consent', 'update', { analytics_storage: 'granted' }); return; }
    gaCharge = true;
    // Aucune fonction publicitaire de Google (pas de Google Ads, décision du 2026-11-06) : le jour où il y en a une, la
    // bannière demande d'abord cet accord-là.
    gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
    // La même visite de la vitrine à la console : gtag ajoute `_gl` au lien, que le cadre de la console relit.
    gtag('set', 'linker', { domains: [CONSOLE] });
    gtag('js', new Date());
    var reglages = { allow_google_signals: false, allow_ad_personalization_signals: false };
    // Arrivé par le changement de langue : sans ceci, Google ne verrait que notre site avant celui-ci.
    if (DEPUIS) reglages.page_referrer = DEPUIS === 'direct' ? '' : 'https://' + DEPUIS + '/';
    gtag('config', GA, reglages);
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA;
    document.head.appendChild(s);
    if (document.querySelector('.c-merci')) evenement('contact_envoye');
  };
  // Le retrait d'un accord DONNÉ ICI : le script chargé se tait, ses cookies s'effacent. Un refus sans accord préalable ne
  // touche pas aux `_ga` : posés sur messagingme.fr, ils peuvent venir de l'accord donné sur www.
  var couperMesure = function () {
    actif.mesure = false;
    window['ga-disable-' + GA] = true;
    if (gaCharge) gtag('consent', 'update', { analytics_storage: 'denied' });
    try { sessionStorage.removeItem(PROVENANCE); } catch (e) {}
    effacer(function (n) { return n === '_ga' || n.indexOf('_ga_') === 0; });
  };

  // Le pixel : le code de base de Meta, réécrit lisiblement. `fbq` met les appels en file, que le script vide en arrivant.
  var pixelCharge = false;
  var chargerPixel = function () {
    actif.pub = true;
    if (pixelCharge) { window.fbq('consent', 'grant'); return; }
    pixelCharge = true;
    var f = window.fbq = function () { if (f.callMethod) f.callMethod.apply(f, arguments); else f.queue.push(arguments); };
    if (!window._fbq) window._fbq = f;
    f.push = f; f.loaded = true; f.version = '2.0'; f.queue = [];
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://connect.facebook.net/en_US/fbevents.js';
    document.head.appendChild(s);
    f('init', PIXEL);
    f('track', 'PageView');
  };
  // Le retrait d'un accord DONNÉ ICI : plus rien ne part de cette page (le script chargé ne se décharge pas), les cookies
  // de Meta s'effacent, et les liens déjà décorés redeviennent nus. Les pages suivantes ne chargent plus rien. Comme pour
  // la mesure, un refus sans accord préalable n'y touche pas : `_fbp` et `_fbc` vivent sur messagingme.fr, ils peuvent
  // venir de l'accord donné sur www.
  var retirerPixel = function () {
    actif.pub = false;
    if (pixelCharge) window.fbq('consent', 'revoke');
    effacer(function (n) { return n === '_fbp' || n === '_fbc'; });
    [].slice.call(document.querySelectorAll('a[href^="https://' + CONSOLE + '/"]')).forEach(function (a) {
      var u = new URL(a.href);
      if (!u.searchParams.has('fbc') && !u.searchParams.has('fbp')) return;
      u.searchParams.delete('fbc'); u.searchParams.delete('fbp');
      a.href = u.toString();
    });
  };
  // Au moment du clic, pas au chargement : les cookies de Meta n'existent qu'une fois son script arrivé.
  var decorer = function (e) {
    var a = e.target.closest && e.target.closest('a[href]');
    if (!a || a.hostname !== CONSOLE) return;
    var u = new URL(a.href), choix = fait || lire();
    // La documentation est publique et se partage : son adresse reste nue.
    if (u.pathname.indexOf('/developers') === 0) return;
    u.searchParams.set('src', provenance());
    if (choix && choix.v === 2) u.searchParams.set('accord', (choix.mesure ? 'm' : '') + (choix.pub ? 'p' : '') || '0');
    var fbc = actif.pub ? cookie('_fbc') : '', fbp = actif.pub ? cookie('_fbp') : '';
    if (fbc) u.searchParams.set('fbc', fbc);
    if (fbp) u.searchParams.set('fbp', fbp);
    a.href = u.toString();
  };
  ['mousedown', 'keydown', 'touchstart', 'click'].forEach(function (t) { document.addEventListener(t, decorer, true); });

  // Les événements de la mesure. Un lien vers la console ou GitHub quitte la page : gtag envoie en `fetch` keepalive, qui
  // survit à la navigation (mesuré le 2026-11-06 sur « Créer mon espace »).
  document.addEventListener('click', function (e) {
    if (!e.target.closest) return;
    if (e.target.closest('.dev-copier')) { evenement('interet_developpeur', { geste: 'copie_commande' }); return; }
    var a = e.target.closest('a[href]');
    if (!a) return;
    if (a.hostname === CONSOLE) evenement('clic_console', { destination: a.pathname });
    else if (a.hostname === 'github.com') evenement('interet_developpeur', { geste: 'github' });
  });

  var banniere = null, retour = null;
  var fermer = function () {
    if (banniere) { banniere.remove(); banniere = null; }
    if (retour) { retour.focus(); retour = null; }
  };
  var decider = function (choix) {
    ecrire(choix);
    if (choix.mesure) chargerMesure(); else if (actif.mesure) couperMesure();
    if (choix.pub) chargerPixel(); else if (actif.pub) retirerPixel();
    fermer();
  };
  // `actuel` coche d'avance, dans « Personnaliser », ce qui est déjà accordé ; rien n'est coché sans accord.
  var ouvrir = function (actuel) {
    if (banniere) return;
    banniere = document.createElement('section');
    banniere.className = 'consentement';
    banniere.setAttribute('aria-label', 'Cookies');
    var p = document.createElement('p');
    p.textContent = T.texte + ' ';
    banniere.appendChild(p);

    var details = document.createElement('div');
    details.className = 'consentement-details';
    details.hidden = true;
    var cases = {};
    T.usages.forEach(function (u) {
      var label = document.createElement('label');
      var c = document.createElement('input');
      c.type = 'checkbox';
      c.checked = Boolean(actuel && actuel[u[0]]);
      cases[u[0]] = c;
      var texte = document.createElement('span');
      var titre = document.createElement('strong');
      titre.textContent = u[1];
      texte.appendChild(titre);
      texte.appendChild(document.createTextNode(' ' + u[2]));
      label.appendChild(c);
      label.appendChild(texte);
      details.appendChild(label);
    });
    var avis = document.createElement('p');
    avis.textContent = T.avis + ' ';
    var a = document.createElement('a');
    a.href = T.lien; a.textContent = T.politique;
    avis.appendChild(a);
    details.appendChild(avis);
    banniere.appendChild(details);

    var choix = document.createElement('div');
    choix.className = 'consentement-choix';
    var bouton = function (texte, classe, quand, ou) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = classe; b.textContent = texte;
      b.addEventListener('click', quand);
      (ou || choix).appendChild(b);
      return b;
    };
    var enregistrer;
    var perso = bouton(T.personnaliser, 'consentement-perso', function () {
      details.hidden = false; perso.hidden = true; enregistrer.hidden = false;
      cases.mesure.focus();
    }, p);
    // Refuser reste aussi facile qu'accepter : un clic, au premier niveau, côte à côte. L'accord est mis en avant.
    bouton(T.refuser, 'bouton bouton-trait', function () { decider({ mesure: false, pub: false }); });
    bouton(T.accepter, 'bouton bouton-plein', function () { decider({ mesure: true, pub: true }); });
    enregistrer = bouton(T.enregistrer, 'bouton bouton-trait', function () {
      decider({ mesure: cases.mesure.checked, pub: cases.pub.checked });
    });
    enregistrer.hidden = true;
    banniere.appendChild(choix);
    document.body.appendChild(banniere);
  };
  if (pied) {
    pied.hidden = false;
    var gerer = pied.querySelector('button');
    if (gerer) gerer.addEventListener('click', function () {
      if (banniere) return;
      retour = gerer;
      ouvrir(actif);
      banniere.querySelector('button').focus();
    });
  }
  var garde = lire();
  if (garde && garde.mesure) chargerMesure();
  if (garde && garde.pub) chargerPixel();
  if (!garde || !garde.complet) ouvrir(garde);
})();
