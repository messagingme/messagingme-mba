import { describe, it, expect } from 'vitest';
import { lireEtatWoo } from './api-woocommerce';

/**
 * La lecture de l'état WooCommerce par la console (lot 1, tâche 7) : une réponse inattendue (un proxy qui rend `{}`, une API
 * plus ancienne que l'écran) se lit « aucune boutique », jamais comme une panne du rendu.
 */
describe('lireEtatWoo', () => {
  it('lit la boutique branchée, la demande et l’attestation, champ par champ', () => {
    expect(lireEtatWoo({
      branchable: true,
      boutique: { adresse: 'https://boutique.exemple.fr', nom: 'Boutique', etat: 'connectee', brancheeLe: '2026-12-05T10:00:00.000Z', webhooksOk: true, cles: 'jamais lue' },
      demande: { adresse: 'https://boutique.exemple.fr', enCours: false, echec: null },
      attestation: { coche: true, email: 'admin@exemple.fr', le: '2026-12-05T10:01:00.000Z' },
    })).toEqual({
      branchable: true,
      boutique: { adresse: 'https://boutique.exemple.fr', nom: 'Boutique', etat: 'connectee', brancheeLe: '2026-12-05T10:00:00.000Z', webhooksOk: true },
      demande: { adresse: 'https://boutique.exemple.fr', enCours: false, echec: null },
      attestation: { coche: true, email: 'admin@exemple.fr', le: '2026-12-05T10:01:00.000Z', adresse: null },
      lignes: [],
    });
  });

  it('lot 2 : les lignes des automations, une ligne inconnue ou mal formée écartée', () => {
    const e = lireEtatWoo({ lignes: [
      { evenement: 'commande_payee', actif: true, workflowId: 'wf1', modele: 'wc_x', etatChezMeta: 'APPROVED', versionProgrammee: false,
        apercu: { corps: 'Bonjour {{1}}', pied: null, exemples: ['Camille'], enValidation: false } },
      { evenement: 'order_paid', actif: true, workflowId: 'wf2' },
      { evenement: 'commande_expediee', actif: 'oui', workflowId: 'wf3' },
    ] });
    expect(e.lignes).toEqual([{
      evenement: 'commande_payee', actif: true, workflowId: 'wf1', modele: 'wc_x', etatChezMeta: 'APPROVED', versionProgrammee: false,
      apercu: { corps: 'Bonjour {{1}}', pied: null, exemples: ['Camille'], enValidation: false },
    }]);
  });

  it('une réponse vide ou inattendue se lit « rien de branché, rien en cours »', () => {
    const vide = { branchable: false, boutique: null, demande: null, attestation: null, lignes: [] };
    expect(lireEtatWoo({})).toEqual(vide);
    expect(lireEtatWoo(null)).toEqual(vide);
    expect(lireEtatWoo([])).toEqual(vide);
    expect(lireEtatWoo({ branchable: 'oui', boutique: { nom: 'sans adresse' }, demande: { enCours: true }, attestation: { coche: 'oui' } })).toEqual(vide);
  });

  it('un état inconnu de la boutique se lit « coupée », jamais « branchée »', () => {
    expect(lireEtatWoo({ boutique: { adresse: 'https://b.fr', etat: 'autre' } }).boutique?.etat).toBe('coupee');
  });
});
