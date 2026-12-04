import { describe, it, expect } from 'vitest';
import {
  creerAbonnement, estUriCalendly, idDeUri, lireAbonnement, lireCompte, listerAbonnements, pageInvites, pageRendezVous,
  supprimerAbonnement, type HttpCalendly, type Methode, type ReponseHttp,
} from '../src/calendly/api';

/** Un faux transport : il rend les réponses de la file dans l'ordre, et garde chaque appel. */
function faux(reponses: ReponseHttp[]) {
  const appels: { methode: Methode; url: string; entetes: Record<string, string>; corps: unknown }[] = [];
  const http: HttpCalendly = {
    async requete(methode, url, entetes, corps) {
      appels.push({ methode, url, entetes, corps });
      const r = reponses.shift();
      if (!r) throw new Error(`appel non prévu : ${methode} ${url}`);
      return r;
    },
  };
  return { http, appels };
}
const SANS_ATTENTE = { sleep: async () => {} };
const ORG = 'https://api.calendly.com/organizations/ORG1';
const MOI = 'https://api.calendly.com/users/USR1';

describe('estUriCalendly', () => {
  it('🔴 n’admet que l’API de Calendly : le jeton ne part jamais ailleurs', () => {
    expect(estUriCalendly(ORG)).toBe(true);
    expect(estUriCalendly('https://api.calendly.com.attaquant.fr/x')).toBe(false);
    expect(estUriCalendly('https://api.calendly.com@attaquant.fr/x')).toBe(false);
    expect(estUriCalendly('http://api.calendly.com/x')).toBe(false);
    expect(estUriCalendly('https://calendly.com/x')).toBe(false);
    expect(estUriCalendly(`https://api.calendly.com/${'a'.repeat(600)}`)).toBe(false);
    expect(estUriCalendly(42)).toBe(false);
  });

  it('idDeUri rend le dernier segment', () => {
    expect(idDeUri('https://api.calendly.com/scheduled_events/E1/invitees/INV9')).toBe('INV9');
    expect(idDeUri('https://api.calendly.com/webhook_subscriptions/W1/')).toBe('W1');
  });
});

describe('lireCompte', () => {
  it('🔴 un administrateur couvre toute son organisation (portée organization, cible = l’organisation)', async () => {
    const { http, appels } = faux([
      { status: 200, json: { resource: { uri: MOI, name: 'Jean Dupont', current_organization: ORG } } },
      { status: 200, json: { collection: [{ role: 'admin' }] } },
    ]);
    const r = await lireCompte(http, 'jeton-x', SANS_ATTENTE);
    expect(r).toEqual({ ok: true, compte: {
      utilisateurUri: MOI, nom: 'Jean Dupont', organisationUri: ORG, role: 'admin', portee: 'organization', cibleUri: ORG,
    } });
    expect(appels[0]?.entetes.authorization).toBe('Bearer jeton-x');
    const adh = new URL(appels[1]!.url);
    expect(adh.pathname).toBe('/organization_memberships');
    expect(adh.searchParams.get('user')).toBe(MOI);
    expect(adh.searchParams.get('organization')).toBe(ORG);
  });

  it('un simple membre ne couvre que lui (portée user, cible = l’utilisateur)', async () => {
    const { http } = faux([
      { status: 200, json: { resource: { uri: MOI, name: null, current_organization: ORG } } },
      { status: 200, json: { collection: [{ role: 'user' }] } },
    ]);
    const r = await lireCompte(http, 'jeton-x', SANS_ATTENTE);
    expect(r.ok && r.compte).toMatchObject({ portee: 'user', cibleUri: MOI, nom: 'Calendly', role: 'user' });
  });

  it('🔴 un jeton refusé se nomme (401 jeton, 403 droits), une réponse mal formée est une panne', async () => {
    expect(await lireCompte(faux([{ status: 401, json: null }]).http, 'j', SANS_ATTENTE)).toEqual({ ok: false, cause: 'jeton', statut: 401 });
    expect(await lireCompte(faux([{ status: 403, json: null }]).http, 'j', SANS_ATTENTE)).toEqual({ ok: false, cause: 'droits', statut: 403 });
    const etrangere = { resource: { uri: 'https://autre.fr/u', name: 'x', current_organization: ORG } };
    expect(await lireCompte(faux([{ status: 200, json: etrangere }]).http, 'j', SANS_ATTENTE)).toMatchObject({ ok: false, cause: 'panne' });
    expect(await lireCompte(faux([]).http, '', SANS_ATTENTE)).toEqual({ ok: false, cause: 'jeton', statut: 0 });
  });

  it('un 500 puis un 200 : rejoué', async () => {
    const { http, appels } = faux([
      { status: 500, json: null },
      { status: 200, json: { resource: { uri: MOI, name: 'A', current_organization: ORG } } },
      { status: 200, json: { collection: [{ role: 'owner' }] } },
    ]);
    const r = await lireCompte(http, 'j', SANS_ATTENTE);
    expect(r.ok && r.compte.portee).toBe('organization');
    expect(appels).toHaveLength(3);
  });
});

