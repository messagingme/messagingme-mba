import { describe, it, expect } from 'vitest';
import {
  cheminEvenementValide, corpsDuFlow, enTetesDuWebhook, texteDuCorps, type ChoixFlow, type CibleFlow,
} from '../web/lib/klaviyo-flow';
import { schemaCorps, schemaDestinataire } from '../src/api/envoi-public';
import { validateParamMapping } from '../src/crm/template';
import { cleIdempotence, CLE_IDEMPOTENCE_MAX } from '../src/api/idempotence';

/**
 * LA PARITÉ DU CORPS FABRIQUÉ POUR UN FLOW KLAVIYO AVEC LE SERVEUR (plan
 * `docs/superpowers/plans/2026-12-04-klaviyo-lot-a-envoi-depuis-un-flow.md`, tâche 1). La console et l'API ne partagent
 * aucun module : seul ce test dit que le corps que la page fait coller dans Klaviyo passe, une fois rempli, les schémas
 * de `POST /v1/sends`.
 *
 * `rendre` fait ce que fait Klaviyo : chaque `{{ person.x }}` ou `{{ event.y }}` remplacé par sa valeur, BRUTE (Klaviyo
 * n'échappe rien dans un corps JSON), puis le JSON relu.
 */
function rendre(texte: string, valeurs: Record<string, string>): Record<string, unknown> {
  return JSON.parse(texte.replace(/\{\{ ([A-Za-z0-9_.]+) \}\}/g, (_, cle: string) => valeurs[cle] ?? '')) as Record<string, unknown>;
}

const ID_MODELE = '1234567890123456';
const modele = (nbVariables: number, name = 'relance_panier'): CibleFlow => ({ kind: 'modele', id: ID_MODELE, name, language: 'fr', nbVariables });
const TELEPHONE = '+33633921577';

function choix(partiel: Partial<ChoixFlow> & Pick<ChoixFlow, 'cible'>): ChoixFlow {
  return { valeurs: [], replis: [], marketing: false, ...partiel };
}

function destinataireDe(corps: Record<string, unknown>): unknown {
  return (corps.recipients as unknown[])[0];
}

