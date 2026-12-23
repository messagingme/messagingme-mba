import { describe, it, expect, vi, afterEach } from 'vitest';
import { relancerInscriptions, type DepsRelanceInscriptions } from '../src/auth/relance-inscription';
import { emailInscription, emailRelance } from '../src/auth/email-inscription';
import { lireJetonDesinscription } from '../src/emails-produit/desinscription';
import { ResendError, type SendEmailInput } from '../src/support/resend';
import { DUREE_LIEN_RELANCE_MS, JOURS_LIEN_RELANCE } from '../web/lib/partage/inscription';
import { LANGUES } from '../web/lib/partage/langues';

/**
 * LA RELANCE DES INSCRIPTIONS SANS SUITE (plan 2026-12-23-relance-des-inscriptions). Qui est dû, combien de fois et jusqu'à
 * quand se joue en base (`tests/integration/inscriptions.integration.test.ts`) ; ici, ce que la passe envoie et ce qu'elle fait
 * d'un refus.
 */
const SECRET = 'secret-de-test';
const ID = (n: number): string => `00000000-0000-4000-8000-00000000000${n}`;

function monter(envoi: (n: number) => Promise<unknown>, dues = 3) {
  const envois: Array<Omit<SendEmailInput, 'from'>> = [];
  const reservees: Array<{ demandeId: string; relance: number; duree: number }> = [];
  const rendues: string[] = [];
  const deps: DepsRelanceInscriptions = {
    demandes: {
      aRelancer: async () => Array.from({ length: dues }, (_, i) => ({ demandeId: ID(i + 1), relance: i === 1 ? 2 as const : 1 as const })),
      reserver: async (demandeId, relance, duree) => {
        reservees.push({ demandeId, relance, duree });
        const n = reservees.length;
        return { id: `10000000-0000-4000-8000-00000000000${n}`, jeton: `jeton${n}`, email: `p${n}@x.fr`, langue: 'fr' };
      },
      liberer: async (id) => { rendues.push(id); },
    },
    envoyer: async (m) => { envois.push(m); return envoi(envois.length); },
    parJour: 20, console: 'https://console.test', baseApi: 'https://api.test/api/backend', secret: SECRET,
  };
  return { deps, envois, reservees, rendues };
}

afterEach(() => { vi.restoreAllMocks(); });

describe('la passe de relance', () => {
  it('chaque relance porte un lien neuf de sept jours et un arrêt signé pour CETTE demande', async () => {
    const m = monter(async () => ({}), 2);
    expect(await relancerInscriptions(m.deps)).toBe(2);
    expect(m.reservees).toEqual([{ demandeId: ID(1), relance: 1, duree: DUREE_LIEN_RELANCE_MS }, { demandeId: ID(2), relance: 2, duree: DUREE_LIEN_RELANCE_MS }]);
    expect(m.envois.map((e) => e.to)).toEqual(['p1@x.fr', 'p2@x.fr']);
    expect(m.envois[0]!.text).toContain('https://console.test/signup/confirm/jeton1?lang=fr');
    const arret = m.envois[0]!.headers!['List-Unsubscribe']!.slice(1, -1);
    expect(arret.startsWith('https://api.test/api/backend/e/desinscription/')).toBe(true);
    expect(lireJetonDesinscription(decodeURIComponent(arret.split('/').at(-1)!), SECRET)).toEqual({ demandeId: '10000000-0000-4000-8000-000000000001' });
    // Le premier et le second rappel ne disent pas la même chose.
    expect(m.envois[0]!.subject).not.toBe(m.envois[1]!.subject);
  });

  it('une demande déjà réservée ou disparue : aucun e-mail', async () => {
    const m = monter(async () => ({}));
    m.deps.demandes.reserver = async () => null;
    expect(await relancerInscriptions(m.deps)).toBe(0);
    expect(m.envois).toEqual([]);
  });

  it('🔴 le quota plein (429) rend la réservation et arrête la passe : les mots de passe oubliés passent d’abord', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const m = monter(async (n) => { if (n === 2) throw new ResendError(429, 'daily_quota_exceeded'); });
    expect(await relancerInscriptions(m.deps)).toBe(1);
    expect(m.envois).toHaveLength(2);
    expect(m.rendues).toEqual(['10000000-0000-4000-8000-000000000002']);
  });

  it('une adresse que Resend refuse garde sa réservation, et les suivantes partent', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const m = monter(async (n) => { if (n === 1) throw new ResendError(422, 'Invalid `to` field'); });
    expect(await relancerInscriptions(m.deps)).toBe(2);
    expect(m.rendues).toEqual([]);
  });

  it('🔴 une panne réseau ou un 5xx ne rend rien : l’e-mail est peut-être parti, le renvoyer en ferait deux', async () => {
    const journal = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const panne of [new Error('délai dépassé'), new ResendError(503, 'service unavailable')]) {
      const m = monter(async () => { throw panne; });
      expect(await relancerInscriptions(m.deps)).toBe(0);
      expect(m.envois).toHaveLength(1);
      expect(m.rendues).toEqual([]);
    }
    // Ni l'adresse ni le jeton au journal.
    expect(JSON.stringify(journal.mock.calls)).not.toMatch(/p1@x\.fr|jeton1/);
  });
});

describe('les e-mails de relance', () => {
  it('🔴 dans chaque langue : le lien, sa durée, l’arrêt écrit et dans l’en-tête des messageries, l’étiquette des rebonds', () => {
    const vus = new Set<string>();
    for (const langue of LANGUES) {
      for (const relance of [1, 2] as const) {
        const e = emailRelance(langue, relance, 'https://c.test/lien', 'https://a.test/arret');
        const ou = `${langue} ${relance}`;
        for (const corps of [e.text, e.html]) {
          expect(corps, ou).toContain('https://c.test/lien');
          expect(corps, ou).toContain('https://a.test/arret');
          expect(corps, ou).toContain(String(JOURS_LIEN_RELANCE));
        }
        expect(e.headers, ou).toEqual({ 'List-Unsubscribe': '<https://a.test/arret>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' });
        expect(e.tags, ou).toEqual(emailInscription(langue, 'x').tags);
        expect(`${e.subject}${e.text}`, ou).not.toMatch(/[–—]/);
        vus.add(e.subject);
      }
    }
    expect(vus.size).toBe(LANGUES.length * 2);
  });

  it('le texte cite le bouton d’arrêt sous le nom qu’il porte', () => {
    for (const langue of LANGUES) {
      const { text, html } = emailRelance(langue, 1, 'https://c.test/lien', 'https://a.test/arret');
      const bouton = html.match(/href="https:\/\/a\.test\/arret"[^>]*>([^<]+)</)![1]!;
      expect(text.split('https://a.test/arret')[0]!.split('\n\n').at(-2), langue).toContain(bouton);
    }
  });
});
