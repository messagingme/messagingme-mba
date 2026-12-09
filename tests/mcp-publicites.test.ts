import { describe, it, expect, vi } from 'vitest';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { OUTILS_PUBLICITES } from '../src/mcp/outils-publicites';
import { BORNES_BROUILLON, champsDuBrouillon } from '../src/http/pubs';
import type { BrouillonPub, BrouillonPubComplet, ChampsBrouillon } from '../src/pubs/brouillons.pg';
import type { Publicite } from '../src/pubs/publicites.pg';
import { PasDeConnexionPub } from '../src/pubs/connexion';
import { ErreurGraph } from '../src/meta/graph';
import { CATALOGUE_MCP } from '../web/lib/partage/catalogue-mcp';
import { OFFRES_SUPERIEURES } from './parite/offres-superieures';

/**
 * LES PUBLICITÉS DEPUIS CLAUDE (lot 7 du CSM virtuel, livraison 7.14) : douze outils, par les MÊMES fonctions que les
 * routes du menu Publicités. Décisions de Julien du 2026-12-09 : rien ne crée, ne publie ni ne relance une pub ; la pause est
 * directe ; les brouillons de Claude n'ont pas de visuel, et celui qu'un admin a posé survit à leurs modifications.
 * Le faux magasin des brouillons est une CLASSE dont les méthodes lisent `this`, comme le vrai.
 */
const T = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
const AILLEURS = 'f0f0f0f0-0000-4000-8000-000000000000';
const PERSONNE = { userId: 'u1', autorisationId: 'aut-1' };
const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const outil = (nom: string) => OUTILS.find((o) => o.nom === nom)!;

const PUB = uuid(1);
const PUB_QUI_DIFFUSE = uuid(2);
const SCN = uuid(9);
const VISUEL = { type: 'image/png' as const, base64: 'iVBORw0KGgo=' };

/** Les brouillons, comme `PgBrouillonsPubStore` : par espace ; `visuel`, `video`, audiences et bouton absents = gardés. */
class FauxBrouillons {
  private suivant = 1;
  readonly lignes: Array<BrouillonPubComplet & { tenantId: string }> = [];
  async lister(tenantId: string): Promise<BrouillonPub[]> {
    return this.lignes.filter((l) => l.tenantId === tenantId).map(({ tenantId: _t, visuel: _v, ...b }) => b);
  }
  async lire(tenantId: string, id: string): Promise<BrouillonPubComplet | null> {
    const l = this.lignes.find((x) => x.tenantId === tenantId && x.id === id);
    if (!l) return null;
    const { tenantId: _t, ...b } = l;
    return b;
  }
  async creer(tenantId: string, c: ChampsBrouillon): Promise<string> {
    const id = uuid(100 + this.suivant++);
    this.lignes.push({
      ...c, id, tenantId, visuel: c.visuel ?? null, aUnVisuel: (c.visuel ?? null) !== null, videoId: c.video?.id ?? null,
      audiencesIncluses: c.audiencesIncluses ?? [], audiencesExclues: c.audiencesExclues ?? [], bouton: c.bouton ?? 'WHATSAPP_MESSAGE',
      creeLe: '2026-12-09T08:00:00.000Z', modifieLe: '2026-12-09T08:00:00.000Z',
    } as BrouillonPubComplet & { tenantId: string });
    return id;
  }
  async mettreAJour(tenantId: string, id: string, c: ChampsBrouillon): Promise<boolean> {
    const l = this.lignes.find((x) => x.tenantId === tenantId && x.id === id);
    if (!l) return false;
    const { visuel, video, audiencesIncluses, audiencesExclues, bouton, ...textes } = c;
    Object.assign(l, textes, { modifieLe: '2026-12-09T09:00:00.000Z' });
    if (visuel !== undefined) Object.assign(l, { visuel, aUnVisuel: visuel !== null });
    if (video !== undefined) l.videoId = video?.id ?? null;
    if (audiencesIncluses !== undefined) l.audiencesIncluses = audiencesIncluses;
    if (audiencesExclues !== undefined) l.audiencesExclues = audiencesExclues;
    if (bouton !== undefined) l.bouton = bouton;
    return true;
  }
  async supprimer(tenantId: string, id: string): Promise<boolean> {
    const i = this.lignes.findIndex((x) => x.tenantId === tenantId && x.id === id);
    if (i < 0) return false;
    this.lignes.splice(i, 1);
    return true;
  }
}

