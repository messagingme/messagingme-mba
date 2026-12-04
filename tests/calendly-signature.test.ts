import { describe, it, expect } from 'vitest';
import { verifierSignatureCalendly, FRAICHEUR_SIGNATURE_MS } from '../src/calendly/signature';

/**
 * La signature d'un webhook Calendly (tâche 2 du plan `2026-12-04-integration-calendly.md`). Le vecteur est calculé À
 * PART (HMAC-SHA256 de `"1765000000." + corps` avec la clé ci-dessous), pas par le code testé.
 */
const CLE = 'cle-de-signature-essai';
const T = 1765000000;
const CORPS = Buffer.from('{"event":"invitee.created"}');
const V1 = '5fe34b1b4d2adbbf89e09a8c2015c126b592daac3afa660f91c5582d143eacd3';
const ENTETE = `t=${T},v1=${V1}`;
const A_L_HEURE = T * 1000;

describe('verifierSignatureCalendly', () => {
  it('🔴 accepte la signature de Calendly, au vecteur calculé à part', () => {
    expect(verifierSignatureCalendly(ENTETE, CORPS, CLE, A_L_HEURE)).toBe('ok');
    // Espaces autour des paires et v1 en majuscules : tolérés.
    expect(verifierSignatureCalendly(` t=${T} , v1=${V1.toUpperCase()} `, CORPS, CLE, A_L_HEURE)).toBe('ok');
  });

  it('🔴 refuse un corps changé d’un seul octet, une autre clé, une clé vide', () => {
    expect(verifierSignatureCalendly(ENTETE, Buffer.from('{"event":"invitee.createD"}'), CLE, A_L_HEURE)).toBe('fausse');
    expect(verifierSignatureCalendly(ENTETE, CORPS, 'autre-cle', A_L_HEURE)).toBe('fausse');
    expect(verifierSignatureCalendly(ENTETE, CORPS, '', A_L_HEURE)).toBe('fausse');
  });

  it('🔴 la fraîcheur : 179 s passe, 181 s est périmé, dans le passé comme dans le futur', () => {
    expect(FRAICHEUR_SIGNATURE_MS).toBe(180_000);
    expect(verifierSignatureCalendly(ENTETE, CORPS, CLE, A_L_HEURE + 179_000)).toBe('ok');
    expect(verifierSignatureCalendly(ENTETE, CORPS, CLE, A_L_HEURE + 181_000)).toBe('perimee');
    expect(verifierSignatureCalendly(ENTETE, CORPS, CLE, A_L_HEURE - 181_000)).toBe('perimee');
  });

  it('un horodatage changé ne garde pas la signature (il est signé avec le corps)', () => {
    expect(verifierSignatureCalendly(`t=${T + 1},v1=${V1}`, CORPS, CLE, A_L_HEURE)).toBe('fausse');
  });

  it('un en-tête absent ou vide est « absente » ; un en-tête mal formé est « fausse »', () => {
    expect(verifierSignatureCalendly(undefined, CORPS, CLE, A_L_HEURE)).toBe('absente');
    expect(verifierSignatureCalendly('  ', CORPS, CLE, A_L_HEURE)).toBe('absente');
    expect(verifierSignatureCalendly(`v1=${V1}`, CORPS, CLE, A_L_HEURE)).toBe('fausse');
    expect(verifierSignatureCalendly(`t=${T}`, CORPS, CLE, A_L_HEURE)).toBe('fausse');
    expect(verifierSignatureCalendly(`t=${T},v1=zz${V1.slice(2)}`, CORPS, CLE, A_L_HEURE)).toBe('fausse');
    expect(verifierSignatureCalendly(`t=abc,v1=${V1}`, CORPS, CLE, A_L_HEURE)).toBe('fausse');
    expect(verifierSignatureCalendly(`t=${T},v1=${V1}00`, CORPS, CLE, A_L_HEURE)).toBe('fausse');
  });
});
