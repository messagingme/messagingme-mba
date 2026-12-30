import { describe, it, expect, beforeAll } from 'vitest';
import { buildServer } from '../src/server';
import { accesOps, ADRESSE_OPS } from './acces-ops';
import { FakeQueue } from './fake-queue';
import { capturerJournal } from './journal';
import type { OpsOffreDeps } from '../src/http/ops-offre';
import type { AlertesOffreManuelle, EcritureEntreprise, ReglageEntreprise } from '../src/offres/offre.pg';
import type { AuditSink } from '../src/audit/journal';

/**
 * L'ENTREPRISE D'UN ESPACE, POSÉE PAR L'EXPLOITATION (lot 6, tâche 6), PAR LE VRAI CÂBLAGE (`buildServer`).
 *
 * 🔴 Ce qu'un test du handler seul ne voit pas : que la route est bien derrière la garde d'exploitation, et que
 * l'écriture vide le cache de l'offre de CE process (sans quoi un espace ramené en Base garderait ses fonctions
 * Entreprise jusqu'à l'expiration du cache, en silence).
 */
const T1 = '4169c753-311a-43bb-a334-d8a2cb7caf6f';
const INCONNU = '11111111-2222-4333-8444-555555555555';

/** Aucun abonnement Stripe, aucun numéro fourni : rien à signaler à l'exploitant. */
const SANS_ALERTE: AlertesOffreManuelle = {
  proPayeVivant: false, numeroSeulVivant: false, numeroFourniSansCouverture: false, ligneCreditWhatsappSansCredit: false,
  optionCreditWhatsappSansDroit: false, optionCreditWhatsappVivante: false,
};
/**
 * Les champs du Business (spec du 2026-10-27) d'un espace qui ne l'a jamais eu, et l'option « le plus ancien laisse sa
 * place » décochée (lot 2 du 2026-11-24).
 */
const SANS_BUSINESS = { business: false, utilisateursBusiness: null, contactsBusiness: null, businessEssaiFinLe: null, remplacerAnciens: false, contactsInactifsJours: null, agenceDuMarchand: null } as const;
/**
 * Les réglages de crédit du devis d'une Entreprise qui n'en a négocié aucun : la commission des messages WhatsApp (plan du
 * 2026-10-30, tâche 8) et le plafond de sécurité de l'IA (Entreprise illimitée, lot B).
 */
const SANS_CREDIT_WA = { commissionMessagesPct: null, plafondIaMoisEuros: null } as const;

class MagasinMemoire {
  lectures = 0;
  alertes: AlertesOffreManuelle = SANS_ALERTE;
  /** Les gestes qui suivent la pose ou le retrait, dans l'ordre (spec Business). */
  readonly gestesJoues: string[] = [];
  /** Les conversions signalées au client (lot C du Crédit WhatsApp), à part des gestes : elles ne comptent aucun échec. */
  readonly conversions: string[] = [];
  finiLe: Date | null = null;
  complement = 9_000_000;
  echec: 'passage' | 'credit' | 'fin' | 'packs' | null = null;
  readonly ecritures: Array<{ tenantId: string; reglage: EcritureEntreprise }> = [];
  readonly invalides: string[] = [];
  readonly audits: Array<{ tenant: string; acteur: { userId: string | null; email: string | null }; action: string; cible: { kind: string; id: string }; detail: Record<string, unknown> | undefined }> = [];
  readonly reglages = new Map<string, ReglageEntreprise>([[T1, { ...SANS_BUSINESS, ...ENTREPRISE }]]);
  deps(): OpsOffreDeps {
    const audits = this.audits;
    const audit: AuditSink = async (tenant, acteur, action, cible, detail) => { audits.push({ tenant, acteur, action, cible, detail }); };
    return { audit,
      store: {
        lireEntreprise: async (t) => { this.lectures += 1; return this.reglages.get(t) ?? null; },
        ecrireEntreprise: async (t, r) => {
          const avant = this.reglages.get(t);
          if (!avant) return false;
          this.ecritures.push({ tenantId: t, reglage: r });
          // Comme `PgOffresStore.ecrireEntreprise` : une conservation absente n'est pas écrite.
          this.reglages.set(t, {
            entreprise: r.entreprise, utilisateurs: r.utilisateurs,
            conservationJours: r.conservationJours === undefined ? avant.conservationJours : r.conservationJours,
            contacts: r.contacts === undefined ? avant.contacts : r.contacts,
            commissionPct: r.commissionPct === undefined ? avant.commissionPct : r.commissionPct,
            // Une seule offre posée à la main : l'Entreprise fait tomber le Business (`PgOffresStore.ecrireEntreprise`).
            business: r.entreprise ? false : r.business === undefined ? avant.business : r.business,
            utilisateursBusiness: r.utilisateursBusiness === undefined ? avant.utilisateursBusiness : r.utilisateursBusiness,
            contactsBusiness: r.contactsBusiness === undefined ? avant.contactsBusiness : r.contactsBusiness,
            // L'essai du Business (révision du Crédit WhatsApp, 2026-11-04) : l'Entreprise posée ou le Business retiré
            // l'effacent ; sinon, absent = inchangé.
            businessEssaiFinLe: r.entreprise || r.business === false ? null
              : r.businessEssaiFinLe === undefined ? avant.businessEssaiFinLe : r.businessEssaiFinLe,
            commissionMessagesPct: r.commissionMessagesPct === undefined ? avant.commissionMessagesPct : r.commissionMessagesPct,
            plafondIaMoisEuros: r.plafondIaMoisEuros === undefined ? avant.plafondIaMoisEuros : r.plafondIaMoisEuros,
            remplacerAnciens: r.remplacerAnciens === undefined ? avant.remplacerAnciens : r.remplacerAnciens,
            contactsInactifsJours: r.contactsInactifsJours === undefined ? avant.contactsInactifsJours : r.contactsInactifsJours,
            agenceDuMarchand: avant.agenceDuMarchand,
          });
          return true;
        },
        alertes: async () => this.alertes,
      },
      invalider: (t) => { this.invalides.push(t); },
      gestes: {
        passageBusiness: async (t) => { this.gestesJoues.push(`passage:${t}`); if (this.echec === 'passage') throw new Error('base indisponible'); },
        reprendreCreditWhatsapp: async (t) => { this.gestesJoues.push(`reprise-credit:${t}`); return 1; },
        reglerIaEntreprise: async (t) => { this.gestesJoues.push(`ia-entreprise:${t}`); },
        completerCredit: async (t) => {
          this.gestesJoues.push(`credit:${t}`);
          if (this.echec === 'credit') throw new Error('base indisponible');
          return this.complement;
        },
        finOffreManuelle: async (t, finiLe) => {
          this.gestesJoues.push(`fin:${t}`);
          this.finiLe = finiLe;
          if (this.echec === 'fin') throw new Error('base indisponible');
          return 'porte';
        },
        finDeDroitOption: async (t) => { this.gestesJoues.push(`option:${t}`); return 'sans_option'; },
        finDeDroitPacks: async (t) => {
          this.gestesJoues.push(`packs:${t}`);
          if (this.echec === 'packs') throw new Error('Stripe indisponible');
          return 'resilie';
        },
        signalerConversion: async (t) => { this.conversions.push(t); },
      },
    };
  }
}

