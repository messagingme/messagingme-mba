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

/** Un rendez-vous du faux Calendly ; seul E1 a des invités (I1 marqué, I2 sans marque). */
const rendezVous = (n: number, debut: string) => ({ uri: `https://api.calendly.com/scheduled_events/E${n}`, start_time: debut, name: 'Entretien' });

function monter(o: {
  compte?: CompteStocke; espaces?: string[]; etatAbonnement?: 'active' | 'disabled' | 401; rattrapage?: Date | null; pageInvites?: number;
  creationRefusee?: boolean; roleRelu?: 'owner' | 'user'; baseApi?: string;
  rendezVous?: { uri: string; start_time: string; name: string }[]; parPage?: number; pagesParPasse?: number; traitementEnPanne?: boolean;
} = {}) {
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
      if (u.pathname === '/organization_memberships') return { status: 200, json: { collection: [{ role: o.roleRelu ?? 'owner' }] } };
      if (methode === 'POST' && o.creationRefusee) return { status: 400, json: { title: 'Invalid Argument' } };
      if (methode === 'POST') return { status: 201, json: { resource: { uri: 'https://api.calendly.com/webhook_subscriptions/W-NEUF', callback_url: (corps as { url: string }).url, state: 'active' } } };
      if (u.pathname === '/scheduled_events') {
        // Comme Calendly : à partir de `min_start_time`, par début croissant, une page après l'autre.
        const min = new Date(u.searchParams.get('min_start_time') ?? 0).getTime();
        const tous = (o.rendezVous ?? [rendezVous(1, '2026-12-20T09:00:00.000000Z')]).filter((e) => new Date(e.start_time).getTime() >= min);
        const parPage = o.parPage ?? 100;
        const debut = Number(u.searchParams.get('page_token') ?? '0');
        const suivant = debut + parPage < tous.length ? String(debut + parPage) : null;
        return { status: 200, json: { collection: tous.slice(debut, debut + parPage), pagination: { next_page_token: suivant } } };
      }
      if (/^\/scheduled_events\/E[2-9]\/invitees$/.test(u.pathname)) {
        return { status: 200, json: { collection: [], pagination: { next_page_token: null } } };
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
  /** L'ordre des écritures qui comptent pour la relance : la demande de rattrapage, puis l'abonnement actif. */
  const ordre: string[] = [];
  const deps: DepsSurveillanceCalendly = {
    magasin: {
      async comptes() { return supprime ? [] : [c]; },
      async espacesDuCompte() { return o.espaces ?? ['t1']; },
      async jetonDuCompte() { return refuse ? null : { tenantId: 't1', jetonChiffre: 'chiffre:jeton' }; },
      async marquerJetonRefuse() { if (refuse) return false; refuse = true; return true; },
      async poserAbonnement(_id, a) { ordre.push(`abonnement ${a.etat}`); c = { ...c, abonnementUri: a.uri, abonnementEtat: a.etat, cleSignatureChiffree: a.cleChiffree }; },
      async poserEtatAbonnement(_id, etat) { c = { ...c, abonnementEtat: etat }; },
      async supprimerCompte() { supprime = true; },
      async demanderRattrapage(_id, depuis) { ordre.push('rattrapage'); rattrapages.push(depuis); rattrapage = rattrapage && rattrapage < depuis ? rattrapage : depuis; },
      async lireRattrapage() { return rattrapage; },
      async solderRattrapage(_id, depuis) { if (rattrapage?.getTime() === depuis.getTime()) rattrapage = null; },
      async avancerRattrapage(_id, depuis, reprise) { if (rattrapage?.getTime() === depuis.getTime()) rattrapage = reprise; },
    },
    ...(o.pagesParPasse ? { pagesParPasse: o.pagesParPasse } : {}),
    http,
    chiffrer: (x) => `chiffre:${x}`,
    dechiffrer: (x) => x.replace(/^chiffre:/, ''),
    baseApi: o.baseApi ?? 'https://api.messagingme.app',
    traitement: {
      magasin: {
        async espacesDuCompte() { return ['t1']; },
        async ficheParmi(_e, contactId) { return contactId === FICHE ? { tenantId: 't1', contactId } : null; },
        async ficheDeLInvite() { return null; },
        async noterIgnore() {},
        async avecFiche(_t, _c, travail) {
          if (o.traitementEnPanne) throw new Error('base indisponible');
          return travail({
            async rdv() { return rdvs.map(({ compteId: _x, ...r }) => r); },
            async ranger(r) { const i = rdvs.findIndex((x) => x.inviteUri === r.inviteUri); if (i >= 0) rdvs[i] = r; else rdvs.push(r); },
            async marquerRemplace() {},
            async ecrireChamps() {},
            async waId() { return '33600000001'; },
            transaction: { executeSql: async () => ({ rows: [] }) },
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
  return { deps, appels, journal, rdvs, rattrapages, ordre, etat: () => c, supprime: () => supprime, rattrapage: () => rattrapage };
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

  it('🔴 le rattrapage se demande AVANT que l’abonnement recréé passe actif (sinon la relance lirait un agenda « fiable » trop tôt)', async () => {
    const { deps, ordre } = monter({ etatAbonnement: 'disabled' });
    await surveillerComptes(deps, MAINTENANT);
    expect(ordre).toEqual(['rattrapage', 'abonnement actif']);
  });

  it('🔴 une recréation refusée par Calendly : le compte passe désactivé, signalé UNE fois au journal', async () => {
    const { deps, journal, etat } = monter({ etatAbonnement: 'disabled', creationRefusee: true });
    await surveillerComptes(deps, MAINTENANT);
    expect(etat().abonnementEtat).toBe('desactive');
    await surveillerComptes(deps, MAINTENANT);
    expect(journal.map((j) => j.statut)).toEqual(['erreur_outil']);
  });

  it('🔴 un jeton relu qui ne couvre plus la même cible : rien n’est recréé ailleurs, le compte passe désactivé', async () => {
    const { deps, appels, etat, journal } = monter({ etatAbonnement: 'disabled', roleRelu: 'user' });
    await surveillerComptes(deps, MAINTENANT);
    expect(appels.filter((a) => a.methode === 'POST')).toHaveLength(0);
    expect(etat().abonnementEtat).toBe('desactive');
    expect(journal.map((j) => j.statut)).toEqual(['erreur_outil']);
  });

  it('sans adresse publique de l’API, aucun abonnement n’est recréé (Calendly livrerait nulle part)', async () => {
    const { deps, appels } = monter({ etatAbonnement: 'disabled', baseApi: '' });
    await surveillerComptes(deps, MAINTENANT);
    expect(appels.filter((a) => a.methode === 'POST' || a.methode === 'DELETE')).toHaveLength(0);
  });

  it('🔴 un jeton refusé : branchement marqué, UNE ligne au journal (source calendly), pas une par passage', async () => {
    const { deps, journal } = monter({ etatAbonnement: 401 });
    expect((await surveillerComptes(deps, MAINTENANT)).refuses).toBe(1);
    await surveillerComptes(deps, MAINTENANT);
    expect(journal).toEqual([{ tenantId: 't1', source: 'calendly', statut: 'refuse' }]);
  });

  it('🔴 le rattrapage range les invités marqués et ignore les autres, par le même traitement que le webhook, puis se solde', async () => {
    const { deps, rdvs, rattrapage } = monter({ rattrapage: new Date('2026-11-04T00:00:00Z') });
    const b = await surveillerComptes(deps, MAINTENANT);
    expect(b).toMatchObject({ ranges: 1, ignores: 1, aSuivre: 0 });
    expect(rdvs.map((r) => [r.inviteId, r.actif])).toEqual([['I1', true]]);
    expect(rattrapage()).toBeNull();
  });

  it('🔴 un rattrapage interrompu par une panne de Calendly garde sa demande pour la passe suivante', async () => {
    const depuis = new Date('2026-11-04T00:00:00Z');
    const { deps, rattrapages, journal, rattrapage } = monter({ rattrapage: depuis, pageInvites: 500 });
    await surveillerComptes(deps, MAINTENANT);
    expect(rattrapage()).toEqual(depuis);
    expect(rattrapages).toEqual([]);
    expect(journal.map((j) => j.statut)).toEqual(['erreur_outil']);
  });

  it('🔴 une erreur du traitement garde la demande posée, et la passe lève pour que le worker alerte', async () => {
    const depuis = new Date('2026-11-04T00:00:00Z');
    const { deps, rattrapage } = monter({ rattrapage: depuis, traitementEnPanne: true });
    await expect(surveillerComptes(deps, MAINTENANT)).rejects.toThrow(/1 compte\(s\) Calendly en échec/);
    expect(rattrapage()).toEqual(depuis);
  });

  it('🔴 au plafond d’une passe, la demande avance au dernier RDV lu, et la passe suivante finit sans rien sauter', async () => {
    const { deps, appels, rattrapage } = monter({
      rattrapage: new Date('2026-11-04T00:00:00Z'), parPage: 1, pagesParPasse: 2,
      rendezVous: [rendezVous(1, '2026-12-20T09:00:00Z'), rendezVous(2, '2026-12-21T09:00:00Z'), rendezVous(3, '2026-12-22T09:00:00Z')],
    });
    const premiere = await surveillerComptes(deps, MAINTENANT);
    expect(premiere.aSuivre).toBe(1);
    expect(rattrapage()).toEqual(new Date('2026-12-21T09:00:00Z'));
    const seconde = await surveillerComptes(deps, MAINTENANT);
    expect(seconde.aSuivre).toBe(0);
    expect(rattrapage()).toBeNull();
    const lus = appels.map((a) => new URL(a.url).pathname).filter((p) => p.endsWith('/invitees')).map((p) => p.split('/')[2]);
    expect(lus).toEqual(['E1', 'E2', 'E2', 'E3']);
  });
});
