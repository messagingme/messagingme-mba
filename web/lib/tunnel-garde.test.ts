import { afterEach, describe, expect, it, vi } from 'vitest';
import { garderTunnel, lireTunnel, oublierTunnel } from './tunnel-garde';

/** Un `sessionStorage` en mémoire : celui de vitest n'existe pas (environnement `node`). */
function stockage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k); },
    setItem: (k: string, v: string) => { m.set(k, String(v)); },
  };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('le tunnel gardé dans l’onglet (2026-12-17)', () => {
  it('ce qui est écrit se relit, pour son espace seulement, et s’oublie', () => {
    vi.stubGlobal('sessionStorage', stockage());
    garderTunnel('t1', { carte: true, reponses: [{ question: 'compte', reponse: 'non' }], choix: 'apporte' });
    expect(lireTunnel('t1')).toEqual({ carte: true, ligne: null, reponses: [{ question: 'compte', reponse: 'non' }], choix: 'apporte', historique: null });
    expect(lireTunnel('t2')).toBeNull();
    oublierTunnel('t1');
    expect(lireTunnel('t1')).toBeNull();
  });

  it('garderTunnel fusionne sans perdre les autres champs', () => {
    vi.stubGlobal('sessionStorage', stockage());
    garderTunnel('t1', { carte: false, ligne: 'notre' });
    garderTunnel('t1', { historique: 'oui' });
    garderTunnel('t1', { reponses: [{ question: 'compte', reponse: 'oui' }] });
    expect(lireTunnel('t1')).toEqual({ carte: false, ligne: 'notre', reponses: [{ question: 'compte', reponse: 'oui' }], choix: null, historique: 'oui' });
  });

  it('une version inconnue, un champ illisible ou un JSON cassé valent null', () => {
    const s = stockage();
    vi.stubGlobal('sessionStorage', s);
    const bon = { v: 2, carte: true, ligne: null, reponses: [], choix: null };
    s.setItem('mba.tunnel-numero.t1', JSON.stringify(bon));
    // Une mémoire d'avant la reprise des conversations n'a pas le champ ; une valeur inconnue ne vaut pas une réponse.
    expect(lireTunnel('t1')?.historique).toBeNull();
    s.setItem('mba.tunnel-numero.t1', JSON.stringify({ ...bon, historique: 'peut-être' }));
    expect(lireTunnel('t1')?.historique).toBeNull();
    // 🔴 La version 1 aussi : son « Oui » au numéro de l'API voulait dire « j'ai le mien », il veut dire « fournissez-m'en
    // un » depuis le 2026-12-17 ; la rejouer ferait payer un numéro à qui avait dit le contraire.
    for (const casse of [{ ...bon, v: 1 }, { ...bon, v: 3 }, { ...bon, carte: 'oui' }, { ...bon, ligne: 'leur' }, { ...bon, choix: 'inconnu' }, { ...bon, reponses: 'non' }]) {
      s.setItem('mba.tunnel-numero.t1', JSON.stringify(casse));
      expect(lireTunnel('t1'), JSON.stringify(casse)).toBeNull();
    }
    s.setItem('mba.tunnel-numero.t1', '{pas du json');
    expect(lireTunnel('t1')).toBeNull();
  });

  it('une réponse d’un ancien arbre est retirée à la lecture, les autres restent', () => {
    const s = stockage();
    vi.stubGlobal('sessionStorage', s);
    s.setItem('mba.tunnel-numero.t1', JSON.stringify({
      v: 2, carte: null, ligne: null, choix: null,
      reponses: [{ question: 'compte', reponse: 'non' }, { question: 'numero_application', reponse: 'oui' }, 3],
    }));
    expect(lireTunnel('t1')?.reponses).toEqual([{ question: 'compte', reponse: 'non' }]);
  });

  it('un stockage qui lève ne fait rien lever', () => {
    const casse = () => { throw new Error('refusé'); };
    vi.stubGlobal('sessionStorage', { getItem: casse, setItem: casse, removeItem: casse });
    expect(() => garderTunnel('t1', { carte: true })).not.toThrow();
    expect(lireTunnel('t1')).toBeNull();
    expect(() => oublierTunnel('t1')).not.toThrow();
  });
});
