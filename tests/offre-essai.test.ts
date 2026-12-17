import { describe, it, expect } from 'vitest';
import { ouvrirEssai, type DepsEssai, type EssaiEspace } from '../src/offres/essai';
import type { Offre } from '../src/offres/offres';

const T = '11111111-1111-4111-8111-111111111111';
const MAINTENANT = Date.parse('2026-12-17T12:00:00Z');
const jours = (n: number) => new Date(MAINTENANT + n * 86_400_000);

/** Un faux magasin qui tient UN essai, comme la colonne : posé une fois, jamais repoussé. */
function monter(o: { offre?: Offre; dejaAbonne?: boolean; essai?: EssaiEspace | null; soloEnVente?: boolean; application?: boolean } = {}) {
  let essai = o.essai ?? null;
  const cap = { alertes: [] as string[], invalides: [] as string[], poses: 0 };
  const d: DepsEssai = {
    enVente: (f) => f === 'pro' || (o.soloEnVente ?? true),
    offreDe: async () => o.offre ?? 'base',
    dejaEuUnAbonnement: async () => o.dejaAbonne ?? false,
    filiereDe: async () => (o.application ? 'application' : 'api'),
    demarrer: async (_t, formule, n) => {
      if (essai) return { pose: false, essai };
      essai = { formule, debutLe: new Date(MAINTENANT), finLe: jours(n) };
      cap.poses += 1;
      return { pose: true, essai };
    },
    invalider: (t) => { cap.invalides.push(t); },
    alerter: async (texte) => { cap.alertes.push(texte); },
    maintenant: () => MAINTENANT,
  };
  return { d, cap };
}

describe('l’essai gratuit sans carte (2026-12-17)', () => {
  it('🔴 le Pro : 14 jours, sans rien payer ; le Solo : 7 jours', async () => {
    const pro = monter();
    expect(await ouvrirEssai(pro.d, T, 'pro')).toEqual({ ok: true, valeur: { formule: 'pro', finLe: jours(14).toISOString(), nouveau: true } });
    expect(pro.cap.invalides).toEqual([T]);
    expect(pro.cap.alertes).toEqual([expect.stringContaining('Nouvel essai Pro sans carte')]);
    const solo = monter();
    expect(await ouvrirEssai(solo.d, T, 'solo')).toEqual({ ok: true, valeur: { formule: 'solo', finLe: jours(7).toISOString(), nouveau: true } });
  });

  it('🔴 deux clics, un essai : le même essai en cours se rend tel quel, sa fin jamais repoussée, une seule alerte', async () => {
    const { d, cap } = monter();
    const premier = await ouvrirEssai(d, T, 'pro');
    const second = await ouvrirEssai(d, T, 'pro');
    expect(second).toEqual({ ok: true, valeur: { ...(premier.ok ? premier.valeur : {}), nouveau: false } });
    expect(cap.poses).toBe(1);
    expect(cap.alertes).toHaveLength(1);
  });

  it('🔴 un seul essai par espace : un essai fini, ou d’une autre formule, est refusé', async () => {
    const fini = monter({ essai: { formule: 'solo', debutLe: jours(-10), finLe: jours(-3) } });
    expect(await ouvrirEssai(fini.d, T, 'solo')).toMatchObject({ ok: false, statut: 409, details: { code: 'essai_deja_pris' } });
    const autre = monter({ essai: { formule: 'solo', debutLe: jours(-1), finLe: jours(6) } });
    expect(await ouvrirEssai(autre.d, T, 'pro')).toMatchObject({ ok: false, statut: 409, details: { code: 'essai_deja_pris' } });
    expect(autre.cap.invalides).toEqual([]);
  });

  it('🔴 le Solo pas en vente (ses prix Stripe vides) : aucun essai, rien posé', async () => {
    const { d, cap } = monter({ soloEnVente: false });
    expect(await ouvrirEssai(d, T, 'solo')).toMatchObject({ ok: false, statut: 503, details: { code: 'solo_indisponible' } });
    expect(cap.poses).toBe(0);
  });

  it('🔴 un numéro relié par QR code (filière application) : aucun essai, par la route de l’essai comme par le paiement', async () => {
    // Relecture du lot A (2026-12-17) : `ouvrirPro` refusait la filière, la route de l'essai l'ouvrait quand même, et
    // l'espace recevait une formule que son numéro ne peut pas servir.
    for (const formule of ['pro', 'solo'] as const) {
      const { d, cap } = monter({ application: true });
      const r = await ouvrirEssai(d, T, formule);
      expect(r).toMatchObject({ ok: false, statut: 409, details: { code: 'filiere_application' } });
      expect(r.ok ? '' : r.erreur).toContain('API officielle');
      expect(cap.poses).toBe(0);
    }
  });

  it('🔴 jamais après un abonnement d’offre, ni en Business ou en Entreprise', async () => {
    expect(await ouvrirEssai(monter({ dejaAbonne: true }).d, T, 'pro')).toMatchObject({ ok: false, details: { code: 'deja_abonne' } });
    expect(await ouvrirEssai(monter({ offre: 'business' }).d, T, 'pro')).toMatchObject({ ok: false, details: { code: 'offre_manuelle' } });
    expect(await ouvrirEssai(monter({ offre: 'entreprise' }).d, T, 'solo')).toMatchObject({ ok: false, details: { code: 'offre_manuelle' } });
  });
});
