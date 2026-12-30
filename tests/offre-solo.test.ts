import { describe, it, expect, afterEach } from 'vitest';
import { DROITS, ORDRE_DES_OFFRES, OFFRES_NUMERO_INCLUS, OFFRES_RCS, OFFRES_CONTACTS_INACTIFS, estOffre } from '../src/offres/offres';
import { corpsRefusFonction, phraseLimite, soloEnVente } from '../src/offres/refus';
import { grilleDesOffres } from '../src/offres/vue';
import { descenteDepuisSql, dureeConservationSql, retentionEffective } from '../src/inbox/retention';
import { limitesAlertables } from '../src/emails-produit/alertes';
import { config } from '../src/config';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { creerVueOffre } from '../src/offres/vue';

/**
 * L'OFFRE SOLO (spec `docs/superpowers/specs/2026-12-16-offre-solo-design.md`, lot 1a) : la console du Pro avec des limites
 * proches de la Free. Ce que ce fichier tient : sa place dans l'ordre des offres, les refus qui la proposent seulement en
 * vente, sa conservation (sa propre branche, jamais celle du Business) et ce qu'elle n'ouvre pas.
 */
const avant = { cle: config.STRIPE_SECRET_KEY, mois: config.STRIPE_PRIX_SOLO_MOIS, an: config.STRIPE_PRIX_SOLO_AN };
function mettreEnVente(): void {
  config.STRIPE_SECRET_KEY = 'rk_test_fausse';
  config.STRIPE_PRIX_SOLO_MOIS = 'price_solo_mois';
  config.STRIPE_PRIX_SOLO_AN = 'price_solo_an';
}
afterEach(() => {
  config.STRIPE_SECRET_KEY = avant.cle;
  config.STRIPE_PRIX_SOLO_MOIS = avant.mois;
  config.STRIPE_PRIX_SOLO_AN = avant.an;
});

describe('la place du Solo', () => {
  it('entre la Free et le Pro, et une offre connue', () => {
    expect(ORDRE_DES_OFFRES).toEqual(['base', 'solo', 'pro', 'business', 'entreprise']);
    expect(estOffre('solo')).toBe(true);
    expect(estOffre('starter')).toBe(false);
  });

  it('🔴 il ouvre exactement ce qu’ouvre le Pro', () => {
    expect([...DROITS.solo.fonctions].sort()).toEqual([...DROITS.pro.fonctions].sort());
  });

  it('🔴 ni numéro inclus, ni RCS, ni « le plus ancien laisse sa place »', () => {
    expect(OFFRES_NUMERO_INCLUS).not.toContain('solo');
    expect(OFFRES_RCS).not.toContain('solo');
    expect(OFFRES_CONTACTS_INACTIFS).not.toContain('solo');
  });
});