const pub = (id: string, nom: string): Publicite => ({
  id, campagneId: '120200000000001', ensembleId: null, creaId: null, pubId: '120200000000003', nom, etat: 'prete',
  statutMeta: 'PAUSED', motifRefus: null, budgetTotal: 150, debut: new Date('2026-12-10T08:00:00Z'), fin: null,
  destination: 'scenario', workflowId: SCN, tagQualification: 'qualifie', automationId: null, depense: 12.5, clics: 40,
  impressions: 3000, couverture: 2500, luLe: new Date('2026-12-09T07:00:00Z'), creeLe: new Date('2026-12-08T07:00:00Z'), archiveeLe: null,
} as Publicite);

const etape = (nombre: number | null) => ({ nombre, cout: null, passage: null });

function monter(opts: { bascule?: () => Promise<void>; couteuxRefuse?: boolean; etatCompte?: () => Promise<unknown> } = {}) {
  const brouillons = new FauxBrouillons();
  const appels: string[] = [];
  const deps = {
    couteux: {
      consommer: async (t: string) => { appels.push(`couteux:${t}`); return opts.couteuxRefuse ? { accepte: false, attenteMs: 30_000 } : { accepte: true }; },
    },
    publicites: {
      configId: 'cfg', appId: 'app', graphVersion: 'v21.0', audit: async () => {},
      connexions: {
        lire: async (t: string) => (t !== T ? null : {
          comptePubId: '1234', compteNom: 'Compte de test', pageId: '5678', pageNom: 'Page', devise: 'EUR', fuseau: 'Europe/Paris',
          pageLiee: 'oui', connectePar: 'u1', connecteLe: new Date('2026-11-16T10:00:00Z'), jetonRejeteLe: null,
        }),
      },
      etatCompte: opts.etatCompte ?? (async () => ({ statut: 1, raisonDesactivation: null, moyenPaiement: true })),
      publicites: {
        lister: async (t: string) => (t === T ? [pub(PUB, 'Soldes'), pub(PUB_QUI_DIFFUSE, 'Rentrée')] : []),
        archiver: async (t: string, id: string) => (t !== T || (id !== PUB && id !== PUB_QUI_DIFFUSE) ? 'introuvable' : id === PUB_QUI_DIFFUSE ? 'diffuse' : 'ok'),
      },
      lirePub: async (t: string, id: string) => (t === T && id === PUB ? {
        publicite: pub(PUB, 'Soldes'),
        entonnoir: { depense: 12.5, impressions: etape(3000), couverture: 2500, clics: etape(40), leads: etape(6), qualifies: etape(2), nonPrisEnCharge: 1 },
      } : null),
      basculerPub: vi.fn(opts.bascule ?? (async () => {})),
      audiences: async () => ({
        audiences: [{ id: '111', nom: 'Clients', sousType: 'CUSTOM', tailleMin: 1000, tailleMax: 1200, utilisable: true, raison: null }],
        tronquee: false,
      }),
      audiencesSegment: {
        lister: async () => [{
          id: uuid(50), tenantId: T, audienceId: '222', comptePubId: '1234', nom: 'VIP', filtres: {}, statut: 'a_jour', curseur: null,
          pousses: 120, recus: 118, invalides: 2, erreur: null, creeLe: new Date('2026-12-01T00:00:00Z'), majLe: new Date('2026-12-01T01:00:00Z'),
        }],
        creer: () => { throw new Error('jamais depuis Claude'); },
      },
      scenarioEtat: async (_t: string, id: string) => (id === SCN ? 'ok' : 'inconnu'),
      brouillons,
    },
  } as unknown as DepsMcp;
  const appeler = (nom: string, args: Record<string, unknown> = {}, tenant = T, personne: typeof PERSONNE | null = PERSONNE) =>
    outil(nom).executer(deps, tenant, args, personne) as Promise<Record<string, any>>;
  return { deps, brouillons, appels, appeler, bascule: (deps.publicites as unknown as { basculerPub: ReturnType<typeof vi.fn> }).basculerPub };
}

