import { describe, it, expect } from 'vitest';
import { OUTILS, outilsPour, type DepsMcp } from '../src/mcp/outils';
import type { DepsEnvoisAuOui } from '../src/mise-en-ligne/envois';
import { FlowJsonInvalidError } from '../src/meta/flows';
import { MetaApiError } from '../src/meta/errors';
import { envoisAuOuiInertes } from './routes-inertes';
import { CSM, T, monter } from './mise-en-ligne-fixtures';
import { FD, FP, IMAGE, brouillon, monterFormulaires } from './formulaire-faux';
import { LONGUEUR_MAX_FLOW_JSON_OUTIL } from '../src/mcp/outils-formulaires';

/**
 * LES OUTILS DES FORMULAIRES WHATSAPP (lot 1 du CSM virtuel, B10, livraison 7c) : lire les formulaires (jamais une image),
 * créer, remplacer, dupliquer et supprimer un brouillon directement, relire la liste chez Meta ; préparer la publication
 * et le retrait d'un formulaire publié, au oui d'un admin. Une image se pose dans la console, et un refus de Meta se dit.
 */
const outil = (nom: string) => OUTILS.find((o) => o.nom === nom)!;
const NOMS = [
  'list_whatsapp_forms', 'get_whatsapp_form', 'create_whatsapp_form', 'update_whatsapp_form', 'duplicate_whatsapp_form',
  'refresh_whatsapp_forms', 'publish_whatsapp_form', 'delete_whatsapp_form',
];

function monterOutils() {
  const f = monterFormulaires();
  const envois: DepsEnvoisAuOui = { ...envoisAuOuiInertes, formulaires: f.deps };
  const m = monter({ envois, offre: 'business' });
  const deps = { misesEnLigne: m.deps, formulaires: f.deps } as unknown as DepsMcp;
  return { ...f, deps };
}
type Bouton = { go_live: { bouton: string } };
/** Deux écrans écrits par Claude : une question rangée dans un champ existant, une liste, une question conditionnelle. */
const ECRANS = [
  {
    title: 'Vos infos',
    elements: [
      { kind: 'heading', text: 'Bonjour' },
      // Une cible qui n'est pas la clé que la question donnerait d'elle-même (« votre_prenom ») : le rangement se voit.
      { kind: 'field', label: 'Votre prénom', type: 'text', required: true, save_to: 'prenom' },
      { kind: 'field', label: 'Formule', type: 'radio', options: ['Solo', 'Famille'] },
      { kind: 'field', label: 'Enfants', type: 'number', visible_if: { field: 'Formule', op: 'eq', value: 'Famille' } },
    ],
  },
  { title: 'Accord', elements: [{ kind: 'field', label: 'Offres', type: 'optin' }] },
];

