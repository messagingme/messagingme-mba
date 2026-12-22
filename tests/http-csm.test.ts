import { beforeAll, describe, expect, it } from 'vitest';
import { buildServer } from '../src/server';
import { signSession } from '../src/auth/token';
import type { EmailIdentity, UserAuthStore } from '../src/auth/store';
import { FakeQueue } from './fake-queue';
import { TEXTE_PAUSE } from '../src/csm/console/fil';
import { monter, reponse, T, U } from './csm-fixtures';

/**
 * LES ROUTES DE LA SÉANCE DU CSM DE LA CONSOLE (lot 4, livraison 4.2) : la garde d'admin, la séance de la personne
 * connectée seulement, la validation des corps, et ce que chaque issue devient en HTTP. Le pas lui-même est éprouvé par
 * `tests/csm-pas.test.ts`.
 */

const SECRET = 'test-secret';
const AUTRE_ADMIN = '22222222-2222-4222-8222-222222222222';
let adminTok = '';
let autreAdminTok = '';
let agentTok = '';
let autreEspaceTok = '';
beforeAll(async () => {
  adminTok = await signSession({ userId: U, tenantId: T, role: 'admin' }, SECRET);
  autreAdminTok = await signSession({ userId: AUTRE_ADMIN, tenantId: T, role: 'admin' }, SECRET);
  agentTok = await signSession({ userId: 'u-agent', tenantId: T, role: 'agent' }, SECRET);
  autreEspaceTok = await signSession({ userId: U, tenantId: '33333333-3333-4333-8333-333333333333', role: 'admin' }, SECRET);
});
const noUsers: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };
const h = (t: string) => ({ headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` } });

function app(o: Parameters<typeof monter>[0] = {}) {
  const m = monter(o);
  return { m, server: buildServer({ queue: new FakeQueue(), auth: { users: noUsers, secret: SECRET }, csm: m.deps }) };
}

async function ouvrirParLaRoute(server: ReturnType<typeof app>['server'], tok = adminTok): Promise<string> {
  const r = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance`, ...h(tok), payload: {} });
  expect(r.statusCode).toBe(200);
  return (r.json() as { seance: { id: string } }).seance.id;
}

