import { describe, expect, it } from 'vitest';
import {
  blocDansLeScenario, borneDeSuspensionMs, coerceConfigRelance, decider, fiabiliteDeLAgenda, lancerRelance, lectureDAbonnement,
  motifDEcart, raisonConfigRelance, runRelanceSweep, RELANCE_GRACE_MS, RELANCE_PAR_PASSE, RELANCE_SUSPENSION_MAX_MS,
  type CompteAFiabiliser, type ConfigRelance, type Decision, type DepsLancementRelance, type DepsRelance, type FaitsDuContact,
  type Fiabilite, type Invitation, type LectureAbonnement, type Suspendue,
} from '../src/calendly/relance';
import type { AutomationRow } from '../src/automation/match';

/**
 * LA RELANCE DES INVITÉS QUI N'ONT PAS RÉSERVÉ (pilote Calendly du CSM, lot A ; spec
 * `docs/superpowers/specs/2026-12-06-relance-calendly-sans-rdv-design.md`) : la configuration, la fiabilité de l'agenda, la
 * décision, et le balayage sur un faux magasin qui tient les mêmes règles que le vrai (un état final ne bouge plus, une
 * suspendue évolue). Les vraies requêtes : `tests/integration/calendly-relances.integration.test.ts`.
 */

const T = 'tenant-1';
const WF_INVIT = '5f0c1d2e-3a4b-4c5d-8e6f-7a8b9c0d1e2f';
const CFG = { invitationWorkflowId: WF_INVIT, invitationNodeId: 'invit', delai: 24, unite: 'heures' } as const;
const H = 3600_000;
const MAINTENANT = Date.UTC(2026, 11, 8, 12, 0, 0);

function automation(over: Partial<AutomationRow> = {}): AutomationRow {
  return {
    id: 'a1', tenantId: T, name: 'Relance RDV', enabled: true, triggerKind: 'calendly_sans_rdv', triggerConfig: { ...CFG },
    conditionGroup: null, workflowId: 'wf-relance', startNodeId: null, cooldownSeconds: null, maxFiresPerHour: null,
    possedePar: null, accordMarketing: null, rayon: 'general', ...over,
  } as AutomationRow;
}

const fiche = (over: Partial<FaitsDuContact> = {}): FaitsDuContact => ({
  contactId: 'c1', bloque: false, desabonne: false, rdvDepuisInvitation: false, rdvActif: false, ...over,
});

describe('la configuration du déclencheur', () => {
  it('se relit quand elle est complète, uuid en minuscules et bloc sans espaces', () => {
    expect(coerceConfigRelance({ ...CFG, invitationWorkflowId: WF_INVIT.toUpperCase(), invitationNodeId: ' invit ' }))
      .toEqual({ invitationWorkflowId: WF_INVIT, invitationNodeId: 'invit', delai: 24, unite: 'heures' });
  });

  it.each([
    [{ ...CFG, invitationWorkflowId: 'wf1' }, 'invitationWorkflowId'],
    [{ ...CFG, invitationNodeId: '' }, 'invitationNodeId'],
    [{ ...CFG, invitationNodeId: 'x'.repeat(101) }, 'invitationNodeId'],
    [{ ...CFG, delai: 0 }, 'délai invalide'],
    [{ ...CFG, delai: 1.5 }, 'délai invalide'],
    [{ ...CFG, unite: 'semaines' }, 'délai invalide'],
    [{ ...CFG, delai: 4, unite: 'minutes' }, 'de 5 minutes'],
    [{ ...CFG, delai: 31, unite: 'jours' }, 'de 5 minutes'],
  ])('refuse %o', (cfg, raison) => {
    expect(raisonConfigRelance(cfg as Record<string, unknown>)).toContain(raison);
    expect(coerceConfigRelance(cfg as Record<string, unknown>)).toBeNull();
  });

  it('accepte les deux bornes : 5 minutes et 30 jours', () => {
    expect(coerceConfigRelance({ ...CFG, delai: 5, unite: 'minutes' })).not.toBeNull();
    expect(coerceConfigRelance({ ...CFG, delai: 30, unite: 'jours' })).not.toBeNull();
  });
});

