import { describe, it, expect, vi } from 'vitest';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { sha256Hex } from '../src/lib/signature';
import { GardeUsageMemoire } from './aide/usage';
import type { ApiKeyLookup } from '../src/auth/api-key-store.pg';
import { cleApiDeTest, aucunJetonOauth, aucunClient, aucunNumeroGele } from './aide/cle-api';
import { contactsV1Muets } from './aide/contacts-v1';
import { modelesInertes, aucuneCampagneActive } from './routes-inertes';
import { MetaTemplateClient, type FetchLike } from '../src/meta/templates';

/**
 * LES MODÈLES PAR L'API (lot 13, domaine 3) : `POST /v1/templates` au format de Meta, traduit vers la création de la
 * console, et `GET /v1/templates/{name}` pour suivre la validation. Meta est un faux `fetch` qui garde chaque appel.
 */
class FakeApiKeys implements ApiKeyLookup {
  private readonly byHash = new Map<string, { id: string; tenantId: string; scopes: string[] }>();
  add(raw: string, rec: { id: string; tenantId: string; scopes: string[] }) { this.byHash.set(sha256Hex(raw), rec); return this; }
  async findActiveByHash(hash: string) { return this.byHash.get(hash) ?? null; }
  async touchLastUsed(): Promise<void> {}
}

const AUTEUR = cleApiDeTest('auteur');
const ENVOYEUR = cleApiDeTest('envoyeur');
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]);

interface Options {
  waba?: string | null;
  meta?: Array<{ ok: boolean; status: number; json: unknown }>;
  telechargement?: { octets: Buffer; mime: string } | { refus: string };
  /** `false` : toutes les places d'en-tête de la copie sont prises. */
  places?: boolean;
  /** Les indices déjà enregistrés du modèle (`template_param_hints`), et une écriture qui lève. */
  indices?: Indice[];
  ecritureLeve?: boolean;
}
type Indice = { position: number; source: { type: string; key?: string; value?: string } };

function monter(o: Options = {}) {
  const appelsMeta: Array<{ url: string; corps: Record<string, unknown> | null }> = [];
  const reponses = o.meta ?? [{ ok: true, status: 200, json: { id: 'tid', status: 'PENDING', category: 'UTILITY' } }];
  let i = 0;
  const fetchMeta: FetchLike = async (url, init) => {
    appelsMeta.push({ url, corps: typeof init.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : null });
    const r = reponses[Math.min(i, reponses.length - 1)]!;
    i += 1;
    return { ok: r.ok, status: r.status, json: async () => r.json } as Response;
  };
  const telechargements: string[] = [];
  const depots: Array<{ taille: number; mime: string }> = [];
  const places = { prises: 0, rendues: 0 };
  const sauves: Array<{ tenant: string; name: string; language: string; hints: Indice[] }> = [];
  const usage = new GardeUsageMemoire();
  const keys = new FakeApiKeys()
    .add(AUTEUR, { id: 'k1', tenantId: 't1', scopes: ['templates:write'] })
    .add(ENVOYEUR, { id: 'k2', tenantId: 't1', scopes: ['sends:create', 'contacts:write', 'mcp:write', 'conversations:read'] });
  const server = buildServer({
    queue: new FakeQueue(),
    usage,
    v1: {
      apiKeys: keys,
      oauth: aucunJetonOauth, clients: aucunClient, gelNumeros: aucunNumeroGele,
      contacts: contactsV1Muets(),
      templates: {
        modeles: {
          ...modelesInertes,
          indices: {
            get: async () => (o.indices ?? []) as never,
            save: async (tenant, name, language, hints) => {
              if (o.ecritureLeve) throw new Error('base muette');
              sauves.push({ tenant, name, language, hints });
            },
            removeByName: async () => {},
            listerParEspace: async () => [],
          },
          meta: { templateClientForTenant: async () => new MetaTemplateClient('tok', 'v23.0', fetchMeta) },
          repo: { getTenantWabaId: async () => (o.waba === undefined ? 'waba1' : o.waba), listActiveCampaignsForTemplate: aucuneCampagneActive },
        },
        telechargerEntete: async (_format, url) => {
          telechargements.push(url);
          return o.telechargement ?? { octets: JPEG, mime: 'image/jpeg' };
        },
        deposerEntete: async (octets, mime) => {
          // La place est TENUE pendant le dépôt : le fichier est encore en mémoire.
          expect(places.prises - places.rendues).toBe(1);
          depots.push({ taille: octets.length, mime });
          return '4::handle';
        },
        placesEntete: {
          prendre: () => {
            if (o.places === false) return null;
            places.prises += 1;
            return () => { places.rendues += 1; };
          },
        },
      },
    },
  });
  const poster = (corps: unknown, cle = AUTEUR) => server.inject({
    method: 'POST', url: '/v1/templates', headers: { authorization: `Bearer ${cle}`, 'content-type': 'application/json' }, payload: corps as object,
  });
  const lire = (url: string, cle = AUTEUR) => server.inject({ method: 'GET', url, headers: { authorization: `Bearer ${cle}` } });
  const marquer = (nom: string, corps: unknown, cle = AUTEUR) => server.inject({
    method: 'PATCH', url: `/v1/templates/${nom}`, headers: { authorization: `Bearer ${cle}`, 'content-type': 'application/json' }, payload: corps as object,
  });
  return { server, poster, lire, marquer, appelsMeta, telechargements, depots, usage, places, sauves };
}

