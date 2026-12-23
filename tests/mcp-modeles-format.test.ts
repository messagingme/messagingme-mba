import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { OUTILS, RefusOutil, type DepsMcp, type ProprieteEntree } from '../src/mcp/outils';
import { BORNES_DUREE, MOTIF_NOM_MODELE, schemaModeleMeta } from '../src/api/modele-meta';
import { messageDeForme } from '../src/api/forme';
import { parseTemplateFields, refusDeDuree } from '../src/templates/corps';
import { MetaTemplateClient, type FetchLike } from '../src/meta/templates';
import { lienDe, lienTraceAvecJeton } from '../src/links/rewrite';
import { META_TEMPLATE_LANGUAGES } from '../web/lib/partage/langues-modeles';
import { dureeValide } from '../web/lib/partage/duree-validite';
import { aplatir, ecarts, type Champ } from './parite/schemas';
import { aucuneCampagneActive } from './routes-inertes';

/**
 * LES MODÈLES AU FORMAT COMPLET (lot 1 du CSM virtuel, B10, livraison 9a, décisions de Julien du 2026-12-02).
 *
 * 🔴 Trois choses, tenues ici :
 *  1. `create_template` et `update_template` ANNONCENT le format de Meta qu'ils prennent (`template`), chaque borne, chaque
 *     type et chaque valeur permise du schéma qui le juge (`schemaModeleMeta`, celui de `POST /v1/templates`). La parité se
 *     dérive : le schéma annoncé est comparé à `z.toJSONSchema(schemaModeleMeta)` par la mise à plat de la parité des
 *     champs, forme par forme ; ce que Zod juge par une fonction (les langues, le nom, `https://`, les durées) est comparé
 *     valeur par valeur à ce que l'outil en annonce.
 *  2. La durée de validité (`message_send_ttl_seconds`) : l'outil la prend sous la règle de la route de la console
 *     (`dureeValide`, par catégorie, et sa phrase), et elle part chez Meta.
 *  3. Ce qui partait chez Meta ne change pas : les corps soumis par un appel d'avant sont ceux d'avant, à l'octet (relevés
 *     sur le code d'avant la livraison, et vérifiés sur les deux).
 *  4. La relecture (aucun rouge, cinq jaunes) : le caractère requis comparé forme par forme, une adresse annoncée sans format
 *     `uri`, la phrase d'un utility écrite `-1` dans le format de Meta, une correction qui dit ce qui part (et, depuis sa
 *     mesure du 2026-12-03, ce que Meta en fait : B10, livraison 9g), et le changement de catégorie.
 */
const T = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
const MOI = { userId: 'u1', autorisationId: 'aut-1' };
const API = 'https://api.exemple.test';
const outil = (nom: string) => OUTILS.find((o) => o.nom === nom)!;
const versJson = (s: z.ZodType): unknown => z.toJSONSchema(s, { io: 'input', unrepresentable: 'any' });

/** Le modèle d'une correction : un corps seul, refusé chez Meta, donc éditable sans limite. */
const EXISTANT = {
  id: 'TID', name: 'commande_prete', status: 'REJECTED', category: 'UTILITY', language: 'fr',
  components: [{ type: 'BODY', text: 'Ancien texte' }],
};

/**
 * Meta est un faux `fetch` qui garde le TEXTE de chaque écriture, octet pour octet ; le reste est le vrai chemin (l'outil,
 * `creerModeleDepuisMeta` ou `modifierUnModele`, le traçage des liens, `MetaTemplateClient`). Les liens se tracent sous des
 * codes déterministes, l'en-tête média se télécharge et se dépose sous un handle fixe. `existant` : le modèle que Meta rend
 * à la relecture d'une correction.
 */
