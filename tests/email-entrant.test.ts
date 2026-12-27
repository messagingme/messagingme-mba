import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error : le Worker est un module JavaScript nu, déposé tel quel chez Cloudflare.
import { entetesSignes } from '../ops/cloudflare/reception-email/worker.js';
import { FilEmailDisparu } from '../src/email/fils.pg';
import { TAILLE_EMAIL_MAX } from '../src/email/reception-signature';
import { registerEmailEntrant, type EmailEntrantRouteDeps } from '../src/http/webhook-email';

const JETON = '0123456789abcdefghjkmnpqrst';
const ADRESSE = `reponse+${JETON}@reponses.exemple.test`;
const SECRET = 'secret-de-test';
const MAINTENANT = Date.parse('2026-12-27T12:00:00Z');
const message = (corps: string, plus: string[] = []): Buffer =>
  Buffer.from(['From: Lea <lea@exemple.fr>', 'Subject: Re: Devis', 'Message-ID: <r1@exemple.fr>', 'Content-Type: text/plain; charset=utf-8', ...plus, '', corps].join('\r\n'));

function monter(over: Partial<EmailEntrantRouteDeps> = {}) {
  const ordre: string[] = [];
  const deps = {
    secret: SECRET, now: () => MAINTENANT,
    fils: {
      fil: vi.fn(async (j: string) => (j === JETON ? { tenantId: 't1', conversationId: 'c1', waId: '336' } : null)),
      inscrireRecu: vi.fn(async () => { ordre.push('inscrit'); return true; }),
    },
    compteur: { compter: vi.fn(async () => ({ accepte: true, maintenantMs: 0, fenetres: [] })) },
    rangerPiece: vi.fn(async () => 'site:chat_x'),
    optOut: vi.fn(async () => { ordre.push('stop'); return 'k1'; }),
    ...over,
  };
  const app = Fastify({ logger: false });
  registerEmailEntrant(app, deps as unknown as EmailEntrantRouteDeps);
  const poster = async (brut: Buffer, o: { a?: string; entetes?: Record<string, string>; secret?: string } = {}) => {
    const entetes = o.entetes ?? await entetesSignes(o.secret ?? SECRET, { destinataire: o.a ?? ADRESSE, expediteur: 'lea@exemple.fr', corps: brut, instant: MAINTENANT / 1000 });
    return app.inject({ method: 'POST', url: '/webhooks/email-entrant', headers: { 'content-type': 'message/rfc822', ...entetes }, payload: brut });
  };
  return { deps, ordre, poster };
}

