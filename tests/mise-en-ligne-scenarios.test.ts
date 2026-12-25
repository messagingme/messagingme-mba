import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { accepter, proposer, reprendre } from '../src/mise-en-ligne/mise-en-ligne';
import { executerEnvoi, type DepsEnvoisAuOui, type EnvoiGarde } from '../src/mise-en-ligne/envois';
import { supprimerScenarioDeLaConsole, type ScenariosDep } from '../src/http/workflows';
import { WorkflowUtiliseParLienChaine, type AttachesDuScenario, type WorkflowRow } from '../src/workflow/store.pg';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { envoisAuOuiInertes } from './routes-inertes';
import { ADMIN, AUTRE, CSM, T, bloc, graphe, ligne, monter } from './mise-en-ligne-fixtures';

/**
 * SUPPRIMER UN SCÉNARIO FAIT DANS LA CONSOLE, AU OUI (lot 1 du CSM virtuel, B10, livraison 7g-6, décision de la 7g) : ses
 * parcours en cours s'arrêtent, ses versions et ses statistiques partent avec lui, et ce qui le visait encore ne le lance
 * plus. L'outil prépare, un administrateur clique ; la page dit ce que la suppression coupe, la garde porte ce qu'elle a
 * montré, et le clic passe par la MÊME suppression que la console (`supprimerScenarioDeLaConsole`, un faux dont les méthodes
 * lisent `this`). Ce que la console refuse, le oui le refuse, avec la même phrase.
 */
const S1 = '44444444-4444-4444-8444-444444444444';
const SHOPIFY = '55555555-5555-4555-8555-555555555555';
const API = '77777777-7777-4777-8777-777777777777';
const INCONNU = '9f9f9f9f-9f9f-4f9f-9f9f-9f9f9f9f9f9f';

/** Le dépôt du Builder, comme le vrai : une classe dont les méthodes lisent `this`, passée entière, chaque appel compté. */
class FauxScenarios {
  lignes = new Map<string, WorkflowRow>([
    [S1, ligne(S1, 'Relance panier', graphe(bloc('a', 'Bonjour')), null, { code: 'scn_t1_relance' })],
    [SHOPIFY, ligne(SHOPIFY, 'Commande payée', graphe(bloc('a', 'Merci')), null, { rayon: 'shopify' })],
  ]);
  utilisations = new Map<string, string[]>();
  lienDeChaine = false;
  appels: string[] = [];
  async getById(id: string, tenant: string): Promise<WorkflowRow | null> {
    const r = this.lignes.get(id);
    return r && r.tenantId === tenant ? structuredClone(r) : null;
  }
  async utilisationsDuScenario(tenant: string, id: string): Promise<string[]> {
    this.appels.push(`utilisations ${tenant} ${id}`);
    return tenant === T ? [...(this.utilisations.get(id) ?? [])] : [];
  }
  async remove(id: string, tenant: string): Promise<boolean> {
    this.appels.push(`remove ${tenant} ${id}`);
    if (this.lienDeChaine) throw new WorkflowUtiliseParLienChaine();
    const r = this.lignes.get(id);
    return r !== undefined && r.tenantId === tenant && this.lignes.delete(id);
  }
}

/** Ce qui tient encore au scénario, par espace : modifiable en cours de test (un départ ajouté entre la page et le clic). */
class FauxAttaches {
  etat = new Map<string, AttachesDuScenario>([[`${T}:${S1}`, {
    parcoursEnCours: 3,
    outilsDAgent: [{ outil: 'lancer_relance', agent: 'Léa', meta: false }, { outil: 'relancer', agent: null, meta: true }],
    lienDEssai: true,
    brouillons: { campagnes: [], publicites: [] },
  }]]);
  appels: string[] = [];
  async attaches(tenant: string, id: string): Promise<AttachesDuScenario> {
    this.appels.push(`attaches ${tenant} ${id}`);
    return structuredClone(this.etat.get(`${tenant}:${id}`) ?? { parcoursEnCours: 0, outilsDAgent: [], lienDEssai: false, brouillons: { campagnes: [], publicites: [] } });
  }
}

