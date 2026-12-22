/**
 * LE CALCUL D'UNE PAGE DE PROPOSITION (l'onglet « Pages devis » de `/ops`), UNE fois : l'API qui écrit le devis, la
 * console qui montre le total de départ et la page du client le lisent tous les trois. Un second calcul finirait par
 * donner un devis différent de ce que le client a vu.
 *
 * Deux objets, et la frontière entre les deux est la règle de sécurité :
 * - les RÉGLAGES, que l'équipe fixe dans `/ops`, prix compris ;
 * - les HYPOTHÈSES, que le client ajuste. 🔴 Aucun montant n'y figure : un client ne peut pas changer un prix.
 *
 * Les prix sont des micro-euros entiers. Chaque ligne s'arrondit au centime puis s'additionne, comme sur le devis.
 * Ce fichier n'importe rien : une version JavaScript en est tirée pour la page du client.
 */

/** `null` : pas encore rempli, jamais zéro. Un prix oublié à zéro partirait en ligne comme une offre gratuite. */
type Nombre = number | null;

export interface Carte { titre: string; points: string[] }

export interface OptionMiseEnPlace { id: string; nom: string; joursParSemaine: Nombre }

export interface CasUsage {
  id: string;
  nom: string;
  description: string;
  /** Qui reçoit le message, au pluriel : « prospects », « clients ». */
  destinataires: string;
  /** La catégorie de Meta du premier message, donc son prix. */
  categorie: 'marketing' | 'utility';
  /**
   * L'unité où le volume s'AFFICHE. 🔴 Le volume, lui, se garde toujours par an : sinon passer un cas de « par an » à
   * « par mois » multiplierait par douze ce que le client avait réglé.
   */
  periode: 'an' | 'mois';
  volumeAnnuel: Nombre;
  /** En pour cent. */
  delivrance: Nombre;
  /** En pour cent des messages délivrés. */
  reponse: Nombre;
  /** Messages de service échangés avec chaque personne qui répond. */
  echanges: Nombre;
}

/** Ce que l'équipe règle dans `/ops`. Les valeurs que le client peut bouger y ont leur valeur de départ. */
export interface ReglagesPage {
  /** La forme de ce document, rangé en base : à monter le jour où elle change, pour savoir lire les anciens. */
  format: 1;
  /** Les durées en mois, `debut` en `AAAA-MM`. */
  calendrier: { dureeTotale: number; miseEnPlace: number; debut: string };
  miseEnPlace: {
    cartes: Carte[];
    prixJourneeMicroEur: Nombre;
    joursParSemaine: Nombre;
    options: OptionMiseEnPlace[];
    formation: { sessions: Nombre; heuresParSession: Nombre; prixHeureMicroEur: Nombre } | null;
  };
  /** Par mois d'exploitation. */
  licence: {
    prixMensuelMicroEur: Nombre;
    utilisateursInclus: Nombre;
    prixUtilisateurMicroEur: Nombre;
    conversationsIncluses: Nombre;
    /** Une tranche est due dès qu'elle est entamée au-delà des conversations incluses. */
    tranche: Nombre;
    prixTrancheMicroEur: Nombre;
    heuresCsmIncluses: Nombre;
    prixHeureCsmMicroEur: Nombre;
    /** Les jetons IA offerts : un montant de base, et un montant de plus par tranche entamée. */
    jetonsInclusMicroEur: Nombre;
    jetonsParTrancheMicroEur: Nombre;
  };
  messages: { prixMarketingMicroEur: Nombre; prixUtilityMicroEur: Nombre; prixServiceMicroEur: Nombre; gratuitsParMois: Nombre };
  cas: CasUsage[];
  documentsRssi: boolean;
}

export interface HypothesesCas { volumeAnnuel: number; delivrance: number; reponse: number; echanges: number }

/** Ce que le client ajuste. Les options et les cas d'usage y sont rangés par leur `id`. */
export interface HypothesesPage {
  dureeTotale: number;
  miseEnPlace: number;
  debut: string;
  joursAccompagnement: number;
  options: Record<string, number>;
  sessionsFormation: number;
  utilisateurs: number;
  heuresCsm: number;
  cas: Record<string, HypothesesCas>;
}

export interface Borne { min: number; max: number; decimales: number }

