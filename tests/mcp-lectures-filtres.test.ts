import { describe, it, expect } from 'vitest';
import { OUTILS, type DepsMcp, type PersonneMcp } from '../src/mcp/outils';
import type { DepsChiffresMcp } from '../src/mcp/outils-chiffres';
import {
  RECHERCHE_CONVERSATIONS_MAX, type ConversationMessage, type ConversationSummary, type ListConversationsOptions,
} from '../src/inbox/store.pg';
import { creerOuvertureConversationInbox, type MessagesTraduits } from '../src/inbox/ouverture';
import { LISTE_FILTRE_MAX, filtreDesListes } from '../src/http/stats';
import { DECALAGE_MAX_CONTACTS } from '../src/mcp/outils-campagnes';
import { DROITS } from '../src/offres/offres';
import { adresseOffre } from '../src/offres/refus';
import { addDays, todayParis, type DateRange } from '../src/stats/range';
import type { Rayon } from '../src/workflow/rayon';
import { traduireFil } from '../src/traduction/fil';
import { creerTraducteur, OUTIL_TRADUIRE, type LangueConsole } from '../src/traduction/traduire';
import { prixClientMicroEur } from '../src/agent/devise';
import type { AccesCreditIa } from '../src/agent/acces-credit';
import type { VerdictCle } from '../src/agent/provisionner-cle';
import type { ReponseChat } from '../src/agent/llm/chat-client';
import { mcpChiffresInertes, sansVisiteur } from './routes-inertes';

/**
 * LES TROUS DES LECTURES, COMBLÉS (lot 1 du CSM virtuel, B10, livraison 8b) : les douze `aFaire` que la garde des lectures
 * (8a, `tests/parite/lectures.ts`) a relevés. Chaque argument passe par la MÊME fonction que sa route : les options du
 * magasin de l'Inbox, l'étape de traduction de la lecture du fil, la liste des trois rayons de `GET /workflows`, le
 * décalage du magasin des contacts, le filtre de la série du coût, la bascule des campagnes archivées. Chaque faux compte
 * les appels du service et l'espace qu'il reçoit ; un refus ne lit rien.
 */
const T = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
const AILLEURS = 'b1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
const MEMBRE = '11111111-1111-4111-8111-111111111111';
const CONV = '22222222-2222-4222-8222-222222222222';
const C1 = '33333333-3333-4333-8333-333333333333';
/** Une personne connectée (un jeton OAuth) : la traduction de `get_messages` l'exige (relecture de la 8b). */
const PERSONNE: PersonneMcp = { userId: MEMBRE, autorisationId: 'autorisation-1' };
const outil = (nom: string) => OUTILS.find((o) => o.nom === nom)!;
const appeler = (deps: DepsMcp, nom: string, args: Record<string, unknown>, tenant = T, personne: PersonneMcp | null = null) =>
  outil(nom).executer(deps, tenant, args, personne) as Promise<Record<string, any>>;
const refusInvalide = { code: 'invalid_args' };
/** L'offre d'un espace, telle que la lit le serveur : `pro` ouvre l'Inbox, `base` (le Free) ne l'ouvre pas. */
const offreDe = (offre: 'base' | 'pro') => ({ offreDe: async () => ({ offre, droits: DROITS[offre], retourEnBaseLe: null, agence: null }) });

