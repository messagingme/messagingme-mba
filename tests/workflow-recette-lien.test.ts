import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { compilerRecette, decompilerGraphe, type ReferencesResolues } from '../src/workflow/recette-graphe';
import { LIEN_TEXTE_MAX, lireRecette, schemaRecetteDoc, type Etape } from '../src/workflow/recette';
import { actionOf } from '../src/workflow/engine';
import type { WorkflowGraph } from '../src/workflow/graph';
import { simulerParcours } from '../src/workflow/simulation';

/**
 * LE MESSAGE RAPIDE À BOUTON DE LIEN DANS LA RECETTE (plan `2026-12-07-csm-lot2-corrections-essai-353.md`, B5). À
 * l'essai 353, le CSM n'avait qu'un modèle de Meta pour inviter un client qui venait d'écrire : revue de Meta, reclassé
 * en marketing, donc réservé aux fiches qui ont donné leur accord. La console savait poser un message rapide dont le
 * bouton ouvre une adresse ; la recette l'apprend, dans les deux sens, aux règles du moteur (`problemeLienBouton`).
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
const CALENDLY = 'https://calendly.com/cabinet/30min';
const INVITATION: Etape = {
  message: { texte: 'Choisissez votre créneau en un clic :', lien: { texte: 'Prendre rendez-vous', url: CALENDLY } },
  suite: { action: [{ etiquette: 'rdv_invite' }] },
};

describe('la recette décrit le message rapide à bouton de lien', () => {
  it('🔴 elle le lit, le pose comme la console (lienActif, lienTexte, lienUrl) et le relit à l’identique', () => {
    expect(lue(INVITATION)).toEqual({ ok: true, valeur: { nom: 'x', entree: INVITATION } });
    const g = compile(INVITATION);
    const bloc = g.nodes.find((n) => n.type === 'quick_message')!;
    expect(bloc.data).toMatchObject({ body: 'Choisissez votre créneau en un clic :', quickReplies: [], lienActif: true, lienTexte: 'Prendre rendez-vous', lienUrl: CALENDLY });
    expect(decompilerGraphe(g)).toEqual({ ok: true, valeur: INVITATION });
  });

  it('🔴 le moteur l’envoie en bouton de lien, sans réponses rapides', () => {
    const bloc = compile(INVITATION).nodes.find((n) => n.type === 'quick_message')!;
    expect(actionOf(bloc)).toMatchObject({ kind: 'sendQuickMessage', buttons: [], lien: { texte: 'Prendre rendez-vous', url: CALENDLY } });
  });

  it('🔴 jamais à côté de réponses rapides : Meta envoie l’un ou l’autre', () => {
    const r = lue({ message: { texte: 'Bonjour', lien: { texte: 'Réserver', url: CALENDLY } }, reponses: [{ texte: 'Oui', suite: { humain: {} } }] });
    expect(r).toMatchObject({ ok: false, chemin: 'entree.reponses' });
  });

  it('🔴 les règles du moteur, dites à l’écriture : un libellé, une adresse http ou https', () => {
    const avec = (lien: unknown) => lue({ message: { texte: 'Bonjour', lien } });
    expect(avec({ texte: 'x'.repeat(LIEN_TEXTE_MAX), url: CALENDLY }).ok).toBe(true);
    expect(avec({ texte: 'x'.repeat(LIEN_TEXTE_MAX + 1), url: CALENDLY }).ok).toBe(false);
    expect(avec({ texte: '  ', url: CALENDLY }).ok).toBe(false);
    expect(avec({ texte: 'Réserver', url: 'calendly.com/cabinet' }).ok).toBe(false);
    expect(avec({ texte: 'Réserver', url: 'ftp://calendly.com/cabinet' }).ok).toBe(false);
    expect(avec({ texte: 'Réserver', url: 'http://exemple.fr/rdv' }).ok).toBe(true);
    expect(avec({ texte: 'Réserver', url: CALENDLY, autre: 1 }).ok).toBe(false);
  });

  it('🔴 une adresse que le moteur n’enverrait pas est refusée à l’écriture, avec sa phrase (B6 du plan, jaune 2)', () => {
    // Port hors bornes, adresse qui ne se lit pas, variable : la recette les acceptait, le moteur refusait chaque envoi
    // (et une variable, chez tout contact sans ce champ).
    for (const url of ['https://exemple.fr:99999/rdv', 'https://[::1', 'https://site.fr/devis/{{numero}}', 'https://calendly.com/cabinet?email={{email}}']) {
      expect(lue({ message: { texte: 'Bonjour', lien: { texte: 'Réserver', url } } }), url)
        .toMatchObject({ ok: false, chemin: 'entree.message.lien.url', message: expect.stringContaining('sans variable') });
    }
  });

  it('🔴 un bloc de la console à adresse variable reste à la console : la recette le refuserait', () => {
    const g = compile(INVITATION);
    const bloc = g.nodes.find((n) => n.type === 'quick_message')!;
    const variable: WorkflowGraph = { ...g, nodes: g.nodes.map((n) => (n.id === bloc.id ? { ...n, data: { ...n.data, lienUrl: `${CALENDLY}?email={{email}}` } } : n)) };
    // Refusé par la relecture du bouton elle-même (`LIEN_RECETTE`), qui nomme sa raison, et pas seulement par la
    // relecture complète de la recette (`relueValide`), qui l'aurait aussi refusé, sans dire pourquoi en clair.
    expect(decompilerGraphe(variable)).toMatchObject({
      ok: false, code: 'scenario_not_describable', message: expect.stringContaining('un bouton de lien que la recette refuserait'),
    });
  });

  it('🔴 un bloc de la console à bouton de lien, réécrit par Claude, garde son id, son code et sa place', () => {
    const g = compile(INVITATION);
    const bloc = g.nodes.find((n) => n.type === 'quick_message')!;
    const UUID = '3f1c2b9a-7d4e-4c1a-9b2f-5e6d7c8b9a01';
    const CODE = `nod_abc_${'0'.repeat(25)}7`;
    // Le bloc tel que la console le pose : un id en UUID, un code public, une place choisie à la souris.
    const deLaConsole: WorkflowGraph = {
      nodes: g.nodes.map((n) => (n.id === bloc.id ? { ...n, id: UUID, position: { x: 412, y: 96 }, data: { ...n.data, code: CODE } } : n)),
      edges: g.edges.map((e) => ({ ...e, source: e.source === bloc.id ? UUID : e.source, target: e.target === bloc.id ? UUID : e.target })),
    };
    const relue = decompilerGraphe(deLaConsole);
    if (!relue.ok) throw new Error('relecture attendue');
    const repose = compile(relue.valeur, deLaConsole).nodes.find((n) => n.type === 'quick_message')!;
    expect(repose).toMatchObject({ id: UUID, position: { x: 412, y: 96 }, data: { code: CODE, lienActif: true, lienTexte: 'Prendre rendez-vous', lienUrl: CALENDLY } });
  });

  it('🔴 la simulation montre le bouton de lien (B6 du plan, jaune 4)', () => {
    expect(simulerParcours(compile(INVITATION), []).etapes[0]!.effets[0]).toEqual({
      envoi: 'message', texte: 'Choisissez votre créneau en un clic :', reponses: [], lien: { texte: 'Prendre rendez-vous', url: CALENDLY },
    });
  });

  it('🔴 un message à bouton de lien est un interactif : 1 024 caractères au plus', () => {
    const avec = (texte: string) => lue({ message: { texte, lien: { texte: 'Réserver', url: CALENDLY } } });
    expect(avec('x'.repeat(1024)).ok).toBe(true);
    expect(avec('x'.repeat(1025)).ok).toBe(false);
    expect(lue({ message: { texte: 'x'.repeat(1025) } }).ok).toBe(true);
  });

  it('🔴 il n’attend pas le contact : sa suite est « suite », jamais « autre_reponse »', () => {
    expect(lue({ message: { texte: 'Bonjour', lien: { texte: 'Réserver', url: CALENDLY } }, autre_reponse: { humain: {} } }).ok).toBe(false);
  });

  it('🔴 un bloc de la console qui porte un bouton de lien et des réponses rapides ne se décrit pas', () => {
    const g = compile(INVITATION);
    const bloc = g.nodes.find((n) => n.type === 'quick_message')!;
    const melange: WorkflowGraph = { ...g, nodes: g.nodes.map((n) => (n.id === bloc.id ? { ...n, data: { ...n.data, quickReplies: ['Oui'] } } : n)) };
    expect(decompilerGraphe(melange)).toMatchObject({ ok: false, code: 'scenario_not_describable' });
    const sansAdresse: WorkflowGraph = { ...g, nodes: g.nodes.map((n) => (n.id === bloc.id ? { ...n, data: { ...n.data, lienUrl: '' } } : n)) };
    expect(decompilerGraphe(sansAdresse)).toMatchObject({ ok: false, code: 'scenario_not_describable' });
  });

  it('🔴 le schéma annoncé porte le bouton et sa borne', () => {
    // La borne du libellé, LÀ OÙ elle s'applique : « maxLength 20 » figure ailleurs dans le schéma (les réponses rapides).
    const liens: Array<{ properties?: { texte?: { maxLength?: number }; url?: { description?: string } } }> = [];
    const chercher = (n: unknown): void => {
      if (Array.isArray(n)) { n.forEach(chercher); return; }
      if (n === null || typeof n !== 'object') return;
      const o = n as Record<string, unknown>;
      const props = o.properties as Record<string, unknown> | undefined;
      if (props?.lien && typeof props.lien === 'object') liens.push(props.lien as (typeof liens)[number]);
      Object.values(o).forEach(chercher);
    };
    chercher(z.toJSONSchema(schemaRecetteDoc));
    expect(liens.length).toBeGreaterThan(0);
    for (const l of liens) {
      expect(l.properties?.texte?.maxLength).toBe(LIEN_TEXTE_MAX);
      expect(l.properties?.url?.description).toContain('no {{variable}}');
    }
  });
});