/**
 * Jusqu'où vont les champs, dans `/ops` comme sur la page. Chez le client, les utilisateurs et les heures de CSM ne
 * descendent pas sous les nombres inclus. Les prix sont ici en euros, et leur plafond arrête une faute de frappe.
 */
export const BORNES = {
  dureeTotale: { min: 1, max: 24, decimales: 0 },
  miseEnPlace: { min: 0, max: 23, decimales: 0 },
  joursParSemaine: { min: 0, max: 5, decimales: 2 },
  sessionsFormation: { min: 0, max: 50, decimales: 0 },
  utilisateurs: { min: 0, max: 1000, decimales: 0 },
  heuresCsm: { min: 0, max: 200, decimales: 2 },
  volumeAnnuel: { min: 0, max: 5_000_000, decimales: 0 },
  taux: { min: 0, max: 100, decimales: 2 },
  echanges: { min: 0, max: 50, decimales: 2 },
  heuresParSession: { min: 0, max: 24, decimales: 2 },
  conversations: { min: 0, max: 5_000_000, decimales: 0 },
  gratuitsParMois: { min: 0, max: 1_000_000, decimales: 0 },
  prix: { min: 0, max: 100_000, decimales: 2 },
  prixMessage: { min: 0, max: 10, decimales: 6 },
} as const satisfies Record<string, Borne>;

/** Ce qu'une carte de la mise en place peut porter, points vides exclus. */
export const CARTE = { points: 12, caracteres: 600 } as const;

const estObjet = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const objet = (x: unknown): Record<string, unknown> => (estObjet(x) ? x : {});
/** Un mois écrit `AAAA-MM`. */
export const estMois = (x: unknown): x is string => typeof x === 'string' && /^20\d\d-(0[1-9]|1[0-2])$/.test(x);
const arrondir = (n: number, decimales: number) => Math.round(n * 10 ** decimales) / 10 ** decimales;
/** Au centime. En centièmes entiers avant de multiplier : 8,45 × 750,50 € tomberait sinon juste sous son demi-centime. */
const montant = (quantite: number, prixMicroEur: number) => Math.round(Math.round(quantite * 100) * prixMicroEur / 1_000_000) * 10_000;

/** La valeur reçue si c'est un nombre, sinon celle de départ ; arrondie puis ramenée dans ses bornes. */
function borner(recue: unknown, depart: Nombre, { min, max, decimales }: Borne): number {
  const n = typeof recue === 'number' && Number.isFinite(recue) ? recue : depart ?? 0;
  return Math.max(min, Math.min(max, arrondir(n, decimales)));
}

/**
 * Les hypothèses du client, accordées aux réglages DU MOMENT : ce qu'il a réglé est gardé dans ses bornes, ce qui
 * n'existe plus disparaît, ce qui manque prend sa valeur de départ. Ne lève jamais, quoi qu'on lui donne : elle reçoit
 * aussi bien une requête que des hypothèses rangées avant un changement dans `/ops`.
 */
export function accorderHypotheses(reglages: ReglagesPage, hypotheses: unknown): HypothesesPage {
  const h = objet(hypotheses), options = objet(h.options), cas = objet(h.cas);
  const { calendrier, miseEnPlace, licence } = reglages;
  const dureeTotale = borner(h.dureeTotale, calendrier.dureeTotale, BORNES.dureeTotale);
  return {
    dureeTotale,
    // Il reste toujours au moins un mois d'exploitation.
    miseEnPlace: Math.min(borner(h.miseEnPlace, calendrier.miseEnPlace, BORNES.miseEnPlace), dureeTotale - 1),
    debut: estMois(h.debut) ? h.debut : calendrier.debut,
    joursAccompagnement: borner(h.joursAccompagnement, miseEnPlace.joursParSemaine, BORNES.joursParSemaine),
    options: Object.fromEntries(miseEnPlace.options.map((o) => [o.id, borner(options[o.id], o.joursParSemaine, BORNES.joursParSemaine)])),
    sessionsFormation: miseEnPlace.formation ? borner(h.sessionsFormation, miseEnPlace.formation.sessions, BORNES.sessionsFormation) : 0,
    utilisateurs: borner(h.utilisateurs, licence.utilisateursInclus, { ...BORNES.utilisateurs, min: licence.utilisateursInclus ?? 0 }),
    heuresCsm: borner(h.heuresCsm, licence.heuresCsmIncluses, { ...BORNES.heuresCsm, min: licence.heuresCsmIncluses ?? 0 }),
    cas: Object.fromEntries(reglages.cas.map((c) => {
      const recu = objet(cas[c.id]);
      return [c.id, {
        volumeAnnuel: borner(recu.volumeAnnuel, c.volumeAnnuel, BORNES.volumeAnnuel),
        delivrance: borner(recu.delivrance, c.delivrance, BORNES.taux),
        reponse: borner(recu.reponse, c.reponse, BORNES.taux),
        echanges: borner(recu.echanges, c.echanges, BORNES.echanges),
      }];
    })),
  };
}

