import { describe, it, expect } from 'vitest';
import { OUTILS_HUBSPOT, type DepsHubspotMcp } from '../src/mcp/outils-hubspot';
import type { DepsMcp, OutilMcp } from '../src/mcp/outils';
import { RefusOutil } from '../src/mcp/saisie';
import { ConnecteurEnReveil, HubspotServiceError } from '../src/crm/hubspot-service';
import type { HubspotPortalLink, ModeTaches } from '../src/account/types';
import type { ChoixHubspotEcrit } from '../src/settings/store.pg';
import type { LigneEspace } from '../src/hubspot/inbox';
import type { Fonction } from '../src/offres/offres';
import type { AuditSink } from '../src/audit/journal';
import { mcpHubspotInerte } from './routes-inertes';

/**
 * LES SIX OUTILS HUBSPOT DE CLAUDE (lot 7 du CSM virtuel, livraison 7.8), devant un portail, un choix, une Inbox et des
 * numéros en mémoire : les MÊMES fonctions que Tools > Intégrations > HubSpot et l'Accueil (`choisirFonctionsHubspot`,
 * `brancherInboxHubspot`, `basculerSynchroHubspot`, `deconnecterPortailHubspot`, `lienInstallationHubspot`). Les magasins
 * passés entiers sont des classes dont les méthodes lisent `this` : un appel détaché casserait ici. Leur fonction d'offre et
 * leurs annotations sont tenues par `tests/mcp-serveur.test.ts`, la parité de leurs entrées par `tests/parite-champs.test.ts`.
 */
const T = 't-hub';
const AUTRE = 't-autre';
const MOI = { userId: 'u-admin', autorisationId: 'aut-1' };
const outil = (nom: string): OutilMcp => OUTILS_HUBSPOT.find((o) => o.nom === nom)!;
const DATE = new Date('2026-11-20T10:00:00.000Z');

/** L'Inbox HubSpot de l'espace, rangée par espace comme `PgInboxHubspotStore`. */
class FausseInbox {
  readonly boites = new Map<string, string>();
  readonly lignes = new Map<string, LigneEspace>();
  async lireBoite(t: string): Promise<string | null> { return this.boites.get(t) ?? null; }
  async brancher(t: string, b: string): Promise<void> { this.boites.set(t, b); }
  async debrancher(t: string): Promise<void> { this.boites.delete(t); }
  async ligne(t: string): Promise<LigneEspace | null> { return this.lignes.get(t) ?? null; }
}

/** Les numéros, rangés par espace : couper un numéro relié le met en pause, le rallumer le reprend (`resumedFrom`). */
class FauxNumeros {
  readonly n = new Map<string, { tenant: string; relie: boolean; pause: string | null }>();
  readonly coupes: string[] = [];
  async getPhoneNumber(): Promise<null> { return null; }
  async saveStatus(): Promise<void> { throw new Error('saveStatus ne devrait pas être appelée'); }
  async setHubspotConnected(id: string, t: string, connected: boolean): Promise<{ updated: boolean; resumedFrom: string | null }> {
    const x = this.n.get(id);
    if (!x || x.tenant !== t) return { updated: false, resumedFrom: null };
    const resumedFrom = connected && x.pause !== null ? x.pause : null;
    // Le format que rend la base (`hubspot_paused_at` en texte) : l'outil le rend en ISO (essai 363).
    if (!connected && x.relie) x.pause = '2026-12-08 09:00:00.123456+00';
    if (connected) x.pause = null;
    x.relie = connected;
    return { updated: true, resumedFrom };
  }
  async disconnectHubspotTenant(t: string): Promise<{ updated: boolean }> {
    this.coupes.push(t);
    for (const x of this.n.values()) if (x.tenant === t) { x.relie = false; x.pause = null; }
    return { updated: true };
  }
}

interface Options {
  portail?: HubspotPortalLink | 'reveil';
  fonctions?: Fonction[];
  valideLe?: Date | null;
  tachesEnPanne?: boolean;
  boites?: 'liste' | 'reconsent' | 'panne';
  sansNumero?: boolean;
  deconnexion?: 'ok' | 'panne' | 'absente';
  catchupEnPanne?: boolean;
  sansConnecteur?: boolean;
}

