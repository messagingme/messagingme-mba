import { describe, it, expect } from 'vitest';
import { poserLangueAffichee } from './locale';
import { agenceDuMarchand, nomSousLeWidget, constatDuRefus, estAccesSuspendu, lireRefusOffre, lireSiegeRequis, lireVueOffre, offreQuiOuvre, phraseFormulePro, phraseInclusDans, phraseSansAdresse, raisonAttenteOption, FONCTIONS_OFFRE, essaiEnCours, essaiOffert, jourDeFin, essaiTermine, essaiTerminePour, essaiTermineRecent } from './offre';

describe('raisonAttenteOption : pourquoi l’option Ligne de crédit attend, dit pareil par l’onglet et la carte', () => {
  const fr = (f: string): string => f;
  it('🔴 un Business en essai attend sa confirmation, dans les mots du refus du serveur (lot 3v)', () => {
    expect(raisonAttenteOption('business', 'essai', fr)).toBe('L’option Ligne de crédit s’ouvre quand votre formule Business est confirmée.');
  });
  it('🔴 un Pro en retard de paiement : le refus du serveur, sans « premier » ni « essai » (jaune 7 de la relecture du lot A5)', () => {
    const r = raisonAttenteOption('pro', 'en_retard', fr);
    expect(r).toMatch(/^Le paiement de votre formule Pro est en retard : réglez-le, puis prenez l’option\./);
    expect(r).not.toMatch(/premier|essai/);
  });
  it('🔴 un Pro qui attend est en retard, même quand la vue de l’offre dit encore un autre statut (jaune 3 de la relecture du lot 3v)', () => {
    for (const statut of [undefined, 'actif', 'essai', 'resiliation_programmee'] as const) {
      expect(raisonAttenteOption('pro', statut, fr), String(statut)).toMatch(/^Le paiement de votre formule Pro est en retard/);
    }
    expect(raisonAttenteOption(undefined, undefined, fr)).toBe('L’option s’ouvre avec le premier paiement de votre formule.');
  });
});

describe('phraseFormulePro : la formule et son prix, dits comme l’abonnement les dit', () => {
  const fr = (f: string): string => f;
  const en = (_f: string, e: string): string => e;
  it('le mois et l’an, dans la devise de l’espace, les centimes seulement s’il y en a ; sans prix, la formule seule', () => {
    expect(phraseFormulePro('mois', 4900, 'eur', fr)).toBe('Mensuel, 49\u00a0€ HT par mois');
    expect(phraseFormulePro('an', 49_050, 'eur', fr)).toBe('Annuel, 490,50\u00a0€ HT par an');
    expect(phraseFormulePro('mois', null, 'eur', fr)).toBe('Mensuel');
    poserLangueAffichee('en', null);
    expect(phraseFormulePro('an', 49_000, 'eur', en)).toBe('Yearly, €490 excl. VAT a year');
    expect(phraseFormulePro('mois', 299_000, 'try', en)).toBe('Monthly, ₺2,990 excl. VAT a month');
    poserLangueAffichee('fr', null);
  });
});

/**
 * L'OFFRE CÔTÉ CONSOLE (lot 6, tâche 7) : la réponse du serveur vérifiée, et la règle qui protège un client d'une panne :
 * une réponse illisible veut dire « offre inconnue », donc tout reste ouvert (`null`), jamais tout grisé.
 */
const limites = (contacts: number | null) => ({
  utilisateurs: 1, admins: 1, contacts, envoisModelesMois: 1000, automations: 10, suppressionsJour: 10, adressesWebhook: 1,
  journalWebhooksJours: 3, conservationJours: 30, commissionPct: 50, badge: true, numeroInclus: false,
});
// Le Pro resserré (spec offres v2, livraison 5) : sans l'analyse, les publicités ni les chaînes.
const PRO = ['inbox', 'scenarios', 'statistiques', 'agent_meta', 'aide', 'assistants', 'email'];
const BASE = {
  offre: 'free', fonctions: [], limites: limites(100),
  usage: { envoisModelesMois: 250, contacts: 42, automations: 3, membres: 1 },
  grille: {
    free: { fonctions: [], limites: limites(100) },
    pro: { fonctions: PRO, limites: limites(null) },
    entreprise: { fonctions: [...FONCTIONS_OFFRE], limites: limites(null) },
  },
  upgradeUrl: 'https://console.test/offre',
};

describe('le Live Chat (2026-12-24) : la clé qui ouvre sa carte de l’Accueil, son entrée de la barre et les formulaires sans WhatsApp', () => {
  it('🔴 permis seulement quand l’API dit `true` ; absent, ou autre chose : la console d’avant', () => {
    expect(lireVueOffre({ ...BASE, chatDuSite: true })).toMatchObject({ chatDuSite: true });
    for (const autre of [undefined, false, 'true', 1, null]) expect(lireVueOffre({ ...BASE, chatDuSite: autre }), String(autre)).not.toHaveProperty('chatDuSite');
  });
});

