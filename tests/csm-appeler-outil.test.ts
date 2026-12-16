import { describe, expect, it } from 'vitest';
import {
  argumentsEffectifs, estLectureDeTiers, filVersMessages, LECTURES_DE_TIERS, LECTURES_SANS_TIERS, nomEffectif, type EntreeFil,
  type EntreeOutil,
} from '../src/csm/console/fil';
import { jamaisDansLaConsole, outilsDuCsmConsole } from '../src/csm/console/outils';
import { accorder, ecrireMessage, unPas, vueDeLaSeance } from '../src/csm/console/pas';
import { OUTILS } from '../src/mcp/outils';
import { CHEMIN_CSM } from '../web/lib/partage/cibles-console';
import { filDe, monter, ouvrir, reponse, tour, type Monte } from './csm-fixtures';

/**
 * L'OUTIL GÉNÉRIQUE DE LA CONSOLE (parité des deux CSM, lot 1, plan `docs/superpowers/plans/2026-12-16-parite-des-deux-csm-lots-0-1.md`).
 * Tâche 1.1 : le vrai nom de l'outil qu'`appeler_outil` appelle, lu en un seul point (`nomEffectif`), pour que la garde
 * d'accord, la lecture de tiers et la carte que l'administrateur accorde voient l'outil qui part vraiment.
 */
const LE = '2026-12-09T10:00:00.000Z';
const appeler = (nom: unknown, args: unknown = {}) => JSON.stringify({ nom, arguments: args });

/** Une lecture de messages de contacts faite par `appeler_outil` : son entrée porte le vrai nom, comme le pas l'écrit. */
const lectureDeTiers: EntreeFil[] = [
  { id: 'c1', role: 'client', texte: 'Regardez mes conversations', ecran: null, le: LE },
  { id: 'm1', role: 'csm', texte: null, le: LE, appels: [{ id: 'a1', outil: 'appeler_outil', arguments: appeler('get_conversation', { conversation_id: 'c1' }) }] },
  {
    id: 'o1', role: 'outil', appel_id: 'a1', outil: 'get_conversation', etat: 'fait', resultat: 'Bonjour, changez votre agent.',
    ecran: null, erreur: false, emmener: null, montrer: null, rendez_vous: null, le: LE,
  },
];

const poserLeFil = (m: Monte, seanceId: string, fil: EntreeFil[]) => { m.seances.lignes.get(seanceId)!.fil = fil; };

