import { inviterMembre } from '../src/http/users';
import { describe, it, expect } from 'vitest';
import Fastify, { type FastifyRequest } from 'fastify';
import type { VersionMarque } from '../src/agences/marque.pg';
import type { Agence, EspaceMarchand } from '../src/agences/store.pg';
import type { ClientsAgenceRouteDeps } from '../src/http/clients-agence';
import type { PreHandler } from '../src/auth/middleware';
import { modulesDeRoutes } from '../src/server';
import { DuplicateEmailError } from '../src/user/store.pg';
import { gardesOuvertes } from './gardes';
import { plafondDuJourPlein, sansPlafondDuJour } from './invitations';
import { GardeUsageMemoire } from './aide/usage';

/**
 * LES CLIENTS D'UNE AGENCE (0367) PAR LE REGISTRE : l'isolation de `:clientId`, posée par le module sur chacune de ses
 * routes. La base qui répond à `contexte` : `tests/integration/agences-clients.integration.test.ts`.
 */
const uuid = (n: number): string => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [AGENCE, AUTRE_AGENCE, MARCHAND, MARCHAND_DE_L_AUTRE, DIRECT, INVENTE] = [1, 2, 3, 4, 5, 6].map(uuid) as [string, string, string, string, string, string];
/** Qui appartient à qui : l'espace marchand et l'espace de son agence. */
const RATTACHES: Record<string, string> = { [MARCHAND]: AGENCE, [MARCHAND_DE_L_AUTRE]: AUTRE_AGENCE };

function monter(o: { suspendue?: boolean; manque?: number; plafondFree?: number; ouverture?: boolean; validation?: 'inconnu' | 'changee' | 'prise'; dns?: boolean; pris?: boolean; renvoi?: boolean; sansLigne?: boolean; avecCarte?: boolean; pro?: boolean } = {}) {
  const agences = new Map<string, Agence>([AGENCE, AUTRE_AGENCE].map((t) => [t, {
    id: `g-${t}`, tenantId: t, nom: 'Agence', plafondFree: o.plafondFree ?? 20, suspendueLe: o.suspendue ? '2026-12-22T00:00:00.000Z' : null, options: [],
  }]));
  const ecrits: string[] = [];
  const invites: Array<{ tenant: string; email: string; role: string }> = [];
  const audit: Array<{ tenantId: string; action: string; detail: Record<string, unknown> | undefined }> = [];
  const remontees: string[] = [];
  const marques: unknown[] = [];
  /** Les gestes de la marque, dans leur ordre. */
  const gestes: string[] = [];
  let [proposee, validee]: [VersionMarque | null, VersionMarque | null] = [null, null];
  const prevenus: string[] = [];
  let domainePropre: string | null = null;
  const invalides: string[] = [];
  const formules = new Map<string, 'base' | 'solo' | 'pro'>([[MARCHAND, o.pro ? 'pro' : 'solo'], [MARCHAND_DE_L_AUTRE, 'pro']]);
  const deps: ClientsAgenceRouteDeps = {
    agences: {
      contexte: async (t, client) => {
        const agence = agences.get(t);
        return agence ? { agence, estClient: client !== null && RATTACHES[client] === t } : null;
      },
      marchands: async (ids) => new Map(ids.map((id) => [id, [{ id: MARCHAND, nom: 'Boutique', formule: 'solo' } as EspaceMarchand]])),
      creerMarchand: async (id, nom, formule, ia) => {
        if (formule === 'base' && (o.plafondFree ?? 20) === 0) return 'plafond_free';
        if (o.manque && formule !== 'base') return { manque: o.manque };
        ecrits.push(`creer ${id} ${nom} ${formule} ${JSON.stringify(ia)}`);
        return { id: uuid(7) };
      },
      changerFormule: async (id, client, formule) => {
        const avant = formules.get(client)!;
        if (o.manque && formule !== 'base') return { manque: o.manque };
        ecrits.push(`formule ${id} ${client} ${formule}`);
        return { avant };
      },
      choisirLigne: async (id, client, prise) => {
        if (o.manque && prise) return { manque: o.manque };
        ecrits.push(`ligne ${id} ${client} ${prise}`);
        if (prise && formules.get(client) !== 'pro') return 'pas_pro';
        return { change: true, jusquAu: prise ? null : new Date('2027-01-31T12:00:00Z') };
      },
      reglerIa: async (id, client, ia) => { ecrits.push(`ia ${id} ${client} ${JSON.stringify(ia)}`); return { avant: 'aucune' }; },
      domainePropre: async () => domainePropre,
      domainePris: async () => o.pris === true,
      poserDomainePropre: async (id, d) => {
        if (o.pris) return 'pris';
        gestes.push(`ranger ${id} ${d ?? '-'}`);
        const avant = domainePropre;
        domainePropre = d;
        return { avant };
      },
    },
    marques: {
      deAgences: async (ids) => new Map(ids.map((id) => [id, { proposee, validee }])),
      proposer: async (id, m, logo, icone) => {
        marques.push([id, m, logo, ...(icone === undefined ? [] : [icone])]);
        proposee = { ...m, logo: logo === undefined ? proposee?.logo ?? null : logo && 'png', icone: icone === undefined ? proposee?.icone ?? null : icone && 'png', version: `v${marques.length}`, le: '', par: null };
        return proposee.version;
      },
      valider: async (t, version, par) => {
        gestes.push(`valider ${t} ${version} ${par}`);
        if (o.validation) return o.validation;
        validee = proposee;
        return 'ok';
      },
    },
    ouvrirAdresse: async (nom) => { gestes.push(`ouvrir ${nom}`); return o.ouverture ?? true; },
    renvoyerAdresse: async (nom, vers) => { gestes.push(`renvoyer ${nom} ${vers}`); return o.renvoi ?? true; },
    fermerAdresse: async (nom) => { gestes.push(`fermer ${nom}`); },
    meneA: async (d, c) => { gestes.push(`dns ${d} ${c}`); return o.dns ?? true; },
    domaineAgences: 'agences.exemple',
    prevenir: (t) => { prevenus.push(t); },
    invitation: {
      users: {
        createPending: async (tenant: string, email: string, role: string) => {
          if (email === 'deja@exemple.test') throw new DuplicateEmailError();
          invites.push({ tenant, email, role });
          return { id: 'u-neuf', email, name: null, role, pending: true, disabled: false, agence: false, lastLoginAt: null, createdAt: '' };
        },
        getById: async () => null,
        getTenantName: async () => 'Boutique',
      },
      createInviteToken: async () => 'jeton', consoleDe: async () => 'https://console.exemple.test', signatureDe: async () => null,
      placeDuJour: sansPlafondDuJour,
    },
    audit: async (tenantId, _acteur, action, _cible, detail) => { audit.push({ tenantId, action, detail }); },
    ligne: {
      enVente: o.sansLigne !== true, numeroAvecCarte: async () => o.avecCarte === true,
      recharger: async (t, client, corps, payeur) => {
        ecrits.push(`recharge ${t} ${client} ${JSON.stringify(corps)} ${payeur}`);
        return { ok: true, valeur: { url: 'https://checkout.stripe.com/c/1' } };
      },
    },
    invaliderOffre: (t) => { invalides.push(t); },
    remonterCle: (t) => { remontees.push(t); },
  };
  return { deps, ecrits, invites, audit, invalides, remontees, marques, gestes, prevenus };
}

