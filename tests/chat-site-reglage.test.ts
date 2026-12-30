import { readFileSync } from 'node:fs';
import { beforeAll, describe, it, expect } from 'vitest';
import { signSession } from '../src/auth/token';
import { DROITS } from '../src/offres/offres';
import { buildServer } from '../src/server';
import type { NumeroDuWidget } from '../src/widgets/adresses';
import { creerWidget, type DepsGestionWidgets } from '../src/widgets/gestion';
import type { WidgetInput, WidgetRow } from '../src/widgets/store.pg';
import {
  lireReglageDuChat, MAX_ACCUEIL_CHAT, MAX_NOM_CHAT, MAX_PHRASE_CHAT, MAX_PHRASES_CHAT, type ReglageDuChat,
} from '../web/lib/partage/widgets';
import { FakeQueue } from './fake-queue';

/**
 * LE RÉGLAGE DU CHAT D'UN WIDGET, RELU DE LA BASE (`widgets.chat`, 0379). Une colonne jsonb ne garantit aucune forme : ce qui ne se
 * lit pas vaut son défaut, champ par champ, et rien ne fait échouer le chargement d'une page publique.
 */
const DEFAUT = { nom: null, accueil: null, phrases: [], whatsapp: true, confidentialite: null };

describe('le réglage du chat', () => {
  it('jamais réglé, ou illisible : les défauts, et WhatsApp proposé', () => {
    for (const v of [null, undefined, 'texte', 12, [], {}, { nom: 3, accueil: {}, phrases: 'x', whatsapp: 'non', confidentialite: 1 }]) {
      expect(lireReglageDuChat(v)).toEqual(DEFAUT);
    }
  });

  it('un réglage complet revient tel quel', () => {
    const r = { nom: 'Boutique', accueil: 'Bonjour, une question ?', phrases: ['Où est ma commande ?', 'Vos horaires ?'], whatsapp: false, confidentialite: 'https://exemple.test/vie-privee' };
    expect(lireReglageDuChat(r)).toEqual(r);
  });

  it('un champ vidé vaut « rien », et chaque borne coupe', () => {
    const lu = lireReglageDuChat({
      nom: '  ', accueil: `  ${'a'.repeat(MAX_ACCUEIL_CHAT + 5)}`,
      phrases: ['', '  ', 4, 'p'.repeat(MAX_PHRASE_CHAT + 5), 'deux', 'trois', 'quatre'],
    });
    expect(lu.nom).toBeNull();
    expect(lu.accueil).toBe('a'.repeat(MAX_ACCUEIL_CHAT));
    expect(lu.phrases).toEqual(['p'.repeat(MAX_PHRASE_CHAT), 'deux', 'trois']);
    expect(lu.phrases).toHaveLength(MAX_PHRASES_CHAT);
    expect(lireReglageDuChat({ nom: 'n'.repeat(MAX_NOM_CHAT + 1) }).nom).toHaveLength(MAX_NOM_CHAT);
  });

  it('🔴 le lien de confidentialité n’accepte qu’une adresse web : il s’ouvre au clic d’un visiteur', () => {
    for (const adresse of ['javascript:alert(1)', 'data:text/html,x', 'exemple.test/vie', '//exemple.test', 'https://', ' ']) {
      expect(lireReglageDuChat({ confidentialite: adresse }).confidentialite, adresse).toBeNull();
    }
    expect(lireReglageDuChat({ confidentialite: ' http://exemple.test/vie ' }).confidentialite).toBe('http://exemple.test/vie');
  });
});

/**
 * LE MÊME RÉGLAGE, PAR LA CONSOLE (`/tenants/:id/widgets`). 🔴 Le chat est fermé à tous sauf aux espaces de `CHAT_SITE_ESPACES` : pour
 * les autres, et pour les outils de Claude, l'écran, ses réponses et ses refus sont ceux d'avant.
 */