function monter(existant: Record<string, unknown> = EXISTANT) {
  const ecrits: Array<{ url: string; corps: string }> = [];
  const fetchMeta: FetchLike = async (url, init) => {
    if (init.method === 'POST') ecrits.push({ url, corps: String(init.body) });
    const json = init.method === 'GET' ? { data: [existant] }
      : url.includes('/message_templates') ? { id: 'tid', status: 'PENDING', category: 'UTILITY' } : { success: true };
    return { ok: true, status: 200, json: async () => json } as Response;
  };
  let codes = 0;
  const gestion = {
    meta: { templateClientForTenant: async () => new MetaTemplateClient('tok', 'v23.0', fetchMeta) },
    repo: { getTenantWabaId: async () => 'waba1', listActiveCampaignsForTemplate: aucuneCampagneActive },
    getPublishedFlow: async () => true,
    indices: { save: async () => {}, get: async () => [], removeByName: async () => {}, listerParEspace: async () => [] },
    champsDeclares: async () => ['ville'],
    tracking: {
      allocate: async () => { codes += 1; return `c${codes}`; },
      liens: {
        confirm: async () => {}, deconfirmer: async () => {}, listByTemplates: async () => [],
        getByCode: async () => ({ tenantId: T, destination: 'https://boutique.example' }),
      },
      lienDe: async (_t: string, code: string, avecJeton: boolean) => (avecJeton ? lienTraceAvecJeton(API, code) : lienDe(API, code)),
      destinations: async () => new Map<string, string>(),
    },
  };
  const deps = {
    modeles: {
      modeles: gestion, lister: async () => [], oublier: async () => {}, grilleMeta: async () => null,
      telechargerEntete: async () => ({ octets: Buffer.from([0xff, 0xd8, 0xff, 0xe0]), mime: 'image/jpeg' }),
      deposerEntete: async () => '4::handle-depose',
      placesEntete: { prendre: () => () => {} },
    },
    couteux: { consommer: async () => ({ accepte: true, attenteMs: 0 }) },
  } as unknown as DepsMcp;
  return { deps, ecrits };
}

const corpsSimple = (texte: string) => ({ type: 'BODY', text: texte });
const BASE = { name: 'commande_prete', language: 'fr', category: 'UTILITY', components: [corpsSimple('Votre commande est prête.')] };

