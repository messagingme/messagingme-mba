import { describe, it, expect, beforeAll, vi, afterEach } from 'vitest';
import { createHmac } from 'node:crypto';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { accesOps, ADRESSE_OPS } from './acces-ops';
import { signSession } from '../src/auth/token';
import type { UserAuthStore, EmailIdentity } from '../src/auth/store';
import type { OpsEmailsDeps } from '../src/http/ops-emails';
import { verifierSignatureResend } from '../src/http/webhook-resend';
import { jetonArretRelance, jetonDesinscription, lireJetonDesinscription } from '../src/emails-produit/desinscription';
import type { CategorieCoupable, TexteEmail } from '../src/emails-produit/catalogue';
import { ResendError } from '../src/support/resend';
import { LANGUES, type Langue } from '../web/lib/partage/langues';
import { TRADUCTIONS } from '../src/emails-produit/traductions';

/**
 * LES ROUTES DES E-MAILS DU PRODUIT (lot 7), montées sur le vrai serveur : la section « E-mails » de `/ops`, le webhook
 * signé de Resend, le lien de désinscription et les préférences de « Mon compte ».
 */

afterEach(() => { vi.restoreAllMocks(); });

const IDENTITE = '0b7e2c1a-4d5e-4f60-8a9b-1c2d3e4f5a6b';
const SECRET_SESSIONS = 'secret-des-sessions-de-test';

// ---------------------------------------------------------------------------------------------------------------
// /ops/emails
// ---------------------------------------------------------------------------------------------------------------

const acces = accesOps();
const ops: Record<string, string> = {};
beforeAll(async () => {
  const s = buildServer({ queue: new FakeQueue(), auth: acces.auth });
  ops.authorization = `Bearer ${await acces.jeton(s)}`;
  await s.close();
});

function monterOps(o: { envoyer?: OpsEmailsDeps['envoyer'] } = {}) {
  const ecrits: Array<{ cle: string; langue: string; texte: TexteEmail; par: string }> = [];
  const interrupteurs: Array<{ cle: string; actif: boolean; par: string }> = [];
  const envois: Array<{ to: string; subject: string }> = [];
  const textes = new Map<string, TexteEmail>();
  const deps: OpsEmailsDeps = {
    store: {
      textesModifies: async () => [...textes.entries()].map(([k, t]) => {
        const [cle, langue] = k.split('|') as [string, 'fr' | 'en'];
        return { ...t, cle, langue, modifiePar: ADRESSE_OPS, modifieLe: new Date('2026-10-14T09:00:00Z') };
      }),
      texteModifie: async (cle, langue) => textes.get(`${cle}|${langue}`) ?? null,
      ecrireTexte: async (cle, langue, texte, par) => { ecrits.push({ cle, langue, texte, par }); textes.set(`${cle}|${langue}`, texte); },
      retablir: async (cle, langue) => textes.delete(`${cle}|${langue}`),
      interrupteurs: async () => new Map(interrupteurs.map((i) => [i.cle, { actif: i.actif, modifiePar: i.par, modifieLe: new Date() }])),
      poserInterrupteur: async (cle, actif, par) => { interrupteurs.push({ cle, actif, par }); },
      chiffresDuMois: async () => [{ cle: 'credit_epuise', emis: 3, envoyes: 3, echecs: 0, ignores: 0, livres: 3, ouverts: 2, cliques: 1, rebonds: 0, plaintes: 0 }],
    },
    envoyer: o.envoyer === undefined ? async (m) => { envois.push({ to: m.to, subject: m.subject }); return { id: 're_essai' }; } : o.envoyer,
  };
  const server = buildServer({ queue: new FakeQueue(), auth: acces.auth, opsEmails: deps });
  return { server, ecrits, interrupteurs, envois };
}

const TEXTE = { sujet: 'Crédit de {{espace}} épuisé', corps: 'Bonjour,\n\nRechargez.', bouton: { libelle: 'Recharger', lien: '{{lien_credit}}' } };

