import { describe, it, expect } from 'vitest';
import { repondreAvecUnMessage, repondreDansLaFenetre, type DepsRepondre } from '../src/inbox/repondre';
import { envoyerModeleDansLeFil, type DepsEnvoiModeleDansLeFil } from '../src/inbox/envoi-operateur';
import type { OrigineMessage } from '../src/inbox/origine';
import { aucunPremierMessage } from './gardes';

/**
 * RÉPONDRE À UN VISITEUR DU SITE : l'équipe (Inbox), l'API et Claude passent par le même chemin que sur WhatsApp
 * (`src/inbox/repondre.ts`). Le message s'écrit dans son fil, d'où son panneau le relit, et 🔴 rien ne part chez Meta ni par
 * l'application WhatsApp Business. Chaque cas porte son témoin WhatsApp.
 */
const T = '11111111-1111-4111-8111-111111111111';
const V = 'site_0123456789abcdef0123456789abcdef';
const W = '33612345678';

interface Ecriture { corps: string; id: string | null; origine: OrigineMessage; type?: string; auteur?: string | null; canal?: string; redaction?: string | null }

function banc(waId: string, o: { application?: boolean; bloque?: boolean; ecritureEnPanne?: boolean; sansNumero?: boolean } = {}) {
  const partis: string[] = [];
  const ecrits: Ecriture[] = [];
  const prises: string[] = [];
  const deps: DepsRepondre = {
    inbox: {
      getConversationContext: async () => ({ waId, lastInboundAt: null, windowOpen: true }),
      recordOutbound: async (_c, corps, id, origine, type, _cat, _nom, auteur, canal, redaction) => {
        if (o.ecritureEnPanne) throw new Error('base en panne');
        ecrits.push({ corps, id, origine, type, auteur, canal, redaction });
      },
    },
    repo: { getTenantPhoneNumberId: async () => (o.sansNumero ? null : 'pn1') },
    sendReply: async (_t, _pn, to) => { partis.push(`meta:${to}`); return 'wamid.1'; },
    takeControl: async (_t, w) => { prises.push(w); },
    estDesabonne: async () => o.bloque ?? false,
    filTenuParLApplication: async () => false,
    application: {
      filiere: async () => (o.application ? 'application' : 'api'),
      envoyer: async (_t, w) => { partis.push(`application:${w}`); return { ok: true, messageId: 'app:1' }; },
    },
    ecrirePremier: aucunPremierMessage,
  };
  return { deps, partis, ecrits, prises };
}

