import { z } from 'zod';
import { urlRecuperable } from '../lib/page-distante';
import { BORNES, adresseValide, casNeuf, estMois, moisPlus, type ReglagesPage } from '../../web/lib/partage/proposition';
import { GRILLE_META_FRANCE } from '../../web/lib/partage/grille-meta-france';

/**
 * CE QUE `/ops` PEUT ENREGISTRER D'UNE PAGE DE PROPOSITION : la forme et les bornes de ses réglages et de son identité.
 * Un brouillon a le droit d'être incomplet (`null`), jamais d'être faux. 🔴 Les valeurs de départ tiennent dans `BORNES`, les
 * bornes du calcul : au-delà, il les ramènerait, et la page montrerait autre chose que ce que l'équipe a tapé.
 */
const EUR = 1_000_000;

/** Postgres refuse dans un `jsonb` le caractère nul et une moitié de paire UTF-16 : un refus lisible, plutôt qu'une 500. */
const texte = (max: number) => z.string().max(max)
  .refine((s) => !s.includes('\u0000') && !/\p{Cs}/u.test(s), 'un caractère n’est pas permis');
const dans = ({ min, max, decimales }: { min: number; max: number; decimales: number }) => z.number().min(min).max(max)
  .refine((n) => Number(n.toFixed(decimales)) === n, decimales === 0 ? 'un nombre entier' : `${decimales} décimales au plus`);
const entier = (max: number) => dans({ min: 0, max, decimales: 0 });
/** En micro-euros. Le plafond garde les montants du calcul dans les entiers exacts de JavaScript. */
const prix = (eurosAuPlus: number) => entier(eurosAuPlus * EUR).nullable();

const id = z.string().regex(/^[a-z0-9]{1,24}$/);
const idsDifferents = (liste: ReadonlyArray<{ id: string }>): boolean => new Set(liste.map((x) => x.id)).size === liste.length;

export const reglagesSchema: z.ZodType<ReglagesPage> = z.strictObject({
  format: z.literal(1),
  calendrier: z.strictObject({
    dureeTotale: dans(BORNES.dureeTotale),
    miseEnPlace: dans(BORNES.miseEnPlace),
    debut: z.string().refine(estMois, 'un mois, AAAA-MM'),
  }).refine((c) => c.miseEnPlace < c.dureeTotale, 'la mise en place doit laisser au moins un mois d’exploitation'),
  miseEnPlace: z.strictObject({
    cartes: z.array(z.strictObject({ titre: texte(120), points: z.array(texte(600)).max(12) })).max(12),
    prixJourneeMicroEur: prix(100_000),
    joursParSemaine: dans(BORNES.joursParSemaine).nullable(),
    options: z.array(z.strictObject({ id, nom: texte(120), joursParSemaine: dans(BORNES.joursParSemaine).nullable() }))
      .max(10).refine(idsDifferents, 'deux options au même identifiant'),
    formation: z.strictObject({
      sessions: dans(BORNES.sessionsFormation).nullable(),
      heuresParSession: dans({ min: 0, max: 24, decimales: 2 }).nullable(),
      prixHeureMicroEur: prix(10_000),
    }).nullable(),
  }),
  licence: z.strictObject({
    prixMensuelMicroEur: prix(100_000),
    utilisateursInclus: dans(BORNES.utilisateurs).nullable(),
    prixUtilisateurMicroEur: prix(10_000),
    conversationsIncluses: entier(5_000_000).nullable(),
    tranche: entier(5_000_000).nullable(),
    prixTrancheMicroEur: prix(100_000),
    heuresCsmIncluses: dans(BORNES.heuresCsm).nullable(),
    prixHeureCsmMicroEur: prix(10_000),
    jetonsInclusMicroEur: prix(100_000),
    jetonsParTrancheMicroEur: prix(100_000),
  }),
  messages: z.strictObject({
    prixMarketingMicroEur: prix(10), prixUtilityMicroEur: prix(10), prixServiceMicroEur: prix(10),
    gratuitsParMois: entier(1_000_000).nullable(),
  }),
  cas: z.array(z.strictObject({
    id,
    nom: texte(80),
    description: texte(600),
    destinataires: texte(40),
    categorie: z.enum(['marketing', 'utility']),
    periode: z.enum(['an', 'mois']),
    volumeAnnuel: dans(BORNES.volumeAnnuel).nullable(),
    delivrance: dans(BORNES.taux).nullable(),
    reponse: dans(BORNES.taux).nullable(),
    echanges: dans(BORNES.echanges).nullable(),
  })).max(10).refine(idsDifferents, 'deux cas d’usage au même identifiant'),
  documentsRssi: z.boolean(),
});

/** Neuf chiffres à la clé de Luhn juste : une faute de frappe se voit à la saisie, pas au premier devis. */
export function sirenValide(siren: string): boolean {
  if (!/^\d{9}$/.test(siren)) return false;
  const somme = [...siren].reduce((t, c, i) => {
    const n = Number(c) * (i % 2 === 1 ? 2 : 1);
    return t + (n > 9 ? n - 9 : n);
  }, 0);
  return somme % 10 === 0;
}

