import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { ADRESSES } from './parite/adresses';
import { TOUS_LES_OUTILS } from './parite/outils';
import { CHAMPS, ECARTS, type Corps } from './parite/champs';
import { aplatir, ecarts, type Champ } from './parite/schemas';

/**
 * LA PARITÉ DES CHAMPS (lot 1 du CSM virtuel, brique B1, plan `docs/superpowers/plans/2026-11-24-csm-lot1-b1-parite.md`).
 *
 * 🔴 CE QUE CE TEST TIENT : pour chaque route d'écriture servie par un outil MCP, le schéma qui valide son corps est
 * comparé à l'entrée de cet outil, et les écarts (un champ que l'outil ne porte pas, une borne qu'il n'annonce pas) sont
 * EXACTEMENT ceux de `ECARTS`. La parité se dérive des schémas exportés, elle ne se relit pas : un test qui comparait
 * des noms de clés n'avait rien vu pendant des semaines (`tests/agent-setup-bornes.test.ts`, 2026-09-17).
 */

type AvecSchema = Extract<Corps, { schema: z.ZodType }>;
const avecSchema = (c: Corps): c is AvecSchema => 'schema' in c;
const versJson = (s: z.ZodType): unknown => z.toJSONSchema(s, { io: 'input', unrepresentable: 'any' });

/** L'entrée des outils d'une route, mise à plat forme par forme aussi (le format de Meta d'un modèle, B10, livraison 9a). */
function entreeDesOutils(cle: string): Map<string, Champ> {
  const d = ADRESSES[cle];
  const noms = d !== undefined && 'outils' in d ? d.outils : [];
  const fusion = new Map<string, Champ>();
  for (const nom of noms) {
    const outil = TOUS_LES_OUTILS.find((o) => o.nom === nom);
    if (outil !== undefined) for (const [k, v] of aplatir(outil.entree, { formes: true })) if (!fusion.has(k)) fusion.set(k, v);
  }
  return fusion;
}

const ecritures = Object.entries(ADRESSES)
  .filter(([cle, d]) => /^(POST|PUT|PATCH|DELETE) /.test(cle) && 'outils' in d)
  .map(([cle]) => cle);

/**
 * 🔴 LES ROUTES DÉCLARÉES LUES À LA MAIN, UNE LISTE FERMÉE (B10, livraison 8c-5). Les 32 écritures dont le corps attendait
 * son schéma (`A_LA_MAIN`, confiées à la livraison 8 par la 7g) le lisent toutes par un schéma depuis la 8c-5. Restent ces
 * lectures sans schéma exporté que la parité compare, en place avant elle, chacune avec sa raison (ce qu'en fait l'outil qui
 * la sert). Une route neuve ne s'y déclare pas : elle lit son corps par un schéma. Une route d'ici qui gagne le sien en sort,
 * sinon la liste mentirait. ⚠️ La garde lit les DÉCLARATIONS, pas le code : une route déclarée `schema` ou `sansCorps` dont le
 * handler lirait `req.body as`, ou une écriture qu'aucun outil ne sert (`humain`, `ecran`), lui échappe (relecture de la 8c-5,
 * au backlog).
 */
const LUES_A_LA_MAIN = [
  'POST /numero/deconnecter', 'PATCH /settings/timezone', 'POST /invitations', 'PATCH /users/:userId/name',
  'PATCH /users/:userId/role', 'PATCH /users/:userId/disabled', 'POST /webhooks', 'PATCH /webhooks/:id', 'POST /automations',
  'PATCH /automations/:id', 'POST /workflows/js-test', 'POST /workflows/:id/blocs/:nodeId/modele', 'POST /rcs/media',
  'POST /contacts/segments-enregistres', 'PATCH /contacts/segments-enregistres/:id', 'POST /media', 'POST /flows',
  'PATCH /flows/:flowId',
];

