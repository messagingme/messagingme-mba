// scripts/vitrine/devis-page.ts
// LA PAGE D'UNE PROPOSITION, côté navigateur du client (`app.messagingme.fr/devis/<nom>/`). `npm run vitrine:devis` en tire
// `site/devis/page.js` ; la coquille est `site/devis/index.html`. Elle ne sait rien avant le mot de passe : l'API lui rend
// alors les réglages de la page, et tout se calcule ici, par le calcul que le devis utilise aussi.
import {
  BORNES, FRAIS_DE_DEPLACEMENT, avecEntreprise, calculer, ecrireConditions, ecrireEuros, ecrireMois, ecrirePeriode, ecrirePrix, moisPlus,
  volumeAffiche, volumeParAn,
  type HypothesesCas, type HypothesesPage, type LigneProposition, type ReglagesPage, type ResultatPage,
} from '../../web/lib/partage/proposition';

const API = 'https://api.messagingme.app/propositions/';
const nom = location.pathname.split('/')[2] ?? '';
const CLE_JETON = `proposition:${nom}`;

/** Ce que l'API rend une fois la porte ouverte. */
interface Page { entreprise: string; version: number; reglages: ReglagesPage; hypotheses: Touche }

/**
 * 🔴 Ce que le client a TOUCHÉ, tel que tapé, et rien d'autre : c'est ce que `calculer` attend. Y ranger ce qu'un calcul a
 * rendu perdrait la mise en place dès qu'une durée de « 12 » mois passe par « 1 » en se tapant.
 */
type Touche = Partial<Omit<HypothesesPage, 'options' | 'cas'>> & {
  options?: Record<string, number>;
  cas?: Record<string, Partial<HypothesesCas>>;
};

/** Un navigateur qui bloque les cookies LÈVE à la moindre lecture : la page marche alors, sans se souvenir au rechargement. */
function lireSession(cle: string): string | null {
  try { return sessionStorage.getItem(cle); } catch { return null; }
}
function rangerSession(cle: string, valeur: string) {
  try { sessionStorage.setItem(cle, valeur); } catch { /* il redemandera, voilà tout */ }
}

let jeton = lireSession(CLE_JETON) || null;
let page: Page | null = null;
let touche: Touche = {};
let resultat: ResultatPage;

const $ = (id: string): HTMLElement => document.getElementById(id)!;

/**
 * 🔴 Tout ce qui s'affiche passe par `append` ou `replaceChildren`, donc comme du TEXTE : une entreprise peut s'appeler
 * « Dupont & Fils <Paris> ». Aucun HTML ne se fabrique ici (`tests/vitrine-devis.test.ts` le refuse).
 */
function el<K extends keyof HTMLElementTagNameMap>(balise: K, classe: string, ...dedans: Array<Node | string>): HTMLElementTagNameMap[K] {
  const e = document.createElement(balise);
  e.className = classe;
  e.append(...dedans);
  return e;
}
const mettre = (id: string, ...dedans: Array<Node | string>) => $(id).replaceChildren(...dedans);
const fort = (texte: string) => el('strong', '', texte);
const identifie = <E extends HTMLElement>(id: string, e: E): E => { e.id = id; return e; };

const nombre = (n: number, decimales = 0) => n.toLocaleString('fr-FR', { maximumFractionDigits: decimales });
const accorder = (n: number, mot: string) => `${nombre(n, 2)} ${mot}${n >= 2 ? 's' : ''}`;
const majuscule = (texte: string) => texte.charAt(0).toUpperCase() + texte.slice(1);
const liste = (morceaux: string[]) => morceaux.join(', ').replace(/, ([^,]*)$/, ' et $1');

/* ------------------------------------------------------------------ les réglages du client : [−] valeur unité [+] */

interface Compteur {
  libelle: string;
  unite: string;
  pas: number;
  decimales: number;
  /** Les deux bouts, sur les hypothèses du moment : la mise en place laisse toujours un mois d'exploitation. */
  min: (h: HypothesesPage) => number;
  max: (h: HypothesesPage) => number;
  lire: (h: HypothesesPage) => number;
  toucher: (valeur: number) => void;
  /** Une valeur qui se choisit aux boutons et ne se tape pas (le mois de démarrage). */
  ecrire?: (valeur: number) => string;
}
let compteurs: Array<{ montrer: () => void; borner: () => void; champ: HTMLElement }> = [];

