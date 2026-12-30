import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { FastifyReply } from 'fastify';
import { CompteurDebitMemoire } from '../src/db/debit.memoire';
import type { CompteurDebit } from '../src/db/debit';
import { FENETRE_HEURE_MS, PlafondEspace, SANS_REGLAGE, type PlafondsAppelsParDefaut, type ReglagePlafondApi } from '../src/auth/plafond-espace';
import { GARDER_HEURE_MS, PREFIXE_APPELS, PREFIXE_HEURES_D_APPELS, PREFIXE_JOURS_D_APPELS, comptageDuJour } from '../src/auth/plafond-jour';
import { PREFIXE_MOIS_D_APPELS, comptageDuMois } from '../src/auth/plafond-mois';
import { DROITS, appelsHorsVente, type Offre } from '../src/offres/offres';
import type { OffreEspace } from '../src/offres/offre.pg';
import { PERIODE_BALAYAGE_APPELS_MS, SEUIL_HEURE_A_LIRE, SEUIL_JOUR_A_LIRE, SEUIL_MOIS_A_LIRE, balayerAppels, type DepsAppels } from '../src/emails-produit/appels';
import type { Emission } from '../src/emails-produit/emission';
import { modeleDe } from '../src/emails-produit/catalogue';
import { rendre } from '../src/emails-produit/rendu';
import { TACHES_PAR_ROLE } from '../src/worker/roles';
import { plafondGlobalEteint } from './aide/plafonds';

/**
 * LES E-MAILS DES PLAFONDS D'APPELS (décisions de Julien du 2026-12-27) : dès qu'un espace Free ou Solo bute sur son plafond
 * du jour ou de l'heure, un e-mail le dit avec la formule suivante.
 *
 * 🔴 CE QUE CE FICHIER TIENT : l'heure atteinte envoie UN e-mail par jour, même sur plusieurs heures pleines et à travers
 * plusieurs passages ; le jour atteint envoie chaque jour ; 80 % reste une fois par mois ; rien ne part pour un espace
 * neuf, une agence, un Pro, avant la date d'application ni quand le levier d'urgence est tiré ; le Telegram suit la
 * réservation ; et les sept textes ne nomment que la formule payante.
 */

/** Mercredi 30 décembre 2026, midi à Paris (UTC+1) : les plafonds de la Free et du Solo s'appliquent depuis la veille. */
const MIDI_30 = Date.UTC(2026, 11, 30, 11, 0, 0);
const JOUR_MS = 86_400_000;
const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const VIEUX = new Date(Date.UTC(2026, 0, 1));
const DEFAUTS: PlafondsAppelsParDefaut = { minute: 5_000_000, heure: 777_000 };
const PAGE = 'https://c/offre';

function horloge(depart: number) {
  let t = depart;
  return { now: () => t, avancer: (ms: number) => { t += ms; } };
}

/** L'offre d'un espace telle que le worker la lit : ses droits (la règle des agences appliquée), sa création. */
function offreDe(offre: Offre, o: { creeLe?: Date; agence?: boolean } = {}): OffreEspace {
  const limites = o.agence ? { ...DROITS[offre].limites, ...appelsHorsVente(DROITS[offre].limites) } : DROITS[offre].limites;
  return {
    offre, droits: { ...DROITS[offre], limites }, retourEnBaseLe: null, creeLe: o.creeLe ?? VIEUX,
    agence: o.agence ? { role: 'agence', suspendue: false, supportPrioritaire: false } : null,
  } as OffreEspace;
}

