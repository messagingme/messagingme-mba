import { describe, it, expect, beforeAll } from 'vitest';
import { estUuid } from '../src/http/scope';
import { CONTACT_FILTER_QUERY_KEYS } from '../web/lib/partage/contact-filters';
import { appelerLesRoutes, lecturesDeConsole, type LecturesDeRoute } from './parite/inventaire';
import { ADRESSES } from './parite/adresses';
import { TOUS_LES_OUTILS } from './parite/outils';
import { LECTURES } from './parite/lectures';

/**
 * LA PARITÉ DES LECTURES (lot 1 du CSM virtuel, B10, livraison 8a) : chaque clé de sa requête qu'une route servie par un
 * outil lit a sa décision dans `tests/parite/lectures.ts`, et la table n'en a aucune autre. Les clés lues se MESURENT
 * (la sonde de `lecturesDeConsole`), elles ne se recopient pas : une route qui apprend un filtre casse la CI tant qu'on
 * n'a pas dit si son outil le prend.
 */

let routes: LecturesDeRoute[] = [];
/**
 * ⚠️ Le rejeu atteint aussi le média d'un message (`GET /conversations/:conversationId/messages/:messageId/media`), dont la
 * lecture bouchonnée échoue : cinq lignes `media_illisible` en erreur dans le journal du job `unit`, attendues et sans
 * conséquence.
 */
beforeAll(async () => {
  routes = await lecturesDeConsole();
}, 300_000);

/** Les routes ouvertes au Pro que la table des adresses donne à un outil, et qui lisent leur requête. */
const servies = (): LecturesDeRoute[] =>
  routes.filter((r) => r.ouverteAuPro && r.lues.length > 0 && 'outils' in (ADRESSES[r.cle] ?? {}));
const lues = (cle: string): readonly string[] => routes.find((r) => r.cle === cle)?.lues ?? [];

describe('la sonde des lectures, sur des routes écrites pour elle', () => {
  const requete = (req: { query: unknown }): Record<string, unknown> => req.query as Record<string, unknown>;

  it('note une clé demandée, testée par `in` ou par `Object.hasOwn`, jamais ce que tout objet porte', async () => {
    const [r] = await appelerLesRoutes((app) => {
      app.get('/a', async (req) => {
        const q = requete(req);
        return { a: q.a, b: 'b' in q, c: Object.hasOwn(q, 'c'), d: Object.prototype.hasOwnProperty.call(q, 'd'), e: JSON.stringify(q) };
      });
    }, true);
    expect(r!.lues).toEqual(['a', 'b', 'c', 'd']);
  });

  it('rejoue la route avec un identifiant puis un nombre dans son adresse, et une valeur dans chaque clé déjà lue, jusqu’au point fixe', async () => {
    const routes = await appelerLesRoutes((app) => {
      // Lue seulement derrière un identifiant bien formé, ou un code numérique.
      app.get('/b/:id', async (req, reply) => (estUuid((req.params as { id: string }).id) ? { f: requete(req).filtre } : reply.code(404).send()));
      app.get('/c/:code', async (req, reply) => (/^\d+$/.test((req.params as { code: string }).code) ? { n: requete(req).n } : reply.code(400).send()));
      // `y` lue seulement quand `x` est donnée, `z` seulement quand `y` l'est aussi.
      app.get('/d', async (req) => {
        const q = requete(req);
        return q.x !== undefined && q.y !== undefined ? { z: q.z } : {};
      });
      // Derrière un code numérique, le dernier format d'adresse essayé, une chaîne que seule une DATE fait avancer (comme
      // le point de reprise du fil) : `apres` lue seulement si `depuis` en est une, `encore` si `apres` l'est aussi, `fin`
      // si les trois le sont. Un tour (une valeur partout, puis deux par paire) n'en remonte que deux maillons, aucun
      // format d'adresse ne la rejoue après celui-ci : seul le point fixe la remonte entière.
      const estDate = (v: unknown): boolean => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
      app.get('/e/:code', async (req, reply) => {
        if (!/^\d+$/.test((req.params as { code: string }).code)) return reply.code(400).send();
        const q = requete(req);
        return estDate(q.depuis) && estDate(q.apres) && estDate(q.encore) ? { fin: q.fin } : {};
      });
    }, true);
    expect(Object.fromEntries(routes.map((r) => [r.chemin, r.lues]))).toEqual({
      '/b/:id': ['filtre'], '/c/:code': ['n'], '/d': ['x', 'y', 'z'], '/e/:code': ['apres', 'depuis', 'encore', 'fin'],
    });
  });

  it('relecture : deux clés qui exigent deux valeurs différentes (le point de reprise du fil), et un preHandler de la route', async () => {
    const routes = await appelerLesRoutes((app) => {
      // Le point de reprise du fil (`src/http/inbox.ts`) : une date ICI et un identifiant LÀ ; `traduire`, lue derrière,
      // n'est vue que par le tour des paires, aucune valeur unique ne satisfaisant les deux.
      app.get('/fil/:id', async (req) => {
        const q = requete(req);
        const reprise = typeof q.afterAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(q.afterAt) && estUuid(q.afterId);
        return reprise ? { t: q.traduire } : {};
      });
      // Lue par une étape de la route, avant son handler : la sonde est posée dès l'arrivée de la requête.
      app.get('/g', { preHandler: async (req) => { void requete(req).avant; } }, async () => ({}));
    }, true);
    expect(Object.fromEntries(routes.map((r) => [r.chemin, r.lues]))).toEqual({ '/fil/:id': ['afterAt', 'afterId', 'traduire'], '/g': ['avant'] });
  });
});

