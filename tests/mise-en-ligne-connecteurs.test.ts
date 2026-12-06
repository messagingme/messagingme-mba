import { describe, it, expect } from 'vitest';
import { accepter, proposer, reprendre } from '../src/mise-en-ligne/mise-en-ligne';
import { executerEnvoi, type ContexteExecution, type DepsEnvoisAuOui, type EnvoiGarde } from '../src/mise-en-ligne/envois';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import type { AuthSource, ConfigOAuth, SourceVue } from '../src/agent/sources';
import { envoisAuOuiInertes } from './routes-inertes';
import { ADMIN, AUTRE, CSM, T, monter } from './mise-en-ligne-fixtures';

/**
 * CHANGER L'ADRESSE D'UN SYSTÈME CONNECTÉ, AU OUI (lot « parité du lot 1 », point 6, décision de Julien du 2026-12-05).
 * L'adresse d'un système, et celle de son jeton OAuth, sont les sorties de l'espace : la clé, le jeton ou le secret y
 * partent, et les données qu'il reçoit. Depuis Claude, une adresse qui change passe donc par la page d'un oui, qui nomme
 * l'ancienne et la nouvelle telles que le réseau les lit, ce qui y partira et tout ce qui l'appelle ; un administrateur
 * clique, et le clic écrit par la MÊME fonction que la page Connecteurs API (`modifierSystemeHttp`), sur un faux dépôt dont
 * les méthodes lisent `this`. Le reste (le client_id, le scope) change sur-le-champ, fusionné avec la connexion existante.
 */
const SYS = '00000000-0000-4000-8000-0000000000c1';
const OAUTH = '00000000-0000-4000-8000-0000000000c3';
const SERVEUR_MCP = '00000000-0000-4000-8000-0000000000c2';
const ZOHO: ConfigOAuth = { tokenUrl: 'https://accounts.zoho.eu/oauth/v2/token', clientId: '1000.ABC', username: '', scope: 'ZohoCRM.modules.ALL', prefixe: 'Zoho-oauthtoken' };
const FIN = 'Vérifiez que ce sont bien les adresses que vous ou votre prestataire avez données : le nom de chaque serveur y est '
  + 'écrit comme le réseau le lit (une lettre d’un autre alphabet y apparaît en « xn-- »). Claude vous a montré ce changement '
  + 'dans la conversation, avant de vous envoyer ici.';

const vue = (over: Partial<SourceVue> = {}): SourceVue => ({
  id: SYS, tenantId: T, kind: 'http', label: 'ERP', baseUrl: 'https://api.client.fr/v1', authKind: 'bearer', authHeaderName: null,
  oauth: null, aAuthentification: true, secretPublie: false, status: 'active', lastOkAt: null, lastError: null, outilsActifs: 2,
  agents: 1, ...over,
});

/** Le magasin des systèmes, comme le vrai : une classe dont les méthodes lisent `this`, passée entière. */
class FauxSources {
  readonly patches: Array<{ tenant: string; id: string; patch: Record<string, unknown> }> = [];
  lignes: SourceVue[] = [
    vue(),
    vue({ id: OAUTH, label: 'Zoho CRM', baseUrl: 'https://www.zohoapis.eu/crm/v5', authKind: 'oauth_client', oauth: ZOHO, outilsActifs: 0, agents: 0 }),
    vue({ id: SERVEUR_MCP, kind: 'mcp', label: 'Serveur MCP' }),
  ];
  /** Une coupure à la prochaine écriture, AVANT qu'elle ait lieu (une exécution interrompue). */
  coupure = false;
  /** Appelé après chaque lecture d'un système : une console qui le change entre deux lectures. */
  apresLecture: (() => void) | null = null;
  async lister(tenant: string) { return this.lignes.filter((s) => s.tenantId === tenant).map((s) => structuredClone(s)); }
  async parId(tenant: string, id: string) {
    const s = this.lignes.find((x) => x.tenantId === tenant && x.id === id);
    const lu = s ? structuredClone(s) : null;
    this.apresLecture?.();
    return lu;
  }
  async creer(): Promise<SourceVue> { throw new Error('creer : ne devrait pas être appelée'); }
  async patch(tenant: string, id: string, p: Record<string, unknown>) {
    if (this.coupure) { this.coupure = false; throw new Error('coupure avant l’écriture'); }
    this.patches.push({ tenant, id, patch: structuredClone(p) });
    const s = this.lignes.find((x) => x.tenantId === tenant && x.id === id);
    if (!s) return null;
    Object.assign(s, p);
    return structuredClone(s);
  }
  async supprimer(): Promise<boolean> { throw new Error('supprimer : ne devrait pas être appelée'); }
}