export const hypothesesDeDepart = (reglages: ReglagesPage): HypothesesPage => accorderHypotheses(reglages, null);

/**
 * Ce que le client a bougé, et rien d'autre : c'est ce qu'on garde de lui, à relire par `accorderHypotheses`.
 * 🔴 Garder une photo complète facturerait ce qu'il n'a pas demandé : cinq utilisateurs inclus au lieu de dix, et les
 * dix de la photo deviendraient cinq utilisateurs en plus.
 */
export function ecartsAuDepart(reglages: ReglagesPage, hypotheses: HypothesesPage): Record<string, unknown> {
  const ecarts = (depart: object, valeurs: object): Record<string, unknown> => {
    const d = objet(depart);
    return Object.fromEntries(Object.entries(valeurs).flatMap(([cle, valeur]) => {
      if (!estObjet(valeur)) return valeur === d[cle] ? [] : [[cle, valeur]];
      const dedans = ecarts(objet(d[cle]), valeur);
      return Object.keys(dedans).length > 0 ? [[cle, dedans]] : [];
    }));
  };
  return ecarts(hypothesesDeDepart(reglages), accorderHypotheses(reglages, hypotheses));
}

export type PartieProposition = 'miseEnPlace' | 'licence' | 'messages';

/** Une ligne de la proposition, donc du devis. Son montant est arrondi au centime. */
export interface LigneProposition {
  partie: PartieProposition;
  poste: 'accompagnement' | 'option' | 'formation' | 'licence' | 'utilisateurs' | 'conversations' | 'csm' | 'marketing' | 'utility' | 'service';
  /** L'option de mise en place que la ligne chiffre, quand `poste` vaut `option`. */
  optionId?: string;
  /** En jours, en heures, en mois ou en messages, selon le poste. */
  quantite: number;
  prixUnitaireMicroEur: number;
  montantMicroEur: number;
}

/** Du premier au dernier mois compris, en `AAAA-MM`. */
export interface Periode { debut: string; fin: string }

export interface ResultatCas { id: string; parMois: number; envoyes: number; delivres: number; repondants: number; service: number }

export interface ResultatPage {
  /** Les hypothèses réellement calculées, une fois accordées aux réglages. */
  hypotheses: HypothesesPage;
  semaines: number;
  moisExploitation: number;
  /** `null` quand le projet n'a aucun mois de mise en place. */
  miseEnPlace: Periode | null;
  exploitation: Periode;
  /** Dans l'ordre du devis. Les trois lignes de messages y sont toujours, les autres seulement si elles comptent. */
  lignes: LigneProposition[];
  sousTotauxMicroEur: Record<PartieProposition, number>;
  totalMicroEur: number;
  licence: {
    mensuelMicroEur: number;
    conversationsParMois: number;
    tranches: number;
    utilisateursEnPlus: number;
    heuresCsmEnPlus: number;
    jetonsParMoisMicroEur: number;
  };
  cas: ResultatCas[];
  service: { messages: number; gratuits: number; factures: number };
  echeances: Echeance[];
}

/** Le mois `AAAA-MM`, décalé de `n` mois. */
export function moisPlus(mois: string, n: number): string {
  const rang = Number(mois.slice(0, 4)) * 12 + Number(mois.slice(5)) - 1 + n;
  return `${Math.floor(rang / 12)}-${String((rang % 12) + 1).padStart(2, '0')}`;
}

export interface Echeance { /** En pour cent du total. */ part: number; quand: string }

