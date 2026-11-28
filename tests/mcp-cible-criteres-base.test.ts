import { describe, it, expect } from 'vitest';
import { lireCibleMcp } from '../src/mcp/cible';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { DROITS } from '../src/offres/offres';
import type { BulkTarget } from '../src/crm/contact-store.pg';
import { MAX_FIELD_FILTERS, MAX_FIELD_KEY, MAX_FIELD_VALUE, MAX_TAGS } from '../src/crm/contact-filters';
import { LONGUEUR_MAX_ETIQUETTE } from '../src/crm/poser-etiquette';
import { CONTACT_FIELD_OPS } from '../web/lib/partage/contact-filters';
import { NIVEAUX_RISQUE } from '../web/lib/partage/risque';
import { CLES_SEGMENT } from '../web/lib/partage/segments';

/**
 * LES CRITÈRES DE BASE DE LA CIBLE (lot 1 du CSM virtuel, B10, livraison 5b) : l'exclusion d'étiquettes, le préfixe et les
 * chiffres du numéro, le nom, les injoignables, le risque et les champs de la fiche, pour `find_contacts` et
 * `prepare_campaign`. 🔴 Là où le mini-CRM JETTE une valeur mal formée, la cible la REFUSE : une exclusion jetée élargit
 * l'audience d'une campagne. Une exclusion seule est refusée (« tous sauf » viserait presque tout l'espace), et une
 * étiquette exclue comme un champ doivent exister dans l'espace (mal orthographiée, une exclusion n'exclurait personne ;
 * sur une clé inconnue, « vide » viserait tout le monde).
 */
const T = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
const PRO = DROITS.pro.fonctions;
/** Une clé déclarée plus longue que ce qu'un filtre garde : `normalizeFieldFilters` la couperait après le contrôle. */
const CLE_LONGUE = 'k'.repeat(MAX_FIELD_KEY + 1);
const champsLus: string[] = [];
const etiquettesLues: Array<[string, string[]]> = [];
const deps = {
  contacts: {
    suiviSegments: async () => ({ boutique: null }),
    // L'espace connaît « client » et « ancien » (déclarées ou portées), rien d'autre.
    etiquettesInconnues: async (tenant: string, noms: string[]) => {
      etiquettesLues.push([tenant, noms]);
      return noms.filter((n) => n !== 'client' && n !== 'ancien');
    },
  },
  champs: {
    list: async (tenant: string) => {
      champsLus.push(tenant);
      return [
        { key: 'ville', type: 'text' }, { key: 'contrat', type: 'text' }, { key: 'abonne', type: 'boolean' },
        { key: 'naissance', type: 'date' }, { key: CLE_LONGUE, type: 'text' },
      ];
    },
  },
} as unknown as DepsMcp;
const lire = (args: Record<string, unknown>) => lireCibleMcp(args, PRO, deps, T, { identifiants: false });
const filtres = async (args: Record<string, unknown>) => {
  const c: BulkTarget = await lire(args);
  if (!('filters' in c)) throw new Error('pas un jeu de filtres');
  return c.filters;
};
const refuse = (args: Record<string, unknown>, motif: RegExp) => expect(lire(args)).rejects.toMatchObject({ code: 'invalid_args', message: expect.stringMatching(motif) });

