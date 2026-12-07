import { describe, it, expect } from 'vitest';
import { accepter, lireVue, proposer, reprendre } from '../src/mise-en-ligne/mise-en-ligne';
import type { DepsEnvoisAuOui } from '../src/mise-en-ligne/envois';
import { envoisAuOuiInertes } from './routes-inertes';
import { ADMIN, CSM, T, monter } from './mise-en-ligne-fixtures';
import { A_ALLUMEE, A_ETEINTE, monterAutomations } from './automation-faux';
import { boutonDuOui } from '../src/mcp/outils-mise-en-ligne';

/**
 * 🔴 UNE CORRECTION REND CADUQUE LA PROPOSITION PRÉCÉDENTE (pilote Calendly du CSM, lot B ; brief, étape 3). Une automation
 * ALLUMÉE ne change qu'au oui : tant que rien n'est cliqué, son état ne bouge pas, et deux boutons (12 heures, puis la
 * correction à 2 heures) restaient cliquables, l'ancien pouvant régler ce que le client avait corrigé. Préparer une
 * proposition qui règle une automation rend caduques les propositions encore ouvertes sur la même automation.
 */
function monterOui() {
  const a = monterAutomations();
  const envois: DepsEnvoisAuOui = { ...envoisAuOuiInertes, automations: a.oui };
  return { m: monter({ envois }), ...a };
}
const regler = (automation: string, changements: Record<string, unknown>) =>
  [{ type: 'configuration_automation' as const, automation, changements }];
const DOUZE_HEURES = { triggerKind: 'avant_date', triggerConfig: { fieldKey: 'rdv', delai: 12, unite: 'heures', sens: 'avant' } };
const DEUX_HEURES = { triggerKind: 'avant_date', triggerConfig: { fieldKey: 'rdv', delai: 2, unite: 'heures', sens: 'avant' } };

describe('une correction rend caduque la proposition précédente sur la même automation', () => {
  it('🔴 la seconde proposition remplace la première : la première dit « remplacée », son clic est refusé, la seconde passe', async () => {
    const { m, store } = monterOui();
    const premiere = await proposer(m.deps, T, CSM, regler(A_ALLUMEE, DOUZE_HEURES));
    if (!premiere.ok) throw new Error(premiere.erreur);
    expect(premiere.valeur.remplacees).toBeUndefined();
    const correction = await proposer(m.deps, T, CSM, regler(A_ALLUMEE, DEUX_HEURES));
    if (!correction.ok) throw new Error(correction.erreur);
    // Ce que changeait le bouton remplacé est rendu : la correction ne porte QUE ses propres changements.
    expect(correction.valeur.remplacees).toEqual([
      { id: premiere.valeur.id, libelle: premiere.valeur.libelle, change: ['le réglage de son déclencheur'] },
    ]);
    // L'outil le dit au CSM, pour qu'il le dise à la personne.
    expect(boutonDuOui(correction.valeur)).toMatchObject({
      remplace: [{ go_live_id: premiere.valeur.id, bouton: premiere.valeur.libelle, changeait: ['le réglage de son déclencheur'] }],
    });
    const vue = await lireVue(m.deps, T, premiere.valeur.id);
    expect(vue.ok && vue.valeur.etat).toBe('remplacee');
    const clicAncien = await accepter(m.deps, T, premiere.valeur.id, ADMIN);
    expect(clicAncien.ok).toBe(false);
    if (!clicAncien.ok) expect(clicAncien.details).toMatchObject({ code: 'remplacee' });
    expect(store.ecritures).toEqual([]);
    const reprise = await reprendre(m.deps, T, premiere.valeur.id);
    expect(!reprise.ok && reprise.details).toMatchObject({ code: 'remplacee' });
    // La correction, elle, passe : c'est son réglage qui s'écrit.
    const clic = await accepter(m.deps, T, correction.valeur.id, ADMIN);
    expect(clic.ok && clic.valeur.etat).toBe('faite');
    expect(store.ecritures).toEqual([expect.objectContaining({ id: A_ALLUMEE, patch: expect.objectContaining({ triggerConfig: DEUX_HEURES.triggerConfig }) })]);
  });

  it('une proposition sur une AUTRE automation, une déjà cliquée ou une échue n’est pas remplacée', async () => {
    const { m, store } = monterOui();
    const autre = await proposer(m.deps, T, CSM, regler(A_ETEINTE, { enabled: true }));
    if (!autre.ok) throw new Error(autre.erreur);
    const faite = await proposer(m.deps, T, CSM, regler(A_ALLUMEE, DOUZE_HEURES));
    if (!faite.ok) throw new Error(faite.erreur);
    expect((await accepter(m.deps, T, faite.valeur.id, ADMIN)).ok).toBe(true);
    const correction = await proposer(m.deps, T, CSM, regler(A_ALLUMEE, DEUX_HEURES));
    if (!correction.ok) throw new Error(correction.erreur);
    expect(correction.valeur.remplacees).toBeUndefined();
    const vueAutre = await lireVue(m.deps, T, autre.valeur.id);
    expect(vueAutre.ok && vueAutre.valeur.etat).toBe('proposee');
    const vueFaite = await lireVue(m.deps, T, faite.valeur.id);
    expect(vueFaite.ok && vueFaite.valeur.etat).toBe('faite');
    expect(store.ecritures).toHaveLength(1);
  });

  it('🔴 deux préparations simultanées : la plus ancienne ne remplace jamais la plus récente', async () => {
    const { m } = monterOui();
    const ancienne = await proposer(m.deps, T, CSM, regler(A_ALLUMEE, DOUZE_HEURES));
    if (!ancienne.ok) throw new Error(ancienne.erreur);
    m.horloge.now += 1000;
    const recente = await proposer(m.deps, T, CSM, regler(A_ALLUMEE, DEUX_HEURES));
    if (!recente.ok) throw new Error(recente.erreur);
    // Le remplacement de l'ancienne arrive en retard (sa requête passe après l'insertion de la récente) : il ne touche rien.
    expect(await m.store.remplacerProposees(T, ancienne.valeur.id, { automations: [A_ALLUMEE], repondeur: false })).toEqual([]);
    const vue = await lireVue(m.deps, T, recente.valeur.id);
    expect(vue.ok && vue.valeur.etat).toBe('proposee');
  });

  it('une proposition échue reste « expirée », jamais « remplacée »', async () => {
    const { m } = monterOui();
    const ancienne = await proposer(m.deps, T, CSM, regler(A_ALLUMEE, DOUZE_HEURES));
    if (!ancienne.ok) throw new Error(ancienne.erreur);
    m.horloge.now += 25 * 3600_000;
    const neuve = await proposer(m.deps, T, CSM, regler(A_ALLUMEE, DEUX_HEURES));
    if (!neuve.ok) throw new Error(neuve.erreur);
    expect(neuve.valeur.remplacees).toBeUndefined();
    const vue = await lireVue(m.deps, T, ancienne.valeur.id);
    expect(vue.ok && vue.valeur.etat).toBe('expiree');
    const clic = await accepter(m.deps, T, ancienne.valeur.id, ADMIN);
    expect(!clic.ok && clic.details).toMatchObject({ code: 'expiree' });
  });
});