describe('les refus proposent le Solo seulement quand il est en vente', () => {
  it('hors vente : la console et les 100 contacts de la Free proposent le Pro, comme avant', () => {
    expect(soloEnVente()).toBe(false);
    expect(corpsRefusFonction('inbox').error).toMatch(/Passez en Pro/);
    expect(phraseLimite('contacts', DROITS.base.limites.contacts!)).toMatch(/Passez en Pro/);
  });

  it('🔴 en vente : la console et les 100 contacts proposent le Solo, avec son prix', () => {
    mettreEnVente();
    expect(corpsRefusFonction('inbox').error).toMatch(/Passez en Solo \(15 € HT par mois\)/);
    expect(corpsRefusFonction('console').error).toMatch(/Passez en Solo/);
    expect(phraseLimite('contacts', DROITS.base.limites.contacts!)).toMatch(/Passez en Solo \(15 € HT par mois\) pour la lever/);
    // Le numéro de la Free (comptes, lot 1) : le Solo en couvre deux.
    expect(phraseLimite('numeros', DROITS.base.limites.numeros!)).toMatch(/1 numéro WhatsApp\. Passez en Solo \(15 € HT par mois\) pour la lever/);
    // Les suppressions de contacts du jour (2026-12-30) : 5 en Free, 10 en Solo, sans plafond au Pro.
    expect(phraseLimite('suppressionsJour', DROITS.base.limites.suppressionsJour!)).toMatch(/: 5 suppressions de contacts par jour\. Passez en Solo \(15 € HT par mois\) pour la lever/);
    expect(phraseLimite('suppressionsJour', DROITS.solo.limites.suppressionsJour!)).toMatch(/: 10 suppressions de contacts par jour\. Passez en Pro pour la lever/);
  });

  it('🔴 un numéro gelé se voit proposer la formule la moins chère qui le COUVRE, pas la première au-dessus de la sienne', () => {
    mettreEnVente();
    // Rang 0 pour le principal : le Solo (2 numéros) sert les rangs 0 et 1, le Pro (4) jusqu'au rang 3, le Business (10) jusqu'au rang 9.
    const phrase = (max: number, offre: 'base' | 'solo' | 'pro', rang: number) => phraseLimite('numeros', max, { offre, rang });
    expect(phrase(1, 'base', 1)).toMatch(/1 numéro WhatsApp\. Passez en Solo \(15 € HT par mois\) pour la lever/);
    expect(phrase(1, 'base', 2)).toMatch(/1 numéro WhatsApp\. Passez en Pro pour la lever/);
    expect(phrase(1, 'base', 3)).toMatch(/Passez en Pro pour la lever/);
    expect(phrase(2, 'solo', 2)).toMatch(/2 numéros WhatsApp\. Passez en Pro pour la lever/);
    expect(phrase(2, 'solo', 4)).toMatch(/Passez en Business pour la lever/);
    expect(phrase(4, 'pro', 4)).toMatch(/4 numéros WhatsApp\. Passez en Business pour la lever/);
    // Au-delà de ce que le Business couvre : plus aucune formule de la grille ne le lève.
    expect(phrase(4, 'pro', 10)).toMatch(/Passez en Entreprise pour la lever/);
  });

  it('🔴 en vente : ce que le Solo ne lève pas propose le Pro (utilisateurs, widgets, automations, modèles du mois)', () => {
    mettreEnVente();
    for (const l of ['utilisateurs', 'widgets', 'automations', 'envoisModelesMois'] as const) {
      expect(phraseLimite(l, DROITS.base.limites[l]!), l).toMatch(/Passez en Pro pour la lever/);
    }
  });

  it('🔴 un Solo plein (250 contacts) se voit proposer le Pro, jamais un pack', () => {
    mettreEnVente();
    const p = phraseLimite('contacts', DROITS.solo.limites.contacts!, { offre: 'solo' });
    expect(p).toMatch(/250 contacts.*Passez en Pro pour la lever/);
    expect(p).not.toMatch(/pack|Ajoutez/);
  });

  it('les fonctions du Business et de l’Entreprise ne proposent jamais le Solo', () => {
    mettreEnVente();
    expect(corpsRefusFonction('agent_meta').error).toMatch(/Passez en Business/);
    expect(corpsRefusFonction('crm').error).toMatch(/Passez en Entreprise/);
  });
});

describe('la grille de la vue', () => {
  it('🔴 le Solo n’y entre qu’en vente', () => {
    expect(Object.keys(grilleDesOffres())).toEqual(['free', 'pro', 'business', 'entreprise']);
    expect(Object.keys(grilleDesOffres(true))).toEqual(['free', 'solo', 'pro', 'business', 'entreprise']);
  });
});

describe('la conservation du Solo', () => {
  it('🔴 sa branche et sa durée (30 jours), jamais celle du Business par un `else`', () => {
    const sql = dureeConservationSql({ instance: '$1', grace: '$2', base: '$3', solo: '$4', pro: '$5', business: '$6' });
    expect(sql).toContain("when 'solo' then $4::int");
    expect(sql).not.toMatch(/\belse \$6/);
    expect(sql).toContain("in ('base', 'solo', 'pro', 'business')");
    expect(retentionEffective(90, null, { nom: 'solo', descenteLe: null })).toBe(30);
  });

  it('🔴 un Pro FINI revenu en Free garde sa grâce en passant au Solo : la descente du Solo compte la fin du dernier abonnement', () => {
    // Rouge 1 de la relecture du lot 1a. Un Pro qui DESCEND en Solo reste sur le même abonnement, sans `fini_le` : il n'a
    // pas de grâce (décision de Julien), et ce texte n'y change rien.
    const solo = descenteDepuisSql('o').split("when 'solo' then")[1]!.split(/\bend\b/)[0]!;
    expect(solo).toContain('entreprise_quittee_le');
    expect(solo).toContain('business_quitte_le');
    expect(solo).toContain('max(a.fini_le) from abonnements_offre a where a.tenant_id = t.id');
  });
});

