import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { creerScenario, lireScenario, remplacerScenario, renommerScenario, supprimerScenario } from '../src/workflow/scenarios-api';
import type { WorkflowGraph } from '../src/workflow/graph';
import {
  AGENT, APPEL, BOITE, FORMULAIRE_BROUILLON, FORMULAIRE_PUBLIE, MODELE_EMAIL, TENANT, depsScenarios as deps, recette, tpl,
} from './aide/scenarios-api';
import type { TemplateSummary } from '../src/meta/templates';

/**
 * LE SERVICE DE LA CRÉATION DE SCÉNARIOS : ce que la route REST et l'outil MCP appellent, et rien d'autre. Ses
 * dépendances sont simulées ; le SQL du magasin est prouvé en intégration (`tests/integration/workflow-scenarios-api`).
 */
describe('creerScenario', () => {
  it('compile, publie, et rend la recette relue, son empreinte et son ouverture', async () => {
    const { d, store, journal } = deps();
    const r = await creerScenario(d, TENANT, recette(), 'api');
    if (!r.ok) throw new Error(r.message);
    expect(r.valeur).toMatchObject({ nom: 'Relance', origine: 'api', ouverture: 'whatsapp_template' });
    expect(r.valeur.entreeCode).toMatch(/^nod_t1_/);
    expect(r.valeur.recette?.entree).toMatchObject({ template: { nom: 'relance', variables: { 1: { champ: 'prenom' } } } });
    const graphe = store.creerPublieParApi.mock.calls[0]![2];
    expect(graphe.nodes.every((n) => typeof n.data.code === 'string')).toBe(true);
    expect(journal).toHaveBeenCalledWith(TENANT, 'workflow.published', r.valeur.id, expect.objectContaining({ origine: 'api' }), { userId: null, acces: null });
  });

  it('🔴 hors offre : 402, avant toute lecture chez Meta', async () => {
    const { d, templates, store } = deps({ offres: { offreDe: async () => ({ droits: { fonctions: new Set() } }) as never } });
    const r = await creerScenario(d, TENANT, recette(), 'api');
    expect(r).toMatchObject({ ok: false, statut: 402, code: 'plan_feature_unavailable' });
    expect(templates).not.toHaveBeenCalled();
    expect(store.creerPublieParApi).not.toHaveBeenCalled();
  });

  it('un template approuvé en fr et en revue en en : jugé par langue', async () => {
    const { d } = deps();
    const en = recette({ template: { nom: 'relance', langue: 'en' }, boutons: [{ texte: 'Yes', suite: { humain: {} } }, { texte: 'No', suite: { humain: {} } }] });
    expect(await creerScenario(d, TENANT, en, 'api')).toMatchObject({ ok: false, statut: 422, code: 'template_not_approved' });
    expect((await creerScenario(d, TENANT, recette(), 'api')).ok).toBe(true);
  });

  it('🔴 un template carrousel est refusé : ses réponses rapides vivent dans ses cartes, qu’une recette ne relie pas', async () => {
    const carrousel = { ...tpl('vitrine', 'fr', 'APPROVED'), isCarousel: true } as TemplateSummary;
    const { d } = deps({ templates: async () => [carrousel] });
    const r = await creerScenario(d, TENANT, recette({ template: { nom: 'vitrine', langue: 'fr' } }), 'api');
    expect(r).toMatchObject({ ok: false, statut: 422, code: 'unsendable_target' });
    expect(!r.ok && r.message).toMatch(/carrousel/);
  });

  it('🔴 la vérification des fichiers est bornée : une place de téléchargement par fichier, et un délai total', async () => {
    const deuxFichiers = recette({
      message: { texte: 'a', fichier: { url: 'https://exemple.fr/1.pdf' } },
      suite: { message: { texte: 'b', fichier: { url: 'https://exemple.fr/2.pdf' } } },
    });
    // Toutes les places de la copie prises : refus lisible, aucun téléchargement.
    let telecharges = 0;
    const plein = deps({ verifierFichier: async () => { telecharges += 1; return { type: 'document' }; }, places: { prendre: () => null } });
    expect(await creerScenario(plein.d, TENANT, deuxFichiers, 'api')).toMatchObject({ ok: false, code: 'file_refused' });
    expect(telecharges).toBe(0);
    // Chaque place prise est rendue, même quand le fichier est refusé.
    let prises = 0;
    let rendues = 0;
    const places = { prendre: () => { prises += 1; return () => { rendues += 1; }; } };
    const refuse = deps({ verifierFichier: async () => ({ refus: 'HTTP 404' }), places });
    await creerScenario(refuse.d, TENANT, deuxFichiers, 'api');
    expect([prises, rendues]).toEqual([1, 1]);
    // Au-delà du délai total, le fichier suivant n'est plus vérifié : l'appel est refusé au lieu de traîner.
    let t = 0;
    const lent = deps({ maintenant: () => t, verifierFichier: async () => { t += 70_000; return { type: 'document' }; } });
    const r = await creerScenario(lent.d, TENANT, deuxFichiers, 'api');
    expect(r).toMatchObject({ ok: false, code: 'file_refused' });
    expect(!r.ok && r.message).toMatch(/trop long/);
  });

  it('un fichier refusé : 422 `file_refused`, avec l’adresse et la raison', async () => {
    const { d, store } = deps({ verifierFichier: async () => ({ refus: 'le serveur du fichier a répondu HTTP 404' }) });
    const r = await creerScenario(d, TENANT, recette({ message: { texte: 'Bonjour', fichier: { url: 'https://exemple.fr/a.pdf' } } }), 'api');
    expect(r).toMatchObject({ ok: false, statut: 422, code: 'file_refused', details: { url: 'https://exemple.fr/a.pdf' } });
    expect(store.creerPublieParApi).not.toHaveBeenCalled();
  });

  describe('le PDF choisi dans un bloc template (`document`)', () => {
    const PDF = 'https://api.messagingme.app/m/01j7zq8h3m4n5p6q7r8s9t0v2x.pdf';
    const devis = (headerFormat: string | null) =>
      ({ ...tpl('proposition', 'fr', 'APPROVED'), body: 'Votre proposition', headerFormat, headerMediaUrl: 'https://exemple.fr/exemple' }) as TemplateSummary;
    const envoi = (url = PDF) => recette({ template: { nom: 'proposition', langue: 'fr', document: { url } } });
    const avec = (enTete: string | null, over: Parameters<typeof deps>[0] = {}) =>
      deps({ templates: async () => [devis(enTete)], indices: { listerParEspace: async () => [] }, ...over });

    it('🔴 il s’écrit dans le bloc, celui que l’envoi lit, et la relecture le rend', async () => {
      const { d, store } = avec('DOCUMENT');
      const r = await creerScenario(d, TENANT, envoi(), 'api');
      if (!r.ok) throw new Error(r.message);
      expect(store.creerPublieParApi.mock.calls[0]![2].nodes[0]!.data).toMatchObject({ templateName: 'proposition', documentUrl: PDF });
      expect(r.valeur.recette?.entree).toEqual({ template: { nom: 'proposition', langue: 'fr', document: { url: PDF } } });
    });

    it('🔴 un template qui n’enverrait pas ce PDF le refuse à l’écriture, avec sa raison', async () => {
      const indice = (source: unknown) => ({ indices: { listerParEspace: async () => [{ name: 'proposition', language: 'fr', position: 0, source }] as never } });
      const refus: Array<[ReturnType<typeof deps>, RegExp]> = [
        [avec(null), /en-tête n’est pas un document/],
        [avec('IMAGE'), /en-tête n’est pas un document/],
        [avec('DOCUMENT', indice({ type: 'field', key: 'devis_pdf' })), /document de sa fiche \(champ « devis_pdf »\)/],
        [avec('DOCUMENT', indice({ type: 'variable', key: 'document' })), /document de chaque destinataire/],
      ];
      for (const [{ d, store }, raison] of refus) {
        const r = await creerScenario(d, TENANT, envoi(), 'api');
        expect(r).toMatchObject({ ok: false, code: 'invalid_body' });
        expect(!r.ok && r.message).toMatch(raison);
        expect(store.creerPublieParApi).not.toHaveBeenCalled();
      }
    });

    it('🔴 un fichier qui n’est pas un PDF est refusé là, mais reste permis dans un message', async () => {
      const image = { verifierFichier: async () => ({ type: 'image' as const }) };
      const { d } = avec('DOCUMENT', image);
      expect(await creerScenario(d, TENANT, envoi(), 'api')).toMatchObject({ ok: false, code: 'file_refused', details: { url: PDF } });
      const message = recette({ message: { texte: 'Voici', fichier: { url: PDF } } });
      expect((await creerScenario(deps(image).d, TENANT, message, 'api')).ok).toBe(true);
    });

    it('🔴 changer le seul PDF garde le bloc, son id et son code : un parcours en cours l’attend', async () => {
      const { d, store } = avec('DOCUMENT');
      const r = await creerScenario(d, TENANT, envoi(), 'api');
      if (!r.ok) throw new Error(r.message);
      const bloc = () => { const n = store.lignes.get(r.valeur.id)!.graph.nodes[0]!; return { id: n.id, code: n.data.code, pdf: n.data.documentUrl }; };
      const avant = bloc();
      const nouveau = 'https://api.messagingme.app/m/01j7zq8h3m4n5p6q7r8s9t0v3y.pdf';
      expect((await remplacerScenario(d, TENANT, r.valeur.id, envoi(nouveau), r.valeur.empreinte ?? undefined, 'api')).ok).toBe(true);
      expect(bloc()).toEqual({ ...avant, pdf: nouveau });
    });

    it('une adresse sans .pdf est refusée avant tout téléchargement : l’envoi la lirait comme une image', async () => {
      const verifierFichier = vi.fn(async () => ({ type: 'document' as const }));
      const { d } = avec('DOCUMENT', { verifierFichier });
      const r = await creerScenario(d, TENANT, envoi('https://exemple.fr/telecharger?id=12'), 'api');
      expect(r).toMatchObject({ ok: false, code: 'file_refused' });
      expect(!r.ok && r.message).toMatch(/\.pdf/);
      expect(verifierFichier).not.toHaveBeenCalled();
    });
  });

  it('ce que l’envoi refuserait est refusé à l’écriture : une entrée qui n’envoie rien et ne passe pas la main', async () => {
    const { d, store } = deps();
    expect(await creerScenario(d, TENANT, recette({ action: [{ etiquette: 'vu' }] }), 'api')).toMatchObject({ ok: false, statut: 422, code: 'unsendable_target' });
    expect(store.creerPublieParApi).not.toHaveBeenCalled();
  });

  it('🔴 un scénario qui échoue pour une AUTRE raison que « rien ne part » reste refusé, même s’il passe la main quelque part', async () => {
    const { d, store } = deps();
    // Une attente avant le modèle : il ne partirait pas au lancement ; son bouton « humain » ne le rend pas recevable.
    const r = await creerScenario(d, TENANT, recette({
      attente: { valeur: 2, unite: 'hours' },
      suite: { template: { nom: 'relance', langue: 'fr' }, boutons: [{ texte: 'Oui', suite: { humain: {} } }, { texte: 'Non', suite: { humain: {} } }] },
    }), 'api');
    expect(r).toMatchObject({ ok: false, statut: 422, code: 'unsendable_target' });
    expect(!r.ok && r.message).toMatch(/attente/);
    expect(store.creerPublieParApi).not.toHaveBeenCalled();
  });

  it('une attente avant le passage de main est refusée, comme une attente avant un envoi (la description le dit)', async () => {
    const { d, store } = deps();
    const r = await creerScenario(d, TENANT, recette({ attente: { valeur: 1, unite: 'hours' }, suite: { humain: {} } }), 'api');
    expect(r).toMatchObject({ ok: false, statut: 422, code: 'unsendable_target' });
    expect(store.creerPublieParApi).not.toHaveBeenCalled();
  });

  it('🔴 un scénario de passage de main s’écrit, son ouverture nulle : « Envoyer au MBA » ou l’équipe, seuls ou après des actions (lot « parité du lot 1 », point 7)', async () => {
    for (const entree of [{ vers_mba: {} }, { humain: {} }, { action: [{ etiquette: 'vu' }], suite: { vers_mba: {} } }]) {
      const { d, store } = deps();
      const r = await creerScenario(d, TENANT, recette(entree), 'api');
      if (!r.ok) throw new Error(`${JSON.stringify(entree)} : ${r.message}`);
      expect(r.valeur, JSON.stringify(entree)).toMatchObject({ publie: true, ouverture: null, recette: { entree } });
      expect(store.creerPublieParApi).toHaveBeenCalledTimes(1);
    }
  });

  it('un nom déjà pris : 409 avec l’id du scénario existant', async () => {
    const { d } = deps();
    const a = await creerScenario(d, TENANT, recette(), 'api');
    const b = await creerScenario(d, TENANT, { ...recette(), nom: ' relance ' }, 'api');
    expect(b).toMatchObject({ ok: false, statut: 409, code: 'scenario_name_taken', details: { id: a.ok && a.valeur.id } });
  });

  it('une recette mal formée : 400 avec le chemin', async () => {
    const { d } = deps();
    expect(await creerScenario(d, TENANT, { nom: 'x', entree: {} }, 'api')).toMatchObject({ ok: false, statut: 400, code: 'invalid_body', details: { chemin: 'entree' } });
  });
});

