import { describe, it, expect, vi } from 'vitest';
import { z } from 'zod';
import { OUTILS, outilsPour, RefusOutil, type DepsMcp } from '../src/mcp/outils';
import { OUTILS_MCP } from '../web/lib/mcp-outils';
import { creerScenario, type VueScenario } from '../src/workflow/scenarios-api';
import {
  ADRESSE_EMAIL_MAX, ATTENTE_MAX_JOURS, BOUTON_FORMULAIRE_MAX, BOUTON_MENU_MAX, CHEMIN_EXTRACTION_MAX, CODE_JS_MAX, DESCRIPTION_LIGNE_MAX,
  DESTINATAIRES_EMAIL_MAX, ECHEANCE_MAX_JOURS, SOURCE_MAINTENANT,
  ETIQUETTE_MAX, LIGNES_EXTRACTION_MAX, LIGNES_MENU_MAX, LISTE_OPERATION_MAX, LONGUEUR_CHAMP_MAX, LONGUEUR_URL_FICHIER_MAX,
  MAX_BOUTONS_TEMPLATE, MAX_FICHIERS_RECETTE, MAX_TEXTE_BOUTON_TEMPLATE, NOM_SCENARIO_MAX, OPERATIONS_MAX, PROFONDEUR_MAX_RECETTE,
  REMPLIR_AVEC, SECONDES_ATTENTE_MAX, TEXTE_FORMULAIRE_MAX, TEXTE_QUESTION_MAX, TITRE_LIGNE_MAX, UNITES_ATTENTE, UNITES_ECHEANCE,
  VALEUR_CHAMP_RECETTE_MAX, FORMES_ETAPE, schemaRecetteDoc, LIEN_TEXTE_MAX,
  RCS_BOUTONS_AVEC_IMAGE_MAX, RCS_BOUTONS_MAX, RCS_IMAGE_URL_MAX, RCS_LIBELLE_MAX, RCS_TEXTE_AVEC_IMAGE_MAX, RCS_TEXTE_RECETTE_MAX,
} from '../src/workflow/recette';
import { MAX_NODES } from '../src/workflow/graph';
import { SORTIE_MAX } from '../src/workflow/simulation';
import {
  MAX_REPONSES_RAPIDES, MAX_TEXTE_REPONSE_RAPIDE, TEXTE_MAX_AVEC_FICHIER_OU_BOUTON, TEXTE_MAX_SIMPLE,
} from '../web/lib/partage/message-rapide';
import { BOITE, MODELE_EMAIL, TENANT, depsScenarios, recette } from './aide/scenarios-api';
import { SCENARIO_ID, monterOuiIndividuel } from './aide/oui-individuel';
import { attachesInertes } from './routes-inertes';

/**
 * LES OUTILS MCP DES SCÉNARIOS : `create_scenario`, `get_scenario`, `update_scenario`, `delete_scenario`. Ils appellent le
 * MÊME service que `/v1/scenarios` (`src/workflow/scenarios-api.ts`) et n'ont aucune logique à eux.
 */
const outil = (nom: string) => OUTILS.find((o) => o.nom === nom)!;
const MOI = { userId: 'u1', autorisationId: 'aut-1' };
const NOMS = ['create_scenario', 'get_scenario', 'update_scenario', 'delete_scenario'];

function monter() {
  const s = depsScenarios();
  // Aucun outil d'agent ne vise ces scénarios : une publication n'en fait tomber aucune autonomie (relecture de la 7g-3). Et
  // rien ne les lance ni ne tient à eux, ce que `get_scenario` rend (7g-6, prouvé dans `tests/mcp-scenario-lecture.test.ts`).
  const editeurScenarios = { scenarios: { lanceursDuScenario: async () => [], utilisationsDuScenario: async () => [] } };
  return {
    ...s,
    deps: { scenariosApi: s.d, bibliothequeOutils: { retirerAutonomieVisant: async () => [] }, editeurScenarios, attachesDesScenarios: attachesInertes } as unknown as DepsMcp,
  };
}