describe('la fiabilité de l’agenda', () => {
  const compte = (over: Partial<CompteAFiabiliser> = {}): CompteAFiabiliser => ({
    compteId: 'k1', abonnementEtat: 'actif', abonnementUri: 'https://api.calendly.com/webhook_subscriptions/s1',
    rattrapageEnAttente: false, jetonRefuse: false, ...over,
  });
  const lu: LectureAbonnement = { ok: true, etat: 'active', retryStartedAt: null };
  const juger = async (
    comptes: CompteAFiabiliser[], lecture: LectureAbonnement | ((c: CompteAFiabiliser) => LectureAbonnement) = lu, console = true,
  ) => {
    const lectures: string[] = [];
    const f = await fiabiliteDeLAgenda({
      consoleOuverte: async () => console,
      comptes: async () => comptes,
      lireAbonnement: async (_t, c) => { lectures.push(c.compteId); return typeof lecture === 'function' ? lecture(c) : lecture; },
    }, T);
    return { f, lectures };
  };

  it('fiable : un compte actif, Calendly le dit actif sans livraison en souffrance', async () => {
    expect((await juger([compte()])).f).toEqual({ fiable: true });
  });

  it.each<[string, Partial<CompteAFiabiliser>, string]>([
    ['un jeton refusé', { jetonRefuse: true }, 'jeton_refuse'],
    ['un abonnement désactivé chez nous', { abonnementEtat: 'desactive' }, 'abonnement_inactif'],
    ['un abonnement jamais posé', { abonnementEtat: 'aucun', abonnementUri: null }, 'abonnement_inactif'],
    ['un rattrapage en attente', { rattrapageEnAttente: true }, 'rattrapage_en_cours'],
  ])('pas fiable sur %s, sans appeler Calendly', async (_q, over, motif) => {
    const { f, lectures } = await juger([compte({ compteId: 'k0' }), compte(over)]);
    expect(f).toEqual({ fiable: false, motif });
    expect(lectures).toEqual([]);
  });

  it('pas fiable hors offre, ni sans compte', async () => {
    expect((await juger([compte()], lu, false)).f).toEqual({ fiable: false, motif: 'hors_offre' });
    expect((await juger([])).f).toEqual({ fiable: false, motif: 'aucun_compte' });
  });

  it.each<[string, LectureAbonnement, string]>([
    ['une livraison réessayée par Calendly', { ok: true, etat: 'active', retryStartedAt: '2026-12-08T11:00:00Z' }, 'livraisons_en_retard'],
    ['un abonnement désactivé chez Calendly', { ok: true, etat: 'disabled', retryStartedAt: null }, 'abonnement_inactif'],
    ['un abonnement disparu', { ok: true, etat: 'absent', retryStartedAt: null }, 'abonnement_inactif'],
    ['un jeton refusé à la lecture', { ok: false, jeton: true }, 'jeton_refuse'],
    ['Calendly injoignable', { ok: false, jeton: false }, 'calendly_injoignable'],
  ])('pas fiable sur %s', async (_q, lecture, motif) => {
    expect((await juger([compte()], lecture)).f).toEqual({ fiable: false, motif });
  });

  it('TOUS les comptes de l’espace comptent : le second en panne suffit', async () => {
    const { f, lectures } = await juger(
      [compte({ compteId: 'k1' }), compte({ compteId: 'k2' })],
      (c) => (c.compteId === 'k2' ? { ok: true, etat: 'active', retryStartedAt: '2026-12-08T11:00:00Z' } : lu),
    );
    expect(f).toEqual({ fiable: false, motif: 'livraisons_en_retard' });
    expect(lectures).toEqual(['k1', 'k2']);
  });
});

