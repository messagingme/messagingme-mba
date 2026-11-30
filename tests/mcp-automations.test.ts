import { describe, it, expect } from 'vitest';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { accepter } from '../src/mise-en-ligne/mise-en-ligne';
import type { DepsEnvoisAuOui } from '../src/mise-en-ligne/envois';
import { envoisAuOuiInertes } from './routes-inertes';
import { ADMIN, CSM, T, WF, WF2, monter } from './mise-en-ligne-fixtures';
import { ACTION, ATTESTEE_LE, A_ALLUMEE, A_AUTRE, A_ETEINTE, monterAutomations } from './automation-faux';

/**
 * LES OUTILS DES AUTOMATIONS (lot 1 du CSM virtuel, B10, livraison 7d) : lire les automations de l'écran Automation et les
 * actions d'agent qui peuvent les déclencher ; créer (toujours éteinte), éteindre, renommer, régler une automation
 * éteinte et supprimer directement ; préparer l'allumage, et tout changement d'une automation allumée, au oui d'un admin.
 * La case d'accord marketing ne passe jamais par Claude.
 */
const outil = (nom: string) => OUTILS.find((o) => o.nom === nom)!;

function monterOutils() {
  const a = monterAutomations();
  const envois: DepsEnvoisAuOui = { ...envoisAuOuiInertes, automations: a.oui };
  const m = monter({ envois, offre: 'business' });
  const deps = { misesEnLigne: m.deps, automations: a.route } as unknown as DepsMcp;
  return { ...a, m, deps };
}
type Oui = { recapitulatif: string[]; go_live: { bouton: string; go_live_id: string } };
const CONFIG_DATE = { fieldKey: 'rdv', delai: 2, unite: 'jours', sens: 'avant' };

