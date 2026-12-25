import { describe, expect, it } from 'vitest';
import type { ClientAgence } from './api/clients';
import { etatClient, ligneMuette } from './etat-client';

const client = (o: { numero?: 'relie' | 'delie' | 'coupe' | null; ia?: ClientAgence['ia']['mode']; reste?: number; ligne?: ClientAgence['ligne']; solde?: number; sansCredit?: boolean } = {}): ClientAgence => ({
  id: 'c', code: 'c', nom: 'C', formule: 'solo', creditMessagesMicroEur: o.solde ?? 0, utilisateurs: 1, sansCredit: o.sansCredit ?? false, ...(o.ligne ? { ligne: o.ligne } : {}),
  numero: o.numero === null ? null : { numero: '+33 6 00 00 00 01', etat: o.numero ?? 'relie', statutMeta: null },
  ia: { mode: o.ia ?? 'aucune', donneMicroEur: 5, resteMicroEur: o.reste ?? 5, coutDuMoisMicroEur: 0 },
});

describe('où en est un client d’agence', () => {
  it('🔴 un numéro coupé ou délié passe avant tout le reste, un numéro jamais relié n’est pas une panne', () => {
    expect(etatClient(client({ numero: 'coupe', ia: 'budget', reste: 0 }), true)).toBe('coupe');
    expect(etatClient(client({ numero: 'delie', ia: 'illimite' }), true)).toBe('delie');
    expect(etatClient(client({ numero: null, ia: 'budget', reste: 0 }), true)).toBe('a_connecter');
  });

  it('🔴 l’IA arrêtée : son budget épuisé, ou le crédit de l’agence vide ; jamais chez un client sans IA', () => {
    expect(etatClient(client({ ia: 'budget', reste: 0 }), false)).toBe('ia');
    expect(etatClient(client({ ia: 'illimite' }), true)).toBe('ia');
    expect(etatClient(client({ ia: 'illimite' }), false)).toBe('en_service');
    expect(etatClient(client({ ia: 'budget' }), false)).toBe('en_service');
    expect(etatClient(client(), true)).toBe('en_service');
  });

  it('🔴 le crédit de l’agence ne paie plus sa formule : cela passe avant son IA, après une panne de son numéro ou de ses messages', () => {
    expect(etatClient(client({ sansCredit: true, ia: 'budget', reste: 0 }), true)).toBe('credit');
    expect(etatClient(client({ sansCredit: true, numero: 'coupe' }), false)).toBe('coupe');
    const ligne = { etat: 'prise', jusquAu: null, numeroDessus: true, sansCredit: true } as const;
    expect([ligneMuette(client({ ligne, solde: 5 })), etatClient(client({ ligne, solde: 5, sansCredit: true }), false)]).toEqual(['finie', 'messages']);
  });

  it('🔴 la ligne de crédit vide ou finie : plus aucun message ne part ; jamais chez un client qui paie avec sa carte', () => {
    const ligne = (etat: 'prise' | 'arretee' | null, numeroDessus = true) => ({ etat, jusquAu: null, numeroDessus });
    expect(ligneMuette(client({ ligne: ligne('prise') }))).toBe('vide');
    expect(ligneMuette(client({ ligne: ligne('arretee') }))).toBe('vide');
    expect(ligneMuette(client({ ligne: ligne(null), solde: 5 }))).toBe('finie');
    expect(ligneMuette(client({ ligne: ligne('prise'), solde: 5 }))).toBeNull();
    for (const c of [client(), client({ ligne: ligne(null, false) }), client({ ligne: ligne('prise', false) }), client({ ligne: ligne('prise'), numero: null })]) expect(ligneMuette(c)).toBeNull();
    expect(etatClient(client({ ligne: ligne('prise'), ia: 'budget', reste: 0 }), true)).toBe('messages');
  });
});
