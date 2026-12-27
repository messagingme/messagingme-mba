import { jamaisDesabonne, toujoursDAccord } from './consentement';
import { avecGardesDEtatInertes, depsInertes } from './executeur-inerte';
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import Fastify from 'fastify';
import type { FastifyRequest } from 'fastify';
import { compteursDuBacJs, executerFonctionJs, MAX_CODE_JS, MEMOIRE_JS_OCTETS, SORTIE_JS_MAX, TAS_JS_OCTETS } from '../src/workflow/fonction-js';
import { ESSAIS_JS_PAR_MINUTE, registerWorkflows, type WorkflowRouteDeps } from '../src/http/workflows';
import { monterAvecEtapeEspace } from '../src/http/scope';
import { walk } from '../src/workflow/engine';
import { WorkflowExecutor, type WorkflowExecutorDeps } from '../src/workflow/executor';
import type { WorkflowGraph } from '../src/workflow/graph';

/**
 * LE BAC À SABLE DU BLOC « FONCTION JS ».
 *
 * 🔴 CE FICHIER EST LA PREUVE, PAS LA DOCUMENTATION. On fait tourner ici du code écrit par un client sur
 * NOTRE infrastructure : chaque garde annoncée dans `fonction-js.ts` est exercée pour de vrai, parce qu'une
 * garde qu'on croit posée et qui ne l'est pas est exactement le pire cas.
 *
 * ⚠️ `node:vm` n'aurait passé AUCUN des trois tests d'isolation ci-dessous : on s'en échappe par la chaîne
 * des prototypes. C'est QuickJS compilé en WebAssembly, donc un autre moteur dans un autre tas.
 */
describe('fonction JS : ce qu’elle sait faire', () => {
  it('transforme la valeur d’entrée', async () => {
    expect(await executerFonctionJs('return valeur.toUpperCase();', 'bonjour'))
      .toEqual({ ok: true, valeur: 'BONJOUR' });
  });

  it('une valeur STRUCTURÉE ressort en JSON, comme le bloc « Appel API »', async () => {
    // Deux règles différentes pour deux blocs qui écrivent tous deux dans un champ obligeraient le client à
    // se souvenir de laquelle s'applique.
    expect(await executerFonctionJs('return { a: 1, b: valeur };', 'x'))
      .toEqual({ ok: true, valeur: '{"a":1,"b":"x"}' });
  });

  it('un nombre, un booléen et `null` deviennent du texte lisible', async () => {
    expect((await executerFonctionJs('return valeur.length;', 'abcd')).valeur).toBe('4');
    expect((await executerFonctionJs('return valeur === "oui";', 'oui')).valeur).toBe('true');
    expect((await executerFonctionJs('return null;', 'x')).valeur).toBe('');
  });

  it('le JSON entrant se parse, ce qui est le cas d’usage après un « Appel API »', async () => {
    const r = await executerFonctionJs('return JSON.parse(valeur).statut;', '{"statut":"expédiée"}');
    expect(r).toEqual({ ok: true, valeur: 'expédiée' });
  });
});