describe('🔴 le format de Meta, annoncé par create_template et update_template', () => {
  const zod = aplatir(versJson(schemaModeleMeta), { formes: true });
  /** Lu pour être refusé avec une phrase utile (l'adresse du fichier à la place) : jamais annoncé. */
  const HANDLE = {
    'components[].example.header_handle': 'refusé : l’adresse du fichier, example.header_url, à la place',
    'components[]<HEADER>.example.header_handle': 'refusé : l’adresse du fichier, example.header_url, à la place',
  };

  it('create_template annonce chaque champ, type, borne et valeur permise que le schéma Zod applique, et aucun autre champ', () => {
    const annonce = aplatir(outil('create_template').entree.properties.template, { formes: true });
    // Sans formes lues, la comparaison ne regarderait que la fusion : la mise à plat est ce qu'il faudrait réparer.
    expect([...zod.keys()].filter((k) => k.includes('<')).length, 'la mise à plat ne lit plus les formes du schéma Zod').toBeGreaterThan(20);
    expect(ecarts(zod, annonce, { absents: HANDLE })).toEqual([]);
    expect([...annonce.keys()].filter((k) => !zod.has(k)), 'un champ annoncé que le format ne connaît pas').toEqual([]);
  });

  it('update_template annonce le même format, un en-tête texte seulement : ce que la correction refuse ne s’annonce pas', () => {
    const annonce = aplatir(outil('update_template').entree.properties.template, { formes: true });
    const MEDIA = { valeurs: ['IMAGE', 'VIDEO', 'DOCUMENT'], raison: 'une correction ne pose qu’un en-tête texte (son refus unsupported)' };
    expect(ecarts(zod, annonce, {
      absents: {
        ...HANDLE,
        'components[]<HEADER>.example': MEDIA.raison,
        'components[].example.header_url': MEDIA.raison,
      },
      valeursAbsentes: { 'components[]<HEADER>.format': MEDIA, 'components[].format': MEDIA },
    })).toEqual([]);
    expect([...annonce.keys()].filter((k) => !zod.has(k))).toEqual([]);
    expect(annonce.get('components[]<HEADER>.format')?.enum).toEqual(['TEXT']);
    // Son seul en-tête, un texte, exige son texte : le schéma le dit, comme Zod le refuse.
    const entete = outil('update_template').entree.properties.template!.properties!.components!.items!.oneOf![0]!;
    expect(entete.required).toEqual(['type', 'format', 'text']);
    expect(schemaModeleMeta.safeParse({ ...BASE, components: [{ type: 'HEADER', format: 'TEXT' }, corpsSimple('x')] }).success).toBe(false);
  });

  it('ce que Zod juge par une fonction s’annonce par ce qu’elle permet : les langues, le nom, https://, les durées', () => {
    for (const nom of ['create_template', 'update_template']) {
      const annonce = aplatir(outil(nom).entree.properties.template, { formes: true });
      // Les langues : la liste même d'isValidTemplateLanguage, chacune acceptée, une autre refusée.
      const langues = annonce.get('language')?.enum;
      expect(langues, nom).toEqual(META_TEMPLATE_LANGUAGES.map((l) => l.code));
      for (const language of [...(langues as string[]), '', 'xx', 'FR', 'fr_FR', 'en-US', ' fr']) {
        expect(schemaModeleMeta.safeParse({ ...BASE, language }).success, `${nom} ${language}`).toBe(langues!.includes(language));
      }
      // Le nom : le motif même de Zod, et ses longueurs.
      const n = annonce.get('name')!;
      expect(n.pattern, nom).toBe(MOTIF_NOM_MODELE.source);
      for (const name of ['a', 'commande_prete', 'x'.repeat(512), 'x'.repeat(513), '', 'Commande', 'a-b', 'é', 'a b']) {
        const annonceAccepte = new RegExp(n.pattern!).test(name) && name.length >= n.minLength! && name.length <= n.maxLength!;
        expect(schemaModeleMeta.safeParse({ ...BASE, name }).success, `${nom} ${name.slice(0, 20)}`).toBe(annonceAccepte);
      }
      // https:// : toute adresse que Zod accepte, d'un bouton comme d'un fichier d'en-tête, suit le motif annoncé, et Zod
      // refuse une adresse qui ne le suit pas.
      const dansUnBouton = (url: string) => ({ ...BASE, components: [corpsSimple('x'), { type: 'BUTTONS', buttons: [{ type: 'URL', text: 'Voir', url }] }] });
      const dansUnEntete = (url: string) => ({ ...BASE, components: [{ type: 'HEADER', format: 'IMAGE', example: { header_url: [url] } }, corpsSimple('x')] });
      const formes: Array<[string | undefined, (url: string) => unknown]> = [[annonce.get('components[]<BUTTONS>.buttons[]<URL>.url')?.pattern, dansUnBouton]];
      if (nom === 'create_template') formes.push([annonce.get('components[]<HEADER>.example.header_url[]')?.pattern, dansUnEntete]);
      for (const [motif, corps] of formes) {
        expect(motif, nom).toBe('^https://');
        let acceptees = 0;
        for (const url of ['https://exemple.fr/a', 'http://exemple.fr/a', 'ftp://exemple.fr/a', 'exemple.fr', 'https://exemple.fr/{{1}}', 'https://exemple.fr/{ville}', 'HTTPS://exemple.fr/a']) {
          const accepte = schemaModeleMeta.safeParse(corps(url)).success;
          if (accepte) acceptees += 1;
          if (!new RegExp(motif!).test(url)) expect(accepte, url).toBe(false);
        }
        expect(acceptees, nom).toBeGreaterThan(0);
      }
      // Les durées : les bornes annoncées sont celles de toutes les durées que Meta accepte, catégories confondues.
      expect(annonce.get('message_send_ttl_seconds'), nom).toMatchObject({ types: new Set(['integer', 'null']), minimum: BORNES_DUREE.min, maximum: BORNES_DUREE.max });
    }
    // Le schéma Zod les porte lui-même, donc le contrat de POST /v1/templates aussi.
    expect(zod.get('message_send_ttl_seconds')).toMatchObject({ types: new Set(['integer', 'null']), minimum: BORNES_DUREE.min, maximum: BORNES_DUREE.max });
    const essais = [-2, -1, 0, 29, 30, 3_600, 43_199, 43_200, 43_201, 604_800, 2_592_000, 2_592_001];
    for (const categorie of ['UTILITY', 'MARKETING'] as const) {
      for (const v of essais) if (dureeValide(categorie, v)) expect(v >= BORNES_DUREE.min && v <= BORNES_DUREE.max, `${categorie} ${v}`).toBe(true);
    }
    expect(dureeValide('UTILITY', BORNES_DUREE.min) && dureeValide('MARKETING', BORNES_DUREE.max)).toBe(true);
  });

  /*
   * LE CARACTÈRE OBLIGATOIRE (relecture de la 9a) : tout champ que Zod exige, l'outil l'annonce requis, forme par forme ; et
   * l'outil n'exige rien de plus que Zod, sauf ce qu'une règle de Zod exige déjà sans que son schéma JSON le dise, chacun
   * avec sa raison. La parité générale garde sa tolérance (un outil peut fournir lui-même un défaut) : ce format seul la
   * resserre, parce que l'outil passe le corps tel quel au schéma qui le juge.
   */
  it('🔴 chaque champ que Zod exige est annoncé requis, et l’outil n’exige rien de plus sans une règle de Zod écrite ici', () => {
    const requisDe = (m: Map<string, Champ>): Set<string> => new Set([...m].filter(([, c]) => c.requis === true).map(([k]) => k));
    const exiges = requisDe(aplatir(versJson(schemaModeleMeta), { formes: true, requis: true }));
    // Sans requis lus, l'inclusion serait vraie à vide : c'est alors la mise à plat qu'il faudrait réparer.
    expect(exiges.size, 'la mise à plat ne lit plus le caractère requis du schéma Zod').toBeGreaterThan(15);
    const EN_PLUS: Record<string, Record<string, string>> = {
      create_template: {
        'components[]<HEADER>.example.header_url': 'la règle de Zod (superRefine) l’exige d’un en-tête média, le seul qui porte example',
        'components[].example.header_url': 'la même, dans la fusion des formes',
      },
      update_template: {
        'components[]<HEADER>.text': 'la règle de Zod (superRefine) l’exige d’un en-tête texte, le seul qu’une correction pose',
      },
    };
    // Ce qu'une correction n'annonce pas du tout (l'en-tête média) : ses champs requis ne s'y cherchent pas.
    const NON_ANNONCES: Record<string, string[]> = { create_template: [], update_template: ['components[]<HEADER>.example', 'components[].example.header_url'] };
    for (const nom of ['create_template', 'update_template']) {
      const annonces = requisDe(aplatir(outil(nom).entree.properties.template, { formes: true, requis: true }));
      const horsAnnonce = (k: string) => NON_ANNONCES[nom]!.some((a) => k === a || k.startsWith(`${a}.`));
      expect([...exiges].filter((k) => !annonces.has(k) && !horsAnnonce(k)), `${nom} : exigé par Zod, pas annoncé requis`).toEqual([]);
      expect([...annonces].filter((k) => !exiges.has(k) && !Object.hasOwn(EN_PLUS[nom]!, k)), `${nom} : exigé par l’outil seul`).toEqual([]);
      // Chaque exception sert : une raison qui ne vise plus rien serait morte.
      expect(Object.keys(EN_PLUS[nom]!).filter((k) => !annonces.has(k) || exiges.has(k)), `${nom} : exception morte`).toEqual([]);
    }
  });

  /*
   * L'ADRESSE ANNONCÉE NE PORTE PAS DE FORMAT (relecture de la 9a) : un validateur strict d'un `format: uri` refuse une adresse
   * à champ de la fiche (`{ville}`) ou accentuée, que Zod accepte ; un modèle qui la « corrigerait » en `%7Bville%7D` casserait
   * le champ. Chaque contrainte annoncée d'une adresse laisse passer ces adresses.
   */
  it('🔴 une adresse à champ de la fiche ou accentuée, que Zod accepte, passe chaque contrainte annoncée (aucun format uri)', () => {
    const ADRESSES = ['https://exemple.fr/suivi?v={ville}', 'https://exemple.fr/été/promo', 'https://www.exemple.fr/a?n={prenom}&v={ville}'];
    const formeDe = (p: Omit<ProprieteEntree, 'description'> | undefined, type: string) => p?.oneOf?.find((f) => f.properties?.type?.enum?.[0] === type);
    for (const nom of ['create_template', 'update_template']) {
      const composants = outil(nom).entree.properties.template?.properties?.components?.items;
      const lien = formeDe(formeDe(composants, 'BUTTONS')?.properties?.buttons?.items, 'URL')?.properties?.url;
      const fichier = formeDe(composants, 'HEADER')?.properties?.example?.properties?.header_url?.items;
      const annoncees = [lien, ...(fichier ? [fichier] : [])];
      expect(annoncees.length, nom).toBe(nom === 'create_template' ? 2 : 1);
      for (const a of annoncees) {
        expect(a?.format, `${nom} : un format strict refuserait un champ {cle} et un accent`).toBeUndefined();
        for (const url of ADRESSES) {
          expect(url.length >= a!.minLength! && url.length <= a!.maxLength! && new RegExp(a!.pattern!).test(url), `${nom} ${url}`).toBe(true);
        }
      }
    }
    for (const url of ADRESSES) {
      const bouton = { ...BASE, components: [corpsSimple('x'), { type: 'BUTTONS', buttons: [{ type: 'URL', text: 'Voir', url }] }] };
      expect(schemaModeleMeta.safeParse(bouton).success, url).toBe(true);
    }
  });
});

