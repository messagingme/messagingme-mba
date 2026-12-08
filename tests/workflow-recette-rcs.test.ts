import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { compilerRecette, decompilerGraphe, type ReferencesResolues } from '../src/workflow/recette-graphe';
import {
  RCS_BOUTONS_AVEC_IMAGE_MAX, RCS_BOUTONS_MAX, RCS_IMAGE_URL_MAX, RCS_LIBELLE_MAX, RCS_TEXTE_AVEC_IMAGE_MAX, RCS_TEXTE_RECETTE_MAX,
  empreinteRecette, lireRecette, referencesDe, schemaRecetteDoc, type Etape,
} from '../src/workflow/recette';
import type { WorkflowGraph } from '../src/workflow/graph';
import { normaliserPostbacks, rcsOutboundSchema } from '../src/rcs/schema';
import { ouvertureFigee } from '../src/workflow/ouverture-api';
import { creerScenario } from '../src/workflow/scenarios-api';
import { AGENT, TENANT, depsScenarios } from './aide/scenarios-api';

/**
 * LE BLOC « MESSAGE RCS » DANS LA RECETTE (lot 7 du CSM virtuel, livraison 7.7, plan `2026-12-08-csm-lot7-rcs.md`). La
 * recette apprend le bloc tel que la console le pose en « Composer ici » : un texte, une image d'en-tête, les six formes de
 * bouton de la bibliothèque, une suite par bouton Réponse (`btn:<i>`, le rang parmi les SEULS boutons Réponse, comme l'envoi
 * les numérote), « Non joignable » (`unreachable`) et « Envoyé » (`sent`). Dans les deux sens, aux bornes de la bibliothèque.
 */
const refs = (): ReferencesResolues => ({
  templates: new Map(), agents: new Map(), champs: new Set(), champsJson: new Set(), formulaires: new Map(),
  boitesEmail: new Set(), modelesEmail: new Set(), appels: new Map(), typesChamps: new Map(),
});
const compile = (e: Etape, precedent: WorkflowGraph | null = null): WorkflowGraph => {
  const c = compilerRecette(e, refs(), precedent);
  if (!c.ok) throw new Error(`compilation refusée : ${c.message}`);
  return c.valeur;
};
const lue = (entree: unknown) => lireRecette({ nom: 'x', entree });
const blocRcs = (g: WorkflowGraph) => g.nodes.find((n) => n.type === 'rcs_message')!;
const avecDonnees = (g: WorkflowGraph, data: Record<string, unknown>): WorkflowGraph =>
  ({ ...g, nodes: g.nodes.map((n) => (n.type === 'rcs_message' ? { ...n, data: { ...n.data, ...data } } : n)) });

const IMAGE = 'https://exemple.fr/visuels/offre.png';
const BOUTONS = [
  { kind: 'reply', text: 'Oui' },
  { kind: 'openUrl', text: 'Voir l’offre', url: 'https://exemple.fr/offre' },
  { kind: 'dial', text: 'Appeler', phoneNumber: '+33123456789' },
  { kind: 'reply', text: 'Non merci' },
  { kind: 'calendar', text: 'Agenda', title: 'Rendez-vous', description: 'En agence', startAt: '2027-01-12T10:00:00', endAt: '{{fin_rdv}}' },
  { kind: 'showLocation', text: 'L’agence', latitude: 48.8566, longitude: 2.3522, label: 'Agence de Paris' },
  { kind: 'requestLocation', text: 'Ma position' },
] as const;
const OFFRE: Etape = {
  rcs: { texte: 'Bonjour {{prenom}}, votre offre vous attend.', boutons: [...BOUTONS] },
  reponses: [
    { texte: 'Oui', suite: { humain: {} } },
    { texte: 'Non merci', suite: { action: [{ etiquette: 'refus_offre' }] } },
  ],
  si_injoignable: { action: [{ etiquette: 'rcs_injoignable' }] },
  suite: { humain: {} },
};

