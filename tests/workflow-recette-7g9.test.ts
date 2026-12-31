import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import {
  blocsQuiRetiennentPerdus, compilerRecette, decompilerGraphe, cleTemplateRecette, type ReferencesResolues,
} from '../src/workflow/recette-graphe';
import {
  AIDE_ANALYSE_CONDITION, CLAUSES_FAMILLE_MAX, DUREE_CONDITION_MAX_JOURS, FAMILLES_CONDITION_MAX, NOM_FAMILLE_MAX,
  PAYS_CONDITION_MAX, SORTIES_AGENT_MAX, empreinteRecette, lireRecette, referencesDe, schemaRecetteDoc, type Etape,
} from '../src/workflow/recette';
import { parseGraph, type WorkflowGraph } from '../src/workflow/graph';
import { nextNodeByHandle, walk } from '../src/workflow/engine';
import type { EvalContext } from '../src/workflow/conditions';
import { lireFiltreFiche } from '../src/crm/filtre-fiche';
import { INTENTS } from '../web/lib/partage/analyse';
import { STATUTS_CONVERSATION } from '../web/lib/partage/statuts-conversation';
import { OUTILS } from '../src/mcp/outils';
import { OUTILS_MCP } from '../web/lib/mcp-outils';
import { creerScenario } from '../src/workflow/scenarios-api';
import { BOITE, MODELE_EMAIL, TENANT, depsScenarios } from './aide/scenarios-api';

/**
 * LA RECETTE APPREND LES BLOCS DE LA 7G-9 (CSM virtuel, lot I, B10) : la Condition, sous la forme exacte de son panneau, et
 * les suites des sorties d'un agent IA. Dans les deux sens : Claude les écrit, et un scénario de la console qui les porte se
 * décrit. Le contrat public d'avant ne bouge pas (`tests/workflow-recette-7g7.test.ts` et `tests/workflow-recette-7g8.test.ts`
 * figent les recettes d'avant ; ici, celles que la 7g-9 touche, l'agent, et les neuves).
 */
const humain: Etape = { humain: {} };
const AGENT = '7f6b1c2e-1d2a-4b3c-8d4e-5f6a7b8c9d0e';
const AUTRE_AGENT = '11111111-2222-4333-8444-555555555555';
const TYPES: Array<[string, string]> = [
  ['prenom', 'text'], ['email', 'text'], ['ville', 'text'], ['age', 'number'], ['client', 'boolean'], ['commande', 'json'],
  ['derniere_visite', 'date'], ['rendez_vous', 'datetime'], ['site', 'url'],
];

const refs = (over: Partial<ReferencesResolues> = {}): ReferencesResolues => ({
  templates: new Map([[cleTemplateRecette('relance_devis', 'fr'), {
    etat: 'approuve' as const, refusDocument: null, variables: 0, indices: [],
    boutons: [{ type: 'QUICK_REPLY', text: 'Oui' }, { type: 'QUICK_REPLY', text: 'Plus tard' }, { type: 'URL', text: 'Site', url: 'https://exemple.fr' }],
  }]]),
  agents: new Map([
    [AGENT, { actif: true, label: 'Conseiller', sorties: [{ code: 'devis', label: 'Veut un devis' }, { code: 'rdv', label: 'RDV pris' }] }],
    [AUTRE_AGENT, { actif: true, label: 'Accueil', sorties: [] }],
  ]),
  champs: new Set(TYPES.map(([k]) => k)),
  champsJson: new Set(['commande']),
  formulaires: new Map(),
  boitesEmail: new Set([BOITE]),
  modelesEmail: new Set([MODELE_EMAIL]),
  appels: new Map(),
  typesChamps: new Map(TYPES),
  ...over,
});

const compile = (e: Etape, precedent: WorkflowGraph | null = null, r: ReferencesResolues = refs()): WorkflowGraph => {
  const c = compilerRecette(e, r, precedent);
  if (!c.ok) throw new Error(`compilation refusée : ${c.message}`);
  return c.valeur;
};
const refusDe = (e: Etape, r: ReferencesResolues = refs()) => {
  const c = compilerRecette(e, r, null);
  if (c.ok) throw new Error('attendu : un refus');
  return c;
};
const lue = (entree: unknown) => lireRecette({ nom: 'x', entree });
const refusDeLecture = (entree: unknown) => {
  const r = lue(entree);
  if (r.ok) throw new Error('attendu : un refus');
  return r;
};
const bloc = (g: WorkflowGraph, type: string) => g.nodes.find((n) => n.type === type)!;
const parMessage = (suite: Etape): Etape => ({ message: { texte: 'Bonjour' }, suite });
const message = (texte: string): Etape => ({ message: { texte } });
const contexte = (over: Partial<EvalContext> = {}): EvalContext => ({
  fields: {}, tags: [], optIn: 'opted_in', name: null, phone: null, bsuid: null, now: new Date('2026-12-02T10:00:00Z'),
  timeZone: 'Europe/Paris', businessHours: {}, derniereSaisie: null, analyse: null, ...over,
});
/** Le message que le contact reçoit au bout de la Condition, pour ce contexte : la branche que le moteur prend. */
const brancheDe = (g: WorkflowGraph, ctx: EvalContext): string | null => {
  const c = bloc(g, 'condition');
  const r = walk(g, c.id, ctx);
  const envoi = r.actions.map((a) => a.action).find((a) => a.kind === 'sendQuickMessage');
  return envoi && envoi.kind === 'sendQuickMessage' ? envoi.body : null;
};

/** La Condition de référence : deux familles nommées (une en OU), et « Sinon ». */
const qualification = (): Etape => ({
  condition: [
    { nom: 'Parisiens', clauses: [{ champ: 'ville', operateur: 'eq', valeur: 'Paris' }, { champ: 'age', operateur: 'gte', valeur: '18' }], suite: message('Bienvenue à Paris') },
    { nom: 'Fidèles', combiner: 'any', clauses: [{ etiquette: 'vip', operateur: 'has' }, { champ: 'client', operateur: 'is_true' }], suite: message('Merci de votre fidélité') },
  ],
  sinon: message('Bonjour'),
});
/** Un agent dont les sorties ont des suites (7g-9). */
const agentAvecSuites = (): Etape => ({
  agent: { agent_id: AGENT },
  sorties: [{ code: 'devis', suite: { action: [{ etiquette: 'devis' }], suite: humain } }],
  si_humain: { action: [{ etiquette: 'escalade' }] },
  sans_reponse: message('Je reste disponible.'),
});

/**
 * 🔴 LE CONTRAT PUBLIC : un agent d'avant la 7g-9 se relit à l'identique (son empreinte, calculée sur la base `c36581f4f` de
 * la 7g-7, ne se recalcule pas), et les recettes neuves ont la leur, figée.
 */
describe('🔴 les empreintes : l’agent d’avant ne bouge pas, celles de la 7g-9 sont figées', () => {
  const avant: Array<[string, Etape, string]> = [
    ['un agent (empreinte de la 7g-7)', { agent: { agent_id: AGENT } }, 'b3b2a12e9981036c6987273d82fc9de5'],
  ];
  const neuves: Array<[string, Etape, string]> = [
    ['une Condition à deux familles et « Sinon »', parMessage(qualification()), '341f2b4ca67b522bd1ffed14082f6912'],
    ['une Condition d’une famille sans nom', parMessage({ condition: [{ clauses: [{ champ: 'ville', operateur: 'contains', valeur: 'Lyon' }], suite: humain }] }), '0d5d0c9b5659451787e119430309b466'],
    ['un agent et les suites de ses sorties', parMessage(agentAvecSuites()), 'd5ef2e6f34f8d1faaf8ccdf93870b978'],
    ['un agent dont aucune sortie ne mène nulle part', parMessage({ agent: { agent_id: AGENT }, sorties: [] }), 'cdb663b28dfd0df4a1b5466465fc5ea9'],
  ];
  for (const [nom, recette, empreinte] of [...avant, ...neuves]) {
    it(nom, () => {
      expect(lue(recette)).toEqual({ ok: true, valeur: { nom: 'x', entree: recette } });
      const relue = decompilerGraphe(compile(recette));
      expect(relue).toEqual({ ok: true, valeur: recette });
      expect(relue.ok && empreinteRecette(relue.valeur)).toBe(empreinte);
    });
  }
});