const MODELE = {
  name: 'commande_prete', language: 'fr', category: 'UTILITY',
  components: [
    { type: 'BODY', text: 'Bonjour {{1}}, votre commande est prête.', example: { body_text: [['Marie']] } },
    { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'Merci' }] },
  ],
};

describe('POST /v1/templates', () => {
  it('🔴 le corps de Meta crée le modèle chez Meta, par la création de la console', async () => {
    const { poster, appelsMeta, server } = monter();
    const res = await poster(MODELE);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ id: 'tid', name: 'commande_prete', language: 'fr', category: 'utility', status: 'pending', perRecipientDocument: false });
    expect(appelsMeta).toHaveLength(1);
    expect(appelsMeta[0]!.url).toMatch(/\/waba1\/message_templates$/);
    expect(appelsMeta[0]!.corps).toMatchObject({
      name: 'commande_prete', language: 'fr', category: 'UTILITY',
      components: [
        { type: 'BODY', text: 'Bonjour {{1}}, votre commande est prête.', example: { body_text: [['Marie']] } },
        { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'Merci' }] },
      ],
    });
    await server.close();
  });

  it('🔴 la catégorie rendue est celle de Meta, qui peut reclasser', async () => {
    const { poster, server } = monter({ meta: [{ ok: true, status: 200, json: { id: 'tid', status: 'PENDING', category: 'MARKETING' } }] });
    expect((await poster(MODELE)).json()).toMatchObject({ category: 'marketing' });
    await server.close();
  });

  it('🔴 le droit templates:write est exigé : une clé qui envoie ne crée pas de modèle', async () => {
    const { poster, appelsMeta, server } = monter();
    const res = await poster(MODELE, ENVOYEUR);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'missing_scope' });
    expect(appelsMeta).toHaveLength(0);
    await server.close();
  });

  it('un corps mal formé : 400 invalid_body, le champ nommé, rien chez Meta', async () => {
    const { poster, appelsMeta, server } = monter();
    const res = await poster({ ...MODELE, category: 'AUTHENTICATION' });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'invalid_body', error: expect.stringMatching(/category/) });
    expect(appelsMeta).toHaveLength(0);
    await server.close();
  });

  /*
   * LA DURÉE DE VALIDITÉ (CSM, B10, livraison 9a, décision de Julien du 2026-12-02) : `create_template` partage ce format
   * (`schemaModeleMeta`, `creerModeleDepuisMeta`), donc la route la prend aussi, sous la règle de la console. Le contrat
   * s'étend d'un champ facultatif ; un corps sans lui part comme avant.
   */
  it('🔴 la durée de validité part chez Meta, sous la règle de la console ; absente ou null, rien', async () => {
    const { poster, appelsMeta, server } = monter();
    expect((await poster({ ...MODELE, message_send_ttl_seconds: 3_600 })).statusCode).toBe(201);
    expect((await poster({ ...MODELE, category: 'MARKETING', message_send_ttl_seconds: 604_800 })).statusCode).toBe(201);
    expect((await poster({ ...MODELE, message_send_ttl_seconds: null })).statusCode).toBe(201);
    expect((await poster(MODELE)).statusCode).toBe(201);
    expect(appelsMeta.map((a) => a.corps?.message_send_ttl_seconds)).toEqual([3_600, 604_800, undefined, undefined]);
    expect(appelsMeta.slice(2).every((a) => a.corps !== null && !('message_send_ttl_seconds' in a.corps))).toBe(true);
    await server.close();
  });

  it('une durée que la catégorie refuse : 400 invalid_body avec la phrase de la console, rien chez Meta', async () => {
    const { poster, appelsMeta, server } = monter();
    const res = await poster({ ...MODELE, category: 'MARKETING', message_send_ttl_seconds: 3_600 });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({
      code: 'invalid_body', error: 'message_send_ttl_seconds : durée de validité invalide : de 12 heures à 30 jours pour un modèle marketing',
    });
    // Un utility : ses 30 jours s'écrivent -1 dans ce format, et la phrase le dit (relecture de la 9a).
    expect((await poster({ ...MODELE, message_send_ttl_seconds: 86_400 })).json()).toEqual({
      code: 'invalid_body',
      error: 'message_send_ttl_seconds : durée de validité invalide : de 30 secondes à 12 heures, ou -1 (30 jours), pour un modèle utilitaire',
    });
    expect((await poster({ ...MODELE, message_send_ttl_seconds: 1.5 })).json()).toMatchObject({ code: 'invalid_body', error: expect.stringMatching(/^message_send_ttl_seconds/) });
    expect(appelsMeta).toHaveLength(0);
    await server.close();
  });

  it('🔴 l’en-tête image par son adresse : téléchargé, déposé chez Meta, et son handle part dans le modèle', async () => {
    const { poster, appelsMeta, telechargements, depots, server } = monter();
    const res = await poster({
      ...MODELE,
      components: [{ type: 'HEADER', format: 'IMAGE', example: { header_url: ['https://exemple.fr/a.jpg'] } }, ...MODELE.components],
    });
    expect(res.statusCode).toBe(201);
    expect(telechargements).toEqual(['https://exemple.fr/a.jpg']);
    expect(depots).toEqual([{ taille: JPEG.length, mime: 'image/jpeg' }]);
    expect((appelsMeta[0]!.corps!.components as unknown[])[0]).toEqual({ type: 'HEADER', format: 'IMAGE', example: { header_handle: ['4::handle'] } });
    await server.close();
  });

  it('🔴 un téléchargement refusé : 422 invalid_header_media, rien déposé, rien créé', async () => {
    const { poster, appelsMeta, depots, server } = monter({ telechargement: { refus: 'ce nom pointe vers une adresse interne' } });
    const res = await poster({
      ...MODELE,
      components: [{ type: 'HEADER', format: 'IMAGE', example: { header_url: ['https://exemple.fr/a.jpg'] } }, ...MODELE.components],
    });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ code: 'invalid_header_media', error: expect.stringMatching(/adresse interne/) });
    expect(depots).toHaveLength(0);
    expect(appelsMeta).toHaveLength(0);
    await server.close();
  });

  it('🔴 un espace sans compte WhatsApp : 409, et le fichier n’est même pas téléchargé', async () => {
    const { poster, telechargements, server } = monter({ waba: null });
    const res = await poster({
      ...MODELE,
      components: [{ type: 'HEADER', format: 'IMAGE', example: { header_url: ['https://exemple.fr/a.jpg'] } }, ...MODELE.components],
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'no_whatsapp_number' });
    expect(telechargements).toHaveLength(0);
    await server.close();
  });

  it('🔴 Meta refuse : 422 meta_rejected avec son motif, pas une erreur du serveur', async () => {
    const { poster, server } = monter({
      meta: [{ ok: false, status: 400, json: { error: { message: 'Invalid parameter', error_user_msg: 'Ce nom existe déjà dans cette langue', code: 100 } } }],
    });
    const res = await poster(MODELE);
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ code: 'meta_rejected', metaCode: 100, error: expect.stringMatching(/existe déjà/) });
    await server.close();
  });

  const AVEC_IMAGE = {
    ...MODELE,
    components: [{ type: 'HEADER', format: 'IMAGE', example: { header_url: ['https://exemple.fr/a.jpg'] } }, ...MODELE.components],
  };

  it('🔴 la place d’en-tête est rendue après le dépôt, même quand Meta refuse ensuite', async () => {
    const { poster, places, server } = monter({ meta: [{ ok: false, status: 400, json: { error: { message: 'Invalid parameter', code: 100 } } }] });
    expect((await poster(AVEC_IMAGE)).statusCode).toBe(422);
    expect(places).toEqual({ prises: 1, rendues: 1 });
    await server.close();
  });

  it('🔴 toutes les places prises : 429 avec Retry-After, rien téléchargé', async () => {
    const { poster, telechargements, server } = monter({ places: false });
    const res = await poster(AVEC_IMAGE);
    expect(res.statusCode).toBe(429);
    expect(res.json()).toMatchObject({ code: 'rate_limited' });
    expect(res.headers['retry-after']).toBe('2');
    expect(telechargements).toHaveLength(0);
    await server.close();
  });

  it('🔴 un champ {cle} inconnu dans l’adresse d’un bouton est refusé AVANT de télécharger l’en-tête', async () => {
    const { poster, telechargements, server } = monter();
    const res = await poster({
      ...AVEC_IMAGE,
      components: [...AVEC_IMAGE.components.slice(0, 2), { type: 'BUTTONS', buttons: [{ type: 'URL', text: 'Voir', url: 'https://exemple.fr/c/{inconnu}' }] }],
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'invalid_body' });
    expect(telechargements).toHaveLength(0);
    await server.close();
  });

  it('🔴 Meta momentanément indisponible : 429 avec Retry-After ; jeton refusé : 409 meta_auth_failed, jamais « modèle refusé »', async () => {
    const lent = monter({ meta: [{ ok: false, status: 503, json: { error: { message: 'Service temporarily unavailable', code: 2 } } }] });
    const r1 = await lent.poster(MODELE);
    expect(r1.statusCode).toBe(429);
    expect(r1.json()).toMatchObject({ code: 'rate_limited' });
    expect(r1.headers['retry-after']).toBe('30');
    await lent.server.close();
    const jeton = monter({ meta: [{ ok: false, status: 400, json: { error: { message: 'Error validating access token', code: 190 } } }] });
    const r2 = await jeton.poster(MODELE);
    expect(r2.statusCode).toBe(409);
    expect(r2.json()).toMatchObject({ code: 'meta_auth_failed' });
    expect((await jeton.lire('/v1/templates/commande_prete')).json()).toMatchObject({ code: 'meta_auth_failed' });
    await jeton.server.close();
  });

  it('chaque création est comptée à l’usage, sans prendre la place lourde des envois', async () => {
    const { poster, usage, server } = monter();
    await poster(MODELE);
    expect((await usage.compteurs()).find((c) => c.operation === 'templates.create')).toMatchObject({ appels: 1, unites: 1 });
    await server.close();
  });
});

