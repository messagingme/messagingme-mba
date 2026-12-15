import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * LE CÂBLAGE DE PRODUCTION DE LA VEILLE (2026-12-15, relecture du lot) : sans veille donnée, `creerEnvoisResend` branche
 * celle qui alerte sur Telegram. C'est ce que l'API et les workers construisent (`src/socle.ts`) : un câblage que les
 * autres tests, qui injectent leur propre veille, ne voient pas.
 */
vi.mock('../src/ops/telegram', () => ({ envoyerTelegram: vi.fn(async () => 'recue') }));

import { envoyerTelegram } from '../src/ops/telegram';
import { creerEnvoisResend } from '../src/support/resend';

const refus = (status: number, json: unknown, entetes: Record<string, string> = {}): Response =>
  ({ ok: false, status, json: async () => json, headers: new Headers(entetes) }) as Response;

beforeEach(() => { vi.mocked(envoyerTelegram).mockClear(); });

describe('creerEnvoisResend, sans veille donnée', () => {
  it('🔴 un refus de quota part sur Telegram, et l’appelant reçoit toujours son erreur', async () => {
    const resend = creerEnvoisResend('cle', 'support@messagingme.app', async () => refus(429,
      { name: 'daily_quota_exceeded', message: 'You have exceeded your daily email sending quota.' }, { 'x-resend-daily-quota': '100' }));
    await expect(resend.produit({ to: 'a@b.fr', subject: 'S', text: 'T' })).rejects.toMatchObject({ name: 'ResendError', status: 429 });
    expect(envoyerTelegram).toHaveBeenCalledTimes(1);
    expect(vi.mocked(envoyerTelegram).mock.calls[0]![0]).toContain('le quota du jour est atteint');
  });

  it('les deux expéditeurs partagent la même veille : une alerte par demi-heure pour le même refus', async () => {
    const resend = creerEnvoisResend('cle', 'support@messagingme.app', async () => refus(503, { name: 'service_unavailable', message: 'Service unavailable' }));
    await expect(resend.produit({ to: 'a@b.fr', subject: 'S', text: 'T' })).rejects.toMatchObject({ status: 503 });
    await expect(resend.support({ to: 'c@d.fr', subject: 'S', text: 'T' })).rejects.toMatchObject({ status: 503 });
    expect(envoyerTelegram).toHaveBeenCalledTimes(1);
  });
});
