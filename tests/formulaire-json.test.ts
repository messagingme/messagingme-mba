import { describe, it, expect } from 'vitest';
import {
  creerFormulaireEnJson, dupliquerFormulaire, lireFlowJsonSaisi, lireJsonDuFormulaire, modifierFormulaireEnJson, FLOW_JSON_MAX_OCTETS,
} from '../src/http/flows';
import { appelleUnEndpoint } from '../src/meta/flow-sorties';
import { FlowJsonInvalidError, MetaFlowClient } from '../src/meta/flows';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { T } from './mise-en-ligne-fixtures';
import { FD, FP, monterFormulaires } from './formulaire-faux';

/**
 * LE FORMULAIRE ÉCRIT EN JSON (Julien, 2026-12-04) : le Flow JSON de Meta part TEL QUEL (le texte, pour que les lignes
 * des erreurs de Meta désignent ce que la personne voit), devient un formulaire sans structure en base, comme un
 * formulaire du Business Manager, et ne peut pas appeler de serveur.
 */

/** Deux listes : la seconde change selon la première par `update_data`, sans serveur. */
const FLOW_OBJ = {
  version: '7.2',
  screens: [{
    id: 'LIEU', title: 'Votre agence', terminal: true,
    data: { villes: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, title: { type: 'string' } } }, __example__: [] } },
    layout: {
      type: 'SingleColumnLayout',
      children: [
        {
          type: 'Dropdown', name: 'region', label: 'Région', required: true,
          'data-source': [{ id: 'idf', title: 'Île-de-France' }, { id: 'bfc', title: 'Bourgogne' }],
          'on-select-action': { name: 'update_data', payload: { villes: [{ id: 'auxerre', title: 'Auxerre' }] } },
        },
        { type: 'Dropdown', name: 'ville', label: 'Ville', required: true, 'data-source': '${data.villes}' },
        { type: 'Footer', label: 'Envoyer', 'on-click-action': { name: 'complete', payload: { region: '${form.region}', ville: '${form.ville}' } } },
      ],
    },
  }],
};
/** Écrit sur UN espace d'indentation : une mise en forme qui n'est pas la nôtre, pour voir qu'elle part intacte. */
const FLOW = JSON.stringify(FLOW_OBJ, null, 1);

describe('la lecture d’un Flow JSON saisi', () => {
  it('🔴 un texte part tel quel, jamais reformaté (les lignes des erreurs de Meta en dépendent)', () => {
    const r = lireFlowJsonSaisi(FLOW);
    expect(r.ok && r.valeur.texte).toBe(FLOW);
  });

  it('un objet se met en forme, sur deux espaces', () => {
    const r = lireFlowJsonSaisi(JSON.parse(FLOW));
    expect(r.ok && r.valeur.texte).toBe(JSON.stringify(JSON.parse(FLOW), null, 2));
  });

  it('refuse un JSON illisible, sans version ou sans écran, en le disant', () => {
    const illisible = lireFlowJsonSaisi('{ "version": "7.2", ');
    expect(!illisible.ok && illisible.statut).toBe(400);
    expect(!illisible.ok && illisible.erreur).toMatch(/^JSON illisible/);
    for (const brut of ['{"screens":[{}]}', '{"version":"7.2","screens":[]}', '[1]', 42, null, undefined]) {
      const r = lireFlowJsonSaisi(brut);
      expect(r.ok, String(brut)).toBe(false);
    }
  });

  it('🔴 refuse un formulaire qui appelle un serveur : data_exchange n’importe où, ou data_api_version', () => {
    const avecEchange = JSON.parse(FLOW);
    avecEchange.screens[0].layout.children[0]['on-select-action'] = { name: 'data_exchange', payload: { region: '${form.region}' } };
    const r = lireFlowJsonSaisi(avecEchange);
    expect(!r.ok && r.erreur).toMatch(/appelle un serveur/);
    const avecVersion = { ...JSON.parse(FLOW), data_api_version: '3.0', routing_model: {} };
    expect(lireFlowJsonSaisi(avecVersion).ok).toBe(false);
    // Le flow sans serveur, avec update_data, passe.
    expect(appelleUnEndpoint(JSON.parse(FLOW))).toBe(false);
  });

  it('🔴 refuse « _ref », la clé interne du constructeur : la copie rangerait ses réponses selon la source', () => {
    const avecRef = JSON.parse(FLOW);
    avecRef.screens[0].layout.children[2]['on-click-action'].payload._ref = 'ref-1';
    const r = lireFlowJsonSaisi(avecRef);
    expect(!r.ok && r.erreur).toMatch(/_ref/);
  });

  it('🔴 un JSON piégé de près de 4 Mo se lit en temps linéaire, sans geler l’API (relecture du 2026-12-04)', () => {
    // 1 Mo de tableaux vides : 70 s estimées avec l'ancien parcours (file.shift(), tableaux non comptés).
    const piege = `{"version":"7.2","screens":[${'[],'.repeat(330_000)}[]]}`;
    const debut = performance.now();
    lireFlowJsonSaisi(piege);
    expect(performance.now() - debut).toBeLessThan(2000);
  });

  it('refuse au-delà de quatre Mo, en 413', () => {
    const gros = JSON.stringify({ version: '7.2', screens: [{ id: 'A', bourrage: 'x'.repeat(FLOW_JSON_MAX_OCTETS) }] });
    const r = lireFlowJsonSaisi(gros);
    expect(!r.ok && r.statut).toBe(413);
  });
});

