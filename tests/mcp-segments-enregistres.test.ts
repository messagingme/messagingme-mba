import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { RefusOutil } from '../src/mcp/saisie';
import { CHAMPS_CIBLE_FILTRES, criteresDesFiltres, lireCibleMcp } from '../src/mcp/cible';
import { creerSegment, modifierSegment, relireFiltres, supprimerSegment, vueSegment } from '../src/http/segments-enregistres';
import {
  MAX_NOM_SEGMENT, MAX_SEGMENTS_PAR_ESPACE, NomDeSegmentPris, TropDeSegments, type SegmentEnregistre,
} from '../src/crm/segments-enregistres.pg';
import { DROITS, type Fonction } from '../src/offres/offres';
import { corpsRefusFonction } from '../src/offres/refus';
import { buildContactWhere, type BulkEdits, type BulkTarget, type ContactFilters } from '../src/crm/contact-store.pg';
import { normalizeFieldFilters } from '../src/crm/contact-filters';
import type { SuiviSegments } from '../src/crm/segments';
import { parseFilters } from '../src/http/import';
import { filtersToQuery } from '../web/lib/contact-filters';
import { OUTILS_MCP } from '../web/lib/mcp-outils';
import { FAQ } from '../src/aide/faq';
import { CRITERES, EXEMPLES_MCP } from './parite/criteres';
import { ADRESSES } from './parite/adresses';
import { CHAMPS } from './parite/champs';

/**
 * Les gestes de la route des segments, les VRAIS, enveloppés pour compter leurs appels (B10, livraison 7g-5) : les outils
 * doivent passer par eux. Un outil qui appellerait le dépôt en direct rendrait aujourd'hui le même résultat, et divergerait
 * au premier changement des contrôles de la route : seul le compte de leurs appels le voit.
 */
vi.mock('../src/http/segments-enregistres', async (importOriginal) => {
  const reel = await importOriginal<typeof import('../src/http/segments-enregistres')>();
  return {
    ...reel,
    creerSegment: vi.fn(reel.creerSegment), modifierSegment: vi.fn(reel.modifierSegment),
    supprimerSegment: vi.fn(reel.supprimerSegment), relireFiltres: vi.fn(reel.relireFiltres),
  };
});

/**
 * LES SEGMENTS ENREGISTRÉS DEPUIS CLAUDE (lot 1 du CSM virtuel, B10, livraison 7g-5) : quatre outils directs, par les
 * MÊMES gestes que les routes, et `saved_segment` dans la cible commune, dont profitent `find_contacts`,
 * `prepare_campaign`, `tag_contacts` et `set_contact_field`.
 * - 🔴 Un segment illisible ne s'applique JAMAIS : la cible le refuse, avec la raison de sa relecture.
 * - 🔴 Les critères stockés n'ont passé que `normalizeContactFilters` : au moment de s'en servir, ils repassent TOUS les
 *   contrôles de `lireCibleMcp` (un test par contrôle).
 * - Un aller-retour par critère de `tests/parite/criteres.ts` : un segment créé par Claude se relit lisible, sous les
 *   critères donnés, et cible les mêmes fiches que ces critères donnés en direct.
 * Le faux dépôt est une CLASSE dont les méthodes lisent `this`, comme le vrai : une méthode détachée lèverait ici.
 */
const T = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
const AILLEURS = 'f0f0f0f0-0000-4000-8000-000000000000';
const PERSONNE = { userId: 'u1', autorisationId: 'aut-1' };
const PRO = DROITS.pro.fonctions;
const ENTREPRISE = DROITS.entreprise.fonctions;
const LE = new Date('2026-12-01T10:00:00Z');
const LU = new Date('2026-11-20T08:00:00Z');
const BOUTIQUE: NonNullable<SuiviSegments['boutique']> = {
  plateforme: 'shopify' as const, devise: 'EUR', commandesDepuis: new Date('2026-10-01T00:00:00Z'), coupeeLe: null, collectionsLuesLe: LU, etiquettesSynchroLe: LU,
};
const outil = (nom: string) => OUTILS.find((o) => o.nom === nom)!;
const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

type Appel = { quoi: string; tenant: string };

/** Postgres refuse un identifiant qui n'est pas un uuid (22P02) : une panne, que les gestes doivent éviter en amont. */
const exigeUuid = (id: string): void => {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) throw new Error(`invalid input syntax for type uuid: "${id}"`);
};