const acces = accesOps();
const ops: Record<string, string> = { 'content-type': 'application/json' };
beforeAll(async () => {
  const s = buildServer({ queue: new FakeQueue(), auth: acces.auth });
  ops.authorization = `Bearer ${await acces.jeton(s)}`;
  await s.close();
});

function monter() {
  const magasin = new MagasinMemoire();
  const server = buildServer({ queue: new FakeQueue(), auth: acces.auth, opsOffre: magasin.deps() });
  return { server, magasin };
}

const BASE = { entreprise: false, utilisateurs: null, conservationJours: null, note: 'essai ramené en Base' };
const ENTREPRISE = { entreprise: true, utilisateurs: null, conservationJours: null, contacts: null, commissionPct: null, ...SANS_CREDIT_WA };

describe('la route d’exploitation /ops/offre/:tenantId', () => {
  it('🔴 sans la session d’exploitation, ou avec un faux : 401, rien n’est lu ni écrit', async () => {
    const { server, magasin } = monter();
    for (const entetes of [{}, { authorization: 'Bearer pas-une-session' }]) {
      expect((await server.inject({ method: 'GET', url: `/ops/offre/${T1}`, headers: entetes })).statusCode).toBe(401);
      expect((await server.inject({
        method: 'PUT', url: `/ops/offre/${T1}`, headers: { ...entetes, 'content-type': 'application/json' }, payload: BASE,
      })).statusCode).toBe(401);
    }
    expect([magasin.lectures, magasin.ecritures.length, magasin.invalides.length]).toEqual([0, 0, 0]);
    await server.close();
  });

  it('GET rend le réglage et les 10 utilisateurs proposés ; 404 sur un espace inconnu ou mal formé', async () => {
    const { server, magasin } = monter();
    magasin.reglages.set(T1, { ...SANS_BUSINESS, ...SANS_CREDIT_WA, entreprise: true, utilisateurs: 25, conservationJours: 180, contacts: null, commissionPct: null });
    const res = await server.inject({ method: 'GET', url: `/ops/offre/${T1}`, headers: ops });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      tenantId: T1, entreprise: true, utilisateurs: 25, conservationJours: 180, contacts: null, commissionPct: null, ...SANS_BUSINESS, ...SANS_CREDIT_WA,
      alertes: SANS_ALERTE, utilisateursProposes: 10,
    });
    expect((await server.inject({ method: 'GET', url: `/ops/offre/${INCONNU}`, headers: ops })).statusCode).toBe(404);
    expect((await server.inject({ method: 'GET', url: '/ops/offre/pas-un-uuid', headers: ops })).statusCode).toBe(404);
    await server.close();
  });

  it('🔴 PUT exige une NOTE et trois valeurs valides : sinon 400, et rien n’est écrit ni invalidé', async () => {
    const { server, magasin } = monter();
    const invalides: unknown[] = [
      { ...BASE, note: '  ' },
      { ...BASE, entreprise: 'oui' },
      { ...BASE, utilisateurs: 0 },
      { ...BASE, utilisateurs: 2.5 },
      { ...BASE, conservationJours: -1 },
      { ...BASE, conservationJours: 3651 },
      { ...BASE, inconnu: true },
    ];
    for (const payload of invalides) {
      const res = await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: payload as object });
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
    }
    expect([magasin.ecritures.length, magasin.invalides.length]).toEqual([0, 0]);
    await server.close();
  });

  it('🔴 PUT écrit, VIDE le cache de l’offre, et JOURNALISE le geste avec sa note, son auteur et l’état d’avant', async () => {
    const { server, magasin } = monter();
    const { resultat: res, lignes } = await capturerJournal(() => server.inject({
      method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: BASE,
    }));
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      tenantId: T1, entreprise: false, utilisateurs: null, conservationJours: null, contacts: null, commissionPct: null, ...SANS_BUSINESS, ...SANS_CREDIT_WA,
      alertes: SANS_ALERTE, gestes: { creditOffert: null, finDuNumero: 'porte', finDeLOption: 'sans_option', finDesPacks: null, echecs: [] }, utilisateursProposes: 10,
    });
    // Quitter l'Entreprise sans autre offre : le numéro fourni que plus rien ne couvre suit le chemin d'un impayé (spec Business).
    expect(magasin.gestesJoues).toEqual([`fin:${T1}`, `option:${T1}`]);
    expect(magasin.ecritures).toEqual([{ tenantId: T1, reglage: { entreprise: false, utilisateurs: null, conservationJours: null } }]);
    expect(magasin.invalides).toEqual([T1]);
    const traces = lignes.filter((l) => l.msg === 'ops_offre');
    expect(traces).toHaveLength(1);
    expect(traces[0]).toMatchObject({
      lvl: 'warn', tenantId: T1, note: 'essai ramené en Base', par: ADRESSE_OPS,
      avant: { entreprise: true, utilisateurs: null, conservationJours: null, contacts: null, commissionPct: null },
      apres: { entreprise: false, utilisateurs: null, conservationJours: null, contacts: null, commissionPct: null },
    });
    await server.close();
  });

  it('🔴 un numéro ajouté à un compte : ni Entreprise ni Business posés ici, sa formule est celle du premier numéro', async () => {
    const { server, magasin } = monter();
    magasin.reglages.set(T1, { ...SANS_BUSINESS, ...ENTREPRISE, entreprise: false, numeroAjoute: true });
    const poser = (corps: Record<string, unknown>) => server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { entreprise: false, utilisateurs: null, note: 'essai', ...corps } });
    for (const corps of [{ entreprise: true }, { business: true }]) {
      const res = await poser(corps);
      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({ code: 'gere_par_le_compte' });
    }
    expect([magasin.ecritures, magasin.invalides]).toEqual([[], []]);
    await server.close();
  });

  it('🔴 le client d’une agence : ni Entreprise ni Business posés ici, sa formule vient d’elle ; les retirer passe', async () => {
    const { server, magasin } = monter();
    const reglage = { ...SANS_BUSINESS, ...ENTREPRISE, agenceDuMarchand: 'Agence Paul' };
    magasin.reglages.set(T1, { ...reglage, entreprise: false });
    const poser = (corps: Record<string, unknown>) => server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { entreprise: false, utilisateurs: null, note: 'essai', ...corps } });
    for (const corps of [{ entreprise: true }, { business: true }]) {
      const res = await poser(corps);
      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({ code: 'gere_par_agence', error: expect.stringContaining('Agence Paul') });
    }
    expect([magasin.ecritures, magasin.invalides]).toEqual([[], []]);
    magasin.reglages.set(T1, { ...reglage, entreprise: true });
    expect((await poser({})).statusCode).toBe(200);
    await server.close();
  });

  it('🔴 PUT SANS conservation la laisse telle quelle : changer d’offre ne déclenche jamais une purge', async () => {
    // Relecture finale du lot 6 : la conservation était requise et réécrite à chaque changement d'offre. Ramener un
    // espace en Base avec 30 jours lançait au balayage suivant la purge irréversible de ses conversations plus anciennes.
    const { server, magasin } = monter();
    magasin.reglages.set(T1, { ...SANS_BUSINESS, ...SANS_CREDIT_WA, entreprise: true, utilisateurs: null, conservationJours: 0, contacts: null, commissionPct: null });
    const res = await server.inject({
      method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { entreprise: false, utilisateurs: null, note: 'essai ramené en Base' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ entreprise: false, conservationJours: 0, contacts: null, commissionPct: null });
    expect(magasin.ecritures).toEqual([{ tenantId: T1, reglage: { entreprise: false, utilisateurs: null } }]);
    expect(magasin.reglages.get(T1)).toEqual({ ...SANS_BUSINESS, ...SANS_CREDIT_WA, entreprise: false, utilisateurs: null, conservationJours: 0, contacts: null, commissionPct: null });
    await server.close();
  });

  it('PUT pose l’Entreprise avec sa limite d’utilisateurs et sa conservation', async () => {
    const { server, magasin } = monter();
    magasin.reglages.set(T1, { ...SANS_BUSINESS, ...SANS_CREDIT_WA, entreprise: false, utilisateurs: null, conservationJours: null, contacts: null, commissionPct: null });
    const res = await server.inject({
      method: 'PUT', url: `/ops/offre/${T1}`, headers: ops,
      payload: { entreprise: true, utilisateurs: 10, conservationJours: 365, note: 'devis signé' },
    });
    expect(res.statusCode).toBe(200);
    expect(magasin.reglages.get(T1)).toEqual({ ...SANS_BUSINESS, ...SANS_CREDIT_WA, entreprise: true, utilisateurs: 10, conservationJours: 365, contacts: null, commissionPct: null });
    await server.close();
  });

  it('PUT règle les contacts et la commission d’une Entreprise ; absents, ils restent tels quels (spec offres v2)', async () => {
    const { server, magasin } = monter();
    const pose = await server.inject({
      method: 'PUT', url: `/ops/offre/${T1}`, headers: ops,
      payload: { entreprise: true, utilisateurs: null, contacts: 20000, commissionPct: 7, note: 'devis signé' },
    });
    expect(pose.statusCode).toBe(200);
    expect(pose.json()).toMatchObject({ contacts: 20000, commissionPct: 7 });
    const garde = await server.inject({
      method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { entreprise: true, utilisateurs: 12, note: 'trois de plus' },
    });
    expect(garde.statusCode).toBe(200);
    expect(magasin.reglages.get(T1)).toMatchObject({ utilisateurs: 12, contacts: 20000, commissionPct: 7 });
    await server.close();
  });

  it('🔴 PUT refuse une commission décimale ou hors de 0 à 100, et des contacts à 0 : 400, rien d’écrit', async () => {
    const { server, magasin } = monter();
    for (const extra of [{ commissionPct: 7.5 }, { commissionPct: -1 }, { commissionPct: 101 }, { contacts: 0 }, { contacts: 2.5 }]) {
      const res = await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { ...BASE, ...extra } });
      expect(res.statusCode, JSON.stringify(extra)).toBe(400);
    }
    expect(magasin.ecritures).toEqual([]);
    await server.close();
  });

  it('PUT sur un espace inconnu : 404, rien d’écrit, d’invalidé ni de journalisé', async () => {
    const { server, magasin } = monter();
    const { resultat: res, lignes } = await capturerJournal(() => server.inject({
      method: 'PUT', url: `/ops/offre/${INCONNU}`, headers: ops, payload: BASE,
    }));
    expect(res.statusCode).toBe(404);
    expect([magasin.ecritures.length, magasin.invalides.length]).toEqual([0, 0]);
    expect(lignes.filter((l) => l.msg === 'ops_offre')).toEqual([]);
    await server.close();
  });

  it('🔴 le plus ancien laisse sa place (lot 2 du 2026-11-24) : coché sur un Business ou une Entreprise, écrit et tracé ; refusé ailleurs', async () => {
    const { server, magasin } = monter();
    // Une Entreprise (l'état de départ du magasin) : cochée, écrite, avant et après dans la trace, la note facultative.
    const ok = await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { entreprise: true, utilisateurs: null, remplacerAnciens: true, note: '' } });
    expect(ok.statusCode).toBe(200);
    expect(magasin.ecritures.at(-1)!.reglage).toMatchObject({ remplacerAnciens: true });
    expect(magasin.reglages.get(T1)).toMatchObject({ remplacerAnciens: true });
    expect(magasin.audits.at(-1)!.detail).toMatchObject({ remplacerAnciens: true, remplacerAnciensAvant: false });
    // Ramené en Base avec la case cochée : 400, rien d'écrit ; décochée, elle passe.
    const avant = magasin.ecritures.length;
    expect((await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { ...BASE, remplacerAnciens: true } })).statusCode).toBe(400);
    expect(magasin.ecritures).toHaveLength(avant);
    expect((await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { ...BASE, remplacerAnciens: false } })).statusCode).toBe(200);
    expect(magasin.reglages.get(T1)).toMatchObject({ remplacerAnciens: false });
    await server.close();
  });

  it('🔴 les contacts sans message depuis X jours (0352) : réglés sur un Business ou une Entreprise, écrits et tracés ; refusés ailleurs, éteints partout', async () => {
    const { server, magasin } = monter();
    const ok = await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { entreprise: true, utilisateurs: null, contactsInactifsJours: 30, note: '' } });
    expect(ok.statusCode).toBe(200);
    expect(magasin.ecritures.at(-1)!.reglage).toMatchObject({ contactsInactifsJours: 30 });
    expect(magasin.reglages.get(T1)).toMatchObject({ contactsInactifsJours: 30 });
    expect(magasin.audits.at(-1)!.detail).toMatchObject({ contactsInactifsJours: 30, contactsInactifsJoursAvant: null });
    // Hors des bornes du CHECK : 400, rien d'écrit.
    const avant = magasin.ecritures.length;
    for (const jours of [0, 3651, 2.5]) {
      expect((await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { entreprise: true, utilisateurs: null, contactsInactifsJours: jours, note: '' } })).statusCode).toBe(400);
    }
    // Ramené en Base avec la règle réglée : 400 ; éteinte (`null`), elle passe.
    expect((await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { ...BASE, contactsInactifsJours: 7 } })).statusCode).toBe(400);
    expect(magasin.ecritures).toHaveLength(avant);
    expect((await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { ...BASE, contactsInactifsJours: null } })).statusCode).toBe(200);
    expect(magasin.reglages.get(T1)).toMatchObject({ contactsInactifsJours: null });
    await server.close();
  });

  it('🔴 PUT pose le Business : écrit, cache vidé, puis les avis du numéro oubliés et le complément du crédit, dans cet ordre', async () => {
    const { server, magasin } = monter();
    magasin.reglages.set(T1, { ...SANS_BUSINESS, ...ENTREPRISE, entreprise: false });
    const res = await server.inject({
      method: 'PUT', url: `/ops/offre/${T1}`, headers: ops,
      payload: { entreprise: false, utilisateurs: null, business: true, utilisateursBusiness: 6, note: 'Business signé, un utilisateur offert' },
    });
    expect(res.statusCode).toBe(200);
    expect(magasin.ecritures).toEqual([{ tenantId: T1, reglage: { entreprise: false, utilisateurs: null, business: true, utilisateursBusiness: 6 } }]);
    expect(magasin.invalides).toEqual([T1]);
    expect(magasin.gestesJoues).toEqual([`passage:${T1}`, `credit:${T1}`]);
    expect(res.json()).toMatchObject({ business: true, utilisateursBusiness: 6, gestes: { creditOffert: 9_000_000, finDuNumero: null, echecs: [] } });
    // Reposé alors qu'il l'est déjà : aucun geste de passage, rien n'est complété deux fois par la route.
    const encore = await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { entreprise: false, utilisateurs: null, business: true, note: 'rien ne change' } });
    expect(encore.json()).toMatchObject({ gestes: { creditOffert: null, finDuNumero: null, echecs: [] } });
    expect(magasin.gestesJoues).toEqual([`passage:${T1}`, `credit:${T1}`]);
    await server.close();
  });

  it('🔴 PUT pose un Business en essai : sa date écrite, effacée à la confirmation ; une date illisible, 400', async () => {
    // Révision du Crédit WhatsApp (2026-11-04, décision 1) : tant que l'essai du Business n'est pas confirmé, l'option
    // Crédit WhatsApp ne s'ouvre pas.
    const { server, magasin } = monter();
    magasin.reglages.set(T1, { ...SANS_BUSINESS, ...ENTREPRISE, entreprise: false });
    const FIN = '2026-11-18T00:00:00.000Z';
    const pose = await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { entreprise: false, utilisateurs: null, business: true, businessEssaiFinLe: FIN, note: 'Business en essai de 14 jours' } });
    expect(pose.statusCode).toBe(200);
    expect(magasin.ecritures[0]!.reglage.businessEssaiFinLe).toEqual(new Date(FIN));
    expect(pose.json()).toMatchObject({ business: true, businessEssaiFinLe: FIN });
    const confirme = await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { entreprise: false, utilisateurs: null, business: true, businessEssaiFinLe: null, note: 'Business confirmé' } });
    expect(confirme.json()).toMatchObject({ business: true, businessEssaiFinLe: null });
    for (const extra of [{ businessEssaiFinLe: 'demain' }, { businessEssaiFinLe: 14 }]) {
      expect((await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { ...BASE, business: true, ...extra } })).statusCode, JSON.stringify(extra)).toBe(400);
    }
    await server.close();
  });

  it('🔴 la conversion (lot C du Crédit WhatsApp) : un Business posé sans essai, ou son essai confirmé, la signale ; en essai ou déjà confirmé, non', async () => {
    const FIN = '2026-11-18T00:00:00.000Z';
    const poser = (server: Awaited<ReturnType<typeof monter>>['server'], payload: Record<string, unknown>) =>
      server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { entreprise: false, utilisateurs: null, note: 'Business', ...payload } });
    const direct = monter();
    direct.magasin.reglages.set(T1, { ...SANS_BUSINESS, ...ENTREPRISE, entreprise: false });
    expect((await poser(direct.server, { business: true })).statusCode).toBe(200);
    expect(direct.magasin.conversions).toEqual([T1]);
    // Déjà confirmé : un réglage de plus (ses utilisateurs) ne la redit pas.
    await poser(direct.server, { business: true, utilisateursBusiness: 6 });
    expect(direct.magasin.conversions).toEqual([T1]);
    await direct.server.close();
    const essai = monter();
    essai.magasin.reglages.set(T1, { ...SANS_BUSINESS, ...ENTREPRISE, entreprise: false });
    await poser(essai.server, { business: true, businessEssaiFinLe: FIN });
    expect(essai.magasin.conversions).toEqual([]);
    await poser(essai.server, { business: true, businessEssaiFinLe: null });
    expect(essai.magasin.conversions).toEqual([T1]);
    await essai.server.close();
  });

  it('🔴 une date d’essai du Business sur un espace qui ne sera pas en Business : 400, rien d’écrit (jaune 5 de la relecture du lot A)', async () => {
    // L'état EFFECTIF après l'écriture décide : le Business demandé, ou celui d'avant quand il n'est pas dit.
    const { server, magasin } = monter();
    magasin.reglages.set(T1, { ...SANS_BUSINESS, ...ENTREPRISE, entreprise: false });
    const FIN = '2026-11-18T00:00:00.000Z';
    for (const payload of [
      { entreprise: false, utilisateurs: null, businessEssaiFinLe: FIN, note: 'essai sans Business' },
      { entreprise: false, utilisateurs: null, business: false, businessEssaiFinLe: FIN, note: 'essai et retrait' },
      { entreprise: true, utilisateurs: null, businessEssaiFinLe: FIN, note: 'essai et Entreprise' },
    ]) {
      expect((await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload })).statusCode, payload.note).toBe(400);
    }
    // Un Business que l'Entreprise demandée fait tomber : la date n'a plus de Business où s'écrire.
    magasin.reglages.set(T1, { ...ENTREPRISE, entreprise: false, business: true, utilisateursBusiness: null, contactsBusiness: null, businessEssaiFinLe: null, remplacerAnciens: false, contactsInactifsJours: null, agenceDuMarchand: null });
    const versEntreprise = { entreprise: true, utilisateurs: null, businessEssaiFinLe: FIN, note: 'Entreprise et essai sur un Business' };
    expect((await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: versEntreprise })).statusCode).toBe(400);
    expect(magasin.ecritures).toEqual([]);
    // Un Business déjà posé, sans le redire : sa date s'écrit. Une confirmation (`null`) passe partout.
    const pose = await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { entreprise: false, utilisateurs: null, businessEssaiFinLe: FIN, note: 'essai du Business posé' } });
    expect(pose.statusCode).toBe(200);
    magasin.reglages.set(T1, { ...SANS_BUSINESS, ...ENTREPRISE, entreprise: false });
    const nul = await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { entreprise: false, utilisateurs: null, businessEssaiFinLe: null, note: 'confirmation sans Business' } });
    expect(nul.statusCode).toBe(200);
    await server.close();
  });

  it('🔴 PUT retire le Business : la fin du numéro fourni est demandée, à la date du retrait, et ses packs de contacts résiliés', async () => {
    const { server, magasin } = monter();
    magasin.reglages.set(T1, { ...ENTREPRISE, entreprise: false, business: true, utilisateursBusiness: null, contactsBusiness: null, businessEssaiFinLe: null, remplacerAnciens: false, contactsInactifsJours: null, agenceDuMarchand: null });
    const avant = Date.now();
    const res = await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { entreprise: false, utilisateurs: null, business: false, note: 'fin de l’essai' } });
    expect(res.statusCode).toBe(200);
    // 🔴 Les packs de contacts du Business (2026-11-26) : leur abonnement à part est résilié avec le Business.
    expect(magasin.gestesJoues).toEqual([`fin:${T1}`, `option:${T1}`, `packs:${T1}`]);
    expect(magasin.finiLe!.getTime()).toBeGreaterThanOrEqual(avant);
    expect(res.json()).toMatchObject({ business: false, gestes: { creditOffert: null, finDuNumero: 'porte', finDesPacks: 'resilie', echecs: [] } });
    await server.close();
  });

  it('🔴 la limite de contacts du Business (2026-11-25) : écrite donnée, inchangée absente, la grille rendue par null', async () => {
    const { server, magasin } = monter();
    magasin.reglages.set(T1, { ...SANS_BUSINESS, ...ENTREPRISE, entreprise: false, business: true });
    const poser = async (corps: Record<string, unknown>) => server.inject({
      method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { entreprise: false, utilisateurs: null, note: '', ...corps },
    });
    expect((await poser({ contactsBusiness: 6000 })).json()).toMatchObject({ business: true, contactsBusiness: 6000 });
    expect((await poser({ utilisateursBusiness: 7 })).json()).toMatchObject({ contactsBusiness: 6000, utilisateursBusiness: 7 });
    expect((await poser({ contactsBusiness: null })).json()).toMatchObject({ contactsBusiness: null });
    expect(magasin.ecritures.map((e) => e.reglage.contactsBusiness)).toEqual([6000, undefined, null]);
    expect(magasin.audits[0]!.detail).toMatchObject({ contactsBusiness: 6000, contactsBusinessAvant: null });
    expect(magasin.invalides).toEqual([T1, T1, T1]);
    // Un Business resté posé garde ses packs : aucune fin de droit.
    expect(magasin.gestesJoues).toEqual([]);
    await server.close();
  });

  it('🔴 l’Entreprise et le Business demandés ensemble : 400, rien d’écrit ni de geste', async () => {
    const { server, magasin } = monter();
    const res = await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { entreprise: true, utilisateurs: null, business: true, note: 'les deux' } });
    expect(res.statusCode).toBe(400);
    expect([magasin.ecritures.length, magasin.invalides.length, magasin.gestesJoues.length]).toEqual([0, 0, 0]);
    for (const extra of [{ business: 'oui' }, { utilisateursBusiness: 0 }, { utilisateursBusiness: 2.5 }, { contactsBusiness: 0 }, { contactsBusiness: 5000.5 }]) {
      expect((await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { ...BASE, ...extra } })).statusCode, JSON.stringify(extra)).toBe(400);
    }
    await server.close();
  });

  it('PUT pose l’Entreprise sur un Business : le Business tombe avec ses packs, sans fin du numéro (l’Entreprise le couvre)', async () => {
    const { server, magasin } = monter();
    magasin.reglages.set(T1, { ...ENTREPRISE, entreprise: false, business: true, utilisateursBusiness: 6, contactsBusiness: null, businessEssaiFinLe: null, remplacerAnciens: false, contactsInactifsJours: null, agenceDuMarchand: null });
    const res = await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { entreprise: true, utilisateurs: 20, note: 'devis Entreprise signé' } });
    expect(res.statusCode).toBe(200);
    expect(magasin.reglages.get(T1)).toMatchObject({ entreprise: true, business: false });
    // 🔴 La fin de droit des packs de contacts du Business, que l'Entreprise ne compte pas (2026-11-26) ; la reprise des
    // campagnes du Crédit WhatsApp, devenu illimité avec l'Entreprise, et le réglage de son Crédit IA (alertes réarmées, clé
    // remontée) ; aucune fin du numéro.
    expect(magasin.gestesJoues).toEqual([`packs:${T1}`, `reprise-credit:${T1}`, `ia-entreprise:${T1}`]);
    await server.close();
  });

  it('🔴 le plafond IA d’une Entreprise changé : ses alertes se réarment et sa clé remonte ; un autre réglage ne les touche pas', async () => {
    const { server, magasin } = monter();
    magasin.reglages.set(T1, { ...SANS_BUSINESS, ...ENTREPRISE, entreprise: true, plafondIaMoisEuros: null });
    const relever = await server.inject({
      method: 'PUT', url: `/ops/offre/${T1}`, headers: ops,
      payload: { entreprise: true, utilisateurs: 10, plafondIaMoisEuros: 400, note: 'client prévenu, plafond relevé' },
    });
    expect(relever.statusCode).toBe(200);
    expect(magasin.gestesJoues).toEqual([`ia-entreprise:${T1}`]);
    const commission = await server.inject({
      method: 'PUT', url: `/ops/offre/${T1}`, headers: ops,
      payload: { entreprise: true, utilisateurs: 10, commissionPct: 7, note: 'commission du devis' },
    });
    expect(commission.statusCode).toBe(200);
    expect(magasin.gestesJoues, 'le plafond inchangé ne rejoue rien').toEqual([`ia-entreprise:${T1}`]);
    await server.close();
  });

  it('🔴 un geste qui échoue n’annule pas la pose : les suivants jouent, la réponse le dit, le journal aussi', async () => {
    const { server, magasin } = monter();
    magasin.reglages.set(T1, { ...SANS_BUSINESS, ...ENTREPRISE, entreprise: false });
    magasin.echec = 'passage';
    const { resultat: res, lignes } = await capturerJournal(() => server.inject({
      method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { entreprise: false, utilisateurs: null, business: true, note: 'Business signé' },
    }));
    expect(res.statusCode).toBe(200);
    expect(magasin.reglages.get(T1)).toMatchObject({ business: true });
    expect(magasin.gestesJoues).toEqual([`passage:${T1}`, `credit:${T1}`]);
    expect(res.json()).toMatchObject({ gestes: { creditOffert: 9_000_000, echecs: ['passage'] } });
    expect(lignes.filter((l) => l.msg === 'ops_offre_geste_echoue')).toHaveLength(1);
    await server.close();
  });

  it('🔴 la fin des packs du Business qui échoue (Stripe) n’annule pas le retrait : la réponse le dit (2026-11-26)', async () => {
    const { server, magasin } = monter();
    magasin.reglages.set(T1, { ...ENTREPRISE, entreprise: false, business: true, utilisateursBusiness: null, contactsBusiness: null, businessEssaiFinLe: null, remplacerAnciens: false, contactsInactifsJours: null, agenceDuMarchand: null });
    magasin.echec = 'packs';
    const res = await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { entreprise: false, utilisateurs: null, business: false, note: 'fin du Business' } });
    expect(res.statusCode).toBe(200);
    expect(magasin.reglages.get(T1)).toMatchObject({ business: false });
    expect(res.json()).toMatchObject({ gestes: { finDesPacks: null, echecs: ['packs'] } });
    await server.close();
  });

  it('GET et PUT rendent les alertes : un Pro payé vivant, un numéro payé à part, un numéro fourni que plus rien ne couvrirait, un numéro sur la ligne sans crédit', async () => {
    const { server, magasin } = monter();
    magasin.alertes = { proPayeVivant: true, numeroSeulVivant: true, numeroFourniSansCouverture: false, ligneCreditWhatsappSansCredit: true, optionCreditWhatsappSansDroit: true, optionCreditWhatsappVivante: true };
    expect((await server.inject({ method: 'GET', url: `/ops/offre/${T1}`, headers: ops })).json()).toMatchObject({ alertes: magasin.alertes });
    const res = await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { entreprise: true, utilisateurs: null, note: 'inchangé' } });
    expect(res.json()).toMatchObject({ alertes: magasin.alertes });
    await server.close();
  });

  it('🔴 un réglage de l’offre en place passe SANS note ; poser ou retirer une offre la demande toujours (2026-11-24)', async () => {
    const { server, magasin } = monter();
    magasin.reglages.set(T1, { ...SANS_BUSINESS, ...SANS_CREDIT_WA, entreprise: true, utilisateurs: null, conservationJours: null, contacts: null, commissionPct: null });
    const reglage = await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { entreprise: true, utilisateurs: null, plafondIaMoisEuros: 50, note: '' } });
    expect(reglage.statusCode).toBe(200);
    const retrait = await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { entreprise: false, utilisateurs: null, note: '' } });
    expect(retrait.statusCode).toBe(400);
    const versBusiness = await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { entreprise: false, utilisateurs: null, business: true, note: '' } });
    expect(versBusiness.statusCode).toBe(400);
    await server.close();
  });

  it('⚠️ sans dépendance câblée, la route n’existe pas', async () => {
    const server = buildServer({ queue: new FakeQueue(), auth: acces.auth });
    expect((await server.inject({ method: 'GET', url: `/ops/offre/${T1}`, headers: ops })).statusCode).toBe(404);
    await server.close();
  });
});