describe('parité des lectures : chaque clé lue par une route servie par un outil, et ce qui la sert', () => {
  it('la garde de la garde : la sonde voit les clés lues d’entrée, et celles qu’une autre clé ou l’adresse conditionne', () => {
    // Lue d'entrée.
    expect(lues('GET /conversations')).toContain('urgentes');
    // Lue seulement quand les deux autres moitiés du curseur sont données.
    expect(lues('GET /conversations')).toContain('beforeUrgente');
    // Lue seulement avec un code numérique dans l'adresse.
    expect(lues('GET /stats/errors/:code/contacts')).toContain('campaignIds');
    // Lue par une fonction à qui la route passe sa requête entière (`lireHistorique`, par son schéma Zod).
    expect(lues('GET /historique')).toContain('surface');
    // Une route qui ne lit pas sa requête n'en rapporte aucune clé.
    expect(lues('GET /agents/:agentId')).toEqual([]);
  });

  it('🔴 chaque clé lue a sa décision, et la table n’en a aucune autre', () => {
    const trouvees = Object.fromEntries(servies().map((r) => [r.cle, [...r.lues].sort()]));
    const declarees = Object.fromEntries(Object.entries(LECTURES).map(([cle, d]) => [cle, Object.keys(d).sort()]));
    expect(declarees, 'Une route servie par un outil lit une clé sans décision, ou la table en déclare une qu’aucune ne lit : '
      + 'tests/parite/lectures.ts dit pour chacune l’argument de l’outil qui la sert, un critère des contacts ou une exclusion motivée.').toEqual(trouvees);
  });

  it('🔴 relecture : chaque route ouverte au Pro et servie par un outil a vu son handler atteint par la sonde', () => {
    // Jamais atteinte (une étape ou un schéma qui refuse avant lui), elle passerait pour ne rien lire de sa requête.
    const jamais = routes.filter((r) => r.ouverteAuPro && 'outils' in (ADRESSES[r.cle] ?? {}) && !r.atteinte).map((r) => r.cle);
    expect(jamais, 'Ces routes refusent avant leur handler tout ce que la sonde leur envoie : elle n’en a rien lu.').toEqual([]);
  });

  it('🔴 chaque outil nommé sert la route, et chacun de ses arguments existe dans son entrée', () => {
    const fautes: string[] = [];
    for (const [cle, decisions] of Object.entries(LECTURES)) {
      const d = ADRESSES[cle];
      const outils = d !== undefined && 'outils' in d ? d.outils : [];
      for (const [k, l] of Object.entries(decisions)) {
        if (!('outil' in l)) continue;
        if (!outils.includes(l.outil)) fautes.push(`${cle} ?${k} : ${l.outil} ne sert pas cette route dans tests/parite/adresses.ts`);
        const proprietes = Object.keys(TOUS_LES_OUTILS.find((o) => o.nom === l.outil)?.entree.properties ?? {});
        if (l.arguments.length === 0) fautes.push(`${cle} ?${k} : aucun argument nommé`);
        for (const a of l.arguments) if (!proprietes.includes(a)) fautes.push(`${cle} ?${k} : ${l.outil} n’a pas d’argument ${a}`);
      }
    }
    expect(fautes).toEqual([]);
  });

  it('un critère est une clé de la cible des contacts, que tient la parité des critères', () => {
    const cibles = new Set<string>(Object.values(CONTACT_FILTER_QUERY_KEYS));
    const etrangers = Object.entries(LECTURES).flatMap(([cle, d]) =>
      Object.entries(d).filter(([k, l]) => 'critere' in l && !cibles.has(k)).map(([k]) => `${cle} ?${k}`));
    expect(etrangers).toEqual([]);
  });

  it('chaque exclusion dit pourquoi', () => {
    const muettes = Object.entries(LECTURES).flatMap(([cle, d]) => Object.entries(d)
      .filter(([, l]) => 'exclue' in l && l.exclue.trim().length < 10)
      .map(([k]) => `${cle} ?${k}`));
    expect(muettes).toEqual([]);
  });

  it('🔴 le lot 1 est fini : aucune clé lue n’est à faire', () => {
    // Le type `DecisionLecture` n'a plus `aFaire` (B10, livraison 8e, après la 8b qui les a comblés) : le compilateur refuse
    // de l'écrire. Ce test tient ce qu'il ne voit pas, une décision passée par une conversion de type, ou d'une autre forme.
    const FORMES = ['arguments+outil', 'critere', 'exclue'];
    const horsForme = Object.entries(LECTURES).flatMap(([cle, d]) => Object.entries(d)
      .filter(([, l]) => !FORMES.includes(Object.keys(l).sort().join('+')))
      .map(([k, l]) => `${cle} ?${k} : ${Object.keys(l).join(', ')}`));
    expect(horsForme, 'Le lot 1 du CSM virtuel est fini : une clé qu’une route servie lit ne se laisse plus « à faire » '
      + '(aFaire). Faites-la prendre par l’outil qui sert la route (outil), dites-la critère de la cible des contacts '
      + '(critere), ou excluez-la avec sa raison (exclue).').toEqual([]);
  });
});