describe('la décision pour une invitation', () => {
  const fiable = async (): Promise<Fiabilite> => ({ fiable: true });
  const enPanne = async (): Promise<Fiabilite> => ({ fiable: false, motif: 'calendly_injoignable' });

  it.each<[string, FaitsDuContact | null, boolean, Decision]>([
    ['fiche inconnue', null, false, { etat: 'ignoree', motif: 'fiche_inconnue' }],
    ['contact bloqué', fiche({ bloque: true }), false, { etat: 'ignoree', motif: 'contact_bloque' }],
    ['désabonné avant l’envoi', fiche({ desabonne: true }), false, { etat: 'ignoree', motif: 'desabonne' }],
    ['a réservé depuis l’invitation', fiche({ rdvDepuisInvitation: true }), false, { etat: 'ignoree', motif: 'a_reserve' }],
    ['un RDV encore actif', fiche({ rdvActif: true }), false, { etat: 'ignoree', motif: 'rdv_en_cours' }],
    ['déjà relancé sans RDV depuis', fiche(), true, { etat: 'ignoree', motif: 'deja_relance' }],
  ])('%s : écartée, même agenda en panne', async (_q, faits, deja, attendu) => {
    expect(await decider(faits, deja, enPanne)).toEqual(attendu);
  });

  it('rien ne l’écarte et l’agenda est fiable : publiée', async () => {
    expect(await decider(fiche(), false, fiable)).toEqual({ etat: 'publiee' });
  });

  it('rien ne l’écarte mais l’agenda ne l’est pas : suspendue, avec la cause', async () => {
    expect(await decider(fiche(), false, enPanne)).toEqual({ etat: 'suspendue', motif: 'calendly_injoignable' });
  });

  it('l’agenda n’est pas lu quand une règle a déjà tranché', async () => {
    let lu = 0;
    await decider(fiche({ rdvDepuisInvitation: true }), false, async () => { lu += 1; return { fiable: true }; });
    expect(lu).toBe(0);
  });
});

/** Un faux magasin qui tient les règles du vrai : la clé est le claim, une suspendue évolue quand sa décision change, un état
 * final ne bouge pas, et la publication se fait DANS l'écriture (elle lève : rien n'est écrit). */
function magasin(opts: {
  invitations?: Invitation[];
  suspendues?: Suspendue[];
  faits?: (waId: string, le: Date) => FaitsDuContact | null;
  deja?: boolean;
} = {}) {
  type Ligne = { etat: string; motif: string | null; tentatives: number; contactId: string | null; echeance: Date; inv: Invitation };
  const lignes = new Map<string, Ligne>();
  for (const s of opts.suspendues ?? []) {
    lignes.set(`a1:${s.id}`, { etat: 'suspendue', motif: s.motif, tentatives: 1, contactId: 'c1', echeance: s.echeance, inv: { id: s.id, waId: s.waId, le: s.le } });
  }
  const demandes: Array<{ depuis: Date; jusqua: Date; limite: number; cfg: ConfigRelance }> = [];
  const m: DepsRelance['magasin'] = {
    tenantsAvecRelance: async () => [T],
    invitationsAEcheance: async (_t, automationId, cfg, depuis, jusqua, limite) => {
      demandes.push({ depuis, jusqua, limite, cfg });
      return (opts.invitations ?? [])
        .filter((i) => i.le >= depuis && i.le <= jusqua && !lignes.has(`${automationId}:${i.id}`))
        .slice(0, limite);
    },
    suspendues: async (_t, automationId) => [...lignes.entries()]
      .filter(([k, l]) => k.startsWith(`${automationId}:`) && l.etat === 'suspendue')
      .map(([, l]) => ({ ...l.inv, motif: l.motif ?? 'inconnu', echeance: l.echeance })),
    faitsDuContact: async (_t, waId, le) => (opts.faits ? opts.faits(waId, le) : fiche()),
    dejaRelance: async () => opts.deja ?? false,
    ecrireDecision: async (_t, automationId, inv, echeance, contactId, d, publier) => {
      const k = `${automationId}:${inv.id}`;
      const l = lignes.get(k);
      const motif = d.etat === 'publiee' ? null : d.motif;
      if (l && (l.etat !== 'suspendue' || (d.etat === 'suspendue' && l.motif === motif))) return false;
      if (d.etat === 'publiee' && publier) await publier({ executeSql: async () => ({ rows: [] }) });
      lignes.set(k, {
        etat: d.etat, motif, tentatives: (l?.tentatives ?? 0) + 1,
        contactId: contactId ?? l?.contactId ?? null, echeance: l?.echeance ?? echeance, inv: l?.inv ?? inv,
      });
      return true;
    },
  };
  return { m, lignes, demandes };
}

