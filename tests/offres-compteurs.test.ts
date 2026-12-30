import { describe, it, expect } from 'vitest';
import { CompteurDebitMemoire } from '../src/db/debit.memoire';
import type { CompteurDebit } from '../src/db/debit';
import { QuotaModeles, QuotaSuppressions, moisDeParis, bornesDuMois, creerModelesDuLancement } from '../src/offres/compteurs';
import { DROITS, type Offre } from '../src/offres/offres';
import type { SourceOffres } from '../src/offres/offre.pg';

/**
 * LES MODÈLES DU MOIS (lot 6, tâche 4, spec § 4) : 1 000 par mois civil de Paris en Base, sans limite ailleurs. Le
 * compteur est le compteur partagé des copies (`compteurs_debit`) : atomique, tout ou rien.
 */
const offres = (o: Record<string, Offre>): SourceOffres => ({
  offreDe: async (t) => ({ offre: o[t] ?? 'base', droits: DROITS[o[t] ?? 'base'], retourEnBaseLe: null, agence: null }),
});
const OCT = Date.parse('2026-10-15T12:00:00Z');

describe('le mois civil de Paris', () => {
  it('le mois d’un instant, à l’heure de Paris', () => {
    // Le 31 octobre 2026, Paris est déjà à l'heure d'hiver (UTC+1) : 23 h 30 UTC est 0 h 30 le 1er novembre.
    expect(moisDeParis(Date.parse('2026-10-31T23:30:00Z'))).toBe('2026-11');
    expect(moisDeParis(Date.parse('2026-10-31T22:30:00Z'))).toBe('2026-10');
    expect(moisDeParis(Date.parse('2026-12-31T23:30:00Z'))).toBe('2027-01');
  });
  it('les bornes du mois tombent à minuit de Paris, changement d’heure compris', () => {
    const { debutMs, finMs } = bornesDuMois('2026-10');
    expect(new Date(debutMs).toISOString()).toBe('2026-09-30T22:00:00.000Z');
    expect(new Date(finMs).toISOString()).toBe('2026-10-31T23:00:00.000Z');
  });
});

