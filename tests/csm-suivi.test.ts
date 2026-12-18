import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CODES_META_NORMAUX, DEBUT_LIMITE_OFFRE, DEBUT_MBA_NON_CONFIE, DEFAUTS_MAX, REFUS_SANS_NUMERO, defautsDeLaMiseEnLigne,
  defautsDeLObjet, depuisDuJalon, estUnDefaut, estUnRefusNormal, objetsDeLaMiseEnLigne, runSuiviSweep, sansDonneeDeContact,
  type AppelsEnEchec, type Constat, type Jalon, type LecturesDuControle, type MagasinDesSuivis, type ObjetSuivi,
} from '../src/csm/suivi/controle';
import type { ActionGardee } from '../src/mise-en-ligne/mise-en-ligne';
import { MESSAGE_PLACE_MANQUANTE, MESSAGE_REFUS_CREDIT } from '../src/credit-whatsapp/refus';
import { RAISON_BUDGET_CAMPAGNE } from '../src/campaign/engine';
import { MESSAGE_NUMERO_DELIE, MESSAGE_NUMERO_SUSPENDU } from '../src/meta/numero-delie';
import { LimiteOffreError } from '../src/offres/refus';
import { refusDeModeleIllisible } from '../src/campaign/guardrails';
import { REFUS_MBA_NON_RETIRE, REFUS_RCS_INJOIGNABLE } from '../src/workflow/executor';
import { motifEchecScenario } from '../src/csm/suivi/motifs-echec';

/**
 * LE CONTRÔLE DU SUIVI APRÈS SÉANCE (CSM virtuel, lot 6, livraison 6.1) : les objets d'une mise en ligne, ce qui n'est pas
 * un défaut (et les textes écrits en dur tenus contre leur source), la règle unique des échecs, l'absence de donnée de
 * contact, et la passe (constat terminal, réclamation). Les vraies requêtes : `tests/integration/csm-suivis.integration.test.ts`.
 */

/** Un geste gardé réduit aux champs que le contrôle lit (le reste de son type ne le concerne pas). */
const geste = (g: Record<string, unknown>): ActionGardee => g as unknown as ActionGardee;

const T = '11111111-1111-4111-8111-111111111111';
const LE = new Date('2026-12-15T10:00:00.000Z');
const WIRING = readFileSync(join(__dirname, '..', 'src', 'workflow', 'wiring.ts'), 'utf8');
const MBA_ETEINT = 'bloc « Envoyer au MBA » : l’agent de Meta est éteint, la conversation est passée à l’équipe';

/** Des lectures vides, que chaque test complète. */
const lectures = (l: Partial<LecturesDuControle> = {}): LecturesDuControle => ({
  echecsDuScenario: async () => ({ echecs: [], contactsServis: 0 }),
  appelsDuScenario: async () => [],
  echecsDeCampagne: async () => ({ echecs: [], envois: 0 }),
  appelsDeLAgent: async () => [],
  relancesCalendly: async () => ({ echecs: [], relancees: 0 }),
  ...l,
});

/** La raison composée telle que l'exécuteur l'écrit au journal (`executor.ts`, refus d'un bloc). */
const refusDuBloc = (raison: string): string =>
  `envoi refusé au bloc « Message » : ${raison.replace(/[\s.]+$/u, '')}. Le parcours s’arrête là et la conversation passe à votre équipe.`;