describe('🔴 fonction JS : ce qu’elle NE PEUT PAS faire', () => {
  it('🔴 une BOUCLE INFINIE est coupée, elle n’immobilise pas le worker', async () => {
    // Sans le gestionnaire d'interruption, un client bloquerait le process qui traite les messages de TOUS
    // les clients. C'est la garde la plus importante de ce module.
    const t0 = Date.now();
    const r = await executerFonctionJs('while (true) {}', 'x', { delaiMs: 100 });
    expect(r.ok).toBe(false);
    expect(r.erreur).toMatch(/dépassé/);
    // Large, pour ne pas devenir instable sur une machine chargée : ce qui compte est que ça S'ARRÊTE.
    expect(Date.now() - t0).toBeLessThan(5000);
  });

  it('🔴 il n’y a RIEN à atteindre : ni `require`, ni `process`, ni `fetch`', async () => {
    const r = await executerFonctionJs('return typeof require + "|" + typeof process + "|" + typeof fetch;', 'x');
    expect(r).toEqual({ ok: true, valeur: 'undefined|undefined|undefined' });
  });

  it('🔴 l’évasion classique par le constructeur de fonction ne rend RIEN de notre monde', async () => {
    // Le chemin qui casse `node:vm` : remonter jusqu'au constructeur de fonction pour s'exécuter dans le
    // contexte hôte. Ici il n'y a pas de contexte hôte à atteindre, seulement le bac à sable lui-même.
    const r = await executerFonctionJs('return typeof this.constructor.constructor("return process")();', 'x');
    expect(r.ok === false || r.valeur === 'undefined').toBe(true);
  });

  it('une exception du client est rendue LISIBLE, elle ne lève pas', async () => {
    const r = await executerFonctionJs('throw new Error("mon message");', 'x');
    expect(r.ok).toBe(false);
    expect(r.erreur).toContain('mon message');
  });

  it('une faute de syntaxe est rendue lisible aussi', async () => {
    const r = await executerFonctionJs('return valeur.', 'x');
    expect(r.ok).toBe(false);
    expect(r.erreur).toBeTruthy();
  });

  it('⚠️ du code vide ou trop long est refusé AVANT d’allumer le bac à sable', async () => {
    expect(await executerFonctionJs('   ', 'x')).toEqual({ ok: false, valeur: '', erreur: 'aucun code' });
    const trop = await executerFonctionJs('a'.repeat(MAX_CODE_JS + 1), 'x');
    expect(trop.ok).toBe(false);
    expect(trop.erreur).toMatch(/trop long/);
  });

  it('⚠️ la valeur d’entrée voyage en JSON : une apostrophe ne casse rien', async () => {
    // Passée par concaténation, `l'entrée` fermerait la chaîne et deviendrait du code. C'est l'injection la
    // plus banale, et `JSON.stringify` est ce qui la ferme.
    const r = await executerFonctionJs('return valeur;', "l'entrée \" du client\n");
    expect(r).toEqual({ ok: true, valeur: "l'entrée \" du client\n" });
  });
});

/**
 * 🔴 LE CODE DU CLIENT TOURNE DANS UN FIL À PART, QUE LE FIL PRINCIPAL PEUT TUER (2026-12-26).
 *
 * Le gestionnaire d'interruption de QuickJS n'est consulté qu'entre deux instructions : une fonction NATIVE longue
 * lui échappait, et tenait la boucle d'événements du process pour tous les clients. `setMemoryLimit`, lui, ne borne
 * pas des octets sous WebAssembly. Chaque test ci-dessous rejoue une charge qui passait.
 */