describe('l’offre posée par l’exploitation, au journal des actions de l’espace (lot 5)', () => {
  it('🔴 l’exploitant pour acteur, l’espace pour cible, avant et après, jamais la note', async () => {
    const { server, magasin } = monter();
    const res = await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { ...BASE, conservationJours: 365 } });
    expect(res.statusCode).toBe(200);
    expect(magasin.audits).toEqual([{
      tenant: T1, acteur: { userId: null, email: ADRESSE_OPS }, action: 'ops.offre_posee', cible: { kind: 'tenant', id: T1 },
      detail: {
        entreprise: false, utilisateurs: null, conservationJours: 365, contacts: null, commissionPct: null,
        entrepriseAvant: true, utilisateursAvant: null, conservationJoursAvant: null, contactsAvant: null, commissionPctAvant: null,
        business: false, utilisateursBusiness: null, businessAvant: false, utilisateursBusinessAvant: null,
        contactsBusiness: null, contactsBusinessAvant: null,
        businessEssaiFinLe: null, businessEssaiFinLeAvant: null,
        commissionMessagesPct: null, commissionMessagesPctAvant: null,
        plafondIaMoisEuros: null, plafondIaMoisEurosAvant: null,
        remplacerAnciens: false, remplacerAnciensAvant: false,
        contactsInactifsJours: null, contactsInactifsJoursAvant: null,
      },
    }]);
    expect(JSON.stringify(magasin.audits)).not.toContain(BASE.note);
    await server.close();
  });
});