describe('list_conversations : les dossiers, le membre et la loupe de l’Inbox (B10, livraison 8b)', () => {
  function monter(rendues: ConversationSummary[] = []) {
    const recus: Array<{ tenant: string; o: ListConversationsOptions }> = [];
    const deps = { inbox: { listConversations: async (tenant: string, o: ListConversationsOptions) => { recus.push({ tenant, o }); return rendues; } } } as unknown as DepsMcp;
    return { deps, recus };
  }

  it('🔴 chaque dossier, le membre et la loupe arrivent au magasin sous les options de la route, dans l’espace du jeton', async () => {
    const { deps, recus } = monter();
    await appeler(deps, 'list_conversations', { urgent: true, customer_replied: true, flagged: true, archived: true, done: true, pending: true, assigned_to: MEMBRE, q: '+33 6 12' });
    expect(recus).toEqual([{
      tenant: T,
      o: { limit: 50, urgentes: true, repondues: true, signalees: true, archivees: true, traitees: true, enAttente: true, affectee: MEMBRE, recherche: '+33 6 12' },
    }]);
  });

  it('un dossier faux ou absent ne filtre pas ; « aucune » désigne les conversations de personne ; une loupe vide ne cherche rien', async () => {
    const { deps, recus } = monter();
    await appeler(deps, 'list_conversations', { urgent: false, archived: false, assigned_to: 'aucune', q: '   ' });
    await appeler(deps, 'list_conversations', {});
    expect(recus.map((r) => r.o)).toEqual([{ limit: 50, affectee: 'aucune' }, { limit: 50 }]);
  });

  it('un dossier, un membre ou une loupe à null valent une absence, comme les autres arguments du lot (relecture de la 8b)', async () => {
    const { deps, recus } = monter();
    await appeler(deps, 'list_conversations', { urgent: null, customer_replied: null, flagged: null, done: null, pending: null, archived: null, assigned_to: null, q: null });
    expect(recus.map((r) => r.o)).toEqual([{ limit: 50 }]);
  });

  it('🔴 chaque conversation rend son membre par son nom ET par l’identifiant que le filtre prend (relecture de la 8b)', async () => {
    const conversation = (id: string, assignedTo: string | null, assignedToName: string | null) => ({
      id, contactId: null, profileName: 'Ana', waId: '34600000001', lastMessageAt: '2026-12-01T10:02:00.000Z',
      lastPreview: '¿Cuándo llega?', unread: 1, controlOwner: 'humain', assignedTo, assignedToName,
    }) as unknown as ConversationSummary;
    const { deps, recus } = monter([conversation(CONV, MEMBRE, 'Camille'), conversation(C1, null, null)]);
    const r = await appeler(deps, 'list_conversations', {});
    expect(r.conversations.map((c: Record<string, unknown>) => [c.assigned_to, c.assigned_to_id])).toEqual([['Camille', MEMBRE], [null, null]]);
    // L'identifiant rendu se repasse tel quel au filtre, et arrive au magasin.
    await appeler(deps, 'list_conversations', { assigned_to: r.conversations[0].assigned_to_id });
    expect(recus.at(-1)!.o).toEqual({ limit: 50, affectee: MEMBRE });
  });

  it('🔴 un membre mal formé, une loupe trop longue ou un dossier qui n’est pas un booléen sont refusés sans rien lire', async () => {
    const { deps, recus } = monter();
    for (const args of [
      { assigned_to: 'camille' }, { assigned_to: 12 }, { q: 'x'.repeat(RECHERCHE_CONVERSATIONS_MAX + 1) }, { q: 3 }, { urgent: 'oui' }, { done: 1 }, { customer_replied: 'oui' },
    ]) {
      await expect(appeler(deps, 'list_conversations', args), JSON.stringify(args)).rejects.toMatchObject(refusInvalide);
    }
    expect(recus).toEqual([]);
    // La borne même du magasin, annoncée : à la borne, la loupe passe.
    await appeler(deps, 'list_conversations', { q: 'x'.repeat(RECHERCHE_CONVERSATIONS_MAX) });
    expect(recus).toHaveLength(1);
    expect(outil('list_conversations').entree.properties.q).toMatchObject({ maxLength: RECHERCHE_CONVERSATIONS_MAX });
    expect(outil('list_conversations').entree.properties.assigned_to!.pattern).toBeDefined();
    expect(new RegExp(outil('list_conversations').entree.properties.assigned_to!.pattern!).test('aucune')).toBe(true);
    expect(new RegExp(outil('list_conversations').entree.properties.assigned_to!.pattern!).test(MEMBRE)).toBe(true);
    expect(new RegExp(outil('list_conversations').entree.properties.assigned_to!.pattern!).test('camille')).toBe(false);
  });
});

/** Un fil de trois messages : un reçu, un envoyé, un reçu. */
function message(id: string, direction: 'in' | 'out', body: string, at: string): ConversationMessage {
  return { id, direction, type: 'text', body, buttonPayload: null, createdAt: at, curseur: at } as unknown as ConversationMessage;
}
const FIL = [
  message('m1', 'in', 'Hola', '2026-12-01T10:00:00.000Z'),
  message('m2', 'out', 'Bonjour', '2026-12-01T10:01:00.000Z'),
  message('m3', 'in', '¿Cuándo llega?', '2026-12-01T10:02:00.000Z'),
];