describe('remplacerScenario', () => {
  async function cree() {
    const x = deps();
    const r = await creerScenario(x.d, TENANT, recette(), 'api');
    if (!r.ok) throw new Error(r.message);
    return { ...x, vue: r.valeur };
  }
  const autre = recette({
    template: { nom: 'relance', langue: 'fr' },
    boutons: [{ texte: 'Oui', suite: { agent: { agent_id: AGENT } } }, { texte: 'Non', suite: { message: { texte: 'Dommage !' } } }],
  });

  it('sans empreinte : 428', async () => {
    const { d, vue } = await cree();
    expect(await remplacerScenario(d, TENANT, vue.id, autre, undefined, 'api')).toMatchObject({ ok: false, statut: 428, code: 'precondition_required' });
  });

  it('🔴 garde l’id du bloc où un contact attend, et publie la nouvelle version', async () => {
    const { d, store, vue } = await cree();
    const avant = store.lignes.get(vue.id)!.graph;
    const r = await remplacerScenario(d, TENANT, vue.id, autre, vue.empreinte ?? undefined, 'api');
    if (!r.ok) throw new Error(r.message);
    const apres = store.lignes.get(vue.id)!.graph;
    expect(apres.nodes[0]!.id).toBe(avant.nodes[0]!.id);
    expect(apres.nodes[0]!.data.code).toBe(avant.nodes[0]!.data.code);
    expect(apres.nodes.some((n) => n.data.body === 'Dommage !')).toBe(true);
    expect(r.valeur.empreinte).not.toBe(vue.empreinte);
  });

  it('une empreinte périmée : 409 `scenario_changed`', async () => {
    const { d, vue } = await cree();
    const r1 = await remplacerScenario(d, TENANT, vue.id, autre, vue.empreinte ?? undefined, 'api');
    expect(r1.ok).toBe(true);
    expect(await remplacerScenario(d, TENANT, vue.id, recette(), vue.empreinte ?? undefined, 'api')).toMatchObject({ ok: false, statut: 409, code: 'scenario_changed' });
  });

  it('un scénario de la console : 409, intouchable', async () => {
    const { d, store, vue } = await cree();
    store.lignes.set(vue.id, { ...store.lignes.get(vue.id)!, origine: 'console' });
    expect(await remplacerScenario(d, TENANT, vue.id, autre, vue.empreinte ?? undefined, 'api')).toMatchObject({ ok: false, statut: 409, code: 'scenario_managed_in_console' });
  });

  it('un brouillon de la console qui décrit autre chose : 409 ; un brouillon qui n’a bougé que des blocs : accepté', async () => {
    const { d, store, vue } = await cree();
    const l = store.lignes.get(vue.id)!;
    const deplace: WorkflowGraph = { ...l.graph, nodes: l.graph.nodes.map((n) => ({ ...n, position: { x: n.position.x + 50, y: n.position.y } })) };
    store.lignes.set(vue.id, { ...l, draftGraph: deplace });
    expect((await remplacerScenario(d, TENANT, vue.id, autre, vue.empreinte ?? undefined, 'api')).ok).toBe(true);
    const l2 = store.lignes.get(vue.id)!;
    const lu = await lireScenario(d, TENANT, vue.id);
    if (!lu.ok) throw new Error(lu.message);
    const change: WorkflowGraph = { ...l2.graph, nodes: l2.graph.nodes.map((n) => (n.data.body === 'Dommage !' ? { ...n, data: { ...n.data, body: 'Tant pis' } } : n)) };
    store.lignes.set(vue.id, { ...l2, draftGraph: change });
    expect(await remplacerScenario(d, TENANT, vue.id, recette(), lu.valeur.empreinte ?? undefined, 'api')).toMatchObject({ ok: false, statut: 409, code: 'scenario_changed' });
  });

  it('un scénario inconnu, ou d’un autre espace : 404', async () => {
    const { d, vue } = await cree();
    expect(await remplacerScenario(d, 'autre-espace', vue.id, autre, vue.empreinte ?? undefined, 'api')).toMatchObject({ ok: false, statut: 404, code: 'scenario_not_found' });
  });
});

