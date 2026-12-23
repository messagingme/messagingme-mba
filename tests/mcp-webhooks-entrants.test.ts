import { describe, it, expect } from 'vitest';
import { OUTILS, outilsPour, type DepsMcp } from '../src/mcp/outils';
import type { DepsEnvoisAuOui } from '../src/mise-en-ligne/envois';
import { envoisAuOuiInertes } from './routes-inertes';
import { CSM, T, monter } from './mise-en-ligne-fixtures';
import { FauxDepotWebhooks, SCN, WH } from './webhooks-entrants-faux';

/**
 * LES OUTILS DES WEBHOOKS ENTRANTS (lot 1 du CSM virtuel, B10, livraison 7a) : lire, créer et régler directement ce qui
 * n'envoie rien ; préparer au oui d'un admin tout changement d'un webhook actif qui envoie (son nom mis à part), la
 * suppression et le retrait du secret. Réservés à une personne.
 */
const outil = (nom: string) => OUTILS.find((o) => o.nom === nom)!;
const NOMS = [
  'list_incoming_webhooks', 'get_incoming_webhook', 'create_incoming_webhook', 'update_incoming_webhook', 'delete_incoming_webhook',
  'set_incoming_webhook_secret', 'erase_incoming_webhook_payload',
];

function monterOutils() {
  const depot = new FauxDepotWebhooks();
  const envois: DepsEnvoisAuOui = { ...envoisAuOuiInertes, webhooks: { depot, baseUrl: async () => 'https://api.example' } };
  const m = monter({ envois, offre: 'business' });
  const audit: Array<{ action: string; userId: string | null; detail?: Record<string, unknown> }> = [];
  const deps = {
    misesEnLigne: m.deps,
    webhooksEntrants: {
      depot, baseUrl: async () => 'https://api.example/',
      audit: async (_t: string, acteur: { userId: string | null }, action: string, _c: unknown, detail?: Record<string, unknown>) => {
        audit.push({ action, userId: acteur.userId, ...(detail ? { detail } : {}) });
      },
    },
  } as unknown as DepsMcp;
  return { deps, depot, audit };
}
type Bouton = { go_live: { bouton: string } };

