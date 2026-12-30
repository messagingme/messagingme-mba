import { describe, it, expect } from 'vitest';
import type { FastifyReply } from 'fastify';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { accesOps, EXPLOITANT, SECRET_OPS } from './acces-ops';
import { signSession } from '../src/auth/token';
import { CompteurDebitMemoire } from '../src/db/debit.memoire';
import type { CompteurDebit, LigneCompteur } from '../src/db/debit';
import {
  FENETRE_HEURE_MS, PlafondEspace, SANS_LIMITE_D_OFFRE, SANS_REGLAGE, plafondsDAppelsEffectifs, type LimitesApiOffre, type PlafondsAppelsParDefaut,
  type ReglagePlafondApi,
} from '../src/auth/plafond-espace';
import {
  APPELS_HEURE_PREMIER_JOUR, GARDER_HEURE_MS, PLAFOND_JOUR_DES_LE, PREFIXE_APPELS, PREFIXE_HEURES_D_APPELS, PREFIXE_JOURS_D_APPELS, comptageDuJour,
  plafondDuJourEnVigueur,
} from '../src/auth/plafond-jour';
import { PREFIXE_MOIS_D_APPELS, comptageDuMois } from '../src/auth/plafond-mois';
import { APPELS_HEURE_D_AGENCE, DROITS, appelsHorsVente, type Offre } from '../src/offres/offres';
import type { OffreEspace, SourceOffres } from '../src/offres/offre.pg';
import { espacesDeLaFenetre, fenetreDesAppels, lireLesAppels, vueDesAppels, type EspaceDesAppels, type LecteurDesAppelsDeps } from '../src/ops/appels';
import { PgEspacesDesAppels } from '../src/ops/appels.pg';
import { bornesDuJour } from '../src/api/quotas';
import { plafondGlobalEteint } from './aide/plafonds';
import { JOURS_PLEINS_APPELS, aAtteintUnPlafond, moisAuPlafond, type VueAppels } from '../web/lib/partage/appels';

/**
 * L'ONGLET « APPELS » DE /ops (demande de Julien du 2026-12-27) : par espace, la moyenne d'appels par jour et le pic sur
 * une heure, lus dans les lignes que le plafond écrit.
 *
 * 🔴 CE QUE CE FICHIER TIENT : la vue se calcule juste sur un jeu de lignes connu (un espace ancien, un neuf, un qui commence
 * aujourd'hui) ; elle relit ce que le VRAI plafond écrit, sous ses clés ; les plafonds qu'elle montre sont ceux que
 * `consommer` applique, formule par formule ; la route ne s'ouvre qu'à une session d'exploitation ; et un compteur muet
 * rend une erreur, jamais une liste vide.
 */

/** Mercredi 30 décembre 2026, midi à Paris (UTC+1) : les plafonds de la Free et du Solo s'appliquent depuis la veille. */
const MIDI_30 = Date.UTC(2026, 11, 30, 11, 0, 0);
const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const D = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

const ligneJour = (id: string, jour: string, n: number): LigneCompteur => ({ cle: `${PREFIXE_JOURS_D_APPELS}${id}|${jour}`, debutMs: bornesDuJour(jour).debutMs, n });
/** Une heure de Paris du jour donné (`heure` de 0 à 23, en hiver : UTC+1). */
const ligneHeure = (id: string, jour: string, heure: number, n: number): LigneCompteur => ({ cle: `${PREFIXE_HEURES_D_APPELS}${id}`, debutMs: bornesDuJour(jour).debutMs + heure * FENETRE_HEURE_MS, n });
const E = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const F = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
/** Une minute hors de portée : c'est l'heure que `consommer` annonce ; une heure de configuration reconnaissable. */
const DEFAUTS: PlafondsAppelsParDefaut = { minute: 5_000_000, heure: 777_000 };
const VIEUX = new Date(Date.UTC(2026, 0, 1));
/**
 * Un espace tel que le lecteur le donne à la vue : ses plafonds viennent de la VRAIE fonction du limiteur, rejouée à
 * l'instant voulu (`plafondsLe`), jamais de nombres posés à la main.
 */
function espace(id: string, code: string, o: { offre?: Offre; creeLe?: Date; reglage?: ReglagePlafondApi; defauts?: PlafondsAppelsParDefaut } = {}): EspaceDesAppels {
  const offre = o.offre ?? 'base';
  const limites: LimitesApiOffre = { ...DROITS[offre].limites, creeLe: o.creeLe ?? VIEUX };
  const plafondsLe = (instantMs: number) => plafondsDAppelsEffectifs(o.reglage ?? SANS_REGLAGE, limites, o.defauts ?? DEFAUTS, instantMs);
  const maintenant = plafondsLe(MIDI_30);
  return { id, code, nom: `Espace ${code}`, offre, plafondHeure: maintenant.heure, plafondJour: maintenant.jour, plafondMois: maintenant.mois, plafondsLe };
}

