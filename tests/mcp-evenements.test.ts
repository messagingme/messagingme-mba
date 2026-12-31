import { describe, it, expect } from 'vitest';
import { OUTILS, outilsPour, type DepsMcp } from '../src/mcp/outils';
import { RefusOutil } from '../src/mcp/saisie';
import { refusDesClesInconnues } from '../src/mcp/serveur';
import { mcpEvenementsInertes } from './routes-inertes';
import { JOURNAL_PAGE_MAX, type DepsGestionEvenements } from '../src/evenements/gestion';
import type { AdresseVue, EnvoiVue } from '../src/evenements/store.pg';

/**
 * LES WEBHOOKS SORTANTS DEPUIS CLAUDE CODE (lot 12, livraison A) : deux outils, qui appellent la MÊME gestion que la
 * console (`src/evenements/gestion.ts`, testée à part) et n'exigent rien de plus qu'une personne.
 */
const T = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
const A = 'c3d4e5f6-a7b8-4c9d-8e0f-1a2b3c4d5e6f';
const outil = (nom: string) => OUTILS.find((o) => o.nom === nom)!;

function deps(o: { limite?: number | null; couteuxAccepte?: boolean; revoquee?: boolean } = {}) {
  const audit: Array<{ action: string; userId: string | null; detail: unknown }> = [];
  // Lot D de l'audit : l'autorisation que chaque création passe au magasin.
  const creees: Array<string | null> = [];
  const vue: AdresseVue = {
    id: A, url: 'https://app.client.fr/hook', description: '', types: ['message.received'], active: true, creeLe: '2026-10-08T10:00:00.000Z',
    ancienSecretJusqua: null, derniereLivraisonLe: null, enReessai: 0, echecs: 0, application: null,
  };
  const gestion: DepsGestionEvenements = {
    ...mcpEvenementsInertes.evenements.gestion,
    limiteAdresses: async () => (o.limite === undefined ? null : o.limite),
    typesDuSoloOuverts: async () => true,
  };
  gestion.adresses = {
    ...mcpEvenementsInertes.evenements.gestion.adresses,
    compterActives: async () => 1,
    creer: async (_t, a, autorisation) => {
      if (o.revoquee) return null;
      creees.push(autorisation);
      return { ...vue, types: [...a.types] };
    },
    pourEnvoi: async () => ({ url: vue.url, active: true, ia: null, rang: 1, secretChiffre: 'c:whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw', secretPrecedentChiffre: null, secretPrecedentJusqua: null }),
  };
  gestion.envois = { ...gestion.envois, noterEssai: async () => {} };
  gestion.chiffrer = (c) => `c:${c}`;
  gestion.dechiffrer = (c) => c.slice(2);
  gestion.appeler = async () => ({ livre: false, definitif: false, code: 401, extrait: 'signature invalide' });
  const d = {
    evenements: { gestion, audit: async (_t: string, acteur: { userId: string | null }, action: string, _c: unknown, detail: unknown) => { audit.push({ action, userId: acteur.userId, detail }); } },
    couteux: { consommer: async () => ({ accepte: o.couteuxAccepte ?? true, attenteMs: 3000 }) },
  } as unknown as DepsMcp;
  return { d, audit, creees };
}

