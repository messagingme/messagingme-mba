import { describe, it, expect, beforeAll } from 'vitest';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { signSession, signLienNumero, DUREE_LIEN_NUMERO_MS } from '../src/auth/token';
import type { UserAuthStore, EmailIdentity } from '../src/auth/store';
import type { NumeroFourniRouteDeps } from '../src/http/numero-fourni';
import type { NumeroFourni } from '../src/otp/store.pg';
import { FENETRE_SANS_RETOUR_DITE_MS, lireEtatConnexion, empreinteEtat, modeDeReprise, numeroActifPourLeLien, numeroConnecteDe, type EtatConnexion } from '../src/otp/etat-connexion';
import { aucunCompteApplication } from './gardes';

/**
 * L'ÉTAT DE LA CONNEXION DU NUMÉRO (lot 3c, livraison A, tâche 3) : où en est le branchement d'un espace. Une seule
 * lecture, qui sert la page `/brancher` (`GET /tenants/:tenantId/connexion-numero`) ET l'outil d'attente de Claude Code
 * (`watch_whatsapp_connection`), pour qu'ils ne divergent jamais.
 */
const SECRET = 'test-secret';
const noUsers: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };
const NUMERO = (numero: string): NumeroFourni => ({
  id: `id-${numero}`, numero, didwwDidId: `did-${numero}`, statut: 'attribue', tenantId: 't1', attribueLe: new Date(), creeLe: new Date(),
});

function etatDe(o: {
  attribue?: string; code?: { code: string; recuLe: Date }; connecte?: string; aActiver?: boolean; abonnement?: 'actif' | 'resilie'; pro?: boolean;
  deja?: boolean; destination?: 'api' | 'application'; appelApplication?: boolean; essaiPro?: boolean; sansRetour?: Date; deLApplication?: Date; fini?: Date; devise?: 'try';
}) {
  const lus: string[] = [];
  /** L'heure passée à la lecture du code « déjà capté » : celle de la destination retenue, ou null. */
  const depuisLus: Array<Date | null> = [];
  const deps = {
    numeros: {
      numeroDeLEspace: async (t: string) => { lus.push(`numero:${t}`); return o.attribue ? NUMERO(o.attribue) : null; },
      codeDeLEspace: async (t: string) => { lus.push(`code:${t}`); return o.code ?? null; },
      codeCapteDepuisLAttribution: async (t: string, depuis: Date | null = null) => {
        lus.push(`deja:${t}`);
        depuisLus.push(depuis);
        return o.deja === true;
      },
      destinationDeLEspace: async (t: string) => {
        lus.push(`destination:${t}`);
        return o.destination ? { destination: o.destination, depuis: DESTINATION_LE } : null;
      },
      appelDeLApplicationRecent: async (t: string) => { lus.push(`appel:${t}`); return o.appelApplication === true; },
    },
    numeroConnecte: async (t: string) => { lus.push(`connecte:${t}`); return o.connecte !== undefined ? { chiffres: o.connecte, aActiver: o.aActiver === true } : null; },
    abonnements: {
      deLEspace: async (t: string) => {
        lus.push(`abonnement:${t}`);
        return o.abonnement ? { abonnementId: 'sub_1', tenantId: t, livemode: false, statut: o.abonnement, periodeFin: new Date('2026-11-06T09:00:00Z'), premierEchecLe: null, finPrevueLe: null, finiLe: null, libereLe: null } : null;
      },
    },
    offre: {
      numeroInclus: async (t: string) => { lus.push(`pro:${t}`); return o.pro === true; },
      essaiPro: async (t: string) => { lus.push(`essai:${t}`); return o.essaiPro === true; },
    },
    application: aucunCompteApplication,
    fenetreSansRetour: async (t: string) => { lus.push(`sans_retour:${t}`); return o.sansRetour ?? null; },
    erreurNumeroDeLApplication: async () => o.deLApplication ?? null,
    finiChezMeta: async (t: string) => { lus.push(`fini:${t}`); return o.fini ?? null; },
    deviseDe: async () => o.devise ?? 'eur',
  };
  return { deps, lus, depuisLus };
}
/** L'heure où la destination a été retenue, dans les faux. */
const DESTINATION_LE = new Date('2026-11-06T10:00:00Z');

