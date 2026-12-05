import { describe, it, expect } from 'vitest';
import {
  ConnexionGoogleRefusee, DROIT_DRIVE_FILE, GoogleEnPanne, MARGE_RENOUVELLEMENT_MS, creerJetonsGoogle, echangerCode, revoquerGoogle,
  type ConfigOauthGoogle,
} from '../src/google/oauth';
import type { CorpsGoogle, HttpGoogle, ReponseGoogle } from '../src/google/http';

/**
 * L'OAUTH DE GOOGLE (intégration Google Sheets, tâche 2 du plan `2026-12-04-integration-google-sheets.md`), devant un
 * faux Google : l'échange du code (le formulaire envoyé, chaque refus nommé), les jetons d'accès gardés et demandés une
 * seule fois à la fois, le refus du jeton de rafraîchissement, la révocation.
 */
interface Appel { methode: string; url: string; form: Record<string, string> }
/** Un jeton de rafraîchissement fabriqué (aucun vrai jeton ici), assemblé pour ne pas ressembler à un secret écrit. */
const R1 = ['rafraichissement', '1'].join('-');

function fauxGoogle(reponses: Array<Partial<ReponseGoogle>>) {
  const appels: Appel[] = [];
  const http: HttpGoogle = {
    async requete(methode, url, _entetes, corps?: CorpsGoogle) {
      appels.push({ methode, url, form: corps && 'form' in corps ? corps.form : {} });
      const r = reponses.shift() ?? { status: 500 };
      return { status: r.status ?? 200, json: r.json ?? null, headers: r.headers ?? {} };
    },
  };
  return { http, appels };
}

const identiteVerifiee = async (idToken: string) => (idToken === 'id-valide'
  ? { email: 'ecole@exemple.fr', name: null, emailVerified: true, sub: '1' } : null);
const config = (http: HttpGoogle, o: Partial<ConfigOauthGoogle> = {}): ConfigOauthGoogle => ({
  clientId: '123-abc.apps.googleusercontent.com', clientSecret: 'secret-de-test', http,
  retry: { maxRetries: 2, sleep: async () => undefined }, verifierIdentite: identiteVerifiee, ...o,
});
const jetons = (o: Record<string, unknown> = {}) => ({
  status: 200,
  json: { access_token: 'acces-1', expires_in: 3599, refresh_token: R1, scope: `openid email ${DROIT_DRIVE_FILE}`, id_token: 'id-valide', ...o },
});

describe('echangerCode', () => {
  it('🔴 le code part en formulaire vers Google, redirect_uri postmessage : le jeton de rafraîchissement et l’adresse reviennent', async () => {
    const g = fauxGoogle([jetons()]);
    const r = await echangerCode(config(g.http), 'code-de-la-fenetre');
    expect(r).toEqual({ ok: true, jetonRafraichissement: 'rafraichissement-1', email: 'ecole@exemple.fr' });
    expect(g.appels).toEqual([{
      methode: 'POST', url: 'https://oauth2.googleapis.com/token',
      form: {
        code: 'code-de-la-fenetre', client_id: '123-abc.apps.googleusercontent.com', client_secret: 'secret-de-test',
        redirect_uri: 'postmessage', grant_type: 'authorization_code',
      },
    }]);
  });

  it('🔴 chaque refus se nomme : code périmé, Drive décoché, identité invalide ; sans jeton de rafraîchissement, l’adresse vérifiée revient seule', async () => {
    expect(await echangerCode(config(fauxGoogle([{ status: 400, json: { error: 'invalid_grant' } }]).http), 'c')).toEqual({ ok: false, cause: 'code' });
    // Google ne rend le jeton de rafraîchissement qu'au premier consentement : la route décide (le prêt d'un autre espace).
    expect(await echangerCode(config(fauxGoogle([jetons({ refresh_token: undefined })]).http), 'c')).toEqual({ ok: true, jetonRafraichissement: null, email: 'ecole@exemple.fr' });
    // Sans jeton, l'identité reste exigée : c'est elle qui ouvre le prêt.
    expect(await echangerCode(config(fauxGoogle([jetons({ refresh_token: undefined, id_token: 'id-faux' })]).http), 'c')).toEqual({ ok: false, cause: 'identite' });
    expect(await echangerCode(config(fauxGoogle([jetons({ scope: 'openid email' })]).http), 'c')).toEqual({ ok: false, cause: 'droit' });
    expect(await echangerCode(config(fauxGoogle([jetons({ id_token: 'id-faux' })]).http), 'c')).toEqual({ ok: false, cause: 'identite' });
    expect(await echangerCode(config(fauxGoogle([jetons({ id_token: undefined })]).http), 'c')).toEqual({ ok: false, cause: 'identite' });
    expect(await echangerCode(config(fauxGoogle([{ status: 200, json: { inattendu: true } }]).http), 'c')).toEqual({ ok: false, cause: 'panne' });
  });

  it('🔴 postmessage refusé par Google : l’échange reprend avec l’origine de la console, et elle seule', async () => {
    const g = fauxGoogle([{ status: 400, json: { error: 'redirect_uri_mismatch' } }, jetons()]);
    const r = await echangerCode(config(g.http), 'c', 'https://console.messagingme.app');
    expect(r.ok).toBe(true);
    expect(g.appels.map((x) => x.form.redirect_uri)).toEqual(['postmessage', 'https://console.messagingme.app']);
    // Sans origine, pas de second essai : le refus se nomme.
    const sans = fauxGoogle([{ status: 400, json: { error: 'redirect_uri_mismatch' } }, jetons()]);
    expect(await echangerCode(config(sans.http), 'c')).toEqual({ ok: false, cause: 'code' });
    expect(sans.appels).toHaveLength(1);
    // Un code périmé ne déclenche pas de second essai.
    const perime = fauxGoogle([{ status: 400, json: { error: 'invalid_grant' } }, jetons()]);
    expect(await echangerCode(config(perime.http), 'c', 'https://console.messagingme.app')).toEqual({ ok: false, cause: 'code' });
    expect(perime.appels).toHaveLength(1);
  });

  it('une adresse non vérifiée chez Google est refusée', async () => {
    const r = await echangerCode(config(fauxGoogle([jetons()]).http, {
      verifierIdentite: async () => ({ email: 'x@exemple.fr', name: null, emailVerified: false, sub: '2' }),
    }), 'c');
    expect(r).toEqual({ ok: false, cause: 'identite' });
  });

  it('🔴 une instance sans secret n’appelle pas Google ; un 503 se rejoue', async () => {
    const sans = fauxGoogle([jetons()]);
    expect(await echangerCode(config(sans.http, { clientSecret: '' }), 'c')).toEqual({ ok: false, cause: 'panne' });
    expect(sans.appels).toHaveLength(0);
    const occupe = fauxGoogle([{ status: 503 }, jetons()]);
    expect((await echangerCode(config(occupe.http), 'c')).ok).toBe(true);
    expect(occupe.appels).toHaveLength(2);
    expect(await echangerCode(config(fauxGoogle([{ status: 503 }, { status: 503 }, { status: 503 }]).http), 'c')).toEqual({ ok: false, cause: 'panne' });
  });
});

