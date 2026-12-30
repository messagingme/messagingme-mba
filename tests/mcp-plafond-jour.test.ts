import { describe, expect, it } from 'vitest';
import Fastify, { type FastifyRequest } from 'fastify';
import { registerMcp } from '../src/http/mcp';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { OUTILS_OUVERTS_AU_PLAFOND, OUTILS_QUI_DISENT_LE_PLAFOND, refusDuPlafondDuJour, traiterMessage, type ContexteMcp } from '../src/mcp/serveur';
import { PAGE_TARIFS } from '../src/mcp/vente';
import { PLAFOND_JOUR_DES_LE, type EtatDuJour } from '../src/auth/plafond-jour';
import { adresseOffre, lignePlafondDuJour, phrasePlafondDeLHeure, phrasePlafondDuJour, phrasePlafondDuMois } from '../src/offres/refus';
import { DROITS } from '../src/offres/offres';
import { GardeUsageMemoire } from './aide/usage';
import { mcpAgenceInerte } from './routes-inertes';

/**
 * LE PLAFOND DU JOUR DIT PAR `/mcp` (plan `docs/superpowers/plans/2026-12-27-plafond-appels-jour.md`) : qui pilote par une
 * IA doit SAVOIR son plafond, et la seule formule qui en ouvre plus. Trois lectures le redisent en une ligne ; atteint, il
 * se rend en résultat d'outil que l'assistant redit, avant tout outil. La garde qui le compte : `tests/plafond-jour.test.ts`.
 */
type Resultat = { content: Array<{ type: string; text: string }>; structuredContent?: Record<string, unknown>; isError: boolean };
const resultatDe = (r: unknown): Resultat => (r as { result: Resultat }).result;

const EN_COURS: EtatDuJour = { max: 1000, consomme: 812, desLe: null, maxHeure: 100, consommeHeure: null, refuse: null, attenteS: 54_000 };
const ATTEINT: EtatDuJour = { max: 1000, consomme: 1001, desLe: null, maxHeure: 100, consommeHeure: null, refuse: 'jour', attenteS: 54_000 };
/** L'heure de la Free pleine : la garde n'a rien compté (`consomme` inconnu), et l'attente va à la fin de l'heure. */
const MOIS_PLEIN: EtatDuJour = { max: 1000, consomme: 40, desLe: null, maxHeure: 100, consommeHeure: null, maxMois: 10_000, consommeMois: 10_001, refuse: 'mois', attenteS: 864_000 };
const HEURE_PLEINE: EtatDuJour = { max: 1000, consomme: null, desLe: null, maxHeure: 100, consommeHeure: null, refuse: 'heure', attenteS: 1_800 };
const A_VENIR: EtatDuJour = { max: 1000, consomme: null, desLe: PLAFOND_JOUR_DES_LE, maxHeure: 100, consommeHeure: null, refuse: null, attenteS: null };
const PERSONNE: ContexteMcp = { tenantId: 't1', scopes: ['mcp:read', 'mcp:write'], personne: { userId: 'u1', autorisationId: 'a1' }, acces: 'oauth:a1' };
const CLE: ContexteMcp = { ...PERSONNE, personne: null, acces: 'cle:k1' };

/** Ce qu'il faut au serveur pour exécuter `get_plan` et `get_account_status`, et la trace de ce qui a été lu. */
function monter(offre: 'base' | 'solo' | 'pro' = 'base', agence: { role: 'agence'; suspendue: boolean; supportPrioritaire: boolean } | null = null) {
  const lus: string[] = [];
  const deps = {
    numero: { abonnement: async () => null, suiteDuPro: async () => null },
    offres: { offreDe: async () => ({ offre, droits: DROITS[offre], agence }) },
    offre: { vue: async () => { lus.push('vue'); return { offre: offre === 'base' ? 'free' : offre }; } },
    prerequis: { etatDuCompte: async () => { lus.push('compte'); return { hasNumber: true, quality: 'GREEN' }; } },
    application: { filiere: async () => 'api' },
    journal: async () => {},
  } as unknown as DepsMcp;
  return { deps, lus };
}

const appeler = async (deps: DepsMcp, ctx: ContexteMcp, nom: string): Promise<Resultat> =>
  resultatDe(await traiterMessage(deps, ctx, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: nom, arguments: {} } }));