describe('lireRecette : la Condition et ses bornes', () => {
  const famille = (clauses: unknown[], over: Record<string, unknown> = {}) => parMessage({ condition: [{ clauses, ...over }] } as unknown as Etape);
  const clause = (c: unknown) => famille([c]);

  it('de 1 à 10 familles, un nom rogné de 40 caractères, 20 conditions, ET par défaut (qui ne s’écrit pas)', () => {
    expect(refusDeLecture(parMessage({ condition: [] } as unknown as Etape)).chemin).toBe('entree.suite.condition');
    const onze = Array.from({ length: FAMILLES_CONDITION_MAX + 1 }, () => ({ clauses: [] }));
    expect(refusDeLecture(parMessage({ condition: onze } as unknown as Etape)).message).toContain(`${FAMILLES_CONDITION_MAX} familles au plus`);
    expect(refusDeLecture(famille([], { nom: '  ' })).chemin).toBe('entree.suite.condition[0].nom');
    expect(refusDeLecture(famille([], { nom: 'x'.repeat(NOM_FAMILLE_MAX + 1) })).chemin).toBe('entree.suite.condition[0].nom');
    expect(lue(famille([], { nom: ` ${'x'.repeat(NOM_FAMILLE_MAX)} ` }))).toMatchObject({ ok: true, valeur: { entree: { suite: { condition: [{ nom: 'x'.repeat(NOM_FAMILLE_MAX) }] } } } });
    const vingtEtUne = Array.from({ length: CLAUSES_FAMILLE_MAX + 1 }, () => ({ coordonnees: 'has_email' }));
    expect(refusDeLecture(famille(vingtEtUne)).chemin).toBe('entree.suite.condition[0].clauses');
    // « et » est le défaut : la forme rendue est celle que la relecture redonnera.
    expect(lue(famille([], { combiner: 'all' }))).toEqual({ ok: true, valeur: { nom: 'x', entree: famille([]) } });
    expect(refusDeLecture(famille([], { combiner: 'peut-être' })).chemin).toBe('entree.suite.condition[0].combiner');
    expect(refusDeLecture(famille([], { suite: 'humain' })).chemin).toBe('entree.suite.condition[0].suite');
  });

  it('🔴 jamais le consentement : une condition sur lui est refusée en clair', () => {
    expect(refusDeLecture(clause({ consentement: 'opted_in' })).message).toContain('le consentement n’entre jamais dans une recette');
    expect(refusDeLecture(clause({ optin: 'opted_out' })).message).toContain('le consentement n’entre jamais dans une recette');
  });

  it('une seule forme par condition ; un champ texte compare une valeur écrite telle quelle, jamais vide', () => {
    expect(refusDeLecture(clause({ champ: 'ville', etiquette: 'vip', operateur: 'has' })).message).toContain('exactement une forme');
    expect(lue(clause({ champ: 'ville', operateur: 'eq', valeur: ' Paris' }))).toMatchObject({ ok: true, valeur: { entree: { suite: { condition: [{ clauses: [{ valeur: ' Paris' }] }] } } } });
    // Vide, le moteur ne contraindrait rien (`matchStringOp`) : tout le monde passerait.
    expect(refusDeLecture(clause({ champ: 'ville', operateur: 'contains', valeur: '  ' })).chemin).toBe('entree.suite.condition[0].clauses[0].valeur');
    expect(refusDeLecture(clause({ champ: 'ville', operateur: 'contains' })).chemin).toBe('entree.suite.condition[0].clauses[0].valeur');
    expect(refusDeLecture(clause({ champ: 'ville', operateur: 'empty', valeur: 'x' })).chemin).toBe('entree.suite.condition[0].clauses[0].valeur');
    expect(refusDeLecture(clause({ champ: 'ville', operateur: 'starts_with', valeur: 'P' })).chemin).toBe('entree.suite.condition[0].clauses[0].operateur');
    expect(refusDeLecture(clause({ champ: 'age', operateur: 'gt', valeur: 'dix-huit' })).message).toContain('un nombre attendu');
  });

  it('une date : now ou une date qui existe ; une durée de 1 à 3 650 jours ; ce qu’un opérateur ne demande pas est refusé', () => {
    expect(lue(clause({ champ: 'derniere_visite', operateur: 'after', valeur: 'now' })).ok).toBe(true);
    expect(lue(clause({ champ: 'derniere_visite', operateur: 'before', valeur: '2026-12-24T18:00' })).ok).toBe(true);
    expect(refusDeLecture(clause({ champ: 'derniere_visite', operateur: 'before', valeur: '2026-02-30T10:00' })).message).toContain('une date qui n’existe pas');
    expect(refusDeLecture(clause({ champ: 'derniere_visite', operateur: 'before', valeur: '24/12/2026' }))).toMatchObject({ chemin: 'entree.suite.condition[0].clauses[0].valeur', message: expect.stringContaining('« now » ou une date') });
    expect(refusDeLecture(clause({ champ: 'derniere_visite', operateur: 'before', valeur: '2026-12-24' })).message).toContain('« now » ou une date');
    expect(refusDeLecture(clause({ champ: 'derniere_visite', operateur: 'older_than' })).chemin).toBe('entree.suite.condition[0].clauses[0].duree');
    expect(lue(clause({ champ: 'derniere_visite', operateur: 'older_than', duree: { valeur: DUREE_CONDITION_MAX_JOURS, unite: 'days' } })).ok).toBe(true);
    expect(refusDeLecture(clause({ champ: 'derniere_visite', operateur: 'older_than', duree: { valeur: DUREE_CONDITION_MAX_JOURS * 24 + 1, unite: 'hours' } })).message).toContain(`${DUREE_CONDITION_MAX_JOURS} jours au plus`);
    expect(refusDeLecture(clause({ champ: 'derniere_visite', operateur: 'older_than', duree: { valeur: 2, unite: 'weeks' } })).chemin).toBe('entree.suite.condition[0].clauses[0].duree.unite');
    expect(refusDeLecture(clause({ champ: 'derniere_visite', operateur: 'newer_than', duree: { valeur: 0, unite: 'days' } })).chemin).toBe('entree.suite.condition[0].clauses[0].duree.valeur');
    expect(refusDeLecture(clause({ champ: 'derniere_visite', operateur: 'after', valeur: 'now', duree: { valeur: 1, unite: 'days' } })).chemin).toBe('entree.suite.condition[0].clauses[0].duree');
  });

  it('les champs système : le dernier message reçu (date), la langue (deux lettres), le pays (codes distincts)', () => {
    expect(lue(clause({ champ: 'systeme:dernier_message_recu', operateur: 'newer_than', duree: { valeur: 7, unite: 'days' } })).ok).toBe(true);
    expect(refusDeLecture(clause({ champ: 'systeme:dernier_message_recu', operateur: 'contains', valeur: 'x' })).chemin).toBe('entree.suite.condition[0].clauses[0].operateur');
    expect(lue(clause({ champ: 'systeme:langue_detectee', operateur: 'is', valeur: 'en' })).ok).toBe(true);
    expect(refusDeLecture(clause({ champ: 'systeme:langue_detectee', operateur: 'is', valeur: 'EN' })).chemin).toBe('entree.suite.condition[0].clauses[0].valeur');
    expect(refusDeLecture(clause({ champ: 'systeme:langue_detectee', operateur: 'empty', valeur: 'en' })).chemin).toBe('entree.suite.condition[0].clauses[0].valeur');
    expect(lue(clause({ champ: 'systeme:pays', operateur: 'is_one_of', valeurs: ['FR', 'BE'] })).ok).toBe(true);
    expect(refusDeLecture(clause({ champ: 'systeme:pays', operateur: 'is_one_of', valeurs: [] })).chemin).toBe('entree.suite.condition[0].clauses[0].valeurs');
    expect(refusDeLecture(clause({ champ: 'systeme:pays', operateur: 'is_one_of', valeurs: ['fr'] })).chemin).toBe('entree.suite.condition[0].clauses[0].valeurs');
    expect(refusDeLecture(clause({ champ: 'systeme:pays', operateur: 'is_one_of', valeurs: ['FR', 'FR'] })).message).toContain('deux fois');
    expect(refusDeLecture(clause({ champ: 'systeme:pays', operateur: 'is_one_of', valeurs: Array.from({ length: PAYS_CONDITION_MAX + 1 }, () => 'FR') })).chemin).toBe('entree.suite.condition[0].clauses[0].valeurs');
    expect(refusDeLecture(clause({ champ: 'systeme:humeur', operateur: 'empty' })).message).toContain('champ système inconnu');
  });

  it('le statut de la conversation : est ou n’est pas, l’un des six, et le refus les énumère', () => {
    for (const valeur of STATUTS_CONVERSATION) {
      expect(lue(clause({ champ: 'systeme:statut_conversation', operateur: 'is', valeur })).ok, valeur).toBe(true);
    }
    const horsListe = refusDeLecture(clause({ champ: 'systeme:statut_conversation', operateur: 'is_not', valeur: 'traité' }));
    expect(horsListe.chemin).toBe('entree.suite.condition[0].clauses[0].valeur');
    for (const statut of STATUTS_CONVERSATION) expect(horsListe.message).toContain(statut);
    expect(refusDeLecture(clause({ champ: 'systeme:statut_conversation', operateur: 'is' })).chemin).toBe('entree.suite.condition[0].clauses[0].valeur');
    const operateur = refusDeLecture(clause({ champ: 'systeme:statut_conversation', operateur: 'empty' }));
    expect(operateur.chemin).toBe('entree.suite.condition[0].clauses[0].operateur');
    expect(operateur.message).toContain('is, is_not');
    expect(refusDeLecture(clause({ champ: 'systeme:statut_conversation', operateur: 'is', valeurs: ['traitee'] })).chemin).toBe('entree.suite.condition[0].clauses[0].valeurs');
    expect(refusDeLecture(clause({ champ: 'systeme:statut_conversation', operateur: 'is', valeur: 'traitee', duree: { valeur: 1, unite: 'days' } })).chemin).toBe('entree.suite.condition[0].clauses[0].duree');
    // Un champ système inconnu nomme celui-ci avec les autres.
    expect(refusDeLecture(clause({ champ: 'systeme:humeur', operateur: 'empty' })).message).toContain('systeme:statut_conversation');
  });

  it('la dernière analyse se lit par la lecture des filtres d’analyse, sa valeur ramenée à la sienne', () => {
    const [a, b] = INTENTS;
    expect(lue(clause({ analyse: 'analyse_intention', operateur: 'in', valeur: ` ${a}, ${b} ` })))
      .toMatchObject({ ok: true, valeur: { entree: { suite: { condition: [{ clauses: [{ analyse: 'analyse_intention', operateur: 'in', valeur: `${a},${b}` }] }] } } } });
    expect(refusDeLecture(clause({ analyse: 'analyse_intention', operateur: 'in', valeur: 'inconnue' })).message).toContain('valeur inconnue');
    expect(refusDeLecture(clause({ analyse: 'analyse_satisfaction', operateur: 'gte', valeur: '11' })).chemin).toBe('entree.suite.condition[0].clauses[0]');
    expect(refusDeLecture(clause({ analyse: 'analyse_resolue', operateur: 'is_true', valeur: 'oui' })).chemin).toBe('entree.suite.condition[0].clauses[0].valeur');
    expect(refusDeLecture(clause({ analyse: 'analyse_sujet', operateur: 'empty' })).chemin).toBe('entree.suite.condition[0].clauses[0].analyse');
    // La borne annoncée est celle que la lecture des filtres applique.
    expect(lireFiltreFiche('analyse_le', 'newer_than_days', String(DUREE_CONDITION_MAX_JOURS)).ok).toBe(true);
    expect(lireFiltreFiche('analyse_le', 'newer_than_days', String(DUREE_CONDITION_MAX_JOURS + 1)).ok).toBe(false);
  });

  it('l’étiquette, le jour, les heures ouvrées, l’heure et les coordonnées, sous la forme du panneau', () => {
    expect(lue(clause({ etiquette: 'vip', operateur: 'not_has' })).ok).toBe(true);
    expect(refusDeLecture(clause({ etiquette: ' vip', operateur: 'has' })).message).toContain('sans espace aux bords');
    expect(refusDeLecture(clause({ etiquette: 'vip' })).chemin).toBe('entree.suite.condition[0].clauses[0].operateur');
    expect(lue(clause({ jour: 'is_one_of', jours: [1, 3, 5] })).ok).toBe(true);
    expect(refusDeLecture(clause({ jour: 'is_one_of' })).chemin).toBe('entree.suite.condition[0].clauses[0].jours');
    expect(refusDeLecture(clause({ jour: 'is_weekday', jours: [1] })).chemin).toBe('entree.suite.condition[0].clauses[0].jours');
    expect(refusDeLecture(clause({ jour: 'is_one_of', jours: [1, 1] })).message).toContain('deux fois');
    expect(refusDeLecture(clause({ jour: 'is_one_of', jours: [7] })).chemin).toBe('entree.suite.condition[0].clauses[0].jours[0]');
    expect(lue(clause({ heures_ouvrees: 'outside' })).ok).toBe(true);
    expect(lue(clause({ heure: '09:30', operateur: 'after' })).ok).toBe(true);
    expect(refusDeLecture(clause({ heure: '9:30', operateur: 'after' })).chemin).toBe('entree.suite.condition[0].clauses[0].heure');
    expect(refusDeLecture(clause({ heure: '24:00', operateur: 'before' })).chemin).toBe('entree.suite.condition[0].clauses[0].heure');
    expect(lue(clause({ coordonnees: 'has_bsuid' })).ok).toBe(true);
  });
});

