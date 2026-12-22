import type { ReglagesPage } from '../../lib/partage/proposition';

/**
 * UNE PROPOSITION INVENTÉE, la même dans `/ops` (`ops-propositions.spec.ts`) et chez le client (`page-devis.spec.ts`) :
 * les deux écrans doivent en tirer le même total. 🔴 Dépôt public : ni vrai prix, ni vraie entreprise.
 */
export const REGLAGES: ReglagesPage = {
  format: 1,
  calendrier: { dureeTotale: 4, miseEnPlace: 1, debut: '2031-03' },
  miseEnPlace: {
    cartes: [{ titre: 'Cadrage', points: ['Réunion de lancement', 'Atelier chez {entreprise}'] }],
    prixJourneeMicroEur: 1_000_000_000, joursParSemaine: 1, options: [], formation: null,
  },
  licence: {
    prixMensuelMicroEur: 300_000_000, utilisateursInclus: 5, prixUtilisateurMicroEur: 30_000_000, conversationsIncluses: 10_000, tranche: 5000,
    prixTrancheMicroEur: 50_000_000, heuresCsmIncluses: 2, prixHeureCsmMicroEur: 90_000_000, jetonsInclusMicroEur: 20_000_000, jetonsParTrancheMicroEur: 10_000_000,
  },
  messages: { prixMarketingMicroEur: 100_000, prixUtilityMicroEur: 50_000, prixServiceMicroEur: 20_000, gratuitsParMois: 1000 },
  cas: [{
    id: 'promo', nom: 'Promotions', description: '', destinataires: 'clients', categorie: 'marketing', periode: 'an',
    volumeAnnuel: 12_000, delivrance: 90, reponse: 10, echanges: 2,
  }],
  documentsRssi: true,
};

/** 1 mois de mise en place : 4 jours à 1 000 €. 3 mois de licence à 300 €. 3 000 envois, 2 700 délivrés à 0,10 €. */
export const TOTAL = '5 170,00 €';
