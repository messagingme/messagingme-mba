import { describe, it, expect } from 'vitest';
import { compilerRecette, decompilerGraphe, cleTemplateRecette, type ReferencesResolues } from '../src/workflow/recette-graphe';
import { CODE_JS_MAX, DESTINATAIRES_EMAIL_MAX, empreinteRecette, lireRecette, referencesDe, type Etape } from '../src/workflow/recette';
import { parseGraph, type WorkflowGraph } from '../src/workflow/graph';
import { actionOf, nextNode, walk } from '../src/workflow/engine';

/**
 * LA RECETTE APPREND LES BLOCS DE LA 7G-8 (CSM virtuel, lot I, B10) : l'E-mail, l'Appel API et la Fonction JS, dans les
 * deux sens, sous la forme exacte de leur panneau. Claude les écrit, et un scénario de la console qui les porte se décrit.
 * Le contrat public d'avant ne bouge pas (`tests/workflow-recette-7g7.test.ts` fige les recettes d'avant la 7g-7 ; ici,
 * celles de la 7g-7 et les neuves).
 */
const humain: Etape = { humain: {} };
const BOITE = '0b0b0b0b-1111-4222-8333-444444444444';
const AUTRE_BOITE = '0b0b0b0b-1111-4222-8333-555555555555';
const MODELE = '0e0e0e0e-1111-4222-8333-444444444444';
const APPEL = '0a0a0a0a-1111-4222-8333-444444444444';
const AUTRE_APPEL = '0a0a0a0a-1111-4222-8333-555555555555';
const INCONNU = '99999999-1111-4222-8333-444444444444';

const refs = (): ReferencesResolues => ({
  templates: new Map([[cleTemplateRecette('info', 'fr'), { etat: 'approuve' as const, refusDocument: null, boutons: [], variables: 0, indices: [] }]]),
  agents: new Map(),
  champs: new Set(['email', 'email_pro', 'commande', 'reponse_api', 'statut', 'date_iso', 'name', 'wa_id']),
  champsJson: new Set(['reponse_api']),
  formulaires: new Map([['1234567890', { nom: 'Inscription' }]]),
  boitesEmail: new Set([BOITE, AUTRE_BOITE]),
  modelesEmail: new Set([MODELE]),
  appels: new Map([[APPEL, { label: 'Chercher une commande' }], [AUTRE_APPEL, { label: 'Poser une étiquette' }]]),
  horloge: { maintenant: Date.parse('2026-12-20T10:00:00Z'), fuseau: 'Europe/Paris' },
});

const compile = (e: Etape, precedent: WorkflowGraph | null = null): WorkflowGraph => {
  const r = compilerRecette(e, refs(), precedent);
  if (!r.ok) throw new Error(`compilation refusée : ${r.message}`);
  return r.valeur;
};
const refusDe = (e: Etape) => {
  const r = compilerRecette(e, refs(), null);
  if (r.ok) throw new Error('attendu : un refus');
  return r;
};
const lue = (entree: unknown) => lireRecette({ nom: 'x', entree });
const refusDeLecture = (entree: unknown) => {
  const r = lue(entree);
  if (r.ok) throw new Error('attendu : un refus');
  return r;
};
const bloc = (g: WorkflowGraph, type: string) => g.nodes.find((n) => n.type === type)!;
/** Une recette qui ouvre par un message : ce qui part vers un tiers n'ouvre jamais un scénario. */
const parMessage = (suite: Etape): Etape => ({ message: { texte: 'Bonjour' }, suite });
const email = (over: Record<string, unknown> = {}): Etape =>
  ({ email: { boite: BOITE, modele: MODELE, destinataires: [{ champ: 'email' }, { adresse: 'ventes@boutique.fr' }], ...over } } as Etape);
const appel = (over: Record<string, unknown> = {}): Etape => ({ appel_api: { appel_id: APPEL, champ: 'reponse_api', ...over } } as Etape);
const fonction = (over: Record<string, unknown> = {}): Etape =>
  ({ fonction_js: { code: 'return JSON.parse(valeur).statut;', source: 'reponse_api', champ: 'statut', ...over } } as Etape);

/**
 * 🔴 LE CONTRAT PUBLIC : les recettes que la 7g-7 savait dire se relisent à l'identique, et les neuves aussi. Une empreinte
 * figée ne se recalcule pas, elle se compare : c'est elle qu'un `If-Match` en cours renvoie.
 */
