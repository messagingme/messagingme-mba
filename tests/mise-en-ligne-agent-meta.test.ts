import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { accepter, proposer, reprendre } from '../src/mise-en-ligne/mise-en-ligne';
import type { DepsEnvoisAuOui } from '../src/mise-en-ligne/envois';
import { BAIL_PUBLICATION_MS, PLAN_CHANGE, clePublication, creerPublicationMba } from '../src/mba/orchestration-publication';
import type { ContextePublication } from '../src/mba/appliquer-publication';
import {
  NOM_CONNECTEUR_RELAIS, corpsOutilMeta, planifierPublication, type EtatMeta, type Geste, type OutilAPublier, type RelaisAPublier,
} from '../src/mba/publication';
import { listerOutilsMba, type MbaOutilsDeps } from '../src/http/mba-outils';
import type { OutilComplet } from '../src/agent/catalog';
import { CompteChez360dialog } from '../src/meta/credentials';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { RefusOutil } from '../src/mcp/saisie';
import { PAS_POUR_360DIALOG } from '../src/mcp/outils-prerequis';
import { MetaApiError } from '../src/meta/errors';
import { envoisAuOuiInertes } from './routes-inertes';
import { verrousEnMemoire } from './verrous';
import { ADMIN, CSM, T, monter } from './mise-en-ligne-fixtures';

/**
 * LA PUBLICATION DE L'AGENT DE META AU OUI D'UN ADMIN (lot 7 du CSM virtuel, livraison 7.5, plan
 * `docs/superpowers/plans/2026-12-04-csm-lot7-agent-meta.md`). Claude prépare, un administrateur clique ; la page nomme
 * chaque geste, le connecteur qui n'est pas le nôtre, la clé posée et ce qui agit sans retour ; le clic publie par la
 * MÊME façade que l'onglet Outils (son verrou compris), le plan montré et rien de plus, le bail du oui gardé geste par
 * geste. Tout passe par la vraie façade (`creerPublicationMba`), sur un Meta simulé qui retient ce qu'on lui écrit.
 */

const PN = '1234840649713976';
const RELAIS: RelaisAPublier = { baseUrl: 'https://api.messagingme.app/mba/relais', cleAJour: true };
const REQ = '33333333-3333-4333-8333-333333333333';
const exposer = (id: string, name: string): OutilAPublier => ({ id, name, description: `Quand le client demande ${name}.`, nePasUtiliser: '', variables: [] });
const VIP = exposer('o1', 'marquer_vip');
const ANNULER = exposer('o2', 'annuler_commande');
/** Chez Meta avant la première publication : un ancien branchement, avec le secret du client et un outil. */
const ANCIEN = (): EtatMeta => ({
  connecteurs: [{ id: 'c-ancien', name: 'Boutique_secrete', base_url: 'https://boutique.example', auth_type: 'API_KEY' }],
  outilsParConnecteur: { 'c-ancien': [{ id: 'm-rembourser', name: 'rembourser', description: 'x' }] },
});

/** Ce que Meta retient d'un geste : la façade le relit au geste suivant, et à la publication d'après. */
function appliquerChezMeta(meta: EtatMeta, geste: Geste, exposes: readonly OutilAPublier[]): void {
  switch (geste.type) {
    case 'connecteur_creer':
      meta.connecteurs.push({ id: 'c-relais', name: NOM_CONNECTEUR_RELAIS, base_url: RELAIS.baseUrl, auth_type: 'API_KEY' });
      meta.outilsParConnecteur['c-relais'] = [];
      return;
    case 'connecteur_modifier':
      return;
    case 'connecteur_supprimer':
      meta.connecteurs = meta.connecteurs.filter((c) => c.id !== geste.connecteurId);
      delete meta.outilsParConnecteur[geste.connecteurId];
      return;
    case 'outil_creer':
    case 'outil_modifier': {
      const o = exposes.find((x) => x.id === geste.outilId)!;
      const corps = corpsOutilMeta(o);
      const autres = (meta.outilsParConnecteur['c-relais'] ?? []).filter((x) => x.name !== o.name);
      meta.outilsParConnecteur['c-relais'] = [...autres, { id: `m-${o.name}`, name: o.name, description: corps.description, request_definition: corps.request_definition }];
      return;
    }
    case 'outil_supprimer':
      meta.outilsParConnecteur[geste.connecteurId] = (meta.outilsParConnecteur[geste.connecteurId] ?? []).filter((x) => x.id !== geste.outilMetaId);
      return;
  }
}