describe('lireScenario et supprimerScenario', () => {
  it('lit par uuid ou par code scn_', async () => {
    const { d } = deps();
    const c = await creerScenario(d, TENANT, recette(), 'mcp');
    if (!c.ok) throw new Error(c.message);
    const parCode = await lireScenario(d, TENANT, c.valeur.code);
    expect(parCode.ok && parCode.valeur.empreinte).toBe(c.valeur.empreinte);
  });

  it('la suppression traduit chaque issue du magasin, et se journalise', async () => {
    const { d, store, journal } = deps();
    const c = await creerScenario(d, TENANT, recette(), 'api');
    if (!c.ok) throw new Error(c.message);
    expect(await supprimerScenario(d, TENANT, 'inconnu', 'api')).toMatchObject({ ok: false, statut: 404, code: 'scenario_not_found' });
    store.supprimerParApi.mockResolvedValueOnce({ utilise: ['l’automation « Bienvenue »'] } as never);
    const r = await supprimerScenario(d, TENANT, c.valeur.id, 'api');
    expect(r).toMatchObject({ ok: false, statut: 409, code: 'scenario_in_use' });
    expect(!r.ok && r.message).toContain('Bienvenue');
    store.supprimerParApi.mockResolvedValueOnce('console' as never);
    expect(await supprimerScenario(d, TENANT, c.valeur.id, 'api')).toMatchObject({ ok: false, statut: 409, code: 'scenario_managed_in_console' });
    expect(await supprimerScenario(d, TENANT, c.valeur.code, 'mcp', { userId: 'u1', acces: 'oauth:o1' })).toMatchObject({ ok: true });
    expect(store.supprimerParApi).toHaveBeenLastCalledWith(c.valeur.id, TENANT);
    expect(journal).toHaveBeenLastCalledWith(TENANT, 'workflow.deleted', c.valeur.id, { origine: 'mcp' }, { userId: 'u1', acces: 'oauth:o1' });
  });
});