function balayer(
  m: DepsRelance['magasin'],
  over: Partial<Omit<DepsRelance, 'magasin'>> & { maintenant?: number } = {},
) {
  const publiees: Array<{ waId: string; invitationId: string }> = [];
  let lectures = 0;
  const deps: DepsRelance = {
    magasin: m,
    automations: async () => [automation()],
    fiabilite: async () => { lectures += 1; return { fiable: true }; },
    publier: async (_t, ev) => { publiees.push({ waId: ev.waId, invitationId: ev.invitationId }); },
    toleranceMinutes: 60,
    now: () => over.maintenant ?? MAINTENANT,
    ...over,
  };
  return { run: () => runRelanceSweep(deps), publiees, lectures: () => lectures };
}

const inv = (id: string, heuresAvant: number, waId = `33600000${id}`): Invitation => ({ id, waId, le: new Date(MAINTENANT - heuresAvant * H) });

describe('le balayage', () => {
  it('relance l’invitation dont l’échéance est passée de plus de la grâce, et seulement elle', async () => {
    const { m, lignes, demandes } = magasin({
      invitations: [
        inv('1', 24 + 3 / 60), // échéance passée de 3 minutes : due
        inv('2', 24 + 1 / 60), // passée d'une minute seulement : dans la grâce, pas encore
        inv('3', 23), // pas encore
      ],
    });
    const b = balayer(m);
    expect(await b.run()).toMatchObject({ publiees: 1 });
    expect(b.publiees).toEqual([{ waId: '336000001', invitationId: '1' }]);
    expect(lignes.get('a1:1')).toMatchObject({ etat: 'publiee' });
    expect(lignes.has('a1:2')).toBe(false);
    // La fenêtre demandée : la tolérance (60 min) avant l'échéance la plus ancienne, la grâce après la plus récente.
    expect(demandes[0]!.jusqua.getTime()).toBe(MAINTENANT - 24 * H - RELANCE_GRACE_MS);
    expect(demandes[0]!.depuis.getTime()).toBe(MAINTENANT - 25 * H);
    expect(demandes[0]!.limite).toBe(RELANCE_PAR_PASSE);
  });

  it('une échéance dépassée de plus de la tolérance n’est plus candidate : rien n’est écrit ni publié', async () => {
    const { m, lignes } = magasin({ invitations: [inv('1', 24 + 2)] });
    const b = balayer(m);
    expect(await b.run()).toMatchObject({ publiees: 0, ignorees: 0 });
    expect(b.publiees).toEqual([]);
    expect(lignes.size).toBe(0);
  });

  it('deux passes à la suite ne publient qu’une fois (la ligne est le claim)', async () => {
    const { m } = magasin({ invitations: [inv('1', 24.1)] });
    const b = balayer(m);
    await b.run();
    await b.run();
    expect(b.publiees).toHaveLength(1);
  });

  it('un contact qui a réservé depuis l’invitation n’est pas relancé, et l’agenda n’est pas lu', async () => {
    const { m, lignes } = magasin({ invitations: [inv('1', 24.1)], faits: () => fiche({ rdvDepuisInvitation: true }) });
    const b = balayer(m);
    await b.run();
    expect(b.publiees).toEqual([]);
    expect(lignes.get('a1:1')).toMatchObject({ etat: 'ignoree', motif: 'a_reserve' });
    expect(b.lectures()).toBe(0);
  });

  it('un désabonnement avant l’envoi écarte la relance', async () => {
    const { m, lignes } = magasin({ invitations: [inv('1', 24.1)], faits: () => fiche({ desabonne: true }) });
    await balayer(m).run();
    expect(lignes.get('a1:1')).toMatchObject({ etat: 'ignoree', motif: 'desabonne' });
  });

  it('l’agenda inaccessible suspend avec la cause, puis la relance part quand il redevient fiable', async () => {
    const { m, lignes } = magasin({ invitations: [inv('1', 24.1)] });
    const panne = balayer(m, { fiabilite: async () => ({ fiable: false, motif: 'livraisons_en_retard' }) });
    expect(await panne.run()).toMatchObject({ suspendues: 1, publiees: 0 });
    expect(lignes.get('a1:1')).toMatchObject({ etat: 'suspendue', motif: 'livraisons_en_retard', tentatives: 1 });
    // La même cause à la passe suivante : rien n'est réécrit (une panne ne réécrit pas chaque suspendue chaque minute).
    expect(await panne.run()).toMatchObject({ suspendues: 0 });
    expect(lignes.get('a1:1')).toMatchObject({ tentatives: 1 });
    // Trois heures plus tard (au-delà de la tolérance d'une invitation neuve), l'agenda est revenu : elle part quand même.
    const retour = balayer(m, { maintenant: MAINTENANT + 3 * H });
    expect(await retour.run()).toMatchObject({ publiees: 1 });
    expect(lignes.get('a1:1')).toMatchObject({ etat: 'publiee', tentatives: 2 });
  });

  it('une suspendue qui réserve entre-temps est écartée à la passe suivante', async () => {
    let reserve = false;
    const { m, lignes } = magasin({ invitations: [inv('1', 24.1)], faits: () => fiche({ rdvDepuisInvitation: reserve }) });
    await balayer(m, { fiabilite: async () => ({ fiable: false, motif: 'calendly_injoignable' }) }).run();
    reserve = true;
    await balayer(m).run();
    expect(lignes.get('a1:1')).toMatchObject({ etat: 'ignoree', motif: 'a_reserve' });
  });

  it('toujours suspendue au-delà de sa borne : abandonnée, avec la dernière cause, sans relire l’agenda', async () => {
    const echeance = new Date(MAINTENANT - RELANCE_SUSPENSION_MAX_MS - 60_000);
    const s: Suspendue = { id: '9', waId: '336000009', le: new Date(echeance.getTime() - 24 * H), echeance, motif: 'jeton_refuse' };
    const { m, lignes } = magasin({ suspendues: [s] });
    const b = balayer(m);
    expect(await b.run()).toMatchObject({ abandonnees: 1, publiees: 0 });
    expect(lignes.get('a1:9')).toMatchObject({ etat: 'abandonnee', motif: 'jeton_refuse' });
    expect(b.lectures()).toBe(0);
  });

  it('une relance « 10 minutes » suspendue est abandonnée après une heure, pas le lendemain', async () => {
    const echeance = new Date(MAINTENANT - 61 * 60_000);
    const s: Suspendue = { id: '8', waId: '336000008', le: new Date(echeance.getTime() - 10 * 60_000), echeance, motif: 'calendly_injoignable' };
    const { m, lignes } = magasin({ suspendues: [s] });
    await balayer(m, { automations: async () => [automation({ triggerConfig: { ...CFG, delai: 10, unite: 'minutes' } })] }).run();
    expect(lignes.get('a1:8')).toMatchObject({ etat: 'abandonnee' });
  });

  it('la borne d’une suspendue : le délai de la relance, entre la tolérance et 24 h', () => {
    expect(borneDeSuspensionMs(10 * 60_000, 60 * 60_000)).toBe(60 * 60_000);
    expect(borneDeSuspensionMs(6 * H, 60 * 60_000)).toBe(6 * H);
    expect(borneDeSuspensionMs(72 * H, 60 * 60_000)).toBe(RELANCE_SUSPENSION_MAX_MS);
  });

  it('🔴 un contact déjà relancé par cette automation, sans RDV depuis, ne l’est pas une seconde fois', async () => {
    const { m, lignes } = magasin({ invitations: [inv('1', 24.1)], deja: true });
    const b = balayer(m);
    await b.run();
    expect(b.publiees).toEqual([]);
    expect(lignes.get('a1:1')).toMatchObject({ etat: 'ignoree', motif: 'deja_relance' });
  });

  it('🔴 la boucle d’une relance qui renvoie l’invitation s’arrête à la première relance', async () => {
    // Le montage du relecteur : la relance renvoie le bloc d'invitation (un « Aller à »), ce qui fait une invitation neuve
    // chaque jour. Le faux magasin répond « déjà relancé » dès qu'une relance a été publiée pour ce contact.
    const relances: string[] = [];
    const invitations: Invitation[] = [inv('1', 24.1, '33611')];
    const { m } = magasin({ invitations });
    const dejaReel: DepsRelance['magasin'] = { ...m, dejaRelance: async () => relances.length > 0 };
    for (let jour = 0; jour < 4; jour += 1) {
      const b = balayer(dejaReel, {
        maintenant: MAINTENANT + jour * 24 * H,
        publier: async (_t, ev) => {
          relances.push(ev.invitationId);
          // La relance renvoie le bloc : une nouvelle invitation, datée de la relance.
          invitations.push({ id: `renvoi-${jour}`, waId: '33611', le: new Date(MAINTENANT + jour * 24 * H) });
        },
      });
      await b.run();
    }
    expect(relances).toEqual(['1']);
  });

  it('l’agenda se lit une fois par espace et par passe, même pour plusieurs relances', async () => {
    const { m } = magasin({ invitations: [inv('1', 24.1), inv('2', 24.2), inv('3', 24.3)] });
    const b = balayer(m);
    await b.run();
    expect(b.publiees).toHaveLength(3);
    expect(b.lectures()).toBe(1);
  });

  it('une lecture de l’agenda qui lève suspend (« Calendly injoignable »), la passe ne tombe pas', async () => {
    const { m, lignes } = magasin({ invitations: [inv('1', 24.1)] });
    const journal: string[] = [];
    await balayer(m, { fiabilite: async () => { throw new Error('réseau'); }, log: (l) => journal.push(l) }).run();
    expect(lignes.get('a1:1')).toMatchObject({ etat: 'suspendue', motif: 'calendly_injoignable' });
    expect(journal.join('\n')).toContain('réseau');
  });

  it('🔴 une publication qui échoue n’écrit rien (même transaction) : la passe lève, la suivante reprend l’invitation', async () => {
    const { m, lignes } = magasin({ invitations: [inv('1', 24.1)] });
    let echoue = true;
    const publiees: string[] = [];
    const b = balayer(m, { publier: async (_t, ev) => { if (echoue) throw new Error('file'); publiees.push(ev.invitationId); } });
    await expect(b.run()).rejects.toThrow('1 automation(s) de relance Calendly en échec');
    expect(lignes.has('a1:1')).toBe(false);
    echoue = false;
    await b.run();
    expect(publiees).toEqual(['1']);
  });

  it('une automation mal configurée est ignorée et dite, les autres passent', async () => {
    const { m } = magasin({ invitations: [inv('1', 24.1)] });
    const journal: string[] = [];
    const b = balayer(m, {
      automations: async () => [automation({ id: 'casse', name: 'Cassée', triggerConfig: { delai: 24 } }), automation()],
      log: (l) => journal.push(l),
    });
    await b.run();
    expect(b.publiees).toHaveLength(1);
    expect(journal.join('\n')).toContain('Cassée');
  });

  it('le délai de l’automation compte : 10 minutes', async () => {
    const { m } = magasin({ invitations: [{ id: '1', waId: '336000001', le: new Date(MAINTENANT - 13 * 60_000) }] });
    const b = balayer(m, { automations: async () => [automation({ triggerConfig: { ...CFG, delai: 10, unite: 'minutes' } })] });
    await b.run();
    expect(b.publiees).toHaveLength(1);
  });
});

