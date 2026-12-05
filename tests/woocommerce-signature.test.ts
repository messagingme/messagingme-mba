import { describe, it, expect } from 'vitest';
import { createHmac } from 'node:crypto';
import { estPingWoo, verifierSignatureWoo } from '../src/woocommerce/signature';

/**
 * La signature des webhooks WooCommerce et leur ping de création (plan 2026-12-05, lot 1, tâche 2 ; cas 1 de
 * « À surveiller »). Le vecteur est calculé à part, sur le corps brut.
 */
const SECRET = 'secret-de-nos-webhooks';
const CORPS = Buffer.from('{"id":1234,"status":"processing","total":"42.50"}');
const SIGNATURE = createHmac('sha256', SECRET).update(CORPS).digest('base64');

describe('verifierSignatureWoo', () => {
  it('accepte le HMAC SHA-256 du corps brut en base64', () => {
    expect(SIGNATURE).toHaveLength(44);
    expect(verifierSignatureWoo(CORPS, SIGNATURE, SECRET)).toBe(true);
  });

  it('🔴 refuse un octet changé, un autre secret, un secret vide', () => {
    const change = Buffer.from(CORPS);
    change[10] = change[10]! ^ 1;
    expect(verifierSignatureWoo(change, SIGNATURE, SECRET)).toBe(false);
    expect(verifierSignatureWoo(CORPS, SIGNATURE, 'autre')).toBe(false);
    expect(verifierSignatureWoo(CORPS, createHmac('sha256', '').update(CORPS).digest('base64'), '')).toBe(false);
  });

  it('🔴 refuse sans lever un en-tête absent, mal formé ou d’une autre longueur', () => {
    expect(verifierSignatureWoo(CORPS, undefined, SECRET)).toBe(false);
    expect(verifierSignatureWoo(CORPS, '', SECRET)).toBe(false);
    expect(verifierSignatureWoo(CORPS, 'abc', SECRET)).toBe(false);
    expect(verifierSignatureWoo(CORPS, `${SIGNATURE}A`, SECRET)).toBe(false);
    expect(verifierSignatureWoo(CORPS, Buffer.alloc(16).toString('base64'), SECRET)).toBe(false);
  });
});

describe('estPingWoo', () => {
  it('🔴 reconnaît le ping de création : un formulaire webhook_id=<n>, sans signature', () => {
    expect(estPingWoo(Buffer.from('webhook_id=17'), 'application/x-www-form-urlencoded')).toBe(true);
    expect(estPingWoo(Buffer.from('webhook_id=17'), 'application/x-www-form-urlencoded; charset=UTF-8')).toBe(true);
  });

  it('ne prend pour un ping ni un autre type, ni un autre corps', () => {
    expect(estPingWoo(Buffer.from('webhook_id=17'), 'application/json')).toBe(false);
    expect(estPingWoo(Buffer.from('webhook_id=17'), undefined)).toBe(false);
    expect(estPingWoo(Buffer.from('webhook_id=17&x=1'), 'application/x-www-form-urlencoded')).toBe(false);
    expect(estPingWoo(Buffer.from('webhook_id='), 'application/x-www-form-urlencoded')).toBe(false);
    expect(estPingWoo(CORPS, 'application/x-www-form-urlencoded')).toBe(false);
  });
});
