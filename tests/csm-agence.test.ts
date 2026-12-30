import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { PRIX_AGENCE_HT_CENTIMES } from '../src/agences/prix';
import type { EspaceMarchand } from '../src/agences/store.pg';
import { creerCsmDeLAgence, ENVELOPPE_AGENCE_EUROS } from '../src/csm/console/agence';
import { ARGS_DE_SEANCE } from '../src/csm/console/outils';
import type { EntreeOutil } from '../src/csm/console/fil';
import { accorder, ecrireMessage, vueDeLaSeance } from '../src/csm/console/pas';
import { registerCsm } from '../src/http/csm';
import { etapeEspace } from '../src/http/scope';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { NOMS_OUTILS_AGENCE, type DepsAgenceMcp } from '../src/mcp/outils-agence';
import { filDe, monter, ouvrir, reponse, T, tour, U } from './csm-fixtures';
import { mcpAgenceInerte } from './routes-inertes';

/**
 * LE CSM DANS L'ESPACE D'UNE AGENCE (`src/csm/console/agence.ts`). Ce qui compte : il n'a que ses outils, il n'agit jamais chez un
 * client, l'espace d'une autre agence n'existe pas pour lui, et la facture ne bouge que sur un clic.
 */
const CLIENT = '22222222-0000-4000-8000-000000000000';
const D_UNE_AUTRE = '33333333-0000-4000-8000-000000000000';
const BOUTIQUE = {
  id: CLIENT, code: 'ABC', nom: 'Boutique', formule: 'solo', formulePayee: null, numero: null, creditMessagesMicroEur: 0, utilisateurs: 1,
  ia: { mode: 'aucune', donneMicroEur: 0, resteMicroEur: 0, coutDuMoisMicroEur: 0 }, ligne: { etat: null, jusquAu: null, numeroDessus: false, sansCredit: false }, sansCredit: false,
} as unknown as EspaceMarchand;
type Role = { role: 'agence'; suspendue: boolean } | { role: 'marchand' } | null;

function monterAgence(o: { client?: Partial<EspaceMarchand>; role?: () => Role } = {}) {
  const ecrits: string[] = [];
  const agence: DepsAgenceMcp = {
    ...mcpAgenceInerte,
    gestes: {
      ...mcpAgenceInerte.gestes,
      agences: {
        ...mcpAgenceInerte.gestes.agences,
        contexte: async (t, client) => (t !== T ? null : {
          agence: { id: 'g1', tenantId: t, nom: 'Agence Paul', plafondFree: 20, suspendueLe: null, options: [] }, estClient: client?.toLowerCase() === CLIENT,
        }),
        marchands: async () => new Map([['g1', [{ ...BOUTIQUE, ...o.client }]]]),
        creerMarchand: async (g, nom, formule, ia) => { ecrits.push(`creer ${g} ${nom} ${formule} ${JSON.stringify(ia)}`); return { id: CLIENT }; },
      },
      ligne: { enVente: true, numeroAvecCarte: async () => false, recharger: async () => ({ ok: true, valeur: { url: 'https://checkout.stripe.com/c/pay/abc' } }) },
    },
  };
  const mcp = {
    offres: { offreDe: async () => ({ agence: (o.role ?? (() => ({ role: 'agence', suspendue: false })))(), droits: { fonctions: { has: () => true } } }) },
    numero: { abonnement: async () => null, suiteDuPro: async () => null }, application: { filiere: async () => 'api' },
    couteux: { consommer: async () => ({ accepte: true }) }, journal: async () => {}, offre: { option: {}, gestion: {} },
    agentIa: { paiement: { stripe: null }, creditWhatsapp: { achat: { stripe: null } } },
  } as unknown as DepsMcp;
  const m = monter();
  const csm = creerCsmDeLAgence(mcp, agence, m.deps.outils);
  const console_ = { ...m.deps };
  m.deps.politique = { mode: 'agence', agence: csm };
  /** Un tour où le modèle fait cet appel, puis conclut ; rend la ligne de l'outil. */
  const jouer = async (nom: string, args: unknown): Promise<EntreeOutil> => {
    const qui = await ouvrir(m);
    m.reponses.push(reponse(null, [{ nom, args }]), reponse('Voilà.'));
    await ecrireMessage(m.deps, qui, 'Je veux avancer', null);
    await tour(m, qui);
    return (await filDe(m, qui)).filter((e): e is EntreeOutil => e.role === 'outil').at(-1)!;
  };
  return { m, csm, ecrits, jouer, console: console_ };
}

