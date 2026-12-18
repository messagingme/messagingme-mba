import { describe, it, expect } from 'vitest';
import { CATALOGUE } from '../src/csm/catalogue';
import type { BesoinEcrit } from '../src/csm/types';
import { creerScenario } from '../src/workflow/scenarios-api';
import { referencesDe, sousEtapes, type Etape, type EtapeTemplate } from '../src/workflow/recette';
import type { TemplateSummary } from '../src/meta/templates';
import { TENANT, depsScenarios } from './aide/scenarios-api';

/**
 * CHAQUE RECETTE DU CATALOGUE PASSE LE VRAI CHEMIN DE `create_scenario` (plan `2026-12-07-csm-lot2-corrections-essai-353.md`,
 * A10). `tests/csm-catalogue.test.ts` lit chaque recette (`lireRecette`) ; cela ne suffisait pas : la relance de devis
 * commençait par une attente des heures d'ouverture, lisible, mais refusée à l'écriture (« ce scénario ne pourrait pas
 * partir », `ouvertureApi`), et le CSM l'a découvert à l'essai 353, en quatre appels refusés. Ici, chaque recette va jusqu'au
 * bout de `creerScenario`, dans un faux espace bâti DEPUIS la recette : les modèles (approuvés, avec exactement ses boutons
 * et ses variables), les champs (texte, sauf ceux d'une `duree`, en date et heure, et ceux d'un appel d'API, en JSON), les agents
 * (avec exactement ses sorties), les appels déclarés.
 * ⚠️ CE QU'IL PROUVE : les règles de structure du serveur (l'ouverture, l'attente avant un envoi, les bornes, les branches).
 * CE QU'IL NE PROUVE PAS : qu'un vrai modèle, agent ou appel de l'espace a ces boutons, ces sorties ou cet identifiant (le faux les recopie ;
 * le type des champs, lui, est tenu par `tests/csm-catalogue.test.ts`). Et une recette qui nommerait une condition `after`
 * ou `before` sur une date, un champ nombre, un formulaire, une boîte ou une Sheet hors des faux fixes de
 * `depsScenarios` rougirait ici à tort : il faudrait alors l'apprendre au faux, pas assouplir la recette.
 */

/** Les étapes d'une recette, à toute profondeur. */
const toutes = (e: Etape): Etape[] => [e, ...sousEtapes(e).flatMap(toutes)];

/** Les modèles que la recette envoie, avec les boutons qu'elle suit et le nombre de variables qu'elle remplit. */
function modelesDe(entree: Etape): TemplateSummary[] {
  return toutes(entree).filter((e): e is EtapeTemplate => 'template' in e).map((e) => {
    const n = Math.max(0, ...Object.keys(e.template.variables ?? {}).map(Number));
    const corps = n === 0 ? 'Bonjour' : Array.from({ length: n }, (_, i) => `{{${i + 1}}}`).join(' ');
    const boutons = [
      ...(e.boutons ?? []).map((b) => ({ type: 'QUICK_REPLY' as const, text: b.texte })),
      ...(e.si_clic ?? []).map((b) => ({ type: 'URL' as const, text: b.texte, url: 'https://exemple.fr' })),
    ];
    return {
      id: `${e.template.nom}-${e.template.langue}`, name: e.template.nom, language: e.template.langue, status: 'APPROVED',
      category: 'UTILITY', body: corps, headerFormat: null, buttons: boutons,
    } as TemplateSummary;
  });
}

/**
 * Le type qu'une étape demande à un champ : une date pour les opérateurs de durée ; le JSON pour le champ où un appel d'API
 * range sa réponse et pour la source d'une extraction (lot 4 de la parité, le parcours de conversation) ; un texte sinon.
 */
function champsDe(entree: Etape): Array<{ key: string; type: string }> {
  const types = new Map<string, string>(referencesDe(entree).champs.map((c) => [c, 'text']));
  for (const e of toutes(entree)) {
    if ('appel_api' in e && e.appel_api.champ !== undefined) types.set(e.appel_api.champ, 'json');
    if ('extraire' in e) types.set(e.extraire.source, 'json');
    if (!('condition' in e)) continue;
    for (const famille of e.condition) {
      for (const c of famille.clauses) {
        if ('champ' in c && typeof c.champ === 'string' && 'duree' in c) types.set(c.champ, 'datetime');
      }
    }
  }
  return [...types].map(([key, type]) => ({ key, type }));
}

/** Les agents que la recette nomme, actifs, avec chaque sortie qu'elle suit. */
function agentsDe(entree: Etape) {
  const sorties = new Map<string, Set<string>>();
  for (const e of toutes(entree)) {
    if (!('agent' in e)) continue;
    const s = sorties.get(e.agent.agent_id) ?? new Set<string>();
    for (const x of e.sorties ?? []) s.add(x.code);
    sorties.set(e.agent.agent_id, s);
  }
  return [...sorties].map(([id, codes]) => ({ id, label: 'Agent', actif: true, sorties: [...codes].map((code) => ({ code, label: code })) }));
}

/** Les appels déclarés que la recette nomme (lot 4 de la parité) : le faux les apprend, comme ses modèles. */
const appelsDe = (entree: Etape) => toutes(entree).flatMap((e) => ('appel_api' in e ? [{ id: e.appel_api.appel_id, label: 'Appel' }] : []));

const recettes = (CATALOGUE.filter((b) => b.etat !== 'a_ecrire') as BesoinEcrit[])
  .flatMap((b) => b.niveaux.flatMap((n) => (n.recette ? [[`${b.id} : ${n.titre}`, n.recette] as const] : [])));

describe('chaque recette du catalogue s’écrit par le vrai chemin de create_scenario', () => {
  it('il y en a, sinon ce test ne prouve rien', () => {
    expect(recettes.length).toBeGreaterThan(3);
  });

  for (const [nom, recette] of recettes) {
    it(nom, async () => {
      const { d } = depsScenarios({
        templates: async () => modelesDe(recette.entree),
        indices: { listerParEspace: async () => [] },
        champs: async () => champsDe(recette.entree),
        agents: async () => agentsDe(recette.entree),
        appels: async () => appelsDe(recette.entree),
      });
      const r = await creerScenario(d, TENANT, recette, 'mcp', undefined, { brouillon: true });
      expect(r.ok ? 'écrite' : `refusée : ${r.message}`, nom).toBe('écrite');
    });
  }
});
