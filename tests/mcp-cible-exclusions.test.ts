import { describe, it, expect } from 'vitest';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { RefusOutil } from '../src/mcp/saisie';
import { refusDesClesInconnues } from '../src/mcp/serveur';
import { lireCibleMcp, MAX_EXCLUSIONS_CIBLE } from '../src/mcp/cible';
import { DROITS } from '../src/offres/offres';
import type { BulkTarget } from '../src/crm/contact-store.pg';

/**
 * LES FICHES DÉCOCHÉES (lot « parité du lot 1 », point 1, plan `docs/superpowers/plans/2026-12-06-csm-parite-lot1.md`).
 * La console envoie `{ filters, excludeIds }` quand on coche tout ce qui correspond puis qu'on décoche quelques fiches ;
 * Claude le dit par `exclude_contact_ids`, à côté de critères ou d'un segment enregistré. 🔴 Une exclusion jetée ou qui ne
 * désigne personne ÉLARGIT l'audience : elle est refusée, jamais tronquée ni ignorée. L'application des exclusions en base
 * (`buildBulkSelector`, avant le `LIMIT`) est tenue par `tests/contact-cible-exclusions.test.ts`.
 */
const T = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
const AUTRE = 'f1f2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
const C1 = '11111111-1111-4111-8111-111111111111';
const C2 = '22222222-2222-4222-8222-222222222222';
const INCONNU = '99999999-9999-4999-8999-999999999999';
/** Une fiche dont l'identifiant porte des lettres : les majuscules s'y voient (un uuid de chiffres ne change pas). */
const C3 = 'abcdef12-3456-4abc-8def-abcdefabcdef';
const PRO = DROITS.pro.fonctions;
const SEGMENT = { id: '55555555-5555-4555-8555-555555555555', nom: 'Clients VIP', filtres: { tags: ['vip'], tagMode: 'and' }, creePar: null, modifieLe: new Date() };

function deps() {
  const lus: Array<{ tenant: string; ids: string[] }> = [];
  const d = {
    inbox: { contactIdsDesConversations: async (tenant: string, ids: string[]) => (tenant === T ? ids.map(() => C1) : []) },
    contacts: {
      // Seules C1 et C2 existent, et seulement dans l'espace T (la garde d'espace du store réel).
      contactIdsForTarget: async (tenant: string, cible: BulkTarget) => {
        if (!('ids' in cible)) return [];
        lus.push({ tenant, ids: [...cible.ids] });
        return tenant === T ? cible.ids.filter((i) => i === C1 || i === C2 || i === C3) : [];
      },
      suiviSegments: async () => ({ boutique: null }),
      etiquettesInconnues: async () => [],
    },
    champs: { list: async () => [] },
    segmentsEnregistres: { lister: async () => [SEGMENT] },
  } as unknown as DepsMcp;
  return { d, lus };
}