describe('la séance de l’admin connecté', () => {
  it('🔴 ouvrir deux fois rend la même séance ; un message puis un pas font répondre le CSM', async () => {
    const { m, server } = app();
    const id = await ouvrirParLaRoute(server);
    expect(await ouvrirParLaRoute(server)).toBe(id);
    const msg = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/message`, ...h(adminTok), payload: { texte: 'Je veux un agenda', ecran: { cle: 'accueil', chemin: '/accueil' } } });
    expect(msg.statusCode).toBe(200);
    expect(msg.json()).toMatchObject({ seance: { id, suite_due: true, fil: [{ role: 'client', texte: 'Je veux un agenda' }] } });
    m.reponses.push(reponse('Bonjour, parlons de votre agenda.'));
    const pas = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/pas`, ...h(adminTok), payload: { ecran: { cle: 'accueil', chemin: '/accueil' } } });
    expect(pas.statusCode).toBe(200);
    expect(pas.json()).toMatchObject({ suite: false, seance: { suite_due: false, budget: { sur_credit: false } } });
    expect((pas.json() as { seance: { fil: Array<{ texte?: string }> } }).seance.fil.at(-1)?.texte).toBe('Bonjour, parlons de votre agenda.');
    await server.close();
  });

  it('🔴 un membre qui n’est pas admin, ou l’admin d’un autre espace, n’ouvre rien', async () => {
    const { server } = app();
    for (const tok of [agentTok, autreEspaceTok]) {
      const r = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance`, ...h(tok), payload: {} });
      expect(r.statusCode).toBeGreaterThanOrEqual(401);
      expect(r.statusCode).toBeLessThan(500);
    }
    await server.close();
  });

  it('🔴 la séance d’un autre admin du même espace est introuvable, en lecture comme en écriture', async () => {
    const { server } = app();
    const id = await ouvrirParLaRoute(server);
    for (const [methode, url, payload] of [
      ['GET', `/tenants/${T}/csm/seance/${id}`, undefined],
      ['POST', `/tenants/${T}/csm/seance/${id}/message`, { texte: 'coucou' }],
      ['POST', `/tenants/${T}/csm/seance/${id}/pas`, {}],
      ['POST', `/tenants/${T}/csm/seance/${id}/fermer`, {}],
    ] as const) {
      const r = await server.inject({ method: methode, url, ...h(autreAdminTok), ...(payload === undefined ? {} : { payload }) });
      expect(r.statusCode, url).toBe(404);
    }
    await server.close();
  });

  it('un identifiant qui n’est pas un uuid est introuvable', async () => {
    const { server } = app();
    const r = await server.inject({ method: 'GET', url: `/tenants/${T}/csm/seance/pas-un-uuid`, ...h(adminTok) });
    expect(r.statusCode).toBe(404);
    await server.close();
  });
});

describe('l’historique et la réouverture (plan 2026-12-21-csm-historique)', () => {
  const ecrire = async (server: ReturnType<typeof app>['server'], id: string, texte: string, tok = adminTok) => {
    const r = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/message`, ...h(tok), payload: { texte } });
    expect(r.statusCode).toBe(200);
  };
  const fermer = async (server: ReturnType<typeof app>['server'], id: string, tok = adminTok) => {
    const r = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/fermer`, ...h(tok), payload: {} });
    expect(r.statusCode).toBe(204);
  };
  const liste = (server: ReturnType<typeof app>['server'], q = '', tok = adminTok) =>
    server.inject({ method: 'GET', url: `/tenants/${T}/csm/seances${q === '' ? '' : `?q=${encodeURIComponent(q)}`}`, ...h(tok) });

  it('🔴 la liste ne porte que les séances de l’admin connecté', async () => {
    const { server } = app();
    const premiere = await ouvrirParLaRoute(server);
    await ecrire(server, premiere, 'Ouvrez les Paramètres');
    await fermer(server, premiere);
    const seconde = await ouvrirParLaRoute(server);
    await ecrire(server, seconde, 'Un agent hors horaires');
    const sienne = await ouvrirParLaRoute(server, autreAdminTok);
    await ecrire(server, sienne, 'La séance de l’autre admin', autreAdminTok);

    const r = await liste(server);
    expect(r.statusCode).toBe(200);
    const seances = (r.json() as { seances: Array<{ id: string; ouverte: boolean; titre: string }> }).seances;
    expect(seances.map((s) => s.id)).toEqual([seconde, premiere]);
    expect(seances[0]).toMatchObject({ ouverte: true, titre: 'Un agent hors horaires' });
    const agent = await liste(server, '', agentTok);
    expect(agent.statusCode).toBeGreaterThanOrEqual(401);
    expect(agent.statusCode).toBeLessThan(500);
    const ailleurs = await liste(server, '', autreEspaceTok);
    expect(ailleurs.statusCode).toBeGreaterThanOrEqual(401);
    expect(ailleurs.statusCode).toBeLessThan(500);
    await server.close();
  });

  it('la recherche filtre et rend l’extrait ; une recherche de plus de 200 caractères est refusée', async () => {
    const { server } = app();
    const premiere = await ouvrirParLaRoute(server);
    await ecrire(server, premiere, 'Ouvrez les Paramètres');
    await fermer(server, premiere);
    const seconde = await ouvrirParLaRoute(server);
    await ecrire(server, seconde, 'Un agent hors horaires');
    const r = await liste(server, 'parametres');
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ seances: [expect.objectContaining({ id: premiere, extrait: { avant: 'Ouvrez les ', trouve: 'Paramètres', apres: '' } })] });
    expect((await liste(server, 'x'.repeat(201))).statusCode).toBe(400);
    await server.close();
  });

  it('🔴 rouvrir rend la séance ouverte, et la précédente passe fermée ; celle d’un autre admin, ou un id illisible : 404', async () => {
    const { m, server } = app();
    const premiere = await ouvrirParLaRoute(server);
    await ecrire(server, premiere, 'Bonjour');
    await fermer(server, premiere);
    const seconde = await ouvrirParLaRoute(server);
    const r = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${premiere}/rouvrir`, ...h(adminTok), payload: {} });
    expect(r.statusCode).toBe(200);
    // Son message n'avait pas eu de réponse : la séance rouverte attend la personne, un pas n'appelle ni modèle ni outil.
    expect(r.json()).toMatchObject({ seance: { id: premiere, ouverte: true, suite_due: false, fil: [{ role: 'client', texte: 'Bonjour' }, { role: 'csm', texte: TEXTE_PAUSE }] } });
    const pas = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${premiere}/pas`, ...h(adminTok), payload: {} });
    expect(pas.json()).toMatchObject({ suite: false });
    expect(m.appelsModele).toHaveLength(0);
    // Rouverte une seconde fois : elle ne le répète pas.
    const encore = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${premiere}/rouvrir`, ...h(adminTok), payload: {} });
    expect((encore.json() as { seance: { fil: unknown[] } }).seance.fil).toHaveLength(2);
    expect((await m.seances.lire(T, U, seconde))!.ouverte).toBe(false);
    expect(await ouvrirParLaRoute(server)).toBe(premiere);

    for (const [tok, id] of [[autreAdminTok, premiere], [adminTok, 'pas-un-uuid']] as const) {
      const refus = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/rouvrir`, ...h(tok), payload: {} });
      expect(refus.statusCode).toBe(404);
      expect(refus.json()).toMatchObject({ code: 'introuvable' });
    }
    expect((await m.seances.lire(T, U, premiere))!.ouverte).toBe(true);
    await server.close();
  });
});

describe('les corps refusés', () => {
  it('un message vide, trop long ou avec une clé inconnue ; un accord incomplet', async () => {
    const { server } = app();
    const id = await ouvrirParLaRoute(server);
    for (const payload of [{ texte: '   ' }, { texte: 'x'.repeat(4001) }, { texte: 'ok', autre: 1 }, {}]) {
      const r = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/message`, ...h(adminTok), payload });
      expect(r.statusCode, JSON.stringify(payload).slice(0, 40)).toBe(400);
    }
    const accord = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/accord`, ...h(adminTok), payload: { appel_id: 'a1' } });
    expect(accord.statusCode).toBe(400);
    const ecran = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/pas`, ...h(adminTok), payload: { ecran: { chemin: '' } } });
    expect(ecran.statusCode).toBe(400);
    await server.close();
  });
});

