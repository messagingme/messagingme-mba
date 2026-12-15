import { describe, it, expect } from 'vitest';
import { creerAlertesBudgetMeta, ESPACEMENT_ALERTE_ATTEINT_MS } from '../src/budget-meta/alertes';
import { CATALOGUE } from '../src/emails-produit/catalogue';

/**
 * LES E-MAILS DU BUDGET MENSUEL DES MESSAGES WHATSAPP (plan docs/superpowers/plans/2026-12-15-budget-messages-meta.md,
 * lot 2) : 80 % du budget atteints, puis un message refusé. Une fois par mois ET par montant de budget chacun (relever le
 * budget réarme les deux alertes) : le dédoublonnage est la réservation de l'occasion en base (`emettre`), ici l'occasion
 * choisie.
 */
type Emis = { cle: string; occasion: string; a: string; valeurs: Record<string, string> };

function monter(o: { echoue?: boolean } = {}) {
  const emis: Emis[] = [];
  let maintenant = new Date('2026-12-15T12:00:00Z');
  const a = creerAlertesBudgetMeta({
    emettre: async (e) => {
      if (o.echoue) throw new Error('base indisponible');
      emis.push({ cle: e.cle, occasion: e.occasion, a: e.a as string, valeurs: e.valeurs as Record<string, string> });
      return 'reserve' as never;
    },
    now: () => maintenant,
  });
  return { a, emis, avancer: (ms: number) => { maintenant = new Date(maintenant.getTime() + ms); } };
}

describe('les e-mails du budget mensuel des messages WhatsApp', () => {
  it('le seuil de 80 % : aux admins, une occasion par mois et par montant de budget', async () => {
    const { a, emis } = monter();
    await a.surSeuil('t1', '2026-12', 5_000_000);
    expect(emis).toEqual([{ cle: 'budget_messages_seuil', occasion: 'seuil:2026-12:5000000', a: 'admins', valeurs: { budget: '5000000' } }]);
  });

  it('le budget atteint : aux admins, une occasion par mois et par montant ; un budget relevé réarme l’alerte', async () => {
    const { a, emis, avancer } = monter();
    await a.surAtteint('t1', '2026-12', 5_000_000);
    avancer(ESPACEMENT_ALERTE_ATTEINT_MS);
    await a.surAtteint('t1', '2026-12', 8_000_000);
    expect(emis.map((e) => e.occasion)).toEqual(['atteint:2026-12:5000000', 'atteint:2026-12:8000000']);
    expect(emis[0]).toMatchObject({ cle: 'budget_messages_atteint', a: 'admins', valeurs: { budget: '5000000' } });
  });

  it('🔴 un refus par envoi ne tente l’e-mail qu’une fois par espacement et par espace', async () => {
    const { a, emis, avancer } = monter();
    await a.surAtteint('t1', '2026-12', 5_000_000);
    await a.surAtteint('t1', '2026-12', 5_000_000);
    await a.surAtteint('t2', '2026-12', 5_000_000);
    expect(emis).toHaveLength(2);
    avancer(ESPACEMENT_ALERTE_ATTEINT_MS);
    await a.surAtteint('t1', '2026-12', 5_000_000);
    expect(emis).toHaveLength(3);
  });

  it('une panne de l’émetteur ne lève jamais : l’envoi qui l’a déclenchée n’en dépend pas', async () => {
    const { a } = monter({ echoue: true });
    await expect(a.surSeuil('t1', '2026-12', 5_000_000)).resolves.toBeUndefined();
    await expect(a.surAtteint('t1', '2026-12', 5_000_000)).resolves.toBeUndefined();
  });

  it('les deux modèles sont au catalogue, en deux langues, avec le budget en euros', () => {
    for (const cle of ['budget_messages_seuil', 'budget_messages_atteint']) {
      const m = CATALOGUE.find((x) => x.cle === cle);
      expect(m, cle).toBeDefined();
      expect((m!.variables as Readonly<Record<string, { forme: string }>>).budget?.forme).toBe('euros');
      expect(m!.textes.fr.corps).toContain('{{budget}}');
      expect(m!.textes.en.corps).toContain('{{budget}}');
      expect(m!.textes.fr.corps).toContain('HT');
    }
  });
});
