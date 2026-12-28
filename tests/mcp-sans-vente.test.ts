import { describe, it, expect } from 'vitest';
import { OUTILS, outilsPour, type DepsMcp } from '../src/mcp/outils';
import { OUTILS_DE_L_ETAPE } from '../src/mcp/mise-en-service';
import { INSTRUCTIONS_MCP, instructionsMcp, traiterMessage, type ContexteMcp } from '../src/mcp/serveur';
import { LIGNE_DE_CREDIT_AVANT_LE_LIEN, OUTILS_DE_VENTE, PAGE_TARIFS, sansLienDeVente } from '../src/mcp/vente';
import { OUTILS_HORS_OPENAI } from '../src/mcp/openai';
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

describe('le démarrage en tête de tools/list', () => {
  const demarrage: string[] = ['get_setup_state', ...Object.values(OUTILS_DE_L_ETAPE).flat()];

  it('🔴 la mise en service d’abord, dans l’ordre de ses étapes, le lien du numéro juste après l’état', async () => {
    const noms = await lister(tout);
    expect(noms.slice(0, 3)).toEqual(['get_setup_state', 'start_whatsapp_connection', 'watch_whatsapp_connection']);
    expect(noms.slice(0, demarrage.length)).toEqual(demarrage);
  });

  it('🔴 rien n’est ajouté, retiré ni doublé, et le reste garde l’ordre du catalogue', async () => {
    for (const ctx of [tout, { ...tout, sansVente: true }, { ...tout, scopes: ['mcp:read'] }, { ...tout, personne: null }]) {
      const noms = await lister(ctx);
      const catalogue = outilsPour(ctx).map((o) => o.nom);
      expect([...noms].sort()).toEqual([...catalogue].sort());
      expect(noms.filter((n) => !demarrage.includes(n))).toEqual(catalogue.filter((n) => !demarrage.includes(n)));
      expect(noms.slice(0, noms.filter((n) => demarrage.includes(n)).length)).toEqual(demarrage.filter((n) => catalogue.includes(n)));
    }
  });
});

describe('les 512 premiers caractères des instructions se suffisent', () => {
  // OpenAI (« custom MCP server ») : « Keep the first 512 characters self-contained ». Le texte d'une agence s'ajoute après.
  it('🔴 le démarrage, la règle de réponse et l’attente y sont, texte commun comme texte d’OpenAI, plafonds dits ou non', () => {
    for (const o of [{}, { sansPlafonds: true }, { sansOffre: true }, { sansOffre: true, sansPlafonds: true }]) {
      const debut = instructionsMcp(Date.UTC(2027, 0, 5), o).slice(0, 512);
      for (const mot of ['get_setup_state is the starting point: it tells what is done and the next step.', 'list_conversations, then get_conversation', '24-hour customer service window is open before any reply is attempted.', 'wait_for_messages']) {
        expect(debut, JSON.stringify(o)).toContain(mot);
      }
      expect(debut.indexOf('get_setup_state')).toBeLessThan(debut.indexOf('list_conversations'));
    }
  });
});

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

  it('avec le drapeau, exactement les outils masqués en moins, ceux de vente compris', async () => {
    const sans = await lister({ ...tout, sansVente: true });
    expect(OUTILS.map((o) => o.nom).filter((n) => !sans.includes(n)).sort()).toEqual([...OUTILS_HORS_OPENAI].sort());
    for (const n of OUTILS_DE_VENTE) expect(sans, n).not.toContain(n);
  });

  it('🔴 la connexion du numéro : la même description pour tous, sans prix ni numéro fourni ; sans vente, sans l’outil qui vend', async () => {
    const decrire = async (ctx: ContexteMcp): Promise<string> => {
      const rep = await traiterMessage(bouchon() as DepsMcp, ctx, { jsonrpc: '2.0', id: 1, method: 'tools/list' });
      return (rep as { result: { tools: Array<{ name: string; description: string }> } }).result.tools
        .find((t) => t.name === 'start_whatsapp_connection')!.description;
    };
    const [claude, chatgpt] = [await decrire(tout), await decrire({ ...tout, sansVente: true })];
    for (const d of [claude, chatgpt]) expect(d).not.toMatch(/€|fourni|provided/);
    expect(claude).toContain(LIGNE_DE_CREDIT_AVANT_LE_LIEN);
    expect(chatgpt).not.toContain(LIGNE_DE_CREDIT_AVANT_LE_LIEN);
    for (const n of OUTILS_DE_VENTE) expect(chatgpt, n).not.toContain(n);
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
