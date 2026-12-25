import { mcpAgenceInerte } from './routes-inertes';
import { describe, expect, it } from 'vitest';
import Fastify, { type FastifyRequest } from 'fastify';
import { registerMcp } from '../src/http/mcp';
import { GardeUsageMemoire } from './aide/usage';
import { reponseDuMarchand, texteDuMarchand } from '../src/mcp/marchand';
import { OUTILS_DE_VENTE } from '../src/mcp/vente';
import { corpsRefusFonction, phraseLimite } from '../src/offres/refus';
import { config } from '../src/config';
import type { DepsMcp } from '../src/mcp/outils';
import type { Parole } from '../src/agences/parole';

const PAUL: Parole = { nom: 'Agence Paul', console: 'https://paul.agences.exemple', notreConsole: config.APP_URL.replace(/\/+$/, '') };
const appel = (name: string) => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name } });
const rendu = (...textes: string[]) => ({ jsonrpc: '2.0', id: 1, result: { content: textes.map((text) => ({ type: 'text', text })), isError: false } });

const bouchon = (): unknown => new Proxy(function () {} as never, {
  get: (_c, p) => (typeof p === 'symbol' || p === 'then' ? undefined : bouchon()),
  apply: () => bouchon(),
});

async function demander(parole: Parole | null, method: string): Promise<string> {
  const app = Fastify();
  const garde = async (req: FastifyRequest): Promise<void> => {
    Object.assign(req, { auth: { tenantId: 't1' }, apiScopes: ['mcp:read', 'mcp:write'], apiPersonne: { userId: 'u1', autorisationId: null } });
  };
  const deps = bouchon() as DepsMcp;
  registerMcp(app, deps, [garde], new GardeUsageMemoire(), null, async (t) => (t === 't1' ? parole : null), mcpAgenceInerte);
  const r = await app.inject({ method: 'POST', url: '/mcp', payload: { jsonrpc: '2.0', id: 1, method } });
  await app.close();
  return r.body;
}

describe('Claude chez le client d’une agence', () => {
  it('🔴 la route : le serveur et ses outils portent le nom de l’agence, sans outil de vente ni prix à nous', async () => {
    const accueil = await demander(PAUL, 'initialize');
    expect(accueil).toContain('Agence Paul console');
    expect(accueil).not.toMatch(/messaging ?me/i);
    const liste = await demander(PAUL, 'tools/list');
    const outils = (JSON.parse(liste) as { result: { tools: Array<{ name: string; description: string; inputSchema: { properties?: Record<string, unknown> } }> } }).result.tools;
    expect(outils.length).toBeGreaterThan(200);
    expect(outils.filter((o) => OUTILS_DE_VENTE.has(o.name))).toEqual([]);
    expect(liste).not.toMatch(/messaging ?me\b|messagingme[._]|€\s?\d/i);
    const relier = outils.find((o) => o.name === 'start_whatsapp_connection')!;
    expect(relier.inputSchema.properties).toEqual({});
    expect(relier.description).not.toMatch(/provided|take_credit_line/);
  });

  it('chez nous, rien ne change', async () => {
    expect(await demander(null, 'initialize')).toContain('Messaging Me console');
    expect(await demander(null, 'tools/list')).toContain('"buy_credit"');
  });

  it('🔴 un refus d’offre renvoie à l’agence, jamais à notre page', () => {
    const refus = JSON.parse(texteDuMarchand('create_scenario', JSON.stringify(corpsRefusFonction('scenarios')), PAUL)) as Record<string, string>;
    expect(refus.error).toBe('Votre offre ne comprend pas le constructeur de scénarios. Voyez avec Agence Paul, qui tient la formule de cet espace.');
    expect(refus.upgradeUrl).toBe('https://paul.agences.exemple/support');
    expect(texteDuMarchand('create_contact', phraseLimite('contacts', 100), PAUL)).toMatch(/^Limite de votre offre atteinte : 100 contacts[^.]*\. Voyez avec Agence Paul/);
  });

  it('🔴 le lien de connexion du numéro s’ouvre chez l’agence, et les prix du numéro sont tus', () => {
    const lu = texteDuMarchand('start_whatsapp_connection', JSON.stringify({
      url: `${PAUL.notreConsole}/brancher#jeton.abc-1`, consigne: 'Donne le lien. Un numéro fourni coûte 3,50 € HT par mois. La page dure une heure.',
    }, null, 2), PAUL);
    expect(JSON.parse(lu)).toEqual({ url: 'https://paul.agences.exemple/brancher#jeton.abc-1', consigne: 'Donne le lien. La page dure une heure.' });
  });

  it('un numéro britannique est une donnée : l’état du compte et celui de la mise en service le gardent', () => {
    for (const outil of ['get_account_status', 'get_setup_state']) {
      expect(JSON.parse(texteDuMarchand(outil, JSON.stringify({ numero: { affiche: '+44 7700 900123' } }), PAUL)), outil).toEqual({ numero: { affiche: '+44 7700 900123' } });
    }
    expect(texteDuMarchand('get_account_status', JSON.stringify({ verifiedName: 'Tout à 1 €' }), PAUL)).toContain('Tout à 1 €');
  });

  it('🔴 les données de la boutique passent telles quelles : un prix, un guillemet, une image', () => {
    const fiche = { titre: 'Abonnement', texte: 'La box coûte 20 € HT par mois. Elle est "sans engagement".\nVoir https://boutique.test/box' };
    const image: { type: string; text?: string; data?: string } = { type: 'image', data: 'TWVzc2FnaW5nIE1l' };
    const r = reponseDuMarchand(appel('list_knowledge'), { result: { content: [{ type: 'text', text: JSON.stringify(fiche, null, 2) }, image] } }, PAUL);
    expect(JSON.parse(r.result.content[0]!.text!)).toEqual(fiche);
    expect(r.result.content[1]).toEqual(image);
  });

  it('l’écran d’une écriture mène à la console de l’agence', () => {
    const r = reponseDuMarchand(appel('create_tag'), rendu('{"id":"1"}', JSON.stringify({ ecran: `${PAUL.notreConsole}/contacts?onglet=tags` })), PAUL);
    expect(r.result.content.map((b) => b.text)).toEqual(['{"id":"1"}', '{"ecran":"https://paul.agences.exemple/contacts?onglet=tags"}']);
  });
});
