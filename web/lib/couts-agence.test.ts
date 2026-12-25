import { describe, expect, it } from 'vitest';
import { filtreParMot, parClient, periodesToutes, titreCout, totauxDesCouts } from './couts-agence';
import type { LigneCoutAgence } from './partage/couts-agence';

const fr = (f: string) => f;
const en = (_f: string, e: string) => e;
const MARIE = { id: 'm', nom: 'Boutique Marie' };
const MARIA = { id: 'a', nom: 'Café Maria' };
const cout = (client: LigneCoutAgence['client'], famille: LigneCoutAgence['famille'], poste: string, microEur: number): LigneCoutAgence => ({ client, famille, poste, microEur });
const nom = (c: LigneCoutAgence['client']) => c?.nom ?? 'Agence Paul';

describe('la recherche dans les coûts d’une agence', () => {
  it('🔴 « ia » garde l’IA, jamais « Maria » ; un accent, une majuscule ou un début de mot suffisent', () => {
    const garde = (mot: string, ...ligne: [string, ...string[]]) => filtreParMot(mot, ['Boutique Marie', 'Café Maria'])(...ligne);
    expect(garde('ia', 'Boutique Marie', 'Agents IA')).toBe(true);
    expect(garde('ia', 'Café Maria', 'Formule Solo')).toBe(false);
    expect(garde('CAFE', 'Café Maria', 'Formule Solo')).toBe(true);
    expect(garde('trad', 'Café Maria', 'Traduction des conversations (IA)')).toBe(true);
    expect(garde('maria solo', 'Café Maria', 'Formule Solo')).toBe(true);
    expect(garde('maria pro', 'Café Maria', 'Formule Solo')).toBe(false);
    expect(garde('  ', 'Café Maria')).toBe(true);
  });

  it('🔴 le nom exact d’un client ne garde que lui, même quand la formule d’un autre porte le même mot', () => {
    const garde = filtreParMot('boutique solo', ['Boutique Solo', 'Boutique Marie']);
    expect(garde('Boutique Solo', 'Formule Pro')).toBe(true);
    expect(garde('Boutique Marie', 'Formule Solo')).toBe(false);
  });

  it('chaque dépense a son nom, dans les deux langues ; une nature inconnue reste de l’IA', () => {
    const dit = (famille: LigneCoutAgence['famille'], poste: string, t: typeof en = fr) => titreCout({ famille, poste }, t);
    expect([dit('mois', 'solo'), dit('mois', 'pro', en), dit('mois', 'ligne'), dit('mois', 'support')]).toEqual(['Formule Solo', 'Pro plan', 'Ligne de crédit', 'Support prioritaire']);
    expect([dit('ia', 'agent'), dit('ia', 'traduction'), dit('ia', 'neuve')]).toEqual(['Agents IA', 'Traduction des conversations (IA)', 'Autres (IA)']);
    expect(dit('messages', 'messages')).toBe('Messages WhatsApp (ligne de crédit)');
  });

  it('🔴 le client le plus coûteux d’abord, l’agence en dernier ; chez chacun le mois, puis l’IA ; les totaux additionnent tout', () => {
    const lignes = [
      cout(null, 'mois', 'support', 100_000_000), cout(MARIE, 'ia', 'traduction', 4_000), cout(MARIE, 'ia', 'agent', 2_310_000), cout(MARIE, 'mois', 'solo', 15_000_000),
      cout(MARIA, 'mois', 'pro', 30_000_000), cout(MARIA, 'messages', 'messages', 90_000),
    ];
    expect(parClient(lignes, nom).map((g) => [g.nom, g.microEur, g.lignes.map((l) => l.poste)])).toEqual([
      ['Café Maria', 30_090_000, ['pro', 'messages']], ['Boutique Marie', 17_314_000, ['solo', 'agent', 'traduction']], ['Agence Paul', 100_000_000, ['support']],
    ]);
    expect(totauxDesCouts(lignes)).toEqual({ mois: 145_000_000, ia: 2_314_000, messages: 90_000, total: 147_404_000 });
  });

  it('les périodes en un clic : le mois dernier passe l’année, et février finit à sa date', () => {
    expect(periodesToutes('2027-01-08')).toEqual({
      mois: { du: '2027-01-01', au: '2027-01-08' }, dernier: { du: '2026-12-01', au: '2026-12-31' }, annee: { du: '2027-01-01', au: '2027-01-08' }, tout: { du: '', au: '' },
    });
    expect(periodesToutes('2028-03-31').dernier).toEqual({ du: '2028-02-01', au: '2028-02-29' });
  });
});
