import { describe, it, expect } from 'vitest';
import {
  COMMANDES, DONNEE_RE, ECHANGES, ETIQUETTES, SUIVI, TOUS_LES_CHAMPS, TOUS_LES_CHAMPS_HUBSPOT, TOUTES_LES_DONNEES, casesCochees, cleDeChamp,
  donneesPermises, rangerDonnees,
} from '../web/lib/partage/donnees-agent';
import { contactPermis, creerResolveurMba, type DepsResolveurMba } from '../src/agent/resolvers/mba';
import type { ContexteAppel } from '../src/agent/executor';
import type { OutilDefini } from '../src/agent/catalog';
import { outilLireFiche } from '../src/agent/setup/couverture';
import { CHAMP_LIEN_SUIVI } from '../src/shopify/traitement';
import { CHAMP_SUIVI, estChampHubspot } from '../web/lib/partage/donnees-agent';
import { SANS_MCP } from './outils-mcp';
import { AUCUN_GESTE } from './gestes';

/**
 * CE QUE L'ADMINISTRATEUR A COCHÉ POUR « LIRE LA FICHE DU CONTACT » (Julien, 2026-12-22). Une case décochée est une donnée
 * qui ne part pas au fournisseur du modèle : ces cas passent par le VRAI résolveur, sur la fiche telle que
 * `projectionPourTiers` la rend.
 */
const FICHE = {
  nom: 'Camille Durand', tags: ['vip', 'litige'],
  champs: {
    prenom: 'Camille', nom_de_famille: 'Durand', email: 'camille@example.org', ville: 'Lyon',
    shopify_lien_suivi: 'https://suivi.example/42', hs_contact_statut: 'Client', hs_deal_montant: '1200',
  },
};
const CTX: ContexteAppel = {
  tenantId: 't1', agentId: 'ag1', sessionId: 's1', runId: 'r1', workflowId: 'wf1', waId: '33600', contact: FICHE,
  contactInconnu: 'tous', appelsRestants: 5, budgetRestantMicroEur: 10_000, deadline: Date.now() + 30_000,
};

async function lire(outputPaths: string[]) {
  const lectures: string[] = [];
  const deps = {
    lireAnalyse: async () => { lectures.push('analyse'); return null; },
    lireAchatsShopify: async () => { lectures.push('achats'); return null; },
  } as unknown as DepsResolveurMba;
  const outil: OutilDefini = {
    ...SANS_MCP, ...AUCUN_GESTE(), id: 'to1', tenantId: 't1', origin: 'mba', name: 'mba_lire_contact', description: '', params: [],
    binding: { handler: 'lire_contact' }, sourceId: null, requestId: null, nePasUtiliser: '', nature: 'integre', outputPaths,
    risk: 'read', autonome: false, timeoutMs: 5_000, maxBytes: 16_384,
  };
  const r = await creerResolveurMba(deps)({ outil, args: {}, ctx: CTX, signal: new AbortController().signal });
  return { contenu: r.contenu as Record<string, unknown>, texte: JSON.stringify(r.contenu), lectures };
}

describe('« Lire la fiche du contact » ne rend que ce qui est coché', () => {
  it('🔴 aucun choix enregistré : un agent d’avant lit toute la fiche, comme avant', async () => {
    const { contenu, lectures } = await lire([]);
    expect(contenu.champs).toEqual(FICHE);
    expect(contenu).toHaveProperty('derniere_analyse');
    expect(lectures).toEqual(['analyse', 'achats']);
  });

  it('🔴 un seul champ coché : rien d’autre ne part, et l’analyse comme les commandes ne sont même pas lues', async () => {
    const { contenu, texte, lectures } = await lire([cleDeChamp('ville')]);
    expect(contenu).toEqual({ connu: true, champs: { champs: { ville: 'Lyon' } } });
    for (const absent of ['Camille', 'Durand', 'example.org', 'vip', 'suivi.example', 'Client', '1200']) expect(texte).not.toContain(absent);
    expect(lectures).toEqual([]);
  });

  it('tout coché rend la même chose qu’aucun choix', async () => {
    const [tout, avant] = [await lire([...TOUTES_LES_DONNEES]), await lire([])];
    expect(tout.contenu).toEqual(avant.contenu);
    expect(tout.lectures).toEqual(avant.lectures);
  });

  it('les jokers ne débordent pas : « tous les champs » n’ouvre ni HubSpot, ni le suivi, ni les étiquettes', async () => {
    const { contenu } = await lire([TOUS_LES_CHAMPS]);
    expect(contenu).toEqual({
      connu: true,
      champs: { nom: 'Camille Durand', champs: { prenom: 'Camille', nom_de_famille: 'Durand', email: 'camille@example.org', ville: 'Lyon' } },
    });
    const hubspot = await lire([TOUS_LES_CHAMPS_HUBSPOT]);
    expect(hubspot.contenu.champs).toEqual({ champs: { hs_contact_statut: 'Client', hs_deal_montant: '1200' } });
  });

  it('🔴 décocher le nom de famille retire aussi le nom de profil WhatsApp, qui le porterait', async () => {
    expect((await lire([cleDeChamp('prenom')])).texte).not.toContain('Durand');
    expect((await lire([cleDeChamp('nom_de_famille')])).texte).not.toContain('Camille');
    expect(contactPermis(FICHE, donneesPermises([cleDeChamp('prenom'), cleDeChamp('nom_de_famille')])).nom).toBe('Camille Durand');
  });

  it('chaque donnée à part s’ouvre seule', async () => {
    expect((await lire([ETIQUETTES])).contenu.champs).toEqual({ tags: ['vip', 'litige'], champs: {} });
    expect((await lire([SUIVI])).contenu.champs).toEqual({ champs: { shopify_lien_suivi: 'https://suivi.example/42' } });
    expect((await lire([COMMANDES])).lectures).toEqual(['achats']);
    expect((await lire([ECHANGES])).lectures).toEqual(['analyse']);
  });

  it('🔴 une clé inconnue n’ouvre rien, au lieu de se lire « tout »', async () => {
    const { contenu, lectures } = await lire(['nimporte']);
    expect(contenu).toEqual({ connu: true, champs: { champs: {} } });
    expect(lectures).toEqual([]);
  });

  it('une clé que la projection gagnerait demain ne part pas sans être cochée', () => {
    const demain = { ...FICHE, telephone: '33600000000' };
    expect(contactPermis(demain, donneesPermises([...TOUTES_LES_DONNEES]))).not.toHaveProperty('telephone');
  });
});

