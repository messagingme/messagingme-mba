import { describe, it, expect } from 'vitest';
import { MetaClientFactory } from '../src/meta/factory';
import { sansLigneDeCredit } from './credit-whatsapp-fixtures';
import { MetaCredentialsResolver } from '../src/meta/credentials';
import type { HttpTransport, HttpResponse } from '../src/meta/http';
import {
  NumeroBloqueError, NumeroDelieError, NumeroGeleError, NumeroSuspenduError, MESSAGE_NUMERO_GELE, creerGardeNumeroGele,
} from '../src/meta/numero-delie';
import { creerLectureGel, leverLesPausesDuGel, type GelNumeros } from '../src/comptes/gel';
import { campaignRunJob, type RunJobDeps } from '../src/campaign/run-job';
import type { RecipientStore, CampaignStore, QualityProvider } from '../src/campaign/engine';
import type { Campaign, Recipient } from '../src/campaign/types';
import { messageDePause, MOTIFS_DE_PAUSE, PAUSES_SANS_REPRISE, type MotifDePause } from '../src/campaign/pause';

/**
 * LE NUMÉRO GELÉ (spec docs/superpowers/specs/2026-12-29-plusieurs-numeros-design.md, lot 1) : le numéro d'un espace
 * ajouté que la formule de son compte ne couvre plus ne peut plus rien envoyer. Le refus vit au point d'envoi unique, à
 * côté du numéro délié et du numéro suspendu, et tout chemin qui traite ceux-là traite aussi le gel
 * (`tests/numero-suspendu.test.ts` en tient l'inventaire, par la classe mère).
 */
const HORS = { limite: 'numeros' as const, max: 1, offre: 'base' as const, rang: 1 };
const gelDes = (geles: string[]): GelNumeros => ({ horsOffre: async (t) => (geles.includes(t) ? HORS : null) });

// --------------------------------------------------------------------------------------------------------
// La lecture : l'espace du numéro, puis la seule règle du gel
// --------------------------------------------------------------------------------------------------------

describe('creerLectureGel', () => {
  it('🔴 le numéro d’un espace hors de sa formule est gelé ; celui d’un espace servi ne l’est pas', async () => {
    const lire = creerLectureGel({ espaceDuNumero: async (pn) => (pn === 'pn-gele' ? 'gele' : 'servi'), gel: gelDes(['gele']) });
    expect(await lire('pn-gele')).toBe(true);
    expect(await lire('pn-servi')).toBe(false);
  });

  it('un numéro inconnu : pas gelé, et l’offre n’est même pas lue', async () => {
    const lus: string[] = [];
    const lire = creerLectureGel({ espaceDuNumero: async () => null, gel: { horsOffre: async (t) => { lus.push(t); return HORS; } } });
    expect(await lire('pn-inconnu')).toBe(false);
    expect(lus).toEqual([]);
  });
});

describe('la garde en cache (comme celles du délié et du suspendu)', () => {
  it('une lecture par numéro dans la fenêtre, relue après, vidée par `invaliderTout`', async () => {
    let t = 0;
    let gele = false;
    const lectures: string[] = [];
    const g = creerGardeNumeroGele(async (pn) => { lectures.push(pn); return gele; }, 5_000, () => t);
    expect(await g.estGele('pn1')).toBe(false);
    gele = true;
    t = 4_999;
    expect(await g.estGele('pn1')).toBe(false);
    t = 10_000;
    expect(await g.estGele('pn1')).toBe(true);
    g.invaliderTout();
    gele = false;
    expect(await g.estGele('pn1')).toBe(false);
    expect(lectures).toEqual(['pn1', 'pn1', 'pn1']);
  });
});

// --------------------------------------------------------------------------------------------------------
// Le point de passage des envois
// --------------------------------------------------------------------------------------------------------

class Transport implements HttpTransport {
  readonly appels: string[] = [];
  async post(url: string): Promise<HttpResponse> {
    this.appels.push(url);
    return { status: 200, json: { messages: [{ id: 'wamid.ok' }] } };
  }
}

