import { describe, it, expect, vi, afterEach } from 'vitest';
import { SignJWT } from 'jose';
import { signSession } from '../src/auth/token';
import { CompteurDebitMemoire } from '../src/db/debit.memoire';
import type { CompteurDebit } from '../src/db/debit';
import type { ServerDeps } from '../src/server';
import { accesOps } from './acces-ops';
import { monterPropositions, reglagesInventes } from './propositions-fausses';

/**
 * LA PAGE DU CLIENT, VUE DE L'API : l'ouvrir avec son mot de passe, puis la relire avec le jeton reçu.
 * 🔴 Ces deux routes sont publiques. Une adresse devinée ne doit rien apprendre : ni qu'une entreprise est notre prospect,
 * ni qu'une page se prépare.
 */
afterEach(() => { vi.restoreAllMocks(); });

const acces = accesOps();
const CLIENT = '203.0.113.7';

async function monter(autres: Partial<ServerDeps> = {}) {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const m = monterPropositions(acces.auth, autres);
  const creer = async (nom: string, enLigne: boolean) => {
    const cree = await m.propositions.creer({ entreprise: 'Exemple & Fils <test>', nom, siren: '732829320', site: null }, null, 'a@b.fr');
    if (cree.issue !== 'ok') throw new Error(cree.issue);
    const { id } = cree.page;
    m.store.pages.get(id)!.reglages = reglagesInventes();
    if (!enLigne) return { id, motDePasse: '' };
    const publiee = await m.propositions.mettreEnLigne(id, 1, 'a@b.fr');
    if (publiee.issue !== 'ok') throw new Error(publiee.issue);
    return { id, motDePasse: publiee.motDePasse };
  };
  const ouvrir = (nom: string, motDePasse: unknown, ip = CLIENT) => m.server.inject({
    method: 'POST', url: `/propositions/${encodeURIComponent(nom)}/ouvrir`, headers: { 'cf-connecting-ip': ip }, payload: { motDePasse } as object,
  });
  const relire = (nom: string, jeton: string) => m.server.inject({
    method: 'GET', url: `/propositions/${encodeURIComponent(nom)}`,
    headers: { 'cf-connecting-ip': CLIENT, ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
  });
  return { ...m, creer, ouvrir, relire };
}

describe('ouvrir une page', () => {
  it('le bon mot de passe rend un jeton et la page, sans rien de l’exploitation', async () => {
    const { creer, ouvrir, server } = await monter();
    const { motDePasse } = await creer('exemple-fils', true);
    const res = await ouvrir('exemple-fils', motDePasse);
    expect([res.statusCode, res.headers['cache-control']]).toEqual([200, 'no-store']);
    const corps = res.json();
    expect(Object.keys(corps).sort()).toEqual(['jeton', 'page']);
    expect(corps.page).toEqual({
      nom: 'exemple-fils', entreprise: 'Exemple & Fils <test>', version: 2, reglages: reglagesInventes(), hypotheses: {},
    });
    expect(res.body).not.toContain('a@b.fr');
    expect(res.body).not.toContain('732829320');
    await server.close();
  });

  it('ni la casse ni les tirets du mot de passe ne comptent, ni la casse de l’adresse', async () => {
    const { creer, ouvrir, server } = await monter();
    const { motDePasse } = await creer('exemple-fils', true);
    expect((await ouvrir('Exemple-FILS', motDePasse.toLowerCase().replaceAll('-', ' '))).statusCode).toBe(200);
    await server.close();
  });

  it('🔴 adresse inconnue, brouillon, page archivée, mot de passe faux : la même réponse, au même travail', async () => {
    const { creer, ouvrir, propositions, store, compte, server } = await monter();
    const enLigne = await creer('en-ligne', true);
    await creer('brouillon', false);
    const archivee = await creer('archivee', true);
    await propositions.archiver(archivee.id, 'a@b.fr');
    // Le leurre se chiffre au premier essai : on le laisse naître avant de compter.
    await ouvrir('premier-essai', 'x');
    const lectures = vi.spyOn(store, 'accesDe');
    const pages = vi.spyOn(store, 'lire');
    const vues = [];
    for (const [nom, motDePasse] of [
      ['inconnue', enLigne.motDePasse], ['brouillon', 'Brouillon-0000-0000'], ['archivee', archivee.motDePasse],
      ['en-ligne', 'En-Ligne-0000-000x'], ['PAS une adresse !', 'x'], ['__proto__', 'x'],
    ] as const) {
      const avant = { dechiffrements: compte.dechiffrements, lectures: lectures.mock.calls.length };
      const res = await ouvrir(nom, motDePasse);
      const { date: _date, ...entetes } = res.headers;
      vues.push({
        statut: res.statusCode, corps: res.body, entetes,
        dechiffrements: compte.dechiffrements - avant.dechiffrements, lectures: lectures.mock.calls.length - avant.lectures,
      });
    }
    expect(vues[0]).toMatchObject({ statut: 401, dechiffrements: 1, lectures: 1 });
    expect(JSON.parse(vues[0]!.corps)).toEqual({ error: 'Mot de passe incorrect, ou page inexistante.' });
    for (const v of vues) expect(v).toEqual(vues[0]);
    expect(pages).not.toHaveBeenCalled();
    await server.close();
  });

  it.each([[{}], [{ motDePasse: 12 }], [{ motDePasse: 'x'.repeat(201) }], [{ motDePasse: 'x', nom: 'y' }], [[]]])(
    'un corps mal formé (%j) : 400', async (corps) => {
      const { server } = await monter();
      const res = await server.inject({ method: 'POST', url: '/propositions/x1/ouvrir', payload: corps });
      expect(res.statusCode).toBe(400);
      await server.close();
    });
});

describe('les essais', () => {
  it('🔴 quinze personnes d’une même réunion entrent, avec leurs fautes de frappe ; au trente et unième essai, non', async () => {
    const { creer, ouvrir, server } = await monter();
    const { motDePasse } = await creer('exemple', true);
    for (let i = 0; i < 15; i += 1) {
      expect((await ouvrir('exemple', 'faute de frappe')).statusCode).toBe(401);
      expect((await ouvrir('exemple', motDePasse)).statusCode).toBe(200);
    }
    const refus = await ouvrir('exemple', motDePasse);
    expect(refus.statusCode).toBe(429);
    expect(Number(refus.headers['retry-after'])).toBeGreaterThan(0);
    // Un autre réseau n'y est pour rien, ni une autre page.
    expect((await ouvrir('exemple', motDePasse, '198.51.100.4')).statusCode).toBe(200);
    expect((await ouvrir('autre', 'x')).statusCode).toBe(401);
    await server.close();
  });

  it('🔴 une adresse inconnue se ferme au même essai qu’une vraie : le plafond ne révèle rien', async () => {
    const { ouvrir, server } = await monter();
    const statuts = [];
    for (let i = 0; i < 31; i += 1) statuts.push((await ouvrir(i % 2 ? 'INCONNUE' : 'inconnue', 'x')).statusCode);
    expect(statuts.indexOf(429)).toBe(30);
    await server.close();
  });

  it('relire la page ne compte pas comme un essai', async () => {
    const { creer, ouvrir, relire, server } = await monter();
    const { motDePasse } = await creer('exemple', true);
    const { jeton } = (await ouvrir('exemple', motDePasse)).json();
    for (let i = 0; i < 60; i += 1) expect((await relire('exemple', jeton)).statusCode).toBe(200);
    expect((await ouvrir('exemple', motDePasse)).statusCode).toBe(200);
    await server.close();
  });

  it('🔴 le compteur ne garde ni l’adresse IP ni le nom tapé', async () => {
    const cles: string[] = [];
    const memoire = new CompteurDebitMemoire();
    const debit: CompteurDebit = {
      compter: (c) => { cles.push(...c.map((x) => x.cle)); return memoire.compter(c); },
      lister: (p, d) => memoire.lister(p, d),
    };
    const { ouvrir, server } = await monter({ debit });
    await ouvrir('prospect-secret', 'x');
    expect(cles.length).toBeGreaterThan(0);
    expect(cles.join(' ')).not.toMatch(/prospect|secret|203\.0/);
    await server.close();
  });

  it('🔴 le compteur en panne referme la porte : aucun essai de plus', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const panne = async (): Promise<never> => { throw new Error('base muette'); };
    const { creer, ouvrir, server } = await monter({ debit: { compter: panne, lister: panne } });
    const { motDePasse } = await creer('exemple', true);
    expect((await ouvrir('exemple', motDePasse)).statusCode).toBe(429);
    await server.close();
  });
});

