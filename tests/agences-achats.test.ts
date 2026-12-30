import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import Fastify, { type FastifyRequest } from 'fastify';
import { creerExecuteurCsm } from '../src/csm/console/executeur';
import type { DepsMcp } from '../src/mcp/outils';
import { traiterMessage } from '../src/mcp/serveur';
import { OUTILS_DE_VENTE } from '../src/mcp/vente';
import { ACTIONS_D_ACHAT } from '../src/mise-en-ligne/envois';
import { accepter, proposer } from '../src/mise-en-ligne/mise-en-ligne';
import type { AgenceDeLEspace, SourceOffres } from '../src/offres/offre.pg';
import { DROITS, type Offre } from '../src/offres/offres';
import { modulesDeRoutes } from '../src/server';
import { GardeUsageMemoire } from './aide/usage';
import { gardesOuvertes } from './gardes';
import { ADMIN, CSM, T, monter } from './mise-en-ligne-fixtures';

/**
 * 🔴 RIEN NE S'ACHÈTE CHEZ UN MARCHAND (0367), par aucune des trois portes : les routes, relevées sur le registre ; les
 * outils de Claude et du CSM ; le « oui » d'une mise en ligne. Un client direct, lui, passe partout comme avant.
 */
const MARCHAND: AgenceDeLEspace = { role: 'marchand', nom: 'Agence Dupont', nomSousLeWidget: null };
const AGENCE: AgenceDeLEspace = { role: 'agence', suspendue: false, supportPrioritaire: false };
const PHRASE = 'C’est votre agence qui gère les achats de cet espace. Voyez avec Agence Dupont.';
const source = (agence: AgenceDeLEspace, offre: Offre = 'pro'): SourceOffres =>
  ({ offreDe: async () => ({ offre, droits: DROITS[offre], retourEnBaseLe: null, agence }) });

const bouchon = (): unknown => new Proxy(function () {} as never, {
  get: (_c, p) => (typeof p === 'symbol' || p === 'then' ? undefined : bouchon()),
  apply: () => bouchon(),
});
const toutBouchonne = new Proxy({}, { get: (_c, p) => (typeof p === 'symbol' ? undefined : bouchon()) }) as never;
const session = async (req: FastifyRequest): Promise<void> => { (req as { auth?: unknown }).auth = { tenantId: 't1', userId: 'u1', role: 'admin' }; };

/** Les modules qui vendent, et ce que l'espace marchand y garde : toute autre écriture lui est refusée. */
const MODULES_QUI_VENDENT: Record<string, readonly string[]> = {
  creditPaiement: [], creditWhatsapp: [], abonnementNumero: [], offrePaiement: [], agence: [],
  // Relier par QR code son propre numéro ne se paie pas.
  numeroFourni: ['POST /application/relier'],
};
/** Les seules lectures qu'un marchand n'a pas : la facture d'une recharge est au nom de son agence. */
const LECTURES_REFUSEES = ['creditPaiement GET /credit/factures/:sessionId'];

/** Chaque route de chaque module d'espace, et celles que l'étape d'achat refuse à cet espace. */
async function relever(offres: SourceOffres) {
  const routes: string[] = [];
  const refusees: string[] = [];
  const phrases = new Set<string>();
  for (const m of modulesDeRoutes(toutBouchonne, new GardeUsageMemoire(120, 0, () => Date.now(), 0))) {
    if (m.acces !== 'tenant') continue;
    const app = Fastify({ logger: false });
    const duModule: Array<{ methode: string; chemin: string }> = [];
    app.addHook('onRoute', (r) => { for (const methode of [r.method].flat()) if (methode !== 'HEAD' && r.path.includes(':tenantId')) duModule.push({ methode, chemin: r.path }); });
    m.monte(app, { ...gardesOuvertes, auth: session, admin: session, encadrement: session, adminOuLien: session, offres });
    await app.ready();
    for (const r of duModule) {
      const cle = `${m.nom} ${r.methode} ${r.chemin.replace('/tenants/:tenantId', '')}`;
      routes.push(cle);
      const res = await app.inject({
        method: r.methode as never, url: r.chemin.replace(':tenantId', 't1').replace(/:[A-Za-z_]+/g, 'x').replace('*', 'x'),
        ...(r.methode === 'GET' || r.methode === 'DELETE' ? {} : { payload: {} }),
      });
      const corps = res.headers['content-type']?.toString().includes('json') ? res.json<{ code?: string; error?: string } | null>() : null;
      if (res.statusCode === 409 && corps?.code === 'gere_par_agence') { refusees.push(cle); phrases.add(corps.error!); }
    }
    await app.close();
  }
  return { routes, refusees, phrases: [...phrases] };
}