describe('les outils MCP des webhooks sortants', () => {
  it('🔴 les deux exigent une personne : une clé d’API (un connecteur d’agent) ne les voit pas', () => {
    for (const nom of ['create_webhook_endpoint', 'send_test_event']) expect(outil(nom).exigePersonne).toBe(true);
    const parCle = outilsPour({ scopes: ['mcp:read', 'mcp:write'], personne: null } as never).map((o) => o.nom);
    expect(parCle).not.toContain('create_webhook_endpoint');
    expect(parCle).not.toContain('send_test_event');
  });

  it('🔴 la personne de la console (son CSM, sans autorisation OAuth) ne crée pas une adresse, et n’en renouvelle pas le secret', async () => {
    const { d, creees } = deps();
    const console = { userId: 'u1', autorisationId: null };
    await expect(outil('create_webhook_endpoint').executer(d, T, { url: 'https://app.client.fr/hook' }, console)).rejects.toThrow(/page Webhooks/);
    await expect(outil('update_webhook_endpoint').executer(d, T, { adresse_id: '11111111-1111-4111-8111-111111111111', active: false, rotate_secret: true }, console)).rejects.toThrow(/page Webhooks/);
    expect(creees).toEqual([]);
  });

  it('🔴 la création rend le secret une fois, et l’audit signe la personne et l’origine, sans le secret', async () => {
    const { d, audit, creees } = deps();
    const r = await outil('create_webhook_endpoint').executer(d, T, { url: 'https://app.client.fr/hook' }, { userId: 'u1', autorisationId: 'aut-1' }) as { secret: string; adresse: { types: string[] } };
    // 🔴 Lot D de l'audit : l'adresse est rattachée à l'autorisation de la personne, que sa révocation met en pause.
    expect(creees).toEqual(['aut-1']);
    expect(r.secret).toMatch(/^whsec_/);
    expect(r.adresse.types).not.toContain('message.delivered');
    expect(audit).toEqual([{ action: 'evenements.adresse_creee', userId: 'u1', detail: { url: 'https://app.client.fr/hook', types: r.adresse.types, via: 'mcp', autorisation: 'aut-1' } }]);
    expect(JSON.stringify(audit)).not.toContain(r.secret.slice(6));
  });

  it('🔴 lot D de l’audit : une autorisation révoquée pendant l’appel refuse la création, sans trace', async () => {
    const { d, audit } = deps({ revoquee: true });
    await expect(outil('create_webhook_endpoint').executer(d, T, { url: 'https://app.client.fr/hook' }, { userId: 'u1', autorisationId: 'aut-1' }))
      .rejects.toThrow(/vient d’être révoquée/);
    expect(audit).toEqual([]);
  });

  it('un refus de la gestion garde sa phrase : la limite de l’offre', async () => {
    const { d } = deps({ limite: 1 });
    await expect(outil('create_webhook_endpoint').executer(d, T, { url: 'https://app.client.fr/hook' }, { userId: 'u1', autorisationId: 'aut-1' }))
      .rejects.toThrow(/Limite de votre offre atteinte : 1 adresse de webhook sortant/);
  });

  it('l’essai rend ce que l’application a répondu, et compte dans les opérations lourdes', async () => {
    const r = await outil('send_test_event').executer(deps().d, T, { adresse_id: A }, { userId: 'u1', autorisationId: 'aut-1' });
    expect(r).toMatchObject({ livre: false, code: 401, reponse: 'signature invalide' });
    await expect(outil('send_test_event').executer(deps({ couteuxAccepte: false }).d, T, { adresse_id: A }, { userId: 'u1', autorisationId: 'aut-1' }))
      .rejects.toBeInstanceOf(RefusOutil);
  });
});

