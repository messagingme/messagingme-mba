import { describe, it, expect, beforeAll, vi, afterEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import { signSession } from '../src/auth/token';
import { accesOps, ADRESSE_OPS } from './acces-ops';
import type { FichiersDesPagesDeps } from '../src/propositions/fichiers';
import { magasinFaux } from './magasin-objets-faux';
import { monterPropositions, reglagesInventes } from './propositions-fausses';

/**
 * LES PAGES DE PROPOSITION DANS `/ops` : ce que l'équipe crée, règle, met en ligne et retire. Montées sur le vrai serveur,
 * derrière la vraie garde d'exploitation.
 */
afterEach(() => { vi.restoreAllMocks(); });

const acces = accesOps();
let ops: Record<string, string> = {};
beforeAll(async () => {
  const { server } = monterPropositions(acces.auth);
  ops = await acces.entetes(server);
  await server.close();
});

const IDENTITE = { entreprise: 'Exemple & Fils', nom: 'exemple-fils', siren: '732829320', site: null };

/** Le serveur, et de quoi parler à `/ops/propositions` avec la session d'exploitation. */
function monter(fichiers: Partial<FichiersDesPagesDeps> = {}) {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const m = monterPropositions(acces.auth, {}, {}, fichiers);
  const envoyer = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', chemin = '', payload?: object) =>
    m.server.inject({ method, url: `/ops/propositions${chemin}`, headers: ops, ...(payload ? { payload } : {}) });
  const appeler = async (...demande: Parameters<typeof envoyer>) => {
    const res = await envoyer(...demande);
    return { statut: res.statusCode, corps: res.json(), entetes: res.headers };
  };
  /** Un fichier, tel que la console le reçoit. */
  const lire = async (chemin: string) => {
    const res = await envoyer('GET', chemin);
    return { statut: res.statusCode, type: res.headers['content-type'], cache: res.headers['cache-control'], octets: res.rawPayload };
  };
  /** Une page complète, encore en brouillon. */
  const brouillon = async (identite: object = {}) => {
    const { corps } = await appeler('POST', '', { ...IDENTITE, ...identite, depuis: null });
    const { id, version } = corps.page as { id: string; version: number };
    const enregistre = await appeler('PUT', `/${id}`, { ...IDENTITE, ...identite, version, reglages: reglagesInventes() });
    return enregistre.corps.page as { id: string; version: number; nom: string };
  };
  const enLigne = async (identite: object = {}) => {
    const p = await brouillon(identite);
    const { corps } = await appeler('POST', `/${p.id}/mise-en-ligne`, { version: p.version });
    return { ...(corps.page as { id: string; version: number; nom: string }), motDePasse: corps.motDePasse as string };
  };
  return { ...m, appeler, lire, brouillon, enLigne };
}

describe('qui entre', () => {
  const ROUTES = [
    ['GET', ''], ['POST', ''], ['GET', '/x'], ['PUT', '/x'], ['POST', '/x/mise-en-ligne'], ['POST', '/x/archive'],
    ['GET', '/x/mot-de-passe'], ['POST', '/x/mot-de-passe'], ['POST', '/x/devis'],
    ['GET', '/x/logo'], ['POST', '/x/logo'], ['PUT', '/x/logo'], ['DELETE', '/x/logo'],
    ['GET', '/documents'], ['POST', '/documents'], ['PUT', '/documents/x'], ['DELETE', '/documents/x'], ['GET', '/documents/x/pdf'],
  ] as const;
  it('🔴 sans session d’exploitation, ou avec celle d’un admin d’espace : 401 sur chaque route', async () => {
    const { server } = monter();
    const espace = await signSession({ userId: 'u1', tenantId: 't1', role: 'admin' }, acces.auth.secret);
    for (const [method, chemin] of ROUTES) {
      for (const headers of [{}, { authorization: `Bearer ${espace}` }]) {
        const res = await server.inject({ method, url: `/ops/propositions${chemin}`, headers });
        expect(res.statusCode, `${method} ${chemin}`).toBe(401);
      }
    }
    await server.close();
  });
});

describe('créer une page', () => {
  it('🔴 sans session, un gros envoi se refuse avant d’être lu', async () => {
    const { server } = monter();
    const id = randomUUID();
    const lourd = JSON.stringify({ fichier: 'x'.repeat(15 * 1024 * 1024) });
    for (const [method, url] of [['PUT', `/ops/propositions/${id}/logo`], ['POST', '/ops/propositions/documents'], ['PUT', `/ops/propositions/documents/${id}`]] as const) {
      // Plus lourd que la limite de la route : lu avant la garde, il rendrait 413.
      const r = await server.inject({ method, url, headers: { 'content-type': 'application/json' }, payload: lourd });
      expect([url, r.statusCode]).toEqual([url, 401]);
    }
    await server.close();
  });

  it('« de zéro » : un brouillon signé de son auteur, avec les textes habituels et rien de chiffré par nous', async () => {
    const { appeler, server } = monter();
    const { statut, corps } = await appeler('POST', '', { ...IDENTITE, depuis: null });
    expect(statut).toBe(201);
    expect(corps.page).toMatchObject({
      ...IDENTITE, statut: 'brouillon', version: 1, aUnMotDePasse: false, creePar: ADRESSE_OPS, modifiePar: ADRESSE_OPS,
    });
    expect(corps.page.reglages.licence.prixMensuelMicroEur).toBeNull();
    expect(corps.page.reglages.miseEnPlace.cartes.length).toBeGreaterThan(0);
    await server.close();
  });

  it('🔴 depuis une page : ses réglages, et RIEN d’autre d’elle', async () => {
    const { appeler, enLigne, store, server } = monter();
    const source = await enLigne({ site: 'https://exemple.fr' });
    // Le client de la source avait bougé quelque chose : cela ne regarde que lui.
    store.pages.get(source.id)!.hypotheses = { utilisateurs: 9 };
    const { statut, corps } = await appeler('POST', '', { entreprise: 'Autre SA', nom: 'autre', siren: null, site: null, depuis: source.id });
    expect(statut).toBe(201);
    expect(corps.page.reglages).toEqual(reglagesInventes());
    expect(corps.page).toMatchObject({ entreprise: 'Autre SA', nom: 'autre', siren: null, site: null, statut: 'brouillon', version: 1, aUnMotDePasse: false });
    expect(store.pages.get(corps.page.id)).toMatchObject({ hypotheses: null, motDePasseChiffre: null });
    await server.close();
  });

  it('🔴 reprendre une page dont le départ est passé la fait partir du mois prochain', async () => {
    const { appeler, brouillon, store, server } = monter();
    const source = await brouillon();
    store.pages.get(source.id)!.reglages.calendrier.debut = '2020-02';
    const { corps } = await appeler('POST', '', { entreprise: 'Autre SA', nom: 'autre', siren: null, site: null, depuis: source.id });
    // L'horloge des tests est au 15 janvier 2027.
    expect(corps.page.reglages.calendrier).toEqual({ dureeTotale: 6, miseEnPlace: 3, debut: '2027-02' });
    await server.close();
  });

  it('🔴 les textes repris qui nomment l’ancien client nomment le nouveau', async () => {
    const { appeler, brouillon, store, server } = monter();
    const source = await brouillon();
    const { reglages } = store.pages.get(source.id)!;
    reglages.miseEnPlace.cartes[0]!.points = ['Atelier chez EXEMPLE  & fils, avec les équipes Exemple & Filsdorf', 'Copil chez {entreprise}'];
    reglages.miseEnPlace.cartes[0]!.titre = 'Cadrage Exemple & Fils';
    reglages.miseEnPlace.options[0]!.nom = 'Renfort Exemple & Fils';
    Object.assign(reglages.cas[0]!, { nom: 'Promos Exemple & Fils', description: 'Les clients d’Exemple & Fils.', destinataires: 'clients Exemple & Fils' });
    const { corps } = await appeler('POST', '', { entreprise: 'Autre $& SA', nom: 'autre', siren: null, site: null, depuis: source.id });
    const { miseEnPlace, cas } = corps.page.reglages;
    expect(miseEnPlace.cartes[0]).toEqual({
      titre: 'Cadrage {entreprise}', points: ['Atelier chez {entreprise}, avec les équipes Exemple & Filsdorf', 'Copil chez {entreprise}'],
    });
    expect(miseEnPlace.options[0].nom).toBe('Renfort {entreprise}');
    expect(cas[0]).toMatchObject({ nom: 'Promos {entreprise}', description: 'Les clients d’{entreprise}.', destinataires: 'clients {entreprise}' });
    await server.close();
  });

  it.each([['droite', "Pain d'Épi", 'Pain d’Épi'], ['courbe', 'Pain d’Épi', "Pain d'Épi"]])(
    '🔴 une entreprise saisie avec une apostrophe %s est reconnue là où un texte la cite avec l’autre', async (_quoi, saisie, citee) => {
      const { appeler, brouillon, store, server } = monter();
      const source = await brouillon({ entreprise: saisie });
      store.pages.get(source.id)!.reglages.miseEnPlace.cartes[0]!.points = [`Atelier chez ${citee}`];
      const { corps } = await appeler('POST', '', { entreprise: 'Autre SA', nom: 'autre', siren: null, site: null, depuis: source.id });
      expect(corps.page.reglages.miseEnPlace.cartes[0].points).toEqual(['Atelier chez {entreprise}']);
      await server.close();
    });

  it('une page source inconnue : 404, et rien n’est créé', async () => {
    const { appeler, store, server } = monter();
    for (const depuis of [randomUUID(), 'x']) {
      expect((await appeler('POST', '', { ...IDENTITE, depuis })).statut, depuis).toBe(depuis === 'x' ? 400 : 404);
    }
    expect(store.pages.size).toBe(0);
    await server.close();
  });

  it('🔴 une adresse déjà prise, même par une page archivée : 409, et la phrase le dit', async () => {
    const { appeler, enLigne, server } = monter();
    const p = await enLigne();
    await appeler('POST', `/${p.id}/archive`);
    const { statut, corps } = await appeler('POST', '', { ...IDENTITE, depuis: null });
    expect(statut).toBe(409);
    expect(corps.error).toContain('adresse');
    await server.close();
  });

  it.each([
    ['une adresse avec une majuscule', { nom: 'Exemple' }], ['un SIREN faux', { siren: '732829321' }], ['une clé inconnue', { statut: 'en_ligne' }],
  ])('refuse %s : 400', async (_quoi, corps) => {
    const { appeler, store, server } = monter();
    expect((await appeler('POST', '', { ...IDENTITE, depuis: null, ...corps })).statut).toBe(400);
    expect(store.pages.size).toBe(0);
    await server.close();
  });
});

describe('enregistrer une page', () => {
  it('garde les réglages, monte la version, signe', async () => {
    const { appeler, brouillon, server } = monter();
    const p = await brouillon();
    const reglages = reglagesInventes();
    reglages.licence.prixMensuelMicroEur = 300_000_000;
    const { statut, corps } = await appeler('PUT', `/${p.id}`, { ...IDENTITE, entreprise: 'Exemple SA', version: p.version, reglages });
    expect(statut).toBe(200);
    expect(corps.page).toMatchObject({ entreprise: 'Exemple SA', version: p.version + 1, reglages });
    expect((await appeler('GET', `/${p.id}`)).corps.page).toEqual(corps.page);
    await server.close();
  });

  it('🔴 deux personnes sur la même page : la seconde est refusée en 409, et rien n’est écrasé', async () => {
    const { appeler, brouillon, server } = monter();
    const p = await brouillon();
    const corps = (entreprise: string) => ({ ...IDENTITE, entreprise, version: p.version, reglages: reglagesInventes() });
    expect((await appeler('PUT', `/${p.id}`, corps('Première'))).statut).toBe(200);
    const seconde = await appeler('PUT', `/${p.id}`, corps('Seconde'));
    expect([seconde.statut, seconde.corps.code]).toEqual([409, 'version']);
    expect((await appeler('GET', `/${p.id}`)).corps.page.entreprise).toBe('Première');
    await server.close();
  });

  it('un brouillon peut rester incomplet et changer d’adresse, mais pas prendre celle d’une autre page', async () => {
    const { appeler, brouillon, server } = monter();
    await brouillon({ nom: 'prise' });
    const p = await brouillon();
    const reglages = reglagesInventes();
    reglages.licence.prixMensuelMicroEur = null;
    const change = await appeler('PUT', `/${p.id}`, { ...IDENTITE, nom: 'libre', version: p.version, reglages });
    expect([change.statut, change.corps.page.nom]).toEqual([200, 'libre']);
    const conflit = await appeler('PUT', `/${p.id}`, { ...IDENTITE, nom: 'prise', version: p.version + 1, reglages });
    expect([conflit.statut, conflit.corps.code]).toEqual([409, 'adresse_prise']);
    await server.close();
  });

  it('🔴 une page EN LIGNE ne devient pas incomplète, et garde l’adresse que le client a reçue', async () => {
    const { appeler, enLigne, server } = monter();
    const p = await enLigne();
    const vide = reglagesInventes();
    vide.licence.prixMensuelMicroEur = null;
    const incomplete = await appeler('PUT', `/${p.id}`, { ...IDENTITE, siren: null, version: p.version, reglages: vide });
    expect([incomplete.statut, incomplete.corps.manques]).toEqual([422, ['le SIREN de l’entreprise', 'le prix de la licence par mois']]);
    const ailleurs = await appeler('PUT', `/${p.id}`, { ...IDENTITE, nom: 'ailleurs', version: p.version, reglages: reglagesInventes() });
    expect(ailleurs.statut).toBe(422);
    expect((await appeler('GET', `/${p.id}`)).corps.page).toMatchObject({ nom: 'exemple-fils', version: p.version });
    await server.close();
  });

  it('🔴 une page ARCHIVÉE garde son adresse : renommée pour un autre, elle s’ouvrirait avec le mot de passe du premier', async () => {
    const { appeler, enLigne, server } = monter();
    const p = await enLigne();
    const archivee = (await appeler('POST', `/${p.id}/archive`)).corps.page;
    const martin = { ...IDENTITE, entreprise: 'Martin SA', nom: 'martin', version: archivee.version, reglages: reglagesInventes() };
    const renommee = await appeler('PUT', `/${p.id}`, martin);
    expect([renommee.statut, renommee.corps.code]).toEqual([422, 'adresse_figee']);
    // Le reste d'une page archivée se corrige encore.
    expect((await appeler('PUT', `/${p.id}`, { ...martin, nom: 'exemple-fils' })).statut).toBe(200);
    await server.close();
  });

  it('un réglage faux : 400, et la phrase nomme le réglage', async () => {
    const { appeler, brouillon, server } = monter();
    const p = await brouillon();
    const reglages = reglagesInventes();
    reglages.cas[0]!.delivrance = 120;
    const { statut, corps } = await appeler('PUT', `/${p.id}`, { ...IDENTITE, version: p.version, reglages });
    expect(statut).toBe(400);
    expect(corps.error).toContain('reglages.cas.0.delivrance');
    await server.close();
  });

  it('une page inconnue : 404, que l’identifiant ait la bonne forme ou non', async () => {
    const { appeler, server } = monter();
    for (const id of [randomUUID(), 'x']) {
      expect((await appeler('GET', `/${id}`)).statut).toBe(404);
      expect((await appeler('PUT', `/${id}`, { ...IDENTITE, version: 1, reglages: reglagesInventes() })).statut).toBe(404);
      expect((await appeler('POST', `/${id}/mise-en-ligne`, { version: 1 })).statut).toBe(404);
      expect((await appeler('POST', `/${id}/archive`)).statut).toBe(404);
      expect((await appeler('POST', `/${id}/mot-de-passe`)).statut).toBe(404);
    }
    await server.close();
  });
});

describe('mettre en ligne, archiver, donner le mot de passe', () => {
  it('🔴 une page incomplète reste en brouillon, et la réponse dit tout ce qui manque', async () => {
    const { appeler, server } = monter();
    const { corps } = await appeler('POST', '', { ...IDENTITE, siren: null, depuis: null });
    const res = await appeler('POST', `/${corps.page.id}/mise-en-ligne`, { version: 1 });
    expect(res.statut).toBe(422);
    expect(res.corps.manques).toEqual(expect.arrayContaining(['le SIREN de l’entreprise', 'le prix de la journée', 'le volume du cas 1']));
    expect(res.corps.motDePasse).toBeUndefined();
    expect((await appeler('GET', `/${corps.page.id}`)).corps.page.statut).toBe('brouillon');
    await server.close();
  });

  it('🔴 une version dépassée ne met rien en ligne : quelqu’un a pu vider un prix entre-temps', async () => {
    const { appeler, brouillon, server } = monter();
    const p = await brouillon();
    const res = await appeler('POST', `/${p.id}/mise-en-ligne`, { version: p.version - 1 });
    expect([res.statut, res.corps.code]).toEqual([409, 'version']);
    await server.close();
  });

  it('rend le mot de passe, chiffré au repos, relisible ensuite, et le même après un aller-retour par l’archive', async () => {
    const { appeler, enLigne, store, server } = monter();
    const p = await enLigne();
    expect(p.motDePasse).toMatch(/^Exemple-Fils-\d{4}-\d{4}$/);
    expect(JSON.stringify(store.pages.get(p.id))).not.toContain(p.motDePasse);
    const relu = await appeler('GET', `/${p.id}/mot-de-passe`);
    expect([relu.statut, relu.corps, relu.entetes['cache-control']]).toEqual([200, { motDePasse: p.motDePasse }, 'no-store']);
    const archivee = await appeler('POST', `/${p.id}/archive`);
    expect(archivee.corps.page.statut).toBe('archivee');
    const retour = await appeler('POST', `/${p.id}/mise-en-ligne`, { version: archivee.corps.page.version });
    expect([retour.corps.page.statut, retour.corps.motDePasse]).toEqual(['en_ligne', p.motDePasse]);
    await server.close();
  });

  it('changer le mot de passe en donne un autre ; une page jamais mise en ligne n’en a pas', async () => {
    const { appeler, brouillon, enLigne, server } = monter();
    const p = await enLigne();
    const change = await appeler('POST', `/${p.id}/mot-de-passe`);
    expect(change.statut).toBe(200);
    expect(change.corps.motDePasse).not.toBe(p.motDePasse);
    expect((await appeler('GET', `/${p.id}/mot-de-passe`)).corps).toEqual(change.corps);
    const b = await brouillon({ nom: 'brouillon' });
    expect((await appeler('GET', `/${b.id}/mot-de-passe`)).statut).toBe(404);
    expect((await appeler('POST', `/${b.id}/mot-de-passe`)).statut).toBe(404);
    await server.close();
  });

  it('🔴 ni la page, ni la liste, ni le journal ne portent le mot de passe, même chiffré', async () => {
    const { appeler, enLigne, store, server } = monter();
    const p = await enLigne();
    const lue = await appeler('GET', `/${p.id}`);
    expect(lue.corps.page.aUnMotDePasse).toBe(true);
    for (const secret of [p.motDePasse, store.pages.get(p.id)!.motDePasseChiffre!]) expect(JSON.stringify(lue.corps)).not.toContain(secret);
    const { corps } = await appeler('GET');
    expect(corps.pages).toHaveLength(1);
    expect(Object.keys(corps.pages[0]).sort()).toEqual([
      'creeLe', 'creePar', 'devis', 'devisAJour', 'entreprise', 'id', 'modifieLe', 'modifiePar', 'nom', 'siren', 'site', 'statut', 'version',
    ]);
    const lignes = vi.mocked(console.warn).mock.calls.map(String);
    expect(lignes.length).toBeGreaterThan(0);
    expect(lignes.join('\n')).not.toContain(p.motDePasse);
    expect(lignes.join('\n')).toContain(ADRESSE_OPS);
    await server.close();
  });
});

describe('le devis d’une page', () => {
  const avecDevis = async () => {
    const m = monter();
    const p = await m.enLigne();
    await m.propositions.devis.generer(p.id, { utilisateurs: 10 });
    const page = async () => (await m.appeler('GET', `/${p.id}`)).corps.page;
    const enregistrer = async (prix: number) => {
      const reglages = reglagesInventes();
      reglages.licence.prixMensuelMicroEur = prix * 1e6;
      return m.appeler('PUT', `/${p.id}`, { ...IDENTITE, version: (await page()).version, reglages });
    };
    return { ...m, id: p.id, page, enregistrer, devis: m.pennylane.devis[0]! };
  };

  it('se lit dans la liste comme dans la page, sans ce que le client a réglé', async () => {
    const { appeler, page, server } = await avecDevis();
    const attendu = { devis: { numero: 'D-2027-001', statut: 'en_attente' }, devisAJour: true };
    expect((await appeler('GET')).corps.pages).toMatchObject([attendu]);
    expect(await page()).toMatchObject({ ...attendu, anciensDevis: [], regleeParLeClient: true });
    expect(await page()).not.toHaveProperty('hypotheses');
    await server.close();
  });

  it('🔴 un prix enregistré : le devis suit dans la même réponse, avec ce que le client avait réglé', async () => {
    const { enregistrer, pennylane, devis, server } = await avecDevis();
    const avant = pennylane.montant(devis);
    const r = await enregistrer(400);
    expect(r).toMatchObject({ statut: 200, corps: { devis: 'ok', page: { devisAJour: true } } });
    // Trois mois de licence, 150 € de plus par mois ; les dix utilisateurs du client sont toujours là.
    expect(pennylane.montant(devis) - avant).toBeCloseTo(450);
    expect(r.corps.page.devis.montantMicroEur).toBe(pennylane.montant(devis) * 1e6);
    await server.close();
  });

  it('🔴 la comptabilité en panne : la page est enregistrée quand même, la réponse le dit, et « Réessayer » le remet d’aplomb', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { id, appeler, enregistrer, page, pennylane, server } = await avecDevis();
    pennylane.panne = { geste: 'PUT /quotes/:id', statut: 500 };
    expect(await enregistrer(400)).toMatchObject({ statut: 200, corps: { devis: 'panne', page: { devisAJour: false } } });
    expect((await page()).reglages.licence.prixMensuelMicroEur).toBe(400_000_000);
    pennylane.panne = null;
    expect(await appeler('POST', `/${id}/devis`)).toMatchObject({ statut: 200, corps: { devis: 'ok', page: { devisAJour: true } } });
    await server.close();
  });

  it('🔴 un collègue enregistre pendant que mon devis suit : ma réponse porte MA version, et mon enregistrement suivant ne l’écrase pas', async () => {
    const { id, appeler, enregistrer, page, pennylane, server } = await avecDevis();
    const { version } = await page();
    pennylane.pendant = async (geste) => {
      if (geste !== 'PUT /quotes/:id') return;
      pennylane.pendant = null;
      expect(await enregistrer(999)).toMatchObject({ statut: 200, corps: { devis: 'en_cours' } });
    };
    const { corps } = await enregistrer(300);
    expect(corps.page).toMatchObject({ version: version + 1, devisAJour: false, reglages: { licence: { prixMensuelMicroEur: 300_000_000 } } });
    expect((await appeler('PUT', `/${id}`, { ...IDENTITE, version: corps.page.version, reglages: corps.page.reglages })).statut).toBe(409);
    expect((await page()).reglages.licence.prixMensuelMicroEur).toBe(999_000_000);
    await server.close();
  });

  it('la même chose à la mise en ligne', async () => {
    const { id, appeler, enregistrer, page, pennylane, server } = await avecDevis();
    await appeler('POST', `/${id}/archive`);
    await enregistrer(300);
    const { version } = await page();
    pennylane.pendant = async (geste) => {
      if (geste !== 'PUT /quotes/:id') return;
      pennylane.pendant = null;
      await enregistrer(999);
    };
    const { corps } = await appeler('POST', `/${id}/mise-en-ligne`, { version });
    expect(corps.page).toMatchObject({ statut: 'en_ligne', version: version + 1, reglages: { licence: { prixMensuelMicroEur: 300_000_000 } } });
    await server.close();
  });

  it('🔴 la base qui tombe pendant que le devis suit : la page est enregistrée, et la réponse ne dit pas le contraire', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { enregistrer, page, store, server } = await avecDevis();
    const { version } = await page();
    vi.spyOn(store, 'rangerDevis').mockRejectedValueOnce(new Error('connexion coupée'));
    expect(await enregistrer(400)).toMatchObject({ statut: 200, corps: { devis: 'panne', page: { version: version + 1, devisAJour: false } } });
    await server.close();
  });

  it('🔴 un devis accepté se voit AVANT d’enregistrer, et ne bouge pas après', async () => {
    const { enregistrer, page, devis, server } = await avecDevis();
    devis.statut = 'accepted';
    expect((await page()).devis.statut).toBe('accepte');
    expect(await enregistrer(400)).toMatchObject({ statut: 200, corps: { devis: 'ferme', page: { devisAJour: true, devis: { statut: 'accepte' } } } });
    expect(devis.versions).toBe(1);
    await server.close();
  });

  it('modifiée pendant l’archive, la page fait suivre son devis en revenant en ligne', async () => {
    const { id, appeler, enregistrer, page, devis, server } = await avecDevis();
    await appeler('POST', `/${id}/archive`);
    expect((await enregistrer(400)).corps.page.devisAJour).toBe(false);
    expect(devis.versions).toBe(1);
    const r = await appeler('POST', `/${id}/mise-en-ligne`, { version: (await page()).version });
    expect(r.corps).toMatchObject({ devis: 'ok', page: { devisAJour: true } });
    expect(devis.versions).toBe(2);
    await server.close();
  });

  it('réessayer sur une page inconnue : 404', async () => {
    const { appeler, server } = monter();
    for (const id of ['x', randomUUID()]) expect((await appeler('POST', `/${id}/devis`)).statut).toBe(404);
    await server.close();
  });
});