class FaussesPublicites {
  pubs = new Map<string, string[]>();
  async publicitesQuiUtilisent(tenant: string, id: string): Promise<string[]> {
    return tenant === T ? [...(this.pubs.get(id) ?? [])] : [];
  }
}

function monterScenarios(offre: 'base' | 'pro' = 'pro') {
  const scenarios = new FauxScenarios();
  const attaches = new FauxAttaches();
  const publicites = new FaussesPublicites();
  const route = { scenarios: scenarios as unknown as ScenariosDep, publicites };
  const envois: DepsEnvoisAuOui = { ...envoisAuOuiInertes, suppressionScenario: { route, attaches } };
  return { m: monter({ envois, offre }), scenarios, attaches, publicites, route, envois };
}
const supprimer = (scenario: string) => [{ type: 'suppression_scenario' as const, scenario }];
const retires = (s: FauxScenarios) => s.appels.filter((a) => a.startsWith('remove'));

describe('supprimer un scénario fait dans la console, au oui (CSM, B10, livraison 7g-6)', () => {
  it('🔴 préparé sans rien supprimer, la page dit ce que la suppression coupe ; le clic supprime par la console, une fois', async () => {
    const { m, scenarios, attaches } = monterScenarios();
    const r = await proposer(m.deps, T, CSM, supprimer(S1));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Supprimer le scénario');
    expect(r.valeur.recapitulatif).toEqual([
      'Le scénario « Relance panier » est supprimé pour de bon dès votre clic, avec ses versions publiées, son brouillon, ses statistiques par bloc et ses tableaux.',
      '3 contacts sont en cours dans ce scénario (en attente d’une réponse ou d’un réveil) : ceux qui le sont encore à votre clic en sortent, et la suite de leur parcours ne part pas.',
      'Aucune automation, campagne programmée, bulle, publicité, lien de chaîne, aucun « Aller à » d’un autre scénario ni le répondeur ne le lance : la console refuse de supprimer un scénario qu’ils visent.',
      'Les outils d’agent qui le visent ne pourront plus le lancer, chaque appel sera refusé : « lancer_relance » de l’agent IA « Léa », « relancer » de l’agent de Meta.',
      'Son lien d’essai ne lance plus rien.',
      'Une application qui le lance par son code (scn_t1_relance) ou par son nom, par l’API, Make ou Zapier, reçoit une erreur.',
      'La suppression ne se rattrape pas : un scénario refait aurait un autre code, et ses blocs d’autres codes. Votre IA vous a montré lequel dans la conversation, avant de vous envoyer ici.',
    ]);
    // L'action nomme le scénario, que la page lie.
    expect(r.valeur.actions).toEqual([expect.objectContaining({ type: 'suppression_scenario', nom: 'le scénario « Relance panier »', scenario: S1 })]);
    expect(retires(scenarios)).toEqual([]);
    expect(attaches.appels).toEqual([`attaches ${T} ${S1}`]);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'scenario_supprime' } }] });
    expect(scenarios.lignes.has(S1)).toBe(false);
    // Un second clic sur un bouton servi, et une reprise, ne refont rien.
    await accepter(m.deps, T, r.valeur.id, ADMIN);
    await reprendre(m.deps, T, r.valeur.id);
    expect(retires(scenarios)).toEqual([`remove ${T} ${S1}`]);
  });

  it('rien ne le tient : la page dit qu’aucun contact n’y est, et ne nomme ni outil, ni lien d’essai, ni code d’un brouillon', async () => {
    const { m, scenarios, attaches } = monterScenarios();
    attaches.etat.clear();
    // Un scénario qui n'existe qu'en brouillon : rien ne peut le lancer par son code.
    scenarios.lignes.get(S1)!.graph = graphe();
    const r = await proposer(m.deps, T, CSM, supprimer(S1));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif).toEqual([
      expect.stringContaining('Le scénario « Relance panier » est supprimé pour de bon'),
      'Aucun contact n’est en cours dans ce scénario.',
      expect.stringContaining('Aucune automation'),
      expect.stringContaining('La suppression ne se rattrape pas'),
    ]);
  });

  it('un seul contact en cours : la page le dit au singulier', async () => {
    const { m, attaches } = monterScenarios();
    attaches.etat.set(`${T}:${S1}`, { parcoursEnCours: 1, outilsDAgent: [], lienDEssai: false, brouillons: { campagnes: [], publicites: [] } });
    const r = await proposer(m.deps, T, CSM, supprimer(S1));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif[1]).toBe('1 contact est en cours dans ce scénario (en attente d’une réponse ou d’un réveil) : s’il l’est encore à votre clic, il en sort, et la suite de son parcours ne part pas.');
  });

  it('🔴 ce que la console refuse de supprimer, le oui le refuse, avec la même phrase, et rien n’est supprimé', async () => {
    const { m, scenarios, publicites, route } = monterScenarios();
    scenarios.utilisations.set(S1, ['l’automation « Relance »', 'le widget « Accueil »']);
    const console = await supprimerScenarioDeLaConsole(route, T, S1);
    const oui = await proposer(m.deps, T, CSM, supprimer(S1));
    expect(console.ok || oui.ok).toBe(false);
    if (console.ok || oui.ok) return;
    expect(oui.erreur).toBe('ce scénario sert encore : l’automation « Relance », le widget « Accueil ». Retirez-le d’abord de là, puis réessayez.');
    expect(oui).toEqual(console);
    // Une publicité vivante, la première des gardes de la console.
    scenarios.utilisations.clear();
    publicites.pubs.set(S1, ['Soldes']);
    const pub = await proposer(m.deps, T, CSM, supprimer(S1));
    expect(pub).toEqual(await supprimerScenarioDeLaConsole(route, T, S1));
    expect(pub).toMatchObject({ ok: false, statut: 409, details: { code: 'utilise_par_publicite' } });
    expect(retires(scenarios)).toEqual([]);
    expect(scenarios.lignes.has(S1)).toBe(true);
  });

  it('🔴 la suppression de la console : un identifiant mal formé n’atteint pas la base, un scénario inconnu rend 404', async () => {
    const { scenarios, route } = monterScenarios();
    expect(await supprimerScenarioDeLaConsole(route, T, 'pas-un-uuid')).toEqual({ ok: false, statut: 404, erreur: 'workflow inconnu' });
    expect(scenarios.appels).toEqual([]);
    expect(await supprimerScenarioDeLaConsole(route, AUTRE, S1)).toEqual({ ok: false, statut: 404, erreur: 'workflow inconnu' });
    expect(scenarios.lignes.has(S1)).toBe(true);
  });

  it('🔴 un départ ajouté entre la page et le clic (un outil, un lien d’essai, un contact entré, un brouillon) rend le clic caduc', async () => {
    for (const changer of [
      (e: AttachesDuScenario) => { e.outilsDAgent.push({ outil: 'nouveau', agent: 'Paul', meta: false }); },
      (e: AttachesDuScenario) => { e.lienDEssai = false; },
      (e: AttachesDuScenario) => { e.parcoursEnCours += 1; },
      (e: AttachesDuScenario) => { e.brouillons.campagnes.push('Nouvelle campagne'); },
    ]) {
      const { m, scenarios, attaches } = monterScenarios();
      const r = await proposer(m.deps, T, CSM, supprimer(S1));
      if (!r.ok) throw new Error(r.erreur);
      changer(attaches.etat.get(`${T}:${S1}`)!);
      const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
      expect(v).toMatchObject({ ok: false, statut: 409, details: { code: 'modifiee' } });
      expect(retires(scenarios)).toEqual([]);
    }
  });

  it('🔴 des contacts sortis entre la page et le clic : le clic supprime, la page restant juste (relecture de la 7g-6)', async () => {
    // Un goutte-à-goutte : des parcours finissent sans cesse. Seule une HAUSSE couperait plus que la page n'a montré.
    const { m, scenarios, attaches } = monterScenarios();
    const r = await proposer(m.deps, T, CSM, supprimer(S1));
    if (!r.ok) throw new Error(r.erreur);
    attaches.etat.get(`${T}:${S1}`)!.parcoursEnCours = 1;
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'scenario_supprime' } }] });
    expect(retires(scenarios)).toEqual([`remove ${T} ${S1}`]);
  });

  it('🔴 la page nomme les brouillons qui perdent leur scénario, sans refuser, et la garde les porte (relecture de la 7g-6)', async () => {
    const { m, scenarios, attaches } = monterScenarios();
    attaches.etat.get(`${T}:${S1}`)!.brouillons = { campagnes: ['Soldes de janvier'], publicites: ['Pub de Noël', ''] };
    const r = await proposer(m.deps, T, CSM, supprimer(S1));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif).toContain(
      'Des brouillons le nomment et le perdent, la console ne les retenant pas : la campagne en brouillon « Soldes de janvier », '
        + 'le brouillon de publicité « Pub de Noël », un brouillon de publicité sans nom.',
    );
    // Un brouillon de plus entre la page et le clic : le clic est caduc (vu plus haut) ; tel que montré, il supprime.
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite' });
    expect(retires(scenarios)).toEqual([`remove ${T} ${S1}`]);
  });

  it('🔴 une automation branchée entre la page et le clic : le clic est refusé avec la phrase de la console, rien n’est supprimé', async () => {
    const { m, scenarios } = monterScenarios();
    const r = await proposer(m.deps, T, CSM, supprimer(S1));
    if (!r.ok) throw new Error(r.erreur);
    scenarios.utilisations.set(S1, ['l’automation « Relance »']);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.erreur).toContain('ce scénario sert encore : l’automation « Relance ». Retirez-le d’abord de là, puis réessayez.');
    expect(retires(scenarios)).toEqual([]);
  });

  it('🔴 un scénario inconnu, d’un autre espace, d’une automation Shopify, ou un identifiant mal formé ne se prépare pas', async () => {
    const { m, scenarios, attaches } = monterScenarios();
    for (const [espace, id] of [[T, INCONNU], [T, 'pas-un-uuid'], [AUTRE, S1], [T, SHOPIFY]] as const) {
      const r = await proposer(m.deps, espace, CSM, supprimer(id));
      expect(r.ok, `${espace} ${id}`).toBe(false);
      if (!r.ok) expect(r.statut, `${espace} ${id}`).toBe(404);
    }
    expect(retires(scenarios)).toEqual([]);
    expect(attaches.appels).toEqual([]);
  });

  it('🔴 la fonction des scénarios de l’offre : une Free ne prépare pas, et un espace redescendu depuis la page ne supprime rien', async () => {
    const free = monterScenarios('base');
    const r = await proposer(free.m.deps, T, CSM, supprimer(S1));
    expect(r).toMatchObject({ ok: false, statut: 402, details: { code: 'plan_feature_unavailable', fonction: 'scenarios' } });
    expect(free.attaches.appels).toEqual([]);
    const { m, scenarios } = monterScenarios();
    const p = await proposer(m.deps, T, CSM, supprimer(S1));
    if (!p.ok) throw new Error(p.erreur);
    m.offre.valeur = 'base';
    expect((await accepter(m.deps, T, p.valeur.id, ADMIN)).ok).toBe(false);
    expect(retires(scenarios)).toEqual([]);
  });

  it('🔴 un espace redescendu en Free entre le clic et la reprise : rien n’est supprimé', async () => {
    const { m, scenarios, attaches } = monterScenarios();
    const r = await proposer(m.deps, T, CSM, supprimer(S1));
    if (!r.ok) throw new Error(r.erreur);
    // Une panne AVANT la suppression : la relecture de l'exécution (la 3e, après la page et le clic) lève, une fois.
    const lire = attaches.attaches.bind(attaches);
    let lectures = 0;
    attaches.attaches = async (t: string, id: string) => {
      lectures++;
      if (lectures === 2) throw new Error('coupure avant la suppression');
      return lire(t, id);
    };
    const coupee = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(coupee.ok && coupee.valeur.etat).toBe('interrompue');
    m.offre.valeur = 'base';
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'plan_feature_unavailable' } }] });
    expect(retires(scenarios)).toEqual([]);
  });

  it('🔴 le câblage : le oui et get_scenario lisent le MÊME câblage que l’éditeur et le MÊME dépôt du Builder', () => {
    const index = readFileSync(join(__dirname, '..', 'src', 'index.ts'), 'utf8');
    expect(index).toContain('suppressionScenario: { route: depsEditeurScenarios, attaches: workflowStore },');
    expect(index).toContain('attachesDesScenarios: workflowStore,');
    expect(index).toContain('editeurScenarios: depsEditeurScenarios,');
  });

  it('🔴 l’exécution relit tout : une reprise ne supprime pas un scénario changé depuis le clic, ni un scénario que la console retient', async () => {
    const { scenarios, attaches, envois } = monterScenarios();
    const montree: EnvoiGarde = {
      type: 'suppression_scenario', nom: 'le scénario « Relance panier »', scenario: S1, scenarioNom: 'Relance panier', code: 'scn_t1_relance',
      publie: true, enCours: 3, lienDEssai: true, brouillons: { campagnes: [], publicites: [] },
      outils: [{ outil: 'lancer_relance', agent: 'Léa', meta: false }, { outil: 'relancer', agent: null, meta: true }],
    };
    const executer = () => executerEnvoi(envois, T, montree, { auth: ADMIN }, async () => {}, {} as never);
    // Renommé depuis le clic : rien n'est supprimé.
    scenarios.lignes.get(S1)!.name = 'Autre';
    expect(await executer()).toMatchObject({ ok: false, code: 'modifiee' });
    scenarios.lignes.get(S1)!.name = 'Relance panier';
    // 🔴 Un contact de PLUS en cours que le compte montré : rien n'est supprimé (relecture de la 7g-6) ; de moins, la page
    // reste juste (plus bas, la suppression passe avec un compte réel tombé à 2).
    attaches.etat.get(`${T}:${S1}`)!.parcoursEnCours = 4;
    expect(await executer()).toMatchObject({ ok: false, code: 'modifiee' });
    attaches.etat.get(`${T}:${S1}`)!.parcoursEnCours = 2;
    // Retenu depuis par ce que la console refuse : rien n'est supprimé, avec sa phrase.
    scenarios.utilisations.set(S1, ['le répondeur de l’espace']);
    expect(await executer()).toEqual({ ok: false, code: 'scenario_in_use', message: 'ce scénario sert encore : le répondeur de l’espace. Retirez-le d’abord de là, puis réessayez.' });
    scenarios.utilisations.clear();
    expect(retires(scenarios)).toEqual([]);
    // Un lien de chaîne que la base retient au moment de supprimer : la phrase de la console, rien de supprimé.
    scenarios.lienDeChaine = true;
    expect(await executer()).toEqual({ ok: false, code: 'refuse', message: 'ce scénario est utilisé par un lien de chaîne WhatsApp : éteins le lien, puis réessaie' });
    scenarios.lienDeChaine = false;
    // Tel que montré, il part ; déjà parti (une reprise, ou la console), rien n'est refait.
    expect(await executer()).toEqual({ ok: true, etat: 'scenario_supprime' });
    expect(await executer()).toEqual({ ok: true, etat: 'scenario_deja_supprime' });
    expect(retires(scenarios)).toEqual([`remove ${T} ${S1}`, `remove ${T} ${S1}`]);
    expect(attaches.appels.every((a) => a === `attaches ${T} ${S1}`)).toBe(true);
  });
});