describe('les critères de base de la cible (CSM, B10, livraison 5b)', () => {
  it('🔴 chacun se traduit exactement dans le critère du mini-CRM, ensemble comme seul', async () => {
    expect(await filtres({
      tags: ['vip'], tags_exclude: ['client', ' ancien '], phone_prefix: '+336', phone_contains: '1234', name_search: ' Dupont ',
      exclude_unreachable: true, risk: 'eleve', fields: [{ field: 'ville', op: 'eq', value: ' Paris ' }, { field: 'contrat', op: 'empty' }],
    })).toEqual({
      tags: ['vip'], tagsExclude: ['client', 'ancien'], phonePrefix: '+336', phoneContains: '1234', nameSearch: 'Dupont',
      joignabiliteWhatsApp: 'connu_injoignable', risque: 'eleve',
      fieldFilters: [{ key: 'ville', op: 'eq', value: 'Paris' }, { key: 'contrat', op: 'empty', value: '' }],
    });
    expect(champsLus).toContain(T);
    // Chaque critère qui sélectionne cible seul (en Pro : les champs de la fiche ne demandent pas l'analyse).
    for (const args of [{ phone_prefix: '+32' }, { phone_contains: '0612' }, { name_search: 'Léa' }, { risk: 'faible' }, { fields: [{ field: 'ville', op: 'not_empty' }] }]) {
      await expect(lire(args), JSON.stringify(args)).resolves.toBeDefined();
    }
    // exclude_unreachable false ne pose aucun critère.
    expect(await filtres({ tags: ['vip'], exclude_unreachable: false })).toEqual({ tags: ['vip'] });
  });

  it('🔴 une exclusion seule est refusée : « tous sauf » viserait presque tout l’espace ; accompagnée, elle passe', async () => {
    await refuse({ tags_exclude: ['client'] }, /exclusion seule/);
    await refuse({ exclude_unreachable: true }, /exclusion seule/);
    await refuse({ tags_exclude: ['client'], exclude_unreachable: true }, /exclusion seule/);
    // Un champ qui « ne contient pas » exclut aussi, seul ou avec une autre exclusion.
    const sauf = { field: 'ville', op: 'not_contains', value: 'Paris' };
    await refuse({ fields: [sauf] }, /exclusion seule/);
    await refuse({ tags_exclude: ['client'], fields: [sauf] }, /exclusion seule/);
    expect(await filtres({ tags_exclude: ['client'], opt_in: 'opted_in' })).toEqual({ tagsExclude: ['client'], optIn: 'opted_in' });
    expect(await filtres({ opt_in: 'opted_in', fields: [sauf] })).toEqual({ optIn: 'opted_in', fieldFilters: [{ key: 'ville', op: 'not_contains', value: 'Paris' }] });
    expect((await filtres({ fields: [sauf, { field: 'contrat', op: 'contains', value: 'pro' }] })).fieldFilters).toHaveLength(2);
  });

  it('🔴 une étiquette d’exclusion vide ou de trop est refusée, jamais jetée (l’exclusion disparaîtrait)', async () => {
    // Chacune par son propre message, avant toute lecture en base : la lecture refuserait aussi « », en parlant d'une
    // étiquette inconnue.
    for (const v of [[], 'client']) await refuse({ tags: ['vip'], tags_exclude: v }, /« tags_exclude » : une liste d’étiquettes est attendue/);
    for (const v of [[''], ['  '], ['client', ''], [42]]) await refuse({ tags: ['vip'], tags_exclude: v }, /« tags_exclude » : des étiquettes non vides/);
    await refuse({ tags: ['vip'], tags_exclude: Array.from({ length: MAX_TAGS + 1 }, (_, i) => `e${i}`) }, new RegExp(`${MAX_TAGS} étiquettes au plus`));
  });

  it('🔴 une étiquette d’exclusion que l’espace ne connaît pas est refusée en la nommant : mal orthographiée, elle n’exclurait personne', async () => {
    await refuse({ tags: ['vip'], tags_exclude: ['client', 'clients'] }, /étiquette inconnue dans cet espace : clients/);
    expect(etiquettesLues.at(-1)).toEqual([T, ['client', 'clients']]);
    // La casse compte, comme dans le SQL de l'exclusion : « CLIENT » n'exclurait pas les porteurs de « client ».
    await refuse({ tags: ['vip'], tags_exclude: ['CLIENT'] }, /étiquette inconnue dans cet espace : CLIENT/);
    // Lue sans ses espaces et sans doublon.
    expect(await filtres({ tags: ['vip'], tags_exclude: ['client', ' client '] })).toEqual({ tags: ['vip'], tagsExclude: ['client'] });
    expect(etiquettesLues.at(-1)).toEqual([T, ['client']]);
    // Rien n'est lu en base pour un argument mal formé : la forme d'abord, même celle d'un autre critère.
    const avant = etiquettesLues.length;
    await refuse({ tags: ['vip'], tags_exclude: ['clients'], fields: [{ field: 'ville', op: 'egal', value: 'Paris' }] }, /opérateur de « ville »/);
    expect(etiquettesLues).toHaveLength(avant);
  });

  it('🔴 un numéro, un nom, une joignabilité ou un risque mal formés sont refusés', async () => {
    for (const p of ['336', '+33 6', '+0', '+', 'abc']) await refuse({ phone_prefix: p }, /phone_prefix/);
    for (const c of ['1', 'abc', '06 12']) await refuse({ phone_contains: c }, /phone_contains/);
    for (const n of ['', '  ', 'x'.repeat(101)]) await refuse({ name_search: n }, /name_search/);
    await refuse({ tags: ['vip'], exclude_unreachable: 'oui' }, /exclude_unreachable/);
    for (const r of ['haut', 'élevé', 3]) await refuse({ risk: r }, /risk/);
  });

  it('🔴 un champ existe dans l’espace ; un champ de l’analyse ou d’achats a son argument ; un opérateur qui compare porte une valeur', async () => {
    await refuse({ fields: [{ field: 'vile', op: 'empty' }] }, /champ inconnu dans cet espace : vile/);
    await refuse({ fields: [{ field: 'analyse_sentiment', op: 'eq', value: 'negatif' }] }, /analysis/);
    await refuse({ fields: [{ field: CLES_SEGMENT.commandes, op: 'eq', value: '1' }] }, /pas un champ personnalisé/);
    await refuse({ fields: [{ field: 'ville', op: 'gte', value: '3' }] }, /opérateur/);
    // Un opérateur vraiment inconnu : le mini-CRM le ramènerait à `eq` en silence ; la cible le refuse.
    await refuse({ fields: [{ field: 'ville', op: 'like', value: 'Par%' }] }, /opérateur de « ville »/);
    for (const op of ['eq', 'contains', 'not_contains']) await refuse({ fields: [{ field: 'ville', op, value: ' ' }] }, /compare une valeur/);
    await refuse({ fields: [{ field: 'ville', op: 'eq', value: 'x'.repeat(MAX_FIELD_VALUE + 1) }] }, /compare une valeur/);
    await refuse({ fields: [] }, /fields/);
    await refuse({ fields: [{ op: 'empty' }] }, /désigne un champ/);
    // Les champs de base de la fiche (prénom, nom, e-mail) existent avant d'avoir servi, comme pour une campagne.
    expect((await filtres({ fields: [{ field: 'email', op: 'contains', value: '@exemple.fr' }] })).fieldFilters)
      .toEqual([{ key: 'email', op: 'contains', value: '@exemple.fr' }]);
  });

  it('🔴 une clé plus longue que ce qu’un filtre garde est refusée, même déclarée : coupée après le contrôle, elle viserait un autre champ', async () => {
    await refuse({ fields: [{ field: CLE_LONGUE, op: 'empty' }] }, new RegExp(`${MAX_FIELD_KEY} caractères au plus`));
    expect((await filtres({ fields: [{ field: 'ville', op: 'empty' }] })).fieldFilters).toEqual([{ key: 'ville', op: 'empty', value: '' }]);
  });

  it('🔴 la valeur comparée prend la forme du stockage de son type : « oui » est true, une date se compare dans sa forme ISO', async () => {
    expect((await filtres({ fields: [{ field: 'abonne', op: 'eq', value: 'Oui' }] })).fieldFilters).toEqual([{ key: 'abonne', op: 'eq', value: 'true' }]);
    expect((await filtres({ fields: [{ field: 'abonne', op: 'eq', value: 'NON' }] })).fieldFilters).toEqual([{ key: 'abonne', op: 'eq', value: 'false' }]);
    for (const v of ['peut-être', 'vrai']) await refuse({ fields: [{ field: 'abonne', op: 'eq', value: v }] }, /champ oui\/non : true ou false/);
    expect((await filtres({ fields: [{ field: 'naissance', op: 'eq', value: '1990-11-28 10:00' }] })).fieldFilters)
      .toEqual([{ key: 'naissance', op: 'eq', value: '1990-11-28' }]);
    // Une partie de la forme stockée reste cherchable ; une forme que le stockage n'a jamais est refusée : « ne contient
    // pas » garderait tout le monde.
    expect((await filtres({ opt_in: 'opted_in', fields: [{ field: 'naissance', op: 'not_contains', value: '1990-11' }] })).fieldFilters)
      .toEqual([{ key: 'naissance', op: 'not_contains', value: '1990-11' }]);
    for (const op of ['eq', 'contains', 'not_contains']) {
      await refuse({ opt_in: 'opted_in', fields: [{ field: 'naissance', op, value: '28/11/1990' }] }, /est une date/);
    }
  });

  it('🔴 une liste d’identifiants refuse un critère de base : ignoré en silence, il ne filtrerait rien', async () => {
    const C1 = '11111111-1111-4111-8111-111111111111';
    for (const cle of ['tags_exclude', 'phone_prefix', 'phone_contains', 'name_search', 'exclude_unreachable', 'risk', 'fields']) {
      const valeur = { tags_exclude: ['client'], phone_prefix: '+33', phone_contains: '12', name_search: 'Léa', exclude_unreachable: true,
        risk: 'eleve', fields: [{ field: 'ville', op: 'not_empty' }] }[cle];
      await expect(lireCibleMcp({ contact_ids: [C1], [cle]: valeur }, PRO, deps, T, { identifiants: true }), cle)
        .rejects.toMatchObject({ code: 'invalid_args', message: expect.stringMatching(/ne se combine pas/) });
    }
  });

  it('🔴 vingt filtres au plus, champs de la fiche compris, jamais tronqués', async () => {
    const champs = Array.from({ length: MAX_FIELD_FILTERS + 1 }, () => ({ field: 'ville', op: 'not_empty' }));
    await refuse({ fields: champs }, new RegExp(`${MAX_FIELD_FILTERS} filtres au plus`));
  });

  it('🔴 chaque borne appliquée est annoncée dans le schéma, sur chaque outil de la cible', () => {
    for (const nom of ['find_contacts', 'tag_contacts', 'prepare_campaign', 'set_contact_field']) {
      const p = OUTILS.find((o) => o.nom === nom)!.entree.properties;
      expect(p.tags_exclude, nom).toMatchObject({
        type: 'array', minItems: 1, maxItems: MAX_TAGS, items: { type: 'string', minLength: 1, maxLength: LONGUEUR_MAX_ETIQUETTE, pattern: '\\S' },
      });
      expect(p.phone_prefix, nom).toMatchObject({ type: 'string', pattern: '^\\+[1-9][0-9]{0,14}$' });
      expect(p.phone_contains, nom).toMatchObject({ type: 'string', pattern: '^[0-9]{2,15}$' });
      expect(p.name_search, nom).toMatchObject({ type: 'string', minLength: 1, maxLength: 100, pattern: '\\S' });
      expect(p.exclude_unreachable, nom).toMatchObject({ type: 'boolean' });
      expect(p.risk, nom).toMatchObject({ type: 'string', enum: [...NIVEAUX_RISQUE] });
      expect(p.fields, nom).toMatchObject({ type: 'array', minItems: 1, maxItems: MAX_FIELD_FILTERS, items: { required: ['field', 'op'], additionalProperties: false } });
      const champ = p.fields!.items!.properties!;
      expect(champ.field, nom).toMatchObject({ type: 'string', minLength: 1, maxLength: MAX_FIELD_KEY, pattern: '\\S' });
      expect(champ.op, nom).toMatchObject({ type: 'string', enum: [...CONTACT_FIELD_OPS] });
      expect(champ.value, nom).toMatchObject({ type: 'string', minLength: 1, maxLength: MAX_FIELD_VALUE, pattern: '\\S' });
    }
  });
});