describe('les objets à surveiller d’une mise en ligne', () => {
  it('prend les scénarios, la campagne, l’agent du répondeur et la relance Calendly, sans doublon', () => {
    const objets = objetsDeLaMiseEnLigne([
      geste({ type: 'publier', scenario: 'S1', nom: 'Accueil' }),
      geste({ type: 'restaurer', scenario: 's1', nom: 'Accueil' }),
      geste({ type: 'repondeur', scenario: 'S2', nom: 'Hors horaires' }),
      geste({ type: 'campagne', campagne: 'C1', nom: 'Soldes' }),
      geste({ type: 'configuration_repondeur', nom: 'Le répondeur', choix: { mode: 'agent', agentId: 'A1' } }),
      geste({
        type: 'configuration_automation', automation: 'AU1', automationNom: 'Relance RDV', scenarioNom: 'Relance',
        reglage: { workflowId: 'S3', triggerKind: 'calendly_sans_rdv' },
      }),
      geste({
        type: 'configuration_automation', automation: 'AU2', automationNom: 'Bienvenue', scenarioNom: 'Accueil',
        reglage: { workflowId: 'S1', triggerKind: 'tag_added' },
      }),
      geste({ type: 'suppression', contacts: ['x'], nom: 'Trois fiches' }),
    ]);
    expect(objets).toEqual([
      { type: 'scenario', id: 'S1', nom: 'Accueil' },
      { type: 'scenario', id: 'S2', nom: 'Hors horaires' },
      { type: 'campagne', id: 'C1', nom: 'Soldes' },
      { type: 'agent', id: 'A1', nom: 'Le répondeur' },
      { type: 'scenario', id: 'S3', nom: 'Relance' },
      { type: 'relance_calendly', id: 'AU1', nom: 'Relance RDV' },
    ]);
  });

  it('le répondeur passé à un scénario surveille ce scénario, l’agent de Meta rien', () => {
    expect(objetsDeLaMiseEnLigne([
      geste({ type: 'configuration_repondeur', nom: 'R', choix: { mode: 'scenario', workflowId: 'S9', delaiS: 0 } }),
      geste({ type: 'configuration_repondeur', nom: 'R', choix: { mode: 'mba' } }),
    ])).toEqual([{ type: 'scenario', id: 'S9', nom: 'R' }]);
  });
});

describe('ce qui n’est pas un défaut', () => {
  it('un réglage de l’espace ou de son offre, tel que chaque chemin l’écrit', () => {
    for (const m of Object.values(MESSAGE_REFUS_CREDIT)) expect(estUnRefusNormal(refusDuBloc(m)), m).toBe(true);
    expect(estUnRefusNormal(MESSAGE_REFUS_CREDIT.solde)).toBe(true);
    expect(estUnRefusNormal(refusDuBloc(MESSAGE_PLACE_MANQUANTE))).toBe(true);
    expect(estUnRefusNormal(RAISON_BUDGET_CAMPAGNE)).toBe(true);
    expect(estUnRefusNormal(MESSAGE_NUMERO_DELIE)).toBe(true);
    expect(estUnRefusNormal(MESSAGE_NUMERO_SUSPENDU)).toBe(true);
    // Une limite d'offre, composée par le bloc derrière le nom de son modèle (`envois-bloc.ts`).
    expect(estUnRefusNormal(`template « relance » : ${new LimiteOffreError(T, 'envoisModelesMois', 5).message}`)).toBe(true);
    expect(estUnRefusNormal(REFUS_SANS_NUMERO)).toBe(true);
    // Une panne de Meta au retrait de la liste de son agent, et une messagerie sans RCS : jamais une correction payée.
    expect(estUnRefusNormal(`automation « Widget » : ${REFUS_MBA_NON_RETIRE}`)).toBe(true);
    expect(estUnRefusNormal(REFUS_RCS_INJOIGNABLE)).toBe(true);
  });

  it('les textes écrits en dur ici existent mot pour mot dans leur source', () => {
    expect(new LimiteOffreError(T, 'envoisModelesMois', 5).message.startsWith(DEBUT_LIMITE_OFFRE)).toBe(true);
    expect(new LimiteOffreError(T, 'contacts', 500).message.startsWith(DEBUT_LIMITE_OFFRE)).toBe(true);
    expect(WIRING).toContain(`'${REFUS_SANS_NUMERO}'`);
    expect(WIRING).toContain(DEBUT_MBA_NON_CONFIE);
    expect(WIRING).toContain(MBA_ETEINT);
  });

  it('le bloc « Envoyer au MBA » : le texte commun (un STOP y entre) est écarté, l’agent éteint reste un défaut', () => {
    const commun = WIRING.slice(WIRING.indexOf(DEBUT_MBA_NON_CONFIE)).split('\'')[0]!;
    expect(commun.length).toBeGreaterThan(DEBUT_MBA_NON_CONFIE.length);
    expect(estUnRefusNormal(commun)).toBe(true);
    expect(estUnRefusNormal(MBA_ETEINT)).toBe(false);
  });

  it('nos pannes passagères et celles de Meta, et les codes de Meta de la vie normale ; un modèle en pause, non', () => {
    expect(estUnRefusNormal('Connection terminated unexpectedly')).toBe(true);
    expect(estUnRefusNormal('Meta API error (HTTP 503)')).toBe(true);
    expect(estUnRefusNormal('Meta API error (HTTP 400)')).toBe(false);
    for (const code of CODES_META_NORMAUX.keys()) {
      expect(estUnRefusNormal(`template « relance » : (#${code}) Message failed`), String(code)).toBe(true);
    }
    expect(estUnRefusNormal('template « relance » : (#132015) Template is paused')).toBe(false);
    expect(estUnRefusNormal('template « relance » non envoyable chez Meta (statut PAUSED)')).toBe(false);
    expect(estUnRefusNormal(refusDeModeleIllisible('relance')), 'un modèle peut-être disparu chez Meta').toBe(false);
    expect(estUnRefusNormal('template « relance » : (#1310490) inconnu')).toBe(false);
  });
});

