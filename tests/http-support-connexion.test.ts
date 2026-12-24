import { describe, it, expect, beforeAll } from 'vitest';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { signSession } from '../src/auth/token';
import type { UserAuthStore, EmailIdentity } from '../src/auth/store';
import type { SupportRouteDeps } from '../src/http/support';
import { supportInerte } from './routes-inertes';

/**
 * « ÉCRIVEZ-NOUS » PENDANT LA CONNEXION DU NUMÉRO (lot 4 du tunnel, 2026-12-18) : `POST /tenants/:tenantId/support/connexion`.
 * Un client bloqué écrit sans quitter la page, avec jusqu'à trois captures. Le serveur ne croit rien de ce que le client
 * déclare : l'adresse de réponse, l'état de l'espace et l'historique de connexion sont lus par lui, les images reconnues à
 * leurs premiers octets, les noms des pièces jointes fabriqués.
 */
const SECRET = 'test-secret';
let token = '';
let tokenAutre = '';
beforeAll(async () => {
  token = await signSession({ userId: 'u1', tenantId: 't1', role: 'admin' }, SECRET);
  tokenAutre = await signSession({ userId: 'u2', tenantId: 't2', role: 'admin' }, SECRET);
});
const noUsers: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };
const h = (t: string) => ({ headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` } });
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46]);
const b64 = (b: Buffer) => b.toString('base64');

type Envoi = Parameters<SupportRouteDeps['sendSupport']>[0];
function monter(over: Partial<SupportRouteDeps> = {}) {
  const cap = { envois: [] as Envoi[], audits: [] as Array<{ action: string; detail: unknown }> };
  const deps: SupportRouteDeps = {
    ...supportInerte,
    enabled: true,
    sendSupport: async (i) => { cap.envois.push(i); },
    getUserEmail: async (id) => (id === 'u1' ? 'julien@x.fr' : null),
    nomDeLEspace: async () => 'Boulangerie Martin',
    etatDeLEspace: async () => '{ "offre": "base", "numero": "aucun" }',
    historiqueDeConnexion: async () => ['2026-12-18T09:00:00.000Z numero.fenetre_ouverte (console)', '2026-12-18T09:02:00.000Z numero.fenetre_erreur (console)'],
    audit: async (_t, _auteur, action, _cible, detail) => { cap.audits.push({ action, detail }); },
    ...over,
  };
  const app = buildServer({ queue: new FakeQueue(), auth: { users: noUsers, secret: SECRET }, support: deps });
  const poster = (payload: unknown, t = token, espace = 't1') => app.inject({ method: 'POST', url: `/tenants/${espace}/support/connexion`, ...h(t), payload: payload as object });
  return { app, cap, poster };
}

describe('POST /tenants/:tenantId/support/connexion', () => {
  it('🔴 le message part au support avec ses captures, sous un sujet qui dit la connexion et l’espace, et se trace', async () => {
    const { app, cap, poster } = monter();
    const res = await poster({
      message: 'Je ne reçois pas le code',
      captures: [{ donnees: b64(PNG) }, { donnees: b64(JPEG) }],
      contexte: { page: '/connecter-whatsapp', formule: 'free', cas: 'apporte', reponses: 'compte: oui ; application: non', etat: 'erreur 2388001' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, reponseA: 'julien@x.fr' });
    expect(cap.envois).toHaveLength(1);
    const e = cap.envois[0]!;
    expect(e).toMatchObject({ tenantId: 't1', userId: 'u1', email: 'julien@x.fr', subject: '[Connexion du numéro] Boulangerie Martin' });
    // Les pièces jointes : le type lu aux premiers octets, le nom fabriqué par le serveur.
    expect(e.piecesJointes).toEqual([
      { nom: 'capture-1.png', type: 'image/png', contenu: PNG },
      { nom: 'capture-2.jpg', type: 'image/jpeg', contenu: JPEG },
    ]);
    // Le corps : le message du client, ce que son navigateur déclare, puis ce que le SERVEUR a lu.
    expect(e.message).toContain('Je ne reçois pas le code');
    expect(e.message).toContain('Cas ouvert : apporte');
    expect(e.message).toContain('Dernier état de la connexion : erreur 2388001');
    expect(e.message).toContain('{ "offre": "base", "numero": "aucun" }');
    expect(e.message).toContain('numero.fenetre_erreur (console)');
    expect(e.message.indexOf('Je ne reçois pas le code')).toBeLessThan(e.message.indexOf('lu par le serveur'));
    // La frise de /ops le montrera : le nombre de captures, jamais le message.
    expect(cap.audits).toEqual([{ action: 'numero.support_ecrit', detail: { captures: 2 } }]);
    await app.close();
  });

  it('🔴 un Business part marqué prioritaire ; sans nom d’espace lisible, le sujet porte son identifiant', async () => {
    const { app, cap, poster } = monter({ prioritaire: async () => 'Business', nomDeLEspace: async () => { throw new Error('base'); } });
    expect((await poster({ message: 'Bloqué' })).statusCode).toBe(200);
    expect(cap.envois[0]!.subject).toBe('[Prioritaire, Business] [Connexion du numéro] t1');
    // Un nom d'espace sans fin ne fait pas un sujet sans fin.
    const long = monter({ nomDeLEspace: async () => 'N'.repeat(500) });
    expect((await long.poster({ message: 'Bloqué' })).statusCode).toBe(200);
    expect(long.cap.envois[0]!.subject.length).toBeLessThanOrEqual('[Connexion du numéro] '.length + 120);
    await long.app.close();
    expect(cap.envois[0]!.piecesJointes).toEqual([]);
    await app.close();
  });

  it('🔴 une capture qui n’est pas une image, ou trop grosse : 422, et RIEN ne part', async () => {
    const { app, cap, poster } = monter();
    const html = await poster({ message: 'Bloqué', captures: [{ donnees: b64(PNG) }, { donnees: b64(Buffer.from('<html><script>alert(1)</script></html>')) }] });
    expect(html.statusCode).toBe(422);
    expect(html.json().error).toContain('capture 2');
    const grosse = await poster({ message: 'Bloqué', captures: [{ donnees: b64(Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)])) }] });
    expect([400, 422]).toContain(grosse.statusCode);
    expect(cap.envois).toEqual([]);
    expect(cap.audits).toEqual([]);
    await app.close();
  });

  it('🔴 rien de ce que le corps déclare ne décide : une adresse de réponse, un nom de fichier ou un état glissés sont refusés', async () => {
    const { app, cap, poster } = monter();
    for (const corps of [
      { message: 'Bloqué', replyTo: 'pirate@exemple.fr' },
      { message: 'Bloqué', captures: [{ donnees: b64(PNG), nom: '../../x.exe', type: 'image/png' }] },
      { message: 'Bloqué', contexte: { etatDeLEspace: 'tout va bien' } },
      { message: '   ' },
      { message: 'Bloqué', captures: [{ donnees: b64(PNG) }, { donnees: b64(PNG) }, { donnees: b64(PNG) }, { donnees: b64(PNG) }] },
    ]) expect((await poster(corps)).statusCode, JSON.stringify(corps).slice(0, 60)).toBe(400);
    expect(cap.envois).toEqual([]);
    await app.close();
  });

  it('🔴 l’état et l’historique en panne n’empêchent pas la demande de partir : l’équipe sait seulement ce qui manque', async () => {
    const { app, cap, poster } = monter({
      etatDeLEspace: async () => { throw new Error('lecture'); },
      historiqueDeConnexion: async () => { throw new Error('lecture'); },
      getUserEmail: async () => { throw new Error('base'); },
    });
    const res = await poster({ message: 'Bloqué' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, reponseA: null });
    expect(cap.envois[0]!.email).toBeNull();
    expect(cap.envois[0]!.message).toContain('indisponible');
    await app.close();
  });

  it('🔴 l’envoi qui échoue : 422 lisible, rien au journal du parcours', async () => {
    const { app, cap, poster } = monter({ sendSupport: async () => { throw new Error('Resend 500'); } });
    const res = await poster({ message: 'Bloqué', captures: [{ donnees: b64(PNG) }] });
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toContain('envoi impossible');
    expect(cap.audits).toEqual([]);
    await app.close();
  });

  it('le support non configuré : 503 ; la session d’un autre espace : 403 ; la sixième demande de la minute : 429', async () => {
    const eteint = monter({ enabled: false });
    expect((await eteint.poster({ message: 'Bloqué' })).statusCode).toBe(503);
    await eteint.app.close();
    const { app, cap, poster } = monter();
    expect((await poster({ message: 'Bloqué' }, tokenAutre, 't1')).statusCode).toBe(403);
    for (let i = 0; i < 5; i += 1) expect((await poster({ message: 'Bloqué' })).statusCode).toBe(200);
    expect((await poster({ message: 'Bloqué' })).statusCode).toBe(429);
    expect(cap.envois).toHaveLength(5);
    await app.close();
  });
});
