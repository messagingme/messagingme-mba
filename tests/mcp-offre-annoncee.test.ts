import { afterEach, describe, it, expect } from 'vitest';
import { config } from '../src/config';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { phraseDeLOffre, traiterMessage } from '../src/mcp/serveur';
import { fonctionAnnoncee, offreAnnonceeDeLaFonction, offreDeLOutil } from '../src/offres/offre-des-outils';
import { DROITS, ORDRE_DES_OFFRES } from '../src/offres/offres';
import { consigneDeLaConsole, fichiersDuCsm } from '../src/csm/consigne';
import { chercherOutils, decrireOutil } from '../src/csm/console/outils';
import { dossierDuCsm } from '../scripts/plugin/generer';

/**
 * PARITÉ DES DEUX CSM, LOT 3 : L'OFFRE ANNONCÉE (plan `docs/superpowers/plans/2026-12-18-parite-offre-annoncee.md`). Un outil
 * fermé à la Free ne refusait qu'à l'appel : sa description dit désormais la plus petite offre qui l'ouvre, dérivée de
 * `DROITS`, le Solo seulement en vente ; et la compétence du plugin nomme le Solo dans sa liste des offres.
 */
const avant = { cle: config.STRIPE_SECRET_KEY, mois: config.STRIPE_PRIX_SOLO_MOIS, an: config.STRIPE_PRIX_SOLO_AN };
const mettreSoloEnVente = (): void => {
  config.STRIPE_SECRET_KEY = 'sk_test_offre_annoncee';
  config.STRIPE_PRIX_SOLO_MOIS = 'price_solo_mois';
  config.STRIPE_PRIX_SOLO_AN = 'price_solo_an';
};
afterEach(() => {
  config.STRIPE_SECRET_KEY = avant.cle;
  config.STRIPE_PRIX_SOLO_MOIS = avant.mois;
  config.STRIPE_PRIX_SOLO_AN = avant.an;
});

const outil = (nom: string) => {
  const o = OUTILS.find((x) => x.nom === nom);
  if (!o) throw new Error(`${nom} absent du catalogue`);
  return o;
};

/** Le VRAI `tools/list`, pour un jeton qui a tout : un bouchon suffit aux dépendances (comme `mcp-repertoire`). */
async function liste(sansVente = false): Promise<Array<{ name: string; description: string }>> {
  const bouchon = (): unknown => new Proxy(function () {} as never, {
    // Les événements MCP fermés, le cas général : ouverts, `wait_for_messages` dit d'abord l'abonnement (`tests/evenements-ia.test.ts`).
  get: (_c, p) => (typeof p === 'symbol' || p === 'then' ? undefined : p === 'ouvertA' ? () => false : bouchon()),
    apply: () => bouchon(),
  });
  const ctx = { tenantId: 't', scopes: ['mcp:read', 'mcp:write'], personne: { userId: 'u', autorisationId: 'a' }, acces: 'oauth:a', sansVente };
  const rep = await traiterMessage(bouchon() as DepsMcp, ctx, { jsonrpc: '2.0', id: 1, method: 'tools/list' });
  return (rep as { result: { tools: Array<{ name: string; description: string }> } }).result.tools;
}

