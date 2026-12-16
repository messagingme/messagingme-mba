import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { OUTILS } from '../src/mcp/outils';
import { outilsDesTextesConsole } from '../src/csm/console/outils';
import {
  CIBLES_DES_ECRITURES, cibleDeLEcriture, ECRITURES_SANS_CIBLE, ESSAI_DANS_LA_CONSOLE, GESTES_DES_ECRITURES, gesteDeLEcriture,
} from '../src/csm/console/cibles';
import { estUnGeste, lieLAppel, OBJETS_CSM, TESTID_CSM, TESTID_DES_REPERES, zoneCsm } from '../web/lib/partage/cibles-console';
import { ECRANS_CONSOLE } from '../web/lib/partage/ecrans-console';
import { essayerAppel, type AgentRequetesRouteDeps } from '../src/http/agent-requetes';

/**
 * CHAQUE ACTION DU CSM MONTRÉE LÀ OÙ ELLE SE FAIT (lot 4, livraison 4.4 c ; Julien à l'essai 369 : « quand l'agent fait
 * quelque chose, il doit ouvrir l'écran où ça se fait et highlighter le plus possible »). Ce fichier tient la règle
 * outil par outil : une écriture du CSM de la console a sa cible ou une exclusion motivée ; chaque élément visé est porté
 * par la console, par la même fonction que la table ; chaque écran ouvert existe ; un identifiant qui n'est pas un uuid
 * n'entre jamais dans un sélecteur.
 */

const WEB = join(__dirname, '..', 'web');
function sources(dossier: string): string[] {
  return readdirSync(dossier).flatMap((e) => {
    const p = join(dossier, e);
    if (statSync(p).isDirectory()) return sources(p);
    return /\.tsx?$/.test(e) && !/\.(test|spec)\.ts$/.test(e) ? [p] : [];
  });
}
const CODE = ['app', 'components'].flatMap((d) => sources(join(WEB, d))).map((f) => readFileSync(f, 'utf8')).join('\n');
const page = (chemin: string): string => `web/app${chemin.split(/[?#]/)[0]}/page.tsx`;

const ID = '0f8c2a4e-1b3d-4c5e-8f9a-0b1c2d3e4f5a';
const OUI = '7d1e9b2c-3a4f-4b5c-9d6e-1f2a3b4c5d6e';

/**
 * Ce qu'une cible a le droit de viser : une entrée de `TESTID_CSM` (une valeur, ou ce qu'une fonction construit, ses
 * paramètres remplacés par une clé sûre) ou la zone d'un repère (`csm-reperes.test.ts` vérifie qu'elle existe).
 */
const MOTIFS: RegExp[] = [
  ...Object.values(TESTID_CSM).map((f) => {
    const gabarit = typeof f === 'string' ? f : (f as (...x: string[]) => string)('\u0000', '\u0000');
    return new RegExp(`^${gabarit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\u0000/g, '[A-Za-z0-9_-]+')}$`);
  }),
  ...Object.values(TESTID_DES_REPERES).map((t) => new RegExp(`^${t}$`)),
];
const visable = (testid: string): boolean => MOTIFS.some((m) => m.test(testid));

/** Des arguments et un résultat qui portent l'identifiant partout où une écriture le cherche d'ordinaire. */
const ARGS = {
  agent_id: ID, scenario: { id: ID }, conversation_id: ID, automation_id: ID, webhook_id: ID, system_id: ID, call_id: ID,
  form_id: '1234567890', template: { name: 'relance_devis', language: 'fr' }, key: 'code_postal',
};
const VALEUR = {
  id: ID, agent: { id: ID }, systeme: { id: ID }, appel: { sourceId: ID }, contact_id: ID, webhook_id: ID,
  webhook: { id: ID }, formulaire: { id: '1234567890' }, automation: { id: ID }, widget: { code: 'w8k2p' }, key: 'code_postal',
  conversation_id: ID, name: 'relance_devis', language: 'fr',
};

const ECRITURES_DE_LA_CONSOLE = (() => {
  // Les écritures que les textes du CSM lui font faire, par le socle ou par `appeler_outil` (parité des deux CSM, lot 1).
  const console_ = new Set(outilsDesTextesConsole());
  return (OUTILS as ReadonlyArray<{ nom: string; scope?: string }>).filter((o) => console_.has(o.nom) && o.scope === 'mcp:write').map((o) => o.nom).sort();
})();