/** Un banc : un compteur à horloge, des offres, un émetteur qui réserve une fois par (modèle, espace, occasion), nos Telegram. */
function banc(o: { depart?: number; offres?: Record<string, OffreEspace>; reglage?: ReglagePlafondApi; defauts?: PlafondsAppelsParDefaut } = {}) {
  const h = horloge(o.depart ?? MIDI_30);
  const compteur = new CompteurDebitMemoire(h.now);
  const emissions: Emission[] = [];
  const reservees: string[] = [];
  const telegrams: string[] = [];
  const offresLues: string[] = [];
  const prefixes: string[] = [];
  const offres = o.offres ?? {};
  const d: DepsAppels = {
    compteur: { lister: (p, depuis) => { prefixes.push(p); return compteur.lister(p, depuis); } },
    offres: { offreDe: async (t) => { offresLues.push(t); return offres[t] ?? offreDe('base'); } },
    reglage: async () => o.reglage ?? SANS_REGLAGE,
    defauts: o.defauts ?? DEFAUTS,
    emettre: async (e) => {
      emissions.push(e);
      const k = `${e.cle}|${e.tenantId}|${e.occasion}`;
      if (reservees.includes(k)) return { destinataires: 1, reserves: 0 };
      reservees.push(k);
      return { destinataires: 1, reserves: 1 };
    },
    alerterEquipe: async (t) => { telegrams.push(t); },
    pageOffre: PAGE,
    maintenant: h.now,
  };
  /** Pose `n` appels dans le jour de l'espace, sous la clé que le plafond écrit. */
  const jour = (t: string, n: number) => compteur.compter([{ ...comptageDuJour(PREFIXE_APPELS, t, h.now()).comptage, pas: n }]);
  /** Pose `n` appels dans l'heure en cours de l'espace, sous la clé que le plafond écrit. */
  const heure = (t: string, n: number) => compteur.compter([{ cle: `${PREFIXE_HEURES_D_APPELS}${t}`, dureeMs: FENETRE_HEURE_MS, max: null, pas: n, garderMs: GARDER_HEURE_MS }]);
  /** Pose `n` appels dans le mois de l'espace, sous la clé que le plafond écrit. */
  const mois = (t: string, n: number) => compteur.compter([{ ...comptageDuMois(t, h.now()), pas: n }]);
  return { d, h, compteur, emissions, reservees, telegrams, offresLues, prefixes, jour, heure, mois };
}

function fauxReply(): FastifyReply {
  const reply = { code() { return reply; }, header() { return reply; }, async send() { return reply; } };
  return reply as unknown as FastifyReply;
}

describe('l’heure atteinte', () => {
  it('🔴 UN e-mail par jour, même sur plusieurs heures pleines et à travers plusieurs passages du balayage', async () => {
    const b = banc();
    await b.heure(A, 100);
    await balayerAppels(b.d);
    expect(b.emissions).toEqual([{
      cle: 'limite_appels_heure', tenantId: A, occasion: 'jour:2026-12-30', a: 'admins',
      valeurs: { limite_heure: '100', limite_heure_solo: '250', limite_jour_solo: '5\u202f000', limite_heure_pro: '1\u202f000', lien_offre: PAGE },
    }]);
    // Cinq minutes plus tard, puis à l'heure suivante elle aussi pleine, puis encore une : rien de neuf n'est réservé.
    b.h.avancer(PERIODE_BALAYAGE_APPELS_MS);
    await balayerAppels(b.d);
    for (let i = 0; i < 3; i += 1) {
      b.h.avancer(FENETRE_HEURE_MS);
      await b.heure(A, 100);
      await balayerAppels(b.d);
    }
    expect(b.reservees).toEqual([`limite_appels_heure|${A}|jour:2026-12-30`]);
    expect(b.emissions.every((e) => e.occasion === 'jour:2026-12-30')).toBe(true);
    // Le lendemain, une heure pleine : un nouvel e-mail, celui de ce jour-là.
    b.h.avancer(JOUR_MS);
    await b.heure(A, 100);
    await balayerAppels(b.d);
    expect(b.reservees).toEqual([`limite_appels_heure|${A}|jour:2026-12-30`, `limite_appels_heure|${A}|jour:2026-12-31`]);
  });

  it('🔴 nous sommes prévenus à la RÉSERVATION seulement : un Telegram par espace et par jour', async () => {
    const b = banc();
    await b.heure(A, 100);
    await balayerAppels(b.d);
    await balayerAppels(b.d);
    b.h.avancer(FENETRE_HEURE_MS);
    await b.heure(A, 100);
    await balayerAppels(b.d);
    expect(b.telegrams).toHaveLength(1);
    expect(b.telegrams[0]).toMatch(new RegExp(`l'espace ${A} \\(Free\\) a atteint son plafond de 100 appels par heure`));
  });

  it('🔴 écrite par le VRAI plafond : 100 appels passent, le 101e est refusé, et l’e-mail part', async () => {
    const b = banc();
    const p = new PlafondEspace(DEFAUTS, { reglage: async () => SANS_REGLAGE }, b.compteur, plafondGlobalEteint(), {
      limitesApi: async () => ({ ...DROITS.base.limites, appelsMinute: null, creeLe: VIEUX }),
    }, b.h.now);
    for (let i = 0; i < 100; i += 1) expect(await p.consommer(A, fauxReply(), 'appel')).toBe(true);
    await balayerAppels(b.d);
    // À 100 sur 100, l'heure est pleine : le plafond refuse le suivant, et c'est cela que l'e-mail annonce.
    expect(await p.consommer(A, fauxReply(), 'appel')).toBe(false);
    expect(b.reservees).toEqual([`limite_appels_heure|${A}|jour:2026-12-30`]);
  });

  it('99 appels sur l’heure : rien ; l’heure d’avant, pleine, est encore vue au passage suivant', async () => {
    const b = banc();
    await b.heure(A, 99);
    await balayerAppels(b.d);
    expect(b.emissions).toEqual([]);
    await b.heure(A, 1);
    // Le balayage passe juste après le changement d'heure : l'heure pleine est celle d'avant.
    b.h.avancer(FENETRE_HEURE_MS + 60_000);
    await balayerAppels(b.d);
    expect(b.reservees).toEqual([`limite_appels_heure|${A}|jour:2026-12-30`]);
  });

  it('🔴 le Solo a son texte, qui propose le Pro : 250 atteints, les 1 000 du Pro', async () => {
    const b = banc({ offres: { [A]: offreDe('solo') } });
    await b.heure(A, 249);
    await balayerAppels(b.d);
    expect(b.emissions).toEqual([]);
    await b.heure(A, 1);
    await balayerAppels(b.d);
    expect(b.emissions).toEqual([{
      cle: 'limite_appels_solo_heure', tenantId: A, occasion: 'jour:2026-12-30', a: 'admins',
      valeurs: { limite_heure: '250', limite_heure_pro: '1\u202f000', lien_offre: PAGE },
    }]);
    expect(b.telegrams[0]).toContain('(Solo) a atteint son plafond de 250 appels par heure');
  });
});

