import { describe, expect, it } from 'vitest';
import { cibleDeLEcriture, CIBLES_DES_ECRITURES, ECRITURES_A_CARTOGRAPHIER } from '../src/csm/console/cibles';
import { creerExecuteurCsm } from '../src/csm/console/executeur';
import { ACCORDS_LUS_EN_BASE, raisonDAccord, type EntreeFil, type EntreeOutil } from '../src/csm/console/fil';
import { ECRITURES_QUI_OUVRENT_STRIPE, LIGNE_PAGE_STRIPE, pageStripeDeLEcriture } from '../src/csm/console/page-stripe';
import { accorder, ecrireMessage, vueDeLaSeance } from '../src/csm/console/pas';
import { methode } from '../src/csm/methode';
import { modelesParDestinataire, cleDuModele } from '../src/documents/entete';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { OFFRES_RECHARGE } from '../src/stripe/offres';
import { OFFRES_WHATSAPP } from '../src/stripe/offres-whatsapp';
import { LIBELLE_PAGE_STRIPE, PAGE_STRIPE_VIE_MS, pageDeStripe, PORTAIL_STRIPE_VIE_MS } from '../web/lib/partage/page-stripe';
import { appel, filDe, monter, ouvrir, reponse, T, tour, U, type Monte } from './csm-fixtures';

/**
 * L'ARGENT ET L'ABONNEMENT DEPUIS LA CONSOLE (parité des deux CSM, lot 12) : la page de Stripe s'ouvre par un bouton du
 * panneau, jamais par une adresse que le modèle recopie ; et rien ne se prélève sans un clic de l'administrateur.
 */

/** Une adresse de paiement comme Stripe les rend : longue, avec un fragment et des caractères échappés. */
const PAGE = `https://checkout.stripe.com/c/pay/cs_test_a1b2c3#fid${'x%2F'.repeat(120)}`;
const sortieDe = (fil: EntreeFil[], outil: string): EntreeOutil =>
  fil.find((e): e is EntreeOutil => e.role === 'outil' && e.outil === outil && e.etat === 'fait')!;

/** L'outil du faux exécuteur qui rend cette valeur, et un tour qui l'appelle. */
async function appeler(m: Monte, nom: string, valeur: unknown, args: Record<string, unknown> = {}, erreur = false) {
  const reel = m.deps.outils.appeler;
  m.deps.outils = {
    ...m.deps.outils,
    appeler: async (qui, n, a) => {
      if (n !== nom) return reel(qui, n, a);
      m.appelsOutils.push({ qui, nom: n, args: a });
      return erreur ? { texte: 'réservé aux administrateurs', erreur: true, ecran: null, valeur }
        : { texte: JSON.stringify(valeur), erreur: false, ecran: null, valeur };
    },
  };
  const qui = await ouvrir(m);
  m.reponses.push(reponse(null, [appel(nom, args)]));
  m.reponses.push(reponse('C’est prêt.'));
  await ecrireMessage(m.deps, qui, 'Allez-y', null);
  await tour(m, qui);
  return qui;
}
const vue = async (m: Monte, qui: { seanceId: string }) => vueDeLaSeance(m.deps, (await m.seances.lire(T, U, qui.seanceId))!);