describe('get_messages : la traduction de la page, par l’étape de la lecture de l’écran (B10, livraison 8b)', () => {
  /** Au nom d'une personne, dans une offre qui ouvre l'Inbox, sauf mention : ce que la traduction exige. */
  const lire = (deps: DepsMcp, args: Record<string, unknown>, tenant = T, personne: PersonneMcp | null = PERSONNE) =>
    appeler(deps, 'get_messages', args, tenant, personne);
  function monter(reponse: (messages: ConversationMessage[]) => MessagesTraduits, offre: 'base' | 'pro' = 'pro') {
    const ouvertures: string[] = [];
    const traductions: Array<{ ids: string[]; cible: string }> = [];
    const lectures: string[] = [];
    const deps = {
      offres: offreDe(offre),
      inbox: {
        getConversationContext: async (id: string, tenant: string) => (tenant === T && id === CONV ? { waId: '34600000001', lastInboundAt: null, windowOpen: true } : null),
        getDerniersMessages: async (id: string) => { lectures.push(id); return FIL; },
      },
      ouvrirConversation: async (tenant: string, id: string) => {
        ouvertures.push(`${tenant}:${id}`);
        return {
          traduire: async (messages: ConversationMessage[], cible: string) => {
            traductions.push({ ids: messages.map((m) => m.id), cible });
            return reponse(messages);
          },
        };
      },
    } as unknown as DepsMcp;
    return { deps, ouvertures, traductions, lectures };
  }
  it('🔴 un modèle envoyé porte ce que le contact a lu ; un autre message n’a pas de clé `template` (plan du 2026-12-24)', async () => {
    const lu = { nom: 'guide', texte: 'Bonjour Léa', fichier: { genre: 'document' as const, nom: 'guide.pdf' } };
    const { deps } = monter(traduits);
    (deps.inbox as unknown as { getDerniersMessages: unknown }).getDerniersMessages = async () => [
      { ...message('m1', 'out', 'Template « guide »', '2026-12-24T10:00:00.000Z'), type: 'template', modele: lu },
      { ...message('m2', 'out', 'Template « ancien »', '2026-12-24T10:01:00.000Z'), type: 'template', modele: null },
    ];
    const r = await lire(deps, { conversation_id: CONV });
    expect(r.messages[0]).toMatchObject({ body: 'Template « guide »', template: lu });
    expect(r.messages[1]).not.toHaveProperty('template');
  });
  const traduits = (messages: ConversationMessage[]): MessagesTraduits => ({
    messages: messages.map((m) => (m.direction === 'in'
      ? { ...m, affiche: `[fr] ${m.body}`, traduit: true, traductionEchouee: false }
      : { ...m, affiche: m.body ?? '', traduit: false, traductionEchouee: false })),
    traductionIndisponible: false,
  });

  it('🔴 la page lue part à la traduction de la conversation, dans l’espace du jeton, et chaque reçu traduit porte sa traduction', async () => {
    const { deps, ouvertures, traductions } = monter(traduits);
    const r = await lire(deps, { conversation_id: CONV, translate_to: 'fr' });
    expect(ouvertures).toEqual([`${T}:${CONV}`]);
    expect(traductions).toEqual([{ ids: ['m1', 'm2', 'm3'], cible: 'fr' }]);
    expect(r.messages.map((m: Record<string, unknown>) => m.translation)).toEqual(['[fr] Hola', undefined, '[fr] ¿Cuándo llega?']);
    expect(r).toMatchObject({ translated_to: 'fr', translation_unavailable: null });
  });

  it('🔴 sans traduction possible, la lecture passe quand même et dit la cause, comme l’écran', async () => {
    for (const cause of ['instance', 'credit', 'plafond', 'credit_insuffisant', 'cle_en_preparation', 'cle'] as const) {
      const { deps } = monter((messages) => ({ messages, traductionIndisponible: true, traductionCause: cause }));
      const r = await lire(deps, { conversation_id: CONV, translate_to: 'en' });
      expect(r.translation_unavailable, cause).toBe(cause);
      expect(r.messages.map((m: Record<string, unknown>) => m.body)).toEqual(['Hola', 'Bonjour', '¿Cuándo llega?']);
      expect(r.messages.some((m: Record<string, unknown>) => 'translation' in m)).toBe(false);
    }
  });

  it('un message tenté et non revenu le dit ; sans translate_to, rien ne part à la traduction', async () => {
    const { deps, ouvertures } = monter((messages) => ({
      messages: messages.map((m) => ({ ...m, affiche: m.body ?? '', traduit: false, traductionEchouee: m.id === 'm3' })),
      traductionIndisponible: false,
    }));
    const r = await lire(deps, { conversation_id: CONV, translate_to: 'fr' });
    expect(r.messages.map((m: Record<string, unknown>) => m.translation_failed)).toEqual([undefined, undefined, true]);
    const sans = await lire(deps, { conversation_id: CONV });
    expect(ouvertures).toHaveLength(1);
    expect(sans).not.toHaveProperty('translated_to');
    expect(sans).not.toHaveProperty('translation_unavailable');
  });

  it('🔴 une autre langue est refusée avant toute lecture ; une conversation d’un autre espace ne part jamais à la traduction', async () => {
    const { deps, ouvertures, lectures } = monter(traduits);
    await expect(lire(deps, { conversation_id: CONV, translate_to: 'nl' })).rejects.toMatchObject(refusInvalide);
    expect(lectures).toEqual([]);
    await expect(lire(deps, { conversation_id: CONV, translate_to: 'fr' }, AILLEURS)).rejects.toMatchObject({ code: 'not_found' });
    expect(ouvertures).toEqual([]);
  });

  it('🔴 la traduction dépense le crédit : sans personne (une clé d’API), le refus d’un geste au nom d’une personne, sans rien lire ni traduire (relecture de la 8b)', async () => {
    const { deps, ouvertures, lectures } = monter(traduits);
    await expect(lire(deps, { conversation_id: CONV, translate_to: 'fr' }, T, null)).rejects.toMatchObject({
      code: 'forbidden', message: expect.stringMatching(/^connexion OAuth requise/),
    });
    expect(lectures).toEqual([]);
    expect(ouvertures).toEqual([]);
    // La lecture du fil, elle, reste ouverte à une clé.
    expect((await lire(deps, { conversation_id: CONV }, T, null)).messages).toHaveLength(3);
    expect(ouvertures).toEqual([]);
    // L'argument le dit : il dépense le crédit IA, exige une personne et l'Inbox, et un message se paie une fois PAR LANGUE.
    expect(outil('get_messages').entree.properties.translate_to!.description).toMatch(
      /Spends the workspace AI credit: needs a signed-in person \(not an API key\) and the plan's Inbox\. A message is paid once per language/,
    );
  });

  it('🔴 hors de l’Inbox de l’offre (le Free), le refus d’offre habituel, avec son lien, sans rien lire ni traduire ; la lecture reste ouverte (relecture de la 8b)', async () => {
    const { deps, ouvertures, lectures } = monter(traduits, 'base');
    await expect(lire(deps, { conversation_id: CONV, translate_to: 'en' })).rejects.toMatchObject({
      code: 'plan_required', precisions: { cause: 'plan_feature_unavailable', action: adresseOffre() },
      message: expect.stringContaining('l’Inbox'),
    });
    expect(lectures).toEqual([]);
    expect(ouvertures).toEqual([]);
    expect((await lire(deps, { conversation_id: CONV })).messages).toHaveLength(3);
    expect(ouvertures).toEqual([]);
  });

  it('🔴 `traduire` est l’étape même de `lire` : le traducteur de l’espace, sur ces messages ; sans traducteur, la cause « instance »', async () => {
    const appels: Array<{ tenant: string; id: string; ids: string[]; cible: string }> = [];
    const conversations = {
      getConversationContext: async () => ({ waId: '34600000001', lastInboundAt: null, windowOpen: true }),
      getMessages: async () => FIL,
      getDerniersRepris: async () => [],
      getControlOwner: async () => 'humain' as never,
      markConversationRead: async () => {},
    };
    const avec = creerOuvertureConversationInbox({
      conversations, visiteurs: sansVisiteur, lireMediaMessage: async () => null,
      traduireFil: async (tenant, id, messages, cible) => {
        appels.push({ tenant, id, ids: messages.map((m) => m.id), cible });
        return { indisponible: 'credit', messages: messages.map((m) => ({ ...m, affiche: m.body ?? '', traduit: false, traductionEchouee: false })) };
      },
    });
    const ouverte = (await avec(T, CONV))!;
    expect(await ouverte.traduire([FIL[0]!], 'fr')).toMatchObject({ traductionIndisponible: true, traductionCause: 'credit' });
    expect(await ouverte.lire(undefined, 'fr')).toMatchObject({ traductionIndisponible: true, traductionCause: 'credit' });
    expect(appels).toEqual([{ tenant: T, id: CONV, ids: ['m1'], cible: 'fr' }, { tenant: T, id: CONV, ids: ['m1', 'm2', 'm3'], cible: 'fr' }]);
    const sans = creerOuvertureConversationInbox({ conversations, visiteurs: sansVisiteur, lireMediaMessage: async () => null });
    expect(await (await sans(T, CONV))!.traduire(FIL, 'en')).toEqual({ messages: FIL, traductionIndisponible: true, traductionCause: 'instance' });
  });
});

