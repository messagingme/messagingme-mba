import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  ATTENTE_RECENTE_MS, balayerLimites, creerAlerteCreditBas, creerAlerteEspacePlein, creerOptionArretee, creerOptionSansDroit, creerPaiementRefuse, creerPrevenirEquipe,
  limitesAlertables, numeroMasque, PLAFOND_TRANSFERTS_JOUR, seuilAtteint, SEUIL_CREDIT_BAS_MICRO_EUR, type ContextePassage,
  type DepsLimites,
} from '../src/emails-produit/alertes';
import { creerEmetteurEmails, type Emission, type JobEmail } from '../src/emails-produit/emission';
import { PgCreditStore } from '../src/agent/credits.pg';
import { CLES_TRANSFERT, modeleDe } from '../src/emails-produit/catalogue';
import { rendre } from '../src/emails-produit/rendu';
import { PgEmailsProduitStore } from '../src/emails-produit/store.pg';
import type { Pool } from 'pg';
import { CONTACTS_PAR_PACK, DROITS } from '../src/offres/offres';
import { capturerJournal } from './journal';

/**
 * LES ALERTES DE LA LIVRAISON B (lot 7) : ce qui décide qu'un e-mail part, et son occasion. Ce que le journal fait de
 * l'occasion (une seule réservation) : `tests/integration/emails-produit.integration.test.ts`.
 */

afterEach(() => { vi.restoreAllMocks(); });

function emetteur() {
  const emissions: Emission[] = [];
  return { emissions, emettre: async (e: Emission) => { emissions.push(e); return { destinataires: 1, reserves: 1 }; } };
}

describe('le crédit IA presque épuisé', () => {
  it('🔴 seul le débit qui FRANCHIT 0,50 € émet, avec le dernier crédit reçu pour occasion', async () => {
    const e = emetteur();
    const a = creerAlerteCreditBas({ emettre: e.emettre, dernierCreditRecu: async () => 'mvt-recharge-1', pageCredit: 'https://c/credit' });
    await a.surDebit('t1', 900_000, 600_000);
    await a.surDebit('t1', 400_000, 300_000);
    expect(e.emissions).toEqual([]);
    await a.surDebit('t1', 600_000, 420_000);
    expect(e.emissions).toEqual([{
      cle: 'credit_bas', tenantId: 't1', occasion: 'recharge:mvt-recharge-1', a: 'admins',
      valeurs: { solde: '420000', lien_credit: 'https://c/credit' },
    }]);
    // Pile au seuil : franchi (sous 0,50 €, strictement) seulement en dessous.
    await a.surDebit('t1', SEUIL_CREDIT_BAS_MICRO_EUR + 1, SEUIL_CREDIT_BAS_MICRO_EUR);
    expect(e.emissions).toHaveLength(1);
  });

  it('🔴 sans crédit jamais reçu, l’occasion existe quand même ; une panne n’arrête jamais le débit', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const e = emetteur();
    await creerAlerteCreditBas({ emettre: e.emettre, dernierCreditRecu: async () => null, pageCredit: 'x' }).surDebit('t1', 600_000, 0);
    expect(e.emissions[0]!.occasion).toBe('recharge:aucun');
    await expect(creerAlerteCreditBas({
      emettre: async () => { throw new Error('base'); }, dernierCreditRecu: async () => 'm', pageCredit: 'x',
    }).surDebit('t1', 600_000, 100_000)).resolves.toBeUndefined();
  });

  it('🔴 le magasin du crédit appelle l’alerte après chaque débit, avec le solde d’avant et d’après, et un échec ne remonte pas', async () => {
    const vus: Array<[string, number, number]> = [];
    const pool = { query: async () => ({ rows: [{ solde_micro_eur: '420000' }] }) };
    const store = new PgCreditStore(pool as never, async (t, avant, apres) => { vus.push([t, avant, apres]); });
    expect(await store.debiter('t1', 180_000)).toBe(420_000);
    expect(await store.debiterTraduction('t1', 180_000)).toBe(420_000);
    expect(vus).toEqual([['t1', 600_000, 420_000], ['t1', 600_000, 420_000]]);
    const enPanne = new PgCreditStore(pool as never, async () => { throw new Error('alerte'); });
    await expect(enPanne.debiter('t1', 180_000)).resolves.toBe(420_000);
  });

  it('le texte dit le solde dans la langue de la personne', () => {
    const m = modeleDe('credit_bas')!;
    expect(rendre(m, m.textes.fr, { solde: '420000', espace: 'A' }, 'fr').sujet).toMatch(/0,42\s€/);
    expect(rendre(m, m.textes.en, { solde: '420000', espace: 'A' }, 'en').sujet).toContain('€0.42');
  });
});

/**
 * L'ESPACE FREE PLEIN QUI ÉCARTE UN NOUVEAU CLIENT (décision de Julien du 2026-10-25, `src/webhooks/espace-plein.ts`) : les
 * administrateurs prévenus au plus une fois par jour et par espace. Le « une fois » est la réservation du journal, comme
 * pour le crédit épuisé : ce faux reproduit sa contrainte unique (espace, modèle, personne, occasion).
 */