/** 30 % à la signature, 40 % à trois mois, le solde à la fin, ou à six mois si le projet dure plus. */
function echeances(dureeTotale: number): Echeance[] {
  const fin = `à la fin du projet (${dureeTotale} mois)`;
  if (dureeTotale <= 3) return [{ part: 30, quand: 'à la signature' }, { part: 70, quand: fin }];
  return [{ part: 30, quand: 'à la signature' }, { part: 40, quand: 'à 3 mois' }, { part: 30, quand: dureeTotale <= 6 ? fin : 'à 6 mois' }];
}

/**
 * Tout ce que la page affiche et que le devis porte. Accorde lui-même ce qu'il reçoit : personne ne peut l'oublier.
 * 🔴 `touche` est ce que le client a TOUCHÉ, tel que tapé, jamais les hypothèses complètes qu'un calcul a rendues : elles
 * figeraient comme son choix une valeur de départ qui change dans `/ops`, ou une durée ramenée le temps d'une frappe.
 */
export function calculer(reglages: ReglagesPage, touche: unknown): ResultatPage {
  const h = accorderHypotheses(reglages, touche);
  const { miseEnPlace: setup, licence: l, messages: m } = reglages;
  const exploitation = h.dureeTotale - h.miseEnPlace;
  const debutExploitation = moisPlus(h.debut, h.miseEnPlace);

  const lignes: LigneProposition[] = [];
  const ajouter = (partie: PartieProposition, poste: LigneProposition['poste'], quantite: number, prix: Nombre, optionId?: string) => {
    const prixUnitaireMicroEur = prix ?? 0;
    lignes.push({ partie, poste, ...(optionId ? { optionId } : {}), quantite, prixUnitaireMicroEur, montantMicroEur: montant(quantite, prixUnitaireMicroEur) });
  };

  // La mise en place : des jours par semaine, sur les semaines de ses mois (52 semaines par an, donc 13 pour 3 mois).
  const semaines = Math.round(h.miseEnPlace * 52 / 12);
  const jours = (parSemaine: number) => arrondir(parSemaine * semaines, 2);
  const accompagnement = jours(h.joursAccompagnement);
  if (accompagnement > 0) ajouter('miseEnPlace', 'accompagnement', accompagnement, setup.prixJourneeMicroEur);
  for (const o of setup.options) {
    const quantite = jours(h.options[o.id] ?? 0);
    if (quantite > 0) ajouter('miseEnPlace', 'option', quantite, setup.prixJourneeMicroEur, o.id);
  }
  const heures = arrondir(h.sessionsFormation * (setup.formation?.heuresParSession ?? 0), 2);
  if (heures > 0) ajouter('miseEnPlace', 'formation', heures, setup.formation?.prixHeureMicroEur ?? 0);

  // Les cas d'usage : un premier message par personne, facturé s'il est délivré, puis la conversation avec qui répond.
  const cas = reglages.cas.map((c) => {
    const v = h.cas[c.id]!;
    const parMois = v.volumeAnnuel / 12, envoyes = parMois * exploitation;
    const delivres = envoyes * v.delivrance / 100, repondants = delivres * v.reponse / 100;
    return { id: c.id, parMois, envoyes, delivres, repondants, service: repondants * v.echanges };
  });

  // La licence. Les volumes s'additionnent avant l'arrondi : une demi-conversation par cas en ferait une de trop.
  const volumeAnnuel = Object.values(h.cas).reduce((t, v) => t + v.volumeAnnuel, 0);
  const conversationsParMois = Math.round(volumeAnnuel / 12);
  const enPlus = Math.max(0, conversationsParMois - (l.conversationsIncluses ?? 0));
  const tranches = l.tranche ? Math.ceil(enPlus / l.tranche) : 0;
  const utilisateursEnPlus = h.utilisateurs - (l.utilisateursInclus ?? 0);
  const heuresCsmEnPlus = arrondir(h.heuresCsm - (l.heuresCsmIncluses ?? 0), 2);
  const parMois = {
    licence: l.prixMensuelMicroEur ?? 0,
    utilisateurs: utilisateursEnPlus * (l.prixUtilisateurMicroEur ?? 0),
    conversations: tranches * (l.prixTrancheMicroEur ?? 0),
    // Au centime dès le prix du mois : « par mois × mois » doit faire le montant, sur la page comme sur le devis.
    csm: montant(heuresCsmEnPlus, l.prixHeureCsmMicroEur ?? 0),
  };
  ajouter('licence', 'licence', exploitation, parMois.licence);
  if (utilisateursEnPlus > 0) ajouter('licence', 'utilisateurs', exploitation, parMois.utilisateurs);
  if (tranches > 0) ajouter('licence', 'conversations', exploitation, parMois.conversations);
  if (heuresCsmEnPlus > 0) ajouter('licence', 'csm', exploitation, parMois.csm);

  // Les messages, additionnés par catégorie de Meta et comptés en entiers. Les gratuits valent pour tout le compte.
  const factures = (categorie: CasUsage['categorie']) =>
    Math.round(cas.reduce((t, c, i) => t + (reglages.cas[i]!.categorie === categorie ? c.delivres : 0), 0));
  const messages = Math.round(cas.reduce((t, c) => t + c.service, 0));
  const gratuits = Math.min(messages, (m.gratuitsParMois ?? 0) * exploitation);
  ajouter('messages', 'marketing', factures('marketing'), m.prixMarketingMicroEur);
  ajouter('messages', 'utility', factures('utility'), m.prixUtilityMicroEur);
  ajouter('messages', 'service', messages - gratuits, m.prixServiceMicroEur);

  const somme = (partie: PartieProposition) => lignes.reduce((t, x) => t + (x.partie === partie ? x.montantMicroEur : 0), 0);
  const sousTotauxMicroEur = { miseEnPlace: somme('miseEnPlace'), licence: somme('licence'), messages: somme('messages') };
  return {
    hypotheses: h,
    semaines,
    moisExploitation: exploitation,
    miseEnPlace: h.miseEnPlace > 0 ? { debut: h.debut, fin: moisPlus(debutExploitation, -1) } : null,
    exploitation: { debut: debutExploitation, fin: moisPlus(h.debut, h.dureeTotale - 1) },
    lignes,
    sousTotauxMicroEur,
    totalMicroEur: sousTotauxMicroEur.miseEnPlace + sousTotauxMicroEur.licence + sousTotauxMicroEur.messages,
    licence: {
      mensuelMicroEur: parMois.licence + parMois.utilisateurs + parMois.conversations + parMois.csm,
      conversationsParMois, tranches, utilisateursEnPlus, heuresCsmEnPlus,
      jetonsParMoisMicroEur: (l.jetonsInclusMicroEur ?? 0) + tranches * (l.jetonsParTrancheMicroEur ?? 0),
    },
    cas,
    service: { messages, gratuits, factures: messages - gratuits },
    echeances: echeances(h.dureeTotale),
  };
}