describe('lireRecette : les sorties d’un agent', () => {
  it('🔴 une sortie de la plateforme ne se donne qu’avec « sorties » : sinon on croirait garder les fins d’avant', () => {
    const r = refusDeLecture(parMessage({ agent: { agent_id: AGENT }, si_humain: humain } as Etape));
    expect(r.chemin).toBe('entree.suite.sorties');
    expect(r.message).toContain('ne mènent alors nulle part');
    expect(lue(parMessage({ agent: { agent_id: AGENT }, sorties: [], si_humain: humain })).ok).toBe(true);
  });

  it('les règles suivies : un code de règle, une fois chacune, 12 au plus, jamais celui d’une sortie de la plateforme', () => {
    const sorties = (s: unknown) => parMessage({ agent: { agent_id: AGENT }, sorties: s } as Etape);
    expect(refusDeLecture(sorties([{ code: 'humain', suite: humain }])).message).toContain('sa suite est « si_humain »');
    expect(refusDeLecture(sorties([{ code: 'devis', suite: humain }, { code: 'devis', suite: humain }])).message).toContain('figure deux fois');
    expect(refusDeLecture(sorties([{ code: 'Devis !', suite: humain }])).chemin).toBe('entree.suite.sorties[0].code');
    expect(refusDeLecture(sorties([{ code: 'devis' }])).chemin).toBe('entree.suite.sorties[0].suite');
    const treize = Array.from({ length: SORTIES_AGENT_MAX + 1 }, (_, i) => ({ code: `r${i}`, suite: humain }));
    expect(refusDeLecture(sorties(treize)).message).toContain(`${SORTIES_AGENT_MAX} au plus`);
    expect(refusDeLecture(sorties('devis')).chemin).toBe('entree.suite.sorties');
  });

  it('🔴 referencesDe voit ce qui part vers un tiers sous une famille, sous « Sinon » et sous une sortie d’agent', () => {
    const email: Etape = { email: { boite: BOITE, modele: MODELE_EMAIL, destinataires: [{ champ: 'email' }] } };
    const sousFamille = referencesDe(parMessage({ condition: [{ clauses: [{ champ: 'ville', operateur: 'eq', valeur: 'Paris' }], suite: email }] }));
    expect(sousFamille.boites).toEqual([BOITE]);
    expect(sousFamille.champs).toEqual(['ville', 'email']);
    expect(referencesDe(parMessage({ condition: [{ clauses: [] }], sinon: email })).boites).toEqual([BOITE]);
    expect(referencesDe(parMessage({ agent: { agent_id: AGENT }, sorties: [{ code: 'devis', suite: email }] })).boites).toEqual([BOITE]);
    expect(referencesDe(parMessage({ agent: { agent_id: AGENT }, sorties: [], si_echec: email })).boites).toEqual([BOITE]);
    // Les champs système ne sont pas des champs de l'espace : ils ne se cherchent pas dans sa liste.
    expect(referencesDe(parMessage({ condition: [{ clauses: [{ champ: 'systeme:pays', operateur: 'is_one_of', valeurs: ['FR'] }] }] })).champs).toEqual([]);
  });
});