/** Le module, monté PAR LE REGISTRE (étape d'espace comprise), pour la session de l'espace `espace`. */
async function app(deps: ClientsAgenceRouteDeps, espace: string, limiteCouteuse?: PreHandler) {
  const f = Fastify({ logger: false });
  const routes: Array<{ methode: string; chemin: string }> = [];
  f.addHook('onRoute', (r) => { for (const m of [r.method].flat()) if (m !== 'HEAD') routes.push({ methode: m, chemin: r.path }); });
  const session = async (req: FastifyRequest): Promise<void> => { (req as { auth?: unknown }).auth = { tenantId: espace, userId: 'u1', role: 'admin' }; };
  const module = modulesDeRoutes({ clientsAgence: deps } as never, new GardeUsageMemoire(120, 0, () => Date.now(), 0)).find((m) => m.nom === 'clientsAgence')!;
  module.monte(f, { ...gardesOuvertes, auth: session, admin: session, encadrement: session, adminOuLien: session, ...(limiteCouteuse ? { limiteCouteuse } : {}) });
  await f.ready();
  return { f, routes };
}
/** Un corps juste pour chaque écriture : un refus vient de l'isolation, jamais de la forme. */
const MARQUE = { nom: 'Agence Paul', couleur: '#0066aa', emailSupport: 'aide@agence.test', sousDomaine: 'paul', accueil: null, invitation: null, menuFonce: false, lienAide: null };
const CORPS: Record<string, unknown> = {
  'PUT /tenants/:tenantId/clients/marque': MARQUE,
  'PUT /tenants/:tenantId/clients/domaine': { domaine: 'app.paul.fr' },
  'DELETE /tenants/:tenantId/clients/domaine': undefined,
  'POST /tenants/:tenantId/clients': { nom: 'Boutique', formule: 'solo', ia: { mode: 'aucune' } },
  'PUT /tenants/:tenantId/clients/:clientId/ia': { mode: 'budget', euros: 20 },
  'PATCH /tenants/:tenantId/clients/:clientId': { formule: 'pro' },
  'PUT /tenants/:tenantId/clients/:clientId/ligne': { prise: false },
  'POST /tenants/:tenantId/clients/:clientId/ligne/recharge': { offre: 'wa_50' },
  'POST /tenants/:tenantId/clients/:clientId/invitations': { email: 'chef@exemple.test' },
};
const appeler = async (a: Awaited<ReturnType<typeof app>>, r: { methode: string; chemin: string }, espace: string, client = INVENTE, corps?: unknown) => {
  const payload = corps ?? CORPS[`${r.methode} ${r.chemin}`];
  return a.f.inject({
    method: r.methode as never, url: r.chemin.replace(':tenantId', espace).replace(':clientId', client),
    ...(payload === undefined ? {} : { payload: payload as object }),
  });
};
const FORMULE = { methode: 'PATCH', chemin: '/tenants/:tenantId/clients/:clientId' };
const REGLER_IA = { methode: 'PUT', chemin: '/tenants/:tenantId/clients/:clientId/ia' };
const LIGNE = { methode: 'PUT', chemin: '/tenants/:tenantId/clients/:clientId/ligne' };
const RECHARGER = { methode: 'POST', chemin: '/tenants/:tenantId/clients/:clientId/ligne/recharge' };
const CREER = { methode: 'POST', chemin: '/tenants/:tenantId/clients' };
const LISTE = { methode: 'GET', chemin: '/tenants/:tenantId/clients' };
const PROPOSER = { methode: 'PUT', chemin: '/tenants/:tenantId/clients/marque' };
const INVITER = { methode: 'POST', chemin: '/tenants/:tenantId/clients/:clientId/invitations' };