/** Le dépôt des segments, comme `PgSegmentsEnregistresStore` : par espace, le nom unique sans la casse, le plafond. */
class FauxSegments {
  private suivant = 1;
  constructor(readonly appels: Appel[], readonly parEspace: Map<string, SegmentEnregistre[]> = new Map()) {}
  private de(tenant: string): SegmentEnregistre[] {
    if (!this.parEspace.has(tenant)) this.parEspace.set(tenant, []);
    return this.parEspace.get(tenant)!;
  }
  poser(tenant: string, nom: string, filtres: unknown): SegmentEnregistre {
    const s = { id: uuid(this.suivant++), nom, filtres, creePar: null, modifieLe: LE };
    this.de(tenant).push(s);
    return s;
  }
  async lister(tenant: string): Promise<SegmentEnregistre[]> {
    this.appels.push({ quoi: 'lister', tenant });
    return [...this.de(tenant)].sort((a, b) => a.nom.toLowerCase().localeCompare(b.nom.toLowerCase()));
  }
  async creer(tenant: string, nom: string, filtres: ContactFilters, par: string | null): Promise<SegmentEnregistre> {
    this.appels.push({ quoi: 'creer', tenant });
    if (this.de(tenant).length >= MAX_SEGMENTS_PAR_ESPACE) throw new TropDeSegments();
    if (this.de(tenant).some((s) => s.nom.toLowerCase() === nom.trim().toLowerCase())) throw new NomDeSegmentPris();
    const s = { id: uuid(this.suivant++), nom: nom.trim(), filtres, creePar: par, modifieLe: LE };
    this.de(tenant).push(s);
    return s;
  }
  async modifier(tenant: string, id: string, patch: { nom?: string; filtres?: ContactFilters }): Promise<SegmentEnregistre | null> {
    this.appels.push({ quoi: 'modifier', tenant });
    exigeUuid(id);
    const s = this.de(tenant).find((x) => x.id === id);
    if (!s) return null;
    if (patch.nom !== undefined && this.de(tenant).some((x) => x.id !== id && x.nom.toLowerCase() === patch.nom!.trim().toLowerCase())) throw new NomDeSegmentPris();
    if (patch.nom !== undefined) s.nom = patch.nom.trim();
    if (patch.filtres !== undefined) s.filtres = patch.filtres;
    return s;
  }
  async supprimer(tenant: string, id: string): Promise<boolean> {
    this.appels.push({ quoi: 'supprimer', tenant });
    exigeUuid(id);
    const avant = this.de(tenant).length;
    this.parEspace.set(tenant, this.de(tenant).filter((x) => x.id !== id));
    return this.de(tenant).length < avant;
  }
}

function monter(o: {
  fonctions?: ReadonlySet<Fonction>; boutique?: SuiviSegments['boutique']; inconnues?: string[]; champs?: Array<{ key: string; type: string }>;
} = {}) {
  const appels: Appel[] = [];
  const segments = new FauxSegments(appels);
  const lus: Array<{ quoi: string; tenant: string; filtres?: ContactFilters }> = [];
  const ecrits: Array<{ tenant: string; cible: BulkTarget; edits: BulkEdits }> = [];
  const deps = {
    offres: { offreDe: async () => ({ droits: { fonctions: o.fonctions ?? ENTREPRISE } }) },
    couteux: { consommer: async () => ({ accepte: true, attenteMs: 0 }) },
    segmentsEnregistres: segments,
    champs: { list: async (tenant: string) => { appels.push({ quoi: 'champs', tenant }); return o.champs ?? [{ key: 'ville', type: 'text' }]; } },
    contacts: {
      suiviSegments: async () => ({ boutique: o.boutique === undefined ? BOUTIQUE : o.boutique }),
      etiquettesInconnues: async (tenant: string, noms: string[]) => {
        appels.push({ quoi: 'etiquettes', tenant });
        return noms.filter((n) => (o.inconnues ?? []).includes(n));
      },
      count: async (tenant: string, filtres: ContactFilters) => { lus.push({ quoi: 'count', tenant, filtres }); return 12; },
      query: async (tenant: string, filtres: ContactFilters) => { lus.push({ quoi: 'query', tenant, filtres }); return []; },
      analysesEtResumes: async () => new Map(),
      filsDesContacts: async () => new Map(),
      contactIdsForTarget: async () => [],
      applyEditsMany: async (tenant: string, cible: BulkTarget, edits: BulkEdits) => { ecrits.push({ tenant, cible, edits }); return { affected: 3, stopsGardes: 0 }; },
    },
  } as unknown as DepsMcp;
  return { deps, segments, appels, lus, ecrits };
}

/** Les filtres que `find_contacts` compte pour ces arguments : ce qui choisit les fiches. */
async function filtresComptes(deps: DepsMcp, lus: Array<{ quoi: string; filtres?: ContactFilters }>, args: Record<string, unknown>): Promise<ContactFilters> {
  const avant = lus.length;
  await outil('find_contacts').executer(deps, T, args, null);
  return lus.slice(avant).find((l) => l.quoi === 'count')!.filtres!;
}

const refuse = async (p: Promise<unknown>, code: string, motif: RegExp) => {
  await expect(p).rejects.toBeInstanceOf(RefusOutil);
  await expect(p).rejects.toMatchObject({ code, message: expect.stringMatching(motif) });
};

