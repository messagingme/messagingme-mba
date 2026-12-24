import { describe, it, expect } from 'vitest';
import { buildContactWhere } from '../src/crm/contact-store.pg';
import { FiltreContactInvalide, normalizeFieldFilters } from '../src/crm/contact-filters';
import { parseFilters } from '../src/http/import';
import { evaluateConditionGroup, type EvalContext } from '../src/workflow/conditions';
import { filtersToQuery } from '../web/lib/contact-filters';
import { CLE_VISITEUR } from '../web/lib/partage/champs';
import { filtresQuiSelectionnent, horsVisiteurs, type ContactFieldFilter } from '../web/lib/partage/contact-filters';
import { debutDAdresseCherche, nomDeLaFiche, nomSansProfil } from '../web/lib/partage/visiteur';

/**
 * « EST UN VISITEUR DU SITE », du filtre de l'écran à la requête, et dans la condition d'un scénario (lot 2 du chat du site,
 * plan du 2026-12-23). Une seule forme pour les trois usages : le filtre du mini-CRM, l'audience, et la fiche ouverte depuis
 * une conversation du site.
 */
const V = 'site_abcdef0633000001abcdef0123456789';
const critere = (op: string, value = ''): ContactFieldFilter => ({ key: CLE_VISITEUR, op, value }) as ContactFieldFilter;

describe('le critère « visiteur du site »', () => {
  it('seulement eux, sauf eux, ou un seul : la colonne de la fiche, jamais un champ perso', () => {
    expect(buildContactWhere('t1', { fieldFilters: [critere('not_empty')] })).toEqual({
      where: 'tenant_id = $1 and deleted_at is null and visiteur_id is not null', params: ['t1'],
    });
    expect(buildContactWhere('t1', { fieldFilters: [critere('empty')] })).toEqual({
      where: 'tenant_id = $1 and deleted_at is null and visiteur_id is null', params: ['t1'],
    });
    expect(buildContactWhere('t1', { tags: ['vip'], fieldFilters: [critere('eq', V)] })).toEqual({
      where: 'tenant_id = $1 and deleted_at is null and tags @> $2::text[] and visiteur_id = $3', params: ['t1', ['vip'], V],
    });
  });

  it('🔴 un opérateur d’ailleurs, ou une égalité sans valeur, ne vise PERSONNE : refusé à l’entrée, « false » dans la requête', () => {
    for (const f of [critere('contains', 'site_'), critere('not_contains', 'x'), critere('eq'), critere('gte', '1'), critere('segment', 'true'), critere('inconnu')]) {
      expect(() => normalizeFieldFilters([f]), f.op).toThrow(FiltreContactInvalide);
      expect(buildContactWhere('t1', { fieldFilters: [f] }).where, f.op).toBe('tenant_id = $1 and deleted_at is null and false');
    }
  });

  it('l’écran et l’API s’entendent sur sa forme, la valeur d’un « vide » jetée', () => {
    for (const [pose, lu] of [[critere('not_empty'), critere('not_empty')], [critere('empty', 'reste'), critere('empty')], [critere('eq', ` ${V} `), critere('eq', V)]] as const) {
      expect(parseFilters(Object.fromEntries(filtersToQuery({ fieldFilters: [pose] }).entries()))).toEqual({ fieldFilters: [lu] });
    }
  });

  it('🔴 « sauf les visiteurs » seul ne sélectionne personne de précis : ni segment enregistré, ni cible', () => {
    expect(filtresQuiSelectionnent({ fieldFilters: [critere('empty')] })).toBe(false);
    expect(filtresQuiSelectionnent({ fieldFilters: [critere('not_empty')] })).toBe(true);
    expect(filtresQuiSelectionnent({ tags: ['vip'], fieldFilters: [critere('empty')] })).toBe(true);
    // Un champ perso « vide » reste un critère : la règle d'avant.
    expect(filtresQuiSelectionnent({ fieldFilters: [{ key: 'ville', op: 'empty', value: '' }] })).toBe(true);
  });

  it('🔴 l’audience d’une campagne se compte sans eux, aucune ne leur écrit ; les autres critères restent', () => {
    const ville: ContactFieldFilter = { key: 'ville', op: 'eq', value: 'Paris' };
    expect(horsVisiteurs({ tags: ['vip'], fieldFilters: [ville] })).toEqual({ tags: ['vip'], fieldFilters: [critere('empty'), ville] });
    expect(horsVisiteurs({})).toEqual({ fieldFilters: [critere('empty')] });
    // Un segment enregistré « seulement les visiteurs », repris dans une campagne : personne, et c'est la vérité.
    expect(buildContactWhere('t1', horsVisiteurs({ fieldFilters: [critere('not_empty')] })).where)
      .toBe('tenant_id = $1 and deleted_at is null and visiteur_id is null and visiteur_id is not null');
  });
});