/** « 30 000 », « 2,5 » ; et dans un champ sans décimales, « 30.000 » ne peut dire que trente mille. */
function lireSaisie(texte: string, decimales: number): number | null {
  let t = texte.replace(/\s/g, '');
  if (decimales === 0) t = t.replace(/[.,](?=\d{3}(\D|$))/g, '');
  const n = Number(t.replace(',', '.'));
  return t !== '' && Number.isFinite(n) ? n : null;
}

function poserCompteur(id: string, c: Compteur): HTMLElement {
  const champ = identifie(id, el(c.ecrire ? 'output' : 'input', ''));
  champ.setAttribute('aria-label', c.libelle);
  const bouton = (signe: string, geste: string, sens: 1 | -1) => {
    const b = el('button', '', signe);
    b.type = 'button';
    b.setAttribute('aria-label', `${geste} : ${c.libelle}`);
    b.onclick = () => {
      const h = resultat.hypotheses, voulu = Math.round((c.lire(h) + sens * c.pas) * 100) / 100;
      c.toucher(Math.max(c.min(h), Math.min(c.max(h), voulu)));
      recalculer();
      montrer();
    };
    return b;
  };
  const moins = bouton('−', 'Diminuer', -1), plus = bouton('+', 'Augmenter', 1);
  const montrer = () => {
    const v = c.lire(resultat.hypotheses);
    champ.value = c.ecrire ? c.ecrire(v) : nombre(v, c.decimales);
  };
  if (champ instanceof HTMLInputElement) {
    champ.inputMode = 'decimal';
    champ.autocomplete = 'off';
    champ.oninput = () => {
      const v = lireSaisie(champ.value, c.decimales);
      if (v !== null) { c.toucher(v); recalculer(); }
    };
    champ.onblur = montrer;
    champ.onkeydown = (e) => {
      if (e.key === 'Enter') champ.blur();
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      (e.key === 'ArrowUp' ? plus : moins).click();
    };
  }
  compteurs.push({
    champ,
    montrer,
    borner: () => {
      const h = resultat.hypotheses, v = c.lire(h);
      moins.disabled = v <= c.min(h);
      plus.disabled = v >= c.max(h);
    },
  });
  return el('div', 'compteur', moins, el('label', '', champ, ...(c.unite ? [el('span', 'unite', c.unite)] : [])), plus);
}

const fixe = (n: number) => () => n;
const bornes = ({ min, max }: { min: number; max: number }) => ({ min: fixe(min), max: fixe(max) });
/** Un mois se compte depuis janvier 2000, pour s'augmenter et se diminuer comme un nombre. */
const rang = (mois: string) => (Number(mois.slice(0, 4)) - 2000) * 12 + Number(mois.slice(5)) - 1;
const moisDuRang = (n: number) => moisPlus('2000-01', n);

const ligneReglage = (titre: string, sous: Node | string, ...suite: HTMLElement[]) =>
  el('div', 'ligne', el('div', 'lib', el('b', '', titre), el('span', '', sous)), ...suite);

