import { describe, expect, it, onTestFinished } from 'vitest';
import { CIBLES_DES_ECRITURES } from '../src/csm/console/cibles';
import { schema } from '../src/config';
import { contexte } from '../src/csm/console/executeur';
import { MAX_PAS_PAR_MESSAGE, TEXTE_CLIENT_MAX, type EntreeFil, type EntreeOutil } from '../src/csm/console/fil';
import {
  accorder, DEBUT_REFUS_DU_SUIVI, ecrireMessage, jugerLAppel, PAS_MAX_MS, TEXTE_ARRET, vueDeLaSeance,
} from '../src/csm/console/pas';
import {
  causeDeLArret, CAUSES_SANS_CORRECTION, defautsACorriger, idDeLaCorrection, lireDefauts, POLITIQUE_DU_SUIVI, premierMessage,
  runCorrectionSweep, SeanceDuSuivi, type ConstatDuJ1, type ConstatReclame, type DefautLu, type DepsCorrection,
  type FinDeCorrection, type MagasinDesCorrections,
} from '../src/csm/suivi/correction';
import type { Defaut } from '../src/csm/suivi/controle';
import { adresseEcran, ECRANS } from '../src/mcp/ecran';
import { OUTILS } from '../src/mcp/outils';
import { appel, filDe, monter, ouvrir, reponse, T, tour, type Monte } from './csm-fixtures';

/**
 * LA CORRECTION DU SUIVI APRÈS SÉANCE (CSM virtuel, lot 6, livraison 6.2 ; plan
 * `docs/superpowers/plans/2026-12-16-csm-lot6-2-correction.md`) : l'ordre des gardes devant l'accord (console et suivi), la
 * politique du suivi, le premier message, la séance en mémoire, et la passe (une correction par constat, chaque cause).
 * Les requêtes : `tests/integration/csm-corrections.integration.test.ts`.
 */

const LE = '2026-12-16T10:00:00.000Z';
const ADMIN = '44444444-4444-4444-8444-444444444444';
const ML = '55555555-5555-4555-8555-555555555555';
const CORRECTION = '66666666-6666-4666-8666-666666666666';
const S1 = '77777777-7777-4777-8777-777777777777';
const S2 = '88888888-8888-4888-8888-888888888888';

const defaut = (id: string, nom: string, quoi = 'bloc « Message » : le modèle bienvenue n’existe plus chez Meta (#132001)'): Defaut => ({
  source: 'envoi', objet: { type: 'scenario', id, nom }, quoi, nombre: 4, reussites: 1, dernierLe: '2026-12-16T09:30:00.000Z',
});

const sorties = (fil: EntreeFil[]): EntreeOutil[] => fil.filter((e): e is EntreeOutil => e.role === 'outil');