/**
 * RENOMMER (lot « parité du lot 1 », point 4) : le nom seul, de tout scénario du Builder, celui de la console compris et en
 * ligne, comme le crayon de la console ; la règle d'unicité des écritures de l'API ; l'ancien nom au journal.
 */
describe('renommerScenario', () => {
  it('🔴 un scénario de la console, en ligne : renommé, son graphe et son code intacts, l’ancien nom au journal', async () => {
    const { d, store, journal } = deps();
    const c = await creerScenario(d, TENANT, recette(), 'api');
    if (!c.ok) throw new Error(c.message);
    const avant = store.lignes.get(c.valeur.id)!;
    store.lignes.set(c.valeur.id, { ...avant, origine: 'console' });
    const r = await renommerScenario(d, TENANT, c.valeur.code, '  Relance de mars  ', 'mcp', { userId: 'u1', acces: null });
    expect(r).toEqual({ ok: true, valeur: { id: c.valeur.id, code: c.valeur.code, nom: 'Relance de mars', ancienNom: 'Relance' } });
    const apres = store.lignes.get(c.valeur.id)!;
    expect([apres.name, apres.code, apres.graph, apres.draftGraph]).toEqual(['Relance de mars', avant.code, avant.graph, avant.draftGraph]);
    expect(journal).toHaveBeenLastCalledWith(TENANT, 'workflow.renomme', c.valeur.id, { origine: 'mcp', ancien: 'Relance', nom: 'Relance de mars' }, { userId: 'u1', acces: null });
  });

  it('🔴 un nom déjà pris par un autre scénario (casse ignorée) : 409 avec son identifiant ; le sien, à la casse près, passe', async () => {
    const { d } = deps();
    const a = await creerScenario(d, TENANT, recette(), 'api');
    const b = await creerScenario(d, TENANT, { ...recette(), nom: 'Bienvenue' }, 'api');
    if (!a.ok || !b.ok) throw new Error('création');
    expect(await renommerScenario(d, TENANT, b.valeur.id, 'RELANCE', 'mcp')).toMatchObject({ ok: false, statut: 409, code: 'scenario_name_taken', details: { id: a.valeur.id } });
    expect(await renommerScenario(d, TENANT, a.valeur.id, 'RELANCE', 'mcp')).toMatchObject({ ok: true, valeur: { nom: 'RELANCE', ancienNom: 'Relance' } });
  });

  it('un nom vide ou trop long : refusé avant toute écriture ; un scénario d’ailleurs ou inconnu : introuvable', async () => {
    const { d, store } = deps();
    const c = await creerScenario(d, TENANT, recette(), 'api');
    if (!c.ok) throw new Error(c.message);
    for (const nom of ['   ', 'x'.repeat(121), 42]) {
      expect(await renommerScenario(d, TENANT, c.valeur.id, nom, 'mcp'), String(nom)).toMatchObject({ ok: false, code: 'invalid_body', details: { chemin: 'nom' } });
    }
    expect(store.renommerParApi).not.toHaveBeenCalled();
    expect(await renommerScenario(d, TENANT, 'scn_inconnu', 'Autre', 'mcp')).toMatchObject({ ok: false, statut: 404, code: 'scenario_not_found' });
    expect(await renommerScenario(d, 'un-autre-espace', c.valeur.id, 'Autre', 'mcp')).toMatchObject({ ok: false, statut: 404, code: 'scenario_not_found' });
  });
});

/**
 * LE BROUILLON (lot 1 du CSM virtuel, B4) : avec l'option, seule la version de travail s'écrit, la version publiée ne
 * bouge pas, rien ne part au journal (rien n'est publié), et la mise en ligne d'un admin publie ensuite. Sans l'option,
 * rien ne change (les cas ci-dessus).
 */
describe('les champs de base dans une recette (CSM, B5)', () => {
  it('une Question rangée dans l’e-mail passe sur un espace où il n’a encore jamais été écrit', async () => {
    // `list_fields` annonce le prénom, le nom et l'e-mail, et la console les propose : ils n'entrent dans les champs de
    // l'espace qu'à leur première écriture (relecture de B5).
    const { d } = deps();
    const r = await creerScenario(d, TENANT, { nom: 'Contact', entree: { question: { texte: 'Votre e-mail ?', champ: 'email' } } }, 'mcp', undefined, { brouillon: true });
    expect(r.ok).toBe(true);
    const inconnu = await creerScenario(d, TENANT, { nom: 'Autre', entree: { question: { texte: 'Votre pays ?', champ: 'pays' } } }, 'mcp', undefined, { brouillon: true });
    expect(inconnu).toMatchObject({ ok: false, code: 'field_unknown' });
  });
});