describe('le jour atteint, et ses 80 %', () => {
  it('🔴 le jour atteint envoie CHAQUE jour où il l’est, une fois ; un lendemain calme n’envoie rien', async () => {
    const b = banc();
    await b.jour(A, 1000);
    await balayerAppels(b.d);
    await balayerAppels(b.d);
    expect(b.emissions[0]).toEqual({
      cle: 'limite_appels_100', tenantId: A, occasion: 'jour:2026-12-30', a: 'admins',
      valeurs: { limite: '1\u202f000', limite_solo: '5\u202f000', limite_heure_pro: '1\u202f000', lien_offre: PAGE },
    });
    expect(b.reservees).toEqual([`limite_appels_100|${A}|jour:2026-12-30`]);
    expect(b.telegrams).toHaveLength(1);
    expect(b.telegrams[0]).toContain('(Free) a atteint son plafond de 1000 appels par jour');
    // Le lendemain, dix appels : la ligne d'hier, encore gardée, ne compte pas pour aujourd'hui.
    b.h.avancer(JOUR_MS);
    await b.jour(A, 10);
    await balayerAppels(b.d);
    expect(b.reservees).toHaveLength(1);
    // Puis le plafond atteint de nouveau, et dépassé (le compte monte sur les appels refusés) : l'e-mail de ce jour-là.
    await b.jour(A, 1365);
    await balayerAppels(b.d);
    expect(b.reservees).toEqual([`limite_appels_100|${A}|jour:2026-12-30`, `limite_appels_100|${A}|jour:2026-12-31`]);
    expect(b.telegrams).toHaveLength(2);
  });

  it('🔴 80 % reste une fois par MOIS, sans Telegram ; à 100 %, seul le plafond atteint part', async () => {
    const b = banc();
    await b.jour(A, 799);
    await balayerAppels(b.d);
    expect(b.emissions).toEqual([]);
    await b.jour(A, 1);
    await balayerAppels(b.d);
    expect(b.emissions).toEqual([{
      cle: 'limite_appels_80', tenantId: A, occasion: 'mois:2026-12', a: 'admins',
      valeurs: { limite: '1\u202f000', limite_solo: '5\u202f000', limite_heure_pro: '1\u202f000', lien_offre: PAGE },
    }]);
    // Le lendemain, 80 % de nouveau : même mois, rien de neuf.
    b.h.avancer(JOUR_MS);
    await b.jour(A, 850);
    await balayerAppels(b.d);
    expect(b.reservees).toEqual([`limite_appels_80|${A}|mois:2026-12`]);
    expect(b.telegrams).toEqual([]);
    // En janvier, le mois a changé : il repart.
    b.h.avancer(2 * JOUR_MS);
    await b.jour(A, 800);
    await balayerAppels(b.d);
    expect(b.reservees).toEqual([`limite_appels_80|${A}|mois:2026-12`, `limite_appels_80|${A}|mois:2027-01`]);
    // Le plafond atteint le même jour : l'e-mail du jour atteint, pas un second « 80 % ».
    await b.jour(A, 200);
    await balayerAppels(b.d);
    expect(b.reservees.at(-1)).toBe(`limite_appels_100|${A}|jour:2027-01-02`);
  });

  it('🔴 le Solo : ses 5 000 atteints, avec son texte qui propose le Pro', async () => {
    const b = banc({ offres: { [A]: offreDe('solo') } });
    await b.jour(A, 5000);
    await balayerAppels(b.d);
    expect(b.emissions).toEqual([{ cle: 'limite_appels_solo_100', tenantId: A, occasion: 'jour:2026-12-30', a: 'admins', valeurs: { limite: '5\u202f000', limite_heure_pro: '1\u202f000', lien_offre: PAGE } }]);
  });
});