function fabrique(o: { delies?: string[]; suspendus?: string[]; geles?: string[] }, transport: Transport, resolutions: string[]) {
  const resolver = new MetaCredentialsResolver({
    getWabaIdForTenant: async (t) => { resolutions.push(t); return null; },
    credentials: { getCredentialsByWaba: async () => null, markTokenInvalid: async () => {} },
    decrypt: (e) => e,
    fallbackToken: 'GLOBAL',
  });
  return new MetaClientFactory({
    resolver, transport, version: 'v25.0', marketingViaLite: false,
    numerosDelies: { estDelie: async (pn) => (o.delies ?? []).includes(pn) },
    numerosSuspendus: { estSuspendu: async (pn) => (o.suspendus ?? []).includes(pn) },
    numerosGeles: { estGele: async (pn) => (o.geles ?? []).includes(pn) },
    listeDeLAgent: { retirerAvantUnModele: async () => {} },
    // Les modèles du mois sans limite (lot 6) : ces tests ne portent pas sur l'offre.
    quotaModeles: { consommer: async () => ({ ok: true }) },
    creditWhatsapp: sansLigneDeCredit,
  });
}

describe('le point de passage des envois refuse un numéro gelé', () => {
  it('🔴 gelé : NumeroGeleError (un NumeroBloqueError), AVANT le jeton, et rien ne part chez Meta', async () => {
    const transport = new Transport();
    const resolutions: string[] = [];
    const f = fabrique({ geles: ['pn1'] }, transport, resolutions);
    await expect(f.clientForTenant('t1', 'pn1')).rejects.toBeInstanceOf(NumeroGeleError);
    await expect(f.senderForTenant('t1', 'pn1')).rejects.toBeInstanceOf(NumeroBloqueError);
    await expect(f.verifierNumero('pn1')).rejects.toMatchObject({ motif: 'numero_gele', statusCode: 409 });
    expect(resolutions).toEqual([]);
    expect(transport.appels).toEqual([]);
  });

  it('🔴 l’ordre des trois gardes : le délié prime, puis le suspendu, puis le gelé', async () => {
    const delie = await fabrique({ delies: ['pn1'], suspendus: ['pn1'], geles: ['pn1'] }, new Transport(), []).verifierNumero('pn1').catch((err: unknown) => err);
    expect(delie).toBeInstanceOf(NumeroDelieError);
    const suspendu = await fabrique({ suspendus: ['pn1'], geles: ['pn1'] }, new Transport(), []).verifierNumero('pn1').catch((err: unknown) => err);
    expect(suspendu).toBeInstanceOf(NumeroSuspenduError);
  });

  it('ni délié, ni suspendu, ni gelé : l’envoi part comme avant, et un autre numéro gelé ne le retient pas', async () => {
    const transport = new Transport();
    const client = await fabrique({ geles: ['pn2'] }, transport, []).clientForTenant('t1', 'pn1');
    await expect(client.sendText('33600000001', 'bonjour')).resolves.toMatchObject({ messageId: 'wamid.ok' });
  });

  it('le refus dit pourquoi, sans identifiant', () => {
    const e = new NumeroGeleError('pn-secret-42');
    expect(e.message).toBe(MESSAGE_NUMERO_GELE);
    expect(e.message).toMatch(/formule/);
    expect(e.message).not.toContain('pn-secret-42');
  });
});

// --------------------------------------------------------------------------------------------------------
// Une campagne qui bute sur un numéro gelé
// --------------------------------------------------------------------------------------------------------