/** Les réglages qui dépendent de la page : reposés à chaque version, sans rien perdre de ce qui se tape. */
function dessiner({ entreprise, reglages: r }: Page) {
  const actif = document.activeElement instanceof HTMLInputElement ? { id: document.activeElement.id, texte: document.activeElement.value } : null;
  compteurs = [];
  const { miseEnPlace: setup, licence: l } = r;
  document.title = `${entreprise} × Messaging Me · Proposition`;
  mettre('client', entreprise);

  const duree = { unite: 'mois', pas: 1, decimales: 0 };
  mettre('place-dureeTotale', poserCompteur('dureeTotale', {
    ...duree, libelle: 'Durée totale du projet', ...bornes(BORNES.dureeTotale),
    lire: (h) => h.dureeTotale, toucher: (v) => { touche.dureeTotale = v; },
  }));
  mettre('place-miseEnPlace', poserCompteur('miseEnPlace', {
    ...duree, libelle: 'Mise en place', min: fixe(0), max: (h) => h.dureeTotale - 1,
    lire: (h) => h.miseEnPlace, toucher: (v) => { touche.miseEnPlace = v; },
  }));
  mettre('place-exploitation', poserCompteur('exploitation', {
    ...duree, libelle: 'Exploitation', min: fixe(1), max: (h) => BORNES.dureeTotale.max - h.miseEnPlace,
    lire: (h) => h.dureeTotale - h.miseEnPlace,
    // Régler l'exploitation, c'est garder la mise en place affichée : sans elle, un mois ajouté partirait à la mise en place.
    toucher: (v) => {
      touche.miseEnPlace = resultat.hypotheses.miseEnPlace;
      touche.dureeTotale = touche.miseEnPlace + Math.max(1, v);
    },
  }));
  const ici = new Date();
  mettre('place-debut', poserCompteur('debut', {
    libelle: 'Démarrage', unite: '', pas: 1, decimales: 0,
    min: fixe((ici.getFullYear() - 2000) * 12 + ici.getMonth()), max: fixe(rang('2099-12')),
    lire: (h) => rang(h.debut), toucher: (v) => { touche.debut = moisDuRang(v); }, ecrire: (v) => ecrireMois(moisDuRang(v)),
  }));

  // La mise en place.
  mettre('cartes', ...setup.cartes.map((c) => el('div', '',
    el('b', '', avecEntreprise(c.titre, entreprise)),
    el('ul', '', ...c.points.map((p) => el('li', '', avecEntreprise(p, entreprise)))))));
  const jours = { unite: 'jour', pas: 0.25, decimales: 2, ...bornes(BORNES.joursParSemaine) };
  mettre('place-jours', poserCompteur('jours', {
    ...jours, libelle: 'Journées d’accompagnement par semaine',
    lire: (h) => h.joursAccompagnement, toucher: (v) => { touche.joursAccompagnement = v; },
  }));
  mettre('options', ...setup.options.map((o) => ligneReglage(avecEntreprise(o.nom, entreprise), 'En option, jours par semaine sur la mise en place',
    poserCompteur(`option-${o.id}`, {
      ...jours, libelle: avecEntreprise(o.nom, entreprise),
      lire: (h) => h.options[o.id] ?? 0, toucher: (v) => { touche.options = { ...touche.options, [o.id]: v }; },
    }))));
  mettre('formation', ...(setup.formation ? [ligneReglage('Formation des utilisateurs à la plateforme',
    `Sessions ${dureeSession(setup.formation.heuresParSession ?? 0)}, ${ecrirePrix(setup.formation.prixHeureMicroEur ?? 0)} l’heure`,
    poserCompteur('sessionsFormation', {
      libelle: 'Sessions de formation', unite: 'sessions', pas: 1, decimales: 0, ...bornes(BORNES.sessionsFormation),
      lire: (h) => h.sessionsFormation, toucher: (v) => { touche.sessionsFormation = v; },
    }))] : []));
  mettre('prix-journee', ecrirePrix(setup.prixJourneeMicroEur ?? 0), el('small', '', '/ jour'));

  // La licence.
  const utilisateursInclus = l.utilisateursInclus ?? 0, csmInclus = l.heuresCsmIncluses ?? 0, conversations = l.conversationsIncluses ?? 0;
  const inclus = [
    ...(utilisateursInclus ? [accorder(utilisateursInclus, 'utilisateur')] : []),
    ...(csmInclus ? [`${accorder(csmInclus, 'heure')} de CSM`] : []),
    ...(conversations ? [`jusqu’à ${nombre(conversations)} conversations initiées`] : []),
  ];
  mettre('licence-inclus', inclus.length > 0 ? `Par mois, avec ${liste(inclus)}` : 'Par mois');
  mettre('licence-prix', ecrirePrix(l.prixMensuelMicroEur ?? 0), el('small', '', '/ mois'));
  mettre('utilisateurs-sous', `${utilisateursInclus ? `${nombre(utilisateursInclus)} inclus, puis ` : ''}${ecrirePrix(l.prixUtilisateurMicroEur ?? 0)} par utilisateur et par mois`);
  mettre('place-utilisateurs', poserCompteur('utilisateurs', {
    libelle: 'Utilisateurs', unite: '', pas: 1, decimales: 0, min: fixe(utilisateursInclus), max: fixe(BORNES.utilisateurs.max),
    lire: (h) => h.utilisateurs, toucher: (v) => { touche.utilisateurs = v; },
  }));
  mettre('csm-sous', `${csmInclus ? `${nombre(csmInclus, 2)} ${csmInclus >= 2 ? 'incluses' : 'incluse'}, puis ` : ''}${ecrirePrix(l.prixHeureCsmMicroEur ?? 0)} l’heure par mois`);
  mettre('place-csm', poserCompteur('heuresCsm', {
    libelle: 'Heures de CSM par mois', unite: 'h / mois', pas: 1, decimales: 2, min: fixe(csmInclus), max: fixe(BORNES.heuresCsm.max),
    lire: (h) => h.heuresCsm, toucher: (v) => { touche.heuresCsm = v; },
  }));

  // Les messages.
  mettre('messages-sous', `${r.cas.length} cas d’usage, au tarif de Meta`);
  mettre('cas', ...r.cas.map((c, i) => dessinerCas(c, i, entreprise)));
  const centimes = (id: string, microEur: number | null) => mettre(id, nombre((microEur ?? 0) / 10_000, 4), el('small', '', 'cts'));
  centimes('prix-marketing', r.messages.prixMarketingMicroEur);
  centimes('prix-utility', r.messages.prixUtilityMicroEur);
  centimes('prix-service', r.messages.prixServiceMicroEur);
  mettre('service-sous', r.messages.gratuitsParMois ? `Au-delà des ${nombre(r.messages.gratuitsParMois)} gratuits du mois` : 'Quand le contact répond');

  recalculer();
  const champ = actif && document.getElementById(actif.id);
  if (champ instanceof HTMLInputElement && champ !== document.activeElement) { champ.value = actif!.texte; champ.focus(); }
}