describe('les quatre outils : leur offre, leur porte, leur écran (CSM, B10, livraison 7g-5)', () => {
  it('🔴 la liste se lit sans personne, comme find_contacts l’applique ; les écritures exigent une personne ; tous sous la fonction console', () => {
    expect(outil('list_saved_segments')).toMatchObject({ scope: 'mcp:read', fonction: 'console' });
    expect(outil('list_saved_segments').exigePersonne).toBeUndefined();
    for (const nom of ['create_saved_segment', 'update_saved_segment', 'delete_saved_segment']) {
      expect(outil(nom), nom).toMatchObject({ scope: 'mcp:write', fonction: 'console', exigePersonne: true });
      expect(outil(nom).ecran?.({}, null), nom).toBe('/contacts');
    }
  });

  it('🔴 le nom annonce la borne de la route (en caractères), et la création prend les critères de find_contacts, sans identifiants', () => {
    expect(MAX_NOM_SEGMENT).toBe(80);
    expect(outil('create_saved_segment').entree.properties.name).toMatchObject({ minLength: 1, maxLength: MAX_NOM_SEGMENT });
    const criteres = Object.keys(CHAMPS_CIBLE_FILTRES).filter((k) => k !== 'saved_segment');
    expect(Object.keys(outil('create_saved_segment').entree.properties).sort()).toEqual(['name', ...criteres].sort());
    expect(Object.keys(outil('update_saved_segment').entree.properties).sort()).toEqual(['name', 'saved_segment', ...criteres].sort());
    expect(outil('create_saved_segment').entree.properties.contact_ids).toBeUndefined();
  });

  it('🔴 saved_segment entre d’un coup dans les cinq outils qui ciblent (set_contacts_consent compris, ses fiches figées à la préparation), et nulle part ailleurs', () => {
    const avec = OUTILS.filter((o) => 'saved_segment' in o.entree.properties).map((o) => o.nom).sort();
    expect(avec).toEqual(['delete_saved_segment', 'find_contacts', 'prepare_campaign', 'set_contact_field', 'set_contacts_consent', 'tag_contacts', 'update_saved_segment']);
    expect(CHAMPS_CIBLE_FILTRES.saved_segment).toMatchObject({ type: 'string', minLength: 1, maxLength: MAX_NOM_SEGMENT });
  });

  it('🔴 plus aucune description ni aucun texte ne dit qu’un segment est une étiquette', () => {
    const textes: string[] = [];
    const proprietes = (props: Record<string, { description?: string; properties?: Record<string, unknown>; items?: unknown }> | undefined): void => {
      for (const p of Object.values(props ?? {})) {
        textes.push(p.description ?? '');
        proprietes(p.properties as never);
        proprietes((p.items as { properties?: never } | undefined)?.properties);
      }
    };
    for (const o of OUTILS) { textes.push(o.description); proprietes(o.entree.properties as never); }
    for (const o of OUTILS_MCP) textes.push(...o.quoi);
    // La FAQ du plugin aussi (relecture de la 7g-5) : la skill que Claude lit, et les pages de la vitrine qui la portent.
    for (const q of FAQ) textes.push(q.question.fr, q.question.en, q.reponse.fr, q.reponse.en);
    // « un segment est une étiquette », « un segment, qui est une étiquette », « a segment, which is a tag »...
    const motif = /segments?\s*,?\s*(?:qui |which |that )?(?:is|est|are|sont)\s+(?:a |an |une |des )?(?:tags?|étiquettes?)\b/i;
    expect(motif.test('turns them into a segment, which is a tag'), 'la garde de la garde').toBe(true);
    expect(motif.test('en fait un segment, qui est une étiquette'), 'la garde de la garde').toBe(true);
    expect(textes.filter((t) => motif.test(t))).toEqual([]);
  });
});

describe('list_saved_segments', () => {
  it('🔴 les segments de l’espace du jeton, leurs critères sous la forme de find_contacts, un illisible avec sa raison', async () => {
    const { deps, segments, appels } = monter();
    segments.poser(T, 'VIP 06', { tags: ['vip'], phonePrefix: '06' });
    segments.poser(T, 'Risque retiré', { risque: 'enorme' });
    segments.poser(AILLEURS, 'Ailleurs', { tags: ['autre'] });
    const r = await outil('list_saved_segments').executer(deps, T, {}, null) as { segments: Array<Record<string, unknown>> };
    expect(r.segments).toEqual([
      { id: uuid(2), name: 'Risque retiré', criteria: null, unreadable: true, unreadable_reason: expect.stringMatching(/risque/), updated_at: LE.toISOString() },
      { id: uuid(1), name: 'VIP 06', criteria: { tags: ['vip'], phone_prefix: '+336' }, unreadable: false, updated_at: LE.toISOString() },
    ]);
    expect(appels).toEqual([{ quoi: 'lister', tenant: T }]);
  });

  it('la relecture est celle de la route (`relireFiltres`), une fois par segment', async () => {
    const { deps, segments } = monter();
    segments.poser(T, 'A', { tags: ['a'] });
    vi.mocked(relireFiltres).mockClear();
    await outil('list_saved_segments').executer(deps, T, {}, null);
    expect(vi.mocked(relireFiltres).mock.calls).toEqual([[{ tags: ['a'] }]]);
  });
});