describe('créer, modifier et lire un formulaire en JSON', () => {
  it('🔴 crée le brouillon chez Meta avec le texte exact, puis une ligne sans structure (comme un formulaire du Business Manager)', async () => {
    const { deps, meta, flows } = monterFormulaires();
    const r = await creerFormulaireEnJson(deps, T, { name: ' Agences ', flow_json: FLOW });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(meta.appels).toEqual(['createRaw Agences']);
    expect(meta.textes[0]?.texte).toBe(FLOW);
    expect(r.valeur.outputs).toEqual([{ cle: 'region', libelle: 'Région' }, { cle: 'ville', libelle: 'Ville' }]);
    expect(flows.lignes.get(r.valeur.id)).toMatchObject({ name: 'Agences', status: 'DRAFT', ref: null, screens: null });
  });

  it('🔴 le refus de Meta revient en 422 avec chaque erreur et sa ligne, et rien n’est écrit ici', async () => {
    const { deps, meta, flows } = monterFormulaires();
    meta.refus = new FlowJsonInvalidError(['Missing Form component ${form.vile}'], [{ message: 'Missing Form component ${form.vile}', ligne: 14, colonne: 9 }]);
    const avant = flows.lignes.size;
    const r = await creerFormulaireEnJson(deps, T, { name: 'Agences', flow_json: FLOW });
    expect(r).toEqual({
      ok: false, statut: 422, erreur: 'Meta refuse ce JSON : Missing Form component ${form.vile} (ligne 14)',
      details: { erreurs: [{ message: 'Missing Form component ${form.vile}', ligne: 14, colonne: 9 }] },
    });
    expect(flows.lignes.size).toBe(avant);
  });

  it('une ligne qui ne s’écrit pas retire le brouillon que Meta vient de créer', async () => {
    const { deps, meta } = monterFormulaires();
    const r = creerFormulaireEnJson({ ...deps, insertExternalFlow: async () => false }, T, { name: 'Agences', flow_json: FLOW });
    await expect(r).rejects.toThrow(/retiré chez Meta/);
    expect(meta.appels).toEqual(['createRaw Agences', 'delete 9000000000000001']);
  });

  it('une ligne déjà importée par un « Rafraîchir » du même espace est un succès : rien n’est retiré chez Meta', async () => {
    const { deps, meta, flows } = monterFormulaires();
    const course = {
      ...deps,
      insertExternalFlow: async (t: string, f: { id: string; name: string; status: 'DRAFT' | 'PUBLISHED' }) => { await deps.insertExternalFlow(t, f); return false; },
    };
    const r = await creerFormulaireEnJson(course, T, { name: 'Agences', flow_json: FLOW });
    expect(r.ok).toBe(true);
    expect(meta.appels).toEqual(['createRaw Agences']);
    expect(flows.lignes.has('9000000000000001')).toBe(true);
  });

  it('🔴 « Dupliquer » un formulaire sans structure en fait une copie JSON, sans « _ref » : le chemin d’un formulaire JSON publié', async () => {
    const { deps, meta, flows } = monterFormulaires();
    const cree = await creerFormulaireEnJson(deps, T, { name: 'Agences', flow_json: FLOW });
    if (!cree.ok) throw new Error('création');
    flows.lignes.get(cree.valeur.id)!.status = 'PUBLISHED';
    meta.jsonGarde = { ...FLOW_OBJ, screens: [{ ...FLOW_OBJ.screens[0], layout: { type: 'SingleColumnLayout', children: [
      { type: 'Footer', label: 'Envoyer', 'on-click-action': { name: 'complete', payload: { _ref: 'ref-1', region: '${form.region}' } } },
    ] } }] };
    const copie = await dupliquerFormulaire(deps, T, cree.valeur.id);
    expect(copie.ok && copie.valeur.name).toBe('Agences (copie)');
    expect(meta.appels.slice(-2)).toEqual([`flowJson ${cree.valeur.id}`, 'createRaw Agences (copie)']);
    expect(meta.textes.at(-1)?.texte).not.toContain('_ref');
    expect(copie.ok && flows.lignes.get(copie.valeur.id)).toMatchObject({ ref: null, status: 'DRAFT' });
  });

  it('refuse flow_json et screens ensemble, et un espace sans compte WhatsApp', async () => {
    const { deps } = monterFormulaires();
    const deux = await creerFormulaireEnJson(deps, T, { name: 'X', flow_json: FLOW, screens: [] });
    expect(!deux.ok && deux.erreur).toBe('flow_json OU screens, pas les deux');
    const sansWaba = await creerFormulaireEnJson(deps, 'autre-espace', { name: 'X', flow_json: FLOW });
    expect(!sansWaba.ok && sansWaba.statut).toBe(400);
  });

  it('🔴 modifie en JSON un brouillon sans structure ; refuse un brouillon du constructeur et un formulaire publié', async () => {
    const { deps, meta, flows } = monterFormulaires();
    const cree = await creerFormulaireEnJson(deps, T, { name: 'Agences', flow_json: FLOW });
    if (!cree.ok) throw new Error('création');
    const r = await modifierFormulaireEnJson(deps, T, cree.valeur.id, { flow_json: FLOW });
    expect(r.ok).toBe(true);
    expect(meta.appels.at(-1)).toBe(`updateDraftRaw ${cree.valeur.id}`);

    const duConstructeur = await modifierFormulaireEnJson(deps, T, FD, { flow_json: FLOW });
    expect(!duConstructeur.ok && duConstructeur.statut).toBe(409);
    flows.lignes.get(FP)!.ref = null;
    const publie = await modifierFormulaireEnJson(deps, T, FP, { flow_json: FLOW });
    expect(!publie.ok && publie.statut).toBe(409);
    const inconnu = await modifierFormulaireEnJson(deps, 'autre-espace', cree.valeur.id, { flow_json: FLOW });
    expect(!inconnu.ok && inconnu.statut).toBe(404);
    expect(meta.appels.filter((a) => a.startsWith('updateDraftRaw'))).toHaveLength(1);
  });

  it('lit le JSON gardé chez Meta, mis en forme, et dit s’il se modifie en JSON', async () => {
    const { deps, meta } = monterFormulaires();
    const duConstructeur = await lireJsonDuFormulaire(deps, T, FD);
    expect(duConstructeur.ok && duConstructeur.valeur).toEqual({
      id: FD, name: 'Inscription', status: 'DRAFT', flow_json: JSON.stringify(meta.jsonGarde, null, 2), modifiable: false,
    });
    meta.jsonGarde = { version: '7.2', screens: [{ id: 'A', layout: { children: [{ type: 'Footer', 'on-click-action': { name: 'complete', payload: { _ref: 'ref-1', a: '${form.a}' } } }] } }] };
    const sansRef = await lireJsonDuFormulaire(deps, T, FD);
    expect(sansRef.ok && sansRef.valeur.flow_json).not.toContain('_ref');
    expect(sansRef.ok && sansRef.valeur.flow_json).toContain('${form.a}');
    const cree = await creerFormulaireEnJson(deps, T, { name: 'Agences', flow_json: FLOW });
    if (!cree.ok) throw new Error('création');
    const enJson = await lireJsonDuFormulaire(deps, T, cree.valeur.id);
    expect(enJson.ok && enJson.valeur.modifiable).toBe(true);
    meta.refus = new Error('lecture refusée');
    const panne = await lireJsonDuFormulaire(deps, T, FD);
    expect(!panne.ok && panne.statut).toBe(422);
  });
});