/**
 * LA VRAIE CHAÎNE (relecture de la 8b) : `get_messages` traduit par la vraie ouverture (`creerOuvertureConversationInbox`),
 * le vrai `traduireFil` et le vrai `creerTraducteur`, câblés comme dans `src/index.ts` ; seuls la passerelle du modèle, le
 * crédit, la clé et le fil en base sont factices. Le fil factice garde ce que le rangement y écrit, comme les colonnes
 * `traduction` et `traduction_langue` que relit `getDerniersMessages` : c'est ce qui rend une relecture gratuite.
 */
describe('get_messages et sa traduction par la vraie chaîne : un débit par appel au modèle (relecture de la 8b)', () => {
  const COUT_DOLLARS = 0.002;
  const TAUX = 0.9;
  const COMMISSION = 20;
  function monter() {
    const fil = FIL.map((m) => ({ ...m, traduction: null as string | null, traductionLangue: null as string | null }));
    const appelsModele: Array<{ tenant: string; ids: string[] }> = [];
    const debits: Array<{ tenant: string; montant: number }> = [];
    const etat: { acces: AccesCreditIa; cle: VerdictCle } = { acces: 'ok', cle: 'prete' };
    const lecture = () => fil.map((m) => ({ ...m }));
    const conversations = {
      getConversationContext: async (id: string, tenant: string) => (tenant === T && id === CONV ? { waId: '34600000001', lastInboundAt: null, windowOpen: true } : null),
      getDerniersMessages: async () => lecture(),
      getMessages: async () => lecture(),
      getDerniersRepris: async () => [],
      getControlOwner: async () => 'humain' as never,
      markConversationRead: async () => {},
    };
    const traducteur = creerTraducteur({
      client: {
        // Le modèle factice traduit les textes qu'on lui demande, rien d'autre ; l'appel coûte, comme au Gateway.
        completer: async (input): Promise<ReponseChat> => {
          const ids = [...input.messages.map((m) => m.content ?? '').join('\n').matchAll(/<<<TEXTE id=([^>]+)>>>/g)].map((x) => x[1]!);
          appelsModele.push({ tenant: input.tenantId, ids });
          const n = appelsModele.length;
          return {
            texte: null, finish: 'tool_calls', generationId: null,
            appelsOutils: [{ id: `appel-${n}`, nom: OUTIL_TRADUIRE, argumentsJson: JSON.stringify({ traductions: ids.map((id) => ({ id, texte: `(${n}) ${id}`, langueSource: 'es' })) }) }],
            usage: { tokensIn: 10, tokensOut: 10, tokensCaches: 0, coutDollars: COUT_DOLLARS },
          };
        },
      },
      modele: 'modele-test',
      credit: {
        acces: async () => etat.acces,
        debiterTraduction: async (tenant: string, montant: number) => { debits.push({ tenant, montant }); },
      },
      assurerCle: async () => etat.cle,
      tauxEurParDollar: TAUX,
      commissionPour: async () => COMMISSION,
    });
    // Le câblage de `src/index.ts` (`traduireFilInbox`), sur un rangement qui écrit dans le fil factice.
    const traductions = {
      ranger: async (tenant: string, conversationId: string | null, liste: Array<{ messageId: string; texte: string; langue: LangueConsole }>) => {
        for (const t of liste) {
          const m = fil.find((x) => x.id === t.messageId);
          if (m && tenant === T && conversationId === CONV) { m.traduction = t.texte; m.traductionLangue = t.langue; }
        }
      },
      apprendreLangueContact: async () => {},
    };
    const ouvrirConversation = creerOuvertureConversationInbox({
      conversations, visiteurs: sansVisiteur, lireMediaMessage: async () => null,
      traduireFil: (tenant, conversationId, messages, cible) => traduireFil({ traducteur, traductions }, { tenantId: tenant, conversationId, messages, cible }),
    });
    const deps = { offres: offreDe('pro'), inbox: conversations, ouvrirConversation } as unknown as DepsMcp;
    const lire = (cible: LangueConsole) => appeler(deps, 'get_messages', { conversation_id: CONV, translate_to: cible }, T, PERSONNE);
    return { lire, appelsModele, debits, etat };
  }
  const traductionsDe = (r: Record<string, any>) => r.messages.map((m: Record<string, unknown>) => m.translation);

  it('🔴 un appel au modèle, un débit au prix client ; relue dans la même langue, la page ne coûte rien ; une autre langue se paie à nouveau', async () => {
    const { lire, appelsModele, debits } = monter();
    const unDebit = { tenant: T, montant: prixClientMicroEur(COUT_DOLLARS, TAUX, COMMISSION) };
    expect(unDebit.montant).toBeGreaterThan(0);

    const premiere = await lire('fr');
    // Les seuls messages reçus partent au modèle, dans l'espace du jeton, et l'appel est débité une fois.
    expect(appelsModele).toEqual([{ tenant: T, ids: ['m1', 'm3'] }]);
    expect(debits).toEqual([unDebit]);
    expect(traductionsDe(premiere)).toEqual(['(1) m1', undefined, '(1) m3']);
    expect(premiere).toMatchObject({ translated_to: 'fr', translation_unavailable: null });

    // Relue en français : la traduction rangée, sans appel ni débit.
    const relue = await lire('fr');
    expect(appelsModele).toHaveLength(1);
    expect(debits).toEqual([unDebit]);
    expect(traductionsDe(relue)).toEqual(['(1) m1', undefined, '(1) m3']);

    // Payé une fois PAR LANGUE : l'anglais repart au modèle, et se débite.
    const anglais = await lire('en');
    expect(appelsModele).toEqual([{ tenant: T, ids: ['m1', 'm3'] }, { tenant: T, ids: ['m1', 'm3'] }]);
    expect(debits).toEqual([unDebit, unDebit]);
    expect(traductionsDe(anglais)).toEqual(['(2) m1', undefined, '(2) m3']);
  });

  it('🔴 quand une cause empêche la traduction, ni appel au modèle ni débit, et la lecture dit la cause', async () => {
    for (const [cause, etat] of [
      ['credit', { acces: 'epuise', cle: 'prete' }], ['plafond', { acces: 'plafond', cle: 'prete' }],
      ['credit_insuffisant', { acces: 'ok', cle: 'credit_insuffisant' }], ['cle_en_preparation', { acces: 'ok', cle: 'en_preparation' }],
      ['cle', { acces: 'ok', cle: 'indisponible' }],
    ] as const) {
      const f = monter();
      Object.assign(f.etat, etat);
      const r = await f.lire('fr');
      expect(r.translation_unavailable, cause).toBe(cause);
      expect(traductionsDe(r), cause).toEqual([undefined, undefined, undefined]);
      expect(f.appelsModele, cause).toEqual([]);
      expect(f.debits, cause).toEqual([]);
    }
  });
});