describe('🔴 la durée de validité : la règle et la phrase de la route de la console, jusqu’à Meta', () => {
  const VALEURS: unknown[] = [
    undefined, null, -2, -1, 0, 1, 29, 30, 31, 3_600, 21_600, 43_199, 43_200, 43_201, 86_400, 604_800, 2_591_999, 2_592_000, 2_592_001,
    1.5, 3_600.5, -0.5, 2 ** 53, '3600', true, [], {},
  ];

  it('le format de Meta accepte une durée exactement quand la route de la console l’accepte, catégorie par catégorie', () => {
    let refusees = 0;
    for (const category of ['UTILITY', 'MARKETING'] as const) {
      for (const v of VALEURS) {
        const meta = schemaModeleMeta.safeParse({ ...BASE, category, message_send_ttl_seconds: v });
        const route = parseTemplateFields({ category, body: 'x', ttlSecondes: v });
        expect(meta.success, `${category} ${JSON.stringify(v)}`).toBe(!('error' in route));
        // Un entier sûr dans les bornes que la catégorie refuse : la phrase même de la route, écrite pour le format de Meta.
        if (!meta.success && typeof v === 'number' && Number.isSafeInteger(v) && v >= BORNES_DUREE.min && v <= BORNES_DUREE.max) {
          expect(messageDeForme(meta.error), `${category} ${JSON.stringify(v)}`).toBe(`message_send_ttl_seconds : ${refusDeDuree(category, 'meta')}`);
          expect('error' in route && route.error).toBe(refusDeDuree(category));
          refusees += 1;
        }
      }
    }
    // Sans refus de catégorie, ce test ne comparerait pas les phrases.
    expect(refusees).toBeGreaterThan(10);
  });

  it('🔴 create_template la fait partir chez Meta, en fin de corps comme la console ; absente ou null, rien', async () => {
    const { deps, ecrits } = monter();
    const creer = (o: Record<string, unknown>) => outil('create_template').executer(deps, T, { template: { ...BASE, ...o } }, MOI);
    await creer({ message_send_ttl_seconds: 3_600 });
    await creer({ category: 'MARKETING', message_send_ttl_seconds: 604_800 });
    await creer({ message_send_ttl_seconds: -1 });
    await creer({ message_send_ttl_seconds: null });
    await creer({});
    const soumis = ecrits.map((e) => JSON.parse(e.corps) as Record<string, unknown>);
    expect(soumis.map((c) => c.message_send_ttl_seconds)).toEqual([3_600, 604_800, -1, undefined, undefined]);
    expect(ecrits[0]!.corps.endsWith(',"message_send_ttl_seconds":3600}')).toBe(true);
    expect(ecrits[3]!.corps).not.toContain('message_send_ttl_seconds');
  });

  it('🔴 update_template la fait partir avec la correction ; absente, la correction n’en porte aucune', async () => {
    const { deps, ecrits } = monter();
    const corriger = (o: Record<string, unknown>) => outil('update_template').executer(deps, T, { template: { ...BASE, ...o } }, MOI);
    expect(await corriger({ message_send_ttl_seconds: 43_200 })).toEqual({ name: 'commande_prete', language: 'fr', status: 'pending' });
    await corriger({ message_send_ttl_seconds: -1 });
    await corriger({});
    expect(ecrits.map((e) => e.url)).toEqual(Array(3).fill('https://graph.facebook.com/v23.0/TID'));
    expect(ecrits.map((e) => (JSON.parse(e.corps) as Record<string, unknown>).message_send_ttl_seconds)).toEqual([43_200, -1, undefined]);
  });

  it('🔴 une durée que la catégorie refuse est refusée avant Meta, avec la phrase de la console ; rien ne part', async () => {
    const { deps, ecrits } = monter();
    const cas: Array<[string, Record<string, unknown>, RegExp]> = [
      ['create_template', { category: 'MARKETING', message_send_ttl_seconds: 3_600 }, /12 heures à 30 jours pour un modèle marketing/],
      ['create_template', { message_send_ttl_seconds: 86_400 }, /30 secondes à 12 heures, ou -1 \(30 jours\), pour un modèle utilitaire/],
      ['create_template', { message_send_ttl_seconds: 1.5 }, /message_send_ttl_seconds/],
      ['create_template', { message_send_ttl_seconds: '3600' }, /message_send_ttl_seconds/],
      ['update_template', { category: 'MARKETING', message_send_ttl_seconds: -1 }, /12 heures à 30 jours pour un modèle marketing/],
      ['update_template', { message_send_ttl_seconds: 2_592_001 }, /message_send_ttl_seconds/],
    ];
    for (const [nom, o, phrase] of cas) {
      const appel = outil(nom).executer(deps, T, { template: { ...BASE, ...o } }, MOI);
      await expect(appel, `${nom} ${JSON.stringify(o)}`).rejects.toBeInstanceOf(RefusOutil);
      await expect(outil(nom).executer(deps, T, { template: { ...BASE, ...o } }, MOI)).rejects.toThrow(phrase);
    }
    expect(ecrits).toEqual([]);
  });

  it('🔴 dans le format de Meta, la phrase d’un utility écrit ses 30 jours -1 ; celle de la console ne change pas (relecture)', () => {
    const META = 'durée de validité invalide : de 30 secondes à 12 heures, ou -1 (30 jours), pour un modèle utilitaire';
    expect(refusDeDuree('UTILITY', 'meta')).toBe(META);
    expect(refusDeDuree('UTILITY')).toBe('durée de validité invalide : de 30 secondes à 12 heures, ou 30 jours, pour un modèle utilitaire');
    expect(refusDeDuree('MARKETING', 'meta')).toBe(refusDeDuree('MARKETING'));
    const r = schemaModeleMeta.safeParse({ ...BASE, message_send_ttl_seconds: 86_400 });
    expect(!r.success && messageDeForme(r.error)).toBe(`message_send_ttl_seconds : ${META}`);
    expect(parseTemplateFields({ category: 'UTILITY', body: 'x', ttlSecondes: 86_400 })).toEqual({ error: refusDeDuree('UTILITY') });
  });

  /*
   * CE QUE LA MESURE A ÉTABLI S'ÉCRIT, DATÉ (B10, livraison 9g). La relecture de la 9a avait retiré « la correction garde
   * la durée du modèle » tant que personne ne l'avait mesuré ; l'essai réel 327 l'a mesuré le 2026-12-03 sur la SANDBOX (un
   * modèle utility à une heure, corrigé par `update_template` sans durée, relu « 1 heure » pendant la validation comme
   * après). Les deux descriptions disent ce qui part (aucune durée) ET ce que Meta en fait, avec la date de la mesure et
   * ce qu'elle a mesuré, un modèle UTILITY, sans la généraliser (relecture de la 9g) ; celle de l'outil dit où la relire.
   * Le changement de catégorie n'est pas mesuré : sa consigne reste (le test suivant).
   */
  it('🔴 la description d’une correction dit qu’aucune durée ne part sans elle, et que Meta garde celle du modèle (mesuré le 2026-12-03 sur un utility)', () => {
    const correction = outil('update_template');
    const duree = correction.entree.properties.template?.properties?.message_send_ttl_seconds?.description ?? '';
    for (const texte of [correction.description, duree]) {
      expect(texte).toMatch(/no period is sent with the edit, and Meta keeps the template's \(measured on 2026-12-03 on a UTILITY template\)/);
    }
    expect(correction.description).toMatch(/Meta keeps the template's \(measured on 2026-12-03 on a UTILITY template\), which get_template_status reads/);
    // La création n'a pas de durée à garder : sa description ne parle que du défaut de Meta.
    const creation = outil('create_template').entree.properties.template?.properties?.message_send_ttl_seconds?.description ?? '';
    expect(creation).toMatch(/Omitted or null: none is sent, and Meta applies its default\.$/);
  });

  /*
   * LE CHANGEMENT DE CATÉGORIE (relecture de la 9a) : il n'envoie aucune durée de lui-même, le comportement d'aujourd'hui,
   * figé ici ; la description dit de donner celle de la nouvelle catégorie (son défaut efface l'ancienne), comme l'écran,
   * qui ramène au défaut une durée que la nouvelle catégorie n'accepte pas.
   */
  it('🔴 un changement de catégorie sans durée n’en envoie aucune, et la description dit de donner celle de la nouvelle', async () => {
    const { deps, ecrits } = monter({ ...EXISTANT, message_send_ttl_seconds: 3_600 });
    await outil('update_template').executer(deps, T, { template: { ...BASE, category: 'MARKETING' } }, MOI);
    expect(ecrits.map((e) => e.corps)).toEqual(['{"category":"MARKETING","components":[{"type":"BODY","text":"Votre commande est prête."}]}']);
    const correction = outil('update_template');
    expect(correction.description).toMatch(/category change [^.]*sends no period by itself: give the one of the new category, its default to clear the old one/);
    expect(correction.entree.properties.template?.properties?.message_send_ttl_seconds?.description)
      .toMatch(/a category change sends no period by itself, so give the one of the new category \(its default clears the old one\)/);
  });
});

/*
 * 🔴 CE QUI PARTAIT CHEZ META NE CHANGE PAS (la décision 1 n'enrichit que le schéma annoncé ; la décision 2 n'ajoute qu'un
 * champ facultatif). Les corps ci-dessous ont été relevés sur le code d'avant la livraison (origin 2795a0bf9), par ce même
 * montage : des appels que l'outil acceptait, chaque composant et chaque sorte de bouton, un lien tracé, un en-tête média
 * déposé, une catégorie en minuscules. Ils passent sur les deux codes, et un défaut ajouté (une durée par défaut, un
 * composant traduit autrement) les rend rouges. Le différentiel de la livraison les a joués sur un corpus engendré.
 */
describe('🔴 un appel d’avant soumet à Meta le même corps, à l’octet', () => {
  const COMPLET = {
    name: 'livraison_promo', language: 'en_US', category: 'marketing', parameter_format: 'POSITIONAL',
    components: [
      { type: 'HEADER', format: 'TEXT', text: 'Your order' },
      { type: 'BODY', text: 'Hello {{1}}, order {{2}} ships today.', example: { body_text: [['Marie', 'A123']] } },
      { type: 'FOOTER', text: 'Messaging Me' },
      { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'Thanks' }, { type: 'URL', text: 'Track', url: 'https://exemple.fr/suivi?v={ville}' }] },
    ],
  };
  const MEDIA = {
    name: 'catalogue_ete', language: 'fr', category: 'MARKETING',
    components: [
      { type: 'HEADER', format: 'IMAGE', example: { header_url: ['https://exemple.fr/ete.jpg'] } },
      { type: 'BODY', text: 'Le catalogue d’été est arrivé.' },
      { type: 'BUTTONS', buttons: [{ type: 'URL', text: 'Voir', url: 'https://exemple.fr/ete' }, { type: 'URL', text: 'Magasins', url: 'https://exemple.fr/magasins' }] },
    ],
  };
  const CORRECTION = {
    name: 'commande_prete', language: 'fr', category: 'UTILITY',
    components: [
      { type: 'HEADER', format: 'TEXT', text: 'Commande' },
      { type: 'BODY', text: 'Bonjour {{1}}, votre commande vous attend.', example: { body_text: [['Marie']] } },
      { type: 'FOOTER', text: 'À bientôt' },
      { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'Merci' }, { type: 'URL', text: 'Itinéraire', url: 'https://exemple.fr/plan' }] },
    ],
  };

  it('les créations : un corps seul, le modèle complet, un en-tête média et deux liens', async () => {
    const { deps, ecrits } = monter();
    for (const template of [BASE, COMPLET, MEDIA]) await outil('create_template').executer(deps, T, { template }, MOI);
    expect(ecrits.map((e) => e.url)).toEqual(Array(3).fill('https://graph.facebook.com/v23.0/waba1/message_templates'));
    expect(ecrits.map((e) => e.corps)).toEqual(ATTENDUS_CREATIONS);
  });

  it('les corrections : un corps seul, le modèle complet', async () => {
    const { deps, ecrits } = monter();
    for (const template of [BASE, CORRECTION]) await outil('update_template').executer(deps, T, { template }, MOI);
    expect(ecrits.map((e) => e.corps)).toEqual(ATTENDUS_CORRECTIONS);
  });
});