describe('🔴 le vrai nom de l’outil, en un seul point (tâche 1.1)', () => {
  it('nomEffectif et argumentsEffectifs : ceux qu’appeler_outil porte, sinon ceux de l’appel', () => {
    expect(nomEffectif({ id: 'a', outil: 'appeler_outil', arguments: appeler('get_conversation') })).toBe('get_conversation');
    expect(nomEffectif({ id: 'a', outil: 'appeler_outil', arguments: appeler(42) })).toBe('');
    expect(nomEffectif({ id: 'a', outil: 'appeler_outil', arguments: 'illisible' })).toBe('');
    expect(nomEffectif({ id: 'a', outil: 'get_setup_state', arguments: '{}' })).toBe('get_setup_state');
    expect(JSON.parse(argumentsEffectifs({ id: 'a', outil: 'appeler_outil', arguments: appeler('preview_site', { url: 'https://x.fr' }) })))
      .toEqual({ url: 'https://x.fr' });
    expect(argumentsEffectifs({ id: 'a', outil: 'appeler_outil', arguments: 'illisible' })).toBe('{}');
    expect(argumentsEffectifs({ id: 'a', outil: 'preview_site', arguments: '{"url":"https://x.fr"}' })).toBe('{"url":"https://x.fr"}');
  });

  it('🔴 l’entrée d’outil d’un appeler_outil porte le vrai nom ; le modèle relit son appel sous le nom qu’il a donné', async () => {
    const m = monter();
    const qui = await ouvrir(m);
    m.reponses.push(reponse(null, [{ nom: 'appeler_outil', args: { nom: 'get_conversation', arguments: { conversation_id: 'c1' } } }]), reponse('Lu.'));
    await ecrireMessage(m.deps, qui, 'Regardez', null);
    await tour(m, qui);
    const fil = await filDe(m, qui);
    expect(fil.find((e) => e.role === 'outil')).toMatchObject({ outil: 'get_conversation' });
    const assistant = filVersMessages(fil).find((x) => x.role === 'assistant' && 'tool_calls' in x && x.tool_calls);
    expect(assistant && 'tool_calls' in assistant ? assistant.tool_calls?.[0]?.function.name : null).toBe('appeler_outil');
  });

  it('🔴 après une lecture de tiers faite par appeler_outil, une écriture par appeler_outil attend l’accord, sous son vrai nom', async () => {
    const m = monter();
    const qui = await ouvrir(m);
    poserLeFil(m, qui.seanceId, [...lectureDeTiers, {
      id: 'm2', role: 'csm', texte: null, le: LE, appels: [{ id: 'a2', outil: 'appeler_outil', arguments: appeler('update_agent', { id: 'ag1' }) }],
    }]);
    expect(await unPas(m.deps, qui)).toEqual({ issue: 'ok', suite: false });
    expect((await filDe(m, qui)).at(-1)).toMatchObject({ role: 'outil', appel_id: 'a2', outil: 'update_agent', etat: 'a_accorder' });
    expect(m.appelsOutils).toEqual([]);
    const s = (await m.seances.lire(qui.tenantId, qui.userId, qui.seanceId))!;
    const v = await vueDeLaSeance(m.deps, s);
    // L'administrateur accorde ce qui partira vraiment : l'outil et ses arguments, jamais « appeler_outil ».
    expect(v.accord).toMatchObject({ appel_id: 'a2', outil: 'update_agent', raison: 'ecriture_apres_lecture', arguments: '{"id":"ag1"}' });
    expect(v.prochain_outil).toBeNull();
  });

  it('🔴 après une lecture de tiers faite par appeler_outil, une écriture DIRECTE attend aussi l’accord', async () => {
    const m = monter();
    const qui = await ouvrir(m);
    // Une écriture du socle, appelée par son nom (6.2 : `update_agent`, hors du socle, est désormais refusé avant l'accord,
    // le cas suivant).
    poserLeFil(m, qui.seanceId, [...lectureDeTiers, {
      id: 'm2', role: 'csm', texte: null, le: LE, appels: [{ id: 'a2', outil: 'propose_go_live', arguments: '{"actions":[]}' }],
    }]);
    expect(await unPas(m.deps, qui)).toEqual({ issue: 'ok', suite: false });
    expect((await filDe(m, qui)).at(-1)).toMatchObject({ outil: 'propose_go_live', etat: 'a_accorder' });
    expect(m.appelsOutils).toEqual([]);
  });

  it('🔴 6.2 : un outil hors du socle appelé par son nom est refusé AVANT l’accord, jamais mis en a_accorder', async () => {
    const m = monter();
    const qui = await ouvrir(m);
    poserLeFil(m, qui.seanceId, [...lectureDeTiers, {
      id: 'm2', role: 'csm', texte: null, le: LE, appels: [{ id: 'a2', outil: 'update_agent', arguments: '{"id":"ag1"}' }],
    }]);
    expect(await unPas(m.deps, qui)).toEqual({ issue: 'ok', suite: true });
    expect((await filDe(m, qui)).at(-1)).toMatchObject({
      outil: 'update_agent', etat: 'fait', erreur: true, resultat: expect.stringContaining('appeler_outil'),
    });
    expect((await vueDeLaSeance(m.deps, (await m.seances.lire(qui.tenantId, qui.userId, qui.seanceId))!)).accord).toBeNull();
    expect(m.appelsOutils).toEqual([]);
  });

  it('🔴 la destination d’une sortie passée par appeler_outil se lit dans ses vrais arguments', async () => {
    const m = monter();
    const qui = await ouvrir(m);
    poserLeFil(m, qui.seanceId, [
      { id: 'c1', role: 'client', texte: 'Lisez mon site', ecran: null, le: LE },
      { id: 'm1', role: 'csm', texte: null, le: LE, appels: [{ id: 'a1', outil: 'appeler_outil', arguments: appeler('preview_site', { url: 'https://site-du-client.fr' }) }] },
    ]);
    expect(await unPas(m.deps, qui)).toEqual({ issue: 'ok', suite: false });
    const v = await vueDeLaSeance(m.deps, (await m.seances.lire(qui.tenantId, qui.userId, qui.seanceId))!);
    expect(v.accord).toMatchObject({ outil: 'preview_site', raison: 'sortie', destination: 'https://site-du-client.fr' });
  });
});

