/**
 * LE PANNEAU DU CHAT, dans le navigateur d'un visiteur. Écrit tel quel dans la page (`src/chat-site/page.ts`), sans construction.
 *
 * 🔴 Rien de ce qui vient d'ailleurs (un message, un nom, une adresse) ne se pose autrement que par `textContent` et des propriétés,
 * et un lien n'est suivi qu'en `http` ou `https`. Tenu par `tests/chat-site-panneau.test.ts`, qui exécute ce fichier.
 *
 * Il ne décide de rien : il envoie ce que la personne écrit ou touche, il relit ce que le serveur lui montre. Un message garde le
 * numéro qu'il a reçu ici : renvoyé parce que sa réponse s'est perdue, il n'arrive qu'une fois.
 */
(function () {
  'use strict';
  const C = JSON.parse(document.getElementById('config').textContent);
  const TEXTES = {
    fr: {
      chat: 'Chat', accueil: 'Bonjour, comment pouvons-nous vous aider ?', fermer: 'Fermer le chat', menu: 'Plus d’options',
      nouvelle: 'Nouvelle conversation', message: 'Votre message', ecrire: 'Écrire un message', envoyer: 'Envoyer', envoi: 'Envoi en cours',
      envoye: 'Envoyé', panne: 'Message non envoyé.', reessayer: 'Réessayer', indisponible: 'Le chat est momentanément indisponible.',
      defi: 'La vérification anti-robot n’a pas abouti.', trop: 'Trop de messages pour l’instant : réessayez dans quelques minutes.',
      appui: 'Cette réponse n’est plus disponible : écrivez votre message.', conversation_effacee: 'Votre conversation précédente n’existe plus.',
      points: 'Une réponse arrive', choix: 'Réponses proposées', document: 'Ouvrir le document', whatsapp: 'Vous préférez WhatsApp ?',
      qr: 'QR code WhatsApp, à scanner avec votre téléphone', ordinateur: 'Ouvrir WhatsApp sur cet ordinateur',
      confidentialite: 'Confidentialité', badge: 'Propulsé par Messaging Me',
    },
    en: {
      chat: 'Chat', accueil: 'Hello, how can we help you?', fermer: 'Close the chat', menu: 'More options',
      nouvelle: 'New conversation', message: 'Your message', ecrire: 'Write a message', envoyer: 'Send', envoi: 'Sending',
      envoye: 'Sent', panne: 'Message not sent.', reessayer: 'Try again', indisponible: 'The chat is temporarily unavailable.',
      defi: 'The anti-robot check did not go through.', trop: 'Too many messages for now: try again in a few minutes.',
      appui: 'This answer is no longer available: write your message.', conversation_effacee: 'Your previous conversation no longer exists.',
      points: 'An answer is coming', choix: 'Suggested answers', document: 'Open the document', whatsapp: 'Prefer WhatsApp?',
      qr: 'WhatsApp QR code, to scan with your phone', ordinateur: 'Open WhatsApp on this computer',
      confidentialite: 'Privacy', badge: 'Powered by Messaging Me',
    },
  };
  const francais = /^fr([-_]|$)/i.test((navigator.languages && navigator.languages[0]) || navigator.language || 'fr');
  const T = francais ? TEXTES.fr : TEXTES.en;
  const CHEMIN = location.pathname.replace(/\/+$/, '');
  const DANS_UN_CADRE = window.parent !== window;
  const TACTILE = window.matchMedia('(pointer: coarse)').matches;
  const MINUTE = 60000;

  // ------------------------------------------------------------------------------------------------ poser du texte

  function el(tag, classe, texte) {
    const n = document.createElement(tag);
    if (classe) n.className = classe;
    if (texte !== undefined) n.textContent = texte;
    return n;
  }
  const estWeb = (adresse) => /^https?:\/\/[^/]/i.test(adresse);
  function lien(texte, adresse) {
    const a = el('a', '', texte);
    a.href = adresse;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    return a;
  }
  function ajouter(parent, texte) {
    if (texte) parent.appendChild(document.createTextNode(texte));
  }
  /** Les mises en forme de WhatsApp, que portent les messages écrits pour lui : `*gras*`, `_italique_`, `~barré~`. */
  function poserStyles(parent, texte) {
    let reste = texte;
    for (;;) {
      const m = /(^|[\s(])([*_~])(\S|\S[^\n]*?\S)\2(?=$|[\s).,;:!?])/.exec(reste);
      if (!m) break;
      ajouter(parent, reste.slice(0, m.index + m[1].length));
      const n = el({ '*': 'strong', _: 'em', '~': 's' }[m[2]]);
      poserStyles(n, m[3]);
      parent.appendChild(n);
      reste = reste.slice(m.index + m[0].length);
    }
    ajouter(parent, reste);
  }
  function poserTexte(parent, texte) {
    let fait = 0;
    for (const m of texte.matchAll(/https?:\/\/[^\s<>"]+/gi)) {
      const adresse = m[0].replace(/[.,;:!?)\]}*_~'’»]+$/, '');
      if (!estWeb(adresse)) continue;
      poserStyles(parent, texte.slice(fait, m.index));
      parent.appendChild(lien(adresse, adresse));
      fait = m.index + adresse.length;
    }
    poserStyles(parent, texte.slice(fait));
  }

  // ------------------------------------------------------------------------------------------------ la page

  const couleur = /^#[0-9a-f]{6}$/i.test(C.couleur) ? C.couleur : '#1f2937';
  const teinte = (i) => parseInt(couleur.slice(i, i + 2), 16);
  /** Un texte lisible sur la couleur du client, claire ou foncée. */
  const encre = teinte(1) * 0.299 + teinte(3) * 0.587 + teinte(5) * 0.114 > 140 ? '#111827' : '#ffffff';
  function peindre(n) {
    n.style.backgroundColor = couleur;
    n.style.color = encre;
    return n;
  }
  function bouton(texte, classe, faire) {
    const b = el('button', classe, texte);
    b.type = 'button';
    b.addEventListener('click', () => { if (!b.disabled) faire(b); });
    return b;
  }

  document.documentElement.lang = francais ? 'fr' : 'en';
  document.title = C.nom || T.chat;
  const tete = peindre(el('header', 'tete'));
  tete.appendChild(el('h1', '', C.nom || T.chat));
  const menu = el('details', 'menu');
  const ouvreMenu = el('summary', '', '⋯');
  ouvreMenu.setAttribute('aria-label', T.menu);
  menu.appendChild(ouvreMenu);
  menu.appendChild(bouton(T.nouvelle, '', () => { menu.open = false; recommencer(); }));
  tete.appendChild(menu);
  if (DANS_UN_CADRE) {
    const fermer = bouton('×', 'fermer', () => dire({ mm: 'fermer' }));
    fermer.setAttribute('aria-label', T.fermer);
    tete.appendChild(fermer);
  }

  const fil = el('div', 'fil');
  fil.setAttribute('role', 'log');
  fil.setAttribute('aria-label', C.nom || T.chat);
  fil.tabIndex = 0;
  const points = el('div', 'points');
  points.setAttribute('role', 'img');
  points.setAttribute('aria-label', T.points);
  for (let i = 0; i < 3; i += 1) points.appendChild(el('i'));
  points.hidden = true;
  fil.appendChild(points);

  const etat = el('p', 'etat');
  etat.setAttribute('role', 'status');
  etat.hidden = true;
  const zoneDuDefi = el('div', 'defi');

  const saisie = el('form', 'saisie');
  const champ = el('textarea');
  champ.rows = 1;
  champ.maxLength = 4096;
  champ.placeholder = T.ecrire;
  champ.enterKeyHint = 'send';
  champ.setAttribute('aria-label', T.message);
  const envoi = peindre(el('button', '', T.envoyer));
  envoi.type = 'submit';
  saisie.appendChild(champ);
  saisie.appendChild(envoi);

  const bas = el('div', 'bas');
  if (C.whatsapp && (TACTILE || !C.whatsapp.qr)) bas.appendChild(lien(T.whatsapp, C.whatsapp.lien));
  else if (C.whatsapp) {
    const d = el('details');
    const qr = el('img');
    qr.alt = T.qr;
    qr.src = `data:image/svg+xml,${encodeURIComponent(C.whatsapp.qr)}`;
    d.appendChild(el('summary', '', T.whatsapp));
    d.appendChild(qr);
    d.appendChild(lien(T.ordinateur, C.whatsapp.lien));
    bas.appendChild(d);
  }
  if (C.confidentialite && estWeb(C.confidentialite)) {
    ajouter(bas, ' ');
    bas.appendChild(lien(T.confidentialite, C.confidentialite));
  }
  if (C.badge) bas.appendChild(el('div', 'badge', T.badge));
  for (const n of [tete, fil, etat, zoneDuDefi, saisie, bas]) document.body.appendChild(n);

  // ------------------------------------------------------------------------------------------------ la conversation

  /** Ce que garde la bulle, sur le site : la preuve de qui est ce visiteur. `null` : il n'a encore rien dit. */
  let jeton = null;
  /** Ce dont naît le visiteur : la même tant qu'il n'est pas né, pour qu'un premier message renvoyé reste d'une seule personne. */
  let cle = alea();
  /** Change quand la conversation est oubliée : une réponse partie avant ne se pose pas dans la suivante. */
  let epoque = 0;
  let ouvert = false;
  let origine = '*';
  /** Les messages posés, par identifiant du serveur, et les siens par le numéro qu'ils ont reçu ici. */
  let poses = new Map();
  /** Le premier message du scénario, montré avant que le serveur ne l'ait écrit. */
  let ouverture = null;
  let phrases = null;
  /** Ses messages qui attendent de partir, dans l'ordre. */
  let attente = [];
  let enRoute = false;
  /** La date du dernier message relu, et quand tout le fil l'a été. */
  let vu = 0;
  let toutLu = 0;
  let enLecture = false;
  let minuterie = null;
  let dernierEnvoi = 0;
  let dernierEchange = 0;
  let sansReponse = false;
  let dernierEnvoye = null;

  function alea() {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), (o) => o.toString(16).padStart(2, '0')).join('');
  }
  /** À la bulle, sur la page qui nous héberge. */
  function dire(m) {
    if (DANS_UN_CADRE) window.parent.postMessage(m, origine);
  }
  function prevenir(texte) {
    etat.textContent = texte;
    etat.hidden = texte === '';
  }
  /** Il lit la fin du fil : ce qui arrive (un message, une image qui se charge) la garde sous ses yeux. */
  let enBas = true;
  fil.addEventListener('scroll', () => { enBas = fil.scrollHeight - fil.scrollTop - fil.clientHeight < 80; });
  function descendre() {
    enBas = true;
    fil.scrollTop = fil.scrollHeight;
  }
  function suivre() {
    if (enBas) descendre();
  }

  /** Un message. `m.id` se relit au moment d'un appui : l'ouverture n'en a un qu'une fois écrite par le serveur. */
  function poser(m) {
    m.boutons = [];
    m.fichiers = [];
    m.noeud = el('div', m.de === 'visiteur' ? 'moi' : 'lui');
    remplir(m.noeud, m.contenu, m);
    if (m.contenu.cartes) {
      const rangee = el('div', 'cartes');
      for (const c of m.contenu.cartes) {
        const carte = el('div', 'lui');
        remplir(carte, c, m);
        rangee.appendChild(carte);
      }
      m.noeud.appendChild(rangee);
    }
    fil.insertBefore(m.noeud, points);
    return m;
  }
  function remplir(n, c, m) {
    if (c.texte || c.titre || c.fichier || c.pied) {
      const bulle = el('div', 'bulle');
      if (m.de === 'visiteur') peindre(bulle);
      if (c.titre) bulle.appendChild(el('p', 'titre', c.titre));
      if (c.fichier) bulle.appendChild(fichier(c.fichier, m));
      poserTexte(bulle, c.texte || '');
      if (c.pied) bulle.appendChild(el('p', 'pied', c.pied));
      n.appendChild(bulle);
    }
    const lignes = c.liste ? c.liste.lignes.map((l) => ({ id: l.id, texte: l.titre, description: l.description })) : [];
    const choix = (c.boutons || []).concat(lignes).filter((b) => b.lien === undefined || estWeb(b.lien));
    if (choix.length > 0) n.appendChild(groupe(c.liste ? c.liste.bouton : T.choix, choix.map((b) => (b.lien === undefined ? reponse(b, m) : lien(b.texte, b.lien)))));
  }
  function groupe(nom, noeuds) {
    const zone = el('div', 'choix');
    zone.setAttribute('role', 'group');
    zone.setAttribute('aria-label', nom);
    for (const n of noeuds) zone.appendChild(n);
    return zone;
  }
  function reponse(b, m) {
    const n = bouton(b.texte, '', () => {
      for (const autre of m.boutons) autre.disabled = true; // tout de suite : un second appui n'envoie rien
      n.className = 'pris';
      envoyer(b.texte, { id: b.id, message: m.id });
    });
    if (b.description) n.appendChild(el('small', '', b.description));
    m.boutons.push(n);
    return n;
  }
  function fichier(f, m) {
    const n = f.type === 'document' ? lien(f.nom || T.document, '') : el(f.type === 'video' ? 'video' : 'img');
    if (f.type === 'document') n.className = 'document';
    else if (f.type === 'image') n.alt = f.nom || '';
    else {
      n.controls = true;
      n.preload = 'metadata';
      n.playsInline = true;
    }
    n.addEventListener('load', suivre);
    n.addEventListener('loadedmetadata', suivre);
    adresser(n, f);
    m.fichiers.push(n);
    return n;
  }
  function adresser(n, f) {
    n[f.type === 'document' ? 'href' : 'src'] = `${CHEMIN}/fichiers/${encodeURIComponent(f.adresse)}`;
  }
  /** L'adresse d'un fichier ne vaut qu'un quart d'heure : la suivante la remplace, sauf sur un média déjà affiché ou lancé. */
  function renouveler(m, contenu) {
    const fichiers = [contenu.fichier].concat((contenu.cartes || []).map((c) => c.fichier)).filter(Boolean);
    m.fichiers.forEach((n, i) => {
      const f = fichiers[i];
      const affiche = n.naturalWidth > 0 || (n.currentTime > 0 && !n.error);
      if (f && !affiche) adresser(n, f);
    });
  }

  /** Le panneau de qui n'a encore rien dit : le premier message du scénario, ou les phrases du client sous son accueil. */
  function commencer() {
    if (C.ouverture) ouverture = poser({ id: null, de: 'site', contenu: C.ouverture });
    else if (C.phrases.length > 0) {
      phrases = groupe(T.choix, C.phrases.map((p) => bouton(p, '', () => { if (phrases) envoyer(p, null); })));
      fil.insertBefore(phrases, points);
    }
  }
  function retirerLesPhrases() {
    if (phrases) phrases.remove();
    phrases = null;
  }
  function vider() {
    epoque += 1;
    clearTimeout(minuterie);
    poses = new Map();
    attente = [];
    ouverture = phrases = dernierEnvoye = null;
    vu = toutLu = dernierEnvoi = dernierEchange = 0;
    enRoute = enLecture = sansReponse = false;
    fil.textContent = '';
    points.hidden = true;
    fil.appendChild(points);
    // L'accueil n'est écrit nulle part ailleurs : il reste en tête du fil. L'ouverture, elle, est le premier message du scénario.
    if (!C.ouverture) poser({ id: null, de: 'site', contenu: { texte: C.accueil || T.accueil } });
  }
  /** Oublier la conversation sur ce navigateur, et repartir comme un visiteur neuf. */
  function recommencer(avis, texte) {
    vider();
    jeton = null;
    cle = alea();
    dire({ mm: 'oublier' });
    prevenir(avis || '');
    if (texte && !champ.value) champ.value = texte;
    commencer();
    preparerLeDefi();
  }
  function fermerLaPorte() {
    clearTimeout(minuterie);
    ouvert = false;
    points.hidden = true;
    saisie.hidden = true;
    menu.hidden = true;
    prevenir(T.indisponible);
  }

  // ------------------------------------------------------------------------------------------------ envoyer

  function envoyer(texte, appui) {
    prevenir('');
    retirerLesPhrases();
    const m = poser({ de: 'visiteur', contenu: { texte } });
    m.numero = alea();
    m.corps = { numero: m.numero, texte, appui, ouvertureVue: ouverture !== null };
    m.suite = el('p', 'suite');
    m.noeud.appendChild(m.suite);
    poses.set(m.numero, m);
    descendre();
    mettreEnAttente(m);
  }
  function mettreEnAttente(m) {
    m.essais = 0;
    m.suite.className = 'suite';
    m.suite.textContent = T.envoi;
    attente.push(m);
    void expedier();
  }
  /** Un seul envoi à la fois, dans l'ordre : le premier rend le jeton que porteront les suivants. */
  async function expedier() {
    if (enRoute) return;
    enRoute = true;
    const debut = epoque;
    while (attente.length > 0) {
      const m = attente[0];
      const issue = await poster(m.corps);
      if (debut !== epoque) return; // la conversation a été oubliée entre-temps
      if ((issue === 'panne' || issue === 'defi') && m.essais === 0) {
        m.essais = 1;
        await new Promise((suite) => { setTimeout(suite, 1500); });
        if (debut !== epoque) return;
        continue; // sous le même numéro : arrivé la première fois, il n'arrive pas deux fois
      }
      if (issue === 'conversation_effacee') {
        recommencer(T.conversation_effacee, m.corps.appui ? '' : m.corps.texte);
        return;
      }
      attente.shift();
      if (issue === 'ok') {
        if (dernierEnvoye) dernierEnvoye.remove();
        dernierEnvoye = m.suite;
        m.suite.textContent = T.envoye;
        dernierEnvoi = dernierEchange = Date.now();
        sansReponse = true;
        programmer(700);
      } else rater(m, issue);
      if (issue === 'indisponible') fermerLaPorte();
    }
    enRoute = false;
  }
  function rater(m, issue) {
    m.suite.className = 'suite echec';
    m.suite.textContent = `${T[issue] || T.panne} `;
    if (issue !== 'appui' && issue !== 'indisponible') {
      m.suite.appendChild(bouton(T.reessayer, '', (b) => { b.disabled = true; mettreEnAttente(m); }));
    }
  }
  /** `ok`, le code du refus, ou `panne` : le réseau, ou une réponse qui ne vient pas de nous. */
  async function poster(corps) {
    const preuve = jeton ? '' : await jetonDuDefi();
    if (preuve === null) return 'defi';
    const naissance = jeton ? null : { cle, defi: preuve };
    let r;
    let lu = null;
    try {
      r = await fetch(`${CHEMIN}/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-chat-jeton': jeton || '' },
        body: JSON.stringify({ ...corps, naissance }),
      });
      lu = await r.json();
    } catch (e) { /* une panne, dite plus bas */ }
    if (r && r.ok && lu) {
      if (lu.jeton) {
        jeton = lu.jeton;
        dire({ mm: 'jeton', jeton });
        retirerLeDefi();
      }
      return 'ok';
    }
    if (naissance) renouvelerLeDefi();
    return (lu && lu.code) || 'panne';
  }

  // ------------------------------------------------------------------------------------------------ le défi de Cloudflare

  /** La preuve de Cloudflare, qui ne sert qu'une fois ; `null` : pas encore, ou plus. */
  let defi = null;
  let cadreDuDefi;
  let scriptDuDefi = false;
  let quandLeDefi = [];
  function donnerLeDefi(preuve) {
    defi = preuve;
    for (const suite of quandLeDefi) suite(preuve);
    quandLeDefi = [];
  }
  /** Avant le premier message seulement : la vérification se fait pendant que la personne lit et écrit. */
  function preparerLeDefi() {
    if (!C.defi || cadreDuDefi !== undefined || scriptDuDefi) return;
    const rendre = () => {
      scriptDuDefi = false;
      cadreDuDefi = window.turnstile.render(zoneDuDefi, {
        sitekey: C.defi,
        appearance: 'interaction-only',
        callback: donnerLeDefi,
        'error-callback': () => donnerLeDefi(null),
        'expired-callback': () => { defi = null; },
      });
    };
    if (window.turnstile) {
      rendre();
      return;
    }
    scriptDuDefi = true;
    window.mmDefi = rendre;
    const s = el('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=mmDefi';
    s.async = true;
    s.addEventListener('error', () => { scriptDuDefi = false; s.remove(); donnerLeDefi(null); });
    document.head.appendChild(s);
  }
  /** Attendue vingt secondes au plus ; `null` : Cloudflare n'en a pas donné. */
  function jetonDuDefi() {
    if (!C.defi) return Promise.resolve('');
    preparerLeDefi();
    if (defi !== null) return Promise.resolve(defi);
    return new Promise((suite) => { quandLeDefi.push(suite); setTimeout(() => suite(null), 20000); });
  }
  function renouvelerLeDefi() {
    defi = null;
    if (cadreDuDefi !== undefined) window.turnstile.reset(cadreDuDefi);
  }
  function retirerLeDefi() {
    defi = null;
    if (cadreDuDefi !== undefined) window.turnstile.remove(cadreDuDefi);
    cadreDuDefi = undefined;
  }

  // ------------------------------------------------------------------------------------------------ relire

  /** 0,7 s quand une réponse est attendue, 2 s pendant l'échange, 10 s après cinq minutes de silence. */
  function rythme() {
    const silence = Date.now() - dernierEchange;
    if (sansReponse && silence < 8000) return 700;
    return silence < 5 * MINUTE ? 2000 : 10000;
  }
  function programmer(ms) {
    clearTimeout(minuterie);
    minuterie = setTimeout(relire, ms);
  }
  async function relire() {
    if (!jeton || !ouvert || document.hidden || enLecture) return;
    enLecture = true;
    const debut = epoque;
    // Tout le fil à l'ouverture, puis de loin en loin : les adresses de ses fichiers se renouvellent.
    const tout = Date.now() - toutLu > 10 * MINUTE;
    let r;
    let lu = null;
    try {
      r = await fetch(`${CHEMIN}/messages${tout ? '' : `?depuis=${vu}`}`, { headers: { 'x-chat-jeton': jeton } });
      lu = await r.json();
    } catch (e) { /* une panne, dite plus bas */ }
    if (debut !== epoque) return;
    enLecture = false;
    if (r && r.ok && lu) {
      recevoir(lu, tout);
      programmer(rythme());
    } else if (lu && lu.code === 'conversation_effacee') recommencer(T.conversation_effacee);
    else if (lu && lu.code === 'indisponible') fermerLaPorte();
    else programmer(lu && lu.code === 'trop' ? 30000 : 10000);
  }
  function recevoir(lu, tout) {
    const premiere = toutLu === 0;
    if (tout) toutLu = Date.now();
    for (const m of lu.messages) {
      vu = Math.max(vu, m.le);
      // Un des siens porte, à la fin de son identifiant, le numéro qu'il a reçu ici.
      const connu = poses.get(m.id) || poses.get(m.id.split(':')[2]);
      if (connu) {
        if (tout) renouveler(connu, m.contenu);
        continue;
      }
      if (ouverture && m.de === 'site' && m.contenu.texte === C.ouverture.texte) {
        ouverture.id = m.id; // déjà sous ses yeux
        poses.set(m.id, ouverture);
        ouverture = null;
        continue;
      }
      retirerLesPhrases();
      poses.set(m.id, poser(m));
      sansReponse = sansReponse && m.de === 'visiteur';
      if (!premiere) dernierEchange = Date.now();
    }
    // Rien ne reste de sa conversation : le panneau se présente comme à l'ouverture.
    if (poses.size === 0 && !ouverture && !phrases) commencer();
    points.hidden = !(lu.robot && sansReponse && Date.now() - dernierEnvoi < 45000);
    suivre();
  }

  // ------------------------------------------------------------------------------------------------ les gestes

  function envoyerLaSaisie() {
    const texte = champ.value.trim();
    if (!texte) return;
    champ.value = '';
    ajuster();
    envoyer(texte, null);
  }
  function ajuster() {
    champ.style.height = '';
    if (champ.value) champ.style.height = `${Math.min(champ.scrollHeight + 2, 120)}px`;
  }
  saisie.addEventListener('submit', (e) => { e.preventDefault(); envoyerLaSaisie(); });
  champ.addEventListener('input', ajuster);
  champ.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    envoyerLaSaisie();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') dire({ mm: 'fermer' }); });
  document.addEventListener('visibilitychange', () => { void relire(); });

  /** `j` : le jeton que la bulle garde. Un autre que le nôtre vient d'un onglet voisin : c'est la même personne, on le suit. */
  function ouvrir(j) {
    const premiereFois = epoque === 0;
    ouvert = true;
    if (j && j !== jeton) {
      const aEnvoyer = attente;
      vider();
      jeton = j;
      for (const m of aEnvoyer) envoyer(m.corps.texte, m.corps.appui && m.corps.appui.message ? m.corps.appui : null);
    } else if (premiereFois) {
      vider();
      commencer();
      preparerLeDefi();
    }
    dernierEchange = Date.now();
    void relire();
    if (!TACTILE) champ.focus();
  }

  window.addEventListener('message', (e) => {
    if (!DANS_UN_CADRE || !C.ouvert || e.source !== window.parent || !e.data) return;
    if (e.data.mm === 'ouvrir') {
      origine = e.origin === 'null' ? '*' : e.origin;
      ouvrir(typeof e.data.jeton === 'string' ? e.data.jeton : null);
    } else if (e.data.mm === 'fermer') {
      ouvert = false;
      clearTimeout(minuterie);
    }
  });
  if (!C.ouvert) fermerLaPorte();
  dire({ mm: 'pret' });
  if (!DANS_UN_CADRE && C.ouvert) ouvrir(null);
})();
