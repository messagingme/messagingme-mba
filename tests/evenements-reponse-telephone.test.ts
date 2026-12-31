import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { creerEnvoiReponseTelephone, type ReponseTelephone } from '../src/evenements/reponse-telephone';
import { CHAMPS_DU_TYPE, type ContactPublic } from '../src/evenements/types';
import type { DepsDistributionEspace, LigneEnvoi } from '../src/evenements/distribution';

/**
 * `message.sent_from_phone` : la réponse tapée sur le téléphone, envoyée à l'application du client, à partir du Solo
 * (plan `docs/superpowers/plans/2026-12-31-reponse-du-telephone-dans-les-webhooks.md`).
 */
const T = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
const A = 'c3d4e5f6-a7b8-4c9d-8e0f-1a2b3c4d5e6f';
const CONV = 'e5f6a7b8-c9d0-4e1f-8a2b-3c4d5e6f7081';
const claire: ContactPublic = {
  id: 'b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e', phone: '+33611111111', name: 'Claire', external_id: null,
  opted_out: { whatsapp: false, rcs: false }, conversation_url: null,
};
const reponse: ReponseTelephone = { waId: '33611111111', messageId: 'wamid.A', type: 'text', texte: 'Il arrive', le: '2026-12-31T10:00:00.000Z' };

function banc(o: { types?: string[]; ia?: boolean; ouverte?: boolean; fiche?: ContactPublic | null } = {}) {
  const lignes: LigneEnvoi[] = [];
  const lus: string[] = [];
  const distribution: DepsDistributionEspace = {
    adresses: async () => [{ id: A, types: o.types ?? ['message.sent_from_phone'], ia: o.ia ? { filtre: {}, userId: 'u1' } : null, rang: 1 }],
    limiteAdresses: async () => null,
    espaceVerrouille: async () => false,
    // La vraie table est unique par (adresse, événement) : la même ligne ne se crée pas deux fois.
    creerEnvois: async (ls) => {
      const neufs = ls.filter((l) => !lignes.some((x) => x.adresseId === l.adresseId && x.evenementId === l.evenementId));
      lignes.push(...neufs);
      return neufs.map((l) => ({ id: randomUUID(), type: l.type }));
    },
    enfiler: async () => undefined,
  };
  const envoyer = creerEnvoiReponseTelephone({
    distribution,
    ouverte: async (t) => { lus.push(`offre:${t}`); return o.ouverte ?? true; },
    fiche: async (t, w) => { lus.push(`fiche:${t}:${w}`); return o.fiche === undefined ? claire : o.fiche; },
    conversationId: async () => CONV,
  });
  return { envoyer, lignes, lus };
}

describe('la réponse du téléphone vers l’application du client', () => {
  it('🔴 un espace Solo abonné : l’événement part, avec la fiche, le fil et le texte', async () => {
    const b = banc();
    expect(await b.envoyer(T, reponse)).toBe(1);
    expect(b.lignes[0]).toMatchObject({ adresseId: A, type: 'message.sent_from_phone', contactId: claire.id });
    const corps = JSON.parse(b.lignes[0]!.corps);
    expect(corps).toMatchObject({ type: 'message.sent_from_phone', created_at: reponse.le, workspace_id: T });
    expect(corps.data).toEqual({ contact: claire, conversation_id: CONV, channel: 'whatsapp', message_id: 'wamid.A', message_type: 'text', text: 'Il arrive' });
    expect(Object.keys(corps.data)).toEqual([...CHAMPS_DU_TYPE['message.sent_from_phone']]);
  });

  it('🔴 un espace revenu en Free garde le type coché : rien ne part', async () => {
    const b = banc({ ouverte: false });
    expect(await b.envoyer(T, reponse)).toBe(0);
    expect(b.lignes).toEqual([]);
  });

  it('🔴 sans abonné, ni l’offre ni la fiche ne sont lues : presque tous les espaces sont dans ce cas', async () => {
    for (const o of [{ types: ['message.received'] }, { ia: true }]) {
      const b = banc(o);
      expect(await b.envoyer(T, reponse)).toBe(0);
      expect(b.lus).toEqual([]);
    }
  });

  it('🔴 sans fiche, rien ne part : l’effacement du contact ne retrouverait pas la ligne', async () => {
    const b = banc({ fiche: null });
    expect(await b.envoyer(T, reponse)).toBe(0);
    expect(b.lignes).toEqual([]);
  });

  it('🔴 le même message redélivré par Meta garde son identifiant : un seul envoi ; un autre message en a un autre', async () => {
    const b = banc();
    await b.envoyer(T, reponse);
    expect(await b.envoyer(T, reponse)).toBe(0);
    expect(await b.envoyer(T, { ...reponse, messageId: 'wamid.B' })).toBe(1);
    expect(new Set(b.lignes.map((l) => l.evenementId)).size).toBe(2);
  });
});