describe('create_saved_segment', () => {
  it('🔴 par le geste de la route (`creerSegment`), avec les filtres que la cible commune lit, au nom de la personne, dans l’espace du jeton', async () => {
    const { deps, segments } = monter();
    vi.mocked(creerSegment).mockClear();
    const r = await outil('create_saved_segment').executer(deps, T, { name: '  Acheteurs  ', tags: ['vip'], orders: { min: 2, within_days: 90 } }, PERSONNE);
    const filtres = { tags: ['vip'], fieldFilters: [{ key: 'segment_commandes', op: 'segment', value: '{"min":2,"jours":90}' }] };
    expect(vi.mocked(creerSegment).mock.calls).toEqual([[segments, T, { nom: '  Acheteurs  ', filtres }, 'u1']]);
    expect(segments.parEspace.get(T)).toMatchObject([{ nom: 'Acheteurs', filtres, creePar: 'u1' }]);
    expect(r).toEqual({ id: uuid(1), name: 'Acheteurs', criteria: { tags: ['vip'], orders: { min: 2, within_days: 90 } }, unreadable: false, updated_at: LE.toISOString() });
  });

  it('🔴 les contrôles de la route : un nom de 80 caractères au plus, comptés en caractères ; un nom pris sans la casse ; 200 par espace', async () => {
    const { deps, segments } = monter();
    await refuse(outil('create_saved_segment').executer(deps, T, { name: 'x'.repeat(81), tags: ['vip'] }, PERSONNE), 'invalid_args', /80 caractères/);
    await expect(outil('create_saved_segment').executer(deps, T, { name: '🛒'.repeat(80), tags: ['vip'] }, PERSONNE)).resolves.toMatchObject({ name: '🛒'.repeat(80) });
    await expect(outil('create_saved_segment').executer(deps, T, { name: 'Acheteurs', tags: ['vip'] }, PERSONNE)).resolves.toMatchObject({ name: 'Acheteurs' });
    await refuse(outil('create_saved_segment').executer(deps, T, { name: 'ACHETEURS', tags: ['vip'] }, PERSONNE), 'conflict', /déjà ce nom/);
    for (let i = segments.parEspace.get(T)!.length; i < MAX_SEGMENTS_PAR_ESPACE; i++) segments.poser(T, `s${i}`, { tags: ['vip'] });
    await refuse(outil('create_saved_segment').executer(deps, T, { name: 'Un de trop', tags: ['vip'] }, PERSONNE), 'conflict', /200 segments au plus/);
  });

  it('🔴 les critères passent par la cible commune ENTIÈRE avant d’être gardés : refusés, rien n’est écrit', async () => {
    const { deps, appels } = monter({ fonctions: PRO, inconnues: ['client'] });
    const cas: Array<[Record<string, unknown>, string, RegExp]> = [
      [{}, 'invalid_args', /aucun critère/],
      [{ tags_exclude: ['ancien'] }, 'invalid_args', /exclusion seule/],
      [{ opt_in: 'opted_in', tags_exclude: ['client'] }, 'invalid_args', /étiquette inconnue/],
      [{ fields: [{ field: 'inconnu', op: 'empty' }] }, 'invalid_args', /champ inconnu/],
      [{ analysis: [{ field: 'analyse_sentiment', op: 'in', value: 'negatif' }] }, 'plan_required', /./],
    ];
    for (const [args, code, motif] of cas) await refuse(outil('create_saved_segment').executer(deps, T, { name: 'N', ...args }, PERSONNE), code, motif);
    expect(appels.filter((a) => a.quoi === 'creer')).toEqual([]);
  });

  it('une liste de contacts n’est pas un segment ; sans personne, refusé ; rien n’est écrit', async () => {
    const { deps, appels } = monter();
    await refuse(outil('create_saved_segment').executer(deps, T, { name: 'N', contact_ids: [uuid(9)] }, PERSONNE), 'invalid_args', /pas par identifiants/);
    await refuse(outil('create_saved_segment').executer(deps, T, { name: 'N', tags: ['vip'] }, null), 'forbidden', /OAuth/);
    expect(appels.filter((a) => a.quoi === 'creer')).toEqual([]);
  });
});

describe('update_saved_segment et delete_saved_segment', () => {
  it('🔴 renommer seul passe par `modifierSegment` sans filtres : les critères restent ; désigné par son nom, sans la casse', async () => {
    const { deps, segments } = monter();
    const s = segments.poser(T, 'VIP', { tags: ['vip'] });
    vi.mocked(modifierSegment).mockClear();
    const r = await outil('update_saved_segment').executer(deps, T, { saved_segment: ' vip ', name: 'Clients VIP' }, PERSONNE);
    expect(vi.mocked(modifierSegment).mock.calls).toEqual([[segments, T, s.id, { nom: 'Clients VIP' }]]);
    expect(r).toMatchObject({ id: s.id, name: 'Clients VIP', criteria: { tags: ['vip'] } });
  });

  it('🔴 remplacer les critères : TOUS, relus par la cible commune ; par son identifiant', async () => {
    const { deps, segments } = monter();
    const s = segments.poser(T, 'VIP', { tags: ['vip'], optIn: 'opted_in' });
    vi.mocked(modifierSegment).mockClear();
    await outil('update_saved_segment').executer(deps, T, { saved_segment: s.id, countries: ['be'] }, PERSONNE);
    expect(vi.mocked(modifierSegment).mock.calls).toEqual([[segments, T, s.id, { filtres: { fieldFilters: [{ key: 'segment_pays', op: 'segment', value: '["BE"]' }] } }]]);
    expect(s.filtres).toEqual({ fieldFilters: [{ key: 'segment_pays', op: 'segment', value: '["BE"]' }] });
  });

  it('rien à modifier : refusé avant toute lecture ; un nom pris : refusé ; un segment inconnu ou d’un autre espace : introuvable', async () => {
    const { deps, segments, appels } = monter();
    segments.poser(T, 'A', { tags: ['a'] });
    segments.poser(T, 'B', { tags: ['b'] });
    segments.poser(AILLEURS, 'Ailleurs', { tags: ['c'] });
    await refuse(outil('update_saved_segment').executer(deps, T, { saved_segment: 'A' }, PERSONNE), 'invalid_args', /rien à modifier/);
    expect(appels).toEqual([]);
    await refuse(outil('update_saved_segment').executer(deps, T, { saved_segment: 'A', name: 'b' }, PERSONNE), 'conflict', /déjà ce nom/);
    await refuse(outil('update_saved_segment').executer(deps, T, { saved_segment: 'Ailleurs', name: 'Z' }, PERSONNE), 'not_found', /aucun segment/);
    await refuse(outil('delete_saved_segment').executer(deps, T, { saved_segment: 'Ailleurs' }, PERSONNE), 'not_found', /aucun segment/);
  });

  it('🔴 supprimer passe par `supprimerSegment`, dans l’espace du jeton, et dit ce qui est parti', async () => {
    const { deps, segments } = monter();
    const s = segments.poser(T, 'VIP', { tags: ['vip'] });
    vi.mocked(supprimerSegment).mockClear();
    expect(await outil('delete_saved_segment').executer(deps, T, { saved_segment: 'VIP' }, PERSONNE)).toEqual({ deleted: true, id: s.id, name: 'VIP' });
    expect(vi.mocked(supprimerSegment).mock.calls).toEqual([[segments, T, s.id]]);
    expect(segments.parEspace.get(T)).toEqual([]);
  });

  it('sans personne : refusé, rien n’est lu ni écrit', async () => {
    const { deps, segments, appels } = monter();
    segments.poser(T, 'VIP', { tags: ['vip'] });
    await refuse(outil('update_saved_segment').executer(deps, T, { saved_segment: 'VIP', name: 'X' }, null), 'forbidden', /OAuth/);
    await refuse(outil('delete_saved_segment').executer(deps, T, { saved_segment: 'VIP' }, null), 'forbidden', /OAuth/);
    expect(appels).toEqual([]);
  });
});