describe('les outils des webhooks entrants (CSM, B10, livraison 7a)', () => {
  it('🔴 la liste et la fiche disent l’adresse, le secret et le mapping ; le dernier contenu reçu, seulement la fiche', async () => {
    const { deps } = monterOutils();
    const liste = await outil('list_incoming_webhooks').executer(deps, T, {}, CSM) as { webhooks: Array<Record<string, unknown>> };
    // Jamais l'adresse : son code ouvre la porte, elle ne se rend qu'à la création.
    expect(liste.webhooks).toEqual([{
      id: WH, name: 'Formulaire du site', enabled: true, has_secret: false,
      mapping: [{ path: 'client.tel', target: 'sys:phone' }, { path: 'client.nom', target: 'sys:name' }],
      creates_contacts: true, opt_in: true, scenario_id: null, start_node_id: null, cooldown_seconds: null,
      last_received_at: '2026-11-30T08:00:00.000Z', contacts_created: 4, created_at: '2026-11-01T10:00:00.000Z',
    }]);
    const fiche = await outil('get_incoming_webhook').executer(deps, T, { webhook_id: WH.toUpperCase() }, CSM) as { webhook: Record<string, unknown> };
    expect(fiche.webhook.last_payload).toEqual({ client: { tel: '+33612345678', nom: 'Paul' } });
    expect(JSON.stringify([liste, fiche])).not.toContain('codesecret123');
    await expect(outil('get_incoming_webhook').executer(deps, T, { webhook_id: SCN }, CSM)).rejects.toMatchObject({ code: 'not_found' });
    await expect(outil('get_incoming_webhook').executer(deps, T, { webhook_id: 'w1' }, CSM)).rejects.toMatchObject({ code: 'invalid_args' });
  });

  it('🔴 la création : le consentement se déclare, jamais supposé ; elle ne branche jamais de scénario, quoi que porte l’appel', async () => {
    const { deps, depot, audit } = monterOutils();
    await expect(outil('create_incoming_webhook').executer(deps, T, { name: 'Site' }, CSM)).rejects.toMatchObject({ code: 'invalid_args' });
    const r = await outil('create_incoming_webhook').executer(deps, T, {
      name: 'Site', opt_in: false, mapping: [{ path: 'tel', target: 'sys:phone' }], scenario_id: SCN, cooldown_seconds: 0,
    }, CSM) as Record<string, unknown>;
    expect(r).toMatchObject({
      url: 'https://api.example/w/codeneuf456', name: 'Site', enabled: true, creates_contacts: true, opt_in: false,
      mapping: [{ path: 'tel', target: 'sys:phone' }],
    });
    const cree = depot.lignes.get(r.webhook_id as string)!;
    expect(cree).toMatchObject({ workflowId: null, cooldownSeconds: null, optIn: false, mapping: [{ chemin: 'tel', cible: 'sys:phone' }] });
    expect(audit).toEqual([{ action: 'webhook.cree', userId: CSM.userId, detail: { workflowId: null } }]);
    await expect(outil('create_incoming_webhook').executer(deps, T, { name: 'Site', opt_in: true, mapping: [{ chemin: 'tel' }] }, CSM))
      .rejects.toMatchObject({ code: 'invalid_args' });
  });

  it('🔴 un webhook qui n’envoie rien se règle directement ; l’éteindre, le débrancher, le renommer aussi', async () => {
    const { deps, depot } = monterOutils();
    const r = await outil('update_incoming_webhook').executer(deps, T, { webhook_id: WH, mapping: [{ path: 'tel', target: 'sys:phone' }], opt_in: false }, CSM) as { webhook: Record<string, unknown> };
    expect(r.webhook).toMatchObject({ opt_in: false, mapping: [{ path: 'tel', target: 'sys:phone' }] });
    depot.lignes.get(WH)!.workflowId = SCN;
    for (const args of [{ name: 'Nouveau nom' }, { enabled: false }]) {
      const v = await outil('update_incoming_webhook').executer(deps, T, { webhook_id: WH, ...args }, CSM) as Record<string, unknown>;
      expect(v.go_live, JSON.stringify(args)).toBeUndefined();
    }
    depot.lignes.get(WH)!.enabled = true;
    const debranche = await outil('update_incoming_webhook').executer(deps, T, { webhook_id: WH, scenario_id: null }, CSM) as Record<string, unknown>;
    expect(debranche.go_live).toBeUndefined();
    expect(depot.lignes.get(WH)).toMatchObject({ name: 'Nouveau nom', workflowId: null });
  });

  it('🔴 un webhook actif qui envoie après le changement : préparé au oui, rien n’est écrit', async () => {
    const { deps, depot } = monterOutils();
    const brancher = await outil('update_incoming_webhook').executer(deps, T, { webhook_id: WH, scenario_id: SCN.toUpperCase() }, CSM) as Bouton;
    expect(brancher.go_live.bouton).toBe('Brancher le scénario');
    depot.lignes.get(WH)!.workflowId = SCN;
    const ranger = await outil('update_incoming_webhook').executer(deps, T, { webhook_id: WH, creates_contacts: false }, CSM) as Bouton;
    expect(ranger.go_live.bouton).toBe('Modifier le webhook');
    depot.lignes.get(WH)!.enabled = false;
    const allumer = await outil('update_incoming_webhook').executer(deps, T, { webhook_id: WH, enabled: true }, CSM) as Bouton;
    expect(allumer.go_live.bouton).toBe('Allumer le webhook');
    depot.lignes.get(WH)!.enabled = true;
    // Un mapping de même longueur, chemins changés : il compte aussi.
    const memeLongueur = [{ path: 'contact.tel', target: 'sys:phone' }, { path: 'contact.nom', target: 'sys:name' }];
    for (const args of [{ start_node_id: 'n-2' }, { cooldown_seconds: 0 }, { mapping: [{ path: 'tel', target: 'sys:phone' }] }, { mapping: memeLongueur }]) {
      const v = await outil('update_incoming_webhook').executer(deps, T, { webhook_id: WH, ...args }, CSM) as Bouton;
      expect(v.go_live.bouton, JSON.stringify(args)).toBe('Modifier le webhook');
    }
    // Sans scénario, mais une campagne au fil de l'eau s'en nourrit : il envoie aussi.
    Object.assign(depot.lignes.get(WH)!, { workflowId: null, enabled: true });
    depot.campagne = 'Promo';
    const campagne = await outil('update_incoming_webhook').executer(deps, T, { webhook_id: WH, opt_in: false }, CSM) as Bouton;
    expect(campagne.go_live.bouton).toBe('Modifier le webhook');
    expect(depot.appels).toEqual([]);
  });

  it('🔴 deux appels directs en parallèle ne composent pas un webhook qui envoie : l’écriture porte le réglage jugé (le rouge de la relecture)', async () => {
    const { deps, depot } = monterOutils();
    // Éteint, sans scénario. Un premier appel y branche un scénario (direct : le webhook reste éteint) ; le second, jugé sur
    // l'état d'avant (sans scénario), l'allume. L'écriture du premier tombe entre le jugement du second et son écriture.
    depot.lignes.get(WH)!.enabled = false;
    depot.apresLecture = (n) => { if (n === 1) depot.lignes.get(WH)!.workflowId = SCN; };
    const r = await outil('update_incoming_webhook').executer(deps, T, { webhook_id: WH, enabled: true }, CSM) as Record<string, unknown>;
    expect(r.go_live).toBeUndefined();
    const fin = depot.lignes.get(WH)!;
    expect({ enabled: fin.enabled, workflowId: fin.workflowId }).toEqual({ enabled: true, workflowId: null });
  });

  it('🔴 l’anti-rebond d’un webhook sans scénario ne s’écrit nulle part : il ne prépare pas un oui pour rien', async () => {
    const { deps, depot } = monterOutils();
    depot.campagne = 'Promo';
    const r = await outil('update_incoming_webhook').executer(deps, T, { webhook_id: WH, cooldown_seconds: 3600 }, CSM) as Record<string, unknown>;
    expect(r.go_live).toBeUndefined();
    expect(depot.lignes.get(WH)!.cooldownSeconds).toBeNull();
  });

  it('🔴 une limite d’offre atteinte (une offre descendue) refuse un renommage direct : un refus lisible, pas une panne', async () => {
    const { deps, depot } = monterOutils();
    depot.lignes.get(WH)!.workflowId = SCN;
    depot.limite = true;
    await expect(outil('update_incoming_webhook').executer(deps, T, { webhook_id: WH, name: 'Autre' }, CSM))
      .rejects.toMatchObject({ code: 'plan_limit', precisions: { cause: 'plan_limit_reached' } });
  });

  it('🔴 les refus d’une modification : rien à changer, un scénario mal formé, un webhook inconnu, un réglage invalide', async () => {
    const { deps, depot } = monterOutils();
    await expect(outil('update_incoming_webhook').executer(deps, T, { webhook_id: WH }, CSM)).rejects.toMatchObject({ code: 'invalid_args' });
    await expect(outil('update_incoming_webhook').executer(deps, T, { webhook_id: WH, scenario_id: 'scn_1' }, CSM)).rejects.toMatchObject({ code: 'invalid_args' });
    await expect(outil('update_incoming_webhook').executer(deps, T, { webhook_id: SCN, name: 'x' }, CSM)).rejects.toMatchObject({ code: 'not_found' });
    await expect(outil('update_incoming_webhook').executer(deps, T, { webhook_id: WH, cooldown_seconds: 10 ** 9 }, CSM)).rejects.toMatchObject({ code: 'invalid_args' });
    expect(depot.appels).toEqual([]);
  });

  it('🔴 la suppression et le retrait du secret se préparent ; un secret neuf se rend une fois, journalisé', async () => {
    const { deps, depot, audit } = monterOutils();
    const suppression = await outil('delete_incoming_webhook').executer(deps, T, { webhook_id: WH }, CSM) as Bouton;
    expect(suppression.go_live.bouton).toBe('Supprimer le webhook');
    const secret = await outil('set_incoming_webhook_secret').executer(deps, T, { webhook_id: WH, secret: true }, CSM) as Record<string, unknown>;
    expect(secret).toMatchObject({ webhook_id: WH, secret: 'whk_neuf', header: 'X-Webhook-Secret', montre_une_fois: true });
    expect(audit).toEqual([{ action: 'webhook.secret_change', userId: CSM.userId, detail: { pose: true } }]);
    const retrait = await outil('set_incoming_webhook_secret').executer(deps, T, { webhook_id: WH, secret: false }, CSM) as Bouton;
    expect(retrait.go_live.bouton).toBe('Retirer le secret');
    await expect(outil('set_incoming_webhook_secret').executer(deps, T, { webhook_id: WH }, CSM)).rejects.toMatchObject({ code: 'invalid_args' });
    expect(depot.appels).toEqual(['rotateSecret']);
    expect(depot.lignes.get(WH)!.hasSecret).toBe(true);
  });

  it('effacer le dernier contenu reçu est direct ; un webhook inconnu, introuvable', async () => {
    const { deps, depot } = monterOutils();
    expect(await outil('erase_incoming_webhook_payload').executer(deps, T, { webhook_id: WH }, CSM)).toEqual({ webhook_id: WH, efface: true });
    expect(depot.lignes.get(WH)!.lastPayload).toBeNull();
    await expect(outil('erase_incoming_webhook_payload').executer(deps, T, { webhook_id: SCN }, CSM)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('🔴 chacun est réservé à une personne : une clé d’API ne les voit pas, et sans personne ils refusent', async () => {
    const cle = outilsPour({ scopes: ['mcp:read', 'mcp:write'], personne: null }).map((o) => o.nom);
    const { deps, depot } = monterOutils();
    for (const n of NOMS) {
      expect(cle, n).not.toContain(n);
      await expect(outil(n).executer(deps, T, { webhook_id: WH, name: 'x', opt_in: true, secret: true }, null), n).rejects.toMatchObject({ code: 'forbidden' });
    }
    expect(depot.appels).toEqual([]);
  });
});