describe('lireEtatConnexion', () => {
  it('la devise du paiement du numéro, dite seulement hors de l’euro : une console d’avant lit la même réponse', async () => {
    expect(await lireEtatConnexion(etatDe({}).deps, 't1')).not.toHaveProperty('devise');
    expect((await lireEtatConnexion(etatDe({ devise: 'try' }).deps, 't1')).devise).toBe('try');
  });

  it('🔴 fini chez Meta sans retour : dit tant qu’aucun numéro n’est relié, absent sinon', async () => {
    const le = new Date('2026-12-15T18:19:28Z');
    const { deps, lus } = etatDe({ fini: le });
    expect((await lireEtatConnexion(deps, 't1')).finiChezMeta).toBe(le.toISOString());
    expect(lus).toContain('fini:t1');
    expect(await lireEtatConnexion(etatDe({ fini: le, connecte: '441235619343' }).deps, 't1')).not.toHaveProperty('finiChezMeta');
    // Sans annonce, la clé n'apparaît pas : une page d'avant lit la même réponse.
    expect(await lireEtatConnexion(etatDe({}).deps, 't1')).not.toHaveProperty('finiChezMeta');
  });

  it('🔴 la fenêtre de Meta revenue sans retour est dite tant qu’aucun numéro n’est relié (2026-12-15)', async () => {
    const le = new Date('2026-12-15T18:19:28Z');
    const { deps, lus } = etatDe({ sansRetour: le });
    expect((await lireEtatConnexion(deps, 't1')).fenetreSansRetour).toBe(le.toISOString());
    expect(lus).toContain('sans_retour:t1');
    // Un numéro relié la fait taire ; une coexistence coupée, non : le parcours est à refaire.
    expect((await lireEtatConnexion(etatDe({ sansRetour: le, connecte: '441235619343' }).deps, 't1')).fenetreSansRetour).toBeUndefined();
    const coupe = { ...etatDe({ sansRetour: le }).deps, numeroConnecte: async () => ({ chiffres: '441235619343', aActiver: false, coexistence: true as const, coupee: true as const }) };
    expect((await lireEtatConnexion(coupe, 't1')).fenetreSansRetour).toBe(le.toISOString());
    // Un compte de l'application relié aussi (relecture du lot 1) : connecté, il ne peut pas se dire « pas encore relié ».
    const parLApplication = { ...etatDe({ sansRetour: le }).deps, application: { comptes: { parEspace: async () => ({
      id: 'app-1', tenantId: 't1', numero: '441235619343', jid: null, statut: 'relie' as const, fourniId: null, relieLe: le,
      dernierMessageLe: null, statutChangeLe: le,
    }) } } };
    expect((await lireEtatConnexion(parLApplication, 't1')).fenetreSansRetour).toBeUndefined();
    // L'échec reste dit une heure : la durée du lien, que Claude ne renouvelle pas dans cette suite (relecture du lot 1).
    expect(FENETRE_SANS_RETOUR_DITE_MS).toBe(DUREE_LIEN_NUMERO_MS);
    // Sans échec, la clé n'apparaît pas : l'état d'aujourd'hui est inchangé.
    expect(await lireEtatConnexion(etatDe({}).deps, 't1')).not.toHaveProperty('fenetreSansRetour');
  });

  it('🔴 le refus d’un numéro de l’application (#3441072) est dit tant qu’aucun numéro n’est relié (2026-12-17)', async () => {
    const le = new Date('2026-12-17T00:05:44Z');
    expect((await lireEtatConnexion(etatDe({ deLApplication: le }).deps, 't1')).numeroDeLApplication).toBe(le.toISOString());
    expect((await lireEtatConnexion(etatDe({ deLApplication: le, connecte: '351939550555' }).deps, 't1')).numeroDeLApplication).toBeUndefined();
    expect(await lireEtatConnexion(etatDe({}).deps, 't1')).not.toHaveProperty('numeroDeLApplication');
  });

  it('un espace sans rien : tout à null', async () => {
    const { deps } = etatDe({});
    expect(await lireEtatConnexion(deps, 't1')).toEqual({ fourni: null, code: null, connecte: null, abonnement: null, inclusDansLePro: false });
  });

  it('le numéro attribué, au format tapé dans la fenêtre de Meta, puis le code, puis la connexion', async () => {
    const recuLe = new Date('2026-10-06T08:53:01Z');
    expect(await lireEtatConnexion(etatDe({ attribue: '441235619343' }).deps, 't1'))
      .toEqual({ fourni: '+441235619343', code: null, connecte: null, abonnement: null, inclusDansLePro: false });
    expect(await lireEtatConnexion(etatDe({ attribue: '441235619343', code: { code: '123456', recuLe } }).deps, 't1'))
      .toEqual({ fourni: '+441235619343', code: { code: '123456', recuLe: '2026-10-06T08:53:01.000Z' }, connecte: null, abonnement: null, inclusDansLePro: false });
    expect(await lireEtatConnexion(etatDe({ attribue: '441235619343', connecte: '441235619343' }).deps, 't1'))
      .toEqual({ fourni: '+441235619343', code: null, connecte: { chiffres: '441235619343', aActiver: false }, abonnement: null, inclusDansLePro: false });
    expect((await lireEtatConnexion(etatDe({ abonnement: 'actif' }).deps, 't1')).abonnement)
      .toEqual({ statut: 'actif', periodeFin: '2026-11-06T09:00:00.000Z' });
    expect((await lireEtatConnexion(etatDe({ connecte: '441235619343', aActiver: true }).deps, 't1')).connecte)
      .toEqual({ chiffres: '441235619343', aActiver: true });
  });

  it('🔴 un Pro vivant (lot 6, B2b) : le numéro est inclus, la page l’obtient sans payer', async () => {
    expect((await lireEtatConnexion(etatDe({ pro: true }).deps, 't1')).inclusDansLePro).toBe(true);
  });

  it('🔴 lot 2 du 2026-11-17 : un Pro EN ESSAI le dit (le numéro se paie, déduit du premier mois), seulement quand il n’est pas inclus', async () => {
    const enEssai = etatDe({ essaiPro: true });
    const e = await lireEtatConnexion(enEssai.deps, 't1');
    expect(e).toMatchObject({ inclusDansLePro: false, essaiPro: true });
    expect(enEssai.lus).toContain('essai:t1');
    // Un Business posé à côté inclut le numéro : rien à déduire, la page ne parle pas d'essai.
    expect(await lireEtatConnexion(etatDe({ essaiPro: true, pro: true }).deps, 't1')).not.toHaveProperty('essaiPro');
    expect(await lireEtatConnexion(etatDe({}).deps, 't1')).not.toHaveProperty('essaiPro');
  });

  it('🔴 un numéro relié en coexistence (plan 2026-10-24) : l’état le dit, pour la page du lien comme pour Claude', async () => {
    const { deps } = etatDe({});
    const enCoexistence = { ...deps, numeroConnecte: async () => ({ chiffres: '441555479304', aActiver: false, coexistence: true as const }) };
    expect((await lireEtatConnexion(enCoexistence, 't1')).connecte).toEqual({ chiffres: '441555479304', aActiver: false, coexistence: true });
  });

  it('🔴 l’application WhatsApp a appelé hors de sa voie (2026-11-17) : l’état le dit, et seulement alors', async () => {
    expect(await lireEtatConnexion(etatDe({ attribue: '441301548023', appelApplication: true }).deps, 't1')).toEqual({
      fourni: '+441301548023', code: null, appelApplication: true, connecte: null, abonnement: null, inclusDansLePro: false,
    });
    const sansNumero = etatDe({ appelApplication: true });
    expect(await lireEtatConnexion(sansNumero.deps, 't1')).not.toHaveProperty('appelApplication');
    expect(sansNumero.lus).not.toContain('appel:t1');
  });

  it('chaque lecture est filtrée sur l’espace demandé', async () => {
    const { deps, lus } = etatDe({ attribue: '441235619343' });
    await lireEtatConnexion(deps, 't-42');
    expect(lus.every((l) => l.endsWith(':t-42'))).toBe(true);
    expect(lus).toEqual(expect.arrayContaining(['deja:t-42', 'destination:t-42', 'appel:t-42']));
  });

  it('🔴 le code déjà capté (sans borne de temps) et la destination retenue (0280) : dits seulement quand ils sont là', async () => {
    expect(await lireEtatConnexion(etatDe({ attribue: '441235619343', deja: true, destination: 'application' }).deps, 't1')).toEqual({
      fourni: '+441235619343', code: null, codeDejaCapte: true, destination: 'application', connecte: null, abonnement: null, inclusDansLePro: false,
    });
    // Sans numéro attribué, les codes ne se lisent même pas.
    const sansNumero = etatDe({ deja: true });
    expect(await lireEtatConnexion(sansNumero.deps, 't1')).not.toHaveProperty('codeDejaCapte');
    expect(sansNumero.lus).not.toContain('deja:t1');
  });

  it('🔴 relecture : le code « déjà capté » ne compte que DEPUIS la destination retenue (un code de la fenêtre de Meta ne prouve aucun compte de l’application)', async () => {
    const retenue = etatDe({ attribue: '441235619343', destination: 'application' });
    await lireEtatConnexion(retenue.deps, 't1');
    expect(retenue.depuisLus).toEqual([DESTINATION_LE]);
    // Destination inconnue : depuis l'attribution seule, comme « Abandonner ».
    const inconnue = etatDe({ attribue: '441235619343' });
    await lireEtatConnexion(inconnue.deps, 't1');
    expect(inconnue.depuisLus).toEqual([null]);
  });
});

