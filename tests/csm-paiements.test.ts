import { describe, expect, it } from 'vitest';
import { cibleDeLEcriture, CIBLES_DES_ECRITURES, ECRITURES_A_CARTOGRAPHIER } from '../src/csm/console/cibles';
import { filSchema, raisonDAccord, type EntreeFil, type EntreeOutil } from '../src/csm/console/fil';
import { ECRITURES_QUI_OUVRENT_STRIPE, LIGNE_PAGE_STRIPE, pageStripeDeLEcriture } from '../src/csm/console/page-stripe';
import { accorder, ecrireMessage, vueDeLaSeance } from '../src/csm/console/pas';
import { methode } from '../src/csm/methode';
import { modelesParDestinataire, cleDuModele } from '../src/documents/entete';
import { OUTILS } from '../src/mcp/outils';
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
/** Ce que `subscribe_pro` rend à un Pro qui passe en Solo (`tests/changement-de-formule.test.ts`). */
const OUI = 'a3bb189e-8bf9-4888-9912-ace4e6543002';
const DESCENTE_PREPAREE = {
  formule: 'solo', periodicite: 'an', montant_ht_eur: 150, descente_le: '2027-01-08T10:00:00.000Z', recapitulatif: ['Votre formule Pro reste ouverte…'],
  go_live: { go_live_id: OUI, bouton: 'Passer en formule Solo à l’échéance', lien: `https://console.example/mise-en-ligne?id=${OUI}` },
};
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

  it('🔴 rien à payer chez Stripe (un essai, une descente en Solo préparée), un refus ou une adresse illisible : aucun bouton', async () => {
    const texte = JSON.stringify({ url: PAGE });
    expect(pageStripeDeLEcriture('subscribe_pro', { url: PAGE }, texte)?.page).toBe(PAGE);
    // De Pro à Solo, le résultat porte un bouton du oui, et son lien n'est pas une page de Stripe.
    expect(pageStripeDeLEcriture('subscribe_pro', DESCENTE_PREPAREE, JSON.stringify(DESCENTE_PREPAREE))).toBeNull();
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
    // Aucun des deux textes de la console ne parle d'attendre le paiement : une lecture quand la personne revient.
    for (const t of [LIGNE_PAGE_STRIPE, methode('console')]) expect(t).not.toContain('attendre_formule');
    expect(methode('console')).toMatch(/quand la personne revient, relisez `get_plan` ou\s+`get_credit`/);
    expect(methode()).toContain('`get_plan` avec `attendre_formule`');
  });
});