describe('le refus du plafond du jour, en résultat d’outil', () => {
  it('🔴 la phrase d’abord, puis sa cause : la famille `plan_limit`, l’attente jusqu’à minuit, l’adresse de l’offre', () => {
    const r = resultatDe(refusDuPlafondDuJour({ jsonrpc: '2.0', id: 'abc', method: 'tools/call' }, ATTEINT, false));
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(phrasePlafondDuJour(1000));
    expect(r.structuredContent).toEqual({ code: 'plan_limit', message: phrasePlafondDuJour(1000), retry_after_s: 54_000, action: adresseOffre(), cause: 'quota_exceeded' });
    expect(JSON.parse(r.content[1]!.text)).toEqual(r.structuredContent);
    expect((refusDuPlafondDuJour({ jsonrpc: '2.0', id: 'abc', method: 'tools/call' }, ATTEINT, false) as { id: string }).id).toBe('abc');
  });

  it('🔴 sans vente (un client d’OpenAI) : la limite, « une autre formule » sans la nommer, et la page des tarifs à la place de l’Offre de la console', () => {
    const r = resultatDe(refusDuPlafondDuJour({ jsonrpc: '2.0', id: 1, method: 'tools/call' }, ATTEINT, true));
    const tout = JSON.stringify(r);
    expect(tout).not.toContain(adresseOffre());
    expect(tout).toContain(PAGE_TARIFS);
    expect(r.content[0]!.text).toBe(phrasePlafondDuJour(1000, { sansOffre: true }).replace(adresseOffre(), PAGE_TARIFS));
    expect(r.content[0]!.text).toMatch(/Une autre formule relève cette limite : /);
    expect(tout).not.toMatch(/Solo|Pro\b/);
    expect(r.structuredContent).toMatchObject({ code: 'plan_limit', action: PAGE_TARIFS });
  });

  it('🔴 le refus de l’HEURE : la phrase de l’heure et sa formule suivante, la même famille, le code du débit pour cause, l’attente jusqu’à la fin de l’heure', () => {
    const r = resultatDe(refusDuPlafondDuJour({ jsonrpc: '2.0', id: 7, method: 'tools/call' }, HEURE_PLEINE, false));
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(phrasePlafondDeLHeure(100));
    expect(r.content[0]!.text).toMatch(/^Limite de l’heure atteinte : 100 appels par heure en offre Free\./);
    expect(r.structuredContent).toEqual({ code: 'plan_limit', message: phrasePlafondDeLHeure(100), retry_after_s: 1_800, action: adresseOffre(), cause: 'rate_limited' });
    // Sans vente : la page des tarifs, et aucune formule nommée, comme pour le jour.
    const sans = resultatDe(refusDuPlafondDuJour({ jsonrpc: '2.0', id: 7, method: 'tools/call' }, HEURE_PLEINE, true));
    expect(JSON.stringify(sans)).not.toContain(adresseOffre());
    expect(sans.content[0]!.text).toBe(phrasePlafondDeLHeure(100, { sansOffre: true })!.replace(adresseOffre(), PAGE_TARIFS));
    expect(JSON.stringify(sans)).not.toMatch(/Solo|Pro\b/);
  });

  it('🔴 le refus du MOIS : sa phrase, le même code que le jour, l’attente jusqu’au 1er', () => {
    const r = resultatDe(refusDuPlafondDuJour({ jsonrpc: '2.0', id: 8, method: 'tools/call' }, MOIS_PLEIN, false));
    expect(r.content[0]!.text).toBe(phrasePlafondDuMois(10_000));
    expect(r.structuredContent).toEqual({ code: 'plan_limit', message: phrasePlafondDuMois(10_000), retry_after_s: 864_000, action: adresseOffre(), cause: 'quota_exceeded' });
    const sans = resultatDe(refusDuPlafondDuJour({ jsonrpc: '2.0', id: 8, method: 'tools/call' }, MOIS_PLEIN, true));
    expect(sans.content[0]!.text).toBe(phrasePlafondDuMois(10_000, { sansOffre: true }).replace(adresseOffre(), PAGE_TARIFS));
    expect(JSON.stringify(sans)).not.toMatch(/Solo|Pro\b/);
  });

  it('un message sans identifiant ne reçoit rien : il n’y a personne à qui répondre', () => {
    expect(refusDuPlafondDuJour({ jsonrpc: '2.0', method: 'tools/call' }, ATTEINT, false)).toBeNull();
    expect(refusDuPlafondDuJour('pas un message', ATTEINT, false)).toBeNull();
  });

  it('🔴 un contexte qui porte le refus n’exécute AUCUN outil, même hors de la route', async () => {
    const { deps, lus } = monter();
    const r = await appeler(deps, { ...PERSONNE, plafondDuJour: ATTEINT }, 'get_account_status');
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(phrasePlafondDuJour(1000));
    // Le refus de l'heure aussi.
    const heure = await appeler(deps, { ...PERSONNE, plafondDuJour: HEURE_PLEINE }, 'get_account_status');
    expect(heure.isError).toBe(true);
    expect(heure.content[0]!.text).toBe(phrasePlafondDeLHeure(100));
    // Et celui du mois.
    expect((await appeler(deps, { ...PERSONNE, plafondDuJour: MOIS_PLEIN }, 'get_account_status')).content[0]!.text).toBe(phrasePlafondDuMois(10_000));
    expect(lus).toEqual([]);
  });

  it('🔴 les outils qui en font SORTIR répondent quand même (lire et prendre une formule, la facturation, nous écrire), et redisent le refus', async () => {
    expect([...OUTILS_OUVERTS_AU_PLAFOND].sort()).toEqual(['contact_support', 'get_billing', 'get_plan', 'subscribe_pro']);
    for (const nom of OUTILS_OUVERTS_AU_PLAFOND) expect(OUTILS.some((o) => o.nom === nom), nom).toBe(true);
    for (const [etat, phrase] of [[ATTEINT, phrasePlafondDuJour(1000)], [HEURE_PLEINE, phrasePlafondDeLHeure(100)], [MOIS_PLEIN, phrasePlafondDuMois(10_000)]] as const) {
      const { deps, lus } = monter();
      const r = await appeler(deps, { ...CLE, plafondDuJour: etat }, 'get_plan');
      expect(r.isError).toBe(false);
      expect(JSON.parse(r.content[0]!.text)).toEqual({ offre: 'free' });
      expect(r.content[1]!.text).toBe(phrase);
      expect(lus).toEqual(['vue']);
    }
  });
});