describe('le client Meta envoie le texte tel quel et garde la ligne des erreurs', () => {
  it('🔴 createRaw : flow_json est la chaîne reçue ; validation_errors donne ligne et colonne, et le brouillon refusé se supprime', async () => {
    const appels: Array<{ url: string; init: RequestInit }> = [];
    const reponses = [
      { id: 'F1', validation_errors: [{ error: 'INVALID_PROPERTY_VALUE', message: 'Missing Form component ${form.vile}', line_start: 14, line_end: 14, column_start: 9, column_end: 30 }] },
      { success: true },
    ];
    const fetchImpl = async (url: string | URL | Request, init?: RequestInit) => {
      appels.push({ url: String(url), init: init ?? {} });
      return new Response(JSON.stringify(reponses.shift()), { status: 200 });
    };
    const client = new MetaFlowClient('jeton', 'v23.0', '7.2', fetchImpl as typeof fetch);
    const err = await client.createRaw('waba1', 'Agences', FLOW).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FlowJsonInvalidError);
    expect((err as FlowJsonInvalidError).details).toEqual([{ message: 'Missing Form component ${form.vile}', ligne: 14, colonne: 9 }]);
    expect(JSON.parse(String(appels[0]?.init.body)).flow_json).toBe(FLOW);
    expect(appels[1]?.init.method).toBe('DELETE');
  });
});