describe('les routes', () => {
  it('🔴 chez un marchand, toutes les écritures des modules qui vendent sont refusées, et rien d’autre dans le registre', async () => {
    const r = await relever(source(MARCHAND));
    const ecritures = r.routes.filter((cle) => {
      const [module, methode, chemin] = cle.split(' ') as [string, string, string];
      return module in MODULES_QUI_VENDENT && methode !== 'GET' && !MODULES_QUI_VENDENT[module]!.includes(`${methode} ${chemin}`);
    });
    // Chaque module est bien monté ; `abonnementNumero` n'a que des lectures aujourd'hui, une écriture ajoutée serait refusée.
    for (const nom of Object.keys(MODULES_QUI_VENDENT)) expect(r.routes.some((e) => e.startsWith(`${nom} `)), nom).toBe(true);
    expect(ecritures.length).toBeGreaterThan(5);
    expect(r.refusees.sort()).toEqual([...ecritures, ...LECTURES_REFUSEES].sort());
    expect(r.phrases).toEqual([PHRASE]);
    // L'exception existe encore dans le registre.
    expect(r.routes).toContain('numeroFourni POST /application/relier');
  });

  it('🔴 un marchand en Free lit la même phrase, jamais « passez en Pro »', async () => {
    const r = await relever(source(MARCHAND, 'base'));
    expect(r.refusees).toEqual((await relever(source(MARCHAND))).refusees);
    expect(r.phrases).toEqual([PHRASE]);
  });

  it('🔴 l’espace d’une agence : ni formule, ni essai, ni numéro fourni ; le reste lui reste ouvert', async () => {
    const r = await relever(source(AGENCE));
    expect(r.refusees.sort()).toEqual([
      'numeroFourni POST /numero-fourni', 'numeroFourni POST /numero-fourni/remplacer', 'offrePaiement POST /offre/essai', 'offrePaiement POST /offre/paiement',
    ]);
  });

  it('🔴 un client direct n’est refusé nulle part', async () => {
    expect((await relever(source(null))).refusees).toEqual([]);
  });
});

describe('les outils de Claude et du CSM', () => {
  const qui = { tenantId: 't1', scopes: ['mcp:read', 'mcp:write'], personne: { userId: 'u', autorisationId: 'a' }, acces: 'oauth:a' };
  const deps = (agence: AgenceDeLEspace): DepsMcp => new Proxy({}, {
    get: (_c, p) => (typeof p === 'symbol' || p === 'then' ? undefined : p === 'offres' ? source(agence)
      : p === 'numero' ? { abonnement: async () => null, suiteDuPro: async () => null } : bouchon()),
  }) as DepsMcp;
  const appel = async (agence: AgenceDeLEspace, name: string, args: Record<string, unknown> = {}): Promise<string> =>
    JSON.stringify(await traiterMessage(deps(agence), qui, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }).catch((e: unknown) => String(e)));

  it('🔴 chaque outil de vente refusé chez un marchand, avec le nom de son agence', async () => {
    for (const nom of OUTILS_DE_VENTE) {
      const r = await appel(MARCHAND, nom);
      expect(r, nom).toContain(PHRASE);
      expect(r, nom).toContain('gere_par_agence');
    }
  });

  it('🔴 un client direct n’est refusé par aucun ; l’espace d’une agence, pour la formule seulement', async () => {
    for (const nom of OUTILS_DE_VENTE) {
      expect(await appel(null, nom), nom).not.toContain('gere_par_agence');
      expect((await appel(AGENCE, nom)).includes('gere_par_agence'), nom).toBe(nom === 'subscribe_pro');
    }
  });

  // Le numéro fourni ne se prend par aucun outil : la page ne le propose pas à ces espaces (`sansVente` du lien,
  // `tests/mcp-lien-sans-mode.test.ts`), et la route qui le vend le leur refuse (ci-dessus). Un mode reçu d'une ancienne liste
  // ne prend donc rien, et n'est pas refusé.
  it('🔴 la connexion du numéro n’est pas un achat, même avec le mode « fourni » d’une ancienne liste', async () => {
    for (const agence of [null, AGENCE, MARCHAND]) {
      for (const nom of ['start_whatsapp_connection', 'watch_whatsapp_connection']) {
        for (const mode of ['fourni', 'fourni_application']) expect(await appel(agence, nom, { mode }), nom).not.toContain('gere_par_agence');
      }
    }
  });

  it('un marchand relie toujours son propre numéro', async () => {
    expect(await appel(MARCHAND, 'start_whatsapp_connection')).not.toContain('gere_par_agence');
  });

  it('🔴 le CSM de la console passe par la même porte', async () => {
    const r = await creerExecuteurCsm(deps(MARCHAND)).appeler({ tenantId: 't1', userId: 'u', seanceId: 's' }, [...OUTILS_DE_VENTE][0]!, {});
    expect(JSON.stringify(r)).toContain(PHRASE);
  });

  it('🔴 aucun autre chemin n’exécute un outil : les appelants, relevés dans le code', () => {
    const fichiers = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'))
      .map((f) => ({ f: `src/${f.replaceAll('\\', '/')}`, texte: readFileSync(join('src', f), 'utf8') }));
    const appelants = (motif: RegExp): string[] => fichiers.filter((x) => motif.test(x.texte)).map((x) => x.f).sort();
    // La garde est dans `traiterMessage`, avant le seul appel d'un outil du catalogue.
    expect(appelants(/\boutil\.executer\(/)).toEqual(['src/mcp/serveur.ts']);
    expect(appelants(/\btraiterMessage\(/)).toEqual(['src/csm/console/agence.ts', 'src/csm/console/executeur.ts', 'src/http/mcp.ts', 'src/mcp/agence.ts', 'src/mcp/serveur.ts']);
    // Le catalogue n'est importé en valeur que par qui l'annonce ou le compte : un fichier neuf ici se relit.
    expect(appelants(/import \{[^}]*\bOUTILS\b[^}]*\} from/)).toEqual(CATALOGUE);
  });
});
/** Qui lit le catalogue des outils, et n'en exécute aucun hors de `serveur.ts`. */
const CATALOGUE = ['src/csm/banc.ts', 'src/csm/console/outils.ts', 'src/csm/console/pas.ts', 'src/http/mcp.ts', 'src/offres/offre-des-outils.ts'];

