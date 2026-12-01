import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { OUTILS, outilsPour, type DepsMcp } from '../src/mcp/outils';
import { refusDesClesInconnues } from '../src/mcp/serveur';
import { ADRESSES } from './parite/adresses';
import type { ContactRow } from '../src/crm/contact-store.pg';
import type { ContactsEditionOperateur } from '../src/crm/editer-fiche-operateur';
import { CHAMPS_A_RETIRER_MAX, LONGUEUR_MAX_NOM_FICHE } from '../src/crm/editer-fiche-operateur';
import { LONGUEUR_MAX_CLE_CHAMP } from '../src/mcp/outils-champs';

/**
 * LA FICHE D'UN CONTACT DEPUIS CLAUDE (lot 1 du CSM virtuel, B10, livraison 7g-4) : `update_contact` passe par l'écriture de
 * la fiche de la console (`creerEditionFicheOperateur`, puis `applyEdits`), directe et au nom d'une personne. 🔴 Il n'y
 * passe que le nom et les champs à vider : jamais d'étiquette à ajouter (la fiche publierait « tag ajouté », et une
 * automation sur étiquette partirait sans clic), jamais de consentement. Le faux dépôt est une classe dont la méthode lit
 * `this`, comme `PgContactStore` : un appel détaché casserait ici. Il note l'espace visé et ne rend que ses fiches.
 */
const T = 't1';
const MOI = { userId: 'u1', autorisationId: 'aut-1' };
const C1 = '11111111-1111-4111-8111-111111111111';
const C2 = '22222222-2222-4222-8222-222222222222';
const outil = OUTILS.find((o) => o.nom === 'update_contact')!;

function fiche(id: string, tenant: string, nom: string | null, fields: Record<string, unknown>): ContactRow & { tenant: string } {
  return {
    tenant, id, phoneE164: '+33612345678', bsuid: null, externalId: null, profileName: nom, optInStatus: 'opted_out', fields,
    tags: ['vip'], createdAt: '2026-11-01T00:00:00.000Z', blockedAt: null, whatsappJoignable: null, whatsappJoignableLe: null, risque: null,
  };
}

type Edits = Parameters<ContactsEditionOperateur['applyEdits']>[2];

/** Le dépôt de la fiche, comme le vrai : une classe dont la méthode lit `this`, qui ne voit que les fiches de son espace. */
class FauxFiches implements ContactsEditionOperateur {
  readonly fiches = new Map([[C1, fiche(C1, T, 'Léa', { ville: 'Lyon', prenom: 'Léa' })], [C2, fiche(C2, 't2', 'Autre', {})]]);
  readonly appels: Array<{ tenant: string; contactId: string; edits: Edits }> = [];
  async applyEdits(tenant: string, contactId: string, edits: Edits) {
    this.appels.push({ tenant, contactId, edits });
    const f = this.fiches.get(contactId);
    if (!f || f.tenant !== tenant) return null;
    const fields = { ...f.fields };
    for (const k of edits.removeFields ?? []) delete fields[k];
    const { tenant: _t, ...ligne } = { ...f, fields, ...(edits.profileName !== undefined ? { profileName: edits.profileName } : {}) };
    return { contact: ligne, addedTags: [], consentementChange: false };
  }
}

function monter() {
  const fiches = new FauxFiches();
  const cherches: Array<{ tenant: string; phone: string }> = [];
  const audits: string[] = [];
  const deps = {
    editionFiche: fiches,
    contacts: {
      findByPhone: async (tenant: string, phone: string) => {
        cherches.push({ tenant, phone });
        return tenant === T && phone === '+33612345678' ? fiches.fiches.get(C1)! : null;
      },
    },
    champs: { list: async () => [] },
    ensureSocleField: async () => { throw new Error('ensureSocleField ne devrait pas être appelée'); },
    journal: async (_t: string, _a: unknown, action: string) => { audits.push(action); },
  } as unknown as DepsMcp;
  return { deps, fiches, cherches, audits };
}

