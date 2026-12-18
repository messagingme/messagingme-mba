import { describe, it, expect, vi } from 'vitest';
import { OUTILS, RefusOutil, type DepsMcp } from '../src/mcp/outils';
import { ATTENTE_DUREE_MS } from '../src/mcp/outils-modeles';
import { MetaTemplateClient, type FetchLike } from '../src/meta/templates';
import * as journal from '../src/lib/journal';
import { DUREE_PAR_DEFAUT } from '../web/lib/partage/duree-validite';
import { ADRESSES } from './parite/adresses';

/**
 * CLAUDE RELIT LA DURÉE DE VALIDITÉ QU'IL RÈGLE (lot 1 du CSM virtuel, B10, livraison 9g, le point du backlog de la 9a).
 *
 * 🔴 `create_template` et `update_template` prennent `message_send_ttl_seconds` depuis la 9a ; `get_template_status` la rend
 * désormais, langue par langue, sous ce même nom : lue dans la liste des modèles de l'espace (`lister`, celle de
 * `list_templates`, que `MetaTemplateClient.list` lit chez Meta), et dite comme l'éditeur de l'écran Modèles la montre
 * (`dureeAffichee`) ; absente chez Meta, c'est le défaut de la catégorie, dit comme tel (`message_send_ttl_default`).
 * La relecture de la 9g y a ajouté : une liste en retard sur ce que Meta vient de rendre (une langue absente, un autre
 * statut, une autre catégorie) ne dit pas de durée et s'oublie ; la liste se lit en même temps que les sources des
 * variables, et s'attend au plus `ATTENTE_DUREE_MS`.
 *
 * Le chemin est le vrai : l'outil, `statutsDuModele`, `lireStatutsModele` et `MetaTemplateClient` (ses deux lectures, le
 * statut d'un nom et la liste), sur un faux `fetch` qui rend le JSON de Meta. `lister` est en production la liste en cache
 * d'une minute : ici un faux qui la lit par le vrai client et compte ses appels, avec l'espace de chacun, comme son oubli.
 */
const T = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
const statut = OUTILS.find((o) => o.nom === 'get_template_status')!;

/** Une langue telle que Meta la rend au statut d'un nom (`statutsDuNom`). */
type StatutBrut = { name: string; language: string; status: string; category?: string; rejected_reason?: string };
/** Une langue telle que Meta la rend dans la liste (`list`), sa durée comprise quand elle en a une. */
type ModeleBrut = {
  id: string; name: string; language: string; status: string; category: string; message_send_ttl_seconds?: number;
  /** Les composants de Meta (B2) ; absents, un corps « Bonjour ». */
  components?: unknown[];
};

/**
 * `liste` : ce que la liste rend, une panne, ou `'jamais'` (une lecture qui ne répond pas). `evenements` : l'ordre des
 * lectures (le statut chez Meta, la liste demandée puis lue, les sources de chaque langue).
 */