describe('aucune donnée de contact dans un défaut', () => {
  it('masque numéros et adresses, garde les codes de Meta et les dates', () => {
    expect(sansDonneeDeContact('refus pour +33 6 12 34 56 78, 06-12-34-56-78 et 33612345678'))
      .toBe('refus pour [numéro], [numéro] et [numéro]');
    expect(sansDonneeDeContact('envoi à lea.martin@exemple.fr refusé')).toBe('envoi à [adresse] refusé');
    expect(sansDonneeDeContact('(#131049) le 2026-12-16')).toBe('(#131049) le 2026-12-16');
  });
});

describe('la règle unique des échecs', () => {
  it('au moins deux échecs, et au moins un dixième de ce qui a été tenté ; un échec seul jamais', () => {
    expect(estUnDefaut(0, 0)).toBe(false);
    expect(estUnDefaut(1, 0)).toBe(false);
    expect(estUnDefaut(2, 0)).toBe(true);
    expect(estUnDefaut(1, 3)).toBe(false);
    expect(estUnDefaut(2, 18)).toBe(true);
    expect(estUnDefaut(2, 19)).toBe(false);
    expect(estUnDefaut(40, 1000)).toBe(false);
    expect(estUnDefaut(120, 1000)).toBe(true);
  });
});

describe('les défauts d’un objet', () => {
  const scenario: ObjetSuivi = { type: 'scenario', id: 'S1', nom: 'Accueil' };

  it('les nouvelles catégories donnent la même décision que le texte historique', async () => {
    const exemples = [
      refusDuBloc(MESSAGE_REFUS_CREDIT.solde),
      'Connection terminated unexpectedly',
      'template « relance » : (#131049) not delivered',
      'bloc « Paiement » cassé',
    ];
    expect(exemples.map(motifEchecScenario)).toEqual(['refus_normal', 'panne_passagere', 'meta_normal', 'defaut']);
    const avecMotif = await defautsDeLObjet(lectures({ echecsDuScenario: async () => ({
      echecs: exemples.map((erreur) => ({ erreur, motif: motifEchecScenario(erreur), nombre: 2, le: LE })), contactsServis: 0,
    }) }), T, scenario, LE);
    const anciennesLignes = await defautsDeLObjet(lectures({ echecsDuScenario: async () => ({
      echecs: exemples.map((erreur) => ({ erreur, motif: null, nombre: 2, le: LE })), contactsServis: 0,
    }) }), T, scenario, LE);
    expect(avecMotif).toEqual(anciennesLignes);
    expect(avecMotif.map((d) => d.quoi)).toEqual(['bloc « Paiement » cassé']);
  });

  it('scénario : écarte les refus normaux, juge chaque texte contre les contacts servis', async () => {
    const pause = 'template « relance » : (#132015) Template is paused';
    const d = await defautsDeLObjet(lectures({
      echecsDuScenario: async () => ({
        echecs: [
          { erreur: pause, nombre: 2, le: new Date('2026-12-15T12:00:00Z') },
          { erreur: refusDuBloc(MESSAGE_REFUS_CREDIT.solde), nombre: 9, le: LE },
          { erreur: 'template « relance » : (#131049) not delivered', nombre: 9, le: LE },
          { erreur: 'bloc « Question » cassé', nombre: 1, le: LE },
        ],
        contactsServis: 10,
      }),
    }), T, scenario, LE);
    expect(d).toEqual([{
      source: 'envoi', objet: scenario, quoi: pause, nombre: 2, reussites: 10, dernierLe: '2026-12-15T12:00:00.000Z',
    }]);
  });

  it('scénario : un bloc qui échoue à chaque passage est un défaut, quel que soit le nombre de messages du scénario', async () => {
    const d = await defautsDeLObjet(lectures({
      echecsDuScenario: async () => ({ echecs: [{ erreur: 'bloc « Paiement » cassé', nombre: 5, le: LE }], contactsServis: 5 }),
    }), T, scenario, LE);
    expect(d.map((x) => [x.quoi, x.nombre, x.reussites])).toEqual([['bloc « Paiement » cassé', 5, 5]]);
  });

  it('scénario : des refus normaux ne font jamais un défaut, même sans aucun contact servi', async () => {
    const d = await defautsDeLObjet(lectures({
      echecsDuScenario: async () => ({
        echecs: [
          { erreur: refusDuBloc(MESSAGE_REFUS_CREDIT.budget), nombre: 4, le: LE },
          { erreur: 'template « relance » : (#131049) not delivered', nombre: 3, le: LE },
          { erreur: 'Connection terminated unexpectedly', nombre: 2, le: LE },
        ],
        contactsServis: 0,
      }),
    }), T, scenario, LE);
    expect(d).toEqual([]);
  });

  it('scénario : un échec seul n’est rien ; deux textes qui ne diffèrent que par le numéro font un défaut, sans lui', async () => {
    const seul = await defautsDeLObjet(lectures({
      echecsDuScenario: async () => ({ echecs: [{ erreur: 'champ manquant pour +33612345678', nombre: 1, le: LE }], contactsServis: 0 }),
    }), T, scenario, LE);
    expect(seul).toEqual([]);
    const deux = await defautsDeLObjet(lectures({
      echecsDuScenario: async () => ({
        echecs: [
          { erreur: 'champ manquant pour +33612345678', nombre: 1, le: LE },
          { erreur: 'champ manquant pour +33698765432', nombre: 1, le: LE },
        ],
        contactsServis: 0,
      }),
    }), T, scenario, LE);
    expect(deux.map((x) => [x.quoi, x.nombre])).toEqual([['champ manquant pour [numéro]', 2]]);
  });

  it('chaque appel API se juge contre ses propres réussites, sans le texte de la réponse', async () => {
    const appels: AppelsEnEchec[] = [
      { appel: 'Chercher la commande', statuts: ['timeout', 'erreur_outil'], echecs: 3, reussites: 5, le: LE },
      { appel: 'Créer le ticket', statuts: ['erreur_outil'], echecs: 1, reussites: 40, le: LE },
    ];
    const d = await defautsDeLObjet(lectures({ appelsDuScenario: async () => appels }), T, scenario, LE);
    expect(d).toEqual([{
      source: 'connecteur', objet: scenario, quoi: 'l’appel « Chercher la commande » a échoué (sans réponse à temps, en erreur)',
      nombre: 3, reussites: 5, dernierLe: LE.toISOString(),
    }]);
  });

  it('campagne : écarte les codes normaux, le crédit et le budget, garde un modèle refusé', async () => {
    const campagne: ObjetSuivi = { type: 'campagne', id: 'C1', nom: 'Soldes' };
    const d = await defautsDeLObjet(lectures({
      echecsDeCampagne: async () => ({
        echecs: [
          { code: 131049, erreur: 'healthy ecosystem', nombre: 50, le: LE },
          { code: null, erreur: MESSAGE_REFUS_CREDIT.solde, nombre: 30, le: LE },
          { code: null, erreur: RAISON_BUDGET_CAMPAGNE, nombre: 30, le: LE },
          { code: 131042, erreur: 'Business eligibility payment issue', nombre: 40, le: LE },
          { code: 132001, erreur: 'Template name does not exist', nombre: 20, le: LE },
        ],
        envois: 100,
      }),
    }), T, campagne, LE);
    expect(d.map((x) => [x.source, x.quoi, x.nombre])).toEqual([
      ['campagne', 'envoi refusé par Meta (code 132001) : Template name does not exist', 20],
    ]);
  });

  it('agent : un outil qui échoue souvent, pas celui qui réussit presque toujours', async () => {
    const agent: ObjetSuivi = { type: 'agent', id: 'A1', nom: 'R' };
    const d = await defautsDeLObjet(lectures({
      appelsDeLAgent: async () => [
        { appel: 'Réserver', statuts: ['erreur_outil'], echecs: 4, reussites: 0, le: LE },
        // Deux échecs sur trente-deux appels : sous le dixième, passagers.
        { appel: 'Chercher', statuts: ['timeout'], echecs: 2, reussites: 30, le: LE },
      ],
    }), T, agent, LE);
    expect(d.map((x) => x.quoi)).toEqual(['l’outil « Réserver » a échoué (en erreur)']);
  });

  it('relance Calendly : seules les causes que le client corrige, jugées contre les relances parties', async () => {
    const relance: ObjetSuivi = { type: 'relance_calendly', id: 'AU1', nom: 'Relance RDV' };
    const d = await defautsDeLObjet(lectures({
      relancesCalendly: async () => ({
        echecs: [
          { etat: 'suspendue', motif: 'jeton_refuse', nombre: 3, le: LE },
          { etat: 'abandonnee', motif: 'abonnement_inactif', nombre: 2, le: LE },
          { etat: 'suspendue', motif: 'calendly_injoignable', nombre: 9, le: LE },
          { etat: 'abandonnee', motif: 'hors_offre', nombre: 9, le: LE },
          { etat: 'non_partie', motif: null, nombre: 9, le: LE },
          // Une relance passée par une suspension garde son motif : non partie, elle n'est toujours pas un défaut.
          { etat: 'non_partie', motif: 'jeton_refuse', nombre: 9, le: LE },
        ],
        relancees: 12,
      }),
    }), T, relance, LE);
    expect(d.map((x) => [x.quoi, x.nombre, x.reussites])).toEqual([
      ['relance suspendue (jeton_refuse)', 3, 12],
      ['relance abandonnée (abonnement_inactif)', 2, 12],
    ]);
  });
});