const dureeSession = (heures: number) => (heures === 1 ? 'd’une heure'
  : `de ${nombre(Math.floor(heures))} h${heures % 1 ? ` ${String(Math.round((heures % 1) * 60)).padStart(2, '0')}` : ''}`);

function dessinerCas(c: ReglagesPage['cas'][number], i: number, entreprise: string): HTMLElement {
  const toucherCas = (cle: keyof HypothesesCas) => (v: number) => {
    touche.cas = { ...touche.cas, [c.id]: { ...touche.cas?.[c.id], [cle]: v } };
  };
  const qui = majuscule(avecEntreprise(c.destinataires, entreprise));
  const reglage = (cle: keyof HypothesesCas, libelle: string, sous: string, unite: string, pas: number, borne: { min: number; max: number; decimales: number }) =>
    ligneReglage(libelle, sous, poserCompteur(`cas-${c.id}-${cle}`, {
      libelle, unite, pas, decimales: borne.decimales, ...bornes(borne), lire: (h) => h.cas[c.id]![cle], toucher: toucherCas(cle),
    }));
  const depart = volumeAffiche(c.volumeAnnuel ?? 0, c.periode);
  const volume = `${qui} par ${c.periode === 'an' ? 'an' : 'mois'}`;
  return el('div', 'cas',
    el('span', 'etiquette', `Cas d’usage ${i + 1}`),
    el('h3', '', avecEntreprise(c.nom, entreprise)),
    ...(c.description ? [el('p', '', avecEntreprise(c.description, entreprise))] : []),
    ligneReglage(volume, c.categorie === 'marketing' ? 'Un message marketing chacun' : 'Un message utilitaire chacun', poserCompteur(`cas-${c.id}-volumeAnnuel`, {
      libelle: volume, unite: '', pas: depart >= 10_000 ? 1000 : depart >= 1000 ? 100 : 10, decimales: 0,
      min: fixe(0), max: fixe(volumeAffiche(BORNES.volumeAnnuel.max, c.periode)),
      lire: (h) => volumeAffiche(h.cas[c.id]!.volumeAnnuel, c.periode), toucher: (v) => toucherCas('volumeAnnuel')(volumeParAn(v, c.periode)),
    }), identifie(`cas-${c.id}-effet`, el('div', 'effet'))),
    reglage('delivrance', 'Taux de délivrance', 'Seuls les messages délivrés sont facturés', '%', 1, BORNES.taux),
    reglage('reponse', `${qui} qui répondent`, 'Part des messages délivrés', '%', 1, BORNES.taux),
    reglage('echanges', 'Messages échangés par conversation', 'Quand le contact répond (service)', 'msg', 0.5, BORNES.echanges),
    identifie(`cas-${c.id}-parcours`, el('ol', 'parcours')),
    identifie(`cas-${c.id}-total`, el('div', 'sous-total')));
}