describe('le brouillon (CSM, B4)', () => {
  const autreRecette = () => recette({
    template: { nom: 'relance', langue: 'fr' },
    boutons: [{ texte: 'Oui', suite: { agent: { agent_id: AGENT } } }, { texte: 'Non', suite: { message: { texte: 'Tant pis, à bientôt.' } } }],
  });

  it('🔴 créer en brouillon : rien de publié, rien au journal, la recette rendue comme brouillon', async () => {
    const { d, store, journal } = deps();
    const r = await creerScenario(d, TENANT, recette(), 'mcp', undefined, { brouillon: true });
    if (!r.ok) throw new Error(r.message);
    expect(store.creerPublieParApi).not.toHaveBeenCalled();
    expect(store.creerBrouillonParApi).toHaveBeenCalledTimes(1);
    expect(journal).not.toHaveBeenCalled();
    expect(r.valeur).toMatchObject({ publie: false, recette: null, empreinte: null, entreeCode: null, ouverture: null, brouillonNonDecrit: false });
    expect(r.valeur.brouillon?.recette.entree).toMatchObject({ template: { nom: 'relance' } });
    expect(store.lignes.get(r.valeur.id)?.graph.nodes).toEqual([]);
  });

  it('🔴 remplacer en brouillon : la version publiée ne bouge pas, le brouillon porte la nouvelle recette', async () => {
    const { d, store, journal } = deps();
    const cree = await creerScenario(d, TENANT, recette(), 'api');
    if (!cree.ok) throw new Error(cree.message);
    const publieAvant = store.lignes.get(cree.valeur.id)!.graph;
    journal.mockClear();
    const r = await remplacerScenario(d, TENANT, cree.valeur.id, autreRecette(), cree.valeur.empreinte ?? undefined, 'mcp', undefined, { brouillon: true });
    if (!r.ok) throw new Error(r.message);
    expect(store.lignes.get(cree.valeur.id)!.graph).toEqual(publieAvant);
    expect(r.valeur).toMatchObject({ publie: true, empreinte: cree.valeur.empreinte });
    expect(r.valeur.brouillon?.empreinte).not.toBe(cree.valeur.empreinte);
    expect(store.remplacerPublieParApi).not.toHaveBeenCalled();
    expect(journal).not.toHaveBeenCalled();
  });

  it('🔴 un brouillon se pose aussi sur un scénario de la console ; sans l’option, il reste refusé', async () => {
    const { d, store } = deps();
    const cree = await creerScenario(d, TENANT, recette(), 'api');
    if (!cree.ok) throw new Error(cree.message);
    store.lignes.set(cree.valeur.id, { ...store.lignes.get(cree.valeur.id)!, origine: 'console' });
    const publie = await remplacerScenario(d, TENANT, cree.valeur.id, autreRecette(), cree.valeur.empreinte ?? undefined, 'mcp');
    expect(publie).toMatchObject({ ok: false, code: 'scenario_managed_in_console' });
    const brouillon = await remplacerScenario(d, TENANT, cree.valeur.id, autreRecette(), cree.valeur.empreinte ?? undefined, 'mcp', undefined, { brouillon: true });
    expect(brouillon.ok).toBe(true);
    expect(store.lignes.get(cree.valeur.id)!.draftGraph).not.toBeNull();
  });

  it('🔴 l’empreinte est celle du brouillon en cours : une modification faite entre-temps est refusée', async () => {
    const { d } = deps();
    const cree = await creerScenario(d, TENANT, recette(), 'api');
    if (!cree.ok) throw new Error(cree.message);
    const un = await remplacerScenario(d, TENANT, cree.valeur.id, autreRecette(), cree.valeur.empreinte ?? undefined, 'mcp', undefined, { brouillon: true });
    if (!un.ok) throw new Error(un.message);
    // Avec l'empreinte du PUBLIÉ alors qu'un brouillon existe : refusé, il a changé depuis cette lecture.
    expect(await remplacerScenario(d, TENANT, cree.valeur.id, recette(), cree.valeur.empreinte ?? undefined, 'mcp', undefined, { brouillon: true }))
      .toMatchObject({ ok: false, statut: 409, code: 'scenario_changed' });
    // Avec celle du brouillon : passe.
    expect((await remplacerScenario(d, TENANT, cree.valeur.id, recette(), un.valeur.brouillon?.empreinte ?? undefined, 'mcp', undefined, { brouillon: true })).ok).toBe(true);
  });

  it('un brouillon qui redit la version publiée n’en est pas un : il disparaît', async () => {
    const { d } = deps();
    const cree = await creerScenario(d, TENANT, recette(), 'api');
    if (!cree.ok) throw new Error(cree.message);
    const r = await remplacerScenario(d, TENANT, cree.valeur.id, recette(), cree.valeur.empreinte ?? undefined, 'mcp', undefined, { brouillon: true });
    expect(r.ok && r.valeur.brouillon).toBeNull();
  });

  it('🔴 en brouillon, le nom d’un scénario en ligne ne change pas ; celui d’un brouillon jamais publié, si', async () => {
    // Relecture du lot D : le nom n'a pas de brouillon, l'écrire renommait le scénario en ligne, et un envoi qui le vise
    // par son nom (`/v1/sends`) tombait en 404 sans aucun clic.
    const { d, store } = deps();
    const cree = await creerScenario(d, TENANT, recette(), 'api');
    if (!cree.ok) throw new Error(cree.message);
    expect(await remplacerScenario(d, TENANT, cree.valeur.id, { ...autreRecette(), nom: 'Relance v2' }, cree.valeur.empreinte ?? undefined, 'mcp', undefined, { brouillon: true }))
      .toMatchObject({ ok: false, code: 'invalid_body', details: { chemin: 'nom' } });
    expect(store.lignes.get(cree.valeur.id)!).toMatchObject({ name: 'Relance', draftGraph: null });
    // La casse et les espaces aux bords ne renomment pas : le même nom pour un envoi.
    expect((await remplacerScenario(d, TENANT, cree.valeur.id, { ...autreRecette(), nom: ' relance ' }, cree.valeur.empreinte ?? undefined, 'mcp', undefined, { brouillon: true })).ok).toBe(true);
    // Jamais publié : rien ne le vise encore, le nom suit la recette.
    const brouillon = await creerScenario(d, TENANT, { ...recette(), nom: 'Essai' }, 'mcp', undefined, { brouillon: true });
    if (!brouillon.ok) throw new Error(brouillon.message);
    expect(await remplacerScenario(d, TENANT, brouillon.valeur.id, { ...recette(), nom: 'Essai final' }, brouillon.valeur.brouillon?.empreinte ?? undefined, 'mcp', undefined, { brouillon: true }))
      .toMatchObject({ ok: true, valeur: { nom: 'Essai final' } });
  });

  it('un scénario qui n’existe qu’en brouillon ne se remplace pas en publiant : le refus le dit', async () => {
    const { d, store } = deps();
    const cree = await creerScenario(d, TENANT, recette(), 'mcp', undefined, { brouillon: true });
    if (!cree.ok) throw new Error(cree.message);
    const r = await remplacerScenario(d, TENANT, cree.valeur.id, autreRecette(), cree.valeur.brouillon?.empreinte ?? undefined, 'mcp');
    expect(r).toMatchObject({ ok: false, code: 'scenario_not_describable', message: expect.stringContaining('qu’en brouillon') });
    expect(store.remplacerPublieParApi.mock.calls).toHaveLength(1);
    expect(store.lignes.get(cree.valeur.id)!.graph.nodes).toEqual([]);
  });

  it('relire rend le brouillon d’un scénario qui n’a jamais été publié', async () => {
    const { d } = deps();
    const cree = await creerScenario(d, TENANT, recette(), 'mcp', undefined, { brouillon: true });
    if (!cree.ok) throw new Error(cree.message);
    const lu = await lireScenario(d, TENANT, cree.valeur.id);
    expect(lu).toMatchObject({ ok: true, valeur: { publie: false, recette: null } });
    expect(lu.ok && lu.valeur.brouillon?.empreinte).toBe(cree.valeur.brouillon?.empreinte);
  });

  // Décision de Julien du 2026-12-08 : le brouillon s'écrit pendant que Meta valide le template, la mise en ligne au oui
  // attend son approbation (`tests/mise-en-ligne.test.ts`). Le template `relance` en anglais est en revue (`PENDING`).
  const enAnglais = () => recette({
    template: { nom: 'relance', langue: 'en' },
    boutons: [{ texte: 'Yes', suite: { humain: {} } }, { texte: 'No', suite: { humain: {} } }],
  });
  const QR = (text: string) => ({ type: 'QUICK_REPLY' as const, text });

  it('🔴 un template en validation chez Meta s’écrit en brouillon, jamais dans une écriture qui publie', async () => {
    const { d, store } = deps();
    const r = await creerScenario(d, TENANT, enAnglais(), 'mcp', undefined, { brouillon: true });
    if (!r.ok) throw new Error(r.message);
    expect(store.creerBrouillonParApi).toHaveBeenCalledTimes(1);
    expect(r.valeur.brouillon?.recette.entree).toMatchObject({ template: { nom: 'relance', langue: 'en' } });
    // Sans brouillon, rien ne garderait la mise en ligne : refusé, par Claude comme par l'API.
    for (const origine of ['mcp', 'api'] as const) {
      expect(await creerScenario(d, TENANT, { ...enAnglais(), nom: `Publie ${origine}` }, origine), origine)
        .toMatchObject({ ok: false, statut: 422, code: 'template_not_approved' });
    }
    expect(store.creerPublieParApi).not.toHaveBeenCalled();
    // Remplacer le brouillon d'un scénario en ligne, aussi (l'autre porte de l'écriture en brouillon).
    const cree = await creerScenario(d, TENANT, { ...recette(), nom: 'En ligne' }, 'api');
    if (!cree.ok) throw new Error(cree.message);
    expect((await remplacerScenario(d, TENANT, cree.valeur.id, { ...enAnglais(), nom: 'En ligne' }, cree.valeur.empreinte ?? undefined, 'mcp', undefined, { brouillon: true })).ok)
      .toBe(true);
  });

  it('🔴 en appel d’un refus (IN_APPEAL), il s’écrit aussi ; refusé, en pause ou désactivé, il reste refusé', async () => {
    const avecStatut = (statut: string) => deps({ templates: async () => [tpl('relance', 'fr', statut, [QR('Oui'), QR('Non')])] }).d;
    expect((await creerScenario(avecStatut('IN_APPEAL'), TENANT, recette(), 'mcp', undefined, { brouillon: true })).ok).toBe(true);
    for (const statut of ['REJECTED', 'PAUSED', 'DISABLED']) {
      expect(await creerScenario(avecStatut(statut), TENANT, recette(), 'mcp', undefined, { brouillon: true }), statut)
        .toMatchObject({ ok: false, code: 'template_not_approved', message: expect.stringContaining(statut) });
    }
  });

  it('en validation, sa forme se juge comme celle d’un approuvé : un bouton inconnu ou une catégorie hors scénario sont refusés', async () => {
    const { d } = deps();
    const boutonInconnu = recette({ template: { nom: 'relance', langue: 'en' }, boutons: [{ texte: 'Maybe', suite: { humain: {} } }] });
    expect(await creerScenario(d, TENANT, boutonInconnu, 'mcp', undefined, { brouillon: true }))
      .toMatchObject({ ok: false, code: 'template_button_unknown' });
    const authentification = { ...tpl('code', 'fr', 'PENDING'), category: 'AUTHENTICATION' } as TemplateSummary;
    const r = await creerScenario(deps({ templates: async () => [authentification] }).d, TENANT, recette({ template: { nom: 'code', langue: 'fr' } }), 'mcp', undefined, { brouillon: true });
    expect(r).toMatchObject({ ok: false, code: 'unsendable_target' });
  });
});