describe('le jeton d’une page', () => {
  const ouverte = async () => {
    const m = await monter();
    const { id, motDePasse } = await m.creer('exemple', true);
    const { jeton } = (await m.ouvrir('exemple', motDePasse)).json() as { jeton: string };
    return { ...m, id, motDePasse, jeton };
  };

  it('relit la page, prix du moment compris', async () => {
    const { relire, store, id, jeton, server } = await ouverte();
    store.pages.get(id)!.reglages.licence.prixMensuelMicroEur = 300_000_000;
    const res = await relire('exemple', jeton);
    expect([res.statusCode, res.headers['cache-control']]).toEqual([200, 'no-store']);
    expect(res.json().page.reglages.licence.prixMensuelMicroEur).toBe(300_000_000);
    await server.close();
  });

  it('🔴 n’ouvre ni une autre page, ni `/ops`, ni un espace', async () => {
    const { relire, creer, jeton, server } = await ouverte();
    await creer('autre', true);
    expect((await relire('autre', jeton)).statusCode).toBe(401);
    for (const url of ['/ops/propositions', '/auth/mfa/moi']) {
      expect((await server.inject({ method: 'GET', url, headers: { authorization: `Bearer ${jeton}` } })).statusCode, url).toBe(401);
    }
    await server.close();
  });

  it('🔴 aucun autre jeton n’ouvre la page : session d’espace, session d’exploitation, jeton forgé, rien', async () => {
    const { relire, id, server } = await ouverte();
    const forge = await new SignJWT({ kind: 'proposition', page: id, empreinte: 'x' })
      .setProtectedHeader({ alg: 'HS256' }).setExpirationTime('1h').sign(new TextEncoder().encode('un autre secret, de longueur suffisante'));
    const espace = await signSession({ userId: 'u1', tenantId: 't1', role: 'admin' }, acces.auth.secret);
    for (const jeton of ['', 'x', forge, espace, await acces.jeton(server)]) {
      const res = await relire('exemple', jeton);
      expect([res.statusCode, res.json()]).toEqual([401, { error: 'Mot de passe incorrect, ou page inexistante.' }]);
    }
    await server.close();
  });

  it('🔴 changer le mot de passe le coupe aussitôt, comme archiver la page', async () => {
    const { relire, ouvrir, propositions, id, motDePasse, jeton, server } = await ouverte();
    const nouveau = await propositions.changerMotDePasse(id, 'a@b.fr');
    expect((await relire('exemple', jeton)).statusCode).toBe(401);
    expect((await ouvrir('exemple', motDePasse)).statusCode).toBe(401);
    const second = (await ouvrir('exemple', nouveau)).json() as { jeton: string };
    expect((await relire('exemple', second.jeton)).statusCode).toBe(200);
    await propositions.archiver(id, 'a@b.fr');
    expect((await relire('exemple', second.jeton)).statusCode).toBe(401);
    await server.close();
  });

  it('🔴 le jeton se lit : il ne porte rien qui permette de retrouver le mot de passe hors ligne', async () => {
    const { jeton, motDePasse, store, id, server } = await ouverte();
    const { createHash } = await import('node:crypto');
    const porte = JSON.parse(Buffer.from(jeton.split('.')[1]!, 'base64url').toString('utf8')) as Record<string, unknown>;
    expect(Object.keys(porte).sort()).toEqual(['empreinte', 'exp', 'iat', 'kind', 'page']);
    // L'empreinte est celle du texte CHIFFRÉ, qui ne sort jamais : celle du mot de passe se casserait en cent millions d'essais.
    for (const clair of [motDePasse, motDePasse.toLowerCase().replaceAll('-', '')]) {
      expect(createHash('sha256').update(clair).digest('hex')).not.toContain(String(porte.empreinte));
    }
    expect(JSON.stringify(porte)).not.toContain(store.pages.get(id)!.motDePasseChiffre!);
    await server.close();
  });
});