/** `Record` sur les clés : un réglage ajouté sans son libellé ne compile pas, donc aucun prix oublié ne part en ligne. */
const LIBELLES_LICENCE: Record<keyof ReglagesPage['licence'], string> = {
  prixMensuelMicroEur: 'le prix de la licence par mois',
  utilisateursInclus: 'le nombre d’utilisateurs inclus',
  prixUtilisateurMicroEur: 'le prix d’un utilisateur en plus',
  conversationsIncluses: 'le nombre de conversations incluses',
  tranche: 'la taille d’une tranche de conversations',
  prixTrancheMicroEur: 'le prix d’une tranche de conversations',
  heuresCsmIncluses: 'les heures de CSM incluses',
  prixHeureCsmMicroEur: 'le prix d’une heure de CSM en plus',
  jetonsInclusMicroEur: 'les jetons IA inclus',
  jetonsParTrancheMicroEur: 'les jetons IA par tranche',
};
const LIBELLES_MESSAGES: Record<keyof ReglagesPage['messages'], string> = {
  prixMarketingMicroEur: 'le prix d’un message marketing',
  prixUtilityMicroEur: 'le prix d’un message utility',
  prixServiceMicroEur: 'le prix d’un message de service',
  gratuitsParMois: 'les messages de service gratuits par mois',
};
const LIBELLES_FORMATION: Record<keyof NonNullable<ReglagesPage['miseEnPlace']['formation']>, string> = {
  sessions: 'le nombre de sessions de formation',
  heuresParSession: 'la durée d’une session de formation',
  prixHeureMicroEur: 'le prix de l’heure de formation',
};
const LIBELLES_CAS: Record<keyof HypothesesCas, string> = {
  volumeAnnuel: 'le volume', delivrance: 'le taux de délivrance', reponse: 'le taux de réponse', echanges: 'les messages par conversation',
};