/**
 * LES BLOCS DE LA 7G-7 PAR LE SERVICE (B10) : ce qu'ils nomment se lit dans l'espace du jeton, et seulement quand la recette
 * le nomme ; un formulaire qui n'est pas publié refuse l'appel entier, rien n'est enregistré ; l'offre passe avant tout.
 */
describe('les blocs de la 7g-7 par le service', () => {
  const avecFormulaire = (formulaire_id: string) => recette({
    template: { nom: 'relance', langue: 'fr' },
    boutons: [
      { texte: 'Oui', suite: { formulaire: { formulaire_id }, si_rempli: { action: [{ champ: 'statut', remplir_avec: 'maintenant' }] }, autre_reponse: { humain: {} } } },
      { texte: 'Non', suite: { attente: { valeur: 2, unite: 'days' }, suite: { humain: {} } } },
    ],
  });

  it('un formulaire publié : lu dans l’espace du jeton, recopié dans le bloc', async () => {
    const { d, store, formulaires } = deps();
    const r = await creerScenario(d, TENANT, avecFormulaire(FORMULAIRE_PUBLIE), 'mcp', undefined, { brouillon: true });
    if (!r.ok) throw new Error(r.message);
    expect(formulaires).toHaveBeenCalledTimes(1);
    expect(formulaires).toHaveBeenCalledWith(TENANT);
    const g = store.lignes.get(r.valeur.id)!.draftGraph!;
    expect(g.nodes.find((n) => n.type === 'flow')!.data).toMatchObject({ flowId: FORMULAIRE_PUBLIE, flowName: 'Inscription' });
    expect(g.nodes.find((n) => n.type === 'wait')!.data).toEqual(expect.objectContaining({ waitMode: 'delai', delay: 2, unit: 'days' }));
    // La recette relue redit les blocs neufs tels qu'écrits (le template y gagne ses variables, recopiées de la console).
    expect((r.valeur.brouillon?.recette.entree as { boutons: unknown }).boutons).toEqual((avecFormulaire(FORMULAIRE_PUBLIE).entree as { boutons: unknown }).boutons);
  });

  it('🔴 un brouillon de formulaire (absent des formulaires publiés), ou un identifiant d’un autre espace : 422, rien n’est enregistré', async () => {
    for (const id of [FORMULAIRE_BROUILLON, '424242']) {
      const { d, store } = deps();
      const r = await creerScenario(d, TENANT, avecFormulaire(id), 'api');
      expect(r).toMatchObject({ ok: false, statut: 422, code: 'unsendable_target', details: { chemin: 'entree.boutons[0].suite.formulaire.formulaire_id' } });
      expect(store.creerPublieParApi).not.toHaveBeenCalled();
    }
  });

  it('sans bloc Formulaire, les formulaires ne se lisent pas ; hors offre, rien ne se lit', async () => {
    const sans = deps();
    expect((await creerScenario(sans.d, TENANT, recette(), 'api')).ok).toBe(true);
    expect(sans.formulaires).not.toHaveBeenCalled();
    const horsOffre = deps({ offres: { offreDe: async () => ({ droits: { fonctions: new Set() } }) as never } });
    expect(await creerScenario(horsOffre.d, TENANT, avecFormulaire(FORMULAIRE_PUBLIE), 'api')).toMatchObject({ ok: false, statut: 402, code: 'plan_feature_unavailable' });
    expect(horsOffre.formulaires).not.toHaveBeenCalled();
    expect(horsOffre.champs).not.toHaveBeenCalled();
  });

  it('« Extraire du JSON » lit le type des champs : une source JSON passe, une autre est refusée', async () => {
    const extraire = (source: string) => recette({
      template: { nom: 'relance', langue: 'fr' },
      boutons: [
        { texte: 'Oui', suite: { extraire: { source, lignes: [{ chemin: 'commande.statut', champ: 'statut' }] }, suite: { humain: {} } } },
        { texte: 'Non', suite: { humain: {} } },
      ],
    });
    const { d, champs } = deps();
    expect((await creerScenario(d, TENANT, extraire('reponse_api'), 'api')).ok).toBe(true);
    expect(champs).toHaveBeenCalledWith(TENANT);
    expect(await creerScenario(d, TENANT, { ...extraire('statut'), nom: 'Autre' }, 'api'))
      .toMatchObject({ ok: false, statut: 400, code: 'invalid_body', details: { chemin: 'entree.boutons[0].suite.extraire.source' } });
  });

  it('🔴 relecture : une Attente datée se juge contre le fuseau de l’espace du jeton, lu pour elle seule', async () => {
    const datee = (date: string) => recette({
      template: { nom: 'relance', langue: 'fr' },
      boutons: [{ texte: 'Oui', suite: { attente: { date }, suite: { humain: {} } } }, { texte: 'Non', suite: { humain: {} } }],
    });
    const { d, fuseau } = deps({ maintenant: () => Date.parse('2026-12-20T10:00:00Z') });
    expect((await creerScenario(d, TENANT, datee('2026-12-24T09:00'), 'api')).ok).toBe(true);
    expect(fuseau).toHaveBeenCalledWith(TENANT);
    expect(await creerScenario(d, TENANT, { ...datee('2027-02-01T09:00'), nom: 'Autre' }, 'api'))
      .toMatchObject({ ok: false, statut: 400, code: 'invalid_body', details: { chemin: 'entree.boutons[0].suite.attente.date' } });
    const sans = deps();
    expect((await creerScenario(sans.d, TENANT, recette(), 'api')).ok).toBe(true);
    expect(sans.fuseau).not.toHaveBeenCalled();
  });

  it('🔴 le câblage de production lit les seuls formulaires publiés, le type des champs et le fuseau de l’espace', () => {
    // Une flèche qui lirait tous les formulaires, brouillons compris, ou les champs sans leur type, compilerait : il se lit ici.
    const source = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(source.match(/formulaires: \(tenant\) => flowStore\.listPublies\(tenant\),/g)).toHaveLength(1);
    expect(source.match(/fuseau: async \(tenant\) => \(await settingsStore\.horairesEffectifs\(tenant\)\)\.timezone,/g)).toHaveLength(1);
    expect(source.match(/champs: async \(tenant\) => \(await fieldStore\.list\(tenant\)\)\.map\(\(f\) => \(\{ key: f\.key, type: f\.type \}\)\),/g)).toHaveLength(1);
  });
});