describe('🔴 les empreintes : celles de la 7g-7 ne bougent pas, celles de la 7g-8 sont figées', () => {
  const recettes: Array<[string, Etape, string]> = [
    ['une Attente, un Formulaire, une extraction (7g-7)', parMessage({
      attente: { valeur: 2, unite: 'hours' },
      suite: { formulaire: { formulaire_id: '1234567890', bouton: 'Envoyer' }, si_rempli: { extraire: { source: 'reponse_api', lignes: [{ chemin: 'statut', champ: 'statut' }] } }, autre_reponse: humain },
    }), 'a52daa8a4f15430f72db2e4518cbe4c8'],
    ['un champ rempli par la date (7g-7)', parMessage({ action: [{ champ: 'statut', remplir_avec: 'maintenant' }], suite: humain }), '248c077cb8bf0102c54173f71611f00f'],
    ['un E-mail (7g-8)', parMessage({ ...email(), suite: humain } as Etape), '20b26944f537435d17b84a00c50e18cd'],
    ['un Appel API qui range sa réponse, puis une Fonction JS (7g-8)', parMessage({ ...appel(), suite: { ...fonction(), suite: humain } } as Etape), '295f24d1636c98deb84f42157eb3a885'],
    ['un Appel API qui pousse, une Fonction JS sur « now » (7g-8)', parMessage({ appel_api: { appel_id: AUTRE_APPEL }, suite: fonction({ source: 'now', champ: 'date_iso' }) }), '2e095876733e10732098fad6f0c86c03'],
  ];
  for (const [nom, recette, empreinte] of recettes) {
    it(nom, () => {
      expect(lue(recette)).toEqual({ ok: true, valeur: { nom: 'x', entree: recette } });
      const relue = decompilerGraphe(compile(recette));
      expect(relue).toEqual({ ok: true, valeur: recette });
      expect(relue.ok && empreinteRecette(relue.valeur)).toBe(empreinte);
    });
  }
});

describe('lireRecette : les trois formes neuves et leurs bornes', () => {
  it('l’E-mail : une boîte et un modèle par identifiant, de 1 à 3 destinataires distincts, une adresse valide', () => {
    expect(lue(parMessage(email())).ok).toBe(true);
    expect(refusDeLecture(parMessage(email({ boite: 'ma-boite' }))).chemin).toBe('entree.suite.email.boite');
    expect(refusDeLecture(parMessage(email({ modele: 'Confirmation' }))).chemin).toBe('entree.suite.email.modele');
    expect(refusDeLecture(parMessage(email({ destinataires: [] }))).chemin).toBe('entree.suite.email.destinataires');
    const quatre = [{ adresse: 'a@b.fr' }, { adresse: 'c@d.fr' }, { adresse: 'e@f.fr' }, { champ: 'email' }];
    expect(refusDeLecture(parMessage(email({ destinataires: quatre }))).message).toContain(`${DESTINATAIRES_EMAIL_MAX} destinataires au plus`);
    expect(refusDeLecture(parMessage(email({ destinataires: [{ adresse: 'pas-une-adresse' }] }))).chemin).toBe('entree.suite.email.destinataires[0].adresse');
    expect(refusDeLecture(parMessage(email({ destinataires: [{ adresse: 'A@b.fr' }, { adresse: 'a@B.fr ' }] }))).message).toContain('deux fois le même destinataire');
    expect(refusDeLecture(parMessage(email({ destinataires: [{ champ: 'email' }, { champ: 'email' }] }))).chemin).toBe('entree.suite.email.destinataires[1]');
    expect(refusDeLecture(parMessage(email({ destinataires: [{ adresse: 'a@b.fr', champ: 'email' }] }))).chemin).toBe('entree.suite.email.destinataires[0]');
    // L'adresse est rognée : la forme rendue est celle que la relecture redonnera.
    expect(lue(parMessage(email({ destinataires: [{ adresse: ' a@b.fr ' }] })))).toMatchObject({ ok: true, valeur: { entree: { suite: { email: { destinataires: [{ adresse: 'a@b.fr' }] } } } } });
  });

  it('l’Appel API : un appel par identifiant, un champ facultatif ; aucune adresse ne se saisit', () => {
    expect(lue(parMessage(appel())).ok).toBe(true);
    expect(lue(parMessage({ appel_api: { appel_id: APPEL } })).ok).toBe(true);
    expect(refusDeLecture(parMessage(appel({ appel_id: 'Chercher une commande' }))).chemin).toBe('entree.suite.appel_api.appel_id');
    expect(refusDeLecture(parMessage(appel({ url: 'https://exemple.fr/api' }))).message).toContain('clé inconnue : url');
    expect(refusDeLecture(parMessage(appel({ champ: '' }))).chemin).toBe('entree.suite.appel_api.champ');
  });

  it('la Fonction JS : un code non blanc de 4 000 caractères au plus, gardé tel quel ; une source et un champ', () => {
    expect(lue(parMessage(fonction({ code: '  return valeur.trim();\n' })))).toMatchObject({ ok: true, valeur: { entree: { suite: { fonction_js: { code: '  return valeur.trim();\n' } } } } });
    expect(refusDeLecture(parMessage(fonction({ code: '   ' }))).chemin).toBe('entree.suite.fonction_js.code');
    expect(refusDeLecture(parMessage(fonction({ code: 'x'.repeat(CODE_JS_MAX + 1) }))).chemin).toBe('entree.suite.fonction_js.code');
    expect(lue(parMessage(fonction({ code: 'x'.repeat(CODE_JS_MAX) }))).ok).toBe(true);
    expect(refusDeLecture(parMessage(fonction({ source: undefined }))).chemin).toBe('entree.suite.fonction_js.source');
  });

  it('une étape ne porte qu’une forme ; referencesDe nomme ce que les blocs neufs désignent', () => {
    expect(refusDeLecture(parMessage({ ...email(), ...appel() } as Etape)).message).toContain('exactement une forme');
    const r = referencesDe(parMessage({ ...email(), suite: { ...appel(), suite: fonction({ source: 'now' }) } } as Etape));
    expect(r.boites).toEqual([BOITE]);
    expect(r.modelesEmail).toEqual([MODELE]);
    expect(r.appels).toEqual([APPEL]);
    // « now » n'est pas un champ : il ne se lit pas dans l'espace.
    expect(r.champs.sort()).toEqual(['email', 'reponse_api', 'statut']);
  });
});