describe('la fenêtre de la vue', () => {
  it('aujourd’hui à Paris, et les sept jours pleins qui le précèdent, du plus ancien au plus récent', () => {
    const f = fenetreDesAppels(MIDI_30);
    expect(f.jour).toBe('2026-12-30');
    expect(f.pleins).toEqual(['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29']);
    expect(f.pleins).toHaveLength(JOURS_PLEINS_APPELS);
    expect(f.debutMs).toBe(bornesDuJour('2026-12-23').debutMs);
    // Une heure après minuit de Paris, le jour a déjà changé alors qu'il est encore la veille en UTC.
    expect(fenetreDesAppels(Date.UTC(2026, 11, 30, 23, 30, 0)).jour).toBe('2026-12-31');
  });
});

describe('la vue des appels, sur un jeu de lignes connu', () => {
  const jours: LigneCompteur[] = [
    // A, ancien : une ligne d'avant la fenêtre (il existait déjà), un jour sans appel (le 24), un gros jour d'avant la date d'application.
    ligneJour(A, '2026-12-10', 50), ligneJour(A, '2026-12-23', 700), ligneJour(A, '2026-12-25', 1400), ligneJour(A, '2026-12-26', 700),
    ligneJour(A, '2026-12-27', 700), ligneJour(A, '2026-12-28', 700), ligneJour(A, '2026-12-29', 700), ligneJour(A, '2026-12-30', 300),
    // B, neuf : sa première ligne est d'hier.
    ligneJour(B, '2026-12-29', 90), ligneJour(B, '2026-12-30', 40),
    // C commence aujourd'hui.
    ligneJour(C, '2026-12-30', 500),
    // D a appelé, mais l'espace a été supprimé depuis : il n'est pas nommé.
    ligneJour(D, '2026-12-29', 9999),
    // E, ancien : 1 400 appels le 27, AVANT la date d'application, puis 1 000 le 29, son plafond.
    ligneJour(E, '2026-12-27', 1400), ligneJour(E, '2026-12-29', 1000),
    // F, neuf : créé le 29, 180 appels ce jour-là.
    ligneJour(F, '2026-12-29', 180),
    // Une clé d'une autre famille, que la lecture par préfixe ne rend jamais : ignorée si elle arrivait.
    { cle: `${PREFIXE_APPELS}protocole.jour|${A}|2026-12-29`, debutMs: 0, n: 123456 },
  ];
  const heures: LigneCompteur[] = [
    ligneHeure(A, '2026-12-27', 9, 180), ligneHeure(A, '2026-12-27', 10, 100), ligneHeure(A, '2026-12-28', 14, 99), ligneHeure(A, '2026-12-30', 8, 120),
    // Une heure d'avant la fenêtre : hors du pic.
    ligneHeure(A, '2026-12-22', 9, 5000),
    ligneHeure(B, '2026-12-29', 16, 60), ligneHeure(C, '2026-12-30', 11, 500),
    // E : 300 sur une heure avant la date (500 alors), 100 sur une heure le 29 (100 alors).
    ligneHeure(E, '2026-12-27', 15, 300), ligneHeure(E, '2026-12-29', 10, 100),
    // F : 180 sur une heure pendant ses 24 premières heures (500 alors).
    ligneHeure(F, '2026-12-29', 10, 180),
  ];
  const espaces = [
    espace(A, 'aaaaaa'), espace(B, 'bbbbbb', { offre: 'solo' }), espace(C, 'cccccc', { creeLe: new Date(MIDI_30 - 2 * FENETRE_HEURE_MS) }),
    espace(E, 'eeeeee'), espace(F, 'ffffff', { creeLe: new Date(bornesDuJour('2026-12-29').debutMs + 9 * FENETRE_HEURE_MS) }),
  ];
  const vue = vueDesAppels({ jours, heures, mois: [], espaces, maintenantMs: MIDI_30, plafondsDesLe: null, suiviEteint: false });
  const de = (code: string) => vue.espaces.find((e) => e.code === code)!;

  it('🔴 la moyenne d’un espace ancien porte sur les sept jours pleins, le jour sans appel compté pour zéro', () => {
    // 700 + 0 + 1400 + 700 + 700 + 700 + 700 = 4 900, sur 7 jours.
    expect(de('aaaaaa')).toMatchObject({ aujourdhui: 300, moyenneJour: 700, joursComptes: 7 });
  });

  it('🔴 un espace neuf n’est pas écrasé par les jours où il n’existait pas : sa moyenne porte sur ses jours à lui', () => {
    expect(de('bbbbbb')).toMatchObject({ aujourdhui: 40, moyenneJour: 90, joursComptes: 1 });
    // Un espace qui commence aujourd'hui n'a encore aucun jour plein : pas de moyenne, plutôt qu'un zéro.
    expect(de('cccccc')).toMatchObject({ aujourdhui: 500, moyenneJour: null, joursComptes: 0 });
  });

  it('🔴 le pic est le plus gros compte sur une heure de la fenêtre, aujourd’hui compris, avec son heure', () => {
    expect(de('aaaaaa')).toMatchObject({ picHeure: 180, picHeureLe: new Date(bornesDuJour('2026-12-27').debutMs + 9 * FENETRE_HEURE_MS).toISOString() });
    expect(de('cccccc')).toMatchObject({ picHeure: 500 });
    expect(de('bbbbbb')).toMatchObject({ picHeure: 60 });
  });

  it('🔴 un jour ou une heure n’est « au plafond » que contre le plafond qui s’appliquait ALORS', () => {
    // A : ses 1 400 appels du 25 et ses heures à 180 et 100 du 27 sont d'AVANT la date d'application (aucun plafond par
    // jour, 500 par heure) : rien ne lui a été refusé. Seule l'heure du 30, à 120 pour 100, a atteint son plafond.
    expect(de('aaaaaa')).toMatchObject({ plafondHeure: 100, plafondJour: 1000, joursAuPlafond: 0, heuresAuPlafond: 1 });
    expect(aAtteintUnPlafond(de('aaaaaa'))).toBe(true);
    // B, en Solo : rien n'atteint 250 ni 5 000.
    expect(de('bbbbbb')).toMatchObject({ plafondHeure: 250, plafondJour: 5000, joursAuPlafond: 0, heuresAuPlafond: 0 });
    expect(aAtteintUnPlafond(de('bbbbbb'))).toBe(false);
    // C, dans ses 24 premières heures : 500 sur l'heure atteint le plafond de 500 qu'il a encore.
    expect(de('cccccc')).toMatchObject({ plafondHeure: APPELS_HEURE_PREMIER_JOUR, joursAuPlafond: 0, heuresAuPlafond: 1 });
  });

  it('🔴 avant la date d’application, 1 400 appels un jour et 300 sur une heure ne sont PAS un plafond atteint ; les 1 000 et les 100 du 29, si', () => {
    // E, une Free ancienne : le 27, rien ne plafonnait son jour et son heure valait 500. Le 29, le plafond s'applique.
    expect(de('eeeeee')).toMatchObject({ plafondHeure: 100, plafondJour: 1000, picHeure: 300, joursAuPlafond: 1, heuresAuPlafond: 1 });
  });

  it('🔴 un espace neuf qui a fait 180 appels sur une heure pendant son installation n’est pas « au plafond » une fois passé à 100', () => {
    // F, créé le 29 à 9 h : son heure de 10 h valait 500. Lu le 30 à midi, il est à 100, et son pic reste 180.
    expect(de('ffffff')).toMatchObject({ plafondHeure: 100, picHeure: 180, joursAuPlafond: 0, heuresAuPlafond: 0 });
    expect(aAtteintUnPlafond(de('ffffff'))).toBe(false);
  });

  it('sans plafond, rien ne se compte « au plafond »', () => {
    const libre = espace(A, 'aaaaaa', { offre: 'entreprise', defauts: { minute: 0, heure: 0 } });
    expect(libre).toMatchObject({ plafondHeure: null, plafondJour: null });
    const v = vueDesAppels({ jours, heures, mois: [], espaces: [libre], maintenantMs: MIDI_30, plafondsDesLe: null, suiviEteint: false });
    expect(v.espaces[0]).toMatchObject({ joursAuPlafond: 0, heuresAuPlafond: 0, moyenneJour: 700, picHeure: 180 });
  });

  it('🔴 triée du plus gros au plus petit : la moyenne, ou les appels du jour pour un espace sans jour plein', () => {
    // E : (1 400 + 0 + 1 000) / 3 = 800 ; A : 700 ; C, sans jour plein : ses 500 du jour ; F : 180 ; B : 90.
    expect(vue.espaces.map((e) => e.code)).toEqual(['eeeeee', 'aaaaaa', 'cccccc', 'ffffff', 'bbbbbb']);
  });

  it('un espace que personne ne nomme (supprimé depuis) n’a pas de ligne, mais il est bien de la fenêtre', () => {
    expect(vue.espaces.map((e) => e.code)).not.toContain('dddddd');
    expect(espacesDeLaFenetre(jours, heures, MIDI_30).sort()).toEqual([A, B, C, D, E, F]);
  });

  it('la vue dit sa fenêtre, et ce qui ne s’applique pas encore', () => {
    expect(vue).toMatchObject({ jour: '2026-12-30', depuis: '2026-12-23', jusqua: '2026-12-29', plafondsDesLe: null, suiviEteint: false, genereLe: new Date(MIDI_30).toISOString() });
  });

  it('un espace dont le seul appel est d’avant la fenêtre n’y est pas', () => {
    expect(espacesDeLaFenetre([ligneJour(A, '2026-12-22', 10)], [ligneHeure(A, '2026-12-22', 23, 10)], MIDI_30)).toEqual([]);
  });
});