describe('modeDeReprise : la seule étape qui reste à un numéro fourni pas encore relié (plan 2026-11-06)', () => {
  const base: EtatConnexion = { fourni: '+441235619343', code: null, connecte: null, abonnement: null, inclusDansLePro: false };

  it('mis dans l’application : créer son compte, puis, une fois vérifié, le GARDER (le cas de Johan)', () => {
    expect(modeDeReprise({ ...base, destination: 'application' })).toBe('fourni_application');
    expect(modeDeReprise({ ...base, destination: 'application', codeDejaCapte: true })).toBe('coexistence');
  });

  it('par la fenêtre de Meta : fourni, code capté ou non', () => {
    expect(modeDeReprise({ ...base, destination: 'api' })).toBe('fourni');
    expect(modeDeReprise({ ...base, destination: 'api', codeDejaCapte: true })).toBe('fourni');
  });

  it('rien à reprendre : sans numéro fourni, numéro relié (même à activer), ou destination inconnue', () => {
    expect(modeDeReprise({ ...base, fourni: null, destination: 'application' })).toBeNull();
    expect(modeDeReprise({ ...base, destination: 'application', connecte: { chiffres: '441235619343', aActiver: false } })).toBeNull();
    expect(modeDeReprise({ ...base, destination: 'api', connecte: { chiffres: '441235619343', aActiver: true } })).toBeNull();
    expect(modeDeReprise({ ...base, codeDejaCapte: true })).toBeNull();
  });
});