describe('la ligne complète du plafond du jour, toujours redite par trois lectures', () => {
  it('ce sont trois lectures du catalogue : l’état du compte, l’offre, la mise en service', () => {
    expect([...OUTILS_QUI_DISENT_LE_PLAFOND].sort()).toEqual(['get_account_status', 'get_plan', 'get_setup_state']);
    for (const nom of OUTILS_QUI_DISENT_LE_PLAFOND) expect(OUTILS.find((o) => o.nom === nom)?.scope, nom).toBe('mcp:read');
  });

  it('🔴 en Free : le résultat de l’outil, puis la ligne (le plafond, le consommé, minuit de Paris, la seule formule qui en ouvre plus)', async () => {
    const { deps } = monter('base');
    const plan = await appeler(deps, { ...CLE, plafondDuJour: EN_COURS }, 'get_plan');
    expect(plan.isError).toBe(false);
    expect(JSON.parse(plan.content[0]!.text)).toEqual({ offre: 'free' });
    expect(plan.content.map((b) => b.text)).toContain(lignePlafondDuJour(EN_COURS));
    expect(lignePlafondDuJour(EN_COURS)).toMatch(/^Plafonds : 100 appels à l’API et au MCP par heure et 1.000 par jour en offre Free, 812 utilisés aujourd’hui/);
    const compte = await appeler(deps, { ...PERSONNE, plafondDuJour: EN_COURS }, 'get_account_status');
    expect(compte.content.map((b) => b.text)).toContain(lignePlafondDuJour(EN_COURS));
  });

  it('🔴 en Solo : son plafond de 5 000, et le Pro sans plafond par jour', async () => {
    const { deps } = monter('solo');
    const etat: EtatDuJour = { max: 5000, consomme: 40, desLe: null, maxHeure: 250, consommeHeure: null, refuse: null, attenteS: 100 };
    const textes = (await appeler(deps, { ...CLE, plafondDuJour: etat }, 'get_plan')).content.map((b) => b.text);
    expect(textes).toContain(lignePlafondDuJour(etat));
    expect(textes.join('\n')).toMatch(/250 appels à l’API et au MCP par heure et 5.000 par jour en formule Solo, 40 utilisés aujourd’hui.*Seule l’offre Pro en ouvre 1.000 par heure, sans plafond par jour/);
  });

  it('🔴 en Pro : aucun plafond du jour, donc aucune ligne ; le résultat de l’outil reste seul', async () => {
    const { deps } = monter('pro');
    for (const ctx of [CLE, { ...CLE, plafondDuJour: null }]) {
      const plan = await appeler(deps, ctx, 'get_plan');
      expect(plan.content).toHaveLength(1);
      expect(JSON.stringify(plan)).not.toMatch(/Plafond|par jour|par heure/);
    }
  });

  it('🔴 avant le 29 décembre 2026 : la ligne dit à partir de quand la limite s’applique', async () => {
    const { deps } = monter('base');
    const textes = (await appeler(deps, { ...CLE, plafondDuJour: A_VENIR }, 'get_plan')).content.map((b) => b.text).join('\n');
    expect(textes).toMatch(/À partir du 29 décembre 2026 : 100 appels à l’API et au MCP par heure et 1.000 par jour en offre Free/);
  });

  it('🔴 sans vente (un client d’OpenAI) : `get_plan` n’existe pas, et la ligne de l’état du compte renvoie à la page des tarifs', async () => {
    const { deps, lus } = monter('base');
    const ctx: ContexteMcp = { ...PERSONNE, sansVente: true, plafondDuJour: EN_COURS };
    const plan = await traiterMessage(deps, ctx, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_plan', arguments: {} } });
    expect((plan as { error?: { message: string } }).error?.message).toMatch(/outil inconnu ou non autorisé/);
    const compte = await appeler(deps, ctx, 'get_account_status');
    const ligne = compte.content.map((b) => b.text).find((t) => t.startsWith('Plafonds'));
    expect(ligne).toBe(lignePlafondDuJour(EN_COURS, { sansOffre: true }).replace(adresseOffre(), PAGE_TARIFS));
    expect(ligne).toMatch(/Une autre formule relève ces limites : /);
    expect(ligne).not.toMatch(/Solo|Pro\b/);
    expect(JSON.stringify(compte)).not.toContain(adresseOffre());
    expect(lus).toEqual(['compte']);
  });

  it('la liste des outils, elle, ne porte aucune ligne (celle de chaque appel : `tests/mcp-plafonds-dits.test.ts`)', async () => {
    const { deps } = monter('base');
    const r = await traiterMessage(deps, { ...CLE, plafondDuJour: EN_COURS }, { jsonrpc: '2.0', id: 1, method: 'tools/list' });
    expect(JSON.stringify(r)).not.toMatch(/Plafond/);
  });
});

describe('par la route `/mcp`, avec l’état que la garde a compté', () => {
  /** La route, derrière une garde qui a déjà résolu la clé et posé l’état du jour de cet appel. */
  async function parLaRoute(o: {
    etat?: EtatDuJour; client?: FastifyRequest['apiClientOauth']; parole?: { nom: string; console: string; notreConsole: string } | null;
    corps?: Record<string, unknown>; nom?: string; personneDUneAgence?: boolean;
  }) {
    const { deps, lus } = monter('base', o.personneDUneAgence ? { role: 'agence', suspendue: false, supportPrioritaire: false } : null);
    const app = Fastify();
    const garde = async (req: FastifyRequest): Promise<void> => {
      Object.assign(req, {
        auth: { tenantId: 't1' }, apiScopes: ['mcp:read', 'mcp:write'],
        apiPersonne: o.personneDUneAgence ? { userId: 'u1', autorisationId: 'a1' } : null, apiAcces: { type: 'cle', id: 'k1' },
        apiClientOauth: o.client ?? null, ...(o.etat ? { plafondDuJour: o.etat } : {}),
      });
    };
    registerMcp(app, deps, [garde], new GardeUsageMemoire(), null, async () => o.parole ?? null, mcpAgenceInerte);
    const r = await app.inject({
      method: 'POST', url: '/mcp',
      payload: o.corps ?? { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: o.nom ?? 'get_account_status', arguments: {} } },
    });
    await app.close();
    return { r, lus };
  }

  it('🔴 le plafond atteint : HTTP 200 et un résultat d’outil en erreur avec la phrase, et l’outil n’a PAS été exécuté', async () => {
    const { r, lus } = await parLaRoute({ etat: ATTEINT });
    expect(r.statusCode).toBe(200);
    const res = resultatDe(r.json());
    expect(res.isError).toBe(true);
    expect(res.content[0]!.text).toBe(phrasePlafondDuJour(1000));
    expect(res.structuredContent).toMatchObject({ code: 'plan_limit', action: adresseOffre() });
    expect(lus).toEqual([]);
  });

  it('🔴 l’HEURE pleine : le même résultat d’outil en erreur, avec la phrase de l’heure, et l’outil n’a PAS été exécuté', async () => {
    const { r, lus } = await parLaRoute({ etat: HEURE_PLEINE });
    expect(r.statusCode).toBe(200);
    const res = resultatDe(r.json());
    expect(res.isError).toBe(true);
    expect(res.content[0]!.text).toBe(phrasePlafondDeLHeure(100));
    expect(res.structuredContent).toMatchObject({ code: 'plan_limit', cause: 'rate_limited', retry_after_s: 1_800 });
    expect(lus).toEqual([]);
  });

  it('🔴 le MOIS plein : un outil quelconque est refusé, `get_plan` répond et redit le refus', async () => {
    const refuse = await parLaRoute({ etat: MOIS_PLEIN });
    expect(resultatDe(refuse.r.json()).content[0]!.text).toBe(phrasePlafondDuMois(10_000));
    expect(refuse.lus).toEqual([]);
    const ouvert = await parLaRoute({ etat: MOIS_PLEIN, nom: 'get_plan' });
    expect(resultatDe(ouvert.r.json()).isError).toBe(false);
    expect(resultatDe(ouvert.r.json()).content[1]!.text).toBe(phrasePlafondDuMois(10_000));
    expect(ouvert.lus).toEqual(['vue']);
  });

  it('🔴 un client d’OpenAI au plafond : la page des tarifs, jamais l’Offre de la console', async () => {
    const { r } = await parLaRoute({ etat: ATTEINT, client: { id: 'https://chatgpt.com/oauth/fiche', hote: 'chatgpt.com', nom: 'ChatGPT' } });
    expect(r.body).not.toContain(adresseOffre());
    expect(r.body).toContain(PAGE_TARIFS);
    expect(r.body).not.toMatch(/Solo|Pro\b/);
    expect(resultatDe(r.json()).content[0]!.text).toMatch(/Une autre formule relève cette limite : /);
    expect(resultatDe(r.json()).isError).toBe(true);
  });

  it('🔴 chez le client d’une agence (marque blanche) : ni notre formule ni notre adresse, la phrase renvoie à son agence', async () => {
    const parole = { nom: 'Agence Bleue', console: 'https://console.agence-bleue.test', notreConsole: adresseOffre().replace(/\/offre$/, '') };
    const { r } = await parLaRoute({ etat: ATTEINT, parole });
    const texte = resultatDe(r.json()).content[0]!.text;
    expect(texte).toMatch(/^Limite du jour atteinte : 1.000 appels par jour en offre Free, remise à zéro à minuit \(heure de Paris\)\./);
    expect(texte).toMatch(/Voyez avec Agence Bleue, qui tient la formule de cet espace\.$/);
    expect(r.body).not.toMatch(/Solo|15 €/);
    expect(r.body).not.toContain(adresseOffre());
  });

  it('🔴 la personne d’une agence au plafond : le refus de SON espace, avant le détour par un client (ni « client requis », ni la formule d’un client)', async () => {
    const { r, lus } = await parLaRoute({ etat: ATTEINT, personneDUneAgence: true });
    const res = resultatDe(r.json());
    expect(res.isError).toBe(true);
    expect(res.content[0]!.text).toBe(phrasePlafondDuJour(1000));
    expect(r.body).not.toMatch(/client requis|set_client_plan/);
    expect(lus).toEqual([]);
  });

  it('🔴 un appel accepté : l’outil s’exécute, et la ligne du jour suit son résultat', async () => {
    const { r, lus } = await parLaRoute({ etat: EN_COURS, nom: 'get_plan' });
    const res = resultatDe(r.json());
    expect(res.isError).toBe(false);
    expect(lus).toEqual(['vue']);
    expect(res.content.map((b) => b.text)).toContain(lignePlafondDuJour(EN_COURS));
  });

  it('sans état du jour (une offre sans plafond), la route répond comme avant', async () => {
    const { r } = await parLaRoute({ nom: 'get_plan' });
    expect(resultatDe(r.json()).content).toHaveLength(1);
  });

  it('un `tools/call` sans identifiant au plafond : rien à répondre (202), et rien n’est exécuté', async () => {
    const { r, lus } = await parLaRoute({ etat: ATTEINT, corps: { jsonrpc: '2.0', method: 'tools/call', params: { name: 'get_account_status', arguments: {} } } });
    expect(r.statusCode).toBe(202);
    expect(lus).toEqual([]);
  });
});