describe('🔴 l’espace Free plein qui écarte un nouveau client', () => {
  function journal() {
    const lignes = new Set<string>();
    const jobs: JobEmail[] = [];
    const valeurs: Array<Record<string, string>> = [];
    return {
      lignes, jobs, valeurs,
      reserver: async (e: { tenantId: string; cle: string; occasion: string; identites: string[]; valeurs: Record<string, string> }) => {
        valeurs.push(e.valeurs);
        const ids: string[] = [];
        for (const i of e.identites) {
          const k = `${e.tenantId}/${e.cle}/${i}/${e.occasion}`;
          if (lignes.has(k)) continue;
          lignes.add(k);
          ids.push(`00000000-0000-4000-8000-${String(lignes.size).padStart(12, '0')}`);
        }
        return ids;
      },
    };
  }
  function alerte(j: ReturnType<typeof journal>, maintenant = '2026-10-25T10:00:00.000Z', fuseau = 'Europe/Paris',
    offre: 'base' | 'pro' | 'business' | 'entreprise' = 'pro', telegrams: string[] = [], packsEnVente = false) {
    const emetteur = creerEmetteurEmails({
      adminsConnectes: async () => ['id-admin'], reserver: j.reserver, fuseau: async () => fuseau, enfiler: async (job) => { j.jobs.push(job); },
    });
    return creerAlerteEspacePlein({
      emettre: (e) => emetteur.emettre(e), fuseau: async () => fuseau, offre: async () => offre, pageOffre: 'https://c/offre',
      pageSupport: 'https://c/support', alerterEquipe: async (t) => { telegrams.push(t); }, packsEnVente, now: () => new Date(maintenant),
    });
  }

  it('🔴 une Entreprise pleine (2026-11-26) : son texte renvoie au Support, et nous sommes prévenus une fois par jour', async () => {
    const j = journal();
    const telegrams: string[] = [];
    await alerte(j, undefined, undefined, 'entreprise', telegrams)('t1', 10000);
    await alerte(j, undefined, undefined, 'entreprise', telegrams)('t1', 10000);
    expect([...j.lignes]).toEqual(['t1/espace_plein_entrant_entreprise/id-admin/plein:2026-10-25']);
    expect(j.valeurs[0]).toEqual({ limite: '10000', lien_support: 'https://c/support', _fuseau: 'Europe/Paris' });
    expect(telegrams).toHaveLength(1);
    expect(telegrams[0]).toMatch(/Entreprise t1 est pleine \(10000 contacts\)/);
    // Une autre offre garde son e-mail, et ne nous prévient pas.
    await alerte(j, undefined, undefined, 'business', telegrams)('t2', 5000);
    expect([...j.lignes]).toContain('t2/espace_plein_entrant/id-admin/plein:2026-10-25');
    expect(telegrams).toHaveLength(1);
    const m = modeleDe('espace_plein_entrant_entreprise')!;
    for (const l of ['fr', 'en'] as const) {
      const texte = rendre(m, m.textes[l], { limite: '10000', espace: 'A', lien_support: 'https://c/support' }, l);
      expect(texte.text, l).toMatch(/Support/);
      expect(texte.text, l).not.toMatch(/offre supérieure|next plan|Business|Pro\b|pack/i);
    }
  });

  it('🔴 un Business plein (2026-11-26) : le pack de 1 000 contacts au prix mensuel, quand il est en vente ; sinon l’e-mail habituel', async () => {
    const j = journal();
    const telegrams: string[] = [];
    await alerte(j, undefined, undefined, 'business', telegrams, true)('t1', 6000);
    expect([...j.lignes]).toEqual(['t1/espace_plein_entrant_business/id-admin/plein:2026-10-25']);
    expect(j.valeurs[0]).toEqual({
      limite: '6000', contacts_pack: CONTACTS_PAR_PACK.toLocaleString('fr-FR'),
      lien_pack: 'https://c/offre?pack=ajouter', _fuseau: 'Europe/Paris',
    });
    // Aucun Telegram : c'est l'Entreprise seule que nous appelons.
    expect(telegrams).toEqual([]);
    const m = modeleDe('espace_plein_entrant_business')!;
    const v = { limite: '6000', espace: 'A', contacts_pack: '1 000', prix_pack_mois: '20', lien_pack: 'https://c/offre?pack=ajouter' };
    expect(rendre(m, m.textes.fr, v, 'fr').text).toMatch(/Ajoutez 1 000 contacts pour 20\s€ HT par mois/);
    expect(rendre(m, m.textes.en, v, 'en').text).toMatch(/Add 1 000 contacts for €20 excl. VAT a month/);
    for (const l of ['fr', 'en'] as const) {
      expect(rendre(m, m.textes[l], v, l).text, l).not.toMatch(/Entreprise|Enterprise|offre supérieure|next plan|par an|a year/);
    }
    // Hors vente, ou une autre offre : l'e-mail habituel.
    await alerte(j, undefined, undefined, 'business', telegrams, false)('t2', 5000);
    await alerte(j, undefined, undefined, 'pro', telegrams, true)('t3', 1000);
    expect([...j.lignes].slice(1)).toEqual(['t2/espace_plein_entrant/id-admin/plein:2026-10-25', 't3/espace_plein_entrant/id-admin/plein:2026-10-25']);
  });

  it('une fois par jour et par espace, pas deux : le jour de l’espace pour occasion ; le lendemain, de nouveau', async () => {
    const j = journal();
    await alerte(j)('t1', 100);
    await alerte(j)('t1', 100);
    expect(j.jobs).toHaveLength(1);
    expect([...j.lignes]).toEqual(['t1/espace_plein_entrant/id-admin/plein:2026-10-25']);
    await alerte(j, '2026-10-26T10:00:00.000Z')('t1', 100);
    expect(j.jobs).toHaveLength(2);
    await alerte(j)('t2', 100);
    expect(j.jobs).toHaveLength(3);
  });

  it('la réservation porte la limite et la page de l’offre, rien de la personne qui a écrit', async () => {
    const j = journal();
    await alerte(j)('t1', 100);
    expect(j.valeurs).toEqual([{ limite: '100', lien_offre: 'https://c/offre', _fuseau: 'Europe/Paris' }]);
  });

  it('une panne ne lève jamais : la réception ne tombe pas avec son alerte', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const a = creerAlerteEspacePlein({
      emettre: async () => { throw new Error('base'); }, fuseau: async () => 'Europe/Paris', offre: async () => 'entreprise',
      pageOffre: 'x', pageSupport: 'y', alerterEquipe: async () => {}, packsEnVente: true,
    });
    await expect(a('t1', 100)).resolves.toBeUndefined();
  });

  it('une offre illisible garde l’e-mail habituel : sa lecture ne fait pas tomber l’alerte (relecture du lot A)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const emissions: string[] = [];
    const a = creerAlerteEspacePlein({
      emettre: async (e) => { emissions.push(e.cle); return { destinataires: 1, reserves: 1 }; }, fuseau: async () => 'Europe/Paris',
      offre: async () => { throw new Error('base'); }, pageOffre: 'x', pageSupport: 'y', alerterEquipe: async () => {}, packsEnVente: true,
    });
    await a('t1', 100);
    expect(emissions).toEqual(['espace_plein_entrant']);
  });

  it('le texte dit que le message n’est pas entré, la limite, et les deux issues : l’offre supérieure, ou supprimer des contacts', () => {
    const m = modeleDe('espace_plein_entrant')!;
    expect(m.categorie).toBe('service');
    const v = { limite: '100', lien_offre: 'https://c/offre', espace: 'Boulangerie', _fuseau: 'Europe/Paris' };
    const fr = rendre(m, m.textes.fr, v, 'fr').text;
    expect(fr).toMatch(/nouveau client vous a écrit sur WhatsApp/);
    expect(fr).toMatch(/100 contacts que permet son offre/);
    expect(fr).toMatch(/n’est pas entré dans Messaging Me/);
    expect(fr).toMatch(/offre supérieure.*supprimez/s);
    // Free, Pro ou Business (2026-11-13) : l'alerte ne connaît que la limite, elle ne nomme aucune offre.
    expect(fr).not.toMatch(/Free|Pro\b|Business/);
    expect(rendre(m, m.textes.en, v, 'en').text).toMatch(/100 contacts its plan allows/);
  });

  it('🔴 les alertes de franchissement de la Free, du Pro et du Business disent que tous les contacts comptent (2026-11-13)', () => {
    const v = { limite: '100', limite_pro: '5000', lien_offre: 'x', espace: 'A', _fuseau: 'Europe/Paris' };
    const toutes = ['limite_contacts_80', 'limite_contacts_100', 'limite_contacts_pro_80', 'limite_contacts_pro_100',
      'limite_contacts_business_80', 'limite_contacts_business_100'] as const;
    for (const cle of toutes) {
      const m = modeleDe(cle)!;
      expect(rendre(m, m.textes.fr, v, 'fr').text, cle).toMatch(/ceux qui vous ont écrit les premiers compris/);
      expect(rendre(m, m.textes.fr, v, 'fr').text, cle).not.toMatch(/jamais refusé ni compté|sans compter ceux/);
      expect(rendre(m, m.textes.fr, v, 'fr').text, cle).toMatch(/nouveau client qui vous écrit/);
      expect(rendre(m, m.textes.en, v, 'en').text, cle).toMatch(/including those who wrote to you first/);
      expect(rendre(m, m.textes.en, v, 'en').text, cle).not.toMatch(/never refused nor counted|not counting/);
    }
  });
});

