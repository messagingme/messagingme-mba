import { describe, expect, it } from 'vitest';
import { elementsHistorique, HISTORIQUE_MAX, texteAffiche } from '../src/csm/console/historique';
import type { LigneHistorique } from '../src/csm/console/seance-store.pg';

/**
 * L'HISTORIQUE DES SÉANCES DU CSM (plan 2026-12-21-csm-historique) : le titre, la recherche sans accent ni casse sur le
 * texte tel que le panneau l'affiche, et l'extrait découpé pour mettre le mot trouvé en gras.
 */

const LE = new Date('2026-12-20T10:00:00.000Z');
const ligne = (id: string, textes: LigneHistorique['textes'], o: Partial<LigneHistorique> = {}): LigneHistorique => ({
  id, ouverte: false, majLe: LE, premier: textes.find((t) => t.role === 'client')?.texte ?? '', textes, ...o,
});

describe('le titre et la liste', () => {
  it('le titre est le premier message de la personne, coupé à 80 caractères avec « … »', () => {
    const long = 'Je voudrais que mes clients prennent rendez-vous sur WhatsApp, puis reçoivent un rappel la veille du rendez-vous';
    const [e] = elementsHistorique([ligne('s1', [{ id: 'm0', role: 'csm', texte: 'Bonjour' }, { id: 'c1', role: 'client', texte: long }])], '');
    expect(e!.titre.length).toBeLessThanOrEqual(81);
    expect(e!.titre.endsWith('…')).toBe(true);
    expect(long.startsWith(e!.titre.slice(0, -1).trimEnd())).toBe(true);
    const [court] = elementsHistorique([ligne('s2', [{ id: 'c1', role: 'client', texte: '  Un agent\nhors horaires  ' }])], '');
    expect(court!.titre).toBe('Un agent hors horaires');
  });

  it('sans recherche, toutes les séances, sans extrait ; ouverte et maj_le recopiés', () => {
    const r = elementsHistorique([
      ligne('s1', [{ id: 'c1', role: 'client', texte: 'A' }], { ouverte: true }),
      ligne('s2', [{ id: 'c2', role: 'client', texte: 'B' }]),
    ], '   ');
    expect(r.map((e) => e.id)).toEqual(['s1', 's2']);
    expect(r[0]).toMatchObject({ ouverte: true, maj_le: LE.toISOString(), extrait: null, entree_id: null });
    expect(r[1]!.ouverte).toBe(false);
  });
});

describe('la recherche', () => {
  const seance = ligne('s1', [
    { id: 'c1', role: 'client', texte: 'Où régler mon agent ?' },
    { id: 'm1', role: 'csm', texte: 'Ouvrez les **Paramètres**, puis [l’onglet Réglages](repere:reglages) en haut.' },
    { id: 'c2', role: 'client', texte: 'Et les PARAMETRES de la campagne ?' },
  ]);

  it('🔴 accents, casse et mise en forme ignorés ; le mot rendu tel qu’écrit', () => {
    const [e] = elementsHistorique([ligne('s1', seance.textes.slice(0, 2))], 'parametres');
    expect(e!.entree_id).toBe('m1');
    expect(e!.extrait!.trouve).toBe('Paramètres');
    expect(e!.extrait!.avant.endsWith('Ouvrez les ')).toBe(true);

    const [lien] = elementsHistorique([seance], 'onglet reglages');
    expect(lien!.entree_id).toBe('m1');
    expect(lien!.extrait!.trouve).toBe('onglet Réglages');
    expect(`${lien!.extrait!.avant}${lien!.extrait!.trouve}${lien!.extrait!.apres}`).not.toContain('repere');

    // La cible d'un lien ne s'affiche pas : elle ne se trouve pas.
    expect(elementsHistorique([seance], 'repere')).toEqual([]);
    expect(elementsHistorique([seance], 'regler')[0]!.extrait!.trouve).toBe('régler');
  });

  it('l’extrait vient du message le plus récent qui contient le mot, environ 60 caractères de part et d’autre, « … » aux coupes', () => {
    const [e] = elementsHistorique([seance], 'Paramètres');
    expect(e!.entree_id).toBe('c2');
    expect(e!.extrait!.trouve).toBe('PARAMETRES');

    const avant = 'a'.repeat(100);
    const apres = 'b'.repeat(100);
    const [loin] = elementsHistorique([ligne('s9', [{ id: 'c1', role: 'client', texte: `${avant} campagne ${apres}` }])], 'campagne');
    expect(loin!.extrait!.avant.startsWith('…')).toBe(true);
    expect(loin!.extrait!.apres.endsWith('…')).toBe(true);
    expect(loin!.extrait!.avant.length).toBeLessThanOrEqual(62);
    expect(loin!.extrait!.apres.length).toBeLessThanOrEqual(62);
  });

  it('une séance qui ne contient pas le mot n’est pas rendue', () => {
    const r = elementsHistorique([seance, ligne('s2', [{ id: 'c9', role: 'client', texte: 'Un agent hors horaires' }])], 'horaires');
    expect(r.map((e) => e.id)).toEqual(['s2']);
  });
});

describe('🔴 la recherche ne gèle pas l’API (relecture du lot)', () => {
  it('un historique plein (50 séances de 100 textes de 1 000 caractères) sans le mot se parcourt en moins de 1,5 s', () => {
    const texte = 'Réglez les paramètres de l’agent, puis revenez. '.repeat(25).slice(0, 1000);
    const lignes = Array.from({ length: 50 }, (_, i) => ligne(`s${i}`, Array.from({ length: 100 }, (_, j) => ({ id: `e${j}`, role: 'client' as const, texte }))));
    const debut = performance.now();
    expect(elementsHistorique(lignes, 'zzqx')).toEqual([]);
    expect(performance.now() - debut).toBeLessThan(1500);
  });
});

it('la liste couvre les 30 jours de rétention d’une personne qui ouvre huit séances par jour (mesuré en production)', () => {
  expect(HISTORIQUE_MAX).toBeGreaterThanOrEqual(8 * 30);
});

describe('le texte affiché', () => {
  it('sans gras, sans code, le lien réduit à sa phrase, les espaces réduits', () => {
    expect(texteAffiche('Cliquez **ici** puis `Publier`,\n\n[le bouton](repere:publier)  !')).toBe('Cliquez ici puis Publier, le bouton !');
  });
});