describe('list_scenarios : tous les rayons, par la fonction de la route (B10, livraison 8b)', () => {
  /** Le dépôt, comme le vrai : une classe dont la méthode lit `this`, pour qu'une méthode détachée lève ici. */
  class FauxScenarios {
    readonly appels: Array<[string, Rayon]> = [];
    private readonly parRayon: Record<Rayon, Array<{ id: string; name: string; nodeCount: number }>> = {
      general: [{ id: 'g1', name: 'Accueil', nodeCount: 3 }],
      shopify: [{ id: 's1', name: 'Commande payée', nodeCount: 2 }],
      hubspot: [{ id: 'h1', name: 'Transaction', nodeCount: 0 }],
      woocommerce: [{ id: 'w1', name: 'Commande expédiée', nodeCount: 1 }],
    };
    async listResume(tenant: string, rayon: Rayon) {
      this.appels.push([tenant, rayon]);
      return this.parRayon[rayon];
    }
  }

  it('🔴 rayons « tous » : chaque rayon, rayon par rayon, chaque scénario avec le sien, dans l’espace du jeton', async () => {
    const scenarios = new FauxScenarios();
    const r = await appeler({ scenarios } as unknown as DepsMcp, 'list_scenarios', { rayons: 'tous' });
    expect(scenarios.appels).toEqual([[T, 'general'], [T, 'shopify'], [T, 'hubspot'], [T, 'woocommerce']]);
    expect(r.scenarios).toEqual([
      { id: 'g1', nom: 'Accueil', publie: true, rayon: 'general' },
      { id: 's1', nom: 'Commande payée', publie: true, rayon: 'shopify' },
      { id: 'h1', nom: 'Transaction', publie: false, rayon: 'hubspot' },
      { id: 'w1', nom: 'Commande expédiée', publie: true, rayon: 'woocommerce' },
    ]);
  });

  it('sans rayons, le Builder seul, comme avant ; un autre rayon demandé est refusé sans rien lire', async () => {
    const scenarios = new FauxScenarios();
    const r = await appeler({ scenarios } as unknown as DepsMcp, 'list_scenarios', {});
    expect(r.scenarios).toEqual([{ id: 'g1', nom: 'Accueil', publie: true }]);
    await expect(appeler({ scenarios } as unknown as DepsMcp, 'list_scenarios', { rayons: 'shopify' })).rejects.toMatchObject(refusInvalide);
    expect(scenarios.appels).toEqual([[T, 'general']]);
  });
});