describe('le paiement refusé', () => {
  it('🔴 un Solo (lot 2) : son propre e-mail, une fois par facture, au lieu de se taire', async () => {
    const e = emetteur();
    const p = creerPaiementRefuse({
      emettre: e.emettre, pageNumero: 'x', pageOffre: 'https://c/offre', coupureDuNumero: async () => null,
      optionVivante: async () => false, dejaPrevenu: async () => false, offreEffective: async () => 'solo',
    });
    await p({ tenantId: 't1', offre: 'pro', factureId: 'in_9' });
    expect(e.emissions).toEqual([
      { cle: 'paiement_refuse_solo', tenantId: 't1', occasion: 'facture:in_9', a: 'admins', valeurs: { lien_offre: 'https://c/offre' } },
    ]);
    const m = modeleDe('paiement_refuse_solo')!;
    expect(JSON.stringify(rendre(m, m.textes.fr, { espace: 'A', lien_offre: 'https://c/offre' }, 'fr'))).toMatch(/formule Solo/);
    expect(JSON.stringify(rendre(m, m.textes.en, { espace: 'A', lien_offre: 'https://c/offre' }, 'en'))).toMatch(/Solo plan/);
  });

  it('🔴 le numéro : la date de coupure de l’état de l’espace, une fois par facture ; le Pro : sa page Offre', async () => {
    const e = emetteur();
    const p = creerPaiementRefuse({
      emettre: e.emettre, pageNumero: 'https://c/numero', pageOffre: 'https://c/offre',
      coupureDuNumero: async () => new Date('2026-10-21T10:00:00Z'), optionVivante: async () => false, dejaPrevenu: async () => false, offreEffective: async () => 'pro',
    });
    await p({ tenantId: 't1', offre: 'numero', factureId: 'in_1' });
    await p({ tenantId: 't1', offre: 'pro', factureId: 'in_2' });
    expect(e.emissions).toEqual([
      { cle: 'paiement_refuse_numero', tenantId: 't1', occasion: 'facture:in_1', a: 'admins', valeurs: { date_coupure: '2026-10-21T10:00:00.000Z', lien_numero: 'https://c/numero' } },
      { cle: 'paiement_refuse_pro', tenantId: 't1', occasion: 'facture:in_2', a: 'admins', valeurs: { lien_offre: 'https://c/offre' } },
    ]);
  });

  it('🔴 le Pro d’un espace qui a une option Crédit WhatsApp vivante : la variante qui dit l’arrêt de l’option avec l’offre (texte validé par Julien le 2026-11-11, V11) ; une option illisible, le texte d’avant et le journal', async () => {
    // L'option résiliée d'office avec la formule n'envoie pas `option_wa_arretee` : cet e-mail est le seul avertissement.
    const e = emetteur();
    const p = creerPaiementRefuse({
      emettre: e.emettre, pageNumero: 'https://c/numero', pageOffre: 'https://c/offre', coupureDuNumero: async () => null,
      optionVivante: async (t) => t === 't1', dejaPrevenu: async () => false, offreEffective: async () => 'pro',
    });
    await p({ tenantId: 't1', offre: 'pro', factureId: 'in_2' });
    await p({ tenantId: 't2', offre: 'pro', factureId: 'in_4' });
    expect(e.emissions).toEqual([
      { cle: 'paiement_refuse_pro_option', tenantId: 't1', occasion: 'facture:in_2', a: 'admins', valeurs: { lien_offre: 'https://c/offre' } },
      { cle: 'paiement_refuse_pro', tenantId: 't2', occasion: 'facture:in_4', a: 'admins', valeurs: { lien_offre: 'https://c/offre' } },
    ]);
    // Une lecture de l'option en panne n'empêche pas l'e-mail : le texte d'avant part, et le journal le dit.
    const panne = emetteur();
    const illisible = creerPaiementRefuse({
      emettre: panne.emettre, pageNumero: 'x', pageOffre: 'https://c/offre', coupureDuNumero: async () => null,
      optionVivante: async () => { throw new Error('base indisponible'); }, dejaPrevenu: async () => false, offreEffective: async () => 'pro',
    });
    const { lignes } = await capturerJournal(() => illisible({ tenantId: 't1', offre: 'pro', factureId: 'in_5' }));
    expect(panne.emissions).toEqual([
      { cle: 'paiement_refuse_pro', tenantId: 't1', occasion: 'facture:in_5', a: 'admins', valeurs: { lien_offre: 'https://c/offre' } },
    ]);
    expect(lignes).toEqual([expect.objectContaining({ lvl: 'error', msg: 'paiement_refuse_option_illisible', tenantId: 't1', err: 'base indisponible' })]);
    // Stripe réessaie la même facture, et l'anti-doublon du journal est compté par modèle : une option prise ou résiliée
    // entre deux essais ne fait pas partir la seconde version, l'autre déjà partie suffit (dans les deux sens).
    for (const [avecOption, dejaParti] of [[true, 'paiement_refuse_pro'], [false, 'paiement_refuse_pro_option']] as const) {
      const deja = emetteur();
      const reservees = new Set([`t1|${dejaParti}|facture:in_6`]);
      const q = creerPaiementRefuse({
        emettre: deja.emettre, pageNumero: 'x', pageOffre: 'https://c/offre', coupureDuNumero: async () => null,
        optionVivante: async () => avecOption, dejaPrevenu: async (t, cle, occasion) => reservees.has(`${t}|${cle}|${occasion}`), offreEffective: async () => 'pro',
      });
      await q({ tenantId: 't1', offre: 'pro', factureId: 'in_6' });
      await q({ tenantId: 't1', offre: 'pro', factureId: 'in_7' });
      expect(deja.emissions, dejaParti).toEqual([{
        cle: avecOption ? 'paiement_refuse_pro_option' : 'paiement_refuse_pro', tenantId: 't1', occasion: 'facture:in_7', a: 'admins',
        valeurs: { lien_offre: 'https://c/offre' },
      }]);
    }
    // Le texte validé, mot pour mot ; le reste suit l'e-mail d'avant (sujet, bouton, premier paragraphe).
    const m = modeleDe('paiement_refuse_pro_option')!;
    expect(m.textes.fr.corps.split('\n\n')[2]).toBe('Sans paiement, l’espace repassera en offre Free, avec ses limites, et son option Ligne de crédit s’arrêtera avec elle : les messages WhatsApp des numéros de l’option s’arrêteront, réponses à vos clients comprises. Le solde de la ligne de crédit est conservé. Mettez à jour votre carte depuis la page « Offre » de la console, ou demandez-le à votre IA.');
    expect(m.textes.en.corps.split('\n\n')[2]).toBe('Without payment, the workspace will go back to the Free plan, with its limits, and its Credit line option will stop with it: the WhatsApp messages of the option’s numbers will stop, replies to your customers included. The credit line balance is kept. Update your card from the “Plan” page of the console, or ask your AI.');
    const avant = modeleDe('paiement_refuse_pro')!;
    for (const l of ['fr', 'en'] as const) {
      expect(m.textes[l].sujet, l).toBe(avant.textes[l].sujet);
      expect(m.textes[l].bouton, l).toEqual(avant.textes[l].bouton);
      expect(m.textes[l].corps.split('\n\n').slice(0, 2), l).toEqual(avant.textes[l].corps.split('\n\n').slice(0, 2));
    }
  });

  it('🔴 un Pro qui échoue dans un espace Entreprise ou Business (qui priment sur lui) : aucun e-mail, ni « repassera en offre Free » ni l’arrêt de l’option n’y seraient vrais ; une offre illisible, l’e-mail part comme avant (relecture du lot V11, jaune 3)', async () => {
    for (const offre of ['entreprise', 'business'] as const) {
      const e = emetteur();
      const p = creerPaiementRefuse({
        emettre: e.emettre, pageNumero: 'x', pageOffre: 'https://c/offre', coupureDuNumero: async () => null,
        optionVivante: async () => true, dejaPrevenu: async () => false, offreEffective: async () => offre,
      });
      const { lignes } = await capturerJournal(() => p({ tenantId: 't1', offre: 'pro', factureId: 'in_8' }));
      expect(e.emissions, offre).toEqual([]);
      expect(lignes, offre).toEqual([expect.objectContaining({ lvl: 'info', msg: 'paiement_refuse_pro_hors_pro', tenantId: 't1', offre })]);
    }
    const e = emetteur();
    const p = creerPaiementRefuse({
      emettre: e.emettre, pageNumero: 'x', pageOffre: 'https://c/offre', coupureDuNumero: async () => null,
      optionVivante: async () => false, dejaPrevenu: async () => false, offreEffective: async () => { throw new Error('base indisponible'); },
    });
    const { lignes } = await capturerJournal(() => p({ tenantId: 't1', offre: 'pro', factureId: 'in_9' }));
    expect(e.emissions).toEqual([
      { cle: 'paiement_refuse_pro', tenantId: 't1', occasion: 'facture:in_9', a: 'admins', valeurs: { lien_offre: 'https://c/offre' } },
    ]);
    expect(lignes).toEqual([expect.objectContaining({ lvl: 'error', msg: 'paiement_refuse_offre_illisible', tenantId: 't1', err: 'base indisponible' })]);
  });

  it('🔴 l’option du Crédit WhatsApp (lot 4a) : son e-mail, avec l’onglet Crédit WhatsApp de la page Offre, une fois par facture', async () => {
    const e = emetteur();
    const p = creerPaiementRefuse({ emettre: e.emettre, pageNumero: 'https://c/numero', pageOffre: 'https://c/offre', coupureDuNumero: async () => null, optionVivante: async () => true, dejaPrevenu: async () => false, offreEffective: async () => 'pro' });
    await p({ tenantId: 't1', offre: 'option_credit_whatsapp', factureId: 'in_3' });
    expect(e.emissions).toEqual([
      { cle: 'paiement_refuse_option_wa', tenantId: 't1', occasion: 'facture:in_3', a: 'admins', valeurs: { lien_credit_whatsapp: 'https://c/offre?tab=whatsapp' } },
    ]);
  });

  it('🔴 l’option payée sans droit : son e-mail aux admins, avec la page Offre, une fois par abonnement ; une panne ne lève pas', async () => {
    const e = emetteur();
    await creerOptionSansDroit({ emettre: e.emettre, pageOffre: 'https://c/offre' })('t1', 'sub_opt');
    expect(e.emissions).toEqual([
      { cle: 'option_wa_sans_droit', tenantId: 't1', occasion: 'option:sub_opt', a: 'admins', valeurs: { lien_offre: 'https://c/offre' } },
    ]);
    const panne = creerOptionSansDroit({ emettre: async () => { throw new Error('file pleine'); }, pageOffre: 'https://c/offre' });
    await expect(panne('t1', 'sub_opt')).resolves.toBeUndefined();
    // Sans promesse (décision de Julien du 2026-11-04) : le texte invite à nous contacter, il n'annonce aucun remboursement.
    const m = modeleDe('option_wa_sans_droit')!;
    for (const langue of ['fr', 'en'] as const) {
      expect(m.textes[langue].corps, langue).not.toMatch(/rembours|refund/i);
      expect(m.textes[langue].corps, langue).toMatch(/Support/);
    }
  });

  it('🔴 l’option arrêtée (lot C, moment 3) : son e-mail aux admins, vers Connecter WhatsApp, une fois par abonnement ; une panne ne lève pas', async () => {
    const e = emetteur();
    await creerOptionArretee({ emettre: e.emettre, pageNumero: 'https://c/connecter-whatsapp' })('t1', 'sub_opt');
    expect(e.emissions).toEqual([
      { cle: 'option_wa_arretee', tenantId: 't1', occasion: 'option:sub_opt', a: 'admins', valeurs: { lien_numero: 'https://c/connecter-whatsapp' } },
    ]);
    const panne = creerOptionArretee({ emettre: async () => { throw new Error('file pleine'); }, pageNumero: 'x' });
    await expect(panne('t1', 'sub_opt')).resolves.toBeUndefined();
    // Les deux chemins (spec, moment 3) et le crédit conservé, dans les deux langues.
    const m = modeleDe('option_wa_arretee')!;
    expect(m.textes.fr.corps).toMatch(/reprenez l’option, ou connectez votre numéro avec votre carte chez Meta/);
    expect(m.textes.fr.corps).toMatch(/votre solde est conservé/);
    expect(m.textes.en.corps).toMatch(/take the option again, or connect your number with your card at Meta/);
  });

  it('🔴 un numéro qui ne sera pas coupé (un numéro apporté envoie) : aucun e-mail, il annoncerait une coupure fausse', async () => {
    const e = emetteur();
    const p = creerPaiementRefuse({ emettre: e.emettre, pageNumero: 'x', pageOffre: 'y', coupureDuNumero: async () => null, optionVivante: async () => false, dejaPrevenu: async () => false, offreEffective: async () => 'pro' });
    await p({ tenantId: 't1', offre: 'numero', factureId: 'in_1' });
    expect(e.emissions).toEqual([]);
  });
});