describe('🔴 fonction JS : ni le temps ni la mémoire du serveur', () => {
  /** Une fonction native de QuickJS qui ne rend jamais la main à son gestionnaire d'interruption. */
  const NATIF_SANS_FIN = "return new Array(4294967295).join('').length;";
  const ALLOUE_SANS_FIN = "var a = []; for (;;) { a.push('x'.repeat(4e6)); }";
  /**
   * ⚠️ Un test de MÉMOIRE ne dépend pas de la vitesse de la machine : avec le budget de 200 ms, remplir le bac prend
   * 150 ms sur un poste et davantage en CI, où c'est alors le temps qui coupait la fonction (vu sur le premier run de
   * la PR : refusée comme il faut, mais pour l'autre raison). Un budget large laisse la mémoire répondre la première.
   */
  const LARGE = { delaiMs: 3000 };

  it('🔴 une fonction NATIVE longue est tuée à l’échéance, et la boucle d’événements continue de battre', async () => {
    let battements = 0;
    const minuteur = setInterval(() => { battements += 1; }, 10);
    const avant = compteursDuBacJs().tues;
    const t0 = Date.now();
    const r = await executerFonctionJs(NATIF_SANS_FIN, 'x', { delaiMs: 100 });
    clearInterval(minuteur);
    expect(r).toEqual({ ok: false, valeur: '', erreur: 'la fonction a dépassé 100 ms' });
    // Sans le fil à part, cet appel durait des minutes. Large, pour une machine chargée.
    expect(Date.now() - t0).toBeLessThan(5000);
    // 🔴 La preuve que le process n'était pas tenu : son minuteur a battu PENDANT l'appel (zéro fois avant le correctif).
    expect(battements).toBeGreaterThan(10);
    expect(compteursDuBacJs().tues).toBe(avant + 1);
  });

  it('🔴 après un fil tué, la fonction suivante tourne dans un fil neuf', async () => {
    await executerFonctionJs(NATIF_SANS_FIN, 'x', { delaiMs: 50 });
    const avant = compteursDuBacJs().demarres;
    expect(await executerFonctionJs('return valeur + "!";', 'encore')).toEqual({ ok: true, valeur: 'encore!' });
    expect(compteursDuBacJs().demarres).toBe(avant + 1);
  });

  it('🔴 une allocation sans fin échoue sur le plafond du bac, pas sur la mémoire du process', async () => {
    // 🔴 C'est le PLAFOND qu'on mesure, pas un message : la fonction compte elle-même les Mo obtenus avant le refus.
    // Sans plafond, elle en obtiendrait des centaines avant d'échouer avec le même message.
    const compte = await executerFonctionJs(
      "var a = [], n = 0; try { for (;;) { a.push('x'.repeat(1048576)); n++; } } catch (e) { a.length = 0; return n; }", 'x', LARGE);
    expect(compte.ok).toBe(true);
    expect(Number(compte.valeur)).toBeGreaterThanOrEqual(MEMOIRE_JS_OCTETS / 1048576);
    expect(Number(compte.valeur)).toBeLessThan(TAS_JS_OCTETS / 1048576);
    // Sans `catch`, le refus est nommé.
    const r = await executerFonctionJs(ALLOUE_SANS_FIN, 'x', LARGE);
    expect(r).toEqual({ ok: false, valeur: '', erreur: 'la fonction demande trop de mémoire' });
    // Un seul appel natif, qui demandait 512 Mo d'un coup.
    expect(await executerFonctionJs("return 'x'.repeat(2 ** 29).length;", 'x', LARGE))
      .toEqual({ ok: false, valeur: '', erreur: 'la fonction demande trop de mémoire' });
  });

  it('🔴 un tas qui a grandi est rendu : le fil est jeté, le suivant repart de zéro', async () => {
    await executerFonctionJs(ALLOUE_SANS_FIN, 'x', LARGE);
    const avant = compteursDuBacJs().demarres;
    expect(await executerFonctionJs('return 1 + 1;', 'x')).toEqual({ ok: true, valeur: '2' });
    expect(compteursDuBacJs().demarres).toBe(avant + 1);
  });

  it('les Mo que l’aide annonce au client tiennent dans le bac', async () => {
    // `MEMOIRE_JS_OCTETS` est le chiffre de la fiche d'aide (`tests/aide-blocs-bornes.test.ts`) : une fonction qui
    // garde autant de texte doit passer, sinon la fiche promet plus que le bac ne donne.
    const mo = MEMOIRE_JS_OCTETS / (1024 * 1024);
    const r = await executerFonctionJs(`var a = []; for (var i = 0; i < ${mo}; i++) { a.push('x'.repeat(1048576)); } return a.length;`, 'x', LARGE);
    expect(r).toEqual({ ok: true, valeur: String(mo) });
  });

  it('🔴 une récursion sans fin est une erreur LISIBLE, elle ne lève pas et ne casse pas le bac', async () => {
    // Avant : la pile de l'hôte débordait, puis la libération du runtime levait hors de `executerFonctionJs`.
    const r = await executerFonctionJs('function f() { return f() + 1; } return f();', 'x', LARGE);
    expect(r.ok).toBe(false);
    expect(r.erreur).toMatch(/stack overflow/);
    expect(await executerFonctionJs('return valeur;', 'après')).toEqual({ ok: true, valeur: 'après' });
  });

  it('⚠️ un résultat démesuré est refusé, le fil principal ne le reçoit pas', async () => {
    const trop = await executerFonctionJs(`return 'x'.repeat(${SORTIE_JS_MAX + 1});`, 'x', LARGE);
    expect(trop).toEqual({ ok: false, valeur: '', erreur: `le résultat dépasse ${SORTIE_JS_MAX} caractères` });
    const juste = await executerFonctionJs(`return 'x'.repeat(${SORTIE_JS_MAX});`, 'x', LARGE);
    expect(juste.ok).toBe(true);
    expect(juste.valeur.length).toBe(SORTIE_JS_MAX);
  });

  it('🔴 plusieurs appels à la fois : chacun reçoit SA réponse, même quand celui du milieu est tué', async () => {
    const r = await Promise.all([
      executerFonctionJs('return "a" + valeur;', '1'),
      executerFonctionJs(NATIF_SANS_FIN, 'x', { delaiMs: 50 }),
      executerFonctionJs('return "c" + valeur;', '3'),
      executerFonctionJs('return JSON.parse(valeur).n;', '{"n":4}'),
    ]);
    expect(r.map((x) => (x.ok ? x.valeur : x.erreur))).toEqual(['a1', 'la fonction a dépassé 50 ms', 'c3', '4']);
  });

  it('⚠️ attendre son tour ne coûte rien au client : le budget part à l’envoi du travail', async () => {
    // Cinq fonctions de 100 ms devant une fonction rapide qui n'en a que 100 : un budget compté depuis l'entrée dans
    // la file la ferait tuer (400 ms, marge comprise) avant son tour, qui vient après 500.
    const lentes = Array.from({ length: 5 }, () => executerFonctionJs('var t = Date.now(); while (Date.now() - t < 100) {} return 1;', 'x', LARGE));
    const rapide = executerFonctionJs('return valeur;', 'ok', { delaiMs: 100 });
    expect((await Promise.all(lentes)).every((x) => x.ok)).toBe(true);
    expect(await rapide).toEqual({ ok: true, valeur: 'ok' });
  });

  it('🔴 un fil au repos ne retient pas le process', () => {
    // Un `unref` posé avant l'écouteur de `message` est défait par Node : le process d'un script, ou d'un arrêt
    // propre, ne sortait plus. Vu à l'écriture du correctif, d'où ce test, dans un vrai process.
    const script = "import { executerFonctionJs } from './src/workflow/fonction-js.ts';"
      + "console.log(JSON.stringify(await executerFonctionJs('return valeur;', 'sorti')));";
    const p = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script],
      { cwd: resolve(__dirname, '..'), encoding: 'utf8', timeout: 30_000 });
    expect(p.stdout).toContain('{"ok":true,"valeur":"sorti"}');
    // `null` : tué par le délai, donc retenu.
    expect(p.status).toBe(0);
  }, 40_000);
});