describe('les outils MCP des scénarios', () => {
  it('🔴 les trois écritures exigent une personne, et la fonction « scénarios » de l’offre', () => {
    for (const nom of NOMS) expect(outil(nom).fonction, nom).toBe('scenarios');
    for (const nom of ['create_scenario', 'update_scenario', 'delete_scenario']) {
      expect(outil(nom)).toMatchObject({ scope: 'mcp:write', exigePersonne: true });
    }
    expect(outil('get_scenario').scope).toBe('mcp:read');
    const parCle = outilsPour({ scopes: ['mcp:read', 'mcp:write'], personne: null } as never).map((o) => o.nom);
    expect(parCle).toContain('get_scenario');
    for (const nom of ['create_scenario', 'update_scenario', 'delete_scenario']) expect(parCle).not.toContain(nom);
  });

  it('la même recette donne le même graphe par le MCP et par le service de la route', async () => {
    const parMcp = monter();
    const vue = await outil('create_scenario').executer(parMcp.deps, TENANT, recette(), MOI) as { id: string; empreinte: string };
    const parRoute = depsScenarios();
    const r = await creerScenario(parRoute.d, TENANT, recette(), 'api');
    if (!r.ok) throw new Error(r.message);
    expect(vue.empreinte).toBe(r.valeur.empreinte);
    expect(parMcp.store.creerPublieParApi.mock.calls[0]![2].nodes.map((n) => n.id))
      .toEqual(parRoute.store.creerPublieParApi.mock.calls[0]![2].nodes.map((n) => n.id));
    expect(parMcp.journal).toHaveBeenCalledWith(TENANT, 'workflow.published', vue.id, expect.objectContaining({ origine: 'mcp' }), { userId: 'u1', acces: null });
  });

  it('🔴 un e-mail ou un appel API : sans brouillon, l’outil refuse et dit pourquoi ; en brouillon, il écrit (7g-8)', async () => {
    const { deps, store } = monter();
    const avecEmail = recette({
      template: { nom: 'relance', langue: 'fr' },
      boutons: [{ texte: 'Oui', suite: { email: { boite: BOITE, modele: MODELE_EMAIL, destinataires: [{ adresse: 'ventes@boutique.fr' }] } } }, { texte: 'Non', suite: { humain: {} } }],
    });
    await expect(outil('create_scenario').executer(deps, TENANT, avecEmail, MOI)).rejects.toThrow(/brouillon.*propose_go_live/);
    expect(store.creerPublieParApi).not.toHaveBeenCalled();
    const brouillon = await outil('create_scenario').executer(deps, TENANT, { ...avecEmail, brouillon: true }, MOI) as { publie: boolean };
    expect(brouillon.publie).toBe(false);
    expect(outil('create_scenario').description).toContain('A recipe with an email or appel_api step is refused without brouillon');
    // 🔴 Relecture de la 7g-8 : la promesse dit vrai. Le lien d'essai d'un brouillon ne fait partir aucun e-mail ni appel neuf.
    expect(outil('create_scenario').description).toContain('without sending its emails nor running its API calls unless the published version has the very same block');
    expect(outil('get_scenario_test_link').description).toContain('runs only if the published version has the very same step; otherwise it is skipped and logged');
  });

  it('un refus du service devient un refus lisible, avec son chemin', async () => {
    const { deps } = monter();
    await expect(outil('create_scenario').executer(deps, TENANT, { nom: 'x', entree: {} }, MOI)).rejects.toThrow(RefusOutil);
    await expect(outil('create_scenario').executer(deps, TENANT, { nom: 'x', entree: {} }, MOI)).rejects.toThrow(/entree/);
  });

  it('get, update et delete : par id ou code scn_, le remplacement exige l’empreinte', async () => {
    const { deps, store } = monter();
    const cree = await outil('create_scenario').executer(deps, TENANT, recette(), MOI) as { id: string; code: string; empreinte: string };
    const lu = await outil('get_scenario').executer(deps, TENANT, { scenario: cree.code }, null) as { empreinte: string };
    expect(lu.empreinte).toBe(cree.empreinte);
    const autre = recette({ template: { nom: 'relance', langue: 'fr' }, boutons: [{ texte: 'Oui', suite: { humain: {} } }, { texte: 'Non', suite: { humain: {} } }] });
    await expect(outil('update_scenario').executer(deps, TENANT, { scenario: cree.id, ...autre }, MOI)).rejects.toThrow(/empreinte/);
    const maj = await outil('update_scenario').executer(deps, TENANT, { scenario: cree.id, ...autre, empreinte: cree.empreinte }, MOI) as { empreinte: string };
    expect(maj.empreinte).not.toBe(cree.empreinte);
    store.supprimerParApi.mockImplementation((async (id: string) => { store.lignes.delete(id); return 'ok'; }) as never);
    expect(await outil('delete_scenario').executer(deps, TENANT, { scenario: cree.id }, MOI)).toEqual({ id: cree.id, supprime: true });
  });

  it('🔴 rename_scenario (lot « parité du lot 1 », point 4) : le nom seul, par id ou code, une personne requise ; il dit qu’un envoi par l’ancien nom ne trouve plus le scénario', async () => {
    const { deps, store } = monter();
    const cree = await outil('create_scenario').executer(deps, TENANT, recette(), MOI) as { id: string; code: string };
    await expect(outil('rename_scenario').executer(deps, TENANT, { scenario: cree.code, nom: 'Relance de mars' }, null)).rejects.toThrow(RefusOutil);
    const r = await outil('rename_scenario').executer(deps, TENANT, { scenario: cree.code, nom: 'Relance de mars' }, MOI) as Record<string, string>;
    expect(r).toMatchObject({ id: cree.id, code: cree.code, nom: 'Relance de mars', ancien_nom: 'Relance' });
    expect(r.a_savoir).toContain(cree.code);
    expect(store.lignes.get(cree.id)!.name).toBe('Relance de mars');
    expect(outil('rename_scenario').fonction).toBe('scenarios');
    expect(outil('rename_scenario').entree.required).toEqual(['scenario', 'nom']);
  });

  it('🔴 le schéma annoncé porte chaque borne que la lecture applique', () => {
    // Une borne appliquée sans être annoncée est une panne qu'aucune coopération du modèle ne peut éviter (règle du dépôt).
    const annonce = JSON.stringify([outil('create_scenario').entree, outil('create_scenario').description]);
    for (const borne of [
      MAX_REPONSES_RAPIDES, MAX_TEXTE_REPONSE_RAPIDE, TEXTE_MAX_AVEC_FICHIER_OU_BOUTON, TEXTE_MAX_SIMPLE, MAX_TEXTE_BOUTON_TEMPLATE,
      MAX_BOUTONS_TEMPLATE, PROFONDEUR_MAX_RECETTE, MAX_NODES, NOM_SCENARIO_MAX, LONGUEUR_URL_FICHIER_MAX, MAX_FICHIERS_RECETTE,
      // La Question et l'Action (CSM, B5).
      TEXTE_QUESTION_MAX, BOUTON_MENU_MAX, TITRE_LIGNE_MAX, DESCRIPTION_LIGNE_MAX, LIGNES_MENU_MAX, ECHEANCE_MAX_JOURS, OPERATIONS_MAX,
      ETIQUETTE_MAX, VALEUR_CHAMP_RECETTE_MAX, LISTE_OPERATION_MAX,
      // L'Attente, le Formulaire et « Extraire du JSON » (B10, livraison 7g-7).
      SECONDES_ATTENTE_MAX, ATTENTE_MAX_JOURS, TEXTE_FORMULAIRE_MAX, BOUTON_FORMULAIRE_MAX, LIGNES_EXTRACTION_MAX, CHEMIN_EXTRACTION_MAX,
      // L'E-mail, l'Appel API et la Fonction JS (B10, livraison 7g-8).
      DESTINATAIRES_EMAIL_MAX, ADRESSE_EMAIL_MAX, CODE_JS_MAX,
      // Le message RCS (lot 7, livraison 7.7) : celles de la bibliothèque, et les champs de ses boutons.
      RCS_TEXTE_RECETTE_MAX, RCS_TEXTE_AVEC_IMAGE_MAX, RCS_BOUTONS_MAX, RCS_BOUTONS_AVEC_IMAGE_MAX, RCS_IMAGE_URL_MAX, RCS_LIBELLE_MAX, 100, 500,
    ]) expect(annonce, String(borne)).toMatch(new RegExp(`(^|[^0-9])${borne}([^0-9]|$)`));
    for (const mot of [
      'https', 'template', 'message', 'agent', 'humain', 'boutons', 'reponses', 'autre_reponse', 'suite', 'fichier',
      'question', 'champ', 'menu', 'titre', 'description', 'bouton', 'ranger_choix', 'sans_reponse_apres', 'sans_reponse', 'valeur',
      ...UNITES_ECHEANCE, 'action', 'etiquette', 'retirer_etiquettes', 'vider_champs',
      // 7g-7.
      'si_echec', 'si_clic', 'remplir_avec', ...REMPLIR_AVEC, 'attente', 'date', 'heures_ouvrees', ...UNITES_ATTENTE, 'formulaire',
      'formulaire_id', 'si_rempli', 'extraire', 'source', 'lignes', 'chemin', 'prendre', 'nombre', 'list_whatsapp_forms',
      // 7g-8.
      'email', 'boite', 'modele', 'destinataires', 'adresse', 'list_email_accounts', 'list_email_templates', 'appel_api', 'appel_id',
      'list_connector_calls', 'fonction_js', 'code', SOURCE_MAINTENANT, 'test_js_function',
      // 7.7.
      'rcs', 'image', 'si_injoignable', 'reply', 'openUrl', 'dial', 'calendar', 'showLocation', 'requestLocation', 'get_rcs_channel',
    ]) {
      expect(annonce, mot).toContain(mot);
    }
    // update_scenario annonce la même recette.
    expect(JSON.stringify(outil('update_scenario').entree.properties.entree)).toBe(JSON.stringify(outil('create_scenario').entree.properties.entree));
  });
  it('🔴 chaque forme d’étape que la recette lit est dite au modèle (livraison 7.5 : « vers_mba » ne l’était pas)', () => {
    const forme = String(outil('create_scenario').entree.properties.entree!.description);
    for (const f of FORMES_ETAPE) expect(forme, `la forme « ${f} » manque à la description de create_scenario`).toContain(`{ "${f}"`);
  });

  it('🔴 la forme du message dit le bouton de lien (B6 du plan 2026-12-07, jaune 1) : sans elle, Claude réécrirait sans lui un bloc de la console', () => {
    const forme = String(outil('create_scenario').entree.properties.entree!.description);
    expect(forme).toContain('"fichier"?, "lien"? }');
    expect(forme).toContain(`the button label (${LIEN_TEXTE_MAX} characters)`);
    expect(forme).toContain('never with "reponses"');
    expect(forme).toContain('no {{variable}}');
    expect(forme).toContain('keep it when rewriting a step that has it');
    expect(forme).toContain('with a file, quick replies or a link button');
  });

  it('🔴 relecture de la 7g-7 : les textes disent ce que la recette garantit, et ce qu’elle laisse au refus', () => {
    // Le plafond d'une Attente datée, refusé à l'écriture : dans la recette du MCP et dans le schéma public.
    expect(JSON.stringify(outil('create_scenario').entree)).toContain(`at most ${ATTENTE_MAX_JOURS} days after the write (refused beyond`);
    const schema = JSON.stringify(z.toJSONSchema(schemaRecetteDoc, { io: 'input', unrepresentable: 'any' }));
    expect(schema).toContain(`at most ${ATTENTE_MAX_JOURS} days after the write (refused beyond`);
    // « Toute autre réponse » : dès qu'un bouton porte un libellé, quel qu'il soit.
    expect(schema).toContain('at least one button that carries a label, of any kind');
    // Ce que get_scenario lit et qu'update_scenario refuse ; l'id d'un bloc où un contact attend, et ce qui le perd.
    expect(outil('get_scenario').description).toContain('begins with an attente');
    expect(outil('update_scenario').description).toContain('begins with an attente');
    expect(outil('update_scenario').description).toContain('changed AND moved, or removed, it gets a new id');
    expect(outil('update_scenario').description).toContain('propose_go_live says so');
    // La simulation : la fenêtre close après un template d'ouverture, et un envoi refusé ne propose pas ses choix.
    expect(outil('simulate_scenario').description).toContain('started by a template, it is held as not having written');
    expect(outil('simulate_scenario').description).toContain('its choices are not offered');
    // Le catalogue de la console nomme les blocs neufs de la recette.
    const quoi = OUTILS_MCP.find((o) => o.nom === 'create_scenario')!.quoi;
    expect(quoi[0]).toContain('attentes, formulaires WhatsApp, valeurs tirées d’un champ JSON');
    expect(quoi[1]).toContain('waits, WhatsApp forms, values taken from a JSON field');
    // 7g-8 : l'e-mail, l'appel API et la fonction JS.
    expect(quoi[0]).toContain('e-mails, appels API, fonctions JS');
    expect(quoi[1]).toContain('emails, API calls, JS functions');
  });
});

