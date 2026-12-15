import { describe, it, expect } from 'vitest';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { traiterMessage, type ContexteMcp } from '../src/mcp/serveur';
import { OUTILS_DE_VENTE, PAGE_TARIFS, sansLienDeVente } from '../src/mcp/vente';
import { estClientOpenai } from '../src/oauth/clients';
import { adresseOffre } from '../src/offres/refus';
import { rappelDeLAbonnement } from '../src/mcp/outils-numero';

/**
 * LE CATALOGUE SANS VENTE DES CLIENTS D'OPENAI (plan `docs/superpowers/plans/2026-12-15-openai-sans-vente.md`) : dans
 * ChatGPT et Codex, rien ne se vend (règle 5.1 de l'annuaire d'OpenAI) ; Claude, une clé et le CSM gardent tout.
 */
const bouchon = (): unknown => new Proxy(function () {} as never, {
  get: (_c, p) => (typeof p === 'symbol' || p === 'then' ? undefined : bouchon()),
  apply: () => bouchon(),
});
const tout = { tenantId: 't', scopes: ['mcp:read', 'mcp:write'], personne: { userId: 'u', autorisationId: 'a' }, acces: 'oauth:a' };
const lister = async (ctx: ContexteMcp): Promise<string[]> => {
  const rep = await traiterMessage(bouchon() as DepsMcp, ctx, { jsonrpc: '2.0', id: 1, method: 'tools/list' });
  return (rep as { result: { tools: Array<{ name: string }> } }).result.tools.map((t) => t.name);
};

describe('qui est un client d’OpenAI', () => {
  it('la fiche d’identité ou l’adresse de retour chez openai.com ou chatgpt.com, sous-domaines compris', () => {
    expect(estClientOpenai({ id: 'https://chatgpt.com/oauth/fiche', hote: null })).toBe(true);
    expect(estClientOpenai({ id: 'https://auth.openai.com/mcp/client.json', hote: null })).toBe(true);
    expect(estClientOpenai({ id: 'mcl_abcdefabcdefabcdefabcdefabcdefab', hote: 'chatgpt.com' })).toBe(true);
    expect(estClientOpenai({ id: 'https://exemple.fr/fiche', hote: 'platform.openai.com' })).toBe(true);
    // Codex en ligne de commande : un client enregistré, retour en boucle locale, reconnu à son nom déclaré.
    expect(estClientOpenai({ id: 'mcl_abcdefabcdefabcdefabcdefabcdefab', hote: '127.0.0.1', nom: 'Codex' })).toBe(true);
  });

  it('pas Claude, ni un client enregistré ailleurs, ni un domaine qui ne fait que ressembler', () => {
    expect(estClientOpenai({ id: 'https://claude.ai/oauth/claude-code-client-metadata', hote: null })).toBe(false);
    expect(estClientOpenai({ id: 'https://claude.ai/oauth/mcp-oauth-client-metadata', hote: 'claude.ai' })).toBe(false);
    expect(estClientOpenai({ id: 'mcl_abcdefabcdefabcdefabcdefabcdefab', hote: 'localhost' })).toBe(false);
    expect(estClientOpenai({ id: 'https://chatgpt.com.exemple.fr/fiche', hote: 'notopenai.com' })).toBe(false);
    expect(estClientOpenai({ id: 'https://pas-une-adresse', hote: null })).toBe(false);
    expect(estClientOpenai({ id: 'mcl_abcdefabcdefabcdefabcdefabcdefab', hote: 'localhost', nom: 'Claude Code' })).toBe(false);
    expect(estClientOpenai({ id: 'mcl_abcdefabcdefabcdefabcdefabcdefab', hote: 'localhost', nom: 'Codexia CRM' })).toBe(false);
  });
});