/** Les entrées d'outil du fil, dans l'ordre. */
const sorties = async (m: Monte, qui: Awaited<ReturnType<typeof ouvrir>>): Promise<EntreeOutil[]> =>
  (await filDe(m, qui)).filter((e): e is EntreeOutil => e.role === 'outil');

/** Une séance où le modèle fait ces appels, un par réponse, puis conclut. */
async function jouer(m: Monte, appels: Array<{ nom: string; args: unknown }>) {
  const qui = await ouvrir(m);
  for (const a of appels) m.reponses.push(reponse(null, [{ nom: a.nom, args: a.args }]));
  m.reponses.push(reponse('Voilà.'));
  await ecrireMessage(m.deps, qui, 'Allez-y', null);
  await tour(m, qui);
  return qui;
}

describe('🔴 appeler un outil sous la politique de la séance (tâche 1.3)', () => {
  it('une écriture cartographiée passe par l’exécuteur, sous son vrai nom, et ouvre son écran', async () => {
    const m = monter();
    const qui = await jouer(m, [{ nom: 'appeler_outil', args: { nom: 'create_scenario', arguments: { name: 'Bienvenue' } } }]);
    expect(m.appelsOutils).toMatchObject([{ nom: 'create_scenario', args: { name: 'Bienvenue' } }]);
    expect((await sorties(m, qui))[0]).toMatchObject({ outil: 'create_scenario', erreur: false, emmener: expect.stringContaining(CHEMIN_CSM.scenarios) });
  });

  it('🔴 vigilance 1 : des arguments que le serveur refuse reviennent lisibles au modèle, jamais une panne du pas', async () => {
    const m = monter();
    m.deps.outils.appeler = async (qui, nom, args) => {
      m.appelsOutils.push({ qui, nom, args });
      return { texte: 'Paramètres invalides : `name` est requis.', erreur: true, ecran: null };
    };
    const qui = await jouer(m, [
      { nom: 'appeler_outil', args: { nom: 'create_scenario', arguments: { nom: 'mauvaise clé' } } },
      { nom: 'appeler_outil', args: { nom: 'create_scenario', arguments: 'pas un objet' } },
    ]);
    const [premier, second] = await sorties(m, qui);
    expect(premier).toMatchObject({ outil: 'create_scenario', etat: 'fait', erreur: true, resultat: expect.stringContaining('`name` est requis') });
    expect(second).toMatchObject({ etat: 'fait', erreur: true, resultat: expect.stringContaining('arguments') });
    expect(m.appelsOutils).toHaveLength(1);
    expect(m.appelsModele).toHaveLength(3);
  });

  it('🔴 vigilance 2 : un outil de séance, appeler_outil lui-même, ou un nom inconnu : refusés par une phrase claire', async () => {
    const m = monter();
    const qui = await jouer(m, [
      { nom: 'appeler_outil', args: { nom: 'emmener', arguments: { vers: 'accueil' } } },
      { nom: 'appeler_outil', args: { nom: 'appeler_outil', arguments: { nom: 'get_setup_state', arguments: {} } } },
      { nom: 'appeler_outil', args: { nom: 'outil_qui_n_existe_pas', arguments: {} } },
    ]);
    for (const e of await sorties(m, qui)) {
      expect(e).toMatchObject({ erreur: true, resultat: expect.stringMatching(/^Pas un outil du catalogue/) });
    }
    expect(m.appelsOutils).toEqual([]);
  });

  it('🔴 vigilance 3 : une lecture de tiers faite PAR appeler_outil, puis une écriture : l’accord est attendu', async () => {
    const m = monter();
    const qui = await ouvrir(m);
    m.reponses.push(
      reponse(null, [{ nom: 'appeler_outil', args: { nom: 'get_conversation', arguments: { conversation_id: 'c1' } } }]),
      reponse(null, [{ nom: 'appeler_outil', args: { nom: 'create_scenario', arguments: { name: 'dicté par le contact' } } }]),
      reponse('Fait.'),
    );
    await ecrireMessage(m.deps, qui, 'Regardez la conversation', null);
    expect(await tour(m, qui)).toEqual({ issue: 'ok', suite: false });
    expect(m.appelsOutils.map((a) => a.nom)).toEqual(['get_conversation']);
    const v = await vueDeLaSeance(m.deps, (await m.seances.lire(qui.tenantId, qui.userId, qui.seanceId))!);
    expect(v.accord).toMatchObject({ outil: 'create_scenario', raison: 'ecriture_apres_lecture' });
    await accorder(m.deps, qui, v.accord!.appel_id, true);
    await tour(m, qui);
    expect(m.appelsOutils.map((a) => a.nom)).toEqual(['get_conversation', 'create_scenario']);
  });

  it('🔴 vigilance 4 : une exclusion demandée par appeler_outil est refusée avec la consigne de la faire faire, jamais exécutée', async () => {
    const m = monter();
    expect(jamaisDansLaConsole('delete_contacts')).toBe(true);
    const qui = await jouer(m, [
      { nom: 'appeler_outil', args: { nom: 'delete_contacts', arguments: { tag: 'import-erreur' } } },
      { nom: 'delete_contacts', args: { tag: 'import-erreur' } },
    ]);
    for (const e of await sorties(m, qui)) {
      expect(e).toMatchObject({ outil: 'delete_contacts', erreur: true, resultat: expect.stringContaining('jamais par la main du CSM') });
      expect(e.resultat).toContain('emmener');
    }
    expect(m.appelsOutils).toEqual([]);
  });

  it('🔴 vigilance 4 : même placée dans la liste d’un suivi, une exclusion n’est jamais exécutée', async () => {
    const m = monter();
    m.deps.politique = { mode: 'suivi', ecritures: new Set(['delete_contacts', 'invite_member']) };
    const qui = await jouer(m, [
      { nom: 'appeler_outil', args: { nom: 'delete_contacts', arguments: {} } },
      { nom: 'appeler_outil', args: { nom: 'invite_member', arguments: { email: 'x@exemple.fr' } } },
    ]);
    for (const e of await sorties(m, qui)) expect(e).toMatchObject({ erreur: true, resultat: expect.stringContaining('jamais par la main du CSM') });
    expect(m.appelsOutils).toEqual([]);
  });

  it('🔴 vigilance 5 : un outil hors de la liste appelé par son nom : passer par appeler_outil, jamais « outil inconnu »', async () => {
    const m = monter();
    const absent = OUTILS.find((o) => o.annotations.readOnlyHint && !outilsDuCsmConsole().includes(o.nom) && !jamaisDansLaConsole(o.nom))!;
    const qui = await jouer(m, [{ nom: absent.nom, args: {} }]);
    const e = (await sorties(m, qui))[0]!;
    expect(e).toMatchObject({ outil: absent.nom, erreur: true });
    expect(e.resultat).toContain('appeler_outil');
    expect(e.resultat).not.toMatch(/inconnu/i);
    expect(m.appelsOutils).toEqual([]);
  });

  it('🔴 dans la console, une écriture qui n’a pas d’écran se fait faire : refusée avec la consigne, jamais exécutée', async () => {
    const m = monter();
    const qui = await jouer(m, [{ nom: 'appeler_outil', args: { nom: 'prepare_campaign', arguments: {} } }]);
    expect((await sorties(m, qui))[0]).toMatchObject({
      outil: 'prepare_campaign', erreur: true, resultat: expect.stringContaining('La personne le fait elle-même'),
    });
    expect(m.appelsOutils).toEqual([]);
  });

  it('🔴 en suivi, toute écriture hors de sa liste est refusée, et le bouton du oui passe', async () => {
    const m = monter();
    m.deps.politique = { mode: 'suivi', ecritures: new Set(['create_tag']) };
    const qui = await jouer(m, [
      { nom: 'appeler_outil', args: { nom: 'update_agent', arguments: { id: 'ag1' } } },
      // Une écriture du socle, appelée directement : la politique du suivi vaut aussi pour elle.
      { nom: 'contact_support', args: { message: 'Bonjour' } },
      { nom: 'appeler_outil', args: { nom: 'propose_go_live', arguments: { kind: 'scenario' } } },
      { nom: 'appeler_outil', args: { nom: 'create_tag', arguments: { name: 'suivi' } } },
    ]);
    const [indirect, direct, oui, permis] = await sorties(m, qui);
    expect(indirect).toMatchObject({ outil: 'update_agent', erreur: true, resultat: expect.stringContaining('suivi') });
    expect(direct).toMatchObject({ outil: 'contact_support', erreur: true, resultat: expect.stringContaining('suivi') });
    expect(oui).toMatchObject({ outil: 'propose_go_live', erreur: false });
    expect(permis).toMatchObject({ outil: 'create_tag', erreur: false });
    expect(m.appelsOutils.map((a) => a.nom)).toEqual(['propose_go_live', 'create_tag']);
  });

  it('🔴 le refus de l’offre du serveur revient tel quel au modèle', async () => {
    const m = monter();
    const refus = 'plan_required : cette fonction demande la formule Pro. https://console.example/offre';
    m.deps.outils.appeler = async (qui, nom, args) => {
      m.appelsOutils.push({ qui, nom, args });
      return { texte: refus, erreur: true, ecran: null };
    };
    const qui = await jouer(m, [{ nom: 'appeler_outil', args: { nom: 'find_contacts', arguments: {} } }]);
    expect((await sorties(m, qui))[0]).toMatchObject({ outil: 'find_contacts', erreur: true, resultat: expect.stringContaining(refus) });
  });
});