/* ------------------------------------------------------------------ les montants, à chaque réglage */

function recalculer() {
  if (!page) return;
  const { reglages: r } = page, { licence: l } = r;
  const x = resultat = calculer(r, touche);
  const h = x.hypotheses, mois = x.moisExploitation;
  for (const c of compteurs) { c.borner(); if (c.champ !== document.activeElement) c.montrer(); }

  const ligne = (poste: LigneProposition['poste'], optionId?: string) => x.lignes.find((y) => y.poste === poste && y.optionId === optionId);
  const { miseEnPlace: totalSetup, licence: totalLicence, messages: totalMessages } = x.sousTotauxMicroEur;
  const moisDeSetup = `${h.miseEnPlace} mois`;
  dessinerFrise(h, mois);

  // La mise en place.
  const quandSetup = x.miseEnPlace ? ecrirePeriode(x.miseEnPlace) : '';
  mettre('setup-dates', x.miseEnPlace ? `${moisDeSetup}, ${quandSetup}` : 'Aucun mois de mise en place');
  mettre('setup-semaines', x.miseEnPlace ? `Sur les ${x.semaines} semaines de mise en place (${moisDeSetup})` : 'Aucun mois de mise en place');
  const detailJours = (quoi: string, parSemaine: number, y: LigneProposition | undefined) => (y ? [
    `${quoi} : ${accorder(parSemaine, 'jour')} par semaine × ${x.semaines} semaines = `, fort(accorder(y.quantite, 'jour')),
    ` × ${ecrirePrix(y.prixUnitaireMicroEur)} = `, fort(ecrireEuros(y.montantMicroEur)), el('br', ''),
  ] : []);
  const formation = ligne('formation');
  mettre('setup-detail', el('span', '',
    ...detailJours('Accompagnement', h.joursAccompagnement, ligne('accompagnement')),
    ...r.miseEnPlace.options.flatMap((o) => detailJours(avecEntreprise(o.nom, page!.entreprise), h.options[o.id] ?? 0, ligne('option', o.id))),
    ...(formation ? [`Formation : ${accorder(formation.quantite, 'heure')} × ${ecrirePrix(formation.prixUnitaireMicroEur)} = `,
      fort(ecrireEuros(formation.montantMicroEur)), el('br', '')] : []),
    'Mise en place : ', fort(ecrireEuros(totalSetup))));

  // La licence.
  const parMois = (y: LigneProposition | undefined) => ecrirePrix(y?.prixUnitaireMicroEur ?? 0);
  const { utilisateursEnPlus, heuresCsmEnPlus, tranches, conversationsParMois, mensuelMicroEur, jetonsParMoisMicroEur } = x.licence;
  const enOption = (quoi: string, y: LigneProposition | undefined) => (y ? [
    fort(quoi), ' au-delà de la licence de base : ', fort(`+${parMois(y)}`), ' par mois'] : ['Compris dans la licence de base']);
  mettre('utilisateurs-effet', el('span', '', ...enOption(accorder(utilisateursEnPlus, 'utilisateur'), ligne('utilisateurs'))));
  mettre('csm-effet', el('span', '', ...enOption(accorder(heuresCsmEnPlus, 'heure'), ligne('csm'))));
  mettre('conversations', nombre(conversationsParMois));
  const tranche = `${ecrirePrix(l.prixTrancheMicroEur ?? 0)} par mois`, taille = nombre(l.tranche ?? 0);
  mettre('conversations-effet', el('span', '', ...(tranches > 0
    ? [fort(`${accorder(tranches, 'tranche')} de ${taille} ${tranches >= 2 ? 'entamées' : 'entamée'}`), ' au-delà de la licence de base : ',
      fort(`+${parMois(ligne('conversations'))}`), ' par mois']
    : [`Compris dans la licence de base. Chaque tranche de ${taille} entamée au-delà ajoute ${tranche}.`])));
  const parties = ([['licence', ligne('licence')], ['utilisateurs', ligne('utilisateurs')], ['conversations', ligne('conversations')], ['CSM', ligne('csm')]] as const)
    .filter(([, y]) => y);
  const annees = new Map<string, number>();
  for (let i = 0; i < mois; i += 1) {
    const annee = moisPlus(x.exploitation.debut, i).slice(0, 4);
    annees.set(annee, (annees.get(annee) ?? 0) + 1);
  }
  const quandLicence = ecrirePeriode(x.exploitation);
  mettre('licence-detail', el('span', '',
    ...(parties.length > 1 ? [`Par mois : ${parties.map(([quoi, y]) => `${quoi} ${parMois(y)}`).join(' + ')} = `, fort(ecrirePrix(mensuelMicroEur)), el('br', '')] : []),
    fort(ecrirePrix(mensuelMicroEur)), ` × ${mois} mois d’exploitation, ${quandLicence} = `, fort(ecrirePrix(totalLicence)),
    ...(annees.size > 1 ? [el('br', ''), [...annees].map(([a, n]) => `${a} : ${n} mois, ${ecrirePrix(n * mensuelMicroEur)}`).join(' · ')] : []),
    ...(jetonsParMoisMicroEur > 0 ? [el('br', ''), 'Inclut ', fort(`${ecrirePrix(jetonsParMoisMicroEur)} de jetons IA`), ' par mois'] : [])));
  mettre('licence-sous', `${ecrirePrix(mensuelMicroEur)} par mois pendant l’exploitation`);

  // Les messages.
  r.cas.forEach((c, i) => {
    const y = x.cas[i]!;
    mettre(`cas-${c.id}-effet`, el('span', '', fort(nombre(y.parMois)), ' par mois, soit ', fort(nombre(y.envoyes)), ` sur ${mois} mois d’exploitation`));
    mettre(`cas-${c.id}-parcours`, ...([['Messages envoyés', y.envoyes], ['Délivrés', y.delivres], ['Répondent', y.repondants]] as const)
      .map(([quoi, n]) => el('li', '', el('span', '', quoi), el('b', '', nombre(n)))));
    mettre(`cas-${c.id}-total`, fort(nombre(y.delivres)), c.categorie === 'marketing' ? ' marketing facturés, ' : ' utilitaires facturés, ',
      fort(nombre(y.service)), ' messages de service');
  });
  for (const poste of ['marketing', 'utility', 'service'] as const) {
    const y = ligne(poste)!;
    mettre(`${poste}-cout`, ecrireEuros(y.montantMicroEur));
    mettre(`${poste}-quantite`, nombre(y.quantite));
  }
  mettre('service-messages', nombre(x.service.messages));
  mettre('service-gratuits', `− ${nombre(x.service.gratuits)}`);

  // Le récapitulatif.
  const joursDeSetup = x.lignes.reduce((t, y) => t + (y.poste === 'accompagnement' || y.poste === 'option' ? y.quantite : 0), 0);
  mettre('total', ecrireEuros(x.totalMicroEur));
  mettre('total-flottant', ecrireEuros(x.totalMicroEur));
  mettre('total-sous', `Projet de ${h.dureeTotale} mois, ${ecrirePeriode({ debut: h.debut, fin: x.exploitation.fin })} · hors taxes`);
  for (const [partie, montant] of [['setup', totalSetup], ['licence', totalLicence], ['messages', totalMessages]] as const) {
    mettre(`${partie}-montant`, ecrireEuros(montant));
    mettre(`recap-${partie}`, ecrireEuros(montant));
    $(`barre-${partie}`).style.width = `${x.totalMicroEur > 0 ? montant / x.totalMicroEur * 100 : 0}%`;
  }
  mettre('recap-setup-sous', x.miseEnPlace ? `${accorder(joursDeSetup, 'jour')}, ${quandSetup}` : 'aucun mois');
  mettre('recap-licence-sous', `${mois} mois à ${ecrirePrix(mensuelMicroEur)}, ${quandLicence}`);
  mettre('recap-messages-sous', `provision sur ${mois} mois d’exploitation`);
  mettre('conditions', ecrireConditions(x.echeances));
}