describe('les outils des automations (CSM, B10, livraison 7d)', () => {
  it('🔴 la liste montre les automations de l’écran et les actions d’agent ; l’adresse de l’attestant, à une personne seulement', async () => {
    const { deps, store } = monterOutils();
    store.lignes.get(A_ALLUMEE)!.accordMarketing = { par: 'u-admin', email: 'admin@exemple.fr', le: ATTESTEE_LE };
    const r = await outil('list_automations').executer(deps, T, {}, CSM) as { automations: Array<Record<string, unknown>>; agent_actions: unknown[] };
    expect(r.automations.map((a) => a.id).sort()).toEqual([A_ETEINTE, A_ALLUMEE].sort());
    expect(r.automations.find((a) => a.id === A_ALLUMEE)).toEqual({
      id: A_ALLUMEE, name: 'Rappel', enabled: true, trigger_kind: 'avant_date', trigger_config: CONFIG_DATE, scenario_id: WF,
      start_node_id: null, conditions: null, cooldown_seconds: null,
      marketing_consent: { attested_by: 'admin@exemple.fr', at: ATTESTEE_LE },
      window_warning: expect.stringContaining('« Accueil »'),
    });
    expect(r.agent_actions).toEqual([{ action_id: ACTION, name: 'résiliation', agent_id: 'ag1', agent: 'Accueil' }]);
    // Une clé d'API (sans personne) ne lit pas l'adresse d'un administrateur.
    const parCle = await outil('list_automations').executer(deps, T, {}, null) as { automations: Array<{ id: string; marketing_consent: unknown }> };
    expect(parCle.automations.find((a) => a.id === A_ALLUMEE)!.marketing_consent).toEqual({ attested_by: null, at: ATTESTEE_LE });
  });

  it('🔴 une automation se crée toujours éteinte, avec le réglage jugé par l’écran', async () => {
    const { deps, store } = monterOutils();
    const r = await outil('create_automation').executer(deps, T, {
      name: 'Rappel J-1', trigger_kind: 'avant_date', trigger_config: { ...CONFIG_DATE, delai: 1 }, scenario_id: WF, enabled: true,
    }, CSM) as { automation: Record<string, unknown> };
    expect(r.automation).toMatchObject({ name: 'Rappel J-1', enabled: false, trigger_kind: 'avant_date', scenario_id: WF, marketing_consent: null });
    const creee = store.lignes.get(r.automation.id as string)!;
    expect(creee).toMatchObject({ enabled: false, accordMarketing: null, triggerConfig: { ...CONFIG_DATE, delai: 1 } });
  });

  it('🔴 un réglage que l’écran refuse est refusé, dit avec les noms de l’outil ; une clé inconnue aussi', async () => {
    const { deps, store } = monterOutils();
    const creer = (args: Record<string, unknown>) => outil('create_automation').executer(deps, T, { name: 'X', scenario_id: WF, ...args }, CSM);
    await expect(creer({ trigger_kind: 'keyword', trigger_config: { keywords: ['rdv'], exact: true } }))
      .rejects.toMatchObject({ code: 'invalid_args', message: expect.stringContaining('clé inconnue « exact »') });
    await expect(creer({ trigger_kind: 'conversation_analyzed', trigger_config: { filtres: [{ cle: 'analyse_sentiment', op: 'in', valeur: 'negatif', x: 1 }] } }))
      .rejects.toMatchObject({ code: 'invalid_args', message: expect.stringContaining('filtres[0] : clé inconnue « x »') });
    await expect(creer({ trigger_kind: 'keyword', trigger_config: { keywords: [] } }))
      .rejects.toMatchObject({ code: 'invalid_args', message: 'au moins un mot-clé non vide est requis' });
    await expect(creer({ trigger_kind: 'keyword', trigger_config: { keywords: ['rdv'] }, scenario_id: '99999999-9999-4999-8999-999999999999' }))
      .rejects.toMatchObject({ message: 'scenario_id inconnu pour ce tenant' });
    await expect(creer({ trigger_kind: 'keyword', trigger_config: { keywords: ['rdv'] }, scenario_id: 'wf1' }))
      .rejects.toMatchObject({ code: 'invalid_args', message: 'paramètre « scenario_id » : un identifiant est attendu (list_scenarios)' });
    await expect(outil('update_automation').executer(deps, T, { automation_id: A_ETEINTE, trigger_kind: 'new_contact' }, CSM))
      .rejects.toMatchObject({ code: 'invalid_args', message: expect.stringContaining('trigger_kind et trigger_config se modifient ENSEMBLE') });
    expect(store.ecritures).toEqual([]);
  });

  it('🔴 éteindre, renommer, régler une automation éteinte : directs ; seuls les champs changés s’écrivent, et l’écriture éteint', async () => {
    const { deps, store } = monterOutils();
    // Renommer une automation allumée : seul le nom s'écrit, rien ne part de plus.
    const renommee = await outil('update_automation').executer(deps, T, { automation_id: A_ALLUMEE, name: 'Rappel J-2' }, CSM) as { automation: Record<string, unknown> };
    expect(renommee.automation).toMatchObject({ name: 'Rappel J-2', enabled: true });
    expect(store.ecritures).toEqual([{ id: A_ALLUMEE, patch: { name: 'Rappel J-2' } }]);
    // Régler une automation éteinte : tout son réglage, éteint.
    await outil('update_automation').executer(deps, T, { automation_id: A_ETEINTE, trigger_kind: 'keyword', trigger_config: { keywords: ['devis'] } }, CSM);
    expect(store.ecritures[1]).toEqual({ id: A_ETEINTE, patch: { triggerKind: 'keyword', triggerConfig: { keywords: ['devis'] }, enabled: false } });
    // Éteindre en changeant le scénario : direct, éteinte.
    await outil('update_automation').executer(deps, T, { automation_id: A_ALLUMEE, enabled: false, scenario_id: WF2 }, CSM);
    expect(store.lignes.get(A_ALLUMEE)).toMatchObject({ enabled: false, workflowId: WF2 });
  });

  it('🔴 éteindre passe même quand le champ de sa date, ou l’action qu’elle écoute, a disparu', async () => {
    const { deps, store, route } = monterOutils();
    // Le champ « rdv » supprimé : sa définition part, ses valeurs restent sur les fiches, et le balayage des dates les lit.
    route.champsDeLEspace = async () => [];
    await outil('update_automation').executer(deps, T, { automation_id: A_ALLUMEE, enabled: false }, CSM);
    expect(store.lignes.get(A_ALLUMEE)!.enabled).toBe(false);
    Object.assign(store.lignes.get(A_ETEINTE)!, { triggerKind: 'agent_action', triggerConfig: { actionId: '99999999-9999-4999-8999-999999999999' } });
    await outil('update_automation').executer(deps, T, { automation_id: A_ETEINTE, name: 'Résiliation' }, CSM);
    expect(store.lignes.get(A_ETEINTE)!.name).toBe('Résiliation');
  });

  it('🔴 une écriture directe qui croise un clic du oui éteint : jamais une automation allumée que personne n’a jugée', async () => {
    const { deps, store } = monterOutils();
    const ecrire = store.update.bind(store);
    let premier = true;
    store.update = async (...args: Parameters<typeof ecrire>) => {
      // Le clic d'un admin sur un allumage préparé arrive entre la lecture de l'outil et son écriture.
      if (premier) { premier = false; store.lignes.get(A_ETEINTE)!.enabled = true; }
      return ecrire(...args);
    };
    await outil('update_automation').executer(deps, T, { automation_id: A_ETEINTE, trigger_kind: 'keyword', trigger_config: { keywords: ['tout'] } }, CSM);
    expect(store.lignes.get(A_ETEINTE)).toMatchObject({ enabled: false, triggerConfig: { keywords: ['tout'] } });
  });

  it('🔴 une automation attestée : Claude n’en change ni le déclencheur ni le scénario ; son nom et son allumage, oui', async () => {
    const { deps, store } = monterOutils();
    for (const id of [A_ALLUMEE, A_ETEINTE]) store.lignes.get(id)!.accordMarketing = { par: 'u-admin', email: 'admin@exemple.fr', le: ATTESTEE_LE };
    for (const args of [
      { automation_id: A_ALLUMEE, trigger_kind: 'avant_date', trigger_config: { ...CONFIG_DATE, delai: 5 } },
      { automation_id: A_ALLUMEE, scenario_id: WF2 },
      { automation_id: A_ETEINTE, trigger_kind: 'new_contact', trigger_config: {} },
    ]) {
      await expect(outil('update_automation').executer(deps, T, args, CSM), JSON.stringify(args))
        .rejects.toMatchObject({ code: 'conflict', message: expect.stringContaining('décochez la case') });
    }
    expect(store.ecritures).toEqual([]);
    await outil('update_automation').executer(deps, T, { automation_id: A_ETEINTE, name: 'RDV' }, CSM);
    const oui = await outil('update_automation').executer(deps, T, { automation_id: A_ETEINTE, enabled: true }, CSM) as Oui;
    expect(oui.go_live.bouton).toBe('Allumer l’automation');
  });

  it('🔴 allumer, ou changer une automation allumée, se prépare : rien ne change avant le clic d’un admin', async () => {
    const { deps, store, m } = monterOutils();
    const allumer = await outil('update_automation').executer(deps, T, { automation_id: A_ETEINTE, enabled: true }, CSM) as Oui;
    expect(allumer.go_live.bouton).toBe('Allumer l’automation');
    expect(allumer.recapitulatif[0]).toBe('L’automation « Demande RDV » s’allume dès votre clic : elle lancera son scénario toute seule, sans autre relecture.');
    const changer = await outil('update_automation').executer(deps, T, { automation_id: A_ALLUMEE, cooldown_seconds: 0 }, CSM) as Oui;
    expect(changer.go_live.bouton).toBe('Modifier l’automation');
    // Le scénario seul, ou le type seul (deux configs vides), d'une automation allumée : au oui aussi.
    const scenario = await outil('update_automation').executer(deps, T, { automation_id: A_ALLUMEE, scenario_id: WF2 }, CSM) as Oui;
    expect(scenario.go_live.bouton).toBe('Modifier l’automation');
    Object.assign(store.lignes.get(A_AUTRE)!, { tenantId: T, enabled: true, triggerKind: 'new_contact', triggerConfig: {} });
    const type = await outil('update_automation').executer(deps, T, { automation_id: A_AUTRE, trigger_kind: 'risque_eleve', trigger_config: {} }, CSM) as Oui;
    expect(type.go_live.bouton).toBe('Modifier l’automation');
    expect(store.ecritures).toEqual([]);
    // 🔴 Un réglage direct qui arrive entre la préparation et le clic : le clic est caduc, rien ne s'allume.
    await outil('update_automation').executer(deps, T, { automation_id: A_ETEINTE, trigger_kind: 'keyword', trigger_config: { keywords: ['tout'] } }, CSM);
    expect(await accepter(m.deps, T, allumer.go_live.go_live_id, ADMIN)).toMatchObject({ ok: false, statut: 409 });
    expect(store.lignes.get(A_ETEINTE)).toMatchObject({ enabled: false, triggerConfig: { keywords: ['tout'] } });
  });

  it('une suppression est directe ; une automation d’un autre espace n’existe pas ici', async () => {
    const { deps, store } = monterOutils();
    expect(await outil('delete_automation').executer(deps, T, { automation_id: A_ETEINTE }, CSM)).toEqual({ automation_id: A_ETEINTE, supprimee: true });
    expect(store.lignes.has(A_ETEINTE)).toBe(false);
    for (const nom of ['delete_automation', 'update_automation']) {
      await expect(outil(nom).executer(deps, T, { automation_id: A_AUTRE, name: 'X' }, CSM), nom).rejects.toMatchObject({ code: 'not_found' });
    }
    expect(store.lignes.has(A_AUTRE)).toBe(true);
  });

  it('🔴 une écriture exige une personne : une clé d’API ne crée, ne change ni ne supprime rien', async () => {
    const { deps, store } = monterOutils();
    await expect(outil('create_automation').executer(deps, T, { name: 'X', trigger_kind: 'new_contact', trigger_config: {}, scenario_id: WF }, null))
      .rejects.toMatchObject({ code: 'forbidden' });
    await expect(outil('update_automation').executer(deps, T, { automation_id: A_ETEINTE, enabled: true }, null)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(outil('delete_automation').executer(deps, T, { automation_id: A_ETEINTE }, null)).rejects.toMatchObject({ code: 'forbidden' });
    expect(store.lignes.size).toBe(3);
  });
});
