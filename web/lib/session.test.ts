import { describe, it, expect } from 'vitest';
import { FONCTIONS_OFFRE } from './offre';
import { arriveeDUnNouvelEspace, offreVoulue, pageDArrivee } from './session';

describe('pageDArrivee', () => {
  it('l’admin va sur l’accueil', () => {
    expect(pageDArrivee('admin')).toBe('/accueil');
  });

  it('🔴 tout ce qui n’est PAS admin va sur l’inbox, y compris un rôle qui n’existait pas encore', () => {
    // Écrite à l'envers (« agent -> inbox, sinon accueil »), la règle envoyait le manager sur un écran
    // qu'AppShell lui refuse aussitôt : un aller-retour visible, puis l'inbox. Elle doit suivre la barrière
    // serveur, qui n'ouvre rien à ce qui n'est pas admin.
    expect(pageDArrivee('agent')).toBe('/inbox');
    expect(pageDArrivee('manager')).toBe('/inbox');
    expect(pageDArrivee('superviseur')).toBe('/inbox');
    expect(pageDArrivee('')).toBe('/inbox');
  });
});

describe('arriveeDUnNouvelEspace et offreVoulue (la fin Pro du guide du numéro, 2026-10-27)', () => {
  it('🔴 un espace neuf prend le tunnel de la Free, sauf venu du choix du Pro : la souscription du Pro, dans le tunnel (lot 3b)', () => {
    expect(arriveeDUnNouvelEspace(null)).toBe('/connecter-whatsapp?suite=demarrer');
    expect(arriveeDUnNouvelEspace('pro')).toBe('/offre?fonction=console&suite=demarrer');
    // La page de l'offre ne montre son bandeau qu'à une fonction qu'elle connaît : la destination en nomme une.
    const fonction = new URLSearchParams(arriveeDUnNouvelEspace('pro').split('?')[1]).get('fonction');
    expect(FONCTIONS_OFFRE as readonly string[]).toContain(fonction);
  });

  it('🔴 venu de la page des agences, l’abonnement d’agence (0380)', () => {
    expect(arriveeDUnNouvelEspace('agence')).toBe('/agence');
  });

  it('seules « pro » et « agence » comptent dans ?offre=, où qu’elles soient dans l’adresse', () => {
    expect(offreVoulue('?offre=pro')).toBe('pro');
    expect(offreVoulue('?lang=en&offre=pro')).toBe('pro');
    expect(offreVoulue('?offre=agence&lang=en')).toBe('agence');
    for (const autre of ['', '?offre=', '?offre=free', '?offre=PRO', '?offre=/agence']) expect(offreVoulue(autre), autre).toBeNull();
  });
});