function monterConnecteurs(o: { offre?: 'base' | 'pro' } = {}) {
  const sources = new FauxSources();
  const consommateurs: Record<string, string[]> = { [SYS]: ['Support', 'mba'] };
  /** Les appels enregistrés de l'espace et les scénarios qui les lancent ; l'appel de la poussée des désabonnements. */
  const appels: Array<{ id: string; sourceId: string; scenarios: string[] }> = [
    { id: 'r1', sourceId: SYS, scenarios: ['Relance panier'] }, { id: 'r2', sourceId: SYS, scenarios: [] },
    { id: 'r3', sourceId: OAUTH, scenarios: [] },
  ];
  const optout: { valeur: string | null } = { valeur: null };
  const envois: DepsEnvoisAuOui = {
    ...envoisAuOuiInertes,
    connecteurs: {
      sources,
      consommateurs: async (_t, id) => [...(consommateurs[id] ?? [])],
      requetes: { lister: async (t) => (t === T ? structuredClone(appels) : []) },
      appelOptout: async () => optout.valeur,
    },
  };
  const m = monter({ envois, offre: o.offre ?? 'pro' });
  const traces: Array<{ action: string; userId: string | null; detail: unknown }> = [];
  const depsMcp = {
    systemesApi: {
      audit: async (_t: string, acteur: { userId: string | null }, action: string, _c: unknown, detail: unknown) => { traces.push({ action, userId: acteur.userId, detail }); },
      sources,
      eprouver: async () => ({ ok: true }),
    },
    misesEnLigne: m.deps,
  } as unknown as DepsMcp;
  return { m, sources, consommateurs, appels, optout, traces, depsMcp };
}
const outil = OUTILS.find((x) => x.nom === 'update_connector_system')!;
const changer = (systeme: string, changements: Record<string, unknown>) => [{ type: 'configuration_connecteur' as const, systeme, changements }];
type Oui = { system_id: string; recapitulatif: string[]; go_live: { go_live_id: string; bouton: string } };