describe('les outils des formulaires WhatsApp (CSM, B10, livraison 7c)', () => {
  it('🔴 la liste montre chaque formulaire, ses champs et où chaque réponse s’écrit, les scénarios qui l’envoient, jamais une image', async () => {
    const { deps, flows } = monterOutils();
    flows.lignes.get(FD)!.screens![0]!.elements.push({ kind: 'image', src: IMAGE });
    flows.scenarios = ['Accueil'];
    const r = await outil('list_whatsapp_forms').executer(deps, T, {}, null) as { formulaires: Array<Record<string, unknown>> };
    expect(r.formulaires[0]).toEqual({
      id: FD, name: 'Inscription', status: 'DRAFT', cta: 'Envoyer mes réponses', built_here: true, updated_at: '2026-11-30T10:00:00.000Z',
      scenarios: ['Accueil'],
      fields: [
        { key: 'prenom', label: 'Prénom', type: 'text', required: true, save_to: 'first_name' },
        { key: 'formule', label: 'Formule', type: 'dropdown', required: false, save_to: 'formule' },
        { key: 'enfants', label: 'Enfants', type: 'number', required: false, save_to: 'enfants' },
        { key: 'offres', label: 'Offres', type: 'optin', required: false, save_to: 'whatsapp_optin' },
      ],
    });
    expect(JSON.stringify(r)).not.toContain(IMAGE);
  });

  it('🔴 un formulaire se lit dans la forme que la création accepte : la cible de chaque réponse, une condition par son libellé, une image par sa seule présence', async () => {
    const { deps, flows } = monterOutils();
    flows.lignes.get(FD)!.screens![1]!.elements.unshift({ kind: 'image', src: IMAGE });
    const r = await outil('get_whatsapp_form').executer(deps, T, { form_id: FD }, null) as { formulaire: Record<string, unknown> };
    expect(r.formulaire.screens).toEqual([
      {
        title: 'Vos infos',
        elements: [
          { kind: 'heading', text: 'Bienvenue' },
          { kind: 'field', label: 'Prénom', type: 'text', required: true, save_to: 'first_name' },
          { kind: 'field', label: 'Formule', type: 'dropdown', required: false, options: ['Solo', 'Famille'], save_to: 'formule' },
          { kind: 'field', label: 'Enfants', type: 'number', required: false, save_to: 'enfants', visible_if: { field: 'Formule', op: 'eq', value: 'Famille' } },
        ],
      },
      { title: 'Accord', cta: 'Valider', elements: [{ kind: 'image' }, { kind: 'field', label: 'Offres', type: 'optin', required: false, save_to: 'whatsapp_optin' }] },
    ]);
    expect(r.formulaire).toMatchObject({ outputs_read_at: 'here', outputs: expect.arrayContaining([{ key: 'prenom', label: 'Prénom', saved_in: 'first_name' }]) });
    expect(JSON.stringify(r)).not.toContain(IMAGE);
    await expect(outil('get_whatsapp_form').executer(deps, 't2', { form_id: FD }, null)).rejects.toMatchObject({ code: 'not_found' });
    // Un identifiant de formulaire est celui de Meta, des chiffres : tout autre se refuse avant toute lecture.
    for (const form_id of ['abc', `${FD}x`, '']) {
      await expect(outil('get_whatsapp_form').executer(deps, T, { form_id }, null), form_id).rejects.toMatchObject({ code: 'invalid_args' });
    }
  });

  it('ajouté à WhatsApp après coup, il se lit par son identifiant de Meta, celui du bouton d’un modèle, scénarios compris (2026-12-24)', async () => {
    const { deps, flows } = monterOutils();
    const SITE = `site_${'a'.repeat(32)}`;
    flows.lignes.set(SITE, brouillon({ id: SITE, status: 'PUBLISHED', ref: 'ref-site', metaId: '7777777777777777' }));
    flows.scenarios = ['Accueil'];
    for (const form_id of [SITE, '7777777777777777']) {
      const r = await outil('get_whatsapp_form').executer(deps, T, { form_id }, null) as { formulaire: Record<string, unknown> };
      expect(r.formulaire, form_id).toMatchObject({ id: SITE, scenarios: ['Accueil'] });
    }
  });

  it('un formulaire construit dans WhatsApp Manager : aucun écran connu, ce qu’il renvoie se lit chez Meta', async () => {
    const { deps, flows, meta } = monterOutils();
    flows.lignes.set('3333333333333333', brouillon({ id: '3333333333333333', ref: null, screens: null, fields: [], mapping: null }));
    const r = await outil('get_whatsapp_form').executer(deps, T, { form_id: '3333333333333333' }, null) as { formulaire: Record<string, unknown> };
    expect(r.formulaire).toMatchObject({ screens: null, built_here: false, outputs_read_at: 'meta', outputs: [{ key: 'avis', label: 'Votre avis', saved_in: null }] });
    expect(meta.appels).toEqual(['sorties 3333333333333333']);
  });

  it('🔴 la création : un brouillon chez Meta, ses réponses rangées comme l’écrit Claude (save_to, visible_if)', async () => {
    const { deps, flows, meta } = monterOutils();
    const r = await outil('create_whatsapp_form').executer(deps, T, { name: 'Devis', screens: ECRANS, cta: 'Envoyer' }, CSM) as { formulaire: { id: string } };
    expect(meta.appels).toEqual(['create Devis']);
    const cree = flows.lignes.get(r.formulaire.id)!;
    expect(cree.mapping).toEqual({ votre_prenom: 'prenom', formule: 'formule', enfants: 'enfants', offres: 'whatsapp_optin' });
    expect(cree).toMatchObject({ name: 'Devis', status: 'DRAFT', cta: 'Envoyer' });
    expect(cree.screens![0]!.elements[3]).toMatchObject({ key: 'enfants', visibleIf: { fieldKey: 'formule', op: 'eq', value: 'Famille' } });
    // Un titre coupé à 30 caractères ne garde jamais une moitié de caractère (la ligne s'enregistre en jsonb).
    const e = String.fromCodePoint(0x1f600);
    const long = await outil('create_whatsapp_form').executer(deps, T, { name: 'Long', screens: [{ ...ECRANS[1], title: `${'a'.repeat(29)}${e}b` }] }, CSM) as { formulaire: { id: string } };
    expect(flows.lignes.get(long.formulaire.id)!.screens![0]!.title).toBe('a'.repeat(29));
  });

  it('🔴 une sortie de modèle : une clé inconnue à n’importe quelle profondeur est refusée, une image aussi (la console), rien n’est créé', async () => {
    const { deps, meta } = monterOutils();
    const avec = (element: Record<string, unknown>) => [{ elements: [{ kind: 'field', label: 'Nom', type: 'text' }, element] }];
    for (const screens of [
      avec({ kind: 'field', label: 'Mail', type: 'email', saveTo: 'email' }),
      avec({ kind: 'field', label: 'Ville', type: 'text', visible_if: { field: 'Nom', op: 'eq', value: 'x', valeur: 'y' } }),
      [{ elements: [{ kind: 'field', label: 'Nom', type: 'text' }], couleur: 'bleu' }],
    ]) {
      await expect(outil('create_whatsapp_form').executer(deps, T, { name: 'X', screens }, CSM), JSON.stringify(screens))
        .rejects.toMatchObject({ code: 'invalid_args', message: expect.stringContaining('clé inconnue') });
    }
    await expect(outil('create_whatsapp_form').executer(deps, T, { name: 'X', screens: avec({ kind: 'image', src: IMAGE }) }, CSM))
      .rejects.toMatchObject({ code: 'invalid_args', message: expect.stringContaining('console'), precisions: { action: expect.stringContaining('/flows') } });
    expect(meta.appels).toEqual([]);
  });

  it('🔴 la cible d’une réponse existe : un champ de base ou un champ de l’espace, jamais une clé inventée ; rien n’est créé sinon', async () => {
    const { deps, meta, flows } = monterOutils();
    const avec = (save_to: string) => [{ elements: [{ kind: 'field', label: 'Téléphone pro', type: 'phone', save_to }] }];
    await expect(outil('create_whatsapp_form').executer(deps, T, { name: 'X', screens: avec('telephone_pro') }, CSM))
      .rejects.toMatchObject({ code: 'invalid_args', message: expect.stringContaining('telephone_pro') });
    expect(meta.appels).toEqual([]);
    // Un champ de base, ou un champ de l'espace (list_fields), passe.
    for (const cible of ['email', 'nom_de_famille']) {
      await outil('create_whatsapp_form').executer(deps, T, { name: `Y ${cible}`, screens: avec(cible) }, CSM);
    }
    const champs = deps.formulaires.champs;
    deps.formulaires.champs = { list: async () => [...(await champs.list(T)), { key: 'telephone_pro', label: 'Téléphone pro', type: 'text' }] };
    await outil('create_whatsapp_form').executer(deps, T, { name: 'Z', screens: avec('telephone_pro') }, CSM);
    expect(meta.appels).toHaveLength(3);
    expect(flows.lignes.size).toBe(5);
  });

  it('🔴 un écran ou un élément qui n’est pas un objet se refuse, sans panne', async () => {
    const { deps, meta } = monterOutils();
    for (const screens of [[null], [{ elements: [null] }], [{ elements: ['Nom'] }]]) {
      await expect(outil('create_whatsapp_form').executer(deps, T, { name: 'X', screens }, CSM), JSON.stringify(screens)).rejects.toMatchObject({ code: 'invalid_args' });
    }
    expect(meta.appels).toEqual([]);
  });

  it('🔴 un jeton refusé par Meta se dit à part : un conflit, pas une erreur d’arguments', async () => {
    const { deps, meta } = monterOutils();
    meta.refus = new MetaApiError(401, { message: 'Error validating access token', code: 190 } as never);
    await expect(outil('create_whatsapp_form').executer(deps, T, { name: 'Devis', screens: ECRANS }, CSM))
      .rejects.toMatchObject({ code: 'conflict', message: expect.stringContaining('reconnecter') });
  });

  it('🔴 un refus de Meta se dit tel quel, sans panne ni ligne locale', async () => {
    const { deps, flows, meta } = monterOutils();
    meta.refus = new FlowJsonInvalidError(['Label too long']);
    await expect(outil('create_whatsapp_form').executer(deps, T, { name: 'Devis', screens: ECRANS }, CSM))
      .rejects.toMatchObject({ code: 'invalid_args', message: expect.stringContaining('Label too long'), precisions: { cause: 'meta_rejected' } });
    expect(flows.lignes.size).toBe(2);
    // Une longue réponse de Meta se coupe sans moitié de caractère : elle entre en base quand le oui la note.
    meta.refus = new FlowJsonInvalidError([`${'x'.repeat(372)}${String.fromCodePoint(0x1f600)}y`]);
    const refus = await outil('create_whatsapp_form').executer(deps, T, { name: 'Devis', screens: ECRANS }, CSM).catch((e: Error) => e);
    expect((refus as Error).message).not.toMatch(/\p{Cs}/u);
    expect((refus as Error).message).toContain('x'.repeat(372));
  });

  it('🔴 le remplacement d’un brouillon : tout ce qui est donné remplace ce qui était, chez Meta puis ici', async () => {
    const { deps, flows, meta } = monterOutils();
    await outil('update_whatsapp_form').executer(deps, T, { form_id: FD, name: 'Inscription 2', screens: ECRANS }, CSM);
    expect(meta.appels).toEqual([`updateDraft ${FD}`]);
    expect(flows.lignes.get(FD)).toMatchObject({ name: 'Inscription 2', cta: null, ref: 'ref-1', mapping: { votre_prenom: 'prenom' } });
  });

  it('🔴 un formulaire publié ne se remplace pas (on le duplique), un brouillon qui porte une image se remplace dans la console', async () => {
    const { deps, flows, meta } = monterOutils();
    await expect(outil('update_whatsapp_form').executer(deps, T, { form_id: FP, name: 'Avis', screens: ECRANS }, CSM))
      .rejects.toMatchObject({ code: 'conflict', message: expect.stringContaining('Dupliquer') });
    flows.lignes.get(FD)!.screens![0]!.elements.push({ kind: 'image', src: IMAGE });
    await expect(outil('update_whatsapp_form').executer(deps, T, { form_id: FD, name: 'Inscription', screens: ECRANS }, CSM))
      .rejects.toMatchObject({ code: 'conflict', precisions: { action: expect.stringContaining('/flows') } });
    expect(meta.appels).toEqual([]);
    expect(flows.lignes.get(FD)!.screens![0]!.elements.at(-1)).toEqual({ kind: 'image', src: IMAGE });
  });

  it('la duplication fait un brouillon « (copie) », la relecture de la liste aligne et importe', async () => {
    const { deps, flows, meta } = monterOutils();
    const d = await outil('duplicate_whatsapp_form').executer(deps, T, { form_id: FP }, CSM) as { formulaire: { id: string; name: string; status: string } };
    expect(d.formulaire).toMatchObject({ name: 'Avis (copie)', status: 'DRAFT' });
    expect(flows.lignes.get(d.formulaire.id)!.ref).not.toBe('ref-2');
    meta.distants = [{ id: FD, name: 'Inscription', status: 'PUBLISHED' }, { id: '4444444444444444', name: 'Externe', status: 'DRAFT' }];
    expect(await outil('refresh_whatsapp_forms').executer(deps, T, {}, CSM)).toEqual({ importes: 1, majs: 1, ignores: 0, absents: 2 });
  });

  it('🔴 la publication se prépare, rien n’est publié avant le clic', async () => {
    const { deps, flows, meta } = monterOutils();
    const r = await outil('publish_whatsapp_form').executer(deps, T, { form_id: FD }, CSM) as Bouton;
    expect(r.go_live.bouton).toBe('Publier le formulaire');
    expect(meta.appels).toEqual([]);
    expect(flows.lignes.get(FD)!.status).toBe('DRAFT');
  });

  it('🔴 un brouillon se supprime directement, avec les scénarios dont le bloc le désignait ; un formulaire publié se retire au oui', async () => {
    const { deps, flows, meta } = monterOutils();
    flows.scenarios = ['Accueil'];
    const r = await outil('delete_whatsapp_form').executer(deps, T, { form_id: FD }, CSM);
    expect(r).toEqual({ form_id: FD, supprime: true, scenarios: ['Accueil'] });
    expect(meta.appels).toEqual([`delete ${FD}`]);
    const p = await outil('delete_whatsapp_form').executer(deps, T, { form_id: FP }, CSM) as Bouton;
    expect(p.go_live.bouton).toBe('Retirer le formulaire');
    expect(meta.appels).toEqual([`delete ${FD}`]);
    expect(flows.lignes.has(FP)).toBe(true);
  });

  it('🔴 un brouillon publié entre la lecture de l’outil et la suppression ne se déprécie pas sans le oui', async () => {
    const { deps, flows, meta } = monterOutils();
    const lire = flows.getById.bind(flows);
    let n = 0;
    flows.getById = async (id: string, t: string) => {
      const l = await lire(id, t);
      // La 2e lecture (celle de la suppression) trouve le brouillon publié dans la console entre-temps.
      if (++n === 2 && l) l.status = 'PUBLISHED';
      return l;
    };
    await expect(outil('delete_whatsapp_form').executer(deps, T, { form_id: FD }, CSM))
      .rejects.toMatchObject({ code: 'conflict', message: expect.stringContaining('oui') });
    expect(meta.appels).toEqual([]);
    expect(flows.lignes.has(FD)).toBe(true);
  });

  it('🔴 la vérification de l’agent de Meta en panne : une indisponibilité, rien n’est supprimé', async () => {
    const { deps, flows, meta, mba } = monterOutils();
    mba.panne = true;
    await expect(outil('delete_whatsapp_form').executer(deps, T, { form_id: FD }, CSM)).rejects.toMatchObject({ code: 'unavailable' });
    expect(meta.appels).toEqual([]);
    expect(flows.lignes.has(FD)).toBe(true);
  });

  it('🔴 un brouillon qu’un message interactif de l’agent de Meta ouvre ne se supprime pas, et le refus le nomme', async () => {
    const { deps, flows, meta, mba } = monterOutils();
    mba.messages = ['Prise de rendez-vous'];
    await expect(outil('delete_whatsapp_form').executer(deps, T, { form_id: FD }, CSM))
      .rejects.toMatchObject({ code: 'conflict', message: expect.stringContaining('Prise de rendez-vous') });
    expect(meta.appels).toEqual([]);
    expect(flows.lignes.has(FD)).toBe(true);
  });

  it('🔴 les écritures sont réservées à une personne ; les lectures, comme celles des scénarios, non', async () => {
    const cle = outilsPour({ scopes: ['mcp:read', 'mcp:write'], personne: null }).map((o) => o.nom);
    const { deps, flows, meta } = monterOutils();
    for (const n of NOMS) {
      const lecture = n === 'list_whatsapp_forms' || n === 'get_whatsapp_form';
      expect(cle.includes(n), n).toBe(lecture);
      if (lecture) continue;
      await expect(outil(n).executer(deps, T, { form_id: FD, name: 'X', screens: ECRANS }, null), n).rejects.toMatchObject({ code: 'forbidden' });
    }
    expect(meta.appels).toEqual([]);
    expect(flows.appels).toEqual([]);
  });
});


describe('flow_json par la conversation (lot « parité du lot 1 », point 5)', () => {
  it('🔴 au-delà de la longueur annoncée, refusé avec la raison et le chemin de la console, avant tout appel chez Meta', async () => {
    const { deps, meta } = monterOutils();
    for (const nom of ['create_whatsapp_form', 'update_whatsapp_form']) {
      expect((outil(nom).entree.properties as Record<string, { maxLength?: number }>).flow_json?.maxLength, nom).toBe(LONGUEUR_MAX_FLOW_JSON_OUTIL);
    }
    const long = JSON.stringify({ version: '7.2', screens: [{ id: 'A', data: { x: 'y'.repeat(LONGUEUR_MAX_FLOW_JSON_OUTIL) } }] });
    await expect(outil('create_whatsapp_form').executer(deps, T, { name: 'Gros', flow_json: long }, CSM)).rejects.toThrow(/console/);
    await expect(outil('update_whatsapp_form').executer(deps, T, { form_id: FD, flow_json: long }, CSM)).rejects.toThrow(/console/);
    expect(meta.appels).toEqual([]);
  });
});