describe('la recette décrit le bloc « Message RCS »', () => {
  it('🔴 elle le lit, le pose comme la console (« Composer ici ») et le relit à l’identique, à empreinte égale', () => {
    expect(lue(OFFRE)).toEqual({ ok: true, valeur: { nom: 'x', entree: OFFRE } });
    const g = compile(OFFRE);
    const bloc = blocRcs(g);
    // Les boutons sans `postbackData` : l'envoi le pose (`rcsOutboundOf`) puis le renumérote (`normaliserPostbacks`).
    expect(bloc.data).toMatchObject({ rcsSource: 'libre', text: OFFRE.rcs.texte, suggestions: BOUTONS });
    expect(bloc.data).not.toHaveProperty('imageUrl');
    expect((bloc.data.suggestions as object[]).some((b) => 'postbackData' in b)).toBe(false);
    const relue = decompilerGraphe(g);
    expect(relue).toEqual({ ok: true, valeur: OFFRE });
    if (relue.ok) expect(empreinteRecette(relue.valeur)).toBe(empreinteRecette(OFFRE));
  });

  it('🔴 ses sorties sont celles de la console : btn:<rang parmi les boutons Réponse>, unreachable, sent', () => {
    const g = compile(OFFRE);
    const id = blocRcs(g).id;
    const poignees = g.edges.filter((e) => e.source === id).map((e) => e.sourceHandle).sort();
    expect(poignees).toEqual(['btn:0', 'btn:1', 'sent', 'unreachable']);
    // « Non merci » est le 4e bouton mais la 2e Réponse : sa suite est sur btn:1, comme le clic que l'envoi numérote.
    const cible = (h: string) => g.nodes.find((n) => n.id === g.edges.find((e) => e.source === id && e.sourceHandle === h)!.target)!;
    expect(cible('btn:1').type).toBe('action');
    expect(cible('btn:0').type).toBe('inbox');
  });

  it('🔴 la numérotation des sorties est celle de l’envoi : un clic trouve sa branche', () => {
    const bloc = blocRcs(compile(OFFRE));
    // Ce que l'envoi fait du bloc (`rcsOutboundOf`) : un postback par défaut, puis la renumérotation des seules réponses.
    const brut = (bloc.data.suggestions as object[]).map((b, i) => ({ ...b, postbackData: `bouton_${i}` }));
    const lu = rcsOutboundSchema.safeParse({ kind: 'text', text: bloc.data.text, suggestions: brut });
    if (!lu.success) throw new Error('message RCS attendu');
    const envoye = normaliserPostbacks(lu.data);
    if (envoye.kind !== 'text') throw new Error('texte attendu');
    expect(envoye.suggestions!.filter((s) => s.kind === 'reply').map((s) => [s.text, s.postbackData]))
      .toEqual([['Oui', 'btn:0'], ['Non merci', 'btn:1']]);
  });

  it('une image d’en-tête : posée en imageUrl, relue telle quelle', () => {
    const carte: Etape = { rcs: { texte: 'Nouvelle collection', image: IMAGE, boutons: [{ kind: 'openUrl', text: 'Voir', url: 'https://exemple.fr' }] }, suite: { humain: {} } };
    const g = compile(carte);
    expect(blocRcs(g).data).toMatchObject({ imageUrl: IMAGE });
    expect(decompilerGraphe(g)).toEqual({ ok: true, valeur: carte });
  });

  it('🔴 les bornes de la bibliothèque, dites à l’écriture', () => {
    const avec = (rcs: unknown) => lue({ rcs, suite: { humain: {} } });
    const lien = (i: number) => ({ kind: 'openUrl', text: `Lien ${i}`, url: 'https://exemple.fr' });
    expect(avec({ texte: 'x'.repeat(RCS_TEXTE_RECETTE_MAX) }).ok).toBe(true);
    expect(avec({ texte: 'x'.repeat(RCS_TEXTE_RECETTE_MAX + 1) })).toMatchObject({ ok: false, chemin: 'entree.rcs.texte' });
    expect(avec({ texte: 'x'.repeat(RCS_TEXTE_AVEC_IMAGE_MAX), image: IMAGE }).ok).toBe(true);
    expect(avec({ texte: 'x'.repeat(RCS_TEXTE_AVEC_IMAGE_MAX + 1), image: IMAGE })).toMatchObject({ ok: false, chemin: 'entree.rcs.texte' });
    expect(avec({ texte: 'x', boutons: Array.from({ length: RCS_BOUTONS_MAX }, (_, i) => lien(i)) }).ok).toBe(true);
    expect(avec({ texte: 'x', boutons: Array.from({ length: RCS_BOUTONS_MAX + 1 }, (_, i) => lien(i)) })).toMatchObject({ ok: false, chemin: 'entree.rcs.boutons' });
    expect(avec({ texte: 'x', image: IMAGE, boutons: Array.from({ length: RCS_BOUTONS_AVEC_IMAGE_MAX }, (_, i) => lien(i)) }).ok).toBe(true);
    expect(avec({ texte: 'x', image: IMAGE, boutons: Array.from({ length: RCS_BOUTONS_AVEC_IMAGE_MAX + 1 }, (_, i) => lien(i)) }))
      .toMatchObject({ ok: false, chemin: 'entree.rcs.boutons' });
    expect(avec({ texte: 'x', boutons: [{ kind: 'openUrl', text: 'x'.repeat(RCS_LIBELLE_MAX), url: 'https://exemple.fr' }] }).ok).toBe(true);
    expect(avec({ texte: 'x', boutons: [{ kind: 'openUrl', text: 'x'.repeat(RCS_LIBELLE_MAX + 1), url: 'https://exemple.fr' }] }).ok).toBe(false);
    // L'image : une adresse https, 255 caractères.
    expect(avec({ texte: 'x', image: `https://exemple.fr/${'a'.repeat(RCS_IMAGE_URL_MAX - 19)}` }).ok).toBe(true);
    expect(avec({ texte: 'x', image: `https://exemple.fr/${'a'.repeat(RCS_IMAGE_URL_MAX - 18)}` })).toMatchObject({ ok: false, chemin: 'entree.rcs.image' });
    expect(avec({ texte: 'x', image: 'http://exemple.fr/a.png' })).toMatchObject({ ok: false, chemin: 'entree.rcs.image' });
    // Une adresse que la carte refuserait à l'envoi (`rcsCardSchema`, `url()`) : refusée à l'écriture (relecture de la 7.7).
    expect(avec({ texte: 'x', image: 'https://:80/visuel.png' })).toMatchObject({ ok: false, chemin: 'entree.rcs.image' });
    // Un libellé fait d'espaces : rogné, il ne désignerait plus aucun bouton (relecture de la 7.7).
    expect(avec({ texte: 'x', boutons: [{ kind: 'reply', text: '   ' }] })).toMatchObject({ ok: false, chemin: 'entree.rcs.boutons[0].text' });
    expect(avec({ texte: 'x', boutons: [{ kind: 'openUrl', text: '  ', url: 'https://exemple.fr' }] })).toMatchObject({ ok: false, chemin: 'entree.rcs.boutons[0].text' });
    // Un texte vide, une forme de bouton inconnue, un postback donné (accepté puis retiré), une clé inconnue.
    expect(avec({ texte: '   ' })).toMatchObject({ ok: false, chemin: 'entree.rcs.texte' });
    expect(avec({ texte: 'x', boutons: [{ kind: 'share', text: 'Partager' }] }).ok).toBe(false);
    expect(avec({ texte: 'x', boutons: [{ kind: 'openUrl', text: 'Voir', url: 'https://exemple.fr', postbackData: 'p' }] }))
      .toEqual({ ok: true, valeur: { nom: 'x', entree: { rcs: { texte: 'x', boutons: [{ kind: 'openUrl', text: 'Voir', url: 'https://exemple.fr' }] }, suite: { humain: {} } } } });
    expect(avec({ texte: 'x', cartes: [] }).ok).toBe(false);
  });

  it('🔴 chaque bouton Réponse a sa suite, une suite vise un bouton Réponse qui existe, deux Réponses n’ont pas le même texte', () => {
    const sansSuite = lue({ rcs: { texte: 'Venez-vous ?', boutons: [{ kind: 'reply', text: 'Oui' }, { kind: 'reply', text: 'Non' }] }, reponses: [{ texte: 'Oui', suite: { humain: {} } }] });
    expect(sansSuite).toMatchObject({ ok: false, chemin: 'entree.reponses', message: expect.stringContaining('« Non »') });
    const inconnue = lue({ rcs: { texte: 'Venez-vous ?', boutons: [{ kind: 'reply', text: 'Oui' }] }, reponses: [{ texte: 'Oui', suite: { humain: {} } }, { texte: 'Peut-être', suite: { humain: {} } }] });
    expect(inconnue).toMatchObject({ ok: false, chemin: 'entree.reponses[1].texte' });
    // Un lien n'est pas un bouton Réponse : une suite à son nom est refusée.
    const surUnLien = lue({ rcs: { texte: 'Voir', boutons: [{ kind: 'openUrl', text: 'Voir', url: 'https://exemple.fr' }] }, reponses: [{ texte: 'Voir', suite: { humain: {} } }] });
    expect(surUnLien).toMatchObject({ ok: false, chemin: 'entree.reponses[0].texte' });
    const doublon = lue({ rcs: { texte: 'Venez-vous ?', boutons: [{ kind: 'reply', text: 'Oui' }, { kind: 'reply', text: 'Oui ' }] } });
    expect(doublon).toMatchObject({ ok: false, chemin: 'entree.rcs.boutons[1].text' });
  });

  it('les suites se rangent dans l’ordre des boutons : la recette relue est la même', () => {
    const desordre = lue({ ...OFFRE, reponses: [...OFFRE.reponses!].reverse() });
    expect(desordre).toEqual({ ok: true, valeur: { nom: 'x', entree: OFFRE } });
  });

  it('🔴 un bloc « Message enregistré » se relit comme le sien, et se réécrit en « Composer ici »', () => {
    const g = avecDonnees(compile(OFFRE), { rcsSource: 'bibliotheque' });
    const relue = decompilerGraphe(g);
    expect(relue).toEqual({ ok: true, valeur: OFFRE });
    if (!relue.ok) return;
    const repose = blocRcs(compile(relue.valeur, g));
    expect(repose).toMatchObject({ id: blocRcs(g).id, data: { rcsSource: 'libre' } });
  });

  it('🔴 un bloc de la console, réécrit par Claude, garde son id, son code et sa place', () => {
    const g = compile(OFFRE);
    const bloc = blocRcs(g);
    const UUID = '3f1c2b9a-7d4e-4c1a-9b2f-5e6d7c8b9a01';
    const CODE = `nod_abc_${'0'.repeat(25)}7`;
    const deLaConsole: WorkflowGraph = {
      nodes: g.nodes.map((n) => (n.id === bloc.id ? { ...n, id: UUID, position: { x: 412, y: 96 }, data: { ...n.data, code: CODE } } : n)),
      edges: g.edges.map((e) => ({ ...e, source: e.source === bloc.id ? UUID : e.source, target: e.target === bloc.id ? UUID : e.target })),
    };
    const relue = decompilerGraphe(deLaConsole);
    if (!relue.ok) throw new Error('relecture attendue');
    expect(blocRcs(compile(relue.valeur, deLaConsole))).toMatchObject({ id: UUID, position: { x: 412, y: 96 }, data: { code: CODE } });
  });

  it('🔴 ce que la recette ne dirait pas reste à la console : la relecture le refuse, pour lui', () => {
    const g = compile(OFFRE);
    const id = blocRcs(g).id;
    const refuse = (graphe: WorkflowGraph, motif: string) =>
      expect(decompilerGraphe(graphe)).toMatchObject({ ok: false, code: 'scenario_not_describable', message: expect.stringContaining(motif) });
    // Un contenu que l'écriture refuserait : cinq boutons sous une image.
    const lien = (i: number) => ({ kind: 'openUrl', text: `Lien ${i}`, url: 'https://exemple.fr' });
    refuse(avecDonnees(compile({ rcs: { texte: 'x' }, suite: { humain: {} } }), { imageUrl: IMAGE, suggestions: [0, 1, 2, 3, 4].map(lien) }), 'un message RCS que la recette refuserait');
    // Une sortie libre, une sortie inconnue, un bouton Réponse sans suite, une sortie pour un bouton qui n'existe plus.
    const libre = g.edges.map((e) => (e.source === id && e.sourceHandle === 'sent' ? { ...e, sourceHandle: undefined } : e));
    refuse({ ...g, edges: libre }, 'ni « Envoyé », ni « Non joignable »');
    refuse({ ...g, edges: g.edges.map((e) => (e.source === id && e.sourceHandle === 'sent' ? { ...e, sourceHandle: 'lien:1' } : e)) }, 'une sortie de message RCS inconnue');
    refuse({ ...g, edges: g.edges.filter((e) => !(e.source === id && e.sourceHandle === 'btn:1')) }, 'un bouton Réponse RCS sans suite');
    refuse({ ...g, edges: g.edges.map((e) => (e.source === id && e.sourceHandle === 'sent' ? { ...e, sourceHandle: 'btn:2' } : e)) }, 'un bouton Réponse qui n’existe plus');
  });

  it('🔴 les suites du bloc sont lues avant l’écriture : un modèle, un agent, sous une Réponse ou « Non joignable »', () => {
    const noms = referencesDe({
      rcs: { texte: 'Bonjour', boutons: [{ kind: 'reply', text: 'Oui' }] },
      reponses: [{ texte: 'Oui', suite: { agent: { agent_id: AGENT } } }],
      si_injoignable: { template: { nom: 'relance', langue: 'fr' } },
      suite: { email: { boite: 'b', modele: 'm', destinataires: [{ champ: 'email' }] } },
    });
    expect(noms).toMatchObject({ rcs: true, agents: [AGENT], templates: [{ nom: 'relance', langue: 'fr' }], boites: ['b'] });
    expect(referencesDe({ humain: {} }).rcs).toBe(false);
  });
});