const enDataUrl = (octets: Buffer, type: string) => `data:${type};base64,${octets.toString('base64')}`;
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('logo')]);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>');

describe('le logo d’une page', () => {
  it('trouvé sur son site, il se range et se relit, sans que rien du stockage ne sorte', async () => {
    const demandes: string[] = [];
    const { appeler, lire, brouillon, objets, store, server } = monter({ chercher: async (site) => { demandes.push(site); return { octets: PNG, type: 'image/png' }; } });
    const { id } = await brouillon();
    expect((await lire(`/${id}/logo`)).statut).toBe(404);
    const { statut, corps } = await appeler('POST', `/${id}/logo`, { site: 'www.exemple.fr' });
    expect([statut, demandes]).toEqual([200, ['https://www.exemple.fr/']]);
    expect(await lire(`/${id}/logo`)).toEqual({ statut: 200, type: 'image/png', cache: 'no-store', octets: PNG });
    const { cle } = store.pages.get(id)!.logo!;
    expect([...objets.keys()]).toEqual([cle]);
    expect(corps.page.logo).toEqual(expect.any(String));
    expect(JSON.stringify(corps)).not.toContain(cle);
    await server.close();
  });

  it('introuvable, il se dit, et celui d’avant reste', async () => {
    const { appeler, lire, brouillon, server } = monter();
    const { id } = await brouillon();
    await appeler('PUT', `/${id}/logo`, { fichier: enDataUrl(PNG, 'image/png') });
    const r = await appeler('POST', `/${id}/logo`, { site: 'https://exemple.fr' });
    expect([r.statut, r.corps.code]).toEqual([422, 'aucun_logo']);
    expect((await lire(`/${id}/logo`)).octets).toEqual(PNG);
    for (const site of ['', 'http://10.0.0.5', null]) expect((await appeler('POST', `/${id}/logo`, { site })).statut).toBe(400);
    await server.close();
  });

  it('🔴 déposé à la main, son type est celui de ses octets ; ce qui n’est pas une image est refusé', async () => {
    const { appeler, lire, brouillon, objets, server } = monter();
    const { id } = await brouillon();
    const deposer = (octets: Buffer, type: string) => appeler('PUT', `/${id}/logo`, { fichier: enDataUrl(octets, type) });
    expect((await deposer(PNG, 'image/svg+xml')).statut).toBe(200);
    expect((await lire(`/${id}/logo`)).type).toBe('image/png');
    const page = Buffer.from('<!DOCTYPE html><script>alert(1)</script>');
    expect((await deposer(page, 'image/png')).corps.code).toBe('pas_une_image');
    expect((await deposer(Buffer.concat([PNG, Buffer.alloc(300_000)]), 'image/png')).corps.code).toBe('logo_trop_lourd');
    expect((await appeler('PUT', `/${id}/logo`, { fichier: 'x' })).corps.code).toBe('pas_une_image');
    expect(objets.size).toBe(1);
    await server.close();
  });

  it('remplacé ou retiré, l’ancien fichier s’efface, et la page garde sa version : le formulaire ouvert s’enregistre encore', async () => {
    const { appeler, brouillon, lire, objets, server } = monter();
    const p = await brouillon();
    for (const octets of [PNG, SVG]) await appeler('PUT', `/${p.id}/logo`, { fichier: enDataUrl(octets, 'image/png') });
    expect([...objets.values()]).toEqual([{ octets: SVG, type: 'image/svg+xml' }]);
    const enregistre = await appeler('PUT', `/${p.id}`, { ...IDENTITE, version: p.version, reglages: reglagesInventes() });
    expect([enregistre.statut, enregistre.corps.page.logo]).toEqual([200, expect.any(String)]);
    expect((await appeler('DELETE', `/${p.id}/logo`)).corps.page.logo).toBeNull();
    expect([objets.size, (await lire(`/${p.id}/logo`)).statut]).toEqual([0, 404]);
    await server.close();
  });

  it('une page reprise d’une autre n’a pas son logo', async () => {
    const { appeler, brouillon, server } = monter();
    const { id } = await brouillon();
    await appeler('PUT', `/${id}/logo`, { fichier: enDataUrl(PNG, 'image/png') });
    expect((await appeler('POST', '', { entreprise: 'Autre SA', nom: 'autre', siren: null, site: null, depuis: id })).corps.page.logo).toBeNull();
    await server.close();
  });

  it('page inconnue : 404, et rien ne se range', async () => {
    const { appeler, objets, server } = monter({ chercher: async () => ({ octets: PNG, type: 'image/png' }) });
    for (const id of ['x', randomUUID()]) {
      expect((await appeler('POST', `/${id}/logo`, { site: 'exemple.fr' })).statut).toBe(404);
      expect((await appeler('PUT', `/${id}/logo`, { fichier: enDataUrl(PNG, 'image/png') })).statut).toBe(404);
      expect((await appeler('DELETE', `/${id}/logo`)).statut).toBe(404);
    }
    expect(objets.size).toBe(0);
    await server.close();
  });
});