describe('les jalons', () => {
  it('J+1 regarde depuis la fin, J+7 depuis le J+1', () => {
    expect(depuisDuJalon(LE, 'j1')).toEqual(LE);
    expect(depuisDuJalon(LE, 'j7')).toEqual(new Date('2026-12-16T10:00:00.000Z'));
  });

  it('une mise en ligne garde au plus DEFAUTS_MAX défauts, lus depuis le jalon', async () => {
    const vus: Date[] = [];
    const d = await defautsDeLaMiseEnLigne(lectures({
      echecsDuScenario: async (_t, _w, depuis) => {
        vus.push(depuis);
        return { echecs: Array.from({ length: DEFAUTS_MAX + 5 }, (_, i) => ({ erreur: `bloc ${i} cassé`, nombre: 2, le: LE })), contactsServis: 0 };
      },
    }), T, [geste({ type: 'publier', scenario: 'S1', nom: 'Accueil' })], LE, 'j7');
    expect(d).toHaveLength(DEFAUTS_MAX);
    expect(vus).toEqual([new Date('2026-12-16T10:00:00.000Z')]);
  });
});

/** Un magasin en classe dont les méthodes lisent `this` : un câblage qui les détacherait casserait ici. */
class MagasinDeTest implements MagasinDesSuivis {
  ecrits: Array<{ id: string; jalon: Jalon; constat: Constat }> = [];
  constructor(
    private readonly dus: Array<{ tenantId: string; miseEnLigneId: string; jalon: Jalon }>,
    private readonly dejaEcrits: Set<string> = new Set(),
    private readonly lu: LecturesDuControle = lectures(),
  ) {}
  async aControler() { return this.dus; }
  async ecrire(_t: string, id: string, jalon: Jalon, constat: Constat) {
    if (this.dejaEcrits.has(`${id}:${jalon}`)) return false;
    this.ecrits.push({ id, jalon, constat });
    return true;
  }
  echecsDuScenario(t: string, w: string, d: Date) { return this.lu.echecsDuScenario(t, w, d); }
  appelsDuScenario(t: string, w: string, d: Date) { return this.lu.appelsDuScenario(t, w, d); }
  echecsDeCampagne(t: string, c: string, d: Date) { return this.lu.echecsDeCampagne(t, c, d); }
  appelsDeLAgent(t: string, a: string, d: Date) { return this.lu.appelsDeLAgent(t, a, d); }
  relancesCalendly(t: string, a: string, d: Date) { return this.lu.relancesCalendly(t, a, d); }
}