describe('la connexion, les pubs et leur entonnoir', () => {
  it('l’état de la connexion, jamais un jeton, et lisible quand Meta ne répond pas', async () => {
    const r = await monter().appeler('get_ads_state');
    expect(r).toMatchObject({ configured: true, connected: true, account: { status: 1, has_payment_method: true } });
    expect(r.connection).toMatchObject({ ad_account_id: '1234', page_linked: 'oui', currency: 'EUR' });
    expect(JSON.stringify(r)).not.toMatch(/jeton|token"/i);
    const muet = await monter({ etatCompte: async () => { throw new Error('Meta muet'); } }).appeler('get_ads_state');
    expect(muet).toMatchObject({ connected: true, account: null });
    expect(await monter().appeler('get_ads_state', {}, AILLEURS)).toMatchObject({ connected: false, connection: null, account: null });
  });

  it('la liste et la fiche d’une pub, avec son entonnoir ; une pub d’un autre espace est inconnue', async () => {
    const m = monter();
    const l = await m.appeler('list_ads');
    expect(l.ads.map((a: { name: string }) => a.name)).toEqual(['Soldes', 'Rentrée']);
    expect(l.ads[0]).toMatchObject({ id: PUB, state: 'prete', meta_status: 'PAUSED', spend: 12.5, scenario_id: SCN, archived_at: null });
    const f = await m.appeler('get_ad', { ad_id: PUB });
    expect(f.funnel).toEqual({
      spend: 12.5, impressions: { count: 3000, cost: null, rate: null }, reach: 2500, clicks: { count: 40, cost: null, rate: null },
      leads: { count: 6, cost: null, rate: null }, qualified: { count: 2, cost: null, rate: null }, not_handled: 1,
    });
    await expect(m.appeler('get_ad', { ad_id: PUB }, AILLEURS)).rejects.toMatchObject({ code: 'not_found' });
    await expect(m.appeler('get_ad', { ad_id: 'abc' })).rejects.toMatchObject({ code: 'invalid_args' });
  });
});

describe('la pause et le rangement', () => {
  it('🔴 la pause : la pub vérifiée d’abord, puis la MÊME bascule que la route, à l’arrêt, hors du plafond coûteux', async () => {
    const m = monter();
    expect(await m.appeler('pause_ad', { ad_id: PUB })).toEqual({ ad_id: PUB, paused: true });
    expect(m.appels).toEqual([]);
    expect(m.bascule).toHaveBeenCalledWith(T, PUB, false);
    expect(outil('pause_ad').ecran!({}, {})).toBe('/publicites');
  });

  it('🔴 une pub inconnue ou d’un autre espace : « introuvable », jamais une bascule', async () => {
    const m = monter();
    await expect(m.appeler('pause_ad', { ad_id: uuid(77) })).rejects.toMatchObject({ code: 'not_found' });
    await expect(m.appeler('pause_ad', { ad_id: PUB }, AILLEURS)).rejects.toMatchObject({ code: 'not_found' });
    expect(m.bascule).not.toHaveBeenCalled();
  });

  it('les refus de la bascule dans les mots de la route : pas de connexion, refus de Meta, panne opaque', async () => {
    await expect(monter({ bascule: async () => { throw new PasDeConnexionPub(); } }).appeler('pause_ad', { ad_id: PUB }))
      .rejects.toMatchObject({ code: 'conflict', precisions: { cause: 'pas_connecte' } });
    await expect(monter({ bascule: async () => { throw new ErreurGraph(400, 100, 'Ad already deleted'); } }).appeler('pause_ad', { ad_id: PUB }))
      .rejects.toMatchObject({ code: 'conflict', message: 'Ad already deleted', precisions: { cause: 'refus_meta' } });
    await expect(monter({ bascule: async () => { throw new Error('ECONNRESET graph.facebook.com act_1234'); } }).appeler('pause_ad', { ad_id: PUB }))
      .rejects.toMatchObject({ code: 'unavailable', message: expect.not.stringMatching(/act_1234/) });
  });

  it('🔴 un plafond coûteux épuisé refuse la lecture des audiences, jamais la pause : c’est le bouton d’arrêt d’une dépense', async () => {
    const m = monter({ couteuxRefuse: true });
    await expect(m.appeler('list_ad_audiences')).rejects.toMatchObject({ code: 'rate_limited' });
    expect(await m.appeler('pause_ad', { ad_id: PUB })).toEqual({ ad_id: PUB, paused: true });
    expect(m.bascule).toHaveBeenCalledWith(T, PUB, false);
  });

  it('ranger une pub en pause ; une pub qui peut diffuser est refusée ; une inconnue aussi', async () => {
    const m = monter();
    expect(await m.appeler('set_ad_archived', { ad_id: PUB, archived: true })).toEqual({ ad_id: PUB, archived: true });
    await expect(m.appeler('set_ad_archived', { ad_id: PUB_QUI_DIFFUSE, archived: true })).rejects.toMatchObject({ code: 'conflict', message: expect.stringMatching(/pause/) });
    await expect(m.appeler('set_ad_archived', { ad_id: PUB, archived: true }, AILLEURS)).rejects.toMatchObject({ code: 'not_found' });
    await expect(m.appeler('set_ad_archived', { ad_id: PUB, archived: 'oui' })).rejects.toMatchObject({ code: 'invalid_args' });
  });
});

describe('les audiences', () => {
  it('celles du compte, lues chez Meta sous le plafond coûteux, et le suivi de celles d’un segment', async () => {
    const m = monter();
    expect(await m.appeler('list_ad_audiences')).toEqual({
      audiences: [{ id: '111', name: 'Clients', subtype: 'CUSTOM', size_min: 1000, size_max: 1200, usable: true, reason: null }],
      truncated: false,
    });
    expect(m.appels).toEqual([`couteux:${T}`]);
    const s = await m.appeler('list_segment_audiences');
    expect(s.audiences).toEqual([{
      id: uuid(50), meta_audience_id: '222', name: 'VIP', status: 'a_jour', pushed: 120, received: 118, invalid: 2, error: null,
      created_at: '2026-12-01T00:00:00.000Z', updated_at: '2026-12-01T01:00:00.000Z',
    }]);
  });
});

describe('les brouillons, sans visuel', () => {
  const COMPLET = {
    name: 'Soldes d’hiver', title: 'Jusqu’à -50 %', text: 'Écrivez-nous sur WhatsApp', prefilled_message: 'Bonjour, je veux en profiter',
    welcome_message: 'Bienvenue !', total_budget: 150, start: '2026-12-15T09:00', end: '2026-12-31T23:00', countries: ['fr', 'BE', 'FR'],
    age_min: 21, destination: 'scenario', scenario_id: SCN, qualification_tag: 'qualifie', audiences_included: ['111'], audiences_excluded: ['222'],
    button: 'WHATSAPP_MESSAGE',
  };

  it('🔴 un brouillon créé dans la forme que relit le formulaire, sans visuel, et relu sans octets', async () => {
    const m = monter();
    const r = await m.appeler('create_ad_draft', COMPLET);
    const l = m.brouillons.lignes[0]!;
    expect(l).toMatchObject({
      nom: 'Soldes d’hiver', budgetTotal: '150', debut: '2026-12-15T09:00', fin: '2026-12-31T23:00', pays: 'FR,BE', ageMin: '21',
      destination: 'scenario', workflowId: SCN, audiencesIncluses: ['111'], audiencesExclues: ['222'], visuel: null, aUnVisuel: false, videoId: null,
    });
    // Les nombres se relisent comme l'outil les prend : ce qu'il vient de lire, il peut le renvoyer tel quel.
    expect(r).toMatchObject({ id: l.id, countries: ['FR', 'BE'], total_budget: 150, age_min: 21, has_visual: null });
    expect(outil('create_ad_draft').ecran!({}, r)).toBe('/publicites');
    // La lecture de la route accepte ce que l'outil écrit : un brouillon de Claude se rouvre dans la console.
    expect(champsDuBrouillon({ nom: l.nom, pays: l.pays, ageMin: l.ageMin, budgetTotal: l.budgetTotal, debut: l.debut, fin: l.fin }).ok).toBe(true);
  });

  it('🔴 une modification ne change que les champs donnés, et le visuel posé par l’admin reste', async () => {
    const m = monter();
    const { id } = await m.appeler('create_ad_draft', COMPLET);
    // L'admin pose une image dans la console.
    await m.brouillons.mettreAJour(T, id, { ...(await m.brouillons.lire(T, id))!, visuel: VISUEL } as ChampsBrouillon);
    const r = await m.appeler('update_ad_draft', { draft_id: id, title: 'Dernier jour', total_budget: null, countries: [] });
    const l = m.brouillons.lignes[0]!;
    expect(l).toMatchObject({ titre: 'Dernier jour', budgetTotal: '', pays: '', nom: 'Soldes d’hiver', texte: 'Écrivez-nous sur WhatsApp', ageMin: '21', workflowId: SCN });
    expect(l.visuel).toEqual(VISUEL);
    expect(l.audiencesIncluses).toEqual(['111']);
    expect(r).toMatchObject({ title: 'Dernier jour', has_visual: 'image', total_budget: null });
    expect(JSON.stringify(r)).not.toContain(VISUEL.base64);
  });

  it('🔴 une vidéo posée par l’admin reste aussi quand Claude modifie le brouillon', async () => {
    const m = monter();
    const { id } = await m.appeler('create_ad_draft', { name: 'Vidéo' });
    await m.brouillons.mettreAJour(T, id, { ...(await m.brouillons.lire(T, id))!, video: { id: '999' } } as ChampsBrouillon);
    const r = await m.appeler('update_ad_draft', { draft_id: id, text: 'Nouveau texte' });
    expect(m.brouillons.lignes[0]).toMatchObject({ texte: 'Nouveau texte', videoId: '999' });
    expect(r).toMatchObject({ has_visual: 'video' });
  });

  it('🔴 une audience à la fois incluse et exclue se juge sur les DEUX listes, celle donnée et celle enregistrée', async () => {
    const m = monter();
    const { id } = await m.appeler('create_ad_draft', { audiences_excluded: ['222'] });
    await expect(m.appeler('update_ad_draft', { draft_id: id, audiences_included: ['222'] }))
      .rejects.toMatchObject({ code: 'invalid_args', message: expect.stringMatching(/incluse et exclue/) });
    expect(m.brouillons.lignes[0]).toMatchObject({ audiencesIncluses: [], audiencesExclues: ['222'] });
    // Une liste donnée seule garde l'autre telle qu'elle est.
    await m.appeler('update_ad_draft', { draft_id: id, audiences_included: ['111'] });
    expect(m.brouillons.lignes[0]).toMatchObject({ audiencesIncluses: ['111'], audiencesExclues: ['222'] });
  });

  it.each([
    [{ name: 'x'.repeat(BORNES_BROUILLON.nom + 1) }, /name/],
    [{ text: 'x'.repeat(BORNES_BROUILLON.texte + 1) }, /text/],
    [{ total_budget: 0 }, /total_budget/],
    [{ total_budget: 2_000_000 }, /total_budget/],
    [{ start: '15/12/2026' }, /start/],
    [{ end: '2026-12-31' }, /end/],
    // `Date.parse` l'accepte (il passe au 3 mars) ; le champ date et heure de l'écran, non.
    [{ start: '2026-02-31T10:00' }, /start/],
    [{ start: '2026-12-15T09:00:30' }, /start/],
    [{ countries: ['FRA'] }, /countries/],
    [{ age_min: 30 }, /age_min/],
    [{ age_min: 21.5 }, /age_min/],
    [{ destination: 'site' }, /destination/],
    [{ scenario_id: 'abc' }, /scenario_id/],
    [{ audiences_included: ['act_111'] }, /audiences_included/],
    [{ audiences_included: ['111'], audiences_excluded: ['111'] }, /incluse et exclue/],
    [{ button: 'LEARN_MORE_NOW' }, /button/],
  ])('🔴 refuse %j sans rien écrire', async (args, motif) => {
    const m = monter();
    await expect(m.appeler('create_ad_draft', args)).rejects.toMatchObject({ code: 'invalid_args', message: expect.stringMatching(motif) });
    expect(m.brouillons.lignes).toEqual([]);
  });

  it('un scénario d’un autre espace est refusé ; un brouillon d’un autre espace est inconnu', async () => {
    const m = monter();
    await expect(m.appeler('create_ad_draft', { scenario_id: uuid(66) })).rejects.toMatchObject({ code: 'not_found' });
    const { id } = await m.appeler('create_ad_draft', { name: 'A' });
    await expect(m.appeler('update_ad_draft', { draft_id: id, name: 'B' }, AILLEURS)).rejects.toMatchObject({ code: 'not_found' });
    await expect(m.appeler('get_ad_draft', { draft_id: id }, AILLEURS)).rejects.toMatchObject({ code: 'not_found' });
    await expect(m.appeler('delete_ad_draft', { draft_id: id }, AILLEURS)).rejects.toMatchObject({ code: 'not_found' });
    await expect(m.appeler('update_ad_draft', { draft_id: id })).rejects.toMatchObject({ code: 'invalid_args' });
    expect(m.brouillons.lignes[0]).toMatchObject({ nom: 'A' });
  });

  it('lister, lire et supprimer ; la liste ne transporte jamais d’octets', async () => {
    const m = monter();
    const { id } = await m.appeler('create_ad_draft', { name: 'A' });
    await m.brouillons.mettreAJour(T, id, { ...(await m.brouillons.lire(T, id))!, visuel: VISUEL } as ChampsBrouillon);
    const l = await m.appeler('list_ad_drafts');
    expect(l.drafts).toHaveLength(1);
    expect(l.drafts[0]).toMatchObject({ id, name: 'A', has_visual: 'image' });
    expect(JSON.stringify(l)).not.toContain(VISUEL.base64);
    expect(await m.appeler('get_ad_draft', { draft_id: id })).toMatchObject({ id, has_visual: 'image' });
    expect(await m.appeler('delete_ad_draft', { draft_id: id })).toEqual({ deleted: true, id });
    await expect(m.appeler('delete_ad_draft', { draft_id: id })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('chaque outil exige une personne connectée', async () => {
    const m = monter();
    for (const o of OUTILS_PUBLICITES) {
      await expect(m.appeler(o.nom, {}, T, null), o.nom).rejects.toMatchObject({ code: 'forbidden' });
      expect(CATALOGUE_MCP[o.nom as keyof typeof CATALOGUE_MCP], o.nom).toMatchObject({ exigePersonne: true });
    }
  });
});

describe('les décisions de Julien du 2026-12-09', () => {
  it('🔴 aucun outil ne crée, ne publie, ne relance une pub, ni ne crée une audience, ni ne dépose une vidéo', () => {
    for (const cle of ['POST /pubs', 'POST /pubs/:id/publier', 'POST /pubs/:id/reprendre', 'POST /pubs/audiences', 'POST /pubs/videos', 'DELETE /pubs/connexion']) {
      expect([cle, 'exclue' in OFFRES_SUPERIEURES[cle]!]).toEqual([cle, true]);
    }
    const noms = OUTILS_PUBLICITES.map((o) => o.nom);
    expect(noms.filter((n) => /publish|resume|create_ad$|upload|create_.*audience|disconnect/.test(n))).toEqual([]);
  });

  it('la fonction de l’offre de leurs routes ; la pause seule part chez Meta parmi les écritures', () => {
    for (const o of OUTILS_PUBLICITES) expect([o.nom, o.fonction]).toEqual([o.nom, 'publicites']);
    const ecritures = OUTILS_PUBLICITES.filter((o) => !o.annotations.readOnlyHint);
    expect(ecritures.filter((o) => o.annotations.openWorldHint).map((o) => o.nom)).toEqual(['pause_ad']);
  });
});