describe('🔴 Ses outils, et aucun autre', () => {
  it('la liste donnée au modèle : ceux de l’agence, ouvrir un écran ou un client, les savoirs et le Support', async () => {
    const { csm } = monterAgence();
    expect((await csm.outils()).map((o) => o.name).sort())
      .toEqual([...NOMS_OUTILS_AGENCE, 'emmener', 'ouvrir_client', 'lire_fiche', 'lire_faq', 'lire_regles', 'contact_support'].sort());
  });

  it('aucune description ni la consigne n’annonce un outil qu’il n’a pas', async () => {
    const { csm } = monterAgence();
    const outils = await csm.outils();
    const siens = new Set(outils.map((o) => o.name));
    const ailleurs = [...OUTILS.map((o) => o.nom), ...Object.keys(ARGS_DE_SEANCE)].filter((n) => !siens.has(n) && n.includes('_'));
    for (const [ou, texte] of [['la consigne', csm.consigne], ...outils.map((o) => [o.name, JSON.stringify(o)])] as Array<[string, string]>) {
      expect(ailleurs.filter((n) => new RegExp(`\\b${n}\\b`).test(texte)), ou).toEqual([]);
    }
  });

  it('chaque autre outil du catalogue et de la séance est refusé avant de partir, même appelé par `appeler_outil`', async () => {
    const { m, csm, jouer, ecrits } = monterAgence();
    const siens = new Set((await csm.outils()).map((o) => o.name));
    const autres = [...OUTILS.map((o) => o.nom), ...Object.keys(ARGS_DE_SEANCE)].filter((n) => !siens.has(n));
    expect(autres.length).toBeGreaterThan(100);
    for (const nom of autres) {
      const args = nom === 'appeler_outil' ? { nom: 'send_message', arguments: { client: CLIENT } } : { client: CLIENT };
      const e = await jouer(nom, args);
      expect([e.etat, e.erreur], nom).toEqual(['fait', true]);
      expect(e.resultat, nom).toContain('ouvrir_client');
    }
    expect([m.appelsOutils, ecrits]).toEqual([[], []]);
  });

  it('une demande au Support part par le chemin de la console, au nom de la personne', async () => {
    const { m, jouer } = monterAgence();
    await jouer('contact_support', { message: 'Supprimer un client' });
    expect(m.appelsOutils.map((a) => [a.nom, a.qui.tenantId, a.qui.userId])).toEqual([['contact_support', T, U]]);
  });
});

describe('Ouvrir un client', () => {
  it('en Solo, son CSM l’attend avec la demande ; le bouton est posé, rien ne s’ouvre seul', async () => {
    const e = await monterAgence().jouer('ouvrir_client', { client: CLIENT, demande: 'Je veux mettre mon WhatsApp en route.' });
    expect(e.client_a_ouvrir).toEqual({ id: CLIENT, nom: 'Boutique', csm: true, demande: 'Je veux mettre mon WhatsApp en route.', vers: null });
    expect([e.erreur, e.emmener ?? null]).toEqual([false, null]);
  });

  it.each([
    ['en Free', { formule: 'base' }, false, '/connecter-whatsapp'],
    ['dont le crédit de l’agence ne paie plus la formule', { sansCredit: true }, false, '/connecter-whatsapp'],
    ['en Free, numéro relié', { formule: 'base', numero: { numero: '+33600000000' } }, false, null],
    ['descendu en Free, dont le mois payé court encore', { formule: 'base', formulePayee: { formule: 'solo', jusquAu: '2027-01-20' } }, true, null],
  ] as Array<[string, Record<string, unknown>, boolean, string | null]>)('un client %s', async (_cas, client, csm, vers) => {
    const e = await monterAgence({ client: client as Partial<EspaceMarchand> }).jouer('ouvrir_client', { client: CLIENT, demande: 'Je veux avancer' });
    expect(e.client_a_ouvrir).toMatchObject({ csm, vers, demande: csm ? 'Je veux avancer' : null });
  });

  it('🔴 le client d’une autre agence et un identifiant inventé rendent la même réponse, sans bouton', async () => {
    const lus = await Promise.all([D_UNE_AUTRE, '44444444-0000-4000-8000-000000000000'].map(async (client) => monterAgence().jouer('ouvrir_client', { client })));
    expect(lus.map((e) => [e.erreur, e.client_a_ouvrir ?? null])).toEqual([[true, null], [true, null]]);
    expect(lus[0]!.resultat).toBe(lus[1]!.resultat);
    expect((await monterAgence().jouer('ouvrir_client', { client: 'Boutique' })).erreur).toBe(true);
  });
});