function dessinerFrise(h: HypothesesPage, exploitation: number) {
  const phase = (classe: string, largeur: number, titre: string, sous: string) => {
    const e = el('div', `phase ${classe}`, el('b', '', titre), sous);
    e.style.gridColumn = `span ${largeur}`;
    return e;
  };
  const mois = Array.from({ length: h.dureeTotale }, (_, i) => {
    const m = moisPlus(h.debut, i);
    const court = new Date(`${m}-15T12:00:00Z`).toLocaleDateString('fr-FR', { month: 'short', timeZone: 'UTC' });
    return el('span', i < h.miseEnPlace ? 'mois setup' : 'mois exploit', court, el('small', '', m.slice(0, 4)));
  });
  $('frise').style.setProperty('--n', String(h.dureeTotale));
  mettre('frise',
    ...(h.miseEnPlace > 0 ? [phase('setup', h.miseEnPlace, 'Mise en place', `${h.miseEnPlace} mois`)] : []),
    phase('exploit', exploitation, 'Exploitation', `${exploitation} mois · licence et messages`), ...mois);
}

/* ------------------------------------------------------------------ la porte */

async function appeler(suite: string, options: RequestInit): Promise<{ statut: number; corps: unknown }> {
  const delai = new AbortController();
  const minuterie = setTimeout(() => delai.abort(), 15_000);
  try {
    const res = await fetch(`${API}${nom}${suite}`, { ...options, cache: 'no-store', signal: delai.signal });
    return { statut: res.status, corps: res.ok ? await res.json() : null };
  } catch {
    return { statut: 0, corps: null };
  } finally { clearTimeout(minuterie); }
}