describe('lot 12 : la page de Stripe, en bouton sous l’action', () => {
  it('🔴 les écritures qui ouvrent une page de Stripe sont celles dont la description du catalogue l’annonce', () => {
    const annoncees = OUTILS.filter((o) => !o.annotations.readOnlyHint && /returns the URL/i.test(o.description) && /stripe/i.test(o.description)).map((o) => o.nom).sort();
    expect([...ECRITURES_QUI_OUVRENT_STRIPE].sort()).toEqual(annoncees);
  });

  it('🔴 la page va sur sa ligne, et le modèle ne lit nulle part son adresse', async () => {
    const m = monter();
    const qui = await appeler(m, 'buy_credit', { url: PAGE, montant: 5 }, { offre: 'refill_5' });
    const sortie = sortieDe(await filDe(m, qui), 'buy_credit');
    expect(sortie).toMatchObject({ erreur: false, page_stripe: PAGE, emmener: '/offre?tab=credit', montrer: 'credit-offre-refill_5' });
    expect(sortie.resultat?.startsWith(LIGNE_PAGE_STRIPE)).toBe(true);
    expect(sortie.resultat).not.toContain('https://');
    expect(sortie.resultat).toContain('"montant":5');
    // Le contexte du tour suivant, tel que le modèle l'a reçu.
    expect(JSON.stringify(m.appelsModele)).not.toContain('checkout.stripe.com');
    expect((await vue(m, qui)).fil.find((e) => e.role === 'outil' && e.outil === 'buy_credit')).toMatchObject({ page_stripe: PAGE });
  });

  it('🔴 après vingt-quatre heures Stripe ne sert plus la page : le bouton disparaît', async () => {
    const m = monter();
    const qui = await appeler(m, 'take_credit_line', { url: PAGE });
    const page = async () => (await vue(m, qui)).fil.flatMap((e) => (e.role === 'outil' && e.outil === 'take_credit_line' ? [e.page_stripe] : []));
    m.avancer(PAGE_STRIPE_VIE_MS - 60_000);
    expect(await page()).toEqual([PAGE]);
    m.avancer(61_000);
    expect(await page()).toEqual([null]);
  });

  it('🔴 le portail de Stripe expire bien plus vite : cinq minutes, puis plus de bouton', async () => {
    const m = monter();
    const portail = 'https://billing.stripe.com/p/session/test_1';
    const qui = await appeler(m, 'manage_number_subscription', { url: portail, etat: 'actif' });
    const page = async () => (await vue(m, qui)).fil.flatMap((e) => (e.role === 'outil' && e.outil === 'manage_number_subscription' ? [e.page_stripe] : []));
    m.avancer(PORTAIL_STRIPE_VIE_MS - 60_000);
    expect(await page()).toEqual([portail]);
    m.avancer(61_000);
    expect(await page()).toEqual([null]);
  });

  it('🔴 rien à payer (une montée déjà réglée, une descente programmée), un refus ou une adresse illisible : aucun bouton', async () => {
    const texte = JSON.stringify({ url: PAGE });
    for (const valeur of [{ url: PAGE, facture_a_payer: false }, { url: PAGE, paiement_maintenant: false }]) {
      expect(pageStripeDeLEcriture('subscribe_pro', valeur, texte)).toEqual({ page: null, texte: '{"url":"[adresse retirée]"}' });
    }
    expect(pageStripeDeLEcriture('subscribe_pro', { url: PAGE, facture_a_payer: true }, texte)?.page).toBe(PAGE);
    expect(pageStripeDeLEcriture('buy_credit', { url: 'http://checkout.stripe.com/x' }, 'x')?.page).toBeNull();
    // Un essai qui commence sans carte ne rend pas d'adresse ; un autre outil n'ouvre jamais de page.
    expect(pageStripeDeLEcriture('subscribe_pro', { essai: true }, 'x')).toBeNull();
    expect(pageStripeDeLEcriture('create_scenario', { url: PAGE }, texte)).toBeNull();
    const m = monter();
    const qui = await appeler(m, 'buy_credit', { url: PAGE }, { offre: 'refill_5' }, true);
    expect(sortieDe(await filDe(m, qui), 'buy_credit')).toMatchObject({ erreur: true, page_stripe: null });
  });

  it('🔴 le panneau n’ouvre qu’une adresse https, dans la longueur que le fil garde', () => {
    expect(pageDeStripe(PAGE)).toBe(PAGE);
    for (const refusee of ['http://checkout.stripe.com/x', 'javascript:alert(1)', 'https://', 'https://a b.fr/x', `https://a.fr/${'a'.repeat(4000)}`, '', null, undefined, 3]) {
      expect(pageDeStripe(refusee), String(refusee)).toBeNull();
    }
  });

  it('🔴 le bouton a un seul nom pour le panneau, le modèle et la méthode', () => {
    expect(LIGNE_PAGE_STRIPE).toContain(`« ${LIBELLE_PAGE_STRIPE.fr} »`);
    expect(LIGNE_PAGE_STRIPE).toContain(`« ${LIBELLE_PAGE_STRIPE.en} »`);
    expect(methode('console')).toContain(`« ${LIBELLE_PAGE_STRIPE.fr} »`);
    expect(methode()).not.toContain(LIBELLE_PAGE_STRIPE.fr);
  });
});