describe('les limites de la Free et du Pro', () => {
  it('🔴 chaque offre reçoit les alertes de LA SIENNE ; l’Entreprise, celles de la limite posée par /ops (2026-11-26)', () => {
    // L'Entreprise a ses propres textes (« contactez-nous ») : un e-mail qui la dirait en Free ou en Pro serait faux.
    const limites = { envoisModelesMois: 1000, contacts: 20000, appelsJour: 1000 };
    expect(limitesAlertables('base', limites)).toEqual({ modelesMois: 1000, appelsJour: 1000, contacts: 20000, offre: 'free' });
    // Le Solo a les seuils de la Free, sur ses propres limites, plafond d'appels du jour compris.
    expect(limitesAlertables('solo', { ...limites, appelsJour: 5000 })).toEqual({ modelesMois: 1000, appelsJour: 5000, contacts: 20000, offre: 'solo' });
    // Le Pro n'a pas de limite de modèles ni de plafond du jour : ses alertes ne portent que sur les contacts.
    expect(limitesAlertables('pro', limites)).toEqual({ modelesMois: null, appelsJour: null, contacts: 20000, offre: 'pro' });
    // Le Business compte ceux qui lui écrivent depuis le 2026-11-13 : ses contacts sont surveillés, avec ses textes.
    expect(limitesAlertables('business', limites)).toEqual({ modelesMois: null, appelsJour: null, contacts: 20000, offre: 'business' });
    expect(limitesAlertables('entreprise', limites)).toEqual({ modelesMois: null, appelsJour: null, contacts: 20000, offre: 'entreprise' });
    // Sans limite posée par /ops, rien à surveiller.
    expect(limitesAlertables('entreprise', { envoisModelesMois: null, contacts: null, appelsJour: null }))
      .toEqual({ modelesMois: null, appelsJour: null, contacts: null, offre: 'entreprise' });
  });

  it('🔴 une Entreprise limitée : 80 %, puis 100 % (ou « les plus anciens laissent leur place » avec l’option), le Support, et un Telegram par franchissement', async () => {
    const { d, e, espaces, telegrams, remplacer } = banc({ ent: { modelesMois: null, contacts: 10, crees: 8, offre: 'entreprise' } });
    await balayerLimites(d);
    await balayerLimites(d);
    espaces.ent!.crees = 10;
    await balayerLimites(d);
    expect(e.emissions.map((x) => [x.cle, x.valeurs.limite, x.valeurs.lien_support])).toEqual([
      ['limite_contacts_entreprise_80', '10', 'https://c/support'],
      ['limite_contacts_entreprise_100', '10', 'https://c/support'],
    ]);
    expect(telegrams).toHaveLength(2);
    expect(telegrams[1]).toMatch(/Entreprise ent est à 100 % de sa limite \(10 sur 10\) : les nouveaux contacts sont refusés/);
    // Revenu sous le seuil puis de nouveau plein, l'option cochée : le texte qui dit que le plus ancien sort.
    espaces.ent!.crees = 5;
    await balayerLimites(d);
    remplacer.add('ent');
    espaces.ent!.crees = 10;
    await balayerLimites(d);
    expect(e.emissions.at(-1)!.cle).toBe('limite_contacts_entreprise_remplacement');
    expect(telegrams.at(-1)).toMatch(/chaque nouveau contact efface désormais le plus ancien/);
    // Sans limite posée par /ops, rien, quel que soit le nombre de contacts.
    const sans = banc({ ent: { modelesMois: null, contacts: null, crees: 50000, offre: 'entreprise' } });
    await balayerLimites(sans.d);
    expect([sans.e.emissions, sans.telegrams]).toEqual([[], []]);
    for (const cle of ['limite_contacts_entreprise_80', 'limite_contacts_entreprise_100', 'limite_contacts_entreprise_remplacement']) {
      const m = modeleDe(cle)!;
      for (const l of ['fr', 'en'] as const) {
        const texte = rendre(m, m.textes[l], { limite: '10000', espace: 'A', lien_support: 'https://c/support' }, l);
        expect(texte.text, cle + l).toMatch(/Support/);
        expect(texte.text, cle + l).not.toMatch(/offre supérieure|next plan|Business|Pro\b|pack|Voir les offres|See plans/i);
      }
    }
  });

  it('🔴 un Business reçoit le pack de contacts à 80 et 100 % quand il est en vente (2026-11-26), l’Entreprise sinon', async () => {
    const { d, e, telegrams } = banc({
      b80: { modelesMois: null, contacts: 7000, crees: 5600, offre: 'business' },
      b100: { modelesMois: null, contacts: 5000, crees: 5000, offre: 'business' },
    }, true);
    await balayerLimites(d);
    expect(e.emissions.map((x) => [x.tenantId, x.cle, x.valeurs.limite])).toEqual([
      ['b80', 'limite_contacts_business_pack_80', '7000'],
      ['b100', 'limite_contacts_business_pack_100', '5000'],
    ]);
    expect(e.emissions[0]!.valeurs).toEqual({
      limite: '7000', contacts_pack: CONTACTS_PAR_PACK.toLocaleString('fr-FR'),
      lien_pack: 'https://c/offre?pack=ajouter',
    });
    expect(telegrams).toEqual([]);
    for (const cle of ['limite_contacts_business_pack_80', 'limite_contacts_business_pack_100']) {
      const m = modeleDe(cle)!;
      const v = { limite: '5000', espace: 'A', contacts_pack: '1 000', prix_pack_mois: '20', lien_pack: 'https://c/offre?pack=ajouter' };
      expect(rendre(m, m.textes.fr, v, 'fr').text, cle).toMatch(/Ajoutez 1 000 contacts pour 20\s€ HT par mois/);
      expect(rendre(m, m.textes.fr, v, 'fr').text, cle).toMatch(/ceux qui vous ont écrit les premiers compris/);
      expect(rendre(m, m.textes.en, v, 'en').text, cle).toMatch(/Add 1 000 contacts for €20 excl. VAT a month/);
      for (const l of ['fr', 'en'] as const) {
        // Le Business ne prend que le prix mensuel, et le pack remplace l'Entreprise.
        expect(rendre(m, m.textes[l], v, l).text, cle + l).not.toMatch(/Entreprise|Enterprise|par an|a year|offre Pro|Pro plan/);
      }
    }
    // Hors vente : les textes d'avant, qui renvoient à l'Entreprise.
    const hors = banc({ b100: { modelesMois: null, contacts: 5000, crees: 5000, offre: 'business' } }, false);
    await balayerLimites(hors.d);
    expect(hors.e.emissions.map((x) => x.cle)).toEqual(['limite_contacts_business_100']);
  });

  it('🔴 un Pro reçoit l’alerte du Pro, qui renvoie au Business (spec Business) ; la Free cite la limite du Pro, lue dans la grille', async () => {
    const { d, e } = banc({
      pro: { modelesMois: null, contacts: 5000, crees: 4000, offre: 'pro' },
      free: { modelesMois: null, contacts: 100, crees: 100 },
      business: { modelesMois: null, contacts: 5000, crees: 5000, offre: 'business' },
    });
    await balayerLimites(d);
    expect(e.emissions.map((x) => [x.tenantId, x.cle, x.valeurs.limite])).toEqual([
      ['pro', 'limite_contacts_pro_80', '5000'],
      ['free', 'limite_contacts_100', '100'],
      ['business', 'limite_contacts_business_100', '5000'],
    ]);
    // Le Business renvoie à l'Entreprise, jamais à une offre plus basse.
    for (const cle of ['limite_contacts_business_80', 'limite_contacts_business_100']) {
      const m = modeleDe(cle)!;
      expect(rendre(m, m.textes.fr, { limite: '5000', espace: 'A', lien_offre: 'x' }, 'fr').text, cle).toMatch(/offre Entreprise/);
      expect(rendre(m, m.textes.en, { limite: '5000', espace: 'A', lien_offre: 'x' }, 'en').text, cle).toMatch(/Enterprise plan/);
      for (const l of ['fr', 'en'] as const) {
        expect(rendre(m, m.textes[l], { limite: '5000', espace: 'A', lien_offre: 'x' }, l).text, cle + l).not.toMatch(/Passez en Pro|Upgrade to Pro|offre Free|Free plan|offre Pro|Pro plan/);
      }
    }
    expect(e.emissions[1]!.valeurs.limite_pro).toBe(String(DROITS.pro.limites.contacts));
    for (const cle of ['limite_contacts_pro_80', 'limite_contacts_pro_100']) {
      const m = modeleDe(cle)!;
      for (const l of ['fr', 'en'] as const) {
        const texte = rendre(m, m.textes[l], { limite: '5000', espace: 'A', lien_offre: 'https://c/offre' }, l);
        expect(texte.text, cle + l).toMatch(/Business/);
        expect(texte.text, cle + l).not.toMatch(/Entreprise|Enterprise|Passez en Pro|Upgrade to Pro|offre Free|Free plan/);
      }
    }
    // Le Pro propose son pack de contacts (2026-11-25) : sa taille et ses prix lus dans la grille, jamais recopiés, et un
    // bouton qui ouvre l'achat sur la page Offre.
    expect(e.emissions[0]!.valeurs).toMatchObject({
      contacts_pack: CONTACTS_PAR_PACK.toLocaleString('fr-FR'),
    });
    expect(e.emissions[0]!.valeurs.lien_pack).toMatch(/\/offre\?pack=ajouter$/);
    for (const cle of ['limite_contacts_pro_80', 'limite_contacts_pro_100']) {
      const m = modeleDe(cle)!;
      const v = { limite: '1000', espace: 'A', lien_offre: 'https://c/offre', contacts_pack: '1 000', prix_pack_mois: '20', prix_pack_an: '240', lien_pack: 'https://c/offre?pack=ajouter' };
      const fr = rendre(m, m.textes.fr, v, 'fr');
      expect(fr.text, cle).toMatch(/Ajoutez 1 000 contacts pour 20\s€ HT par mois \(240\s€ HT par an/);
      expect(fr.html, cle).toContain('https://c/offre?pack=ajouter');
      expect(rendre(m, m.textes.en, v, 'en').text, cle).toMatch(/Add 1 000 contacts for €20 excl\. VAT a month/);
    }
    // La Free ne dit plus que le Pro n'a pas de limite de contacts : il en a une, et l'e-mail la cite.
    for (const cle of ['limite_contacts_80', 'limite_contacts_100']) {
      const m = modeleDe(cle)!;
      const fr = rendre(m, m.textes.fr, { limite: '100', limite_pro: '5000', espace: 'A', lien_offre: 'https://c/offre' }, 'fr');
      expect(fr.text, cle).toContain('5000');
      expect(fr.text, cle).not.toMatch(/n’a pas cette limite|ne plus avoir de limite/);
    }
  });

  it('le seuil se compte à l’entier supérieur', () => {
    expect(seuilAtteint(79, 100, 80)).toBe(false);
    expect(seuilAtteint(80, 100, 80)).toBe(true);
    expect(seuilAtteint(800, 1000, 80)).toBe(true);
    expect(seuilAtteint(5, 0, 80)).toBe(false);
  });

  /** Un banc : des espaces, leurs usages, et l'état des seuils comme en base (migration 0235). */
  function banc(espaces: Record<string, {
    modelesMois: number | null; contacts: number | null; modeles?: number | null; crees?: number; offre?: 'free' | 'solo' | 'pro' | 'business' | 'entreprise';
    /** Le plafond d'appels du jour de l'espace, et ses appels d'aujourd'hui (`null` : pas encore en vigueur, ou compteur muet). */
    appelsJour?: number | null; appels?: number | null;
  }>, packsEnVente = false) {
    const e = emetteur();
    const appelsLus: string[] = [];
    const seuils = new Map<string, { atteint: boolean; generation: number }>();
    const telegrams: string[] = [];
    const remplacer = new Set<string>();
    const d: DepsLimites = {
      espaces: async () => Object.keys(espaces),
      limites: async (t) => ({ modelesMois: espaces[t]!.modelesMois, appelsJour: espaces[t]!.appelsJour ?? null, contacts: espaces[t]!.contacts, offre: espaces[t]!.offre ?? 'free' }),
      modelesDuMois: async (t) => espaces[t]!.modeles ?? 0,
      appelsDuJour: async (t) => { appelsLus.push(t); return espaces[t]!.appels ?? null; },
      contactsCrees: async (t) => espaces[t]!.crees ?? 0,
      franchir: async (t, seuil, atteint) => {
        const k = `${t}/${seuil}`;
        const l = seuils.get(k) ?? { atteint: false, generation: 0 };
        if (!atteint) { seuils.set(k, { ...l, atteint: false }); return null; }
        if (l.atteint) return null;
        seuils.set(k, { atteint: true, generation: l.generation + 1 });
        return l.generation + 1;
      },
      emettre: e.emettre,
      pageOffre: 'https://c/offre',
      pageSupport: 'https://c/support',
      remplacerAnciens: async (t) => remplacer.has(t),
      alerterEquipe: async (t) => { telegrams.push(t); },
      packsEnVente,
      moisDeParis: () => '2026-10',
      semaineDeParis: () => '2026-S44',
    };
    return { d, e, espaces, telegrams, remplacer, appelsLus };
  }

  it('🔴 le plafond d’appels du jour d’une Free : 80 % une fois par MOIS, atteint une fois par SEMAINE, avec la limite, celle du Solo et la page Offre', async () => {
    const { d, e, espaces, telegrams } = banc({ f: { modelesMois: null, contacts: null, appelsJour: 1000, appels: 799 } });
    await balayerLimites(d);
    expect(e.emissions).toEqual([]);
    espaces.f!.appels = 800;
    await balayerLimites(d);
    // Le compteur compte aussi les appels refusés : au-delà du plafond, c'est toujours « atteint ».
    espaces.f!.appels = 1375;
    await balayerLimites(d);
    expect(e.emissions).toEqual([
      { cle: 'limite_appels_80', tenantId: 'f', occasion: 'mois:2026-10', a: 'admins', valeurs: { limite: '1\u202f000', limite_solo: '5\u202f000', lien_offre: 'https://c/offre' } },
      { cle: 'limite_appels_100', tenantId: 'f', occasion: 'semaine:2026-S44', a: 'admins', valeurs: { limite: '1\u202f000', limite_solo: '5\u202f000', lien_offre: 'https://c/offre' } },
    ]);
    // Nous sommes prévenus quand l'e-mail du plafond atteint est réservé, pas à 80 %.
    expect(telegrams).toHaveLength(1);
    expect(telegrams[0]).toMatch(/l'espace f \(Free\) a atteint son plafond de 1000 appels par jour/);
  });

  it('🔴 un e-mail du plafond atteint déjà parti cette semaine (aucune réservation) ne nous alerte pas une seconde fois', async () => {
    const { d, telegrams } = banc({ f: { modelesMois: null, contacts: null, appelsJour: 1000, appels: 1000 } });
    d.emettre = async () => ({ destinataires: 1, reserves: 0 });
    await balayerLimites(d);
    expect(telegrams).toEqual([]);
  });

  it('🔴 le Solo a ses propres textes du plafond du jour, qui proposent le Pro ; le Pro et un compte inconnu ne reçoivent rien', async () => {
    const { d, e, appelsLus } = banc({
      s: { modelesMois: null, contacts: null, appelsJour: 5000, appels: 5000, offre: 'solo' },
      // Avant la date d'application, ou compteur muet : le compte est inconnu, rien ne part.
      attend: { modelesMois: null, contacts: null, appelsJour: 1000, appels: null },
      // Un Pro n'a pas de plafond du jour : son compte n'est même pas lu.
      p: { modelesMois: null, contacts: null, appelsJour: null, appels: 99999, offre: 'pro' },
    });
    await balayerLimites(d);
    expect(e.emissions.map((x) => [x.cle, x.tenantId, x.occasion])).toEqual([['limite_appels_solo_100', 's', 'semaine:2026-S44']]);
    expect(appelsLus).toEqual(['s', 'attend']);
  });

  it('🔴 les cinq textes du plafond du jour : la limite, quand elle repart, la formule suivante et son bouton, et AUCUN moyen de rester gratuit', () => {
    const valeurs = {
      espace: 'A', appels_heure: '310', appels_jour: '4 300', date: '2026-12-29T10:00:00.000Z', limite: '1 000', limite_solo: '5 000',
      limite_heure: '100', limite_jour: '1 000', limite_heure_solo: '250', limite_jour_solo: '5 000', prix_solo: '15 €', lien_offre: 'https://c/offre',
    };
    for (const cle of ['annonce_plafond_appels', 'limite_appels_80', 'limite_appels_100', 'limite_appels_solo_80', 'limite_appels_solo_100'] as const) {
      const m = modeleDe(cle)!;
      expect(m.categorie, cle).toBe('service');
      for (const l of ['fr', 'en'] as const) {
        const texte = JSON.stringify(rendre(m, m.textes[l], valeurs, l));
        expect(texte, `${cle} ${l}`).not.toMatch(/webhook|relis|relire|re-read|polling|poll |moins souvent|less often|écrivez-nous|contact us|continuent|keep arriving/i);
        expect(texte, `${cle} ${l}`).toMatch(/minuit, heure de Paris|midnight, Paris time/);
        expect(texte, `${cle} ${l}`).not.toMatch(/\{\{|\}\}/);
        expect(texte, `${cle} ${l}`).toContain('https://c/offre');
        expect(texte, `${cle} ${l}`).toMatch(cle.includes('solo') ? /Pro/ : /Solo/);
        if (cle.includes('solo')) expect(texte, `${cle} ${l}`).not.toMatch(/Free/);
      }
      expect(m.textes.fr.bouton?.libelle, cle).toBe(cle.includes('solo') ? 'Voir les offres' : 'Passer en Solo');
    }
    // L'annonce dit le chiffre de l'espace et la date ; les textes validés par Julien, mot pour mot.
    const annonce = rendre(modeleDe('annonce_plafond_appels')!, modeleDe('annonce_plafond_appels')!.textes.fr, valeurs, 'fr');
    expect(annonce.sujet).toBe('À partir du 29 décembre 2026, 100 appels par heure et 1 000 par jour en offre Free');
    expect(annonce.text).toContain('L’espace A a fait jusqu’à 310 appels en une heure et 4 300 en un jour à notre API ces sept derniers jours. À partir du 29 décembre 2026, l’offre Free permet 100 appels par heure et 1 000 par jour. Au-delà, les appels seront refusés jusqu’à l’heure suivante, ou jusqu’à minuit, heure de Paris.');
    // Le prix vient de la grille, écrit avec sa devise (une espace insécable avant « € »).
    expect(annonce.text).toMatch(/Pour continuer sans interruption, la formule Solo permet 250 appels par heure et 5 000 par jour, pour 15\s€ HT par mois\./);
    const atteint = rendre(modeleDe('limite_appels_100')!, modeleDe('limite_appels_100')!.textes.fr, valeurs, 'fr');
    expect(atteint.sujet).toBe('Votre espace a atteint sa limite d’appels du jour');
    expect(atteint.text).toContain('L’espace A a atteint les 1 000 appels à l’API que l’offre Free permet par jour. Les appels sont refusés jusqu’à minuit, heure de Paris.');
    expect(atteint.text).toMatch(/La formule Solo en permet 5 000 par jour, pour 15\s€ HT par mois\./);
  });

  it('🔴 le Solo (lot 2) : ses propres textes pour les modèles du mois et les contacts, « dépassée » compris', async () => {
    const { d, e, espaces } = banc({ solo: { modelesMois: 1000, contacts: 250, modeles: 800, crees: 200, offre: 'solo' } });
    await balayerLimites(d);
    espaces.solo!.modeles = 1000;
    espaces.solo!.crees = 300;
    await balayerLimites(d);
    expect(e.emissions.map((x) => x.cle)).toEqual([
      'limite_modeles_solo_80', 'limite_contacts_solo_80', 'limite_modeles_solo_100', 'limite_contacts_solo_depassee',
    ]);
    // Chaque texte du Solo se rend dans les deux langues, dit sa formule, jamais « Free » pour lui, et propose le Pro.
    for (const cle of ['limite_modeles_solo_80', 'limite_modeles_solo_100', 'limite_contacts_solo_80', 'limite_contacts_solo_100', 'limite_contacts_solo_depassee'] as const) {
      const m = modeleDe(cle)!;
      for (const l of ['fr', 'en'] as const) {
        const texte = rendre(m, m.textes[l], { limite: '250', limite_pro: '1 000', contacts: '300', a_supprimer: '50', espace: 'A', lien_offre: 'https://c/offre' }, l);
        expect(JSON.stringify(texte), `${cle} ${l}`).toMatch(/Solo/);
        expect(JSON.stringify(texte), `${cle} ${l}`).not.toMatch(/Free/);
        expect(JSON.stringify(texte), `${cle} ${l}`).toMatch(/Pro/);
      }
    }
  });

  it('🔴 les modèles : rien sous 80 %, l’alerte de 80 %, puis celle de 100 % seule, avec le mois pour occasion ; un Pro, rien', async () => {
    const { d, e, espaces } = banc({ free: { modelesMois: 1000, contacts: 100, modeles: 799 }, pro: { modelesMois: null, contacts: null } });
    await balayerLimites(d);
    expect(e.emissions).toEqual([]);
    espaces.free!.modeles = 800;
    await balayerLimites(d);
    espaces.free!.modeles = 1000;
    await balayerLimites(d);
    expect(e.emissions.map((x) => [x.cle, x.occasion, x.valeurs.limite])).toEqual([
      ['limite_modeles_80', 'mois:2026-10', '1000'],
      ['limite_modeles_100', 'mois:2026-10', '1000'],
    ]);
    expect(e.emissions.every((x) => x.tenantId === 'free')).toBe(true);
  });

  it('🔴 les contacts : une fois par franchissement ; rester au-dessus ne redit rien, repasser dessous puis dessus le redit', async () => {
    const { d, e, espaces } = banc({ free: { modelesMois: null, contacts: 100, crees: 85 } });
    await balayerLimites(d);
    await balayerLimites(d);
    expect(e.emissions.map((x) => [x.cle, x.occasion])).toEqual([['limite_contacts_80', 'franchissement:1']]);
    espaces.free!.crees = 50;
    await balayerLimites(d);
    espaces.free!.crees = 85;
    await balayerLimites(d);
    // Un bond de 50 à 100 franchit les deux seuils d'un coup : seul le plus haut s'écrit.
    espaces.free!.crees = 50;
    await balayerLimites(d);
    espaces.free!.crees = 100;
    await balayerLimites(d);
    expect(e.emissions.map((x) => [x.cle, x.occasion])).toEqual([
      ['limite_contacts_80', 'franchissement:1'],
      ['limite_contacts_80', 'franchissement:2'],
      ['limite_contacts_100', 'franchissement:1'],
    ]);
  });

  it('🔴 une émission ratée relâche les seuils franchis : le tour suivant reprend l’alerte, avec une génération neuve', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { d, e } = banc({ free: { modelesMois: null, contacts: 100, crees: 100 } });
    const emettre = d.emettre;
    let enPanne = true;
    d.emettre = async (x) => { if (enPanne) throw new Error('pool saturé'); return emettre(x); };
    await balayerLimites(d);
    expect(e.emissions).toEqual([]);
    enPanne = false;
    await balayerLimites(d);
    expect(e.emissions.map((x) => [x.cle, x.occasion])).toEqual([['limite_contacts_100', 'franchissement:2']]);
  });

  it('🔴 une offre sans limite (Pro) relâche ses seuils : revenue en Free au-dessus, l’alerte de 100 % repart', async () => {
    const { d, e, espaces } = banc({ free: { modelesMois: null, contacts: 100, crees: 100 } });
    await balayerLimites(d);
    espaces.free!.contacts = null;
    await balayerLimites(d);
    espaces.free!.contacts = 100;
    await balayerLimites(d);
    expect(e.emissions.map((x) => [x.cle, x.occasion])).toEqual([
      ['limite_contacts_100', 'franchissement:1'],
      ['limite_contacts_100', 'franchissement:2'],
    ]);
  });

  it('🔴 les seuils sont ceux de l’offre : un Pro à sa limite, revenu en Free, reçoit l’alerte de la Free (et l’inverse)', async () => {
    // Des seuils communs aux deux offres laisseraient le Pro à 5 000 contacts « déjà franchi » une fois revenu en Free :
    // aucun « Passez en Pro » au moment où il sert le plus.
    const { d, e, espaces } = banc({ t: { modelesMois: null, contacts: 5000, crees: 5000, offre: 'pro' } });
    await balayerLimites(d);
    espaces.t = { modelesMois: 1000, contacts: 100, crees: 5000, offre: 'free' };
    await balayerLimites(d);
    espaces.t = { modelesMois: null, contacts: 5000, crees: 4100, offre: 'pro' };
    await balayerLimites(d);
    expect(e.emissions.map((x) => [x.cle, x.occasion])).toEqual([
      ['limite_contacts_pro_100', 'franchissement:1'],
      // Revenu en Free avec 5 000 contacts pour 100 : au-delà de la limite, c'est « dépassée » (2026-10-26), pas 100 %.
      ['limite_contacts_depassee', 'franchissement:1'],
      // Le seuil de 80 % du Pro avait été posé au premier tour (seul le plus haut s'écrit) : relâché, il repart neuf.
      ['limite_contacts_pro_80', 'franchissement:2'],
    ]);
  });

  /**
   * 🔴 AU-DELÀ DE LA LIMITE, LA FREE REÇOIT « DÉPASSÉE », UNE FOIS (plan du 2026-10-26) : il dit combien de contacts
   * supprimer et comment (Claude), au lieu du « limite atteinte » de 100 %, qui ne le dit pas.
   */
  it('🔴 un espace qui passe à 3 000 contacts reçoit limite_contacts_depassee une fois, pas limite_contacts_100', async () => {
    const { d, e, espaces } = banc({ free: { modelesMois: null, contacts: 100, crees: 50 } });
    await balayerLimites(d);
    espaces.free!.crees = 3000;
    await balayerLimites(d);
    await balayerLimites(d);
    expect(e.emissions.map((x) => [x.cle, x.occasion])).toEqual([['limite_contacts_depassee', 'franchissement:1']]);
    expect(e.emissions[0]!.valeurs).toEqual({
      contacts: '3000', limite: '100', a_supprimer: '2900', limite_pro: String(DROITS.pro.limites.contacts), lien_offre: 'https://c/offre',
    });
  });

  it('🔴 « dépassée » se compte strictement au-dessus de la limite : pile à 100, c’est l’alerte de 100 % ; revenu à 100 puis de nouveau au-dessus, le redit', async () => {
    const { d, e, espaces } = banc({ free: { modelesMois: null, contacts: 100, crees: 100 } });
    await balayerLimites(d);
    espaces.free!.crees = 101;
    await balayerLimites(d);
    espaces.free!.crees = 100;
    await balayerLimites(d);
    espaces.free!.crees = 150;
    await balayerLimites(d);
    expect(e.emissions.map((x) => [x.cle, x.occasion, x.valeurs.a_supprimer])).toEqual([
      ['limite_contacts_100', 'franchissement:1', undefined],
      ['limite_contacts_depassee', 'franchissement:1', '1'],
      ['limite_contacts_depassee', 'franchissement:2', '50'],
    ]);
  });

  it('🔴 « dépassée » se relâche hors de la Free : une Free à 3 000 passée en Pro, puis revenue, le reçoit de nouveau', async () => {
    const { d, e, espaces } = banc({ t: { modelesMois: null, contacts: 100, crees: 3000 } });
    await balayerLimites(d);
    espaces.t = { modelesMois: null, contacts: 5000, crees: 3000, offre: 'pro' };
    await balayerLimites(d);
    espaces.t = { modelesMois: 1000, contacts: 100, crees: 3000 };
    await balayerLimites(d);
    expect(e.emissions.map((x) => [x.cle, x.occasion])).toEqual([
      ['limite_contacts_depassee', 'franchissement:1'],
      ['limite_contacts_depassee', 'franchissement:2'],
    ]);
  });

  it('le Pro n’a pas de seuil « dépassée » : au-delà de sa limite, c’est son alerte de 100 %', async () => {
    const { d, e } = banc({ pro: { modelesMois: null, contacts: 5000, crees: 9000, offre: 'pro' } });
    await balayerLimites(d);
    expect(e.emissions.map((x) => x.cle)).toEqual(['limite_contacts_pro_100']);
  });

  it('le texte de « dépassée » dit combien supprimer, par Claude, sans plafond du jour, et ce que coûte d’attendre', () => {
    const m = modeleDe('limite_contacts_depassee')!;
    expect(m.categorie).toBe('service');
    const v = { contacts: '3000', limite: '100', a_supprimer: '2900', limite_pro: '5000', lien_offre: 'https://c/offre', espace: 'A', _fuseau: 'Europe/Paris' };
    const fr = rendre(m, m.textes.fr, v, 'fr').text;
    expect(fr).toMatch(/compte 3000 contacts, pour 100 dans l’offre Free/);
    expect(fr).toMatch(/Supprimez-en au moins 2900 pour revenir à la limite/);
    expect(fr).toMatch(/en le demandant à votre IA/);
    expect(fr).toMatch(/ne sont pas limitées par jour/);
    expect(fr).toMatch(/un nouveau client qui vous écrit n’entre pas dans Messaging Me/);
    const en = rendre(m, m.textes.en, v, 'en').text;
    expect(en).toMatch(/Delete at least 2900 of them/);
    expect(en).toMatch(/by asking your AI/);
  });

  it('🔴 les alertes d’un espace plein ne disent plus de supprimer par l’API : par votre IA', () => {
    const v = { limite: '100', limite_pro: '5000', lien_offre: 'x', espace: 'A', _fuseau: 'Europe/Paris' };
    for (const cle of ['limite_contacts_100', 'espace_plein_entrant'] as const) {
      const m = modeleDe(cle)!;
      for (const l of ['fr', 'en'] as const) {
        const texte = rendre(m, m.textes[l], v, l).text;
        expect(texte, `${cle} ${l}`).not.toMatch(/par l’API|through the API/);
        expect(texte, `${cle} ${l}`).toMatch(l === 'fr' ? /votre IA/ : /your AI/);
      }
    }
  });

  it('un espace en panne n’arrête pas les autres', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { d, e } = banc({ casse: { modelesMois: 1000, contacts: null }, free: { modelesMois: 1000, contacts: null, modeles: 900 } });
    const limites = d.limites;
    d.limites = async (t) => { if (t === 'casse') throw new Error('base'); return limites(t); };
    await balayerLimites(d);
    expect(e.emissions.map((x) => x.tenantId)).toEqual(['free']);
  });
});

