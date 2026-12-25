import { describe, it, expect } from 'vitest';
import { connexionFinie, lireLien, repriseDuNumeroFourni, varianteDuNumeroFourni } from './lien-numero';
import type { EtatConnexion } from './api/connexion-numero';

/**
 * Ce que la page `/brancher` lit dans le jeton du lien (lot 3c) : l'espace et le mode, pour l'affichage et pour
 * construire ses adresses. 🔴 Elle ne le VÉRIFIE pas, c'est le serveur qui le fait : un jeton forgé ici n'ouvre rien,
 * il fait seulement afficher une page dont chaque appel sera refusé.
 */
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jeton = (charge: unknown) => `${b64({ alg: 'HS256' })}.${b64(charge)}.signature`;

describe('lireLien', () => {
  it('rend l’espace et le mode d’un jeton de lien', () => {
    expect(lireLien(jeton({ kind: 'lien_numero', tenantId: 't-1', userId: 'u-1', mode: 'fourni' }))).toEqual({ tenantId: 't-1', mode: 'fourni', filiere: 'api', ia: null, sansVente: false });
    // La filière application (2026-10-22) : seule la valeur « application » la donne, tout le reste est l'API.
    expect(lireLien(jeton({ kind: 'lien_numero', tenantId: 't-1', userId: 'u-1', mode: 'apporte', filiere: 'application' }))?.filiere).toBe('application');
    expect(lireLien(jeton({ kind: 'lien_numero', tenantId: 't-1', userId: 'u-1', mode: 'apporte', filiere: 'autre' }))?.filiere).toBe('api');
    expect(lireLien(jeton({ kind: 'lien_numero', tenantId: 't-1', userId: 'u-1', mode: 'apporte' }))?.mode).toBe('apporte');
  });

  it('🔴 le mode coexistence (plan 2026-10-24) : la page l’ouvre en gardant l’application WhatsApp Business', () => {
    expect(lireLien(jeton({ kind: 'lien_numero', tenantId: 't-1', userId: 'u-1', mode: 'coexistence' }))).toEqual({ tenantId: 't-1', mode: 'coexistence', filiere: 'api', ia: null, sansVente: false });
  });

  it('🔴 le mode fourni_application (plan 2026-10-31) : le numéro fourni mis dans l’application, puis la coexistence', () => {
    expect(lireLien(jeton({ kind: 'lien_numero', tenantId: 't-1', userId: 'u-1', mode: 'fourni_application' }))).toEqual({ tenantId: 't-1', mode: 'fourni_application', filiere: 'api', ia: null, sansVente: false });
  });

  const sansMode = { kind: 'lien_numero', tenantId: 't-1', userId: 'u-1' };

  it('🔴 sans mode (2026-12-25), le lien reste utilisable : `null`, la page pose les questions ; un mode inconnu, non', () => {
    expect(lireLien(jeton(sansMode))).toEqual({ tenantId: 't-1', mode: null, filiere: 'api', ia: null, sansVente: false });
    for (const mode of ['autre', '', null, 3]) expect(lireLien(jeton({ ...sansMode, mode })), String(mode)).toBeNull();
    // La filière du QR code ne vaut qu'avec le mode de son lien.
    expect(lireLien(jeton({ ...sansMode, filiere: 'application' }))?.filiere).toBe('api');
  });

  it('🔴 le nom de l’IA se relit : un nom passe, un nom piégé, trop long ou absent vaut « pas de nom », sans perdre le lien', () => {
    for (const ia of ['Muse', 'Claude Code', 'Hermes Agent', '通义千问']) expect(lireLien(jeton({ ...sansMode, ia }))?.ia, ia).toBe(ia);
    for (const ia of ['a'.repeat(41), 'exemple.com', '<b>Muse</b>', 'Appelez le 06 12 34 56 78', 'Messaging Me', '', 7, null, { nom: 'Muse' }]) {
      expect(lireLien(jeton({ ...sansMode, ia })), String(ia)).toMatchObject({ tenantId: 't-1', ia: null });
    }
  });

  it('`sansVente` : seul `true` la porte', () => {
    expect(lireLien(jeton({ ...sansMode, sansVente: true }))?.sansVente).toBe(true);
    for (const sansVente of ['true', 1, false, undefined]) expect(lireLien(jeton({ ...sansMode, sansVente }))?.sansVente).toBe(false);
  });

  it('rend null pour tout ce qui n’est pas un jeton de lien', () => {
    for (const j of [
      '', 'pas-un-jeton', 'a.b', 'a.!!!.c',
      jeton({ tenantId: 't-1', role: 'admin' }),
      jeton({ kind: 'oauth_choix', tenantId: 't-1', mode: 'fourni' }),
      jeton({ kind: 'lien_numero', tenantId: '', mode: 'fourni' }),
      jeton({ kind: 'lien_numero', tenantId: 't-1', mode: 'autre' }),
      jeton({ kind: 'lien_numero', tenantId: '../ops', mode: 'fourni' }),
    ]) expect(lireLien(j), j).toBeNull();
  });
});