describe('la liste, le journal et le rejeu depuis Claude (lot 13, domaine 4)', () => {
  const ENVOI: EnvoiVue = {
    id: 'd4e5f6a7-b8c9-4d0e-8f1a-2b3c4d5e6f7a', evenementId: 'evt_0123456789abcdef0123456789abcdef', type: 'message.received', statut: 'livre',
    tentatives: 1, dernierCode: 200, derniereReponse: 'ok', prochainEssaiLe: null, creeLe: '2026-10-09T10:00:00.000Z', livreLe: '2026-10-09T10:00:01.000Z', corps: '{}',
  };
  function avecJournal() {
    const { d, audit } = deps();
    const vus: Array<{ tenant: string; avant: string | null; limite: number }> = [];
    d.evenements.gestion.adresses = {
      ...d.evenements.gestion.adresses,
      lister: async () => [{
        id: A, url: 'https://app.client.fr/hook', description: '', types: ['message.received'], active: true, creeLe: '2026-10-08T10:00:00.000Z',
        ancienSecretJusqua: null, derniereLivraisonLe: null, enReessai: 0, echecs: 2, application: null,
      }],
      existe: async (t, id) => t === T && id === A,
    };
    d.evenements.gestion.envois = {
      ...d.evenements.gestion.envois,
      journal: async (t, _id, p) => { vus.push({ tenant: t, avant: p.avant?.toISOString() ?? null, limite: p.limite }); return [ENVOI]; },
      rejouer: async (t, id) => (t === T && id === ENVOI.id ? { tentative: 2, adresseId: A } : null),
    };
    d.evenements.gestion.enfiler = async () => {};
    return { d, audit, vus };
  }

  it('la page du journal annoncée à Claude est celle de la gestion', () => {
    expect(JOURNAL_PAGE_MAX).toBe(100);
  });

  it('🔴 la liste, le journal et le rejeu exigent une personne : une adresse peut porter un jeton dans son chemin', () => {
    expect(outil('list_webhook_endpoints').exigePersonne).toBe(true);
    expect(outil('get_webhook_deliveries').exigePersonne).toBe(true);
    expect(outil('replay_webhook_delivery').exigePersonne).toBe(true);
    const parCle = outilsPour({ scopes: ['mcp:read', 'mcp:write'], personne: null } as never).map((o) => o.nom);
    expect(parCle).not.toContain('list_webhook_endpoints');
    expect(parCle).not.toContain('get_webhook_deliveries');
    expect(parCle).not.toContain('replay_webhook_delivery');
  });

  it('la liste et le journal ont les vues de l’API (webhookV1, deliveryV1)', async () => {
    const { d, vus } = avecJournal();
    expect(await outil('list_webhook_endpoints').executer(d, T, {}, { userId: 'u1', autorisationId: 'aut-1' })).toMatchObject({
      adresses: [{ id: A, url: 'https://app.client.fr/hook', active: true, failed: 2 }], limite: null, types: expect.arrayContaining(['template.status_changed']),
    });
    const j = await outil('get_webhook_deliveries').executer(d, T, { adresse_id: A, limit: 1, before: '2026-10-09T11:00:00Z' }, { userId: 'u1', autorisationId: 'aut-1' });
    expect(j).toEqual({
      envois: [expect.objectContaining({ id: ENVOI.id, status: 'delivered', eventId: ENVOI.evenementId })],
      next_before: ENVOI.creeLe,
    });
    expect(vus).toEqual([{ tenant: T, avant: '2026-10-09T11:00:00.000Z', limite: 1 }]);
    await expect(outil('get_webhook_deliveries').executer(d, T, { adresse_id: A, before: 'hier' }, { userId: 'u1', autorisationId: 'aut-1' })).rejects.toThrow(/before/);
  });

  it('🔴 le rejeu repart, signé de la personne dans l’audit ; un envoi inconnu est un refus lisible', async () => {
    const { d, audit } = avecJournal();
    expect(await outil('replay_webhook_delivery').executer(d, T, { envoi_id: ENVOI.id }, { userId: 'u1', autorisationId: 'aut-1' })).toEqual({ rejoue: true, endpoint_id: A });
    expect(audit).toEqual([{ action: 'evenements.envoi_rejoue', userId: 'u1', detail: { via: 'mcp' } }]);
    await expect(outil('replay_webhook_delivery').executer(d, T, { envoi_id: 'e5f6a7b8-c9d0-4e1f-8a2b-3c4d5e6f7a8b' }, { userId: 'u1', autorisationId: 'aut-1' }))
      .rejects.toThrow(/rien à rejouer/);
  });

  /** Le rejeu en masse (B10, livraison 7e-2) : la MÊME fonction que le bouton de la page de l'adresse (`rejouerEchecs`). */
  function avecEchecs(o: { couteuxAccepte?: boolean } = {}) {
    const { d, audit } = avecJournal();
    if (o.couteuxAccepte === false) (d as unknown as { couteux: unknown }).couteux = { consommer: async () => ({ accepte: false, attenteMs: 3000 }) };
    const demandes: Array<{ tenant: string; adresse: string; depuis: string; max: number }> = [];
    const enfiles: Array<{ tenantId: string; envoiId: string; tentative: number }> = [];
    d.evenements.gestion.envois = {
      ...d.evenements.gestion.envois,
      rejouerEchecs: async (t, adresse, depuis, max) => {
        demandes.push({ tenant: t, adresse, depuis: depuis.toISOString(), max });
        return [{ id: 'e1', tentative: 3 }, { id: 'e2', tentative: 4 }];
      },
    };
    d.evenements.gestion.enfiler = async (j) => { enfiles.push(j); };
    return { d, audit, demandes, enfiles };
  }
  const PERSONNE = { userId: 'u1', autorisationId: 'aut-1' };

  it('🔴 replay_failed_deliveries : une personne ; les échecs de l’adresse depuis la date, renfilés, la trace signée et comptée', async () => {
    expect(outil('replay_failed_deliveries').exigePersonne).toBe(true);
    // Appelé sans personne (un serveur contourné), il refuse avant tout, comme les autres écritures du lot.
    const sans = avecEchecs();
    await expect(outil('replay_failed_deliveries').executer(sans.d, T, { endpoint_id: A, since: '2026-12-01T08:00:00Z' }, null)).rejects.toMatchObject({ code: 'forbidden' });
    expect(sans.demandes).toEqual([]);
    expect(outilsPour({ scopes: ['mcp:read', 'mcp:write'], personne: null } as never).map((o) => o.nom)).not.toContain('replay_failed_deliveries');
    const { d, audit, demandes, enfiles } = avecEchecs();
    expect(await outil('replay_failed_deliveries').executer(d, T, { endpoint_id: A, since: '2026-12-01T08:00:00Z' }, PERSONNE))
      .toEqual({ replayed: 2, max: 500 });
    expect(demandes).toEqual([{ tenant: T, adresse: A, depuis: '2026-12-01T08:00:00.000Z', max: 500 }]);
    expect(enfiles).toEqual([{ tenantId: T, envoiId: 'e1', tentative: 3 }, { tenantId: T, envoiId: 'e2', tentative: 4 }]);
    expect(audit).toEqual([{ action: 'evenements.echecs_rejoues', userId: 'u1', detail: { via: 'mcp', rejoues: 2 } }]);
  });

  it('🔴 replay_failed_deliveries : une adresse d’un autre espace, une date sans fuseau, le plafond épuisé : rien ne repart', async () => {
    const { d, demandes, enfiles, audit } = avecEchecs();
    await expect(outil('replay_failed_deliveries').executer(d, 'autre-espace', { endpoint_id: A, since: '2026-12-01T08:00:00Z' }, PERSONNE))
      .rejects.toMatchObject({ code: 'not_found' });
    await expect(outil('replay_failed_deliveries').executer(d, T, { endpoint_id: A, since: '2026-12-01T08:00' }, PERSONNE))
      .rejects.toThrow(/fuseau/);
    const epuise = avecEchecs({ couteuxAccepte: false });
    await expect(outil('replay_failed_deliveries').executer(epuise.d, T, { endpoint_id: A, since: '2026-12-01T08:00:00Z' }, PERSONNE))
      .rejects.toMatchObject({ code: 'rate_limited' });
    expect([...demandes, ...epuise.demandes]).toEqual([]);
    expect([...enfiles, ...epuise.enfiles]).toEqual([]);
    expect([...audit, ...epuise.audit]).toEqual([]);
  });
});