const complet = (over: Partial<OutilComplet>): OutilComplet => ({
  id: 'o1', tenantId: T, origin: 'mba', name: 'marquer_vip', description: 'Quand le client le demande.', nePasUtiliser: '',
  gestes: [], params: [], binding: { handler: 'tag_fixe', tag: 'vip' }, sourceId: null, requestId: null, nature: 'integre',
  outputPaths: [], risk: 'write', timeoutMs: 5000, maxBytes: 16384, autonome: false, mcpAnnonce: null, mcpNonActivable: null,
  mcpIndisponibleLe: null, mcpVuLe: null, title: 'Marquer VIP', actif: true, activeLe: null, autonomeLe: null, inappelable: null, ...over,
});

function banc(o: { offre?: 'business' | 'pro'; numero?: string | null; dialog360?: boolean } = {}) {
  /** `panneSur` : Meta ne répond pas au prochain geste de ce type (une seule fois). */
  const etat = { exposes: [VIP, ANNULER], meta: ANCIEN(), numero: o.numero === undefined ? PN : o.numero, panneSur: null as Geste['type'] | null };
  const appliques: Geste[] = [];
  const contextes: ContextePublication[] = [];
  const verrous = verrousEnMemoire();
  const publication = creerPublicationMba({
    numeroWhatsapp: async (t) => (t === T ? etat.numero : null),
    relais: async () => RELAIS,
    outilsExposes: async () => structuredClone(etat.exposes),
    etatMeta: async () => structuredClone(etat.meta),
    appliquer: async (_t, _pn, geste, contexte) => {
      if (etat.panneSur === geste.type) {
        etat.panneSur = null;
        throw new Error('Meta injoignable');
      }
      appliques.push(geste);
      contextes.push(contexte);
      appliquerChezMeta(etat.meta, geste, etat.exposes);
    },
    verrous,
  });
  // L'onglet Outils, tel que la console le liste : son titre et son risque viennent d'ici (`listerOutilsMba`).
  const mbaOutils = {
    repo: { getTenantPhoneNumberId: async (t: string) => (t === T ? etat.numero : null) },
    lister: async () => [
      complet({}),
      complet({ id: 'o2', origin: 'http', name: 'annuler_commande', title: 'Annuler la commande', binding: undefined, sourceId: 's1', requestId: REQ, risk: 'irreversible' }),
    ],
    contexte: async () => ({
      requetes: new Map([[REQ, { label: 'Annuler' }]]), champs: new Set<string>(), bibliotheque: new Map(), workflows: new Map(), serveurs: new Map(),
    }),
  } as unknown as MbaOutilsDeps;
  const envois: DepsEnvoisAuOui = {
    ...envoisAuOuiInertes,
    agentMeta: { publication, outils: async (t) => (await listerOutilsMba(mbaOutils, t)).outils },
  };
  const m = monter({ envois, offre: o.offre ?? 'business' });
  const deps = {
    mbaPublication: publication,
    misesEnLigne: m.deps,
    mbaOutils,
    agentMeta: {
      repo: { getTenantPhoneNumberId: async (t: string) => (t === T ? etat.numero : null) },
      meta: { mbaClientForTenant: async () => { if (o.dialog360) throw new CompteChez360dialog('waba-1'); return {}; } },
    },
  } as unknown as DepsMcp;
  return { m, etat, appliques, contextes, publication, deps, verrous };
}

const PUBLIER = [{ type: 'publication_mba' as const }];
const outil = (nom: string) => OUTILS.find((x) => x.nom === nom)!;
/** Le plan que la façade calcule sur l'état de Meta du banc. */
const planDe = (b: ReturnType<typeof banc>): Geste[] => planifierPublication(RELAIS, b.etat.exposes, b.etat.meta);

