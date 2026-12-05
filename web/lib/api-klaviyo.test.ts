import { describe, it, expect } from 'vitest';
import { integrationKlaviyoDe } from './api-klaviyo';

/**
 * LA LECTURE DE LA VUE KLAVIYO PAR LA CONSOLE (lot B, B1-console) : une réponse vide ou inattendue (un proxy qui rend
 * `{}`, une API plus ancienne que l'écran) se lit « non branché », jamais comme une panne du rendu ; un segment sans
 * identifiant ou sans nom est écarté ; un état inconnu n'est pas pris pour « branché ».
 */
describe('la vue Klaviyo lue par la console', () => {
  it('🔴 une réponse vide ou qui n’est pas un objet : non branché, sans segment, la limite par défaut', () => {
    for (const r of [{}, null, 'texte', [], 42]) {
      expect(integrationKlaviyoDe(r)).toMatchObject({
        branchee: false, etat: null, attestation: null, segments: [], segmentsMax: 20,
        texteAttestation: { fr: '', en: '' }, synchro: { enCours: false, refus: null, profilsLus: 0 },
      });
    }
  });

  it('🔴 une vue complète est lue champ par champ ; un segment illisible est écarté, un compte négatif ramené à zéro', () => {
    const v = integrationKlaviyoDe({
      branchee: true, etat: 'cle_refusee', brancheeLe: '2026-12-04T10:00:00.000Z',
      attestation: { texte: 'J’atteste.', email: 'a@b.c', le: '2026-12-04T10:00:00.000Z' },
      texteAttestation: { fr: 'J’atteste.', en: 'I confirm.' },
      synchro: { synchroLe: null, enCours: true, refus: { code: 'cle_refusee', message: 'refusée' }, profilsLus: 3, fichesCreees: -1 },
      segments: [
        { segmentId: 'Vip01', nom: 'VIP', suivi: true, membres: 4, fiches: 3 },
        { segmentId: '', nom: 'Sans identifiant' },
        { nom: 'Sans identifiant non plus' },
        'pas un segment',
      ],
      segmentsMax: 20,
    });
    expect(v).toMatchObject({
      branchee: true, etat: 'cle_refusee', attestation: { email: 'a@b.c' }, texteAttestation: { en: 'I confirm.' },
      synchro: { enCours: true, refus: { code: 'cle_refusee', message: 'refusée' }, profilsLus: 3, fichesCreees: 0 },
    });
    expect(v.segments.map((s) => s.segmentId)).toEqual(['Vip01']);
    expect(v.segments[0]).toMatchObject({ suivi: true, absent: false, membres: 4, fiches: 3, sansMobile: 0, luLe: null });
  });

  it('un état inconnu, ou un état sans branchement, n’est jamais lu comme branché', () => {
    expect(integrationKlaviyoDe({ branchee: true, etat: 'autre' }).etat).toBeNull();
    expect(integrationKlaviyoDe({ branchee: false, etat: 'branchee' })).toMatchObject({ branchee: false, etat: null });
  });

  describe('l’annonce de la remontée des signaux (lot C)', () => {
    it('🔴 absente (une API plus ancienne), illisible ou sans branchement : `null`, et la section reste cachée', () => {
      expect(integrationKlaviyoDe({ branchee: true, etat: 'branchee' }).signaux).toBeNull();
      for (const signaux of [null, 'oui', [], {}, { actifs: 'true', resume: false }, { actifs: true }, { actifs: 1, resume: 0 }]) {
        expect(integrationKlaviyoDe({ branchee: true, etat: 'branchee', signaux }).signaux, JSON.stringify(signaux)).toBeNull();
      }
      expect(integrationKlaviyoDe({ branchee: false, signaux: { actifs: true, resume: true } }).signaux).toBeNull();
    });

    it('annoncée : lue champ par champ ; une cause de refus inconnue n’est pas un refus ; un compte négatif ramené à zéro', () => {
      const v = integrationKlaviyoDe({
        branchee: true, etat: 'branchee',
        signaux: {
          actifs: true, resume: false, refus: { cause: 'droits', message: 'm', le: '2026-12-04T11:00:00.000Z' },
          envoyes: 12, envoyesLe: '2026-12-04T12:00:00.000Z', sansProfil: -3, sansProfilLe: null,
        },
      });
      expect(v.signaux).toEqual({
        actifs: true, resume: false, refus: { cause: 'droits', le: '2026-12-04T11:00:00.000Z' },
        envoyes: 12, envoyesLe: '2026-12-04T12:00:00.000Z', sansProfil: 0, sansProfilLe: null,
      });
      expect(integrationKlaviyoDe({
        branchee: true, etat: 'branchee', signaux: { actifs: false, resume: false, refus: { cause: 'autre' } },
      }).signaux?.refus).toBeNull();
    });
  });
});
