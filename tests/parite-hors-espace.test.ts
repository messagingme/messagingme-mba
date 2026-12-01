import { describe, it, expect, beforeAll } from 'vitest';
import Fastify from 'fastify';
import { clesDuServeur, routesHorsEspace, type RouteHorsEspace } from './parite/inventaire';
import { CLASSES, HORS_ESPACE } from './parite/hors-espace';

/**
 * LES ROUTES HORS ESPACE (lot 1 du CSM virtuel, B10, livraison 8a) : la table `tests/parite/hors-espace.ts` nomme EXACTEMENT
 * les routes du serveur que l'inventaire de la console ne monte pas, chacune avec la raison pour laquelle aucun outil
 * ne la sert. La liste se relève sur le registre et sur le serveur construit, jamais sur une copie.
 */

let routes: RouteHorsEspace[] = [];
beforeAll(async () => {
  routes = await routesHorsEspace();
}, 120_000);

describe('la lecture de l’arbre des routes du serveur (`printRoutes`)', () => {
  it('rend chaque route sous son chemin ENTIER, préfixes partagés et paramètres compris, sans HEAD ni OPTIONS', async () => {
    const app = Fastify({ logger: false });
    for (const chemin of ['/live', '/ops/credits', '/ops/credits/:tenantId', '/ops/cout']) app.get(chemin, async () => ({}));
    app.post('/ops/credits/:tenantId', async () => ({}));
    app.delete('/ops/cle-modele/:tenantId', async () => ({}));
    await app.ready();
    expect(clesDuServeur(app).sort()).toEqual([
      'DELETE /ops/cle-modele/:tenantId', 'GET /live', 'GET /ops/cout', 'GET /ops/credits', 'GET /ops/credits/:tenantId',
      'POST /ops/credits/:tenantId',
    ]);
    await app.close();
  });
});

describe('les routes hors espace : chacune nommée, avec sa raison', () => {
  it('la garde de la garde : la connexion, l’OAuth, l’exploitation, et une route posée hors du registre', () => {
    const modules = new Set(routes.map((r) => r.module));
    for (const m of ['auth', 'oauth', 'ops', 'receiver', 'v1']) expect(modules, m).toContain(m);
    expect(routes.filter((r) => r.module === null).map((r) => r.cle)).toContain('GET /live');
    // Aucune route d'espace ne s'y glisse : celles-là sont dans ADRESSES ou OFFRES_SUPERIEURES.
    expect(routes.filter((r) => r.classe === 'tenant')).toEqual([]);
  });

  it('🔴 relecture : aucune route d’espace (/tenants/:tenantId) parmi elles, même posée par buildServer hors du registre', () => {
    // Posée hors du registre, elle n'aurait pas de classe, et la table pourrait la ranger sous la raison « sonde ».
    expect(routes.filter((r) => r.cle.includes(' /tenants/:tenantId')).map((r) => r.cle)).toEqual([]);
  });

  it('🔴 chaque route hors espace a son entrée, et la table n’en a aucune autre', () => {
    const trouvees = [...new Set(routes.map((r) => r.cle))].sort();
    expect(Object.keys(HORS_ESPACE).sort(), 'Une route hors espace n’est nommée nulle part (ou une entrée ne désigne plus '
      + 'rien) : tests/parite/hors-espace.ts dit pour chacune pourquoi aucun outil ne la sert.').toEqual(trouvees);
  });

  it('🔴 chaque raison va avec la classe d’accès de sa route', () => {
    const fautes = routes.filter((r) => {
      const h = HORS_ESPACE[r.cle];
      return h !== undefined && !CLASSES[h.pourquoi].includes(r.classe);
    }).map((r) => `${r.cle} (${r.classe ?? 'hors registre'}) : ${HORS_ESPACE[r.cle]!.pourquoi}`);
    expect(fautes).toEqual([]);
  });

  it('chaque entrée dit pourquoi', () => {
    expect(Object.entries(HORS_ESPACE).filter(([, h]) => h.raison.trim().length < 10).map(([c]) => c)).toEqual([]);
  });
});