describe('le régler', () => {
  const SECRET = 'test-secret';
  const API = 'https://api.exemple.test';
  const ID = 'aaaaaaaa-1111-4111-8111-000000000001';
  const REGLAGE: ReglageDuChat = { nom: 'Boutique', accueil: 'Bonjour, une question ?', phrases: ['Vos horaires ?'], whatsapp: false, confidentialite: 'https://exemple.test/vie' };
  let admin = '';
  beforeAll(async () => { admin = await signSession({ userId: 'u1', tenantId: 't1', role: 'admin' }, SECRET); });

  const ligne = (sur: Partial<WidgetRow> = {}): WidgetRow => ({
    id: ID, tenantId: 't1', code: 'k7m2p3q4r5s6', nom: 'Site', phrase: 'Bonjour, je viens du site', devenir: null, agentId: null, workflowId: null,
    couleur: '#25d366', position: 'bas_droite', libelle: null, avatarUrl: null, badge: true, actif: true, maxParHeure: null, ouvre: 'whatsapp',
    chat: null, createdAt: '', updatedAt: '', ...sur,
  });
  function monter(chatDuSite: ((tenantId: string) => boolean) | undefined, widgets: WidgetRow[] = [], chatOuvert?: (tenantId: string) => Promise<void>, numero: NumeroDuWidget | null = null) {
    const ecrits: WidgetInput[] = [];
    const ecrire = async (_t: string, w: WidgetInput) => { ecrits.push(w); return ligne({ ...w }); };
    const gestion: DepsGestionWidgets = {
      widgets: { lister: async () => widgets, compter: async () => widgets.length, creer: ecrire, modifier: async (t, _id, w) => ecrire(t, w), supprimer: async () => true },
      offres: { offreDe: async () => ({ offre: 'pro', droits: DROITS.pro, retourEnBaseLe: null, agence: null }) },
      phrasesDesLiens: async () => [], messagesContenantLaPhrase: async () => 0, scenarioEtat: async () => 'ok',
    };
    const server = buildServer({
      queue: new FakeQueue(), auth: { users: { findIdentity: async () => null }, secret: SECRET },
      widgets: { gestion, numero: async () => numero, baseApi: async () => API, ...(chatDuSite ? { chatDuSite } : {}), ...(chatOuvert ? { chatOuvert } : {}) },
    });
    const appeler = async (method: 'GET' | 'POST' | 'PATCH', payload?: Record<string, unknown>) => {
      const r = await server.inject({
        method, url: `/tenants/t1/widgets${method === 'PATCH' ? `/${ID}` : ''}`, ...(payload ? { payload } : {}),
        headers: { 'content-type': 'application/json', authorization: `Bearer ${admin}` },
      });
      return { statut: r.statusCode, corps: r.json() as Record<string, unknown> };
    };
    return { appeler, ecrits, gestion };
  }
  const NEUF = { nom: 'Site', phrase: 'Bonjour, je viens du site' };

  it('un espace de la liste ouvre le chat : le réglage s’écrit, et la console reçoit de quoi le montrer et l’essayer', async () => {
    const m = monter((t) => t === 't1');
    const cree = await m.appeler('POST', { ...NEUF, ouvre: 'site', chat: { ...REGLAGE, nom: '  Boutique ', confidentialite: '' } });
    expect(cree.statut).toBe(201);
    expect(m.ecrits).toEqual([expect.objectContaining({ ouvre: 'site', chat: { ...REGLAGE, confidentialite: null } })]);
    expect(cree.corps.widget).toMatchObject({
      chat: { ouvre: 'site', reglage: { ...REGLAGE, confidentialite: null }, essai: `${API}/chat/k7m2p3q4r5s6/essai` },
    });
  });

  it('🔴 un chat ouvert se signale (son crédit de bienvenue) ; une bulle WhatsApp, un chat éteint ou un refus, non (2026-12-24)', async () => {
    const signales: string[] = [];
    const signaler = async (t: string) => { signales.push(t); };
    const m = monter(() => true, [ligne()], signaler);
    await m.appeler('POST', { ...NEUF, phrase: 'Bonjour depuis la vitrine' });
    await m.appeler('PATCH', { nom: 'Blog' });
    await m.appeler('PATCH', { ouvre: 'site', actif: false });
    await m.appeler('PATCH', { ouvre: 'site', phrase: '' });
    expect(signales).toEqual([]);
    expect((await m.appeler('PATCH', { ouvre: 'site' })).statut).toBe(200);
    expect((await m.appeler('POST', { ...NEUF, phrase: 'Bonjour depuis la boutique', ouvre: 'site' })).statut).toBe(201);
    expect(signales).toEqual(['t1', 't1']);
  });

  it('🔴 le crédit qui échoue n’empêche jamais d’enregistrer le chat (2026-12-24)', async () => {
    const m = monter(() => true, [], async () => { throw new Error('base muette'); });
    expect((await m.appeler('POST', { ...NEUF, ouvre: 'site' })).statut).toBe(201);
    expect(m.ecrits).toHaveLength(1);
  });

  it('🔴 modifier autre chose garde le chat, et le chat se modifie seul', async () => {
    const m = monter(() => true, [ligne({ ouvre: 'site', chat: REGLAGE })]);
    expect((await m.appeler('PATCH', { nom: 'Blog' })).statut).toBe(200);
    expect((await m.appeler('PATCH', { chat: { ...REGLAGE, accueil: null } })).statut).toBe(200);
    expect((await m.appeler('PATCH', { ouvre: 'whatsapp' })).statut).toBe(200);
    expect(m.ecrits.map((w) => [w.nom, w.ouvre, w.chat])).toEqual([
      ['Blog', 'site', REGLAGE], ['Site', 'site', { ...REGLAGE, accueil: null }], ['Site', 'whatsapp', REGLAGE],
    ]);
  });

  it('la liste dit que le choix existe, et rend le réglage par défaut d’un widget jamais réglé', async () => {
    const liste = (await monter(() => true, [ligne()]).appeler('GET')).corps as { chat?: boolean; widgets: { chat?: unknown }[] };
    expect(liste.chat).toBe(true);
    expect(liste.widgets[0]!.chat).toEqual({ ouvre: 'whatsapp', reglage: DEFAUT, essai: `${API}/chat/k7m2p3q4r5s6/essai` });
  });

  it('🔴 elle dit aussi qu’un numéro WhatsApp est relié : l’icône WhatsApp du chat ne se propose qu’alors, et jamais hors du Live Chat', async () => {
    const RELIE = { displayPhoneNumber: '+44 1887 593342', delieLe: null };
    const dit = async (numero: NumeroDuWidget | null, ouvert = true) => (await monter(() => ouvert, [], undefined, numero).appeler('GET')).corps;
    expect(await dit(RELIE)).toEqual({ widgets: [], limite: DROITS.pro.limites.widgets, chat: true, whatsapp: true });
    for (const sans of [null, { ...RELIE, delieLe: '2026-12-25T10:00:00.000Z' }, { displayPhoneNumber: null, delieLe: null }]) {
      expect(await dit(sans)).not.toHaveProperty('whatsapp');
    }
    expect(Object.keys(await dit(RELIE, false)).sort()).toEqual(['limite', 'widgets']);
  });

  it('🔴 un espace hors de la liste ne voit rien et ne règle rien : la réponse et le refus d’avant', async () => {
    for (const ferme of [undefined, () => false, (t: string) => t === 't2']) {
      const m = monter(ferme, [ligne({ ouvre: 'site', chat: REGLAGE })]);
      const { corps } = await m.appeler('GET');
      expect(Object.keys(corps).sort()).toEqual(['limite', 'widgets']);
      expect((corps.widgets as object[])[0]).not.toHaveProperty('chat');
      expect(await m.appeler('POST', { ...NEUF, ouvre: 'site' })).toMatchObject({ statut: 400, corps: { error: 'Champ inconnu : ouvre.' } });
      expect(await m.appeler('PATCH', { chat: REGLAGE })).toMatchObject({ statut: 400, corps: { error: 'Champ inconnu : chat.' } });
      // Éteindre reste possible, et ne perd pas son réglage.
      expect((await m.appeler('PATCH', { actif: false })).statut).toBe(200);
      expect(m.ecrits).toEqual([expect.objectContaining({ actif: false, ouvre: 'site', chat: REGLAGE })]);
    }
  });

  it('🔴 Claude ne l’apprend pas par ses outils : la même gestion, sans la porte de la console, refuse ces champs', async () => {
    const { gestion, ecrits } = monter(() => true);
    expect(await creerWidget(gestion, 't1', { ...NEUF, ouvre: 'site' })).toMatchObject({ ok: false, statut: 400, erreur: 'Champ inconnu : ouvre.' });
    expect(ecrits).toEqual([]);
  });

  it('ce qui ne tient pas dans les bornes est refusé, avec de quoi le corriger', async () => {
    const m = monter(() => true);
    for (const [chat, attendu] of [
      [{ ...REGLAGE, accueil: 'a'.repeat(MAX_ACCUEIL_CHAT + 1) }, /accueil/],
      [{ ...REGLAGE, phrases: ['a', 'b', 'c', 'd'] }, /phrases/],
      [{ ...REGLAGE, phrases: ['p'.repeat(MAX_PHRASE_CHAT + 1)] }, /phrases/],
      [{ ...REGLAGE, confidentialite: 'javascript:alert(1)' }, /confidentialité/],
      [{ ...REGLAGE, nom: 'n'.repeat(MAX_NOM_CHAT + 1) }, /nom/],
    ] as const) {
      const r = await m.appeler('POST', { ...NEUF, ouvre: 'site', chat });
      expect([r.statut, String(r.corps.error)]).toEqual([400, expect.stringMatching(attendu)]);
    }
    expect((await m.appeler('POST', { ...NEUF, ouvre: 'ailleurs' })).statut).toBe(400);
    expect(m.ecrits).toEqual([]);
  });

  it('🔴 la production ouvre le réglage aux mêmes espaces que la porte du chat', () => {
    const index = readFileSync('src/index.ts', 'utf8');
    expect(index).toContain('chatDuSite: (tenant) => espacesDuChat.has(tenant),');
    expect(index).toContain('espacesDuChat.has(w.tenantId)');
  });
});