describe('compilerRecette : les blocs neufs, posés comme la console les pose et joués par le moteur', () => {
  it('l’E-mail : la boîte, le modèle, les destinataires en liste ; le moteur l’envoie et continue', () => {
    const g = compile(parMessage({ ...email(), suite: humain } as Etape));
    const e = bloc(g, 'email');
    expect(e.data).toEqual({ emailAccountId: BOITE, templateId: MODELE, to: [{ kind: 'field', field: 'email' }, { kind: 'literal', value: 'ventes@boutique.fr' }] });
    expect(actionOf(e)).toEqual({ kind: 'sendEmail', emailAccountId: BOITE, templateId: MODELE, to: [{ kind: 'field', field: 'email' }, { kind: 'literal', value: 'ventes@boutique.fr' }] });
    expect(nextNode(g, e.id)).toBe(bloc(g, 'inbox').id);
    expect(walk(g, g.nodes[0]!.id).rest.status).toBe('inbox');
  });

  it('l’Appel API : l’appel désigné et son libellé recopié, le champ s’il est donné ; sans lui, l’appel pousse', () => {
    const g = compile(parMessage(appel()));
    expect(bloc(g, 'http').data).toEqual({ requestId: APPEL, requeteLabel: 'Chercher une commande', champCible: 'reponse_api' });
    expect(actionOf(bloc(g, 'http'))).toEqual({ kind: 'appelHttp', requestId: APPEL, champCible: 'reponse_api' });
    const pousse = bloc(compile(parMessage({ appel_api: { appel_id: AUTRE_APPEL } })), 'http');
    expect(pousse.data).toEqual({ requestId: AUTRE_APPEL, requeteLabel: 'Poser une étiquette' });
    expect(actionOf(pousse)).toEqual({ kind: 'appelHttp', requestId: AUTRE_APPEL, champCible: '' });
  });

  it('🔴 la Fonction JS : son code dans `js`, jamais dans `code` (le code public du bloc) ; « now » pour source', () => {
    const g = compile(parMessage(fonction()));
    const j = bloc(g, 'js');
    expect(j.data).toEqual({ js: 'return JSON.parse(valeur).statut;', champSource: 'reponse_api', champCible: 'statut' });
    expect(actionOf(j)).toEqual({ kind: 'fonctionJs', code: 'return JSON.parse(valeur).statut;', champSource: 'reponse_api', champCible: 'statut' });
    expect(bloc(compile(parMessage(fonction({ source: 'now', champ: 'date_iso' }))), 'js').data).toMatchObject({ champSource: 'now' });
    // Le graphe compilé passe la lecture du graphe, codes publics comptés.
    expect(parseGraph(g)).not.toBeNull();
  });

  it('les refus, à leur chemin', () => {
    expect(refusDe(parMessage(email({ boite: INCONNU })))).toMatchObject({ code: 'unsendable_target', chemin: 'entree.suite.email.boite' });
    expect(refusDe(parMessage(email({ modele: INCONNU })))).toMatchObject({ code: 'unsendable_target', chemin: 'entree.suite.email.modele' });
    expect(refusDe(parMessage(email({ destinataires: [{ champ: 'inconnu' }] })))).toMatchObject({ code: 'field_unknown', chemin: 'entree.suite.email.destinataires[0].champ' });
    for (const champ of ['name', 'wa_id']) {
      expect(refusDe(parMessage(email({ destinataires: [{ champ }] }))), champ).toMatchObject({ code: 'invalid_body', chemin: 'entree.suite.email.destinataires[0].champ' });
    }
    expect(refusDe(parMessage(appel({ appel_id: INCONNU })))).toMatchObject({ code: 'unsendable_target', chemin: 'entree.suite.appel_api.appel_id' });
    expect(refusDe(parMessage(appel({ champ: 'inconnu' })))).toMatchObject({ code: 'field_unknown', chemin: 'entree.suite.appel_api.champ' });
    expect(refusDe(parMessage(fonction({ source: 'inconnu' })))).toMatchObject({ code: 'field_unknown', chemin: 'entree.suite.fonction_js.source' });
    expect(refusDe(parMessage(fonction({ champ: 'now' })))).toMatchObject({ code: 'field_unknown', chemin: 'entree.suite.fonction_js.champ' });
  });
});