describe('le MOIS (décision du 2026-12-30)', () => {
  const JANVIER = Date.UTC(2027, 0, 10, 11, 0, 0);

  it('🔴 80 % puis atteint : un e-mail chacun par mois, le Telegram au second seulement, et tout repart au mois suivant', async () => {
    const b = banc({ depart: JANVIER });
    await b.mois(A, 7_999);
    await balayerAppels(b.d);
    expect(b.emissions).toEqual([]);
    await b.mois(A, 1);
    await balayerAppels(b.d);
    const valeurs = { limite_mois: '10\u202f000', limite_mois_solo: '50\u202f000', limite_heure_pro: '1\u202f000', lien_offre: PAGE };
    expect(b.emissions).toEqual([{ cle: 'limite_appels_mois_80', tenantId: A, occasion: 'mois:2027-01', a: 'admins', valeurs }]);
    expect(b.telegrams).toEqual([]);
    await b.mois(A, 2_400);
    await balayerAppels(b.d);
    await balayerAppels(b.d);
    expect(b.reservees).toEqual([`limite_appels_mois_80|${A}|mois:2027-01`, `limite_appels_mois_100|${A}|mois:2027-01`]);
    expect(b.emissions[1]).toMatchObject({ cle: 'limite_appels_mois_100', valeurs });
    expect(b.telegrams).toHaveLength(1);
    expect(b.telegrams[0]).toContain('(Free) a atteint son plafond de 10000 appels par mois');
    // Février : la ligne de janvier, encore gardée, ne compte plus.
    b.h.avancer(25 * JOUR_MS);
    await b.mois(A, 10);
    await balayerAppels(b.d);
    expect(b.reservees).toHaveLength(2);
    await b.mois(A, 9_990);
    await balayerAppels(b.d);
    expect(b.reservees.at(-1)).toBe(`limite_appels_mois_100|${A}|mois:2027-02`);
  });

  it('🔴 le mois atteint fait taire le jour et l’heure : « jusqu’à minuit » serait faux ; à 80 % du mois, ils partent encore', async () => {
    const b = banc({ depart: JANVIER });
    await b.mois(A, 10_000);
    await b.jour(A, 1_000);
    await b.heure(A, 100);
    await b.mois(B, 8_500);
    await b.jour(B, 1_000);
    await balayerAppels(b.d);
    expect(b.reservees.sort()).toEqual([
      `limite_appels_100|${B}|jour:2027-01-10`, `limite_appels_mois_100|${A}|mois:2027-01`, `limite_appels_mois_80|${B}|mois:2027-01`,
    ]);
  });

  it('🔴 le Solo : ses 50 000, avec son texte qui propose le Pro', async () => {
    const b = banc({ depart: JANVIER, offres: { [A]: offreDe('solo'), [B]: offreDe('solo') } });
    await b.mois(A, 50_000);
    await b.mois(B, 40_000);
    await balayerAppels(b.d);
    const valeurs = { limite_mois: '50\u202f000', limite_heure_pro: '1\u202f000', lien_offre: PAGE };
    expect(b.emissions.map((e) => [e.tenantId, e.cle, e.valeurs]).sort()).toEqual([[A, 'limite_appels_mois_solo_100', valeurs], [B, 'limite_appels_mois_solo_80', valeurs]]);
  });

  it('🔴 rien avant le 1er janvier 2027, rien pour un Pro ni une agence, rien avec le levier d’urgence', async () => {
    const avant = banc();
    await avant.mois(A, 20_000);
    await balayerAppels(avant.d);
    expect(avant.emissions).toEqual([]);
    const libres = banc({ depart: JANVIER, offres: { [A]: offreDe('pro'), [B]: offreDe('base', { agence: true }) } });
    await libres.mois(A, 60_000);
    await libres.mois(B, 60_000);
    await balayerAppels(libres.d);
    expect(libres.emissions).toEqual([]);
    const eteint = banc({ depart: JANVIER, defauts: { ...DEFAUTS, jour: 0 } });
    await eteint.mois(A, 10_000);
    expect(await balayerAppels(eteint.d)).toBe(0);
  });
});