describe('le job d’une relance, juste avant de la lancer', () => {
  const EV = { kind: 'calendly_sans_rdv' as const, waId: '33611', automationId: 'a1', invitationId: 'i1' };
  function job(opts: { etat?: string | null; faits?: FaitsDuContact | null; noterLeve?: boolean } = {}) {
    const trace = { lance: 0, ecarte: [] as string[], issues: [] as string[], journal: [] as string[] };
    const deps: DepsLancementRelance = {
      relance: async () => (opts.etat === null ? null : { invitationLe: new Date(MAINTENANT - 24 * H), etat: opts.etat ?? 'publiee' }),
      faitsDuContact: async () => (opts.faits === undefined ? fiche() : opts.faits),
      ecarter: async (_t, _a, _i, motif) => { trace.ecarte.push(motif); },
      noterIssue: async (_t, _a, _i, issue) => { if (opts.noterLeve) throw new Error('base'); trace.issues.push(issue); },
      log: (m) => trace.journal.push(m),
    };
    return { deps, trace };
  }

  it('publiée et rien ne l’écarte : lancée, et l’issue est écrite (relancée ou non partie)', async () => {
    const a = job();
    expect(await lancerRelance(a.deps, T, EV, async () => { a.trace.lance += 1; return 1; })).toBe('relancee');
    expect(a.trace).toMatchObject({ lance: 1, issues: ['relancee'] });
    const b = job();
    expect(await lancerRelance(b.deps, T, EV, async () => 0)).toBe('non_partie');
    expect(b.trace.issues).toEqual(['non_partie']);
  });

  it('🔴 une réservation faite depuis la décision retient la relance : écartée, jamais lancée', async () => {
    const a = job({ faits: fiche({ rdvDepuisInvitation: true }) });
    expect(await lancerRelance(a.deps, T, EV, async () => { a.trace.lance += 1; return 1; })).toBe('ecartee');
    expect(a.trace).toMatchObject({ lance: 0, ecarte: ['a_reserve'], issues: [] });
  });

  it('🔴 une relance déjà traitée (un job relivré) ou inconnue ne se relance pas', async () => {
    for (const etat of ['relancee', 'non_partie', 'ignoree', null]) {
      const a = job({ etat });
      expect(await lancerRelance(a.deps, T, EV, async () => { a.trace.lance += 1; return 1; })).toBe('deja_traitee');
      expect(a.trace.lance).toBe(0);
    }
  });

  it('une issue qui ne s’écrit pas reste « publiée » (visible), sans faire relancer le job', async () => {
    const a = job({ noterLeve: true });
    expect(await lancerRelance(a.deps, T, EV, async () => 1)).toBe('relancee');
    expect(a.trace.journal.join('\n')).toContain('non écrite');
  });
});