/**
 * LE BROUILLON (lot 1 du CSM virtuel, B4) : `brouillon: true` n'écrit que la version de travail, que la mise en ligne d'un
 * admin publie (`propose_go_live`). Sans le paramètre, rien ne change : l'écriture publie. Le service est prouvé dans
 * `tests/workflow-scenarios-api.test.ts` ; ici, ce que les outils en font : le paramètre lu, retiré de la recette, refusé
 * s'il n'est pas un booléen, et annoncé.
 */
describe('le paramètre brouillon des outils (CSM, B4)', () => {
  const autre = () => recette({
    template: { nom: 'relance', langue: 'fr' },
    boutons: [{ texte: 'Oui', suite: { humain: {} } }, { texte: 'Non', suite: { humain: {} } }],
  });

  it('🔴 create_scenario avec brouillon : rien de publié ni au journal, la recette lue SANS le paramètre', async () => {
    const { deps, store, journal } = monter();
    const vue = await outil('create_scenario').executer(deps, TENANT, { ...recette(), brouillon: true }, MOI) as VueScenario;
    expect(store.creerPublieParApi).not.toHaveBeenCalled();
    expect(store.creerBrouillonParApi).toHaveBeenCalledTimes(1);
    expect(journal).not.toHaveBeenCalled();
    expect(vue).toMatchObject({ publie: false, recette: null, empreinte: null, brouillonNonDecrit: false });
    expect(vue.brouillon?.recette.nom).toBe('Relance');
    expect(store.lignes.get(vue.id)!.graph.nodes).toEqual([]);
  });

  it('sans le paramètre, ou à false, l’écriture publie comme avant', async () => {
    for (const args of [recette(), { ...recette(), brouillon: false }, { ...recette(), brouillon: null }]) {
      const { deps, store } = monter();
      const vue = await outil('create_scenario').executer(deps, TENANT, args, MOI) as VueScenario;
      expect(store.creerPublieParApi).toHaveBeenCalledTimes(1);
      expect(store.creerBrouillonParApi).not.toHaveBeenCalled();
      expect(vue).toMatchObject({ publie: true, brouillon: null });
    }
  });

  it('🔴 update_scenario avec brouillon : le publié ne bouge pas, get_scenario rend le brouillon, son empreinte prend le relais', async () => {
    const { deps, store } = monter();
    const cree = await outil('create_scenario').executer(deps, TENANT, recette(), MOI) as VueScenario;
    const publie = store.lignes.get(cree.id)!.graph;
    const un = await outil('update_scenario').executer(deps, TENANT, { scenario: cree.id, ...autre(), empreinte: cree.empreinte, brouillon: true }, MOI) as VueScenario;
    expect(store.remplacerPublieParApi).not.toHaveBeenCalled();
    expect(store.lignes.get(cree.id)!.graph).toBe(publie);
    expect(un).toMatchObject({ publie: true, empreinte: cree.empreinte });
    const lu = await outil('get_scenario').executer(deps, TENANT, { scenario: cree.code }, null) as VueScenario;
    expect(lu.brouillon?.empreinte).toBe(un.brouillon?.empreinte);
    // L'empreinte du publié ne vaut plus une fois le brouillon posé : la recette a changé depuis cette lecture.
    await expect(outil('update_scenario').executer(deps, TENANT, { scenario: cree.id, ...recette(), empreinte: cree.empreinte, brouillon: true }, MOI))
      .rejects.toMatchObject({ precisions: { cause: 'scenario_changed' } });
    await outil('update_scenario').executer(deps, TENANT, { scenario: cree.id, ...recette(), empreinte: un.brouillon!.empreinte, brouillon: true }, MOI);
  });

  it('🔴 un brouillon qui n’est pas un booléen est refusé avant toute écriture', async () => {
    const { deps, store } = monter();
    const cree = await outil('create_scenario').executer(deps, TENANT, recette(), MOI) as VueScenario;
    store.creerPublieParApi.mockClear();
    for (const brouillon of ['true', 1, 'oui', {}]) {
      await expect(outil('create_scenario').executer(deps, TENANT, { ...autre(), nom: 'Autre', brouillon }, MOI))
        .rejects.toMatchObject({ code: 'invalid_args', message: expect.stringContaining('brouillon') });
      await expect(outil('update_scenario').executer(deps, TENANT, { scenario: cree.id, ...autre(), empreinte: cree.empreinte, brouillon }, MOI))
        .rejects.toMatchObject({ code: 'invalid_args' });
    }
    expect(store.creerPublieParApi).not.toHaveBeenCalled();
    expect(store.creerBrouillonParApi).not.toHaveBeenCalled();
    expect(store.remplacerPublieParApi).not.toHaveBeenCalled();
    expect(store.remplacerBrouillonParApi).not.toHaveBeenCalled();
  });

  it('les deux écritures annoncent brouillon et disent comment publier, plus que toute écriture publie', () => {
    for (const nom of ['create_scenario', 'update_scenario']) {
      const o = outil(nom);
      expect(o.entree.properties.brouillon, nom).toMatchObject({ type: 'boolean' });
      expect(o.entree.required ?? [], nom).not.toContain('brouillon');
      expect(o.description, nom).toContain('propose_go_live');
      expect(o.description, nom).not.toMatch(/there is no draft/i);
    }
    expect(outil('get_scenario').description).toContain('brouillon');
  });
});

