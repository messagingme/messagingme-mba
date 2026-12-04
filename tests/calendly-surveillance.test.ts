import { describe, it, expect } from 'vitest';
import { surveillerComptes, type DepsSurveillanceCalendly } from '../src/calendly/surveillance';
import type { HttpCalendly, Methode, ReponseHttp } from '../src/calendly/api';
import type { CompteStocke, RdvAEcrire } from '../src/calendly/store.pg';

/**
 * La surveillance des comptes Calendly et le rattrapage (tâche 7 du plan `2026-12-04-integration-calendly.md`), contre un
 * faux Calendly réglable et un magasin en mémoire.
 */
const MAINTENANT = new Date('2026-12-04T12:00:00Z');
const ORG = 'https://api.calendly.com/organizations/ORG1';
const ABO = 'https://api.calendly.com/webhook_subscriptions/W-ANCIEN';
const FICHE = '11111111-1111-4111-8111-111111111111';
const EVT = 'https://api.calendly.com/scheduled_events/E1';

function compte(o: Partial<CompteStocke> = {}): CompteStocke {
  return {
    id: 'c1', portee: 'organization', cibleUri: ORG, organisationUri: ORG, nom: 'Org', abonnementUri: ABO, abonnementEtat: 'actif',
    cleSignatureChiffree: 'chiffre:k', derniereReceptionLe: new Date('2026-12-01T00:00:00Z'), rattrapageDepuis: null, ...o,
  };
}

function monter(o: { compte?: CompteStocke; espaces?: string[]; etatAbonnement?: 'active' | 'disabled' | 401; rattrapage?: Date | null; pageInvites?: number } = {}) {
  const appels: { methode: Methode; url: string; corps: unknown }[] = [];
  const journal: { tenantId: string; source: string; statut?: string }[] = [];
  const rdvs: RdvAEcrire[] = [];
  const rattrapages: Date[] = [];
  let refuse = false;
  let rattrapage = o.rattrapage ?? null;
  const http: HttpCalendly = {
    async requete(methode, url, _e, corps): Promise<ReponseHttp> {
      appels.push({ methode, url, corps });
      const u = new URL(url);
      if (methode === 'GET' && url === ABO) {
        if (o.etatAbonnement === 401) return { status: 401, json: null };
        return { status: 200, json: { resource: { uri: ABO, callback_url: 'https://api.messagingme.app/calendly/webhooks/c1', state: o.etatAbonnement ?? 'active' } } };
      }
      if (methode === 'DELETE') return { status: 204, json: null };
      if (u.pathname === '/users/me') return { status: 200, json: { resource: { uri: 'https://api.calendly.com/users/U', name: 'Admin', current_organization: ORG } } };
      if (u.pathname === '/organization_memberships') return { status: 200, json: { collection: [{ role: 'owner' }] } };
      if (methode === 'POST') return { status: 201, json: { resource: { uri: 'https://api.calendly.com/webhook_subscriptions/W-NEUF', callback_url: (corps as { url: string }).url, state: 'active' } } };
      if (u.pathname === '/scheduled_events') {
        return { status: 200, json: { collection: [{ uri: EVT, start_time: '2026-12-20T09:00:00.000000Z', name: 'Entretien' }], pagination: { next_page_token: null } } };
      }
      if (u.pathname === '/scheduled_events/E1/invitees') {
        if (o.pageInvites === 500) return { status: 400, json: null };
        return { status: 200, json: { collection: [
          { uri: `${EVT}/invitees/I1`, status: 'active', tracking: { utm_content: FICHE } },
          { uri: `${EVT}/invitees/I2`, status: 'active', tracking: { utm_content: null } },
        ], pagination: { next_page_token: null } } };
      }
      return { status: 404, json: null };
    },
  };
  let c = o.compte ?? compte();
  let supprime = false;
  const deps: DepsSurveillanceCalendly = {
    magasin: {
      async comptes() { return supprime ? [] : [c]; },
      async espacesDuCompte() { return o.espaces ?? ['t1']; },
      async jetonDuCompte() { return refuse ? null : { tenantId: 't1', jetonChiffre: 'chiffre:jeton' }; },
      async marquerJetonRefuse() { if (refuse) return false; refuse = true; return true; },
      async poserAbonnement(_id, a) { c = { ...c, abonnementUri: a.uri, abonnementEtat: a.etat, cleSignatureChiffree: a.cleChiffree }; },
      async supprimerCompte() { supprime = true; },
      async demanderRattrapage(_id, depuis) { rattrapages.push(depuis); rattrapage = rattrapage && rattrapage < depuis ? rattrapage : depuis; },
      async prendreRattrapage() { const d = rattrapage; rattrapage = null; return d; },
    },
    http,
    chiffrer: (x) => `chiffre:${x}`,
    dechiffrer: (x) => x.replace(/^chiffre:/, ''),
    baseApi: 'https://api.messagingme.app',
    traitement: {
      magasin: {
        async espacesDuCompte() { return ['t1']; },
        async ficheParmi(_e, contactId) { return contactId === FICHE ? { tenantId: 't1', contactId } : null; },
        async avecFiche(_t, _c, travail) {
          return travail({
            async rdv() { return rdvs.map(({ compteId: _x, ...r }) => r); },
            async ranger(r) { const i = rdvs.findIndex((x) => x.inviteUri === r.inviteUri); if (i >= 0) rdvs[i] = r; else rdvs.push(r); },
            async marquerRemplace() {},
            async ecrireChamps() {},
          });
        },
      },
      consoleOuverte: async () => true,
      fuseauDe: async () => 'Europe/Paris',
      enfilerEvenement: async () => {},
    },
    journal: {
      async ouvrir(i) { journal.push({ tenantId: i.tenantId, source: i.source }); return 'j1'; },
      async clore(i) { const d = journal[journal.length - 1]; if (d) d.statut = i.status; },
    },
  };
  return { deps, appels, journal, rdvs, rattrapages, etat: () => c, supprime: () => supprime };
}

