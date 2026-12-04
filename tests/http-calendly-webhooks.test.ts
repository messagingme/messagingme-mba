import { describe, it, expect } from 'vitest';
import { createHmac } from 'node:crypto';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import type { CalendlyWebhooksRouteDeps } from '../src/http/calendly-webhooks';
import type { EvenementInvite, InviteCalendly } from '../src/calendly/traitement';

/**
 * La réception des webhooks Calendly (tâche 4 du plan `2026-12-04-integration-calendly.md`), montée par le VRAI serveur :
 * la signature sur le corps brut, le 410 réservé aux abonnements orphelins, le 500 qui fait réessayer Calendly.
 */
const COMPTE = '0f9a1c2e-0000-4000-8000-0000000000c1';
const ORPHELIN = '0f9a1c2e-0000-4000-8000-0000000000c2';
const SANS_CLE = '0f9a1c2e-0000-4000-8000-0000000000ee';
const CLE = 'cle-de-signature';
const MAINTENANT = 1_765_000_000_000;
const INVITE = {
  uri: 'https://api.calendly.com/scheduled_events/E1/invitees/I1',
  tracking: { utm_content: '11111111-1111-4111-8111-111111111111' },
  scheduled_event: { start_time: '2026-12-10T09:00:00.000000Z', name: 'Entretien' },
};

function signer(corps: string, cle = CLE, t = MAINTENANT / 1000): string {
  return `t=${t},v1=${createHmac('sha256', cle).update(`${t}.${corps}`).digest('hex')}`;
}

function monter(traiter?: CalendlyWebhooksRouteDeps['traiter']) {
  const traites: { compteId: string; evenement: EvenementInvite; invite: InviteCalendly }[] = [];
  const receptions: string[] = [];
  const deps: CalendlyWebhooksRouteDeps = {
    compte: async (id) => (id === COMPTE ? { cleSignatureChiffree: 'chiffree', branchements: 2 }
      : id === ORPHELIN ? { cleSignatureChiffree: 'chiffree', branchements: 0 }
        : id === SANS_CLE ? { cleSignatureChiffree: null, branchements: 1 } : null),
    dechiffrer: () => CLE,
    traiter: traiter ?? (async (compteId, evenement, invite) => { traites.push({ compteId, evenement, invite }); }),
    noterReception: async (id) => { receptions.push(id); },
    maintenant: () => MAINTENANT,
  };
  const app = buildServer({ queue: new FakeQueue(), calendlyWebhooks: deps });
  return { app, traites, receptions };
}

const poster = (app: ReturnType<typeof buildServer>, compte: string, corps: string, signature?: string) => app.inject({
  method: 'POST', url: `/calendly/webhooks/${compte}`, payload: corps,
  headers: { 'content-type': 'application/json', ...(signature ? { 'calendly-webhook-signature': signature } : {}) },
});

describe('POST /calendly/webhooks/:compteId', () => {
  it('🔴 une réservation signée : traitée comme « cree », la réception notée', async () => {
    const { app, traites, receptions } = monter();
    const corps = JSON.stringify({ event: 'invitee.created', payload: INVITE });
    const r = await poster(app, COMPTE, corps, signer(corps));
    expect(r.statusCode).toBe(200);
    expect(traites.map((t) => [t.compteId, t.evenement, t.invite.uri])).toEqual([[COMPTE, 'cree', INVITE.uri]]);
    expect(receptions).toEqual([COMPTE]);
  });

  it('une annulation signée : « annule »', async () => {
    const { app, traites } = monter();
    const corps = JSON.stringify({ event: 'invitee.canceled', payload: { ...INVITE, status: 'canceled' } });
    expect((await poster(app, COMPTE, corps, signer(corps))).statusCode).toBe(200);
    expect(traites.map((t) => t.evenement)).toEqual(['annule']);
  });

  it('🔴 signature absente, fausse, sur un autre corps, ou périmée : 401, rien n’est traité', async () => {
    const { app, traites } = monter();
    const corps = JSON.stringify({ event: 'invitee.created', payload: INVITE });
    expect((await poster(app, COMPTE, corps)).statusCode).toBe(401);
    expect((await poster(app, COMPTE, corps, signer(corps, 'autre-cle'))).statusCode).toBe(401);
    expect((await poster(app, COMPTE, corps, signer(`${corps} `))).statusCode).toBe(401);
    expect((await poster(app, COMPTE, corps, signer(corps, CLE, MAINTENANT / 1000 - 181))).statusCode).toBe(401);
    expect(traites).toHaveLength(0);
  });

  it('🔴 un compte disparu : 410 (Calendly supprime l’abonnement orphelin) ; un compte qui existe ne le reçoit jamais', async () => {
    const { app, traites } = monter();
    const corps = JSON.stringify({ event: 'invitee.created', payload: INVITE });
    expect((await poster(app, '0f9a1c2e-0000-4000-8000-0000000000ff', corps, signer(corps))).statusCode).toBe(410);
    // Plus aucun branchement (la surveillance va l'effacer), ou une clé pas encore rangée (un abonnement tout juste créé) :
    // 401, Calendly réessaiera ; un 410 supprimerait l'abonnement d'un compte qu'on est en train de brancher.
    expect((await poster(app, ORPHELIN, corps, signer(corps))).statusCode).toBe(401);
    expect((await poster(app, SANS_CLE, corps, signer(corps))).statusCode).toBe(401);
    expect(traites).toHaveLength(0);
  });

  it('🔴 une panne du traitement : 500, et Calendly réessaiera (jamais 410)', async () => {
    const { app } = monter(async () => { throw new Error('base indisponible'); });
    const corps = JSON.stringify({ event: 'invitee.created', payload: INVITE });
    expect((await poster(app, COMPTE, corps, signer(corps))).statusCode).toBe(500);
  });

  it('un autre événement, ou un invité illisible mais signé : 200, ignoré sans traitement', async () => {
    const { app, traites } = monter();
    const autre = JSON.stringify({ event: 'routing_form_submission.created', payload: {} });
    expect((await poster(app, COMPTE, autre, signer(autre))).json()).toMatchObject({ ignore: 'evenement' });
    const illisible = JSON.stringify({ event: 'invitee.created', payload: { uri: 'https://ailleurs.fr/x' } });
    expect((await poster(app, COMPTE, illisible, signer(illisible))).json()).toMatchObject({ ignore: 'illisible' });
    expect(traites).toHaveLength(0);
  });
});