describe('numeroConnecteDe : le numéro de l’espace, tel que la page du lien et Claude le lisent', () => {
  const PN = { displayPhoneNumber: '+44 1555 479304', status: 'CONNECTED', wabaPaiementBloque: null, coexistence: false };

  it('ses chiffres, « à activer » sur un statut lu autre que CONNECTED, et la carte bloquée chez Meta', () => {
    expect(numeroConnecteDe(null)).toBeNull();
    expect(numeroConnecteDe(PN)).toEqual({ chiffres: '441555479304', aActiver: false, paiementBloque: false });
    expect(numeroConnecteDe({ ...PN, status: 'PENDING', wabaPaiementBloque: true })).toEqual({ chiffres: '441555479304', aActiver: true, paiementBloque: true });
    // Un statut pas encore lu n'est pas « à activer » (la règle de l'Accueil).
    expect(numeroConnecteDe({ ...PN, status: null, displayPhoneNumber: null })).toEqual({ chiffres: '', aActiver: false, paiementBloque: false });
  });

  it('🔴 relié en coexistence (migration 0253) : `coexistence: true`, et seulement alors', () => {
    expect(numeroConnecteDe({ ...PN, coexistence: true })).toEqual({ chiffres: '441555479304', aActiver: false, paiementBloque: false, coexistence: true });
    expect(numeroConnecteDe({ ...PN, coexistence: undefined })).not.toHaveProperty('coexistence');
  });

  it('🔴 coexistence coupée par Meta (tâche 6) : `coupee: true`, seulement en coexistence, et l’empreinte change', () => {
    const COUPEE = '2026-12-15T08:00:00.000Z';
    expect(numeroConnecteDe({ ...PN, coexistence: true, coexistenceCoupeeLe: COUPEE }))
      .toEqual({ chiffres: '441555479304', aActiver: false, paiementBloque: false, coexistence: true, coupee: true });
    expect(numeroConnecteDe({ ...PN, coexistence: true, coexistenceCoupeeLe: COUPEE, coexistenceCoupureRaison: 'BUSINESS_DOWNGRADE' }))
      .toMatchObject({ coupee: true, raisonCoupure: 'BUSINESS_DOWNGRADE' });
    // Une date sur un numéro relié autrement ne dit rien.
    expect(numeroConnecteDe({ ...PN, coexistenceCoupeeLe: COUPEE })).not.toHaveProperty('coupee');
    const base: EtatConnexion = { fourni: null, code: null, connecte: { chiffres: '441555479304', aActiver: false, coexistence: true }, abonnement: null, inclusDansLePro: false };
    expect(empreinteEtat({ ...base, connecte: { ...base.connecte!, coupee: true } })).not.toBe(empreinteEtat(base));
  });

  it('🔴 la garde du lien de Claude : un numéro coupé n’est pas actif, le lien reste ouvert pour refaire la coexistence', () => {
    expect(numeroActifPourLeLien(null)).toBe(false);
    expect(numeroActifPourLeLien({ aActiver: false })).toBe(true);
    expect(numeroActifPourLeLien({ aActiver: true })).toBe(false);
    expect(numeroActifPourLeLien({ aActiver: false, coupee: true })).toBe(false);
  });

  it('🔴 en coexistence, jamais « à activer », quel que soit le statut que Meta rend : il n’y a pas de /register à pousser', () => {
    expect(numeroConnecteDe({ ...PN, status: 'PENDING', coexistence: true })).toEqual({ chiffres: '441555479304', aActiver: false, paiementBloque: false, coexistence: true });
  });
});

