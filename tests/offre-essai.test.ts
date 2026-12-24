import { describe, it, expect } from 'vitest';
import { abandonnerEssai, ouvrirEssai, type DepsEssai, type EssaiEspace } from '../src/offres/essai';
import type { Offre } from '../src/offres/offres';

const T = '11111111-1111-4111-8111-111111111111';
const MAINTENANT = Date.parse('2026-12-17T12:00:00Z');
const jours = (n: number) => new Date(MAINTENANT + n * 86_400_000);

/** Un faux magasin qui tient UN essai, comme la colonne : posé une fois, jamais repoussé. */
function monter(o: { offre?: Offre; dejaAbonne?: boolean; essai?: EssaiEspace | null; soloEnVente?: boolean; application?: boolean; numero?: boolean; chat?: boolean } = {}) {
  let essai = o.essai ?? null;
  // Un numéro rattaché : l'essai part tout de suite ; sans lui, il attend (`finLe` nul) et sa formule se change.
  const numero = o.numero ?? true;
  const cap = { alertes: [] as string[], invalides: [] as string[], poses: 0 };
  const d: DepsEssai = {
    enVente: (f) => f === 'pro' || (o.soloEnVente ?? true),
    offreDe: async () => o.offre ?? 'base',
    dejaEuUnAbonnement: async () => o.dejaAbonne ?? false,
    filiereDe: async () => (o.application ? 'application' : 'api'),
    demarrer: async (_t, formule, n) => {
      if (essai && (essai.finLe !== null || essai.formule === formule)) return { pose: false, essai };
      essai = { formule, debutLe: new Date(MAINTENANT), finLe: numero ? jours(n) : null };
      cap.poses += 1;
      return { pose: true, essai };
    },
    abandonner: async () => {
      if (!essai) return 'aucun';
      if (essai.finLe !== null) return 'lance';
      essai = null;
      return 'abandonne';
    },
    invalider: (t) => { cap.invalides.push(t); },
    alerter: async (texte) => { cap.alertes.push(texte); },
    maintenant: () => MAINTENANT,
    ...(o.chat ? { chatDuSite: (t: string) => t === T } : {}),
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

describe('l’essai démarre à la connexion du numéro (Julien, 2026-12-18)', () => {
  it('🔴 sans numéro, l’essai attend : sa fin est nulle, il ne court pas encore', async () => {
    const { d, cap } = monter({ numero: false });
    expect(await ouvrirEssai(d, T, 'pro')).toEqual({ ok: true, valeur: { formule: 'pro', finLe: null, nouveau: true } });
    expect(cap.alertes).toEqual([expect.stringContaining('démarrera à la connexion du numéro')]);
  });

  it('🔴 en attente, la formule se change, et revient en Free ; deux clics sur la même ne posent rien', async () => {
    const { d, cap } = monter({ numero: false });
    await ouvrirEssai(d, T, 'solo');
    expect(await ouvrirEssai(d, T, 'solo')).toMatchObject({ ok: true, valeur: { formule: 'solo', nouveau: false } });
    expect(await ouvrirEssai(d, T, 'pro')).toEqual({ ok: true, valeur: { formule: 'pro', finLe: null, nouveau: true } });
    expect(cap.poses).toBe(2);
    expect(await abandonnerEssai(d, T)).toEqual({ ok: true, valeur: { abandonne: true } });
    expect(cap.invalides.at(-1)).toBe(T);
    expect(await ouvrirEssai(d, T, 'solo')).toMatchObject({ ok: true, valeur: { formule: 'solo', nouveau: true } });
  });

  it('🔴 lancé, l’essai est unique : ni changé, ni abandonné', async () => {
    const lance = monter({ essai: { formule: 'solo', debutLe: jours(-1), finLe: jours(6) } });
    expect(await ouvrirEssai(lance.d, T, 'pro')).toMatchObject({ ok: false, statut: 409, details: { code: 'essai_deja_pris' } });
    expect(await abandonnerEssai(lance.d, T)).toMatchObject({ ok: false, statut: 409, details: { code: 'essai_demarre' } });
    // Sans essai, revenir en Free ne fait rien, et le dit.
    expect(await abandonnerEssai(monter().d, T)).toEqual({ ok: true, valeur: { abandonne: false } });
  });

  it('🔴 un espace à qui le chat du site est permis : ni l’alerte ni le refus ne parlent du seul numéro (2026-12-24)', async () => {
    const attend = monter({ numero: false, chat: true });
    await ouvrirEssai(attend.d, T, 'solo');
    expect(attend.cap.alertes).toEqual([expect.stringContaining('démarrera à la connexion du numéro ou au premier message du chat du site')]);
    const lance = monter({ essai: { formule: 'solo', debutLe: jours(-1), finLe: jours(6) }, chat: true });
    const refuse = await abandonnerEssai(lance.d, T);
    expect(refuse).toMatchObject({ ok: false, statut: 409, details: { code: 'essai_demarre' } });
    expect(refuse.ok ? '' : refuse.erreur).toBe('Votre essai a déjà démarré : il va jusqu’à son terme, puis votre espace revient en Free de lui-même.');
  });
});