function monter(o: { statuts: StatutBrut[]; liste: ModeleBrut[] | Error | 'jamais'; waba?: string | null }) {
  const listesLues: string[] = [];
  const oublis: string[] = [];
  const evenements: string[] = [];
  let appelee!: () => void;
  const listeAppelee = new Promise<void>((r) => { appelee = r; });
  const fetchMeta: FetchLike = async (url) => {
    // Le statut d'un nom filtre par `name` ; la liste demande la durée (`MetaTemplateClient.list`).
    const parNom = new URL(url).searchParams.has('name');
    if (parNom) evenements.push('statut');
    const json = parNom
      ? { data: o.statuts }
      : { data: (o.liste as ModeleBrut[]).map((m) => ({ ...m, components: m.components ?? [{ type: 'BODY', text: 'Bonjour' }] })) };
    return { ok: true, status: 200, json: async () => json } as Response;
  };
  const client = new MetaTemplateClient('tok', 'v23.0', fetchMeta);
  const gestion = {
    meta: { templateClientForTenant: async () => client },
    repo: { getTenantWabaId: async () => (o.waba === undefined ? 'waba1' : o.waba) },
    indices: { get: async (_t: string, _nom: string, langue: string) => { evenements.push(`sources ${langue}`); return []; } },
  };
  const deps = {
    modeles: {
      modeles: gestion,
      lister: async (tenant: string) => {
        listesLues.push(tenant);
        evenements.push('liste demandée');
        appelee();
        if (o.liste === 'jamais') return new Promise<never>(() => {});
        // Une lecture chez Meta prend du temps : les sources doivent être demandées pendant ce temps, pas après.
        await new Promise((r) => setImmediate(r));
        evenements.push('liste lue');
        if (o.liste instanceof Error) throw o.liste;
        return client.list('waba1');
      },
      oublier: async (tenant: string) => { oublis.push(tenant); },
    },
  } as unknown as DepsMcp;
  return { deps, listesLues, oublis, evenements, listeAppelee };
}

type Langue = Record<string, unknown> & { language: string };
const lire = async (deps: DepsMcp, args: Record<string, unknown> = { name: 'essai' }): Promise<Langue[]> =>
  ((await statut.executer(deps, T, args, null)) as { languages: Langue[] }).languages;
/** Ce que le faux fetch rend pour chaque modèle de la liste : un corps « Bonjour », rien d'autre (B2, le texte relu). */
const BONJOUR = { corps: 'Bonjour', entete: null, pied: null, boutons: [] };
const duree = (l: Langue | undefined) => ({ secondes: l?.message_send_ttl_seconds, defaut: l?.message_send_ttl_default });

