import { describe, it, expect } from 'vitest';
import {
  PHRASE_ATTESTATION_REQUISE_WOO, PHRASE_WOO_QR_CODE, apresAttestationWoo, etatDesLignesWoo, proposerMessageStandardWoo, reglerLigneWoo,
  type DepsLignesWoo,
} from '../src/woocommerce/lignes-gestion';
import { blocVerrouille } from '../src/shopify/premier-bloc';
import type { AttestationWoo, LigneWoo, VueBoutiqueWoo } from '../src/woocommerce/store.pg';
import type { AutomationWoo } from '../web/lib/partage/woocommerce-messages';
import type { IssueCreationDeBloc } from '../src/workflow/modeles-de-bloc';
import type { Filiere } from '../src/application/comptes';
import type { TemplateSummary } from '../src/meta/templates';
import { FauxCreation, FauxMenage, FauxParcours, FauxScenarios, modeleMeta } from './shopify-lignes-faux';

/**
 * LES LIGNES WOOCOMMERCE, CÔTÉ GESTION (plan 2026-12-06, lot 2, tâche 4) : le premier allumage refusé sans attestation
 * ni sur un numéro relié par QR code, le message standard proposé (Utility, prénom en tête) sans jamais toucher au
 * message du marchand, l'attestation retirée qui éteint, le rayon `woocommerce` du scénario.
 */
const ADRESSE = 'https://boutique.exemple.fr';
const VUE: VueBoutiqueWoo = {
  adresse: ADRESSE, nom: 'Boutique', devise: 'EUR', email: null, etat: 'connectee', motifCoupure: null, coupeeLe: null,
  brancheeLe: '2026-12-06T09:00:00.000Z', origine: 'console', webhooks: [11, 12], avisEnvoyeLe: null, commandesDepuis: '2026-12-06T09:00:00.000Z',
};
const ATTESTEE: AttestationWoo = { coche: true, texte: 'J’atteste…', email: null, le: '2026-12-06T09:05:00.000Z', adresse: ADRESSE };

class FauxBoutiqueWoo {
  lignesEnBase = new Map<AutomationWoo, LigneWoo>();
  constructor(public vue: VueBoutiqueWoo | null = VUE, public attestee: AttestationWoo | null = ATTESTEE) {}
  async lire(): Promise<VueBoutiqueWoo | null> { return this.vue; }
  async attestation(): Promise<AttestationWoo | null> { return this.attestee; }
  async lignes(): Promise<LigneWoo[]> { return [...this.lignesEnBase.values()]; }
  async ligne(_t: string, e: AutomationWoo): Promise<LigneWoo | null> { return this.lignesEnBase.get(e) ?? null; }
  async poserLigne(_t: string, l: { evenement: AutomationWoo; workflowId: string }): Promise<LigneWoo> {
    if (!this.lignesEnBase.has(l.evenement)) this.lignesEnBase.set(l.evenement, { evenement: l.evenement, workflowId: l.workflowId, actif: false, modifieLe: 'x' });
    return this.lignesEnBase.get(l.evenement)!;
  }
  async allumerLigne(_t: string, e: AutomationWoo): Promise<boolean> {
    const l = this.lignesEnBase.get(e);
    if (!l || l.actif) return false;
    l.actif = true;
    return true;
  }
  async eteindreLigne(_t: string, e: AutomationWoo): Promise<boolean> {
    const l = this.lignesEnBase.get(e);
    if (!l || !l.actif) return false;
    l.actif = false;
    return true;
  }
}

function monter(o: { vue?: VueBoutiqueWoo | null; attestee?: AttestationWoo | null; filiere?: Filiere | null; creation?: IssueCreationDeBloc | 'leve'; modeles?: TemplateSummary[] } = {}) {
  const store = new FauxBoutiqueWoo(o.vue === undefined ? VUE : o.vue, o.attestee === undefined ? ATTESTEE : o.attestee);
  const workflows = new FauxScenarios();
  const parcours = new FauxParcours();
  const menage = new FauxMenage();
  const creation = new FauxCreation(o.creation);
  const deps: DepsLignesWoo = {
    store, workflows, parcours, menage, creerModele: creation.creer,
    modeles: async () => o.modeles ?? [],
    filiere: async () => (o.filiere === undefined ? 'api' : o.filiere),
  };
  return { deps, store, workflows, parcours, creation };
}