describe('compilerRecette : la Condition que le panneau pose', () => {
  it('une famille sans nom s’écrit sous la forme d’avant les familles, sa sortie `true` ; « Sinon » est `false`', () => {
    const g = compile(parMessage({ condition: [{ clauses: [{ champ: 'ville', operateur: 'eq', valeur: 'Paris' }], suite: message('A') }], sinon: message('B') }));
    expect(parseGraph(g)).not.toBeNull();
    const c = bloc(g, 'condition');
    expect(c.data).toEqual({ match: 'all', clauses: [{ kind: 'field', key: 'ville', op: 'eq', value: 'Paris' }] });
    expect(g.edges.filter((e) => e.source === c.id).map((e) => e.sourceHandle).sort()).toEqual(['false', 'true']);
  });

  it('des familles : un code stable chacune (la première `true`), leur nom, ET ou OU, et la poignée `famille:<code>`', () => {
    const g = compile(parMessage(qualification()));
    const c = bloc(g, 'condition');
    expect(c.data).toEqual({
      familles: [
        { code: 'true', nom: 'Parisiens', groupe: { match: 'all', clauses: [{ kind: 'field', key: 'ville', op: 'eq', value: 'Paris' }, { kind: 'field', key: 'age', op: 'gte', value: '18', valueType: 'number' }] } },
        { code: 'f2', nom: 'Fidèles', groupe: { match: 'any', clauses: [{ kind: 'tag', op: 'has', tag: 'vip' }, { kind: 'field', key: 'client', op: 'is_true' }] } },
      ],
    });
    expect(g.edges.filter((e) => e.source === c.id).map((e) => e.sourceHandle)).toEqual(['true', 'famille:f2', 'false']);
    // Le moteur prend la PREMIÈRE famille vraie, sinon « Sinon » : la recette ne décide rien d'autre que le panneau.
    expect(brancheDe(g, contexte({ fields: { ville: 'Paris', age: '30' }, tags: ['vip'] }))).toBe('Bienvenue à Paris');
    expect(brancheDe(g, contexte({ fields: { ville: 'Paris', age: '12' }, tags: ['vip'] }))).toBe('Merci de votre fidélité');
    expect(brancheDe(g, contexte({ fields: { client: 'oui' } }))).toBe('Merci de votre fidélité');
    expect(brancheDe(g, contexte())).toBe('Bonjour');
  });

  it('la forme de chaque condition, comme le panneau la pose selon le type du champ', () => {
    const une = (c: unknown) => bloc(compile(parMessage({ condition: [{ clauses: [c] }] } as unknown as Etape)), 'condition').data.clauses;
    expect(une({ champ: 'derniere_visite', operateur: 'older_than', duree: { valeur: 7, unite: 'days' } })).toEqual([{ kind: 'datetime', key: 'derniere_visite', op: 'older_than', amount: 7, unit: 'days' }]);
    expect(une({ champ: 'rendez_vous', operateur: 'before', valeur: 'now' })).toEqual([{ kind: 'datetime', key: 'rendez_vous', op: 'before', value: 'now' }]);
    expect(une({ champ: 'derniere_visite', operateur: 'empty' })).toEqual([{ kind: 'datetime', key: 'derniere_visite', op: 'empty' }]);
    expect(une({ champ: 'age', operateur: 'not_empty' })).toEqual([{ kind: 'field', key: 'age', op: 'not_empty', valueType: 'number' }]);
    expect(une({ champ: 'commande', operateur: 'contains', valeur: 'livree' })).toEqual([{ kind: 'field', key: 'commande', op: 'contains', value: 'livree' }]);
    expect(une({ champ: 'site', operateur: 'not_contains', valeur: 'http:' })).toEqual([{ kind: 'field', key: 'site', op: 'not_contains', value: 'http:' }]);
    expect(une({ champ: 'phone', operateur: 'contains', valeur: '+33' })).toEqual([{ kind: 'field', key: 'phone', op: 'contains', value: '+33' }]);
    expect(une({ champ: 'systeme:dernier_message_recu', operateur: 'newer_than', duree: { valeur: 2, unite: 'hours' } })).toEqual([{ kind: 'dernier_message_recu', op: 'newer_than', amount: 2, unit: 'hours' }]);
    expect(une({ champ: 'systeme:langue_detectee', operateur: 'is_not', valeur: 'fr' })).toEqual([{ kind: 'langue_detectee', op: 'is_not', value: 'fr' }]);
    expect(une({ champ: 'systeme:pays', operateur: 'is_one_of', valeurs: ['FR', 'BE'] })).toEqual([{ kind: 'pays', op: 'is_one_of', values: ['FR', 'BE'] }]);
    expect(une({ champ: 'systeme:statut_conversation', operateur: 'is_not', valeur: 'en_attente' })).toEqual([{ kind: 'statut_conversation', op: 'is_not', value: 'en_attente' }]);
    expect(une({ analyse: 'analyse_resolue', operateur: 'is_false' })).toEqual([{ kind: 'field', key: 'analyse_resolue', op: 'is_false', value: '' }]);
    expect(une({ jour: 'is_one_of', jours: [6, 0] })).toEqual([{ kind: 'weekday', op: 'is_one_of', days: [6, 0] }]);
    expect(une({ jour: 'is_weekend' })).toEqual([{ kind: 'weekday', op: 'is_weekend' }]);
    expect(une({ heures_ouvrees: 'within' })).toEqual([{ kind: 'business_hours', op: 'within' }]);
    expect(une({ heure: '18:00', operateur: 'before' })).toEqual([{ kind: 'time_of_day', op: 'before', time: '18:00' }]);
    expect(une({ coordonnees: 'has_phone' })).toEqual([{ kind: 'identity', op: 'has_phone' }]);
    expect(une({ etiquette: 'vip', operateur: 'not_has' })).toEqual([{ kind: 'tag', op: 'not_has', tag: 'vip' }]);
    expect(une({ champ: 'client', operateur: 'is_false' })).toEqual([{ kind: 'field', key: 'client', op: 'is_false' }]);
  });

  it('🔴 un champ lu est un champ de l’espace, et l’opérateur est celui que le panneau propose pour son type', () => {
    const avec = (c: unknown, r?: ReferencesResolues) => refusDe(parMessage({ condition: [{ clauses: [c] }] } as unknown as Etape), r);
    expect(avec({ champ: 'inconnu', operateur: 'empty' })).toMatchObject({ code: 'field_unknown', chemin: 'entree.suite.condition[0].clauses[0].champ' });
    // `wa_id` : le panneau ne le propose pas, le moteur ne le résout pas.
    expect(avec({ champ: 'wa_id', operateur: 'empty' })).toMatchObject({ code: 'field_unknown' });
    expect(avec({ champ: 'age', operateur: 'contains', valeur: '1' })).toMatchObject({ code: 'invalid_body', chemin: 'entree.suite.condition[0].clauses[0].operateur' });
    expect(avec({ champ: 'age', operateur: 'eq', valeur: 'majeur' })).toMatchObject({ code: 'invalid_body', chemin: 'entree.suite.condition[0].clauses[0].valeur' });
    expect(avec({ champ: 'ville', operateur: 'after', valeur: 'now' })).toMatchObject({ code: 'invalid_body', chemin: 'entree.suite.condition[0].clauses[0].operateur' });
    expect(avec({ champ: 'derniere_visite', operateur: 'contains', valeur: '2026' })).toMatchObject({ chemin: 'entree.suite.condition[0].clauses[0].operateur' });
    expect(avec({ champ: 'client', operateur: 'eq', valeur: 'oui' })).toMatchObject({ chemin: 'entree.suite.condition[0].clauses[0].operateur' });
    expect(avec({ champ: 'commande', operateur: 'eq', valeur: '{}' })).toMatchObject({ chemin: 'entree.suite.condition[0].clauses[0].operateur' });
    // Sans les types de l'espace, une condition sur un champ ne se juge pas : refusée, jamais devinée.
    expect(avec({ champ: 'ville', operateur: 'empty' }, refs({ typesChamps: undefined }))).toMatchObject({ code: 'invalid_body', chemin: 'entree.suite.condition[0].clauses[0].champ' });
    // Ce qui ne lit aucun champ de l'espace se juge sans eux.
    expect(compilerRecette(parMessage({ condition: [{ clauses: [{ etiquette: 'vip', operateur: 'has' }] }] }), refs({ typesChamps: undefined }), null).ok).toBe(true);
  });

  it('🔴 une clause posée quand le champ avait un autre type est refusée à la réécriture, jamais retypée (relecture de la 7g-9)', () => {
    const posee = (clause: Record<string, unknown>): WorkflowGraph => ({
      nodes: [
        { id: 'm', type: 'quick_message', position: { x: 0, y: 0 }, data: { body: 'Bonjour', quickReplies: [] } },
        { id: 'c', type: 'condition', position: { x: 1, y: 0 }, data: { match: 'all', clauses: [clause] } },
        { id: 'o', type: 'quick_message', position: { x: 2, y: 0 }, data: { body: 'OUI', quickReplies: [] } },
      ],
      edges: [{ id: 'e0', source: 'm', target: 'c' }, { id: 'e1', source: 'c', target: 'o', sourceHandle: 'true' }],
    });
    const reecrire = (g: WorkflowGraph, type: string) => {
      const relue = decompilerGraphe(g);
      if (!relue.ok) throw new Error('relecture attendue');
      return compilerRecette(relue.valeur, refs({ champs: new Set([...TYPES.map(([k]) => k), 'code']), typesChamps: new Map([...TYPES, ['code', type]]) }), g);
    };
    // Posée en nombre, le champ devenu texte : la fiche « 18 » prenait « Oui » (018 = 18 en nombre), elle ne le prendrait plus.
    const enNombre = posee({ kind: 'field', key: 'code', op: 'eq', value: '018', valueType: 'number' });
    expect(reecrire(enNombre, 'text')).toMatchObject({
      ok: false, code: 'invalid_body', chemin: 'entree.suite.condition[0].clauses[0].champ', message: expect.stringContaining('au type actuel du champ'),
    });
    expect(reecrire(enNombre, 'number').ok).toBe(true);
    // L'inverse, et une date devenue texte (« vide » se dit pour les deux, mais ne se lit pas pareil).
    const enTexte = posee({ kind: 'field', key: 'code', op: 'eq', value: '018' });
    expect(reecrire(enTexte, 'number')).toMatchObject({ ok: false, code: 'invalid_body' });
    expect(reecrire(enTexte, 'text').ok).toBe(true);
    expect(reecrire(posee({ kind: 'datetime', key: 'code', op: 'empty' }), 'text')).toMatchObject({ ok: false, code: 'invalid_body' });
    // Un opérateur que le moteur ne lit qu'en nombre l'est sans `valueType` : recompilé en nombre, il ne change rien.
    expect(reecrire(posee({ kind: 'field', key: 'code', op: 'gt', value: '17' }), 'number').ok).toBe(true);
  });
});