describe('ceux qui ne reçoivent rien', () => {
  it('🔴 un espace de moins de 24 heures : 500 par heure, même atteints, ne sont pas « les 100 de la Free »', async () => {
    const b = banc({ offres: { [A]: offreDe('base', { creeLe: new Date(MIDI_30 - 2 * FENETRE_HEURE_MS) }) } });
    await b.heure(A, 500);
    await balayerAppels(b.d);
    expect(b.emissions).toEqual([]);
  });

  it('🔴 une heure se juge au plafond de CE moment-là : 180 appels dans la 24e heure d’un espace, lus après sa 24e heure', async () => {
    // Créé il y a 23 h 30 : l'heure en cours est encore à 500. Une heure plus tard, l'espace est à 100, mais cette heure-là non.
    const b = banc({ offres: { [A]: offreDe('base', { creeLe: new Date(MIDI_30 - 23.5 * FENETRE_HEURE_MS) }) } });
    await b.heure(A, 180);
    b.h.avancer(FENETRE_HEURE_MS + 60_000);
    await balayerAppels(b.d);
    expect(b.emissions).toEqual([]);
  });

  it('🔴 une agence, un Pro : ni jour ni heure, même très au-dessus des nombres de la Free', async () => {
    const b = banc({ offres: { [A]: offreDe('base', { agence: true }), [B]: offreDe('pro') } });
    await b.heure(A, 500);
    await b.jour(A, 9000);
    await b.heure(B, 1000);
    await b.jour(B, 20000);
    await balayerAppels(b.d);
    expect(b.emissions).toEqual([]);
    expect(b.telegrams).toEqual([]);
    // Leur offre a bien été lue : c'est elle, pas le filtre des comptes, qui les écarte.
    expect(b.offresLues.sort()).toEqual([A, B]);
  });

  it('🔴 avant la date d’application : 1 400 appels dans le jour et 300 sur l’heure n’envoient rien', async () => {
    const b = banc({ depart: Date.UTC(2026, 11, 27, 11, 0, 0) });
    await b.heure(A, 300);
    await b.jour(A, 1400);
    await balayerAppels(b.d);
    expect(b.emissions).toEqual([]);
  });

  it('🔴 le levier d’urgence tiré : le balayage ne lit rien et n’envoie rien', async () => {
    const b = banc({ defauts: { ...DEFAUTS, jour: 0 } });
    await b.heure(A, 100);
    await b.jour(A, 1000);
    expect(await balayerAppels(b.d)).toBe(0);
    expect(b.prefixes).toEqual([]);
    expect(b.emissions).toEqual([]);
  });

  it('🔴 une heure réglée dans /ops n’est pas celle de la grille : son plafond atteint n’envoie pas « les 100 de la Free »', async () => {
    const b = banc({ reglage: { ...SANS_REGLAGE, heure: 100 } });
    await b.heure(A, 100);
    await balayerAppels(b.d);
    expect(b.emissions).toEqual([]);
  });
});

describe('ce que le balayage lit', () => {
  it('🔴 TROIS lectures du compteur pour tous les espaces, et l’offre des seuls espaces qui approchent un seuil', async () => {
    const b = banc();
    await b.jour(A, SEUIL_JOUR_A_LIRE - 1);
    await b.heure(A, SEUIL_HEURE_A_LIRE - 1);
    await b.mois(A, SEUIL_MOIS_A_LIRE - 1);
    await b.jour(B, SEUIL_JOUR_A_LIRE);
    expect(await balayerAppels(b.d)).toBe(1);
    expect(b.prefixes.sort()).toEqual([PREFIXE_HEURES_D_APPELS, PREFIXE_JOURS_D_APPELS, PREFIXE_MOIS_D_APPELS].sort());
    expect(b.offresLues).toEqual([B]);
    expect([SEUIL_MOIS_A_LIRE, SEUIL_JOUR_A_LIRE, SEUIL_HEURE_A_LIRE]).toEqual([8000, 800, 100]);
  });

  it('un espace en échec n’arrête pas les autres ; un compteur muet LÈVE, pour que la tâche le dise', async () => {
    const b = banc();
    await b.jour(A, 1000);
    await b.jour(B, 1000);
    const lire = b.d.offres.offreDe;
    b.d.offres = { offreDe: async (t) => { if (t === A) throw new Error('base indisponible'); return lire(t); } };
    await balayerAppels(b.d);
    expect(b.reservees).toEqual([`limite_appels_100|${B}|jour:2026-12-30`]);
    b.d.compteur = { lister: async () => { throw new Error('compteur muet'); } };
    await expect(balayerAppels(b.d)).rejects.toThrow('compteur muet');
  });

  it('🔴 le balayage des limites ne lit plus les appels (ils partiraient deux fois), et la tâche est déclarée au rôle principal', () => {
    const alertes = readFileSync(resolve(__dirname, '../src/emails-produit/alertes.ts'), 'utf8');
    expect(alertes).not.toMatch(/limite_appels|appelsDuJour/);
    const worker = readFileSync(resolve(__dirname, '../src/worker.ts'), 'utf8');
    expect(worker).toContain("taches.programmer('emails-produit-appels', PERIODE_BALAYAGE_APPELS_MS, () => balayerAppels({");
    expect(TACHES_PAR_ROLE['emails-produit-appels']).toBe('principal');
    expect(PERIODE_BALAYAGE_APPELS_MS).toBe(5 * 60_000);
  });
});