describe('les clés du choix', () => {
  it('le lien de suivi porte le nom de champ que Shopify écrit', () => {
    expect(CHAMP_SUIVI).toBe(CHAMP_LIEN_SUIVI);
  });

  it('reconnaît les champs HubSpot par leur préfixe d’import, jamais un champ du client', () => {
    expect(['hs_contact_x', 'hs_deal_x', 'hs_calc_x'].every(estChampHubspot)).toBe(true);
    expect(['hs_perso', 'prenom', 'mon_hs_contact_x'].some(estChampHubspot)).toBe(false);
  });

  it('toutes les clés que l’on écrit passent la validation, et rien d’approchant', () => {
    expect([...TOUTES_LES_DONNEES, cleDeChamp('ville'), cleDeChamp('Date de naissance'), cleDeChamp('note: interne')].every((c) => DONNEE_RE.test(c))).toBe(true);
    for (const faux of ['', '*', 'champ:', 'champs:prenom', 'tout', `champ:${'x'.repeat(301)}`]) expect(DONNEE_RE.test(faux)).toBe(false);
  });
});

describe('la carte de l’outil ne nomme que ce qui est coché', () => {
  const inv = {
    outilsApi: [], systemesApi: [], mcp: [], outilsMcp: [],
    integrations: { shopify: true, hubspot: [{ cle: 'hs_contact_statut', libelle: 'Statut client' }, { cle: 'hs_deal_montant', libelle: 'Montant' }] },
  };

  it('sans le lien de suivi, elle n’envoie pas le modèle le chercher ; sans les commandes non plus', () => {
    const sansSuivi = outilLireFiche(inv, [COMMANDES])!.description;
    expect(sansSuivi).toContain('shopify.commandes');
    expect(sansSuivi).not.toContain('shopify_lien_suivi');
    const sansCommandes = outilLireFiche(inv, [SUIVI])!.description;
    expect(sansCommandes).toContain('shopify_lien_suivi');
    expect(sansCommandes).not.toContain('shopify.commandes');
  });

  it('un seul champ HubSpot coché : lui seul est nommé', () => {
    const d = outilLireFiche(inv, [cleDeChamp('hs_deal_montant')])!.description;
    expect(d).toContain('hs_deal_montant');
    expect(d).not.toContain('hs_contact_statut');
  });

  it('rien d’une intégration n’est coché : pas de carte, donc les mots du catalogue', () => {
    expect(outilLireFiche(inv, [cleDeChamp('ville')])).toBeNull();
  });

  it('tout coché écrit la même carte qu’avant le choix', () => {
    expect(outilLireFiche(inv, TOUTES_LES_DONNEES)).toEqual(outilLireFiche(inv));
  });
});

describe('les cases de l’écran et ce qu’elles enregistrent', () => {
  const D = { champs: ['prenom', 'ville'], hubspot: ['hs_contact_statut'], autres: [ETIQUETTES, COMMANDES, ECHANGES] };
  const cles = ['champ:prenom', 'champ:ville', 'champ:hs_contact_statut', ETIQUETTES, COMMANDES, ECHANGES];

  it('un agent d’avant ce choix s’ouvre tout coché', () => {
    expect([...casesCochees([], D)].sort()).toEqual([...cles].sort());
  });

  it('🔴 tout coché s’enregistre « tout », y compris ce qui se branchera demain', () => {
    expect(rangerDonnees(new Set(cles), D)).toEqual([...TOUTES_LES_DONNEES]);
  });

  it('une famille entière se range en joker, une famille entamée champ par champ', () => {
    expect(rangerDonnees(new Set(['champ:prenom', 'champ:ville', COMMANDES]), D)).toEqual([TOUS_LES_CHAMPS, COMMANDES]);
    expect(rangerDonnees(new Set(['champ:prenom', 'champ:hs_contact_statut']), D)).toEqual(['champ:prenom', TOUS_LES_CHAMPS_HUBSPOT]);
  });

  it('une famille absente de l’espace ne s’ouvre pas en douce par un joker', () => {
    const sansHubspot = { ...D, hubspot: [] };
    expect(rangerDonnees(new Set(['champ:prenom', 'champ:ville']), sansHubspot)).toEqual([TOUS_LES_CHAMPS]);
  });

  it('🔴 ce qui est coché puis relu donne les mêmes cases, et le serveur ouvre exactement celles-là', () => {
    for (let masque = 1; masque < 2 ** cles.length; masque++) {
      const coche = new Set(cles.filter((_c, i) => (masque >> i) & 1));
      const range = rangerDonnees(coche, D);
      expect(casesCochees(range, D)).toEqual(coche);
      expect(range.every((c) => DONNEE_RE.test(c))).toBe(true);
    }
  });
});
