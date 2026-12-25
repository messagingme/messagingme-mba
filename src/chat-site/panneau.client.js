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
  const MO = C.fichiers ? C.fichiers.max / 1048576 : 0;
  const TEXTES = {
    fr: {
      chat: 'Chat', accueil: 'Bonjour, comment pouvons-nous vous aider ?', fermer: 'Fermer le chat', menu: 'Plus d’options',
      nouvelle: 'Nouvelle conversation', message: 'Votre message', ecrire: 'Écrire un message', envoyer: 'Envoyer', envoi: 'Envoi en cours',
      envoye: 'Envoyé', panne: 'Message non envoyé.', reessayer: 'Réessayer', indisponible: 'Le chat est momentanément indisponible.',
      defi: 'La vérification anti-robot n’a pas abouti.', trop: 'Trop de messages pour l’instant : réessayez dans quelques minutes.',
      appui: 'Cette réponse n’est plus disponible : écrivez votre message.', conversation_effacee: 'Votre conversation précédente n’existe plus.',
      points: 'Une réponse arrive', choix: 'Réponses proposées', document: 'Ouvrir le document', whatsapp: 'Vous préférez WhatsApp ?',
      qr: 'QR code WhatsApp, à scanner avec votre téléphone', ordinateur: 'Ouvrir WhatsApp sur cet ordinateur',
      confidentialite: 'Confidentialité', badge: 'Propulsé par ',
      rempli: 'Formulaire envoyé', retour: 'Écran précédent', fermer_formulaire: 'Fermer le formulaire', facultatif: 'facultatif', choisir: 'Choisir',
      une_case: 'Cochez au moins une case.', chiffres: 'Des chiffres', au_telephone: 'Un numéro de téléphone', une_adresse: 'nom@exemple.fr',
      formulaire: 'Une réponse ne suit pas le formulaire.', corriger: 'Corriger', pas_ouvert: 'Le formulaire ne s’est pas ouvert : réessayez.',
      plus_propose: 'Ce formulaire n’est plus disponible : écrivez votre message.',
      joindre: 'Joindre un fichier', image: 'Photo', video: 'Vidéo', audio: 'Audio',
      fichier_lourd: `Ce fichier est trop lourd : ${MO} Mo au plus.`, fichier_refuse: 'Ce type de fichier n’est pas accepté.',
      fichier_lent: 'L’envoi de ce fichier a pris trop de temps.',
      trop_de_fichiers: 'Vous avez envoyé beaucoup de fichiers aujourd’hui : réessayez demain.',
      fichiers_fermes: 'L’envoi de fichiers est momentanément indisponible.',
      reprend: 'Notre équipe reprend', demain: 'demain', nouveau: 'Nouveau message', dit: ' : ',
    },
    en: {
      chat: 'Chat', accueil: 'Hello, how can we help you?', fermer: 'Close the chat', menu: 'More options',
      nouvelle: 'New conversation', message: 'Your message', ecrire: 'Write a message', envoyer: 'Send', envoi: 'Sending',
      envoye: 'Sent', panne: 'Message not sent.', reessayer: 'Try again', indisponible: 'The chat is temporarily unavailable.',
      defi: 'The anti-robot check did not go through.', trop: 'Too many messages for now: try again in a few minutes.',
      appui: 'This answer is no longer available: write your message.', conversation_effacee: 'Your previous conversation no longer exists.',
      points: 'An answer is coming', choix: 'Suggested answers', document: 'Open the document', whatsapp: 'Prefer WhatsApp?',
      qr: 'WhatsApp QR code, to scan with your phone', ordinateur: 'Open WhatsApp on this computer',
      confidentialite: 'Privacy', badge: 'Powered by ',
      rempli: 'Form sent', retour: 'Previous screen', fermer_formulaire: 'Close the form', facultatif: 'optional', choisir: 'Choose',
      une_case: 'Tick at least one box.', chiffres: 'Digits', au_telephone: 'A phone number', une_adresse: 'name@example.com',
      formulaire: 'An answer does not follow the form.', corriger: 'Correct', pas_ouvert: 'The form did not open: try again.',
      plus_propose: 'This form is no longer available: write your message.',
      joindre: 'Attach a file', image: 'Photo', video: 'Video', audio: 'Audio',
      fichier_lourd: `This file is too large: ${MO} MB at most.`, fichier_refuse: 'This type of file is not accepted.',
      fichier_lent: 'Sending this file took too long.',
      trop_de_fichiers: 'You have sent many files today: try again tomorrow.',
      fichiers_fermes: 'File sending is temporarily unavailable.',
      reprend: 'Our team is back', demain: 'tomorrow', nouveau: 'New message', dit: ': ',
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

  /** Le trombone de la console (Phosphor), dessiné : un caractère changerait d'aspect d'un téléphone à l'autre. */
  function trombone() {
    const [dessin, trait] = ['svg', 'path'].map((tag) => document.createElementNS('http://www.w3.org/2000/svg', tag));
    dessin.setAttribute('viewBox', '0 0 256 256');
    dessin.setAttribute('aria-hidden', 'true');
    trait.setAttribute('d', 'M209.66,122.34a8,8,0,0,1,0,11.32l-82.05,82a56,56,0,0,1-79.2-79.21L147.67,35.73a40,40,0,1,1,56.61,56.55L105,193A24,24,0,1,1,71,159L154.3,74.38A8,8,0,1,1,165.7,85.6L82.39,170.31a8,8,0,1,0,11.27,11.36L192.93,81A24,24,0,1,0,159,47L59.76,147.68a40,40,0,1,0,56.53,56.62l82.06-82A8,8,0,0,1,209.66,122.34Z');
    dessin.appendChild(trait);
    return dessin;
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
  /** Sous ce qui s'est dit, quand il attend une équipe fermée. */
  const absence = el('p', 'absence');
  absence.hidden = true;
  fil.appendChild(absence);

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
  if (C.fichiers) {
    const choix = Object.assign(el('input'), { type: 'file', accept: C.fichiers.accepte, hidden: true });
    choix.addEventListener('change', () => {
      const f = choix.files[0];
      choix.value = ''; // sinon, le même fichier choisi deux fois ne dirait rien la seconde
      if (f && f.size > C.fichiers.max) prevenir(T.fichier_lourd);
      else if (f) envoyer('', { fichier: f });
    });
    const joindre = bouton('', 'joindre', () => choix.click());
    joindre.setAttribute('aria-label', T.joindre);
    joindre.appendChild(trombone());
    saisie.appendChild(joindre);
    saisie.appendChild(choix);
  }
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
  if (C.badge) bas.appendChild(el('div', 'badge', T.badge + C.badge));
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
  /** La page du site où il est, que dit la bulle ; vide : elle ne l'a pas dite, ou un en-tête ne sait pas la porter. */
  let page = '';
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
    if (c.texte || c.titre || c.fichier || c.pied || c.joint) {
      const bulle = el('div', 'bulle');
      if (m.de === 'visiteur') peindre(bulle);
      if (c.titre) bulle.appendChild(el('p', 'titre', c.titre));
      if (c.fichier) bulle.appendChild(fichier(c.fichier, m));
      if (c.joint) joindreA(bulle, c.joint);
      poserTexte(bulle, c.texte || '');
      if (c.pied) bulle.appendChild(el('p', 'pied', c.pied));
      n.appendChild(bulle);
    }
    const lignes = c.liste ? c.liste.lignes.map((l) => ({ id: l.id, texte: l.titre, description: l.description })) : [];
    const choix = (c.boutons || []).concat(lignes).filter((b) => b.lien === undefined || estWeb(b.lien));
    const poserChoix = (b) => (b.lien !== undefined ? lien(b.texte, b.lien) : b.formulaire !== undefined ? versLeFormulaire(b, m) : reponse(b, m));
    if (choix.length > 0) n.appendChild(groupe(c.liste ? c.liste.bouton : T.choix, choix.map(poserChoix)));
  }
  function groupe(nom, noeuds) {
    const zone = el('div', 'choix');
    zone.setAttribute('role', 'group');
    zone.setAttribute('aria-label', nom);
    for (const n of noeuds) zone.appendChild(n);
    return zone;
  }
  /** Tout de suite : un second appui, sur ce bouton ou sur son voisin, ne fait rien. */
  function bloquer(m, oui) {
    for (const n of m.boutons) n.disabled = oui;
  }
  function reponse(b, m) {
    const n = bouton(b.texte, '', () => {
      bloquer(m, true);
      n.className = 'pris';
      envoyer(b.texte, { appui: { id: b.id, message: m.id } });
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
  /** Ce que LUI a joint : sa photo tant que la page la tient (`apercu`), sinon ce que c'est, ou le nom d'un document. */
  function joindreA(bulle, { type, nom, apercu }) {
    const dit = el('p', 'joint', nom || T[type]);
    if (!apercu) {
      bulle.appendChild(dit);
      return;
    }
    const n = Object.assign(el('img', 'joint'), { alt: dit.textContent, src: URL.createObjectURL(apercu) });
    const rendre = () => URL.revokeObjectURL(n.src);
    n.addEventListener('load', () => { rendre(); suivre(); });
    n.addEventListener('error', () => { rendre(); n.remove(); bulle.appendChild(dit); });
    bulle.appendChild(n);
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
      phrases = groupe(T.choix, C.phrases.map((p) => bouton(p, '', () => { if (phrases) envoyer(p); })));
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
    for (const b of boites) b.remove();
    boites = [];
    fil.textContent = '';
    points.hidden = true;
    fil.appendChild(points);
    absenter('');
    fil.appendChild(absence);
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
    absenter('');
    saisie.hidden = true;
    menu.hidden = true;
    prevenir(T.indisponible);
  }

  // ------------------------------------------------------------------------------------------------ envoyer

  /** `geste` : ce qu'il a touché (`appui`), rempli (`formulaire`) ou joint (`fichier`), s'il n'a pas écrit. `corriger` : rouvrir ce qu'il a rempli. */
  function envoyer(texte, geste, corriger) {
    prevenir('');
    retirerLesPhrases();
    const m = poser({ de: 'visiteur', contenu: { texte, joint: geste && geste.fichier && jointDe(geste.fichier) } });
    m.numero = alea();
    m.corps = { numero: m.numero, texte, appui: null, ...geste, ouvertureVue: ouverture !== null };
    m.corriger = corriger;
    m.suite = el('p', 'suite');
    m.noeud.appendChild(m.suite);
    poses.set(m.numero, m);
    descendre();
    mettreEnAttente(m);
  }
  function jointDe(f) {
    const type = (/^(image|video|audio)\//.exec(f.type) || [])[1];
    return type ? { type, apercu: type === 'image' && f } : { type: 'document', nom: f.name };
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
        // Un appui ou un formulaire n'est pas un texte à lui rendre ; un fichier n'en a pas.
        recommencer(T.conversation_effacee, m.corps.appui || m.corps.formulaire ? '' : m.corps.texte);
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
  /** Renvoyé tel quel, il serait refusé de même. */
  const SANS_REPRISE = ['appui', 'indisponible', 'fichier_lourd', 'fichier_refuse', 'trop_de_fichiers', 'fichiers_fermes'];
  function rater(m, issue) {
    m.suite.className = 'suite echec';
    m.suite.textContent = `${T[issue] || T.panne} `;
    if (issue === 'formulaire') {
      if (m.corriger) m.suite.appendChild(bouton(T.corriger, '', () => { m.noeud.remove(); poses.delete(m.numero); m.corriger(); }));
    } else if (!SANS_REPRISE.includes(issue)) {
      m.suite.appendChild(bouton(T.reessayer, '', (b) => { b.disabled = true; mettreEnAttente(m); }));
    }
  }
  /** `ok`, le code du refus, ou `panne` : le réseau, ou une réponse qui ne vient pas de nous. */
  async function poster({ fichier: octets, ...corps }) {
    const preuve = jeton ? '' : await jetonDuDefi();
    if (preuve === null) return 'defi';
    const naissance = jeton ? null : { cle, defi: preuve };
    // Un fichier est le corps de sa requête ; ce qui l'accompagne passe dans un en-tête, encodé parce qu'un nom a des accents.
    const type = octets ? 'application/octet-stream' : 'application/json';
    const entetes = octets ? { 'x-chat-envoi': encodeURIComponent(JSON.stringify({ ...corps, nom: octets.name, naissance })) } : {};
    let r;
    let lu = null;
    try {
      r = await fetch(`${CHEMIN}/${octets ? 'fichiers' : 'messages'}`, {
        method: 'POST',
        headers: { 'content-type': type, 'x-chat-jeton': jeton || '', ...entetes },
        body: octets || JSON.stringify({ ...corps, naissance }),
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

  // ------------------------------------------------------------------------------------------------ remplir un formulaire

  /** Les formulaires déjà ouverts : refermés, ils gardent leur saisie tant que la page est là. */
  let boites = [];
  /** Ce qu'une saisie doit être. Le navigateur aide, avec les règles du serveur (`src/chat-site/formulaire.ts`) ; lui seul décide. */
  const SAISIES = {
    date: { type: 'date' },
    email: { type: 'email', autocomplete: 'email', pattern: '[^\\s@]+@[^\\s@]+\\.[^\\s@]+', title: T.une_adresse },
    phone: { type: 'tel', autocomplete: 'tel', pattern: '(?=(?:\\D*\\d){6})[+\\d\\s\\(\\)\\.\\/\\-]+', title: T.au_telephone },
    number: { inputMode: 'decimal', pattern: '-?\\d+(?:[.,]\\d+)?', title: T.chiffres },
    passcode: { type: 'password', autocomplete: 'one-time-code', inputMode: 'numeric', pattern: '\\d+', title: T.chiffres },
  };

  /** Un élément : son nœud et, pour un champ, sa clé, ses contrôles et ce qu'ils valent. */
  function element(x) {
    if (x.kind === 'image') return { noeud: Object.assign(el('img'), { alt: '', src: `data:image/${x.src.startsWith('/9j/') ? 'jpeg' : 'png'};base64,${x.src}` }), controles: [] };
    if (x.kind !== 'field') return { noeud: el({ heading: 'h3', subheading: 'h4' }[x.kind] || 'p', x.kind, x.text), controles: [] };
    const libelle = x.required ? x.label : `${x.label} (${T.facultatif})`;
    const cocher = (type, texte) => {
      const n = el('label', 'case');
      const i = Object.assign(el('input'), { type, name: x.key, value: texte, required: x.required && type !== 'checkbox' });
      n.appendChild(i);
      n.appendChild(el('span', '', texte));
      return [n, i];
    };
    if (x.type === 'optin') {
      const [noeud, i] = cocher('checkbox', x.label);
      i.required = x.required;
      return { noeud, cle: x.key, controles: [i], lire: () => i.checked === true };
    }
    if (x.type === 'radio' || x.type === 'checkbox') {
      const noeud = el('fieldset');
      noeud.appendChild(el('legend', '', libelle));
      const controles = x.options.map((o) => {
        const [n, i] = cocher(x.type, o);
        noeud.appendChild(n);
        return i;
      });
      return { noeud, cle: x.key, controles, lire: () => {
        const pris = controles.filter((i) => i.checked).map((i) => i.value);
        if (x.type === 'radio') return pris[0];
        // Le navigateur sait exiger une case, pas « au moins une » d'un groupe.
        controles[0].setCustomValidity(x.required && pris.length === 0 ? T.une_case : '');
        return pris;
      } };
    }
    const noeud = el('label', 'champ', libelle);
    const i = Object.assign(el({ dropdown: 'select', textarea: 'textarea' }[x.type] || 'input'), SAISIES[x.type], { required: x.required });
    if (x.type === 'dropdown') for (const o of [''].concat(x.options)) i.appendChild(Object.assign(el('option', '', o || T.choisir), { value: o }));
    else if (x.type !== 'date') i.maxLength = x.type === 'textarea' ? 600 : 80;
    i.addEventListener('change', () => { i.value = i.value.trim(); }); // des espaces ne répondent à rien
    noeud.appendChild(i);
    return { noeud, cle: x.key, controles: [i], lire: () => i.value };
  }

  /** Un formulaire par-dessus le fil, un écran à la fois. Le navigateur retient ce qui manque ; `finir` reçoit les réponses. */
  function formulaire(ecrans, depuis, finir) {
    const boite = el('dialog');
    let ici = 0;
    const haut = peindre(el('header', 'tete'));
    const icone = (signe, nom, faire) => {
      const n = bouton(signe, 'fermer', faire);
      n.setAttribute('aria-label', nom);
      return n;
    };
    const retour = icone('‹', T.retour, () => aller(ici - 1));
    const titre = el('h2');
    titre.tabIndex = -1;
    for (const n of [retour, titre, icone('×', T.fermer_formulaire, () => boite.close())]) haut.appendChild(n);
    const f = el('form');
    const corps = el('div', 'ecrans');
    const champs = [];
    const pages = ecrans.map((e, page) => {
      const n = el('div');
      for (const x of e.elements) {
        champs.push({ ...element(x), si: x.visibleIf, page });
        n.appendChild(champs[champs.length - 1].noeud);
      }
      corps.appendChild(n);
      return n;
    });
    const suite = peindre(el('button', 'suivant'));
    suite.type = 'submit';
    f.appendChild(corps);
    f.appendChild(suite);
    boite.appendChild(haut);
    boite.appendChild(f);

    /** Dans l'ordre : un champ que sa condition masque ne montre rien à son tour, ne retient pas l'écran et ne part pas. */
    function reponses() {
      const valeurs = Object.create(null);
      for (const c of champs) {
        const lue = c.si && (valeurs[c.si.fieldKey] === undefined && typeof c.si.value === 'boolean' ? false : valeurs[c.si.fieldKey]);
        const montre = !c.si || (lue === c.si.value) === (c.si.op === 'eq');
        c.noeud.hidden = !montre;
        for (const n of c.controles) n.disabled = !montre || c.page !== ici;
        if (montre && c.cle) valeurs[c.cle] = c.lire();
      }
      return valeurs;
    }
    function aller(vers) {
      ici = vers;
      pages.forEach((n, page) => { n.hidden = page !== ici; });
      retour.hidden = ici === 0;
      titre.textContent = ecrans[ici].titre;
      boite.setAttribute('aria-label', ecrans[ici].titre);
      suite.textContent = ecrans[ici].bouton;
      reponses();
      corps.scrollTop = 0;
      titre.focus();
    }
    f.addEventListener('input', reponses);
    f.addEventListener('change', reponses);
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      if (ici < ecrans.length - 1) {
        aller(ici + 1);
        return;
      }
      const valeurs = reponses();
      boite.close();
      finir(valeurs);
    });
    document.body.appendChild(boite);
    boites.push(boite);
    return () => {
      depuis.focus(); // la boîte lui rendra le clavier en se fermant ; désactivé pendant la lecture, il l'avait perdu
      boite.showModal();
      aller(ici);
    };
  }

  /** Le bouton d'un message qui ouvre un formulaire. */
  function versLeFormulaire(b, m) {
    let ouvrirLe = null;
    const n = bouton(b.texte, '', async () => {
      prevenir('');
      if (!el('dialog').showModal) { // un Safari d'avant 2022
        prevenir(T.plus_propose);
        return;
      }
      if (ouvrirLe === null) {
        bloquer(m, true);
        const debut = epoque;
        const lu = await demander(`/formulaires/${encodeURIComponent(b.formulaire)}?message=${encodeURIComponent(m.id)}`);
        if (debut !== epoque) return;
        bloquer(m, false);
        if (toutArreter(lu.code)) return;
        if (lu.code) {
          prevenir({ appui: T.plus_propose, trop: T.trop }[lu.code] || T.pas_ouvert);
          return;
        }
        ouvrirLe = formulaire(lu.ecrans, n, (valeurs) => {
          bloquer(m, true);
          n.className = 'pris';
          envoyer(T.rempli, { formulaire: { id: b.formulaire, message: m.id, valeurs } }, () => {
            bloquer(m, false);
            n.className = '';
            ouvrirLe();
          });
        });
      }
      ouvrirLe();
    });
    m.boutons.push(n);
    return n;
  }

  // ------------------------------------------------------------------------------------------------ relire

  /** Ce que rend la porte ; ou `{ code }`, son refus, ou `panne` : le réseau, ou une réponse qui ne vient pas de nous. */
  async function demander(suite) {
    try {
      const r = await fetch(CHEMIN + suite, { headers: { 'x-chat-jeton': jeton || '', ...(page && { 'x-chat-page': page }) } });
      const lu = await r.json();
      if (r.ok && lu) return lu;
      return { code: (lu && lu.code) || 'panne' };
    } catch (e) {
      return { code: 'panne' };
    }
  }
  /** Deux refus valent pour tout le panneau, d'où qu'ils viennent. */
  function toutArreter(code) {
    if (code === 'conversation_effacee') recommencer(T.conversation_effacee);
    else if (code === 'indisponible') fermerLaPorte();
    else return false;
    return true;
  }

  /** 0,7 s quand une réponse est attendue, 2 s pendant l'échange, 10 s après cinq minutes de silence. */
  function rythme() {
    const silence = Date.now() - dernierEchange;
    if (sansReponse && silence < 8000) return 700;
    return silence < 5 * MINUTE ? 2000 : 10000;
  }
  function programmer(ms) {
    clearTimeout(minuterie);
    minuterie = setTimeout(regarder, ms);
  }
  /** Ce qui l'attend : tout le fil s'il le regarde, sinon ce que sa bulle peut en dire. Qui n'a rien dit ne demande rien. */
  function regarder() {
    if (!jeton || document.hidden) return;
    void (ouvert ? relire() : veiller());
  }
  /** Un site change de page sans se recharger : elle se redemande chaque fois, et la réponse vaut pour la relecture suivante. */
  function demanderLesMessages(suite) {
    dire({ mm: 'page' });
    return demander(`/messages${suite}`);
  }
  /** Fermé : rien du fil n'est lu, et rien n'y compte comme vu. */
  async function veiller() {
    const debut = epoque;
    const lu = await demanderLesMessages('?ferme=1');
    if (debut !== epoque || ouvert || toutArreter(lu.code)) return;
    if (lu.nonVus) annoncer(lu.nonVus);
    programmer(30000);
  }
  /** À la bulle : combien de nos messages il n'a pas vus, et le début du dernier. */
  function annoncer({ combien, texte }) {
    const n = el('p', '', C.nom ? C.nom + T.dit : '');
    poserStyles(n, texte || T.nouveau);
    dire({ mm: 'nonvus', combien, texte: n.textContent });
  }
  async function relire() {
    if (enLecture) return;
    enLecture = true;
    const debut = epoque;
    // Tout le fil à l'ouverture, puis de loin en loin : les adresses de ses fichiers se renouvellent.
    const tout = Date.now() - toutLu > 10 * MINUTE;
    const lu = await demanderLesMessages(tout ? '' : `?depuis=${vu}`);
    if (debut !== epoque) return;
    enLecture = false;
    if (toutArreter(lu.code)) return;
    if (!lu.code) recevoir(lu, tout);
    programmer(!lu.code ? rythme() : lu.code === 'trop' ? 30000 : 10000);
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
    absenter(lu.reprise ? `${T.reprend} ${quand(lu.reprise)}.` : '');
    suivre();
  }
  /** Reposé à l'identique, un lecteur d'écran le relirait toutes les deux secondes. */
  function absenter(texte) {
    if (absence.textContent !== texte) absence.textContent = texte;
    absence.hidden = texte === '';
  }
  /** Cet instant, à l'heure et dans la langue du visiteur : « à 14 h », « demain à 9 h », « lundi à 9 h », et au-delà la date. */
  function quand(instant) {
    const d = new Date(instant);
    const minuit = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate());
    const jours = Math.round((minuit(d) - minuit(new Date())) / (24 * 60 * MINUTE));
    const minutes = d.getMinutes() > 0;
    const heure = francais
      ? `à ${d.getHours()} h${minutes ? ` ${String(d.getMinutes()).padStart(2, '0')}` : ''}`
      : `at ${d.toLocaleTimeString('en', { hour: 'numeric', ...(minutes && { minute: '2-digit' }) })}`;
    if (jours < 1) return heure;
    if (jours === 1) return `${T.demain} ${heure}`;
    const jour = d.toLocaleDateString(francais ? 'fr' : 'en', { weekday: 'long', ...(jours > 6 && { day: 'numeric', month: 'long' }) });
    return `${jour.replace(' 1 ', ' 1er ')} ${heure}`;
  }

  // ------------------------------------------------------------------------------------------------ les gestes

  function envoyerLaSaisie() {
    const texte = champ.value.trim();
    if (!texte) return;
    champ.value = '';
    ajuster();
    envoyer(texte);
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
  // Un formulaire ouvert se ferme de lui-même : le chat, lui, reste.
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !boites.some((b) => b.open)) dire({ mm: 'fermer' }); });
  document.addEventListener('visibilitychange', regarder);

  /** Le jeton que la bulle garde, s'il n'est pas le nôtre : la page suivante du site, ou un onglet voisin. C'est la même personne, on le suit. */
  function rejoindre(j) {
    if (!j || j === jeton) return false;
    const aEnvoyer = attente;
    vider();
    jeton = j;
    for (const { corps: { texte, appui, formulaire, fichier } } of aEnvoyer) envoyer(texte, { appui: appui && appui.message ? appui : null, formulaire, fichier });
    return true;
  }
  /** `geste` : la personne vient de l'ouvrir. Rouvert de lui-même à la page suivante, il ne prend pas le clavier à la page du client. */
  function ouvrir(j, geste) {
    const premiereFois = epoque === 0;
    ouvert = true;
    if (!rejoindre(j) && premiereFois) {
      vider();
      commencer();
      preparerLeDefi();
    }
    dernierEchange = Date.now();
    regarder();
    if (geste && !TACTILE) champ.focus();
  }

  window.addEventListener('message', (e) => {
    if (!DANS_UN_CADRE || !C.ouvert || e.source !== window.parent || !e.data) return;
    origine = e.origin === 'null' ? '*' : e.origin;
    page = /^\/[!-~]{0,500}$/.test(e.data.page) ? e.data.page : '';
    const j = typeof e.data.jeton === 'string' ? e.data.jeton : null;
    if (e.data.mm === 'ouvrir') ouvrir(j, e.data.geste === true);
    else if (e.data.mm === 'veiller') {
      rejoindre(j);
      regarder();
    } else if (e.data.mm === 'fermer') {
      ouvert = false;
      programmer(5000);
    }
  });
  if (!C.ouvert) fermerLaPorte();
  dire({ mm: 'pret' });
  if (!DANS_UN_CADRE && C.ouvert) ouvrir(null, true);
})();