describe('répondre par un texte', () => {
  it('🔴 à un visiteur : le texte s’écrit dans son fil, signé de son auteur, et rien ne part', async () => {
    for (const application of [false, true]) {
      const b = banc(V, { application });
      const r = await repondreDansLaFenetre(b.deps, T, 'c1', 'Bonjour', 'u1', 'humain', 'Hello');
      expect(r).toEqual({ messageId: expect.stringMatching(/^site:/), journal: 'recorded' });
      expect(b.partis).toEqual([]);
      expect(b.ecrits).toEqual([{
        corps: 'Bonjour', id: (r as { messageId: string }).messageId, origine: 'humain', type: 'text', auteur: 'u1', canal: 'site', redaction: 'Hello',
      }]);
      // Écrire prend le fil, comme sur WhatsApp : le robot cesse de répondre.
      expect(b.prises).toEqual([V]);
    }
  });

  it('le témoin WhatsApp : le même texte part par Meta, ou par l’application', async () => {
    const meta = banc(W);
    await repondreDansLaFenetre(meta.deps, T, 'c1', 'Bonjour', 'u1', 'humain');
    expect([meta.partis, meta.ecrits[0]?.canal]).toEqual([[`meta:${W}`], 'whatsapp']);
    const application = banc(W, { application: true });
    await repondreDansLaFenetre(application.deps, T, 'c1', 'Bonjour', 'u1', 'humain');
    expect(application.partis).toEqual([`application:${W}`]);
  });

  it('un espace qui n’a aucun numéro WhatsApp répond quand même à un visiteur', async () => {
    expect(await repondreDansLaFenetre(banc(V, { sansNumero: true }).deps, T, 'c1', 'Bonjour', 'u1', 'humain')).toMatchObject({ journal: 'recorded' });
    expect(await repondreDansLaFenetre(banc(W, { sansNumero: true }).deps, T, 'c1', 'Bonjour', 'u1', 'humain')).toEqual({ refus: { motif: 'aucun_numero' } });
  });

  it('🔴 écrire EST envoyer : une écriture en panne est un envoi en échec, et le fil n’est pas pris', async () => {
    const b = banc(V, { ecritureEnPanne: true });
    await expect(repondreDansLaFenetre(b.deps, T, 'c1', 'Bonjour', 'u1', 'humain')).rejects.toThrow('base en panne');
    expect(b.prises).toEqual([]);
    // Sur WhatsApp, le message est déjà parti : seule sa trace manque.
    expect(await repondreDansLaFenetre(banc(W, { ecritureEnPanne: true }).deps, T, 'c1', 'Bonjour', 'u1', 'humain')).toEqual({ messageId: 'wamid.1', journal: 'unrecorded' });
  });

  it('🔴 un visiteur bloqué : une machine est refusée, l’équipe non', async () => {
    const b = banc(V, { bloque: true });
    for (const origine of ['api', 'mcp'] as const) {
      expect(await repondreDansLaFenetre(b.deps, T, 'c1', 'Bonjour', null, origine)).toEqual({ refus: { motif: 'contact_desabonne' } });
    }
    expect(b.ecrits).toEqual([]);
    expect(await repondreDansLaFenetre(b.deps, T, 'c1', 'Bonjour', 'u1', 'humain')).toMatchObject({ journal: 'recorded' });
  });
});

describe('ce que le chat du site n’affiche pas encore est refusé par son nom', () => {
  const lieu = { corps: { type: 'location' }, trace: '[lieu]', type: 'location' };

  it('🔴 une pièce jointe ou un message au format de Meta : un refus, jamais un appel à Meta', async () => {
    const b = banc(V);
    const envoyer = async (_t: string, _pn: string, to: string) => { b.partis.push(`meta:${to}`); return 'wamid.2'; };
    expect(await repondreAvecUnMessage(b.deps, envoyer, T, 'c1', lieu, 'u1', 'humain')).toEqual({ refus: { motif: 'format_du_site' } });
    expect([b.partis, b.ecrits, b.prises]).toEqual([[], [], []]);
    const w = banc(W);
    expect(await repondreAvecUnMessage(w.deps, async () => 'wamid.2', T, 'c1', lieu, 'u1', 'humain')).toMatchObject({ messageId: 'wamid.2' });
  });

  it('🔴 un modèle envoyé à la main : un refus qui dit de répondre directement', async () => {
    const partis: string[] = [];
    const deps: DepsEnvoiModeleDansLeFil = {
      repo: { getTenantPhoneNumberId: async () => 'pn1' }, estDesabonne: async () => false, categorieDuModele: async () => 'utility', affichageDuModele: async () => null,
      prepareCarousel: async () => null, sendTemplateMessage: async (_t, _pn, to) => { partis.push(to); return 'wamid.T'; },
      takeControl: async () => {}, inbox: { recordOutbound: async () => {} },
    };
    const promo = { name: 'promo', language: 'fr', bodyParams: [] };
    expect(await envoyerModeleDansLeFil(deps, T, { conversationId: 'c1', waId: V }, promo, 'u1')).toEqual({
      ok: false, statut: 422, code: 'site_visitor', error: expect.stringContaining('répondez-lui directement'),
    });
    expect(partis).toEqual([]);
    expect((await envoyerModeleDansLeFil(deps, T, { conversationId: 'c1', waId: W }, promo, 'u1')).ok).toBe(true);
    expect(partis).toEqual([W]);
  });
});