describe('GET /v1/templates/{name}', () => {
  const STATUTS = {
    data: [
      { name: 'commande_prete', language: 'fr', status: 'REJECTED', category: 'UTILITY', rejected_reason: 'INVALID_FORMAT' },
      { name: 'commande_prete', language: 'en_US', status: 'APPROVED', category: 'UTILITY', rejected_reason: 'NONE' },
    ],
  };

  it('🔴 chaque langue avec son statut et le motif d’un refus', async () => {
    const { lire, server } = monter({ meta: [{ ok: true, status: 200, json: STATUTS }] });
    const res = await lire('/v1/templates/commande_prete');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      name: 'commande_prete',
      languages: [
        { language: 'fr', status: 'rejected', category: 'utility', rejectedReason: 'INVALID_FORMAT' },
        { language: 'en_US', status: 'approved', category: 'utility', rejectedReason: null },
      ],
    });
    await server.close();
  });

  it('?language filtre une langue ; un nom inconnu rend 404, une langue hors liste 400', async () => {
    const { lire, server } = monter({ meta: [{ ok: true, status: 200, json: STATUTS }] });
    expect((await lire('/v1/templates/commande_prete?language=fr')).json()).toMatchObject({ languages: [{ language: 'fr' }] });
    expect((await lire('/v1/templates/commande_prete?language=de')).json()).toMatchObject({ code: 'template_not_found' });
    expect((await lire('/v1/templates/autre')).statusCode).toBe(404);
    expect((await lire('/v1/templates/Pas%20un%20nom')).statusCode).toBe(404);
    expect((await lire('/v1/templates/commande_prete?language=klingon')).json()).toMatchObject({ code: 'invalid_body' });
    await server.close();
  });

  it('🔴 le même droit que la création ; le catalogue GET /v1/templates reste sous sends:create', async () => {
    const { lire, server } = monter({ meta: [{ ok: true, status: 200, json: STATUTS }] });
    expect((await lire('/v1/templates/commande_prete', ENVOYEUR)).statusCode).toBe(403);
    await server.close();
  });
});