describe('lot 12 : rien ne se prélève sans un clic', () => {
  it('🔴 de Solo à Pro : la page de Stripe où payer, devant le bloc de l’Offre qui fait le même passage, sans accord', async () => {
    const m = monter();
    const portail = 'https://billing.stripe.com/p/session/test_1/flow';
    const qui = await appeler(m, 'subscribe_pro', { url: portail, expire_dans_minutes: 5, formule: 'pro', depuis_formule: 'solo' }, { periodicite: 'mois' });
    expect((await vue(m, qui)).accord).toBeNull();
    expect(sortieDe(await filDe(m, qui), 'subscribe_pro')).toMatchObject({ page_stripe: portail, go_live: null, emmener: '/offre', montrer: 'offre-solo-montee' });
  });

  it('🔴 de Pro à Solo : l’outil prépare, le panneau ouvre la page du clic, sans accord ni page de Stripe', async () => {
    const m = monter();
    const qui = await appeler(m, 'subscribe_pro', DESCENTE_PREPAREE, { formule: 'solo', periodicite: 'an' });
    // Un accord ferait cliquer deux fois : la page du oui dit le prix et la date, et son bouton suffit.
    expect((await vue(m, qui)).accord).toBeNull();
    const sortie = sortieDe(await filDe(m, qui), 'subscribe_pro');
    expect(sortie).toMatchObject({ erreur: false, page_stripe: null, go_live: OUI, montrer: 'mise-en-ligne-bouton' });
    expect(sortie.emmener).toContain(OUI);
    expect(sortie.resultat).not.toContain(LIGNE_PAGE_STRIPE);
  });

  it('🔴 accordé après une lecture de contacts, puis le Pro payé entre-temps : l’accord ne change rien, il prépare le bouton', async () => {
    const m = monter();
    let paye = false;
    const reel = m.deps.outils.appeler;
    m.deps.outils = { ...m.deps.outils, appeler: async (q, nom, args) => {
      if (nom !== 'subscribe_pro') return reel(q, nom, args);
      m.appelsOutils.push({ qui: q, nom, args });
      const valeur = paye ? DESCENTE_PREPAREE : { url: PAGE };
      return { texte: JSON.stringify(valeur), erreur: false, ecran: null, valeur };
    } };
    const qui = await ouvrir(m);
    m.reponses.push(reponse(null, [appel('get_messages', { conversation_id: 'c1' })]), reponse(null, [appel('subscribe_pro', { formule: 'solo' })]), reponse('Cliquez sur le bouton de la page.'));
    await ecrireMessage(m.deps, qui, 'Allez-y', null);
    await tour(m, qui);
    const premier = (await vue(m, qui)).accord!;
    expect(premier).toMatchObject({ outil: 'subscribe_pro', raison: 'ecriture_apres_lecture' });
    expect(m.appelsOutils.filter((a) => a.nom === 'subscribe_pro')).toEqual([]);
    paye = true;
    await accorder(m.deps, qui, premier.appel_id, true);
    await tour(m, qui);
    expect(m.appelsOutils.filter((a) => a.nom === 'subscribe_pro')).toHaveLength(1);
    expect((await vue(m, qui)).accord).toBeNull();
    expect(sortieDe(await filDe(m, qui), 'subscribe_pro')).toMatchObject({ go_live: OUI, page_stripe: null });
  });

  it('un fil écrit quand le panneau demandait un accord pour la formule se relit toujours', () => {
    const entree = {
      id: 'o1', role: 'outil', appel_id: 'a1', outil: 'subscribe_pro', etat: 'a_accorder', resultat: null, ecran: null, erreur: false, emmener: null,
      montrer: null, rendez_vous: null, go_live: null, raison: 'abonnement', changement: { formule: 'pro', periodicite: 'an', prix_ht_centimes: 49_000 }, le: '2026-12-20T10:00:00.000Z',
    };
    expect(filSchema.safeParse([entree]).success).toBe(true);
  });

  it('sans abonnement payé, la page de Stripe suffit : aucun accord de plus', async () => {
    const m = monter();
    const qui = await appeler(m, 'subscribe_pro', { url: PAGE });
    expect((await vue(m, qui)).accord).toBeNull();
    expect(sortieDe(await filDe(m, qui), 'subscribe_pro').page_stripe).toBe(PAGE);
  });

  it('🔴 les quatre outils qui préparent un bouton du oui l’ouvrent, et le numéro rendu ou gardé attend toujours l’accord', () => {
    // Qu'ils ne fassent que préparer se teste à leur source (`tests/mise-en-ligne-offre.test.ts`, `tests/changement-de-formule.test.ts`).
    const parLeOui = ['change_plan_quantity', 'start_pro_now', 'set_pro_cancellation', 'subscribe_pro'];
    for (const nom of parLeOui) {
      expect(cibleDeLEcriture(nom, {}, { go_live: { go_live_id: OUI } })?.chemin, nom).toContain(OUI);
    }
    expect(raisonDAccord('return_number_at_plan_end', [], { rendre: false })).toBe('abonnement');
    expect(raisonDAccord('return_number_at_plan_end', [], { rendre: true })).toBe('abonnement');
    expect(raisonDAccord('subscribe_pro', [], { formule: 'pro', periodicite: 'an' })).toBeNull();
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
    // Rien à payer : l'essai qui commence, le portail de l'abonnement.
    expect(cibleDeLEcriture('subscribe_pro', { formule: 'solo' }, { essai: true })?.testid).toBe('offre-essai-en-cours');
    expect(cibleDeLEcriture('subscribe_pro', { formule: 'solo' }, { portail: true })?.testid).toBe('offre-abonnement-pro');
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