describe('le bloc RCS à l’écriture d’un scénario', () => {
  const ENTREPRISE = { offres: { offreDe: async () => ({ droits: { fonctions: new Set(['scenarios', 'rcs']) } }) as never } };
  const corps = {
    nom: 'Offre RCS',
    entree: {
      rcs: { texte: 'Votre offre vous attend.', boutons: [{ kind: 'reply', text: 'Je veux en savoir plus' }] },
      reponses: [{ texte: 'Je veux en savoir plus', suite: { humain: {} } }],
      si_injoignable: { template: { nom: 'relance', langue: 'fr' }, boutons: [{ texte: 'Oui', suite: { humain: {} } }, { texte: 'Non', suite: { humain: {} } }] },
    },
  };

  it('🔴 hors de l’offre Entreprise : refusé par l’offre, rien n’est écrit', async () => {
    const { d, store } = depsScenarios();
    expect(await creerScenario(d, TENANT, corps, 'api')).toMatchObject({ ok: false, statut: 402, code: 'plan_feature_unavailable' });
    expect(store.creerPublieParApi).not.toHaveBeenCalled();
  });

  it('🔴 en Entreprise : écrit, il ouvre en RCS, le modèle de « Non joignable » à sa place quand le RCS ne joint pas', async () => {
    const { d, store } = depsScenarios(ENTREPRISE);
    const r = await creerScenario(d, TENANT, corps, 'api');
    expect(r).toMatchObject({ ok: true, valeur: { ouverture: 'rcs', recette: corps } });
    const graphe = store.creerPublieParApi.mock.calls[0]![2] as WorkflowGraph;
    expect(ouvertureFigee(graphe)).toEqual({ ouverture: 'rcs', modele: 'relance', langue: 'fr' });
  });
});