describe('ce que le balayage passe à chaque modèle', () => {
  it('🔴 le jour atteint, puis l’heure remplie par les réessais : seul l’e-mail du jour part, jamais « jusqu’à l’heure suivante »', async () => {
    const b = banc();
    // Le matin, une heure pleine alors que le jour ne l'est pas : l'e-mail de l'heure dit vrai, il part.
    await b.jour(A, 300);
    await b.heure(A, 100);
    await balayerAppels(b.d);
    expect(b.reservees).toEqual([`limite_appels_heure|${A}|jour:2026-12-30`]);
    // Le lendemain : le jour est atteint, et les réessais que son refus n'arrête pas remplissent l'heure dans le même passage.
    b.h.avancer(JOUR_MS);
    await b.jour(A, 1000);
    await b.heure(A, 100);
    await balayerAppels(b.d);
    b.h.avancer(FENETRE_HEURE_MS);
    await b.heure(A, 100);
    await balayerAppels(b.d);
    expect(b.reservees).toEqual([`limite_appels_heure|${A}|jour:2026-12-30`, `limite_appels_100|${A}|jour:2026-12-31`]);
    expect(b.emissions.filter((e) => e.occasion === 'jour:2026-12-31').every((e) => e.cle === 'limite_appels_100')).toBe(true);
    expect(b.telegrams.filter((t) => t.includes('heure suivante'))).toHaveLength(1);
  });

  it('🔴 chaque variable du modèle, sauf l’espace et les prix (lus dans la grille, à la devise de l’espace) : rien ne reste entre accolades', async () => {
    for (const [offre, n] of [['base', { j: 1000, h: 100 }], ['solo', { j: 5000, h: 250 }]] as const) {
      // Trois espaces, un par modèle : le jour atteint (A), 80 % du jour (B), l'heure atteinte un jour qui ne l'est pas (C).
      const b = banc({ offres: { [A]: offreDe(offre), [B]: offreDe(offre), [C]: offreDe(offre) } });
      await b.jour(A, n.j);
      await b.heure(C, n.h);
      await b.jour(B, Math.ceil(n.j * 0.8));
      await balayerAppels(b.d);
      expect(b.emissions.map((e) => e.cle).sort()).toHaveLength(3);
      for (const e of b.emissions) {
        const m = modeleDe(e.cle)!;
        const attendues = Object.entries(m.variables).filter(([, v]) => !v.prix).map(([k]) => k).sort();
        expect(Object.keys(e.valeurs).sort(), e.cle).toEqual(attendues);
        for (const l of ['fr', 'en'] as const) expect(JSON.stringify(rendre(m, m.textes[l], { espace: 'A', ...e.valeurs }, l)), `${e.cle} ${l}`).not.toMatch(/\{\{|\}\}/);
      }
    }
  });
});