describe('🔴 get_template_status rend la durée de validité de chaque langue (B10, livraison 9g)', () => {
  it('chaque langue a la sienne, sous le nom que create_template et update_template prennent, lue dans la liste de l’espace du jeton', async () => {
    const { deps, listesLues, oublis } = monter({
      statuts: [
        { name: 'essai', language: 'fr', status: 'APPROVED', category: 'UTILITY' },
        { name: 'essai', language: 'en_US', status: 'PENDING', category: 'UTILITY' },
      ],
      liste: [
        // Un autre modèle à la même langue : la durée se prend au nom ET à la langue.
        { id: '9', name: 'autre', language: 'fr', status: 'APPROVED', category: 'UTILITY', message_send_ttl_seconds: 600 },
        { id: '1', name: 'essai', language: 'fr', status: 'APPROVED', category: 'UTILITY', message_send_ttl_seconds: 3_600 },
        { id: '2', name: 'essai', language: 'en_US', status: 'PENDING', category: 'UTILITY', message_send_ttl_seconds: 21_600 },
      ],
    });
    expect(await lire(deps)).toEqual([
      {
        language: 'fr', status: 'approved', category: 'utility', rejectedReason: null, paramHints: [], per_recipient_document: false,
        message_send_ttl_seconds: 3_600, message_send_ttl_default: false, contenu: BONJOUR,
      },
      {
        language: 'en_US', status: 'pending', category: 'utility', rejectedReason: null, paramHints: [], per_recipient_document: false,
        message_send_ttl_seconds: 21_600, message_send_ttl_default: false, contenu: BONJOUR,
      },
    ]);
    // Une lecture de la liste pour toutes les langues, celle de l'espace du jeton ; à jour, elle ne s'oublie pas.
    expect(listesLues).toEqual([T]);
    expect(oublis).toEqual([]);
    // Le nom rendu est celui que les deux outils prennent : Claude le relit et le redonne tel quel.
    for (const nom of ['create_template', 'update_template']) {
      expect(Object.keys(OUTILS.find((o) => o.nom === nom)!.entree.properties.template!.properties!)).toContain('message_send_ttl_seconds');
    }
  });

  it('🔴 sans durée chez Meta, le défaut de la catégorie, dit comme tel : -1 en utility, 2 592 000 en marketing', async () => {
    const { deps } = monter({
      statuts: [
        { name: 'essai', language: 'fr', status: 'APPROVED', category: 'UTILITY' },
        { name: 'essai', language: 'en_US', status: 'APPROVED', category: 'MARKETING' },
        { name: 'essai', language: 'es', status: 'APPROVED', category: 'MARKETING' },
      ],
      liste: [
        { id: '1', name: 'essai', language: 'fr', status: 'APPROVED', category: 'UTILITY' },
        { id: '2', name: 'essai', language: 'en_US', status: 'APPROVED', category: 'MARKETING' },
        { id: '3', name: 'essai', language: 'es', status: 'APPROVED', category: 'MARKETING', message_send_ttl_seconds: 604_800 },
      ],
    });
    const [fr, en, es] = await lire(deps);
    expect(duree(fr)).toEqual({ secondes: DUREE_PAR_DEFAUT.UTILITY, defaut: true });
    expect(duree(fr).secondes).toBe(-1);
    expect(duree(en)).toEqual({ secondes: DUREE_PAR_DEFAUT.MARKETING, defaut: true });
    expect(duree(en).secondes).toBe(2_592_000);
    expect(duree(es)).toEqual({ secondes: 604_800, defaut: false });
  });

  it('🔴 comme l’éditeur la montre : le défaut rendu par Meta, 30 jours écrits autrement et une durée que la catégorie refuse se disent par le défaut', async () => {
    const { deps } = monter({
      statuts: ['fr', 'en_US', 'es', 'de'].map((language, i) => ({ name: 'essai', language, status: 'APPROVED', category: i < 2 ? 'UTILITY' : 'MARKETING' })),
      liste: [
        { id: '1', name: 'essai', language: 'fr', status: 'APPROVED', category: 'UTILITY', message_send_ttl_seconds: -1 },
        // 30 jours écrits en secondes pour un utility : l'éditeur les ramène au défaut, -1, la seule valeur que l'outil reprend.
        { id: '2', name: 'essai', language: 'en_US', status: 'APPROVED', category: 'UTILITY', message_send_ttl_seconds: 2_592_000 },
        { id: '3', name: 'essai', language: 'es', status: 'APPROVED', category: 'MARKETING', message_send_ttl_seconds: 2_592_000 },
        // Une heure sur un marketing, que sa catégorie refuse : l'éditeur montre le défaut.
        { id: '4', name: 'essai', language: 'de', status: 'APPROVED', category: 'MARKETING', message_send_ttl_seconds: 3_600 },
      ],
    });
    expect((await lire(deps)).map(duree)).toEqual([
      { secondes: -1, defaut: true },
      { secondes: -1, defaut: true },
      { secondes: 2_592_000, defaut: true },
      { secondes: 2_592_000, defaut: true },
    ]);
  });

  /*
   * LA LISTE EN RETARD SUR META (relecture de la 9g, jaunes 1 et 2). La liste est en cache une minute, le statut vient
   * d'être lu chez Meta. (1) Mise en cache pendant la validation, elle dit encore « pending » d'un modèle que Meta vient
   * d'approuver, et les outils de scénario, qui lisent le MÊME cache, le refuseraient (`template_not_approved`). (2) Un
   * marketing à sept jours passé en utility à une heure dans la console : la catégorie lue à l'instant avec la durée de
   * la liste fabriquait un défaut jamais lu (-1). Dans les deux cas, la durée de la langue vaut `null`, et la liste
   * s'oublie, une fois, pour que le prochain lecteur la relise.
   */
  it('🔴 une liste en retard sur Meta (un autre statut, une autre catégorie) : null pour cette langue, et la liste s’oublie', async () => {
    const { deps, oublis } = monter({
      statuts: [
        // Approuvé depuis la mise en cache de la liste, pendant la validation.
        { name: 'essai', language: 'fr', status: 'APPROVED', category: 'UTILITY' },
        // Passé de marketing à sept jours en utility à une heure, dans la console.
        { name: 'essai', language: 'en_US', status: 'PENDING', category: 'UTILITY' },
        // À jour : sa durée se dit.
        { name: 'essai', language: 'de', status: 'APPROVED', category: 'UTILITY' },
      ],
      liste: [
        { id: '1', name: 'essai', language: 'fr', status: 'PENDING', category: 'UTILITY', message_send_ttl_seconds: 3_600 },
        { id: '2', name: 'essai', language: 'en_US', status: 'PENDING', category: 'MARKETING', message_send_ttl_seconds: 604_800 },
        { id: '3', name: 'essai', language: 'de', status: 'APPROVED', category: 'UTILITY', message_send_ttl_seconds: 3_600 },
      ],
    });
    const [fr, en, de] = await lire(deps);
    expect(fr).toMatchObject({ status: 'approved', category: 'utility', message_send_ttl_seconds: null, message_send_ttl_default: null });
    expect(en).toMatchObject({ status: 'pending', category: 'utility', message_send_ttl_seconds: null, message_send_ttl_default: null });
    expect(duree(de)).toEqual({ secondes: 3_600, defaut: false });
    expect(oublis).toEqual([T]);
  });

  it('un statut sans catégorie ne compare que le statut : la catégorie de la liste juge alors la durée', async () => {
    const { deps, oublis } = monter({
      statuts: [{ name: 'essai', language: 'fr', status: 'APPROVED' }, { name: 'essai', language: 'en_US', status: 'APPROVED' }],
      liste: [
        { id: '1', name: 'essai', language: 'fr', status: 'APPROVED', category: 'UTILITY', message_send_ttl_seconds: 3_600 },
        { id: '2', name: 'essai', language: 'en_US', status: 'APPROVED', category: 'UTILITY' },
      ],
    });
    const [fr, en] = await lire(deps);
    expect(fr).toMatchObject({ category: null, message_send_ttl_seconds: 3_600, message_send_ttl_default: false });
    expect(en).toMatchObject({ category: null, message_send_ttl_seconds: -1, message_send_ttl_default: true });
    expect(oublis).toEqual([]);
  });

  it('une catégorie dont l’éditeur ne règle pas la durée (l’authentification) : celle de Meta, ou null et le défaut', async () => {
    const { deps } = monter({
      statuts: [
        { name: 'code', language: 'fr', status: 'APPROVED', category: 'AUTHENTICATION' },
        { name: 'code', language: 'en_US', status: 'APPROVED', category: 'AUTHENTICATION' },
      ],
      liste: [
        { id: '1', name: 'code', language: 'fr', status: 'APPROVED', category: 'AUTHENTICATION', message_send_ttl_seconds: 600 },
        { id: '2', name: 'code', language: 'en_US', status: 'APPROVED', category: 'AUTHENTICATION' },
      ],
    });
    expect((await lire(deps, { name: 'code' })).map(duree)).toEqual([{ secondes: 600, defaut: false }, { secondes: null, defaut: true }]);
  });

  it('🔴 une langue que la liste ne montre pas encore : null, jamais un défaut qui ne serait pas lu, et la liste s’oublie', async () => {
    // Créée il y a un instant ailleurs que par Claude dans cette copie : le statut la lit chez Meta, la liste en cache pas encore.
    const { deps, oublis } = monter({
      statuts: [{ name: 'essai', language: 'fr', status: 'PENDING', category: 'UTILITY' }],
      liste: [{ id: '1', name: 'essai', language: 'en_US', status: 'APPROVED', category: 'UTILITY', message_send_ttl_seconds: 3_600 }],
    });
    expect(await lire(deps)).toEqual([{
      language: 'fr', status: 'pending', category: 'utility', rejectedReason: null, paramHints: [], per_recipient_document: false,
      message_send_ttl_seconds: null, message_send_ttl_default: null, contenu: null,
    }]);
    expect(oublis).toEqual([T]);
  });

  it('🔴 une liste illisible : null, le statut se rend, et le journal le dit ; rien à oublier', async () => {
    const espion = vi.spyOn(journal, 'journaliser');
    try {
      const { deps, listesLues, oublis } = monter({
        statuts: [{ name: 'essai', language: 'fr', status: 'REJECTED', category: 'UTILITY', rejected_reason: 'INVALID_FORMAT' }],
        liste: new Error('Meta ne répond pas'),
      });
      expect(await lire(deps)).toEqual([{
        language: 'fr', status: 'rejected', category: 'utility', rejectedReason: 'INVALID_FORMAT', paramHints: [], per_recipient_document: false,
        message_send_ttl_seconds: null, message_send_ttl_default: null, contenu: null,
      }]);
      expect(listesLues).toEqual([T]);
      expect(oublis).toEqual([]);
      expect(espion).toHaveBeenCalledWith('warn', 'mcp_modeles_duree_illisible', { tenantId: T, erreur: 'Meta ne répond pas' });
    } finally {
      espion.mockRestore();
    }
  });

  /*
   * L'ATTENTE BORNÉE (relecture de la 9g, jaune 3) : sur un cache froid, la liste lit jusqu'à 20 pages chez Meta en série,
   * et une liste qui ne répond pas figeait l'outil. Au-delà de `ATTENTE_DUREE_MS`, la durée vaut `null`, le statut se rend,
   * et le journal le dit ; la lecture en vol n'est pas abandonnée (elle remplit le cache pour l'appel suivant).
   */
  it('🔴 une liste qui ne répond pas : la durée s’attend 3 s au plus, puis null, et le journal le dit', async () => {
    expect(ATTENTE_DUREE_MS).toBe(3_000);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const espion = vi.spyOn(journal, 'journaliser');
    // Un vrai tour de la boucle d'événements (`setImmediate` n'est pas simulé) : toutes les promesses en attente passent.
    const unTour = () => new Promise<void>((r) => setImmediate(r));
    try {
      const { deps, oublis, listeAppelee } = monter({ statuts: [{ name: 'essai', language: 'fr', status: 'APPROVED', category: 'UTILITY' }], liste: 'jamais' });
      let lues: Langue[] | undefined;
      void lire(deps).then((l) => { lues = l; });
      await listeAppelee;
      await vi.advanceTimersByTimeAsync(ATTENTE_DUREE_MS - 1);
      await unTour();
      expect(lues, 'rendu avant la fin de l’attente').toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      await unTour();
      expect(lues).toEqual([{
        language: 'fr', status: 'approved', category: 'utility', rejectedReason: null, paramHints: [], per_recipient_document: false,
        message_send_ttl_seconds: null, message_send_ttl_default: null, contenu: null,
      }]);
      expect(espion).toHaveBeenCalledWith('warn', 'mcp_modeles_duree_illisible', { tenantId: T, erreur: `liste des modèles non lue en ${ATTENTE_DUREE_MS} ms` });
      expect(oublis).toEqual([]);
    } finally {
      vi.useRealTimers();
      espion.mockRestore();
    }
  });

  it('🔴 la liste et les sources des variables se lisent en même temps, après le statut', async () => {
    const { deps, evenements } = monter({
      statuts: [
        { name: 'essai', language: 'fr', status: 'APPROVED', category: 'UTILITY' },
        { name: 'essai', language: 'en_US', status: 'APPROVED', category: 'UTILITY' },
      ],
      liste: [
        { id: '1', name: 'essai', language: 'fr', status: 'APPROVED', category: 'UTILITY' },
        { id: '2', name: 'essai', language: 'en_US', status: 'APPROVED', category: 'UTILITY' },
      ],
    });
    await lire(deps);
    // Les sources de chaque langue sont demandées pendant que la liste se lit, jamais après : leurs attentes ne s'ajoutent pas.
    expect(evenements).toEqual(['statut', 'liste demandée', 'sources fr', 'sources en_US', 'liste lue']);
  });

  it('🔴 un refus du statut (modèle inconnu, langue absente, aucun compte) arrête l’outil sans lire la liste', async () => {
    const liste: ModeleBrut[] = [{ id: '1', name: 'essai', language: 'fr', status: 'APPROVED', category: 'UTILITY' }];
    const inconnu = monter({ statuts: [], liste });
    await expect(lire(inconnu.deps)).rejects.toBeInstanceOf(RefusOutil);
    const langue = monter({ statuts: [{ name: 'essai', language: 'fr', status: 'APPROVED', category: 'UTILITY' }], liste });
    await expect(lire(langue.deps, { name: 'essai', language: 'de' })).rejects.toThrow(/modèle inconnu/);
    const sansCompte = monter({ statuts: [], liste, waba: null });
    await expect(lire(sansCompte.deps)).rejects.toThrow(/aucun compte WhatsApp/);
    expect([...inconnu.listesLues, ...langue.listesLues, ...sansCompte.listesLues]).toEqual([]);
  });

  it('la description dit d’où vient la durée, sous quel nom, quand elle est le défaut, et quand elle ne se dit pas', () => {
    expect(statut.description).toContain('message_send_ttl_seconds, its validity period in seconds as create_template and update_template take it');
    expect(statut.description).toContain('read from Meta\'s template list, the one of list_templates, as the console Templates editor shows it');
    expect(statut.description).toContain('-1 (30 days) for UTILITY or 2592000 (30 days) for MARKETING');
    expect(statut.description).toContain('message_send_ttl_default says whether it is that default');
    expect(statut.description).toContain('Both are null when that list is behind what Meta has just returned for the language (missing '
      + 'from it, or another status or category; the next call reads it again), or does not answer within 3 seconds.');
  });

  it('la parité des adresses le dit : get_template_status sert aussi GET /templates, dont la liste porte la durée', () => {
    expect(ADRESSES['GET /templates']).toEqual({ outils: ['list_templates', 'get_template_status'] });
  });
});

