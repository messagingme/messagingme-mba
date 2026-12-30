import { describe, it, expect } from 'vitest';
import {
  choisirFils, lireMorceau, lireNoms, placesPourImport, PRESQUE_FINI, separerHistorique, type ResumeFil,
} from '../src/historique-whatsapp/lecture';
import { DROITS } from '../src/offres/offres';
import { SEUILS_LIMITES, seuilAtteint } from '../src/emails-produit/alertes';

/**
 * LA LECTURE DE L'HISTORIQUE WHATSAPP (plan `2026-12-22-import-historique-whatsapp-lot-1.md`, tâches 2 et 3), sur les
 * formes de la doc de Meta (webhooks `history` et `smb_app_state_sync`, lues le 2026-12-22).
 */
const META = { display_phone_number: '+33 6 00 00 00 01', phone_number_id: 'PN1' };
const enveloppe = (...changes: unknown[]) => ({ object: 'whatsapp_business_account', entry: [{ id: 'WABA', changes }] });
const vraiMessage = { field: 'messages', value: { metadata: META, contacts: [{ wa_id: '33611' }], messages: [{ id: 'wamid.neuf', from: '33611', type: 'text', text: { body: 'Bonjour' } }] } };
const mediaDHistorique = {
  field: 'history',
  value: { messaging_product: 'whatsapp', metadata: META, messages: [{ id: 'wamid.photo', from: '33600000022', timestamp: '1766000000', type: 'image', image: { caption: 'Le colis', id: 'M1' } }] },
};
const morceau = (threads: unknown[], progress = 40) => ({
  messaging_product: 'whatsapp', metadata: META, history: [{ metadata: { phase: 0, chunk_order: 1, progress }, threads }],
});
const texte = (id: string, from: string, body: string, ts = '1766000000') => ({ id, from, timestamp: ts, type: 'text', text: { body }, history_context: { status: 'READ' } });

describe('separerHistorique', () => {
  it('🔴 un média de l’historique a la forme d’un message neuf : il ne reste rien pour la file', () => {
    const r = separerHistorique(enveloppe(mediaDHistorique));
    expect(r.reste).toBeNull();
    expect(r.morceaux).toEqual([{ phoneNumberId: 'PN1', champ: 'history', valeur: mediaDHistorique.value }]);
  });

  it('un payload mêlé : seul le vrai message reste, sans trace de l’historique', () => {
    const contacts = { field: 'smb_app_state_sync', value: { metadata: META, state_sync: [] } };
    const r = separerHistorique({
      object: 'whatsapp_business_account',
      entry: [{ id: 'A', changes: [mediaDHistorique, vraiMessage] }, { id: 'B', changes: [contacts] }],
    });
    expect(r.reste).toEqual({ object: 'whatsapp_business_account', entry: [{ id: 'A', changes: [vraiMessage] }] });
    expect(r.morceaux.map((m) => m.champ)).toEqual(['history', 'smb_app_state_sync']);
  });

  it('un payload ordinaire, ou illisible, ressort tel quel, le même objet', () => {
    for (const p of [enveloppe(vraiMessage), {}, { entry: 'x' }, null]) {
      const r = separerHistorique(p);
      expect(r.reste).toBe(p);
      expect(r.morceaux).toEqual([]);
    }
  });

  it('🔴 un historique sans numéro lisible est écarté lui aussi, jamais rendu à la file', () => {
    expect(separerHistorique(enveloppe({ field: 'history', value: {} }))).toEqual({ reste: null, morceaux: [] });
  });
});