function monter(o: Options = {}) {
  const choix = new Map<string, ChoixHubspotEcrit & { valideLe: Date | null }>([[T, {
    analyse: true, passage: true, injoignable: true, reponse: false, modeles: false, workflows: false, automations: false,
    stop: true, listes: false, valideLe: o.valideLe === undefined ? DATE : o.valideLe,
  }]]);
  const ecrits: ChoixHubspotEcrit[] = [];
  const modes: ModeTaches[] = [];
  const allumages: string[] = [];
  const branchements: Array<{ quoi: 'brancher' | 'debrancher'; inboxId?: string; nom?: string; ligne: string }> = [];
  const rattrapages: string[] = [];
  const journal: Array<{ tenant: string; userId: string | null; action: string; detail: unknown }> = [];
  const audit: AuditSink = async (t, acteur, action, _cible, detail) => { journal.push({ tenant: t, userId: acteur.userId, action, detail }); };
  const inbox = new FausseInbox();
  if (!o.sansNumero) inbox.lignes.set(T, { affichage: '+33 6 12 34 56 78', connectee: true, enPause: false });
  const numeros = new FauxNumeros();
  if (!o.sansNumero) numeros.n.set('pn-1', { tenant: T, relie: o.valideLe === null ? false : true, pause: null });
  numeros.n.set('pn-autre', { tenant: AUTRE, relie: true, pause: null });
  const fonctions = new Set<Fonction>(o.fonctions ?? ['console', 'inbox', 'hubspot', 'analyse']);

  const hubspot: DepsHubspotMcp = {
    connecteur: o.sansConnecteur ? null : {
      choix: {
        poserChoix: async (t, c) => {
          ecrits.push(c);
          const avant = choix.get(t)!;
          const valideLe = avant.valideLe ?? new Date('2026-12-08T10:00:00.000Z');
          choix.set(t, { ...c, valideLe });
          return { choix: { ...c, valideLe }, listes: c.listes, premiereValidation: avant.valideLe === null };
        },
        fonctions: async () => fonctions,
        choixEnVigueur: async (t) => {
          const c = choix.get(t)!;
          return { ...c };
        },
        portail: async () => {
          if (o.portail === 'reveil') throw new ConnecteurEnReveil();
          return o.portail ?? { connected: true, hubId: '123456', hubDomain: 'messagingme.fr', listsScopeGranted: true, routingMode: 'hubspot_native' };
        },
        numeroPrincipal: async (t) => {
          if (o.sansNumero) return null;
          const x = [...numeros.n.entries()].find(([, v]) => v.tenant === t);
          return x ? { id: x[0], hubspotConnected: x[1].relie, hubspotPausedAt: x[1].pause } : null;
        },
        allumerSynchro: async (id, t) => { allumages.push(id); await numeros.setHubspotConnected(id, t, true); },
        poserModeTaches: async (_t, mode) => {
          if (o.tachesEnPanne) throw new Error('connecteur muet');
          modes.push(mode);
          return mode;
        },
      },
      inbox: {
        store: inbox,
        fonctions: async () => fonctions,
        connecteur: {
          boites: async () => {
            if (o.boites === 'reconsent') throw new HubspotServiceError(409, 'portees_inbox_manquantes', false);
            if (o.boites === 'panne') throw new HubspotServiceError(503, undefined, true);
            return { boites: [{ id: '42', nom: 'Support', type: 'HELP_DESK' }, { id: '43', nom: 'Ventes', type: null }], affectation: true };
          },
          brancher: async (c) => { branchements.push({ quoi: 'brancher', inboxId: c.inboxId, nom: c.nom, ligne: c.ligne }); },
          debrancher: async (c) => { branchements.push({ quoi: 'debrancher', ligne: c.ligne }); },
        },
      },
    },
    installation: { connectorPublicUrl: 'https://hubspot.connecteur.test/', serviceSecret: 'secret-de-service', audit, now: () => 1_765_000_000_000 },
    compte: {
      numeros,
      ...(o.deconnexion === 'absente' ? {} : {
        disconnectHubspot: async () => {
          if (o.deconnexion === 'panne') throw new Error('connecteur muet');
          return { disconnected: true, revoked: true };
        },
      }),
      enqueueHubspotCatchup: async (t) => {
        if (o.catchupEnPanne) throw new Error('file indisponible');
        rattrapages.push(t);
      },
      audit,
    },
    // Les automations (livraison 7.9) ont leurs propres tests (`tests/mcp-hubspot-lignes.test.ts`).
    lignes: mcpHubspotInerte.hubspot.lignes,
    etapes: null,
    // Les champs et les listes (livraison 7.10) : `tests/mcp-hubspot-donnees.test.ts`.
    champs: null,
    listes: null,
  };
  return { deps: { hubspot } as unknown as DepsMcp, choix, ecrits, modes, allumages, branchements, rattrapages, journal, inbox, numeros };
}