describe('ce que la fiabilité lit de Calendly, et ce que les faits écartent', () => {
  const abo = { uri: 'https://api.calendly.com/webhook_subscriptions/s1', url: 'https://api.exemple/c', etat: 'active' as const };
  it.each<[string, Parameters<typeof lectureDAbonnement>[0], LectureAbonnement]>([
    ['un abonnement actif', { ok: true, abonnement: { ...abo, retryStartedAt: null } }, { ok: true, etat: 'active', retryStartedAt: null }],
    ['une livraison réessayée', { ok: true, abonnement: { ...abo, retryStartedAt: '2026-12-08T11:00:00Z' } }, { ok: true, etat: 'active', retryStartedAt: '2026-12-08T11:00:00Z' }],
    ['un abonnement disparu (404)', { ok: true, abonnement: null }, { ok: true, etat: 'absent', retryStartedAt: null }],
    ['un jeton refusé', { ok: false, cause: 'jeton', statut: 401 }, { ok: false, jeton: true }],
    ['des droits manquants', { ok: false, cause: 'droits', statut: 403 }, { ok: false, jeton: true }],
    ['une panne', { ok: false, cause: 'panne', statut: 503 }, { ok: false, jeton: false }],
  ])('%s', (_q, lu, attendu) => {
    expect(lectureDAbonnement(lu)).toEqual(attendu);
  });

  it('les motifs d’écart, dans l’ordre', () => {
    expect(motifDEcart(null)).toBe('fiche_inconnue');
    expect(motifDEcart(fiche({ bloque: true, desabonne: true }))).toBe('contact_bloque');
    expect(motifDEcart(fiche({ desabonne: true, rdvDepuisInvitation: true }))).toBe('desabonne');
    expect(motifDEcart(fiche({ rdvDepuisInvitation: true, rdvActif: true }))).toBe('a_reserve');
    expect(motifDEcart(fiche({ rdvActif: true }))).toBe('rdv_en_cours');
    expect(motifDEcart(fiche())).toBeNull();
  });

  it('le bloc d’invitation : dans le publié ou dans le brouillon', () => {
    const g = (ids: string[]) => ({ nodes: ids.map((id) => ({ id })) });
    expect(blocDansLeScenario(null, 'b')).toBe('scenario_inconnu');
    expect(blocDansLeScenario({ graph: g(['b']), draftGraph: null }, 'b')).toBe('ok');
    expect(blocDansLeScenario({ graph: g([]), draftGraph: g(['b']) }, 'b')).toBe('ok');
    expect(blocDansLeScenario({ graph: g(['a']), draftGraph: g(['c']) }, 'b')).toBe('bloc_inconnu');
  });
});