async function refusOutil(promesse: Promise<unknown>): Promise<RefusOutil> {
  const err = await promesse.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(RefusOutil);
  return err as RefusOutil;
}

/** Une mise en ligne acceptée SANS être exécutée : l'état d'un clic qu'une coupure a interrompu avant le premier geste. */
async function accepteeSansExecution(b: ReturnType<typeof banc>, id: string): Promise<void> {
  const l = await b.m.store.lire(T, id);
  expect(await b.m.store.accepter(T, id, ADMIN.userId, l!.empreinte)).toBe('ok');
}

const RECAPITULATIF_DU_PREMIER_ENVOI = [
  'Les outils de l’agent de Meta partent chez Meta dès votre clic, tels qu’ils sont dans l’onglet Outils de la console :',
  'L’outil « rembourser » est retiré chez Meta.',
  'Le connecteur « Boutique_secrete » est supprimé chez Meta, avec ses outils.',
  'Le connecteur « EngageMe » est créé chez Meta : l’agent de Meta y appelle Messaging Me, qui fait chaque appel avec la fiche du contact.',
  'L’outil « marquer_vip » est créé chez Meta.',
  'L’outil « annuler_commande » est créé chez Meta.',
  'Une clé d’API « Agent de Meta » est posée sur le connecteur « EngageMe » : l’agent de Meta s’en sert pour appeler ces outils au nom de n’importe quel contact qui lui écrit.',
  'Le connecteur « Boutique_secrete » n’a pas été créé par Messaging Me (un ancien branchement, ou un ajout à la main chez Meta) : ce qu’il portait (une adresse, un secret) disparaît avec lui.',
  '« Annuler la commande » (annuler_commande) agit sans retour dès que l’agent de Meta l’appelle, dans les vraies conversations : ce qu’il fait (un message au client, un effacement chez un tiers) ne se rattrape pas.',
  'La publication ne se rattrape pas d’un clic : ce qui est supprimé chez Meta n’y revient pas.',
];

describe('préparer la publication de l’agent de Meta (livraison 7.5)', () => {
  it('🔴 la page nomme chaque geste, le connecteur qui n’est pas le nôtre, la clé posée et ce qui agit sans retour ; rien n’est écrit chez Meta', async () => {
    const b = banc();
    const r = await proposer(b.m.deps, T, CSM, PUBLIER);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Envoyer les outils chez Meta');
    expect(r.valeur.recapitulatif).toEqual(RECAPITULATIF_DU_PREMIER_ENVOI);
    expect(b.appliques).toEqual([]);
  });

  it('un plan vide est refusé : rien à envoyer', async () => {
    const b = banc();
    for (const g of planDe(b)) appliquerChezMeta(b.etat.meta, g, b.etat.exposes);
    const r = await proposer(b.m.deps, T, CSM, PUBLIER);
    expect(r).toMatchObject({ ok: false, statut: 409, erreur: expect.stringContaining('rien à envoyer chez Meta') });
  });

  it('🔴 hors du Business et de l’Entreprise, la préparation est refusée avec l’offre', async () => {
    const b = banc({ offre: 'pro' });
    const r = await proposer(b.m.deps, T, CSM, PUBLIER);
    expect(r).toMatchObject({ ok: false, statut: 402, details: { code: 'plan_feature_unavailable', fonction: 'agent_meta' } });
    expect(b.appliques).toEqual([]);
  });

  it('un envoi est seul dans sa mise en ligne', async () => {
    const b = banc();
    const r = await proposer(b.m.deps, T, CSM, [...PUBLIER, ...PUBLIER]);
    expect(r).toMatchObject({ ok: false, statut: 400 });
  });
});