describe('🔴 l’espace d’un marchand (0367) : aucun prix, aucune offre à vendre, « voyez avec » son agence', () => {
  const PRIX = {
    prixPro: { moisCentimes: 4900, anCentimes: 49000 }, prixSolo: { moisCentimes: 1500, anCentimes: 15000 }, prixSiege: { moisCentimes: 1000, anCentimes: 10000 },
    essai: { jours: 14, possible: true, finLe: null }, prixPackContacts: { moisCentimes: 1000, anCentimes: 10000 }, prixBusiness: { moisCentimes: 14900, siegeMoisCentimes: 1500 }, ongletCreditWhatsapp: true,
  };
  const prix = (v: ReturnType<typeof lireVueOffre>) => [v!.prixPro, v!.prixSolo, v!.prixSiege, v!.prixPackContacts, v!.prixBusiness, v!.ongletCreditWhatsapp];
  const fr = (f: string): string => f;

  it('un client direct garde ses prix : sans eux, le test ne dirait rien', () => {
    for (const agence of [undefined, null, 'x', { role: 'marchand' }]) {
      const v = lireVueOffre({ ...BASE, ...PRIX, agence })!;
      expect(v.agence).toBeNull();
      expect(prix(v).every((p) => p !== null && p !== false)).toBe(true);
      expect(phraseInclusDans(v, 'inbox', fr)).toBe('Inclus dans l’offre Pro.');
    }
  });

  it('chez un marchand, tous disparaissent, et chaque fonction fermée renvoie à son agence', () => {
    const v = lireVueOffre({ ...BASE, ...PRIX, agence: { role: 'marchand', nom: 'Agence Paul' } })!;
    expect(prix(v)).toEqual([null, null, null, null, null, false]);
    expect(agenceDuMarchand(v)).toBe('Agence Paul');
    // Sous ses widgets : aucun nom, ou celui de l'agence quand elle en a pris l'option. Jamais le nôtre.
    expect(nomSousLeWidget(v)).toBeNull();
    expect(nomSousLeWidget(lireVueOffre({ ...BASE, agence: { role: 'marchand', nom: 'Agence Paul', nomSousLeWidget: 'Paul & Co' } }))).toBe('Paul & Co');
    expect(nomSousLeWidget(lireVueOffre(BASE))).toBe('Messaging Me');
    expect(offreQuiOuvre(v, 'inbox')).toBeNull();
    expect(phraseInclusDans(v, 'inbox', fr)).toBe('Pas dans votre formule. Voyez avec Agence Paul.');
  });

  it('l’espace d’une agence n’achète aucune formule : ni Pro ni Solo à vendre, le Business et sa ligne de crédit restent', () => {
    const v = lireVueOffre({ ...BASE, ...PRIX, agence: { role: 'agence' } })!;
    // Une API plus ancienne ne dit pas la suspension.
    expect(v.agence).toEqual({ role: 'agence', suspendue: false });
    expect(lireVueOffre({ ...BASE, agence: { role: 'agence', suspendue: true } })!.agence).toEqual({ role: 'agence', suspendue: true });
    expect(prix(v)).toEqual([null, null, null, null, { moisCentimes: 14900, siegeMoisCentimes: 1500 }, true]);
    expect(v.essai).toBeNull();
    expect(lireVueOffre({ ...BASE, ...PRIX })!.essai).not.toBeNull();
    expect(agenceDuMarchand(v)).toBeNull();
  });
});

