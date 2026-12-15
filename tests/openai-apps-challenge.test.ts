import { describe, it, expect } from 'vitest';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';

/**
 * La preuve de propriété du domaine pour l'annuaire de plugins d'OpenAI (ChatGPT, Codex) : leur portail lit
 * `https://api.messagingme.app/.well-known/openai-apps-challenge` et n'accepte que le jeton exact, en texte brut, ni JSON
 * ni liste (doc OpenAI « Domain verification details », lue le 2026-12-15).
 */
describe('/.well-known/openai-apps-challenge', () => {
  it('rend le jeton seul, en texte brut, sans authentification', async () => {
    const app = buildServer({ queue: new FakeQueue(), openaiAppsChallenge: '  jeton-du-portail-123  ' });
    const res = await app.inject({ method: 'GET', url: '/.well-known/openai-apps-challenge' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/plain/);
    expect(res.body).toBe('jeton-du-portail-123');
    expect(res.headers['cache-control']).toBe('no-store');
    await app.close();
  });

  it('sans jeton posé, la route n’existe pas (404), jamais une réponse vide en 200', async () => {
    const app = buildServer({ queue: new FakeQueue(), openaiAppsChallenge: '' });
    const res = await app.inject({ method: 'GET', url: '/.well-known/openai-apps-challenge' });
    expect(res.statusCode).toBe(404);
    await app.close();
  });
});