function horloge(depart: number) {
  let t = depart;
  return { now: () => t, avancer: (ms: number) => { t += ms; } };
}

function fauxReply() {
  const headers: Record<string, string> = {};
  const reply = { code() { return reply; }, header(k: string, v: string) { headers[k.toLowerCase()] = v; return reply; }, async send() { return reply; } };
  return { reply: reply as unknown as FastifyReply, headers };
}

/** L'offre d'un espace telle que le serveur la lit : ses droits, sa création, sa relation d'agence. */
function offreDe(offre: Offre, o: { creeLe?: Date; agence?: boolean } = {}): OffreEspace {
  const limites = o.agence ? { ...DROITS[offre].limites, ...appelsHorsVente(DROITS[offre].limites) } : DROITS[offre].limites;
  return {
    offre, droits: { ...DROITS[offre], limites }, retourEnBaseLe: null, creeLe: o.creeLe ?? new Date(Date.UTC(2026, 0, 1)),
    agence: o.agence ? { role: 'agence', suspendue: false, supportPrioritaire: false } : null,
  } as OffreEspace;
}

const sansReglage = { reglage: async () => SANS_REGLAGE };

function lecteur(o: {
  compteur: Pick<CompteurDebit, 'lister'>; now: () => number; offres?: Record<string, OffreEspace>; defauts?: PlafondsAppelsParDefaut;
  reglage?: ReglagePlafondApi; nommes?: string[];
}): LecteurDesAppelsDeps & { demandes: string[][] } {
  const demandes: string[][] = [];
  const offres: SourceOffres = { offreDe: async (t) => o.offres?.[t] ?? offreDe('base') };
  return {
    demandes,
    espaces: {
      nommer: async (ids) => {
        demandes.push([...ids]);
        return ids.filter((i) => o.nommes === undefined || o.nommes.includes(i)).map((id) => ({ id, code: id.slice(0, 6), nom: `Espace ${id.slice(0, 6)}` }));
      },
    },
    offres, reglages: { reglage: async () => o.reglage ?? SANS_REGLAGE }, defauts: o.defauts ?? DEFAUTS, compteur: o.compteur, maintenant: o.now,
  };
}

