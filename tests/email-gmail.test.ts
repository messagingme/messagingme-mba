import { describe, it, expect, vi } from 'vitest';
import {
  AccesGmailRetire, ENVOI_GMAIL, GmailIndisponible, PlafondGmailAtteint, compilerMessageBrut, creerNoteurEchecsGmail, envoyeurGmail, noterEchecGmail,
  type DepsGmail,
} from '../src/email/gmail';
import { ConnexionGoogleRefusee, GoogleEnPanne, type JetonsGoogle } from '../src/google/oauth';
import type { CorpsGoogle, HttpGoogle, ReponseGoogle } from '../src/google/http';
import type { DecryptedEmailAccount } from '../src/email/types';

/**
 * L'ENVOI PAR UNE BOÎTE GMAIL (plan 2026-12-06-gmail-smtp-email.md, tâche 3) : le message brut, le jeton d'accès, et le
 * classement des réponses de l'API Gmail.
 */

const JETON_RAFRAICHISSEMENT = 'rafraichissement-secret-1';

const boite: DecryptedEmailAccount = {
  id: 'b1', tenantId: 't1', fournisseur: 'gmail', accesRetireLe: null, label: 'Ventes', host: 'gmail.googleapis.com', port: 443,
  secure: true, username: 'ventes@exemple.fr', password: JETON_RAFRAICHISSEMENT, fromAddress: 'ventes@exemple.fr',
  fromName: 'Équipe Ventes', replyTo: 'reponses@exemple.fr', reponsesDansInbox: false, verifiedAt: null, createdAt: '2026-12-06T10:00:00.000Z',
};

const rep = (status: number, json: unknown = {}, headers: Record<string, string> = {}): ReponseGoogle => ({ status, json, headers });
const erreurGmail = (status: number, message: string, reason?: string, statut?: string): ReponseGoogle =>
  rep(status, { error: { code: status, message, ...(statut ? { status: statut } : {}), errors: reason ? [{ reason, message }] : [] } });

interface Appel { url: string; entetes: Record<string, string>; corps?: CorpsGoogle }

function faux(reponses: ReponseGoogle[], jetons?: Partial<JetonsGoogle>) {
  const appels: Appel[] = [];
  const http: HttpGoogle = {
    async requete(_m, url, entetes, corps) {
      appels.push({ url, entetes, corps });
      const r = reponses.shift();
      if (!r) throw new Error('aucune réponse prévue');
      return r;
    },
  };
  let n = 0;
  const j: JetonsGoogle = {
    jetonAcces: jetons?.jetonAcces ?? (async () => `acces-${++n}`),
    oublier: jetons?.oublier ?? vi.fn(),
  };
  const marquerAccesRetire = vi.fn(async () => true);
  const deps: DepsGmail = { jetons: j, http, retry: { maxRetries: 2, sleep: async () => {} }, marquerAccesRetire };
  return { deps, appels, marquerAccesRetire, jetons: j };
}

const brutDe = (a: Appel): string => Buffer.from(((a.corps as { json: { raw: string } }).json.raw), 'base64url').toString('utf8');

describe('le message brut', () => {
  it('🔴 garde la copie cachée : le premier en « À », les autres en « Bcc »', async () => {
    const brut = (await compilerMessageBrut(boite, { to: 'a@client.fr', bcc: ['b@client.fr', 'c@client.fr'], subject: 'Bonjour', text: 'Texte' })).toString('utf8');
    expect(brut).toMatch(/^To: a@client\.fr$/m);
    expect(brut).toMatch(/^Bcc: b@client\.fr, c@client\.fr$/m);
  });

  it('porte le nom d’expéditeur, l’adresse de la boîte et la réponse à', async () => {
    const brut = (await compilerMessageBrut(boite, { to: 'a@client.fr', subject: 'S', html: '<p>Hi</p>' })).toString('utf8');
    expect(brut).toMatch(/^From: =\?UTF-8\?.*\?= <ventes@exemple\.fr>$/m);
    expect(brut).toMatch(/^Reply-To: reponses@exemple\.fr$/m);
    expect(brut).not.toMatch(/^Bcc:/m);
  });
});