describe('les alertes de limites', () => {
  it('🔴 le Solo surveille ses modèles du mois et ses contacts, sous ses propres textes (lot 2)', () => {
    expect(limitesAlertables('solo', DROITS.solo.limites)).toEqual({ modelesMois: 1000, contacts: 250, offre: 'solo' });
  });
});

/**
 * LE NUMÉRO FOURNI N'EST COUVERT QUE PAR UN PRO (jaunes 1 à 3 de la relecture du lot 1a). Un Solo vivant est un abonnement
 * d'offre, mais il n'inclut pas le numéro : le compter le laisserait attribué et facturé chez DIDWW sans payeur.
 */
describe('un Solo ne couvre jamais le numéro fourni', () => {
  const lire = (f: string): string => readFileSync(resolve(__dirname, '..', f), 'utf8');

  it('🔴 la libération ne compte qu’un abonnement d’offre de formule Pro', () => {
    expect(lire('src/numero/liberation.pg.ts')).toMatch(/from abonnements_offre\s+where tenant_id = \$1 and formule = 'pro' and \(fini_le is null/);
  });

  it('🔴 la fin d’un Pro et le retrait d’une offre de /ops ne voient un Pro vivant que de formule Pro', () => {
    expect(lire('src/index.ts')).toContain("proVivant: async (tenant) => (await abonnementsOffre.formuleVivante(tenant)) === 'pro',");
  });

  it('🔴 /ops dit un numéro fourni sans couverture, ou une option sans droit, à côté d’un Solo', () => {
    const src = lire('src/offres/offre.pg.ts');
    expect(src).toContain("fini_le is null and formule = 'pro') as pro_couvre");
    expect(src).toContain('numeroFourniSansCouverture: l.fourni && !l.pro_couvre && !l.numero_seul');
    expect(src).toContain('optionCreditWhatsappSansDroit: l.option_wa && !l.pro_couvre');
  });
});

describe('la grille d’un espace déjà Solo', () => {
  it('🟡 il voit sa colonne même quand le Solo n’est plus en vente', async () => {
    const v = await creerVueOffre({
      offres: { offreDe: async () => ({ offre: 'solo' as const, droits: DROITS.solo, retourEnBaseLe: null, agence: null }) },
      usage: async () => ({ contacts: 0, automations: 0, membres: 1 }), appelsDuJour: async () => null, appelsDuMois: async () => null, modelesDuMois: { etatDuMois: async () => null },
      proEnVente: true, soloEnVente: false, suiteDuNumero: async () => null, siegesEnVente: false, packsContactsEnVente: false,
      abonnement: async () => null, ongletCreditWhatsapp: async () => false, devises: { enVente: ['eur'], lire: async () => ({ devise: 'eur', figee: false }) }, essaiSansCarte: async () => null,
    })('t1');
    expect(v.grille.solo).toBeDefined();
    expect(v.prixSolo).toBeNull();
  });
});

describe('le journal des webhooks sortants du Solo', () => {
  it('🔴 sa propre branche dans la purge (3 jours de la grille), jamais l’`else` de l’Entreprise', () => {
    const src = readFileSync(resolve(__dirname, '..', 'src/evenements/store.pg.ts'), 'utf8');
    expect(src).toContain("when 'solo' then $4::int");
    expect(readFileSync(resolve(__dirname, '..', 'src/worker.ts'), 'utf8')).toContain("solo: joursJournal('solo')");
    expect(DROITS.solo.limites.journalWebhooksJours).toBe(3);
  });
});