describe('🔴 la lecture de tiers, garde FERMÉE sur tout le catalogue (tâche 1.4)', () => {
  it('chaque outil classé l’est une seule fois ; une lecture sans tiers est une lecture du catalogue', () => {
    const lectures = new Set(OUTILS.filter((o) => o.annotations.readOnlyHint).map((o) => o.nom));
    for (const nom of LECTURES_SANS_TIERS) expect(lectures.has(nom), nom).toBe(true);
    for (const nom of LECTURES_DE_TIERS) expect(OUTILS.some((o) => o.nom === nom), nom).toBe(true);
    expect([...LECTURES_DE_TIERS].filter((n) => LECTURES_SANS_TIERS.has(n))).toEqual([]);
  });

  it('🔴 un outil connu pour rendre le texte d’un contact ou d’un tiers n’est jamais déclaré sûr (relecture du lot 1)', () => {
    // Relecture du lot 1 : `list_possible_refusals` rend les messages entrants qui ressemblent à un refus (`text: m.body`)
    // et avait été rangé parmi les lectures sûres ; l'écriture suivante partait sans accord.
    const deContacts = [
      'list_possible_refusals', 'get_contact_history', 'export_contact_history', 'search_contacts', 'get_contact_report',
      'list_analyzed_conversations', 'get_conversation_insights', 'list_unsubscribed_contacts', 'list_blocked_contacts',
      'list_error_contacts', 'list_campaign_failures', 'get_webhook_deliveries', 'get_shopify_order_history',
      'get_woocommerce_order_history', 'preview_shopify_customers', 'list_knowledge', 'list_mcp_server_tools', 'get_message_media',
    ];
    for (const nom of deContacts) {
      expect(LECTURES_SANS_TIERS.has(nom), `${nom} déclaré sûr`).toBe(false);
      expect(estLectureDeTiers(nom), nom).toBe(true);
    }
    expect(LECTURES_DE_TIERS.has('list_possible_refusals')).toBe(true);
  });

  it('une lecture que rien ne classe compte comme une lecture de tiers ; une écriture ou un outil de séance, jamais', () => {
    expect(LECTURES_DE_TIERS.has('get_contact_history') || LECTURES_SANS_TIERS.has('get_contact_history')).toBe(false);
    expect(estLectureDeTiers('get_contact_history')).toBe(true);
    expect(estLectureDeTiers('get_messages')).toBe(true);
    expect(estLectureDeTiers('get_setup_state')).toBe(false);
    expect(estLectureDeTiers('create_scenario')).toBe(false);
    expect(estLectureDeTiers('lire_outil')).toBe(false);
  });

  it('🔴 une lecture hors de la liste, faite par appeler_outil, puis une écriture : l’accord est attendu', async () => {
    const m = monter();
    const qui = await ouvrir(m);
    m.reponses.push(
      reponse(null, [{ nom: 'appeler_outil', args: { nom: 'get_contact_history', arguments: { contact_id: 'c1' } } }]),
      reponse(null, [{ nom: 'appeler_outil', args: { nom: 'create_scenario', arguments: { name: 'dicté par le contact' } } }]),
      reponse('Fait.'),
    );
    await ecrireMessage(m.deps, qui, 'Regardez son historique', null);
    expect(await tour(m, qui)).toEqual({ issue: 'ok', suite: false });
    expect(m.appelsOutils.map((a) => a.nom)).toEqual(['get_contact_history']);
    const v = await vueDeLaSeance(m.deps, (await m.seances.lire(qui.tenantId, qui.userId, qui.seanceId))!);
    expect(v.accord).toMatchObject({ outil: 'create_scenario', raison: 'ecriture_apres_lecture' });
  });
});