describe('lot 12 : rien ne se prélève sans un clic', () => {
  /** Le Solo annuel qui passe au Pro : la formule qui vient, à la période de l'abonnement, et son prix. */
  const PRO_ANNUEL = { formule: 'pro' as const, periodicite: 'an' as const, prix_ht_centimes: 49_000 };
  it('🔴 un espace qui paie déjà l’autre formule : le changement attend l’accord, et part une fois accordé', async () => {
    const m = monter();
    m.deps.outils = { ...m.deps.outils, changementDAbonnement: async (_t, nom, args) => (nom === 'subscribe_pro' && args.formule === 'pro' ? PRO_ANNUEL : null) };
    const qui = await appeler(m, 'subscribe_pro', { url: PAGE, facture_a_payer: false }, { formule: 'pro' });
    const accord = (await vue(m, qui)).accord!;
    // L'accord dit la formule, sa période et son prix : une « Pro mensuelle » annoncée ne cache pas un Pro annuel (relecture).
    expect(accord).toMatchObject({ outil: 'subscribe_pro', raison: 'abonnement', changement: PRO_ANNUEL });
    expect(m.appelsOutils.filter((a) => a.nom === 'subscribe_pro')).toEqual([]);
    await accorder(m.deps, qui, accord.appel_id, true);
    await tour(m, qui);
    expect(m.appelsOutils.filter((a) => a.nom === 'subscribe_pro')).toHaveLength(1);
  });

  it('🔴 l’abonnement illisible demande l’accord, et le journal le dit', async () => {
    const m = monter();
    m.deps.outils = { ...m.deps.outils, changementDAbonnement: async () => { throw new Error('base muette'); } };
    const qui = await appeler(m, 'subscribe_pro', { url: PAGE });
    expect((await vue(m, qui)).accord).toMatchObject({ outil: 'subscribe_pro', raison: 'abonnement', changement: null });
    expect(m.journal).toContain('csm_abonnement_illisible');
    expect(m.appelsOutils.filter((a) => a.nom === 'subscribe_pro')).toEqual([]);
  });

  it('🔴 accordé pour une autre raison, puis le Solo payé entre-temps : l’accord se redemande avec son prix', async () => {
    const m = monter();
    let paye = false;
    m.deps.outils = { ...m.deps.outils, changementDAbonnement: async (_t, nom) => (paye && nom === 'subscribe_pro' ? PRO_ANNUEL : null) };
    const qui = await ouvrir(m);
    m.reponses.push(reponse(null, [appel('get_messages', { conversation_id: 'c1' })]), reponse(null, [appel('subscribe_pro', { formule: 'pro' })]), reponse('C’est fait.'));
    await ecrireMessage(m.deps, qui, 'Allez-y', null);
    await tour(m, qui);
    const premier = (await vue(m, qui)).accord!;
    expect(premier).toMatchObject({ outil: 'subscribe_pro', raison: 'ecriture_apres_lecture', changement: null });
    paye = true;
    await accorder(m.deps, qui, premier.appel_id, true);
    await tour(m, qui);
    expect(m.appelsOutils.filter((a) => a.nom === 'subscribe_pro')).toEqual([]);
    const second = (await vue(m, qui)).accord!;
    expect(second).toMatchObject({ outil: 'subscribe_pro', raison: 'abonnement', changement: PRO_ANNUEL });
    // Accordé en connaissance du prix, il part, une fois.
    await accorder(m.deps, qui, second.appel_id, true);
    await tour(m, qui);
    expect(m.appelsOutils.filter((a) => a.nom === 'subscribe_pro')).toHaveLength(1);
  });

  it('sans abonnement payé, la page de Stripe suffit : aucun accord de plus', async () => {
    const m = monter();
    const qui = await appeler(m, 'subscribe_pro', { url: PAGE });
    expect((await vue(m, qui)).accord).toBeNull();
    expect(sortieDe(await filDe(m, qui), 'subscribe_pro').page_stripe).toBe(PAGE);
  });

  it('🔴 la lecture de l’abonnement : l’autre formule en cours, et elle seule', async () => {
    const avec = (abonnement: unknown, devise = 'eur') => creerExecuteurCsm({ offre: { vue: async (t: string) => { expect(t).toBe('esp'); return { abonnement, devise: { code: devise } }; } } } as unknown as DepsMcp);
    const solo = avec({ formule: 'solo', statut: 'actif', periodicite: 'an', finPrevueLe: null });
    const change = (e: ReturnType<typeof avec>, args: Record<string, unknown>, nom = 'subscribe_pro') => e.changementDAbonnement('esp', nom, args);
    expect(await change(solo, { formule: 'pro', periodicite: 'an' })).toEqual(PRO_ANNUEL);
    // Résilié, il continue en Pro : l'accord le dit.
    const resilie = avec({ formule: 'solo', statut: 'resiliation_programmee', periodicite: 'an', finPrevueLe: '2027-01-08T10:00:00.000Z' });
    expect(await change(resilie, { formule: 'pro', periodicite: 'an' })).toEqual({ ...PRO_ANNUEL, reprise: true });
    // Sans formule, l'outil prend le Pro.
    expect(await change(solo, { periodicite: 'an' })).toEqual(PRO_ANNUEL);
    // Une autre période que celle de l'abonnement : l'outil la refuse sans rien changer (`tests/stripe-pro.test.ts`).
    expect(await change(solo, { formule: 'pro', periodicite: 'mois' })).toBeNull();
    expect(await change(solo, { formule: 'solo', periodicite: 'an' })).toBeNull();
    expect(await change(solo, { periodicite: 'an' }, 'buy_credit')).toBeNull();
    const pro = avec({ formule: 'pro', statut: 'actif', periodicite: 'mois', finPrevueLe: null });
    expect(await change(pro, { formule: 'solo', periodicite: 'mois' })).toEqual({ formule: 'solo', periodicite: 'mois', prix_ht_centimes: 1500 });
    // Hors de l'euro, le prix de la grille dans la devise de l'espace, et cette devise pour que l'accord l'écrive.
    const turc = avec({ formule: 'pro', statut: 'actif', periodicite: 'mois', finPrevueLe: null }, 'try');
    expect(await change(turc, { formule: 'solo', periodicite: 'mois' })).toEqual({ formule: 'solo', periodicite: 'mois', prix_ht_centimes: 89_900, devise: 'try' });
    // Un Pro qui rappelle l'outil sans formule n'en change pas : le portail, sans accord.
    expect(await change(pro, { periodicite: 'mois' })).toBeNull();
    expect(await change(avec({ formule: 'solo', statut: 'termine', periodicite: 'an' }), { periodicite: 'an' })).toBeNull();
    expect(await change(avec(null), { periodicite: 'an' })).toBeNull();
  });

  it('🔴 les trois outils qui préparent un bouton du oui l’ouvrent, et le numéro rendu ou gardé attend toujours l’accord', () => {
    // Qu'ils ne fassent que préparer se teste à leur source (`tests/mise-en-ligne-offre.test.ts`, `tests/mcp-serveur.test.ts`).
    const parLeOui = ['change_plan_quantity', 'start_pro_now', 'set_pro_cancellation'];
    for (const nom of parLeOui) {
      expect(cibleDeLEcriture(nom, {}, { go_live: { go_live_id: 'a3bb189e-8bf9-4888-9912-ace4e6543002' } })?.chemin, nom).toContain('a3bb189e-8bf9-4888-9912-ace4e6543002');
    }
    expect(raisonDAccord('return_number_at_plan_end', [], { rendre: false })).toBe('abonnement');
    expect(raisonDAccord('return_number_at_plan_end', [], { rendre: true })).toBe('abonnement');
    expect([...ACCORDS_LUS_EN_BASE]).toEqual(['subscribe_pro']);
  });
});