describe('lireVueOffre', () => {
  it('l’essai du Pro (spec offres v2) : lu quand l’API le porte ; absent ou illisible, null, et la vue reste lisible', () => {
    // Une API d'avant l'essai sans carte (2026-12-17) ne porte ni `joursSolo` ni `formule` : la console n'offre alors pas l'essai du Solo.
    expect(lireVueOffre({ ...BASE, essai: { jours: 14, possible: true, finLe: null } })!.essai).toEqual({ jours: 14, possible: true, finLe: null, formule: null });
    expect(lireVueOffre({ ...BASE, essai: { jours: 14, joursSolo: 7, possible: false, finLe: '2026-12-24T09:00:00.000Z', formule: 'solo' } })!.essai)
      .toEqual({ jours: 14, joursSolo: 7, possible: false, finLe: '2026-12-24T09:00:00.000Z', formule: 'solo' });
    expect(lireVueOffre({ ...BASE, essai: { jours: 14, joursSolo: 'sept', possible: true, finLe: null, formule: 'entreprise' } })!.essai).toEqual({ jours: 14, possible: true, finLe: null, formule: null });
    expect(lireVueOffre({ ...BASE, essai: { jours: 14, possible: false, finLe: '2026-11-02T09:00:00.000Z' } })!.essai!.finLe).toBe('2026-11-02T09:00:00.000Z');
    for (const essai of [undefined, null, { jours: '14', possible: true, finLe: null }, { jours: 14, possible: 'oui', finLe: null }, { jours: 14, possible: true, finLe: 3 }]) {
      const v = lireVueOffre({ ...BASE, essai });
      expect(v, JSON.stringify(essai)).not.toBeNull();
      expect(v!.essai).toBeNull();
    }
  });


  it('🔴 les contacts au-delà de la limite (2026-10-26) : lus quand l’API les porte ; absents ou illisibles, 0, et la vue reste lisible', () => {
    expect(lireVueOffre({ ...BASE, contactsEnTrop: 2900 })!.contactsEnTrop).toBe(2900);
    // La console est publiée avant l'API : une API qui ne le porte pas encore ne doit ni casser la vue, ni rien annoncer.
    for (const v of [undefined, null, '2900', -1, 2.5]) {
      const vue = lireVueOffre({ ...BASE, contactsEnTrop: v });
      expect(vue, JSON.stringify(v)).not.toBeNull();
      expect(vue!.contactsEnTrop).toBe(0);
    }
  });

  it('lit le quota de stockage de la médiathèque quand l’API le porte', () => {
    const v = lireVueOffre({ ...BASE, limites: { ...limites(100), stockageOctets: 0 } });
    expect(v!.limites.stockageOctets).toBe(0);
  });

  it('lit le plafond de clés d’API quand l’API le porte, sans limite compris (spec offres v2)', () => {
    expect(lireVueOffre({ ...BASE, limites: { ...limites(100), clesApi: 2 } })!.limites.clesApi).toBe(2);
    expect(lireVueOffre({ ...BASE, limites: { ...limites(100), clesApi: null } })!.limites.clesApi).toBeNull();
  });

  it('🔴 un plafond de clés absent ou illisible ne rend pas la vue illisible : la ligne est seulement inconnue', () => {
    expect(lireVueOffre(BASE)!.limites.clesApi).toBeUndefined();
    const v = lireVueOffre({ ...BASE, limites: { ...limites(100), clesApi: 'deux' } });
    expect(v).not.toBeNull();
    expect(v!.limites.clesApi).toBeUndefined();
  });

  it('🔴 une API qui ne porte pas encore le quota de stockage se lit quand même : la console est publiée avant l’API', () => {
    const v = lireVueOffre(BASE);
    expect(v).not.toBeNull();
    expect(v!.limites.stockageOctets).toBeUndefined();
  });

  it('🔴 une API qui ne connaît pas encore la fonction console : la console reste ouverte (elle est publiée avant l’API)', () => {
    const sansConsole = FONCTIONS_OFFRE.filter((f) => f !== 'console');
    const v = lireVueOffre({ ...BASE, grille: { ...BASE.grille, entreprise: { fonctions: sansConsole, limites: limites(null) } } });
    expect(v!.fonctions.has('console')).toBe(true);
    expect(v!.grille.free.fonctions.has('console')).toBe(true);
  });

  it('🔴 relecture de B : une API d’avant le Business (aucune offre ne porte widget_personnalise) laisse l’apparence ouverte', () => {
    // Sinon la console, publiée avant l’API, grise l’apparence d’une Entreprise et l’effacerait au premier enregistrement.
    const sansWidget = FONCTIONS_OFFRE.filter((f) => f !== 'widget_personnalise');
    const v = lireVueOffre({ ...BASE, grille: { ...BASE.grille, entreprise: { fonctions: sansWidget, limites: limites(null) } } });
    expect(v!.fonctions.has('widget_personnalise')).toBe(true);
  });

  it('🔴 spec Business, lot 2 : une API d’avant la scission de `crm` garde HubSpot et l’analyse avancée à l’Entreprise, et à elle seule', () => {
    // Sinon la console, publiée avant l’API, ferme HubSpot à une Entreprise le temps du déploiement.
    const avant = FONCTIONS_OFFRE.filter((f) => f !== 'hubspot' && f !== 'analyse_avancee');
    const v = lireVueOffre({ ...BASE, offre: 'entreprise', fonctions: avant, grille: { ...BASE.grille, entreprise: { fonctions: avant, limites: limites(null) } } })!;
    for (const f of ['hubspot', 'analyse_avancee'] as const) {
      expect(v.fonctions.has(f), f).toBe(true);
      expect(v.grille.entreprise.fonctions.has(f), f).toBe(true);
      expect(v.grille.pro.fonctions.has(f), f).toBe(false);
    }
    // Une API d’après la scission : un `crm` sans `hubspot` ne l’ouvre plus.
    const apres = lireVueOffre({ ...BASE, fonctions: ['crm'], grille: { ...BASE.grille, entreprise: { fonctions: [...FONCTIONS_OFFRE], limites: limites(null) } } })!;
    expect(apres.fonctions.has('hubspot')).toBe(false);
  });

  it('🔴 spec Business, lot 2 : une API d’avant la fonction `tableaux` garde « Mes tableaux » à l’Entreprise, et à elle seule', () => {
    const avant = FONCTIONS_OFFRE.filter((f) => f !== 'tableaux');
    const v = lireVueOffre({ ...BASE, offre: 'entreprise', fonctions: avant, grille: { ...BASE.grille, entreprise: { fonctions: avant, limites: limites(null) } } })!;
    expect([v.fonctions, v.grille.entreprise.fonctions, v.grille.pro.fonctions].map((f) => f.has('tableaux'))).toEqual([true, true, false]);
    expect(v.limites.tableaux).toBeUndefined();
    // Une API d’après : le Performance Lab n’ouvre plus les tableaux, et la limite du Business se lit.
    const apres = lireVueOffre({ ...BASE, fonctions: ['performance_lab'], limites: { ...limites(null), tableaux: 4 } })!;
    expect(apres.fonctions.has('tableaux')).toBe(false);
    expect(apres.limites.tableaux).toBe(4);
  });

  it('une API qui connaît la fonction console : la Free ne l’a pas, le Pro et l’Entreprise l’ont', () => {
    const v = lireVueOffre({ ...BASE, grille: { ...BASE.grille, pro: { fonctions: [...PRO, 'console'], limites: limites(null) } } });
    expect(v!.fonctions.has('console')).toBe(false);
    expect(v!.grille.pro.fonctions.has('console')).toBe(true);
    expect(v!.grille.entreprise.fonctions.has('console')).toBe(true);
  });

  it('🔴 le Solo (spec du 2026-12-16) : un espace Solo se lit, sa colonne et son prix quand il est en vente, absents sinon', () => {
    // Pas en vente : ni colonne ni prix, la vue d'aujourd'hui se lit comme avant.
    const sans = lireVueOffre(BASE)!;
    expect(sans.grille.solo).toBeUndefined();
    expect(sans.prixSolo).toBeNull();
    // En vente, et un espace Solo : il se lit (avant le lot 2, `offre: 'solo'` rendait la vue entière illisible).
    const solo = lireVueOffre({
      ...BASE, offre: 'solo', fonctions: PRO,
      grille: { ...BASE.grille, solo: { fonctions: PRO, limites: limites(250) } },
      prixSolo: { moisCentimes: 1500, anCentimes: 15000 },
      abonnement: { statut: 'actif', formule: 'solo', descenteSolo: false, periodicite: 'mois', debutLe: '2026-12-01T00:00:00Z', prochaineEcheanceLe: null, finPrevueLe: null, essaiFinLe: null, finiLe: null, finRaison: null },
    })!;
    expect(solo.offre).toBe('solo');
    expect(solo.grille.solo?.limites.contacts).toBe(250);
    expect(solo.prixSolo).toEqual({ moisCentimes: 1500, anCentimes: 15000 });
    expect(solo.abonnement?.formule).toBe('solo');
    // Une API d'avant le Solo ne dit ni la formule ni la descente : le Pro, sans descente.
    const ancien = lireVueOffre({ ...BASE, abonnement: { statut: 'actif', periodicite: 'mois', debutLe: '2026-12-01T00:00:00Z', prochaineEcheanceLe: null, finPrevueLe: null, essaiFinLe: null, finiLe: null, finRaison: null } })!;
    expect([ancien.abonnement?.formule, ancien.abonnement?.descenteSolo]).toEqual(['pro', false]);
  });

  it('lit une vue complète, fonctions en ensembles', () => {
    const v = lireVueOffre(BASE);
    expect(v).not.toBeNull();
    expect(v!.offre).toBe('free');
    expect(v!.fonctions.size).toBe(0);
    expect(v!.limites.contacts).toBe(100);
    expect(v!.usage).toEqual({ envoisModelesMois: 250, contacts: 42, automations: 3, membres: 1 });
    expect(v!.grille.pro.fonctions.has('inbox')).toBe(true);
    expect(v!.grille.pro.limites.contacts).toBeNull();
  });

  it('🔴 une API d’avant le renommage (`base`, offre et grille) se lit `free` : la console est publiée avant l’API', () => {
    const { free, ...reste } = BASE.grille;
    const v = lireVueOffre({ ...BASE, offre: 'base', grille: { ...reste, base: free } });
    expect(v?.offre).toBe('free');
    expect(v?.grille.free.limites.contacts).toBe(100);
  });

  it('🔴 une réponse illisible rend null (offre inconnue, donc tout ouvert) : le repli {} des e2e, une API ancienne', () => {
    for (const brut of [{}, null, 'x', [], { ...BASE, offre: 'or' }, { ...BASE, grille: undefined }, { ...BASE, usage: { contacts: -1 } },
      { ...BASE, limites: { ...limites(100), badge: 'oui' } }, { ...BASE, grille: { ...BASE.grille, pro: undefined } }]) {
      expect(lireVueOffre(brut), JSON.stringify(brut)).toBeNull();
    }
  });

  it('🔴 la suite du numéro fourni (lot 6, B2b) : lue quand elle est juste, absente ou illisible = rien, sans refuser la vue', () => {
    expect(lireVueOffre({ ...BASE, suiteDuNumero: { finPrevueLe: '2026-11-08T10:00:00.000Z', rendreNumero: false } })!.suiteDuNumero)
      .toEqual({ finPrevueLe: '2026-11-08T10:00:00.000Z', rendreNumero: false });
    expect(lireVueOffre({ ...BASE, suiteDuNumero: { finPrevueLe: null, rendreNumero: true } })!.suiteDuNumero)
      .toEqual({ finPrevueLe: null, rendreNumero: true });
    // Une API plus ancienne ne la porte pas ; une forme fausse ne fait rien annoncer, et la vue reste lue.
    for (const suite of [undefined, null, { finPrevueLe: 3, rendreNumero: false }, { finPrevueLe: null }]) {
      const v = lireVueOffre({ ...BASE, suiteDuNumero: suite });
      expect(v, JSON.stringify(suite)).not.toBeNull();
      expect(v!.suiteDuNumero).toBeNull();
    }
  });

  it('une fonction que la console ne connaît pas (un serveur plus récent) est ignorée, sans refuser la vue', () => {
    const v = lireVueOffre({ ...BASE, fonctions: ['inbox', 'teleportation'] });
    expect([...v!.fonctions]).toEqual(['inbox']);
  });

  it('l’offre la moins chère qui ouvre une fonction, d’après la grille du serveur', () => {
    const v = lireVueOffre(BASE)!;
    expect(offreQuiOuvre(v, 'inbox')).toBe('pro');
    expect(offreQuiOuvre(v, 'rcs')).toBe('entreprise');
  });
});