describe('saved_segment dans la cible commune', () => {
  it('🔴 un segment illisible ne s’applique JAMAIS : refusé avec la raison de sa relecture, rien n’est compté', async () => {
    const { deps, segments, lus } = monter();
    segments.poser(T, 'Risque retiré', { risque: 'enorme' });
    segments.poser(T, 'Vide', {});
    segments.poser(T, 'Critère disparu', { tags: ['vip'], critereRetire: 'x' });
    await refuse(lireCibleMcp({ saved_segment: 'Risque retiré' }, ENTREPRISE, deps, T, { identifiants: false }), 'conflict', /« Risque retiré » est illisible \(filtre de risque invalide/);
    await refuse(lireCibleMcp({ saved_segment: 'vide' }, ENTREPRISE, deps, T, { identifiants: false }), 'conflict', /illisible \(aucun filtre qui sélectionne/);
    await refuse(outil('find_contacts').executer(deps, T, { saved_segment: 'Critère disparu' }, null), 'conflict', /illisible \(critère inconnu ou illisible : critereRetire/);
    expect(lus).toEqual([]);
  });

  describe('🔴 les critères stockés repassent TOUS les contrôles de la cible, un test par contrôle', () => {
    it('une étiquette d’exclusion que l’espace ne connaît plus', async () => {
      const { deps, segments, lus } = monter({ inconnues: ['ancienne'] });
      segments.poser(T, 'Sauf anciens', { optIn: 'opted_in', tagsExclude: ['ancienne'] });
      await refuse(outil('find_contacts').executer(deps, T, { saved_segment: 'Sauf anciens' }, null), 'invalid_args', /^segment enregistré « Sauf anciens » : paramètre « tags_exclude » : étiquette inconnue/);
      expect(lus).toEqual([]);
    });

    it('un champ que l’espace ne connaît plus', async () => {
      const { deps, segments, lus } = monter();
      segments.poser(T, 'Par quartier', { fieldFilters: [{ key: 'quartier', op: 'eq', value: 'Nord' }] });
      await refuse(outil('find_contacts').executer(deps, T, { saved_segment: 'Par quartier' }, null), 'invalid_args', /« Par quartier » : paramètre « fields » : champ inconnu dans cet espace : quartier/);
      expect(lus).toEqual([]);
    });

    it('🔴 l’analyse hors de l’offre : un segment fait en Entreprise ne cible plus par l’analyse après un passage en Pro', async () => {
      const segment = { fieldFilters: [{ key: 'analyse_sentiment', op: 'in', value: 'negatif' }] };
      const entreprise = monter({ fonctions: ENTREPRISE });
      entreprise.segments.poser(T, 'Mécontents', segment);
      expect(await filtresComptes(entreprise.deps, entreprise.lus, { saved_segment: 'Mécontents' })).toEqual(segment);
      const pro = monter({ fonctions: PRO });
      pro.segments.poser(T, 'Mécontents', segment);
      const p = outil('find_contacts').executer(pro.deps, T, { saved_segment: 'Mécontents' }, null);
      await refuse(p, 'plan_required', /« Mécontents »/);
      // Le refus garde l'adresse de l'offre à proposer.
      await expect(p).rejects.toMatchObject({ precisions: { action: corpsRefusFonction('analyse_avancee').upgradeUrl } });
      expect(pro.lus).toEqual([]);
    });

    it('un critère de commande sans boutique', async () => {
      const { deps, segments, lus } = monter({ boutique: null });
      segments.poser(T, 'Fidèles', { fieldFilters: [{ key: 'segment_commandes', op: 'segment', value: '{"min":2}' }] });
      await refuse(outil('find_contacts').executer(deps, T, { saved_segment: 'Fidèles' }, null), 'conflict', /« Fidèles » : aucune boutique Shopify/);
      expect(lus).toEqual([]);
    });
  });

  it('🔴 seul : avec un autre critère ou des identifiants, refusé avant toute lecture', async () => {
    const { deps, segments, appels } = monter();
    segments.poser(T, 'VIP', { tags: ['vip'] });
    await refuse(lireCibleMcp({ saved_segment: 'VIP', opt_in: 'opted_in' }, ENTREPRISE, deps, T, { identifiants: true }), 'invalid_args', /ne se combine avec aucun autre critère \(opt_in\)/);
    await refuse(lireCibleMcp({ saved_segment: 'VIP', contact_ids: [uuid(9)] }, ENTREPRISE, deps, T, { identifiants: true }), 'invalid_args', /contact_ids/);
    expect(appels).toEqual([]);
  });

  it('désigné par son identifiant ou son nom sans la casse, dans l’espace du jeton seulement', async () => {
    const { deps, segments, appels } = monter();
    const s = segments.poser(T, 'Clients VIP', { tags: ['vip'] });
    segments.poser(AILLEURS, 'Ailleurs', { tags: ['autre'] });
    for (const designe of [s.id, 'clients vip', '  CLIENTS VIP ']) {
      expect(await lireCibleMcp({ saved_segment: designe }, ENTREPRISE, deps, T, { identifiants: true }), designe).toEqual({ filters: { tags: ['vip'] }, excludeIds: [] });
    }
    await refuse(lireCibleMcp({ saved_segment: 'Ailleurs' }, ENTREPRISE, deps, T, { identifiants: true }), 'not_found', /aucun segment enregistré « Ailleurs »/);
    await refuse(lireCibleMcp({ saved_segment: 'x'.repeat(81) }, ENTREPRISE, deps, T, { identifiants: true }), 'invalid_args', /80 caractères/);
    expect(new Set(appels.map((a) => a.tenant))).toEqual(new Set([T]));
  });

  it('🔴 les formes de la console passent le rejeu (`06`, des chiffres séparés, une ligne vide), et s’appliquent telles que stockées', async () => {
    const { deps, segments, lus } = monter();
    const stockes = {
      phonePrefix: '06', phoneContains: '12 34',
      fieldFilters: [{ key: '', op: 'eq', value: '' }, { key: 'ville', op: 'contains', value: '' }, { key: 'ville', op: 'not_empty', value: '' }],
    };
    segments.poser(T, 'Mobiles', stockes);
    const appliques = await filtresComptes(deps, lus, { saved_segment: 'Mobiles' });
    expect(appliques).toEqual(stockes);
    // Le SQL lit ces formes comme les critères donnés en direct : `06` vise +336, des chiffres séparés leurs chiffres.
    const direct = await filtresComptes(deps, lus, { phone_prefix: '+336', phone_contains: '1234', fields: [{ field: 'ville', op: 'not_empty' }] });
    expect(buildContactWhere(T, appliques)).toEqual(buildContactWhere(T, direct));
  });

  /**
   * 🔴 LA CONSOLE ET CLAUDE VISENT LES MÊMES FICHES (relecture de la 7g-5) : le rejeu rognait la valeur d'un champ et la
   * mettait dans la forme de son type, quand la console compare la valeur brute. Comparées ici : les SORTIES de
   * `buildContactWhere` (le SQL et ses paramètres), pour la console (le segment relu par sa route, envoyé par l'adresse de
   * la liste des contacts) et pour `saved_segment`.
   */
  it('🔴 un champ « contient `Paris ` » et un oui/non « égal à `oui` » : le même SQL que la console, aux mêmes paramètres', async () => {
    const { deps, segments, lus } = monter({ champs: [{ key: 'ville', type: 'text' }, { key: 'abonne', type: 'boolean' }] });
    const cas = {
      'Ville Paris': { fieldFilters: [{ key: 'ville', op: 'contains', value: 'Paris ' }] },
      Abonnés: { fieldFilters: [{ key: 'abonne', op: 'eq', value: 'oui' }] },
    };
    for (const [nom, stockes] of Object.entries(cas)) {
      const s = segments.poser(T, nom, stockes);
      const filtresDeLaConsole = parseFilters(Object.fromEntries(filtersToQuery(vueSegment(s).filtres!)));
      const parClaude = await filtresComptes(deps, lus, { saved_segment: nom });
      expect(buildContactWhere(T, parClaude), nom).toEqual(buildContactWhere(T, filtresDeLaConsole));
    }
    expect(buildContactWhere(T, await filtresComptes(deps, lus, { saved_segment: 'Ville Paris' })).params).toContain('Paris ');
  });

  it('🔴 un critère de segment posé deux fois n’a qu’un argument : le segment est illisible pour Claude (conflict), jamais réduit à l’un des deux', async () => {
    const { deps, segments, lus } = monter();
    const deuxFois = { fieldFilters: [{ key: 'segment_actif', op: 'segment', value: '30' }, { key: 'segment_actif', op: 'segment', value: '60' }] };
    expect(relireFiltres(deuxFois).ok).toBe(true);
    segments.poser(T, 'Deux fois', deuxFois);
    await refuse(outil('find_contacts').executer(deps, T, { saved_segment: 'Deux fois' }, null), 'conflict', /« Deux fois » est illisible \(critère « active_within_days » posé deux fois/);
    expect(lus).toEqual([]);
  });

  it('🔴 les outils qui écrivent ciblent le segment comme find_contacts : tag_contacts étiquette ses fiches de maintenant', async () => {
    const { deps, segments, ecrits } = monter();
    segments.poser(T, 'VIP', { tags: ['vip'], optIn: 'opted_in' });
    expect(await outil('tag_contacts').executer(deps, T, { saved_segment: 'VIP', add_tags: ['relance'] }, PERSONNE)).toEqual({ tagged: 3 });
    expect(ecrits).toEqual([{ tenant: T, cible: { filters: { tags: ['vip'], optIn: 'opted_in' }, excludeIds: [] }, edits: { addTags: ['relance'] } }]);
  });
});

/** Deux arguments qui ne ciblent personne seuls : le mode accompagne des étiquettes, « n'a pas acheté » un « a acheté » (`tests/parite-criteres.test.ts`). */
const ACCOMPAGNEMENT: Readonly<Record<string, Record<string, unknown>>> = {
  tag_mode: { tags: ['vip'] },
  not_bought: { bought: { products: [{ sku: 'SER-60' }] } },
  tags_exclude: { opt_in: 'opted_in' },
  exclude_unreachable: { opt_in: 'opted_in' },
};

describe('🔴 un aller-retour par critère de la parité (`tests/parite/criteres.ts`)', () => {
  const cas = Object.values(CRITERES).flatMap((d) => ('mcp' in d ? d.mcp : [])).map((arg) => ({ arg, args: { ...ACCOMPAGNEMENT[arg], [arg]: EXEMPLES_MCP[arg] } }));

  it('la garde de la garde : chaque critère de la parité a son aller-retour', () => {
    expect(cas.length).toBe(Object.keys(EXEMPLES_MCP).length);
  });

  it.each(cas)('$arg : créé par Claude, relu lisible sous ses critères, il cible les mêmes fiches que ses critères donnés en direct', async ({ arg, args }) => {
    const { deps, lus } = monter();
    const direct = await filtresComptes(deps, lus, args);
    const cree = await outil('create_saved_segment').executer(deps, T, { name: `Segment ${arg}`, ...args }, PERSONNE) as Record<string, unknown>;
    expect(cree.unreadable).toBe(false);
    expect(cree.criteria).toEqual(args);
    const liste = await outil('list_saved_segments').executer(deps, T, {}, null) as { segments: Array<Record<string, unknown>> };
    expect(liste.segments).toEqual([expect.objectContaining({ name: `Segment ${arg}`, unreadable: false, criteria: args })]);
    expect(await filtresComptes(deps, lus, { saved_segment: `segment ${arg}` })).toEqual(direct);
  });

  it('le chemin inverse rend exactement les critères donnés, sans rien de plus, les formes que les exemples ne prennent pas comprises', () => {
    expect(criteresDesFiltres({ tags: ['vip'], tagMode: 'or', joignabiliteWhatsApp: 'connu_injoignable' })).toEqual({ tags: ['vip'], tag_mode: 'any', exclude_unreachable: true });
    const segment = (key: string, value: string) => ({ fieldFilters: [{ key, op: 'segment' as const, value }] });
    expect(criteresDesFiltres(segment('segment_etiquette_shopify', '{"etiquettes":["VIP"],"mode":"une"}'))).toEqual({ shopify_tags: { tags: ['VIP'], mode: 'any' } });
    expect(criteresDesFiltres(segment('segment_segment_shopify', '{"segments":["5501","5502"],"mode":"une"}'))).toEqual({ shopify_segments: { ids: ['5501', '5502'], mode: 'any' } });
    expect(criteresDesFiltres(segment('segment_achete', '{"produits":[{"produit":"8801"},{"sku":"SER-30"}],"jours":30}')))
      .toEqual({ bought: { products: [{ product_id: '8801' }, { sku: 'SER-30' }], within_days: 30 } });
    expect(criteresDesFiltres(segment('segment_reassort', '{"produit":"8801","min":60,"max":120}'))).toEqual({ days_since_product: { product_id: '8801', min: 60, max: 120 } });
    expect(criteresDesFiltres(segment('segment_collection', '{"collections":["4401"],"jours":90}'))).toEqual({ collections: { ids: ['4401'], within_days: 90 } });
    expect(criteresDesFiltres(segment('segment_depense', '{"max":500,"jours":365}'))).toEqual({ spent: { max: 500, within_days: 365 } });
  });
});

/**
 * LE CONTRAT DE `relireFiltres`, pour qui applique un segment hors de l'écran (relecture de la 7g-5) : lisible veut dire lu
 * sans perte et sélectif sur la FORME, rien de plus. Deux trous fermés : un numéro sans aucun chiffre, et une clé réservée
 * entourée d'espaces. Les contrôles de l'espace restent à l'appelant.
 */
describe('🔴 le contrat de `relireFiltres`, et ce qu’il ne garantit pas', () => {
  it('un numéro sans aucun chiffre ne sélectionne rien de précis : refusé à l’enregistrement, illisible à la relecture', async () => {
    for (const filtres of [{ phoneContains: '-' }, { phonePrefix: '+' }, { phonePrefix: '-' }]) {
      expect(relireFiltres(filtres).ok, JSON.stringify(filtres)).toBe(false);
      expect(await creerSegment(new FauxSegments([]), T, { nom: 'Tous', filtres }, null), JSON.stringify(filtres)).toMatchObject({ ok: false, statut: 400 });
    }
    // Avec un chiffre, ou à côté d'un critère qui sélectionne, rien ne change.
    for (const filtres of [{ phoneContains: '06 12' }, { phonePrefix: '06' }, { phonePrefix: '+33' }, { tags: ['vip'], phoneContains: '-' }]) {
      expect(relireFiltres(filtres).ok, JSON.stringify(filtres)).toBe(true);
    }
  });

  it('🔴 la clé d’un filtre de champ est rognée avant d’être classée : une clé réservée entourée d’espaces est lue comme un critère de segment', () => {
    expect(normalizeFieldFilters([{ key: ' ville ', op: 'eq', value: 'Paris' }])).toEqual([{ key: 'ville', op: 'eq', value: 'Paris' }]);
    const pasAchete = JSON.stringify({ produits: [{ sku: 'SER-30' }] });
    // Rangée en champ perso sans être lue, elle était appliquée par le SQL (qui rogne la clé) comme « n'a pas acheté » seul.
    expect(relireFiltres({ fieldFilters: [{ key: ' segment_pas_achete', op: 'eq', value: pasAchete }] }).ok).toBe(false);
    expect(relireFiltres({ fieldFilters: [{ key: ' segment_pas_achete ', op: 'segment', value: pasAchete }] }).ok).toBe(false);
    expect(relireFiltres({ fieldFilters: [{ key: ' segment_actif', op: 'segment', value: '30' }] }))
      .toEqual({ ok: true, filtres: { fieldFilters: [{ key: 'segment_actif', op: 'segment', value: '30' }] } });
  });

  it('au-delà de 20 filtres, un critère de segment à la clé entourée d’espaces fait refuser la liste, jamais la tronquer', () => {
    const champs = Array.from({ length: 20 }, (_, i) => ({ key: `champ${i}`, op: 'eq', value: 'x' }));
    expect(() => normalizeFieldFilters([...champs, { key: ' segment_actif', op: 'segment', value: '30' }])).toThrow(/20 filtres de champ au plus/);
  });

  it('lisible ne veut pas dire applicable : aucun contrôle de l’espace n’est refait, la cible les refait', async () => {
    const filtres = { optIn: 'opted_in' as const, tagsExclude: ['ancienne'] };
    expect(relireFiltres(filtres).ok).toBe(true);
    const { deps, segments } = monter({ inconnues: ['ancienne'] });
    segments.poser(T, 'Sauf anciens', filtres);
    await refuse(lireCibleMcp({ saved_segment: 'Sauf anciens' }, ENTREPRISE, deps, T, { identifiants: false }), 'invalid_args', /étiquette inconnue/);
  });
});

describe('les routes et le câblage', () => {
  it('🔴 les quatre routes sortent de la liste de travail, servies par leurs outils', () => {
    expect(ADRESSES['GET /contacts/segments-enregistres']).toEqual({ outils: ['list_saved_segments', 'find_contacts', 'prepare_campaign'] });
    expect(ADRESSES['POST /contacts/segments-enregistres']).toEqual({ outils: ['create_saved_segment'] });
    expect(ADRESSES['PATCH /contacts/segments-enregistres/:id']).toEqual({ outils: ['update_saved_segment'] });
    expect(ADRESSES['DELETE /contacts/segments-enregistres/:id']).toEqual({ outils: ['delete_saved_segment'] });
    expect(CHAMPS['POST /contacts/segments-enregistres']).toHaveProperty('aLaMain');
    expect(CHAMPS['DELETE /contacts/segments-enregistres/:id']).toEqual({ sansCorps: true });
  });

  it('🔴 la route et le serveur MCP lisent le MÊME dépôt, passé entier (`src/index.ts`)', () => {
    const index = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    const mcp = index.slice(index.indexOf('      mcp: {'));
    expect(index.match(/new PgSegmentsEnregistresStore\(/g)).toHaveLength(1);
    expect(index).toMatch(/\n\s+segmentsEnregistres: \{ store: segmentsEnregistresStore \},\n/);
    expect(mcp).toMatch(/\n\s+segmentsEnregistres: segmentsEnregistresStore,\n/);
  });

  it('les gestes partagés rendent les refus de la route, dans ses mots', async () => {
    const store = new FauxSegments([]);
    expect(await creerSegment(store, T, { nom: ' ', filtres: { tags: ['vip'] } }, null)).toEqual({ ok: false, statut: 400, erreur: 'nom du segment attendu' });
    expect(await modifierSegment(store, T, 'pas-un-id', { nom: 'A' })).toEqual({ ok: false, statut: 404, erreur: 'segment introuvable' });
    expect(await supprimerSegment(store, T, uuid(77))).toEqual({ ok: false, statut: 404, erreur: 'segment introuvable' });
    // Un identifiant qui n'en est pas un n'atteint jamais le dépôt : Postgres le refuserait en panne (22P02).
    expect(await supprimerSegment(store, T, 'pas-un-id')).toEqual({ ok: false, statut: 404, erreur: 'segment introuvable' });
  });
});