describe('les documents RSSI, communs à toutes les pages', () => {
  const pdf = (marque: string) => Buffer.from(`%PDF-1.7 ${marque}`);
  const montes = async (...titres: string[]) => {
    const m = monter();
    const ajouter = (titre: string, octets = pdf(titre), groupe = 'Politiques') =>
      m.appeler('POST', '/documents', { titre, groupe, fichier: enDataUrl(octets, 'application/pdf') });
    const ids: string[] = [];
    for (const titre of titres) ids.push((await ajouter(titre)).corps.document.id);
    const liste = async () => (await m.appeler('GET', '/documents')).corps.documents as Array<{ id: string; titre: string; groupe: string; octets: number }>;
    return { ...m, ajouter, ids, liste };
  };

  it('s’ajoutent, se listent dans leur ordre, et se relisent, sans que rien du stockage ne sorte', async () => {
    const { ajouter, ids, liste, lire, objets, server } = await montes('Sécurité', 'Accès');
    const r = await ajouter('  Registre des\n traitements ', pdf('registre'), ' Registres ');
    expect(r).toMatchObject({ statut: 201, corps: { document: { titre: 'Registre des traitements', groupe: 'Registres', octets: 17, ajoutePar: ADRESSE_OPS } } });
    expect((await liste()).map((d) => [d.titre, d.groupe])).toEqual([['Sécurité', 'Politiques'], ['Accès', 'Politiques'], ['Registre des traitements', 'Registres']]);
    expect(await lire(`/documents/${ids[1]}/pdf`)).toEqual({ statut: 200, type: 'application/pdf', cache: 'no-store', octets: pdf('Accès') });
    for (const cle of objets.keys()) expect(JSON.stringify(await liste())).not.toContain(cle);
    await server.close();
  });

  it('🔴 autre chose qu’un PDF, un fichier de plus de 10 Mo, un titre vide : refusés, et rien ne se range', async () => {
    const { ajouter, objets, server } = await montes();
    expect((await ajouter('Page', Buffer.from('<html></html>'))).corps.code).toBe('pas_un_pdf');
    expect((await ajouter('Lourd', Buffer.concat([pdf(''), Buffer.alloc(10 * 1024 * 1024)]))).corps.code).toBe('document_trop_lourd');
    expect((await ajouter('  ')).statut).toBe(400);
    expect((await ajouter('x'.repeat(161))).statut).toBe(400);
    expect(objets.size).toBe(0);
    await server.close();
  });

  it('renommé, changé de thème, remplacé : il garde sa place, et l’ancien fichier s’efface', async () => {
    const { appeler, ids, liste, lire, objets, server } = await montes('Sécurité', 'Accès');
    expect((await appeler('PUT', `/documents/${ids[0]}`, { titre: 'Politique de sécurité' })).corps.document).toMatchObject({ titre: 'Politique de sécurité', groupe: 'Politiques' });
    expect((await appeler('PUT', `/documents/${ids[0]}`, { groupe: '' })).corps.document).toMatchObject({ titre: 'Politique de sécurité', groupe: '' });
    expect((await appeler('PUT', `/documents/${ids[0]}`, { fichier: enDataUrl(pdf('v2'), 'application/pdf') })).statut).toBe(200);
    expect((await liste()).map((d) => d.titre)).toEqual(['Politique de sécurité', 'Accès']);
    expect((await lire(`/documents/${ids[0]}/pdf`)).octets).toEqual(pdf('v2'));
    expect(objets.size).toBe(2);
    expect((await appeler('PUT', `/documents/${ids[0]}`, { fichier: enDataUrl(PNG, 'application/pdf') })).corps.code).toBe('pas_un_pdf');
    expect((await lire(`/documents/${ids[0]}/pdf`)).octets).toEqual(pdf('v2'));
    await server.close();
  });

  it('🔴 se servent en flux : un PDF de dix mégaoctets ne passe jamais en entier par la mémoire du serveur', async () => {
    const { magasin } = magasinFaux();
    const enMemoire = vi.spyOn(magasin, 'lireOctets');
    const { appeler, server } = monter({ objets: magasin });
    const { corps } = await appeler('POST', '/documents', { titre: 'Sécurité', groupe: '', fichier: enDataUrl(pdf('flux'), 'application/pdf') });
    const r = await server.inject({ method: 'GET', url: `/ops/propositions/documents/${corps.document.id}/pdf`, headers: ops });
    expect([r.headers['content-length'], r.rawPayload]).toEqual([String(pdf('flux').length), pdf('flux')]);
    expect(enMemoire).not.toHaveBeenCalled();
    await server.close();
  });

  it('retiré, il disparaît avec son fichier ; un identifiant inconnu rend 404 partout', async () => {
    const { appeler, ids, liste, objets, server } = await montes('Sécurité', 'Accès');
    expect((await appeler('DELETE', `/documents/${ids[0]}`)).statut).toBe(200);
    expect([(await liste()).map((d) => d.titre), objets.size]).toEqual([['Accès'], 1]);
    for (const id of ['x', ids[0]!, randomUUID()]) {
      expect((await appeler('DELETE', `/documents/${id}`)).statut).toBe(404);
      expect((await appeler('PUT', `/documents/${id}`, { titre: 'x' })).statut).toBe(404);
      expect((await appeler('GET', `/documents/${id}/pdf`)).statut).toBe(404);
    }
    await server.close();
  });
});