describe('un scénario de la console qui porte les blocs neufs', () => {
  const U = (i: number): string => `${String(i).padStart(8, '0')}-aaaa-4bbb-8ccc-eeeeeeeeeeee`;
  const console7g8 = (): WorkflowGraph => ({
    nodes: [
      { id: U(1), type: 'quick_message', position: { x: 0, y: 0 }, data: { body: 'Bonjour', quickReplies: [] } },
      // Le libellé de l'appel recopié par le sélecteur, et un champ cible vide : « ne rien ranger ».
      { id: U(2), type: 'http', position: { x: 10, y: 10 }, data: { requestId: AUTRE_APPEL, requeteLabel: 'Ancien libellé', champCible: '' } },
      { id: U(3), type: 'http', position: { x: 20, y: 20 }, data: { requestId: APPEL, requeteLabel: 'Chercher une commande', champCible: 'reponse_api' } },
      // Une Fonction JS d'avant la séparation de `js` et `code` : le JavaScript vit encore dans `code`.
      { id: U(4), type: 'js', position: { x: 30, y: 30 }, data: { code: 'return valeur;', champSource: 'reponse_api', champCible: 'statut' } },
      // L'E-mail d'avant le 2026-08-25 : un destinataire unique, en objet.
      { id: U(5), type: 'email', position: { x: 40, y: 40 }, data: { emailAccountId: BOITE, templateId: MODELE, to: { kind: 'field', field: 'email' } } },
      { id: U(6), type: 'inbox', position: { x: 50, y: 50 }, data: {} },
    ],
    edges: [
      { id: 'xy-1', source: U(1), target: U(2) },
      { id: 'xy-2', source: U(2), target: U(3) },
      { id: 'xy-3', source: U(3), target: U(4) },
      { id: 'xy-4', source: U(4), target: U(5) },
      { id: 'xy-5', source: U(5), target: U(6) },
    ],
  });
  const attendue = (): Etape => parMessage({
    appel_api: { appel_id: AUTRE_APPEL },
    suite: {
      ...appel(),
      suite: { fonction_js: { code: 'return valeur;', source: 'reponse_api', champ: 'statut' }, suite: { email: { boite: BOITE, modele: MODELE, destinataires: [{ champ: 'email' }] }, suite: humain } },
    } as Etape,
  });
  const ids = (x: WorkflowGraph) => x.nodes.map((n) => n.id).sort();

  it('se décrit par la recette', () => {
    expect(decompilerGraphe(console7g8())).toEqual({ ok: true, valeur: attendue() });
  });

  it('sa réécriture garde l’id et la place de chaque bloc, même quand l’appel, la boîte ou le code changent', () => {
    const dessine = console7g8();
    const meme = compile(attendue(), dessine);
    expect(ids(meme)).toEqual(ids(dessine));
    for (const n of meme.nodes) expect(n.position, n.id).toEqual(dessine.nodes.find((d) => d.id === n.id)!.position);
    // Le libellé se recopie de Connecteurs API, le JavaScript passe dans `js`, le destinataire en liste.
    expect(meme.nodes.find((n) => n.id === U(2))!.data).toEqual({ requestId: AUTRE_APPEL, requeteLabel: 'Poser une étiquette' });
    expect(meme.nodes.find((n) => n.id === U(4))!.data).toMatchObject({ js: 'return valeur;', champSource: 'reponse_api', champCible: 'statut' });
    expect(meme.nodes.find((n) => n.id === U(5))!.data).toEqual({ emailAccountId: BOITE, templateId: MODELE, to: [{ kind: 'field', field: 'email' }] });
    const changee = JSON.parse(JSON.stringify(attendue()).replace(AUTRE_APPEL, APPEL).replace(`"boite":"${BOITE}"`, `"boite":"${AUTRE_BOITE}"`).replace('return valeur;', 'return valeur.trim();')) as Etape;
    expect(ids(compile(changee, dessine))).toEqual(ids(dessine));
  });

  it('ce que la recette ne dit pas de ces blocs reste à la console', () => {
    const avec = (id: string, data: Record<string, unknown>): WorkflowGraph => {
      const g = console7g8();
      return { ...g, nodes: g.nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...data } } : n)) };
    };
    const indescriptible = (g: WorkflowGraph, raison: string) =>
      expect(decompilerGraphe(g)).toMatchObject({ ok: false, code: 'scenario_not_describable', message: expect.stringContaining(raison) });
    indescriptible(avec(U(5), { emailAccountId: '' }), 'sans boîte d’envoi ou sans modèle');
    indescriptible(avec(U(5), { templateId: ' ' }), 'sans boîte d’envoi ou sans modèle');
    // Un destinataire que le moteur écarte : la recompiler l'effacerait.
    indescriptible(avec(U(5), { to: [{ kind: 'field', field: 'email' }, { kind: 'literal', value: '' }] }), 'destinataire d’e-mail incomplet');
    indescriptible(avec(U(5), { to: [1, 2, 3, 4].map((i) => ({ kind: 'literal', value: `a${i}@b.fr` })) }), 'au-delà de trois');
    indescriptible(avec(U(5), { to: [{ kind: 'literal', value: 'pas-une-adresse' }] }), 'un réglage que la recette refuse');
    indescriptible(avec(U(3), { requestId: '' }), 'sans appel choisi');
    indescriptible(avec(U(4), { champCible: '' }), 'fonction JS sans code');
    indescriptible(avec(U(4), { code: '', js: '   ' }), 'fonction JS sans code');
    const g = console7g8();
    indescriptible({ ...g, edges: g.edges.map((e) => (e.id === 'xy-3' ? { ...e, sourceHandle: 'echec' } : e)) }, 'sortie d’appel API inconnue');
    indescriptible({ ...g, edges: g.edges.map((e) => (e.id === 'xy-4' ? { ...e, sourceHandle: 'echec' } : e)) }, 'sortie de fonction JS inconnue');
    indescriptible({ ...g, edges: g.edges.map((e) => (e.id === 'xy-5' ? { ...e, sourceHandle: 'echec' } : e)) }, 'sortie d’e-mail inconnue');
  });
});

describe('🔴 l’appariement de la 7g-7 tient avec les blocs neufs', () => {
  it('un Appel API ou un E-mail inséré au-dessus d’une Attente la déplace sans lui faire perdre ses contacts', () => {
    const attente: Etape = { attente: { valeur: 1, unite: 'days' }, suite: humain };
    const avant = compile(parMessage(attente));
    const w = bloc(avant, 'wait');
    for (const insere of [appel(), email(), fonction()]) {
      const apres = compile(parMessage({ ...insere, suite: attente } as Etape), avant);
      // Le contact endormi se réveille sur la même Attente, qui mène toujours à l'équipe.
      expect(nextNode(apres, w.id), Object.keys(insere)[0]).toBe(bloc(apres, 'inbox').id);
      expect(new Set(apres.nodes.map((n) => n.id)).size).toBe(apres.nodes.length);
    }
  });
});