describe('🔴 l’interrupteur d’une ligne', () => {
  it('le premier allumage crée la ligne et son scénario du rayon woocommerce, propose le message standard, puis allume', async () => {
    const m = monter();
    const r = await reglerLigneWoo(m.deps, 't1', 'commande_payee', true, 'u1');
    expect(r).toMatchObject({ ok: true, valeur: { evenement: 'commande_payee', actif: true } });
    const wf = [...m.workflows.parId.values()][0]!;
    expect([wf.rayon, wf.name]).toEqual(['woocommerce', 'Commande payée']);
    expect(m.creation.appels).toHaveLength(1);
    expect(m.creation.appels[0]!.corps).toEqual({
      category: 'UTILITY', language: 'fr',
      body: 'Bonjour {{1}}, merci pour votre commande {{2}} de {{3}}.\nNous la préparons et vous prévenons dès son expédition.\nÀ très vite !',
      example: ['Camille', '#1002', '42,00 €'],
    });
  });

  it('🔴 sans l’attestation EN VIGUEUR pour cette adresse : refusé, rien n’est créé', async () => {
    for (const attestee of [null, { ...ATTESTEE, coche: false }, { ...ATTESTEE, adresse: 'https://autre.fr' }]) {
      const m = monter({ attestee });
      expect(await reglerLigneWoo(m.deps, 't1', 'commande_payee', true, null)).toEqual({ ok: false, statut: 409, message: PHRASE_ATTESTATION_REQUISE_WOO });
      expect([m.workflows.parId.size, m.creation.appels.length]).toEqual([0, 0]);
    }
  });

  it('🔴 sur un numéro relié par QR code : refusé', async () => {
    const m = monter({ filiere: 'application' });
    expect(await reglerLigneWoo(m.deps, 't1', 'commande_payee', true, null)).toEqual({ ok: false, statut: 409, message: PHRASE_WOO_QR_CODE });
  });

  it('sans boutique branchée : refusé', async () => {
    expect(await reglerLigneWoo(monter({ vue: null }).deps, 't1', 'commande_payee', true, null)).toMatchObject({ ok: false, statut: 409 });
    expect(await reglerLigneWoo(monter({ vue: { ...VUE, etat: 'coupee' } }).deps, 't1', 'commande_payee', true, null)).toMatchObject({ ok: false, statut: 409 });
  });

  it('éteindre arrête les parcours de CETTE automation ; éteindre une ligne absente ne crée rien', async () => {
    const m = monter();
    expect(await reglerLigneWoo(m.deps, 't1', 'commande_expediee', false, null)).toEqual({ ok: true, valeur: null });
    await reglerLigneWoo(m.deps, 't1', 'commande_expediee', true, null);
    await reglerLigneWoo(m.deps, 't1', 'commande_expediee', false, null);
    expect(m.parcours.arrets).toEqual([{ prefixe: `woocommerce:${ADRESSE}:commande_expediee:`, motif: 'ligne éteinte' }]);
  });

  it('une ligne déjà allumée reste allumée, sans rien reproposer', async () => {
    const m = monter();
    await reglerLigneWoo(m.deps, 't1', 'commande_payee', true, null);
    m.store.attestee = null;
    expect(await reglerLigneWoo(m.deps, 't1', 'commande_payee', true, null)).toMatchObject({ ok: true, valeur: { actif: true } });
    expect(m.creation.appels).toHaveLength(1);
  });
});

describe('🔴 le message standard', () => {
  it('en validation chez Meta : dans une version PROGRAMMÉE, jamais dans le publié', async () => {
    const m = monter();
    expect(await proposerMessageStandardWoo(m.deps, 't1', 'commande_expediee', null)).toBe('propose');
    const wf = [...m.workflows.parId.values()][0]!;
    expect(blocVerrouille(wf.graph)?.data.templateName).toBeUndefined();
    const programmee = m.workflows.programmees.get(wf.id)!;
    expect(blocVerrouille(programmee.graphe)?.data).toMatchObject({
      templateName: 'commande_payee_x', language: 'fr',
      variables: [{ position: 1, source: { type: 'variable', key: 'first_name' } }, { position: 2, source: { type: 'variable', key: 'order_number' } }],
    });
  });

  it('approuvé tout de suite : publié', async () => {
    const m = monter({ creation: { ok: true, modele: 'wc_x', langue: 'fr', etat: 'approuve', categorie: 'UTILITY', boutons: [] } });
    expect(await proposerMessageStandardWoo(m.deps, 't1', 'commande_payee', null)).toBe('propose');
    expect(blocVerrouille([...m.workflows.parId.values()][0]!.graph)?.data.templateName).toBe('wc_x');
  });

  it('jamais par-dessus un message déjà là ; jamais levé (Meta en panne, numéro relié par QR code)', async () => {
    const m = monter();
    await proposerMessageStandardWoo(m.deps, 't1', 'commande_payee', null);
    expect(await proposerMessageStandardWoo(m.deps, 't1', 'commande_payee', null)).toBe('deja');
    expect(m.creation.appels).toHaveLength(1);
    expect(await proposerMessageStandardWoo(monter({ creation: 'leve' }).deps, 't1', 'commande_payee', null)).toBe('echec');
    expect(await proposerMessageStandardWoo(monter({ filiere: 'application' }).deps, 't1', 'commande_payee', null)).toBe('filiere_application');
  });
});

describe('après l’attestation', () => {
  it('cochée : les deux messages standard sont proposés, lignes éteintes', async () => {
    const m = monter();
    await apresAttestationWoo(m.deps, 't1', true, 'u1');
    expect(m.creation.appels).toHaveLength(2);
    expect((await m.store.lignes()).map((l) => [l.evenement, l.actif])).toEqual([['commande_payee', false], ['commande_expediee', false]]);
  });

  it('🔴 retirée : les lignes allumées s’éteignent et leurs parcours s’arrêtent', async () => {
    const m = monter();
    await reglerLigneWoo(m.deps, 't1', 'commande_payee', true, null);
    await apresAttestationWoo(m.deps, 't1', false, 'u1');
    expect((await m.store.ligne('t1', 'commande_payee'))?.actif).toBe(false);
    expect(m.parcours.arrets).toEqual([{ prefixe: `woocommerce:${ADRESSE}:commande_payee:`, motif: 'attestation retirée' }]);
  });
});

describe('l’état des lignes', () => {
  it('dans l’ordre des automations, avec le template en validation et son aperçu', async () => {
    const m = monter({ modeles: [modeleMeta({ name: 'commande_payee_x', status: 'PENDING', body: 'Bonjour {{1}}, votre commande {{2}} est en route.', buttons: [] })] });
    await apresAttestationWoo(m.deps, 't1', true, null);
    const etats = await etatDesLignesWoo(m.deps, 't1');
    expect(etats.map((e) => [e.evenement, e.actif, e.versionProgrammee, e.modele])).toEqual([
      ['commande_payee', false, true, null], ['commande_expediee', false, true, null],
    ]);
    expect(etats[1]!.apercu).toMatchObject({ exemples: ['Camille', '#1002'], enValidation: true });
  });
});