describe('la conversation passée à l’équipe', () => {
  const MAINTENANT = new Date('2026-10-14T10:00:00Z');
  function prevenir(c: ContextePassage | null, dejaCeJour = 0, inbox: boolean | 'panne' = true) {
    const e = emetteur();
    const p = creerPrevenirEquipe({
      contexte: async () => c, transfertsDuJour: async () => dejaCeJour, emettre: e.emettre,
      lienConversation: (t, id) => `https://c/inbox?c=${id}&e=${t}`, now: () => MAINTENANT,
      inboxOuverte: async () => { if (inbox === 'panne') throw new Error('offre illisible'); return inbox; },
      lienOffre: 'https://c/offre',
    });
    return { p, e };
  }
  const contexte = (o: Partial<ContextePassage> = {}): ContextePassage => ({
    conversationId: 'conv-1', nom: 'Camille', waId: '33612345678', dernierEntrantLe: new Date(MAINTENANT.getTime() - 2 * 60_000), ...o,
  });

  it('🔴 le contact vient d’écrire : un e-mail, la fin de la fenêtre à 24 h de son message, et son message pour occasion', async () => {
    const { p, e } = prevenir(contexte());
    await p('t1', '33612345678');
    expect(e.emissions).toEqual([{
      cle: 'transfert_equipe', tenantId: 't1', a: 'admins', occasion: 'attente:conv-1:2026-10-14T09:58:00.000Z',
      valeurs: { contact: 'Camille', fin_fenetre: '2026-10-15T09:58:00.000Z', lien_conversation: 'https://c/inbox?c=conv-1&e=t1' },
    }]);
  });

  it('🔴 la garde contre l’envoi de masse : un contact qui n’a pas écrit depuis 15 minutes, ou jamais, ne déclenche rien', async () => {
    for (const c of [
      contexte({ dernierEntrantLe: new Date(MAINTENANT.getTime() - ATTENTE_RECENTE_MS - 1) }),
      contexte({ dernierEntrantLe: null }),
      null,
    ]) {
      const { p, e } = prevenir(c);
      await p('t1', 'w');
      expect(e.emissions).toEqual([]);
    }
  });

  it('sans nom de profil, le numéro masqué ; une panne ne lève pas', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { p, e } = prevenir(contexte({ nom: '  ' }));
    await p('t1', '33612345678');
    expect(e.emissions[0]!.valeurs.contact).toBe('+33 •• •• •• 78');
    expect(numeroMasque('12')).toBe('••••');
    const enPanne = creerPrevenirEquipe({
      contexte: async () => { throw new Error('base'); }, transfertsDuJour: async () => 0, emettre: async () => ({ destinataires: 0, reserves: 0 }),
      lienConversation: () => '', inboxOuverte: async () => true, lienOffre: '',
    });
    await expect(enPanne('t1', 'w')).resolves.toBeUndefined();
  });

  it('🔴 un espace dont l’offre n’ouvre pas l’Inbox (la Free) reçoit sa version : répondre depuis Claude, et le lien de l’offre', async () => {
    const { p, e } = prevenir(contexte(), 0, false);
    await p('t1', '33612345678');
    expect(e.emissions).toEqual([{
      cle: 'transfert_equipe_free', tenantId: 't1', a: 'admins', occasion: 'attente:conv-1:2026-10-14T09:58:00.000Z',
      valeurs: { contact: 'Camille', fin_fenetre: '2026-10-15T09:58:00.000Z', lien_offre: 'https://c/offre' },
    }]);
    const m = modeleDe('transfert_equipe_free')!;
    expect(m.categorie).toBe(modeleDe('transfert_equipe')!.categorie);
    expect(m.textes.fr.corps).toMatch(/votre IA/);
    expect(m.textes.en.corps).toMatch(/your AI/);
    expect(m.textes.fr.bouton?.lien).toBe('{{lien_offre}}');
    // Le nom d'un contact peut être son numéro masqué : on ne le fait pas recopier. Et la règle des 24 heures ne vaut que
    // pour une réponse par l'API (Claude, l'application) : depuis l'application WhatsApp Business, elle ne s'applique pas.
    for (const corps of [m.textes.fr.corps, m.textes.en.corps]) {
      expect(corps).not.toMatch(/réponds à \{\{contact\}\}|reply to \{\{contact\}\}/);
      expect(corps).not.toMatch(/WhatsApp n’accepte plus|WhatsApp only accepts/);
    }
  });

  it('🔴 un visiteur du site : sa version, sans fenêtre de 24 heures ni numéro, et sans lien vers une Inbox que l’offre n’ouvre pas', async () => {
    const V = 'site_4f1c0633000001abcdef0123456789ab';
    const avec = prevenir(contexte({ waId: V, nom: null }));
    await avec.p('t1', V);
    expect(avec.e.emissions).toEqual([{
      cle: 'transfert_equipe_site', tenantId: 't1', a: 'admins', occasion: 'attente:conv-1:2026-10-14T09:58:00.000Z',
      valeurs: { contact: '4f1c', lien_conversation: 'https://c/inbox?c=conv-1&e=t1' },
    }]);
    const sans = prevenir(contexte({ waId: V, nom: 'Léa' }), 0, false);
    await sans.p('t1', V);
    expect(sans.e.emissions.map((x) => [x.cle, x.valeurs])).toEqual([['transfert_equipe_site', { contact: 'Léa', lien_conversation: '' }]]);
    const m = modeleDe('transfert_equipe_site')!;
    expect(m.categorie).toBe('transfert');
    for (const l of ['fr', 'en'] as const) {
      const { html, text } = rendre(m, m.textes[l], { contact: 'Léa', lien_conversation: '', espace: 'A', _fuseau: 'Europe/Paris' }, l);
      expect(html, l).not.toContain(m.textes[l].bouton!.libelle);
      expect(text, l).toMatch(l === 'fr' ? /votre IA/ : /your AI/);
      expect(text, l).not.toMatch(/WhatsApp Business|modèle|template/);
    }
    // Le plafond du jour vaut aussi pour lui.
    const plein = prevenir(contexte({ waId: V }), PLAFOND_TRANSFERTS_JOUR);
    await plein.p('t1', V);
    expect(plein.e.emissions).toEqual([]);
  });

  it('les deux e-mails de transfert bornent la règle des 24 heures : un numéro relié par l’application WhatsApp Business n’en a pas (lot 3)', () => {
    for (const cle of ['transfert_equipe', 'transfert_equipe_free'] as const) {
      const m = modeleDe(cle)!;
      expect(m.textes.fr.corps, cle).toMatch(/l’application WhatsApp Business n’a pas cette limite/);
      expect(m.textes.en.corps, cle).toMatch(/WhatsApp Business app has no such limit/);
      for (const corps of [m.textes.fr.corps, m.textes.en.corps]) expect(corps, cle).not.toMatch(/WhatsApp n’accepte plus|WhatsApp only accepts/);
    }
  });

  it('une offre illisible garde l’e-mail d’aujourd’hui, avec le lien vers l’Inbox', async () => {
    const { p, e } = prevenir(contexte(), 0, 'panne');
    await p('t1', '33612345678');
    expect(e.emissions.map((x) => x.cle)).toEqual(['transfert_equipe']);
  });

  it('🔴 le plafond du jour vaut pour toutes les versions : la Free n’y échappe pas', async () => {
    expect(CLES_TRANSFERT).toEqual(['transfert_equipe', 'transfert_equipe_free', 'transfert_equipe_site']);
    const au = prevenir(contexte(), PLAFOND_TRANSFERTS_JOUR, false);
    await au.p('t1', '33612345678');
    expect(au.e.emissions).toHaveLength(0);
  });

  it('🔴 et le compte du jour lit bien TOUTES les clés : ce que la requête envoie à la base', async () => {
    // Le test ci-dessus donne un compte tout fait : il resterait vert si la requête ne comptait plus qu'une clé. Celui-ci
    // lit les paramètres que le VRAI dépôt envoie (le test d'intégration, en CI, les exécute contre Postgres).
    const requetes: Array<{ sql: string; params: unknown[] }> = [];
    const pool = { query: async (sql: string, params: unknown[]) => { requetes.push({ sql, params }); return { rows: [{ n: 3 }] }; } } as unknown as Pool;
    expect(await new PgEmailsProduitStore(pool).transfertsDuJour('t1')).toBe(3);
    expect(requetes).toHaveLength(1);
    expect(requetes[0]!.sql).toMatch(/cle = any\(\$2::text\[\]\)/);
    expect(requetes[0]!.params).toEqual(['t1', ['transfert_equipe', 'transfert_equipe_free', 'transfert_equipe_site']]);
  });

  it('🔴 au-delà de dix passages dans la journée, plus aucun e-mail (décision du 2026-10-14)', async () => {
    expect(PLAFOND_TRANSFERTS_JOUR).toBe(10);
    const sous = prevenir(contexte(), PLAFOND_TRANSFERTS_JOUR - 1);
    await sous.p('t1', '33612345678');
    expect(sous.e.emissions).toHaveLength(1);
    const au = prevenir(contexte(), PLAFOND_TRANSFERTS_JOUR);
    await au.p('t1', '33612345678');
    expect(au.e.emissions).toHaveLength(0);
  });

  it('le texte dit l’heure de fin de la fenêtre, dans la langue et le fuseau', () => {
    const m = modeleDe('transfert_equipe')!;
    const v = { contact: 'Camille', fin_fenetre: '2026-10-15T09:58:00.000Z', lien_conversation: 'https://c/inbox?c=1', espace: 'A', _fuseau: 'Europe/Paris' };
    expect(rendre(m, m.textes.fr, v, 'fr').text).toMatch(/15 octobre (à )?11:58/);
    expect(rendre(m, m.textes.en, v, 'en').text).toMatch(/15 October(,| at)? 11:58/);
  });
});
