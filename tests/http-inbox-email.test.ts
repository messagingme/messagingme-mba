import { jamaisDesabonne } from './consentement';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { signSession } from '../src/auth/token';
import type { UserAuthStore, EmailIdentity } from '../src/auth/store';
import type { InboxRouteDeps } from '../src/http/inbox';
import type { FilARepondre } from '../src/email/fils.pg';
import { GmailIndisponible } from '../src/email/gmail';
import type { SmtpMessage } from '../src/email/smtp';
import { inboxDepInerte, inboxInerte } from './routes-inertes';

/**
 * LES DEUX ROUTES DES E-MAILS D'UNE CONVERSATION (0394) : répondre au dernier e-mail reçu, et lire une pièce jointe. `buildServer` réel
 * (la même garde, la même étape d'espace), des dépôts en mémoire.
 */
const SECRET = 'test-secret';
const CONV = '11111111-1111-4111-8111-111111111111';
const EMAIL = '22222222-2222-4222-8222-222222222222';
const BOITE = '33333333-3333-4333-8333-333333333333';
const JETON = '0123456789ABCDEFGHJKMNPQRST';
let token = '';
let tokenAutre = '';
beforeAll(async () => {
  token = await signSession({ userId: 'u1', tenantId: 't1', role: 'agent' }, SECRET);
  tokenAutre = await signSession({ userId: 'u9', tenantId: 't2', role: 'admin' }, SECRET);
});
const noUsers: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };
const auth = (t = token) => ({ headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` } });

const FIL: FilARepondre = {
  jeton: JETON, emailAccountId: BOITE, sujet: 'Votre devis', expediteur: 'client@exemple.fr',
  dernierRecuId: '<recu-2@exemple.fr>', chaine: '<envoi-1@nous> <recu-2@exemple.fr>',
};

function banc(o: { fil?: FilARepondre | null; boite?: boolean; coupee?: boolean; affecteeA?: string; panne?: Error; piece?: { nom: string; mime: string; media: string } | null; octets?: Buffer | null } = {}) {
  const partis: SmtpMessage[] = [];
  const inscrits: Array<{ jeton: string; e: Record<string, unknown> }> = [];
  const lus: string[] = [];
  const deps: InboxRouteDeps = {
    ...inboxInerte,
    estDesabonne: jamaisDesabonne,
    inbox: {
      ...inboxDepInerte,
      getConversationContext: async (id, tenant) => (id === CONV && tenant === 't1' ? { waId: '33611', windowOpen: false, lastInboundAt: null } : null),
      listConversations: async () => [],
      cibleDe: async () => ({ assignedTo: o.affecteeA ?? null, assignedGroup: null }),
      recordOutbound: async () => { throw new Error('une réponse par e-mail ne s’inscrit pas parmi les messages WhatsApp'); },
    },
    ouvrirConversation: async (tenant, id) => (tenant === 't1' && id === CONV ? ({} as never) : null),
    repo: { getTenantPhoneNumberId: async () => 'pn1' },
    sendReply: async () => { throw new Error('aucun WhatsApp ne part d’une réponse par e-mail'); },
    sendTemplateMessage: async () => { throw new Error('aucun modèle ne part d’une réponse par e-mail'); },
    emails: {
      fils: {
        aRepondre: async (tenant, conv) => (tenant === 't1' && conv === CONV ? (o.fil === undefined ? FIL : o.fil) : null),
        inscrireEnvoi: async (jeton, e) => { inscrits.push({ jeton, e: { ...e } }); return 'e-neuf'; },
        piece: async (tenant, conv, emailId, rang) => (tenant === 't1' && conv === CONV && emailId === EMAIL && rang === 0
          ? (o.piece === undefined ? { nom: 'devis.pdf', mime: 'application/pdf', media: 'chat_abc' } : o.piece)
          : null),
      },
      preparer: async (tenant, boite) => (o.boite === false || tenant !== 't1' || boite !== BOITE ? null : async (m) => {
        if (o.panne) throw o.panne;
        partis.push(m);
      }),
      domaine: async () => (o.coupee ? null : 'reponses.exemple.test'),
      lirePiece: async (tenant, media) => { lus.push(`${tenant}:${media}`); return o.octets === undefined ? Buffer.from('%PDF-1.4') : o.octets; },
    },
  };
  return { a: buildServer({ queue: new FakeQueue(), auth: { users: noUsers, secret: SECRET }, inbox: deps }), partis, inscrits, lus };
}
const URL_REPONSE = `/tenants/t1/conversations/${CONV}/reply-email`;
const URL_PIECE = `/tenants/t1/conversations/${CONV}/emails/${EMAIL}/pieces/0`;

describe('répondre par e-mail depuis l’Inbox', () => {
  it('🔴 la réponse part à l’expéditeur du dernier e-mail reçu, dans son fil, et s’inscrit au nom de l’opérateur', async () => {
    const { a, partis, inscrits } = banc();
    const res = await a.inject({ method: 'POST', url: URL_REPONSE, ...auth(), payload: { text: 'Bonjour, voici le devis corrigé.' } });
    expect(res.statusCode).toBe(200);
    expect(partis).toEqual([{
      to: 'client@exemple.fr', replyTo: `reponse+${JETON}@reponses.exemple.test`, subject: 'Re: Votre devis', text: 'Bonjour, voici le devis corrigé.',
      inReplyTo: '<recu-2@exemple.fr>', references: '<envoi-1@nous> <recu-2@exemple.fr>',
    }]);
    expect(inscrits).toEqual([{
      jeton: JETON, e: { texte: 'Bonjour, voici le devis corrigé.', sujet: 'Re: Votre devis', origine: 'humain', operateur: 'u1', redactionOrigine: null },
    }]);
    await a.close();
  });

  it('un sujet qui commence déjà par « Re: » n’est pas préfixé une seconde fois ; un premier e-mail sans identifiant part sans en-tête de fil', async () => {
    const { a, partis } = banc({ fil: { ...FIL, sujet: 'RE: Votre devis', dernierRecuId: null, chaine: null } });
    await a.inject({ method: 'POST', url: URL_REPONSE, ...auth(), payload: { text: 'Bien reçu.' } });
    expect(partis[0]).toEqual({ to: 'client@exemple.fr', replyTo: `reponse+${JETON}@reponses.exemple.test`, subject: 'RE: Votre devis', text: 'Bien reçu.' });
    await a.close();
  });

  it('la réception coupée sur l’instance : la réponse part quand même, sans notre adresse de réponse (celle de la boîte s’applique)', async () => {
    const { a, partis } = banc({ coupee: true });
    expect((await a.inject({ method: 'POST', url: URL_REPONSE, ...auth(), payload: { text: 'Bien reçu.' } })).statusCode).toBe(200);
    expect(partis[0]).not.toHaveProperty('replyTo');
    expect(partis[0]).toMatchObject({ to: 'client@exemple.fr', inReplyTo: '<recu-2@exemple.fr>' });
    await a.close();
  });

  it('🔴 une conversation affectée à un autre membre : 403 pour un agent, rien ne part (la même garde que la réponse WhatsApp)', async () => {
    const { a, partis, inscrits } = banc({ affecteeA: 'u-autre' });
    const res = await a.inject({ method: 'POST', url: URL_REPONSE, ...auth(), payload: { text: 'Bonjour' } });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'assigned_to_other' });
    expect([partis, inscrits]).toEqual([[], []]);
    await a.close();
  });

  it('🔴 personne n’a écrit par e-mail dans cette conversation : 409, rien ne part', async () => {
    const { a, partis, inscrits } = banc({ fil: null });
    const res = await a.inject({ method: 'POST', url: URL_REPONSE, ...auth(), payload: { text: 'Bonjour' } });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'no_email_to_answer' });
    expect([partis, inscrits]).toEqual([[], []]);
    await a.close();
  });

  it('la boîte a été supprimée : 422 qui le dit, rien d’inscrit', async () => {
    const { a, inscrits } = banc({ boite: false });
    const res = await a.inject({ method: 'POST', url: URL_REPONSE, ...auth(), payload: { text: 'Bonjour' } });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ code: 'mailbox_deleted' });
    expect(inscrits).toEqual([]);
    await a.close();
  });

  it('🔴 un envoi refusé par la boîte : 422, rien d’inscrit ; le message de Gmail est rendu, celui d’un serveur SMTP ne sort pas', async () => {
    const smtp = banc({ panne: new Error('535 5.7.8 Authentication failed for support@exemple.fr') });
    const r1 = await smtp.a.inject({ method: 'POST', url: URL_REPONSE, ...auth(), payload: { text: 'Bonjour' } });
    expect(r1.statusCode).toBe(422);
    expect(r1.json()).toMatchObject({ code: 'email_not_sent' });
    expect(r1.body).not.toContain('535');
    expect(smtp.inscrits).toEqual([]);
    await smtp.a.close();
    const gmail = banc({ panne: new GmailIndisponible() });
    const r2 = await gmail.a.inject({ method: 'POST', url: URL_REPONSE, ...auth(), payload: { text: 'Bonjour' } });
    expect(r2.json()).toMatchObject({ code: 'email_not_sent', error: new GmailIndisponible().message });
    await gmail.a.close();
  });

  it('une conversation inconnue : 404 ; un texte vide ou de plus de 20 000 caractères : 400 ; une session d’un autre espace : 403', async () => {
    const { a, partis } = banc();
    const inconnue = await a.inject({ method: 'POST', url: '/tenants/t1/conversations/nope/reply-email', ...auth(), payload: { text: 'x' } });
    expect(inconnue.statusCode).toBe(404);
    for (const text of ['', '   ', 'x'.repeat(20_001)]) {
      expect((await a.inject({ method: 'POST', url: URL_REPONSE, ...auth(), payload: { text } })).statusCode, String(text.length)).toBe(400);
    }
    expect((await a.inject({ method: 'POST', url: URL_REPONSE, ...auth(tokenAutre), payload: { text: 'x' } })).statusCode).toBe(403);
    expect(partis).toEqual([]);
    await a.close();
  });
});

describe('la pièce jointe d’un e-mail reçu', () => {
  it('🔴 se télécharge en pièce jointe, sans que le navigateur devine son type, par le fichier de CET espace', async () => {
    const { a, lus } = banc();
    const res = await a.inject({ method: 'GET', url: URL_PIECE, ...auth() });
    expect(res.statusCode).toBe(200);
    expect(res.rawPayload.toString()).toBe('%PDF-1.4');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(String(res.headers['content-disposition'])).toMatch(/^attachment/);
    expect(String(res.headers['content-disposition'])).toContain('devis.pdf');
    expect(lus).toEqual(['t1:chat_abc']);
    await a.close();
  });

  it('un fichier effacé (sept jours) : 410 ; une pièce, un e-mail ou une conversation inconnus : 404, rien n’est lu', async () => {
    const efface = banc({ octets: null });
    const r = await efface.a.inject({ method: 'GET', url: URL_PIECE, ...auth() });
    expect(r.statusCode).toBe(410);
    expect(r.json()).toMatchObject({ code: 'media_expire' });
    await efface.a.close();
    const { a, lus } = banc();
    for (const url of [
      `/tenants/t1/conversations/${CONV}/emails/${EMAIL}/pieces/1`,
      `/tenants/t1/conversations/${CONV}/emails/pas-un-uuid/pieces/0`,
      `/tenants/t1/conversations/${CONV}/emails/${EMAIL}/pieces/-1`,
      `/tenants/t1/conversations/nope/emails/${EMAIL}/pieces/0`,
    ]) expect((await a.inject({ method: 'GET', url, ...auth() })).statusCode, url).toBe(404);
    expect((await a.inject({ method: 'GET', url: URL_PIECE, ...auth(tokenAutre) })).statusCode).toBe(403);
    expect(lus).toEqual([]);
    await a.close();
  });
});