describe('la comparaison d’un schéma et d’une entrée d’outil', () => {
  const outil = aplatir({
    type: 'object',
    properties: {
      agent_id: { type: 'string', maxLength: 100 },
      nom: { type: 'string', minLength: 1, maxLength: 60 },
      mode: { type: 'string', enum: ['a', 'b'] },
    },
  });

  it('un champ de la route que l’outil ne porte pas est un écart ; le même en snake_case ne l’est pas', () => {
    const route = aplatir(versJson(z.object({ agentId: z.string().max(100), couleur: z.string() })));
    expect(ecarts(route, outil)).toEqual(['couleur : absent de l’outil']);
  });

  it('une borne que l’outil n’annonce pas, ou annonce plus lâche, est un écart ; plus stricte, non', () => {
    expect(ecarts(aplatir(versJson(z.object({ nom: z.string().min(1).max(40) }))), outil)).toEqual(['nom : maxLength annoncé 60, la route applique 40']);
    expect(ecarts(aplatir(versJson(z.object({ nom: z.string().min(1).max(80) }))), outil)).toEqual([]);
    expect(ecarts(aplatir(versJson(z.object({ nom: z.string().min(2) }))), outil)).toEqual(['nom : minLength annoncé 1, la route applique 2']);
  });

  it('une valeur permise par la route et absente de l’outil est un écart', () => {
    expect(ecarts(aplatir(versJson(z.object({ mode: z.enum(['a', 'b', 'c']) }))), outil)).toEqual(['mode : valeur "c" absente de l’outil']);
  });

  it('les noms et les absents déclarés s’appliquent, un objet mis à plat compris', () => {
    const route = (max: number) => aplatir(versJson(z.object({ contenu: z.object({ nom: z.string().max(max) }), cache: z.string() })));
    const c = { noms: { contenu: '' }, absents: { cache: 'exprès' } };
    expect(ecarts(route(80), outil, c)).toEqual([]);
    expect(ecarts(route(40), outil, c)).toEqual(['contenu.nom : maxLength annoncé 60, la route applique 40']);
    expect(ecarts(route(80), outil)).toEqual(['cache : absent de l’outil', 'contenu : absent de l’outil']);
  });

  it('🔴 un nullable écrit par deux versions de zod (type en liste, ou anyOf) donne la même mise à plat', () => {
    const enListe = aplatir({ type: 'object', properties: { x: { type: ['string', 'null'], maxLength: 5 } } });
    const enAnyOf = aplatir({ type: 'object', properties: { x: { anyOf: [{ type: 'string', maxLength: 5 }, { type: 'null' }] } } });
    expect(enAnyOf).toEqual(enListe);
  });

  it('les bornes d’un entier sûr ne sont pas des bornes choisies par la route', () => {
    expect(aplatir(versJson(z.object({ n: z.number().int() }))).get('n')).toEqual({ types: new Set(['integer']) });
  });

  /*
   * 🔴 LES FORMES (B10, livraison 9a) : la fusion des alternatives garde la borne de la DERNIÈRE visitée. Sur le format de
   * Meta d'un modèle, un en-tête de 60 caractères et un corps de 1 024 portent tous deux `text` : comparé à la fusion, le
   * corps de la console le serait à la borne du pied de page. Chaque forme nommée par son `type` se met donc aussi à plat
   * sous son nom, et la route s'y compare par ses `noms`.
   */
  it('une forme nommée par la valeur fixe de son type se met aussi à plat sous son nom, à côté de la fusion', () => {
    const composants = {
      type: 'object',
      properties: {
        components: {
          type: 'array',
          items: {
            oneOf: [
              { type: 'object', properties: { type: { const: 'HEADER' }, text: { type: 'string', maxLength: 60 } } },
              { type: 'object', properties: { type: { type: 'string', enum: ['BODY'] }, text: { type: 'string', maxLength: 1024 } } },
              { type: 'object', properties: { type: { type: 'string', enum: ['A', 'B'] }, text: { type: 'string', maxLength: 5 } } },
            ],
          },
        },
      },
    };
    const formes = aplatir(composants, { formes: true });
    expect(formes.get('components[]<HEADER>.text')).toEqual({ types: new Set(['string']), maxLength: 60 });
    expect(formes.get('components[]<BODY>.text')).toEqual({ types: new Set(['string']), maxLength: 1024 });
    // Un type qui permet deux valeurs ne nomme pas une forme : elle n'est que dans la fusion.
    expect([...formes.keys()].filter((k) => k.includes('<'))).toEqual([
      'components[]<HEADER>', 'components[]<HEADER>.type', 'components[]<HEADER>.text',
      'components[]<BODY>', 'components[]<BODY>.type', 'components[]<BODY>.text',
    ]);
    // La fusion ne change pas : la borne de la dernière alternative, et aucun chemin nommé sans l'option.
    expect(formes.get('components[].text')).toEqual({ types: new Set(['string']), maxLength: 5 });
    expect([...aplatir(composants).keys()].some((k) => k.includes('<'))).toBe(false);
    // Une route s'y compare forme par forme.
    const route = aplatir(versJson(z.object({ corps: z.string().max(1024), titre: z.string().max(40) })));
    expect(ecarts(route, formes, { noms: { corps: 'components[]<BODY>.text', titre: 'components[]<HEADER>.text' } })).toEqual([
      'titre : maxLength annoncé 60, la route applique 40',
    ]);
  });
});