const uneLigne = (s: string): string => s.replace(/\s+/g, ' ').trim();

export const identiteSchema = z.strictObject({
  entreprise: texte(500).transform(uneLigne).pipe(z.string().min(1).max(120)),
  /** L'adresse de la page, sous `/devis/`. */
  nom: z.string().refine(adresseValide, 'une adresse en lettres sans accent, chiffres et tirets'),
  siren: z.string().max(40).nullable().transform((s) => s?.replace(/\s/g, '') || null)
    .refine((s) => s === null || sirenValide(s), 'un SIREN de neuf chiffres'),
  site: z.string().max(300).nullable().transform((brut, ctx) => {
    const saisi = brut?.trim() ?? '';
    if (saisi === '') return null;
    const url = /^[a-z][a-z0-9+.-]*:\/\//i.test(saisi) ? saisi : `https://${saisi}`;
    // Écrite en entier, une adresse accentuée s'allonge : la borne de la base (0367) se juge après.
    const adresse = urlRecuperable(url) ? new URL(url).href : '';
    if (adresse !== '' && adresse.length <= 400) return adresse;
    ctx.addIssue({ code: 'custom', message: 'une adresse de site publique' });
    return z.NEVER;
  }),
});

/** Le mois qui suit, à l'heure de Paris. */
const moisProchain = (maintenant: Date): string =>
  moisPlus(maintenant.toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' }).slice(0, 7), 1);

/** Une page « de zéro » : nos textes habituels, les prix de Meta en France, un cas d'usage à remplir. Aucun prix à nous. */
export function reglagesDeZero(maintenant: Date): ReglagesPage {
  const { marketing, utility, service } = GRILLE_META_FRANCE.prix;
  return {
    format: 1,
    calendrier: { dureeTotale: 6, miseEnPlace: 3, debut: moisProchain(maintenant) },
    miseEnPlace: {
      cartes: [
        { titre: 'Cadrage projet', points: [
          'Revue des attendus et alignement avec les équipes CRM, Business et Légales, préparation et réunion de kick-off, fourniture des éléments de réassurance Meta et plateforme',
        ] },
        { titre: 'Co-conception des scénarios', points: [
          'Conception fonctionnelle et contribution à l’élaboration des contenus dédiés à l’expérience, en binôme avec vos équipes',
          'Deux ateliers et livrable d’un workflow complet incluant des composants scriptés',
        ] },
        { titre: 'Gestion de projet, accompagnement', points: [
          'Gestion de projet, animation et préparation d’un comité de suivi hebdomadaire et d’un copil mensuel, support à la synchronisation des parties prenantes internes chez {entreprise}',
        ] },
        { titre: 'Implémentation et formation plateforme', points: [
          'Support à l’ouverture et à la validation (certification) du compte WhatsApp Business API auprès de Meta',
          'Set-up et configuration de la plateforme, branchement au CRM',
          'Déploiement technique et intégration des scénarios et contenus sur le canal',
          'Tests et recette',
        ] },
      ],
      prixJourneeMicroEur: null, joursParSemaine: null, options: [], formation: null,
    },
    licence: {
      prixMensuelMicroEur: null, utilisateursInclus: null, prixUtilisateurMicroEur: null, conversationsIncluses: null, tranche: null,
      prixTrancheMicroEur: null, heuresCsmIncluses: null, prixHeureCsmMicroEur: null, jetonsInclusMicroEur: null, jetonsParTrancheMicroEur: null,
    },
    // Meta offre mille messages de service par mois et par compte.
    messages: { prixMarketingMicroEur: marketing, prixUtilityMicroEur: utility, prixServiceMicroEur: service, gratuitsParMois: 1000 },
    cas: [casNeuf('cas1')],
    documentsRssi: true,
  };
}

/**
 * Les réglages d'une page, repris pour une autre. Un départ déjà passé devient le mois prochain.
 * 🔴 Un texte qui nomme le client de la première dit `{entreprise}` à la place : le nouveau lirait sinon chez qui on travaille.
 */
export function reglagesRepris(source: { entreprise: string; reglages: ReglagesPage }, maintenant: Date): ReglagesPage {
  const nom = source.entreprise.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const cite = new RegExp(`(?<![\\p{L}\\p{N}])${nom}(?![\\p{L}\\p{N}])`, 'giu');
  const pourUnAutre = (texte: string): string => texte.replace(cite, '{entreprise}');
  const { calendrier, miseEnPlace, cas } = source.reglages;
  const prochain = moisProchain(maintenant);
  return {
    ...source.reglages,
    calendrier: { ...calendrier, debut: calendrier.debut < prochain ? prochain : calendrier.debut },
    miseEnPlace: {
      ...miseEnPlace,
      cartes: miseEnPlace.cartes.map((c) => ({ titre: pourUnAutre(c.titre), points: c.points.map(pourUnAutre) })),
      options: miseEnPlace.options.map((o) => ({ ...o, nom: pourUnAutre(o.nom) })),
    },
    cas: cas.map((c) => ({
      ...c, nom: pourUnAutre(c.nom), description: pourUnAutre(c.description), destinataires: pourUnAutre(c.destinataires),
    })),
  };
}
