import { describe, it, expect } from 'vitest';
import { accepter, proposer, reprendre } from '../src/mise-en-ligne/mise-en-ligne';
import { executerEnvoi, type DepsEnvoisAuOui } from '../src/mise-en-ligne/envois';
import type { WidgetRow } from '../src/widgets/store.pg';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { envoisAuOuiInertes } from './routes-inertes';
import { ADMIN, AUTRE, CSM, T, monter } from './mise-en-ligne-fixtures';

/**
 * SUPPRIMER UNE BULLE, AU OUI (lot 1 du CSM virtuel, B10, livraison 7e-2) : son script, posé sur le site du client, cesse de
 * répondre, et une nouvelle bulle aurait un autre code, à reposer. L'outil prépare, un administrateur clique ; le clic relit
 * la bulle DANS l'espace et passe par la MÊME suppression que l'écran Widgets (un faux dont les méthodes lisent `this`) ; une
 * reprise ne refait rien.
 */
const W1 = '0b8b2a3e-1c4d-4e5f-8a9b-0c1d2e3f4a5b';
const W2 = '1c9c3b4f-2d5e-4f60-9bac-1d2e3f4a5b6c';

function bulle(id: string, nom: string, o: Partial<WidgetRow> = {}): WidgetRow {
  return {
    id, tenantId: T, code: id === W1 ? 'wgt-accueil-7Q' : 'wgt-promo-3K', nom, phrase: 'Bonjour, une question', devenir: null,
    agentId: null, workflowId: null, couleur: '#25D366', position: 'droite', libelle: null, avatarUrl: null, badge: false,
    actif: true, maxParHeure: 100, createdAt: '2026-11-20T09:00:00.000Z', updatedAt: '2026-11-20T09:00:00.000Z', ...o,
  } as WidgetRow;
}

/** Le dépôt des bulles, comme le vrai : une classe dont les méthodes lisent `this`, passée entière. */
class FauxWidgets {
  lignes = new Map<string, WidgetRow>([[W1, bulle(W1, 'Accueil du site')], [W2, bulle(W2, 'Promo', { actif: false })]]);
  appels: string[] = [];
  async lister(tenantId: string): Promise<WidgetRow[]> {
    return tenantId === T ? [...this.lignes.values()].map((w) => structuredClone(w)) : [];
  }
  async compter(tenantId: string): Promise<number> { return (await this.lister(tenantId)).length; }
  async creer(): Promise<WidgetRow> { throw new Error('creer : ne devrait pas être appelée'); }
  async modifier(): Promise<WidgetRow | null> { throw new Error('modifier : ne devrait pas être appelée'); }
  async supprimer(tenantId: string, id: string): Promise<boolean> {
    this.appels.push(`supprimer ${tenantId} ${id}`);
    return tenantId === T && this.lignes.delete(id);
  }
}

function monterBulles(offre: 'base' | 'pro' = 'pro') {
  const widgets = new FauxWidgets();
  const envois: DepsEnvoisAuOui = { ...envoisAuOuiInertes, widgets: { widgets } };
  return { m: monter({ envois, offre }), widgets };
}
const supprimer = (widget: string) => [{ type: 'suppression_widget' as const, widget }];