describe('lireRefusOffre', () => {
  it('lit les deux codes d’offre, et rien d’autre', () => {
    expect(lireRefusOffre({ error: 'Limite atteinte', code: 'plan_limit_reached', upgradeUrl: 'u' })).toEqual({ code: 'plan_limit_reached', phrase: 'Limite atteinte' });
    expect(lireRefusOffre({ error: 'Pas dans l’offre', code: 'plan_feature_unavailable' })).toEqual({ code: 'plan_feature_unavailable', phrase: 'Pas dans l’offre' });
    expect(lireRefusOffre({ error: 'Trop de requêtes', code: 'rate_limited' })).toBeNull();
    expect(lireRefusOffre({ code: 'plan_limit_reached' })).toBeNull();
    expect(lireRefusOffre(null)).toBeNull();
  });
});

describe('estAccesSuspendu (lot 6, B2a)', () => {
  it('🔴 le refus de la garde à un membre en trop : la page entière, pas un bandeau', () => {
    expect(estAccesSuspendu({ error: 'Limite de votre offre atteinte : 1 utilisateur.', code: 'plan_limit_reached', limite: 'utilisateurs', max: 1, acces: 'suspendu', upgradeUrl: 'u' }))
      .toEqual({ code: 'plan_limit_reached', phrase: 'Limite de votre offre atteinte : 1 utilisateur.' });
  });
  it('une invitation au-delà de la limite (même code, sans acces) n’est PAS une suspension', () => {
    expect(estAccesSuspendu({ error: 'Limite', code: 'plan_limit_reached', limite: 'utilisateurs', max: 1, upgradeUrl: 'u' })).toBeNull();
    expect(estAccesSuspendu(null)).toBeNull();
  });
});