describe('la passe', () => {
  const ml = { actions: [geste({ type: 'publier', scenario: 'S1', nom: 'Accueil' })], termineeLe: LE.toISOString() };

  it('écrit chaque jalon dû avec son état, compte ce qui est à corriger, saute ce qu’une autre passe a écrit', async () => {
    const magasin = new MagasinDeTest(
      [{ tenantId: T, miseEnLigneId: 'M1', jalon: 'j1' }, { tenantId: T, miseEnLigneId: 'M2', jalon: 'j1' }, { tenantId: T, miseEnLigneId: 'M3', jalon: 'j7' }],
      new Set(['M3:j7']),
      lectures({ echecsDuScenario: async () => ({ echecs: [{ erreur: 'bloc cassé', nombre: 2, le: LE }], contactsServis: 0 }) }),
    );
    const b = await runSuiviSweep({ magasin, miseEnLigne: async (_t, id) => (id === 'M2' ? { actions: [], termineeLe: ml.termineeLe } : ml) });
    expect(b).toEqual({ controles: 2, aCorriger: 1 });
    expect(magasin.ecrits.map((e) => [e.id, e.jalon, e.constat.etat, e.constat.defauts.length])).toEqual([
      ['M1', 'j1', 'a_corriger', 1], ['M2', 'j1', 'sans_defaut', 0],
    ]);
  });

  it('un contrôle qui échoue est écrit « non contrôlé » une fois, les autres passent, puis la passe lève', async () => {
    const magasin = new MagasinDeTest([{ tenantId: T, miseEnLigneId: 'M1', jalon: 'j1' }, { tenantId: T, miseEnLigneId: 'M2', jalon: 'j1' }]);
    const journal: string[] = [];
    await expect(runSuiviSweep({
      magasin,
      miseEnLigne: async (_t, id) => {
        if (id === 'M1') throw new Error('base indisponible');
        return ml;
      },
      log: (m) => journal.push(m),
    })).rejects.toThrow('1 suivi(s) en échec (M1)');
    expect(magasin.ecrits.map((e) => [e.id, e.constat.etat])).toEqual([['M1', 'non_controle'], ['M2', 'sans_defaut']]);
    expect(journal).toEqual(['csm-suivis : mise en ligne M1 (j1) non contrôlée : base indisponible']);
  });

  it('une mise en ligne disparue entre-temps n’écrit rien', async () => {
    const magasin = new MagasinDeTest([{ tenantId: T, miseEnLigneId: 'M1', jalon: 'j1' }]);
    expect(await runSuiviSweep({ magasin, miseEnLigne: async () => null })).toEqual({ controles: 0, aCorriger: 0 });
    expect(magasin.ecrits).toEqual([]);
  });
});
