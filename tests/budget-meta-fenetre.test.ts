import { describe, it, expect } from 'vitest';
import { creerDernierEntrant } from '../src/budget-meta/fenetre';

/**
 * LA LECTURE DE LA FENÊTRE GRATUITE (relecture du lot 2 du budget) : le dernier message entrant d'un contact, d'où la garde
 * tire la gratuité d'un utilitaire. Trois choses qu'aucun test de la garde ne voit, puisqu'ils lui passent une fonction :
 * le wa_id d'une conversation, l'espace à plusieurs numéros, et la panne.
 */
function monter(o: { numeros?: number; echoue?: boolean } = {}) {
  const lus: string[] = [];
  const dernierEntrant = creerDernierEntrant({
    numerosDeLEspace: async () => Array.from({ length: o.numeros ?? 1 }, (_, i) => ({ id: `pn${i}` })),
    dernierEntrantWhatsapp: async (_t, waId) => {
      if (o.echoue) throw new Error('base indisponible');
      lus.push(waId);
      return new Date('2026-12-15T08:00:00Z');
    },
  });
  return { dernierEntrant, lus };
}

describe('la lecture de la fenêtre gratuite', () => {
  it('🔴 un destinataire « +4915… » se cherche sous le wa_id de sa conversation, « 4915… »', async () => {
    const { dernierEntrant, lus } = monter();
    expect(await dernierEntrant('t1', '+4915112345678')).toEqual(new Date('2026-12-15T08:00:00Z'));
    expect(lus).toEqual(['4915112345678']);
  });

  it('un identifiant Meta sans numéro se cherche tel quel', async () => {
    const { dernierEntrant, lus } = monter();
    await dernierEntrant('t1', 'DE.13491208655302741918');
    expect(lus).toEqual(['DE.13491208655302741918']);
  });

  it('🔴 un espace à plusieurs numéros n’a jamais de fenêtre gratuite : nos fils ne disent pas à quel numéro le client a écrit', async () => {
    const { dernierEntrant, lus } = monter({ numeros: 2 });
    expect(await dernierEntrant('t1', '+4915112345678')).toBeNull();
    expect(lus).toEqual([]);
  });

  it('🔴 une panne de lecture vaut « fenêtre fermée » : le message est compté à son prix, l’envoi ne tombe pas', async () => {
    const { dernierEntrant } = monter({ echoue: true });
    expect(await dernierEntrant('t1', '+4915112345678')).toBeNull();
  });
});