describe('les cibles des écritures du CSM de la console', () => {
  it('🔴 chaque outil d’écriture du CSM de la console a sa cible, ou une exclusion motivée, et jamais les deux', () => {
    const avecCible = new Set(Object.keys(CIBLES_DES_ECRITURES));
    const sans = new Set(Object.keys(ECRITURES_SANS_CIBLE));
    expect(ECRITURES_DE_LA_CONSOLE.filter((n) => !avecCible.has(n) && !sans.has(n))).toEqual([]);
    expect([...avecCible].filter((n) => sans.has(n))).toEqual([]);
    // Ni outil inconnu, ni lecture : la table ne parle que des écritures que le CSM de la console peut faire.
    const ecritures = new Set(ECRITURES_DE_LA_CONSOLE);
    expect([...avecCible, ...sans].filter((n) => !ecritures.has(n))).toEqual([]);
    for (const [nom, raison] of Object.entries(ECRITURES_SANS_CIBLE)) expect(raison.length, nom).toBeGreaterThan(20);
  });

  it('🔴 chaque cible ouvre un écran qui existe, et vise un élément que la table sait construire', () => {
    for (const nom of Object.keys(CIBLES_DES_ECRITURES)) {
      const c = cibleDeLEcriture(nom, ARGS, VALEUR);
      expect(c, nom).not.toBeNull();
      expect(existsSync(page(c!.chemin)), `${nom} : ${c!.chemin}`).toBe(true);
      if (c!.testid !== null) expect(visable(c!.testid), `${nom} : ${c!.testid}`).toBe(true);
    }
  });

  it('🔴 chaque clé que la table lit dans les arguments existe dans le schéma de son outil (relecture de la 4.4 c)', () => {
    // Un lecteur qui lirait une clé que l'outil ne prend pas ne viserait jamais rien, en silence : `create_template` lisait
    // `name` au premier niveau, l'outil prend `template: { name, language }`.
    const proprietes = new Map((OUTILS as ReadonlyArray<{ nom: string; entree?: { properties?: Record<string, unknown> } }>)
      .map((o) => [o.nom, new Set(Object.keys(o.entree?.properties ?? {}))]));
    const fautes: string[] = [];
    for (const [nom, lecteur] of Object.entries(CIBLES_DES_ECRITURES)) {
      const lues = new Set<string>();
      const args = new Proxy({}, { get: (_c, cle) => { if (typeof cle === 'string') lues.add(cle); return undefined; } });
      lecteur(args as Record<string, unknown>, VALEUR);
      const connues = proprietes.get(nom)!;
      for (const c of lues) if (!connues.has(c)) fautes.push(`${nom} lit ${c}`);
    }
    expect(fautes).toEqual([]);
  });

  it('🔴 chaque `data-testid` de la table est porté par la console, par la même fonction', () => {
    for (const cle of Object.keys(TESTID_CSM)) expect(CODE.includes(`TESTID_CSM.${cle}`), cle).toBe(true);
  });

  it('🔴 un identifiant qui n’est pas un uuid n’entre dans aucun sélecteur : la page seule s’ouvre', () => {
    const piege = '"]<x>';
    const args = Object.fromEntries(Object.keys(ARGS).map((k) => [k, piege]));
    const valeur = {
      id: piege, agent: { id: piege }, systeme: { id: piege }, appel: { sourceId: piege }, contact_id: piege, webhook_id: piege,
      webhook: { id: piege }, formulaire: { id: piege }, automation: { id: piege }, widget: { code: piege }, key: piege,
      conversation_id: piege, go_live: { go_live_id: piege },
    };
    for (const nom of Object.keys(CIBLES_DES_ECRITURES)) {
      const c = cibleDeLEcriture(nom, args, valeur);
      expect(c?.testid ?? '', nom).not.toContain(piege);
      expect(c?.chemin ?? '', nom).not.toContain('<x>');
    }
  });

  it('🔴 une écriture qui a préparé un bouton du oui montre CE bouton, sur sa page, avant tout le reste', () => {
    const oui = { chemin: `/mise-en-ligne?id=${OUI}`, testid: 'mise-en-ligne-bouton' };
    expect(cibleDeLEcriture('update_automation', { automation_id: ID }, { go_live: { go_live_id: OUI } })).toEqual(oui);
    expect(cibleDeLEcriture('set_default_responder', { mode: 'agent' }, { go_live: { go_live_id: OUI } })).toEqual(oui);
    // Sans bouton (l'équipe, l'application : réglées tout de suite), la carte « Qui répond au client ».
    expect(cibleDeLEcriture('set_default_responder', { mode: 'equipe' }, { mode: 'equipe' })).toEqual({ chemin: '/accueil', testid: 'qui-repond' });
    // Un outil hors de la table n'ouvre rien, même s'il rendait un bouton.
    expect(cibleDeLEcriture('get_go_live', {}, { go_live: { go_live_id: OUI } })).toBeNull();
  });

  it('une écriture absente de la table n’ouvre rien', () => {
    expect(cibleDeLEcriture('get_setup_state', ARGS, VALEUR)).toBeNull();
    expect(cibleDeLEcriture('constructor', ARGS, VALEUR)).toBeNull();
  });

  it('l’agent : créé, sa ligne dans la liste ; réglé, l’onglet de ce qui a changé', () => {
    expect(cibleDeLEcriture('create_agent', {}, { agent: { id: ID } })).toEqual({ chemin: '/agents', testid: `agent-ligne-${ID}` });
    // 🔴 La cible nomme son agent : la fiche d'un autre agent ouverte au même onglet n'est pas entourée à sa place.
    expect(cibleDeLEcriture('update_agent', { agent_id: ID, objectif: 'x' }, {})).toEqual({ chemin: `/agents?id=${ID}&tab=objectif`, testid: `agent-contenu-${ID}-objectif` });
    expect(cibleDeLEcriture('update_agent', { agent_id: ID, reglesTransfert: 'x' }, {})?.chemin).toBe(`/agents?id=${ID}&tab=outils`);
    expect(cibleDeLEcriture('import_site', { agent_id: ID }, {})?.testid).toBe(`agent-contenu-${ID}-connaissance`);
    expect(cibleDeLEcriture('activate_agent', { agent_id: ID }, {})?.testid).toBe(`agent-activation-${ID}`);
  });

  it('le scénario se montre dans sa liste, jamais son canevas ouvert d’office ; le modèle, par la forme réelle de l’outil', () => {
    expect(cibleDeLEcriture('update_scenario', { scenario: { id: ID } }, { id: ID })).toEqual({ chemin: '/workflows', testid: `scenario-ligne-${ID}` });
    expect(cibleDeLEcriture('create_template', { template: { name: 'relance', language: 'fr' } }, { name: 'relance', language: 'fr' }))
      .toEqual({ chemin: '/templates', testid: 'modele-ligne-relance-fr' });
    expect(cibleDeLEcriture('control_conversation', { conversation_id: ID }, {})?.testid).toBe(`conversation-entete-${ID}`);
    // Les essais et l'attente du branchement n'ouvrent rien.
    for (const nom of ['test_agent', 'test_connector_call', 'test_connector_system', 'watch_whatsapp_connection']) expect(cibleDeLEcriture(nom, ARGS, VALEUR), nom).toBeNull();
    expect(cibleDeLEcriture('create_agent', {}, {})).toEqual({ chemin: '/agents', testid: null });
  });

  it('🔴 essai 371 : un outil posé ou réglé se montre par SA ligne, jamais l’onglet Outils entier', () => {
    expect(cibleDeLEcriture('attach_connector_call', { agent_id: ID }, { outil: { id: OUI, actif: false } }))
      .toEqual({ chemin: `/agents?id=${ID}&tab=outils`, testid: `outil-ligne-${OUI}` });
    expect(cibleDeLEcriture('add_agent_tool', { agent_id: ID }, { outil: { id: OUI } })?.testid).toBe(`outil-ligne-${OUI}`);
    expect(cibleDeLEcriture('update_agent_tool', { agent_id: ID, tool_id: OUI }, {})?.testid).toBe(`outil-ligne-${OUI}`);
    // Sans identifiant d'outil lisible, l'onglet, comme avant ; sans agent, la liste.
    expect(cibleDeLEcriture('add_agent_tool', { agent_id: ID }, {})?.testid).toBe(`agent-contenu-${ID}-outils`);
    expect(cibleDeLEcriture('attach_connector_call', {}, { outil: { id: OUI } })).toEqual({ chemin: '/agents', testid: null });
  });
});

