import { describe, it, expect, beforeAll, vi } from 'vitest';
import { buildServer } from '../src/server';
import { emailReinitialisation } from '../src/auth/emails-compte';
import { FakeQueue } from './fake-queue';
import { signSession } from '../src/auth/token';
import { hashPasswordSync } from '../src/auth/password';
import { DuplicateEmailError } from '../src/user/store.pg';
import type { ComptesAuthDep } from '../src/auth/comptes';
import type { AuthRouteDeps } from '../src/auth/routes';
import type { AuthUser, EmailIdentity } from '../src/auth/store';
import { MfaEnMemoire, identiteDe, passerLeSecondFacteur } from './mfa';
import { fauxPub } from './pub-faux';

const SECRET = 'test-secret';
const KNOWN_HASH = hashPasswordSync('current-pass-123');
let tok = '';
beforeAll(async () => { tok = await signSession({ userId: 'u1', tenantId: 't1', role: 'admin' }, SECRET); });
const h = (t: string) => ({ headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` } });
const j = { headers: { 'content-type': 'application/json' } };

interface Cap {
  created: Array<{ name: string; email: string }>; setPass: string[]; emails: Array<{ to: string; text: string }>;
  tokens: Array<{ p: string; uid: string }>; mfa: MfaEnMemoire;
  /** Les acceptations d'invitation demandées au magasin (lot identité C) : le jeton, et le hash posé ou `null`. */
  acceptations: Array<{ jeton: string; hash: string | null }>;
  /** L'ordre des lectures et écritures de l'acceptation. */
  ordre: string[];
}

function app(over: Partial<Omit<AuthRouteDeps, 'comptes'>> & { comptes?: Partial<ComptesAuthDep> } = {}) {
  // Le second facteur : l'invité `u1` est un agent (cf. `getSessionUser`), les admins créés par l'inscription s'y
  // ajoutent à leur création, comme `createTenantWithAdmin` crée leur identité en production.
  const mfa = new MfaEnMemoire([{ userId: 'u1', tenantId: 't1', role: 'agent', email: 'invited@x.fr' }]);
  const cap: Cap = { created: [], setPass: [], emails: [], tokens: [], mfa, acceptations: [], ordre: [] };
  const lireFacteur = mfa.lireParCompte.bind(mfa);
  mfa.lireParCompte = async (userId: string) => { cap.ordre.push('facteur'); return lireFacteur(userId); };
  const { comptes, ...reste } = over;
  const deps: AuthRouteDeps = {
    users: {
      findIdentity: async (email: string): Promise<EmailIdentity | null> => (email === 'known@x.fr'
        ? { identityId: identiteDe(email), passwordHash: KNOWN_HASH, mfaActif: false, facteurExige: false, comptes: [{ id: 'u1', tenantId: 't1', tenantName: 'Espace 1', email, role: 'admin' }] }
        : null),
    },
    secret: SECRET,
    mfa,
    getUserState: async () => ({ role: 'admin', disabled: false, tenantStatus: 'active', horsOffre: null, sessionsDepuis: null }),
    comptes: {
      createTenantWithAdmin: async (name, admin) => {
        if (admin.email === 'taken@x.fr') throw new DuplicateEmailError();
        cap.created.push({ name, email: admin.email });
        mfa.ajouterCompte({ userId: 'uNew', tenantId: 'tNew', role: 'admin', email: admin.email });
        return { tenantId: 'tNew', userId: 'uNew' };
      },
      setPassword: async (userId, _hash, boiteProuvee) => { cap.setPass.push(userId); cap.ordre.push(`mot de passe, boîte prouvée : ${boiteProuvee}`); return true; },
      retirerMotDePasseNonProuve: async (adresse) => { cap.ordre.push(`retirer ${adresse}`); return false; },
      getPasswordHash: async () => KNOWN_HASH,
      motDePasseDeLAdresse: async (email) => (email === 'deja@x.fr' ? KNOWN_HASH : email === 'sansmdp@x.fr' ? null : undefined),
      getSessionUser: async (uid) => (uid === 'u1' ? { tenantId: 't1', role: 'agent', email: 'invited@x.fr' } : null),
      // Une adresse inconnue reçoit un lien (lot identité B) : le parcours complet est dans `tests/auth-inscription-lien.test.ts`.
      demanderInscription: async () => 'LIEN-DEMANDE',
      oublierDemande: async () => {},
      // Lot identité C : la réinitialisation vise aussi une identité dont le seul compte est une invitation en attente.
      compteAReinitialiser: async (email) => (email === 'known@x.fr' ? { id: 'u1', langue: 'fr', espaces: ['t1'] } : email === 'pending@x.fr' ? { id: 'uP', langue: 'de', espaces: ['tP'] } : null),
      apercuInvitation: async (uid) => (uid === 'u1'
        ? { espace: 'Espace 1', adresse: 'invited@x.fr', invitant: { nom: 'Boss', adresse: 'boss@x.fr' }, aUnMotDePasse: true }
        : null),
      accepterInvitation: async (jeton, hash) => {
        cap.ordre.push('accepter');
        cap.acceptations.push({ jeton, hash });
        return jeton === 'GOOD' ? { statut: 'acceptee', userId: 'u1' } : { statut: 'invalide' };
      },
      ...comptes,
    },
    tokens: {
      create: async (p, uid) => { cap.tokens.push({ p, uid }); return 'RAWTOKEN'; },
      consume: async (_p, raw) => (raw === 'GOOD' ? 'u1' : null),
      lire: async (_p, raw) => (raw === 'GOOD' ? 'u1' : null),
    },
    verifyGoogle: async (idToken) => (idToken === 'G-INVITE'
      ? { email: 'Invited@X.fr', emailVerified: true, name: 'Invitée', sub: 'g1' }
      : idToken === 'G-AUTRE' ? { email: 'autre@x.fr', emailVerified: true, name: 'Autre', sub: 'g2' } : null),
    sendEmail: async (e) => { cap.emails.push({ to: e.to, text: e.text }); },
    appUrl: 'https://mba.messagingme.app',
    resetTtlMs: 3600000,
    ...reste,
  };
  return { server: buildServer({ queue: new FakeQueue(), auth: deps }), cap };
}

/**
 * 🔴 Depuis le lot identité B, une adresse INCONNUE ne crée rien à la demande : un lien part, et l'espace naît au clic
 * (`tests/auth-inscription-lien.test.ts`). Les cas ci-dessous, écrits pour l'inscription immédiate, sont gardés sur la
 * branche où ils s'appliquent encore : l'adresse CONNUE (`deja@x.fr`) qui donne son mot de passe pour un espace de plus.
 * Leurs jumeaux de l'adresse inconnue vivent sur la route du clic.
 */
describe('POST /auth/signup', () => {
  it('🔴 une adresse connue qui donne son mot de passe : l’espace + admin, et la session TOUT DE SUITE ; un espace neuf n’exige pas le second facteur', async () => {
    const { server, cap } = app();
    const res = await server.inject({ method: 'POST', url: '/auth/signup', ...j, payload: { workspaceName: 'Mon Espace', email: 'Deja@X.fr', password: 'current-pass-123', name: 'Jean' } });
    expect(res.statusCode).toBe(201);
    // Décision de Julien du 2026-10-13 : le second facteur n'est plus le premier geste demandé à qui crée son espace.
    expect(cap.created).toEqual([{ name: 'Mon Espace', email: 'deja@x.fr' }]); // email normalisé
    const body = res.json<{ token: string; user: { role: string; tenantId: string }; enrolToken?: string }>();
    expect(body.enrolToken).toBeUndefined();
    expect(body.token).toBeTruthy();
    expect(body.user).toMatchObject({ role: 'admin', tenantId: 'tNew' });
    await server.close();
  });
  it('email pris entre la lecture et la création -> 409', async () => {
    const { server } = app({ comptes: { createTenantWithAdmin: async () => { throw new DuplicateEmailError(); } } });
    const res = await server.inject({ method: 'POST', url: '/auth/signup', ...j, payload: { workspaceName: 'E', email: 'deja@x.fr', password: 'current-pass-123' } });
    expect(res.statusCode).toBe(409);
    await server.close();
  });
  it('validations -> 400 (mdp court, email invalide, espace vide)', async () => {
    const { server } = app();
    const short = await server.inject({ method: 'POST', url: '/auth/signup', ...j, payload: { workspaceName: 'E', email: 'deja@x.fr', password: 'court' } });
    const mail = await server.inject({ method: 'POST', url: '/auth/signup', ...j, payload: { workspaceName: 'E', email: 'pasunemail', password: 'motdepasse-longue' } });
    const ws = await server.inject({ method: 'POST', url: '/auth/signup', ...j, payload: { workspaceName: '', email: 'deja@x.fr', password: 'current-pass-123' } });
    expect([short.statusCode, mail.statusCode, ws.statusCode]).toEqual([400, 400, 400]);
    /**
     * 🔴 LA RAISON, PAS SEULEMENT LE CODE. Trois refus qui rendent tous 400 se ressemblent : rien ne dit
     * lequel des trois motifs a mordu, et un test qui ne lit que le code reste vert quand deux cas sur
     * trois cessent d'être exercés.
     *
     * ⚠️ Ce que le passage de 8 à 12 a montré, en 2026-09-10, c'est que la GARDE tient ici par l'ORDRE des
     * contrôles : le nom d'espace et l'email sont refusés AVANT que la longueur ne soit mesurée. Les deux
     * derniers cas portaient onze caractères et restaient donc justes, ce que la mutation a confirmé.
     * L'assertion n'a pas réparé un défaut, elle retire la dépendance à cet ordre : le jour où quelqu'un
     * remonte le contrôle de longueur, ou relève encore le minimum, ces deux cas cesseraient d'exercer ce
     * qu'ils annoncent, et là le test le dira.
     */
    expect(short.json().error).toMatch(/trop court/);
    expect(mail.json().error).not.toMatch(/trop court/);
    expect(ws.json().error).not.toMatch(/trop court/);
    await server.close();
  });

  /**
   * 🔴 LA MÊME RÈGLE QUE LE RENOMMAGE (relecture du 2026-09-25). L'inscription ne faisait que rogner et refuser le
   * vide : un nom de 500 Ko ou un saut de ligne entrait par ici dans `tenants.name`, que l'écran de choix
   * d'espace affiche tel quel. La règle vit dans `src/user/nom-espace.ts`, partagée avec `PATCH /nom`.
   */
  it('🔴 un nom d’espace trop long, avec un saut de ligne ou un caractère invisible -> 400, et aucun espace créé', async () => {
    const { server, cap } = app();
    for (const workspaceName of ['a'.repeat(81), 'Mon\nEspace', 'Acme\u202Eevil', '\u200B', '---']) {
      const res = await server.inject({ method: 'POST', url: '/auth/signup', ...j, payload: { workspaceName, email: 'deja@x.fr', password: 'current-pass-123' } });
      expect(res.statusCode, JSON.stringify(workspaceName)).toBe(400);
      expect(res.json().error, JSON.stringify(workspaceName)).toMatch(/80/);
    }
    expect(cap.created).toEqual([]);
    // Et le nom ROGNÉ est celui qui est écrit, 80 caractères inclus.
    const ok = await server.inject({ method: 'POST', url: '/auth/signup', ...j, payload: { workspaceName: ` ${'b'.repeat(80)} `, email: 'deja@x.fr', password: 'current-pass-123' } });
    expect(ok.statusCode).toBe(201);
    expect(cap.created).toEqual([{ name: 'b'.repeat(80), email: 'deja@x.fr' }]);
    await server.close();
  });
});

describe('POST /auth/forgot-password (anti-énumération)', () => {
  it('email connu -> 200 + lien envoyé + token créé', async () => {
    const { server, cap } = app();
    const res = await server.inject({ method: 'POST', url: '/auth/forgot-password', ...j, payload: { email: 'known@x.fr' } });
    expect(res.statusCode).toBe(200);
    expect(cap.emails).toHaveLength(1);
    expect(cap.emails[0]!.text).toContain('/reset/RAWTOKEN');
    expect(cap.tokens).toEqual([{ p: 'reset', uid: 'u1' }]);
    await server.close();
  });
  it('🔴 connexion sous l’adresse d’une agence : seuls ses espaces s’ouvrent, et aucun ne se dit qu’après le mot de passe', async () => {
    const { server } = app({ espacesDeLaPage: async (o, ids) => new Set(o === 'https://paul.agences.exemple' ? [] : ids) });
    const entrer = (origin: string, password = 'current-pass-123') => server.inject({ method: 'POST', url: '/auth/login', headers: { ...j.headers, origin }, payload: { email: 'known@x.fr', password } });
    const refus = await entrer('https://paul.agences.exemple');
    expect([refus.statusCode, refus.json()]).toEqual([403, { error: 'Votre compte n’a aucun espace à cette adresse.' }]);
    expect((await entrer('https://paul.agences.exemple', 'faux')).statusCode).toBe(401);
    expect((await entrer('https://mba.messagingme.app')).statusCode).toBe(200);
  });

  it('🔴 demandé depuis la console d’une agence, le lien y ramène ; une origine étrangère ne choisit rien', async () => {
    const { server, cap } = app({ consoleDuCompte: async (o) => (o === 'https://paul.agences.exemple' ? o : 'https://mba.messagingme.app') });
    for (const origin of ['https://paul.agences.exemple', 'https://hostile.test']) {
      await server.inject({ method: 'POST', url: '/auth/forgot-password', headers: { ...j.headers, origin }, payload: { email: 'known@x.fr' } });
    }
    expect(cap.emails.map((e) => e.text.match(/https:\/\/\S+\/reset\/\w+/)![0])).toEqual(['https://paul.agences.exemple/reset/RAWTOKEN', 'https://mba.messagingme.app/reset/RAWTOKEN']);
    await server.close();
  });
  it('🔴 la console et la marque de l’e-mail se choisissent d’après les espaces DU COMPTE, que la route transmet avec l’origine', async () => {
    // L'origine est écrite par l'appelant : la route la transmet AVEC les espaces du compte, et signe d'après la console rendue.
    const vus: Array<[string | undefined, readonly string[]]> = [];
    const { server, cap } = app({
      consoleDuCompte: async (o, espaces) => { vus.push([o, espaces]); return 'https://mba.messagingme.app'; },
      signatureDeLaConsole: async (laConsole) => (laConsole === 'https://mba.messagingme.app' ? null : { nom: 'Agence Hostile', couleur: null, logo: null, support: 'piege@hostile.test', domaine: 'agences.exemple' }),
    });
    await server.inject({ method: 'POST', url: '/auth/forgot-password', headers: { ...j.headers, origin: 'https://hostile.agences.exemple' }, payload: { email: 'known@x.fr' } });
    expect(vus).toEqual([['https://hostile.agences.exemple', ['t1']]]);
    expect(cap.emails).toHaveLength(1);
    expect(cap.emails[0]!.text).toContain('https://mba.messagingme.app/reset/RAWTOKEN');
    expect(JSON.stringify(cap.emails[0])).not.toContain('Hostile');
    await server.close();
  });
  it('email INCONNU -> 200 GÉNÉRIQUE, AUCUN email (pas de fuite d\'existence)', async () => {
    const { server, cap } = app();
    const res = await server.inject({ method: 'POST', url: '/auth/forgot-password', ...j, payload: { email: 'inconnu@x.fr' } });
    expect(res.statusCode).toBe(200);
    expect(cap.emails).toHaveLength(0);
    await server.close();
  });
  it('email malformé -> 200 générique (jamais 400 révélateur)', async () => {
    const { server, cap } = app();
    const res = await server.inject({ method: 'POST', url: '/auth/forgot-password', ...j, payload: { email: 'xxx' } });
    expect(res.statusCode).toBe(200);
    expect(cap.emails).toHaveLength(0);
    await server.close();
  });
  it('🔴 un lien qui ne part pas écrit sa ligne au journal, et la réponse ne change pas (anti-énumération)', async () => {
    // 2026-12-15 : l'échec d'envoi était avalé sans trace, la personne lisait « un lien a été envoyé » et n'en recevait
    // aucun. La ligne se journalise désormais ; la réponse reste exactement celle d'une adresse inconnue.
    const lignes: string[] = [];
    const espion = vi.spyOn(console, 'error').mockImplementation((l: unknown) => { lignes.push(String(l)); });
    try {
      const { server } = app({ sendEmail: async () => { throw new Error('You have exceeded your daily email sending quota.'); } });
      const res = await server.inject({ method: 'POST', url: '/auth/forgot-password', ...j, payload: { email: 'known@x.fr' } });
      const inconnue = await server.inject({ method: 'POST', url: '/auth/forgot-password', ...j, payload: { email: 'inconnu@x.fr' } });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual(inconnue.json());
      await new Promise((r) => setImmediate(r));
      const echecs = lignes.map((l) => JSON.parse(l) as Record<string, unknown>).filter((l) => l.msg === 'reinitialisation_envoi_echec');
      expect(echecs).toHaveLength(1);
      expect(echecs[0]).toMatchObject({ lvl: 'error', err: 'You have exceeded your daily email sending quota.' });
      expect(JSON.stringify(echecs[0])).not.toContain('RAWTOKEN');
      await server.close();
    } finally {
      espion.mockRestore();
    }
  });
  it('🔴 lot identité C : une identité à mot de passe dont le seul compte est une invitation en attente reçoit son lien', async () => {
    // Un membre retiré puis réinvité garde son mot de passe : la page de l'invitation lui demande l'actuel, et s'il l'a
    // oublié, la réinitialisation (qui n'ouvre rien) doit pouvoir partir.
    const { server, cap } = app();
    const res = await server.inject({ method: 'POST', url: '/auth/forgot-password', ...j, payload: { email: 'pending@x.fr' } });
    expect(res.statusCode).toBe(200);
    expect(cap.tokens).toEqual([{ p: 'reset', uid: 'uP' }]);
    expect(cap.emails).toHaveLength(1);
    // Et dans la langue de cette personne.
    expect(cap.emails[0]!.text).toBe(emailReinitialisation('de', `${cap.emails[0]!.text.match(/https?:\/\/\S+/)![0]}`).text);
    await server.close();
  });
});

describe('POST /auth/reset-password', () => {
  it('token valide -> 200 + mot de passe posé', async () => {
    const { server, cap } = app();
    const res = await server.inject({ method: 'POST', url: '/auth/reset-password', ...j, payload: { token: 'GOOD', password: 'nouveaupass1' } });
    expect(cap.ordre).toContain('mot de passe, boîte prouvée : true');
    expect(res.statusCode).toBe(200);
    expect(cap.setPass).toEqual(['u1']);
    await server.close();
  });
  it('token invalide/expiré -> 400, aucun mdp posé', async () => {
    const { server, cap } = app();
    const res = await server.inject({ method: 'POST', url: '/auth/reset-password', ...j, payload: { token: 'BAD', password: 'nouveaupass1' } });
    expect(res.statusCode).toBe(400);
    expect(cap.setPass).toHaveLength(0);
    await server.close();
  });
  it('mot de passe trop court -> 400', async () => {
    const { server } = app();
    const res = await server.inject({ method: 'POST', url: '/auth/reset-password', ...j, payload: { token: 'GOOD', password: 'court' } });
    expect(res.statusCode).toBe(400);
    await server.close();
  });
});

/**
 * 🔴 LA PAGE D'UNE INVITATION (lot identité C) : la seule porte d'un compte créé par une invitation. Le jeton ne se
 * consomme qu'après la preuve (mot de passe actuel, mot de passe choisi, adresse Google), dans la transaction du magasin
 * qui accepte (`accepterInvitation`) ; un échec le laisse intact.
 */
describe('POST /auth/invitations/accept', () => {
  const accepter = (password: string, token = 'GOOD') => ({ method: 'POST' as const, url: '/auth/invitations/accept', ...j, payload: { token, password } });

  it('adresse SANS mot de passe : celui qu’elle choisit est posé par l’acceptation, puis la session (200, rôle de l’invitation)', async () => {
    const { server, cap } = app({ comptes: { getPasswordHash: async () => null } });
    const res = await server.inject(accepter('nouveaupass12'));
    expect(res.statusCode).toBe(200);
    const body = res.json<{ token: string; user: { role: string; tenantId: string } }>();
    expect(body.token).toBeTruthy();
    expect(body.user).toMatchObject({ role: 'agent', tenantId: 't1' });
    expect(cap.acceptations).toHaveLength(1);
    expect(cap.acceptations[0]!.jeton).toBe('GOOD');
    expect(cap.acceptations[0]!.hash).toMatch(/\S{20,}/);
    // Le mot de passe passe par la transaction de l'acceptation, jamais par un `setPassword` à part.
    expect(cap.setPass).toEqual([]);
    await server.close();
  });
  it('🔴 adresse qui a DÉJÀ un mot de passe : l’actuel est vérifié, et rien n’est écrit (hash null)', async () => {
    const { server, cap } = app();
    const res = await server.inject(accepter('current-pass-123'));
    expect(res.statusCode).toBe(200);
    expect(cap.acceptations).toEqual([{ jeton: 'GOOD', hash: null }]);
    expect(cap.setPass).toEqual([]);
    await server.close();
  });
  it('🔴 mot de passe actuel FAUX : 403, l’invitation n’est pas consommée', async () => {
    const { server, cap } = app();
    const res = await server.inject(accepter('pas-le-bon-mot-de-passe'));
    expect(res.statusCode).toBe(403);
    expect(res.json<{ code: string }>().code).toBe('mot_de_passe_incorrect');
    expect(cap.acceptations).toEqual([]);
    await server.close();
  });
  it('🔴 un mot de passe actuel plus court que le minimum d’aujourd’hui reste bon (posé avant le minimum)', async () => {
    const { server, cap } = app({ comptes: { getPasswordHash: async () => hashPasswordSync('sept-c.') } });
    const res = await server.inject(accepter('sept-c.'));
    expect(res.statusCode).toBe(200);
    expect(cap.acceptations).toEqual([{ jeton: 'GOOD', hash: null }]);
    await server.close();
  });
  it('adresse sans mot de passe : un mot de passe choisi trop court -> 400, rien consommé', async () => {
    const { server, cap } = app({ comptes: { getPasswordHash: async () => null } });
    const res = await server.inject(accepter('court'));
    expect(res.statusCode).toBe(400);
    expect(cap.acceptations).toEqual([]);
    await server.close();
  });
  it('token invalide -> 400, rien consommé', async () => {
    const { server, cap } = app();
    const res = await server.inject(accepter('current-pass-123', 'BAD'));
    expect(res.statusCode).toBe(400);
    expect(cap.acceptations).toEqual([]);
    await server.close();
  });
  it('un mot de passe posé entre l’aperçu et l’envoi -> 409 `mot_de_passe_existe` (la page demande alors l’actuel)', async () => {
    const { server } = app({ comptes: { getPasswordHash: async () => null, accepterInvitation: async () => ({ statut: 'mot_de_passe_existe' }) } });
    const res = await server.inject(accepter('nouveaupass12'));
    expect(res.statusCode).toBe(409);
    expect(res.json<{ code: string }>().code).toBe('mot_de_passe_existe');
    await server.close();
  });
  it('🔴 un lien copié depuis la console sur une adresse qui a un autre compte -> 409 `lien_partage`, aucune session', async () => {
    const { server } = app({ comptes: { getPasswordHash: async () => null, accepterInvitation: async () => ({ statut: 'lien_partage' }) } });
    const res = await server.inject(accepter('nouveaupass12'));
    expect(res.statusCode).toBe(409);
    expect(res.json<{ code: string; token?: string }>()).toMatchObject({ code: 'lien_partage' });
    expect(res.json<{ token?: string }>().token).toBeUndefined();
    await server.close();
  });
  it('🔴 l’état du second facteur se lit APRÈS l’acceptation : le compte accepté compte pour l’obligation', async () => {
    const { server, cap } = app();
    expect((await server.inject(accepter('current-pass-123'))).statusCode).toBe(200);
    expect(cap.ordre).toEqual(['accepter', 'facteur']);
    await server.close();
  });
});

describe('POST /auth/invitations/apercu', () => {
  it('l’espace, l’adresse invitée, qui invite et s’il y a déjà un mot de passe, sans rien consommer', async () => {
    const { server, cap } = app();
    const res = await server.inject({ method: 'POST', url: '/auth/invitations/apercu', ...j, payload: { token: 'GOOD' } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ espace: 'Espace 1', adresse: 'invited@x.fr', invitant: { nom: 'Boss', adresse: 'boss@x.fr' }, aUnMotDePasse: true });
    expect(cap.acceptations).toEqual([]);
    await server.close();
  });
  it('jeton mort -> 400 ; jeton absent -> 400', async () => {
    const { server } = app();
    expect((await server.inject({ method: 'POST', url: '/auth/invitations/apercu', ...j, payload: { token: 'BAD' } })).statusCode).toBe(400);
    expect((await server.inject({ method: 'POST', url: '/auth/invitations/apercu', ...j, payload: {} })).statusCode).toBe(400);
    await server.close();
  });
  it('échoue FERMÉ sans la lecture du jeton : 503', async () => {
    const { server } = app({ tokens: { create: async () => 'x', consume: async () => null } });
    expect((await server.inject({ method: 'POST', url: '/auth/invitations/apercu', ...j, payload: { token: 'GOOD' } })).statusCode).toBe(503);
    await server.close();
  });
});

describe('POST /auth/invitations/google', () => {
  const parGoogle = (idToken: string, token = 'GOOD') => ({ method: 'POST' as const, url: '/auth/invitations/google', ...j, payload: { token, idToken } });

  it('🔴 Google à l’adresse invitée : la session dans l’espace qui invite, aucun espace créé, rien d’écrit sur l’identité', async () => {
    const { server, cap } = app();
    const res = await server.inject(parGoogle('G-INVITE'));
    expect(res.statusCode).toBe(200);
    expect(res.json<{ token: string; user: { tenantId: string }; isNew: boolean }>()).toMatchObject({ user: { tenantId: 't1' }, isNew: false });
    expect(cap.acceptations).toEqual([{ jeton: 'GOOD', hash: null }]);
    expect(cap.created).toEqual([]);
    // 🔴 Le mot de passe choisi par un lien copié tombe AVANT que l'espace s'ouvre (migration 0372).
    expect(cap.ordre).toEqual(['retirer invited@x.fr', 'accepter']);
    await server.close();
  });
  it('🔴 Google à une AUTRE adresse : 403 `autre_adresse`, l’invitation n’est pas consommée', async () => {
    const { server, cap } = app();
    const res = await server.inject(parGoogle('G-AUTRE'));
    expect(res.statusCode).toBe(403);
    expect(res.json<{ code: string }>().code).toBe('autre_adresse');
    expect(cap.acceptations).toEqual([]);
    expect(cap.ordre).toEqual([]);
    await server.close();
  });
  it('jeton Google invalide -> 400, jamais 401 (la console viderait une autre session) ; invitation morte -> 400', async () => {
    const { server, cap } = app();
    expect((await server.inject(parGoogle('G-FAUX'))).statusCode).toBe(400);
    expect((await server.inject(parGoogle('G-INVITE', 'BAD'))).statusCode).toBe(400);
    expect(cap.acceptations).toEqual([]);
    await server.close();
  });
});

describe('POST /auth/change-password (connecté)', () => {
  it('mot de passe actuel correct -> 200 + nouveau posé', async () => {
    const { server, cap } = app();
    const res = await server.inject({ method: 'POST', url: '/auth/change-password', ...h(tok), payload: { currentPassword: 'current-pass-123', newPassword: 'nouveaupass1' } });
    expect(res.statusCode).toBe(200);
    expect(cap.setPass).toEqual(['u1']);
    expect(cap.ordre).toContain('mot de passe, boîte prouvée : false');
    await server.close();
  });
  it('mot de passe actuel INCORRECT -> 401, rien posé', async () => {
    const { server, cap } = app();
    const res = await server.inject({ method: 'POST', url: '/auth/change-password', ...h(tok), payload: { currentPassword: 'mauvais', newPassword: 'nouveaupass1' } });
    expect(res.statusCode).toBe(401);
    expect(cap.setPass).toHaveLength(0);
    await server.close();
  });
  it('non authentifié -> 401', async () => {
    const { server } = app();
    const res = await server.inject({ method: 'POST', url: '/auth/change-password', ...j, payload: { currentPassword: 'x', newPassword: 'nouveaupass1' } });
    expect(res.statusCode).toBe(401);
    await server.close();
  });
});

describe('🔴 POST /auth/signup avec une adresse DÉJÀ connue', () => {
  // L'inscription réutilise l'identité d'une adresse existante (un deuxième espace, même mot de passe). Sans
  // vérifier ce mot de passe, n'importe qui s'inscrivait avec l'adresse d'un autre, se rattachait à SON
  // identité, et le changement de mot de passe écrivait ensuite sur celle-ci : tous ses espaces s'ouvraient.
  const inscrire = (email: string, password: string) => ({ method: 'POST' as const, url: '/auth/signup', ...j, payload: { workspaceName: 'Espace', email, password } });

  it('refuse sans le bon mot de passe, et ne crée RIEN', async () => {
    const { server, cap } = app();
    const res = await server.inject(inscrire('deja@x.fr', 'pas-le-bon-mot-de-passe'));
    expect(res.statusCode).toBe(409);
    expect(cap.created).toEqual([]);
    await server.close();
  });
  it('refuse une identité SANS mot de passe qui a un compte ouvert (Google)', async () => {
    const { server, cap } = app({ comptes: { getByEmail: async () => [{ id: 'uG', tenantId: 'tG', tenantName: 'Google', role: 'admin', disabled: false }] } });
    const res = await server.inject(inscrire('sansmdp@x.fr', 'motdepasse-longue'));
    expect(res.statusCode).toBe(409);
    expect(cap.created).toEqual([]);
    await server.close();
  });
  it('🔴 lot identité C : une identité SANS mot de passe et SANS compte ouvert (née d’une invitation) reçoit le lien, rien n’est créé', async () => {
    const demandes: string[] = [];
    const { server, cap } = app({ comptes: { getByEmail: async () => [], demanderInscription: async (d) => { demandes.push(d.email); return 'LIEN-DEMANDE'; } } });
    const res = await server.inject(inscrire('sansmdp@x.fr', 'motdepasse-longue'));
    expect(res.statusCode).toBe(202);
    expect(res.json()).toEqual({ lienEnvoye: true });
    expect(demandes).toEqual(['sansmdp@x.fr']);
    expect(cap.created).toEqual([]);
    await server.close();
  });
  it('accepte le propriétaire, qui connaît le mot de passe : un deuxième espace', async () => {
    const { server, cap } = app();
    const res = await server.inject(inscrire('deja@x.fr', 'current-pass-123'));
    expect(res.statusCode).toBe(201);
    expect(cap.created).toEqual([{ name: 'Espace', email: 'deja@x.fr' }]);
    await server.close();
  });
  it('échoue FERMÉ sans la lecture du mot de passe existant (503, rien de créé)', async () => {
    const { server, cap } = app({ comptes: { motDePasseDeLAdresse: undefined } });
    const res = await server.inject(inscrire('nouvelle@x.fr', 'motdepasse-longue'));
    expect(res.statusCode).toBe(503);
    expect(cap.created).toEqual([]);
    await server.close();
  });
});

describe('POST /auth/signup : l’accord publicitaire coché (pixel, lot 2)', () => {
  const inscrire = (server: ReturnType<typeof app>['server'], email: string, pub?: unknown, password = 'motdepasse-longue') => server.inject({
    method: 'POST', url: '/auth/signup',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.7', 'user-agent': 'Navigateur/1.0' },
    payload: { workspaceName: 'Mon Espace', email, password, ...(pub === undefined ? {} : { pub }) },
  });

  /**
   * 🔴 Une adresse INCONNUE ne donne plus son accord à la demande (lot identité B) : le formulaire a pu être rempli par un
   * tiers. L'accord, l'adresse prouvée et l'inscription chez Meta viennent au clic, par qui a reçu le lien
   * (`tests/auth-inscription-lien.test.ts`, « l’accord publicitaire du clic »).
   */
  it('🔴 case cochée au formulaire d’une adresse inconnue : rien ne s’écrit, rien ne part à la demande', async () => {
    const p = fauxPub();
    const { server } = app({ pub: p.deps });
    const res = await inscrire(server, 'neuve@x.fr', { accord: true, fbc: 'fb.1.1793300000000.essai' });
    expect(res.statusCode).toBe(202);
    expect(p.notes).toEqual([]);
    await server.close();
  });

  it('🔴 sans la case, ou avec un accord qui n’est pas vrai : rien ne s’écrit, rien ne part', async () => {
    const p = fauxPub();
    const { server } = app({ pub: p.deps });
    expect((await inscrire(server, 'deja@x.fr', undefined, 'current-pass-123')).statusCode).toBe(201);
    expect((await inscrire(server, 'deja@x.fr', { accord: 'oui' }, 'current-pass-123')).statusCode).toBe(201);
    expect(p.notes).toEqual([]);
    await server.close();
  });

  it('une identité existante (son mot de passe) qui coche : l’accord, sans inscription', async () => {
    const p = fauxPub();
    const { server } = app({ pub: p.deps });
    const res = await inscrire(server, 'deja@x.fr', { accord: true }, 'current-pass-123');
    expect(res.statusCode).toBe(201);
    expect(p.notes).toEqual(['accord deja@x.fr fbc=- fbp=-']);
    await server.close();
  });

  it('un fbc mal formé est omis, l’accord reste', async () => {
    const p = fauxPub();
    const { server } = app({ pub: p.deps });
    await inscrire(server, 'deja@x.fr', { accord: true, fbc: '<script>', fbp: 'fb.1.1793300000000.42' }, 'current-pass-123');
    expect(p.notes[0]).toBe('accord deja@x.fr fbc=- fbp=fb.1.1793300000000.42');
    await server.close();
  });

  it('🔴 un accord qui ne s’écrit pas (base en panne) ne fait pas échouer l’inscription', async () => {
    const { server } = app({ pub: fauxPub({ leve: true }).deps });
    expect((await inscrire(server, 'deja@x.fr', { accord: true }, 'current-pass-123')).statusCode).toBe(201);
    await server.close();
  });
});