describe('delete_scenario (CSM, B10, livraison 7g-6)', () => {
  function monterOutil() {
    const s = monterScenarios();
    const supprimesParApi: string[] = [];
    // Le magasin de l'API : le scénario de la console S1 et un scénario de l'API, par identifiant ou par code.
    const lignesApi = new Map([
      [S1, { ...s.scenarios.lignes.get(S1)!, origine: 'console' as const }],
      [API, { ...ligne(API, 'Né par l’API', graphe(bloc('a', 'Bonjour')), null, { code: 'scn_t1_api' }), origine: 'api' as const }],
    ]);
    const scenariosApi = {
      scenarios: {
        lireParApi: async (tenant: string, ref: string) => (tenant === T ? [...lignesApi.values()].find((l) => l.id === ref || l.code === ref) ?? null : null),
        supprimerParApi: async (id: string, tenant: string) => {
          supprimesParApi.push(`${tenant} ${id}`);
          const l = lignesApi.get(id);
          if (!l || tenant !== T) return 'inconnu' as const;
          if (l.origine !== 'api') return 'console' as const;
          lignesApi.delete(id);
          return 'ok' as const;
        },
      },
      offres: { offreDe: async () => ({ droits: { fonctions: new Set(['scenarios']) } }) },
      journal: async () => {},
    };
    const deps = { misesEnLigne: s.m.deps, scenariosApi } as unknown as DepsMcp;
    return { ...s, deps, supprimesParApi };
  }
  const outil = OUTILS.find((o) => o.nom === 'delete_scenario')!;

  it('🔴 un scénario de la console : au nom d’une personne, l’outil rend le récapitulatif et le bouton du oui, et ne supprime rien', async () => {
    const { deps, scenarios, supprimesParApi } = monterOutil();
    await expect(outil.executer(deps, T, { scenario: S1 }, null)).rejects.toMatchObject({ code: 'forbidden' });
    const r = await outil.executer(deps, T, { scenario: 'scn_t1_relance' }, CSM) as { id: string; supprime: boolean; recapitulatif: string[]; go_live: Record<string, unknown> };
    expect(r).toMatchObject({ id: S1, supprime: false });
    expect(r.recapitulatif[0]).toContain('Le scénario « Relance panier » est supprimé pour de bon');
    expect(r.go_live).toMatchObject({ bouton: 'Supprimer le scénario', lien: expect.stringContaining('/mise-en-ligne?id=') });
    expect(retires(scenarios)).toEqual([]);
    expect(supprimesParApi).toEqual([]);
  });

  it('🔴 un scénario que la console retient : le refus de l’outil porte la phrase de la console', async () => {
    const { deps, scenarios } = monterOutil();
    scenarios.utilisations.set(S1, ['la campagne « Noël »']);
    await expect(outil.executer(deps, T, { scenario: S1 }, CSM)).rejects.toMatchObject({
      code: 'conflict', message: expect.stringContaining('ce scénario sert encore : la campagne « Noël ». Retirez-le d’abord de là, puis réessayez.'),
    });
    expect(retires(scenarios)).toEqual([]);
  });

  it('un scénario de l’API ou de Claude part directement, comme avant ; un inconnu ou d’un autre espace est introuvable', async () => {
    const { deps, scenarios, supprimesParApi } = monterOutil();
    expect(await outil.executer(deps, T, { scenario: 'scn_t1_api' }, CSM)).toEqual({ id: API, supprime: true });
    expect(supprimesParApi).toEqual([`${T} ${API}`]);
    expect(retires(scenarios)).toEqual([]);
    await expect(outil.executer(deps, T, { scenario: INCONNU }, CSM)).rejects.toMatchObject({ code: 'not_found' });
    await expect(outil.executer(deps, AUTRE, { scenario: S1 }, CSM)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('les textes disent qu’une copie est un scénario de la console, supprimé au clic (relecture de la 7g-6)', () => {
    // Une copie (`duplicate_scenario`) naît avec l'origine `console` (0267) : elle passe au oui, jamais « at once ».
    expect(outil.description).toContain('One created by create_scenario or through the API is deleted at once');
    expect(outil.description).toContain('a copy made by duplicate_scenario, which is a console scenario');
    const dupliquer = OUTILS.find((o) => o.nom === 'duplicate_scenario')!;
    expect(dupliquer.description).toContain('delete_scenario deletes it only at the click of an administrator');
    expect(dupliquer.description).not.toContain('only the console deletes it');
  });
});