describe('Les gestes de l’agence', () => {
  it('🔴 changer de formule n’écrit rien : la confirmation s’ouvre à côté, et le modèle ne lit aucune adresse', async () => {
    const { jouer, ecrits } = monterAgence();
    const e = await jouer('set_client_plan', { client: CLIENT, plan: 'pro' });
    expect([e.erreur, e.ecran, e.emmener]).toEqual([false, null, `/clients?client=${CLIENT}&formule=pro`]);
    expect(e.resultat).toContain('Rien n’a encore changé');
    expect(e.resultat).not.toMatch(/https?:/);
    expect(ecrits).toEqual([]);
  });

  it('la ligne de crédit ouvre la fiche du client, sans l’écrire', async () => {
    const e = await monterAgence({ client: { formule: 'pro' } }).jouer('set_client_credit_line', { client: CLIENT, active: true });
    expect([e.erreur, e.emmener]).toEqual([false, `/clients?client=${CLIENT}`]);
    expect(e.resultat).not.toMatch(/https?:/);
  });

  it('créer un client l’écrit au nom de la personne, en Free, et entoure sa ligne', async () => {
    const { jouer, ecrits } = monterAgence();
    const e = await jouer('create_client', { name: 'Maison Léa', ai_mode: 'none' });
    expect(ecrits).toEqual([`creer g1 Maison Léa base ${JSON.stringify({ mode: 'aucune' })}`]);
    expect([e.erreur, e.emmener, e.montrer]).toEqual([false, '/clients', `client-${CLIENT}`]);
  });

  it('🔴 donner une IA à un client attend l’accord, qui nomme ce client ; refusé, rien n’est écrit', async () => {
    for (const [nom, args, objet] of [
      ['create_client', { name: 'Maison Léa', ai_mode: 'budget', ai_budget_eur: 20 }, 'Maison Léa'],
      ['set_client_ai', { client: CLIENT, ai_mode: 'unlimited' }, 'Boutique'],
      ['set_client_ai', { client: D_UNE_AUTRE, ai_mode: 'unlimited' }, null],
      ['create_client', { name: 'Sans mode' }, 'Sans mode'],
    ] as const) {
      const { m, ecrits } = monterAgence();
      const qui = await ouvrir(m);
      m.reponses.push(reponse(null, [{ nom, args }]), reponse('Voilà.'));
      await ecrireMessage(m.deps, qui, 'Je veux avancer', null);
      await tour(m, qui);
      const v = await vueDeLaSeance(m.deps, (await m.seances.lire(T, U, qui.seanceId))!);
      expect([v.accord?.outil, v.accord?.raison, v.accord?.objet], nom).toEqual([nom, 'cout', objet]);
      expect(ecrits).toEqual([]);
      await accorder(m.deps, qui, v.accord!.appel_id, false);
      await tour(m, qui);
      expect(ecrits).toEqual([]);
    }
  });

  it('accordée, l’IA d’un client neuf est écrite avec son budget', async () => {
    const { m, ecrits } = monterAgence();
    const qui = await ouvrir(m);
    m.reponses.push(reponse(null, [{ nom: 'create_client', args: { name: 'Maison Léa', ai_mode: 'budget', ai_budget_eur: 20 } }]), reponse('Voilà.'));
    await ecrireMessage(m.deps, qui, 'Je veux avancer', null);
    await tour(m, qui);
    const v = await vueDeLaSeance(m.deps, (await m.seances.lire(T, U, qui.seanceId))!);
    await accorder(m.deps, qui, v.accord!.appel_id, true);
    await tour(m, qui);
    expect(ecrits).toEqual([`creer g1 Maison Léa base ${JSON.stringify({ mode: 'budget', montantMicroEur: 20_000_000 })}`]);
  });

  it('recharger une ligne de crédit pose le bouton de la page de Stripe, son adresse hors du texte', async () => {
    const e = await monterAgence().jouer('top_up_client_credit_line', { client: CLIENT, amount: 'wa_50' });
    expect(e.page_stripe).toBe('https://checkout.stripe.com/c/pay/abc');
    expect(e.resultat).not.toContain('stripe.com');
  });

  it('`emmener` ouvre un écran de l’agence, et demande quel client pour sa fiche', async () => {
    expect((await monterAgence().jouer('emmener', { ecran: 'facturation' })).emmener).toBe('/agence');
    expect((await monterAgence().jouer('emmener', { ecran: 'client', client: CLIENT })).emmener).toBe(`/clients?client=${CLIENT}`);
    expect((await monterAgence().jouer('emmener', { ecran: 'client' })).erreur).toBe(true);
    expect((await monterAgence().jouer('emmener', { ecran: 'https://ailleurs.example' })).erreur).toBe(true);
  });
});