describe('la condition « est un visiteur du site »', () => {
  const contexte = (over: Partial<EvalContext>): EvalContext => ({
    fields: {}, tags: [], optIn: 'unknown', name: null, phone: null, bsuid: null, analyse: null,
    now: new Date('2026-12-24T10:00:00Z'), timeZone: 'Europe/Paris', businessHours: {}, ...over,
  });
  const vraie = (over: Partial<EvalContext>): boolean =>
    evaluateConditionGroup({ match: 'all', clauses: [{ kind: 'identity', op: 'has_visitor_id' }] }, contexte(over));

  it('vraie pour lui, fausse pour un contact WhatsApp, avec ou sans e-mail', () => {
    expect(vraie({ visiteurId: V })).toBe(true);
    expect(vraie({ phone: '+33612345678', visiteurId: null })).toBe(false);
    expect(vraie({ bsuid: 'FR.123', fields: { email: 'a@exemple.fr' } })).toBe(false);
  });
});

describe('le nom d’un contact qui n’a pas donné le sien', () => {
  it('« Visiteur » et quatre caractères sur le site, son numéro ailleurs', () => {
    expect(nomSansProfil(V)).toEqual(['Visiteur abcd', 'Visitor abcd']);
    expect(nomSansProfil('33612345678')).toEqual(['+33612345678', '+33612345678']);
  });

  it('sur sa fiche : son nom d’abord, jamais passé au traducteur, puis son adresse, puis « Visiteur »', () => {
    const vus: string[] = [];
    const t = (fr: string, en: string): string => { vus.push(fr); return en; };
    const fiche = { profileName: null, phoneE164: null, bsuid: null, visiteurId: V };
    expect(nomDeLaFiche({ ...fiche, profileName: 'Léa' }, t)).toBe('Léa');
    expect(nomDeLaFiche({ ...fiche, phoneE164: '+33612345678', visiteurId: undefined }, t)).toBe('+33612345678');
    expect(nomDeLaFiche({ ...fiche, bsuid: 'FR.123', visiteurId: undefined }, t)).toBe('FR.123');
    expect(vus).toEqual([]);
    expect(nomDeLaFiche(fiche, t)).toBe('Visitor abcd');
    expect(nomDeLaFiche({ ...fiche, visiteurId: undefined }, t)).toBe('-');
  });

  it('ce qu’on lit de lui se cherche : son nom affiché, son code, son identifiant ; un prénom ou un numéro, non', () => {
    for (const texte of ['Visiteur abcd', 'visitor ABCD', 'abcd', ' site_abcd ']) expect(debutDAdresseCherche(texte), texte).toBe('site_abcd');
    expect(debutDAdresseCherche(V)).toBe(V);
    expect(debutDAdresseCherche('visiteur 1234')).toBe('site_1234');
    expect(debutDAdresseCherche('Visiteur')).toBe('site_');
    for (const texte of ['', 'abc', 'Marie', 'abcd bis', '+33 6 12 34', 'visiteuse']) expect(debutDAdresseCherche(texte), texte).toBeNull();
  });
});
