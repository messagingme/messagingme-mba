import { vi } from 'vitest';
import type { DepsScenariosApi, LigneApi, MagasinScenariosApi } from '../../src/workflow/scenarios-api';
import type { TemplateSummary } from '../../src/meta/templates';
import type { WorkflowGraph } from '../../src/workflow/graph';

/**
 * Les dépendances simulées du service des scénarios de l'API (`src/workflow/scenarios-api.ts`), partagées par son test et
 * par celui des routes `/v1/scenarios`. Un magasin en mémoire, scopé à l'espace, assez fidèle pour que le contrôle d'un
 * remplacement tourne vraiment ; le SQL réel est prouvé en intégration.
 */
export const AGENT = '7f6b1c2e-1d2a-4b3c-8d4e-5f6a7b8c9d0e';
export const TENANT = 't-1';

export const tpl = (name: string, language: string, status: string, buttons: TemplateSummary['buttons'] = []): TemplateSummary => ({
  id: `${name}-${language}`, name, language, status, category: 'MARKETING', body: 'Bonjour {{1}}', headerFormat: null, buttons,
} as TemplateSummary);

const QR = (text: string) => ({ type: 'QUICK_REPLY' as const, text });

/** Un magasin en mémoire, assez fidèle pour que le contrôle du remplacement tourne vraiment. */
export function magasin() {
  const lignes = new Map<string, LigneApi>();
  let n = 0;
  return {
    lignes,
    creerPublieParApi: vi.fn(async (tenantId: string, nom: string, graphe: WorkflowGraph) => {
      const pris = [...lignes.values()].find((l) => l.tenantId === tenantId && l.name.trim().toLowerCase() === nom.trim().toLowerCase());
      if (pris) return { nomPris: pris.id };
      n += 1;
      const id = `00000000-0000-4000-8000-00000000000${n}`;
      lignes.set(id, { id, tenantId, name: nom, code: `scn_t1_${n}`, graph: graphe, draftGraph: null, publishedAt: 'x', createdAt: 'x', updatedAt: 'x', origine: 'api', rayon: 'general' });
      return { id, code: `scn_t1_${n}` };
    }),
    lireParApi: vi.fn(async (tenantId: string, ref: string) => [...lignes.values()].find((l) => l.tenantId === tenantId && (l.id === ref || l.code === ref)) ?? null),
    remplacerPublieParApi: vi.fn(async <R>(id: string, tenantId: string, nom: string, graphe: WorkflowGraph, controle: (l: LigneApi) => R | null) => {
      const l = lignes.get(id);
      if (!l || l.tenantId !== tenantId) return 'inconnu' as const;
      const refus = controle(l);
      if (refus !== null) return { refus };
      lignes.set(id, { ...l, name: nom, graph: graphe, draftGraph: null });
      return 'ok' as const;
    }),
    supprimerParApi: vi.fn(async () => 'ok' as const),
    // Le renommage (lot « parité du lot 1 », point 4) : le nom seul, unique dans l'espace, comme `PgWorkflowStore`.
    renommerParApi: vi.fn(async (id: string, tenantId: string, nom: string) => {
      const l = lignes.get(id);
      if (!l || l.tenantId !== tenantId) return 'inconnu' as const;
      const pris = [...lignes.values()].find((x) => x.tenantId === tenantId && x.id !== id && x.name.trim().toLowerCase() === nom.trim().toLowerCase());
      if (pris) return { nomPris: pris.id };
      lignes.set(id, { ...l, name: nom });
      return { ancien: l.name };
    }),
    // Le brouillon (CSM, B4) : le graphe publié vide à la création ; au remplacement, le publié ne bouge pas, et un
    // brouillon de même forme que lui (positions mises à part) n'en est pas un, comme dans `PgWorkflowStore`.
    creerBrouillonParApi: vi.fn(async (tenantId: string, nom: string, graphe: WorkflowGraph) => {
      const pris = [...lignes.values()].find((l) => l.tenantId === tenantId && l.name.trim().toLowerCase() === nom.trim().toLowerCase());
      if (pris) return { nomPris: pris.id };
      n += 1;
      const id = `00000000-0000-4000-8000-00000000000${n}`;
      lignes.set(id, { id, tenantId, name: nom, code: `scn_t1_${n}`, graph: { nodes: [], edges: [] }, draftGraph: graphe, publishedAt: null, createdAt: 'x', updatedAt: 'x', origine: 'api', rayon: 'general' });
      return { id, code: `scn_t1_${n}` };
    }),
    remplacerBrouillonParApi: vi.fn(async <R>(id: string, tenantId: string, nom: string, graphe: WorkflowGraph, controle: (l: LigneApi) => R | null) => {
      const l = lignes.get(id);
      if (!l || l.tenantId !== tenantId) return 'inconnu' as const;
      const refus = controle(l);
      if (refus !== null) return { refus };
      const forme = (g: WorkflowGraph) => JSON.stringify({ edges: g.edges, nodes: g.nodes.map(({ position: _p, ...x }) => x) });
      lignes.set(id, { ...l, name: nom, draftGraph: forme(graphe) === forme(l.graph) ? null : graphe });
      return 'ok' as const;
    }),
  };
}