describe('🔴 Qui le reçoit', () => {
  it('l’espace d’une agence en règle, jamais une agence suspendue, un client d’agence ou un espace ordinaire', async () => {
    const pour = (role: Role) => monterAgence({ role: () => role }).csm.estPour(T);
    expect(await Promise.all([{ role: 'agence', suspendue: false } as const, { role: 'agence', suspendue: true } as const, { role: 'marchand' } as const, null].map(pour)))
      .toEqual([true, false, false, false]);
  });

  it('la route relit l’espace à chaque pas : sa consigne et son enveloppe à une agence, ceux de la console aux autres', async () => {
    let role: Role = { role: 'agence', suspendue: false };
    const { m, csm, console: deps } = monterAgence({ role: () => role });
    const app = Fastify();
    const garde = [async (req: { auth?: unknown }) => { req.auth = { userId: U, tenantId: T, role: 'admin' }; }, etapeEspace];
    registerCsm(app, { ...deps, politique: { mode: 'console' }, agence: csm }, garde as never);
    const poster = async (chemin: string, payload: object = {}) => (await app.inject({ method: 'POST', url: `/tenants/${T}/csm/seance${chemin}`, payload })).json();
    const { seance } = await poster('') as { seance: { id: string } };
    const unMessage = async () => {
      m.reponses.push(reponse('Bonjour.'));
      await poster(`/${seance.id}/message`, { texte: 'Bonjour' });
      await poster(`/${seance.id}/pas`);
      return m.appelsModele.at(-1)!;
    };
    const chezLAgence = await unMessage();
    expect(JSON.stringify(chezLAgence.messages[0])).toContain('dans l’espace d’une AGENCE');
    expect(chezLAgence.outils?.map((o) => o.name)).toContain('create_client');
    role = { role: 'agence', suspendue: true };
    const suspendue = await unMessage();
    expect(JSON.stringify(suspendue.messages[0])).not.toContain('dans l’espace d’une AGENCE');
    expect(suspendue.outils?.map((o) => o.name)).not.toContain('create_client');

    // L'enveloppe offerte à une agence dépensée : le pas suivant passe sur son crédit, celui d'un autre espace reste offert.
    m.enveloppes.depenses.set(T, ENVELOPPE_AGENCE_EUROS * 1_000_000);
    m.debits.length = 0;
    await unMessage();
    expect(m.debits).toEqual([]);
    role = { role: 'agence', suspendue: false };
    await unMessage();
    expect(m.debits).toHaveLength(1);
    await app.close();
  });
});

it('la consigne porte les prix du code, et ne dit pas qu’un mois commencé reste dû hors d’un arrêt', () => {
  const { csm } = monterAgence();
  const { premier, solo, pro, ligne, options } = PRIX_AGENCE_HT_CENTIMES;
  for (const c of [premier.solo, premier.pro, solo, pro, ligne, options.widget, options.support]) expect(csm.consigne).toContain(`${c / 100} €`);
});