describe('les outils de Claude parlent aussi JSON', () => {
  const outil = (nom: string) => OUTILS.find((o) => o.nom === nom)!;
  const personne = { identityId: 'i1', email: 'a@b.c', nom: 'A' } as never;
  function monterOutils() {
    const f = monterFormulaires();
    return { ...f, deps: { formulaires: f.deps } as unknown as DepsMcp };
  }

  it('create_whatsapp_form avec flow_json crée le brouillon et rend ses sorties ; cta avec flow_json est refusé', async () => {
    const { deps, meta } = monterOutils();
    const r = await outil('create_whatsapp_form').executer(deps, T, { name: 'Agences', flow_json: FLOW }, personne) as { formulaire: { outputs: unknown } };
    expect(r.formulaire.outputs).toEqual([{ cle: 'region', libelle: 'Région' }, { cle: 'ville', libelle: 'Ville' }]);
    expect(meta.textes[0]?.texte).toBe(FLOW);
    await expect(outil('create_whatsapp_form').executer(deps, T, { name: 'X', flow_json: FLOW, cta: 'Go' }, personne)).rejects.toThrow(/cta/);
    await expect(outil('create_whatsapp_form').executer(deps, T, { name: 'X' }, personne)).rejects.toThrow(/screens ou flow_json/);
  });

  it('update_whatsapp_form avec flow_json seul remplace un brouillon écrit en JSON ; get_whatsapp_form rend le JSON sur demande', async () => {
    const { deps, meta } = monterOutils();
    const cree = await outil('create_whatsapp_form').executer(deps, T, { name: 'Agences', flow_json: FLOW }, personne) as { formulaire: { id: string } };
    const id = cree.formulaire.id;
    await outil('update_whatsapp_form').executer(deps, T, { form_id: id, flow_json: FLOW }, personne);
    expect(meta.appels.at(-1)).toBe(`updateDraftRaw ${id}`);
    await expect(outil('update_whatsapp_form').executer(deps, T, { form_id: id, name: 'Y', flow_json: FLOW }, personne)).rejects.toThrow(/ni name ni cta/);

    const lu = await outil('get_whatsapp_form').executer(deps, T, { form_id: id, with_flow_json: true }, null) as { formulaire: Record<string, unknown> };
    expect(lu.formulaire.flow_json).toBe(JSON.stringify(meta.jsonGarde, null, 2));
    expect(lu.formulaire.flow_json_editable).toBe(true);
    meta.jsonGarde = { version: '7.2', screens: [{ id: 'A', layout: { children: [{ type: 'Image', src: 'iVBORw0KGgoAAAANSUhEUg' }] } }] };
    const avecImage = await outil('get_whatsapp_form').executer(deps, T, { form_id: id, with_flow_json: true }, null) as { formulaire: { flow_json: string } };
    expect(avecImage.formulaire.flow_json).not.toContain('iVBORw0KGgo');
    expect(avecImage.formulaire.flow_json).toContain('image omise');
    const sans = await outil('get_whatsapp_form').executer(deps, T, { form_id: id }, null) as { formulaire: Record<string, unknown> };
    expect(sans.formulaire.flow_json).toBeUndefined();
  });
});