/** Un formulaire publié et un brouillon de l'espace (7g-7), comme `PgFlowStore.list` les rend. */
export const FORMULAIRE_PUBLIE = '1234567890';
export const FORMULAIRE_BROUILLON = '9876543210';
/** Une boîte d'envoi, un modèle d'e-mail et un appel déclaré de l'espace (7g-8). */
export const BOITE = '0b0b0b0b-1111-4222-8333-444444444444';
export const MODELE_EMAIL = '0e0e0e0e-1111-4222-8333-444444444444';
export const APPEL = '0a0a0a0a-1111-4222-8333-444444444444';
export const MEMBRE_AFFECTE = '7a1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d';
export const GROUPE_AFFECTE = '8b2c3d4e-5f6a-4b7c-9d8e-9f0a1b2c3d4e';
/** Une Sheet choisie dans l'espace (intégration Google Sheets) : la seule où une Action de recette peut écrire. */
export const SHEET_CHOISIE = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';

export function depsScenarios(over: Partial<DepsScenariosApi> = {}) {
  const store = magasin();
  const journal = vi.fn(async () => {});
  const templates = vi.fn(async () => [
    tpl('relance', 'fr', 'APPROVED', [QR('Oui'), QR('Non')]),
    tpl('relance', 'en', 'PENDING', [QR('Yes'), QR('No')]),
  ]);
  // Les champs de l'espace, les formulaires publiés et le fuseau : des faux qui comptent leurs appels (une lecture seulement
  // quand la recette nomme un champ, un formulaire ou une Attente datée). Les formulaires : ce que rend `listPublies`, sans
  // le brouillon FORMULAIRE_BROUILLON.
  const champs = vi.fn(async () => [{ key: 'prenom', type: 'text' }, { key: 'reponse_api', type: 'json' }, { key: 'statut', type: 'text' }]);
  const formulaires = vi.fn(async () => [{ id: FORMULAIRE_PUBLIE, nom: 'Inscription' }]);
  const fuseau = vi.fn(async () => 'Europe/Paris');
  // Les boîtes d'envoi, les modèles d'e-mail et les appels déclarés de l'espace (7g-8), lus seulement quand un bloc les nomme.
  const boitesEmail = vi.fn(async () => [{ id: BOITE }]);
  const modelesEmail = vi.fn(async () => [{ id: MODELE_EMAIL }]);
  const appels = vi.fn(async () => [{ id: APPEL, label: 'Chercher une commande' }]);
  // Les cibles du bloc « Assigner » : un membre actif et un groupe de l'espace, lus seulement quand un bloc les nomme.
  const membres = vi.fn(async () => [{ id: MEMBRE_AFFECTE, nom: 'Alice Martin' }]);
  const groupes = vi.fn(async () => [{ id: GROUPE_AFFECTE, nom: 'Sinistres' }]);
  // Les Sheets choisies dans l'espace (intégration Google Sheets), lues seulement quand une Action en nomme une.
  const sheetsGoogle = vi.fn(async () => [{ spreadsheetId: SHEET_CHOISIE, nom: 'Suivi des leads' }]);
  const d: DepsScenariosApi = {
    // Le faux est générique à la main ; `vi.fn` efface le paramètre de type de `remplacerPublieParApi`.
    scenarios: store as unknown as MagasinScenariosApi,
    offres: { offreDe: async () => ({ droits: { fonctions: new Set(['scenarios', 'email', 'console', 'groupes']) } }) as never },
    templates,
    indices: { listerParEspace: async () => [{ name: 'relance', language: 'fr', position: 1, source: { type: 'field', key: 'prenom' } }] },
    agents: async () => [{ id: AGENT, label: 'Conseiller', actif: true, sorties: [] }],
    champs,
    formulaires,
    fuseau,
    boitesEmail,
    modelesEmail,
    appels,
    membres,
    groupes,
    sheetsGoogle,
    verifierFichier: async () => ({ type: 'document' as const }),
    tenantCode: async () => 't1',
    journal,
    ...over,
  };
  return { d, store, journal, templates, champs, formulaires, fuseau, boitesEmail, modelesEmail, appels, membres, groupes, sheetsGoogle };
}

export const recette = (entree: unknown = {
  template: { nom: 'relance', langue: 'fr' },
  boutons: [{ texte: 'Oui', suite: { agent: { agent_id: AGENT } } }, { texte: 'Non', suite: { message: { texte: 'Merci, à bientôt.' } } }],
}) => ({ nom: 'Relance', entree });