describe('constatDuRefus', () => {
  it('🔴 chez un marchand, le refus garde son constat et perd tout ce qui vend', () => {
    const constat = 'Limite de votre offre atteinte : 5 000 contacts.';
    for (const suite of ['Passez en Pro pour la lever : https://c.test/offre', 'Ajoutez 1 000 contacts depuis la page Offre (10 € HT par mois), ou passez en Business : https://c.test/offre',
      'Supprimez des fichiers inutilisés, ou changez d’offre : https://c.test/offre']) {
      expect(constatDuRefus(`${constat} ${suite}`)).toBe(constat);
    }
    expect(constatDuRefus('Une phrase seule : https://c.test/offre')).toBe('Une phrase seule.');
  });
});

describe('phraseSansAdresse', () => {
  it('🔴 retire l’adresse finale que le serveur écrit pour l’API : le bandeau porte déjà le bouton', () => {
    expect(phraseSansAdresse('Limite de votre offre atteinte : 100 contacts. Passez en Pro pour la lever : https://console.messagingme.app/offre'))
      .toBe('Limite de votre offre atteinte : 100 contacts. Passez en Pro pour la lever.');
    expect(phraseSansAdresse('Votre offre ne comprend pas l’Inbox. Passez en Pro : https://console.messagingme.app/offre'))
      .toBe('Votre offre ne comprend pas l’Inbox. Passez en Pro.');
  });

  it('une phrase sans adresse reste telle quelle (y compris un deux-points au milieu)', () => {
    expect(phraseSansAdresse('Limite de votre offre atteinte : 100 contacts.')).toBe('Limite de votre offre atteinte : 100 contacts.');
  });
});