/**
 * LE CRÉDIT WHATSAPP D'UNE ENTREPRISE (plan du 2026-10-30, tâche 8 ; spec de l'Entreprise illimitée du 2026-11-02) : la
 * commission des messages négociée, posée avec l'offre. L'illimité ne se règle pas, toute Entreprise l'est : que la garde
 * le lise sur l'offre seule est tenu par `tests/credit-whatsapp-conditions.test.ts` ; ici, la route et ce qu'elle écrit.
 */
describe('le Crédit WhatsApp de l’Entreprise, posé avec l’offre', () => {
  it('🔴 l’ancien interrupteur d’open bar est refusé, quelle que soit sa valeur : 400, rien d’écrit ni de geste', async () => {
    const { server, magasin } = monter();
    for (const openBarWhatsapp of [true, false]) {
      const res = await server.inject({
        method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { entreprise: true, utilisateurs: null, openBarWhatsapp, note: 'devis' },
      });
      expect(res.statusCode, String(openBarWhatsapp)).toBe(400);
    }
    expect([magasin.ecritures.length, magasin.invalides.length, magasin.gestesJoues.length]).toEqual([0, 0, 0]);
    await server.close();
  });

  it('pose la commission des messages d’une Entreprise, et la trace la porte avant et après ; absente, elle reste', async () => {
    const { server, magasin } = monter();
    const res = await server.inject({
      method: 'PUT', url: `/ops/offre/${T1}`, headers: ops,
      payload: { entreprise: true, utilisateurs: null, commissionMessagesPct: 3, note: 'devis signé, messages facturés après' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ commissionMessagesPct: 3 });
    expect(res.json()).not.toHaveProperty('openBarWhatsapp');
    expect(magasin.audits[0]?.detail).toMatchObject({ commissionMessagesPct: 3, commissionMessagesPctAvant: null });
    await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { entreprise: true, utilisateurs: 12, note: 'plus d’utilisateurs' } });
    expect(magasin.reglages.get(T1)).toMatchObject({ commissionMessagesPct: 3 });
    await server.close();
  });

  it('🔴 l’ENTRÉE en Entreprise fait repartir les campagnes en pause faute de crédit, une fois ; y rester ou en sortir ne relance rien', async () => {
    const { server, magasin } = monter();
    magasin.reglages.set(T1, { ...SANS_BUSINESS, ...ENTREPRISE, entreprise: false });
    const poser = (payload: Record<string, unknown>) => server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload });
    await poser({ entreprise: true, utilisateurs: null, note: 'devis signé, messages facturés au contrat' });
    expect(magasin.gestesJoues.filter((g) => g.startsWith('reprise-credit'))).toEqual([`reprise-credit:${T1}`]);
    await poser({ entreprise: true, utilisateurs: 12, note: 'plus d’utilisateurs' });
    await poser({ entreprise: false, utilisateurs: null, note: 'fin du contrat' });
    expect(magasin.gestesJoues.filter((g) => g.startsWith('reprise-credit'))).toEqual([`reprise-credit:${T1}`]);
    await server.close();
  });

  it('l’Entreprise retirée garde la commission négociée, sans effet hors Entreprise', async () => {
    const { server, magasin } = monter();
    magasin.reglages.set(T1, { ...SANS_BUSINESS, ...ENTREPRISE, commissionMessagesPct: 3 });
    const res = await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: BASE });
    expect(res.statusCode).toBe(200);
    expect(magasin.reglages.get(T1)).toMatchObject({ entreprise: false, commissionMessagesPct: 3 });
    await server.close();
  });

  it('refuse une commission des messages hors de 0 à 100, ou décimale', async () => {
    const { server, magasin } = monter();
    for (const extra of [{ commissionMessagesPct: -1 }, { commissionMessagesPct: 101 }, { commissionMessagesPct: 2.5 }]) {
      const res = await server.inject({ method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { entreprise: true, utilisateurs: null, note: 'devis', ...extra } });
      expect(res.statusCode, JSON.stringify(extra)).toBe(400);
    }
    expect(magasin.ecritures).toHaveLength(0);
    await server.close();
  });
});