describe('surveillerComptes', () => {
  it('🔴 un compte que plus aucun espace n’a branché est supprimé, sans appeler Calendly', async () => {
    const { deps, appels, supprime } = monter({ espaces: [] });
    const b = await surveillerComptes(deps, MAINTENANT);
    expect(b.supprimes).toBe(1);
    expect(supprime()).toBe(true);
    expect(appels).toHaveLength(0);
  });

  it('un abonnement actif : rien à recréer, rien à rattraper', async () => {
    const { deps, appels } = monter();
    const b = await surveillerComptes(deps, MAINTENANT);
    expect(b).toMatchObject({ recrees: 0, refuses: 0, ranges: 0 });
    expect(appels.map((a) => a.methode)).toEqual(['GET']);
  });

  it('🔴 un abonnement désactivé par Calendly : supprimé puis recréé avec une clé neuve, rattrapage depuis la dernière réception', async () => {
    const { deps, appels, etat, rattrapages } = monter({ etatAbonnement: 'disabled' });
    const b = await surveillerComptes(deps, MAINTENANT);
    expect(b.recrees).toBe(1);
    expect(appels.filter((a) => a.methode === 'DELETE').map((a) => a.url)).toEqual([ABO]);
    const creation = appels.find((a) => a.methode === 'POST')!.corps as { signing_key: string };
    expect(etat()).toMatchObject({ abonnementUri: 'https://api.calendly.com/webhook_subscriptions/W-NEUF', abonnementEtat: 'actif' });
    expect(etat().cleSignatureChiffree).toBe(`chiffre:${creation.signing_key}`);
    expect(rattrapages[0]).toEqual(new Date('2026-12-01T00:00:00Z'));
    // Le rattrapage demandé s'est joué dans le même passage : l'invité marqué est rangé.
    expect(b.ranges).toBe(1);
  });

  it('🔴 un jeton refusé : branchement marqué, UNE ligne au journal (source calendly), pas une par passage', async () => {
    const { deps, journal } = monter({ etatAbonnement: 401 });
    expect((await surveillerComptes(deps, MAINTENANT)).refuses).toBe(1);
    await surveillerComptes(deps, MAINTENANT);
    expect(journal).toEqual([{ tenantId: 't1', source: 'calendly', statut: 'refuse' }]);
  });

  it('🔴 le rattrapage range les invités marqués et ignore les autres, par le même traitement que le webhook', async () => {
    const { deps, rdvs } = monter({ rattrapage: new Date('2026-11-04T00:00:00Z') });
    const b = await surveillerComptes(deps, MAINTENANT);
    expect(b).toMatchObject({ ranges: 1, ignores: 1 });
    expect(rdvs.map((r) => [r.inviteId, r.actif])).toEqual([['I1', true]]);
  });

  it('un rattrapage interrompu par une panne se repose pour le passage suivant', async () => {
    const depuis = new Date('2026-11-04T00:00:00Z');
    const { deps, rattrapages, journal } = monter({ rattrapage: depuis, pageInvites: 500 });
    await surveillerComptes(deps, MAINTENANT);
    expect(rattrapages).toEqual([depuis]);
    expect(journal.map((j) => j.statut)).toEqual(['erreur_outil']);
  });
});