/** Ce qu'il reste à remplir avant de montrer la page à un client, dans l'ordre du formulaire. Vide : rien ne manque. */
export function manquesAvantMiseEnLigne({ siren, reglages }: { siren: string | null; reglages: ReglagesPage }): string[] {
  const manques: string[] = [];
  const exiger = (present: boolean, quoi: string) => { if (!present) manques.push(quoi); };
  // Et non `!== null` : une page rangée avant qu'un réglage existe ne l'a pas du tout.
  const chiffre = (valeur: unknown) => Number.isFinite(valeur);
  const tous = <C extends string>(valeurs: Record<C, unknown>, libelles: Record<C, string>, suite = '') => {
    for (const cle of Object.keys(libelles) as C[]) exiger(chiffre(valeurs[cle]), `${libelles[cle]}${suite}`);
  };
  const rempli = (texte: string) => texte.trim() !== '';
  const nomme = (quoi: string, nom: string, i: number) => (rempli(nom) ? `${quoi} « ${nom.trim()} »` : `${quoi} ${i + 1}`);
  const { miseEnPlace, licence } = reglages;

  // Sans lui, aucun devis : l'annuaire des entreprises rend l'adresse légale du client.
  exiger(siren !== null, 'le SIREN de l’entreprise');
  miseEnPlace.cartes.forEach((c, i) => {
    exiger(rempli(c.titre), `le titre de la carte ${i + 1}`);
    exiger(c.points.length > 0 && c.points.every(rempli), `le texte de ${nomme('la carte', c.titre, i)}`);
  });
  exiger(chiffre(miseEnPlace.prixJourneeMicroEur), 'le prix de la journée');
  exiger(chiffre(miseEnPlace.joursParSemaine), 'les jours d’accompagnement par semaine');
  miseEnPlace.options.forEach((o, i) => {
    exiger(rempli(o.nom), `le nom de l’option ${i + 1}`);
    exiger(chiffre(o.joursParSemaine), `les jours par semaine de ${nomme('l’option', o.nom, i)}`);
  });
  const { formation } = miseEnPlace;
  // Une session de zéro heure ou une tranche de zéro conversation ne seraient jamais dues : tout serait gratuit.
  if (formation) tous({ ...formation, heuresParSession: formation.heuresParSession || null }, LIBELLES_FORMATION);
  tous({ ...licence, tranche: licence.tranche || null }, LIBELLES_LICENCE);
  tous(reglages.messages, LIBELLES_MESSAGES);
  exiger(reglages.cas.length > 0, 'au moins un cas d’usage');
  reglages.cas.forEach((c, i) => {
    exiger(rempli(c.nom), `le nom du cas ${i + 1}`);
    exiger(rempli(c.destinataires), `qui reçoit le message ${nomme('du cas', c.nom, i)}`);
    tous(c, LIBELLES_CAS, ` ${nomme('du cas', c.nom, i)}`);
  });
  return manques;
}

/** Le nom de l'entreprise, là où un texte dit `{entreprise}`. Par une fonction : `replace` interprète `$&` dans un nom. */
export const avecEntreprise = (texte: string, nom: string): string => texte.replace(/\{entreprise\}/gi, () => nom);

/** Un cas d'usage à remplir, avec la seule valeur connue d'avance : 92 % des messages arrivent. */
export const casNeuf = (id: string): CasUsage => ({
  id, nom: '', description: '', destinataires: '', categorie: 'marketing', periode: 'an',
  volumeAnnuel: null, delivrance: 92, reponse: null, echanges: null,
});

/** Le volume d'un cas dans l'unité où il s'affiche, et le chemin inverse : il se garde toujours par an, en entier. */
export const volumeAffiche = (parAn: number, periode: CasUsage['periode']): number => (periode === 'mois' ? arrondir(parAn / 12, 2) : parAn);
export const volumeParAn = (affiche: number, periode: CasUsage['periode']): number => Math.round(periode === 'mois' ? affiche * 12 : affiche);

