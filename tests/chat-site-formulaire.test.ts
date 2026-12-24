import { describe, it, expect } from 'vitest';
import { formulaireDuSite, validerReponse } from '../src/chat-site/formulaire';
import type { FlowRow } from '../src/flow/store.pg';
import { deriveScreens, type FlowElementInput, type FlowFieldType, type FlowScreenInput, type VisibleIfInput } from '../src/meta/flow-json';

/**
 * LE FORMULAIRE DU SITE (`src/chat-site/formulaire.ts`). Ce qu'un visiteur renvoie se juge sur le formulaire que nous relisons, comme
 * WhatsApp le jugerait : un champ masqué ou laissé vide est ABSENT de la réponse, tout ce qui sort des règles la fait refuser.
 */
const champ = (label: string, type: FlowFieldType, over: { required?: boolean; options?: string[]; visibleIf?: VisibleIfInput } = {}): FlowElementInput =>
  ({ kind: 'field', label, type, required: false, ...over });
const ligne = (screens: FlowScreenInput[] | null, over: Partial<FlowRow> = {}): FlowRow => ({
  id: 'flow-1', tenantId: 't1', name: 'Demande de devis', status: 'PUBLISHED', fields: [], screens: screens && deriveScreens(screens),
  ref: 'ref-1', mapping: {}, cta: null, createdAt: '', updatedAt: '', ...over,
});
const ecransDe = (screens: FlowScreenInput[]) => {
  const f = formulaireDuSite(ligne(screens));
  if ('refus' in f) throw new Error(f.refus);
  return f.ecrans;
};
const juger = (elements: FlowElementInput[], brut: Record<string, unknown>) => validerReponse(ecransDe([{ elements }]), brut);

describe('un formulaire que le chat affiche', () => {
  it('ses écrans, avec les titres et les boutons que WhatsApp montrerait', () => {
    const f = formulaireDuSite(ligne([
      { title: 'Vous', cta: 'Suite', elements: [{ kind: 'heading', text: 'Bonjour' }, champ('Nom', 'text', { required: true })] },
      { elements: [champ('Message', 'textarea')] },
    ], { cta: 'Recevoir mon devis' }));
    expect(f).toEqual({
      ref: 'ref-1',
      ecrans: [
        { titre: 'Vous', bouton: 'Suite', elements: [{ kind: 'heading', text: 'Bonjour' }, { kind: 'field', label: 'Nom', key: 'nom', type: 'text', required: true }] },
        { titre: 'Demande de devis', bouton: 'Recevoir mon devis', elements: [{ kind: 'field', label: 'Message', key: 'message', type: 'textarea', required: false }] },
      ],
    });
    expect(ecransDe([{ elements: [champ('A', 'text')] }, { elements: [champ('B', 'text')] }]).map((e) => e.bouton)).toEqual(['Continuer', 'Envoyer']);
  });

  it('un ancien formulaire simple a un écran, fait de ses champs', () => {
    const fields = [{ label: 'Nom', key: 'nom', type: 'text' as const, required: true }];
    expect(formulaireDuSite(ligne(null, { fields, ref: null }))).toMatchObject({ ref: null, ecrans: [{ titre: 'Demande de devis', bouton: 'Envoyer', elements: [{ kind: 'field', ...fields[0] }] }] });
  });

  it('🔴 refusés, et le refus dit pourquoi : inconnu, pas publié, écrit en JSON ou créé chez Meta, un choix sans ses options', () => {
    const refus = (f: FlowRow | null) => (formulaireDuSite(f) as { refus?: string }).refus;
    expect(refus(null)).toBe('ce formulaire n’existe pas dans cet espace');
    expect(refus(ligne([{ elements: [champ('Nom', 'text')] }], { status: 'DRAFT' }))).toBe('ce formulaire n’est pas publié');
    const ailleurs = 'le chat du site n’affiche pas un formulaire écrit en JSON ou créé dans WhatsApp Manager';
    expect(refus(ligne(null))).toBe(ailleurs);
    expect(refus(ligne(null, { fields: [{ label: 'Ville', key: 'ville', type: 'dropdown', required: false }] }))).toBe(ailleurs);
  });
});