const refusDe = (p: Promise<unknown>) => p.then(() => { throw new Error('refus attendu'); }, (e: unknown) => e);

describe('get_hubspot_state', () => {
  it('lit le portail, les fonctions, la synchro du numéro principal et l’Inbox, comme l’écran HubSpot', async () => {
    const m = monter();
    m.inbox.boites.set(T, '42');
    expect(await outil('get_hubspot_state').executer(m.deps, T, {}, MOI)).toEqual({
      connected: true,
      portal: { hub_id: '123456', domain: 'messagingme.fr', lists_scope_granted: true, create_tasks: false },
      features: {
        validated_at: DATE.toISOString(), analysis: true, handover: true, unreachable: true, reply: false, templates: false,
        workflows: false, automations: false, stop: true, lists: false,
      },
      sync: { phone_number_id: 'pn-1', active: true, paused_at: null },
      inbox: {
        inbox_id: '42', line: '+33612345678',
        inboxes: [{ id: '42', name: 'Support', type: 'HELP_DESK' }, { id: '43', name: 'Ventes', type: null }],
        assignment_granted: true, unreadable: null,
      },
      next_step: null,
    });
  });

  it('dit ce qui reste : relier le portail, puis valider le choix', async () => {
    const sansPortail = monter({ portail: { connected: false } });
    expect(await outil('get_hubspot_state').executer(sansPortail.deps, T, {}, MOI)).toMatchObject({ connected: false, portal: null, next_step: expect.stringContaining('connect_hubspot') });
    const jamaisValide = monter({ valideLe: null });
    expect(await outil('get_hubspot_state').executer(jamaisValide.deps, T, {}, MOI)).toMatchObject({ next_step: expect.stringContaining('set_hubspot_features') });
  });

  it('les boîtes illisibles se disent, sans faire tomber la lecture ; sans numéro, ni ligne ni synchro', async () => {
    expect(await outil('get_hubspot_state').executer(monter({ boites: 'reconsent' }).deps, T, {}, MOI)).toMatchObject({ inbox: { inboxes: null, unreadable: 'inbox_scopes_missing' } });
    expect(await outil('get_hubspot_state').executer(monter({ boites: 'panne' }).deps, T, {}, MOI)).toMatchObject({ inbox: { inboxes: null, unreadable: 'connector_unavailable' } });
    expect(await outil('get_hubspot_state').executer(monter({ sansNumero: true }).deps, T, {}, MOI)).toMatchObject({ sync: null, inbox: { line: null, unreadable: 'no_number' } });
  });

  it('🔴 un connecteur qui se réveille est un refus à retenter ; une instance sans connecteur le dit', async () => {
    expect(await refusDe(outil('get_hubspot_state').executer(monter({ portail: 'reveil' }).deps, T, {}, MOI)))
      .toMatchObject({ code: 'unavailable', precisions: { reessayerDansS: 20 } });
    const sans = await refusDe(outil('get_hubspot_state').executer(monter({ sansConnecteur: true }).deps, T, {}, MOI));
    expect(sans).toBeInstanceOf(RefusOutil);
    expect(sans).toMatchObject({ code: 'unavailable', message: expect.stringContaining('pas branché') });
  });
});

