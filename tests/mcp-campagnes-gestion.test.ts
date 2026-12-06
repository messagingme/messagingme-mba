import { describe, it, expect } from 'vitest';
import { OUTILS, outilsPour, type DepsMcp } from '../src/mcp/outils';
import { MAX_ECHECS_LUS } from '../src/mcp/outils-campagnes-gestion';
import type { CampaignDetail, CampaignSummary } from '../src/campaign/store.pg';

/**
 * LA GESTION DES CAMPAGNES DEPUIS CLAUDE (lot 1 du CSM virtuel, B10, livraison 5a) : les outils passent par les fonctions
 * des routes (`src/http/campaigns.ts`), sur un faux dépôt dont les méthodes lisent `this` et notent l'espace visé. Le
 * renvoi à un destinataire a son propre fichier (`tests/mise-en-ligne-renvoi.test.ts`), puisqu'il part au oui.
 */
const T = 't1';
const C = '00000000-0000-4000-8000-0000000000a1';
const MOI = { userId: 'u1', autorisationId: 'aut-1' };
const outil = (nom: string) => {
  const o = OUTILS.find((x) => x.nom === nom);
  if (!o) throw new Error(`outil absent : ${nom}`);
  return o;
};
const destinataire = (i: number, over: Record<string, unknown> = {}) => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, contactId: `c${i}`, toE164: `+3361234${String(i).padStart(4, '0')}`,
  status: 'failed', messageId: null, error: 'variable manquante', errorCode: 132000, sentAt: null, deliveryStatus: null, deliveryError: null, ...over,
});

class FauxDepot {
  readonly appels: string[] = [];
  readonly ecritures: string[] = [];
  archivee = false;
  lancee = false;
  auFilDeLEau = true;
  statut = 'completed';
  campagnes = 1;
  recipients: Array<Record<string, unknown>> = [destinataire(1), destinataire(2, { status: 'sent', error: null, errorCode: null }), destinataire(3, { errorCode: 131026, error: 'non délivrable' })];
  private noter(quoi: string, tenant: string): boolean { this.appels.push(`${quoi}:${tenant}`); return tenant === T; }
  async campaignBelongsTo(id: string, tenant: string) { return this.noter('campaignBelongsTo', tenant) && id === C; }
  async listCampaignSummaries(tenant: string, opts?: { archived?: boolean }) {
    this.noter(`listCampaignSummaries(${opts?.archived === true})`, tenant);
    return Array.from({ length: this.campagnes }, (_, i) => ({ id: i === 0 ? C : `campagne-${i}`, name: 'Soldes', status: 'completed' } as unknown as CampaignSummary));
  }
  async getCampaignDetail(id: string, tenant: string) {
    if (!this.noter('getCampaignDetail', tenant) || id !== C) return null;
    const failed = this.recipients.filter((r) => r.status === 'failed' || r.deliveryStatus === 'failed').length;
    return { id: C, name: 'Soldes', status: this.statut, webhookId: null, chaine: [], paramMapping: [], counts: { failed }, recipients: this.recipients } as unknown as CampaignDetail;
  }
  async archiveCampaign(id: string, tenant: string) { this.noter('archiveCampaign', tenant); this.ecritures.push(`archive:${id}`); this.archivee = true; return true; }
  async unarchiveCampaign(id: string, tenant: string) { this.noter('unarchiveCampaign', tenant); this.ecritures.push(`unarchive:${id}`); this.archivee = false; return true; }
  async deleteDraftCampaign(id: string, tenant: string) {
    this.noter('deleteDraftCampaign', tenant);
    if (this.lancee) return false;
    this.ecritures.push(`delete:${id}`);
    return true;
  }
  /** Les échecs par pages, dans l'ordre de leur identifiant, après `apres` (lot « parité du lot 1 », point 2). */
  async listFailedRecipients(id: string, tenant: string, apres: string | null, limite: number) {
    if (!this.noter('listFailedRecipients', tenant) || id !== C) return null;
    const echecs = this.recipients
      .filter((r) => r.status === 'failed' || r.deliveryStatus === 'failed')
      .sort((a, b) => String(a.id).localeCompare(String(b.id)))
      .filter((r) => apres === null || String(r.id) > apres);
    return { status: this.statut, webhookId: null, recipients: echecs.slice(0, limite) } as unknown as { status: string; webhookId: null; recipients: CampaignDetail['recipients'] };
  }
  async stopWebhookCampaign(id: string, tenant: string) {
    if (!this.noter('stopWebhookCampaign', tenant) || id !== C || !this.auFilDeLEau) return false;
    this.ecritures.push(`stop:${id}`);
    return true;
  }
}