describe('update_contact : la fiche d’un contact depuis Claude (CSM, B10, livraison 7g-4)', () => {
  it('🔴 une écriture directe au nom d’une personne, ouverte à toutes les offres comme create_contact ; une clé ne la voit pas', () => {
    expect(outil.scope).toBe('mcp:write');
    expect(outil.exigePersonne).toBe(true);
    expect(outil.fonction).toBeNull();
    expect(outil.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false });
    expect(outil.ecran?.({}, {})).toBe('/contacts');
    expect(outilsPour({ scopes: ['mcp:read', 'mcp:write'], personne: null }).map((o) => o.nom)).not.toContain('update_contact');
  });

  it('🔴 le nom et les champs à vider passent par l’écriture de la fiche, et rien d’autre : ni étiquette, ni consentement', async () => {
    const { deps, fiches, audits } = monter();
    const r = await outil.executer(deps, T, { contact_id: C1, name: '  Léa Martin ', clear_fields: [' ville ', 'ville', 'orpheline'] }, MOI);
    expect(fiches.appels).toEqual([{
      tenant: T, contactId: C1,
      edits: { fields: {}, removeFields: ['ville', 'orpheline'], addTags: [], removeTags: [], profileName: 'Léa Martin' },
    }]);
    expect(r).toEqual({ contact_id: C1, name: 'Léa Martin', fields: { prenom: 'Léa' } });
    // Aucun consentement écrit : l'écriture de la fiche ne journalise rien (le serveur trace l'appel, `mcp.ecriture`).
    expect(audits).toEqual([]);
  });

  it('name: null vide le nom ; un champ omis n’est pas touché', async () => {
    const { deps, fiches } = monter();
    expect(await outil.executer(deps, T, { contact_id: C1, name: null }, MOI)).toMatchObject({ name: null, fields: { ville: 'Lyon', prenom: 'Léa' } });
    expect(fiches.appels[0]?.edits).toEqual({ fields: {}, removeFields: [], addTags: [], removeTags: [], profileName: null });
  });

  it('🔴 désignée par son numéro (lu dans l’espace du jeton) ou par son identifiant, jamais les deux ni aucun', async () => {
    const { deps, fiches, cherches } = monter();
    await outil.executer(deps, T, { phone: '+33612345678', name: 'Léa' }, MOI);
    expect(cherches).toEqual([{ tenant: T, phone: '+33612345678' }]);
    expect(fiches.appels.map((a) => [a.tenant, a.contactId])).toEqual([[T, C1]]);
    for (const args of [{ name: 'X' }, { phone: '+33612345678', contact_id: C1, name: 'X' }]) {
      await expect(outil.executer(deps, T, args, MOI), JSON.stringify(args)).rejects.toMatchObject({ code: 'invalid_args' });
    }
    await expect(outil.executer(deps, T, { phone: '+33699999999', name: 'X' }, MOI)).rejects.toMatchObject({ code: 'not_found' });
    await expect(outil.executer(deps, T, { phone: 'n’importe quoi', name: 'X' }, MOI)).rejects.toMatchObject({ code: 'invalid_args' });
    expect(fiches.appels).toHaveLength(1);
  });

  it('🔴 la fiche d’un autre espace, ou un identifiant mal formé : refusé, rien n’est écrit ailleurs', async () => {
    const { deps, fiches } = monter();
    await expect(outil.executer(deps, T, { contact_id: C2, name: 'X' }, MOI)).rejects.toMatchObject({ code: 'not_found' });
    expect(fiches.appels.map((a) => a.tenant)).toEqual([T]);
    expect(fiches.fiches.get(C2)?.profileName).toBe('Autre');
    await expect(outil.executer(deps, T, { contact_id: 'pas-un-uuid', name: 'X' }, MOI)).rejects.toMatchObject({ code: 'invalid_args' });
    expect(fiches.appels).toHaveLength(1);
  });

  it('sans personne, sans rien à modifier, ou au-delà d’une borne annoncée : refusé, rien n’est écrit', async () => {
    const { deps, fiches } = monter();
    const refuses: Array<Record<string, unknown>> = [
      { contact_id: C1 },
      { contact_id: C1, name: '   ' },
      { contact_id: C1, name: 'x'.repeat(LONGUEUR_MAX_NOM_FICHE + 1) },
      { contact_id: C1, name: 12 },
      { contact_id: C1, clear_fields: [] },
      { contact_id: C1, clear_fields: Array.from({ length: CHAMPS_A_RETIRER_MAX + 1 }, (_v, i) => `c${i}`) },
      { contact_id: C1, clear_fields: ['x'.repeat(LONGUEUR_MAX_CLE_CHAMP + 1)] },
      { contact_id: C1, clear_fields: ['  '] },
      { contact_id: C1, clear_fields: 'ville' },
    ];
    for (const args of refuses) {
      await expect(outil.executer(deps, T, args, MOI), JSON.stringify(args).slice(0, 80)).rejects.toMatchObject({ code: 'invalid_args' });
    }
    // Rien à modifier : la phrase de l'outil, dans ses mots, pas celle de la fiche de la console.
    await expect(outil.executer(deps, T, { contact_id: C1 }, MOI)).rejects.toThrow('rien à modifier : name ou clear_fields');
    await expect(outil.executer(deps, T, { contact_id: C1, name: 'X' }, null)).rejects.toMatchObject({ code: 'forbidden' });
    expect(fiches.appels).toEqual([]);
    // Pile à la borne : accepté.
    await outil.executer(deps, T, { contact_id: C1, name: 'x'.repeat(LONGUEUR_MAX_NOM_FICHE) }, MOI);
    expect(fiches.appels).toHaveLength(1);
  });

  /**
   * Relecture de la 7g-4 : la pose d'étiquettes passée à l'écriture de la fiche (`AUCUNE_POSE`) n'est PAS une garde,
   * l'écriture ne l'appelle qu'après avoir posé les étiquettes et avale son rejet. La vraie garde est en amont, et c'est
   * elle que ce test tient : le serveur refuse toute clé que le schéma n'annonce pas, et l'outil, appelé sans le serveur,
   * ne transmet que le nom et les champs à vider.
   */
  it('🔴 relecture : la vraie garde, le refus des clés inconnues et l’entrée réduite au nom et aux champs vidés', async () => {
    for (const cle of ['add_tags', 'addTags', 'tags', 'remove_tags', 'consent', 'opt_in', 'optInStatus', 'fields']) {
      expect(refusDesClesInconnues(outil, outil.entree, { contact_id: C1, name: 'X', [cle]: ['vip'] }), cle).toMatch(/^paramètre inconnu : /);
    }
    expect(refusDesClesInconnues(outil, outil.entree, { contact_id: C1, name: 'X', clear_fields: ['ville'] })).toBeNull();
    const { deps, fiches } = monter();
    await outil.executer(deps, T, { contact_id: C1, name: 'X', addTags: ['vip'], optInStatus: 'opted_in', fields: { ville: 'Paris' } }, MOI);
    expect(fiches.appels.map((a) => a.edits)).toEqual([{ fields: {}, removeFields: [], addTags: [], removeTags: [], profileName: 'X' }]);
  });

  it('🔴 le schéma annonce les bornes de l’écriture de la fiche, et ne prend ni étiquette ni consentement', () => {
    const p = outil.entree.properties;
    expect(Object.keys(p).sort()).toEqual(['clear_fields', 'contact_id', 'name', 'phone']);
    expect(p.name).toMatchObject({ maxLength: LONGUEUR_MAX_NOM_FICHE });
    expect(p.clear_fields).toMatchObject({ maxItems: CHAMPS_A_RETIRER_MAX, items: { maxLength: LONGUEUR_MAX_CLE_CHAMP } });
    expect(outil.entree.additionalProperties).toBe(false);
  });

  /**
   * La parité (B10, livraison 7g-4) : les deux routes de la fiche et de l'action en masse sont servies, sans reste. Lever un
   * STOP reste à l'opérateur devant la fiche : la raison est écrite dans la table, à côté de la décision.
   */
  it('🔴 la parité : la fiche et l’action en masse servies par leurs outils, sans reste', () => {
    expect(ADRESSES['PATCH /contacts/:contactId']).toEqual({ outils: ['update_contact', 'set_contact_field', 'tag_contacts', 'set_contacts_consent'] });
    expect(ADRESSES['POST /contacts/bulk']).toEqual({ outils: ['tag_contacts', 'set_contact_field', 'set_contacts_consent'] });
  });

  /** Le câblage partagé : les dépôts passés ENTIERS (leurs méthodes lisent `this`), jamais une méthode détachée. */
  it('🔴 le câblage passe le dépôt des contacts entier à la fiche de Claude et au oui du consentement', () => {
    const source = readFileSync(fileURLToPath(new URL('../src/index.ts', import.meta.url)), 'utf8');
    expect(source).toMatch(/\n {8}editionFiche: contactStore,\n/);
    expect(source).toMatch(/\n {6}consentement: contactStore,\n/);
  });
});