describe('le clic de l’admin (livraison 7.5)', () => {
  it('🔴 le clic publie par la façade de l’onglet, le plan montré dans son ordre, au nom de l’admin ; un second clic ne refait rien', async () => {
    const b = banc();
    const montre = planDe(b);
    const r = await proposer(b.m.deps, T, CSM, PUBLIER);
    if (!r.ok) throw new Error(r.erreur);
    const v = await accepter(b.m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'mba_publie', gestes: montre.length } }] });
    expect(b.appliques).toEqual(montre);
    expect(b.contextes.every((c) => c.acteurId === ADMIN.userId)).toBe(true);
    // Ce qui est chez Meta est désormais ce qui est ici : plus rien à envoyer.
    expect(planDe(b)).toEqual([]);
    await accepter(b.m.deps, T, r.valeur.id, ADMIN);
    expect(b.appliques).toHaveLength(montre.length);
  });

  it('🔴 un outil ajouté entre la page et le clic fait refuser le clic, sans rien écrire chez Meta', async () => {
    const b = banc();
    const r = await proposer(b.m.deps, T, CSM, PUBLIER);
    if (!r.ok) throw new Error(r.erreur);
    b.etat.exposes.push(exposer('o3', 'envoyer_brochure'));
    const v = await accepter(b.m.deps, T, r.valeur.id, ADMIN);
    expect(v).toMatchObject({ ok: false, statut: 409, details: { code: 'modifiee' } });
    expect(b.appliques).toEqual([]);
  });

  it('🔴 un espace redescendu en Pro depuis la page : le clic est refusé, rien n’est écrit', async () => {
    const b = banc();
    const r = await proposer(b.m.deps, T, CSM, PUBLIER);
    if (!r.ok) throw new Error(r.erreur);
    b.m.offre.valeur = 'pro';
    const v = await accepter(b.m.deps, T, r.valeur.id, ADMIN);
    expect(v).toMatchObject({ ok: false, statut: 409, details: { code: 'impossible' } });
    expect(b.appliques).toEqual([]);
  });

  it('🔴 un espace redescendu en Pro entre le clic et la reprise : l’exécution le refuse, rien n’est écrit', async () => {
    const b = banc();
    const r = await proposer(b.m.deps, T, CSM, PUBLIER);
    if (!r.ok) throw new Error(r.erreur);
    await accepteeSansExecution(b, r.valeur.id);
    b.m.offre.valeur = 'pro';
    const v = await reprendre(b.m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'plan_feature_unavailable' } }] });
    expect(b.appliques).toEqual([]);
  });

  it('🔴 à la reprise, un geste qui n’était pas montré est refusé sous le verrou de la publication, sans rien écrire', async () => {
    const b = banc();
    const r = await proposer(b.m.deps, T, CSM, PUBLIER);
    if (!r.ok) throw new Error(r.erreur);
    await accepteeSansExecution(b, r.valeur.id);
    // La reprise ne relève pas la page : seule la façade peut voir ce qui a changé depuis.
    b.etat.exposes.push(exposer('o3', 'envoyer_brochure'));
    const v = await reprendre(b.m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: PLAN_CHANGE } }] });
    expect(b.appliques).toEqual([]);
  });

  it('🔴 une reprise après une coupure ne refait pas ce qui a réussi : le plan plus court passe', async () => {
    const b = banc();
    const montre = planDe(b);
    const r = await proposer(b.m.deps, T, CSM, PUBLIER);
    if (!r.ok) throw new Error(r.erreur);
    await accepteeSansExecution(b, r.valeur.id);
    // L'exécution coupée avait déjà fait les trois premiers gestes chez Meta.
    for (const g of montre.slice(0, 3)) appliquerChezMeta(b.etat.meta, g, b.etat.exposes);
    const v = await reprendre(b.m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'mba_publie', gestes: 2 } }] });
    expect(b.appliques).toEqual(montre.slice(3));
  });

  it('une reprise qui trouve tout chez Meta le dit, sans rien renvoyer', async () => {
    const b = banc();
    const r = await proposer(b.m.deps, T, CSM, PUBLIER);
    if (!r.ok) throw new Error(r.erreur);
    await accepteeSansExecution(b, r.valeur.id);
    for (const g of planDe(b)) appliquerChezMeta(b.etat.meta, g, b.etat.exposes);
    const v = await reprendre(b.m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'mba_deja_publie' } }] });
    expect(b.appliques).toEqual([]);
  });

  it('🔴 le bail du oui se prolonge avant chaque geste, pour la durée du verrou de la publication', async () => {
    const b = banc();
    const r = await proposer(b.m.deps, T, CSM, PUBLIER);
    if (!r.ok) throw new Error(r.erreur);
    const vrai = b.m.store.prolonger.bind(b.m.store);
    const durees: number[] = [];
    b.m.store.prolonger = async (...a: Parameters<typeof vrai>) => { durees.push(a[3]); return vrai(...a); };
    const v = await accepter(b.m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur.etat).toBe('faite');
    // Un geste lent ne laisse pas une reprise démarrer pendant qu'il court : le bail couvre ce que couvre le verrou.
    expect(durees).toEqual(planDe({ ...b, etat: { ...b.etat, meta: ANCIEN() } }).map(() => BAIL_PUBLICATION_MS / 1000));
  });

  it('🔴 le bail perdu en route arrête la publication avant le geste suivant, et le oui reste reprenable', async () => {
    const b = banc();
    const montre = planDe(b);
    const r = await proposer(b.m.deps, T, CSM, PUBLIER);
    if (!r.ok) throw new Error(r.erreur);
    const vrai = b.m.store.prolonger.bind(b.m.store);
    let appels = 0;
    b.m.store.prolonger = async (...a: Parameters<typeof vrai>) => { appels += 1; return appels === 2 ? false : vrai(...a); };
    const v = await accepter(b.m.deps, T, r.valeur.id, ADMIN);
    expect(b.appliques).toHaveLength(1);
    // Une panne n'est pas un refus : rien n'est noté, le oui reste accepté, et une reprise finit le travail.
    expect(v.ok && v.valeur).toMatchObject({ etat: 'interrompue', actions: [{ resultat: null }] });
    const reprise = await reprendre(b.m.deps, T, r.valeur.id);
    expect(reprise.ok && reprise.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'mba_publie', gestes: montre.length - 1 } }] });
    expect(b.appliques).toEqual(montre);
  });

  it('🔴 Meta injoignable au milieu : le oui reste reprenable, et la reprise ne refait pas ce qui a réussi', async () => {
    const b = banc();
    const montre = planDe(b);
    const r = await proposer(b.m.deps, T, CSM, PUBLIER);
    if (!r.ok) throw new Error(r.erreur);
    b.etat.panneSur = 'outil_creer';
    const v = await accepter(b.m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'interrompue', actions: [{ resultat: null }] });
    expect(b.appliques).toEqual(montre.slice(0, 3));
    const reprise = await reprendre(b.m.deps, T, r.valeur.id);
    expect(reprise.ok && reprise.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'mba_publie', gestes: 2 } }] });
    expect(b.appliques).toEqual(montre);
  });

  it('🔴 une publication déjà en cours (la console) au moment du clic : le oui attend, puis se reprend', async () => {
    const b = banc();
    const r = await proposer(b.m.deps, T, CSM, PUBLIER);
    if (!r.ok) throw new Error(r.erreur);
    const prise = await b.verrous.prendre([[clePublication(T), BAIL_PUBLICATION_MS]]);
    const v = await accepter(b.m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'interrompue', actions: [{ resultat: null }] });
    expect(b.appliques).toEqual([]);
    await b.verrous.relacher(prise!);
    const reprise = await reprendre(b.m.deps, T, r.valeur.id);
    expect(reprise.ok && reprise.valeur.etat).toBe('faite');
  });

  it('un refus de Meta qui ne se réessaie pas clôt le oui en échec, en le disant', async () => {
    const b = banc();
    const r = await proposer(b.m.deps, T, CSM, PUBLIER);
    if (!r.ok) throw new Error(r.erreur);
    const refuse = creerPublicationMba({
      numeroWhatsapp: async () => PN, relais: async () => RELAIS, outilsExposes: async () => structuredClone(b.etat.exposes),
      etatMeta: async () => structuredClone(b.etat.meta),
      appliquer: async () => { throw new MetaApiError(400, { message: 'Invalid connector request' }); },
      verrous: b.verrous,
    });
    b.m.deps.envois = { ...b.m.deps.envois, agentMeta: { ...b.m.deps.envois.agentMeta, publication: refuse } };
    const v = await accepter(b.m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'meta_refuse', message: expect.stringContaining('Meta a refusé') } }] });
  });
});