describe('phraseInclusDans', () => {
  const t = (fr: string) => fr;
  it('nomme l’offre la moins chère qui ouvre la fonction', () => {
    const v = lireVueOffre(BASE)!;
    expect(phraseInclusDans(v, 'inbox', t)).toBe('Inclus dans l’offre Pro.');
    expect(phraseInclusDans(v, 'crm', t)).toBe('Inclus dans l’offre Entreprise.');
  });
});

describe('les prix du Pro dans la vue (lot 6, B1)', () => {
  it('lus quand l’API les porte, en centimes HT', () => {
    expect(lireVueOffre({ ...BASE, prixPro: { moisCentimes: 4900, anCentimes: 49000 } })!.prixPro).toEqual({ moisCentimes: 4900, anCentimes: 49000 });
  });

  it('🔴 une API qui ne les porte pas encore : la vue reste lisible, prix inconnus (null)', () => {
    expect(lireVueOffre(BASE)!.prixPro).toBeNull();
    // Le Pro pas encore en vente : le serveur rend `null` (jaune 10 de la relecture de B1).
    expect(lireVueOffre({ ...BASE, prixPro: null })!.prixPro).toBeNull();
    expect(lireVueOffre({ ...BASE, prixPro: { moisCentimes: -1 } })!.prixPro).toBeNull();
  });
});

describe('les packs de contacts du Pro (2026-11-24)', () => {
  it('lus quand l’API les porte ; absents (API plus ancienne) ou illisibles, null, et la vue reste lisible', () => {
    const packs = { inclus: 1000, achetes: 2, contactsParPack: 1000, periodicite: 'mois' };
    const v = lireVueOffre({ ...BASE, packsContacts: packs, prixPackContacts: { moisCentimes: 2000, anCentimes: 24000 } })!;
    expect(v.packsContacts).toEqual(packs);
    expect(v.prixPackContacts).toEqual({ moisCentimes: 2000, anCentimes: 24000 });
    for (const p of [undefined, null, { ...packs, achetes: -1 }, { ...packs, contactsParPack: '1000' }, { ...packs, periodicite: 'semaine' }]) {
      const w = lireVueOffre({ ...BASE, packsContacts: p, prixPackContacts: { moisCentimes: 2000 } });
      expect(w, JSON.stringify(p)).not.toBeNull();
      expect([w!.packsContacts, w!.prixPackContacts]).toEqual([null, null]);
    }
  });
});

describe('les sièges du Pro (spec offres v2, livraison 7)', () => {
  it('lus quand l’API les porte ; absents ou illisibles, null, et la vue reste lisible', () => {
    const v = lireVueOffre({ ...BASE, sieges: { inclus: 3, achetes: 2, periodicite: 'an' }, prixSiege: { moisCentimes: 1500, anCentimes: 15000 } })!;
    expect(v.sieges).toEqual({ inclus: 3, achetes: 2, periodicite: 'an' });
    expect(v.prixSiege).toEqual({ moisCentimes: 1500, anCentimes: 15000 });
    for (const sieges of [undefined, null, { inclus: 3, achetes: -1, periodicite: 'mois' }, { inclus: 3, achetes: 1, periodicite: 'semaine' }]) {
      const w = lireVueOffre({ ...BASE, sieges, prixSiege: { moisCentimes: '15' } });
      expect(w, JSON.stringify(sieges)).not.toBeNull();
      expect([w!.sieges, w!.prixSiege]).toEqual([null, null]);
    }
  });

  it('🔴 le siège proposé par le refus d’une invitation : lu seulement sur un 402 de limite d’utilisateurs bien formé', () => {
    const corps = { error: 'Limite…', code: 'plan_limit_reached', limite: 'utilisateurs', max: 3, siege: { cible: 1, periodicite: 'mois', prixHtCentimes: 1500 } };
    // Une API d'avant les devises n'en dit rien : l'euro.
    expect(lireSiegeRequis(corps)).toEqual({ cible: 1, periodicite: 'mois', prixHtCentimes: 1500, devise: 'eur' });
    expect(lireSiegeRequis({ ...corps, siege: { ...corps.siege, devise: 'try' } })).toMatchObject({ devise: 'try' });
    expect(lireSiegeRequis({ ...corps, siege: { ...corps.siege, devise: 'xyz' } })).toMatchObject({ devise: 'eur' });
    expect(lireSiegeRequis({ ...corps, limite: 'admins' })).toBeNull();
    expect(lireSiegeRequis({ ...corps, code: 'plan_feature_unavailable' })).toBeNull();
    expect(lireSiegeRequis({ ...corps, siege: { cible: 0, periodicite: 'mois', prixHtCentimes: 1500 } })).toBeNull();
    expect(lireSiegeRequis({ ...corps, siege: undefined })).toBeNull();
    expect(lireSiegeRequis(null)).toBeNull();
  });
});