class Destinataires implements RecipientStore {
  async noterRaison(): Promise<void> { /* rien */ }
  constructor(private readonly pending: Recipient[]) {}
  async listPending(): Promise<Recipient[]> { return this.pending; }
  async claim(): Promise<boolean> { return true; }
  async relacher(): Promise<void> { /* rien */ }
  async markResult(): Promise<void> { /* rien */ }
}
class Campagnes implements CampaignStore {
  async setStatus(_id: string, _status: Campaign['status'], _pause?: { raison: MotifDePause; reprise: Date | null }): Promise<void> { /* rien */ }
}
const qualite: QualityProvider = { getRating: async () => 'GREEN' };
const DEUX: Recipient[] = [
  { id: 'r1', contactId: 'x', toE164: '+33611', resolvedParams: [], status: 'pending' },
  { id: 'r2', contactId: 'y', toE164: '+33622', resolvedParams: [], status: 'pending' },
];
const whatsapp: Campaign = {
  id: 'c1', tenantId: 't1', phoneNumberId: 'pn1', category: 'marketing',
  templateName: 'promo', templateLanguage: 'fr', paramMapping: [], status: 'running', workflowId: null, ratePerMinute: null, startNodeId: null,
};

describe('campagne et numéro gelé', () => {
  it('🔴 le run bute sur le gel : pause `numero_gele` écrite, avec son message', async () => {
    const appels: Array<[string, string, string, string]> = [];
    const deps: RunJobDeps = {
      repo: { getCampaign: async () => whatsapp },
      senderFor: async (_c, pn) => { throw new NumeroGeleError(pn); },
      recipients: new Destinataires(DEUX),
      campaigns: new Campagnes(),
      quality: qualite,
      numerosDelies: { pauserCampagne: async (id, tenant, pn, motif) => { appels.push([id, tenant, pn, motif]); return true; } },
    };
    const report = await campaignRunJob({ campaignId: 'c1' }, deps);
    expect(report).toMatchObject({ sent: 0, failed: 0, paused: true, reason: messageDePause('numero_gele', null, undefined) });
    expect(appels).toEqual([['c1', 't1', 'pn1', 'numero_gele']]);
  });

  it('🔴 la pause non écrite (campagne arrêtée entre-temps) ne prétend pas que le numéro a été relié', async () => {
    const deps: RunJobDeps = {
      repo: { getCampaign: async () => whatsapp },
      senderFor: async (_c, pn) => { throw new NumeroGeleError(pn); },
      recipients: new Destinataires(DEUX),
      campaigns: new Campagnes(),
      quality: qualite,
      numerosDelies: { pauserCampagne: async () => false },
    };
    const report = await campaignRunJob({ campaignId: 'c1' }, deps);
    expect(report).toMatchObject({ paused: false });
    expect(report.reason).not.toMatch(/relié/);
    expect(report.reason).toMatch(/formule/);
    expect(report.reason).toMatch(/ne tourne plus/);
  });

  it('le message dit que la campagne reprend d’elle-même quand la formule couvre le numéro ; personne ne la relance à la main', () => {
    const m = messageDePause('numero_gele', null, undefined);
    expect(m).toMatch(/formule/);
    expect(m).toMatch(/reprendra d’elle-même/);
    expect(MOTIFS_DE_PAUSE).toContain('numero_gele');
    expect(PAUSES_SANS_REPRISE.has('numero_gele')).toBe(true);
  });
});

// --------------------------------------------------------------------------------------------------------
// Le dégel : rien ne s'écrit quand la formule revient, c'est un balayage qui lève les pauses
// --------------------------------------------------------------------------------------------------------

describe('leverLesPausesDuGel', () => {
  it('🔴 un espace qui n’est plus gelé retrouve ses campagnes ; un espace encore gelé garde ses pauses', async () => {
    const leves: string[] = [];
    const n = await leverLesPausesDuGel({
      espacesEnPause: async () => ['degele', 'gele'],
      gel: gelDes(['gele']),
      leverPauses: async (t) => { leves.push(t); return 2; },
    });
    expect(leves).toEqual(['degele']);
    expect(n).toBe(2);
  });

  it('une panne sur un espace n’arrête pas les autres', async () => {
    const leves: string[] = [];
    const n = await leverLesPausesDuGel({
      espacesEnPause: async () => ['casse', 'degele'],
      gel: { horsOffre: async (t) => { if (t === 'casse') throw new Error('base muette'); return null; } },
      leverPauses: async (t) => { leves.push(t); return 1; },
    });
    expect(leves).toEqual(['degele']);
    expect(n).toBe(1);
  });
});
