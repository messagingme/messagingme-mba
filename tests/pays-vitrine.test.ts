import { describe, it, expect, vi } from 'vitest';
import { paysDepuisNumeros, type PaysDesClients } from '../src/account/pays-des-clients.pg';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';

/**
 * LES PAYS DU GLOBE DE LA VITRINE (`GET /vitrine/pays`, plan 2026-12-25-globe-des-clients.md). La route est publique :
 * elle dit des pays, jamais combien de clients ni qui.
 */
describe('paysDepuisNumeros', () => {
  it('rend chaque pays une fois, dans l’ordre des indicatifs, et le pays du premier numéro lu', () => {
    expect(paysDepuisNumeros(['+55 11 91234-5678', '+33 6 12 34 56 78', '33612345679', '+971 50 123 4567'])).toEqual({
      pays: [{ iso: 'FR', indicatif: '33' }, { iso: 'BR', indicatif: '55' }, { iso: 'AE', indicatif: '971' }],
      dernier: 'BR',
    });
  });

  it('un indicatif partagé se départage par les chiffres : le +1 du Canada n’allume pas les États-Unis', () => {
    expect(paysDepuisNumeros(['+1 613 555 0123']).pays).toEqual([{ iso: 'CA', indicatif: '1' }]);
  });

  it('🔴 un numéro absent, illisible ou d’essai de Meta (+1 555) n’allume rien, et ne passe pas pour le dernier arrivé', () => {
    expect(paysDepuisNumeros([null, '', 'x', '+1 555 012 3456', '+33 6 12 34 56 78'])).toEqual({ pays: [{ iso: 'FR', indicatif: '33' }], dernier: 'FR' });
    expect(paysDepuisNumeros([])).toEqual({ pays: [], dernier: null });
  });
});

describe('GET /vitrine/pays', () => {
  const VUS: PaysDesClients = { pays: [{ iso: 'FR', indicatif: '33' }], dernier: 'FR' };
  /** Le vrai store est une classe : la route l'appelle sur son objet, jamais détaché. */
  class Store {
    readonly vus = VUS;
    async lire(): Promise<PaysDesClients> { return this.vus; }
  }

  it('🔴 répond sans session, à tout site, et ne porte que les pays et le dernier', async () => {
    // Avec la liste blanche de la console, comme en production : son CORS ne double ni ne remplace celui de la route.
    const app = buildServer({ queue: new FakeQueue(), paysVitrine: new Store(), corsOrigins: ['https://console.messagingme.app'] });
    for (const origin of ['https://app.messagingme.fr', 'https://console.messagingme.app']) {
      const r = await app.inject({ method: 'GET', url: '/vitrine/pays', headers: { origin } });
      expect(r.statusCode).toBe(200);
      expect(r.headers['access-control-allow-origin']).toBe('*');
      expect(r.headers['access-control-allow-credentials']).toBeUndefined();
      expect(r.json()).toEqual(VUS);
    }
    await app.close();
  });

  it('🔴 la base n’est lue qu’une fois, même sous une adresse différente à chaque appel', async () => {
    const store = new Store();
    const lire = vi.spyOn(store, 'lire');
    const app = buildServer({ queue: new FakeQueue(), paysVitrine: store });
    await Promise.all([1, 2, 3].map((x) => app.inject({ method: 'GET', url: `/vitrine/pays?x=${x}` })));
    await app.inject({ method: 'GET', url: '/vitrine/pays?x=4' });
    expect(lire).toHaveBeenCalledTimes(1);
    await app.close();
  });

  it('un échec de la base ne se garde pas : l’appel suivant relit', async () => {
    const store = new Store();
    vi.spyOn(store, 'lire').mockRejectedValueOnce(new Error('base muette'));
    const app = buildServer({ queue: new FakeQueue(), paysVitrine: store });
    expect((await app.inject({ method: 'GET', url: '/vitrine/pays' })).statusCode).toBe(500);
    expect((await app.inject({ method: 'GET', url: '/vitrine/pays' })).json()).toEqual(VUS);
    await app.close();
  });
});