describe('QuotaModeles', () => {
  it('🔴 le 1 001e modèle du mois est refusé en Base, le 1 000e passe', async () => {
    let t = OCT;
    const q = new QuotaModeles({ offres: offres({}), compteur: new CompteurDebitMemoire(() => t), maintenant: () => t });
    for (let i = 0; i < 999; i++) expect((await q.consommer('t1')).ok).toBe(true);
    expect(await q.consommer('t1')).toEqual({ ok: true });
    expect(await q.consommer('t1')).toEqual({ ok: false, max: 1000 });
    expect(await q.etatDuMois('t1')).toEqual({ max: 1000, reste: 0 });
  });

  it('🔴 l’état du mois compte les modèles même quand l’horloge de la base est en avance sur celle de la copie', async () => {
    // Relecture finale du lot 6 : la lecture filtrait sur « fenêtre >= maintenant de la base - (t - début du mois) », donc
    // la ligne du mois tombait dès que la base était plus de 1 ms en avance, c'est-à-dire presque toujours : la page de
    // l'offre affichait 0, et le refus anticipé au lancement ne voyait jamais rien de consommé.
    const t = OCT;
    const compteurDeLaBase = new CompteurDebitMemoire(() => t + 50);
    const q = new QuotaModeles({ offres: offres({}), compteur: compteurDeLaBase, maintenant: () => t });
    for (let i = 0; i < 3; i++) await q.consommer('t1');
    expect(await q.etatDuMois('t1')).toEqual({ max: 1000, reste: 997 });
  });

  it('🔴 le mois suivant repart à zéro', async () => {
    let t = OCT;
    const q = new QuotaModeles({ offres: offres({}), compteur: new CompteurDebitMemoire(() => t), maintenant: () => t });
    for (let i = 0; i < 1000; i++) await q.consommer('t1');
    expect((await q.consommer('t1')).ok).toBe(false);
    t = Date.parse('2026-11-01T00:30:00Z'); // 1 h 30 à Paris le 1er novembre
    expect((await q.consommer('t1')).ok).toBe(true);
    expect(await q.etatDuMois('t1')).toEqual({ max: 1000, reste: 999 });
  });

  it('un espace ne consomme jamais le quota d’un autre', async () => {
    const q = new QuotaModeles({ offres: offres({}), compteur: new CompteurDebitMemoire(() => OCT), maintenant: () => OCT });
    for (let i = 0; i < 1000; i++) await q.consommer('t1');
    expect((await q.consommer('t2')).ok).toBe(true);
  });

  it('🔴 sans limite (Pro, Entreprise) : rien n’est écrit, rien n’est refusé, l’état du mois est « sans limite »', async () => {
    let appels = 0;
    const compteur: CompteurDebit = {
      compter: async () => { appels += 1; throw new Error('jamais'); },
      lister: async () => { appels += 1; return []; },
    };
    const q = new QuotaModeles({ offres: offres({ t1: 'pro', t2: 'entreprise' }), compteur, maintenant: () => OCT });
    expect(await q.consommer('t1')).toEqual({ ok: true });
    expect(await q.consommer('t2')).toEqual({ ok: true });
    expect(await q.etatDuMois('t1')).toBeNull();
    expect(appels).toBe(0);
  });

  it('🔴 vigilance 2 : deux envois concurrents pour la dernière place, un seul passe', async () => {
    const q = new QuotaModeles({ offres: offres({}), compteur: new CompteurDebitMemoire(() => OCT), maintenant: () => OCT });
    for (let i = 0; i < 999; i++) await q.consommer('t1');
    const [a, b] = await Promise.all([q.consommer('t1'), q.consommer('t1')]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
  });

  it('🔴 un compteur en panne laisse passer (une limite commerciale ne coupe pas les envois), et le journalise', async () => {
    const journal: string[] = [];
    const compteur: CompteurDebit = {
      compter: async () => { throw new Error('base injoignable'); },
      lister: async () => { throw new Error('base injoignable'); },
    };
    const q = new QuotaModeles({ offres: offres({}), compteur, maintenant: () => OCT, journaliser: (m) => journal.push(m) });
    expect(await q.consommer('t1')).toEqual({ ok: true });
    expect(await q.etatDuMois('t1')).toBeNull();
    expect(journal).toEqual(['quota_modeles_injoignable', 'quota_modeles_injoignable']);
  });
});

describe('creerModelesDuLancement', () => {
  it('sans limite : null, et la campagne n’est même pas comptée', async () => {
    let comptages = 0;
    const f = creerModelesDuLancement({ etatDuMois: async () => null }, async () => { comptages += 1; return 5; });
    expect(await f('t1', 'c1')).toBeNull();
    expect(comptages).toBe(0);
  });

  it('avec limite : la limite, le reste et les modèles de CETTE campagne de CET espace', async () => {
    const vus: string[] = [];
    const f = creerModelesDuLancement({ etatDuMois: async () => ({ max: 1000, reste: 40 }) }, async (c, t) => { vus.push(`${c}|${t}`); return 55; });
    expect(await f('t1', 'c1')).toEqual({ max: 1000, reste: 40, demandes: 55 });
    expect(vus).toEqual(['c1|t1']);
  });
});

/** Les fiches qu'une limite de contacts compte, comme `placesContacts` les rend : l'hypothèse de chaque test, dite. */
const places = (etat: { comptees: number; limite: number | null }) => ({ placesContacts: async () => ({ ...etat }) });
const SOUS_LA_LIMITE = places({ comptees: 42, limite: 100 });

describe('QuotaSuppressions (5 suppressions de contacts par jour en Free, 10 en Solo)', () => {
  it('🔴 en Free, la 6e suppression du jour est refusée, une purge qui dépasserait l’est en entier, le lendemain repart à zéro', async () => {
    let t = OCT;
    const q = new QuotaSuppressions({ offres: offres({}), compteur: new CompteurDebitMemoire(() => t), contacts: SOUS_LA_LIMITE, maintenant: () => t });
    expect(await q.consommer('t1', 3)).toEqual({ ok: true });
    expect(await q.consommer('t1', 3)).toEqual({ ok: false, max: 5 });
    expect(await q.consommer('t1', 2)).toEqual({ ok: true });
    expect(await q.consommer('t1', 1)).toEqual({ ok: false, max: 5 });
    t = OCT + 24 * 3_600_000;
    expect(await q.consommer('t1', 5)).toEqual({ ok: true });
  });

  it('en Solo, dix par jour : la 11e est refusée', async () => {
    const q = new QuotaSuppressions({ offres: offres({ t1: 'solo' }), compteur: new CompteurDebitMemoire(() => OCT), contacts: SOUS_LA_LIMITE, maintenant: () => OCT });
    expect(await q.consommer('t1', 10)).toEqual({ ok: true });
    expect(await q.consommer('t1', 1)).toEqual({ ok: false, max: 10 });
  });

  it('sans limite (Pro) : rien n’est compté, ni les fiches lues', async () => {
    const q = new QuotaSuppressions({
      offres: offres({ t1: 'pro' }), compteur: { compter: async () => { throw new Error('jamais'); }, lister: async () => [] },
      contacts: { placesContacts: async () => { throw new Error('jamais : sans plafond du jour, rien n’est lu'); } }, maintenant: () => OCT,
    });
    expect(await q.consommer('t1', 500)).toEqual({ ok: true });
  });

  /**
   * 🔴 PLUS DE PLAFOND TANT QUE L'ESPACE DÉPASSE SA LIMITE DE CONTACTS (décision de Julien du 2026-10-26) : un espace revenu
   * en Free avec 3 000 contacts ne mettrait pas 580 jours à revenir sous les 100. Rien n'est compté pendant ce temps :
   * revenu à la limite, il a ses cinq suppressions du jour entières.
   */
  it('🔴 au-delà de la limite, 50 suppressions d’un coup passent en Free, sans rien compter ; pile à la limite, le plafond reprend', async () => {
    const etat = { comptees: 3000, limite: 100 as number | null };
    const q = new QuotaSuppressions({ offres: offres({}), compteur: new CompteurDebitMemoire(() => OCT), contacts: places(etat), maintenant: () => OCT });
    expect(await q.consommer('t1', 50)).toEqual({ ok: true });
    expect(await q.consommer('t1', 2850)).toEqual({ ok: true });
    // Pile à la limite : l'espace ne la dépasse plus, les cinq du jour sont là, entières, et la sixième est refusée.
    etat.comptees = 100;
    expect(await q.consommer('t1', 5)).toEqual({ ok: true });
    expect(await q.consommer('t1', 1)).toEqual({ ok: false, max: 5 });
    // Une offre au plafond du jour mais sans limite de contacts n'est jamais « au-delà » : son plafond tient.
    etat.limite = null;
    etat.comptees = 3000;
    expect(await q.consommer('t1', 1)).toEqual({ ok: false, max: 5 });
  });

  it('une lecture des fiches en panne laisse passer et se journalise, comme un compteur qui ne répond pas', async () => {
    const vus: string[] = [];
    const q = new QuotaSuppressions({
      offres: offres({}), compteur: new CompteurDebitMemoire(() => OCT), maintenant: () => OCT,
      contacts: { placesContacts: async () => { throw new Error('base'); } }, journaliser: (m) => { vus.push(m); },
    });
    expect(await q.consommer('t1', 50)).toEqual({ ok: true });
    expect(vus).toEqual(['quota_suppressions_injoignable']);
  });
});

describe('les compteurs de flux d’un COMPTE (lot 2 des comptes)', () => {
  /** P et B : deux numéros du même compte, B ajouté ; `illisible` : une offre sans compte ; tout autre espace est seul. */
  const duCompte: SourceOffres = {
    offreDe: async (t) => ({
      offre: 'base', droits: DROITS.base, retourEnBaseLe: null, agence: null,
      ...(t === 'illisible' ? {} : { compte: { principalId: t === 'B' ? 'P' : t, ajoute: t === 'B' } }),
    }),
  };

  it('🔴 deux numéros du même compte partagent les modèles du mois ; un espace seul garde sa clé, au caractère près', async () => {
    const compteur = new CompteurDebitMemoire(() => OCT);
    const q = new QuotaModeles({ offres: duCompte, compteur, maintenant: () => OCT });
    expect(await q.consommer('P', 600)).toEqual({ ok: true });
    expect(await q.consommer('B', 400)).toEqual({ ok: true });
    expect(await q.consommer('B')).toEqual({ ok: false, max: 1000 });
    expect(await q.consommer('P')).toEqual({ ok: false, max: 1000 });
    expect(await q.etatDuMois('B')).toEqual({ max: 1000, reste: 0 });
    expect(await q.etatDuMois('P')).toEqual({ max: 1000, reste: 0 });
    expect(await q.consommer('S')).toEqual({ ok: true });
    expect(await q.consommer('illisible')).toEqual({ ok: true });
    const cles = (await compteur.lister('offre.modeles|', 40 * 86_400_000)).map((l) => l.cle).sort();
    expect(cles).toEqual(['offre.modeles|P|2026-10', 'offre.modeles|S|2026-10', 'offre.modeles|illisible|2026-10']);
  });

  it('l’état du mois lit l’horloge UNE fois : la clé et les bornes sont celles du même mois (relecture du lot 2)', async () => {
    let lectures = 0;
    const q = new QuotaModeles({ offres: duCompte, compteur: new CompteurDebitMemoire(() => OCT), maintenant: () => { lectures += 1; return OCT; } });
    await q.etatDuMois('P');
    expect(lectures).toBe(1);
  });

  it('🔴 et les suppressions du jour', async () => {
    const compteur = new CompteurDebitMemoire(() => OCT);
    const q = new QuotaSuppressions({ offres: duCompte, compteur, contacts: SOUS_LA_LIMITE, maintenant: () => OCT });
    expect(await q.consommer('P', 3)).toEqual({ ok: true });
    expect(await q.consommer('B', 2)).toEqual({ ok: true });
    expect(await q.consommer('B', 1)).toEqual({ ok: false, max: 5 });
    expect(await q.consommer('S', 1)).toEqual({ ok: true });
    const cles = (await compteur.lister('offre.suppressions|', 2 * 86_400_000)).map((l) => l.cle).sort();
    expect(cles).toEqual(['offre.suppressions|P|2026-10-15', 'offre.suppressions|S|2026-10-15']);
  });
});
