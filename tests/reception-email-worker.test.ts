import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error : le Worker est un module JavaScript nu, déposé tel quel chez Cloudflare.
import worker, { REFUS, TAILLE_MAX, entetesSignes } from '../ops/cloudflare/reception-email/worker.js';
import { TAILLE_EMAIL_MAX, TOLERANCE_SIGNATURE_EMAIL_S, verifierPorteEmail, verifierSignatureEmail } from '../src/email/reception-signature';

/**
 * LE WORKER ET LA PORTE SIGNENT LA MÊME CHAÎNE. Deux codes, deux moteurs (WebCrypto là-bas, `node:crypto` ici) : une ligne changée
 * d'un seul côté refuserait toutes les réponses des clients, et rien d'autre ne le verrait.
 */

const SECRET = 'secret-d-essai';
const CORPS = Buffer.from('From: lea@exemple.fr\r\n\r\nBonjour é\r\n', 'utf8');
const INSTANT = 1_800_000_000;
type Entetes = Record<string, string>;

const lus = (h: Entetes) => ({
  instant: h['x-mm-instant'], destinataire: h['x-mm-destinataire'], expediteur: h['x-mm-expediteur'], signature: h['x-mm-signature'],
});
const signer = (o: Partial<{ destinataire: string; expediteur: string; corps: Buffer; instant: number }> = {}): Promise<Entetes> =>
  entetesSignes(SECRET, { destinataire: 'reponse+abc@reponses.exemple.test', expediteur: 'lea@exemple.fr', corps: CORPS, instant: INSTANT, ...o });

describe('la signature du Worker est celle que la porte attend', () => {
  it('un message signé rend son enveloppe, accents compris', async () => {
    const h = await signer({ expediteur: 'léa+x@exemple.fr' });
    expect(verifierSignatureEmail(CORPS, lus(h), SECRET, INSTANT * 1000)).toEqual({ destinataire: 'reponse+abc@reponses.exemple.test', expediteur: 'léa+x@exemple.fr' });
  });

  it('🔴 la clé de la porte : celle du Worker passe, une autre, un autre instant, un autre secret ou cinq minutes de trop ne passent pas', async () => {
    const h = await signer();
    const cle = { instant: h['x-mm-instant'], destinataire: h['x-mm-destinataire'], porte: h['x-mm-porte'] };
    const a = INSTANT * 1000;
    // Elle rend le destinataire qu'elle a signé : c'est lui que la porte cherche avant de lire le corps.
    expect(verifierPorteEmail(cle, SECRET, a)).toBe('reponse+abc@reponses.exemple.test');
    expect(verifierPorteEmail({ ...cle, porte: h['x-mm-signature'] }, SECRET, a)).toBeNull();
    expect(verifierPorteEmail({ ...cle, instant: String(INSTANT + 1) }, SECRET, a)).toBeNull();
    // Un autre destinataire sous la même clé : refusé, sinon une clé captée ouvrirait toutes les adresses.
    expect(verifierPorteEmail({ ...cle, destinataire: encodeURIComponent('reponse+autre@reponses.exemple.test') }, SECRET, a)).toBeNull();
    expect(verifierPorteEmail(cle, 'autre', a)).toBeNull();
    expect(verifierPorteEmail(cle, '', a)).toBeNull();
    expect(verifierPorteEmail({ instant: cle.instant, destinataire: cle.destinataire }, SECRET, a)).toBeNull();
    expect(verifierPorteEmail(cle, SECRET, a + (TOLERANCE_SIGNATURE_EMAIL_S + 1) * 1000)).toBeNull();
    expect(verifierPorteEmail(cle, SECRET, a - (TOLERANCE_SIGNATURE_EMAIL_S + 1) * 1000)).toBeNull();
  });

  it('un avis de non-remise a un expéditeur vide : il est signé aussi', async () => {
    expect(verifierSignatureEmail(CORPS, lus(await signer({ expediteur: '' })), SECRET, INSTANT * 1000)?.expediteur).toBe('');
  });

  it('refuse un corps, un destinataire ou un expéditeur changé, un autre secret, un secret vide', async () => {
    const h = lus(await signer());
    const a = INSTANT * 1000;
    expect(verifierSignatureEmail(Buffer.from('autre'), h, SECRET, a)).toBeNull();
    expect(verifierSignatureEmail(CORPS, { ...h, destinataire: encodeURIComponent('reponse+zzz@reponses.exemple.test') }, SECRET, a)).toBeNull();
    expect(verifierSignatureEmail(CORPS, { ...h, expediteur: encodeURIComponent('autre@exemple.fr') }, SECRET, a)).toBeNull();
    expect(verifierSignatureEmail(CORPS, h, 'autre-secret', a)).toBeNull();
    expect(verifierSignatureEmail(CORPS, h, '', a)).toBeNull();
    expect(verifierSignatureEmail(CORPS, { ...h, signature: 'pas-de-l-hexa' }, SECRET, a)).toBeNull();
  });

  it('refuse une signature de plus de cinq minutes, dans les deux sens', async () => {
    const h = lus(await signer());
    expect(verifierSignatureEmail(CORPS, h, SECRET, (INSTANT + TOLERANCE_SIGNATURE_EMAIL_S) * 1000)).not.toBeNull();
    expect(verifierSignatureEmail(CORPS, h, SECRET, (INSTANT + TOLERANCE_SIGNATURE_EMAIL_S + 1) * 1000)).toBeNull();
    expect(verifierSignatureEmail(CORPS, h, SECRET, (INSTANT - TOLERANCE_SIGNATURE_EMAIL_S - 1) * 1000)).toBeNull();
  });

  it('le même plafond des deux côtés', () => {
    expect(TAILLE_MAX).toBe(TAILLE_EMAIL_MAX);
  });
});

