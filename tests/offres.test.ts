import { describe, it, expect } from 'vitest';
import { DROITS, droitsDe, FONCTIONS, limiteContactsDe, type Fonction, type Limites, type Offre } from '../src/offres/offres';
import { corpsRefusFonction, phraseLimite } from '../src/offres/refus';
import { config } from '../src/config';

const MO = 1024 * 1024;

/**
 * LA GRILLE DES OFFRES (lot 6, spec `docs/superpowers/specs/2026-10-07-offres-et-limites-design.md`, § 1). Le tableau de
 * ce test EST la grille de la spec : une valeur qui bouge dans le code sans bouger ici, ou l'inverse, rend le test rouge.
 * `null` veut dire « sans limite ». Les appels qui se vendent (plan du 2026-12-27) : 100 appels par heure et 1 000 par jour
 * en Free, 250 et 5 000 en Solo ; au-delà, l'heure d'avant et aucun plafond par jour. Par mois (2026-12-30) : 10 000 et 50 000.
 */
const GRILLE: Record<Offre, Limites> = {
  base: {
    utilisateurs: 1, admins: 1, contacts: 100, widgets: 1, tableaux: 0, envoisModelesMois: 1000, automations: 10, suppressionsJour: 5,
    adressesWebhook: 1, abonnementsIa: 0, journalWebhooksJours: 3, conservationJours: 30, commissionPct: 100, badge: true, numeroInclus: false,
    stockageOctets: 0, clesApi: 2, appelsMinute: 30, appelsHeure: 100, appelsJour: 1000, appelsMois: 10_000, modelesJour: 500, reponsesJour: 2000, numeros: 1,
  },
  // Le Solo (spec du 2026-12-16) : les limites de la Free, sauf 250 contacts, 50 % de commission, sans badge, 25 Mo, et
  // depuis le 2026-12-27 ses appels par heure et par jour (250 et 5 000) ; depuis le 2026-12-30, 10 suppressions du jour pour 5.
  solo: {
    utilisateurs: 1, admins: 1, contacts: 250, widgets: 1, tableaux: 0, envoisModelesMois: 1000, automations: 10, suppressionsJour: 10,
    adressesWebhook: 1, abonnementsIa: 0, journalWebhooksJours: 3, conservationJours: 30, commissionPct: 50, badge: false, numeroInclus: false,
    stockageOctets: 25 * MO, clesApi: 2, appelsMinute: 30, appelsHeure: 250, appelsJour: 5000, appelsMois: 50_000, modelesJour: 500, reponsesJour: 2000, numeros: 2,
  },
  pro: {
    utilisateurs: 3, admins: null, contacts: 1000, widgets: 5, tableaux: 0, envoisModelesMois: null, automations: null, suppressionsJour: null,
    adressesWebhook: 5, abonnementsIa: 5, journalWebhooksJours: 30, conservationJours: 60, commissionPct: 20, badge: false, numeroInclus: true,
    stockageOctets: 100 * MO, clesApi: 10, appelsMinute: 60, appelsHeure: 1000, appelsJour: null, appelsMois: null, modelesJour: 2000, reponsesJour: 2000, numeros: 4,
  },
  // Le Business (spec du 2026-10-27) : posé à la main dans /ops ; ses limites invisibles sont un choix de Claude relu.
  business: {
    utilisateurs: 5, admins: null, contacts: 5000, widgets: null, tableaux: 4, envoisModelesMois: null, automations: null, suppressionsJour: null,
    adressesWebhook: 10, abonnementsIa: 10, journalWebhooksJours: 30, conservationJours: 90, commissionPct: 15, badge: false, numeroInclus: true,
    stockageOctets: 250 * MO, clesApi: 20, appelsMinute: 120, appelsHeure: 3000, appelsJour: null, appelsMois: null, modelesJour: 5000, reponsesJour: 5000, numeros: 10,
  },
  entreprise: {
    utilisateurs: null, admins: null, contacts: null, widgets: null, tableaux: null, envoisModelesMois: null, automations: null, suppressionsJour: null,
    adressesWebhook: null, abonnementsIa: null, journalWebhooksJours: 30, conservationJours: 90, commissionPct: 10, badge: false, numeroInclus: true,
    stockageOctets: 500 * MO, clesApi: null, appelsMinute: null, appelsHeure: null, appelsJour: null, appelsMois: null, modelesJour: null, reponsesJour: null, numeros: null,
  },
};