function monter() {
  const depot = new FauxDepot();
  const deps = { campagnes: { route: { repo: depot } } } as unknown as DepsMcp;
  return { deps, depot };
}

describe('la gestion des campagnes depuis Claude (CSM, B10, livraison 5a)', () => {
  it('🔴 les écritures sont réservées à une personne ; les deux lectures, comme get_campaign_stats, non ; tout est de la console', () => {
    const cle = outilsPour({ scopes: ['mcp:read', 'mcp:write'], personne: null }).map((o) => o.nom);
    for (const nom of ['archive_campaign', 'delete_campaign', 'retry_campaign_recipient']) expect(cle, nom).not.toContain(nom);
    for (const nom of ['list_campaigns', 'get_campaign']) expect(cle, nom).toContain(nom);
    for (const nom of ['list_campaigns', 'get_campaign', 'archive_campaign', 'delete_campaign', 'retry_campaign_recipient']) {
      expect(outil(nom).fonction, nom).toBe('console');
    }
  });

  it('list_campaigns : les actives, ou l’archive, de l’espace du jeton ; bornée (chaque envoi à une personne est une campagne), le total dit', async () => {
    const { deps, depot } = monter();
    expect(await outil('list_campaigns').executer(deps, T, {}, MOI)).toMatchObject({ campagnes: [{ id: C, name: 'Soldes' }], total: 1 });
    await outil('list_campaigns').executer(deps, T, { archived: true }, MOI);
    expect(depot.appels).toEqual([`listCampaignSummaries(false):${T}`, `listCampaignSummaries(true):${T}`]);
    depot.campagnes = 260;
    const defaut = await outil('list_campaigns').executer(deps, T, {}, MOI) as { campagnes: unknown[]; total: number };
    expect([defaut.campagnes.length, defaut.total]).toEqual([50, 260]);
    const maxi = await outil('list_campaigns').executer(deps, T, { limit: 1000 }, MOI) as { campagnes: unknown[] };
    expect(maxi.campagnes).toHaveLength(200);
  });

  it('get_campaign : la campagne sans la liste entière, ses échecs bornés, ceux qui se renvoient signalés ; une campagne d’ailleurs est introuvable', async () => {
    const { deps, depot } = monter();
    const r = await outil('get_campaign').executer(deps, T, { campaign_id: C }, MOI) as Record<string, unknown>;
    expect(r).not.toHaveProperty('recipients');
    expect(r).toMatchObject({ id: C, name: 'Soldes', counts: { failed: 2 }, echecs_tronques: false });
    expect(r.echecs).toEqual([
      { recipient_id: destinataire(1).id, contact_id: 'c1', to: destinataire(1).toE164, error: 'variable manquante', error_code: 132000, delivery_error: null, renvoyable: true },
      { recipient_id: destinataire(3).id, contact_id: 'c3', to: destinataire(3).toE164, error: 'non délivrable', error_code: 131026, delivery_error: null, renvoyable: false },
    ]);
    // Un échec de remise (parti, puis refusé par Meta) compte : il est rendu, et ne se renvoie pas ; une ligne purgée non plus.
    depot.recipients = [
      destinataire(4, { status: 'sent', error: null, errorCode: null, deliveryStatus: 'failed', deliveryError: '131026 non délivrable' }),
      destinataire(5, { toE164: 'anonyme' }),
    ];
    const remise = await outil('get_campaign').executer(deps, T, { campaign_id: C }, MOI) as { echecs: Array<Record<string, unknown>> };
    expect(remise.echecs.map((e) => [e.delivery_error, e.renvoyable])).toEqual([['131026 non délivrable', false], [null, false]]);
    // 🔴 Une campagne qui n'est ni en cours ni terminée : aucun échec ne s'y renvoie (son run enverrait toute son attente).
    depot.recipients = [destinataire(1)];
    depot.statut = 'paused';
    const pause = await outil('get_campaign').executer(deps, T, { campaign_id: C }, MOI) as { echecs: Array<Record<string, unknown>> };
    expect(pause.echecs[0]).toMatchObject({ renvoyable: false });
    depot.statut = 'completed';
    depot.recipients = Array.from({ length: MAX_ECHECS_LUS + 5 }, (_, i) => destinataire(i + 10));
    const borne = await outil('get_campaign').executer(deps, T, { campaign_id: C }, MOI) as { echecs: unknown[]; echecs_tronques: boolean };
    expect(borne.echecs).toHaveLength(MAX_ECHECS_LUS);
    expect(borne.echecs_tronques).toBe(true);
    await expect(outil('get_campaign').executer(deps, 't2', { campaign_id: C }, MOI)).rejects.toMatchObject({ code: 'not_found' });
    const avant = depot.appels.length;
    await expect(outil('get_campaign').executer(deps, T, { campaign_id: 'soldes' }, MOI)).rejects.toMatchObject({ code: 'invalid_args' });
    expect(depot.appels).toHaveLength(avant);
  });

  it('list_campaigns : offset lit la page suivante, le total reste celui de l’espace', async () => {
    const { deps, depot } = monter();
    depot.campagnes = 260;
    const suite = await outil('list_campaigns').executer(deps, T, { offset: 250, limit: 50 }, MOI) as { campagnes: Array<{ id: string }>; total: number };
    expect([suite.campagnes.length, suite.total, suite.campagnes[0]!.id]).toEqual([10, 260, 'campagne-250']);
    const audela = await outil('list_campaigns').executer(deps, T, { offset: 5000 }, MOI) as { campagnes: unknown[]; total: number };
    expect([audela.campagnes.length, audela.total]).toEqual([0, 260]);
  });

  it('🔴 list_campaign_failures : TOUS les échecs, page par page, sans recouvrement ni trou, au-delà des 100 de get_campaign (lot « parité du lot 1 », point 2)', async () => {
    const { deps, depot } = monter();
    // 250 échecs (dont des échecs de remise) mêlés à des envois réussis, dans le désordre.
    depot.recipients = Array.from({ length: 300 }, (_, i) => destinataire(300 - i, i % 6 === 0
      ? { status: 'sent', error: null, errorCode: null }
      : i % 6 === 1 ? { status: 'sent', error: null, errorCode: null, deliveryStatus: 'failed', deliveryError: '131026 non délivrable' } : {}));
    const attendus = depot.recipients.filter((r) => r.status === 'failed' || r.deliveryStatus === 'failed').map((r) => String(r.id)).sort();
    expect(attendus.length).toBe(250);
    const lus: string[] = [];
    let apres: string | undefined;
    for (let tour = 0; tour < 10; tour++) {
      const page = await outil('list_campaign_failures').executer(deps, T, { campaign_id: C, ...(apres ? { after: apres } : {}) }, MOI) as { echecs: Array<{ recipient_id: string }>; next_after: string | null; status: string };
      lus.push(...page.echecs.map((e) => e.recipient_id));
      if (page.next_after === null) break;
      apres = page.next_after;
    }
    expect(lus).toEqual(attendus);
    // Le 150e, que get_campaign ne montre pas, se trouve, et porte la règle du renvoi de get_campaign.
    const loin = await outil('list_campaign_failures').executer(deps, T, { campaign_id: C, after: attendus[148], limit: 1 }, MOI) as { echecs: Array<Record<string, unknown>> };
    expect(loin.echecs).toHaveLength(1);
    expect(loin.echecs[0]).toMatchObject({ recipient_id: attendus[149], renvoyable: expect.any(Boolean) });
    const parGet = await outil('get_campaign').executer(deps, T, { campaign_id: C }, MOI) as { echecs: Array<Record<string, unknown>>; echecs_tronques: boolean };
    expect(parGet.echecs_tronques).toBe(true);
    const page1 = await outil('list_campaign_failures').executer(deps, T, { campaign_id: C, limit: 200 }, MOI) as { echecs: Array<Record<string, unknown>>; next_after: string };
    const page2 = await outil('list_campaign_failures').executer(deps, T, { campaign_id: C, limit: 200, after: page1.next_after }, MOI) as { echecs: Array<Record<string, unknown>> };
    const memeLigne = [...page1.echecs, ...page2.echecs];
    for (const e of parGet.echecs) expect(memeLigne.find((x) => x.recipient_id === e.recipient_id)).toEqual(e);
  });

  it('list_campaign_failures : 100 par défaut, 200 au plus (une page plus grande dépasserait ce que Claude Code affiche), after nul vaut une absence, une lecture sans personne ; une campagne d’ailleurs est introuvable, un curseur mal formé refusé sans lire', async () => {
    const { deps, depot } = monter();
    depot.recipients = Array.from({ length: 700 }, (_, i) => destinataire(i + 1));
    const defaut = await outil('list_campaign_failures').executer(deps, T, { campaign_id: C }, MOI) as { echecs: unknown[]; next_after: string | null };
    expect(defaut.echecs).toHaveLength(100);
    expect(defaut.next_after).toBe(destinataire(100).id);
    const maxi = await outil('list_campaign_failures').executer(deps, T, { campaign_id: C, limit: 1000 }, MOI) as { echecs: unknown[] };
    expect(maxi.echecs).toHaveLength(200);
    const nul = await outil('list_campaign_failures').executer(deps, T, { campaign_id: C, after: null }, MOI) as { echecs: Array<{ recipient_id: string }> };
    expect(nul.echecs[0]!.recipient_id).toBe(destinataire(1).id);
    const derniere = await outil('list_campaign_failures').executer(deps, T, { campaign_id: C, after: destinataire(650).id }, MOI) as { echecs: unknown[]; next_after: string | null };
    expect([derniere.echecs.length, derniere.next_after]).toEqual([50, null]);
    await expect(outil('list_campaign_failures').executer(deps, 't2', { campaign_id: C }, MOI)).rejects.toMatchObject({ code: 'not_found' });
    const avant = depot.appels.length;
    await expect(outil('list_campaign_failures').executer(deps, T, { campaign_id: C, after: 'la-suite' }, MOI)).rejects.toMatchObject({ code: 'invalid_args' });
    expect(depot.appels).toHaveLength(avant);
    expect(outil('list_campaign_failures').fonction).toBe('console');
    expect(outilsPour({ scopes: ['mcp:read'], personne: null }).map((o) => o.nom)).toContain('list_campaign_failures');
  });

  it('archive_campaign : archiver puis sortir de l’archive, par la fonction de la route ; une campagne d’ailleurs ne bouge pas', async () => {
    const { deps, depot } = monter();
    expect(await outil('archive_campaign').executer(deps, T, { campaign_id: C, archived: true }, MOI)).toEqual({ archived: true, campaignId: C });
    expect(await outil('archive_campaign').executer(deps, T, { campaign_id: C, archived: false }, MOI)).toEqual({ archived: false, campaignId: C });
    expect(depot.ecritures).toEqual([`archive:${C}`, `unarchive:${C}`]);
    await expect(outil('archive_campaign').executer(deps, 't2', { campaign_id: C, archived: true }, MOI)).rejects.toMatchObject({ code: 'not_found' });
    await expect(outil('archive_campaign').executer(deps, T, { campaign_id: C }, MOI)).rejects.toMatchObject({ code: 'invalid_args' });
    expect(depot.ecritures).toHaveLength(2);
    await expect(outil('archive_campaign').executer(deps, T, { campaign_id: C, archived: true }, null)).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('🔴 delete_campaign : un brouillon se supprime ; une campagne partie est refusée, et l’archivage proposé', async () => {
    const { deps, depot } = monter();
    depot.lancee = true;
    await expect(outil('delete_campaign').executer(deps, T, { campaign_id: C }, MOI))
      .rejects.toMatchObject({ code: 'conflict', message: expect.stringMatching(/archivée/) });
    expect(depot.ecritures).toEqual([]);
    depot.lancee = false;
    expect(await outil('delete_campaign').executer(deps, T, { campaign_id: C }, MOI)).toEqual({ deleted: true, campaignId: C });
    await expect(outil('delete_campaign').executer(deps, 't2', { campaign_id: C }, MOI)).rejects.toMatchObject({ code: 'not_found' });
    expect(depot.ecritures).toEqual([`delete:${C}`]);
  });

  it('🔴 control_campaign stop : une campagne au fil de l’eau s’arrête pour de bon ; une autre est refusée, sans rien arrêter', async () => {
    const { deps, depot } = monter();
    expect(await outil('control_campaign').executer(deps, T, { campaign_id: C, action: 'stop' }, MOI)).toEqual({ campaign_id: C, status: 'completed' });
    expect(depot.ecritures).toEqual([`stop:${C}`]);
    depot.auFilDeLEau = false;
    await expect(outil('control_campaign').executer(deps, T, { campaign_id: C, action: 'stop' }, MOI))
      .rejects.toMatchObject({ code: 'conflict', message: expect.stringMatching(/déjà arrêtée, ou pas au fil de l’eau/) });
    expect(depot.ecritures).toHaveLength(1);
  });
});