describe('le stockage des fichiers', () => {
  const page = async (fichiers: Partial<FichiersDesPagesDeps>) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const m = monter(fichiers);
    return { ...m, id: (await m.brouillon()).id };
  };
  const document = { titre: 'Sécurité', groupe: '', fichier: enDataUrl(Buffer.from('%PDF-1.7'), 'application/pdf') };

  it('pas encore réglé : l’écran l’apprend, et tout le reste marche', async () => {
    const { appeler, id, server } = await page({ objets: null });
    for (const r of [await appeler('PUT', `/${id}/logo`, { fichier: enDataUrl(PNG, 'image/png') }), await appeler('POST', '/documents', document)]) {
      expect([r.statut, r.corps.code]).toEqual([503, 'stockage_absent']);
    }
    expect((await appeler('GET', '/documents')).corps).toEqual({ documents: [] });
    await server.close();
  });

  it('🔴 en panne au dépôt : rien ne se range, et ce qui était là reste', async () => {
    let panne = false;
    const { magasin, objets } = magasinFaux((op) => panne && op === 'deposer');
    const { appeler, id, store, server } = await page({ objets: magasin });
    await appeler('PUT', `/${id}/logo`, { fichier: enDataUrl(PNG, 'image/png') });
    panne = true;
    expect((await appeler('PUT', `/${id}/logo`, { fichier: enDataUrl(SVG, 'image/svg+xml') })).corps.code).toBe('stockage_en_panne');
    expect((await appeler('POST', '/documents', document)).corps.code).toBe('stockage_en_panne');
    expect([objets.size, store.rssi.length, store.pages.get(id)!.logo?.type]).toEqual([1, 0, 'image/png']);
    await server.close();
  });

  it('🔴 la base qui tombe en rangeant : le fichier reste, elle a pu l’écrire avant de se taire, et le journal garde sa clé', async () => {
    const { appeler, id, store, objets, server } = await page({});
    const lignes = vi.spyOn(console, 'warn').mockClear();
    const ranger = store.rangerLogo.bind(store);
    vi.spyOn(store, 'rangerLogo').mockImplementationOnce(async (...a) => { await ranger(...a); throw new Error('réponse perdue'); });
    expect((await appeler('PUT', `/${id}/logo`, { fichier: enDataUrl(PNG, 'image/png') })).statut).toBe(500);
    const { cle } = store.pages.get(id)!.logo!;
    expect([...objets.keys()]).toEqual([cle]);
    expect(lignes.mock.calls.map(([l]) => JSON.parse(String(l)) as { msg: string; cle?: string })).toContainEqual(expect.objectContaining({ msg: 'proposition_fichier_orphelin', cle }));
    await server.close();
  });

  it('un ancien fichier qui ne s’efface pas ne fait pas échouer le geste', async () => {
    const { magasin } = magasinFaux((op) => op === 'effacer');
    const { appeler, id, server } = await page({ objets: magasin });
    for (const octets of [PNG, SVG]) expect((await appeler('PUT', `/${id}/logo`, { fichier: enDataUrl(octets, 'image/png') })).statut).toBe(200);
    expect((await appeler('DELETE', `/${id}/logo`)).statut).toBe(200);
    await server.close();
  });
});

describe('les traces et les en-têtes', () => {
  it('lire un mot de passe, le changer, archiver : chacun laisse une ligne signée', async () => {
    const { appeler, enLigne, server } = monter();
    const { id } = await enLigne();
    const lignes = vi.spyOn(console, 'warn').mockClear();
    await appeler('GET', `/${id}/mot-de-passe`);
    await appeler('POST', `/${id}/mot-de-passe`);
    await appeler('POST', `/${id}/archive`);
    const journal = lignes.mock.calls.map(([l]) => JSON.parse(String(l)) as { geste: string; par: string; id: string });
    expect(journal.map(({ geste, par, id: page }) => [geste, par, page])).toEqual(['mot_de_passe_lu', 'mot_de_passe_change', 'archivee'].map((geste) => [geste, ADRESSE_OPS, id]));
    await server.close();
  });

  it('ni la liste ni une mise en ligne ne restent dans un cache', async () => {
    const { appeler, brouillon, server } = monter();
    const p = await brouillon();
    expect((await appeler('GET')).entetes['cache-control']).toBe('no-store');
    expect((await appeler('POST', `/${p.id}/mise-en-ligne`, { version: p.version })).entetes['cache-control']).toBe('no-store');
    await server.close();
  });
});