describe('les sept textes des plafonds d’appels', () => {
  const valeurs = {
    espace: 'A', date: '2026-12-29T10:00:00.000Z', limite: '1 000', limite_solo: '5 000', limite_heure: '100', limite_jour: '1 000',
    limite_heure_solo: '250', limite_jour_solo: '5 000', limite_heure_pro: '1 000', prix_solo: '15 €', prix_pro: '49 €', lien_offre: PAGE,
  };
  const CLES = [
    'annonce_plafond_appels', 'limite_appels_80', 'limite_appels_100', 'limite_appels_solo_80', 'limite_appels_solo_100',
    'limite_appels_heure', 'limite_appels_solo_heure',
  ] as const;

  it('🔴 la limite, quand elle repart, la formule suivante et son bouton, et AUCUN moyen de rester gratuit', () => {
    for (const cle of CLES) {
      const m = modeleDe(cle)!;
      expect(m.categorie, cle).toBe('service');
      for (const l of ['fr', 'en'] as const) {
        const texte = JSON.stringify(rendre(m, m.textes[l], valeurs, l));
        expect(texte, `${cle} ${l}`).not.toMatch(/webhook|relis|relire|re-read|polling|poll |moins souvent|less often|écrivez-nous|contact us|continuent|keep arriving/i);
        expect(texte, `${cle} ${l}`).toMatch(cle.endsWith('heure') ? /l’heure suivante|the next hour/ : /minuit, heure de Paris|midnight, Paris time/);
        expect(texte, `${cle} ${l}`).not.toMatch(/\{\{|\}\}/);
        expect(texte, `${cle} ${l}`).toContain(PAGE);
        expect(texte, `${cle} ${l}`).toMatch(cle.includes('solo') ? /Pro/ : /Solo/);
        // Le Pro est dit partout (décision de Julien du 2026-12-27) : sa limite par heure et son prix, lus dans la grille.
        expect(texte, `${cle} ${l}`).toMatch(l === 'fr' ? /L’offre Pro en permet 1 000 par heure, sans plafond par jour, pour 49\s€ HT par mois\./ : /The Pro plan allows 1 000 an hour, with no daily limit, for €49 excl\. VAT a month\./);
        if (cle.includes('solo')) expect(texte, `${cle} ${l}`).not.toMatch(/Free/);
      }
      expect(m.textes.fr.bouton?.libelle, cle).toBe(cle.includes('solo') ? 'Voir les offres' : 'Passer en Solo');
    }
  });

  it('🔴 l’annonce n’est plus individualisée : ni les appels de l’espace, ni son nom, les deux variables retirées', () => {
    const m = modeleDe('annonce_plafond_appels')!;
    expect(Object.keys(m.variables).sort()).toEqual(['date', 'lien_offre', 'limite_heure', 'limite_heure_pro', 'limite_heure_solo', 'limite_jour', 'limite_jour_solo', 'prix_pro', 'prix_solo']);
    const annonce = rendre(m, m.textes.fr, valeurs, 'fr');
    expect(annonce.sujet).toBe('À partir du 29 décembre 2026, 100 appels par heure et 1 000 par jour en offre Free');
    expect(annonce.text).toContain('À partir du 29 décembre 2026, l’offre Free permet 100 appels à notre API par heure et 1 000 par jour. Au-delà, les appels seront refusés jusqu’à l’heure suivante, ou jusqu’à minuit, heure de Paris.');
    expect(annonce.text).toMatch(/Pour continuer sans interruption, la formule Solo permet 250 appels par heure et 5 000 par jour, pour 15\s€ HT par mois\. L’offre Pro en permet 1 000 par heure, sans plafond par jour, pour 49\s€ HT par mois\./);
    for (const l of ['fr', 'en'] as const) expect(JSON.stringify(m.textes[l])).not.toMatch(/appels_heure|appels_jour|\{\{espace\}\}/);
  });

  it('🔴 les textes de l’heure, mot pour mot, et les variables de chaque modèle', () => {
    const free = rendre(modeleDe('limite_appels_heure')!, modeleDe('limite_appels_heure')!.textes.fr, valeurs, 'fr');
    expect(free.sujet).toBe('Votre espace a atteint sa limite d’appels de l’heure');
    expect(free.text).toContain('L’espace A a atteint les 100 appels à l’API que l’offre Free permet par heure. Les appels sont refusés jusqu’à l’heure suivante.');
    expect(free.text).toMatch(/La formule Solo en permet 250 par heure et 5 000 par jour, pour 15\s€ HT par mois\. L’offre Pro en permet 1 000 par heure, sans plafond par jour, pour 49\s€ HT par mois\./);
    const solo = rendre(modeleDe('limite_appels_solo_heure')!, modeleDe('limite_appels_solo_heure')!.textes.fr, { ...valeurs, limite_heure: '250' }, 'fr');
    expect(solo.text).toContain('L’espace A a atteint les 250 appels à l’API que la formule Solo permet par heure. Les appels sont refusés jusqu’à l’heure suivante.');
    expect(solo.text).toMatch(/L’offre Pro en permet 1 000 par heure, sans plafond par jour, pour 49\s€ HT par mois\./);
    // Le jour atteint et ses 80 %, Free puis Solo : la phrase du Solo puis celle du Pro, ou celle du Pro seule.
    const jour = rendre(modeleDe('limite_appels_100')!, modeleDe('limite_appels_100')!.textes.fr, valeurs, 'fr');
    expect(jour.text).toMatch(/La formule Solo en permet 5 000 par jour, pour 15\s€ HT par mois\. L’offre Pro en permet 1 000 par heure, sans plafond par jour, pour 49\s€ HT par mois\./);
    const jourSolo = rendre(modeleDe('limite_appels_solo_100')!, modeleDe('limite_appels_solo_100')!.textes.fr, { ...valeurs, limite: '5 000' }, 'fr');
    expect(jourSolo.text).toMatch(/Les appels sont refusés jusqu’à minuit, heure de Paris\.\n\nL’offre Pro en permet 1 000 par heure, sans plafond par jour, pour 49\s€ HT par mois\./);
    const variables = (cle: (typeof CLES)[number]) => Object.keys(modeleDe(cle)!.variables).sort();
    expect(variables('limite_appels_heure')).toEqual(['lien_offre', 'limite_heure', 'limite_heure_pro', 'limite_heure_solo', 'limite_jour_solo', 'prix_pro', 'prix_solo']);
    expect(variables('limite_appels_solo_heure')).toEqual(['lien_offre', 'limite_heure', 'limite_heure_pro', 'prix_pro']);
    for (const cle of ['limite_appels_80', 'limite_appels_100'] as const) expect(variables(cle), cle).toEqual(['lien_offre', 'limite', 'limite_heure_pro', 'limite_solo', 'prix_pro', 'prix_solo']);
    for (const cle of ['limite_appels_solo_80', 'limite_appels_solo_100'] as const) expect(variables(cle), cle).toEqual(['lien_offre', 'limite', 'limite_heure_pro', 'prix_pro']);
  });
});