/**
 * LA SIMULATION (lot 1 du CSM virtuel, B6) : `simulate_scenario` joue un scénario pour un contact fictif. La simulation
 * elle-même et sa parité avec l'exécuteur sont prouvées dans `tests/workflow-simulation.test.ts` ; ici, ce que l'outil
 * en fait : la version jouée, les refus, les bornes annoncées, et rien d'écrit.
 */
describe('simulate_scenario (CSM, B6)', () => {
  const qualification = () => ({
    nom: 'Qualification',
    entree: {
      message: { texte: 'Un choix ?' },
      reponses: [{ texte: 'Oui', suite: { action: [{ etiquette: 'oui' }], suite: { humain: {} } } }, { texte: 'Non', suite: { message: { texte: 'Dommage.' } } }],
    },
  });

  it('🔴 une lecture, sous la fonction « scénarios » : une clé d’API la voit, et rien n’est écrit', async () => {
    expect(outil('simulate_scenario')).toMatchObject({ scope: 'mcp:read', fonction: 'scenarios' });
    expect(outilsPour({ scopes: ['mcp:read'], personne: null } as never).map((o) => o.nom)).toContain('simulate_scenario');
    const { deps, store } = monter();
    const cree = await outil('create_scenario').executer(deps, TENANT, { ...qualification(), brouillon: true }, MOI) as VueScenario;
    const ecritures = [store.creerPublieParApi, store.remplacerPublieParApi, store.creerBrouillonParApi, store.remplacerBrouillonParApi, store.supprimerParApi]
      .map((f) => f.mock.calls.length);
    const r = await outil('simulate_scenario').executer(deps, TENANT, { scenario: cree.id, reponses: [{ choix: 'Oui' }] }, null) as Record<string, unknown>;
    expect(r).toMatchObject({ scenario: cree.id, version: 'brouillon', fin: { etat: 'equipe' } });
    expect([store.creerPublieParApi, store.remplacerPublieParApi, store.creerBrouillonParApi, store.remplacerBrouillonParApi, store.supprimerParApi]
      .map((f) => f.mock.calls.length)).toEqual(ecritures);
  });

  it('joue le brouillon par défaut, la version publiée sur demande, et refuse celle qui n’existe pas', async () => {
    const { deps } = monter();
    const brouillon = await outil('create_scenario').executer(deps, TENANT, { ...qualification(), brouillon: true }, MOI) as VueScenario;
    await expect(outil('simulate_scenario').executer(deps, TENANT, { scenario: brouillon.id, version: 'publie', reponses: [] }, null))
      .rejects.toMatchObject({ code: 'conflict', message: expect.stringContaining('pas de version publiée') });
    const publie = await outil('create_scenario').executer(deps, TENANT, { ...qualification(), nom: 'Publié' }, MOI) as VueScenario;
    expect(await outil('simulate_scenario').executer(deps, TENANT, { scenario: publie.code, reponses: [{ choix: 'Non' }] }, null))
      .toMatchObject({ version: 'publie', fin: { etat: 'termine' } });
    await expect(outil('simulate_scenario').executer(deps, TENANT, { scenario: publie.id, version: 'brouillon', reponses: [] }, null))
      .rejects.toMatchObject({ code: 'conflict', message: expect.stringContaining('pas de brouillon') });
    await expect(outil('simulate_scenario').executer(deps, TENANT, { scenario: '00000000-0000-4000-8000-0000000000ff', reponses: [] }, null))
      .rejects.toMatchObject({ code: 'not_found' });
  });

  it('🔴 sans version, le brouillon en attente est joué, pas la version publiée', async () => {
    const { deps } = monter();
    const cree = await outil('create_scenario').executer(deps, TENANT, qualification(), MOI) as VueScenario;
    // Le brouillon change la suite de « Oui » : un message, puis la fin, au lieu de l'équipe.
    const entree = { message: { texte: 'Un choix ?' }, reponses: [{ texte: 'Oui', suite: { message: { texte: 'Merci.' } } }, { texte: 'Non', suite: { message: { texte: 'Dommage.' } } }] };
    await outil('update_scenario').executer(deps, TENANT, { scenario: cree.id, nom: 'Qualification', entree, empreinte: cree.empreinte, brouillon: true }, MOI);
    expect(await outil('simulate_scenario').executer(deps, TENANT, { scenario: cree.id, reponses: [{ choix: 'Oui' }] }, null))
      .toMatchObject({ version: 'brouillon', fin: { etat: 'termine' } });
    expect(await outil('simulate_scenario').executer(deps, TENANT, { scenario: cree.id, version: 'publie', reponses: [{ choix: 'Oui' }] }, null))
      .toMatchObject({ version: 'publie', fin: { etat: 'equipe' } });
  });

  it('refuse une réponse mal formée, en disant laquelle, et borne la liste', async () => {
    const { deps } = monter();
    const cree = await outil('create_scenario').executer(deps, TENANT, qualification(), MOI) as VueScenario;
    const simuler = (reponses: unknown, contact?: unknown) => outil('simulate_scenario').executer(deps, TENANT, { scenario: cree.id, reponses, ...(contact === undefined ? {} : { contact }) }, null);
    await expect(simuler([{ choix: 'Oui', texte: 'x' }])).rejects.toMatchObject({ code: 'invalid_args', message: expect.stringContaining('reponses[0]') });
    await expect(simuler([{ choix: 'Oui' }, { sans_reponse: false }])).rejects.toMatchObject({ code: 'invalid_args', message: expect.stringContaining('reponses[1]') });
    await expect(simuler(Array.from({ length: 21 }, () => ({ texte: 'x' })))).rejects.toMatchObject({ code: 'invalid_args' });
    await expect(simuler([], { champs: { ville: 3 } })).rejects.toMatchObject({ code: 'invalid_args', message: expect.stringContaining('contact.champs.ville') });
    await expect(simuler([], { autre: 1 })).rejects.toMatchObject({ code: 'invalid_args' });
    // Une réponse trop longue dit sa borne, au lieu de « exactement un de… ».
    await expect(simuler([{ choix: 'x'.repeat(201) }])).rejects.toMatchObject({ code: 'invalid_args', message: expect.stringMatching(/reponses\[0\]\.choix.*200/) });
    await expect(simuler([{ texte: 'x'.repeat(4097) }])).rejects.toMatchObject({ code: 'invalid_args', message: expect.stringMatching(/reponses\[0\]\.texte.*4096/) });
    // 🔴 Une valeur de la fiche fictive est bornée comme sur une fiche : sans borne, des extractions la recopiaient sans
    // fin et figeaient la copie de l'API (relecture du lot F).
    await expect(simuler([], { champs: { ville: 'x'.repeat(VALEUR_CHAMP_RECETTE_MAX + 1) } }))
      .rejects.toMatchObject({ code: 'invalid_args', message: expect.stringMatching(new RegExp(`contact\\.champs\\.ville.*${VALEUR_CHAMP_RECETTE_MAX}`)) });
    expect(await simuler([{ choix: 'Oui' }], { champs: { ville: 'x'.repeat(VALEUR_CHAMP_RECETTE_MAX) } })).toMatchObject({ fin: { etat: 'equipe' } });
    await expect(simuler([], { champs: { ['k'.repeat(LONGUEUR_CHAMP_MAX + 1)]: 'x' } })).rejects.toMatchObject({ code: 'invalid_args' });
    await expect(simuler([], { etiquettes: ['x'.repeat(ETIQUETTE_MAX + 1)] })).rejects.toMatchObject({ code: 'invalid_args' });
    expect(await simuler([{ choix: 'Oui' }], { champs: { ville: 'Paris' }, etiquettes: ['vip'] })).toMatchObject({ fin: { etat: 'equipe' } });
  });

  it('les réponses des blocs de la 7g-7 : un formulaire renvoyé, un clic sur un lien, lus et bornés', async () => {
    const { deps } = monter();
    const cree = await outil('create_scenario').executer(deps, TENANT, qualification(), MOI) as VueScenario;
    const simuler = (reponses: unknown) => outil('simulate_scenario').executer(deps, TENANT, { scenario: cree.id, reponses }, null);
    // Le bloc qui attend n'est ni un formulaire ni un template à lien : la simulation le dit, sans inventer de branche.
    expect(await simuler([{ formulaire_rempli: true }])).toMatchObject({ fin: { etat: 'reponse_impossible' } });
    expect(await simuler([{ clic: 'Site' }])).toMatchObject({ fin: { etat: 'reponse_impossible' } });
    // Un fichier sans question qui l'attend part comme une réponse écrite ; un genre inconnu se refuse.
    expect(await simuler([{ fichier: 'photo' }])).toMatchObject({ etapes: [{}, { reponse: { recue: { fichier: 'photo' }, sortie: 'libre' } }] });
    await expect(simuler([{ fichier: 'sticker' }])).rejects.toMatchObject({ code: 'invalid_args', message: expect.stringContaining('reponses[0]') });
    await expect(simuler([{ formulaire_rempli: false }])).rejects.toMatchObject({ code: 'invalid_args', message: expect.stringContaining('reponses[0]') });
    await expect(simuler([{ clic: 'Site', texte: 'x' }])).rejects.toMatchObject({ code: 'invalid_args', message: expect.stringContaining('reponses[0]') });
    await expect(simuler([{ clic: 'x'.repeat(201) }])).rejects.toMatchObject({ code: 'invalid_args', message: expect.stringMatching(/reponses\[0\]\.clic.*200/) });
  });

  it('la sortie d’un agent IA (7g-9) : lue et bornée, dite impossible devant un bloc qui n’est pas un agent', async () => {
    const { deps } = monter();
    const cree = await outil('create_scenario').executer(deps, TENANT, qualification(), MOI) as VueScenario;
    const simuler = (reponses: unknown) => outil('simulate_scenario').executer(deps, TENANT, { scenario: cree.id, reponses }, null);
    expect(await simuler([{ sortie_agent: 'devis' }])).toMatchObject({ fin: { etat: 'reponse_impossible', raison: expect.stringContaining('pas un agent IA') } });
    await expect(simuler([{ sortie_agent: '  ' }])).rejects.toMatchObject({ code: 'invalid_args', message: expect.stringContaining('reponses[0]') });
    await expect(simuler([{ sortie_agent: 'x'.repeat(201) }])).rejects.toMatchObject({ code: 'invalid_args', message: expect.stringMatching(/reponses\[0\]\.sortie_agent.*200/) });
  });

  it('🔴 la description annonce ses bornes et ses formes de réponse', () => {
    const annonce = JSON.stringify([outil('simulate_scenario').entree, outil('simulate_scenario').description]);
    for (const borne of [20, 50, 200, 4096, VALEUR_CHAMP_RECETTE_MAX, ETIQUETTE_MAX, LONGUEUR_CHAMP_MAX, SORTIE_MAX]) {
      expect(annonce, String(borne)).toMatch(new RegExp(`(^|[^0-9])${borne}([^0-9]|$)`));
    }
    for (const mot of ['choix', 'texte', 'sans_reponse', 'formulaire_rempli', 'clic', 'fichier', 'fichiers', 'liens', 'brouillon', 'publie', 'propose_go_live', '24 hours']) {
      expect(annonce, mot).toContain(mot);
    }
  });
});