describe('envoyeurGmail', () => {
  it('poste raw en base64url à l’API Gmail, avec le jeton d’accès', async () => {
    const { deps, appels } = faux([rep(200, { id: 'm1' })]);
    await envoyeurGmail(deps, boite)({ to: 'a@client.fr', bcc: ['b@client.fr'], subject: 'S', text: 'T' });
    expect(appels).toHaveLength(1);
    expect(appels[0]!.url).toBe(ENVOI_GMAIL);
    expect(ENVOI_GMAIL).toBe('https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
    expect(appels[0]!.entetes.authorization).toBe('Bearer acces-1');
    const raw = (appels[0]!.corps as { json: { raw: string } }).json.raw;
    expect(raw).not.toMatch(/[+/=]/);
    expect(brutDe(appels[0]!)).toMatch(/^Bcc: b@client\.fr$/m);
  });

  it('un 401 oublie le jeton d’accès et rejoue une fois', async () => {
    const { deps, appels, jetons } = faux([erreurGmail(401, 'Invalid Credentials', 'authError'), rep(200)]);
    await envoyeurGmail(deps, boite)({ to: 'a@client.fr', subject: 'S', text: 'T' });
    expect(appels).toHaveLength(2);
    expect(jetons.oublier).toHaveBeenCalledWith(JETON_RAFRAICHISSEMENT);
    expect(appels[1]!.entetes.authorization).toBe('Bearer acces-2');
  });

  it('deux 401 de suite : l’accès est retiré, et marqué', async () => {
    const { deps, marquerAccesRetire } = faux([erreurGmail(401, 'Invalid Credentials'), erreurGmail(401, 'Invalid Credentials')]);
    const err = await envoyeurGmail(deps, boite)({ to: 'a@client.fr', subject: 'S', text: 'T' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AccesGmailRetire);
    expect(marquerAccesRetire).toHaveBeenCalledWith('t1', 'b1');
  });

  it('invalid_grant : l’accès est marqué retiré, et premiere dit si CET envoi l’a marqué', async () => {
    const { deps, appels, marquerAccesRetire } = faux([], { jetonAcces: async () => { throw new ConnexionGoogleRefusee(); } });
    marquerAccesRetire.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const envoyer = envoyeurGmail(deps, boite);
    const e1 = await envoyer({ to: 'a@client.fr', subject: 'S', text: 'T' }).catch((e: unknown) => e);
    const e2 = await envoyer({ to: 'a@client.fr', subject: 'S', text: 'T' }).catch((e: unknown) => e);
    expect(e1).toBeInstanceOf(AccesGmailRetire);
    expect((e1 as AccesGmailRetire).premiere).toBe(true);
    expect((e2 as AccesGmailRetire).premiere).toBe(false);
    expect(appels).toHaveLength(0);
  });

  it('un 403 de droit manquant marque l’accès retiré', async () => {
    const { deps, marquerAccesRetire } = faux([erreurGmail(403, 'Request had insufficient authentication scopes.', 'insufficientPermissions', 'PERMISSION_DENIED')]);
    await expect(envoyeurGmail(deps, boite)({ to: 'a@client.fr', subject: 'S', text: 'T' })).rejects.toBeInstanceOf(AccesGmailRetire);
    expect(marquerAccesRetire).toHaveBeenCalledOnce();
  });

  it('un domaine Workspace qui bloque l’application : accès retiré, cause domaine', async () => {
    const { deps } = faux([erreurGmail(403, 'The domain administrators have disabled Gmail apps.', 'domainPolicy')]);
    const err = await envoyeurGmail(deps, boite)({ to: 'a@client.fr', subject: 'S', text: 'T' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AccesGmailRetire);
    expect((err as AccesGmailRetire).cause).toBe('domaine');
    expect((err as Error).message).toContain('administrateur');
  });

  it('le plafond quotidien lève PlafondGmailAtteint, sans rejouer', async () => {
    const { deps, appels } = faux([erreurGmail(429, 'Too many requests: User-rate limit exceeded (Mail sending). Retry after 2026-12-07T08:00:00Z', 'rateLimitExceeded')]);
    await expect(envoyeurGmail(deps, boite)({ to: 'a@client.fr', subject: 'S', text: 'T' })).rejects.toBeInstanceOf(PlafondGmailAtteint);
    expect(appels).toHaveLength(1);
  });

  it('un 429 de débit se rejoue, puis passe', async () => {
    const { deps, appels } = faux([erreurGmail(429, 'Too many concurrent requests for user', 'rateLimitExceeded'), rep(200)]);
    await envoyeurGmail(deps, boite)({ to: 'a@client.fr', subject: 'S', text: 'T' });
    expect(appels).toHaveLength(2);
  });

  it('🔴 un 503 ne se rejoue PAS (le mail est peut-être parti) et lève une erreur nommée', async () => {
    const { deps, appels } = faux([erreurGmail(503, 'Backend Error', 'backendError')]);
    const err = await envoyeurGmail(deps, boite)({ to: 'a@client.fr', subject: 'S', text: 'T' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toContain('503');
    expect(appels).toHaveLength(1);
  });

  it('🔴 une coupure réseau pendant l’envoi ne se rejoue PAS (le mail est peut-être parti)', async () => {
    let n = 0;
    const { deps } = faux([]);
    deps.http = { requete: async () => { n += 1; throw new TypeError('fetch failed'); } };
    await expect(envoyeurGmail(deps, boite)({ to: 'a@client.fr', subject: 'S', text: 'T' })).rejects.toBeInstanceOf(GmailIndisponible);
    expect(n).toBe(1);
  });

  it('un rafraîchissement en panne lève GmailIndisponible', async () => {
    const { deps } = faux([], { jetonAcces: async () => { throw new GoogleEnPanne(500); } });
    await expect(envoyeurGmail(deps, boite)({ to: 'a@client.fr', subject: 'S', text: 'T' })).rejects.toBeInstanceOf(GmailIndisponible);
  });

  it('une boîte déjà marquée ne sollicite plus Google', async () => {
    const { deps, appels, marquerAccesRetire } = faux([]);
    const err = await envoyeurGmail(deps, { ...boite, accesRetireLe: '2026-12-06T09:00:00.000Z' })({ to: 'a@client.fr', subject: 'S', text: 'T' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AccesGmailRetire);
    expect((err as AccesGmailRetire).premiere).toBe(false);
    expect(appels).toHaveLength(0);
    expect(marquerAccesRetire).not.toHaveBeenCalled();
  });

  it('🔴 aucun message d’erreur ne contient un jeton', async () => {
    const cas: Array<[ReponseGoogle[], Partial<JetonsGoogle>?]> = [
      [[erreurGmail(400, `Invalid ${JETON_RAFRAICHISSEMENT}`)]],
      [[erreurGmail(503, 'x')]],
      [[], { jetonAcces: async () => { throw new Error(`fetch failed ${JETON_RAFRAICHISSEMENT}`); } }],
    ];
    for (const [reponses, jetons] of cas) {
      const { deps } = faux(reponses, jetons);
      const err = await envoyeurGmail(deps, boite)({ to: 'a@client.fr', subject: 'S', text: 'T' }).catch((e: unknown) => e);
      expect((err as Error).message).not.toContain(JETON_RAFRAICHISSEMENT);
      expect((err as Error).message).not.toContain('acces-');
    }
  });
});

describe('noterEchecGmail', () => {
  it('une ligne au journal des erreurs, source scenario, au nom de la boîte', async () => {
    const ouvrir = vi.fn(async () => 'appel-1');
    const clore = vi.fn(async () => {});
    await noterEchecGmail({ ouvrir, clore } as never, 't1', 'Ventes', 'refuse', 'Google a retiré l’accès');
    expect(ouvrir).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 't1', toolName: 'Envoi de mail : Ventes', origin: 'scenario', source: 'scenario', argsRediges: {} }));
    expect(clore).toHaveBeenCalledWith(expect.objectContaining({ id: 'appel-1', status: 'refuse', erreur: 'Google a retiré l’accès' }));
  });

  it('un journal en panne ne lève pas', async () => {
    await expect(noterEchecGmail({ ouvrir: async () => { throw new Error('x'); }, clore: vi.fn() } as never, 't1', 'V', 'refuse', 'e')).resolves.toBeUndefined();
  });
});

describe('creerNoteurEchecsGmail (un scénario qui envoie par Gmail)', () => {
  const journal = () => { const ouvrir = vi.fn(async () => 'id'); const clore = vi.fn(async () => {}); return { ouvrir, clore }; };

  it('un accès retiré au premier marquage écrit une ligne au nom de la boîte ; pas au second', async () => {
    const j = journal();
    const noter = creerNoteurEchecsGmail(j as never);
    await noter('t1', 'b1', new AccesGmailRetire(true, 'Ventes'));
    await noter('t1', 'b1', new AccesGmailRetire(false, 'Ventes'));
    expect(j.ouvrir).toHaveBeenCalledOnce();
    expect(j.ouvrir).toHaveBeenCalledWith(expect.objectContaining({ toolName: 'Envoi de mail : Ventes' }));
    expect(j.clore).toHaveBeenCalledWith(expect.objectContaining({ status: 'refuse' }));
  });

  it('le plafond n’écrit qu’une ligne par boîte et par jour', async () => {
    const j = journal();
    let maintenant = new Date('2026-12-06T10:00:00Z');
    const noter = creerNoteurEchecsGmail(j as never, () => maintenant);
    await noter('t1', 'b1', new PlafondGmailAtteint('Ventes'));
    await noter('t1', 'b1', new PlafondGmailAtteint('Ventes'));
    await noter('t1', 'b2', new PlafondGmailAtteint('Support'));
    maintenant = new Date('2026-12-07T08:00:00Z');
    await noter('t1', 'b1', new PlafondGmailAtteint('Ventes'));
    expect(j.ouvrir).toHaveBeenCalledTimes(3);
  });

  it('tout autre échec (SMTP, Gmail indisponible) n’écrit rien', async () => {
    const j = journal();
    const noter = creerNoteurEchecsGmail(j as never);
    await noter('t1', 'b1', new Error('SMTP down'));
    await noter('t1', 'b1', new GmailIndisponible());
    expect(j.ouvrir).not.toHaveBeenCalled();
  });
});