describe('set_hubspot_features', () => {
  it('🔴 un champ omis garde sa valeur en vigueur ; seul ce qui est donné change', async () => {
    const m = monter();
    const r = await outil('set_hubspot_features').executer(m.deps, T, { reply: true, templates: true }, MOI);
    expect(m.ecrits).toEqual([{
      analyse: true, passage: true, injoignable: true, reponse: true, modeles: true, workflows: false, automations: false, stop: true, listes: false,
    }]);
    expect(r).toMatchObject({ features: { reply: true, templates: true, analysis: true, handover: true, stop: true }, first_validation: false });
    expect(r).not.toHaveProperty('tasks_applied');
    expect(m.modes).toEqual([]);
  });

  it('les modèles ne valent qu’avec la réponse : l’éteindre les éteint', async () => {
    const m = monter();
    await outil('set_hubspot_features').executer(m.deps, T, { reply: true, templates: true }, MOI);
    await outil('set_hubspot_features').executer(m.deps, T, { reply: false }, MOI);
    expect(m.ecrits[1]).toMatchObject({ reponse: false, modeles: false });
  });

  it('🔴 l’offre ne se juge qu’à l’allumage : refusé avec le lien de l’offre, rien d’écrit ; éteindre passe toujours', async () => {
    const m = monter({ fonctions: ['console', 'inbox'] });
    const refus = await refusDe(outil('set_hubspot_features').executer(m.deps, T, { workflows: true }, MOI));
    expect(refus).toMatchObject({ code: 'plan_required', precisions: { cause: 'plan_feature_unavailable', action: expect.any(String) } });
    expect(m.ecrits).toEqual([]);
    // L'analyse est déjà allumée : la laisser, ou l'éteindre, n'est jamais refusé.
    await outil('set_hubspot_features').executer(m.deps, T, { analysis: false }, MOI);
    expect(m.ecrits).toEqual([expect.objectContaining({ analyse: false })]);
  });

  it('🔴 create_tasks ne part que s’il est donné, et son échec se dit sans défaire le reste', async () => {
    const m = monter();
    expect(await outil('set_hubspot_features').executer(m.deps, T, { create_tasks: true }, MOI)).toMatchObject({ create_tasks: true, tasks_applied: true });
    expect(m.modes).toEqual(['mm_routing']);
    const panne = monter({ tachesEnPanne: true });
    expect(await outil('set_hubspot_features').executer(panne.deps, T, { stop: false, create_tasks: false }, MOI)).toMatchObject({
      features: { stop: false }, create_tasks: null, tasks_applied: false,
    });
    expect(panne.ecrits).toHaveLength(1);
  });

  it('🔴 create_tasks seul ne valide pas en silence un choix jamais fait (relecture de la 7.8)', async () => {
    const m = monter({ valideLe: null });
    expect(await refusDe(outil('set_hubspot_features').executer(m.deps, T, { create_tasks: true }, MOI))).toMatchObject({ code: 'invalid_args' });
    expect(m.ecrits).toEqual([]);
    expect(m.allumages).toEqual([]);
    expect(m.modes).toEqual([]);
  });

  it('la première validation allume la synchro du numéro principal', async () => {
    const m = monter({ valideLe: null });
    expect(await outil('set_hubspot_features').executer(m.deps, T, { handover: true }, MOI)).toMatchObject({ first_validation: true });
    expect(m.allumages).toEqual(['pn-1']);
  });

  it('🔴 sans portail relié ou au réveil du connecteur : refusé, rien d’écrit', async () => {
    const sans = monter({ portail: { connected: false } });
    expect(await refusDe(outil('set_hubspot_features').executer(sans.deps, T, { stop: false }, MOI))).toMatchObject({ code: 'conflict', precisions: { cause: 'hubspot_non_relie' } });
    expect(sans.ecrits).toEqual([]);
    const reveil = monter({ portail: 'reveil' });
    expect(await refusDe(outil('set_hubspot_features').executer(reveil.deps, T, { stop: false }, MOI))).toMatchObject({ code: 'unavailable', precisions: { reessayerDansS: 20 } });
    expect(reveil.ecrits).toEqual([]);
  });

  it('rien à régler, ou une valeur qui n’est pas un booléen : refusé avant tout appel', async () => {
    const m = monter();
    for (const args of [{}, { reply: 'oui' }, { create_tasks: 1 }]) {
      expect(await refusDe(outil('set_hubspot_features').executer(m.deps, T, args, MOI)), JSON.stringify(args)).toMatchObject({ code: 'invalid_args' });
    }
    expect(m.ecrits).toEqual([]);
  });
});