/**
 * LES BLOCS DE LA 7G-8 PAR LE SERVICE (B10) : la boîte d'envoi, le modèle d'e-mail et l'appel qu'ils désignent se lisent dans
 * l'espace du jeton, seulement quand la recette les nomme ; un E-mail a la fonction e-mail de l'offre ; et, écrite par
 * Claude, une recette qui fait partir quelque chose vers un tiers ne se publie qu'au clic d'un admin.
 */
describe('les blocs de la 7g-8 par le service', () => {
  const avec = (suite: unknown) => recette({
    template: { nom: 'relance', langue: 'fr' },
    boutons: [{ texte: 'Oui', suite }, { texte: 'Non', suite: { humain: {} } }],
  });
  const email = { email: { boite: BOITE, modele: MODELE_EMAIL, destinataires: [{ champ: 'email' }] }, suite: { humain: {} } };
  const appel = { appel_api: { appel_id: APPEL, champ: 'statut' }, suite: { humain: {} } };
  const fonction = { fonction_js: { code: 'return valeur.trim();', source: 'prenom', champ: 'statut' }, suite: { humain: {} } };

  it('la boîte, le modèle et l’appel se lisent dans l’espace du jeton, et seulement quand un bloc les nomme', async () => {
    const x = deps();
    const r = await creerScenario(x.d, TENANT, avec({ ...email, suite: appel }), 'api');
    if (!r.ok) throw new Error(r.message);
    for (const f of [x.boitesEmail, x.modelesEmail, x.appels]) expect(f).toHaveBeenCalledWith(TENANT);
    const g = x.store.lignes.get(r.valeur.id)!.graph;
    expect(g.nodes.find((n) => n.type === 'http')!.data).toEqual(expect.objectContaining({ requestId: APPEL, requeteLabel: 'Chercher une commande', champCible: 'statut' }));
    const sans = deps();
    expect((await creerScenario(sans.d, TENANT, avec(fonction), 'mcp')).ok).toBe(true);
    for (const f of [sans.boitesEmail, sans.modelesEmail, sans.appels]) expect(f).not.toHaveBeenCalled();
  });

  it('🔴 un E-mail demande la fonction e-mail de l’offre : sans elle, 402, rien ne se lit ni ne s’enregistre', async () => {
    const x = deps({ offres: { offreDe: async () => ({ droits: { fonctions: new Set(['scenarios']) } }) as never } });
    expect(await creerScenario(x.d, TENANT, avec(email), 'api')).toMatchObject({ ok: false, statut: 402, code: 'plan_feature_unavailable' });
    expect(x.boitesEmail).not.toHaveBeenCalled();
    expect(x.store.creerPublieParApi).not.toHaveBeenCalled();
    // Un Appel API a la fonction de la bibliothèque des appels qu'il désigne, `console` (relecture de la 7g-8) : sans elle, 402.
    expect(await creerScenario(x.d, TENANT, avec(appel), 'api')).toMatchObject({ ok: false, statut: 402, code: 'plan_feature_unavailable' });
    expect(x.appels).not.toHaveBeenCalled();
    const avecConsole = deps({ offres: { offreDe: async () => ({ droits: { fonctions: new Set(['scenarios', 'console']) } }) as never } });
    expect((await creerScenario(avecConsole.d, TENANT, avec(appel), 'api')).ok).toBe(true);
  });

  it('une boîte, un modèle ou un appel d’un autre espace : 422, rien n’est enregistré', async () => {
    const inconnu = '99999999-1111-4222-8333-444444444444';
    const cas: Array<[unknown, string]> = [
      [{ ...email, email: { ...email.email, boite: inconnu } }, 'entree.boutons[0].suite.email.boite'],
      [{ ...email, email: { ...email.email, modele: inconnu } }, 'entree.boutons[0].suite.email.modele'],
      [{ ...appel, appel_api: { appel_id: inconnu } }, 'entree.boutons[0].suite.appel_api.appel_id'],
    ];
    for (const [suite, chemin] of cas) {
      const { d, store } = deps();
      expect(await creerScenario(d, TENANT, avec(suite), 'api'), chemin).toMatchObject({ ok: false, statut: 422, code: 'unsendable_target', details: { chemin } });
      expect(store.creerPublieParApi).not.toHaveBeenCalled();
    }
  });

  it('🔴 écrite par Claude, une recette qui envoie un e-mail ou joue un appel se publie au clic : sans brouillon, refusée avant toute lecture', async () => {
    for (const suite of [email, appel]) {
      const x = deps();
      expect(await creerScenario(x.d, TENANT, avec(suite), 'mcp')).toMatchObject({ ok: false, statut: 400, code: 'invalid_body', details: { chemin: 'brouillon' } });
      expect(x.store.creerPublieParApi).not.toHaveBeenCalled();
      expect(x.boitesEmail).not.toHaveBeenCalled();
      expect(x.appels).not.toHaveBeenCalled();
      // En brouillon, elle s'écrit : sa mise en ligne la montrera.
      expect((await creerScenario(x.d, TENANT, avec(suite), 'mcp', undefined, { brouillon: true })).ok).toBe(true);
      // Par l'API (l'application de l'intégrateur), elle se publie comme avant.
      expect((await creerScenario(x.d, TENANT, { ...avec(suite), nom: 'Par la clé' }, 'api')).ok).toBe(true);
    }
  });

  it('🔴 le remplacement aussi : Claude ne republie pas sans clic un scénario qui envoie un e-mail', async () => {
    const x = deps();
    const cree = await creerScenario(x.d, TENANT, recette(), 'api');
    if (!cree.ok) throw new Error(cree.message);
    expect(await remplacerScenario(x.d, TENANT, cree.valeur.id, avec(email), cree.valeur.empreinte ?? undefined, 'mcp'))
      .toMatchObject({ ok: false, statut: 400, code: 'invalid_body', details: { chemin: 'brouillon' } });
    expect((await remplacerScenario(x.d, TENANT, cree.valeur.id, avec(email), cree.valeur.empreinte ?? undefined, 'mcp', undefined, { brouillon: true })).ok).toBe(true);
  });

  it('🔴 le câblage de production : les MÊMES dépôts que les écrans SMTP email, Modèles d’email et Connecteurs API', () => {
    const source = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(source.match(/boitesEmail: \(tenant\) => emailAccounts\.list\(tenant\),/g)).toHaveLength(1);
    expect(source.match(/modelesEmail: \(tenant\) => emailTemplates\.list\(tenant\),/g)).toHaveLength(1);
    // Une lecture légère de l'identifiant et du libellé, jamais le balayage des graphes de `lister` (relecture de la 7g-8).
    expect(source.match(/appels: \(tenant\) => agentRequetes\.libelles\(tenant\),/g)).toHaveLength(1);
  });
});