describe('compilerRecette : les suites des sorties d’un agent', () => {
  it('sans « sorties », comme avant : les règles, l’escalade et le délai vers une fin silencieuse, les pannes sans arête', () => {
    const g = compile(parMessage({ agent: { agent_id: AGENT } }));
    const a = bloc(g, 'agent');
    expect(g.edges.filter((e) => e.source === a.id).map((e) => e.sourceHandle).sort()).toEqual(['sortie:devis', 'sortie:humain', 'sortie:rdv', 'timeout']);
    expect(new Set(g.edges.filter((e) => e.source === a.id).map((e) => e.target)).size).toBe(1);
  });

  it('avec « sorties », le câblage du panneau : chaque sortie donnée vers sa suite, aucune fin, les autres sans arête', () => {
    const g = compile(parMessage(agentAvecSuites()));
    const a = bloc(g, 'agent');
    expect(a.data).toMatchObject({ agentId: AGENT, agentLabel: 'Conseiller', sorties: [{ code: 'devis', label: 'Veut un devis' }, { code: 'rdv', label: 'RDV pris' }] });
    expect(g.edges.filter((e) => e.source === a.id).map((e) => e.sourceHandle)).toEqual(['sortie:devis', 'sortie:humain', 'timeout']);
    expect(g.nodes.some((n) => n.data.name === 'Fin du parcours')).toBe(false);
    const apresDevis = g.nodes.find((n) => n.id === nextNodeByHandle(g, a.id, 'sortie:devis'))!;
    expect(apresDevis.data).toMatchObject({ actionKind: 'add_tag', tag: 'devis' });
    // Toutes les sorties de la plateforme, chacune à sa poignée.
    const toutes = compile(parMessage({ agent: { agent_id: AGENT }, sorties: [], si_humain: humain, sans_reponse: humain, sans_source: humain, si_plafond: humain, si_echec: humain }));
    const b = bloc(toutes, 'agent');
    expect(toutes.edges.filter((e) => e.source === b.id).map((e) => e.sourceHandle)).toEqual(['sortie:humain', 'timeout', 'sortie:sans_source', 'sortie:plafond', 'sortie:echec']);
  });

  it('🔴 une règle suivie est une règle de CET agent ; l’agent est un agent actif de l’espace', () => {
    expect(refusDe(parMessage({ agent: { agent_id: AGENT }, sorties: [{ code: 'commande', suite: humain }] })))
      .toMatchObject({ code: 'invalid_body', chemin: 'entree.suite.sorties[0].code', message: expect.stringContaining('« devis », « rdv »') });
    expect(refusDe(parMessage({ agent: { agent_id: AUTRE_AGENT }, sorties: [{ code: 'devis', suite: humain }] })).message).toContain('il n’en a aucune');
    expect(refusDe(parMessage({ agent: { agent_id: '22222222-2222-4333-8444-555555555555' }, sorties: [] }))).toMatchObject({ code: 'agent_unavailable' });
  });
});