/**
 * LE PLAFOND DE SÉCURITÉ DE L'IA D'UNE ENTREPRISE (Entreprise illimitée, lot B) : posé avec le devis, en euros entiers,
 * `null` = le défaut de l'instance. Jamais 0 : la clé Vercel d'une Entreprise garde ce plafond d'avance, il lui faut un
 * nombre. Que l'accès au crédit le lise est tenu en base (`acces_credit_ia`, `tests/integration/acces-credit-ia.integration.test.ts`).
 */
describe('le plafond de sécurité de l’IA d’une Entreprise, posé avec l’offre', () => {
  it('se pose, se garde quand il est absent, revient au défaut par null, et la trace le porte avant et après', async () => {
    const { server, magasin } = monter();
    const poser = (extra: Record<string, unknown>) => server.inject({
      method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { entreprise: true, utilisateurs: null, note: 'devis', ...extra },
    });
    expect((await poser({ plafondIaMoisEuros: 250 })).json()).toMatchObject({ plafondIaMoisEuros: 250 });
    expect(magasin.audits[0]?.detail).toMatchObject({ plafondIaMoisEuros: 250, plafondIaMoisEurosAvant: null });
    await poser({});
    expect(magasin.reglages.get(T1)).toMatchObject({ plafondIaMoisEuros: 250 });
    await poser({ plafondIaMoisEuros: null });
    expect(magasin.reglages.get(T1)).toMatchObject({ plafondIaMoisEuros: null });
    await server.close();
  });

  it('🔴 refuse 0, un nombre négatif, une décimale ou plus d’un million : 400, rien d’écrit', async () => {
    const { server, magasin } = monter();
    for (const plafondIaMoisEuros of [0, -10, 12.5, 1_000_001, '100']) {
      const res = await server.inject({
        method: 'PUT', url: `/ops/offre/${T1}`, headers: ops, payload: { entreprise: true, utilisateurs: null, note: 'devis', plafondIaMoisEuros },
      });
      expect(res.statusCode, String(plafondIaMoisEuros)).toBe(400);
    }
    expect(magasin.ecritures).toHaveLength(0);
    await server.close();
  });
});