describe('ce que chaque issue devient', () => {
  it('un pas pendant un autre : 409 occupee', async () => {
    const { m, server } = app();
    const id = await ouvrirParLaRoute(server);
    await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/message`, ...h(adminTok), payload: { texte: 'Bonjour' } });
    await m.seances.prendreBail(T, U, id, 150);
    const r = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/pas`, ...h(adminTok), payload: {} });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toMatchObject({ code: 'occupee' });
    await server.close();
  });

  it('ni enveloppe ni crédit : 402 avec la cause ; un modèle en panne : 502', async () => {
    const { m, server } = app({ plafondEuros: 0, acces: 'epuise' });
    const id = await ouvrirParLaRoute(server);
    await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/message`, ...h(adminTok), payload: { texte: 'Bonjour' } });
    const sansCredit = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/pas`, ...h(adminTok), payload: {} });
    expect(sansCredit.statusCode).toBe(402);
    expect(sansCredit.json()).toMatchObject({ code: 'credit' });
    m.poserAcces('ok');
    m.reponses.push(new Error('panne'));
    const panne = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/pas`, ...h(adminTok), payload: {} });
    expect(panne.statusCode).toBe(502);
    expect(panne.json()).toMatchObject({ code: 'modele' });
    await server.close();
  });

  it('un accord sans appel qui l’attende : 404 ; fermer, puis refermer : 204 puis 404', async () => {
    const { server } = app();
    const id = await ouvrirParLaRoute(server);
    const accord = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/accord`, ...h(adminTok), payload: { appel_id: 'a1', accorde: true } });
    expect(accord.statusCode).toBe(404);
    const ferme = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/fermer`, ...h(adminTok), payload: {} });
    expect(ferme.statusCode).toBe(204);
    const encore = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/fermer`, ...h(adminTok), payload: {} });
    expect(encore.statusCode).toBe(404);
    expect(await ouvrirParLaRoute(server)).not.toBe(id);
    await server.close();
  });
});