describe('l’abonnement Pro dans la vue (2026-10-26)', () => {
  const ABO = {
    statut: 'resiliation_programmee', periodicite: 'mois', debutLe: '2026-09-12T08:00:00.000Z', prochaineEcheanceLe: null,
    finPrevueLe: '2026-11-12T08:00:00.000Z', essaiFinLe: null, finiLe: null, finRaison: null,
  };

  it('lu tel que le serveur le calcule', () => {
    // Une API d'avant le Solo : la formule Pro et aucune descente (spec Solo, lot 2).
    expect(lireVueOffre({ ...BASE, abonnement: ABO })!.abonnement).toEqual({ ...ABO, formule: 'pro', descenteSolo: false });
  });

  it('🔴 une API qui ne le porte pas, ou un abonnement illisible : la vue reste lisible, sans abonnement (l’ancien bloc)', () => {
    expect(lireVueOffre(BASE)!.abonnement).toBeNull();
    for (const casse of [{ ...ABO, statut: 'suspendu' }, { ...ABO, periodicite: 'semaine' }, { ...ABO, debutLe: 'hier' }, { ...ABO, finPrevueLe: 42 }, { ...ABO, finRaison: 'autre' }]) {
      expect(lireVueOffre({ ...BASE, abonnement: casse })).not.toBeNull();
      expect(lireVueOffre({ ...BASE, abonnement: casse })!.abonnement).toBeNull();
    }
  });
});