// Le Pro resserré (spec offres v2, livraison 5) : l'analyse, les publicités et les chaînes passent à l'Entreprise.
// Spec Business (sous-lot B) : le Pro perd encore l'agent de Meta et l'assistant d'aide, qui passent au Business avec le
// widget personnalisable. Les assistants de configuration sont revenus au Pro le 2026-11-20 (décision de Julien).
const PRO: Fonction[] = ['inbox', 'scenarios', 'statistiques', 'email', 'console', 'assistants'];
const BUSINESS_EN_PLUS: Fonction[] = ['agent_meta', 'aide', 'widget_personnalise', 'groupes', 'hubspot', 'analyse', 'tableaux', 'email_aller_retour'];
const ENTREPRISE_SEULE: Fonction[] = ['analyse_avancee', 'publicites', 'chaines', 'crm', 'rcs', 'performance_lab'];

describe('la grille des offres', () => {
  it.each(['base', 'solo', 'pro', 'business', 'entreprise'] as const)('les limites de %s sont celles de la spec', (offre) => {
    expect(DROITS[offre].limites).toEqual(GRILLE[offre]);
  });

  it('🔴 le Business ouvre ce qu’ouvre le Pro, plus l’agent de Meta, l’aide, le widget personnalisable, les groupes, HubSpot, l’analyse et « Mes tableaux », et rien de ce qui reste à l’Entreprise', () => {
    expect([...DROITS.pro.fonctions].sort()).toEqual([...PRO].sort());
    expect([...DROITS.business.fonctions].sort()).toEqual([...PRO, ...BUSINESS_EN_PLUS].sort());
    for (const f of ENTREPRISE_SEULE) expect(DROITS.business.fonctions.has(f)).toBe(false);
  });

  it('🔴 les utilisateurs d’un Business : les 5 de la grille, ou la limite posée dans /ops (jamais « sans limite »)', () => {
    expect(droitsDe('business', null).limites.utilisateurs).toBe(5);
    expect(droitsDe('business', { utilisateurs: null, conservationJours: null }).limites.utilisateurs).toBe(5);
    expect(droitsDe('business', { utilisateurs: 7, conservationJours: null }).limites.utilisateurs).toBe(7);
    // La conservation et la commission d'un Business ne se règlent pas dans /ops : la grille, toujours. Ses contacts, si,
    // depuis le 2026-11-25 (0324).
    const d = droitsDe('business', { utilisateurs: 7, conservationJours: 365, contacts: 99, commissionPct: 0 });
    expect(d.limites.conservationJours).toBe(90);
    expect(d.limites.contacts).toBe(99);
    expect(d.limites.commissionPct).toBe(15);
  });

  it('🔴 la purge du journal des webhooks range le Business avec l’Entreprise : leurs durées doivent rester égales', () => {
    // `PgEvenementsStore.purger` ne connaît que base, pro et « le reste » : le Business y lit la durée de l'Entreprise.
    // Une durée propre au Business demandera d'ouvrir la purge à quatre offres (elle se câble dans src/worker.ts).
    expect(DROITS.business.limites.journalWebhooksJours).toBe(DROITS.entreprise.limites.journalWebhooksJours);
  });

  it('la Base n\'ouvre aucune fonction gardée', () => {
    expect([...DROITS.base.fonctions]).toEqual([]);
  });

  it('la console n\'est ouverte qu\'au Pro et à l\'Entreprise : la Free se pilote par l\'API et le MCP (spec offres v2)', () => {
    expect(DROITS.base.fonctions.has('console')).toBe(false);
    expect(DROITS.pro.fonctions.has('console')).toBe(true);
    expect(DROITS.entreprise.fonctions.has('console')).toBe(true);
  });

  it('le Pro ouvre tout sauf l’analyse, les publicités, les chaînes, le CRM, le RCS et le Performance Lab', () => {
    expect([...DROITS.pro.fonctions].sort()).toEqual([...PRO].sort());
    for (const f of ENTREPRISE_SEULE) expect(DROITS.pro.fonctions.has(f)).toBe(false);
  });

  it('l\'Entreprise ouvre toutes les fonctions', () => {
    expect([...DROITS.entreprise.fonctions].sort()).toEqual([...FONCTIONS].sort());
    expect(FONCTIONS).toHaveLength(PRO.length + BUSINESS_EN_PLUS.length + ENTREPRISE_SEULE.length);
  });
});

