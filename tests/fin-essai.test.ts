import { describe, it, expect } from 'vitest';
import { balayerEssais, type DepsFinEssai } from '../src/offres/fin-essai';
import type { EssaiATraiter } from '../src/offres/essai.pg';
import type { Emission } from '../src/emails-produit/emission';
import type { Offre } from '../src/offres/offres';

const T1 = '11111111-1111-4111-8111-111111111111';
const T2 = '22222222-2222-4222-8222-222222222222';
const FIN = new Date('2026-12-31T12:00:00.000Z');

/** Les files de réclamation comme la base : chaque essai rendu une fois, puis plus rien (la marque est posée). */
function monter(o: { fins?: EssaiATraiter[]; rappels?: EssaiATraiter[]; offres?: Record<string, Offre>; options?: string[]; lances?: EssaiATraiter[] } = {}) {
  let lances = [...(o.lances ?? [])];
  const fins = [...(o.fins ?? [])];
  const rappels = [...(o.rappels ?? [])];
  const cap = { emis: [] as Emission[], alertes: [] as string[] };
  const d: DepsFinEssai = {
    lancerEnAttente: async () => { const l = lances; lances = []; return l; },
    reclamerUneFin: async () => fins.shift() ?? null,
    reclamerUnRappel: async () => rappels.shift() ?? null,
    offreDe: async (t) => o.offres?.[t] ?? 'base',
    optionVivante: async (t) => (o.options ?? []).includes(t),
    emettre: async (e) => { cap.emis.push(e); },
    alerter: async (texte) => { cap.alertes.push(texte); },
    lienOffre: 'https://console.exemple/offre',
  };
  return { d, cap };
}

describe('le lancement de l’essai à la connexion du numéro (2026-12-18)', () => {
  it('🔴 chaque essai lancé se dit dans une alerte, avec sa fin ; rejoué, rien ne repart', async () => {
    const { d, cap } = monter({ lances: [{ tenantId: T1, formule: 'solo', finLe: FIN }] });
    expect(await balayerEssais(d)).toEqual({ lances: 1, fins: 0, rappels: 0 });
    expect(cap.alertes).toEqual([expect.stringContaining('Essai Solo lancé')]);
    expect(cap.alertes[0]).toContain('2026-12-31');
    expect(await balayerEssais(d)).toEqual({ lances: 0, fins: 0, rappels: 0 });
    expect(cap.emis).toEqual([]);
  });

  it('🔴 lancé par le chat du site : l’alerte ne parle pas d’un numéro que l’espace n’a pas (2026-12-24)', async () => {
    const { d, cap } = monter({ lances: [{ tenantId: T1, formule: 'solo', finLe: FIN, parLeChat: true }] });
    await balayerEssais(d);
    expect(cap.alertes).toEqual([`Essai Solo lancé : un premier message est arrivé sur le chat du site de l’espace ${T1}, essai jusqu’au 2026-12-31.`]);
  });
});

describe('la fin de l’essai sans carte (2026-12-17)', () => {
  it('🔴 l’essai fini sans paiement : l’e-mail du retour en Free, une alerte ; rejoué, rien ne repart', async () => {
    const { d, cap } = monter({ fins: [{ tenantId: T1, formule: 'pro', finLe: FIN }] });
    expect(await balayerEssais(d)).toMatchObject({ fins: 1, rappels: 0 });
    expect(cap.emis).toEqual([{
      cle: 'essai_fini', tenantId: T1, occasion: `essai-fini:${FIN.toISOString()}`, a: 'admins',
      valeurs: { formule: 'Pro', lien_offre: 'https://console.exemple/offre' },
    }]);
    expect(cap.alertes).toEqual([expect.stringContaining('revenu en Free')]);
    expect(await balayerEssais(d)).toMatchObject({ fins: 0, rappels: 0 });
    expect(cap.emis).toHaveLength(1);
  });

  it('🔴 un espace qui vient de payer (ou couvert par une offre posée) ne reçoit jamais « retour en Free »', async () => {
    const { d, cap } = monter({ fins: [{ tenantId: T1, formule: 'pro', finLe: FIN }, { tenantId: T2, formule: 'solo', finLe: FIN }], offres: { [T1]: 'pro', [T2]: 'business' } });
    expect(await balayerEssais(d)).toMatchObject({ fins: 2, rappels: 0 });
    expect(cap.emis).toEqual([]);
    expect(cap.alertes).toEqual([]);
  });

  it('🔴 un essai Pro qui avait pris la ligne de crédit : l’alerte dit que l’API lui applique la fin de droit ; un essai Solo n’en parle jamais', async () => {
    const pro = monter({ fins: [{ tenantId: T1, formule: 'pro', finLe: FIN }], options: [T1] });
    await balayerEssais(pro.d);
    // Le worker n'a pas Stripe : il prévient, l'API résilie (`finirLesOptionsDesEssais`, 2026-12-18).
    expect(pro.cap.alertes).toEqual([expect.stringContaining('ligne de crédit : l’API lui applique la fin de droit')]);
    const solo = monter({ fins: [{ tenantId: T1, formule: 'solo', finLe: FIN }], options: [T1] });
    await balayerEssais(solo.d);
    expect(solo.cap.alertes[0]).not.toContain('ligne de crédit');
  });

  it('le rappel de J-2 : la formule, la fin, le lien de la page Offre, une fois par essai', async () => {
    const { d, cap } = monter({ rappels: [{ tenantId: T1, formule: 'solo', finLe: FIN }] });
    expect(await balayerEssais(d)).toMatchObject({ fins: 0, rappels: 1 });
    expect(cap.emis).toEqual([{
      cle: 'essai_rappel', tenantId: T1, occasion: `essai-rappel:${FIN.toISOString()}`, a: 'admins',
      valeurs: { formule: 'Solo', date_fin_essai: FIN.toISOString(), lien_offre: 'https://console.exemple/offre' },
    }]);
  });

  it('un passage s’arrête à son plafond : le reste attend le suivant', async () => {
    const beaucoup = Array.from({ length: 5 }, (_, i) => ({ tenantId: `t${i}`, formule: 'pro' as const, finLe: FIN }));
    const { d } = monter({ fins: beaucoup });
    expect(await balayerEssais(d, 3)).toMatchObject({ fins: 3, rappels: 0 });
    expect(await balayerEssais(d, 3)).toMatchObject({ fins: 2, rappels: 0 });
  });
});