/* Ce que la page du client et le devis disent pareil, en français. */

export const nombre = (n: number, decimales = 0): string => n.toLocaleString('fr-FR', { maximumFractionDigits: decimales });
/** « 1,5 heure », « 2 heures ». */
/** Le poids d'un fichier, en octets : l'écran prévient avant d'envoyer, l'API refuse. La base tient aussi celui d'un document (0371). */
export const LOGO_MAX = 300_000;
export const DOCUMENT_RSSI_MAX = 10 * 1024 * 1024;

export const accorder = (n: number, mot: string): string => `${nombre(n, 2)} ${mot}${n >= 2 ? 's' : ''}`;

/** Ce que la licence de base comprend, vide si elle ne comprend rien. */
export function ecrireInclus({ utilisateursInclus, heuresCsmIncluses, conversationsIncluses }: ReglagesPage['licence']): string {
  return [
    ...(utilisateursInclus ? [accorder(utilisateursInclus, 'utilisateur')] : []),
    ...(heuresCsmIncluses ? [`${accorder(heuresCsmIncluses, 'heure')} de CSM`] : []),
    ...(conversationsIncluses ? [`jusqu’à ${nombre(conversationsIncluses)} conversations initiées`] : []),
  ].join(', ').replace(/, ([^,]*)$/, ' et $1');
}

/** « d’une heure », « de 1 h 30 » : la durée d'une session de formation. */
export const ecrireDureeSession = (heures: number): string => (heures === 1 ? 'd’une heure'
  : `de ${nombre(Math.floor(heures))} h${heures % 1 ? ` ${String(Math.round((heures % 1) * 60)).padStart(2, '0')}` : ''}`);

const date = (mois: string, format: Intl.DateTimeFormatOptions) =>
  // Au milieu du mois : aucun fuseau ne le fait basculer.
  new Date(`${mois}-15T12:00:00Z`).toLocaleDateString('fr-FR', { ...format, timeZone: 'UTC' });
/** « février 2031 ». */
export const ecrireMois = (mois: string): string => date(mois, { month: 'long', year: 'numeric' });

/** « en mai 2031 », « d’avril à juin 2031 », « de décembre 2031 à août 2032 ». */
export function ecrirePeriode({ debut, fin }: Periode): string {
  if (debut === fin) return `en ${ecrireMois(debut)}`;
  const premier = debut.slice(0, 4) === fin.slice(0, 4) ? date(debut, { month: 'long' }) : ecrireMois(debut);
  return `${/^[ao]/.test(premier) ? 'd’' : 'de '}${premier} à ${ecrireMois(fin)}`;
}

export const ecrireEuros = (microEur: number): string =>
  (microEur / 1_000_000).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
/** Un prix de la grille : sans centimes quand il n'en a pas. */
export const ecrirePrix = (microEur: number): string =>
  (microEur / 1_000_000).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: microEur % 1_000_000 === 0 ? 0 : 2 });

export const ecrireConditions = (toutes: Echeance[]): string =>
  `Conditions de facturation : ${toutes.map((e) => `${e.part} % ${e.quand}`).join(', ')}.`;
export const FRAIS_DE_DEPLACEMENT = 'Hors frais de déplacement, refacturés au réel.';

/** Neuf chiffres à la clé de Luhn juste : une faute de frappe se voit à la saisie, pas au premier devis. */
export function sirenValide(siren: string): boolean {
  if (!/^\d{9}$/.test(siren)) return false;
  const somme = [...siren].reduce((t, c, i) => {
    const n = Number(c) * (i % 2 === 1 ? 2 : 1);
    return t + (n > 9 ? n - 9 : n);
  }, 0);
  return somme % 10 === 0;
}

/** L'adresse proposée pour une page, sous `/devis/` : « Société d'Été & Fils » donne `societe-d-ete-fils`. */
export const adresseProposee = (entreprise: string): string => entreprise
  .replace(/œ/gi, 'oe').replace(/æ/gi, 'ae').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-/, '').slice(0, 40).replace(/-$/, '');

/** Lettres sans accent, chiffres et tirets, de 2 à 40 : ce qui se tape et se dicte sans se tromper. */
export const adresseValide = (nom: string): boolean => nom.length >= 2 && nom.length <= 40 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(nom);
