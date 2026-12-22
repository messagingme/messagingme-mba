import { describe, it, expect, vi, afterEach } from 'vitest';
import { SignJWT } from 'jose';
import { signSession } from '../src/auth/token';
import { CompteurDebitMemoire } from '../src/db/debit.memoire';
import type { CompteurDebit } from '../src/db/debit';
import type { ServerDeps } from '../src/server';
import { accesOps } from './acces-ops';
import type { FichiersDesPagesDeps } from '../src/propositions/fichiers';
import type { DevisDesPagesDeps } from '../src/propositions/generation';
import { magasinFaux } from './magasin-objets-faux';
import { CODE_EQUIPE, monterPropositions, reglagesInventes } from './propositions-fausses';

/**
 * LA PAGE DU CLIENT, VUE DE L'API : l'ouvrir avec son mot de passe, puis la relire avec le jeton reçu.
 * 🔴 Ces deux routes sont publiques. Une adresse devinée ne doit rien apprendre : ni qu'une entreprise est notre prospect,
 * ni qu'une page se prépare.
 */
afterEach(() => { vi.restoreAllMocks(); });

const acces = accesOps();
const CLIENT = '203.0.113.7';

async function monter(autres: Partial<ServerDeps> = {}, devis: Partial<DevisDesPagesDeps> = {}, fichiers: Partial<FichiersDesPagesDeps> = {}) {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const m = monterPropositions(acces.auth, autres, devis, fichiers);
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
  /** Une page en ligne, déjà ouverte par son client : son jeton, et de quoi parler à ses routes. */
  const ouverte = async (nom = 'exemple') => {
    const { id, motDePasse } = await creer(nom, true);
    const { jeton } = (await ouvrir(nom, motDePasse)).json() as { jeton: string };
    const entetes = (ip: string) => ({ 'cf-connecting-ip': ip, authorization: `Bearer ${jeton}` });
    const generer = (corps: object = {}, ip = CLIENT) => m.server.inject({
      method: 'POST', url: `/propositions/${nom}/devis`, headers: entetes(ip), payload: { codeEquipe: CODE_EQUIPE, hypotheses: {}, ...corps },
    });
    const telecharger = (ip = CLIENT) => m.server.inject({ method: 'GET', url: `/propositions/${nom}/devis.pdf`, headers: entetes(ip) });
    return { id, motDePasse, jeton, generer, telecharger };
  };
  return { ...m, creer, ouvrir, relire, ouverte };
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
      nom: 'exemple-fils', entreprise: 'Exemple & Fils <test>', version: 2, reglages: reglagesInventes(), hypotheses: {}, devis: null, logo: null, documents: [],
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
    return { ...m, ...await m.ouverte() };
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

describe('le devis, depuis la page du client', () => {
  const DIX = { hypotheses: { utilisateurs: 10 } };

  it('se génère avec le code de l’équipe, et la page le montre à qui l’ouvre ensuite', async () => {
    const m = await monter();
    const { generer, motDePasse } = await m.ouverte();
    const res = await generer(DIX);
    expect([res.statusCode, res.headers['cache-control']]).toEqual([200, 'no-store']);
    const montantMicroEur = m.pennylane.montant(m.pennylane.devis[0]!) * 1e6;
    expect(res.json().page).toMatchObject({ hypotheses: { utilisateurs: 10 }, devis: { numero: 'D-2027-001', montantMicroEur, ecritLe: '2027-01-15T09:00:00.000Z', aJour: true } });
    // Rien de la comptabilité que son client n'a pas à voir : ni l'identifiant, ni l'état.
    expect(Object.keys(res.json().page.devis).sort()).toEqual(['aJour', 'ecritLe', 'montantMicroEur', 'numero']);
    expect((await m.ouvrir('exemple', motDePasse)).json().page).toEqual(res.json().page);
    await m.server.close();
  });

  it('🔴 un mauvais code : 403 et non 401, et rien n’est demandé à la comptabilité', async () => {
    const m = await monter();
    const { generer } = await m.ouverte();
    for (const codeEquipe of ['', 'Code-Invent', 'exemple']) {
      const res = await generer({ codeEquipe });
      expect([res.statusCode, res.json().code]).toEqual([403, 'code_equipe']);
    }
    expect(m.pennylane.appels).toEqual([]);
    await m.server.close();
  });

  it('🔴 le code seul ne suffit pas : sans le jeton de CETTE page, le même refus que partout', async () => {
    const m = await monter();
    const { jeton } = await m.ouverte('autre');
    await m.creer('exemple', true);
    for (const [method, chemin] of [['POST', 'devis'], ['GET', 'devis.pdf']] as const) {
      for (const headers of [{}, { authorization: 'Bearer x' }, { authorization: `Bearer ${jeton}` }]) {
        const res = await m.server.inject({ method, url: `/propositions/exemple/${chemin}`, headers, ...(method === 'POST' ? { payload: { codeEquipe: CODE_EQUIPE, hypotheses: {} } } : {}) });
        expect([res.statusCode, res.json()]).toEqual([401, { error: 'Mot de passe incorrect, ou page inexistante.' }]);
      }
    }
    expect(m.pennylane.appels).toEqual([]);
    await m.server.close();
  });

  it.each([
    ['un montant', { prixMensuelMicroEur: 1 }], ['un total', { totalMicroEur: 1 }], ['un prix dans un cas', { cas: { promo: { prixMicroEur: 1 } } }],
    ['un nombre en texte', { utilisateurs: '10' }], ['un nombre infini', { utilisateurs: 1e999 }], ['autre chose', 'x'],
  ])('🔴 des hypothèses qui portent %s sont refusées', async (_quoi, hypotheses) => {
    const m = await monter();
    const { generer } = await m.ouverte();
    expect((await generer({ hypotheses })).statusCode).toBe(400);
    expect(m.pennylane.appels).toEqual([]);
    await m.server.close();
  });

  it('🔴 vingt essais par quart d’heure et par réseau, comptés avant de comparer ; le réseau d’à côté continue', async () => {
    const m = await monter();
    const { generer } = await m.ouverte();
    for (let i = 0; i < 20; i += 1) expect((await generer({ codeEquipe: `faux-${i}` })).statusCode).toBe(403);
    const res = await generer();
    expect([res.statusCode, Number(res.headers['retry-after']) > 0]).toEqual([429, true]);
    expect(m.pennylane.appels).toEqual([]);
    expect((await generer({}, '198.51.100.9')).statusCode).toBe(200);
    await m.server.close();
  });

  it('une comptabilité pas encore réglée se dit, au lieu d’accuser le code', async () => {
    const m = await monter({}, { comptabilite: null });
    const { generer } = await m.ouverte();
    expect([(await generer()).statusCode, (await generer()).json().code]).toEqual([503, 'pas_configure']);
    await m.server.close();
  });

  it('chaque empêchement a sa phrase, et aucune ne montre une erreur technique', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const m = await monter({}, { annuaire: async () => null });
    const { generer } = await m.ouverte();
    const introuvable = await generer();
    expect([introuvable.statusCode, introuvable.json().code]).toEqual([422, 'siren_introuvable']);
    m.pennylane.client({ reg_no: '732829320' });
    await generer();
    m.pennylane.devis[0]!.statut = 'accepted';
    const ferme = await generer();
    expect([ferme.statusCode, ferme.json()]).toEqual([409, { error: 'Ce devis est accepté : il ne change plus.', code: 'ferme' }]);
    m.pennylane.panne = { geste: 'GET /quotes/:id', statut: 500 };
    const panne = await generer();
    expect([panne.statusCode, panne.json().code]).toEqual([502, 'panne']);
    expect(panne.body).not.toMatch(/quotes|simul/i);
    await m.server.close();
  });

  it('le PDF se télécharge avec le jeton de la page, à son numéro', async () => {
    const m = await monter();
    const { generer, telecharger } = await m.ouverte();
    expect([(await telecharger()).statusCode, (await telecharger()).json().code]).toEqual([404, 'aucun']);
    await generer();
    const res = await telecharger();
    expect([res.statusCode, res.headers['content-type'], res.headers['content-disposition'], res.headers['cache-control']])
      .toEqual([200, 'application/pdf', 'attachment; filename="Devis-D-2027-001.pdf"', 'no-store']);
    expect(res.body).toMatch(/^%PDF-/);
    await m.server.close();
  });

  it('🔴 un prix changé que le devis n’a pas suivi : plus de PDF, et la page le dit', async () => {
    const m = await monter();
    const { id, generer, telecharger, jeton } = await m.ouverte();
    await generer();
    m.store.pages.get(id)!.devisAJour = false;
    expect([(await telecharger()).statusCode, (await telecharger()).json().code]).toEqual([409, 'pas_a_jour']);
    expect((await m.relire('exemple', jeton)).json().page.devis.aJour).toBe(false);
    await m.server.close();
  });
});