describe('la vue relit ce que le VRAI plafond écrit', () => {
  function plafond(now: () => number, compteur: CompteurDebit, limites: LimitesApiOffre) {
    return new PlafondEspace(DEFAUTS, sansReglage, compteur, plafondGlobalEteint(), { limitesApi: async () => limites }, now);
  }
  const free: LimitesApiOffre = { ...SANS_LIMITE_D_OFFRE, appelsHeure: DROITS.base.limites.appelsHeure, appelsJour: DROITS.base.limites.appelsJour, creeLe: new Date(Date.UTC(2026, 0, 1)) };

  it('🔴 sept appels et trois messages de protocole : la ligne dit sept, sous les clés du plafond, en TROIS lectures du compteur', async () => {
    const h = horloge(MIDI_30);
    const compteur = new CompteurDebitMemoire(h.now);
    const p = plafond(h.now, compteur, free);
    for (let i = 0; i < 7; i += 1) expect(await p.consommer(A, fauxReply().reply, 'appel')).toBe(true);
    for (let i = 0; i < 3; i += 1) expect(await p.consommer(A, fauxReply().reply, 'protocole')).toBe(true);
    const prefixes: string[] = [];
    const d = lecteur({ compteur: { lister: (pre, depuis) => { prefixes.push(pre); return compteur.lister(pre, depuis); } }, now: h.now });
    const vue = await lireLesAppels(d);
    expect(vue.espaces).toEqual([{
      code: A.slice(0, 6), nom: `Espace ${A.slice(0, 6)}`, offre: 'base', plafondHeure: 100, plafondJour: 1000, plafondMois: null,
      aujourdhui: 7, ceMois: null, moyenneJour: null, joursComptes: 0, picHeure: 7, picHeureLe: new Date(MIDI_30).toISOString(), joursAuPlafond: 0, heuresAuPlafond: 0,
    }]);
    // Une lecture par préfixe, jamais une par espace ; et les noms en une demande.
    expect(prefixes.sort()).toEqual([PREFIXE_HEURES_D_APPELS, PREFIXE_JOURS_D_APPELS, PREFIXE_MOIS_D_APPELS].sort());
    expect(d.demandes).toEqual([[A]]);
  });

  it('🔴 le lendemain, les appels d’hier font la moyenne, et l’heure d’hier reste le pic : les lignes sont gardées', async () => {
    const h = horloge(MIDI_30);
    const compteur = new CompteurDebitMemoire(h.now);
    const p = plafond(h.now, compteur, free);
    for (let i = 0; i < 7; i += 1) await p.consommer(A, fauxReply().reply, 'appel');
    h.avancer(86_400_000);
    for (let i = 0; i < 3; i += 1) await p.consommer(A, fauxReply().reply, 'appel');
    const vue = await lireLesAppels(lecteur({ compteur, now: h.now }));
    expect(vue.espaces[0]).toMatchObject({ aujourdhui: 3, moyenneJour: 7, joursComptes: 1, picHeure: 7, picHeureLe: new Date(MIDI_30).toISOString() });
    // Huit jours plus tard, l'heure n'est plus gardée et les jours pleins de la fenêtre sont vides : l'espace en sort.
    h.avancer(GARDER_HEURE_MS + 86_400_000);
    expect((await lireLesAppels(lecteur({ compteur, now: h.now }))).espaces).toEqual([]);
  });

  it('un espace supprimé depuis ses appels : aucune ligne, et son offre n’est pas lue', async () => {
    const h = horloge(MIDI_30);
    const compteur = new CompteurDebitMemoire(h.now);
    await plafond(h.now, compteur, free).consommer(A, fauxReply().reply, 'appel');
    let lues = 0;
    const d = lecteur({ compteur, now: h.now, nommes: [] });
    d.offres = { offreDe: async () => { lues += 1; return offreDe('base'); } };
    expect((await lireLesAppels(d)).espaces).toEqual([]);
    expect(lues).toBe(0);
  });

  it('aucun appel compté : une vue vide, sans rien demander d’autre', async () => {
    const h = horloge(MIDI_30);
    const d = lecteur({ compteur: new CompteurDebitMemoire(h.now), now: h.now });
    expect((await lireLesAppels(d)).espaces).toEqual([]);
    expect(d.demandes).toEqual([]);
  });

  it('🔴 un compteur muet LÈVE : jamais une vue vide, qui se lirait « personne n’appelle »', async () => {
    const d = lecteur({ compteur: { lister: async () => { throw new Error('base indisponible'); } }, now: () => MIDI_30 });
    await expect(lireLesAppels(d)).rejects.toThrow('base indisponible');
  });

  it('🔴 1 400 appels un jour et 300 sur une heure AVANT la date : lus le 30, ni jour ni heure au plafond', async () => {
    const h = horloge(Date.UTC(2026, 11, 27, 11, 0, 0));
    const compteur = new CompteurDebitMemoire(h.now);
    await compteur.compter([
      { ...comptageDuJour(PREFIXE_APPELS, A, h.now()).comptage, pas: 1400 },
      { cle: `${PREFIXE_HEURES_D_APPELS}${A}`, dureeMs: FENETRE_HEURE_MS, max: null, pas: 300, garderMs: GARDER_HEURE_MS },
    ]);
    h.avancer(3 * 86_400_000);
    const vue = await lireLesAppels(lecteur({ compteur, now: h.now }));
    // Le 30, la Free est à 100 par heure et 1 000 par jour, mais le 27 rien de cela ne s'appliquait : rien ne lui a été refusé.
    expect(vue.espaces[0]).toMatchObject({ plafondHeure: 100, plafondJour: 1000, picHeure: 300, moyenneJour: 467, joursAuPlafond: 0, heuresAuPlafond: 0 });
  });

  it('🔴 un espace neuf : 180 appels sur une heure pendant son installation ne sont pas un plafond atteint ; 100 sur une heure, une fois ancien, si', async () => {
    const h = horloge(MIDI_30);
    const compteur = new CompteurDebitMemoire(h.now);
    const creeLe = new Date(MIDI_30 - FENETRE_HEURE_MS);
    const p = plafond(h.now, compteur, { ...free, creeLe });
    for (let i = 0; i < 180; i += 1) expect(await p.consommer(A, fauxReply().reply, 'appel')).toBe(true);
    const offres = { [A]: offreDe('base', { creeLe }) };
    // Dans ses 24 premières heures : 500 par heure, 180 n'y touche pas.
    expect((await lireLesAppels(lecteur({ compteur, now: h.now, offres }))).espaces[0]).toMatchObject({ plafondHeure: 500, picHeure: 180, heuresAuPlafond: 0 });
    // Deux jours plus tard, il est à 100 par heure : son heure d'installation ne devient pas un plafond atteint.
    h.avancer(2 * 86_400_000);
    expect((await lireLesAppels(lecteur({ compteur, now: h.now, offres }))).espaces[0]).toMatchObject({ plafondHeure: 100, picHeure: 180, heuresAuPlafond: 0 });
    // Une fois ancien, 100 appels sur une heure atteignent son plafond, et le 101e est refusé.
    for (let i = 0; i < 100; i += 1) expect(await p.consommer(A, fauxReply().reply, 'appel')).toBe(true);
    expect(await p.consommer(A, fauxReply().reply, 'appel')).toBe(false);
    expect((await lireLesAppels(lecteur({ compteur, now: h.now, offres }))).espaces[0]).toMatchObject({ plafondHeure: 100, picHeure: 180, heuresAuPlafond: 1 });
  });

  it('la vue dit la date des plafonds tant qu’ils ne s’appliquent pas, et le levier d’urgence quand il est tiré', async () => {
    const avant = Date.UTC(2026, 11, 27, 11, 0, 0);
    const h = horloge(avant);
    const compteur = new CompteurDebitMemoire(h.now);
    await plafond(h.now, compteur, free).consommer(A, fauxReply().reply, 'appel');
    const vue = await lireLesAppels(lecteur({ compteur, now: h.now }));
    expect(vue.plafondsDesLe).toBe(PLAFOND_JOUR_DES_LE);
    // Avant la date : l'heure d'avant, aucun plafond du jour, et pourtant l'appel est déjà compté.
    expect(vue.espaces[0]).toMatchObject({ plafondHeure: 500, plafondJour: null, aujourdhui: 1 });
    expect((await lireLesAppels(lecteur({ compteur, now: h.now, defauts: { ...DEFAUTS, jour: 0 } }))).suiviEteint).toBe(true);
    expect(vue.suiviEteint).toBe(false);
  });
});