describe('les jetons d’accès', () => {
  it('🔴 gardés jusqu’à cinq minutes avant leur expiration : un seul rafraîchissement, puis un second à l’échéance', async () => {
    let maintenant = 1_000_000;
    const g = fauxGoogle([jetons({ access_token: 'acces-1', expires_in: 3600 }), jetons({ access_token: 'acces-2', expires_in: 3600 })]);
    const j = creerJetonsGoogle(config(g.http, { maintenant: () => maintenant }));
    expect(await j.jetonAcces('rafraichissement-1')).toBe('acces-1');
    maintenant += 3600_000 - MARGE_RENOUVELLEMENT_MS - 1;
    expect(await j.jetonAcces('rafraichissement-1')).toBe('acces-1');
    expect(g.appels).toHaveLength(1);
    expect(g.appels[0]!.form).toEqual({
      client_id: '123-abc.apps.googleusercontent.com', client_secret: 'secret-de-test', refresh_token: R1, grant_type: 'refresh_token',
    });
    maintenant += 2;
    expect(await j.jetonAcces('rafraichissement-1')).toBe('acces-2');
    expect(g.appels).toHaveLength(2);
  });

  it('🔴 une demande en vol par connexion : deux écritures simultanées ne rafraîchissent qu’une fois', async () => {
    const g = fauxGoogle([jetons({ access_token: 'acces-1' }), jetons({ access_token: 'acces-2' })]);
    const j = creerJetonsGoogle(config(g.http));
    const [a, b] = await Promise.all([j.jetonAcces('rafraichissement-1'), j.jetonAcces('rafraichissement-1')]);
    expect([a, b]).toEqual(['acces-1', 'acces-1']);
    expect(g.appels).toHaveLength(1);
    // Une autre connexion a son propre jeton.
    expect(await j.jetonAcces('rafraichissement-2')).toBe('acces-2');
  });

  it('🔴 invalid_grant lève ConnexionGoogleRefusee ; un client OAuth refusé, GoogleEnPanne ; rien n’est gardé', async () => {
    const refus = creerJetonsGoogle(config(fauxGoogle([{ status: 400, json: { error: 'invalid_grant' } }, jetons()]).http));
    await expect(refus.jetonAcces('rafraichissement-1')).rejects.toBeInstanceOf(ConnexionGoogleRefusee);
    const client = creerJetonsGoogle(config(fauxGoogle([{ status: 401, json: { error: 'invalid_client' } }]).http));
    await expect(client.jetonAcces('rafraichissement-1')).rejects.toBeInstanceOf(GoogleEnPanne);
    const sansSecret = creerJetonsGoogle(config(fauxGoogle([]).http, { clientSecret: '' }));
    await expect(sansSecret.jetonAcces('rafraichissement-1')).rejects.toBeInstanceOf(GoogleEnPanne);
  });

  it('oublier une connexion force un nouveau rafraîchissement', async () => {
    const g = fauxGoogle([jetons({ access_token: 'acces-1' }), jetons({ access_token: 'acces-2' })]);
    const j = creerJetonsGoogle(config(g.http));
    expect(await j.jetonAcces('rafraichissement-1')).toBe('acces-1');
    j.oublier('rafraichissement-1');
    expect(await j.jetonAcces('rafraichissement-1')).toBe('acces-2');
  });
});

describe('revoquerGoogle', () => {
  it('le jeton part vers la révocation de Google ; un échec rend false sans lever', async () => {
    const g = fauxGoogle([{ status: 200 }]);
    expect(await revoquerGoogle(config(g.http), 'rafraichissement-1')).toBe(true);
    expect(g.appels).toEqual([{ methode: 'POST', url: 'https://oauth2.googleapis.com/revoke', form: { token: R1 } }]);
    expect(await revoquerGoogle(config(fauxGoogle([{ status: 400 }]).http), 'r')).toBe(false);
    expect(await revoquerGoogle(config(fauxGoogle([{ status: 503 }, { status: 503 }, { status: 503 }]).http), 'r')).toBe(false);
  });
});
