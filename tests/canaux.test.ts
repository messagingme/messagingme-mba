import { describe, it, expect } from 'vitest';
import { CANAUX, canalLu, estCanal } from '../web/lib/partage/canaux';
import { CLE_VISITEUR } from '../web/lib/partage/champs';
import { canalDuFil, classifyWaId, estAdresseDeVisiteur, waIdOf } from '../src/crm/identity';
import { estCleReservee } from '../src/crm/champs-fiche';
import { isReservedFieldLabel, SYSTEM_FIELD_KEYS } from '../src/crm/fields';
import { upsertContactsFromApi } from '../src/api/contacts-upsert';
import { normaliserCles } from '../src/api/fiche';
import { saisieDeContact } from '../src/http/contacts';
import { messagingTarget } from '../src/meta/types';
import { RcsSender } from '../src/rcs/sender';

/**
 * LE CANAL D'UNE CONVERSATION, ET L'ADRESSE D'UN VISITEUR DU SITE (lot 1 du chat du site, plan du 2026-12-23). Le canal se lit
 * sur l'adresse du fil ; ce fichier tient les fonctions qui le disent, `tests/visiteur-chemins.test.ts` les envois qui les lisent.
 */
const V = 'site_0123456789abcdef0123456789abcdef';

describe('la valeur d’un canal en base', () => {
  it('🔴 vide vaut WhatsApp (les lignes d’avant la colonne), une valeur inconnue ne passe JAMAIS pour WhatsApp', () => {
    expect([canalLu(null), canalLu(undefined)]).toEqual(['whatsapp', 'whatsapp']);
    for (const c of CANAUX) expect(canalLu(c)).toBe(c);
    expect(canalLu('telegram')).toBe('telegram');
    expect([estCanal('site'), estCanal('telegram'), estCanal(null), estCanal(undefined)]).toEqual([true, false, false, false]);
  });
});

describe('l’adresse d’un visiteur', () => {
  it('le canal d’un fil se lit sur son adresse, quoi que passe l’appelant', () => {
    expect([canalDuFil(V), canalDuFil(V, 'rcs')]).toEqual(['site', 'site']);
    expect([canalDuFil('33612345678'), canalDuFil('33612345678', 'rcs')]).toEqual(['whatsapp', 'rcs']);
  });

  it('un entrant se classe en numéro, visiteur ou BSUID, jamais en deux à la fois', () => {
    expect(classifyWaId(V)).toEqual({ visiteurId: V });
    expect(classifyWaId('33612345678')).toEqual({ phoneE164: '+33612345678' });
    // Un identifiant de Meta qui contiendrait « site_ » ailleurs qu'en tête reste un identifiant de Meta.
    expect(classifyWaId('FR.site_123')).toEqual({ bsuid: 'FR.site_123' });
  });

  it('🔴 une fiche qui a un numéro ET un identifiant est un contact WhatsApp : ses campagnes ne partent pas dans un panneau', () => {
    expect(waIdOf('+33612345678', null, V)).toBe('33612345678');
    expect(waIdOf(null, 'FR.123', V)).toBe('FR.123');
    expect(waIdOf(null, null, V)).toBe(V);
    expect(waIdOf(null, null, null)).toBeNull();
    expect(estAdresseDeVisiteur('33612345678')).toBe(false);
  });
});

describe('🔴 rien ne part vers un visiteur par un téléphone', () => {
  it('Meta : le destinataire est refusé avant tout appel, au lieu de partir comme un BSUID', () => {
    expect(() => messagingTarget(V)).toThrow('un visiteur du site ne reçoit rien par WhatsApp');
    expect(messagingTarget('33612345678')).toEqual({ to: '33612345678' });
    expect(messagingTarget('FR.123')).toEqual({ recipient: 'FR.123' });
  });

  it('RCS : injoignable, sans rien demander au fournisseur ni lire un refus', async () => {
    const gestes: string[] = [];
    const sender = new RcsSender(
      { send: async () => { gestes.push('envoi'); return { messageId: 'r1' }; } } as never,
      { isReachable: async () => { gestes.push('joignable?'); return true; } } as never,
      { isOptedOut: async () => { gestes.push('stop?'); return false; } },
    );
    expect(await sender.sendTo('t1', 'a1', V, { text: 'Bonjour' } as never, 'm1')).toEqual({ skipped: 'not_rcs_reachable' });
    expect(gestes).toEqual([]);
  });
});

describe('🔴 personne d’autre que nous ne donne un identifiant de visiteur', () => {
  it('l’API le refuse comme BSUID, la console et les formulaires l’ignorent', async () => {
    expect(normaliserCles({ bsuid: V })).toEqual({ ok: false, code: 'invalid_recipient' });
    expect(normaliserCles({ bsuid: 'FR.123' })).toMatchObject({ ok: true });
    expect(saisieDeContact.parse({ phone: '+33612345678', bsuid: V }).bsuid).toBeUndefined();
    expect(saisieDeContact.parse({ phone: '+33612345678', bsuid: 'FR.123' }).bsuid).toBe('FR.123');
    const ecrits: Array<string | undefined> = [];
    await upsertContactsFromApi('t1', [{ phone: '+33612345678', bsuid: V }, { phone: '+33612345679', bsuid: 'FR.123' }], {
      contacts: { upsertByPhoneReturningId: async (c: { bsuid?: string }) => { ecrits.push(c.bsuid); return { id: 'c1', created: true }; } } as never,
      fields: { list: async () => [] } as never,
    });
    expect(ecrits).toEqual([undefined, 'FR.123']);
  });

  it('aucun champ perso ne peut prendre sa clé ni ses libellés, et il n’est pas un champ de base inscriptible', () => {
    expect(estCleReservee(CLE_VISITEUR)).toBe(true);
    for (const l of ['visiteur_id', 'Identifiant du visiteur', 'Visitor ID']) expect(isReservedFieldLabel(l), l).toBe(true);
    expect(isReservedFieldLabel('Visiteur du salon')).toBe(false);
    expect([...SYSTEM_FIELD_KEYS]).not.toContain(CLE_VISITEUR);
  });
});