describe('empreinteEtat', () => {
  const vide: EtatConnexion = { fourni: null, code: null, connecte: null, abonnement: null, inclusDansLePro: false };
  const paye: EtatConnexion = { ...vide, abonnement: { statut: 'actif', periodeFin: null } };
  const attribue: EtatConnexion = { ...vide, fourni: '+441235619343' };
  const avecCode: EtatConnexion = { ...attribue, code: { code: '123456', recuLe: '2026-10-06T08:53:01.000Z' } };
  const autreCode: EtatConnexion = { ...attribue, code: { code: '654321', recuLe: '2026-10-06T08:55:01.000Z' } };
  const aActiver: EtatConnexion = { ...avecCode, connecte: { chiffres: '441235619343', aActiver: true } };
  const connecte: EtatConnexion = { ...avecCode, connecte: { chiffres: '441235619343', aActiver: false } };

  it('change à chaque étape, et un second code compte comme un changement', () => {
    const e = [vide, paye, attribue, avecCode, autreCode, aActiver, connecte].map(empreinteEtat);
    expect(new Set(e).size).toBe(7);
  });

  it('reste la même pour le même état, et ne laisse pas lire le code', () => {
    expect(empreinteEtat(avecCode)).toBe(empreinteEtat({ ...avecCode }));
    expect(empreinteEtat(avecCode)).not.toContain('123456');
  });
});