describe('les refus nomment l’offre qui lève la limite ou ouvre la fonction (spec offres v2)', () => {
  it('une limite de la Free renvoie au Pro', () => {
    expect(phraseLimite('contacts', DROITS.base.limites.contacts!)).toMatch(/Passez en Pro/);
    expect(phraseLimite('utilisateurs', DROITS.base.limites.utilisateurs!)).toMatch(/Passez en Pro/);
  });

  it('🔴 les numéros d’un compte : la phrase dit combien la formule en couvre, et ne nomme que la formule qui en couvre plus', () => {
    // Le Solo n'est pas en vente dans ce fichier : la Free et le Solo renvoient au Pro (`tests/offre-solo.test.ts` tient l'autre cas).
    expect(phraseLimite('numeros', DROITS.base.limites.numeros!)).toMatch(/: 1 numéro WhatsApp\. Passez en Pro pour la lever : /);
    expect(phraseLimite('numeros', DROITS.solo.limites.numeros!)).toMatch(/: 2 numéros WhatsApp\. Passez en Pro pour la lever : /);
    expect(phraseLimite('numeros', DROITS.pro.limites.numeros!)).toMatch(/: 4 numéros WhatsApp\. Passez en Business pour la lever : /);
    expect(phraseLimite('numeros', DROITS.business.limites.numeros!)).toMatch(/: 10 numéros WhatsApp\. Passez en Entreprise pour la lever : /);
    // Un réglage d'Entreprise n'est dans aucune grille : un échange, jamais une formule.
    expect(phraseLimite('numeros', 6)).toMatch(/Contactez-nous pour la relever/);
  });

  it('🔴 une limite du Pro renvoie au Business, l’offre suivante (spec Business), jamais au Pro', () => {
    const p = phraseLimite('adressesWebhook', DROITS.pro.limites.adressesWebhook!);
    expect(p).toMatch(/Passez en Business/);
    expect(p).not.toMatch(/Passez en Pro/);
  });

  it('les clés d’API : 2 en Free renvoient au Pro, 10 en Pro au Business, 20 en Business à l’Entreprise ; la phrase dit de révoquer', () => {
    const free = phraseLimite('clesApi', DROITS.base.limites.clesApi!);
    expect(free).toMatch(/2 clés d’API actives.*révoquez-en une.*Passez en Pro/);
    expect(phraseLimite('clesApi', DROITS.pro.limites.clesApi!)).toMatch(/10 clés d’API actives.*Passez en Business/);
    expect(phraseLimite('clesApi', DROITS.business.limites.clesApi!)).toMatch(/20 clés d’API actives.*Passez en Entreprise/);
  });

  it('🔴 les 4 tableaux du Business renvoient à l’Entreprise, et la phrase dit d’en supprimer un', () => {
    expect(phraseLimite('tableaux', DROITS.business.limites.tableaux!, { offre: 'business' })).toMatch(/4 tableaux enregistrés \(il en faut moins de 4 .*Passez en Entreprise/);
  });

  it('une limite réglée sur devis (absente de la grille) renvoie à un échange, jamais au Pro', () => {
    const p = phraseLimite('contacts', 123_456);
    expect(p).toMatch(/Contactez-nous/);
    expect(p).not.toMatch(/Passez en Pro/);
  });

  it('🔴 une fonction de l’Entreprise seule renvoie à l’Entreprise ; une fonction du Pro, au Pro', () => {
    expect(corpsRefusFonction('crm').error).toMatch(/Entreprise/);
    expect(corpsRefusFonction('crm').error).not.toMatch(/Passez en Pro/);
    expect(corpsRefusFonction('inbox').error).toMatch(/Passez en Pro/);
  });

  it('🔴 le Pro resserré : les publicités, les chaînes et les autres CRM renvoient à l’Entreprise, HubSpot et l’analyse au Business ; les 1 000 contacts du Pro au Business, les 5 000 du Business à l’Entreprise', () => {
    for (const f of ['analyse_avancee', 'crm', 'publicites', 'chaines'] as const) {
      expect(corpsRefusFonction(f).error, f).toMatch(/Passez en Entreprise/);
    }
    // Spec Business, lot 2 : HubSpot et l'analyse de chaque conversation s'ouvrent au Business.
    for (const f of ['hubspot', 'analyse', 'tableaux'] as const) expect(corpsRefusFonction(f).error, f).toMatch(/Passez en Business/);
    expect(phraseLimite('contacts', DROITS.pro.limites.contacts!)).toMatch(/1.000 contacts.*Passez en Business/);
    expect(phraseLimite('contacts', DROITS.business.limites.contacts!)).toMatch(/5.000 contacts.*Passez en Entreprise/);
    expect(phraseLimite('contacts', DROITS.base.limites.contacts!)).toMatch(/Passez en Pro/);
  });

  it('🔴 spec Business : aucune phrase d’une limite du Pro ne renvoie à l’Entreprise, toutes renvoient au Business', () => {
    for (const limite of ['contacts', 'adressesWebhook', 'clesApi'] as const) {
      const p = phraseLimite(limite, DROITS.pro.limites[limite]!);
      expect(p, limite).toMatch(/Passez en Business/);
    }
    expect(phraseLimite('utilisateurs', 3, { offre: 'pro' })).toMatch(/Passez en Business/);
  });

  it('🔴 les contacts d’un Pro (2026-11-24) : le pack de 1 000 contacts quand il est en vente, sinon le Business ; jamais « contactez-nous » pour un Pro qui a des packs', () => {
    const avant = { cle: config.STRIPE_SECRET_KEY, mois: config.STRIPE_PRIX_PACK_CONTACTS_MOIS, an: config.STRIPE_PRIX_PACK_CONTACTS_AN };
    try {
      config.STRIPE_SECRET_KEY = '';
      expect(phraseLimite('contacts', 2000, { offre: 'pro' })).toMatch(/2.000 contacts.*Passez en Business/);
      Object.assign(config, { STRIPE_SECRET_KEY: 'rk_test_x', STRIPE_PRIX_PACK_CONTACTS_MOIS: 'price_pack_mois', STRIPE_PRIX_PACK_CONTACTS_AN: 'price_pack_an' });
      const p = phraseLimite('contacts', 1000, { offre: 'pro' });
      expect(p).toMatch(/1.000 contacts, ceux qui vous écrivent compris\. Ajoutez 1.000 contacts depuis la page Offre \(20 € HT par mois, 240 € HT par an/);
      expect(p).toMatch(/ou passez en Business : https?:\/\/.*\/offre$/);
      // Le Business achète aussi ses packs (2026-11-26), au prix mensuel seul : jamais l'annuel, jamais le Support.
      const b = phraseLimite('contacts', 5000, { offre: 'business' });
      expect(b).toMatch(/5.000 contacts, ceux qui vous écrivent compris\. Ajoutez 1.000 contacts depuis la page Offre \(20 € HT par mois\), ou passez en Entreprise : https?:\/\/.*\/offre$/);
      expect(b).not.toMatch(/par an|Support/);
      // Une Entreprise n'a pas de pack : « il nous contacte et on s'arrange ».
      expect(phraseLimite('contacts', 5000, { offre: 'entreprise' })).toMatch(/Demandez plus de contacts depuis le Support : /);
    } finally {
      Object.assign(config, { STRIPE_SECRET_KEY: avant.cle, STRIPE_PRIX_PACK_CONTACTS_MOIS: avant.mois, STRIPE_PRIX_PACK_CONTACTS_AN: avant.an });
    }
  });

  it('🔴 spec Business : l’agent de Meta, l’assistant d’aide et le widget personnalisable renvoient au Business', () => {
    for (const f of BUSINESS_EN_PLUS) {
      expect(corpsRefusFonction(f).error, f).toMatch(/Passez en Business/);
    }
    expect(corpsRefusFonction('widget_personnalise').error).toMatch(/le widget personnalisable/);
  });
});

/**
 * CE QUE COMPTE LA LIMITE DE CONTACTS (décisions de Julien du 2026-10-25, du 2026-11-13 et du 2026-11-25) : aucun espace ne
 * gère plus de contacts que sa limite, quelle que soit leur origine, Entreprise comprise. La limite du Business se règle
 * dans /ops (2026-11-25), comme celle de l'Entreprise, et la phrase du refus le dit.
 */
describe('🔴 la limite de contacts : toutes les origines, dans toutes les offres', () => {
  it('🔴 la limite de contacts du Business posée dans /ops (0324) ; vide, la grille ; sans effet sur une autre offre', () => {
    const surcharge = (contacts: number | null) => ({ utilisateurs: null, conservationJours: null, contacts });
    expect(droitsDe('business', surcharge(6000)).limites.contacts).toBe(6000);
    expect(droitsDe('business', surcharge(null)).limites.contacts).toBe(DROITS.business.limites.contacts);
    expect(droitsDe('business', null).limites.contacts).toBe(5000);
    // Ses utilisateurs restent les siens : l'une ne touche pas l'autre.
    expect(droitsDe('business', { ...surcharge(6000), utilisateurs: 7 }).limites).toMatchObject({ contacts: 6000, utilisateurs: 7 });
    expect(droitsDe('business', surcharge(6000)).limites.utilisateurs).toBe(DROITS.business.limites.utilisateurs);
    expect(droitsDe('pro', surcharge(6000)).limites.contacts).toBe(1000);
    expect(droitsDe('base', surcharge(6000)).limites.contacts).toBe(100);
  });

  it('🔴 les packs du Business (2026-11-26) : 1 000 contacts chacun, APRÈS la limite de /ops (ou la grille) ; ignorés hors Pro et Business', () => {
    const surcharge = (contacts: number | null) => ({ utilisateurs: null, conservationJours: null, contacts });
    expect(droitsDe('business', surcharge(8000), 0, 2).limites.contacts).toBe(10_000);
    expect(droitsDe('business', surcharge(null), 0, 1).limites.contacts).toBe(6000);
    expect(droitsDe('business', null, 0, 3).limites.contacts).toBe(8000);
    // Un nombre négatif (une lecture abîmée) ne retire rien.
    expect(droitsDe('business', null, 0, -2).limites.contacts).toBe(5000);
    // Ses utilisateurs ne bougent pas, et une Entreprise ou une Free ne lisent jamais de packs.
    expect(droitsDe('business', null, 0, 2).limites.utilisateurs).toBe(DROITS.business.limites.utilisateurs);
    expect(droitsDe('entreprise', surcharge(300), 0, 5).limites.contacts).toBe(300);
    expect(droitsDe('entreprise', null, 0, 5).limites.contacts).toBeNull();
    expect(droitsDe('base', null, 0, 5).limites.contacts).toBe(100);
  });

  it('la limite de contacts des droits, avec l’offre qui la fixe ; sans limite, rien', () => {
    expect(limiteContactsDe({ offre: 'base', droits: DROITS.base })).toEqual({ max: 100, offre: 'base' });
    expect(limiteContactsDe({ offre: 'pro', droits: DROITS.pro })).toEqual({ max: 1000, offre: 'pro' });
    expect(limiteContactsDe({ offre: 'entreprise', droits: DROITS.entreprise })).toBeNull();
    const devis = droitsDe('entreprise', { utilisateurs: null, conservationJours: null, contacts: 300 });
    expect(limiteContactsDe({ offre: 'entreprise', droits: devis })).toEqual({ max: 300, offre: 'entreprise' });
  });

  it('🔴 la phrase du refus dit ce qui compte, ceux qui écrivent compris, dans toutes les offres ; l’offre connue dit qui la lève', () => {
    expect(phraseLimite('contacts', DROITS.base.limites.contacts!)).toMatch(/100 contacts, ceux qui vous écrivent compris\. Passez en Pro/);
    expect(phraseLimite('contacts', DROITS.pro.limites.contacts!)).toMatch(/1.000 contacts, ceux qui vous écrivent compris\. Passez en Business/);
    expect(phraseLimite('contacts', DROITS.business.limites.contacts!)).toMatch(/5.000 contacts, ceux qui vous écrivent compris\. Passez en Entreprise/);
    expect(phraseLimite('contacts', 123_456)).toMatch(/123.456 contacts, ceux qui vous écrivent compris\. Contactez-nous/);
    // L'offre connue prime sur la grille (2026-11-25) : une Entreprise réglée à 100 contacts ne lit pas « passez en Pro »,
    // un Business réglé à 1 000 pas « passez en Business ». Julien relève leur limite dans /ops.
    expect(phraseLimite('contacts', 100, { offre: 'entreprise' })).toMatch(/100 contacts, ceux qui vous écrivent compris\. Demandez plus de contacts depuis le Support : /);
    expect(phraseLimite('contacts', 1000, { offre: 'business' })).toMatch(/1.000 contacts, ceux qui vous écrivent compris\. Demandez plus de contacts depuis le Support, ou passez en Entreprise : /);
    expect(phraseLimite('contacts', 100, { offre: 'entreprise' })).not.toMatch(/Passez en/);
  });
});

describe('le quota de stockage de la médiathèque (spec médias, § 2.1)', () => {
  it('🔴 la phrase de refus parle de fichiers et de suppression, jamais de « passer en Pro » (le Pro a lui-même un quota)', () => {
    const p = phraseLimite('stockageOctets', 100 * MO);
    expect(p).toContain('100 Mo');
    expect(p).toMatch(/supprim/i);
    expect(p).not.toMatch(/Passez en Pro/);
  });
});

describe('droitsDe', () => {
  it('sans surcharge, les droits de l\'offre', () => {
    expect(droitsDe('base', null)).toEqual(DROITS.base);
    expect(droitsDe('entreprise', null).limites.utilisateurs).toBeNull();
  });

  it('la surcharge règle les utilisateurs de l\'Entreprise, et null veut dire sans limite', () => {
    expect(droitsDe('entreprise', { utilisateurs: 10, conservationJours: null }).limites.utilisateurs).toBe(10);
    expect(droitsDe('entreprise', { utilisateurs: null, conservationJours: null }).limites.utilisateurs).toBeNull();
  });

  it('les numéros d’une Entreprise se règlent dans /ops : vide ou absent, sans limite ; sans effet sur une autre offre', () => {
    expect(droitsDe('entreprise', { utilisateurs: null, conservationJours: null, numeros: 6 }).limites.numeros).toBe(6);
    expect(droitsDe('entreprise', { utilisateurs: null, conservationJours: null, numeros: null }).limites.numeros).toBeNull();
    expect(droitsDe('entreprise', { utilisateurs: null, conservationJours: null }).limites.numeros).toBeNull();
    expect(droitsDe('business', { utilisateurs: null, conservationJours: null, numeros: 6 }).limites.numeros).toBe(10);
    expect(droitsDe('pro', { utilisateurs: null, conservationJours: null, numeros: 6 }).limites.numeros).toBe(4);
  });

  it('🔴 la conservation posée par l’exploitation est celle de l’Entreprise ; null garde le défaut, 0 veut dire jamais purgée', () => {
    // Relecture finale du lot 6 : la vue affichait 90 jours même quand `/ops` avait posé 365 ou 0.
    expect(droitsDe('entreprise', { utilisateurs: null, conservationJours: 365 }).limites.conservationJours).toBe(365);
    expect(droitsDe('entreprise', { utilisateurs: null, conservationJours: 0 }).limites.conservationJours).toBe(0);
    expect(droitsDe('entreprise', { utilisateurs: null, conservationJours: null }).limites.conservationJours).toBe(DROITS.entreprise.limites.conservationJours);
  });

  it('les contacts et la commission posés par l’exploitation sont ceux de l’Entreprise ; null ou absents gardent les défauts (spec offres v2)', () => {
    const reglee = droitsDe('entreprise', { utilisateurs: null, conservationJours: null, contacts: 20000, commissionPct: 7 });
    expect(reglee.limites.contacts).toBe(20000);
    expect(reglee.limites.commissionPct).toBe(7);
    const parDefaut = droitsDe('entreprise', { utilisateurs: null, conservationJours: null, contacts: null, commissionPct: null });
    expect(parDefaut.limites.contacts).toBe(DROITS.entreprise.limites.contacts);
    expect(parDefaut.limites.commissionPct).toBe(DROITS.entreprise.limites.commissionPct);
  });

  it('la surcharge ne touche jamais la Base ni le Pro', () => {
    expect(droitsDe('base', { utilisateurs: 50, conservationJours: 365 })).toEqual(DROITS.base);
    expect(droitsDe('pro', { utilisateurs: 50, conservationJours: 365 })).toEqual(DROITS.pro);
    expect(droitsDe('pro', { utilisateurs: 50, conservationJours: 365, contacts: 7, commissionPct: 1 })).toEqual(DROITS.pro);
  });

  it('les droits rendus ne partagent rien avec la grille : les modifier ne la change pas', () => {
    const d = droitsDe('entreprise', { utilisateurs: 7, conservationJours: null });
    expect(DROITS.entreprise.limites.utilisateurs).toBeNull();
    expect(d.fonctions).not.toBe(DROITS.entreprise.fonctions);
  });
});