describe('decompilerGraphe : un scénario de la console qui porte une Condition ou un agent', () => {
  /** Un graphe de la console : un message, puis le bloc donné, puis ses suites. */
  const console_ = (b: { id: string; type: string; data: Record<string, unknown> }, suites: Array<[string, string | undefined]>): WorkflowGraph => ({
    nodes: [
      { id: 'm', type: 'quick_message', position: { x: 0, y: 0 }, data: { body: 'Bonjour', quickReplies: [] } },
      { id: b.id, type: b.type as 'condition', position: { x: 1, y: 0 }, data: b.data },
      ...suites.map(([id], i) => ({ id, type: 'quick_message' as const, position: { x: 2, y: i }, data: { body: id, quickReplies: [] } })),
    ],
    edges: [{ id: 'e0', source: 'm', target: b.id }, ...suites.map(([id, handle], i) => ({ id: `e${i + 1}`, source: b.id, target: id, ...(handle ? { sourceHandle: handle } : {}) }))],
  });

  it('des familles aux codes de la console se relisent, et la recompilation garde la même branche pour chaque contact', () => {
    const g = console_({
      id: 'c', type: 'condition', data: {
        familles: [
          { code: 'fk3x9q2', nom: ' Lyonnais ', groupe: { match: 'all', clauses: [{ kind: 'field', key: 'ville', op: 'eq', value: 'Lyon' }] } },
          { code: 'true', nom: '', groupe: { match: 'any', clauses: [{ kind: 'datetime', key: 'derniere_visite', op: 'older_than', amount: 30, unit: 'days' }, { kind: 'field', key: 'age', op: 'lt', value: '18', valueType: 'number' }] } },
        ],
      },
    }, [['lyon', 'famille:fk3x9q2'], ['autre', 'true'], ['sinon', 'false']]);
    const relue = decompilerGraphe(g);
    expect(relue).toEqual({
      ok: true,
      valeur: {
        message: { texte: 'Bonjour' },
        suite: {
          condition: [
            { nom: 'Lyonnais', clauses: [{ champ: 'ville', operateur: 'eq', valeur: 'Lyon' }], suite: message('lyon') },
            { combiner: 'any', clauses: [{ champ: 'derniere_visite', operateur: 'older_than', duree: { valeur: 30, unite: 'days' } }, { champ: 'age', operateur: 'lt', valeur: '18' }], suite: message('autre') },
          ],
          sinon: message('sinon'),
        },
      },
    });
    if (!relue.ok) throw new Error('relecture attendue');
    const recompile = compile(relue.valeur, g);
    for (const ctx of [contexte({ fields: { ville: 'Lyon' } }), contexte({ fields: { age: '12' } }), contexte({ fields: { derniere_visite: '2026-01-01' } }), contexte()]) {
      expect(brancheDe(recompile, ctx)).toBe(brancheDe(g, ctx));
    }
    // Une condition ne retient personne : son id suit son chemin, celui du bloc de la console.
    expect(bloc(recompile, 'condition').id).toBe('c');
  });

  it('ce que le moteur lit autrement que la recette ne l’écrirait reste à la console', () => {
    const avec = (data: Record<string, unknown>, suites: Array<[string, string | undefined]> = []) => decompilerGraphe(console_({ id: 'c', type: 'condition', data }, suites));
    const indescriptible = expect.objectContaining({ ok: false, code: 'scenario_not_describable' });
    // 🔴 Le consentement n'entre jamais dans une recette.
    expect(avec({ clauses: [{ kind: 'optin', value: 'opted_in' }] })).toMatchObject({ ok: false, message: expect.stringContaining('consentement') });
    // Une famille que le moteur écarte (au-delà de dix), une sortie qu'il ne prend pas, une suite libre.
    expect(avec({ familles: Array.from({ length: 11 }, (_, i) => ({ code: `f${i}`, nom: '', groupe: { match: 'all', clauses: [] } })) })).toEqual(indescriptible);
    expect(avec({ clauses: [] }, [['x', 'famille:fantome']])).toEqual(indescriptible);
    expect(avec({ clauses: [] }, [['x', undefined]])).toEqual(indescriptible);
    // Une valeur vide (le moteur ne contraint rien), une date posée sur une clause « champ » (jamais vraie), une valeur
    // qui n'est pas un texte (jamais vraie), une étiquette entourée d'espaces (jamais posée ainsi).
    expect(avec({ clauses: [{ kind: 'field', key: 'ville', op: 'contains', value: '' }] })).toEqual(indescriptible);
    expect(avec({ clauses: [{ kind: 'field', key: 'derniere_visite', op: 'after', value: 'now' }] })).toEqual(indescriptible);
    expect(avec({ clauses: [{ kind: 'field', key: 'age', op: 'eq', value: 18, valueType: 'number' }] })).toEqual(indescriptible);
    expect(avec({ clauses: [{ kind: 'tag', op: 'has', tag: ' vip' }] })).toEqual(indescriptible);
    expect(avec({ clauses: [{ kind: 'weekday', op: 'is_one_of', days: [] }] })).toEqual(indescriptible);
    // Un nombre comparé en texte : l'opérateur n'est pas celui que le panneau propose pour un nombre.
    expect(avec({ clauses: [{ kind: 'field', key: 'age', op: 'contains', value: '1', valueType: 'number' }] })).toEqual(indescriptible);
    // Une date « maintenant » se relit `now`, absente comme écrite ; une durée sans unité est en minutes, comme le moteur.
    expect(avec({ clauses: [{ kind: 'datetime', key: 'derniere_visite', op: 'before' }] })).toMatchObject({ ok: true, valeur: { suite: { condition: [{ clauses: [{ valeur: 'now' }] }] } } });
    expect(avec({ clauses: [{ kind: 'datetime', key: 'derniere_visite', op: 'newer_than', amount: 90 }] })).toMatchObject({ ok: true, valeur: { suite: { condition: [{ clauses: [{ duree: { valeur: 90, unite: 'minutes' } }] }] } } });
    // Le statut de la conversation se relit, sauf une valeur ou un opérateur que le moteur tient pour faux.
    expect(avec({ clauses: [{ kind: 'statut_conversation', op: 'is', value: 'en_attente' }] }))
      .toMatchObject({ ok: true, valeur: { suite: { condition: [{ clauses: [{ champ: 'systeme:statut_conversation', operateur: 'is', valeur: 'en_attente' }] }] } } });
    expect(avec({ clauses: [{ kind: 'statut_conversation', op: 'is', value: 'perdue' }] })).toEqual(indescriptible);
    expect(avec({ clauses: [{ kind: 'statut_conversation', op: 'empty' }] })).toEqual(indescriptible);
    // La dernière analyse se relit par la lecture du moteur, sa valeur ramenée à la sienne.
    const [a, b] = INTENTS;
    expect(avec({ clauses: [{ kind: 'field', key: 'analyse_intention', op: 'in', value: `${a}, ${b}` }] }))
      .toMatchObject({ ok: true, valeur: { suite: { condition: [{ clauses: [{ analyse: 'analyse_intention', operateur: 'in', valeur: `${a},${b}` }] }] } } });
  });

  it('une sortie que la recette ne dit pas reste à la console, même quand son bloc est atteint autrement', () => {
    // La flèche inconnue mène au bloc où « Si réunie » mène aussi : sans la garde, elle disparaîtrait à la recompilation.
    const g: WorkflowGraph = {
      nodes: [
        { id: 'm', type: 'quick_message', position: { x: 0, y: 0 }, data: { body: 'Bonjour', quickReplies: [] } },
        { id: 'c', type: 'condition', position: { x: 1, y: 0 }, data: { clauses: [] } },
        { id: 'x', type: 'quick_message', position: { x: 2, y: 0 }, data: { body: 'x', quickReplies: [] } },
      ],
      edges: [{ id: 'e0', source: 'm', target: 'c' }, { id: 'e1', source: 'c', target: 'x', sourceHandle: 'true' }, { id: 'e2', source: 'c', target: 'x', sourceHandle: 'famille:fantome' }],
    };
    expect(decompilerGraphe(g)).toMatchObject({ ok: false, code: 'scenario_not_describable' });
    expect(decompilerGraphe({ ...g, edges: [g.edges[0]!, g.edges[1]!, { id: 'e2', source: 'c', target: 'x' }] })).toMatchObject({ ok: false, code: 'scenario_not_describable' });
  });

  it('🔴 la suite libre d’un agent reçoit toute sortie non reliée (`advance`) : elle reste à la console', () => {
    const g: WorkflowGraph = {
      nodes: [
        { id: 'm', type: 'quick_message', position: { x: 0, y: 0 }, data: { body: 'Bonjour', quickReplies: [] } },
        { id: 'a', type: 'agent', position: { x: 1, y: 0 }, data: { agentId: AGENT, agentLabel: 'Conseiller', sorties: [{ code: 'devis', label: 'Veut un devis' }] } },
        { id: 'd', type: 'quick_message', position: { x: 2, y: 0 }, data: { body: 'd', quickReplies: [] } },
      ],
      edges: [{ id: 'e0', source: 'm', target: 'a' }, { id: 'e1', source: 'a', target: 'd', sourceHandle: 'sortie:devis' }, { id: 'e2', source: 'a', target: 'd' }],
    };
    expect(decompilerGraphe(g)).toMatchObject({ ok: false, code: 'scenario_not_describable', message: expect.stringContaining('suite libre') });
  });

  it('une règle d’arrêt au code d’une sortie de la plateforme se lit par elle', () => {
    const g: WorkflowGraph = {
      nodes: [
        { id: 'm', type: 'quick_message', position: { x: 0, y: 0 }, data: { body: 'Bonjour', quickReplies: [] } },
        { id: 'a', type: 'agent', position: { x: 1, y: 0 }, data: { agentId: AGENT, agentLabel: 'Conseiller', sorties: [{ code: 'humain', label: 'Un humain' }] } },
        { id: 'h', type: 'quick_message', position: { x: 2, y: 0 }, data: { body: 'h', quickReplies: [] } },
      ],
      edges: [{ id: 'e0', source: 'm', target: 'a' }, { id: 'e1', source: 'a', target: 'h', sourceHandle: 'sortie:humain' }],
    };
    expect(decompilerGraphe(g)).toEqual({ ok: true, valeur: { message: { texte: 'Bonjour' }, suite: { agent: { agent_id: AGENT }, sorties: [], si_humain: message('h') } } });
  });

  it('🔴 un agent : la fin d’avant se relit `{ agent }` à l’identique seulement ; sinon ses sorties reliées, exactement', () => {
    const agent = (suites: Array<[string, string | undefined]>, fin?: string[]) => {
      const g = console_({ id: 'a', type: 'agent', data: { agentId: AGENT, agentLabel: 'Conseiller', sorties: [{ code: 'devis', label: 'Veut un devis' }, { code: 'rdv', label: 'RDV pris' }] } }, suites);
      if (!fin) return decompilerGraphe(g);
      return decompilerGraphe({
        nodes: [...g.nodes, { id: 'fin', type: 'action', position: { x: 3, y: 0 }, data: { name: 'Fin du parcours' } }],
        edges: [...g.edges, ...fin.map((h) => ({ id: `fin-${h}`, source: 'a', target: 'fin', sourceHandle: h }))],
      });
    };
    expect(agent([], ['sortie:devis', 'sortie:rdv', 'sortie:humain', 'timeout'])).toMatchObject({ ok: true, valeur: { suite: { agent: { agent_id: AGENT } } } });
    // Une règle qui n'allait pas à la fin passait à l'équipe : la relire `{ agent }` la ferait finir en silence.
    expect(agent([], ['sortie:devis', 'sortie:humain', 'timeout'])).toMatchObject({ ok: false, code: 'scenario_not_describable' });
    expect(agent([['repli', 'sortie:echec']], ['sortie:devis', 'sortie:rdv', 'sortie:humain', 'timeout'])).toMatchObject({ ok: false, code: 'scenario_not_describable' });
    // Aucune arête : chaque sortie ne mène nulle part, et la recette le dit (`sorties` vide), au lieu d'une fin silencieuse.
    expect(agent([])).toEqual({ ok: true, valeur: { message: { texte: 'Bonjour' }, suite: { agent: { agent_id: AGENT }, sorties: [] } } });
    expect(agent([['d', 'sortie:devis'], ['p', 'sortie:plafond']])).toEqual({
      ok: true, valeur: { message: { texte: 'Bonjour' }, suite: { agent: { agent_id: AGENT }, sorties: [{ code: 'devis', suite: message('d') }], si_plafond: message('p') } },
    });
    expect(agent([['x', undefined]])).toMatchObject({ ok: false, code: 'scenario_not_describable' });
    expect(agent([['x', 'sortie:inconnue']])).toMatchObject({ ok: false, code: 'scenario_not_describable' });
  });

  it('🔴 recompilée, une relecture explicite redonne le même câblage : rien ne finit en silence qui passait à l’équipe', () => {
    const g: WorkflowGraph = {
      nodes: [
        { id: 'm', type: 'quick_message', position: { x: 0, y: 0 }, data: { body: 'Bonjour', quickReplies: [] } },
        { id: 'a', type: 'agent', position: { x: 1, y: 0 }, data: { agentId: AGENT, agentLabel: 'Conseiller', sorties: [{ code: 'devis', label: 'Veut un devis' }, { code: 'rdv', label: 'RDV pris' }] } },
        { id: 't', type: 'action', position: { x: 2, y: 0 }, data: { actionKind: 'add_tag', tag: 'devis' } },
      ],
      edges: [{ id: 'e0', source: 'm', target: 'a' }, { id: 'e1', source: 'a', target: 't', sourceHandle: 'sortie:devis' }],
    };
    const relue = decompilerGraphe(g);
    if (!relue.ok) throw new Error('relecture attendue');
    const recompile = compile(relue.valeur, g);
    const a = bloc(recompile, 'agent');
    expect(a.id).toBe('a');
    expect(recompile.edges.filter((e) => e.source === 'a').map((e) => e.sourceHandle)).toEqual(['sortie:devis']);
  });
});