/**
 * LE LIEN DE TEST, LE DÉROULÉ D'UN CONTACT ET LES JOURNAUX D'ERREURS (lot 1 du CSM virtuel, B6b). Le déroulé en base
 * est prouvé par `tests/integration/deroule.integration.test.ts` ; ici, ce que les outils en font.
 */
describe('le lien de test, le déroulé et les journaux d’erreurs (CSM, B6b)', () => {
  function monterDeroule(numero: string | null = '+33 7 00 00 00 00') {
    const m = monter();
    const jetons = new Map<string, string>();
    // Le jeton par scénario ET par espace, comme le magasin : un autre espace n'a pas ce scénario.
    const liensDeTest = {
      ensureTestToken: vi.fn(async (id: string, t: string, token: string) => {
        if (t !== TENANT) return null;
        if (!jetons.has(id)) jetons.set(id, token);
        return jetons.get(id)!;
      }),
    };
    const deroule = { lire: vi.fn(async () => ({ parcours: [] as unknown[], passages: [] as unknown[] })) };
    const erreurs = {
      // Le journal cherche par morceau de numéro : le second numéro, plus long, contient celui du contact.
      lister: vi.fn(async () => [{ code: 131026, telephone: '+33612345678' }, { code: 131049, telephone: '336123456789' }]),
      listerEchecsSysteme: vi.fn(async () => [{ id: 'e1', nom: 'CRM' }]),
    };
    const contacts = { findByPhone: vi.fn(async (_t: string, phone: string) => (phone === '+33612345678' ? { id: 'c1', phoneE164: phone, bsuid: null } : null)) };
    const deps = { ...(m.deps as object), liensDeTest, deroule, erreurs, contacts, numeroAffiche: async () => numero } as unknown as DepsMcp;
    return { ...m, deps, liensDeTest, deroule, erreurs, contacts };
  }
  const qualification = () => ({ nom: 'Qualification', entree: { message: { texte: 'Un choix ?' }, reponses: [{ texte: 'Oui', suite: { humain: {} } }] } });

  it('🔴 des lectures ; le lien de test au nom d’une personne, les journaux dans toutes les offres', () => {
    expect(outil('get_scenario_test_link')).toMatchObject({ scope: 'mcp:read', exigePersonne: true, fonction: 'scenarios' });
    expect(outil('get_contact_journey')).toMatchObject({ scope: 'mcp:read', fonction: 'scenarios' });
    for (const nom of ['list_delivery_errors', 'list_system_errors']) expect(outil(nom), nom).toMatchObject({ scope: 'mcp:read', fonction: null });
    const parCle = outilsPour({ scopes: ['mcp:read'], personne: null } as never).map((o) => o.nom);
    expect(parCle).not.toContain('get_scenario_test_link');
    for (const nom of ['get_contact_journey', 'list_delivery_errors', 'list_system_errors']) expect(parCle).toContain(nom);
  });

  it('le lien de test : le mot de la console, le même à chaque appel, le numéro de Meta, et pas de lien sans numéro', async () => {
    const { deps, liensDeTest } = monterDeroule();
    const cree = await outil('create_scenario').executer(deps, TENANT, { ...qualification(), brouillon: true }, MOI) as VueScenario;
    const un = await outil('get_scenario_test_link').executer(deps, TENANT, { scenario: cree.id }, MOI) as { mot: string; lien: string; numero: string };
    expect(liensDeTest.ensureTestToken).toHaveBeenCalledWith(cree.id, TENANT, expect.any(String));
    expect(un).toMatchObject({ scenario: cree.id, numero: '+33 7 00 00 00 00' });
    expect(un.lien).toBe(`https://wa.me/33700000000?text=${un.mot}`);
    expect(await outil('get_scenario_test_link').executer(deps, TENANT, { scenario: cree.code }, MOI)).toMatchObject({ mot: un.mot });
    // Le magasin ne rend pas de jeton (le scénario a disparu entre la lecture et l'écriture) : introuvable, pas un lien vide.
    liensDeTest.ensureTestToken.mockResolvedValueOnce(null);
    await expect(outil('get_scenario_test_link').executer(deps, TENANT, { scenario: cree.id }, MOI)).rejects.toMatchObject({ code: 'not_found' });
    const sansNumero = monterDeroule(null);
    const autre = await outil('create_scenario').executer(sansNumero.deps, TENANT, qualification(), MOI) as VueScenario;
    expect(await outil('get_scenario_test_link').executer(sansNumero.deps, TENANT, { scenario: autre.id }, MOI)).toMatchObject({ lien: null, numero: null });
    await expect(outil('get_scenario_test_link').executer(deps, TENANT, { scenario: '00000000-0000-4000-8000-0000000000ff' }, MOI))
      .rejects.toMatchObject({ code: 'not_found' });
  });

  it('le déroulé : les blocs nommés par le scénario, le numéro du contact, ses dernières erreurs', async () => {
    const { deps, deroule, erreurs, store } = monterDeroule();
    const cree = await outil('create_scenario').executer(deps, TENANT, qualification(), MOI) as VueScenario;
    const bloc = store.lignes.get(cree.id)!.graph.nodes[0]!;
    deroule.lire.mockResolvedValueOnce({
      parcours: [{ id: 'r1', statut: 'waiting', bloc: bloc.id, reprise: null, debut: '2026-11-25T10:00:00.000Z', maj: '2026-11-25T10:00:00.000Z' }],
      passages: [{ bloc: bloc.id, quoi: 'sent', sortie: null, le: '2026-11-25T10:00:01.000Z' }, { bloc: 'disparu', quoi: 'read', sortie: null, le: '2026-11-25T10:00:02.000Z' }],
    });
    const r = await outil('get_contact_journey').executer(deps, TENANT, { scenario: cree.id, phone: '06 12 34 56 78' }, null) as Record<string, unknown>;
    expect(deroule.lire).toHaveBeenCalledWith(TENANT, cree.id, '33612345678');
    expect(erreurs.lister).toHaveBeenCalledWith(TENANT, { telephone: '33612345678', limit: 10 });
    expect(r).toMatchObject({
      contact: { id: 'c1', phone: '+33612345678' }, scenario: { id: cree.id, nom: 'Qualification' },
      parcours: [{ statut: 'waiting', bloc: { id: bloc.id, type: bloc.type } }],
      passages: [{ quoi: 'sent', bloc: { id: bloc.id, type: bloc.type } }, { quoi: 'read', bloc: { id: 'disparu' } }],
      erreurs_de_livraison: [{ code: 131026 }],
    });
    // Le numéro plus long qui contient celui du contact n'est pas ce contact.
    expect((r.erreurs_de_livraison as unknown[]).length).toBe(1);
    await expect(outil('get_contact_journey').executer(deps, TENANT, { scenario: cree.id, phone: '+33699999999' }, null)).rejects.toMatchObject({ code: 'not_found' });
    await expect(outil('get_contact_journey').executer(deps, TENANT, { scenario: cree.id, phone: 'abc' }, null)).rejects.toMatchObject({ code: 'invalid_args' });
  });

  it('les journaux d’erreurs : les filtres de la console, bornés, et refusés au-delà', async () => {
    const { deps, erreurs } = monterDeroule();
    await outil('list_delivery_errors').executer(deps, TENANT, { q: ' relance ', telephone: '336', code: 131026, limit: 500 }, null);
    expect(erreurs.lister).toHaveBeenLastCalledWith(TENANT, { limit: 100, q: 'relance', telephone: '336', code: 131026 });
    await outil('list_delivery_errors').executer(deps, TENANT, {}, null);
    expect(erreurs.lister).toHaveBeenLastCalledWith(TENANT, { limit: 50 });
    await expect(outil('list_delivery_errors').executer(deps, TENANT, { q: 'x'.repeat(121) }, null)).rejects.toMatchObject({ code: 'invalid_args', message: expect.stringContaining('120') });
    await expect(outil('list_delivery_errors').executer(deps, TENANT, { code: '131026' }, null)).rejects.toMatchObject({ code: 'invalid_args' });
    expect(await outil('list_system_errors').executer(deps, TENANT, {}, null)).toEqual({ erreurs: [{ id: 'e1', nom: 'CRM' }] });
    expect(erreurs.listerEchecsSysteme).toHaveBeenLastCalledWith(TENANT, 50);
  });
});