const LOT_12 = [
  ...ECRITURES_QUI_OUVRENT_STRIPE, 'change_plan_quantity', 'start_pro_now', 'set_pro_cancellation', 'return_number_at_plan_end',
  'set_template_per_recipient_document',
];

describe('lot 12 : chaque geste montre son endroit', () => {
  it('plus aucune écriture du catalogue n’attend son écran', () => {
    expect([...ECRITURES_A_CARTOGRAPHIER]).toEqual([]);
    for (const nom of LOT_12) expect(Object.hasOwn(CIBLES_DES_ECRITURES, nom), nom).toBe(true);
  });

  it('🔴 l’écran que l’outil rend est celui de sa cible : la page affichée se relit', () => {
    const outils = new Map((OUTILS as ReadonlyArray<{ nom: string; ecran?: (a: Record<string, unknown>, v: unknown) => string }>).map((o) => [o.nom, o]));
    const args = { template: { name: 'devis', language: 'fr' } };
    for (const nom of LOT_12) {
      expect(outils.get(nom)!.ecran!(args, {}).split(/[?#]/)[0], nom).toBe(cibleDeLEcriture(nom, args, {})!.chemin.split(/[?#]/)[0]);
    }
  });

  it('🔴 la formule demandée entoure son bloc : le Solo le sien, le Pro par défaut', () => {
    expect(cibleDeLEcriture('subscribe_pro', { formule: 'solo' }, {})).toEqual({ chemin: '/offre', testid: 'offre-solo' });
    expect(cibleDeLEcriture('subscribe_pro', { formule: 'pro' }, {})).toEqual({ chemin: '/offre', testid: 'offre-passer' });
    expect(cibleDeLEcriture('subscribe_pro', {}, {})).toEqual({ chemin: '/offre', testid: 'offre-passer' });
    // Rien à payer : l'essai qui commence, l'abonnement qui a changé, son portail.
    expect(cibleDeLEcriture('subscribe_pro', { formule: 'solo' }, { essai: true })?.testid).toBe('offre-essai-en-cours');
    for (const v of [{ montee: true, facture_a_payer: false }, { portail: true }, { descente_le: '2027-01-08T00:00:00.000Z' }]) {
      expect(cibleDeLEcriture('subscribe_pro', { formule: 'solo' }, v)?.testid, JSON.stringify(v)).toBe('offre-abonnement-pro');
    }
    expect(cibleDeLEcriture('subscribe_pro', { formule: 'pro' }, { url: PAGE, portail: false })?.testid).toBe('offre-passer');
    // Payer pendant l'essai sans carte : le bloc de l'essai porte les boutons « Payer » ; ceux d'une Free n'y sont pas.
    for (const formule of ['pro', 'solo']) {
      expect(cibleDeLEcriture('subscribe_pro', { formule }, { url: PAGE, portail: false, essai_en_cours: true })?.testid, formule).toBe('offre-essai-en-cours');
    }
  });

  it('🔴 l’abonnement du numéro : son bloc tant qu’il court, le bandeau quand il est à régler, la page seule sinon', () => {
    const testid = (etat: unknown) => cibleDeLEcriture('manage_number_subscription', {}, { url: PAGE, etat })?.testid;
    expect(['actif', 'fin_prevue'].map(testid)).toEqual(['offre-numero-fourni', 'offre-numero-fourni']);
    expect(['en_retard', 'suspendu'].map(testid)).toEqual(['bandeau-abonnement', 'bandeau-abonnement']);
    expect(['libere', null].map(testid)).toEqual([null, null]);
  });

  it('🔴 une recharge entoure le bouton de son montant, dans l’onglet de son crédit', () => {
    for (const offre of OFFRES_RECHARGE) expect(cibleDeLEcriture('buy_credit', { offre }, {}), offre).toEqual({ chemin: '/offre?tab=credit', testid: `credit-offre-${offre}` });
    for (const offre of OFFRES_WHATSAPP) expect(cibleDeLEcriture('buy_credit', { offre }, {}), offre).toEqual({ chemin: '/offre?tab=whatsapp', testid: `credit-wa-offre-${offre}` });
    expect(cibleDeLEcriture('buy_credit', {}, {})).toEqual({ chemin: '/offre?tab=credit', testid: null });
  });
});

describe('lot 12 : les modèles à un document par destinataire', () => {
  it('🔴 la marque se lit sur l’en-tête (position 0), par nom ET langue', () => {
    const m = modelesParDestinataire([
      { name: 'devis', language: 'fr', position: 0, source: { type: 'variable', key: 'document' } },
      { name: 'devis', language: 'en', position: 1, source: { type: 'field', key: 'prenom' } },
    ]);
    expect(m.has(cleDuModele('devis', 'fr'))).toBe(true);
    expect(m.has(cleDuModele('devis', 'en'))).toBe(false);
  });
});