describe('parité des champs : chaque route d’écriture servie par un outil, comparée à cet outil', () => {
  it('la garde de la garde : des routes à comparer, et des schémas qui se mettent à plat', () => {
    const schemas = Object.values(CHAMPS).filter(avecSchema);
    expect(schemas.length).toBeGreaterThan(0);
    for (const c of schemas) expect(aplatir(versJson(c.schema)).size + 1).toBeGreaterThan(0);
  });

  it('🔴 chaque route d’écriture servie par un outil a sa déclaration, et aucune autre route n’en a', () => {
    expect(Object.keys(CHAMPS).sort(), 'Une route d’écriture servie par un outil doit déclarer son corps dans '
      + 'tests/parite/champs.ts (sansCorps, parLaPage ou son schéma).').toEqual([...ecritures].sort());
  });

  it('🔴 aucune route neuve ne se déclare lue à la main : les lectures sans schéma exporté forment une liste fermée', () => {
    const aLaMain = Object.entries(CHAMPS).filter(([, c]) => 'aLaMain' in c).map(([cle]) => cle).sort();
    expect(aLaMain, 'Une route d’écriture lit son corps par un schéma Zod exporté de son module, que la route applique par '
      + 'safeParse (jamais `req.body as`), et le déclare en `schema` dans tests/parite/champs.ts, avec `noms`, `absents` et '
      + '`valeursAbsentes` (livraisons 8c de B10). Une route de LUES_A_LA_MAIN qui gagne son schéma en sort.')
      .toEqual([...LUES_A_LA_MAIN].sort());
  });

  it('🔴 les noms, les absents et les valeurs absentes déclarés désignent ce qui existe dans la route', () => {
    const morts: string[] = [];
    for (const [cle, c] of Object.entries(CHAMPS)) {
      if (!avecSchema(c)) continue;
      const route = aplatir(versJson(c.schema));
      for (const k of [...Object.keys(c.noms ?? {}), ...Object.keys(c.absents ?? {})]) if (!route.has(k)) morts.push(`${cle} : ${k}`);
      for (const [k, { valeurs }] of Object.entries(c.valeursAbsentes ?? {})) {
        for (const v of valeurs) if (!(route.get(k)?.enum ?? []).includes(v)) morts.push(`${cle} : ${k} = ${JSON.stringify(v)}`);
      }
    }
    expect(morts).toEqual([]);
  });

  it('chaque absent, chaque valeur absente et chaque route lue à la main dit pourquoi', () => {
    const muets = Object.entries(CHAMPS).flatMap(([cle, c]) => [
      ...('aLaMain' in c && c.aLaMain.trim() === '' ? [cle] : []),
      ...(avecSchema(c) ? Object.entries(c.absents ?? {}).filter(([, r]) => r.trim() === '').map(([k]) => `${cle} : ${k}`) : []),
      ...(avecSchema(c) ? Object.entries(c.valeursAbsentes ?? {}).filter(([, v]) => v.raison.trim() === '').map(([k]) => `${cle} : ${k}`) : []),
    ]);
    expect(muets).toEqual([]);
  });

  it('🔴 les écarts trouvés sont exactement ceux de la liste de travail (ECARTS)', () => {
    const trouves: Record<string, string[]> = {};
    for (const [cle, c] of Object.entries(CHAMPS)) {
      if (!avecSchema(c)) continue;
      const e = ecarts(aplatir(versJson(c.schema)), entreeDesOutils(cle), c);
      if (e.length > 0) trouves[cle] = e;
    }
    const attendus = Object.fromEntries(Object.entries(ECARTS).filter(([, e]) => e.length > 0).map(([k, e]) => [k, [...e].sort()]));
    expect(trouves, 'Un écart neuf : faites porter le champ ou la borne par l’outil. Un écart comblé : retirez sa ligne '
      + 'de ECARTS dans tests/parite/champs.ts.').toEqual(attendus);
  });
});