describe('find_contacts : feuilleter par le décalage du magasin (B10, livraison 8b)', () => {
  function monter() {
    const requetes: Array<{ tenant: string; limit: number; offset: number }> = [];
    const deps = {
      offres: { offreDe: async () => ({ offre: 'pro', droits: DROITS.pro, retourEnBaseLe: null, agence: null }) },
      contacts: {
        suiviSegments: async () => ({ boutique: null }),
        etiquettesInconnues: async () => [],
        count: async () => 250,
        query: async (tenant: string, _f: unknown, limit: number, offset: number) => { requetes.push({ tenant, limit, offset }); return []; },
        filsDesContacts: async () => new Map(),
      },
    } as unknown as DepsMcp;
    return { deps, requetes };
  }

  it('🔴 offset arrive au magasin, dans l’espace du jeton ; absent, la première page ; hors bornes, ramené dans les bornes annoncées', async () => {
    const { deps, requetes } = monter();
    for (const offset of [100, undefined, -5, DECALAGE_MAX_CONTACTS + 1]) {
      await appeler(deps, 'find_contacts', { tags: ['vip'], limit: 100, ...(offset === undefined ? {} : { offset }) });
    }
    expect(requetes).toEqual([
      { tenant: T, limit: 100, offset: 100 }, { tenant: T, limit: 100, offset: 0 }, { tenant: T, limit: 100, offset: 0 },
      { tenant: T, limit: 100, offset: DECALAGE_MAX_CONTACTS },
    ]);
    expect(outil('find_contacts').entree.properties.offset).toMatchObject({ minimum: 0, maximum: DECALAGE_MAX_CONTACTS });
  });
});