/**
 * FAIRE PARTIR UN SCÉNARIO VERS UNE PERSONNE (plan `2026-11-03-outil-envoyer-scenario.md`) : le trou de l'essai réel du
 * 2026-11-02. Le même envoi que `send_template_to_contact`, cible `scenario`, AU OUI depuis B8 (CSM, livraison 2) : l'outil
 * prépare le bouton ; le clic, son corps et sa clé sont prouvés dans `tests/mise-en-ligne-envois-individuels.test.ts`.
 */
describe('send_scenario_to_contact', () => {
  const ARGS = { scenario: 'scn_relance', phone: '+33612345678', values: ['Julien'] };

  it('🔴 réservé à une PERSONNE, sous la fonction « scénarios » : une clé d’API ne le voit pas', () => {
    expect(outil('send_scenario_to_contact')).toMatchObject({ scope: 'mcp:write', exigePersonne: true, fonction: 'scenarios' });
    expect(outilsPour({ scopes: ['mcp:read', 'mcp:write'], personne: null } as never).map((o) => o.nom)).not.toContain('send_scenario_to_contact');
    expect(outilsPour({ scopes: ['mcp:read', 'mcp:write'], personne: MOI } as never).map((o) => o.nom)).toContain('send_scenario_to_contact');
  });

  it('🔴 il prépare le bouton au lieu d’envoyer ; l’id que rend list_scenarios vise le CODE du scénario, jugé dans l’espace', async () => {
    const { m, deps, jugements } = monterOuiIndividuel();
    const r = await outil('send_scenario_to_contact').executer(deps, TENANT, { ...ARGS, scenario: SCENARIO_ID }, MOI) as { go_live: { go_live_id: string; bouton: string } };
    expect(r.go_live.bouton).toBe('Lancer le scénario pour 1 contact');
    expect(await m.store.lire(TENANT, r.go_live.go_live_id)).toMatchObject({
      actions: [{ type: 'envoi_scenario', scenario: SCENARIO_ID, code: 'scn_relance', valeurs: ['Julien'], declarePar: 'u1', telephone: '+33612345678' }],
    });
    // Le chemin public ne connaît que le code et le nom : l'id y est traduit avant d'être jugé (relecture du 2026-11-03).
    expect(jugements[0]).toMatchObject({ target: { scenario: 'scn_relance' }, category: 'utility' });
  });

  it('un scénario inconnu, un nom vide ou une valeur que Meta refuserait : rien n’est préparé', async () => {
    const { deps } = monterOuiIndividuel();
    await expect(outil('send_scenario_to_contact').executer(deps, TENANT, { ...ARGS, scenario: SCENARIO_ID.replace('c', 'd') }, MOI)).rejects.toThrow(/introuvable/);
    await expect(outil('send_scenario_to_contact').executer(deps, TENANT, { ...ARGS, scenario: '  ' }, MOI)).rejects.toThrow(RefusOutil);
    await expect(outil('send_scenario_to_contact').executer(deps, TENANT, { ...ARGS, values: ['a\nb'] }, MOI)).rejects.toThrow(/retour à la ligne/);
  });

  it('🔴 les écritures de scénario citent ce nouvel outil pour le faire partir, plus send_template_to_contact', () => {
    for (const nom of ['create_scenario', 'update_scenario']) {
      expect(outil(nom).description, nom).toContain('send_scenario_to_contact');
      expect(outil(nom).description, nom).not.toContain('send_template_to_contact');
    }
  });
});