describe('le « oui » d’une mise en ligne', () => {
  type Demande = Parameters<typeof proposer>[3][number];
  const DEMANDES: Record<string, Demande> = {
    quantite_offre: { type: 'quantite_offre', objet: 'sieges', depuis: 0, cible: 1 },
    resiliation_pro: { type: 'resiliation_pro', resilier: true },
    demarrer_pro: { type: 'demarrer_pro' },
    changer_formule: { type: 'changer_formule', vers: 'solo', periodicite: 'mois' },
  };
  const avec = (agence: AgenceDeLEspace) => {
    const m = monter({ offre: 'pro' });
    return { ...m, deps: { ...m.deps, repondeur: { ...m.deps.repondeur, offres: source(agence) } } };
  };

  it('🔴 aucune action d’achat ne se prépare chez un marchand', async () => {
    expect(Object.keys(DEMANDES).sort()).toEqual([...ACTIONS_D_ACHAT].sort());
    for (const [nom, d] of Object.entries(DEMANDES)) {
      expect(await proposer(avec(MARCHAND).deps, T, CSM, [d]), nom).toMatchObject({ ok: false, statut: 409, erreur: PHRASE, details: { code: 'gere_par_agence' } });
      const direct = await proposer(avec(null).deps, T, CSM, [d]).catch((e: unknown) => e);
      expect(JSON.stringify(direct), nom).not.toContain('gere_par_agence');
    }
  });

  it('🔴 l’espace d’une agence ne change pas de formule par un clic non plus ; ses autres achats lui restent', async () => {
    for (const [nom, d] of Object.entries(DEMANDES)) {
      const r = await proposer(avec(AGENCE).deps, T, CSM, [d]).catch((e: unknown) => e);
      expect(JSON.stringify(r).includes('gere_par_agence'), nom).toBe(nom === 'changer_formule');
    }
  });

  it('🔴 un achat préparé avant que l’espace soit confié à une agence est refusé au clic', async () => {
    const m = monter({ offre: 'pro' });
    let agence: AgenceDeLEspace = null;
    const offre = {
      ...m.deps.envois.offre,
      vue: async () => ({ offre: 'pro', sieges: { inclus: 3, achetes: 1, periodicite: 'mois' }, prixSiege: { moisCentimes: 1000, anCentimes: 10000 }, devise: { code: 'eur', figee: true, enVente: ['eur'] } }) as never,
      paiements: { ...m.deps.envois.offre.paiements, sieges: async () => { throw new Error('rien ne se paie ici'); } },
    };
    const deps = {
      ...m.deps, envois: { ...m.deps.envois, offre },
      repondeur: { ...m.deps.repondeur, offres: { offreDe: async (t: string) => source(agence).offreDe(t) } },
    };
    const r = await proposer(deps, T, CSM, [{ type: 'quantite_offre', objet: 'sieges', depuis: 1, cible: 2 }]);
    if (!r.ok) throw new Error(r.erreur);
    agence = MARCHAND;
    expect(await accepter(deps, T, r.valeur.id, ADMIN)).toMatchObject({ ok: false, statut: 409, erreur: expect.stringContaining(PHRASE) });
  });
});