describe('les objets que le CSM nomme dans son texte', () => {
  it('🔴 chaque type ouvre un écran qui existe et vise un élément que la console porte', () => {
    for (const [type, o] of Object.entries(OBJETS_CSM)) {
      const c = o.cible(ID);
      expect(existsSync(page(c.chemin)), type).toBe(true);
      expect(c.testid === null || visable(c.testid), type).toBe(true);
      expect(o.quoi.length, type).toBeGreaterThan(10);
    }
  });

  it('un lien d’objet se lit entier, et rien d’autre : type connu, uuid seul', () => {
    expect(zoneCsm(`objet:agent:${ID}`)).toEqual({ chemin: '/agents', testid: `agent-ligne-${ID}`, objet: true });
    expect(zoneCsm('objet:agent:pas-un-uuid')).toBeUndefined();
    expect(zoneCsm(`objet:inconnu:${ID}`)).toBeUndefined();
    expect(zoneCsm(`objet:constructor:${ID}`)).toBeUndefined();
    expect(zoneCsm('choisir_repondeur')).toEqual({ chemin: '/accueil', testid: 'qui-repond', objet: false });
    // 4.4 e : un endroit du cadre d'un système, son cadre déplié (Julien : « pointe vers un endroit du cadre »).
    expect(zoneCsm(`objet:connecteur_cle:${ID}`)).toEqual({ chemin: `/connecteurs?source=${ID}`, testid: `source-secret-${ID}`, objet: true });
    expect(zoneCsm(`objet:connecteur_adresse:${ID}`)?.testid).toBe(`connecteur-adresse-${ID}`);
    expect(zoneCsm(`objet:connecteur_authentification:${ID}`)?.testid).toBe(`connecteur-authentification-${ID}`);
    expect(zoneCsm(`objet:connecteur_activer:${ID}`)?.testid).toBe(`source-statut-${ID}`);
    expect(zoneCsm(`objet:connecteur:${ID}`)?.chemin).toBe(`/connecteurs?source=${ID}`);
    expect(zoneCsm(`objet:connecteur_cle_enregistrer:${ID}`)?.testid).toBe(`connecteur-cle-enregistrer-${ID}`);
    // Un appel : la bibliothèque déplie son système et l'ouvre en édition (`?appel=`), son « Essayer » et ses valeurs d'essai.
    expect(zoneCsm(`objet:appel:${ID}`)).toEqual({ chemin: `/connecteurs?appel=${ID}`, testid: `requete-${ID}`, objet: true });
    expect(zoneCsm(`objet:appel_essayer:${ID}`)?.testid).toBe(`appel-essayer-${ID}`);
    expect(zoneCsm(`objet:appel_valeurs:${ID}`)?.testid).toBe(`appel-valeurs-${ID}`);
    // Les onglets d'un agent, et un champ de la fiche par sa CLÉ (pas un uuid), jamais par autre chose.
    expect(zoneCsm(`objet:agent_outils:${ID}`)).toEqual({ chemin: `/agents?id=${ID}&tab=outils`, testid: `agent-contenu-${ID}-outils`, objet: true });
    expect(zoneCsm('objet:champ:delai_de_demarrage')).toEqual({ chemin: '/fields', testid: 'champ-ligne-delai_de_demarrage', objet: true });
    expect(zoneCsm('objet:agent:delai_de_demarrage')).toBeUndefined();
    expect(zoneCsm('objet:champ:_cache')).toBeUndefined();
  });

  it('🔴 essai 371 : un écran par son entrée du menu, sur sa vue ; une clé que la carte n’a pas ne vise rien', () => {
    expect(zoneCsm('objet:ecran:connecteurs')).toEqual({ chemin: '/connecteurs', testid: 'nav-entree-connecteurs', objet: false });
    expect(zoneCsm('objet:ecran:api-docs')?.chemin).toBe('/developers/api');
    expect(zoneCsm('objet:ecran:inventee')).toBeUndefined();
    expect(zoneCsm(`objet:ecran:${ID}`)).toBeUndefined();
    expect(estUnGeste('objet:ecran:connecteurs')).toBe(false);
    // Chaque écran de la carte s'ouvre sur une page qui existe.
    for (const cle of Object.keys(ECRANS_CONSOLE)) {
      const z = zoneCsm(`objet:ecran:${cle}`);
      expect(z, cle).toBeDefined();
      expect(existsSync(page(z!.chemin!)), `${cle} : ${z!.chemin}`).toBe(true);
    }
  });

  it('🔴 essai 371 : UN outil d’agent par sa ligne et son bouton « Activer », nommé par l’agent PUIS l’outil', () => {
    expect(zoneCsm(`objet:agent_outil_activer:${ID}_${OUI}`))
      .toEqual({ chemin: `/agents?id=${ID}&tab=outils`, testid: `outil-activer-${OUI}`, objet: true });
    expect(zoneCsm(`objet:agent_outil:${ID}_${OUI}`)?.testid).toBe(`outil-ligne-${OUI}`);
    expect(estUnGeste(`objet:agent_outil_activer:${ID}_${OUI}`)).toBe(true);
    expect(estUnGeste(`objet:agent_outil:${ID}_${OUI}`)).toBe(false);
    // Rien d'autre que deux uuid : un seul, trois, ou un morceau illisible ne visent rien.
    expect(zoneCsm(`objet:agent_outil:${ID}`)).toBeUndefined();
    expect(zoneCsm(`objet:agent_outil:${ID}_${OUI}_${ID}`)).toBeUndefined();
    expect(zoneCsm(`objet:agent_outil_activer:${ID}_pas-un-uuid`)).toBeUndefined();
  });
});