describe('🔴 une réponse se juge sur le formulaire, jamais sur ce que dit le navigateur', () => {
  const OPTIONS = { options: ['Matin', 'Soir'] };
  const cas: Array<[FlowFieldType, { options?: string[] }, bons: unknown[], refuses: unknown[]]> = [
    ['text', {}, ['Camille', 'x'.repeat(80)], ['x'.repeat(81), 12, ['a'], { a: 1 }, true]],
    ['textarea', {}, ['deux\nlignes', 'x'.repeat(600)], ['x'.repeat(601), 12]],
    ['email', {}, ['camille@exemple.fr'], ['camille', 'camille@exemple', 'a b@exemple.fr']],
    ['phone', {}, ['06 12 34 56 78', '+33 (0)6.12.34.56.78'], ['appelez-moi', '12', '+'.repeat(20)]],
    ['number', {}, ['12', '-3,5', '1200.50'], ['douze', '1e9', '1 200']],
    ['passcode', {}, ['0421'], ['04 21', 'abcd']],
    ['date', {}, ['2026-12-24'], ['24/12/2026', '2026-02-31', '2026-13-01']],
    ['dropdown', OPTIONS, ['Matin'], ['Midi', ['Matin'], 'matin']],
    ['radio', OPTIONS, ['Soir'], ['Midi', true]],
    ['checkbox', OPTIONS, [['Matin'], ['Soir', 'Matin']], [['Midi'], ['Matin', 'Matin'], 'Matin', [1]]],
    ['optin', {}, [true, false], ['true', 1]],
  ];
  it.each(cas)('%s', (type, over, bons, refuses) => {
    for (const v of bons) expect(juger([champ('Champ', type, over)], { champ: v }), JSON.stringify(v)).toEqual({ champ: v });
    for (const v of refuses) expect(juger([champ('Champ', type, over)], { champ: v }), JSON.stringify(v)).toBeNull();
  });

  it('les onze types sont tous là', () => {
    expect(cas.map(([type]) => type).sort()).toEqual(['checkbox', 'date', 'dropdown', 'email', 'number', 'optin', 'passcode', 'phone', 'radio', 'text', 'textarea']);
  });

  it('un champ vide est absent s’il est facultatif, et fait refuser la réponse s’il est obligatoire', () => {
    const vides: Array<[FlowFieldType, unknown]> = [['text', '  '], ['date', ''], ['dropdown', ''], ['checkbox', []], ['email', undefined], ['number', null]];
    for (const [type, v] of vides) {
      expect(juger([champ('Champ', type, OPTIONS)], { champ: v }), type).toEqual({});
      expect(juger([champ('Champ', type, { ...OPTIONS, required: true })], { champ: v }), type).toBeNull();
    }
    // Un accord obligatoire se coche : « non » n'est pas une réponse.
    expect(juger([champ('Accord', 'optin', { required: true })], { accord: false })).toBeNull();
    expect(juger([champ('Accord', 'optin', { required: true })], { accord: true })).toEqual({ accord: true });
  });

  it('ce que Postgres refuserait est nettoyé : un caractère nul, une moitié d’emoji', () => {
    expect(juger([champ('Nom', 'text')], { nom: ' Cam\u0000ille\ud83d ' })).toEqual({ nom: 'Camille\ufffd' });
  });

  it('une clé inconnue est ignorée, même quand elle porte le nom d’une propriété de tout objet', () => {
    expect(juger([champ('Nom', 'text')], { nom: 'Camille', _ref: 'un-autre', admin: true })).toEqual({ nom: 'Camille' });
    expect(juger([champ('Constructor', 'text')], {})).toEqual({});
  });

  it('🔴 un élément masqué par sa condition n’est ni exigé, ni gardé s’il est renvoyé quand même', () => {
    const elements = [
      champ('Moment', 'radio', OPTIONS),
      champ('Heure', 'text', { required: true, visibleIf: { field: 'Moment', op: 'eq', value: 'Matin' } }),
      champ('Remarque', 'text', { visibleIf: { field: 'Moment', op: 'neq', value: 'Matin' } }),
    ];
    expect(juger(elements, { moment: 'Matin', heure: '9 h', remarque: 'non' })).toEqual({ moment: 'Matin', heure: '9 h' });
    expect(juger(elements, { moment: 'Matin' })).toBeNull();
    expect(juger(elements, { moment: 'Soir', heure: '9 h', remarque: 'oui' })).toEqual({ moment: 'Soir', remarque: 'oui' });
    expect(juger(elements, {})).toEqual({}); // rien de choisi : l'heure reste masquée
  });

  it('une condition sur un accord, et une condition qui dépend d’un champ lui-même masqué', () => {
    const elements = [
      champ('Rappel', 'optin'),
      champ('Moment', 'radio', { ...OPTIONS, visibleIf: { field: 'Rappel', op: 'eq', value: true } }),
      champ('Heure', 'text', { required: true, visibleIf: { field: 'Moment', op: 'eq', value: 'Matin' } }),
    ];
    // « Moment » est masqué : ce qu'on renvoie de lui ne montre pas « Heure ».
    expect(juger(elements, { rappel: false, moment: 'Matin' })).toEqual({ rappel: false });
    expect(juger(elements, { rappel: true, moment: 'Matin' })).toBeNull();
    expect(juger([champ('Rappel', 'optin'), champ('Pourquoi', 'text', { required: true, visibleIf: { field: 'Rappel', op: 'eq', value: false } })], {})).toBeNull();
  });

  it('deux écrans rendent une seule réponse', () => {
    const ecrans = ecransDe([{ elements: [champ('Nom', 'text', { required: true })] }, { elements: [champ('Ville', 'text', { required: true })] }]);
    expect(validerReponse(ecrans, { nom: 'Camille', ville: 'Lyon' })).toEqual({ nom: 'Camille', ville: 'Lyon' });
    expect(validerReponse(ecrans, { nom: 'Camille' })).toBeNull();
  });
});