describe('supprimer une bulle, au oui (CSM, B10, livraison 7e-2)', () => {
  it('🔴 préparé sans rien supprimer, la page dit ce que la suppression fait ; le clic supprime, une fois', async () => {
    const { m, widgets } = monterBulles();
    const r = await proposer(m.deps, T, CSM, supprimer(W1));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Supprimer la bulle');
    expect(r.valeur.recapitulatif).toEqual([
      'La bulle « Accueil du site » est supprimée dès votre clic : là où sa balise est posée, le script ne montre plus rien.',
      'Les conversations déjà arrivées par elle restent, avec leur étiquette.',
      'La suppression ne se rattrape pas : une nouvelle bulle aurait un autre code que celui-ci (wgt-accueil-7Q), et sa balise serait à reposer sur le site.',
    ]);
    expect(widgets.appels).toEqual([]);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'bulle_supprimee' } }] });
    expect(widgets.lignes.has(W1)).toBe(false);
    // Un second clic sur un bouton servi ne refait rien.
    await accepter(m.deps, T, r.valeur.id, ADMIN);
    await reprendre(m.deps, T, r.valeur.id);
    expect(widgets.appels).toEqual([`supprimer ${T} ${W1}`]);
  });

  it('une bulle éteinte : la page le dit', async () => {
    const { m } = monterBulles();
    const r = await proposer(m.deps, T, CSM, supprimer(W2));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif[0]).toBe('La bulle « Promo » est supprimée dès votre clic : là où sa balise est posée, le script ne montre plus rien (elle était déjà éteinte).');
  });

  it('🔴 une bulle inconnue, ou d’un autre espace, ne se prépare pas', async () => {
    const { m, widgets } = monterBulles();
    for (const [espace, id] of [[T, '9f9f9f9f-9f9f-4f9f-9f9f-9f9f9f9f9f9f'], [T, 'pas-un-uuid'], [AUTRE, W1]] as const) {
      const r = await proposer(m.deps, espace, CSM, supprimer(id));
      expect(r.ok, `${espace} ${id}`).toBe(false);
      if (!r.ok) expect(r.statut, `${espace} ${id}`).toBe(404);
    }
    expect(widgets.appels).toEqual([]);
  });

  it('🔴 la bulle changée depuis (renommée, rallumée) : le clic ne supprime rien', async () => {
    const { m, widgets } = monterBulles();
    const r = await proposer(m.deps, T, CSM, supprimer(W2));
    if (!r.ok) throw new Error(r.erreur);
    widgets.lignes.get(W2)!.actif = true;
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok).toBe(false);
    expect(widgets.lignes.has(W2)).toBe(true);
    expect(widgets.appels).toEqual([]);
  });

  it('une bulle déjà supprimée par l’écran entre le clic et l’exécution : le résultat le dit, rien n’est refait', async () => {
    const { m, widgets } = monterBulles();
    const r = await proposer(m.deps, T, CSM, supprimer(W1));
    if (!r.ok) throw new Error(r.erreur);
    // Après la préparation : la bulle disparaît après la relecture du clic (la 1re lecture d'ici), avant celle de l'exécution
    // (la 2e) ; une reprise après une coupure voit la même chose.
    const lister = widgets.lister.bind(widgets);
    let relectures = 0;
    widgets.lister = async (t: string) => {
      relectures += 1;
      if (relectures === 2) widgets.lignes.delete(W1);
      return lister(t);
    };
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'bulle_deja_supprimee' } }] });
    expect(widgets.appels).toEqual([]);
  });

  it('🔴 l’exécution relit la bulle : une reprise après une coupure ne supprime pas une bulle changée depuis le clic', async () => {
    const { widgets } = monterBulles();
    const envois: DepsEnvoisAuOui = { ...envoisAuOuiInertes, widgets: { widgets } };
    // La garde de ce qui a été montré : la bulle éteinte ; elle a été rallumée depuis.
    const montree = { type: 'suppression_widget' as const, nom: 'une bulle supprimée', widget: W2, widgetNom: 'Promo', code: 'wgt-promo-3K', actif: false };
    widgets.lignes.get(W2)!.actif = true;
    const r = await executerEnvoi(envois, T, montree, { auth: ADMIN }, async () => {}, {} as never);
    expect(r).toMatchObject({ ok: false, code: 'modifiee' });
    expect(widgets.appels).toEqual([]);
    // Telle que montrée, elle part.
    widgets.lignes.get(W2)!.actif = false;
    expect(await executerEnvoi(envois, T, montree, { auth: ADMIN }, async () => {}, {} as never)).toEqual({ ok: true, etat: 'bulle_supprimee' });
  });

  it('ouvert à toutes les offres, comme l’écran Widgets et ses outils : la Free prépare et supprime aussi', async () => {
    const { m, widgets } = monterBulles('base');
    const r = await proposer(m.deps, T, CSM, supprimer(W1));
    if (!r.ok) throw new Error(r.erreur);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite' });
    expect(widgets.lignes.has(W1)).toBe(false);
  });

  it('🔴 delete_widget : au nom d’une personne, il rend le récapitulatif et le bouton du oui, et ne supprime rien', async () => {
    const { m, widgets } = monterBulles();
    const outil = OUTILS.find((o) => o.nom === 'delete_widget')!;
    const deps = { misesEnLigne: m.deps } as unknown as DepsMcp;
    await expect(outil.executer(deps, T, { widget_id: W1 }, null)).rejects.toMatchObject({ code: 'forbidden' });
    const r = await outil.executer(deps, T, { widget_id: W1 }, CSM) as { widget_id: string; recapitulatif: string[]; go_live: Record<string, unknown> };
    expect(r.widget_id).toBe(W1);
    expect(r.recapitulatif).toHaveLength(3);
    expect(r.go_live).toMatchObject({ bouton: 'Supprimer la bulle', lien: expect.stringContaining('/mise-en-ligne?id=') });
    expect(widgets.appels).toEqual([]);
    await expect(outil.executer(deps, T, { widget_id: '9f9f9f9f-9f9f-4f9f-9f9f-9f9f9f9f9f9f' }, CSM)).rejects.toMatchObject({ code: 'not_found' });
  });
});