describe('set_hubspot_inbox', () => {
  it('branche la ligne sur une boîte ; en changer débranche d’abord ; null débranche', async () => {
    const m = monter();
    expect(await outil('set_hubspot_inbox').executer(m.deps, T, { inbox_id: '42' }, MOI)).toEqual({ inbox_id: '42' });
    await outil('set_hubspot_inbox').executer(m.deps, T, { inbox_id: '43' }, MOI);
    expect(await outil('set_hubspot_inbox').executer(m.deps, T, { inbox_id: null }, MOI)).toEqual({ inbox_id: null });
    expect(m.branchements).toEqual([
      { quoi: 'brancher', inboxId: '42', nom: 'WhatsApp +33612345678', ligne: '+33612345678' },
      { quoi: 'debrancher', ligne: '+33612345678' },
      { quoi: 'brancher', inboxId: '43', nom: 'WhatsApp +33612345678', ligne: '+33612345678' },
      { quoi: 'debrancher', ligne: '+33612345678' },
    ]);
    expect(m.inbox.boites.has(T)).toBe(false);
  });

  it('🔴 brancher exige l’offre de l’Inbox ; débrancher passe toujours', async () => {
    const m = monter({ fonctions: ['console'] });
    expect(await refusDe(outil('set_hubspot_inbox').executer(m.deps, T, { inbox_id: '42' }, MOI))).toMatchObject({ code: 'plan_required' });
    m.inbox.boites.set(T, '42');
    expect(await outil('set_hubspot_inbox').executer(m.deps, T, { inbox_id: null }, MOI)).toEqual({ inbox_id: null });
  });

  it('sans numéro, ou un identifiant mal formé : refusé', async () => {
    expect(await refusDe(outil('set_hubspot_inbox').executer(monter({ sansNumero: true }).deps, T, { inbox_id: '42' }, MOI))).toMatchObject({ code: 'conflict', precisions: { cause: 'sans_numero' } });
    for (const inbox_id of ['abc', '', 42, '1'.repeat(21), undefined]) {
      expect(await refusDe(outil('set_hubspot_inbox').executer(monter().deps, T, { inbox_id }, MOI)), String(inbox_id)).toMatchObject({ code: 'invalid_args' });
    }
  });
});

describe('set_hubspot_sync', () => {
  it('🔴 la pause puis la reprise du numéro principal ; la reprise enfile le rattrapage', async () => {
    const m = monter();
    expect(await outil('set_hubspot_sync').executer(m.deps, T, { active: false }, MOI)).toEqual({ phone_number_id: 'pn-1', active: false, catchup_triggered: false });
    expect(m.numeros.n.get('pn-1')).toMatchObject({ relie: false, pause: expect.any(String) });
    expect(await outil('get_hubspot_state').executer(m.deps, T, {}, MOI)).toMatchObject({ sync: { active: false, paused_at: '2026-12-08T09:00:00.123Z' } });
    expect(await outil('set_hubspot_sync').executer(m.deps, T, { active: true }, MOI)).toEqual({ phone_number_id: 'pn-1', active: true, catchup_triggered: true });
    expect(m.rattrapages).toEqual([T]);
  });

  it('🔴 reprendre exige un portail relié ; mettre en pause passe toujours (relecture de la 7.8)', async () => {
    const m = monter({ portail: { connected: false } });
    expect(await refusDe(outil('set_hubspot_sync').executer(m.deps, T, { active: true }, MOI))).toMatchObject({ code: 'conflict', precisions: { cause: 'hubspot_non_relie' } });
    expect(m.numeros.n.get('pn-1')).toMatchObject({ relie: true, pause: null });
    expect(await outil('set_hubspot_sync').executer(m.deps, T, { active: false }, MOI)).toMatchObject({ active: false });
    expect(await refusDe(outil('set_hubspot_sync').executer(monter({ portail: 'reveil' }).deps, T, { active: true }, MOI))).toMatchObject({ code: 'unavailable' });
  });

  it('un rattrapage qui ne s’enfile pas ne fait pas échouer la reprise', async () => {
    const m = monter({ catchupEnPanne: true });
    await outil('set_hubspot_sync').executer(m.deps, T, { active: false }, MOI);
    expect(await outil('set_hubspot_sync').executer(m.deps, T, { active: true }, MOI)).toMatchObject({ active: true, catchup_triggered: false });
  });

  it('🔴 le numéro d’un autre espace est inconnu ; sans numéro, rien à régler', async () => {
    const m = monter();
    expect(await refusDe(outil('set_hubspot_sync').executer(m.deps, T, { active: false, phone_number_id: 'pn-autre' }, MOI))).toMatchObject({ code: 'not_found' });
    expect(m.numeros.n.get('pn-autre')).toMatchObject({ relie: true });
    expect(await refusDe(outil('set_hubspot_sync').executer(monter({ sansNumero: true }).deps, T, { active: false }, MOI))).toMatchObject({ code: 'conflict' });
    expect(await refusDe(outil('set_hubspot_sync').executer(m.deps, T, {}, MOI))).toMatchObject({ code: 'invalid_args' });
  });
});