describe('le contrat public de la recette dit le bloc RCS', () => {
  it('🔴 la forme rcs, ses bornes et ses six formes de bouton, sans postbackData', () => {
    const objet = (v: unknown): Record<string, unknown> =>
      (v !== null && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v)) : {});
    const liste = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
    const formes = liste(objet(objet(objet(z.toJSONSchema(schemaRecetteDoc, { io: 'input', unrepresentable: 'any' })).properties).entree).anyOf).map(objet);
    const rcs = formes.find((f) => objet(f.properties).rcs !== undefined)!;
    const contenu = objet(objet(objet(rcs.properties).rcs).properties);
    expect(objet(contenu.texte).maxLength).toBe(RCS_TEXTE_RECETTE_MAX);
    expect(objet(contenu.image).maxLength).toBe(RCS_IMAGE_URL_MAX);
    expect(objet(contenu.boutons).maxItems).toBe(RCS_BOUTONS_MAX);
    const boutons = liste(objet(objet(contenu.boutons).items).anyOf).map(objet);
    expect(boutons.map((b) => objet(objet(b.properties).kind).const).sort())
      .toEqual(['calendar', 'dial', 'openUrl', 'reply', 'requestLocation', 'showLocation']);
    for (const b of boutons) {
      expect(objet(b.properties)).not.toHaveProperty('postbackData');
      expect(liste(b.required)).not.toContain('postbackData');
    }
    expect(JSON.stringify(rcs)).toContain(`${RCS_TEXTE_AVEC_IMAGE_MAX} with an image`);
  });
});
