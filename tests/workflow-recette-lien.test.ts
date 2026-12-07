import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { compilerRecette, decompilerGraphe, type ReferencesResolues } from '../src/workflow/recette-graphe';
import { LIEN_TEXTE_MAX, lireRecette, schemaRecetteDoc, type Etape } from '../src/workflow/recette';
import { actionOf } from '../src/workflow/engine';
import type { WorkflowGraph } from '../src/workflow/graph';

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
const compile = (e: Etape): WorkflowGraph => {
  const c = compilerRecette(e, refs(), null);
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
    const doc = JSON.stringify(z.toJSONSchema(schemaRecetteDoc));
    expect(doc).toContain('"lien"');
    expect(doc).toContain(`"maxLength":${LIEN_TEXTE_MAX}`);
  });
});