describe('disconnect_hubspot', () => {
  it('🔴 délie le portail, coupe les numéros de l’espace, et le journal dit qui l’a fait', async () => {
    const m = monter();
    expect(await outil('disconnect_hubspot').executer(m.deps, T, {}, MOI)).toEqual({ connected: false, unlinked: true });
    expect(m.numeros.coupes).toEqual([T]);
    expect(m.journal).toEqual([{ tenant: T, userId: MOI.userId, action: 'hubspot.deconnecte', detail: { porte: 'claude', delie: true } }]);
    expect(m.numeros.n.get('pn-autre')).toMatchObject({ relie: true });
  });

  it('🔴 un connecteur qui échoue ne coupe rien en base ; sans canal de déconnexion, refusé', async () => {
    for (const deconnexion of ['panne', 'absente'] as const) {
      const m = monter({ deconnexion });
      expect(await refusDe(outil('disconnect_hubspot').executer(m.deps, T, {}, MOI)), deconnexion).toMatchObject({ code: 'unavailable' });
      expect(m.numeros.coupes, deconnexion).toEqual([]);
      expect(m.journal, deconnexion).toEqual([]);
    }
  });
});

describe('connect_hubspot', () => {
  it('rend le lien signé de l’espace, et le journal dit qui l’a demandé et quelle portée', async () => {
    const m = monter();
    const r = await outil('connect_hubspot').executer(m.deps, T, { grant: 'lists' }, MOI);
    expect(r).toMatchObject({ install_url: expect.stringMatching(/^https:\/\/hubspot\.connecteur\.test\/oauth\/install\?t=/) });
    expect(m.journal).toEqual([{ tenant: T, userId: MOI.userId, action: 'hubspot.lien_installation', detail: { portee: 'lists' } }]);
    expect(await outil('connect_hubspot').executer(m.deps, T, {}, MOI)).toMatchObject({ install_url: expect.any(String) });
    expect(m.journal[1]).toMatchObject({ detail: {} });
  });

  it('une portée hors de la liste blanche est refusée ; une instance sans connecteur public aussi, sans journal', async () => {
    const m = monter();
    expect(await refusDe(outil('connect_hubspot').executer(m.deps, T, { grant: 'crm.objects.write' }, MOI))).toMatchObject({ code: 'invalid_args' });
    const sans = monter();
    const deps = { hubspot: { ...sans.deps.hubspot, installation: { ...sans.deps.hubspot.installation, connectorPublicUrl: '' } } } as unknown as DepsMcp;
    expect(await refusDe(outil('connect_hubspot').executer(deps, T, {}, MOI))).toMatchObject({ code: 'unavailable' });
    expect(m.journal).toEqual([]);
    expect(sans.journal).toEqual([]);
  });
});