/**
 * 🔴 LES PLAFONDS MONTRÉS SONT CEUX QUE `consommer` APPLIQUE. `plafondsDAppelsEffectifs` recompose la règle du limiteur sans
 * passer par lui : la parité se DÉRIVE ici, en comparant ce qu'elle rend à ce que `consommer` annonce dans ses en-têtes
 * (`x-ratelimit-limit` : l'heure, la minute étant hors de portée ; `x-daily-limit` : le jour, absent sans plafond).
 */
describe('les plafonds de la vue sont ceux du limiteur, formule par formule', () => {
  const vieux = new Date(Date.UTC(2026, 0, 1));
  /** Les limites d'une formule, sa minute mise hors de portée (celle de la configuration) : `x-ratelimit-limit` annonce alors l'heure. */
  const de = (offre: Offre, creeLe: Date = vieux): LimitesApiOffre => ({ ...DROITS[offre].limites, appelsMinute: null, creeLe });
  const cas: Array<{ nom: string; instant: number; limites: LimitesApiOffre; defauts?: PlafondsAppelsParDefaut; reglage?: ReglagePlafondApi; attendu: { heure: number | null; jour: number | null; mois?: number | null } }> = [
    { nom: 'une Free en janvier 2027 : le mois s’applique', instant: Date.UTC(2027, 0, 5, 11, 0, 0), limites: de('base'), attendu: { heure: 100, jour: 1000, mois: 10_000 } },
    { nom: 'un Solo en janvier 2027', instant: Date.UTC(2027, 0, 5, 11, 0, 0), limites: de('solo'), attendu: { heure: 250, jour: 5000, mois: 50_000 } },
    { nom: 'un Pro en janvier 2027 : aucun mois', instant: Date.UTC(2027, 0, 5, 11, 0, 0), limites: de('pro'), attendu: { heure: DROITS.pro.limites.appelsHeure, jour: null } },
    { nom: 'une agence en janvier 2027 : aucun mois', instant: Date.UTC(2027, 0, 5, 11, 0, 0), limites: { ...de('base'), ...appelsHorsVente(DROITS.base.limites) }, attendu: { heure: APPELS_HEURE_D_AGENCE, jour: null } },
    { nom: 'une Free en janvier 2027, le levier d’urgence tiré', instant: Date.UTC(2027, 0, 5, 11, 0, 0), limites: de('base'), defauts: { ...DEFAUTS, jour: 0 }, attendu: { heure: 500, jour: null } },
    { nom: 'une Free ancienne', instant: MIDI_30, limites: de('base'), attendu: { heure: 100, jour: 1000 } },
    { nom: 'une Free de moins de 24 heures', instant: MIDI_30, limites: de('base', new Date(MIDI_30 - 3_600_000)), attendu: { heure: 500, jour: 1000 } },
    { nom: 'un Solo', instant: MIDI_30, limites: de('solo'), attendu: { heure: 250, jour: 5000 } },
    { nom: 'un Pro', instant: MIDI_30, limites: de('pro'), attendu: { heure: DROITS.pro.limites.appelsHeure, jour: null } },
    { nom: 'l’espace d’une agence, en Free', instant: MIDI_30, limites: { ...de('base'), ...appelsHorsVente(DROITS.base.limites) }, attendu: { heure: APPELS_HEURE_D_AGENCE, jour: null } },
    { nom: 'une Entreprise, sans plafond d’offre : la configuration', instant: MIDI_30, limites: de('entreprise'), attendu: { heure: DEFAUTS.heure, jour: null } },
    { nom: 'une Free avant la date d’application', instant: Date.UTC(2026, 11, 27, 11, 0, 0), limites: de('base'), attendu: { heure: 500, jour: null } },
    { nom: 'une Free, le levier d’urgence tiré', instant: MIDI_30, limites: de('base'), defauts: { ...DEFAUTS, jour: 0 }, attendu: { heure: 500, jour: null } },
    { nom: 'une Free dont /ops a réglé l’heure', instant: MIDI_30, limites: de('base'), reglage: { ...SANS_REGLAGE, heure: 42 }, attendu: { heure: 42, jour: 1000 } },
  ];

  for (const c of cas) {
    it(`🔴 ${c.nom}`, async () => {
      const defauts = c.defauts ?? DEFAUTS;
      const reglage = c.reglage ?? SANS_REGLAGE;
      const calcule = plafondsDAppelsEffectifs(reglage, c.limites, defauts, c.instant);
      expect(calcule).toEqual({ mois: null, ...c.attendu });
      // Le limiteur, sur les mêmes entrées : ce qu'il annonce au premier appel.
      const p = new PlafondEspace(defauts, { reglage: async () => reglage }, new CompteurDebitMemoire(() => c.instant), plafondGlobalEteint(), { limitesApi: async () => c.limites }, () => c.instant);
      const { reply, headers } = fauxReply();
      expect(await p.consommer(A, reply, 'appel')).toBe(true);
      expect(headers['x-ratelimit-limit']).toBe(String(calcule.heure));
      expect(headers['x-daily-limit']).toBe(calcule.jour === null ? undefined : String(calcule.jour));
      expect(headers['x-monthly-limit']).toBe(calcule.mois === null ? undefined : String(calcule.mois));
    });
  }

  it('aucun plafond d’heure nulle part (configuration à 0, offre sans valeur) : `null`, jamais 0', () => {
    expect(plafondsDAppelsEffectifs(SANS_REGLAGE, de('entreprise'), { minute: 0, heure: 0 }, MIDI_30)).toEqual({ heure: null, jour: null, mois: null });
  });

  it('🔴 le mois en cours, relu sous la clé du limiteur : son compte, son plafond, et la ligne qui ressort quand il est atteint', async () => {
    const h = horloge(Date.UTC(2027, 0, 20, 11, 0, 0));
    const compteur = new CompteurDebitMemoire(h.now);
    for (const id of [A, B, C]) await compteur.compter([{ ...comptageDuJour(PREFIXE_APPELS, id, h.now()).comptage, pas: 5 }]);
    await compteur.compter([{ ...comptageDuMois(A, h.now()), pas: 10_003 }]);
    await compteur.compter([{ ...comptageDuMois(B, h.now()), pas: 9_000 }]);
    const vue = await lireLesAppels(lecteur({ compteur, now: h.now, offres: { [C]: offreDe('pro') } }));
    const de = (id: string) => vue.espaces.find((e) => e.code === id.slice(0, 6))!;
    expect(de(A)).toMatchObject({ plafondMois: 10_000, ceMois: 10_003, joursAuPlafond: 0, heuresAuPlafond: 0 });
    expect([moisAuPlafond(de(A)), aAtteintUnPlafond(de(A))]).toEqual([true, true]);
    expect(de(B)).toMatchObject({ plafondMois: 10_000, ceMois: 9_000 });
    expect(aAtteintUnPlafond(de(B))).toBe(false);
    expect(de(C)).toMatchObject({ plafondMois: null, ceMois: null });
    // Le mois suivant : la ligne de janvier, encore gardée, ne compte pas pour février.
    h.avancer(14 * 86_400_000);
    await compteur.compter([{ ...comptageDuJour(PREFIXE_APPELS, A, h.now()).comptage, pas: 1 }]);
    expect((await lireLesAppels(lecteur({ compteur, now: h.now }))).espaces[0]).toMatchObject({ code: A.slice(0, 6), ceMois: 0 });
    // Une API d'avant (les deux champs absents) : rien ne ressort.
    expect(moisAuPlafond({})).toBe(false);
  });

  it('🔴 la vue montre ces plafonds : une agence en Free garde 500 par heure sans plafond du jour, un espace neuf 500 et son jour', async () => {
    const h = horloge(MIDI_30);
    const compteur = new CompteurDebitMemoire(h.now);
    for (const id of [A, B]) await compteur.compter([{ ...comptageDuJour(PREFIXE_APPELS, id, MIDI_30).comptage, pas: 5 }]);
    const vue = await lireLesAppels(lecteur({
      compteur, now: h.now, offres: { [A]: offreDe('base', { agence: true }), [B]: offreDe('base', { creeLe: new Date(MIDI_30 - 3_600_000) }) },
    }));
    const de = (id: string) => vue.espaces.find((e) => e.code === id.slice(0, 6))!;
    expect(de(A)).toMatchObject({ plafondHeure: APPELS_HEURE_D_AGENCE, plafondJour: null });
    expect(de(B)).toMatchObject({ plafondHeure: APPELS_HEURE_PREMIER_JOUR, plafondJour: 1000 });
  });
});