describe('exclude_contact_ids : les fiches décochées de la console', () => {
  it('des critères moins des fiches : la cible de la console, { filters, excludeIds }, dédoublonnée, chaque fiche vérifiée dans l’espace', async () => {
    const { d, lus } = deps();
    const cible = await lireCibleMcp({ tags: ['vip'], exclude_contact_ids: [C1, C2, C1] }, PRO, d, T, { identifiants: true });
    expect(cible).toEqual({ filters: expect.objectContaining({ tags: ['vip'] }), excludeIds: [C1, C2] });
    expect(lus).toEqual([{ tenant: T, ids: [C1, C2] }]);
  });

  it('sans exclusion, rien ne change : une liste vide, et aucune lecture de plus', async () => {
    const { d, lus } = deps();
    expect(await lireCibleMcp({ tags: ['vip'] }, PRO, d, T, { identifiants: true })).toEqual({ filters: expect.objectContaining({ tags: ['vip'] }), excludeIds: [] });
    expect(lus).toEqual([]);
  });

  it('un segment enregistré moins des fiches : ses filtres stockés, sans les fiches décochées', async () => {
    const { d } = deps();
    expect(await lireCibleMcp({ saved_segment: 'clients vip', exclude_contact_ids: [C2] }, PRO, d, T, { identifiants: true }))
      .toEqual({ filters: expect.objectContaining({ tags: ['vip'] }), excludeIds: [C2] });
  });

  it('🔴 avec une liste d’identifiants : refusée (il suffit de les retirer de la liste)', async () => {
    const { d } = deps();
    for (const args of [{ contact_ids: [C1, C2], exclude_contact_ids: [C2] }, { conversation_ids: [C1], exclude_contact_ids: [C2] }]) {
      await expect(lireCibleMcp(args, PRO, d, T, { identifiants: true }), JSON.stringify(args)).rejects.toThrow(/retirez-les de la liste/);
    }
  });

  it('🔴 seule : refusée, elle viserait presque tout l’espace', async () => {
    const { d, lus } = deps();
    await expect(lireCibleMcp({ exclude_contact_ids: [C1] }, PRO, d, T, { identifiants: true })).rejects.toThrow(/exclusion seule/);
    expect(lus).toEqual([]);
  });

  it('🔴 une fiche que l’espace n’a pas : refusée, elle ne retirerait personne (et une fiche d’un autre espace n’y est pas)', async () => {
    const { d } = deps();
    await expect(lireCibleMcp({ tags: ['vip'], exclude_contact_ids: [C1, INCONNU] }, PRO, d, T, { identifiants: true }))
      .rejects.toMatchObject({ code: 'not_found', message: expect.stringContaining(INCONNU) });
    await expect(lireCibleMcp({ tags: ['vip'], exclude_contact_ids: [C1] }, PRO, d, AUTRE, { identifiants: true }))
      .rejects.toMatchObject({ code: 'not_found' });
    await expect(lireCibleMcp({ saved_segment: 'clients vip', exclude_contact_ids: [INCONNU] }, PRO, d, T, { identifiants: true }))
      .rejects.toMatchObject({ code: 'not_found' });
  });

  it('🔴 mal formée, vide ou au-delà du plafond : refusée avant toute lecture en base', async () => {
    const { d, lus } = deps();
    const tropLongue = Array.from({ length: MAX_EXCLUSIONS_CIBLE + 1 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    for (const exclusions of [['pas-un-uuid'], [], 'C1', tropLongue]) {
      await expect(lireCibleMcp({ tags: ['vip'], exclude_contact_ids: exclusions }, PRO, d, T, { identifiants: true })).rejects.toThrow(RefusOutil);
    }
    expect(lus).toEqual([]);
  });

  it('un identifiant en majuscules désigne la même fiche : la base les rend en minuscules (relecture de P1)', async () => {
    const { d, lus } = deps();
    expect(C3.toUpperCase()).not.toBe(C3);
    expect(await lireCibleMcp({ tags: ['vip'], exclude_contact_ids: [C3.toUpperCase(), C3] }, PRO, d, T, { identifiants: true }))
      .toEqual({ filters: expect.objectContaining({ tags: ['vip'] }), excludeIds: [C3] });
    expect(lus).toEqual([{ tenant: T, ids: [C3] }]);
  });

  it('🔴 les trois actions de masse passent les fiches décochées jusqu’au dépôt (étiquettes, champ, consentement)', async () => {
    const { d } = deps();
    const cibles: Array<{ quoi: string; cible: BulkTarget }> = [];
    const avec = d as unknown as Record<string, unknown>;
    avec.offres = { offreDe: async () => ({ droits: { fonctions: PRO } }) };
    avec.couteux = { consommer: async () => ({ accepte: true, attenteMs: 0 }) };
    (avec.contacts as Record<string, unknown>).applyEditsMany = async (_t: string, cible: BulkTarget) => { cibles.push({ quoi: 'applyEditsMany', cible }); return { affected: 1 }; };
    avec.champs = { list: async () => [{ key: 'ville', label: 'Ville', type: 'text' }] };
    // La sélection du consentement ne rend personne : l'outil refuse alors, après avoir lu la cible qu'on vérifie.
    avec.suppression = { selection: async (_t: string, cible: BulkTarget) => { cibles.push({ quoi: 'selection', cible }); return []; } };
    const MOI = { userId: 'u1', autorisationId: 'aut-1' };
    const cible = { tags: ['vip'], exclude_contact_ids: [C2] };
    await OUTILS.find((o) => o.nom === 'tag_contacts')!.executer(d, T, { ...cible, add_tags: ['relance'] }, MOI);
    await OUTILS.find((o) => o.nom === 'set_contact_field')!.executer(d, T, { ...cible, key: 'ville', value: 'Lyon' }, MOI);
    await expect(OUTILS.find((o) => o.nom === 'set_contacts_consent')!.executer(d, T, { ...cible, consent: 'opted_out' }, MOI)).rejects.toThrow(RefusOutil);
    expect(cibles.map((c) => [c.quoi, 'excludeIds' in c.cible ? c.cible.excludeIds : null])).toEqual([
      ['applyEditsMany', [C2]], ['applyEditsMany', [C2]], ['selection', [C2]],
    ]);
  });

  it('annoncée par les outils qui agissent sur leur cible, et par eux seuls, sous la borne que la lecture applique', () => {
    const schema = (nom: string) => OUTILS.find((o) => o.nom === nom)!.entree.properties as Record<string, { maxItems?: number } | undefined>;
    for (const nom of ['prepare_campaign', 'tag_contacts', 'set_contact_field', 'set_contacts_consent']) {
      expect(schema(nom).exclude_contact_ids?.maxItems, nom).toBe(MAX_EXCLUSIONS_CIBLE);
    }
    // find_contacts compte par les filtres seuls (son total mentirait), un segment ne garde que des critères, la
    // suppression a sa propre cible.
    for (const nom of ['find_contacts', 'create_saved_segment', 'update_saved_segment', 'prepare_contacts_deletion']) {
      expect(schema(nom).exclude_contact_ids, nom).toBeUndefined();
    }
  });

  it('find_contacts refuse la clé avec une phrase qui dit où elle se donne, pas « reconnectez »', () => {
    const fc = OUTILS.find((o) => o.nom === 'find_contacts')!;
    expect(refusDesClesInconnues(fc, fc.entree, { tags: ['vip'], exclude_contact_ids: [C1] })).toMatch(/prepare_campaign/);
  });
});