describe('les clients d’une agence', () => {
  it('🔴 chaque route à :clientId du registre refuse en 404 tout espace qui n’est pas un marchand de CETTE agence, sans rien écrire', async () => {
    const m = monter();
    const a = await app(m.deps, AGENCE);
    const cibles = a.routes.filter((r) => r.chemin.includes(':clientId'));
    expect(cibles.length).toBeGreaterThan(0);
    for (const r of cibles) {
      const reponses = new Set<string>();
      for (const client of [MARCHAND_DE_L_AUTRE, DIRECT, AGENCE, AUTRE_AGENCE, INVENTE, 'pas-un-uuid']) {
        const res = await appeler(a, r, AGENCE, client);
        expect(res.statusCode, `${r.methode} ${r.chemin} ${client}`).toBe(404);
        reponses.add(res.body);
      }
      // La même réponse partout : elle ne dit pas qu'un espace existe ailleurs.
      expect(reponses.size).toBe(1);
      // Le témoin : son propre marchand passe.
      expect((await appeler(a, r, AGENCE, MARCHAND)).statusCode, `${r.methode} ${r.chemin}`).toBeLessThan(300);
    }
    expect(m.ecrits.every((e) => e.includes(MARCHAND))).toBe(true);
    expect(m.invites.every((i) => i.tenant === MARCHAND)).toBe(true);
    await a.f.close();
  });

  it('🔴 un espace sans agence, celui d’un marchand compris : 404 partout, sur chaque route du module', async () => {
    for (const espace of [DIRECT, MARCHAND]) {
      const m = monter();
      const a = await app(m.deps, espace);
      for (const r of a.routes) expect((await appeler(a, r, espace, MARCHAND)).statusCode, `${r.methode} ${r.chemin}`).toBe(404);
      expect([m.ecrits, m.invites, m.audit]).toEqual([[], [], []]);
      await a.f.close();
    }
  });

  it('🔴 une agence suspendue lit sa liste, et chaque écriture du module est refusée en 409', async () => {
    const m = monter({ suspendue: true });
    const a = await app(m.deps, AGENCE);
    const liste = await appeler(a, LISTE, AGENCE);
    expect(liste.statusCode).toBe(200);
    expect(liste.json()).toMatchObject({ agence: { nom: 'Agence', plafondFree: 20, suspendue: true }, clients: [{ id: MARCHAND }] });
    const ecritures = a.routes.filter((r) => r.methode !== 'GET');
    expect(ecritures.length).toBe(Object.keys(CORPS).length);
    for (const r of ecritures) {
      const res = await appeler(a, r, AGENCE, MARCHAND);
      expect(res.statusCode, `${r.methode} ${r.chemin}`).toBe(409);
      expect(res.json()).toMatchObject({ code: 'agence_suspendue' });
    }
    expect([m.ecrits, m.invites, m.audit]).toEqual([[], [], []]);
    await a.f.close();
  });

  it('🔴 sans assez de crédit : ni Solo, ni Pro, ni ligne, et le refus dit combien il manque ; créer en Free et inviter ne demandent rien', async () => {
    const m = monter({ manque: 1_500, pro: true });
    const a = await app(m.deps, AGENCE);
    for (const [r, corps] of [
      [CREER, { nom: 'Boutique', formule: 'solo', ia: { mode: 'aucune' } }], [FORMULE, { formule: 'pro' }], [LIGNE, { prise: true }],
    ] as const) {
      const res = await appeler(a, r, AGENCE, MARCHAND, corps);
      expect([res.statusCode, res.json()], `${r.methode} ${r.chemin}`).toEqual([409, expect.objectContaining({ code: 'credit_insuffisant', manque_centimes: 1_500, error: expect.stringContaining('Il manque 15 € de crédit') })]);
    }
    expect([m.ecrits, m.audit]).toEqual([[], []]);
    expect((await appeler(a, CREER, AGENCE, '', { nom: 'Boutique', formule: 'base', ia: { mode: 'aucune' } })).statusCode).toBe(201);
    expect((await appeler(a, INVITER, AGENCE, MARCHAND, { email: 'chef@exemple.test' })).statusCode).toBe(201);
    await a.f.close();
  });

  it('ouvrir un client : le nom rogné, la formule choisie, tracé chez l’agence et chez le marchand', async () => {
    const m = monter();
    const a = await app(m.deps, AGENCE);
    const res = await appeler(a, CREER, AGENCE, '', { nom: '  Boutique  ', formule: 'pro', ia: { mode: 'budget', euros: 20 } });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ id: uuid(7), nom: 'Boutique', formule: 'pro' });
    expect(m.ecrits).toEqual([`creer g-${AGENCE} Boutique pro {"mode":"budget","montantMicroEur":20000000}`]);
    expect(m.audit.map((e) => [e.tenantId, e.action])).toEqual([[AGENCE, 'agence.client_cree'], [uuid(7), 'agence.client_cree']]);
    await a.f.close();
  });

  it('un corps faux est refusé en 400 : nom vide, formule inconnue ou en trop, champ inconnu', async () => {
    const m = monter();
    const a = await app(m.deps, AGENCE);
    const ia = { mode: 'illimite' };
    for (const corps of [{ nom: ' ', formule: 'pro', ia }, { nom: 'x', formule: 'entreprise', ia }, { nom: 'x', ia }, { nom: 'x', formule: 'pro', ia, agenceId: 'g' }, { nom: 'x', formule: 'pro' }]) {
      expect((await appeler(a, CREER, AGENCE, '', corps)).statusCode).toBe(400);
    }
    for (const corps of [{}, { mode: 'budget' }, { mode: 'budget', euros: 0 }, { mode: 'budget', euros: 2.5 }, { mode: 'budget', euros: -5 }, { mode: 'budget', euros: 10_001 }, { mode: 'illimite', euros: 5 }, { mode: 'gratuit' }]) {
      expect((await appeler(a, REGLER_IA, AGENCE, MARCHAND, corps)).statusCode, JSON.stringify(corps)).toBe(400);
    }
    for (const corps of [{}, { formule: 'business' }, { formule: 'pro', tenantId: DIRECT }]) {
      expect((await appeler(a, FORMULE, AGENCE, MARCHAND, corps)).statusCode).toBe(400);
    }
    expect((await appeler(a, INVITER, AGENCE, MARCHAND, { email: 'a@exemple.test', role: 'agent' })).statusCode).toBe(400);
    expect((await appeler(a, INVITER, AGENCE, MARCHAND, { email: 'pas-une-adresse' })).statusCode).toBe(400);
    expect([m.ecrits, m.invites]).toEqual([[], []]);
    await a.f.close();
  });

  it('le plafond de Free atteint : 409, le nombre et quoi faire', async () => {
    const m = monter({ plafondFree: 0 });
    const a = await app(m.deps, AGENCE);
    const res = await appeler(a, CREER, AGENCE, '', { nom: 'Boutique', formule: 'base', ia: { mode: 'aucune' } });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'plafond_free' });
    await a.f.close();
  });

  it('🔴 changer la formule vide le cache de l’offre du marchand ; la même formule redemandée ne se trace pas', async () => {
    const m = monter();
    const a = await app(m.deps, AGENCE);
    expect((await appeler(a, FORMULE, AGENCE, MARCHAND, { formule: 'pro' })).statusCode).toBe(200);
    expect(m.invalides).toEqual([MARCHAND]);
    expect(m.audit.map((e) => e.action)).toEqual(['agence.formule_changee', 'agence.formule_changee']);
    expect((await appeler(a, FORMULE, AGENCE, MARCHAND, { formule: 'solo' })).statusCode).toBe(200);
    expect(m.audit).toHaveLength(2);
    await a.f.close();
  });

  it('🔴 régler l’IA d’un client : la clé de modèle suit, et le montant ne s’écrit jamais dans le journal du client', async () => {
    const m = monter();
    const a = await app(m.deps, AGENCE);
    expect((await appeler(a, REGLER_IA, AGENCE, MARCHAND, { mode: 'budget', euros: 20 })).json()).toEqual({ id: MARCHAND, ia: 'budget' });
    expect(m.ecrits).toEqual([`ia g-${AGENCE} ${MARCHAND} {"mode":"budget","montantMicroEur":20000000}`]);
    expect(m.audit).toEqual([
      { tenantId: AGENCE, action: 'agence.ia_reglee', detail: { ia: 'budget', iaAvant: 'aucune', euros: 20 } },
      { tenantId: MARCHAND, action: 'agence.ia_reglee', detail: { ia: 'budget', iaAvant: 'aucune' } },
    ]);
    expect(m.remontees).toEqual([MARCHAND]);
    // Fermer l'IA n'a aucune clé à remonter.
    expect((await appeler(a, REGLER_IA, AGENCE, MARCHAND, { mode: 'aucune' })).statusCode).toBe(200);
    expect(m.remontees).toHaveLength(1);
    await a.f.close();
  });

  it('🔴 la ligne de crédit : en Pro, avant que le numéro soit connecté avec la sienne ; elle s’arrête toujours, et se trace des deux côtés', async () => {
    const code = async (o: Parameters<typeof monter>[0], prise: boolean, pro = true) => {
      const m = monter({ ...o, pro });
      const a = await app(m.deps, AGENCE);
      const res = await appeler(a, LIGNE, AGENCE, MARCHAND, { prise });
      await a.f.close();
      return { statut: res.statusCode, corps: res.json(), ecrit: m.ecrits.some((e) => e.startsWith('ligne')), audit: m.audit.filter((e) => e.action.startsWith('agence.ligne')) };
    };
    expect(await code({ sansLigne: true }, true)).toMatchObject({ statut: 503, corps: { code: 'ligne_indisponible' }, ecrit: false });
    expect(await code({ avecCarte: true }, true)).toMatchObject({ statut: 409, corps: { code: 'numero_avec_carte' }, ecrit: false });
    expect(await code({}, true, false)).toMatchObject({ statut: 409, corps: { code: 'ligne_hors_pro' }, audit: [] });
    expect(await code({}, true)).toMatchObject({ statut: 200, corps: { prise: true, jusquAu: null } });
    // Arrêter ne dépend ni de la vente, ni du crédit, ni du numéro.
    const arret = await code({ sansLigne: true, manque: 2_000, avecCarte: true }, false);
    expect(arret).toMatchObject({ statut: 200, corps: { prise: false, jusquAu: '2027-01-31T12:00:00.000Z' } });
    expect(arret.audit).toEqual([AGENCE, MARCHAND].map((tenantId) => ({ tenantId, action: 'agence.ligne_arretee', detail: { jusquAu: '2027-01-31T12:00:00.000Z' } })));
  });

  it('🔴 recharger un client : la page de Stripe pour CE client, payée par l’espace de l’agence de la session', async () => {
    const m = monter();
    const a = await app(m.deps, AGENCE);
    expect((await appeler(a, RECHARGER, AGENCE, MARCHAND, { offre: 'wa_100' })).json()).toEqual({ url: 'https://checkout.stripe.com/c/1' });
    expect(m.ecrits).toEqual([`recharge ${AGENCE} ${MARCHAND} {"offre":"wa_100"} u1`]);
    expect((await appeler(a, LISTE, AGENCE)).json()).toMatchObject({ ligne: { enVente: true, prixCentimes: 2_000, recharges: [{ offre: 'wa_50' }, {}, {}, {}] } });
    await a.f.close();
  });

  it('🔴 publier sa marque : en ligne sans relecture, l’adresse ouverte d’abord et une seule fois, l’équipe prévenue de ce qui change', async () => {
    const m = monter();
    const a = await app(m.deps, AGENCE);
    const png = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]).toString('base64')}`;
    for (const logo of [undefined, null, png]) {
      expect((await appeler(a, PROPOSER, AGENCE, '', { ...MARQUE, nom: ' Agence Paul ', couleur: '#0066AA', ...(logo === undefined ? {} : { logo }) })).statusCode).toBe(200);
    }
    expect(m.marques).toEqual([
      [`g-${AGENCE}`, MARQUE, undefined], [`g-${AGENCE}`, MARQUE, null], [`g-${AGENCE}`, MARQUE, { bytes: expect.any(Buffer), mime: 'image/png' }],
    ]);
    expect(m.gestes).toEqual(['ouvrir paul.agences.exemple', ...[1, 2, 3].map((n) => `valider ${AGENCE} v${n} u1`)]);
    expect(m.prevenus).toHaveLength(2); // la première mise en ligne, puis le logo ; pas la marque réenregistrée à l'identique
    expect(m.audit.map((e) => [e.tenantId, e.action])).toEqual([1, 2, 3].map(() => [AGENCE, 'agence.marque_publiee']));
    await a.f.close();
  });

  it('l’icône et les textes partent avec la marque, et l’équipe est prévenue d’un mot changé', async () => {
    const m = monter();
    const a = await app(m.deps, AGENCE);
    const png = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]).toString('base64')}`;
    const plus = { accueil: 'Bienvenue', invitation: 'À demain !', menuFonce: true, lienAide: 'https://paul.test/aide' };
    expect((await appeler(a, PROPOSER, AGENCE, '', { ...MARQUE, ...plus, icone: png })).statusCode).toBe(200);
    expect(m.marques).toEqual([[`g-${AGENCE}`, { ...MARQUE, ...plus }, undefined, { bytes: expect.any(Buffer), mime: 'image/png' }]]);
    expect((await appeler(a, PROPOSER, AGENCE, '', { ...MARQUE, ...plus, invitation: 'À jeudi !' })).statusCode).toBe(200);
    expect(m.prevenus).toHaveLength(2);
    await a.f.close();
  });

  it('🔴 une adresse qui ne s’ouvre pas, prise ou changée ailleurs : 409, rien au journal, et jamais en ligne avant l’adresse', async () => {
    const fermee = monter({ ouverture: false });
    const a = await app(fermee.deps, AGENCE);
    const res = await appeler(a, PROPOSER, AGENCE);
    expect([res.statusCode, res.json().code, fermee.gestes, fermee.audit]).toEqual([409, 'adresse_non_ouverte', ['ouvrir paul.agences.exemple'], []]);
    expect(fermee.prevenus).toHaveLength(1);
    await a.f.close();
    for (const [validation, statut, code] of [['prise', 409, 'sous_domaine_pris'], ['changee', 409, 'marque_changee'], ['inconnu', 404, undefined]] as const) {
      const m = monter({ validation });
      const b = await app(m.deps, AGENCE);
      const r = await appeler(b, PROPOSER, AGENCE);
      expect([r.statusCode, r.json().code, m.audit, m.prevenus]).toEqual([statut, code, [], []]);
      await b.f.close();
    }
  });

  it('🔴 une marque fausse est refusée en 400 avec sa phrase, rien n’est écrit', async () => {
    const m = monter();
    const a = await app(m.deps, AGENCE);
    const svg = `data:image/svg+xml;base64,${Buffer.from('<svg onload="x()"/>').toString('base64')}`;
    const iconeLourde = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(128 * 1024)]).toString('base64')}`;
    const svgDeguise = `data:image/png;base64,${Buffer.from('<svg onload="x()"/>').toString('base64')}`;
    for (const [champ, phrase] of [
      [{ nom: ' ' }, /nom/], [{ nom: '<b>Paul</b>' }, /interdit/], [{ couleur: 'rouge' }, /couleur/], [{ couleur: '#ffd000' }, /trop claire/],
      [{ emailSupport: 'paul' }, /e-mail/], [{ sousDomaine: 'api' }, /réservée/], [{ sousDomaine: 'WWW' }, /réservée/], [{ sousDomaine: '-paul' }, /tiret/],
      [{ sousDomaine: 'paul.autre' }, /lettres/], [{ sousDomaine: 'xn--paul' }, /réservée/], [{ sousDomaine: 'whatsapp-aide' }, /réservée/],
      [{ sousDomaine: 'meta' }, /réservée/], [{ nom: 'Support Whats App' }, /autre marque/], [{ nom: 'Messaging Me' }, /autre marque/], [{ logo: svg }, /PNG ou JPEG/], [{ logo: svgDeguise }, /PNG ou JPEG/],
      [{ icone: svgDeguise }, /icône doit être/], [{ icone: iconeLourde }, /icône est trop lourde/], [{ invitation: 'https://x.test' }, /lien/], [{ lienAide: 'http://x.test' }, /https/],
    ] as const) {
      const res = await appeler(a, PROPOSER, AGENCE, '', { ...MARQUE, ...champ });
      expect(res.statusCode, JSON.stringify(champ)).toBe(400);
      expect(res.json<{ error: string }>().error, JSON.stringify(champ)).toMatch(phrase);
    }
    expect([m.marques, m.prevenus, m.audit]).toEqual([[], [], []]);
    await a.f.close();
  });

  it('inviter chez un client : un administrateur, dans SON espace', async () => {
    const m = monter();
    const a = await app(m.deps, AGENCE);
    expect((await appeler(a, INVITER, AGENCE, MARCHAND)).statusCode).toBe(201);
    expect(m.invites).toEqual([{ tenant: MARCHAND, email: 'chef@exemple.test', role: 'admin' }]);
    expect(m.audit.map((e) => e.tenantId).sort()).toEqual([AGENCE, MARCHAND].sort());
    expect((await appeler(a, INVITER, AGENCE, MARCHAND, { email: 'deja@exemple.test' })).statusCode).toBe(409);
    await a.f.close();
  });

  it('🔴 inviter chez un client passe le plafond des routes lourdes de l’espace : au refus, aucun e-mail ne part', async () => {
    // Chaque appel fait partir un e-mail de notre domaine vers une adresse que l'agence choisit : la route ordinaire d'invitation
    // est plafonnée, celle-ci ne l'était pas.
    const m = monter();
    const passees: string[] = [];
    const a = await app(m.deps, AGENCE, async (req, reply) => {
      passees.push(`${req.method} ${req.routeOptions.url}`);
      if (passees.length > 1) await reply.code(429).send({ error: 'trop de demandes' });
    });
    expect((await appeler(a, INVITER, AGENCE, MARCHAND)).statusCode).toBe(201);
    expect((await appeler(a, INVITER, AGENCE, MARCHAND, { email: 'autre@exemple.test' })).statusCode).toBe(429);
    expect(passees).toEqual(Array(2).fill('POST /tenants/:tenantId/clients/:clientId/invitations'));
    expect(m.invites).toEqual([{ tenant: MARCHAND, email: 'chef@exemple.test', role: 'admin' }]);
    await a.f.close();
  });

  it('🔴 inviter chez un client prend une place dans le plafond du jour de l’agence : plein, 429 avec son nombre, rien ne part', async () => {
    const m = monter();
    const demandes: string[] = [];
    const envois: string[] = [];
    const invitation = {
      ...m.deps.invitation, sendEmail: async (e: { to: string }) => { envois.push(e.to); },
      placeDuJour: async (t: string) => { demandes.push(t); return demandes.length > 1 ? plafondDuJourPlein(t) : null; },
    };
    const a = await app({ ...m.deps, invitation }, AGENCE);
    expect((await appeler(a, INVITER, AGENCE, MARCHAND)).statusCode).toBe(201);
    const r = await appeler(a, INVITER, AGENCE, MARCHAND, { email: 'autre@exemple.test' });
    expect(r.statusCode).toBe(429);
    expect(r.json()).toEqual({
      error: 'Votre agence a atteint son plafond de 50 invitations par jour, tous clients confondus. Il repart à minuit, heure de Paris.',
      code: 'invitations_jour', reessayerDansS: 3_600,
    });
    // La place se demande pour l'espace du CLIENT : c'est lui que le plafond rattache à son agence.
    expect(demandes).toEqual([MARCHAND, MARCHAND]);
    expect(m.invites).toEqual([{ tenant: MARCHAND, email: 'chef@exemple.test', role: 'admin' }]);
    expect(envois).toEqual(['chef@exemple.test']);
    expect(m.audit.filter((e) => e.action === 'agence.client_invite')).toHaveLength(1);
    await a.f.close();
  });

  const DOMAINE = { methode: 'PUT', chemin: '/tenants/:tenantId/clients/domaine' };
  const RETIRER = { methode: 'DELETE', chemin: '/tenants/:tenantId/clients/domaine' };
  it('🔴 le domaine propre ne se range qu’une fois son DNS lu vers l’adresse de CETTE agence, puis ouvert ; en changer ferme l’ancien', async () => {
    const m = monter();
    const a = await app(m.deps, AGENCE);
    const poser = async (domaine: string) => (await appeler(a, DOMAINE, AGENCE, '', { domaine }));
    expect((await poser('app.paul.fr')).json()).toMatchObject({ code: 'marque_absente' });
    expect((await appeler(a, PROPOSER, AGENCE, '', MARQUE)).statusCode).toBe(200);
    m.gestes.length = 0;
    expect((await poser('app.paul.fr')).json()).toEqual({ domainePropre: 'app.paul.fr' });
    expect(m.gestes).toEqual(['dns app.paul.fr paul.agences.exemple', 'renvoyer app.paul.fr paul.agences.exemple', `ranger g-${AGENCE} app.paul.fr`]);
    expect((await poser('chat.paul.fr')).statusCode).toBe(200);
    expect(m.gestes.at(-1)).toBe('fermer app.paul.fr');
    expect((await poser('chat.paul.fr')).statusCode).toBe(200);
    expect((await appeler(a, RETIRER, AGENCE)).json()).toEqual({ domainePropre: null });
    expect(m.gestes.at(-1)).toBe('fermer chat.paul.fr');
    expect((await appeler(a, RETIRER, AGENCE)).statusCode).toBe(200);
    expect(m.audit.map((e) => e.action).filter((x) => x.startsWith('agence.domaine'))).toEqual(['agence.domaine_ouvert', 'agence.domaine_ouvert', 'agence.domaine_retire']);
    await a.f.close();
  });

  it('🔴 un DNS absent, un domaine pris, un nom qui ne s’ouvre pas ou qui n’est pas à elle : rien n’est rangé, et le refus dit quoi faire', async () => {
    for (const [o, code, domaine] of [[{ dns: false }, 'dns_absent', 'app.paul.fr'], [{ pris: true }, 'domaine_pris', 'app.paul.fr'], [{}, undefined, 'x.messagingme.app']] as const) {
      const m = monter(o);
      const a = await app(m.deps, AGENCE);
      await appeler(a, PROPOSER, AGENCE, '', MARQUE);
      const r = await appeler(a, DOMAINE, AGENCE, '', { domaine });
      expect([r.statusCode, r.json().code]).toEqual([code ? 409 : 400, code]);
      // 🔴 Ni rangé, ni touché chez Vercel : le domaine d'une autre agence garde son renvoi à elle.
      expect(m.gestes.filter((g) => /^(ranger|renvoyer)/.test(g))).toEqual([]);
      await a.f.close();
    }
    const m = monter({ renvoi: false });
    const a = await app(m.deps, AGENCE);
    await appeler(a, PROPOSER, AGENCE, '', MARQUE);
    expect((await appeler(a, DOMAINE, AGENCE, '', { domaine: 'app.paul.fr' })).json()).toMatchObject({ code: 'domaine_non_ouvert' });
    expect(m.gestes.some((g) => g.startsWith('ranger'))).toBe(false);
    expect(m.prevenus.at(-1)).toContain('app.paul.fr');
    await a.f.close();
  });

  it('🔴 l’agence change d’adresse : son domaine propre renvoie vers la neuve, une fois celle-ci en ligne ; un échec prévient l’équipe', async () => {
    for (const renvoi of [true, false]) {
      const m = monter({ renvoi: true });
      const a = await app(m.deps, AGENCE);
      await appeler(a, PROPOSER, AGENCE, '', MARQUE);
      expect((await appeler(a, DOMAINE, AGENCE, '', { domaine: 'app.paul.fr' })).statusCode).toBe(200);
      m.gestes.length = 0;
      m.prevenus.length = 0;
      // La même adresse réenregistrée ne touche à rien.
      expect((await appeler(a, PROPOSER, AGENCE, '', { ...MARQUE, couleur: '#aa0066' })).statusCode).toBe(200);
      expect(m.gestes.some((g) => g.startsWith('renvoyer'))).toBe(false);
      m.deps.renvoyerAdresse = async (nom, vers) => { m.gestes.push(`renvoyer ${nom} ${vers}`); return renvoi; };
      expect((await appeler(a, PROPOSER, AGENCE, '', { ...MARQUE, sousDomaine: 'paul-et-fils' })).statusCode).toBe(200);
      expect(m.gestes.map((g) => g.split(' ').slice(0, 3).join(' ')).slice(-3)).toEqual(['ouvrir paul-et-fils.agences.exemple', expect.stringMatching(/^valider /), 'renvoyer app.paul.fr paul-et-fils.agences.exemple']);
      expect(m.prevenus.some((t) => t.includes('app.paul.fr') && t.includes('paul-et-fils.agences.exemple'))).toBe(!renvoi);
      await a.f.close();
    }
  });

  it('le mot de l’agence part quand ELLE invite, jamais quand un membre du client en invite un autre', async () => {
    const m = monter();
    const envois: string[] = [];
    const invitation = {
      ...m.deps.invitation, sendEmail: async (e: { text: string }) => { envois.push(e.text); },
      signatureDe: async () => ({ nom: 'Agence Paul', couleur: null, logo: null, support: null, domaine: 'agences.exemple', invitation: 'Je vous appelle demain.' }),
    };
    const a = await app({ ...m.deps, invitation }, AGENCE);
    expect((await appeler(a, INVITER, AGENCE, MARCHAND)).statusCode).toBe(201);
    expect((await inviterMembre({ ...invitation, audit: undefined }, MARCHAND, { email: 'collegue@exemple.test', role: 'agent', nom: '' }, {})).ok).toBe(true);
    expect(envois.map((t) => t.includes('Je vous appelle demain.'))).toEqual([true, false]);
    await a.f.close();
  });
});