/**
 * 🔴 LA COPIE FIGÉE DES RÈGLES D'UN AGENT (relecture de la 7g-9, R1, défaut d'avant en production). Le bloc garde la copie
 * des règles prise quand l'agent a été choisi ; la relecture s'y juge, la compilation relie les règles de la fiche. Réécrire
 * `{ agent }` sur une copie qui n'est plus la fiche reliait une règle ajoutée depuis (qui passe à l'équipe) à la fin
 * silencieuse, et changeait l'id du bloc : c'est refusé, avec les deux issues.
 */
describe('🔴 la copie figée des règles d’un agent : `{ agent }` ne se réécrit pas sur des règles qui ont changé (R1)', () => {
  // La console : un bloc qui n'a recopié que « devis » ; la fiche de l'agent a gagné « rdv » depuis.
  const fige = (): WorkflowGraph => ({
    nodes: [
      { id: 'm', type: 'quick_message', position: { x: 0, y: 0 }, data: { body: 'Bonjour', quickReplies: [] } },
      { id: 'a', type: 'agent', position: { x: 1, y: 0 }, data: { agentId: AGENT, agentLabel: 'Conseiller', sorties: [{ code: 'devis', label: 'Veut un devis' }] } },
      { id: 'fin', type: 'action', position: { x: 2, y: 0 }, data: { name: 'Fin du parcours' } },
    ],
    edges: [
      { id: 'e0', source: 'm', target: 'a' },
      ...['sortie:devis', 'sortie:humain', 'timeout'].map((h) => ({ id: `e-${h}`, source: 'a', target: 'fin', sourceHandle: h })),
    ],
  });

  it('relue `{ agent }`, sa réécriture est refusée, même déplacée : « rdv », qui passe à l’équipe, ne finit pas en silence', () => {
    const g = fige();
    const relue = decompilerGraphe(g);
    expect(relue).toMatchObject({ ok: true, valeur: { suite: { agent: { agent_id: AGENT } } } });
    if (!relue.ok) return;
    const r = compilerRecette(relue.valeur, refs(), g);
    expect(r).toMatchObject({ ok: false, code: 'invalid_body', chemin: 'entree.suite.agent' });
    expect(!r.ok && r.message).toContain('(le bloc : « devis » ; l’agent : « devis », « rdv »)');
    expect(!r.ok && r.message).toContain('« Mettre à jour les sorties du bloc »');
    // Une étape insérée au-dessus déplace le bloc : le même refus.
    expect(compilerRecette(parMessage({ action: [{ etiquette: 'arrive' }], suite: { agent: { agent_id: AGENT } } }), refs(), g))
      .toMatchObject({ ok: false, code: 'invalid_body', chemin: 'entree.suite.suite.agent' });
  });

  it('les deux issues : « sorties » écrit le câblage voulu ; une copie mise à jour se réécrit `{ agent }` et garde son id', () => {
    const g = fige();
    const explicite = compile(parMessage({ agent: { agent_id: AGENT }, sorties: [{ code: 'rdv', suite: humain }] }), g);
    expect(explicite.edges.filter((e) => e.source === bloc(explicite, 'agent').id).map((e) => e.sourceHandle)).toEqual(['sortie:rdv']);
    const aJour: WorkflowGraph = {
      nodes: g.nodes.map((n) => (n.id === 'a' ? { ...n, data: { ...n.data, sorties: [{ code: 'devis', label: 'Veut un devis' }, { code: 'rdv', label: 'RDV pris' }] } } : n)),
      edges: [...g.edges, { id: 'e-rdv', source: 'a', target: 'fin', sourceHandle: 'sortie:rdv' }],
    };
    const relue = decompilerGraphe(aJour);
    if (!relue.ok) throw new Error('relecture attendue');
    expect(bloc(compile(relue.valeur, aJour), 'agent').id).toBe('a');
  });

  it('une recette de l’API : l’agent gagne une règle, la réécriture de `{ agent }` est refusée', () => {
    const uneRegle = refs({ agents: new Map([[AGENT, { actif: true, label: 'Conseiller', sorties: [{ code: 'devis', label: 'Veut un devis' }] }]]) });
    const avant = compile(parMessage({ agent: { agent_id: AGENT } }), null, uneRegle);
    expect(compilerRecette(parMessage({ agent: { agent_id: AGENT } }), uneRegle, avant).ok).toBe(true);
    expect(compilerRecette(parMessage({ agent: { agent_id: AGENT } }), refs(), avant)).toMatchObject({ ok: false, code: 'invalid_body' });
  });
});

describe('🔴 l’identifiant d’un bloc qui retient un contact suit sa sous-recette, quand une famille s’insère ou change d’ordre', () => {
  const attente = (n: number): Etape => ({ attente: { valeur: n, unite: 'hours' }, suite: message(`après ${n} h`) });
  const deux = (ordre: 'ab' | 'ba' | 'nab'): Etape => {
    const a = { nom: 'A', clauses: [{ etiquette: 'a', operateur: 'has' as const }], suite: attente(2) };
    const b = { nom: 'B', clauses: [{ etiquette: 'b', operateur: 'has' as const }], suite: attente(5) };
    const n = { nom: 'N', clauses: [{ etiquette: 'n', operateur: 'has' as const }], suite: message('nouvelle') };
    return parMessage({ condition: ordre === 'ab' ? [a, b] : ordre === 'ba' ? [b, a] : [n, a, b] });
  };
  const idAttente = (g: WorkflowGraph, heures: number) => g.nodes.find((x) => x.type === 'wait' && x.data.delay === heures)!.id;

  it('réordonner ou insérer une famille au-dessus : chaque Attente garde son id, la mise en ligne ne perd personne', () => {
    const avant = compile(deux('ab'));
    for (const ordre of ['ba', 'nab'] as const) {
      const apres = compile(deux(ordre), avant);
      expect(idAttente(apres, 2)).toBe(idAttente(avant, 2));
      expect(idAttente(apres, 5)).toBe(idAttente(avant, 5));
      expect(blocsQuiRetiennentPerdus(avant, apres)).toEqual([]);
    }
  });

  it('une étape insérée au-dessus d’un agent qui a des suites : l’agent et son Attente gardent leur id', () => {
    const avecAttente: Etape = { agent: { agent_id: AGENT }, sorties: [{ code: 'devis', suite: attente(3) }] };
    const avant = compile(parMessage(avecAttente));
    const apres = compile(parMessage({ action: [{ etiquette: 'arrive' }], suite: avecAttente }), avant);
    expect(bloc(apres, 'agent').id).toBe(bloc(avant, 'agent').id);
    expect(idAttente(apres, 3)).toBe(idAttente(avant, 3));
    expect(blocsQuiRetiennentPerdus(avant, apres)).toEqual([]);
  });
});