describe('les noms des espaces, en une lecture', () => {
  function fauxPool(lignes: Array<{ id: string; name: string; public_code: string | null }>) {
    const requetes: Array<{ sql: string; params: unknown[] }> = [];
    return { requetes, pool: { query: async (sql: string, params: unknown[]) => { requetes.push({ sql, params }); return { rows: lignes }; } } };
  }

  it('🔴 seuls des uuid atteignent la requête, sans doublon ; le code est celui de la base', async () => {
    const { pool, requetes } = fauxPool([{ id: A, name: 'Premier', public_code: 'abc123' }]);
    const r = await new PgEspacesDesAppels(pool as never).nommer([A, A.toUpperCase(), 'pas-un-uuid', "x'; drop table tenants; --"]);
    expect(requetes).toHaveLength(1);
    expect(requetes[0]!.params).toEqual([[A]]);
    expect(requetes[0]!.sql).toContain('any($1::uuid[])');
    expect(r).toEqual([{ id: A, code: 'abc123', nom: 'Premier' }]);
  });

  it('aucun identifiant valable : aucune requête', async () => {
    const { pool, requetes } = fauxPool([]);
    expect(await new PgEspacesDesAppels(pool as never).nommer(['x'])).toEqual([]);
    expect(requetes).toEqual([]);
  });
});

