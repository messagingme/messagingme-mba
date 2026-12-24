import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clientOuvert, enEspaceAgence, noterClientOuvert, ouvrirMonWhatsApp, revenueALAgence } from './espace-agence';
import type { VueOffre } from './offre';
import { clearSession, type Session } from './session';

const session = (o: Partial<Session> = {}): Session => ({ token: 'j', email: 'p@e2e.test', role: 'admin', tenantId: 't-agence', ...o });
const vue = (agence: VueOffre['agence']): VueOffre => ({ agence }) as VueOffre;
const AGENCE = vue({ role: 'agence', suspendue: false });

/** Les tests tournent sans navigateur : une boîte de rangement en mémoire, neuve à chaque test. */
function boite(): Storage {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); }, clear: () => m.clear() } as unknown as Storage;
}
beforeEach(() => {
  const local = boite();
  vi.stubGlobal('localStorage', local);
  vi.stubGlobal('window', { sessionStorage: boite(), localStorage: local });
});
afterEach(() => vi.unstubAllGlobals());

describe('quand la console laisse la place à l’espace de l’agence', () => {
  it('🔴 seulement pour l’administrateur d’une agence : ni un membre, ni un marchand, ni une offre pas lue, ni une observation', () => {
    expect(enEspaceAgence(AGENCE, session())).toBe(true);
    expect(enEspaceAgence(AGENCE, session({ role: 'agent' }))).toBe(false);
    expect(enEspaceAgence(AGENCE, session({ observation: 'Agence Paul' }))).toBe(false);
    expect(enEspaceAgence(vue({ role: 'marchand', nom: 'Agence Paul' } as VueOffre['agence']), session())).toBe(false);
    for (const v of [null, undefined, vue(null)]) expect(enEspaceAgence(v, session())).toBe(false);
  });

  it('son propre WhatsApp rouvre la console, jusqu’au retour à ses clients', () => {
    ouvrirMonWhatsApp('t-agence');
    expect(enEspaceAgence(AGENCE, session())).toBe(false);
    revenueALAgence();
    expect(enEspaceAgence(AGENCE, session())).toBe(true);
  });

  it('🔴 le client ouvert ne vaut que dans son espace, et part avec la session', () => {
    noterClientOuvert({ agence: 't-agence', client: 't-marie', nom: 'Boutique Marie' });
    expect(clientOuvert('t-marie')?.nom).toBe('Boutique Marie');
    expect(clientOuvert('t-lea')).toBeNull();
    clearSession();
    expect(clientOuvert('t-marie')).toBeNull();
  });
});