describe('🔴 get_template_status rend le texte de chaque langue (plan 2026-12-07, B2)', () => {
  it('le corps et ses variables, l’en-tête, le pied et les boutons, dans l’ordre de Meta, lus dans la même liste que la durée', async () => {
    const { deps } = monter({
      statuts: [{ name: 'essai', language: 'fr', status: 'APPROVED', category: 'UTILITY' }],
      liste: [{
        id: '1', name: 'essai', language: 'fr', status: 'APPROVED', category: 'UTILITY',
        components: [
          { type: 'HEADER', format: 'TEXT', text: 'Votre devis' },
          { type: 'BODY', text: 'Bonjour {{1}}, votre devis n°{{2}} est toujours disponible.' },
          { type: 'FOOTER', text: 'Messaging Me' },
          { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'J’ai une question' }, { type: 'URL', text: 'Voir le devis', url: 'https://exemple.fr/devis' }] },
        ],
      }],
    });
    const [fr] = await lire(deps);
    expect(fr!.contenu).toEqual({
      corps: 'Bonjour {{1}}, votre devis n°{{2}} est toujours disponible.',
      entete: { format: 'TEXT', texte: 'Votre devis' },
      pied: 'Messaging Me',
      boutons: [{ type: 'QUICK_REPLY', texte: 'J’ai une question' }, { type: 'URL', texte: 'Voir le devis', url: 'https://exemple.fr/devis' }],
    });
  });

  it('la description le dit : le texte se lit ici, sans le recopier de la console (un fait, pas une consigne : règle du répertoire)', () => {
    expect(statut.description).toContain('contenu');
    expect(statut.description).toContain('A template\'s text is read here, as Meta keeps it, without copying it from the console.');
  });
});