describe('GET /ops/appels', () => {
  const acces = accesOps();
  const offres: SourceOffres = { offreDe: async () => offreDe('base') };
  const monter = (compteur: CompteurDebit, nommer: LecteurDesAppelsDeps['espaces']['nommer'] = async (ids) => ids.map((id) => ({ id, code: 'abc123', nom: 'Premier' }))) =>
    buildServer({ queue: new FakeQueue(), auth: acces.auth, debit: compteur, offres, opsAppels: { nommer } });

  it('🔴 la vue ne se lit qu’avec une session d’exploitation : ni sans session, ni avec une session d’espace', async () => {
    let lectures = 0;
    const compteur = new CompteurDebitMemoire();
    const server = monter({ compter: (c) => compteur.compter(c), lister: (p, d) => { lectures += 1; return compteur.lister(p, d); } });
    expect((await server.inject({ method: 'GET', url: '/ops/appels' })).statusCode).toBe(401);
    const espace = await signSession({ userId: EXPLOITANT.id, tenantId: EXPLOITANT.tenantId, role: 'admin' }, SECRET_OPS);
    expect((await server.inject({ method: 'GET', url: '/ops/appels', headers: { authorization: `Bearer ${espace}` } })).statusCode).toBe(401);
    expect(lectures).toBe(0);
    await server.close();
  });

  it('🔴 avec la session d’exploitation : les appels du jour d’un espace, sous la forme de la vue', async () => {
    const compteur = new CompteurDebitMemoire();
    const maintenant = Date.now();
    await compteur.compter([
      { ...comptageDuJour(PREFIXE_APPELS, A, maintenant).comptage, pas: 42 },
      { cle: `${PREFIXE_HEURES_D_APPELS}${A}`, dureeMs: FENETRE_HEURE_MS, max: null, pas: 42, garderMs: GARDER_HEURE_MS },
    ]);
    const server = monter(compteur);
    const r = await server.inject({ method: 'GET', url: '/ops/appels', headers: await acces.entetes(server) });
    expect(r.statusCode).toBe(200);
    const vue = r.json<VueAppels>();
    expect(Object.keys(vue).sort()).toEqual(['depuis', 'espaces', 'genereLe', 'jour', 'jusqua', 'plafondsDesLe', 'suiviEteint']);
    expect(vue.suiviEteint).toBe(false);
    expect(vue.plafondsDesLe).toBe(plafondDuJourEnVigueur(maintenant) ? null : PLAFOND_JOUR_DES_LE);
    expect(vue.espaces).toHaveLength(1);
    expect(Object.keys(vue.espaces[0]!).sort()).toEqual([
      'aujourdhui', 'ceMois', 'code', 'heuresAuPlafond', 'joursAuPlafond', 'joursComptes', 'moyenneJour', 'nom', 'offre', 'picHeure', 'picHeureLe', 'plafondHeure', 'plafondJour', 'plafondMois',
    ]);
    expect(vue.espaces[0]).toMatchObject({ code: 'abc123', nom: 'Premier', offre: 'base', aujourdhui: 42, moyenneJour: null, joursComptes: 0, picHeure: 42 });
    // Aucune donnée de contact, aucun identifiant d'espace : le code public seul.
    expect(r.body).not.toContain(A);
    await server.close();
  });

  it('🔴 un compteur muet : 503 et une phrase, sans détail, jamais une liste vide', async () => {
    const server = monter({ compter: async () => { throw new Error('x'); }, lister: async () => { throw new Error('relation compteurs_debit'); } });
    const r = await server.inject({ method: 'GET', url: '/ops/appels', headers: await acces.entetes(server) });
    expect(r.statusCode).toBe(503);
    expect(r.json()).toEqual({ error: 'appels illisibles pour le moment' });
    expect(r.body).not.toContain('relation');
    await server.close();
  });

  it('sans son lecteur, la route n’est pas montée : 404, que l’écran lit « pas encore disponible »', async () => {
    const server = buildServer({ queue: new FakeQueue(), auth: acces.auth });
    expect((await server.inject({ method: 'GET', url: '/ops/appels', headers: await acces.entetes(server) })).statusCode).toBe(404);
    await server.close();
  });
});