describe('la route d’essai est plafonnée par espace', () => {
  it('🔴 au-delà du plafond, 429 ; un autre espace essaie encore', async () => {
    const app = Fastify();
    const garde = async (req: FastifyRequest): Promise<void> => {
      req.auth = { userId: 'u1', tenantId: (req.params as { tenantId: string }).tenantId, role: 'admin' };
    };
    // La route d'essai ne lit aucune dépendance : le bac à sable est importé, pas injecté.
    monterAvecEtapeEspace(app, () => registerWorkflows(app, {} as WorkflowRouteDeps, garde));
    const essayer = (espace: string) => app.inject({ method: 'POST', url: `/tenants/${espace}/workflows/js-test`, payload: { code: 'return valeur;', valeur: 'x' } });
    for (let i = 0; i < ESSAIS_JS_PAR_MINUTE; i++) expect((await essayer('t1')).statusCode).toBe(200);
    const refuse = await essayer('t1');
    expect(refuse.statusCode).toBe(429);
    expect(refuse.json()).toEqual({ error: 'Trop d’essais en une minute : patientez un instant.' });
    const autre = await essayer('t2');
    expect(autre.statusCode).toBe(200);
    expect(autre.json()).toEqual({ ok: true, valeur: 'x' });
    await app.close();
  });
});

describe('le bloc « Fonction JS » dans le graphe', () => {
  const graphe = (data: Record<string, unknown>): WorkflowGraph => ({
    nodes: [
      { id: 'a', type: 'js', data, position: { x: 0, y: 0 } },
      { id: 'b', type: 'tag', data: { tag: 'suite' }, position: { x: 0, y: 0 } },
    ],
    edges: [{ id: 'e', source: 'a', target: 'b' }],
  });

  it('un bloc réglé produit l’action, et le parcours CONTINUE', () => {
    const r = walk(graphe({ code: 'return valeur;', champSource: 'brut', champCible: 'propre' }), 'a');
    expect(r.actions.map((x) => x.action)).toContainEqual({
      kind: 'fonctionJs', code: 'return valeur;', champSource: 'brut', champCible: 'propre',
    });
  });

  it('⚠️ un bloc À MOITIÉ réglé ne fait RIEN', () => {
    // Le code VIDE compte comme non réglé : l'exécuter écrirait une valeur vide dans le champ cible, ce qui
    // ressemblerait à un échec de la fonction alors que rien n'a été demandé.
    for (const data of [{}, { code: 'return 1;' }, { champSource: 'a', champCible: 'b' }, { code: '  ', champSource: 'a', champCible: 'b' }]) {
      expect(walk(graphe(data), 'a').actions.some((x) => x.action.kind === 'fonctionJs')).toBe(false);
    }
  });
});