describe('le corps fabriqué pour un flow Klaviyo', () => {
  it('un modèle à deux variables rendu par Klaviyo passe les schémas du serveur', () => {
    const corps = rendre(texteDuCorps(choix({
      cible: modele(2),
      valeurs: [{ kind: 'profil', cle: 'first_name' }, { kind: 'evenement', chemin: 'extra.checkout_url' }],
      replis: ['', ''],
    })), { 'person.phone_number': TELEPHONE, 'person.first_name': 'Léa', 'event.extra.checkout_url': 'https://boutique.fr/panier/1' });
    expect(schemaCorps.safeParse(corps).success).toBe(true);
    expect(validateParamMapping(corps.params, { accepterVariables: true })).toEqual([
      { position: 1, source: { type: 'literal', value: 'Léa' } },
      { position: 2, source: { type: 'literal', value: 'https://boutique.fr/panier/1' } },
    ]);
    expect(schemaDestinataire.safeParse(destinataireDe(corps)).data).toEqual({ phone: TELEPHONE });
    const cle = cleIdempotence(undefined, corps);
    expect(cle.ok && cle.cle).toMatch(new RegExp(`^klaviyo:\\+33633921577:${ID_MODELE}:[0-9a-f]{8}$`));
    expect(corps.target).toEqual({ template: { name: 'relance_panier', language: 'fr' } });
  });

  it('la clé tient dans la borne du serveur même pour un nom de modèle de 512 caractères', () => {
    const corps = rendre(texteDuCorps(choix({ cible: modele(0, 'm'.repeat(512)) })), { 'person.phone_number': TELEPHONE });
    const cle = cleIdempotence(undefined, corps);
    expect(cle.ok).toBe(true);
    if (cle.ok) {
      expect(cle.cle.length).toBeLessThanOrEqual(CLE_IDEMPOTENCE_MAX);
      expect(cle.cle).not.toContain('mmm');
    }
    expect(schemaCorps.safeParse(corps).success).toBe(true);
    expect(corps).not.toHaveProperty('params');
  });

  it('« Envoi marketing » coché : l’accord attesté part avec sa source ; décoché, aucune des deux clés', () => {
    const coche = rendre(texteDuCorps(choix({ cible: modele(0), marketing: true })), { 'person.phone_number': TELEPHONE });
    expect(schemaDestinataire.safeParse(destinataireDe(coche)).data).toEqual({ phone: TELEPHONE, consent: 'opted_in', consentSource: 'klaviyo' });
    const decoche = rendre(texteDuCorps(choix({ cible: modele(0) })), { 'person.phone_number': TELEPHONE });
    expect(destinataireDe(decoche)).toEqual({ phone: TELEPHONE });
  });

  it('un scénario : sa cible, sa catégorie, aucune variable, et le corps passe le schéma', () => {
    const utilitaire = rendre(texteDuCorps(choix({ cible: { kind: 'scenario', code: 'scn_abc' } })), { 'person.phone_number': TELEPHONE });
    expect(utilitaire.target).toEqual({ scenario: 'scn_abc' });
    expect(utilitaire.category).toBe('utility');
    expect(utilitaire).not.toHaveProperty('params');
    expect(schemaCorps.safeParse(utilitaire).success).toBe(true);
    const cle = cleIdempotence(undefined, utilitaire);
    expect(cle.ok && cle.cle).toMatch(/^klaviyo:\+33633921577:scn_abc:[0-9a-f]{8}$/);
    const marketing = rendre(texteDuCorps(choix({ cible: { kind: 'scenario', code: 'scn_abc' }, marketing: true })), { 'person.phone_number': TELEPHONE });
    expect(marketing.category).toBe('marketing');
  });

  it('un profil sans téléphone : le corps reste lisible, et le destinataire n’a plus de clé (écarté sans erreur)', () => {
    const corps = rendre(texteDuCorps(choix({ cible: modele(0) })), {});
    expect(schemaCorps.safeParse(corps).success).toBe(true);
    expect(schemaDestinataire.safeParse(destinataireDe(corps)).data).toEqual({});
  });

  it('deux passages aux valeurs différentes portent la même clé : pas deux fois le même modèle en 24 h', () => {
    const c = choix({ cible: modele(1), valeurs: [{ kind: 'evenement', chemin: 'extra.checkout_url' }], replis: [''] });
    const premier = rendre(texteDuCorps(c), { 'person.phone_number': TELEPHONE, 'event.extra.checkout_url': 'https://boutique.fr/1' });
    const second = rendre(texteDuCorps(c), { 'person.phone_number': TELEPHONE, 'event.extra.checkout_url': 'https://boutique.fr/2' });
    expect(premier.idempotencyKey).toBe(second.idempotencyKey);
    expect(premier.params).not.toEqual(second.params);
  });

  it('🔴 un réglage corrigé change la clé, le même réglage la garde : un essai raté se refait tout de suite', () => {
    const base = choix({ cible: modele(1), valeurs: [{ kind: 'profil', cle: 'first_name' }], replis: [''] });
    const cle = (c: ChoixFlow) => corpsDuFlow(c).idempotencyKey;
    expect(cle(base)).toBe(cle({ ...base, valeurs: [{ kind: 'profil', cle: 'first_name' }] }));
    for (const autre of [
      { ...base, marketing: true },
      { ...base, valeurs: [{ kind: 'profil', cle: 'last_name' } as const] },
      { ...base, replis: ['client'] },
      { ...base, cible: { ...modele(1), id: '999' } },
    ]) expect(cle(autre)).not.toBe(cle(base));
    expect(corpsDuFlow(choix({ cible: { kind: 'scenario', code: 'scn_abc' } })).idempotencyKey)
      .not.toBe(corpsDuFlow(choix({ cible: { kind: 'scenario', code: 'scn_abc' }, marketing: true })).idempotencyKey);
  });

  it('un repli saisi part en `fallback` de sa position ; un repli vide n’ajoute rien', () => {
    const corps = corpsDuFlow(choix({
      cible: modele(2),
      valeurs: [{ kind: 'profil', cle: 'first_name' }, { kind: 'profil', cle: 'last_name' }],
      replis: [' client ', '  '],
    }));
    const params = corps.params as Array<Record<string, unknown>>;
    expect(params[0]).toEqual({ position: 1, source: { type: 'literal', value: '{{ person.first_name }}' }, fallback: 'client' });
    expect(params[1]).not.toHaveProperty('fallback');
  });

  it('un texte fixe qui contient un guillemet sort échappé, et le corps se relit', () => {
    const corps = rendre(texteDuCorps(choix({ cible: modele(1), valeurs: [{ kind: 'texte', texte: 'Taille 12"' }], replis: [''] })), { 'person.phone_number': TELEPHONE });
    expect(validateParamMapping(corps.params, { accepterVariables: true })).toEqual([{ position: 1, source: { type: 'literal', value: 'Taille 12"' } }]);
  });

  it('le chemin d’une donnée d’événement : des mots séparés par des points, 100 caractères au plus', () => {
    for (const faux of ['', 'extra..url', 'extra url', '{{ x }}', 'a"b', '.extra', 'extra.', 'a'.repeat(101)]) {
      expect(cheminEvenementValide(faux), faux).toBe(false);
    }
    for (const bon of ['extra.checkout_url', 'Total', 'a'.repeat(100)]) expect(cheminEvenementValide(bon), bon).toBe(true);
  });

  it('refuse un choix incohérent plutôt que de fabriquer un corps que le serveur refuserait', () => {
    expect(() => corpsDuFlow(choix({ cible: modele(2), valeurs: [{ kind: 'profil', cle: 'first_name' }] }))).toThrow();
    expect(() => corpsDuFlow(choix({ cible: modele(1), valeurs: [{ kind: 'evenement', chemin: 'a b' }], replis: [''] }))).toThrow();
    expect(() => corpsDuFlow(choix({ cible: { ...modele(0), id: '' } as CibleFlow }))).toThrow();
    expect(() => corpsDuFlow(choix({ cible: { kind: 'scenario', code: '' } }))).toThrow();
  });

  it('🔴 les en-têtes : Content-Type JSON d’abord (Klaviyo ne le pose pas, l’API refuserait en 415), puis la clé', () => {
    expect(enTetesDuWebhook('mba_cle')).toEqual([
      { cle: 'Content-Type', valeur: 'application/json' },
      { cle: 'Authorization', valeur: 'Bearer mba_cle' },
    ]);
  });
});
