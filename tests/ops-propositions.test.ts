import { describe, it, expect, beforeAll, vi, afterEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import { signSession } from '../src/auth/token';
import { accesOps, ADRESSE_OPS } from './acces-ops';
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
function monter() {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const m = monterPropositions(acces.auth);
  const appeler = async (method: 'GET' | 'POST' | 'PUT', chemin = '', payload?: object) => {
    const res = await m.server.inject({ method, url: `/ops/propositions${chemin}`, headers: ops, ...(payload ? { payload } : {}) });
    return { statut: res.statusCode, corps: res.json(), entetes: res.headers };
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
  return { ...m, appeler, brouillon, enLigne };
}

describe('qui entre', () => {
  const ROUTES = [
    ['GET', ''], ['POST', ''], ['GET', '/x'], ['PUT', '/x'], ['POST', '/x/mise-en-ligne'], ['POST', '/x/archive'],
    ['GET', '/x/mot-de-passe'], ['POST', '/x/mot-de-passe'], ['POST', '/x/devis'],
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