describe('🔴 le bloc « Fonction JS » à l’exécution', () => {
  const graph: WorkflowGraph = {
    nodes: [{ id: 'js', type: 'js', data: { code: 'return valeur + "!";', champSource: 'brut', champCible: 'propre' }, position: { x: 0, y: 0 } }],
    edges: [],
  };
  class FakeRuns {
    async closeActiveByWaId(): Promise<string[]> { return []; }
    async start(): Promise<{ id: string }> { return { id: 'r1' }; }
    // Requis par le contrat et absent jusqu'au lot 3 de l'audit ponytail : le transtypage qui suivait le cachait.
    async findWaitingByWaId(): Promise<null> { return null; }
    async setState(): Promise<void> {}
  }
  const deps = (over: Partial<WorkflowExecutorDeps>): WorkflowExecutorDeps => ({
    ...depsInertes,
    estDesabonne: jamaisDesabonne,
    aAccordMarketing: toujoursDAccord,
    runs: avecGardesDEtatInertes(new FakeRuns()),
    getGraph: async () => graph,
    applyTag: async () => {},
    setField: async () => {},
    removeTag: async () => {},
    clearField: async () => {},
    sendTemplate: async () => {},
    sendQuickMessage: async () => {},
    sendFlow: async () => {},
    sendQuestion: async () => {},
    ...over,
  });

  it('🔴 la valeur d’entrée est RELUE à l’exécution, pas prise au walk', async () => {
    // C'est ce qui fait marcher l'enchaînement que le client écrira en premier : « Appel API » qui range une
    // réponse dans un champ, puis « Fonction JS » qui la transforme. Une photo prise au walk servirait la
    // valeur d'AVANT l'appel.
    const setField = vi.fn().mockResolvedValue(undefined);
    const executerJs = vi.fn().mockResolvedValue({ ok: true, valeur: 'FRAIS!' });
    const evalContext = vi.fn().mockResolvedValue({
      fields: { brut: 'frais' }, tags: [], optIn: 'unknown', name: null, phone: null, bsuid: null, analyse: null,
      now: new Date(), timeZone: 'UTC', businessHours: { lundi: { closed: true, open: '09:00', close: '18:00' } } as never,
    });
    const ex = new WorkflowExecutor(deps({ setField, executerJs, evalContext }) as WorkflowExecutorDeps);
    await ex.demarrer('campagne_scenario', 't1', 'wf1', graph, { waId: '33600000001', contactId: null });
    // ⚠️ LE CHAMP SOURCE VOYAGE JUSQU'AU MOTEUR depuis le 2026-09-14 : c'est lui qui donne son nom au
    // paramètre de la fonction, en plus de `valeur`. Le cas exercé ici est inchangé (la valeur est RELUE
    // à l'exécution, pas prise au walk) ; seule l'attente suit le troisième argument.
    expect(executerJs).toHaveBeenCalledWith('return valeur + "!";', 'frais', 'brut');
    expect(setField).toHaveBeenCalledWith('t1', '33600000001', 'propre', 'FRAIS!');
  });

  it('🔴 un ÉCHEC vide le champ cible, il ne le laisse pas tel quel', async () => {
    // Même doctrine que le bloc « Appel API » : la suite branche une condition sur ce champ, et une valeur
    // de la veille ferait prendre la bonne branche pour de mauvaises raisons.
    const setField = vi.fn().mockResolvedValue(undefined);
    const ex = new WorkflowExecutor(deps({
      setField,
      executerJs: async () => ({ ok: false, valeur: '' }),
      evalContext: async () => ({
        fields: { brut: 'frais' }, tags: [], optIn: 'unknown', name: null, phone: null, bsuid: null, analyse: null,
        now: new Date(), timeZone: 'UTC', businessHours: { lundi: { closed: true, open: '09:00', close: '18:00' } } as never,
      }),
    } as Partial<WorkflowExecutorDeps>) as WorkflowExecutorDeps);
    await ex.demarrer('campagne_scenario', 't1', 'wf1', graph, { waId: '33600000001', contactId: null });
    expect(setField).toHaveBeenCalledWith('t1', '33600000001', 'propre', '');
  });

  it('⚠️ sans le câblage du bac à sable, le bloc ne fait RIEN et le parcours continue', async () => {
    // Contrat des dépendances optionnelles de ce fichier : une instance sans `executerJs` (suites de tests,
    // instance minimale) traverse le bloc sans écrire.
    const setField = vi.fn().mockResolvedValue(undefined);
    const ex = new WorkflowExecutor(deps({ setField }) as WorkflowExecutorDeps);
    await expect(ex.demarrer('campagne_scenario', 't1', 'wf1', graph, { waId: '33600000001', contactId: null })).resolves.toBeDefined();
    expect(setField).not.toHaveBeenCalled();
  });
});