describe('/ops/emails', () => {
  it('🔴 sans session d’exploitation : 401, rien n’est lu', async () => {
    const { server } = monterOps();
    expect((await server.inject({ method: 'GET', url: '/ops/emails' })).statusCode).toBe(401);
    await server.close();
  });

  it('la liste : chaque modèle du catalogue, ses textes d’origine, son interrupteur et ses chiffres du mois', async () => {
    const { server } = monterOps();
    const res = await server.inject({ method: 'GET', url: '/ops/emails', headers: ops });
    expect(res.statusCode).toBe(200);
    const corps = res.json<{ modeles: Array<{ cle: string; actif: boolean; chiffres: { ouverts: number }; textes: { fr: { origine: TexteEmail; modifie: unknown } } }>; essaiPossible: boolean }>();
    const credit = corps.modeles.find((m) => m.cle === 'credit_epuise')!;
    expect(credit.actif).toBe(true);
    expect(credit.chiffres.ouverts).toBe(2);
    expect(credit.textes.fr.modifie).toBeNull();
    expect(credit.textes.fr.origine.sujet).toMatch(/Crédit IA épuisé/);
    expect(corps.modeles.find((m) => m.cle === 'numero_libere')!.chiffres.ouverts).toBe(0);
    expect(corps.essaiPossible).toBe(true);
    await server.close();
  });

  it('🔴 toutes les langues se lisent et se voient en aperçu ; `/ops` ne réécrit que le français et l’anglais', async () => {
    const { server, ecrits } = monterOps();
    const liste = (await server.inject({ method: 'GET', url: '/ops/emails', headers: ops }))
      .json<{ modeles: Array<{ cle: string; textes: Record<string, { origine: TexteEmail; modifie: unknown }> }> }>();
    for (const m of liste.modeles) expect(Object.keys(m.textes), m.cle).toEqual([...LANGUES]);
    const essai = liste.modeles.find((m) => m.cle === 'aide_connexion_code')!;
    expect(essai.textes.es!.origine.sujet).toBe(TRADUCTIONS.es.emails.aide_connexion_code!.sujet);
    const vu = await server.inject({ method: 'POST', url: '/ops/emails/aide_connexion_code/apercu', headers: ops, payload: { langue: 'es' } });
    expect(vu.statusCode).toBe(200);
    expect(vu.json<{ text: string }>().text).toContain('en inglés');
    expect((await server.inject({ method: 'POST', url: '/ops/emails/aide_connexion_code/apercu', headers: ops, payload: { langue: 'nl' } })).statusCode).toBe(400);
    expect((await server.inject({ method: 'PUT', url: '/ops/emails/aide_connexion_code/es', headers: ops, payload: { ...TEXTE, note: 'un essai de réécriture' } })).statusCode).toBe(404);
    expect(ecrits).toEqual([]);
    await server.close();
  });

  it('🔴 un texte : note obligatoire, variable inconnue refusée en 422 et la liste dite, sinon écrit et signé', async () => {
    const { server, ecrits } = monterOps();
    const sansNote = await server.inject({ method: 'PUT', url: '/ops/emails/credit_epuise/fr', headers: ops, payload: TEXTE });
    expect(sansNote.statusCode).toBe(400);
    const inconnue = await server.inject({ method: 'PUT', url: '/ops/emails/credit_epuise/fr', headers: ops, payload: { ...TEXTE, corps: 'Solde : {{solde}}', note: 'essai' } });
    expect(inconnue.statusCode).toBe(422);
    expect(inconnue.json()).toMatchObject({ inconnues: ['solde'] });
    const lienPirate = await server.inject({ method: 'PUT', url: '/ops/emails/credit_epuise/fr', headers: ops, payload: { ...TEXTE, bouton: { libelle: 'x', lien: 'javascript:alert(1)' }, note: 'essai' } });
    expect(lienPirate.statusCode).toBe(400);
    expect(ecrits).toEqual([]);
    const ok = await server.inject({ method: 'PUT', url: '/ops/emails/credit_epuise/en', headers: ops, payload: { ...TEXTE, note: 'ton plus direct' } });
    expect(ok.statusCode).toBe(200);
    expect(ecrits).toEqual([{ cle: 'credit_epuise', langue: 'en', texte: { sujet: TEXTE.sujet, corps: TEXTE.corps, bouton: TEXTE.bouton }, par: ADRESSE_OPS }]);
    expect((await server.inject({ method: 'PUT', url: '/ops/emails/inconnu/fr', headers: ops, payload: { ...TEXTE, note: 'x x' } })).statusCode).toBe(404);
    expect((await server.inject({ method: 'PUT', url: '/ops/emails/credit_epuise/de', headers: ops, payload: { ...TEXTE, note: 'x x' } })).statusCode).toBe(404);
    await server.close();
  });

  it('rétablir et l’interrupteur : note obligatoire, signés de leur auteur', async () => {
    const { server, interrupteurs } = monterOps();
    expect((await server.inject({ method: 'PUT', url: '/ops/emails/credit_epuise/actif', headers: ops, payload: { actif: false } })).statusCode).toBe(400);
    expect((await server.inject({ method: 'PUT', url: '/ops/emails/credit_epuise/actif', headers: ops, payload: { actif: false, note: 'trop bavard' } })).statusCode).toBe(200);
    expect(interrupteurs).toEqual([{ cle: 'credit_epuise', actif: false, par: ADRESSE_OPS }]);
    const retabli = await server.inject({ method: 'POST', url: '/ops/emails/credit_epuise/fr/retablir', headers: ops, payload: { note: 'retour au texte d’origine' } });
    expect(retabli.json()).toEqual({ ok: true, etait: false });
    await server.close();
  });

  it('🔴 l’aperçu rend le brouillon avec les valeurs d’exemple, échappé, sans rien écrire', async () => {
    const { server, ecrits } = monterOps();
    const res = await server.inject({ method: 'POST', url: '/ops/emails/credit_epuise/apercu', headers: ops, payload: { langue: 'fr', texte: { ...TEXTE, corps: '<b>gras</b> {{espace}}' } } });
    expect(res.statusCode).toBe(200);
    const r = res.json<{ sujet: string; html: string }>();
    expect(r.sujet).toBe('Crédit de Boulangerie Martin épuisé');
    expect(r.html).toContain('&lt;b&gt;gras&lt;/b&gt;');
    expect(r.html).toContain('href="https://console.messagingme.app/parametres/credit"');
    expect(ecrits).toEqual([]);
    await server.close();
  });

  it('🔴 l’essai part à l’adresse de l’exploitant et à elle seule ; un refus de Resend rend 422, sans Resend 503', async () => {
    const { server, envois } = monterOps();
    const res = await server.inject({ method: 'POST', url: '/ops/emails/numero_libere/essai', headers: ops, payload: { langue: 'en' } });
    expect(res.statusCode).toBe(200);
    expect(envois).toEqual([{ to: ADRESSE_OPS, subject: '[Essai] Your WhatsApp number has been released' }]);
    for (const l of ['es', 'pt', 'de', 'it', 'tr', 'id', 'ar'] as const) {
      expect((await server.inject({ method: 'POST', url: '/ops/emails/numero_libere/essai', headers: ops, payload: { langue: l } })).statusCode).toBe(200);
      expect(envois.at(-1)).toEqual({ to: ADRESSE_OPS, subject: `[Essai] ${TRADUCTIONS[l].emails.numero_libere!.sujet}` });
    }
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const refuse = monterOps({ envoyer: async () => { throw new ResendError(403, 'domaine non vérifié'); } });
    const r2 = await refuse.server.inject({ method: 'POST', url: '/ops/emails/numero_libere/essai', headers: ops, payload: { langue: 'fr' } });
    expect(r2.statusCode).toBe(422);
    expect(r2.json<{ error: string }>().error).toContain('domaine non vérifié');
    const sans = monterOps({ envoyer: null });
    expect((await sans.server.inject({ method: 'POST', url: '/ops/emails/numero_libere/essai', headers: ops, payload: { langue: 'fr' } })).statusCode).toBe(503);
    await Promise.all([server.close(), refuse.server.close(), sans.server.close()]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Le webhook de Resend
// ---------------------------------------------------------------------------------------------------------------

const SECRET_RESEND = `whsec_${Buffer.from('cle-de-signature-de-resend-test').toString('base64')}`;

function signer(corps: string, o: { id?: string; t?: number; secret?: string } = {}) {
  const id = o.id ?? 'msg_1';
  const t = String(o.t ?? Math.floor(Date.now() / 1000));
  const cle = Buffer.from((o.secret ?? SECRET_RESEND).slice('whsec_'.length), 'base64');
  const sig = createHmac('sha256', cle).update(`${id}.${t}.${corps}`).digest('base64');
  return { 'svix-id': id, 'svix-timestamp': t, 'svix-signature': `v1,${sig}`, 'content-type': 'application/json' };
}

function monterWebhook() {
  const notes: string[] = [];
  const desinscrits: string[] = [];
  const retoursInscription: string[] = [];
  const server = buildServer({
    queue: new FakeQueue(),
    resendWebhook: {
      secret: SECRET_RESEND,
      noterEvenement: async (resendId, ev) => { notes.push(`${resendId}:${ev}`); return resendId === 're_connu' ? { identityId: IDENTITE } : null; },
      desinscrireDesCommerciaux: async (id) => { desinscrits.push(id); },
      noterRetourInscription: async (type, adresse) => { retoursInscription.push(adresse === null ? type : `${type}:${adresse}`); },
    },
  });
  return { server, notes, desinscrits, retoursInscription };
}

describe('le webhook de Resend', () => {
  it('🔴 la signature Svix : juste, fausse, d’un autre secret, périmée, ou une rotation à deux signatures', () => {
    const corps = Buffer.from('{"type":"email.opened"}');
    const maintenant = Date.parse('2026-10-14T10:00:00Z');
    const t = String(maintenant / 1000);
    const e = signer(corps.toString(), { t: maintenant / 1000 });
    expect(verifierSignatureResend(corps, { id: e['svix-id'], timestamp: t, signature: e['svix-signature'] }, SECRET_RESEND, maintenant)).toBe(true);
    expect(verifierSignatureResend(corps, { id: 'autre', timestamp: t, signature: e['svix-signature'] }, SECRET_RESEND, maintenant)).toBe(false);
    expect(verifierSignatureResend(Buffer.from('{}'), { id: e['svix-id'], timestamp: t, signature: e['svix-signature'] }, SECRET_RESEND, maintenant)).toBe(false);
    const autre = `whsec_${Buffer.from('un-autre-secret').toString('base64')}`;
    expect(verifierSignatureResend(corps, { id: e['svix-id'], timestamp: t, signature: e['svix-signature'] }, autre, maintenant)).toBe(false);
    expect(verifierSignatureResend(corps, { id: e['svix-id'], timestamp: t, signature: e['svix-signature'] }, SECRET_RESEND, maintenant + 10 * 60_000)).toBe(false);
    expect(verifierSignatureResend(corps, { id: e['svix-id'], timestamp: t, signature: `v1,AAAA ${e['svix-signature']}` }, SECRET_RESEND, maintenant)).toBe(true);
    expect(verifierSignatureResend(corps, { id: e['svix-id'], timestamp: t, signature: e['svix-signature'] }, '', maintenant)).toBe(false);
  });

  it('🔴 signature absente ou fausse : 401, le journal n’est pas touché', async () => {
    const { server, notes } = monterWebhook();
    const corps = JSON.stringify({ type: 'email.opened', created_at: '2026-10-14T10:00:00Z', data: { email_id: 're_connu' } });
    expect((await server.inject({ method: 'POST', url: '/webhooks/resend', headers: { 'content-type': 'application/json' }, payload: corps })).statusCode).toBe(401);
    const fausse = signer(corps, { secret: `whsec_${Buffer.from('pas-le-bon').toString('base64')}` });
    expect((await server.inject({ method: 'POST', url: '/webhooks/resend', headers: fausse, payload: corps })).statusCode).toBe(401);
    expect(notes).toEqual([]);
    await server.close();
  });

  it('un événement noté ; un type qu’on ne note pas, ignoré ; une plainte désinscrit des commerciaux', async () => {
    const { server, notes, desinscrits } = monterWebhook();
    const envoyer = (ev: object) => {
      const corps = JSON.stringify(ev);
      return server.inject({ method: 'POST', url: '/webhooks/resend', headers: signer(corps), payload: corps });
    };
    expect((await envoyer({ type: 'email.opened', created_at: '2026-10-14T10:00:00Z', data: { email_id: 're_connu' } })).statusCode).toBe(200);
    expect((await envoyer({ type: 'email.sent', created_at: '2026-10-14T10:00:00Z', data: { email_id: 're_connu' } })).statusCode).toBe(200);
    expect((await envoyer({ type: 'email.complained', created_at: '2026-10-14T10:00:00Z', data: { email_id: 're_connu' } })).statusCode).toBe(200);
    expect((await envoyer({ type: 'email.complained', created_at: '2026-10-14T10:00:00Z', data: { email_id: 're_inconnu' } })).statusCode).toBe(200);
    expect(notes).toEqual(['re_connu:email.opened', 're_connu:email.complained', 're_inconnu:email.complained']);
    expect(desinscrits).toEqual([IDENTITE]);
    await server.close();
  });

  it('🔴 un lien d’inscription (étiquette categorie=inscription) : ses rebonds et plaintes se comptent à part, rien au journal du produit', async () => {
    const { server, notes, desinscrits, retoursInscription } = monterWebhook();
    const envoyer = (ev: object) => {
      const corps = JSON.stringify(ev);
      return server.inject({ method: 'POST', url: '/webhooks/resend', headers: signer(corps), payload: corps });
    };
    const lien = (type: string) => ({ type, created_at: '2026-11-05T10:00:00Z', data: { email_id: 're_connu', tags: { categorie: 'inscription' } } });
    for (const type of ['email.bounced', 'email.complained', 'email.delivered', 'email.opened']) {
      expect((await envoyer(lien(type))).statusCode).toBe(200);
    }
    expect(retoursInscription).toEqual(['email.bounced', 'email.complained']);
    // L'adresse, pour l'effacer (Resend rend une liste) ; une forme inattendue ne fait pas perdre le compte.
    for (const to of [['morte@x.fr'], 'morte@x.fr', { x: 1 }]) await envoyer({ ...lien('email.bounced'), data: { ...lien('email.bounced').data, to } });
    expect(retoursInscription.slice(2)).toEqual(['email.bounced:morte@x.fr', 'email.bounced:morte@x.fr', 'email.bounced']);
    expect(notes).toEqual([]);
    expect(desinscrits).toEqual([]);
    // Un e-mail du produit étiqueté autrement, ou aux étiquettes d'une forme inattendue, reste noté comme avant.
    expect((await envoyer({ type: 'email.opened', created_at: '2026-11-05T10:00:00Z', data: { email_id: 're_connu', tags: { categorie: 'commercial' } } })).statusCode).toBe(200);
    expect((await envoyer({ type: 'email.opened', created_at: '2026-11-05T10:00:00Z', data: { email_id: 're_connu', tags: [{ name: 'categorie', value: 'inscription' }] } })).statusCode).toBe(200);
    expect(notes).toEqual(['re_connu:email.opened', 're_connu:email.opened']);
    await server.close();
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Le lien de désinscription
// ---------------------------------------------------------------------------------------------------------------

function monterDesinscription() {
  const desinscrits: Array<{ identityId: string; categorie: CategorieCoupable }> = [];
  const oubliees: string[] = [];
  const server = buildServer({
    queue: new FakeQueue(),
    desinscriptionEmails: {
      lire: (jeton) => lireJetonDesinscription(jeton, SECRET_SESSIONS),
      desinscrire: async (identityId, categorie) => { desinscrits.push({ identityId, categorie }); },
      oublierInscription: async (demandeId) => { oubliees.push(demandeId); },
    },
  });
  return { server, desinscrits, oubliees };
}

describe('le lien de désinscription', () => {
  it('🔴 le GET n’écrit rien (les messageries ouvrent les liens) ; le POST désinscrit, une catégorie, une personne', async () => {
    const { server, desinscrits } = monterDesinscription();
    const url = `/e/desinscription/${encodeURIComponent(jetonDesinscription(IDENTITE, 'transfert', SECRET_SESSIONS))}`;
    const page = await server.inject({ method: 'GET', url });
    expect(page.statusCode).toBe(200);
    expect(page.headers['content-type']).toMatch(/text\/html/);
    expect(page.body).toContain('<form method="post"');
    expect(desinscrits).toEqual([]);
    const post = await server.inject({ method: 'POST', url });
    expect(post.statusCode).toBe(200);
    expect(desinscrits).toEqual([{ identityId: IDENTITE, categorie: 'transfert' }]);
    await server.close();
  });

  it('🔴 l’envoi en un clic des messageries (formulaire `List-Unsubscribe=One-Click`) est accepté', async () => {
    const { server, desinscrits } = monterDesinscription();
    const url = `/e/desinscription/${encodeURIComponent(jetonDesinscription(IDENTITE, 'commercial', SECRET_SESSIONS))}`;
    const res = await server.inject({ method: 'POST', url, headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: 'List-Unsubscribe=One-Click' });
    expect(res.statusCode).toBe(200);
    expect(desinscrits).toEqual([{ identityId: IDENTITE, categorie: 'commercial' }]);
    await server.close();
  });

  it('🔴 la page des e-mails d’information cite les offres : la proposition du Crédit WhatsApp en est (relecture du lot C5, jaune 9)', async () => {
    // Depuis le 2026-11-09, les e-mails de la conversion sont `commercial` : qui se désinscrit depuis l'un d'eux doit lire
    // qu'il coupe aussi les offres, en français et en anglais.
    const { server } = monterDesinscription();
    const url = `/e/desinscription/${encodeURIComponent(jetonDesinscription(IDENTITE, 'commercial', SECRET_SESSIONS))}`;
    const page = (await server.inject({ method: 'GET', url })).body;
    expect(page).toContain('(bienvenue, conseils, récapitulatif, offres)');
    expect(page).toContain('(welcome, tips, weekly summary, offers)');
    await server.close();
  });

  it('🔴 la relance d’une inscription : le GET montre un bouton, le POST efface l’adresse, sans parler d’un compte qui n’existe pas', async () => {
    const { server, desinscrits, oubliees } = monterDesinscription();
    const url = `/e/desinscription/${encodeURIComponent(jetonArretRelance(IDENTITE, SECRET_SESSIONS))}`;
    const page = await server.inject({ method: 'GET', url });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('<form method="post"');
    expect(oubliees).toEqual([]);
    const post = await server.inject({ method: 'POST', url });
    expect(post.statusCode).toBe(200);
    expect(post.body).not.toContain('Mon compte');
    expect(oubliees).toEqual([IDENTITE]);
    expect(desinscrits).toEqual([]);
    // Un sujet ne se change pas dans le jeton : la signature le couvre.
    const change = jetonArretRelance(IDENTITE, SECRET_SESSIONS).replace('.inscription.', '.commercial.');
    expect((await server.inject({ method: 'POST', url: `/e/desinscription/${encodeURIComponent(change)}` })).statusCode).toBe(404);
    expect(desinscrits).toEqual([]);
    await server.close();
  });

  it('🔴 un jeton forgé ou d’un autre secret : 404, rien n’est désinscrit', async () => {
    const { server, desinscrits } = monterDesinscription();
    const forge = jetonDesinscription(IDENTITE, 'commercial', 'pas-le-secret');
    for (const code of [forge, 'n.importe.quoi', `${IDENTITE}.commercial.AAAA`]) {
      for (const method of ['GET', 'POST'] as const) {
        expect((await server.inject({ method, url: `/e/desinscription/${encodeURIComponent(code)}` })).statusCode).toBe(404);
      }
    }
    expect(desinscrits).toEqual([]);
    await server.close();
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Les préférences de « Mon compte »
// ---------------------------------------------------------------------------------------------------------------

describe('les préférences d’e-mails de la personne connectée', () => {
  const personne: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };

  it('🔴 la personne de la session dans l’espace de l’adresse : lire, changer la langue, couper puis rétablir', async () => {
    const etat = { langue: 'fr' as Langue, desinscriptions: new Set<CategorieCoupable>() };
    const demandes: string[] = [];
    const server = buildServer({
      queue: new FakeQueue(), auth: { users: personne, secret: SECRET_SESSIONS },
      emailsMoi: {
        store: {
          identiteDuCompte: async (t, u) => { demandes.push(`${t}/${u}`); return u === 'u1' ? IDENTITE : null; },
          preferences: async () => ({ langue: etat.langue, desinscriptions: [...etat.desinscriptions] }),
          poserLangue: async (_i, l) => { etat.langue = l; },
          desinscrire: async (_i, c) => { etat.desinscriptions.add(c); },
          reabonner: async (_i, c) => { etat.desinscriptions.delete(c); },
        },
        partage: { consentement: async () => null, poserConsentement: async () => {} },
      },
    });
    const jeton = await signSession({ userId: 'u1', tenantId: 't1', role: 'agent' }, SECRET_SESSIONS);
    const h = { authorization: `Bearer ${jeton}` };
    expect((await server.inject({ method: 'GET', url: '/tenants/t1/moi/emails', headers: h })).json()).toEqual({ langue: 'fr', commerciaux: true, transferts: true });
    const maj = await server.inject({ method: 'PUT', url: '/tenants/t1/moi/emails', headers: h, payload: { langue: 'es', transferts: false } });
    expect(maj.json()).toEqual({ langue: 'es', commerciaux: true, transferts: false });
    expect((await server.inject({ method: 'PUT', url: '/tenants/t1/moi/emails', headers: h, payload: { transferts: true } })).json()).toMatchObject({ transferts: true });
    expect((await server.inject({ method: 'PUT', url: '/tenants/t1/moi/emails', headers: h, payload: { langue: 'nl' } })).statusCode).toBe(400);
    expect((await server.inject({ method: 'PUT', url: '/tenants/t1/moi/emails', headers: h, payload: { identityId: 'autre' } })).statusCode).toBe(400);
    // L'espace de l'adresse doit être celui de la session : un autre espace est refusé avant toute lecture.
    expect((await server.inject({ method: 'GET', url: '/tenants/t2/moi/emails', headers: h })).statusCode).toBe(403);
    expect(demandes.every((d) => d === 't1/u1')).toBe(true);
    // L'ordre de la route, gardé quand sa règle est devenue commune avec Claude (B10, livraison 6b) : le corps d'abord
    // (un corps faux rend 400 même sans identité), l'identité ensuite.
    const sansIdentite = { authorization: `Bearer ${await signSession({ userId: 'u2', tenantId: 't1', role: 'agent' }, SECRET_SESSIONS)}` };
    expect((await server.inject({ method: 'PUT', url: '/tenants/t1/moi/emails', headers: sansIdentite, payload: { langue: 'nl' } })).statusCode).toBe(400);
    expect((await server.inject({ method: 'PUT', url: '/tenants/t1/moi/emails', headers: sansIdentite, payload: { langue: 'en' } })).statusCode).toBe(404);
    await server.close();
  });
});

describe('l’accord publicitaire de la personne connectée (pixel, lot 2)', () => {
  const personne: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };

  it('🔴 lire, accorder, retirer ; un corps invalide est refusé, un autre espace aussi, avant toute écriture', async () => {
    let depuis: Date | null = null;
    const poses: Array<{ identite: string; accord: boolean }> = [];
    const server = buildServer({
      queue: new FakeQueue(), auth: { users: personne, secret: SECRET_SESSIONS },
      emailsMoi: {
        store: {
          identiteDuCompte: async (_t, u) => (u === 'u1' ? IDENTITE : null),
          preferences: async () => null, poserLangue: async () => {}, desinscrire: async () => {}, reabonner: async () => {},
        },
        partage: {
          consentement: async () => ({ accord: depuis !== null, depuis }),
          poserConsentement: async (identite, accord) => { poses.push({ identite, accord }); depuis = accord ? new Date('2026-11-02T10:00:00Z') : null; },
        },
      },
    });
    const jeton = await signSession({ userId: 'u1', tenantId: 't1', role: 'agent' }, SECRET_SESSIONS);
    const h = { authorization: `Bearer ${jeton}` };
    const url = '/tenants/t1/moi/partage-meta';
    expect((await server.inject({ method: 'GET', url, headers: h })).json()).toEqual({ accord: false, depuis: null });
    expect((await server.inject({ method: 'PUT', url, headers: h, payload: { accord: true } })).json())
      .toEqual({ accord: true, depuis: '2026-11-02T10:00:00.000Z' });
    expect((await server.inject({ method: 'PUT', url, headers: h, payload: { accord: false } })).json()).toEqual({ accord: false, depuis: null });
    expect((await server.inject({ method: 'PUT', url, headers: h, payload: { accord: 'oui' } })).statusCode).toBe(400);
    expect((await server.inject({ method: 'PUT', url, headers: h, payload: { accord: true, identityId: 'autre' } })).statusCode).toBe(400);
    expect((await server.inject({ method: 'PUT', url: '/tenants/t2/moi/partage-meta', headers: h, payload: { accord: true } })).statusCode).toBe(403);
    expect(poses).toEqual([{ identite: IDENTITE, accord: true }, { identite: IDENTITE, accord: false }]);
    await server.close();
  });
});