describe('lireMorceau', () => {
  it('le numéro de l’entreprise en expéditeur dit un message envoyé, tout autre un message reçu', () => {
    const r = lireMorceau(morceau([{ id: '33600000022', messages: [texte('w1', '33600000022', 'Vous livrez ?'), texte('w2', '33600000001', 'Oui')] }]));
    expect(r.fils).toEqual([{ waId: '33600000022', messages: [
      { id: 'w1', direction: 'in', type: 'text', corps: 'Vous livrez ?', envoyeLe: new Date(1766000000 * 1000) },
      { id: 'w2', direction: 'out', type: 'text', corps: 'Oui', envoyeLe: new Date(1766000000 * 1000) },
    ] }]);
    expect(r).toMatchObject({ progression: 40, refus: null, sansNumero: [] });
  });

  it('🔴 100 % ne disent la fin que sur la dernière phase : avant, des conversations peuvent encore arriver', () => {
    const annonce = (phase: unknown, progress: number) => lireMorceau({ metadata: META, history: [{ metadata: { phase, chunk_order: 1, progress }, threads: [] }] }).progression;
    expect([annonce(0, 100), annonce(1, 100), annonce(undefined, 100), annonce(0, 40)]).toEqual([PRESQUE_FINI, PRESQUE_FINI, PRESQUE_FINI, 40]);
    expect([annonce(2, 100), annonce('2', 100)]).toEqual([100, 100]);
  });

  it('un message sans identifiant ou sans date est ignoré, une réaction ou un retrait aussi', () => {
    const r = lireMorceau(morceau([{ id: '33600000022', messages: [
      { ...texte('w1', '33600000022', 'a'), id: undefined }, texte('w2', '33600000022', 'b', 'hier'),
      { id: 'w3', from: '33600000022', timestamp: '1766000000', type: 'reaction', reaction: { emoji: '👍' } },
      { id: 'w4', from: '33600000022', timestamp: '1766000000', type: 'revoke' },
    ] }]));
    expect(r.fils).toEqual([]);
  });

  it('un média à venir garde sa place, un type inconnu aussi', () => {
    const r = lireMorceau(morceau([{ id: '33600000022', messages: [
      { id: 'w1', from: '33600000022', timestamp: '1766000000', type: 'media_placeholder' },
      { id: 'w2', from: '33600000022', timestamp: '1766000000', type: 'contacts' },
    ] }]));
    expect(r.fils[0]!.messages.map((m) => m.corps)).toEqual(['[média]', '[contacts]']);
  });

  it('le webhook du média donne son type et sa légende, par identifiant de message', () => {
    expect(lireMorceau(mediaDHistorique.value).medias).toEqual([{ id: 'wamid.photo', type: 'image', corps: 'Le colis' }]);
  });

  it('le numéro du fil vient aussi de son contexte ; une personne sans numéro visible est comptée, pas reprise', () => {
    const r = lireMorceau(morceau([
      { context: { wa_id: '33600000033', user_id: 'FR.1' }, messages: [texte('w1', '33600000033', 'a')] },
      { context: { user_id: 'FR.abc' }, messages: [texte('w2', '', 'b')] },
    ]));
    expect(r.fils.map((f) => f.waId)).toEqual(['33600000033']);
    expect(r.sansNumero).toEqual(['FR.abc']);
  });

  it('le refus de partage du client se lit dans history[0].errors', () => {
    const r = lireMorceau({ metadata: META, history: [{ errors: [{ code: 2593109, title: 'x' }] }] });
    expect(r).toMatchObject({ fils: [], refus: 2593109, progression: null });
  });

  it('une valeur illisible ne lève jamais', () => {
    for (const v of [null, 'x', { history: 'x' }, { history: [null, { threads: [null, { id: '33600000022' }] }] }]) {
      expect(lireMorceau(v).fils).toEqual([]);
    }
  });
});

describe('lireNoms', () => {
  it('les noms du carnet, par numéro ; un contact retiré n’en donne pas', () => {
    const noms = lireNoms({ metadata: META, state_sync: [
      { type: 'contact', action: 'add', contact: { full_name: 'Marie Dupont', first_name: 'Marie', phone_number: '+33 6 00 00 00 22' } },
      { type: 'contact', action: 'add', contact: { first_name: 'Paul', phone_number: '33600000033' } },
      { type: 'contact', action: 'remove', contact: { phone_number: '33600000044' } },
      { type: 'contact', action: 'add', contact: { full_name: 'Sans numéro' } },
    ] });
    expect([...noms]).toEqual([['33600000022', 'Marie Dupont'], ['33600000033', 'Paul']]);
  });
});

describe('le choix des conversations', () => {
  const jour = (n: number) => new Date(Date.UTC(2026, 11, 22) - n * 86_400_000);
  const fil = (waId: string, age: number): ResumeFil => ({ waId, dernierLe: jour(age), apercu: 'x', dernierRecu: null });

  it('90 % de la limite, fiches existantes comprises', () => {
    expect(placesPourImport(100, 0)).toBe(90);
    expect(placesPourImport(250, 10)).toBe(215);
    expect(placesPourImport(250, 230)).toBe(0);
    expect(placesPourImport(null, 9)).toBeNull();
  });

  it('🔴 un import qui remplit ses places fait partir l’e-mail « vous approchez de votre limite », jamais celui de l’espace plein', () => {
    for (const { limites } of Object.values(DROITS)) {
      if (limites.contacts === null) continue;
      const importees = placesPourImport(limites.contacts, 0)!;
      expect(SEUILS_LIMITES.find((s) => seuilAtteint(importees, limites.contacts!, s))).toBe(80);
    }
  });

  it('les plus récentes d’abord, jusqu’au nombre de places', () => {
    const fils = Array.from({ length: 1000 }, (_, i) => fil(String(i), i / 100)).reverse();
    const choisis = choisirFils(fils, { depuis: null, places: 200, connus: new Set() });
    expect(choisis).toHaveLength(200);
    expect(choisis[0]!.waId).toBe('0');
    expect(choisis[199]!.waId).toBe('199');
  });

  it('un client déjà connu ne prend pas de place, même sans aucune place', () => {
    const choisis = choisirFils([fil('neuf', 1), fil('connu', 2)], { depuis: null, places: 0, connus: new Set(['connu']) });
    expect(choisis.map((f) => f.waId)).toEqual(['connu']);
  });

  it('🔴 un fil plus vieux que la conservation n’est jamais choisi, même connu', () => {
    const choisis = choisirFils([fil('a', 29), fil('b', 31)], { depuis: jour(30), places: null, connus: new Set(['b']) });
    expect(choisis.map((f) => f.waId)).toEqual(['a']);
  });
});