describe('4.4 f : le geste qu’une écriture laisse à la personne, et les liens qui le désignent', () => {
  /** Les clés des liens d'un texte du CSM, telles que le panneau les lit (`repere:` retiré). */
  const liensDe = (texte: string): string[] =>
    [...texte.matchAll(/\]\((objet:[a-z_]+:[A-Za-z0-9_-]+|repere:[a-z_]+)\)/g)].map((m) => m[1]!.replace(/^repere:/, ''));
  /** Pour chaque outil qui déclare un geste : des arguments, un résultat et un refus qui le font naître. */
  const NAISSANCES: Record<string, [Record<string, unknown>, unknown, string | null]> = {
    create_connector_system: [{}, { systeme: { id: ID }, cle: { a_coller: true } }, null],
    update_connector_system: [{ system_id: ID }, { systeme: { id: ID }, cle: { a_coller: true } }, null],
    create_connector_call: [{}, { appel: { id: ID, methode: 'POST' } }, null],
    test_connector_call: [{ call_id: ID }, undefined, `un appel POST, qui écrit chez le client, ${ESSAI_DANS_LA_CONSOLE}`],
    // Essai 371 : un outil rattaché inactif laisse son « Activer » à la personne.
    add_agent_tool: [{ agent_id: ID }, { outil: { id: OUI, actif: false } }, null],
    attach_connector_call: [{ agent_id: ID }, { outil: { id: OUI, actif: false } }, null],
  };

  it('🔴 chaque geste déclaré vient d’un outil de la console, et chacun de ses liens est un geste que la console porte', () => {
    expect(Object.keys(GESTES_DES_ECRITURES).sort()).toEqual(Object.keys(NAISSANCES).sort());
    for (const [outil, [args, valeur, refus]] of Object.entries(NAISSANCES)) {
      expect(outilsDesTextesConsole(), outil).toContain(outil);
      const geste = gesteDeLEcriture(outil, args, valeur, refus);
      expect(geste, outil).not.toBeNull();
      const liens = liensDe(geste!);
      expect(liens.length, outil).toBeGreaterThan(0);
      for (const l of liens) {
        const z = zoneCsm(l);
        expect(z, `${outil} : ${l}`).toBeDefined();
        expect(visable(z!.testid), `${outil} : ${l}`).toBe(true);
        expect(estUnGeste(l), `${outil} : ${l}`).toBe(true);
      }
    }
  });

  it('🔴 chaque clé que le geste lit dans les arguments existe dans le schéma de son outil', () => {
    const proprietes = new Map((OUTILS as ReadonlyArray<{ nom: string; entree?: { properties?: Record<string, unknown> } }>)
      .map((o) => [o.nom, new Set(Object.keys(o.entree?.properties ?? {}))]));
    const fautes: string[] = [];
    for (const [nom, lecteur] of Object.entries(GESTES_DES_ECRITURES)) {
      const lues = new Set<string>();
      const args = new Proxy({}, { get: (_c, cle) => { if (typeof cle === 'string') lues.add(cle); return undefined; } });
      const [, valeur, refus] = NAISSANCES[nom]!;
      lecteur(args as Record<string, unknown>, valeur, refus);
      for (const c of lues) if (!proprietes.get(nom)!.has(c)) fautes.push(`${nom} lit ${c}`);
    }
    expect(fautes).toEqual([]);
  });

  it('aucun geste quand rien ne reste à faire : une clé déjà là, un autre refus, un identifiant illisible', () => {
    expect(gesteDeLEcriture('create_connector_system', {}, { systeme: { id: ID }, cle: { a_coller: false } }, null)).toBeNull();
    expect(gesteDeLEcriture('create_connector_system', {}, { systeme: { id: ID }, cle: { a_coller: true } }, 'refusé')).toBeNull();
    expect(gesteDeLEcriture('test_connector_call', { call_id: ID }, undefined, 'appel introuvable')).toBeNull();
    expect(gesteDeLEcriture('test_connector_call', { call_id: ID }, undefined, null)).toBeNull();
    expect(gesteDeLEcriture('create_connector_call', {}, { appel: { id: 'pas-un-uuid', methode: 'POST' } }, null)).toBeNull();
    expect(gesteDeLEcriture('get_setup_state', {}, {}, null)).toBeNull();
    // Un appel qui ne fait que lire : le CSM peut l'essayer lui-même.
    expect(gesteDeLEcriture('create_connector_call', {}, { appel: { id: ID, methode: 'GET' } }, null)).toMatch(/faites-le vous-même/);
    // Essai 371 : un outil déjà actif, un agent illisible, un refus : aucun « Activer » à faire.
    expect(gesteDeLEcriture('add_agent_tool', { agent_id: ID }, { outil: { id: OUI, actif: true } }, null)).toBeNull();
    expect(gesteDeLEcriture('attach_connector_call', { agent_id: 'pas-un-uuid' }, { outil: { id: OUI } }, null)).toBeNull();
    expect(gesteDeLEcriture('attach_connector_call', { agent_id: ID }, { outil: { id: OUI } }, 'refusé')).toBeNull();
    expect(gesteDeLEcriture('attach_connector_call', { agent_id: ID }, { outil: { id: OUI, actif: false } }, null))
      .toContain(`[« Activer »](objet:agent_outil_activer:${ID}_${OUI})`);
  });

  it('🔴 le refus d’essayer depuis Claude un appel qui écrit porte la phrase que le geste reconnaît', async () => {
    const deps = { requetes: { parId: async () => ({ id: ID, methode: 'POST' }) } } as unknown as AgentRequetesRouteDeps;
    const r = await essayerAppel(deps, OUI, ID, {}, { lectureSeule: true });
    expect(r.ok).toBe(false);
    expect(r.ok ? '' : r.erreur).toContain(ESSAI_DANS_LA_CONSOLE);
  });

  it('un geste se distingue d’une simple mention ; un appel lié se reconnaît à son identifiant exact', () => {
    expect(estUnGeste('choisir_repondeur')).toBe(true);
    expect(estUnGeste(`objet:appel_essayer:${ID}`)).toBe(true);
    expect(estUnGeste(`objet:connecteur_cle:${ID}`)).toBe(true);
    expect(estUnGeste(`objet:agent:${ID}`)).toBe(false);
    expect(estUnGeste(`objet:appel:${ID}`)).toBe(false);
    expect(lieLAppel(`Cliquez [« Essayer »](objet:appel_essayer:${ID}).`, ID)).toBe(true);
    expect(lieLAppel(`Voici [l’appel](objet:appel:${ID}).`, ID)).toBe(true);
    expect(lieLAppel(`Puis [« Enregistrer »](objet:appel_enregistrer:${ID}).`, ID)).toBe(true);
    expect(lieLAppel(`Voici [l’appel](objet:appel:${ID}).`, OUI)).toBe(false);
    expect(lieLAppel(`[le système](objet:connecteur:${ID})`, ID)).toBe(false);
    expect(lieLAppel(`[x](objet:appel:${ID})`, 'pas-un-uuid')).toBe(false);
    expect(zoneCsm(`objet:appel_enregistrer:${ID}`)).toEqual({ chemin: `/connecteurs?appel=${ID}`, testid: `appel-enregistrer-${ID}`, objet: true });
  });
});