describe('les chiffres : la série du coût filtrée, les campagnes archivées (B10, livraison 8b)', () => {
  const jour = todayParis();
  type Appel = { quoi: string; tenant: string; plus?: unknown };
  function monter(offre: 'base' | 'pro') {
    const appels: Appel[] = [];
    const inertes = mcpChiffresInertes.chiffres;
    const chiffres: DepsChiffresMcp = {
      ...inertes,
      stats: { ...inertes.stats, getErrorBreakdown: async (tenant: string) => { appels.push({ quoi: 'erreurs', tenant }); return []; } },
      getCostSeries: async (tenant: string, _r: DateRange, filtre) => {
        appels.push({ quoi: 'serie', tenant, plus: filtre });
        return { marketing: [], utility: [], total: 0, hasRates: true, currency: 'EUR', nonChiffrables: 0, sansCategorie: 0, sansTarif: 0 };
      },
      getCoutParCampagne: async (tenant: string, _r: DateRange, opts) => {
        appels.push({ quoi: 'campagnes', tenant, plus: opts });
        return { lignes: [], tronque: false, currency: 'EUR', hasRates: true };
      },
    };
    const deps = { offres: { offreDe: async () => ({ offre, droits: DROITS[offre], retourEnBaseLe: null, agence: null }) }, chiffres } as unknown as DepsMcp;
    return { deps, appels };
  }

  it('🔴 get_message_stats : les campagnes, ou les modèles, filtrent la série du coût par le filtre de la route, rien d’autre', async () => {
    const { deps, appels } = monter('pro');
    const r = await appeler(deps, 'get_message_stats', { campaign_ids: [C1, C1] });
    const parModele = await appeler(deps, 'get_message_stats', { template_names: ['promo'], campaign_ids: [] });
    // Le même filtre que la route du graphe du coût, dédupliqué ; une liste vide ne filtre pas.
    expect(appels.filter((a) => a.quoi === 'serie')).toEqual([
      { quoi: 'serie', tenant: T, plus: filtreDesListes({ campaignIds: [C1], templateNames: [] }) },
      { quoi: 'serie', tenant: T, plus: filtreDesListes({ campaignIds: [], templateNames: ['promo'] }) },
    ]);
    expect(r.cout_estime.filtre).toEqual({ campaign_ids: [C1], template_names: [] });
    expect(parModele.cout_estime.filtre).toEqual({ campaign_ids: [], template_names: ['promo'] });
    // La note dit ce que compte un modèle : tous ses envois facturables, en campagne ou non (relecture de la 8b).
    expect(r.a_savoir.find((l: string) => l.startsWith('cout_estime.filtre'))).toContain('tous les envois facturables de ces modèles, en campagne ou non');
    // Sans filtre, la série de tout l'espace, comme avant, et aucun filtre annoncé.
    const tout = await appeler(deps, 'get_message_stats', {});
    expect(appels.filter((a) => a.quoi === 'serie').at(-1)).toEqual({ quoi: 'serie', tenant: T, plus: {} });
    expect(tout.cout_estime).not.toHaveProperty('filtre');
  });

  it('🔴 get_message_stats : les campagnes ET les modèles ensemble sont refusés sans rien lire, comme l’écran qui les rend exclusifs (relecture de la 8b)', async () => {
    const { deps, appels } = monter('pro');
    await expect(appeler(deps, 'get_message_stats', { campaign_ids: [C1], template_names: ['promo'] })).rejects.toMatchObject({
      code: 'invalid_args', message: expect.stringContaining('pas les deux'),
    });
    expect(appels).toEqual([]);
    // Le schéma l'annonce, à chacune des deux listes.
    const { campaign_ids: campagnes, template_names: modeles } = outil('get_message_stats').entree.properties;
    expect(campagnes!.description).toContain('Not with template_names');
    expect(modeles!.description).toContain('Not with campaign_ids');
  });

  it('🔴 get_message_stats : une liste mal formée ou trop longue est refusée ; en Free, le filtre du coût renvoie à l’offre, sans rien lire', async () => {
    const { deps, appels } = monter('pro');
    for (const args of [
      { campaign_ids: ['pas-un-uuid'] }, { campaign_ids: C1 }, { template_names: [''] },
      { campaign_ids: Array.from({ length: LISTE_FILTRE_MAX + 1 }, (_, i) => `${C1.slice(0, 24)}${String(i).padStart(12, '0')}`) },
    ]) {
      await expect(appeler(deps, 'get_message_stats', args), JSON.stringify(args).slice(0, 60)).rejects.toMatchObject(refusInvalide);
    }
    expect(appels).toEqual([]);
    const free = monter('base');
    await expect(appeler(free.deps, 'get_message_stats', { template_names: ['promo'] })).rejects.toMatchObject({ code: 'plan_limit' });
    expect(free.appels).toEqual([]);
  });

  it('🔴 get_campaign_stats : include_archived vers la bascule des archivées du tableau du coût ; absent ou null, faux ; un autre type refusé', async () => {
    const { deps, appels } = monter('pro');
    await appeler(deps, 'get_campaign_stats', { include_archived: true, du: addDays(jour, -6), au: jour });
    await appeler(deps, 'get_campaign_stats', {});
    // `null` vaut absence, comme les autres arguments du lot (relecture de la 8b).
    await appeler(deps, 'get_campaign_stats', { include_archived: null });
    await expect(appeler(deps, 'get_campaign_stats', { include_archived: 'oui' })).rejects.toMatchObject(refusInvalide);
    expect(appels.filter((a) => a.quoi === 'campagnes')).toEqual([
      { quoi: 'campagnes', tenant: T, plus: { inclureArchivees: true } }, { quoi: 'campagnes', tenant: T, plus: { inclureArchivees: false } },
      { quoi: 'campagnes', tenant: T, plus: { inclureArchivees: false } },
    ]);
  });

  it('🔴 get_campaign_stats : la note des campagnes suit la bascule des archivées (relecture de la 8b)', async () => {
    const { deps } = monter('pro');
    const note = (r: Record<string, any>) => r.a_savoir.find((l: string) => l.startsWith('campagnes : '));
    const avec = await appeler(deps, 'get_campaign_stats', { include_archived: true });
    expect(note(avec)).toMatch(/^campagnes : les campagnes archivées comprises/);
    expect(avec.a_savoir.some((l: string) => l.includes('sans les campagnes archivées'))).toBe(false);
    const sans = await appeler(deps, 'get_campaign_stats', {});
    expect(note(sans)).toMatch(/^campagnes : sans les campagnes archivées/);
  });
});