describe('un e-mail reçu', () => {
  it('signé par le Worker : il s’inscrit dans la conversation de son adresse', async () => {
    const m = monter();
    expect((await m.poster(message('Oui pour mardi'))).statusCode).toBe(200);
    expect(m.deps.fils.inscrireRecu).toHaveBeenCalledWith(JETON, {
      cle: '<r1@exemple.fr>', sujet: 'Re: Devis', texte: 'Oui pour mardi', texteEntier: null, expediteur: 'lea@exemple.fr', messageId: '<r1@exemple.fr>', chaine: '<r1@exemple.fr>', pieces: [],
    });
  });

  it.each([
    ['sans signature', { entetes: {} }],
    ['signé d’un autre secret', { secret: 'autre' }],
  ])('🔴 %s : 401, et rien n’est lu', async (_nom, o) => {
    const m = monter();
    expect((await m.poster(message('x'), o)).statusCode).toBe(401);
    expect(m.deps.fils.fil).not.toHaveBeenCalled();
  });

  it('🔴 sans la clé de la porte, le corps n’est pas lu : un message trop lourd est refusé en 401, pas en 413', async () => {
    const m = monter();
    const lourd = Buffer.alloc(TAILLE_EMAIL_MAX + 1, 0x61);
    const signes = await entetesSignes(SECRET, { destinataire: ADRESSE, expediteur: 'lea@exemple.fr', corps: lourd, instant: MAINTENANT / 1000 });
    // Avec la clé, la lecture commence, et c'est la taille qui refuse.
    expect((await m.poster(lourd, { entetes: signes })).statusCode).toBe(413);
    for (const porte of [undefined, signes['x-mm-signature']]) {
      const { 'x-mm-porte': _retiree, ...sans } = signes;
      expect((await m.poster(lourd, { entetes: porte === undefined ? sans : { ...sans, 'x-mm-porte': porte } })).statusCode).toBe(401);
    }
    // Et une bonne clé ne dispense pas de la signature : un corps changé après elle est refusé.
    const petit = await entetesSignes(SECRET, { destinataire: ADRESSE, expediteur: 'lea@exemple.fr', corps: message('x'), instant: MAINTENANT / 1000 });
    expect((await m.poster(message('autre chose'), { entetes: petit })).statusCode).toBe(401);
    expect(m.deps.fils.inscrireRecu).not.toHaveBeenCalled();
  });

  it('🔴 une adresse que nous n’avons pas donnée se refuse AVANT de lire le corps : 410 même pour un message trop lourd', async () => {
    const m = monter();
    const lourd = Buffer.alloc(TAILLE_EMAIL_MAX + 1, 0x61);
    const inconnue = await entetesSignes(SECRET, { destinataire: 'reponse+zzzzzzzzzzzzzzzzzzzzzzzzzzz@r.test', expediteur: 'x@exemple.fr', corps: lourd, instant: MAINTENANT / 1000 });
    expect((await m.poster(lourd, { entetes: inconnue })).statusCode).toBe(410);
    // La même, à une adresse connue : le corps est lu, et c'est la taille qui refuse.
    const connue = await entetesSignes(SECRET, { destinataire: ADRESSE, expediteur: 'x@exemple.fr', corps: lourd, instant: MAINTENANT / 1000 });
    expect((await m.poster(lourd, { entetes: connue })).statusCode).toBe(413);
  });

  it('🔴 sans secret posé, tout est refusé', async () => {
    const m = monter({ secret: '' });
    expect((await m.poster(message('x'))).statusCode).toBe(401);
  });

  it('une adresse inconnue, ou effacée entre-temps : 410, que le Worker dit à l’expéditeur', async () => {
    const m = monter();
    expect((await m.poster(message('x'), { a: 'reponse+zzzzzzzzzzzzzzzzzzzzzzzzzzz@r.test' })).statusCode).toBe(410);
    expect((await m.poster(message('x'), { a: 'reponse@r.test' })).statusCode).toBe(410);
    const parti = monter({ fils: { fil: async () => ({ tenantId: 't1', conversationId: 'c1', waId: '336' }), inscrireRecu: async () => { throw new FilEmailDisparu(); } } });
    expect((await parti.poster(message('x'))).statusCode).toBe(410);
  });

  it('une réponse d’absence n’entre pas, et l’expéditeur n’en sait rien', async () => {
    const m = monter();
    const r = await m.poster(message('Je suis absent', ['Auto-Submitted: auto-replied']));
    expect([r.statusCode, r.json()]).toEqual([200, { issue: 'ignore' }]);
    expect(m.deps.fils.inscrireRecu).not.toHaveBeenCalled();
  });

  it('trop de messages d’un coup : 503, et rien ne s’inscrit', async () => {
    const m = monter({ compteur: { compter: async () => ({ accepte: false }) as never } });
    expect((await m.poster(message('x'))).statusCode).toBe(503);
    expect(m.deps.fils.inscrireRecu).not.toHaveBeenCalled();
  });

  it('🔴 STOP seul : le refus s’écrit AVANT l’inscription, et une panne fait tout rejouer', async () => {
    const m = monter();
    await m.poster(message('STOP'));
    expect(m.ordre).toEqual(['stop', 'inscrit']);
    expect(m.deps.optOut).toHaveBeenCalledWith('t1', '336', 'email:<r1@exemple.fr>');
    const panne = monter({ optOut: async () => { throw new Error('base'); } });
    expect((await panne.poster(message('STOP'))).statusCode).toBe(500);
    expect(panne.deps.fils.inscrireRecu).not.toHaveBeenCalled();
    const phrase = monter();
    await phrase.poster(message('Stop à la livraison de mardi'));
    expect(phrase.deps.optOut).not.toHaveBeenCalled();
  });

  it('une pièce se range sous un nom sûr ; un type refusé et une place pleine se disent', async () => {
    const piece = (nom: string, octets: Buffer) => ['--b', `Content-Disposition: attachment; filename="${nom}"`, 'Content-Type: application/octet-stream', 'Content-Transfer-Encoding: base64', '', octets.toString('base64')].join('\r\n');
    const brut = Buffer.from([
      'From: lea@exemple.fr', 'Subject: x', 'Message-ID: <p@x>', 'Content-Type: multipart/mixed; boundary=b', '',
      '--b', 'Content-Type: text/plain', '', 'Voici',
      piece('../../devis.html', Buffer.from('%PDF-1.7 contenu')), piece('virus.exe', Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03])), '--b--', '',
    ].join('\r\n'));
    const m = monter();
    await m.poster(brut);
    const pieces = (m.deps.fils.inscrireRecu as unknown as { mock: { calls: Array<[string, { pieces: unknown[] }]> } }).mock.calls[0]![1].pieces;
    expect(pieces).toEqual([{ nom: 'devis.pdf', type: 'document', mime: 'application/pdf', media: 'site:chat_x' }, { nom: 'virus.exe', refus: 'type' }]);
    const plein = monter({ rangerPiece: null });
    await plein.poster(brut);
    expect((plein.deps.fils.inscrireRecu as unknown as { mock: { calls: Array<[string, { pieces: unknown[] }]> } }).mock.calls[0]![1].pieces[0]).toEqual({ nom: 'devis.pdf', refus: 'place' });
  });

  it('un message sans identifiant se dédoublonne sur son contenu', async () => {
    const m = monter();
    const brut = Buffer.from('From: lea@exemple.fr\r\nSubject: x\r\n\r\nBonjour');
    await m.poster(brut);
    await m.poster(brut);
    const cles = (m.deps.fils.inscrireRecu as unknown as { mock: { calls: Array<[string, { cle: string }]> } }).mock.calls.map((c) => c[1].cle);
    expect(cles[0]).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(cles[1]).toBe(cles[0]);
  });
});