describe('les abonnements', () => {
  const abo = { uri: 'https://api.calendly.com/webhook_subscriptions/W1', callback_url: 'https://api.messagingme.app/calendly/webhooks/c1', state: 'active', retry_started_at: null };

  it('🔴 la création porte la clé de signature, les deux événements, la portée, l’utilisateur pour la seule portée user', async () => {
    const { http, appels } = faux([{ status: 201, json: { resource: abo } }, { status: 201, json: { resource: abo } }]);
    const base = { url: abo.callback_url, organisationUri: ORG, utilisateurUri: MOI, cleSignature: 'cle-1' };
    const r = await creerAbonnement(http, 'j', { ...base, portee: 'organization' }, SANS_ATTENTE);
    expect(r).toEqual({ ok: true, abonnement: { uri: abo.uri, url: abo.callback_url, etat: 'active', retryStartedAt: null } });
    expect(appels[0]?.methode).toBe('POST');
    expect(appels[0]?.corps).toEqual({
      url: abo.callback_url, events: ['invitee.created', 'invitee.canceled'], organization: ORG, scope: 'organization', signing_key: 'cle-1',
    });
    await creerAbonnement(http, 'j', { ...base, portee: 'user' }, SANS_ATTENTE);
    expect(appels[1]?.corps).toMatchObject({ scope: 'user', user: MOI, signing_key: 'cle-1' });
  });

  it('🔴 sans clé de signature, rien ne part (un abonnement non signé serait ouvert à tous)', async () => {
    const { http, appels } = faux([]);
    const r = await creerAbonnement(http, 'j', { url: 'u', organisationUri: ORG, utilisateurUri: MOI, cleSignature: '', portee: 'user' }, SANS_ATTENTE);
    expect(r.ok).toBe(false);
    expect(appels).toHaveLength(0);
  });

  it('un abonnement qui existe déjà rend « conflit », et se retrouve dans la liste', async () => {
    const { http, appels } = faux([
      { status: 409, json: { title: 'Already Exists' } },
      { status: 200, json: { collection: [abo], pagination: { next_page_token: 'P2' } } },
      { status: 200, json: { collection: [], pagination: { next_page_token: null } } },
    ]);
    expect(await creerAbonnement(http, 'j', { url: 'u', organisationUri: ORG, utilisateurUri: MOI, cleSignature: 'k', portee: 'organization' }, SANS_ATTENTE))
      .toEqual({ ok: false, cause: 'conflit', statut: 409 });
    const l = await listerAbonnements(http, 'j', { organisationUri: ORG, portee: 'organization', utilisateurUri: MOI }, SANS_ATTENTE);
    expect(l.ok && l.abonnements.map((a) => a.uri)).toEqual([abo.uri]);
    expect(new URL(appels[2]!.url).searchParams.get('page_token')).toBe('P2');
    expect(new URL(appels[1]!.url).searchParams.get('user')).toBeNull();
  });

  it('lire un abonnement : son état ; un abonnement disparu (404) rend null', async () => {
    const { http } = faux([
      { status: 200, json: { resource: { ...abo, state: 'disabled', retry_started_at: '2026-12-01T00:00:00Z' } } },
      { status: 404, json: null },
    ]);
    expect(await lireAbonnement(http, 'j', abo.uri, SANS_ATTENTE)).toMatchObject({ ok: true, abonnement: { etat: 'disabled', retryStartedAt: '2026-12-01T00:00:00Z' } });
    expect(await lireAbonnement(http, 'j', abo.uri, SANS_ATTENTE)).toEqual({ ok: true, abonnement: null });
  });

  it('🔴 supprimer : un 404 est un succès ; une adresse hors Calendly ne part jamais', async () => {
    const { http, appels } = faux([{ status: 404, json: null }]);
    expect(await supprimerAbonnement(http, 'j', abo.uri, SANS_ATTENTE)).toEqual({ ok: true });
    expect(appels[0]?.methode).toBe('DELETE');
    expect(await supprimerAbonnement(http, 'j', 'https://attaquant.fr/w', SANS_ATTENTE)).toMatchObject({ ok: false });
    expect(appels).toHaveLength(1);
  });
});

describe('l’historique', () => {
  it('🔴 une page de rendez-vous : l’organisation ou l’utilisateur, la date de départ, 100 par page, la page suivante', async () => {
    const { http, appels } = faux([
      { status: 200, json: { collection: [{ uri: 'https://api.calendly.com/scheduled_events/E1' }], pagination: { next_page_token: 'N2' } } },
      { status: 200, json: { collection: [], pagination: { next_page_token: null } } },
    ]);
    const depuis = new Date('2026-11-04T00:00:00Z');
    const r = await pageRendezVous(http, 'j', { portee: 'organization', organisationUri: ORG, utilisateurUri: MOI, depuis, page: null }, SANS_ATTENTE);
    expect(r).toMatchObject({ ok: true, suivant: 'N2' });
    const q = new URL(appels[0]!.url).searchParams;
    expect([q.get('organization'), q.get('user'), q.get('min_start_time'), q.get('count')]).toEqual([ORG, null, depuis.toISOString(), '100']);
    await pageRendezVous(http, 'j', { portee: 'user', organisationUri: ORG, utilisateurUri: MOI, depuis, page: 'N2' }, SANS_ATTENTE);
    const q2 = new URL(appels[1]!.url).searchParams;
    expect([q2.get('organization'), q2.get('user'), q2.get('page_token')]).toEqual([null, MOI, 'N2']);
  });

  it('🔴 les invités d’un rendez-vous : l’adresse vient du rendez-vous, jamais d’ailleurs', async () => {
    const { http, appels } = faux([{ status: 200, json: { collection: [{ uri: 'x' }], pagination: { next_page_token: null } } }]);
    const r = await pageInvites(http, 'j', 'https://api.calendly.com/scheduled_events/E1', null, SANS_ATTENTE);
    expect(r).toMatchObject({ ok: true, suivant: null });
    expect(new URL(appels[0]!.url).pathname).toBe('/scheduled_events/E1/invitees');
    expect(await pageInvites(http, 'j', 'https://attaquant.fr/scheduled_events/E1', null, SANS_ATTENTE)).toMatchObject({ ok: false });
    expect(appels).toHaveLength(1);
  });
});