describe('l’essai gratuit sans carte, lu dans la vue (2026-12-17)', () => {
  const MAINTENANT = Date.parse('2026-12-17T12:00:00.000Z');
  const avec = (essai: unknown, offre = 'base', abonnement: unknown = null) => lireVueOffre({ ...BASE, offre, abonnement, essai })!;
  const ABONNEMENT = {
    statut: 'actif', formule: 'pro', descenteSolo: false, periodicite: 'mois', debutLe: '2026-12-18T10:00:00.000Z',
    prochaineEcheanceLe: '2027-01-18T10:00:00.000Z', finPrevueLe: null, essaiFinLe: null, finiLe: null, finRaison: null,
  };

  it('🔴 offert : l’espace y a droit ET l’API sait l’ouvrir (`joursSolo`) ; une API d’avant, jamais', () => {
    expect(essaiOffert(avec({ jours: 14, joursSolo: 7, possible: true, finLe: null, formule: null }))).toBe(true);
    expect(essaiOffert(avec({ jours: 14, joursSolo: 7, possible: false, finLe: null, formule: null }))).toBe(false);
    // Une API d'avant : son essai passe par la page de Stripe, la console garde ses boutons d'avant.
    expect(essaiOffert(avec({ jours: 14, possible: true, finLe: null }))).toBe(false);
    expect(essaiOffert(avec(undefined))).toBe(false);
  });

  it('🔴 en cours : la formule et la fin de l’essai sans carte qui court ; fini, ou un essai Stripe, rien', () => {
    const fin = '2026-12-31T12:00:00.000Z';
    expect(essaiEnCours(avec({ jours: 14, joursSolo: 7, possible: false, finLe: fin, formule: 'pro' }, 'pro'), MAINTENANT)).toEqual({ formule: 'pro', finLe: fin });
    expect(essaiEnCours(avec({ jours: 14, joursSolo: 7, possible: false, finLe: fin, formule: 'solo' }, 'solo'), MAINTENANT)).toEqual({ formule: 'solo', finLe: fin });
    // La fin passée : l'espace est revenu en Free, plus rien ne se dit.
    expect(essaiEnCours(avec({ jours: 14, joursSolo: 7, possible: false, finLe: '2026-12-17T11:59:59.000Z', formule: 'pro' }, 'pro'), MAINTENANT)).toBeNull();
    // Un essai ouvert chez Stripe avant le 2026-12-17 : une fin, pas de formule ; il garde sa carte d'abonnement.
    expect(essaiEnCours(avec({ jours: 14, joursSolo: 7, possible: false, finLe: fin, formule: null }, 'pro'), MAINTENANT)).toBeNull();
    expect(essaiEnCours(avec({ jours: 14, possible: false, finLe: fin }, 'pro'), MAINTENANT)).toBeNull();
    expect(essaiEnCours(null, MAINTENANT)).toBeNull();
  });

  it('🔴 jamais pour une formule payée ni pour une autre offre : le bloc « Payer » ne se repropose pas à qui a payé (relecture du lot B)', () => {
    const fin = '2026-12-31T12:00:00.000Z';
    const essai = { jours: 14, joursSolo: 7, possible: false, finLe: fin, formule: 'pro' };
    // Un abonnement existe : la formule est payée, quoi que dise encore l'essai.
    expect(essaiEnCours(avec(essai, 'pro', ABONNEMENT), MAINTENANT)).toBeNull();
    // L'offre n'est pas celle de l'essai (un Business posé par notre équipe, un espace déjà revenu en Free) : rien à payer d'ici.
    expect(essaiEnCours(avec(essai, 'business'), MAINTENANT)).toBeNull();
    expect(essaiEnCours(avec(essai, 'base'), MAINTENANT)).toBeNull();
    expect(essaiEnCours(avec({ ...essai, formule: 'solo' }, 'pro'), MAINTENANT)).toBeNull();
  });

  it('🔴 terminé sans paiement (2026-12-18) : la formule et la fin de l’essai d’un espace revenu en Free ; jamais ailleurs', () => {
    const fin = '2026-12-10T12:00:00.000Z';
    const essai = { jours: 14, joursSolo: 7, possible: false, finLe: null, formule: null, termine: { formule: 'pro', finLe: fin } };
    expect(essaiTermine(avec(essai, 'free'))).toEqual({ formule: 'pro', finLe: fin });
    expect(essaiTermine(avec({ ...essai, termine: { formule: 'solo', finLe: fin } }, 'free'))).toEqual({ formule: 'solo', finLe: fin });
    // Une formule payée, une autre offre, ou un abonnement : l'écran « votre essai est terminé » ne se montre pas.
    expect(essaiTermine(avec(essai, 'pro'))).toBeNull();
    expect(essaiTermine(avec(essai, 'business'))).toBeNull();
    expect(essaiTermine(avec(essai, 'free', ABONNEMENT))).toBeNull();
    // Une API d'avant, ou une forme illisible : rien.
    expect(essaiTermine(avec({ jours: 14, joursSolo: 7, possible: false, finLe: null, formule: null }, 'free'))).toBeNull();
    expect(essaiTermine(avec({ ...essai, termine: { formule: 'entreprise', finLe: fin } }, 'free'))).toBeNull();
    expect(essaiTermine(avec({ ...essai, termine: { formule: 'pro', finLe: 7 } }, 'free'))).toBeNull();
    expect(essaiTermine(null)).toBeNull();
  });

  it('🔴 l’écran de l’essai terminé ne se montre que là où la formule essayée ouvrirait la page (relecture du 2026-12-18)', () => {
    const fin = '2026-12-10T12:00:00.000Z';
    const essai = (formule: string) => ({ jours: 14, joursSolo: 7, possible: false, finLe: null, formule: null, termine: { formule, finLe: fin } });
    // La grille de ce fichier : le Pro ouvre l'Inbox, pas les publicités (Entreprise).
    expect(essaiTerminePour(avec(essai('pro'), 'free'), 'inbox')).toEqual({ formule: 'pro', finLe: fin });
    // « Reprenez la formule Pro » ne doit pas se lire sur un écran que le Pro n'ouvre pas : le verrou ordinaire le dit.
    expect(essaiTerminePour(avec(essai('pro'), 'free'), 'publicites')).toBeNull();
    // Le Solo absent de la grille (pas en vente) : sa fin d'essai ne promet rien.
    expect(essaiTerminePour(avec(essai('solo'), 'free'), 'inbox')).toBeNull();
    expect(essaiTerminePour(avec(essai('pro'), 'pro'), 'inbox')).toBeNull();
  });

  it('🔴 le bandeau de l’essai terminé se tait trente jours après la fin : un espace qui reste en Free n’est pas relancé pour toujours', () => {
    const essai = (finLe: string) => avec({ jours: 14, joursSolo: 7, possible: false, finLe: null, formule: null, termine: { formule: 'pro', finLe } }, 'free');
    expect(essaiTermineRecent(essai('2026-12-10T12:00:00.000Z'), MAINTENANT)).toEqual({ formule: 'pro', finLe: '2026-12-10T12:00:00.000Z' });
    expect(essaiTermineRecent(essai('2026-11-17T12:00:01.000Z'), MAINTENANT)).not.toBeNull();
    expect(essaiTermineRecent(essai('2026-11-17T11:59:59.000Z'), MAINTENANT)).toBeNull();
    expect(essaiTermineRecent(null, MAINTENANT)).toBeNull();
  });

  it('le jour de la fin, en clair, sans l’année', () => {
    expect(jourDeFin('2026-12-31T12:00:00.000Z', 'fr')).toBe('31 décembre');
    expect(jourDeFin('2026-12-31T12:00:00.000Z', 'en')).toBe('31 December');
  });
});