describe('🔴 les refus d’avant l’appel passent avant l’accord (décision 2)', () => {
  it('console : après une lecture de tiers, une exclusion est refusée tout de suite, jamais mise en a_accorder', async () => {
    const m = monter();
    const qui = await ouvrir(m);
    m.reponses.push(
      reponse(null, [appel('get_conversation', { conversation_id: 'c1' })]),
      reponse(null, [appel('delete_contacts', { tag: 'import' })]),
      reponse('Je ne peux pas l’effacer moi-même.'),
    );
    await ecrireMessage(m.deps, qui, 'Regardez puis effacez', null);
    expect(await tour(m, qui)).toEqual({ issue: 'ok', suite: false });
    const s = sorties(await filDe(m, qui));
    expect(s.map((e) => [e.outil, e.etat])).toEqual([['get_conversation', 'fait'], ['delete_contacts', 'fait']]);
    expect(s[1]).toMatchObject({ erreur: true, resultat: expect.stringContaining('jamais par la main du CSM') });
    expect((await vueDeLaSeance(m.deps, (await m.seances.lire(qui.tenantId, qui.userId, qui.seanceId))!)).accord).toBeNull();
    expect(m.appelsOutils.map((a) => a.nom)).toEqual(['get_conversation']);
  });

  it('console : après une lecture de tiers, une écriture sans écran se fait faire, sans demander l’accord', async () => {
    // Toutes ont le leur depuis le lot 12 de la parité : une écriture neuve du catalogue y passe, le temps d'avoir le sien.
    const table = CIBLES_DES_ECRITURES as Record<string, unknown>;
    const lecteur = table.set_template_per_recipient_document;
    onTestFinished(() => { table.set_template_per_recipient_document = lecteur; });
    delete table.set_template_per_recipient_document;
    const m = monter();
    const qui = await ouvrir(m);
    m.reponses.push(
      reponse(null, [appel('get_messages', { conversation_id: 'c1' })]),
      reponse(null, [appel('set_template_per_recipient_document', { name: 'facture', language: 'fr' })]),
      reponse('La personne pose le champ.'),
    );
    await ecrireMessage(m.deps, qui, 'Un champ', null);
    expect(await tour(m, qui)).toEqual({ issue: 'ok', suite: false });
    expect(sorties(await filDe(m, qui)).find((e) => e.outil === 'set_template_per_recipient_document'))
      .toMatchObject({ etat: 'fait', erreur: true, resultat: expect.stringContaining('La personne le fait elle-même') });
    expect(m.appelsOutils.map((a) => a.nom)).toEqual(['get_messages']);
  });

  it('console : cartographiée, une campagne préparée après une lecture de tiers (les cliqueurs) attend l’accord de l’administrateur', async () => {
    // Le plan de la cartographie des campagnes : `find_contacts` est une lecture de tiers, et le `prepare_campaign` qui la
    // suit attend l'accord, ce qui est voulu.
    const m = monter();
    const qui = await ouvrir(m);
    m.reponses.push(
      reponse(null, [appel('find_contacts', { clicked_within_days: 30 })]),
      reponse(null, [appel('prepare_campaign', { template_name: 'offre', template_language: 'fr', clicked_within_days: 30 })]),
    );
    await ecrireMessage(m.deps, qui, 'Une campagne aux cliqueurs', null);
    expect(await tour(m, qui)).toEqual({ issue: 'ok', suite: false });
    expect(sorties(await filDe(m, qui)).find((e) => e.outil === 'prepare_campaign')).toMatchObject({ etat: 'a_accorder' });
    expect((await vueDeLaSeance(m.deps, (await m.seances.lire(qui.tenantId, qui.userId, qui.seanceId))!)).accord)
      .toMatchObject({ outil: 'prepare_campaign', raison: 'ecriture_apres_lecture' });
    expect(m.appelsOutils.map((a) => a.nom)).toEqual(['find_contacts']);
  });

  it('🔴 l’appel accordé est jugé de nouveau : une attente laissée par l’ancien ordre (un fil d’avant le déploiement) ne part pas', async () => {
    const m = monter();
    const qui = await ouvrir(m);
    // Le fil d'une séance en base écrit avant la 6.2 : une exclusion mise en a_accorder après une lecture de tiers.
    m.seances.lignes.get(qui.seanceId)!.fil = [
      { id: 'c1', role: 'client', texte: 'Effacez', ecran: null, le: LE },
      { id: 'm1', role: 'csm', texte: null, le: LE, appels: [{ id: 'a1', outil: 'appeler_outil', arguments: JSON.stringify({ nom: 'delete_contacts', arguments: { tag: 'x' } }) }] },
      { id: 'o1', role: 'outil', appel_id: 'a1', outil: 'delete_contacts', etat: 'a_accorder', resultat: null, ecran: null, erreur: false, emmener: null, montrer: null, rendez_vous: null, le: LE },
    ];
    const v = await vueDeLaSeance(m.deps, (await m.seances.lire(qui.tenantId, qui.userId, qui.seanceId))!);
    expect(v.accord?.outil).toBe('delete_contacts');
    await accorder(m.deps, qui, v.accord!.appel_id, true);
    m.reponses.push(reponse('Je ne peux pas.'));
    await tour(m, qui);
    expect(m.appelsOutils).toEqual([]);
    expect(sorties(await filDe(m, qui))[0]).toMatchObject({ outil: 'delete_contacts', etat: 'fait', erreur: true, resultat: expect.stringContaining('jamais par la main du CSM') });
  });

  it('suivi : une sortie est refusée par la politique, jamais mise en a_accorder', async () => {
    const m = monter();
    m.deps.politique = POLITIQUE_DU_SUIVI;
    const qui = await ouvrir(m);
    m.reponses.push(reponse(null, [appel('preview_site', { url: 'https://site.exemple' })]), reponse('Je m’arrête.'));
    await ecrireMessage(m.deps, qui, 'Corrigez', null);
    expect(await tour(m, qui)).toEqual({ issue: 'ok', suite: false });
    expect(sorties(await filDe(m, qui))[0]).toMatchObject({
      outil: 'preview_site', etat: 'fait', erreur: true, resultat: expect.stringMatching(new RegExp(`^${DEBUT_REFUS_DU_SUIVI}`)),
    });
    expect(m.appelsOutils).toEqual([]);
  });
});

describe('🔴 la politique du suivi (décisions 1 et 3)', () => {
  const catalogue = new Set(OUTILS.map((o) => o.nom));
  const juger = (outil: string, args: unknown) => jugerLAppel(
    appel(outil, args).nom === 'appeler_outil'
      ? { id: 'a', outil: 'appeler_outil', arguments: JSON.stringify({ nom: outil, arguments: args }) }
      : { id: 'a', outil, arguments: JSON.stringify(args) },
    POLITIQUE_DU_SUIVI, catalogue,
  );
  const refuse = (outil: string, args: unknown = {}): string => {
    const j = juger(outil, args);
    return j.refus ?? 'accepté';
  };

  it('le suivi n’écrit qu’un brouillon de scénario et le bouton du oui', () => {
    expect([...POLITIQUE_DU_SUIVI.mode === 'suivi' ? POLITIQUE_DU_SUIVI.ecritures : []].sort()).toEqual(['create_scenario', 'update_scenario']);
    expect(juger('create_scenario', { nom: 'Accueil', entree: 'x', brouillon: true })).toMatchObject({ refus: null, nom: 'create_scenario' });
    expect(juger('update_scenario', { scenario: S1, nom: 'Accueil', entree: 'x', empreinte: 'e', brouillon: true })).toMatchObject({ refus: null });
    expect(juger('propose_go_live', { actions: [{ type: 'publier', scenario: S1 }] })).toMatchObject({ refus: null, nom: 'propose_go_live' });
  });

  it('🔴 un scénario sans brouillon, ou un brouillon qui n’est pas le booléen vrai, est refusé', () => {
    for (const b of [undefined, false, 'true', 1, null]) {
      expect(refuse('create_scenario', { nom: 'Accueil', entree: 'x', ...(b === undefined ? {} : { brouillon: b }) }), String(b))
        .toContain(DEBUT_REFUS_DU_SUIVI);
      expect(refuse('update_scenario', { scenario: S1, empreinte: 'e', ...(b === undefined ? {} : { brouillon: b }) }), String(b))
        .toContain('brouillon');
    }
  });

  it('🔴 aucune lecture de tiers, aucune sortie, aucune écriture hors de la liste', () => {
    for (const nom of ['list_conversations', 'get_conversation', 'get_messages', 'get_contact_history', 'list_delivery_errors', 'list_system_errors']) {
      expect(refuse(nom), nom).toContain('tiers');
    }
    for (const nom of ['preview_site', 'import_site', 'test_connector_system', 'test_connector_call']) expect(refuse(nom), nom).toContain(DEBUT_REFUS_DU_SUIVI);
    expect(refuse('preview_meta_agent_faq_import', { url: 'https://exemple.fr/faq' })).toContain('sort vers une adresse');
    // 🔴 Lot 9 : un scénario qui envoie déjà un fichier d'ailleurs se corrige encore, sa recette repart entière.
    const avecFichier = { nom: 'Accueil', brouillon: true, entree: { message: { texte: 'x', fichier: { url: 'https://exemple.fr/a.pdf' } } } };
    expect(refuse('update_scenario', { ...avecFichier, scenario: S1, empreinte: 'e' })).toBe('accepté');
    for (const nom of ['update_agent', 'create_tag', 'contact_support', 'set_default_responder', 'create_template']) {
      expect(refuse(nom), nom).toContain('hors de ce que le suivi écrit');
    }
  });

  it('🔴 les outils de séance qui agissent sur l’écran ou la fiche de la personne sont refusés ; ceux qui lisent passent', () => {
    for (const nom of ['noter_besoin', 'emmener', 'montrer']) expect(refuse(nom), nom).toContain('personne ne regarde');
    expect(juger('chercher_outils', { mots: 'scenario draft' })).toMatchObject({ refus: null });
    expect(juger('lire_outil', { nom: 'update_scenario' })).toMatchObject({ refus: null });
    expect(juger('get_scenario', { scenario: S1 })).toMatchObject({ refus: null });
    expect(juger('get_template_status', {})).toMatchObject({ refus: null });
  });

  it('les refus du catalogue et des exclusions restent les mêmes qu’en console', () => {
    expect(refuse('delete_contacts')).toContain('jamais par la main du CSM');
    expect(jugerLAppel({ id: 'a', outil: 'update_agent', arguments: '{}' }, POLITIQUE_DU_SUIVI, catalogue).refus).toContain('appeler_outil');
    expect(jugerLAppel({ id: 'a', outil: 'get_setup_state', arguments: '[1]' }, POLITIQUE_DU_SUIVI, catalogue).refus).toContain('Arguments illisibles');
  });
});