describe('le logo et les documents RSSI, sur la page du client', () => {
  const PDF = Buffer.from('%PDF-1.7 politique'), PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
  const montee = async () => {
    const m = await monter();
    const p = await m.ouverte();
    await m.propositions.fichiers.rangerLogo(p.id, { octets: PNG, type: 'image/png' });
    const ajoute = await m.propositions.fichiers.ajouterDocument({ titre: 'Politique de sécurité', groupe: 'Politiques' }, PDF, 'a@b.fr');
    if (ajoute.issue !== 'ok') throw new Error(ajoute.issue);
    const lire = (chemin: string, jeton: string | null = p.jeton, ip = CLIENT) => m.server.inject({
      method: 'GET', url: `/propositions/exemple/${chemin}`, headers: { 'cf-connecting-ip': ip, ...(jeton === null ? {} : { authorization: `Bearer ${jeton}` }) },
    });
    return { ...m, ...p, idDocument: ajoute.document.id, lire, page: async () => (await m.relire('exemple', p.jeton)).json().page };
  };

  it('la page les annonce, et ils se lisent avec son jeton', async () => {
    const { page, lire, idDocument, store, id, server } = await montee();
    const p = await page();
    expect(p.documents).toEqual([{ id: idDocument, titre: 'Politique de sécurité', groupe: 'Politiques' }]);
    expect(p.logo).toEqual(expect.any(String));
    expect(JSON.stringify(p)).not.toContain(store.pages.get(id)!.logo!.cle);
    const [logo, document] = [await lire('logo'), await lire(`documents/${idDocument}`)];
    expect([logo.statusCode, logo.headers['content-type'], logo.rawPayload]).toEqual([200, 'image/png', PNG]);
    expect([document.statusCode, document.headers['content-type'], document.headers['cache-control'], document.rawPayload]).toEqual([200, 'application/pdf', 'no-store', PDF]);
    // En flux, donc avec sa taille : sans elle, un navigateur ne dirait pas où en est le téléchargement, ni qu'il s'est coupé.
    expect(document.headers['content-length']).toBe(String(PDF.length));
    await server.close();
  });

  it('🔴 case décochée : la page n’en montre aucun, et aucun ne se télécharge en gardant son adresse', async () => {
    const { page, lire, idDocument, store, id, server } = await montee();
    store.pages.get(id)!.reglages.documentsRssi = false;
    expect((await page()).documents).toEqual([]);
    expect((await lire(`documents/${idDocument}`)).statusCode).toBe(404);
    await server.close();
  });

  it('🔴 sans le jeton de la page, ni logo ni document : le même refus que partout', async () => {
    const { lire, idDocument, server } = await montee();
    for (const chemin of ['logo', `documents/${idDocument}`]) {
      for (const jeton of [null, 'x', await acces.jeton(server)]) {
        const res = await lire(chemin, jeton);
        expect([res.statusCode, res.json()]).toEqual([401, { error: 'Mot de passe incorrect, ou page inexistante.' }]);
      }
    }
    await server.close();
  });

  it('un document inconnu, un logo absent : 404 ; un stockage muet : 502, sans erreur technique', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { lire, idDocument, propositions, objets, id, server } = await montee();
    expect((await lire('documents/x')).statusCode).toBe(404);
    objets.clear();
    expect((await lire(`documents/${idDocument}`)).statusCode).toBe(404);
    await propositions.fichiers.rangerLogo(id, null);
    expect((await lire('logo')).statusCode).toBe(404);
    await server.close();

    const casse = await monter({}, {}, { objets: magasinFaux((op) => op === 'lire').magasin });
    const p = await casse.ouverte();
    await casse.propositions.fichiers.rangerLogo(p.id, { octets: PNG, type: 'image/png' });
    const res = await casse.server.inject({ method: 'GET', url: '/propositions/exemple/logo', headers: { authorization: `Bearer ${p.jeton}` } });
    expect([res.statusCode, res.body.includes('magasin')]).toEqual([502, false]);
    await casse.server.close();
  });

  it('deux cents documents par quart d’heure et par réseau : une réunion entière les lit, une boucle s’arrête', async () => {
    const { lire, idDocument, server } = await montee();
    for (let i = 0; i < 200; i += 1) expect((await lire(`documents/${idDocument}`)).statusCode).toBe(200);
    expect((await lire(`documents/${idDocument}`)).statusCode).toBe(429);
    expect((await lire(`documents/${idDocument}`, undefined, '198.51.100.9')).statusCode).toBe(200);
    await server.close();
  });
});