function recevoir(recue: Page) {
  // La première fois, la page s'ouvre sur les réglages du dernier devis. Ensuite, ceux de la personne ne bougent plus.
  if (!page) touche = recue.hypotheses;
  const change = page?.version !== recue.version;
  page = recue;
  if (change) dessiner(recue);
  $('porte').hidden = true;
  $('proposition').hidden = false;
}

function fermer(message: string) {
  jeton = null;
  rangerSession(CLE_JETON, '');
  $('proposition').hidden = true;
  $('porte').hidden = false;
  mettre('refus', message);
  champMotDePasse.value = '';
  champMotDePasse.focus();
}

async function relire() {
  const avec = jeton;
  if (!avec || document.hidden) return;
  const { statut, corps } = await appeler('', { headers: { authorization: `Bearer ${avec}` } });
  // La porte s'est rouverte entre-temps avec un autre jeton : cette réponse-ci ne vaut plus rien.
  if (jeton !== avec) return;
  if (statut === 200) recevoir((corps as { page: Page }).page);
  else if (statut === 401) fermer(page ? 'Votre accès a expiré. Saisissez à nouveau le mot de passe : vos réglages sont gardés.' : '');
  else if (!page) fermer(INDISPONIBLE);
}

const INDISPONIBLE = 'La page est momentanément indisponible. Réessayez dans un instant.';
const REFUS: Record<number, string> = {
  401: 'Mot de passe incorrect, ou page inexistante.',
  429: 'Trop d’essais. Réessayez dans quelques minutes.',
};
const champMotDePasse = $('mot-de-passe') as HTMLInputElement;

$('porte').onsubmit = async (e) => {
  e.preventDefault();
  const bouton = $('ouvrir') as HTMLButtonElement;
  bouton.disabled = true;
  mettre('refus');
  const { statut, corps } = await appeler('/ouvrir', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ motDePasse: champMotDePasse.value }),
  });
  bouton.disabled = false;
  if (statut !== 200) { mettre('refus', REFUS[statut] ?? INDISPONIBLE); return; }
  const ouverte = corps as { jeton: string; page: Page };
  jeton = ouverte.jeton;
  rangerSession(CLE_JETON, jeton);
  champMotDePasse.value = '';
  recevoir(ouverte.page);
};

mettre('frais', FRAIS_DE_DEPLACEMENT);
if (jeton) void relire(); else fermer('');
// Un prix changé dans `/ops` arrive de lui-même sur une page restée ouverte.
document.addEventListener('visibilitychange', () => void relire());
setInterval(() => void relire(), 60_000);