describe('les outils de Claude (livraison 7.5)', () => {
  it('get_meta_agent_publication rend chaque changement dans l’ordre, le connecteur qui n’est pas le nôtre et ce qui agit sans retour', async () => {
    const b = banc();
    expect(await outil('get_meta_agent_publication').executer(b.deps, T, {}, null)).toEqual({
      changes: [
        { change: 'delete_tool', name: 'rembourser' },
        { change: 'delete_connector', name: 'Boutique_secrete', not_ours: true },
        { change: 'create_connector', name: 'EngageMe' },
        { change: 'create_tool', name: 'marquer_vip' },
        { change: 'create_tool', name: 'annuler_commande' },
      ],
      irreversible: [{ title: 'Annuler la commande', name: 'annuler_commande' }],
    });
    expect(b.appliques).toEqual([]);
  });

  it('🔴 publish_meta_agent_tools prépare le oui (la page, le bouton, le lien) sans rien écrire chez Meta', async () => {
    const b = banc();
    const r = await outil('publish_meta_agent_tools').executer(b.deps, T, {}, CSM) as { recapitulatif: string[]; go_live: { go_live_id: string; bouton: string } };
    expect(r.recapitulatif).toEqual(RECAPITULATIF_DU_PREMIER_ENVOI);
    expect(r.go_live.bouton).toBe('Envoyer les outils chez Meta');
    expect(b.appliques).toEqual([]);
    const v = await accepter(b.m.deps, T, r.go_live.go_live_id, ADMIN);
    expect(v.ok && v.valeur.etat).toBe('faite');
  });

  it('🔴 sans numéro, ou avec un numéro relié par 360dialog, les deux outils refusent en le disant, sans rien préparer', async () => {
    for (const [o, phrase] of [[{ numero: null }, 'start_whatsapp_connection'], [{ dialog360: true }, PAS_POUR_360DIALOG]] as const) {
      const b = banc(o);
      for (const nom of ['get_meta_agent_publication', 'publish_meta_agent_tools']) {
        const e = await refusOutil(outil(nom).executer(b.deps, T, {}, CSM));
        expect([e.code, e.message.includes(phrase)], nom).toEqual(['conflict', true]);
      }
      expect(b.m.store.lignes.size).toBe(0);
    }
  });

  it('publish_meta_agent_tools refuse un plan vide, en le disant', async () => {
    const b = banc();
    for (const g of planDe(b)) appliquerChezMeta(b.etat.meta, g, b.etat.exposes);
    const e = await refusOutil(outil('publish_meta_agent_tools').executer(b.deps, T, {}, CSM));
    expect(e.message).toContain('rien à envoyer chez Meta');
  });
});

describe('le câblage (livraison 7.5)', () => {
  it('🔴 la route de l’onglet, le oui et Claude reçoivent la MÊME façade de publication, son verrou compris', () => {
    const index = readFileSync(resolve(__dirname, '../src/index.ts'), 'utf8');
    expect(index.split('const publicationMba = creerPublicationMba(').length - 1, 'une seule façade').toBe(1);
    expect(index.split('mbaPublication: publicationMba,').length - 1, 'la route de l’onglet et le serveur MCP').toBe(2);
    expect(index.split(/\n\s+publication: publicationMba,\n/).length - 1, 'le oui de mise en ligne').toBe(1);
    expect(index, 'les outils de l’onglet, tels que la console les liste').toContain('outils: async (tenant) => (await listerOutilsMba(depsMbaOutils, tenant)).outils,');
  });
});