describe('4.4 f : l’essai fait dans la console, transmis au CSM', () => {
  const REQ = '44444444-4444-4444-8444-444444444444';
  const corps = (o: Record<string, unknown> = {}) => ({
    requete_id: REQ, nom: 'Créer la demande', non_enregistre: false,
    // L'aperçu porte une marque hors de l'alphabet d'un uuid : « d-42 » se trouvait par hasard dans l'identifiant aléatoire
    // de la séance (« 12dd-420b »), et le test qui vérifie que la vue ne porte pas la réponse tombait une fois sur cent.
    resultat: { ok: true, httpStatus: 201, dureeMs: 120, envoye: { url: 'https://moi:mdp@crm.client.fr/demandes?api_key=SECRET42&ville=Lyon', methode: 'POST' }, apercu: '{"id":"zq-quarante-deux"}', chemins: ['id'] },
    ...o,
  });

  async function apresUnMessage(texteDuCsm: string) {
    const { m, server } = app();
    const id = await ouvrirParLaRoute(server);
    await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/message`, ...h(adminTok), payload: { texte: 'On essaie ?' } });
    m.reponses.push(reponse(texteDuCsm));
    await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/pas`, ...h(adminTok), payload: {} });
    return { m, server, id };
  }

  it('🔴 demandé par le dernier message, il entre ; l’adresse que le modèle lit a ses secrets masqués', async () => {
    const { m, server, id } = await apresUnMessage(`Cliquez [« Essayer »](objet:appel_essayer:${REQ}).`);
    const r = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/essai`, ...h(adminTok), payload: corps() });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ seance: { suite_due: true, fil: expect.arrayContaining([{ id: expect.any(String), role: 'essai', nom: 'Créer la demande', ok: true, statut: 201, le: expect.any(String) }]) } });
    // La vue du panneau ne porte jamais le résultat lui-même.
    expect(JSON.stringify(r.json())).not.toContain('zq-quarante-deux');
    const fil = (await m.seances.lire(T, U, id))!.fil;
    const essai = fil.at(-1) as { role: string; resultat: string };
    expect(essai.resultat).toContain('zq-quarante-deux');
    expect(essai.role).toBe('essai');
    expect(essai.resultat).toContain('api_key=%E2%80%A2%E2%80%A2%E2%80%A2%E2%80%A2');
    expect(essai.resultat).toContain('ville=Lyon');
    expect(essai.resultat).not.toMatch(/SECRET42|moi:mdp/);
  });

  it('🔴 non demandé : 409 non_demande, et rien n’entre', async () => {
    const { m, server, id } = await apresUnMessage('Votre système est prêt.');
    const avant = (await m.seances.lire(T, U, id))!.fil.length;
    const r = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/essai`, ...h(adminTok), payload: corps() });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toMatchObject({ code: 'non_demande' });
    expect((await m.seances.lire(T, U, id))!.fil).toHaveLength(avant);
  });

  it('🔴 un corps qui porterait les en-têtes ou le corps envoyés, ou un identifiant illisible, est refusé ; l’admin d’un autre espace n’y entre pas', async () => {
    const { server, id } = await apresUnMessage(`Cliquez [« Essayer »](objet:appel_essayer:${REQ}).`);
    const avecEntetes = corps({ resultat: { ok: true, envoye: { url: 'https://crm.client.fr/x', methode: 'POST', entetes: { Authorization: 'Bearer x' } } } });
    for (const payload of [avecEntetes, corps({ requete_id: 'pas-un-uuid' }), corps({ resultat: { ok: true, apercu: 'x'.repeat(20_001) } }), corps({ secret: 'x' })]) {
      const r = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/essai`, ...h(adminTok), payload });
      expect(r.statusCode, JSON.stringify(payload).slice(0, 80)).toBe(400);
    }
    const ailleurs = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/essai`, ...h(autreEspaceTok), payload: corps() });
    expect([403, 404]).toContain(ailleurs.statusCode);
    const autreAdmin = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/essai`, ...h(autreAdminTok), payload: corps() });
    expect(autreAdmin.statusCode).toBe(404);
  });
});

describe('4.5 : l’étape de la page « Connecter WhatsApp », transmise au CSM', () => {
  const corps = (o: Record<string, unknown> = {}) => ({
    etape: 'application', deja: { compte: 'non' }, boutons: [],
    question: { texte: 'Avez-vous déjà l’application WhatsApp Business ?', precision: null, reponses: [{ zone: 'application-oui', libelle: 'Oui' }, { zone: 'application-non', libelle: 'Non' }] },
    ...o,
  });

  async function apresUnMessage(texteDuCsm: string) {
    const { m, server } = app();
    const id = await ouvrirParLaRoute(server);
    await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/message`, ...h(adminTok), payload: { texte: 'Mon numéro ?' } });
    m.reponses.push(reponse(texteDuCsm));
    await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/pas`, ...h(adminTok), payload: {} });
    return { m, server, id };
  }

  it('🔴 accompagnée, elle entre, et la vue ne porte que la question affichée', async () => {
    const { server, id } = await apresUnMessage('La page vous demande votre compte : [« Non »](objet:tunnel:compte-non) si vous n’en avez pas.');
    const r = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/tunnel`, ...h(adminTok), payload: corps() });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ seance: { suite_due: true, fil: expect.arrayContaining([{ id: expect.any(String), role: 'tunnel', etape: 'application', question: 'Avez-vous déjà l’application WhatsApp Business ?', le: expect.any(String) }]) } });
  });

  it('🔴 non accompagnée : 409 non_demande, et rien n’entre', async () => {
    const { m, server, id } = await apresUnMessage('Votre espace est prêt.');
    const avant = (await m.seances.lire(T, U, id))!.fil.length;
    const r = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/tunnel`, ...h(adminTok), payload: corps() });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toMatchObject({ code: 'non_demande' });
    expect((await m.seances.lire(T, U, id))!.fil).toHaveLength(avant);
  });

  it('🔴 une zone hors de la liste, une étape inconnue, une réponse déjà donnée sous une clé inconnue ou un champ de trop : 400', async () => {
    const { server, id } = await apresUnMessage('[« Non »](objet:tunnel:compte-non)');
    const refuses = [
      corps({ boutons: ['bouton-invente'] }),
      corps({ question: { texte: 'x', precision: null, reponses: [{ zone: '../../admin', libelle: 'x' }] } }),
      corps({ etape: 'etape-inventee' }),
      corps({ deja: { __proto__x: 'oui' } }),
      corps({ secret: 'x' }),
    ];
    for (const payload of refuses) {
      const r = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/tunnel`, ...h(adminTok), payload });
      expect(r.statusCode, JSON.stringify(payload).slice(0, 90)).toBe(400);
    }
    const autreAdmin = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/tunnel`, ...h(autreAdminTok), payload: corps() });
    expect(autreAdmin.statusCode).toBe(404);
  });
});

describe('lot 6 : le clic sur un bouton que le CSM a préparé, transmis à la séance', () => {
  const OUI = '7d1e9b2c-3a4f-4b5c-9d6e-1f2a3b4c5d6e';

  /**
   * Une séance où le CSM a préparé une campagne d'essai, son bouton du oui gardé sur la ligne de l'outil. Le serveur de test
   * n'a pas le câblage MCP (`executeurSansOutils`) : la relecture du bouton y échoue, et le chemin qui aboutit est éprouvé
   * par `tests/csm-oui.test.ts`, au pas lui-même.
   */
  async function campagnePreparee() {
    const { m, server } = app();
    const id = await ouvrirParLaRoute(server);
    const s = m.seances.lignes.get(id)!;
    s.fil = [{
      id: 'o1', role: 'outil', appel_id: 'a1', outil: 'prepare_campaign', etat: 'fait', resultat: '{}', ecran: null, erreur: false,
      emmener: `/mise-en-ligne?id=${OUI}`, montrer: 'mise-en-ligne-bouton', rendez_vous: null, go_live: OUI, le: '2026-12-09T10:00:00.000Z',
    }];
    return { m, server, id };
  }

  it('🔴 la vue garde le bouton préparé sur la ligne de l’outil ; une relecture qui échoue ne fait rien entrer (409)', async () => {
    const { m, server, id } = await campagnePreparee();
    const lu = await server.inject({ method: 'GET', url: `/tenants/${T}/csm/seance/${id}`, ...h(adminTok) });
    expect(lu.json()).toMatchObject({ seance: { fil: [{ role: 'outil', outil: 'prepare_campaign', go_live: OUI }] } });
    const r = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/oui`, ...h(adminTok), payload: { go_live_id: OUI } });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toMatchObject({ code: 'non_demande' });
    expect((await m.seances.lire(T, U, id))!.fil).toHaveLength(1);
  });

  it('🔴 un corps qui n’est pas un identifiant seul est refusé ; l’admin d’un autre espace, ou un autre admin, n’y entre pas', async () => {
    const { server, id } = await campagnePreparee();
    for (const payload of [{}, { go_live_id: 'x' }, { go_live_id: OUI, scenario_id: OUI }, { go_live_id: OUI, etat: 'faite' }]) {
      const r = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/oui`, ...h(adminTok), payload });
      expect(r.statusCode, JSON.stringify(payload)).toBe(400);
    }
    const ailleurs = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/oui`, ...h(autreEspaceTok), payload: { go_live_id: OUI } });
    expect([403, 404]).toContain(ailleurs.statusCode);
    const autreAdmin = await server.inject({ method: 'POST', url: `/tenants/${T}/csm/seance/${id}/oui`, ...h(autreAdminTok), payload: { go_live_id: OUI } });
    expect(autreAdmin.statusCode).toBe(404);
  });
});