/**
 * LE PARAMÈTRE PORTE LE NOM DU CHAMP, ET `valeur` RESTE VALIDE.
 *
 * 🔴 Julien, 2026-09-14, après avoir écrit `function (valeur) {return new Date(adresse).getFullYear();}` :
 * « j'ai l'impression que ce n'est pas dynamique ; il faut que ta function soit plutôt comme ça
 * function (adresse) ». Il a raison sur l'intention. Mais renommer le paramètre casserait TOUS les blocs
 * écrits avant, en silence, sur un chemin qu'on n'emprunte qu'au passage d'un contact.
 */
describe('le nom du paramètre suit le champ source', () => {
  it('🔴 le champ est lisible sous SON nom', async () => {
    const r = await executerFonctionJs('return adresse.toUpperCase();', 'paris', { nomParametre: 'adresse' });
    expect(r).toMatchObject({ ok: true, valeur: 'PARIS' });
  });

  it('🔴 et `valeur` marche TOUJOURS, sinon les blocs existants tombent', async () => {
    const r = await executerFonctionJs('return valeur.toUpperCase();', 'paris', { nomParametre: 'adresse' });
    expect(r).toMatchObject({ ok: true, valeur: 'PARIS' });
  });

  it('⚠️ une clé qui n’est pas un identifiant JS est ignorée, pas injectée', async () => {
    // « mail pro » est une clé de champ parfaitement valide et un paramètre illégal : l'injecter produirait
    // une erreur de syntaxe sur un code que le client a pourtant bien écrit.
    const r = await executerFonctionJs('return valeur + "!";', 'ok', { nomParametre: 'mail pro' });
    expect(r).toMatchObject({ ok: true, valeur: 'ok!' });
  });

  it('⚠️ un mot réservé est ignoré aussi', async () => {
    const r = await executerFonctionJs('return valeur + "!";', 'ok', { nomParametre: 'class' });
    expect(r).toMatchObject({ ok: true, valeur: 'ok!' });
  });

  it('⚠️ `valeur` comme nom de champ ne crée pas un doublon de paramètre', async () => {
    // Deux paramètres du même nom sont une erreur de syntaxe.
    const r = await executerFonctionJs('return valeur + "!";', 'ok', { nomParametre: 'valeur' });
    expect(r).toMatchObject({ ok: true, valeur: 'ok!' });
  });

  it('le cas de Julien, de bout en bout', async () => {
    const r = await executerFonctionJs('return new Date(naissance).getFullYear();', '1978-04-12',
      { nomParametre: 'naissance' });
    expect(r).toMatchObject({ ok: true, valeur: '1978' });
  });
});

/**
 * 🔴 L'ESSAI ET L'EXÉCUTION DOIVENT DONNER LE MÊME VERDICT, et ce cas garde la promesse écrite dans
 * `essayerFonctionJs` : « le même bac à sable que l'exécution ; un essai qui réussirait là où le parcours
 * échoue serait pire que pas d'essai du tout ».
 *
 * Relevé en revue le 2026-09-14, dans l'AUTRE sens : la route d'essai n'envoyait pas le champ source, donc
 * l'essai échouait sur « adresse is not defined » alors que le même code marche en production. C'est
 * exactement le symptôme que ce lot repare, laisse intact sur le seul chemin où le client le vérifie.
 */
describe('la route d’essai passe le champ source, comme l’exécution', () => {
  it('🔴 le corps de la route porte `champSource` et le transmet', () => {
    const src = readFileSync(resolve(__dirname, '../src/http/workflows.ts'), 'utf8');
    const bloc = src.slice(src.indexOf("workflows/js-test"), src.indexOf("workflows/js-test") + 2500);
    expect(bloc).toContain('champSource');
    expect(bloc).toContain('nomParametre');
  });
});