/** Relevés sur le code d'avant la livraison (origin 2795a0bf9), par ce montage : le texte exact de chaque POST chez Meta. */
const ATTENDUS_CREATIONS = [
  '{"name":"commande_prete","category":"UTILITY","language":"fr","components":[{"type":"BODY","text":"Votre commande est prête."}]}',
  '{"name":"livraison_promo","category":"MARKETING","language":"en_US","components":[{"type":"HEADER","format":"TEXT","text":"Your order"},'
    + '{"type":"BODY","text":"Hello {{1}}, order {{2}} ships today.","example":{"body_text":[["Marie","A123"]]}},{"type":"FOOTER","text":"Messaging Me"},'
    + '{"type":"BUTTONS","buttons":[{"type":"QUICK_REPLY","text":"Thanks"},{"type":"URL","text":"Track","url":"https://api.exemple.test/r/c1/{{1}}",'
    + '"example":["https://api.exemple.test/r/c1/exemple"]}]}]}',
  '{"name":"catalogue_ete","category":"MARKETING","language":"fr","components":[{"type":"HEADER","format":"IMAGE","example":{"header_handle":["4::handle-depose"]}},'
    + '{"type":"BODY","text":"Le catalogue d’été est arrivé."},{"type":"BUTTONS","buttons":[{"type":"URL","text":"Voir","url":"https://api.exemple.test/r/c2/{{1}}",'
    + '"example":["https://api.exemple.test/r/c2/exemple"]},{"type":"URL","text":"Magasins","url":"https://api.exemple.test/r/c3/{{1}}",'
    + '"example":["https://api.exemple.test/r/c3/exemple"]}]}]}',
];
const ATTENDUS_CORRECTIONS = [
  '{"category":"UTILITY","components":[{"type":"BODY","text":"Votre commande est prête."}]}',
  '{"category":"UTILITY","components":[{"type":"HEADER","format":"TEXT","text":"Commande"},{"type":"BODY","text":"Bonjour {{1}}, votre commande vous attend.",'
    + '"example":{"body_text":[["Marie"]]}},{"type":"FOOTER","text":"À bientôt"},{"type":"BUTTONS","buttons":[{"type":"QUICK_REPLY","text":"Merci"},'
    + '{"type":"URL","text":"Itinéraire","url":"https://api.exemple.test/r/c1/{{1}}","example":["https://api.exemple.test/r/c1/exemple"]}]}]}',
];
