import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import type { DepsMcp } from '../src/mcp/outils';
import { traiterMessage } from '../src/mcp/serveur';
import { ACHATS_DU_COMPTE, OUTILS_DE_VENTE } from '../src/mcp/vente';
import { ACTIONS_D_ACHAT } from '../src/mise-en-ligne/envois';
import { proposer } from '../src/mise-en-ligne/mise-en-ligne';
import type { OffreEspace, SourceOffres } from '../src/offres/offre.pg';
import { DROITS } from '../src/offres/offres';
import { bouchon, releverLesRefus } from './aide/routes-refusees';
import { CSM, T, monter } from './mise-en-ligne-fixtures';

/**
 * 🔴 LA FORMULE, LE NUMÉRO FOURNI ET LA LIGNE DE CRÉDIT SE RÈGLENT DEPUIS LE COMPTE (comptes à plusieurs numéros, lot 2) : un
 * numéro ajouté à un compte ne les achète par aucune des trois portes (les routes, relevées sur le registre ; les outils de
 * Claude et du CSM ; le « oui » d'une mise en ligne). Son crédit d'IA, son crédit de messages et l'abonnement de son propre
 * numéro lui restent. Le principal et l'espace seul passent partout comme avant.
 */
const CODE = 'gere_par_le_compte';
const PHRASE = 'Cela se règle depuis le compte : ouvrez l’espace de votre premier numéro.';
const source = (compte?: OffreEspace['compte']): SourceOffres =>
  ({ offreDe: async () => ({ offre: 'pro', droits: DROITS.pro, retourEnBaseLe: null, agence: null, ...(compte ? { compte } : {}) }) });
const AJOUTE = source({ principalId: 'p', ajoute: true });
const PRINCIPAL = source({ principalId: 't1', ajoute: false });

describe('les routes', () => {
  it('🔴 depuis un numéro ajouté : ni formule, ni numéro fourni, ni ligne de crédit, et rien d’autre dans le registre', async () => {
    const r = await releverLesRefus(AJOUTE, CODE);
    const offre = r.routes.filter((cle) => cle.startsWith('offrePaiement ') && cle.split(' ')[1] !== 'GET');
    expect(offre.length).toBeGreaterThan(5);
    expect(r.refusees.sort()).toEqual([
      ...offre, 'numeroFourni POST /numero-fourni', 'numeroFourni POST /numero-fourni/remplacer', 'creditWhatsapp POST /credit-whatsapp/option',
    ].sort());
    expect(r.phrases).toEqual([PHRASE]);
    // Ce qui lui reste, relevé dans le registre : le crédit de l'IA, celui des messages, relier son numéro.
    for (const garde of ['creditWhatsapp POST /credit-whatsapp/achat', 'numeroFourni POST /application/relier']) expect(r.routes, garde).toContain(garde);
    expect(r.routes.some((cle) => cle.startsWith('creditPaiement POST '))).toBe(true);
  });

  it('🔴 le principal et l’espace seul ne sont refusés nulle part', async () => {
    expect((await releverLesRefus(PRINCIPAL, CODE)).refusees).toEqual([]);
    expect((await releverLesRefus(source(), CODE)).refusees).toEqual([]);
  });
});

describe('les outils de Claude et du CSM', () => {
  const qui = { tenantId: 't1', scopes: ['mcp:read', 'mcp:write'], personne: { userId: 'u', autorisationId: 'a' }, acces: 'oauth:a' };
  const deps = (offres: SourceOffres): DepsMcp => new Proxy({}, {
    get: (_c, p) => (typeof p === 'symbol' || p === 'then' ? undefined : p === 'offres' ? offres
      : p === 'numero' ? { abonnement: async () => null, suiteDuPro: async () => null } : bouchon()),
  }) as DepsMcp;
  const appel = async (offres: SourceOffres, name: string): Promise<string> =>
    JSON.stringify(await traiterMessage(deps(offres), qui, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: {} } }).catch((e: unknown) => String(e)));

  it('🔴 la formule et la ligne de crédit se refusent depuis un numéro ajouté ; le crédit et l’abonnement de son numéro restent', async () => {
    expect([...ACHATS_DU_COMPTE].sort()).toEqual(['change_plan_quantity', 'return_number_at_plan_end', 'set_pro_cancellation', 'start_pro_now', 'subscribe_pro', 'take_credit_line']);
    for (const nom of OUTILS_DE_VENTE) {
      const r = await appel(AJOUTE, nom);
      expect(r.includes(CODE), nom).toBe(ACHATS_DU_COMPTE.has(nom));
      if (ACHATS_DU_COMPTE.has(nom)) expect(r, nom).toContain(PHRASE);
    }
  });

  it('🔴 le principal et l’espace seul ne sont refusés par aucun', async () => {
    for (const nom of OUTILS_DE_VENTE) for (const s of [PRINCIPAL, source()]) expect(await appel(s, nom), nom).not.toContain(CODE);
  });
});

describe('le « oui » d’une mise en ligne', () => {
  type Demande = Parameters<typeof proposer>[3][number];
  const DEMANDES: Record<string, Demande> = {
    quantite_offre: { type: 'quantite_offre', objet: 'sieges', depuis: 0, cible: 1 },
    resiliation_pro: { type: 'resiliation_pro', resilier: true },
    demarrer_pro: { type: 'demarrer_pro' },
    changer_formule: { type: 'changer_formule', vers: 'solo', periodicite: 'mois' },
  };
  const avec = (offres: SourceOffres) => {
    const m = monter({ offre: 'pro' });
    return { ...m.deps, repondeur: { ...m.deps.repondeur, offres } };
  };

  it('🔴 aucune action sur la formule ne se prépare depuis un numéro ajouté ; depuis le principal, comme avant', async () => {
    expect(Object.keys(DEMANDES).sort()).toEqual([...ACTIONS_D_ACHAT].sort());
    for (const [nom, d] of Object.entries(DEMANDES)) {
      expect(await proposer(avec(AJOUTE), T, CSM, [d]), nom).toMatchObject({ ok: false, statut: 409, erreur: PHRASE, details: { code: CODE } });
      const principal = await proposer(avec(PRINCIPAL), T, CSM, [d]).catch((e: unknown) => e);
      expect(JSON.stringify(principal), nom).not.toContain(CODE);
    }
  });
});

describe('l’essai gratuit, une fois par compte', () => {
  it('🔴 le serveur lit « a déjà eu un abonnement » sur le COMPTE, pas sur l’espace seul', () => {
    const index = readFileSync('src/index.ts', 'utf8');
    expect(index).toMatch(/dejaEuUnAbonnement: \(tenant\) => abonnementsOffre\.dejaDansLeCompte\(tenant\),/);
    expect(index).not.toMatch(/dejaEuUnAbonnement: async \(tenant\) => \(await abonnementsOffre\.deLEspace/);
  });
});