/**
 * LA MARQUE « UN DOCUMENT PAR DESTINATAIRE » (plan `docs/superpowers/plans/2026-12-18-pdf-par-destinataire-api.md`, lot B) :
 * la position 0 des indices du modèle, de source `{ type: 'variable', key: 'document' }`. Posée, chaque envoi exige le
 * PDF de son destinataire et le fichier du modèle ne part plus. Elle ne part jamais chez Meta.
 */
describe('la marque « un document par destinataire »', () => {
  const PDF = Buffer.from('%PDF-1.7 bon témoin');
  const MARQUE = { position: 0, source: { type: 'variable', key: 'document' } };
  const PRENOM = { position: 1, source: { type: 'field', key: 'prenom' } };
  const BON = {
    name: 'bon_de_reservation', language: 'fr', category: 'UTILITY',
    components: [
      { type: 'HEADER', format: 'DOCUMENT', example: { header_url: ['https://www.exemple.fr/bon-temoin.pdf'] } },
      { type: 'BODY', text: 'Bonjour {{1}}, voici votre bon de réservation.', example: { body_text: [['Marie']] } },
    ],
  };
  /** La liste des modèles telle que Meta la rend : `bon_de_reservation` (Document, en validation) et `commande_prete` (sans en-tête). */
  const LISTE = {
    ok: true, status: 200,
    json: {
      data: [
        { id: 'T1', name: 'bon_de_reservation', status: 'PENDING', category: 'UTILITY', language: 'fr', components: [{ type: 'HEADER', format: 'DOCUMENT', example: { header_handle: ['https://cdn.meta/bon-temoin.pdf'] } }, { type: 'BODY', text: 'Bonjour {{1}}' }] },
        { id: 'T2', name: 'commande_prete', status: 'APPROVED', category: 'UTILITY', language: 'fr', components: [{ type: 'BODY', text: 'Bonjour {{1}}' }] },
      ],
    },
  };

  describe('POST /v1/templates avec perRecipientDocument', () => {
    it('🔴 sur un en-tête DOCUMENT : la marque est enregistrée, la réponse la dit, et elle ne part PAS chez Meta', async () => {
      const { poster, appelsMeta, sauves, server } = monter({ telechargement: { octets: PDF, mime: 'application/pdf' } });
      const res = await poster({ ...BON, perRecipientDocument: true });
      expect(res.statusCode).toBe(201);
      expect(res.json()).toEqual({ id: 'tid', name: 'bon_de_reservation', language: 'fr', category: 'utility', status: 'pending', perRecipientDocument: true });
      expect(sauves).toEqual([{ tenant: 't1', name: 'bon_de_reservation', language: 'fr', hints: [MARQUE] }]);
      expect(JSON.stringify(appelsMeta)).not.toContain('perRecipientDocument');
      await server.close();
    });

    it('absente ou fausse : aucune marque, la réponse dit false', async () => {
      for (const corps of [BON, { ...BON, perRecipientDocument: false }]) {
        const { poster, sauves, server } = monter({ telechargement: { octets: PDF, mime: 'application/pdf' } });
        expect((await poster(corps)).json()).toMatchObject({ perRecipientDocument: false });
        expect(sauves).toEqual([]);
        await server.close();
      }
    });

    it('🔴 hors d’un en-tête DOCUMENT (image, texte, sans en-tête), ou autre chose qu’un booléen : 400 lisible, rien chez Meta', async () => {
      const image = { ...BON, components: [{ type: 'HEADER', format: 'IMAGE', example: { header_url: ['https://www.exemple.fr/a.jpg'] } }, BON.components[1]] };
      for (const corps of [{ ...MODELE, perRecipientDocument: true }, { ...image, perRecipientDocument: true }]) {
        const { poster, appelsMeta, sauves, telechargements, server } = monter();
        const res = await poster(corps);
        expect(res.statusCode).toBe(400);
        expect(res.json()).toEqual({ code: 'invalid_body', error: 'perRecipientDocument : seulement sur un modèle à en-tête DOCUMENT' });
        expect([appelsMeta.length, sauves.length, telechargements.length]).toEqual([0, 0, 0]);
        await server.close();
      }
      const { poster, appelsMeta, server } = monter();
      const res = await poster({ ...BON, perRecipientDocument: 'oui' });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ code: 'invalid_body', error: expect.stringMatching(/^perRecipientDocument/) });
      expect(appelsMeta).toHaveLength(0);
      await server.close();
    });

    it('le format de Meta reste strict : la marque est le seul champ ajouté, et les règles du corps tiennent', async () => {
      const { poster, server } = monter();
      expect((await poster({ ...BON, perRecipientDocument: true, autre: 1 })).statusCode).toBe(400);
      expect((await poster({ ...BON, perRecipientDocument: true, components: [BON.components[0]] })).json()).toMatchObject({ code: 'invalid_body', error: expect.stringMatching(/BODY/) });
      await server.close();
    });

    it('🔴 une marque qui ne s’écrit pas : le modèle est chez Meta, la réponse dit perRecipientDocument false au lieu de mentir', async () => {
      const lignes: string[] = [];
      const espion = vi.spyOn(console, 'error').mockImplementation((...a) => { lignes.push(a.map(String).join(' ')); });
      try {
        const { poster, server } = monter({ telechargement: { octets: PDF, mime: 'application/pdf' }, ecritureLeve: true });
        const res = await poster({ ...BON, perRecipientDocument: true });
        expect(res.statusCode).toBe(201);
        expect(res.json()).toMatchObject({ id: 'tid', perRecipientDocument: false });
        await server.close();
      } finally {
        espion.mockRestore();
      }
      expect(lignes.join('\n')).toContain('modele_marque_non_ecrite');
    });
  });

  describe('PATCH /v1/templates/{name}', () => {
    it('🔴 pose la marque d’un modèle existant, en validation compris, sans rien ÉCRIRE chez Meta, et garde les sources des variables', async () => {
      const { marquer, appelsMeta, sauves, usage, server } = monter({ meta: [LISTE], indices: [PRENOM] });
      const res = await marquer('bon_de_reservation', { language: 'fr', perRecipientDocument: true });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ name: 'bon_de_reservation', language: 'fr', perRecipientDocument: true });
      expect(sauves).toEqual([{ tenant: 't1', name: 'bon_de_reservation', language: 'fr', hints: [PRENOM, MARQUE] }]);
      // Une seule lecture (la liste), aucun corps envoyé à Meta.
      expect(appelsMeta.map((a) => a.corps)).toEqual([null]);
      expect((await usage.compteurs()).find((c) => c.operation === 'templates.create')).toMatchObject({ appels: 1, unites: 1 });
      await server.close();
    });

    it('la retire (false) en gardant les variables ; déjà dans l’état demandé, rien n’est écrit', async () => {
      const retire = monter({ meta: [LISTE], indices: [PRENOM, MARQUE] });
      expect((await retire.marquer('bon_de_reservation', { language: 'fr', perRecipientDocument: false })).json())
        .toEqual({ name: 'bon_de_reservation', language: 'fr', perRecipientDocument: false });
      expect(retire.sauves).toEqual([{ tenant: 't1', name: 'bon_de_reservation', language: 'fr', hints: [PRENOM] }]);
      await retire.server.close();
      for (const [indices, marque] of [[[PRENOM, MARQUE], true], [[PRENOM], false]] as const) {
        const deja = monter({ meta: [LISTE], indices: [...indices] });
        expect((await deja.marquer('bon_de_reservation', { language: 'fr', perRecipientDocument: marque })).statusCode).toBe(200);
        expect(deja.sauves).toEqual([]);
        await deja.server.close();
      }
    });

    it('🔴 404 `template_not_found` : un modèle inconnu de l’espace, une autre langue, un nom impossible, ou aucun compte (409)', async () => {
      const { marquer, sauves, server } = monter({ meta: [LISTE] });
      for (const [nom, langue] of [['inconnu', 'fr'], ['bon_de_reservation', 'en_US'], ['Pas-Un-Nom', 'fr']] as const) {
        const res = await marquer(nom, { language: langue, perRecipientDocument: true });
        expect(res.statusCode, nom).toBe(404);
        expect(res.json()).toMatchObject({ code: 'template_not_found' });
      }
      expect(sauves).toEqual([]);
      await server.close();
      const sansCompte = monter({ waba: null });
      expect((await sansCompte.marquer('bon_de_reservation', { language: 'fr', perRecipientDocument: true })).json()).toMatchObject({ code: 'no_whatsapp_number' });
      await sansCompte.server.close();
    });

    it('🔴 422 sans en-tête DOCUMENT : la marque ne se pose pas ; la retirer reste permis', async () => {
      const { marquer, sauves, server } = monter({ meta: [LISTE], indices: [MARQUE] });
      const res = await marquer('commande_prete', { language: 'fr', perRecipientDocument: true });
      expect(res.statusCode).toBe(422);
      expect(res.json()).toEqual({ code: 'template_rejected', error: 'perRecipientDocument : seulement sur un modèle à en-tête DOCUMENT' });
      expect(sauves).toEqual([]);
      // Un modèle dont l'en-tête a changé ne doit pas rester marqué : la retirer n'exige pas l'en-tête.
      expect((await marquer('commande_prete', { language: 'fr', perRecipientDocument: false })).statusCode).toBe(200);
      expect(sauves).toEqual([{ tenant: 't1', name: 'commande_prete', language: 'fr', hints: [] }]);
      await server.close();
    });

    it('🔴 la position 0 posée par la console (un champ de fiche) n’est ni écrasée ni retirée : 422 lisible, rien n’est écrit', async () => {
      const CHAMP = { position: 0, source: { type: 'field', key: 'hs_calc_document' } };
      for (const marque of [true, false]) {
        const { marquer, sauves, server } = monter({ meta: [LISTE], indices: [PRENOM, CHAMP] });
        const res = await marquer('bon_de_reservation', { language: 'fr', perRecipientDocument: marque });
        expect(res.statusCode).toBe(422);
        expect(res.json()).toMatchObject({ code: 'template_rejected', error: expect.stringContaining('champ de la fiche') });
        expect(sauves).toEqual([]);
        await server.close();
      }
    });

    it('un corps mal formé : 400 `invalid_body` ; le droit templates:write est exigé', async () => {
      const { marquer, appelsMeta, sauves, server } = monter({ meta: [LISTE] });
      for (const corps of [{ language: 'fr' }, { perRecipientDocument: true }, { language: 'klingon', perRecipientDocument: true }, { language: 'fr', perRecipientDocument: 'oui' }, { language: 'fr', perRecipientDocument: true, autre: 1 }]) {
        const res = await marquer('bon_de_reservation', corps);
        expect(res.statusCode, JSON.stringify(corps)).toBe(400);
        expect(res.json()).toMatchObject({ code: 'invalid_body' });
      }
      const sansDroit = await marquer('bon_de_reservation', { language: 'fr', perRecipientDocument: true }, ENVOYEUR);
      expect(sansDroit.statusCode).toBe(403);
      expect(sansDroit.json()).toMatchObject({ code: 'missing_scope' });
      expect([appelsMeta.length, sauves.length]).toEqual([0, 0]);
      await server.close();
    });

    it('Meta refuse le jeton de l’espace : 409 `meta_auth_failed`, rien n’est écrit', async () => {
      const { marquer, sauves, server } = monter({ meta: [{ ok: false, status: 401, json: { error: { code: 190, message: 'Invalid OAuth access token' } } }] });
      const res = await marquer('bon_de_reservation', { language: 'fr', perRecipientDocument: true });
      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({ code: 'meta_auth_failed' });
      expect(sauves).toEqual([]);
      await server.close();
    });
  });
});