/**
 * MODIFIER ET SUPPRIMER UNE ADRESSE DEPUIS CLAUDE (plan `docs/superpowers/plans/2026-10-22-mcp-marche-arriere.md`,
 * tâche 2) : la Free n'a qu'une adresse et plus de console, donc sans ces deux outils, le développeur qui passe de son
 * tunnel d'essai à la production restait coincé. La MÊME gestion que la console (`modifierAdresse`, `tournerSecret`,
 * `supprimerAdresse`) ; ce fichier tient ce que les outils ajoutent : la saisie, l'ordre, la trace.
 */
describe('modifier et supprimer une adresse depuis Claude (marche arrière, tâche 2)', () => {
  type Patch = { description?: string; types?: readonly string[]; active?: boolean };
  function avecAdresse(o: { limite?: number | null; tournee?: boolean; existe?: boolean; repondeur?: { mode: string; adresseId: string | null } } = {}) {
    const { d, audit } = deps({ limite: o.limite });
    const ecrits: Patch[] = [];
    // Lot D de l'audit : l'autorisation que chaque modification passe au magasin (une réactivation se fait sous son verrou).
    const autorisations: Array<string | null> = [];
    const tournes: string[] = [];
    const supprimes: string[] = [];
    const avant: AdresseVue = {
      id: A, url: 'https://essai.ngrok.app/hook', description: '', types: ['message.received'], active: false, creeLe: '2026-10-08T10:00:00.000Z',
      ancienSecretJusqua: null, derniereLivraisonLe: null, enReessai: 0, echecs: 0, application: null,
    };
    const existe = (t: string, id: string) => (o.existe ?? true) && t === T && id === A;
    d.evenements.gestion.adresses = {
      ...d.evenements.gestion.adresses,
      lire: async (t, id) => (existe(t, id) ? avant : null),
      modifier: async (t, id, p, autorisation) => {
        if (!existe(t, id)) return null;
        ecrits.push(p);
        autorisations.push(autorisation);
        return { ...avant, ...p, types: p.types ? [...p.types] : avant.types };
      },
      tourner: async (t, id) => { if (!existe(t, id) || o.tournee === false) return false; tournes.push(id); return true; },
      supprimer: async (t, id) => { if (!existe(t, id)) return false; supprimes.push(id); return true; },
    };
    d.evenements.gestion.chiffrer = (c) => `c:${c}`;
    // Le réglage du répondeur, que la suppression lit avant d'agir : l'équipe, sauf mention.
    const repondeur = o.repondeur ?? { mode: 'equipe', adresseId: null };
    Object.assign(d, { agentIa: { repondeur: { reglages: {
      get: async (t: string) => (t === T ? { repondeurMode: repondeur.mode, repondeurAdresseId: repondeur.adresseId } : { repondeurMode: 'equipe', repondeurAdresseId: null }),
    } } } });
    return { d, audit, ecrits, autorisations, tournes, supprimes };
  }

  it('🔴 les deux exigent une personne, dans toutes les offres : une clé d’API ne les voit pas', () => {
    for (const nom of ['update_webhook_endpoint', 'delete_webhook_endpoint']) {
      expect(outil(nom).exigePersonne).toBe(true);
      expect(outil(nom).fonction).toBeNull();
    }
    const parCle = outilsPour({ scopes: ['mcp:read', 'mcp:write'], personne: null } as never).map((o) => o.nom);
    expect(parCle).not.toContain('update_webhook_endpoint');
    expect(parCle).not.toContain('delete_webhook_endpoint');
  });

  it('modifier passe par la gestion de la console, et la trace signe la personne', async () => {
    const { d, audit, ecrits, autorisations } = avecAdresse();
    const r = await outil('update_webhook_endpoint').executer(d, T, { adresse_id: A, types: ['message.received', 'agent.action'], active: true }, { userId: 'u1', autorisationId: 'aut-1' });
    expect(ecrits).toEqual([{ types: ['message.received', 'agent.action'], active: true }]);
    // 🔴 Lot D de l'audit : la réactivation part avec l'autorisation de la personne, sous le verrou de la révocation.
    expect(autorisations).toEqual(['aut-1']);
    expect(r).toMatchObject({ adresse: { id: A, active: true, types: ['message.received', 'agent.action'] } });
    expect(audit).toEqual([{ action: 'evenements.adresse_modifiee', userId: 'u1', detail: { active: true, types: ['message.received', 'agent.action'], via: 'mcp' } }]);
  });

  it('🔴 le nouveau secret n’est rendu qu’une fois, avec la fin de validité de l’ancien, et jamais dans la trace', async () => {
    const { d, audit, ecrits, tournes } = avecAdresse();
    const r = await outil('update_webhook_endpoint').executer(d, T, { adresse_id: A, rotate_secret: true }, { userId: 'u1', autorisationId: 'aut-1' }) as { secret: string; ancien_secret_valable_jusqua: string };
    expect(ecrits).toEqual([]);
    expect(tournes).toEqual([A]);
    expect(r.secret).toMatch(/^whsec_/);
    expect(Date.parse(r.ancien_secret_valable_jusqua)).toBeGreaterThan(Date.now());
    expect(audit).toEqual([{ action: 'evenements.secret_tourne', userId: 'u1', detail: { ancienJusqua: r.ancien_secret_valable_jusqua, via: 'mcp' } }]);
    expect(JSON.stringify(audit)).not.toContain(r.secret.slice(6));
  });

  it('🔴 un secret qui ne tourne pas APRÈS une modification le dit : la modification, elle, est faite', async () => {
    const { d, ecrits } = avecAdresse({ tournee: false });
    await expect(outil('update_webhook_endpoint').executer(d, T, { adresse_id: A, description: 'Production', rotate_secret: true }, { userId: 'u1', autorisationId: 'aut-1' }))
      .rejects.toThrow(/modification est enregistrée/);
    expect(ecrits).toEqual([{ description: 'Production' }]);
  });

  it('le résultat d’une modification avec rotation relit l’adresse APRÈS la rotation : l’ancien secret y a sa fin (lot 3)', async () => {
    const { d } = avecAdresse();
    let tournee = false;
    const jusqua = '2026-10-24T08:00:00.000Z';
    const lireAvant = d.evenements.gestion.adresses.lire;
    const tournerAvant = d.evenements.gestion.adresses.tourner;
    d.evenements.gestion.adresses = {
      ...d.evenements.gestion.adresses,
      tourner: async (...a: Parameters<typeof tournerAvant>) => { tournee = true; return tournerAvant(...a); },
      lire: async (t, id) => { const a = await lireAvant(t, id); return a && tournee ? { ...a, ancienSecretJusqua: jusqua } : a; },
    };
    const r = await outil('update_webhook_endpoint').executer(d, T, { adresse_id: A, description: 'Production', rotate_secret: true }, { userId: 'u1', autorisationId: 'aut-1' }) as
      { adresse: { previousSecretValidUntil: string | null } };
    expect(r.adresse.previousSecretValidUntil).toBe(jusqua);
  });

  it('🔴 une relecture ratée après la rotation rend quand même le secret neuf, montré une seule fois (lot 4)', async () => {
    for (const saisie of [{ adresse_id: A, description: 'Production', rotate_secret: true }, { adresse_id: A, rotate_secret: true }]) {
      const { d } = avecAdresse();
      const lireAvant = d.evenements.gestion.adresses.lire;
      let tournee = false;
      const tournerAvant = d.evenements.gestion.adresses.tourner;
      d.evenements.gestion.adresses = {
        ...d.evenements.gestion.adresses,
        tourner: async (...a: Parameters<typeof tournerAvant>) => { tournee = true; return tournerAvant(...a); },
        // La base décroche juste après la rotation.
        lire: async (t, id) => { if (tournee) throw new Error('connexion perdue'); return lireAvant(t, id); },
      };
      // L'audit aussi, qui passe entre la rotation et la relecture (relecture du lot 4, lot 5).
      const auditAvant = d.evenements.audit;
      d.evenements.audit = async (...a: Parameters<typeof auditAvant>) => { if (tournee) throw new Error('connexion perdue'); return auditAvant(...a); };
      const r = await outil('update_webhook_endpoint').executer(d, T, saisie, { userId: 'u1', autorisationId: 'aut-1' }) as { secret?: string };
      expect(tournee).toBe(true);
      expect(typeof r.secret, JSON.stringify(saisie)).toBe('string');
    }
  });

  it('réactiver au-delà de la limite de l’offre garde la phrase de la gestion', async () => {
    const { d, ecrits } = avecAdresse({ limite: 1 });
    await expect(outil('update_webhook_endpoint').executer(d, T, { adresse_id: A, active: true }, { userId: 'u1', autorisationId: 'aut-1' }))
      .rejects.toThrow(/Limite de votre offre atteinte : 1 adresse de webhook sortant/);
    expect(ecrits).toEqual([]);
  });

  it('🔴 le CSM de la console règle une adresse (ses événements, sa pause, son nom), au nom de la personne ; un secret demandé avec n’écrit RIEN', async () => {
    const { d, ecrits, tournes, audit } = avecAdresse();
    const console = { userId: 'u1', autorisationId: null };
    await outil('update_webhook_endpoint').executer(d, T, { adresse_id: A, types: ['message.received'], active: false }, console);
    expect(ecrits).toHaveLength(1);
    expect(audit.at(-1)).toMatchObject({ action: 'evenements.adresse_modifiee', userId: 'u1' });
    await expect(outil('update_webhook_endpoint').executer(d, T, { adresse_id: A, active: true, rotate_secret: true }, console)).rejects.toThrow(/page Webhooks/);
    expect(ecrits).toHaveLength(1);
    expect(tournes).toEqual([]);
  });

  it('🔴 l’URL ne se modifie pas : refusée par le serveur AVANT l’outil, avec le chemin (supprimer puis recréer) ; une saisie vide aussi', async () => {
    // Hors schéma, `url` est refusée par `traiterMessage` (tests/mcp-serveur.test.ts) : sa phrase est celle de l'outil.
    const maj = outil('update_webhook_endpoint');
    const refus = refusDesClesInconnues(maj, maj.entree, { adresse_id: A, url: 'https://app.client.fr/hook' });
    expect(refus).toMatch(/delete_webhook_endpoint/);
    expect(refus).toMatch(/set_default_responder/);
    const { d, ecrits, tournes } = avecAdresse();
    await expect(maj.executer(d, T, { adresse_id: A }, { userId: 'u1', autorisationId: 'aut-1' })).rejects.toBeInstanceOf(RefusOutil);
    expect(ecrits).toEqual([]);
    expect(tournes).toEqual([]);
  });

  it('supprimer passe par la gestion, signé de la personne ; une adresse inconnue est un refus lisible', async () => {
    const { d, audit, supprimes } = avecAdresse();
    expect(await outil('delete_webhook_endpoint').executer(d, T, { adresse_id: A }, { userId: 'u1', autorisationId: 'aut-1' })).toEqual({ supprimee: true, adresse_id: A });
    expect(supprimes).toEqual([A]);
    expect(audit).toEqual([{ action: 'evenements.adresse_supprimee', userId: 'u1', detail: { via: 'mcp' } }]);
    const autre = avecAdresse({ existe: false });
    await expect(outil('delete_webhook_endpoint').executer(autre.d, T, { adresse_id: A }, { userId: 'u1', autorisationId: 'aut-1' })).rejects.toThrow(/Adresse introuvable/);
    expect(autre.audit).toEqual([]);
  });

  it('🔴 supprimer l’adresse qui répond aux clients (mode « application ») le dit, avec le geste qui le répare ; une autre adresse, rien de plus', async () => {
    const { d, supprimes } = avecAdresse({ repondeur: { mode: 'application', adresseId: A } });
    const r = await outil('delete_webhook_endpoint').executer(d, T, { adresse_id: A }, { userId: 'u1', autorisationId: 'aut-1' }) as { a_faire: string };
    expect(supprimes).toEqual([A]);
    expect(r).toMatchObject({ supprimee: true, adresse_id: A, repondeur: 'equipe' });
    expect(r.a_faire).toMatch(/set_default_responder/);
    const autre = avecAdresse({ repondeur: { mode: 'application', adresseId: 'ffffffff-a7b8-4c9d-8e0f-1a2b3c4d5e6f' } });
    expect(await outil('delete_webhook_endpoint').executer(autre.d, T, { adresse_id: A }, { userId: 'u1', autorisationId: 'aut-1' })).toEqual({ supprimee: true, adresse_id: A });
  });
});