describe('le premier message du suivi (décision 7)', () => {
  const lus = (d: Defaut[]): DefautLu[] => lireDefauts(d)!;

  it('dit les règles, puis les défauts encadrés comme une donnée, avec l’objet et son identifiant', () => {
    const t = premierMessage({ jalon: 'j1', miseEnLigneId: ML }, lus([defaut(S1, 'Accueil')]));
    expect(t).toContain('Personne ne lit cette séance');
    expect(t).toContain('Ne posez aucune question');
    expect(t).toContain('`brouillon: true`');
    expect(t).toContain('travail en cours de l’administrateur : ne le remplacez pas');
    expect(t).toContain('`propose_go_live`');
    expect(t).toContain(`J+1 de la mise en ligne ${ML}`);
    expect(t).toContain(`le scénario « Accueil » (${S1})`);
    expect(t).toMatch(/<<<RESULTAT_OUTIL[\s\S]*#132001[\s\S]*FIN_RESULTAT_OUTIL>>>/);
    expect(t).not.toMatch(/[\u2013\u2014]/);
  });

  it('🔴 vingt défauts au plus long tiennent dans la borne d’un message, ceux qui ne tiennent pas sont comptés', () => {
    const longs = Array.from({ length: 20 }, (_, i) => defaut(`${i}`.padStart(8, '0') + S1.slice(8), 'N'.repeat(120), 'Q'.repeat(300)));
    const t = premierMessage({ jalon: 'j7', miseEnLigneId: ML }, lus(longs));
    expect(t.length).toBeLessThanOrEqual(TEXTE_CLIENT_MAX);
    expect(t).toContain('J+7');
    expect(t).toMatch(/\(et \d+ autre\(s\) défaut\(s\)/);
    expect(premierMessage({ jalon: 'j1', miseEnLigneId: ML }, lus([defaut(S1, 'Accueil')]))).not.toContain('autre(s) défaut(s)');
  });

  it('des défauts illisibles se disent illisibles, jamais une liste vide', () => {
    expect(lireDefauts([{ source: 'envoi' }])).toBeNull();
    expect(lireDefauts('x')).toBeNull();
    expect(lireDefauts([])).toEqual([]);
  });
});

describe('🔴 une correction par objet (le J+7 corrigé, deux mises en ligne du même objet)', () => {
  const d = lireDefauts([defaut(S1, 'Accueil'), defaut(S2, 'Relance')])!;

  it('la mise en ligne déjà corrigée n’a plus rien à corriger', () => {
    expect(defautsACorriger(ML, d, [{ miseEnLigneId: ML, defauts: [] }])).toEqual([]);
  });

  it('un objet corrigé depuis la fin de la mise en ligne sort de la liste, les autres restent', () => {
    const r = defautsACorriger(ML, d, [{ miseEnLigneId: 'autre', defauts: [defaut(S1.toUpperCase(), 'Accueil')] }]);
    expect(r.map((x) => x.objet.id)).toEqual([S2]);
    expect(defautsACorriger(ML, d, [{ miseEnLigneId: 'autre', defauts: 'illisible' }])).toHaveLength(2);
    expect(defautsACorriger(ML, d, [])).toHaveLength(2);
  });
});

describe('l’id de la correction, lu dans l’écran d’un propose_go_live réussi', () => {
  it('🔴 l’écran que le serveur rend vraiment donne l’id ; tout autre écran, rien', () => {
    expect(idDeLaCorrection(adresseEcran(ECRANS.miseEnLigne(CORRECTION)))).toBe(CORRECTION);
    expect(idDeLaCorrection(ECRANS.miseEnLigne(CORRECTION.toUpperCase()))).toBe(CORRECTION);
    expect(idDeLaCorrection(adresseEcran(ECRANS.scenario(S1)))).toBeNull();
    expect(idDeLaCorrection(adresseEcran(ECRANS.miseEnLigne('pas-un-uuid')))).toBeNull();
    expect(idDeLaCorrection(null)).toBeNull();
  });
});

describe('pourquoi une séance s’arrête sans proposition', () => {
  const outil = (resultat: string, etat: EntreeOutil['etat'] = 'fait'): EntreeFil => ({
    id: 'o', role: 'outil', appel_id: 'a', outil: 'x', etat, resultat, ecran: null, erreur: true, emmener: null, montrer: null, rendez_vous: null, le: LE,
  });
  const csm = (texte: string, appels: Array<{ id: string; outil: string; arguments: string }> = []): EntreeFil => ({ id: 'c', role: 'csm', texte, appels, le: LE });

  it('le plafond de pas, un refus du suivi, un accord attendu, ou rien de proposé', () => {
    expect(causeDeLArret([csm(TEXTE_ARRET)])).toBe('pas');
    expect(causeDeLArret([outil(`${DEBUT_REFUS_DU_SUIVI} : \`update_agent\` écrit`), csm('Il faut changer l’agent.')])).toBe('hors_portee');
    expect(causeDeLArret([csm('', [{ id: 'a', outil: 'update_agent', arguments: '{}' }]), { ...(outil('') as EntreeOutil), resultat: null, etat: 'a_accorder', erreur: false }])).toBe('hors_portee');
    expect(causeDeLArret([outil('agent introuvable'), csm('Rien à corriger.')])).toBe('sans_proposition');
  });
});

describe('la séance du suivi, en mémoire', () => {
  it('🔴 un seul bail à la fois, une écriture sous un autre jeton ne passe pas, une autre personne ne la voit pas', async () => {
    let maintenant = new Date(LE);
    const s = new SeanceDuSuivi(() => maintenant);
    const ouverte = await s.ouvrirOuReprendre(T, ADMIN);
    const jeton = await s.prendreBail(T, ADMIN, ouverte.id, 150);
    expect(jeton).not.toBeNull();
    expect(await s.prendreBail(T, ADMIN, ouverte.id, 150)).toBeNull();
    expect(await s.ecrire(T, ouverte.id, 'autre-jeton', { fil: [] }, 150)).toBe(false);
    expect(await s.ecrire(T, ouverte.id, jeton!, { fil: [{ id: 'c', role: 'client', texte: 'x', ecran: null, le: LE }], pasDepuisMessage: 0 }, 150)).toBe(true);
    expect((await s.lire(T, ADMIN, ouverte.id))!.fil).toHaveLength(1);
    expect(await s.lire(T, 'quelqu-un-d-autre', ouverte.id)).toBeNull();
    expect(await s.lire('autre-espace', ADMIN, ouverte.id)).toBeNull();
    await s.rendreBail(T, ouverte.id, jeton!);
    expect(await s.prendreBail(T, ADMIN, ouverte.id, 150)).not.toBeNull();
    maintenant = new Date(maintenant.getTime() + 151_000);
    expect(await s.prendreBail(T, ADMIN, ouverte.id, 150)).not.toBeNull();
    await expect(s.ouvrirOuReprendre(T, 'quelqu-un-d-autre')).rejects.toThrow();
  });
});

/** Le magasin des corrections en mémoire, en classe dont les méthodes lisent `this` : un câblage qui les détacherait casserait. */
class MagasinDeTest implements MagasinDesCorrections {
  readonly etats = new Map<string, string>();
  readonly conclus: Array<{ id: string; fin: FinDeCorrection }> = [];
  readonly marques: string[] = [];
  /** Ce que la passe a remis à l'e-mail du suivi (6.3), dans l'ordre : `passe` y range chaque appel de `prevenir`. */
  readonly prevenus: Array<{ id: string; fin: FinDeCorrection; defauts: readonly DefautLu[] }> = [];
  corriges: Array<{ miseEnLigneId: string; defauts: unknown }> = [];
  perdreAuMarquage = false;
  perdreALaConclusion = false;
  constructor(private readonly constats: ConstatReclame[]) {
    for (const c of constats) this.etats.set(c.id, 'a_corriger');
  }
  async constatDuJ1(): Promise<ConstatDuJ1 | null> { return null; }
  async reprendre(): Promise<number> { return 0; }
  async aCorriger(limite: number) {
    return this.constats.filter((c) => this.etats.get(c.id) === 'a_corriger').slice(0, limite).map((c) => ({ tenantId: c.tenantId, id: c.id }));
  }
  async reclamer(tenantId: string, id: string) {
    const c = this.constats.find((x) => x.id === id && x.tenantId === tenantId);
    if (!c || this.etats.get(id) !== 'a_corriger') return null;
    this.etats.set(id, 'en_correction');
    return { ...c };
  }
  async corrigesDepuis() { return this.corriges; }
  async marquerLaProposition(tenantId: string, id: string, jeton: string) {
    if (this.perdreAuMarquage) return false;
    const c = this.constats.find((x) => x.id === id && x.tenantId === tenantId);
    if (!c || c.jeton !== jeton || this.etats.get(id) !== 'en_correction') return false;
    this.marques.push(id);
    return true;
  }
  async conclure(tenantId: string, id: string, jeton: string, fin: FinDeCorrection) {
    const c = this.constats.find((x) => x.id === id && x.tenantId === tenantId);
    if (this.perdreALaConclusion || !c || c.jeton !== jeton || this.etats.get(id) !== 'en_correction') return false;
    this.etats.set(id, fin.etat);
    this.conclus.push({ id, fin });
    return true;
  }
}

const constat = (o: Partial<ConstatReclame> = {}): ConstatReclame => ({
  id: 'C1', tenantId: T, jeton: 'jeton-C1', miseEnLigneId: ML, jalon: 'j1', defauts: [defaut(S1, 'Accueil')], admin: ADMIN,
  termineeLe: new Date('2026-12-15T10:00:00.000Z'), ...o,
});

/**
 * Les dépendances de la passe sur le banc du CSM : son modèle et son budget de test, ses outils, la propose qui rend sa page
 * du oui, et l'e-mail du suivi (6.3), rangé dans `magasin.prevenus` (ou `o.prevenir`, qui le remplace).
 */
function passe(
  m: Monte, magasin: MagasinDeTest,
  o: { ouverts?: boolean; dureeMs?: number; brouillonEnCours?: unknown; prevenir?: DepsCorrection['prevenir'] } = {},
): DepsCorrection {
  const appeler = m.deps.outils.appeler;
  m.deps.outils.appeler = async (qui, nom, args) => {
    if (nom === 'get_scenario') {
      // Ce que `get_scenario` rend : le brouillon en cours, `null` par défaut (aucun brouillon d'un autre à écraser).
      m.appelsOutils.push({ qui, nom, args });
      const valeur = { id: S1, code: 'scn_s1', brouillon: o.brouillonEnCours ?? null, brouillonNonDecrit: false };
      return { texte: JSON.stringify(valeur), erreur: false, ecran: null, valeur };
    }
    if (nom !== 'propose_go_live') return appeler(qui, nom, args);
    m.appelsOutils.push({ qui, nom, args });
    return { texte: JSON.stringify({ id: CORRECTION }), erreur: false, ecran: adresseEcran(ECRANS.miseEnLigne(CORRECTION)), valeur: { id: CORRECTION } };
  };
  const { seances: _seances, politique: _politique, outils, ...pas } = m.deps;
  return {
    magasin, pas, outils, assistantsOuverts: async () => o.ouverts ?? true, dureeMs: o.dureeMs ?? 10 * 60_000,
    prevenir: o.prevenir ?? (async (c, fin, defauts) => { magasin.prevenus.push({ id: c.id, fin, defauts }); }),
  };
}

/** Le CSM qui corrige : il lit le scénario, en écrit le brouillon, puis le propose. */
const corrigeEnTroisPas = (m: Monte) => m.reponses.push(
  reponse(null, [appel('get_scenario', { scenario: S1 })]),
  reponse(null, [appel('update_scenario', { scenario: S1, nom: 'Accueil', entree: 'x', empreinte: 'e', brouillon: true })]),
  reponse(null, [{ nom: 'propose_go_live', args: { actions: [{ type: 'publier', scenario: S1 }] } }]),
);

describe('🔴 la passe de correction', () => {
  it('un défaut mène à `corrige` avec la page du oui, au nom de l’administrateur, signé suivi:<constat>, hors de csm_seances', async () => {
    const m = monter();
    const magasin = new MagasinDeTest([constat()]);
    corrigeEnTroisPas(m);
    expect(await runCorrectionSweep(passe(m, magasin))).toEqual({ reprises: 0, corriges: 1, sansCorrection: 0 });
    expect(magasin.conclus).toEqual([{ id: 'C1', fin: { etat: 'corrige', correctionId: CORRECTION } }]);
    expect(magasin.marques).toEqual(['C1']);
    // Le CSM lit le scénario, puis la séance le relit avant d'en écrire le brouillon (aucun brouillon d'un autre en cours).
    expect(m.appelsOutils.map((a) => a.nom)).toEqual(['get_scenario', 'get_scenario', 'update_scenario', 'propose_go_live']);
    expect(m.appelsOutils.find((a) => a.nom === 'update_scenario')?.args).toMatchObject({ brouillon: true });
    for (const a of m.appelsOutils) expect(a.qui).toMatchObject({ tenantId: T, userId: ADMIN, acces: 'suivi:C1' });
    expect(String(m.appelsModele[0]!.messages[1]!.content)).toContain(`le scénario « Accueil » (${S1})`);
    // La séance de suivi vit en mémoire : la conversation de l'administrateur (csm_seances) n'est ni ouverte ni touchée.
    expect(m.seances.lignes.size).toBe(0);
    // Elle s'arrête sur la proposition : aucun appel au modèle de plus.
    expect(m.appelsModele).toHaveLength(3);
  });

  it('🔴 le brouillon qu’un autre a en cours n’est jamais écrasé : refusé avant de partir, `hors_portee`, et rien de proposé', async () => {
    const m = monter();
    const magasin = new MagasinDeTest([constat()]);
    m.reponses.push(
      reponse(null, [appel('update_scenario', { scenario: S1, nom: 'Accueil', entree: 'x', empreinte: 'e', brouillon: true })]),
      reponse('Je ne peux pas corriger ce scénario sans écraser le travail en cours.', []),
    );
    await runCorrectionSweep(passe(m, magasin, { brouillonEnCours: { recette: { nom: 'Accueil' }, empreinte: 'b1' } }));
    expect(magasin.conclus).toEqual([{ id: 'C1', fin: { etat: 'sans_correction', cause: 'hors_portee' } }]);
    expect(m.appelsOutils.map((a) => a.nom)).toEqual(['get_scenario']);
    expect(magasin.marques).toEqual([]);
  });

  it('🔴 une lecture du scénario qui ne dit pas son brouillon refuse l’écriture (la garde échoue fermée)', async () => {
    const m = monter();
    const magasin = new MagasinDeTest([constat()]);
    const d = passe(m, magasin);
    const appeler = d.outils.appeler;
    d.outils = { ...d.outils, appeler: async (qui, nom, args) => (nom === 'get_scenario' ? { texte: '{"id":"x"}', erreur: false, ecran: null } : appeler(qui, nom, args)) };
    m.reponses.push(
      reponse(null, [appel('update_scenario', { scenario: S1, nom: 'Accueil', entree: 'x', empreinte: 'e', brouillon: true })]),
      reponse('Rien à proposer.', []),
    );
    await runCorrectionSweep(d);
    expect(magasin.conclus).toEqual([{ id: 'C1', fin: { etat: 'sans_correction', cause: 'hors_portee' } }]);
    expect(m.appelsOutils.some((a) => a.nom === 'update_scenario')).toBe(false);
  });

  it('le brouillon que la séance a écrit elle-même se reprend, sans relire ; laissé sans proposition, le journal le dit', async () => {
    const m = monter();
    const magasin = new MagasinDeTest([constat()]);
    const ecrire = appel('update_scenario', { scenario: S1, nom: 'Accueil', entree: 'x', empreinte: 'e', brouillon: true });
    m.reponses.push(reponse(null, [ecrire]), reponse(null, [{ ...ecrire, id: 'deuxieme' }]), reponse('Je m’arrête là.', []));
    await runCorrectionSweep(passe(m, magasin));
    expect(m.appelsOutils.map((a) => a.nom)).toEqual(['get_scenario', 'update_scenario', 'update_scenario']);
    expect(magasin.conclus).toEqual([{ id: 'C1', fin: { etat: 'sans_correction', cause: 'sans_proposition' } }]);
    expect(m.journal).toContain('csm_suivi_brouillon_laisse');
  });

  it('🔴 jamais deux propositions pour un constat, même demandées dans le même message', async () => {
    const m = monter();
    const magasin = new MagasinDeTest([constat()]);
    m.reponses.push(reponse(null, [
      { nom: 'propose_go_live', args: { actions: [{ type: 'publier', scenario: S1 }] } },
      { nom: 'propose_go_live', args: { actions: [{ type: 'publier', scenario: S1 }] } },
    ]));
    await runCorrectionSweep(passe(m, magasin));
    expect(m.appelsOutils.filter((a) => a.nom === 'propose_go_live')).toHaveLength(1);
    expect(magasin.conclus.map((c) => c.fin)).toEqual([{ etat: 'corrige', correctionId: CORRECTION }]);
  });

  it('🔴 la marque refusée (le constat repris ailleurs) : rien ne part, rien ne se conclut ici', async () => {
    const m = monter();
    const magasin = new MagasinDeTest([constat()]);
    magasin.perdreAuMarquage = true;
    m.reponses.push(reponse(null, [{ nom: 'propose_go_live', args: { actions: [{ type: 'publier', scenario: S1 }] } }]));
    expect(await runCorrectionSweep(passe(m, magasin))).toEqual({ reprises: 0, corriges: 0, sansCorrection: 0 });
    expect(m.appelsOutils).toEqual([]);
    expect(magasin.conclus).toEqual([]);
    expect(m.journal).toContain('csm_suivi_jeton_perdu');
  });

  it('une proposition partie sans page du oui lisible finit `interrompue`, et le journal le dit', async () => {
    const m = monter();
    const magasin = new MagasinDeTest([constat()]);
    const d = passe(m, magasin);
    d.outils = { ...d.outils, appeler: async (qui, nom, args) => (nom === 'propose_go_live' ? { texte: '{}', erreur: false, ecran: null } : m.deps.outils.appeler(qui, nom, args)) };
    m.reponses.push(reponse(null, [{ nom: 'propose_go_live', args: { actions: [{ type: 'publier', scenario: S1 }] } }]));
    await runCorrectionSweep(d);
    expect(magasin.conclus.map((c) => c.fin)).toEqual([{ etat: 'sans_correction', cause: 'interrompue' }]);
    expect(m.journal).toContain('csm_suivi_correction_illisible');
  });

  it('🔴 sans crédit, au plafond, après sa durée, au plafond de pas, modèle en panne : sans correction, avec sa cause', async () => {
    const cas: Array<[string, (m: Monte) => void, Partial<{ dureeMs: number }>, FinDeCorrection]> = [
      ['crédit', (m) => { m.poserAcces('epuise'); }, {}, { etat: 'sans_correction', cause: 'budget_credit' }],
      ['plafond', (m) => { m.poserAcces('plafond'); }, {}, { etat: 'sans_correction', cause: 'budget_plafond' }],
      ['modèle', (m) => { m.reponses.push(new Error('502 du Gateway')); }, {}, { etat: 'sans_correction', cause: 'modele' }],
      ['durée', (m) => {
        const completer = m.deps.modele.completer;
        m.deps.modele.completer = async (input) => { m.avancer(6 * 60_000); return completer(input); };
        m.reponses.push(reponse(null, [{ nom: 'get_setup_state' }]), reponse(null, [{ nom: 'get_setup_state' }]), reponse('Fin.'));
      }, {}, { etat: 'sans_correction', cause: 'duree' }],
      ['pas', (m) => {
        for (let i = 0; i < MAX_PAS_PAR_MESSAGE; i++) m.reponses.push(reponse(null, [{ nom: 'get_setup_state' }], 0));
      }, { dureeMs: 24 * 3600_000 }, { etat: 'sans_correction', cause: 'pas' }],
    ];
    for (const [nom, preparer, o, attendu] of cas) {
      const m = monter({ plafondEuros: nom === 'crédit' || nom === 'plafond' ? 0 : 10 });
      const magasin = new MagasinDeTest([constat()]);
      preparer(m);
      await runCorrectionSweep(passe(m, magasin, o));
      expect(magasin.conclus.map((c) => c.fin), nom).toEqual([attendu]);
      expect(m.appelsOutils.some((a) => a.nom === 'propose_go_live'), nom).toBe(false);
    }
  });

  it('🔴 un défaut qui demande plus que le suivi (une écriture hors liste, une lecture de tiers) : `hors_portee` ; rien de proposé : `sans_proposition`', async () => {
    const horsListe = monter();
    const m1 = new MagasinDeTest([constat()]);
    horsListe.reponses.push(reponse(null, [appel('update_agent', { agent_id: 'a1', objectif: 'x' })]), reponse('Il faut changer l’agent : je m’arrête.'));
    await runCorrectionSweep(passe(horsListe, m1));
    expect(m1.conclus.map((c) => c.fin)).toEqual([{ etat: 'sans_correction', cause: 'hors_portee' }]);
    expect(horsListe.appelsOutils).toEqual([]);

    const tiers = monter();
    const m2 = new MagasinDeTest([constat()]);
    tiers.reponses.push(reponse(null, [{ nom: 'list_system_errors', args: {} }]), reponse('Il faut lire l’erreur du connecteur.'));
    await runCorrectionSweep(passe(tiers, m2));
    expect(m2.conclus.map((c) => c.fin)).toEqual([{ etat: 'sans_correction', cause: 'hors_portee' }]);
    expect(tiers.appelsOutils).toEqual([]);

    const rien = monter();
    const m3 = new MagasinDeTest([constat()]);
    rien.reponses.push(reponse('Je ne vois rien à corriger.'));
    await runCorrectionSweep(passe(rien, m3));
    expect(m3.conclus.map((c) => c.fin)).toEqual([{ etat: 'sans_correction', cause: 'sans_proposition' }]);
  });

  it('🔴 l’administrateur perdu, l’offre fermée, la mise en ligne déjà corrigée : sans séance, sans appel au modèle', async () => {
    const cas: Array<[string, ConstatReclame, { ouverts?: boolean }, Array<{ miseEnLigneId: string; defauts: unknown }>, FinDeCorrection['etat'] | string]> = [
      ['admin', constat({ admin: null }), {}, [], 'admin_perdu'],
      ['offre', constat(), { ouverts: false }, [], 'offre'],
      ['déjà', constat(), {}, [{ miseEnLigneId: ML, defauts: [] }], 'deja_corrige'],
      ['objet', constat(), {}, [{ miseEnLigneId: 'autre', defauts: [defaut(S1, 'Accueil')] }], 'deja_corrige'],
      ['illisible', constat({ defauts: 'pas une liste' }), {}, [], 'interrompue'],
    ];
    for (const [nom, c, o, corriges, cause] of cas) {
      const m = monter();
      const magasin = new MagasinDeTest([c]);
      magasin.corriges = corriges;
      await runCorrectionSweep(passe(m, magasin, o));
      expect(magasin.conclus.map((x) => x.fin), nom).toEqual([{ etat: 'sans_correction', cause }]);
      expect(m.appelsModele, nom).toEqual([]);
    }
  });

  it('un objet déjà corrigé ailleurs sort du message : la séance ne reçoit que ce qui reste', async () => {
    const m = monter();
    const magasin = new MagasinDeTest([constat({ defauts: [defaut(S1, 'Accueil'), defaut(S2, 'Relance')] })]);
    magasin.corriges = [{ miseEnLigneId: 'autre', defauts: [defaut(S1, 'Accueil')] }];
    m.reponses.push(reponse('Rien à proposer.'));
    await runCorrectionSweep(passe(m, magasin));
    const premier = String(m.appelsModele[0]!.messages[1]!.content);
    expect(premier).toContain(S2);
    expect(premier).not.toContain(S1);
  });

  it('🔴 une séance au plus par passe ; ce qui finit sans séance s’enchaîne', async () => {
    const m = monter();
    const magasin = new MagasinDeTest([
      constat({ id: 'C1', jeton: 'j1', admin: null }),
      constat({ id: 'C2', jeton: 'j2', tenantId: 'autre-espace' }),
      constat({ id: 'C3', jeton: 'j3', tenantId: 'troisieme-espace' }),
    ]);
    m.reponses.push(reponse('Rien à proposer.'));
    await runCorrectionSweep(passe(m, magasin));
    expect(magasin.conclus.map((c) => [c.id, c.fin.etat === 'sans_correction' ? c.fin.cause : c.fin.etat])).toEqual([
      ['C1', 'admin_perdu'], ['C2', 'sans_proposition'],
    ]);
    expect(magasin.etats.get('C3')).toBe('a_corriger');
  });

  it('🔴 un constat qui lève reste en correction (la reprise le rendra), et la passe lève à la fin', async () => {
    const m = monter();
    m.enveloppes.reserver = async () => { throw new Error('base indisponible'); };
    const magasin = new MagasinDeTest([constat()]);
    await expect(runCorrectionSweep(passe(m, magasin))).rejects.toThrow('1 correction(s) de suivi en échec (C1)');
    expect(magasin.etats.get('C1')).toBe('en_correction');
    expect(magasin.conclus).toEqual([]);
    expect(m.journal).toContain('csm_suivi_correction_en_echec');
  });

  it('🔴 un câblage qui laisserait la séance et la politique de la console dans `pas` ne les impose pas au suivi', async () => {
    const m = monter();
    const magasin = new MagasinDeTest([constat()]);
    const d = passe(m, magasin);
    // Le pas entier de la console, séance en base et politique comprises : un spread ne se contrôle pas.
    const fautif: DepsCorrection['pas'] = m.deps;
    m.reponses.push(reponse(null, [appel('update_agent', { agent_id: 'a1' })]), reponse('Je m’arrête.'));
    await runCorrectionSweep({ ...d, pas: fautif });
    expect(m.appelsOutils).toEqual([]);
    expect(m.seances.lignes.size).toBe(0);
    expect(magasin.conclus.map((c) => c.fin)).toEqual([{ etat: 'sans_correction', cause: 'hors_portee' }]);
  });
});

describe('🔴 l’e-mail du suivi part de la passe (6.3, décision 1)', () => {
  it('après la conclusion, avec les défauts jugés : ceux qui restent à corriger pour une séance', async () => {
    const m = monter();
    const magasin = new MagasinDeTest([constat({ defauts: [defaut(S1, 'Accueil'), defaut(S2, 'Relance')] })]);
    magasin.corriges = [{ miseEnLigneId: 'autre', defauts: [defaut(S1, 'Accueil')] }];
    corrigeEnTroisPas(m);
    await runCorrectionSweep(passe(m, magasin));
    expect(magasin.prevenus).toEqual([{ id: 'C1', fin: { etat: 'corrige', correctionId: CORRECTION }, defauts: lireDefauts([defaut(S2, 'Relance')]) }]);
  });

  it('🔴 les restants aussi pour l’administrateur perdu et l’offre fermée, aucun pour la mise en ligne déjà corrigée', async () => {
    const tous = [defaut(S1, 'Accueil'), defaut(S2, 'Relance')];
    const cas: Array<[string, ConstatReclame, { ouverts?: boolean }, string, DefautLu[]]> = [
      ['admin', constat({ admin: null, defauts: tous }), {}, 'admin_perdu', lireDefauts([defaut(S2, 'Relance')])!],
      ['offre', constat({ defauts: tous }), { ouverts: false }, 'offre', lireDefauts([defaut(S2, 'Relance')])!],
      ['déjà', constat({ defauts: tous }), {}, 'deja_corrige', []],
    ];
    for (const [nom, c, o, cause, attendus] of cas) {
      const m = monter();
      const magasin = new MagasinDeTest([c]);
      // Un objet corrigé ailleurs depuis la mise en ligne : sa correction attend déjà sur une autre page du oui, et son
      // propre e-mail l'a dit. Ni la séance ni l'e-mail de l'administrateur perdu ou de l'offre fermée ne le reprennent.
      magasin.corriges = nom === 'déjà' ? [{ miseEnLigneId: ML, defauts: [] }] : [{ miseEnLigneId: 'autre', defauts: [defaut(S1, 'Accueil')] }];
      await runCorrectionSweep(passe(m, magasin, o));
      expect(magasin.prevenus.map((p) => [p.fin, p.defauts]), nom).toEqual([[{ etat: 'sans_correction', cause }, attendus]]);
    }
  });

  it('🔴 jamais sans conclusion : le jeton perdu à la conclusion ou au marquage, rien ne part', async () => {
    const perdu = monter();
    const m1 = new MagasinDeTest([constat()]);
    m1.perdreALaConclusion = true;
    perdu.reponses.push(reponse('Rien à proposer.'));
    await runCorrectionSweep(passe(perdu, m1));
    expect(m1.prevenus).toEqual([]);
    expect(perdu.journal).toContain('csm_suivi_jeton_perdu');

    const marque = monter();
    const m2 = new MagasinDeTest([constat()]);
    m2.perdreAuMarquage = true;
    marque.reponses.push(reponse(null, [{ nom: 'propose_go_live', args: { actions: [{ type: 'publier', scenario: S1 }] } }]));
    await runCorrectionSweep(passe(marque, m2));
    expect(m2.prevenus).toEqual([]);
  });

  it('🔴 une émission qui lève se journalise, sans rien changer au bilan, à la conclusion ni à l’issue de la passe', async () => {
    const m = monter();
    const magasin = new MagasinDeTest([
      constat({ id: 'C1', jeton: 'j1', admin: null }),
      constat({ id: 'C2', jeton: 'j2', tenantId: 'autre-espace' }),
    ]);
    corrigeEnTroisPas(m);
    const d = passe(m, magasin, { prevenir: async () => { throw new Error('base des e-mails indisponible'); } });
    expect(await runCorrectionSweep(d)).toEqual({ reprises: 0, corriges: 1, sansCorrection: 1 });
    expect(magasin.conclus.map((c) => c.fin.etat)).toEqual(['sans_correction', 'corrige']);
    expect(m.journal.filter((j) => j === 'csm_suivi_email_en_echec')).toHaveLength(2);
    expect(m.journal).not.toContain('csm_suivi_correction_en_echec');
  });
});

describe('ce que la base et le journal tiennent', () => {
  it('🔴 le journal signe une écriture du suivi suivi:<constat>, via le CSM ; la console garde csm:<séance>', () => {
    expect(contexte({ tenantId: T, userId: ADMIN, seanceId: 's1', acces: 'suivi:C1' })).toMatchObject({ acces: 'suivi:C1', via: 'csm' });
    expect(contexte({ tenantId: T, userId: ADMIN, seanceId: 's1' })).toMatchObject({ acces: 'csm:s1', via: 'csm' });
  });

  it('les causes sont une liste fermée, sans doublon', () => {
    expect(new Set(CAUSES_SANS_CORRECTION).size).toBe(CAUSES_SANS_CORRECTION.length);
  });

  it('🔴 la durée d’une séance de suivi : 10 minutes par défaut, 2 au moins, et son double reste au-dessus d’elle plus un pas', () => {
    const env = { DATABASE_URL: 'postgres://u:p@h:5432/d', META_APP_SECRET: 'x'.repeat(32), AUTH_SECRET: 'y'.repeat(32) };
    const lu = schema.safeParse(env);
    expect(lu.success && lu.data.CSM_SUIVI_DUREE_MINUTES).toBe(10);
    expect(schema.safeParse({ ...env, CSM_SUIVI_DUREE_MINUTES: '1' }).success).toBe(false);
    const minimum = 2 * 60_000;
    // La reprise (au double de la durée) ne rattrape jamais une séance encore vivante (sa durée, plus un pas commencé avant).
    expect(2 * minimum).toBeGreaterThan(minimum + PAS_MAX_MS);
  });
});