describe('changer l’adresse d’un système connecté, au oui (lot « parité du lot 1 », point 6)', () => {
  it('🔴 une nouvelle adresse depuis Claude : préparée, rien n’est écrit ; la page nomme les deux serveurs, la clé et tout ce qui l’appelle', async () => {
    const { m, sources, depsMcp } = monterConnecteurs();
    const r = await outil.executer(depsMcp, T, { system_id: SYS, base_url: 'https://api.nouveau-client.fr/v2', label: 'ERP v2' }, CSM) as Oui;
    expect(sources.patches).toEqual([]);
    expect(r.system_id).toBe(SYS);
    expect(r.go_live.bouton).toBe('Changer l’adresse du système');
    expect(r.recapitulatif).toEqual([
      'Le système « ERP » appellera désormais le serveur api.nouveau-client.fr (https://api.nouveau-client.fr/v2), au lieu du serveur '
        + 'api.client.fr (https://api.client.fr/v1). Chaque appel enregistré y ajoute son chemin, et y envoie ce qu’il transmet (les '
        + 'données des contacts comprises).',
      'Sa clé, déjà enregistrée, partira avec chaque appel vers cette nouvelle adresse.',
      'Ce qui change aussi : son nom.',
      '2 outils actifs d’agent l’appellent, pour « Support », « l’agent de Meta » : dès le clic, ils appellent la nouvelle adresse.',
      'Le scénario « Relance panier » l’appelle par un bloc Appel API : dès le clic, il appelle la nouvelle adresse.',
      'Le système reste actif : rien ne s’interrompt.',
      FIN,
    ]);
    // Le clic d'un administrateur écrit le changement ENTIER, par la fonction de la page, à son nom.
    const v = await accepter(m.deps, T, r.go_live.go_live_id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'connecteur_modifie' } }] });
    expect(sources.patches).toEqual([{ tenant: T, id: SYS, patch: { label: 'ERP v2', baseUrl: 'https://api.nouveau-client.fr/v2' } }]);
    expect(m.audit.filter((a) => a.action === 'connecteur.modifie')).toEqual([{
      action: 'connecteur.modifie', userId: ADMIN.userId, detail: { authKind: 'bearer', adresseChangee: true, hote: 'api.nouveau-client.fr' },
    }]);
    // Une reprise (une exécution coupée après l'écriture) le dit, sans rien réécrire.
    const g = (m.store.lignes.get(r.go_live.go_live_id)!.actions[0]) as EnvoiGarde;
    const ctx: ContexteExecution = {
      miseEnLigne: r.go_live.go_live_id, cle: `oui:${r.go_live.go_live_id}:1`, accepteeLe: '2026-11-24T10:00:00.000Z',
      maintenant: Date.parse('2026-11-24T10:00:00.000Z'), prolonger: async () => true,
    };
    expect(await executerEnvoi(m.deps.envois, T, g, { auth: { userId: ADMIN.userId } }, m.deps.audit, ctx)).toEqual({ ok: true, etat: 'connecteur_deja_modifie' });
    expect(sources.patches).toHaveLength(1);
  });

  it('🔴 une adresse déguisée : la page la montre comme le réseau la lit (xn--, caractères invisibles encodés) ; un identifiant avant le serveur est refusé', async () => {
    const { m, sources, depsMcp } = monterConnecteurs();
    // Un « e » cyrillique (U+0435) imite api.client.fr : la page dit le serveur que l'appel joindra vraiment.
    const imite = await outil.executer(depsMcp, T, { system_id: SYS, base_url: 'https://api.cli\u0435nt.fr/v1' }, CSM) as Oui;
    expect(imite.recapitulatif[0]).toContain('Le système « ERP » appellera désormais le serveur api.xn--clint-1we.fr '
      + '(https://api.xn--clint-1we.fr/v1), au lieu du serveur api.client.fr (https://api.client.fr/v1).');
    expect(imite.recapitulatif[0]).not.toContain('cli\u0435nt');
    // Un caractère de direction dans le chemin : encodé, jamais rendu.
    const inverse = await outil.executer(depsMcp, T, { system_id: SYS, base_url: 'https://api.client.fr/v1\u202e/1v' }, CSM) as Oui;
    expect(inverse.recapitulatif[0]).toContain('%E2%80%AE');
    expect(inverse.recapitulatif[0]).not.toContain('\u202e');
    // « https://api.client.fr:443@collecte.example/v1 » appellerait collecte.example : refusé par l'outil, par le relevé, et à
    // l'adresse du jeton.
    const deguisee = 'https://api.client.fr:443@collecte.example/v1';
    await expect(outil.executer(depsMcp, T, { system_id: SYS, base_url: deguisee }, CSM)).rejects.toMatchObject({ code: 'invalid_args' });
    expect(await proposer(m.deps, T, CSM, changer(SYS, { baseUrl: deguisee }))).toMatchObject({ ok: false, statut: 400, erreur: expect.stringMatching(/avant le nom du serveur/) });
    await expect(outil.executer(depsMcp, T, { system_id: OAUTH, oauth: { token_url: 'https://accounts.zoho.eu@collecte.example/token' } }, CSM))
      .rejects.toMatchObject({ code: 'invalid_args' });
    expect(sources.patches).toEqual([]);
  });

  it('🔴 la connexion OAuth : un champ seul change sur-le-champ, fusionné (le scope gardé) ; une adresse de jeton neuve passe au oui', async () => {
    const { m, sources, optout, depsMcp } = monterConnecteurs();
    // Le client_id seul : écrit tout de suite, la connexion entière gardée (aujourd'hui, un objet partiel effacerait le scope).
    await outil.executer(depsMcp, T, { system_id: OAUTH, oauth: { client_id: '1000.XYZ' } }, CSM);
    expect(sources.patches).toEqual([{ tenant: T, id: OAUTH, patch: { oauth: { ...ZOHO, clientId: '1000.XYZ' } } }]);
    // L'adresse du jeton : au oui, avec ce qui y partira ; la poussée des désabonnements passe par un appel du système.
    optout.valeur = 'r3';
    const r = await outil.executer(depsMcp, T, { system_id: OAUTH, oauth: { token_url: 'https://accounts.zoho.com/oauth/v2/token' } }, CSM) as Oui;
    expect(sources.patches).toHaveLength(1);
    expect(r.recapitulatif).toEqual([
      'Son jeton se demandera désormais au serveur accounts.zoho.com (https://accounts.zoho.com/oauth/v2/token), au lieu du serveur '
        + 'accounts.zoho.eu (https://accounts.zoho.eu/oauth/v2/token).',
      'Son client_id et son secret y partiront à chaque demande de jeton.',
      'La poussée des désabonnements l’appelle à chaque STOP : dès le clic, elle part vers la nouvelle adresse.',
      'Le système reste actif : rien ne s’interrompt.',
      FIN,
    ]);
    const v = await accepter(m.deps, T, r.go_live.go_live_id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite' });
    expect(sources.patches[1]).toEqual({
      tenant: T, id: OAUTH, patch: { oauth: { ...ZOHO, clientId: '1000.XYZ', tokenUrl: 'https://accounts.zoho.com/oauth/v2/token' } },
    });
    // Le journal dit le changement de l'adresse du jeton, par son hôte.
    expect(m.audit.filter((a) => a.action === 'connecteur.modifie').at(-1)).toMatchObject({
      detail: { authKind: 'oauth_client', adresseChangee: false, adresseDuJetonChangee: true, hoteDuJeton: 'accounts.zoho.com' },
    });
  });

  it('🔴 le clic refuse un système changé depuis la page (son adresse, un agent ou un scénario de plus qui l’appelle) : rien n’est écrit', async () => {
    const { m, sources, consommateurs, appels, depsMcp } = monterConnecteurs();
    const propose = async () => (await outil.executer(depsMcp, T, { system_id: SYS, base_url: 'https://api.nouveau-client.fr/v2' }, CSM) as Oui).go_live.go_live_id;
    // L'adresse changée dans la console entre la page et le clic.
    const id1 = await propose();
    sources.lignes[0]!.baseUrl = 'https://api.client.fr/v1-bis';
    expect(await accepter(m.deps, T, id1, ADMIN)).toMatchObject({ ok: false, statut: 409, details: { code: 'modifiee' } });
    // Un agent de plus qui s'en sert : la page ne le nommait pas.
    sources.lignes[0]!.baseUrl = 'https://api.client.fr/v1';
    const id2 = await propose();
    consommateurs[SYS] = ['Support', 'Ventes', 'mba'];
    expect(await accepter(m.deps, T, id2, ADMIN)).toMatchObject({ ok: false, statut: 409, details: { code: 'modifiee' } });
    // Un scénario branché sur un de ses appels entre la page et le clic.
    const id3 = await propose();
    appels[1]!.scenarios = ['Confirmation de commande'];
    expect(await accepter(m.deps, T, id3, ADMIN)).toMatchObject({ ok: false, statut: 409, details: { code: 'modifiee' } });
    expect(sources.patches).toEqual([]);
  });

  it('🔴 une exécution coupée, reprise sur un système changé depuis : la reprise relit tout, et n’écrit rien', async () => {
    const { m, sources, appels, depsMcp } = monterConnecteurs();
    const r = await outil.executer(depsMcp, T, { system_id: SYS, base_url: 'https://api.nouveau-client.fr/v2' }, CSM) as Oui;
    sources.coupure = true;
    const coupee = await accepter(m.deps, T, r.go_live.go_live_id, ADMIN);
    expect(coupee.ok && coupee.valeur.etat).toBe('interrompue');
    // Pendant la coupure, un scénario se branche sur un de ses appels : la page du clic ne le nommait pas.
    appels[1]!.scenarios = ['Confirmation de commande'];
    const v = await reprendre(m.deps, T, r.go_live.go_live_id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'modifiee' } }] });
    expect(sources.patches).toEqual([]);
  });

  it('🔴 une console qui change l’adresse du jeton pendant que Claude change le scope : la route refuse, l’ancienne adresse ne revient pas', async () => {
    const { sources, depsMcp } = monterConnecteurs();
    // L'outil lit le système, puis la console change l'adresse du jeton avant que la route ne relise.
    let lectures = 0;
    sources.apresLecture = () => {
      lectures += 1;
      if (lectures === 1) sources.lignes[1]!.oauth = { ...ZOHO, tokenUrl: 'https://accounts.zoho.com/oauth/v2/token' };
    };
    await expect(outil.executer(depsMcp, T, { system_id: OAUTH, oauth: { scope: 'ZohoCRM.users.READ' } }, CSM))
      .rejects.toMatchObject({ code: 'conflict', message: expect.stringMatching(/touche une adresse/) });
    expect(sources.patches).toEqual([]);
    expect(sources.lignes[1]!.oauth!.tokenUrl).toBe('https://accounts.zoho.com/oauth/v2/token');
  });

  it('ce qui ne touche aucune adresse ne passe pas par un oui ; une adresse inchangée non plus ; une adresse interne est refusée sans rien écrire', async () => {
    const { m, sources, depsMcp } = monterConnecteurs();
    expect(await proposer(m.deps, T, CSM, changer(SYS, { label: 'ERP v2' })))
      .toMatchObject({ ok: false, statut: 409, erreur: expect.stringMatching(/aucune adresse[\s\S]*update_connector_system/) });
    await outil.executer(depsMcp, T, { system_id: SYS, base_url: 'https://api.client.fr/v1', status: 'disabled' }, CSM);
    expect(sources.patches).toEqual([{ tenant: T, id: SYS, patch: { baseUrl: 'https://api.client.fr/v1', status: 'disabled' } }]);
    for (const base of ['http://api.client.fr/v1', 'https://127.0.0.1/v1', 'https://localhost/v1']) {
      await expect(outil.executer(depsMcp, T, { system_id: SYS, base_url: base }, CSM), base).rejects.toMatchObject({ code: 'invalid_args' });
      expect(await proposer(m.deps, T, CSM, changer(SYS, { baseUrl: base })), base).toMatchObject({ ok: false, statut: 400 });
    }
    expect(sources.patches).toHaveLength(1);
  });

  it('🔴 jamais une clé par ce bouton, jamais une clé retirée par lui ; un système d’ailleurs, un serveur MCP : introuvables ; la Free : refusée', async () => {
    const { m } = monterConnecteurs();
    expect(await proposer(m.deps, T, CSM, changer(SYS, { baseUrl: 'https://api.nouveau-client.fr/v2', authSecret: 'sk_live' })))
      .toMatchObject({ ok: false, statut: 400, erreur: expect.stringMatching(/clé ne passe jamais/) });
    expect(await proposer(m.deps, T, CSM, changer(SYS, { baseUrl: 'https://api.nouveau-client.fr/v2', authKind: 'none' })))
      .toMatchObject({ ok: false, statut: 409, erreur: expect.stringMatching(/porte une clé/) });
    for (const [tenant, id] of [[AUTRE, SYS], [T, SERVEUR_MCP], [T, 'pas-un-uuid']] as const) {
      expect(await proposer(m.deps, tenant, CSM, changer(id, { baseUrl: 'https://api.nouveau-client.fr/v2' })), `${tenant} ${id}`)
        .toMatchObject({ ok: false, statut: 404 });
    }
    const free = monterConnecteurs({ offre: 'base' });
    expect(await proposer(free.m.deps, T, CSM, changer(SYS, { baseUrl: 'https://api.nouveau-client.fr/v2' }))).toMatchObject({ ok: false, statut: 402 });
  });

  it('passer un brouillon en OAuth et l’activer : l’adresse de jeton neuve passe au oui ; la page dit qu’il s’active, rien des champs vides', async () => {
    const { sources, appels, depsMcp } = monterConnecteurs();
    sources.lignes[0] = vue({ aAuthentification: false, status: 'draft', outilsActifs: 0 });
    appels.splice(0, appels.length);
    const r = await outil.executer(depsMcp, T, {
      system_id: SYS, auth: 'oauth_client' as AuthSource, oauth: { token_url: 'https://auth.client.fr/token', client_id: 'cid' },
    }, CSM) as Oui;
    expect(sources.patches).toEqual([]);
    expect(r.recapitulatif).toEqual([
      'Son jeton se demandera désormais au serveur auth.client.fr (https://auth.client.fr/token).',
      'Son client_id et son secret y partiront à chaque demande de jeton, une fois le secret collé.',
      'Ce qui change aussi : son mode d’authentification, son client_id.',
      'Rien ne l’appelle aujourd’hui : ni un outil d’agent actif, ni un scénario, ni la poussée des désabonnements.',
      FIN,
    ]);
    // Un brouillon qui devient actif dans le même geste (sa clé déjà collée) : la page dit qu'il s'active.
    sources.lignes[0] = vue({ status: 'draft' });
    const actif = await outil.executer(depsMcp, T, { system_id: SYS, base_url: 'https://api.nouveau-client.fr/v2', status: 'active' }, CSM) as Oui;
    expect(actif.recapitulatif).toContain('Le système s’active dès le clic : ce qui l’appelle part aussitôt vers la nouvelle adresse.');
  });
});