/**
 * LE CODE `nod_` D'UN BLOC SUIT SA SOUS-RECETTE (relecture de la 7g-9). C'est l'adresse qu'un « Aller à » d'un autre scénario
 * ou un `/v1/sends` vise : à la règle du chemin seule, les suites des familles (chemin : leur rang) échangeaient leurs codes
 * quand les familles changeaient d'ordre, et une famille insérée au-dessus prenait celui de l'ancienne première.
 */
describe('🔴 le code d’un bloc suit sa sous-recette : réordonner les familles n’échange pas les adresses', () => {
  const famille = (nom: string, texte = `pour ${nom}`) => ({ nom, clauses: [{ etiquette: nom.toLowerCase(), operateur: 'has' as const }], suite: message(texte) });
  const conditions = (...familles: ReturnType<typeof famille>[]): Etape => parMessage({ condition: familles });
  const avecCodes = (g: WorkflowGraph): WorkflowGraph =>
    ({ ...g, nodes: g.nodes.map((n, i) => ({ ...n, data: { ...n.data, code: `nod_abc_${String(i).padStart(26, '0')}` } })) });
  const codeDe = (g: WorkflowGraph, texte: string) => g.nodes.find((n) => n.data.body === texte)?.data.code;

  it('réordonnées ou précédées d’une famille neuve, les suites gardent leur code ; la neuve n’en reprend aucun', () => {
    const avant = avecCodes(compile(conditions(famille('A'), famille('B'))));
    for (const apres of [compile(conditions(famille('B'), famille('A')), avant), compile(conditions(famille('N'), famille('A'), famille('B')), avant)]) {
      expect(codeDe(apres, 'pour A')).toBe(codeDe(avant, 'pour A'));
      expect(codeDe(apres, 'pour B')).toBe(codeDe(avant, 'pour B'));
      expect(codeDe(apres, 'pour N')).toBeUndefined();
    }
  });

  it('une suite retouchée garde le code de son chemin, jamais celui d’une suite partie ailleurs', () => {
    const avant = avecCodes(compile(conditions(famille('A'), famille('B'))));
    expect(codeDe(compile(conditions(famille('A', 'pour A, retouché'), famille('B')), avant), 'pour A, retouché')).toBe(codeDe(avant, 'pour A'));
    const apres = compile(conditions(famille('B'), famille('A', 'pour A, retouché')), avant);
    expect(codeDe(apres, 'pour B')).toBe(codeDe(avant, 'pour B'));
    expect(codeDe(apres, 'pour A, retouché')).toBeUndefined();
    expect(new Set(apres.nodes.map((n) => n.data.code).filter((c) => c !== undefined)).size).toBe(apres.nodes.filter((n) => n.data.code !== undefined).length);
  });
});

describe('🔴 la recette annoncée porte les bornes neuves, au contrat OpenAPI comme à Claude', () => {
  it('create_scenario et le contrat disent les familles, les conditions, les noms, les pays, la durée, les règles suivies', () => {
    const outil = OUTILS.find((o) => o.nom === 'create_scenario')!;
    const annonce = JSON.stringify([outil.entree, outil.description]);
    const contrat = JSON.stringify(z.toJSONSchema(schemaRecetteDoc));
    for (const borne of [FAMILLES_CONDITION_MAX, NOM_FAMILLE_MAX, CLAUSES_FAMILLE_MAX, PAYS_CONDITION_MAX, DUREE_CONDITION_MAX_JOURS, SORTIES_AGENT_MAX]) {
      expect(contrat, String(borne)).toMatch(new RegExp(`(^|[^0-9])${borne}([^0-9]|$)`));
    }
    // Chaque borne à sa place dans le texte : plusieurs valent 10, 12 ou 20, comme des bornes voisines déjà annoncées.
    const texte = `${outil.description} ${String((outil.entree.properties as Record<string, { description?: string }>).entree?.description)}`;
    for (const phrase of [
      `tests 1 to ${FAMILLES_CONDITION_MAX} groups`, `"nom"? (${NOM_FAMILLE_MAX} characters`, `up to ${CLAUSES_FAMILLE_MAX} conditions`,
      `1 to ${PAYS_CONDITION_MAX} two-letter codes`, `${DUREE_CONDITION_MAX_JOURS} days at most`, `{ "code", "suite" }, ${SORTIES_AGENT_MAX} at most`,
    ]) expect(texte, phrase).toContain(phrase);
    for (const mot of ['condition', 'sinon', 'combiner', 'clauses', 'systeme:pays', 'systeme:statut_conversation', ...STATUTS_CONVERSATION, 'sorties', 'si_humain', 'sans_source', 'si_plafond', 'si_echec', 'consent']) {
      expect(annonce, mot).toContain(mot);
    }
    expect(annonce).toContain(AIDE_ANALYSE_CONDITION);
    expect(contrat).toContain('"condition"');
    for (const mot of ['systeme:statut_conversation', ...STATUTS_CONVERSATION]) expect(contrat, mot).toContain(mot);
  });

  it('simulate_scenario dit la sortie d’un agent ; le catalogue de la console nomme les blocs neufs', () => {
    const simuler = OUTILS.find((o) => o.nom === 'simulate_scenario')!;
    const annonce = JSON.stringify([simuler.entree, simuler.description]);
    for (const mot of ['sortie_agent', 'sorties_agent', 'agent_ia', 'never played', 'Condition plays on the fictitious record']) expect(annonce, mot).toContain(mot);
    const quoi = OUTILS_MCP.find((o) => o.nom === 'create_scenario')!.quoi;
    expect(quoi[0]).toContain('conditions, agent IA et ses sorties');
    expect(quoi[1]).toContain('conditions, AI agent and its outputs');
  });
});

describe('🔴 le service : ce qui part vers un tiers sous une Condition ou une sortie d’agent se publie au clic', () => {
  it('écrite par Claude sans brouillon, une recette qui envoie un e-mail sous une famille est refusée', async () => {
    const { d } = depsScenarios({ champs: async () => [{ key: 'ville', type: 'text' }, { key: 'email', type: 'text' }] });
    const email: Etape = { email: { boite: BOITE, modele: MODELE_EMAIL, destinataires: [{ champ: 'email' }] } };
    const corps = { nom: 'Relance', entree: parMessage({ condition: [{ clauses: [{ champ: 'ville', operateur: 'eq', valeur: 'Paris' }], suite: email }] }) };
    expect(await creerScenario(d, TENANT, corps, 'mcp')).toMatchObject({ ok: false, code: 'invalid_body', details: { chemin: 'brouillon' } });
    expect(await creerScenario(d, TENANT, corps, 'mcp', undefined, { brouillon: true })).toMatchObject({ ok: true });
  });

  it('les types des champs viennent de l’espace : un nombre se compare en nombre, un texte refuse « gte »', async () => {
    const { d, store } = depsScenarios({ champs: async () => [{ key: 'age', type: 'number' }, { key: 'ville', type: 'text' }] });
    const avec = (champ: string) => ({ nom: `Age ${champ}`, entree: parMessage({ condition: [{ clauses: [{ champ, operateur: 'gte', valeur: '18' }], suite: humain }] }) });
    expect(await creerScenario(d, TENANT, avec('age'), 'api')).toMatchObject({ ok: true });
    const g = [...store.lignes.values()][0]!.graph;
    expect(bloc(g, 'condition').data.clauses).toEqual([{ kind: 'field', key: 'age', op: 'gte', value: '18', valueType: 'number' }]);
    expect(await creerScenario(d, TENANT, avec('ville'), 'api')).toMatchObject({ ok: false, code: 'invalid_body', details: { chemin: 'entree.suite.condition[0].clauses[0].operateur' } });
    // Un champ du socle (prénom, nom, e-mail) est un texte, même avant sa première écriture.
    expect(await creerScenario(d, TENANT, { nom: 'Prénom', entree: parMessage({ condition: [{ clauses: [{ champ: 'prenom', operateur: 'not_empty' }] }] }) }, 'api')).toMatchObject({ ok: true });
  });
});