describe('l’offre annoncée dans la description des outils fermés (parité des deux CSM, lot 3)', () => {
  it('🔴 la phrase se dérive de DROITS : la plus petite offre proposable qui ouvre la fonction, rien pour un outil ouvert', () => {
    let fermes = 0;
    for (const o of OUTILS) {
      const phrase = phraseDeLOffre(o, false);
      if (o.fonction === null) { expect(phrase, o.nom).toBe(''); continue; }
      // Les outils HubSpot ouverts à la console annoncent l'offre qui relie un portail (voir le test d'après).
      const fonction = fonctionAnnoncee(o)!;
      const attendue = ORDRE_DES_OFFRES.filter((x) => x !== 'solo').find((x) => DROITS[x].fonctions.has(fonction));
      if (attendue === 'base') { expect(phrase, o.nom).toBe(''); continue; }
      fermes++;
      expect(phrase, o.nom).toMatch(/^ Plan: (Pro|Business|Enterprise) or above\.$/);
      expect(phrase, o.nom).toContain({ pro: 'Pro', business: 'Business', entreprise: 'Enterprise' }[attendue as 'pro' | 'business' | 'entreprise']);
    }
    // Le catalogue a des outils fermés à la Free : une phrase qui ne s'ajoute jamais passerait ce test sans lui.
    expect(fermes).toBeGreaterThan(100);
  });

  it('🔴 les outils HubSpot ouverts à la console annoncent le Business, comme les tarifs : un Solo n’a aucun portail à y brancher', () => {
    const ouverts = OUTILS.filter((o) => o.fonction === 'console' && /_hubspot(_|$)/.test(o.nom)).map((o) => o.nom).sort();
    expect(ouverts).toEqual(['disconnect_hubspot', 'get_hubspot_state', 'set_hubspot_features', 'set_hubspot_inbox', 'set_hubspot_sync']);
    mettreSoloEnVente();
    for (const nom of ouverts) {
      expect(phraseDeLOffre(outil(nom), false), nom).toBe(' Plan: Business or above.');
      expect(offreDeLOutil(nom as Parameters<typeof offreDeLOutil>[0]), nom).toBe('business');
    }
    // Un outil de la console qui n'est pas de HubSpot garde l'offre de la console.
    expect(phraseDeLOffre(outil('launch_campaign'), false)).toBe(' Plan: Solo or above.');
  });

  it('🔴 le Solo s’annonce dès qu’il est en vente, jamais avant (la règle des refus)', () => {
    expect(phraseDeLOffre(outil('launch_campaign'), false)).toBe(' Plan: Pro or above.');
    mettreSoloEnVente();
    expect(phraseDeLOffre(outil('launch_campaign'), false)).toBe(' Plan: Solo or above.');
    expect(phraseDeLOffre(outil('connect_rcs_channel'), false)).toBe(' Plan: Enterprise or above.');
    expect(phraseDeLOffre(outil('get_setup_state'), false)).toBe('');
    expect(offreAnnonceeDeLaFonction(outil('launch_campaign').fonction!, true)).toBe('solo');
  });

  it('🔴 tools/list porte la phrase à la fin de la description de chaque outil fermé, et aucune pour un client d’OpenAI', async () => {
    mettreSoloEnVente();
    const outils = await liste();
    expect(outils.length).toBe(OUTILS.length);
    for (const t of outils) {
      const phrase = phraseDeLOffre(outil(t.name), false);
      if (phrase === '') expect(t.description, t.name).not.toMatch(/ Plan: \w+ or above\.$/);
      else expect(t.description.endsWith(phrase), t.name).toBe(true);
      // Une seule fois, et collée à la description écrite (`buy_credit`, seul outil ajusté à l'instance, est ouvert).
      const o = outil(t.name);
      if (o.selonInstance === undefined) expect(t.description, t.name).toBe(`${o.description}${phrase}`);
    }
    expect(outils.find((t) => t.name === 'launch_campaign')!.description.endsWith(' Plan: Solo or above.')).toBe(true);
    // Le catalogue sans vente (ChatGPT, Codex) n'annonce aucune offre.
    for (const t of await liste(true)) expect(t.description, t.name).not.toMatch(/ Plan: \w+ or above\.$/);
  });

  it('🔴 la compétence du plugin nomme le Solo et son prix ; la consigne de la console suit la configuration', () => {
    // Ce que le générateur du plugin PUBLIE (`dossierDuCsm`), quelle que soit la configuration du poste : le Solo, sous le
    // plafond de la compétence (la garde de `csm-methode` mesure la version de la console, sans Solo hors Stripe).
    const skill = dossierDuCsm().find((f) => f.chemin.endsWith('/SKILL.md'))!.contenu;
    expect(skill).toContain('Free (gratuite), Solo (15 € HT par mois');
    expect(skill.length).toBeLessThan(20_000);
    expect(skill.split('\n').length).toBeLessThan(500);
    expect(fichiersDuCsm({ soloEnVente: false }).find((f) => f.chemin === 'SKILL.md')!.contenu).not.toContain('Solo (');
    // Sans Stripe (la configuration des tests), la console ne propose pas une offre que son instance ne vend pas.
    expect(consigneDeLaConsole()).not.toContain('Solo (15');
    mettreSoloEnVente();
    expect(consigneDeLaConsole()).toContain('Solo (15 € HT par mois');
  });

  it('🔴 la recherche du CSM ne note pas la phrase de l’offre, et lire_outil dit la même offre que tools/list', async () => {
    mettreSoloEnVente();
    const catalogue = (await liste()).map((t) => ({ name: t.name, description: t.description, parameters: { type: 'object' } }));
    // « solo » trouvait get_plan et subscribe_pro ; la phrase ajoutée à 109 outils les noyait (relecture du lot 3).
    expect(chercherOutils('solo', catalogue).map((t) => t.nom)).toContain('subscribe_pro');
    const ecrit = OUTILS.map((o) => ({ name: o.nom, description: o.description, parameters: { type: 'object' } }));
    for (const mots of ['solo', 'plan', 'business plan', 'above', 'enterprise', 'upgrade plan']) {
      expect(chercherOutils(mots, catalogue).map((t) => t.nom), mots).toEqual(chercherOutils(mots, ecrit).map((t) => t.nom));
    }
    const campagne = catalogue.find((t) => t.name === 'launch_campaign')!;
    expect(decrireOutil(campagne).offre).toBe('solo');
    config.STRIPE_PRIX_SOLO_MOIS = '';
    expect(decrireOutil(campagne).offre).toBe('pro');
  });
});