describe('ce que rien ne tenait encore', () => {
  it('relire la page sans se soucier de la casse de l’adresse, avec ce que le client avait réglé', async () => {
    const m = await monter();
    const { generer, jeton } = await m.ouverte();
    await generer({ hypotheses: { heuresCsm: 6 } });
    const res = await m.relire('EXEMPLE', jeton);
    expect([res.statusCode, res.json().page.hypotheses]).toEqual([200, { heuresCsm: 6 }]);
    await m.server.close();
  });

  it('un corps trop gros s’arrête avant d’être lu', async () => {
    const m = await monter();
    expect((await m.ouvrir('exemple', 'x'.repeat(5000))).statusCode).toBe(413);
    await m.server.close();
  });

  it('🔴 un mot de passe rangé illisible répond comme un mauvais, et se journalise : une erreur 500 dirait que la page existe', async () => {
    const erreurs = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const m = await monter();
    const { id, motDePasse } = await m.creer('exemple', true);
    m.store.pages.get(id)!.motDePasseChiffre = 'illisible';
    const res = await m.ouvrir('exemple', motDePasse);
    expect([res.statusCode, res.json()]).toEqual([401, { error: 'Mot de passe incorrect, ou page inexistante.' }]);
    expect(JSON.stringify(erreurs.mock.calls)).toContain('proposition_mot_de_passe_illisible');
    await m.server.close();
  });

  it('🔴 trois cents mots de passe ratés sur une page, tous réseaux confondus : une alerte, une seule, sans fermer la page au client', async () => {
    const alertes: string[] = [];
    const m = await monter({}, {});
    m.publiques.alerter = (texte) => { alertes.push(texte); };
    const { motDePasse } = await m.creer('exemple', true);
    for (let i = 0; i < 305; i += 1) await m.ouvrir('exemple', 'faux', `198.51.${Math.floor(i / 20)}.7`);
    expect(alertes).toHaveLength(1);
    expect(alertes[0]).toContain('/devis/exemple');
    expect((await m.ouvrir('exemple', motDePasse)).statusCode).toBe(200);
    await m.server.close();
  });
});