describe('GET /tenants/:tenantId/connexion-numero', () => {
  let adminTok = '';
  let agentTok = '';
  beforeAll(async () => {
    adminTok = await signSession({ userId: 'u1', tenantId: 't1', role: 'admin' }, SECRET);
    agentTok = await signSession({ userId: 'u2', tenantId: 't1', role: 'agent' }, SECRET);
  });
  const monter = () => {
    const deps: NumeroFourniRouteDeps = {
      numeros: {
        attribuer: async () => null,
        numeroDeLEspace: async () => NUMERO('441235619343'),
        codeDeLEspace: async () => ({ code: '123456', recuLe: new Date('2026-10-06T08:53:01Z') }),
        codeCapteDepuisLAttribution: async () => true,
        destinationDeLEspace: async () => ({ destination: 'application' as const, depuis: new Date('2026-10-06T08:50:00Z') }),
        retenirDestination: async () => {},
        appelDeLApplicationRecent: async () => false,
        remplacerNumero: async () => ({ bloque: null, nouveau: null }),
        rendre: async () => null,
        bloquer: async () => null,
        compterLibres: async () => 0,
      },
      numeroConnecte: async () => null,
      fenetreSansRetour: async () => null,
      erreurNumeroDeLApplication: async () => null,
      finiChezMeta: async () => null,
      deviseDe: async () => 'eur' as const,
      verrous: { prendre: async () => null, relacher: async () => {} },
      alertes: { reserveBasse: async () => {}, numeroBloque: async () => {}, numeroRendu: async () => {}, finNonProgrammee: async () => {} },
      seuilReserve: 3,
      abonnements: { deLEspace: async () => null, enAttenteDeNumero: async () => [], noterFinPrevue: async () => false },
      abonnement: {
        ouvrir: async () => ({ ok: true as const, valeur: { url: 'https://x' } }),
        portail: async () => ({ ok: true as const, valeur: { url: 'https://x' } }),
        programmerFin: async () => ({ ok: true as const, valeur: true as const }),
      },
      offre: { numeroInclus: async () => false, essaiPro: async () => false },
      application: aucunCompteApplication,
    };
    return buildServer({ queue: new FakeQueue(), auth: { users: noUsers, secret: SECRET, getUserState: async (userId) => ({ role: userId === 'u2' ? 'agent' : 'admin', disabled: false, horsOffre: null, sessionsDepuis: null }) }, numeroFourni: deps });
  };
  const lire = (server: ReturnType<typeof monter>, tenant: string, jeton: string) =>
    server.inject({ method: 'GET', url: `/tenants/${tenant}/connexion-numero`, headers: { authorization: `Bearer ${jeton}` } });

  it('rend l’état à un admin, et le refuse à un membre', async () => {
    const server = monter();
    const r = await lire(server, 't1', adminTok);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({
      etat: {
        fourni: '+441235619343', code: { code: '123456', recuLe: '2026-10-06T08:53:01.000Z' }, codeDejaCapte: true, destination: 'application',
        connecte: null, abonnement: null, inclusDansLePro: false,
      },
      empreinte: expect.any(String),
    });
    expect((await lire(server, 't1', agentTok)).statusCode).toBe(403);
  });

  it('🔴 le jeton du lien lit l’état de SON espace, et pas celui d’un autre', async () => {
    const server = monter();
    const jeton = await signLienNumero({ tenantId: 't1', userId: 'u1', mode: 'fourni' }, SECRET);
    expect((await lire(server, 't1', jeton)).statusCode).toBe(200);
    expect((await lire(server, 't2', jeton)).statusCode).toBe(403);
  });
});