describe('tools/list et tools/call d’un client sans vente', () => {
  it('chaque outil de vente existe (aucun nom mort dans la liste)', () => {
    const noms = new Set(OUTILS.map((o) => o.nom));
    for (const n of OUTILS_DE_VENTE) expect(noms.has(n), n).toBe(true);
  });

  it('🔴 sans le drapeau (Claude, une clé, le CSM), le catalogue entier, comme avant', async () => {
    expect((await lister(tout)).length).toBe(OUTILS.length);
    expect((await lister({ ...tout, sansVente: false })).length).toBe(OUTILS.length);
  });

  it('avec le drapeau, exactement les outils de vente en moins', async () => {
    const sans = await lister({ ...tout, sansVente: true });
    expect(OUTILS.map((o) => o.nom).filter((n) => !sans.includes(n)).sort()).toEqual([...OUTILS_DE_VENTE].sort());
  });

  it('🔴 la connexion du numéro n’annonce ni n’accepte les modes payants (numéro fourni) ; Claude les garde', async () => {
    const decrire = async (ctx: ContexteMcp) => {
      const rep = await traiterMessage(bouchon() as DepsMcp, ctx, { jsonrpc: '2.0', id: 1, method: 'tools/list' });
      type Outil = { name: string; description: string; inputSchema: { properties: { mode: { enum: string[] } } } };
      return (rep as { result: { tools: Outil[] } }).result.tools.filter((t) => /^(start|watch)_whatsapp_connection$/.test(t.name));
    };
    for (const t of await decrire({ ...tout, sansVente: true })) {
      expect(t.inputSchema.properties.mode.enum, t.name).not.toContain('fourni');
      expect(t.inputSchema.properties.mode.enum, t.name).not.toContain('fourni_application');
      expect(t.inputSchema.properties.mode.enum, t.name).toContain('apporte');
    }
    const sansVente = (await decrire({ ...tout, sansVente: true })).find((t) => t.name === 'start_whatsapp_connection')!;
    expect(sansVente.description).not.toMatch(/€|take_credit_line|fourni/);
    for (const t of await decrire(tout)) expect(t.inputSchema.properties.mode.enum, t.name).toContain('fourni');
    const deps = {
      offres: { offreDe: async () => ({ droits: { fonctions: new Set() } }) },
      numero: { abonnement: async () => null, suiteDuPro: async () => null },
      application: { filiere: async () => 'api' },
    } as unknown as DepsMcp;
    for (const nom of ['start_whatsapp_connection', 'watch_whatsapp_connection']) {
      const rep = await traiterMessage(deps, { ...tout, sansVente: true }, {
        jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: nom, arguments: { mode: 'fourni' } },
      });
      const r = rep as { result: { isError: boolean; content: Array<{ text: string }> } };
      expect(r.result.isError, nom).toBe(true);
      expect(r.result.content[0]!.text, nom).toMatch(/console Messaging Me/);
    }
  });

  it('un outil de vente appelé sans vente est refusé comme inconnu, sans s’exécuter', async () => {
    const rep = await traiterMessage(bouchon() as DepsMcp, { ...tout, sansVente: true }, {
      jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'buy_credit', arguments: {} },
    });
    expect((rep as { error?: { message: string } }).error?.message).toMatch(/outil inconnu/);
  });

  it('🔴 le refus d’une fonction hors de l’offre renvoie vers la page des tarifs, jamais vers l’Offre de la console', async () => {
    // Un outil réservé à une fonction de l'offre, sur un espace qui ne l'a pas : le refus porte le lien de l'offre.
    const outil = OUTILS.find((o) => o.fonction !== null && o.scope === 'mcp:read')!;
    const deps = {
      offres: { offreDe: async () => ({ droits: { fonctions: new Set() } }) },
      numero: { abonnement: async () => null, suiteDuPro: async () => null },
    } as unknown as DepsMcp;
    const appel = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: outil.nom, arguments: {} } };
    const claude = JSON.stringify(await traiterMessage(deps, tout, appel));
    const chatgpt = JSON.stringify(await traiterMessage(deps, { ...tout, sansVente: true }, appel));
    expect(claude).toContain(adresseOffre());
    expect(chatgpt).not.toContain(adresseOffre());
    expect(chatgpt).toContain(PAGE_TARIFS);
  });
});

describe('les liens et les rappels sans vente', () => {
  it('l’Offre de la console devient la page des tarifs, onglets et JSON imbriqué compris, et la réponse reste du JSON', () => {
    const imbrique = JSON.stringify({ action: `${adresseOffre()}?tab=credit`, autre: `${adresseOffre()}s/x` });
    const rep = { content: [{ type: 'text', text: imbrique }], structuredContent: { action: adresseOffre() } };
    const propre = sansLienDeVente(rep);
    expect(JSON.parse(propre.content[0]!.text)).toEqual({ action: PAGE_TARIFS, autre: `${adresseOffre()}s/x` });
    expect(propre.structuredContent.action).toBe(PAGE_TARIFS);
  });

  it('une adresse de l’Offre en prose, suivie d’une ponctuation, est réécrite et la ponctuation gardée', () => {
    const rep = { content: [{ type: 'text', text: `voyez les offres (${adresseOffre()}). Ou ${adresseOffre()}, ou ${adresseOffre()};` }] };
    expect(sansLienDeVente(rep).content[0]!.text).toBe(`voyez les offres (${PAGE_TARIFS}). Ou ${PAGE_TARIFS}, ou ${PAGE_TARIFS};`);
  });

  it('une réponse sans lien de vente revient telle quelle', () => {
    const rep = { content: [{ type: 'text', text: 'rien à changer' }] };
    expect(sansLienDeVente(rep)).toBe(rep);
  });

  it('le rappel d’un numéro impayé dit de régler dans la console, sans outil ; celui de Claude ne change pas', () => {
    const etat = { etat: 'en_retard', coupureLe: null } as unknown as Parameters<typeof rappelDeLAbonnement>[0];
    expect(rappelDeLAbonnement(etat)).toContain('resubscribe_number');
    expect(rappelDeLAbonnement(etat, true)).not.toMatch(/resubscribe_number|€/);
    expect(rappelDeLAbonnement(etat, true)).toContain('console Messaging Me');
    // Les deux rappels d'un numéro aux envois coupés : abonnement terminé, ou impayé.
    const termine = { etat: 'suspendu', finiLe: new Date('2026-12-01'), liberationLe: new Date('2026-12-08') } as unknown as Parameters<typeof rappelDeLAbonnement>[0];
    const impaye = { etat: 'suspendu', finiLe: null, liberationLe: null } as unknown as Parameters<typeof rappelDeLAbonnement>[0];
    for (const e of [termine, impaye]) {
      expect(rappelDeLAbonnement(e)).toContain('resubscribe_number');
      expect(rappelDeLAbonnement(e, true)).not.toMatch(/resubscribe_number|€/);
      expect(rappelDeLAbonnement(e, true)).toContain('console Messaging Me');
    }
  });
});