describe('les cinq textes du plafond du MOIS', () => {
  const valeurs = {
    espace: 'A', date: '2027-01-01T10:00:00.000Z', limite_mois: '10 000', limite_mois_solo: '50 000', limite_heure_pro: '1 000', prix_solo: '15 €', prix_pro: '49 €', lien_offre: PAGE,
  };
  const CLES = ['annonce_plafond_appels_mois', 'limite_appels_mois_80', 'limite_appels_mois_100', 'limite_appels_mois_solo_80', 'limite_appels_mois_solo_100'] as const;

  it('🔴 la limite, le 1er du mois, la formule suivante et son bouton, et AUCUN moyen de rester gratuit', () => {
    for (const cle of CLES) {
      const m = modeleDe(cle)!;
      const solo = cle.includes('solo');
      expect(m.categorie, cle).toBe('service');
      for (const l of ['fr', 'en'] as const) {
        const texte = JSON.stringify(rendre(m, m.textes[l], valeurs, l));
        expect(texte, `${cle} ${l}`).not.toMatch(/webhook|relis|relire|re-read|polling|poll |moins souvent|less often|écrivez-nous|contact us|continuent|keep arriving|minuit|midnight/i);
        expect(texte, `${cle} ${l}`).toMatch(/1er du mois (prochain|suivant)|1st of (next|the following) month/);
        expect(texte, `${cle} ${l}`).not.toMatch(/\{\{|\}\}/);
        expect(texte, `${cle} ${l}`).toContain(PAGE);
        expect(texte, `${cle} ${l}`).toMatch(l === 'fr' ? /L’offre Pro en permet 1 000 par heure, sans plafond par jour ni par mois, pour 49\s€ HT par mois\./ : /The Pro plan allows 1 000 an hour, with no daily or monthly limit, for €49 excl\. VAT a month\./);
        if (solo) expect(texte, `${cle} ${l}`).not.toMatch(/Free/);
        else expect(texte, `${cle} ${l}`).toMatch(/Solo/);
      }
      expect(m.textes.fr.bouton?.libelle, cle).toBe(solo ? 'Voir les offres' : 'Passer en Solo');
    }
  });

  it('🔴 l’annonce, mot pour mot', () => {
    const m = modeleDe('annonce_plafond_appels_mois')!;
    const r = rendre(m, m.textes.fr, valeurs, 'fr');
    expect(r.sujet).toBe('À partir du 1er janvier 2027, 10 000 appels par mois en offre Free');
    expect(r.text).toContain('l’offre Free permet 10 000 appels à notre API par mois. Au-delà, les appels seront refusés jusqu’au 1er du mois suivant. Les limites par heure et par jour ne changent pas.');
    expect(r.text).toMatch(/Pour continuer sans interruption, la formule Solo permet 50 000 appels par mois, pour 15\s€ HT par mois\. L’offre Pro en permet 1 000 par heure/);
  });

  it('🔴 le balayage passe à chaque modèle toutes ses variables, sauf les prix', async () => {
    for (const [offre, plein] of [['base', 10_000], ['solo', 50_000]] as const) {
      const b = banc({ depart: Date.UTC(2027, 0, 10, 11, 0, 0), offres: { [A]: offreDe(offre), [B]: offreDe(offre) } });
      await b.mois(A, plein);
      await b.mois(B, plein * 0.8);
      await balayerAppels(b.d);
      expect(b.emissions).toHaveLength(2);
      for (const e of b.emissions) {
        const m = modeleDe(e.cle)!;
        expect(Object.keys(e.valeurs).sort(), e.cle).toEqual(Object.entries(m.variables).filter(([, v]) => !v.prix).map(([k]) => k).sort());
      }
    }
  });
});