describe('ce que le Worker fait de la réponse de notre API', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const ENV = { API_URL: 'https://api.exemple.test', EMAIL_ENTRANT_SECRET: SECRET, SANS_ATTENTE: '1' };
  const message = (rawSize = CORPS.length) => ({ from: 'lea@exemple.fr', to: 'reponse+abc@reponses.exemple.test', raw: new Blob([CORPS]).stream(), rawSize, setReject: vi.fn() });
  const api = (...statuts: Array<number | Error>) => {
    const f = vi.fn();
    for (const s of statuts) f.mockImplementationOnce(async () => { if (s instanceof Error) throw s; return new Response(null, { status: s }); });
    vi.stubGlobal('fetch', f);
    return f;
  };

  it('pris : un seul appel, à la bonne adresse, le corps au complet', async () => {
    const f = api(200);
    const m = message();
    await worker.email(m, ENV);
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0]![0]).toBe('https://api.exemple.test/webhooks/email-entrant');
    expect(Buffer.from(f.mock.calls[0]![1].body)).toEqual(CORPS);
    expect(m.setReject).not.toHaveBeenCalled();
  });

  it.each([[410, 'inconnue'], [413, 'lourd']] as const)('un %i est un refus définitif, dit à l’expéditeur, sans nouvel essai', async (statut, phrase) => {
    const f = api(statut);
    const m = message();
    await worker.email(m, ENV);
    expect(f).toHaveBeenCalledTimes(1);
    expect(m.setReject).toHaveBeenCalledWith(REFUS[phrase]);
  });

  it('trop lourd : refusé sans rien poster', async () => {
    const f = api();
    const m = message(TAILLE_MAX + 1);
    await worker.email(m, ENV);
    expect(f).not.toHaveBeenCalled();
    expect(m.setReject).toHaveBeenCalledWith(REFUS.lourd);
  });

  it('une panne passagère se rejoue', async () => {
    const f = api(503, new TypeError('réseau'), 200);
    await worker.email(message(), ENV);
    expect(f).toHaveBeenCalledTimes(3);
  });

  it('🔴 une panne qui dure fait ÉCHOUER le Worker, sans jamais refuser ni nommer une adresse', async () => {
    api(500, 429, 401);
    const m = message();
    await expect(worker.email(m, ENV)).rejects.toThrow(/statut 401/);
    expect(m.setReject).not.toHaveBeenCalled();
    api(500, 500, 500);
    await expect(worker.email(message(), ENV)).rejects.not.toThrow(/exemple/);
  });

  it('les phrases de refus sont en ASCII : un serveur peut tronquer ou refuser le reste', () => {
    for (const p of Object.values(REFUS as Record<string, string>)) expect(p).toMatch(/^[\x20-\x7e]+$/);
  });
});

describe('le dépôt du Worker', () => {
  const lire = (f: string): string => readFileSync(new URL(`../ops/cloudflare/reception-email/${f}`, import.meta.url), 'utf8');

  it('🔴 il appelle l\'API par la porte de Cloudflare : droit à l\'origine, il arriverait sans le jeton d\'origine (403)', () => {
    expect(lire('wrangler.toml')).toMatch(/^compatibility_flags = \["global_fetch_strictly_public"\]$/m);
    // Une clé posée après une table TOML lui appartiendrait, et le réglage serait ignoré.
    expect(lire('wrangler.toml').split(/^\[/m)[0]).toContain('compatibility_flags');
  });

  it('le secret part sans octets de tête : PowerShell en ajoute trois dans un terminal en UTF-8', () => {
    const s = lire('deposer.ps1');
    expect(s.indexOf('[Console]::InputEncoding = New-Object System.Text.UTF8Encoding $false')).toBeGreaterThan(-1);
    expect(s.indexOf('[Console]::InputEncoding')).toBeLessThan(s.indexOf('secret put'));
  });
});