/**
 * QUAND LA PAGE DU LIEN A FINI (plan 2026-10-24, tâche 4) : un numéro connecté et activé. 🔴 En coexistence, un espace relié
 * par QR code est déjà « connecté » par son compte de l'application : la page attend le numéro de Meta, sans quoi elle
 * renverrait vers l'IA avant même d'avoir montré la fenêtre de Meta.
 */
describe('connexionFinie', () => {
  const VIDE: EtatConnexion = { fourni: null, code: null, connecte: null, abonnement: null };
  const QR_CODE: EtatConnexion = { ...VIDE, connecte: { chiffres: '441555479304', aActiver: false }, application: { statut: 'relie', numero: '441555479304' } };
  const META: EtatConnexion = { ...VIDE, connecte: { chiffres: '441555479304', aActiver: false } };

  it('un numéro connecté et activé finit la page, sur les deux filières ; rien de connecté, ou à activer, non', () => {
    for (const filiere of ['api', 'application'] as const) {
      expect(connexionFinie(META, filiere), filiere).toBe(true);
      expect(connexionFinie(VIDE, filiere), filiere).toBe(false);
      expect(connexionFinie({ ...META, connecte: { chiffres: '441555479304', aActiver: true } }, filiere), filiere).toBe(false);
    }
  });

  it('🔴 le compte relié par QR code ne finit pas la page, sauf sur sa propre filière', () => {
    expect(connexionFinie(QR_CODE, 'api')).toBe(false);
    expect(connexionFinie(QR_CODE, 'application')).toBe(true);
  });

  it('🔴 une coexistence en place finit la page ; coupée par Meta, non : c’est elle que le lien vient refaire', () => {
    const coexistence = { chiffres: '441555479304', aActiver: false, coexistence: true } as const;
    expect(connexionFinie({ ...META, connecte: coexistence }, 'api')).toBe(true);
    expect(connexionFinie({ ...META, connecte: { ...coexistence, coupee: true } }, 'api')).toBe(false);
  });
});

/**
 * CE QUE LA PAGE REPREND À SON RETOUR (rechargement, onglet rouvert) quand l'espace a déjà un numéro fourni : le numéro et
 * son code, sous le choix « fourni ». 🔴 Jamais pour un lien de coexistence (relecture du lot 1) : son numéro peut être
 * justement un numéro fourni relié par QR code (celui de newCompany, +44 1555 479304), et la page quitterait la fenêtre
 * de coexistence pour l'écran du numéro fourni.
 */
describe('repriseDuNumeroFourni', () => {
  const LU = { numero: '+441555479304', code: '123456' };
  const RIEN_RETENU = { destination: undefined, repli: 'fourni' } as const;

  it('🔴 un lien de coexistence reste sur la coexistence, même avec un numéro fourni attribué', () => {
    expect(repriseDuNumeroFourni('coexistence', LU, { destination: 'application', repli: 'fourni_application' })).toBeNull();
  });

  it('sinon, un numéro attribué reprend avec son code ; sans numéro, rien ne change', () => {
    for (const choix of [null, 'fourni', 'apporte', 'fourni_application'] as const) {
      expect(repriseDuNumeroFourni(choix, LU, RIEN_RETENU), String(choix)).toMatchObject(LU);
      expect(repriseDuNumeroFourni(choix, { numero: null, code: null }, RIEN_RETENU), String(choix)).toBeNull();
    }
  });

  it('🔴 sans mode, la destination du serveur l’emporte sur la mémoire du navigateur, dans les deux sens', () => {
    expect(repriseDuNumeroFourni(null, LU, { destination: 'application', repli: 'fourni' })?.choix).toBe('fourni_application');
    expect(repriseDuNumeroFourni(null, LU, { destination: 'api', repli: 'fourni_application' })?.choix).toBe('fourni');
    // Rien de retenu : la mémoire, le repli.
    expect(repriseDuNumeroFourni(null, LU, { destination: undefined, repli: 'fourni_application' })?.choix).toBe('fourni_application');
    expect(varianteDuNumeroFourni(undefined, 'fourni')).toBe('fourni');
  });

  it('un lien qui porte son mode garde sa voie, comme avant', () => {
    expect(repriseDuNumeroFourni('fourni', LU, { destination: 'application', repli: 'fourni_application' })?.choix).toBe('fourni');
    expect(repriseDuNumeroFourni('fourni_application', LU, { destination: 'api', repli: 'fourni' })?.choix).toBe('fourni_application');
  });
});
