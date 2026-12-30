import { describe, it, expect } from 'vitest';
import {
  AVERTISSEMENTS, BOUTONS_EN_ATTENTE_MAX, OUTILS_DE_L_ETAPE, etatMiseEnService, lireMiseEnService, selonCeQuIlVoit, type DepsMiseEnService,
  type LecturesMiseEnService,
} from '../src/mcp/mise-en-service';
import { ECRANS, adresseEcran } from '../src/mcp/ecran';
import { AIDE_COMPTE_META_BUSINESS, AIDE_DEPANNAGE, AIDE_GUIDE, AIDE_NUMERO_FOURNI, AIDE_PAYER_META, enFrancais, type AdresseAide } from '../web/lib/partage/aide-connexion';
import { CATALOGUE_MCP } from '../web/lib/partage/catalogue-mcp';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import type { EtatConnexion } from '../src/otp/etat-connexion';
import type { ReglageDuRepondeur } from '../src/repondeur/mode';
import type { EtatCreditIa } from '../src/agent/acces-credit';
import type { Fonction } from '../src/offres/offres';
import type { EtatDemarrage } from '../src/demarrage/store.pg';
import type { WidgetRow } from '../src/widgets/store.pg';

/**
 * OÙ EN EST LA MISE EN SERVICE D'UN ESPACE (lot 10) : l'outil `get_setup_state`, que la skill de mise en service du
 * plugin appelle en premier, pour reprendre une session coupée. La règle de l'étape suivante est écrite UNE fois, ici
 * tenue cas par cas ; ce qu'on protège surtout : un espace déjà réglé n'est jamais poussé à défaire ce qui est voulu, et
 * une lecture qui échoue ne fait pas échouer l'outil.
 */

const NUMERO_CONNECTE: EtatConnexion = {
  fourni: null, code: null, connecte: { chiffres: '33612345678', aActiver: false }, abonnement: null, inclusDansLePro: false,
};
const SANS_NUMERO: EtatConnexion = { fourni: null, code: null, connecte: null, abonnement: null, inclusDansLePro: false };
const EQUIPE: ReglageDuRepondeur = {
  mbaEnabled: false, repondeurMode: 'equipe', repondeurAgentId: null, repondeurWorkflowId: null, repondeurAdresseId: null,
};
/** Le Crédit IA d'un espace prépayé, 0,50 € de solde (`PgAccesCreditIaStore.etat`). */
const ETAT_PREPAYE: EtatCreditIa = {
  acces: 'ok', illimite: false, soldeMicroEur: 500_000, consommationDuMoisMicroEur: 0, plafondMicroEur: null, agence: null,
};
const AGENT_REPOND: ReglageDuRepondeur = { ...EQUIPE, repondeurMode: 'agent', repondeurAgentId: 'a1' };
/** La checklist « Bien démarrer » d'un espace qui n'a fait que relier son numéro (`PgDemarrageStore.etat`). */
const DEMARRAGE_NUMERO: EtatDemarrage = { numero: true, outil: false, scenarioOuCampagne: false, agent: false, bulle: false };

/** Un espace prêt : numéro connecté, un agent actif qui répond, une bulle allumée, du crédit. */
const PRET: LecturesMiseEnService = {
  offre: { offre: 'free', fonctions: [] },
  soldeMicroEur: 1_000_000,
  numero: NUMERO_CONNECTE,
  agents: [{ id: 'a1', label: 'Accueil', status: 'active', nbManques: null }],
  reglages: AGENT_REPOND,
  widgets: [{ id: 'w1', nom: 'Site', actif: true }],
};

describe('l’étape suivante', () => {
  it('un espace prêt : pret, sans avertissement, et l’état lisible', () => {
    const e = etatMiseEnService(PRET);
    expect(e.etape_suivante).toBe('pret');
    expect(e.avertissements).toEqual([]);
    expect(e.offre).toBe('free');
    expect(e.credit_eur).toBe(1);
    expect(e.numero).toMatchObject({ connecte: true, a_activer: false, chiffres: '33612345678' });
    expect(e.agents?.actifs).toEqual([{ id: 'a1', label: 'Accueil' }]);
    expect(e.repondeur).toEqual({ mode: 'agent', mode_choisi: 'agent', agent_id: 'a1', workflow_id: null, delai_heures: null, adresse_id: null });
    expect(e.bulles).toEqual({ actives: 1, total: 1 });
  });

  it('sans numéro : connecter_numero, avant tout le reste', () => {
    expect(etatMiseEnService({ ...PRET, numero: SANS_NUMERO, agents: [] }).etape_suivante).toBe('connecter_numero');
  });

  it('🔴 sans numéro mais le chat du site ouvert : la suite, le numéro n’arrête plus rien ; un numéro à activer passe toujours d’abord (2026-12-24)', () => {
    const chat: LecturesMiseEnService = { ...PRET, numero: SANS_NUMERO, chatOuvert: true };
    expect(etatMiseEnService(chat).etape_suivante).toBe('pret');
    expect(etatMiseEnService({ ...chat, agents: [], reglages: EQUIPE }).etape_suivante).toBe('creer_agent');
    expect(etatMiseEnService({ ...chat, reglages: EQUIPE }).etape_suivante).toBe('choisir_repondeur');
    expect(etatMiseEnService({ ...chat, numero: { ...NUMERO_CONNECTE, connecte: { chiffres: '336', aActiver: true } } }).etape_suivante).toBe('activer_numero');
    expect(etatMiseEnService({ ...chat, chatOuvert: false }).etape_suivante).toBe('connecter_numero');
  });

  it('un numéro relié que Meta n’a pas encore activé : activer_numero, par l’état du compte, le code et l’activation (start_whatsapp_connection le refuserait)', () => {
    const e = etatMiseEnService({ ...PRET, numero: { ...NUMERO_CONNECTE, connecte: { chiffres: '336', aActiver: true } } });
    expect(e.etape_suivante).toBe('activer_numero');
    expect(e.outils_suggeres).toEqual(['get_account_status', 'request_number_code', 'activate_number']);
    expect(e.avertissements).toContain('numero_a_activer');
  });

  /**
   * CLAUDE RENVOIE VERS LES PAGES (aide à la connexion, lot 4b) : aux deux étapes du numéro, les pages d'aide de la
   * constante partagée, que la skill nomme par leur champ au lieu de les taper ; ailleurs, rien, pour ne pas alourdir.
   */
  // La page française dit sa langue : sans elle, le site la rangerait dans la langue du pays.
  const aLire = (a: AdresseAide) => ({ fr: enFrancais(a.fr), en: a.en });
  it('🔴 aux deux étapes du numéro, les pages d’aide (guide, dépannage, Payer Meta, compte Meta Business, numéro fourni) ; ailleurs, aucune', () => {
    const sansNumero = etatMiseEnService({ ...PRET, numero: SANS_NUMERO, agents: [] });
    const aActiver = etatMiseEnService({ ...PRET, numero: { ...NUMERO_CONNECTE, connecte: { chiffres: '336', aActiver: true } } });
    for (const e of [sansNumero, aActiver]) {
      expect(e.aide, e.etape_suivante).toEqual({
        guide: aLire(AIDE_GUIDE), depannage: aLire(AIDE_DEPANNAGE), payer_meta: aLire(AIDE_PAYER_META), compte_meta_business: aLire(AIDE_COMPTE_META_BUSINESS),
        numero_fourni: aLire(AIDE_NUMERO_FOURNI),
      });
    }
    expect(etatMiseEnService(PRET).aide).toBeUndefined();
    expect(etatMiseEnService({ ...PRET, agents: [] }).aide).toBeUndefined();
  });

  it('🔴 la carte chez Meta à régler : les étapes ET « Payer Meta », même un espace prêt (jaune de la relecture du lot 4b)', () => {
    const bloque = etatMiseEnService({ ...PRET, numero: { ...NUMERO_CONNECTE, connecte: { chiffres: '336', aActiver: false, paiementBloque: true } } });
    expect(bloque.etape_suivante).toBe('pret');
    expect(bloque.avertissements).toContain('carte_meta_a_regler');
    expect(bloque.etapes_carte_meta?.length).toBeGreaterThan(0);
    expect(bloque.aide?.payer_meta).toEqual(aLire(AIDE_PAYER_META));
  });

  it('🔴 le code de vérification n’est jamais rendu : l’outil est ouvert aux clés d’API, le code est réservé à une personne', () => {
    const e = etatMiseEnService({ ...PRET, numero: { ...SANS_NUMERO, fourni: '+442071234567', code: { code: '493817', recuLe: '2026-10-12T10:00:00Z' } } });
    expect(JSON.stringify(e)).not.toContain('493817');
    expect(e.numero?.fourni).toBe('+442071234567');
  });

  it('🔴 un numéro que Meta a coupé (2026-12-28) : jamais « connecté », l’avertissement le dit, l’étape le reconnecte, et la carte lue avant la coupure se tait', () => {
    const coupe: EtatConnexion = { ...NUMERO_CONNECTE, connecte: { chiffres: '336', aActiver: false, paiementBloque: true, coexistence: true, coupee: true, raisonCoupure: 'BUSINESS_DOWNGRADE' } };
    const e = etatMiseEnService({ ...PRET, numero: coupe, widgets: [] });
    expect(e.numero).toMatchObject({ connecte: false, a_activer: false, chiffres: '336' });
    expect(e.avertissements).toEqual(['numero_coupe']);
    expect(e.etape_suivante).toBe('connecter_numero');
    expect(e.outils_suggeres).toContain('start_whatsapp_connection');
    // Le chat du site ouvert garde un canal : la coupure reste dite, elle n'arrête plus le parcours.
    expect(etatMiseEnService({ ...PRET, numero: coupe, chatOuvert: true })).toMatchObject({ etape_suivante: 'pret', avertissements: ['numero_coupe'] });
    // La même liaison, tenue : rien de tout cela.
    const tenue = etatMiseEnService({ ...PRET, numero: { ...NUMERO_CONNECTE, connecte: { chiffres: '336', aActiver: false, coexistence: true } } });
    expect(tenue).toMatchObject({ numero: { connecte: true }, etape_suivante: 'pret', avertissements: [] });
  });

  it('🔴 un numéro fourni pas encore relié : l’étape reste au numéro, sans nommer de mode (le lien reprend seul la bonne étape)', () => {
    const fourni: EtatConnexion = { ...SANS_NUMERO, fourni: '+442071234567' };
    for (const n of [{ ...fourni, destination: 'application', codeDejaCapte: true }, { ...fourni, destination: 'api' }, fourni] as EtatConnexion[]) {
      const e = etatMiseEnService({ ...PRET, numero: n });
      expect(e.etape_suivante).toBe('connecter_numero');
      expect(e.numero).not.toHaveProperty('reprise');
    }
  });

  it('🔴 un accès qui ne voit aucun outil de l’étape : aucun n’est nommé, et la page de la console est donnée', () => {
    const e = etatMiseEnService({ ...PRET, numero: SANS_NUMERO });
    const cle = selonCeQuIlVoit(e, () => false);
    expect(cle.outils_suggeres).toEqual([]);
    expect(cle.page_console).toBe(adresseEcran('/connecter-whatsapp'));
    expect(cle.consigne).toContain('page_console');
    // Tout voir ne change rien ; en voir une partie ne garde qu'elle ; un espace prêt n'a rien à faire.
    expect(selonCeQuIlVoit(e, () => true)).toEqual(e);
    const aActiver = etatMiseEnService({ ...PRET, numero: { ...NUMERO_CONNECTE, connecte: { chiffres: '336', aActiver: true } } });
    const lecture = selonCeQuIlVoit(aActiver, (nom) => nom === 'get_account_status');
    expect(lecture.outils_suggeres).toEqual(['get_account_status']);
    expect(lecture.page_console).toBeUndefined();
    expect(selonCeQuIlVoit(etatMiseEnService(PRET), () => false).page_console).toBeUndefined();
  });

  it('aucun agent : creer_agent', () => {
    expect(etatMiseEnService({ ...PRET, agents: [], reglages: EQUIPE }).etape_suivante).toBe('creer_agent');
  });

  it('un brouillon à qui il manque des choses : completer_agent, et ses manques sont dits', () => {
    const e = etatMiseEnService({ ...PRET, agents: [{ id: 'a2', label: 'Brouillon', status: 'draft', nbManques: 3 }], reglages: EQUIPE });
    expect(e.etape_suivante).toBe('completer_agent');
    expect(e.agents?.a_completer).toEqual([{ id: 'a2', label: 'Brouillon', nb_manques: 3 }]);
  });

  it('un brouillon complet, ou un agent désactivé : activer_agent', () => {
    expect(etatMiseEnService({ ...PRET, agents: [{ id: 'a2', label: 'B', status: 'draft', nbManques: 0 }], reglages: EQUIPE }).etape_suivante)
      .toBe('activer_agent');
    expect(etatMiseEnService({ ...PRET, agents: [{ id: 'a3', label: 'D', status: 'disabled', nbManques: null }], reglages: EQUIPE }).etape_suivante)
      .toBe('activer_agent');
  });

  it('un agent actif, mais personne ne répond automatiquement : choisir_repondeur', () => {
    expect(etatMiseEnService({ ...PRET, reglages: EQUIPE }).etape_suivante).toBe('choisir_repondeur');
  });

  it('🔴 un répondeur CHOISI (agent de Meta, scénario, application) compte comme fait : jamais poussé à le défaire', () => {
    const fonctions: Fonction[] = ['agent_meta', 'scenarios'];
    const pro = { offre: 'pro' as const, fonctions };
    for (const reglages of [
      { ...EQUIPE, repondeurMode: 'mba' as const, mbaEnabled: true },
      { ...EQUIPE, repondeurMode: 'scenario' as const, repondeurWorkflowId: 'w' },
      { ...EQUIPE, repondeurMode: 'application' as const, repondeurAdresseId: 'ad' },
    ]) {
      const e = etatMiseEnService({ ...PRET, offre: pro, reglages });
      expect(e.etape_suivante, reglages.repondeurMode).toBe('pret');
    }
  });

  it('🔴 l’agent de Meta gelé par la Free : il se lit « equipe », reste un choix, et le gel est dit (jamais « choisir_repondeur »)', () => {
    const e = etatMiseEnService({ ...PRET, reglages: { ...EQUIPE, repondeurMode: 'mba', mbaEnabled: true } });
    expect(e.repondeur).toEqual({ mode: 'equipe', mode_choisi: 'mba', agent_id: null, workflow_id: null, delai_heures: null, adresse_id: null });
    expect(e.avertissements).toContain('repondeur_gele_par_l_offre');
    expect(e.etape_suivante).toBe('pret');
  });

  it('🔴 relecture (7g-1) : la cible du mode qui répond, chacune dans son mode seulement, comme agent_id', () => {
    const pro = { offre: 'pro' as const, fonctions: ['agent_meta', 'scenarios'] as Fonction[] };
    const scenario = { ...EQUIPE, repondeurMode: 'scenario' as const, repondeurWorkflowId: 'w1', repondeurDelaiScenarioS: 2 * 86_400 };
    expect(etatMiseEnService({ ...PRET, offre: pro, reglages: scenario }).repondeur).toEqual({
      mode: 'scenario', mode_choisi: 'scenario', agent_id: null, workflow_id: 'w1', delai_heures: 48, adresse_id: null,
    });
    const application = { ...EQUIPE, repondeurMode: 'application' as const, repondeurAdresseId: 'ad1', repondeurDelaiScenarioS: 3600 };
    expect(etatMiseEnService({ ...PRET, offre: pro, reglages: application }).repondeur).toEqual({
      mode: 'application', mode_choisi: 'application', agent_id: null, workflow_id: null, delai_heures: null, adresse_id: 'ad1',
    });
    // Un scénario gelé par la Free se lit « equipe » : ni son scénario ni son délai ne sont rendus comme s'il répondait.
    expect(etatMiseEnService({ ...PRET, reglages: scenario }).repondeur).toEqual({
      mode: 'equipe', mode_choisi: 'scenario', agent_id: null, workflow_id: null, delai_heures: null, adresse_id: null,
    });
    // Une lecture sans délai (un faux, une ancienne forme) : null, jamais NaN.
    const sansDelai = { ...EQUIPE, repondeurMode: 'scenario' as const, repondeurWorkflowId: 'w1' };
    expect(etatMiseEnService({ ...PRET, offre: pro, reglages: sansDelai }).repondeur).toMatchObject({ workflow_id: 'w1', delai_heures: null });
  });

  it('🔴 un répondeur choisi SANS agent IA : ni creer_agent ni choisir_repondeur, la bulle puis prêt', () => {
    const fonctions: Fonction[] = ['agent_meta', 'scenarios'];
    for (const reglages of [
      { ...EQUIPE, repondeurMode: 'mba' as const, mbaEnabled: true },
      { ...EQUIPE, repondeurMode: 'scenario' as const, repondeurWorkflowId: 'w' },
      { ...EQUIPE, repondeurMode: 'application' as const, repondeurAdresseId: 'ad' },
    ]) {
      const base = { ...PRET, offre: { offre: 'pro' as const, fonctions }, reglages, agents: [] };
      expect(etatMiseEnService({ ...base, widgets: [] }).etape_suivante, reglages.repondeurMode).toBe('poser_bulle');
      expect(etatMiseEnService(base).etape_suivante, reglages.repondeurMode).toBe('pret');
    }
  });

  it('une session reprise repart du brouillon en cours, pas de l’agent désactivé', () => {
    const e = etatMiseEnService({ ...PRET, reglages: EQUIPE, agents: [
      { id: 'v1', label: 'v1', status: 'disabled', nbManques: null },
      { id: 'v2', label: 'v2', status: 'draft', nbManques: 2 },
    ] });
    expect(e.etape_suivante).toBe('completer_agent');
  });

  it('aucune bulle allumée : poser_bulle', () => {
    expect(etatMiseEnService({ ...PRET, widgets: [] }).etape_suivante).toBe('poser_bulle');
    expect(etatMiseEnService({ ...PRET, widgets: [{ id: 'w', nom: 'x', actif: false }] }).etape_suivante).toBe('poser_bulle');
  });

  it('un crédit épuisé est dit, sans changer l’étape', () => {
    const e = etatMiseEnService({ ...PRET, soldeMicroEur: 0 });
    expect(e.etape_suivante).toBe('pret');
    expect(e.avertissements).toContain('credit_epuise');
  });

  it('🔴 une lecture manquée ne décide de rien : l’étape qu’elle aurait pu dire est sautée, et le manque est dit', () => {
    const e = etatMiseEnService({ ...PRET, numero: null, agents: null });
    expect(e.numero).toBeNull();
    expect(e.agents).toBeNull();
    expect(e.etape_suivante).toBe('pret');
    expect(e.avertissements).toEqual(expect.arrayContaining(['lecture_manquee:numero', 'lecture_manquee:agents']));
  });

  it('chaque étape suggère des outils qui existent au catalogue', () => {
    for (const [etape, outils] of Object.entries(OUTILS_DE_L_ETAPE)) {
      for (const o of outils) expect(Object.keys(CATALOGUE_MCP), `${etape} -> ${o}`).toContain(o);
    }
    expect(etatMiseEnService({ ...PRET, widgets: [] }).outils_suggeres).toEqual(['create_widget']);
  });
});

describe('la lecture, sur des faux', () => {
  function deps(o: {
    panne?: 'numero' | 'agents' | 'credit' | 'espace' | 'bien_demarrer' | 'boutons'; lus?: string[]; soldeWa?: number; illimite?: boolean; creditIa?: EtatCreditIa;
    /** Les pages du oui ouvertes que le dépôt rend (plan `2026-12-07-boutons-en-attente.md`) ; par défaut, aucune. */
    boutons?: Array<{ id: string; libelle: string; expireLe: string }>;
    /** La borne demandée au dépôt, notée. */
    limites?: number[];
    /** La checklist « Bien démarrer » (B10, livraison 7g-1) ; par défaut, le numéro seul. */
    demarrage?: EtatDemarrage;
    /** L'option du Crédit WhatsApp (lot B) : payée sans ligne, elle attend sa ligne. */
    option?: { places: number; statut: 'actif' | 'en_retard' | 'resilie' }; numero?: EtatConnexion;
    /** Les numéros de l'espace et s'ils gardent l'application (jaune 2 du lot B). */
    numeros?: Array<{ coexistence: boolean; delie: boolean }>;
    /** Un numéro connecté avec sa carte chez Meta (décision du 2026-11-13) ; par défaut, aucun. */
    numeroAvecCarte?: boolean;
  } = {}): DepsMiseEnService {
    const casse = (quoi: string) => async () => { throw new Error(`panne ${quoi}`); };
    // Chaque source note l'espace qu'on lui demande : l'isolation se vérifie sur toutes.
    const lu = <T>(source: string, v: T) => async (t: string) => { o.lus?.push(`${source}:${t}`); return v; };
    return {
      offre: { vue: lu('offre', { offre: 'free' as const, fonctions: [] }) },
      numero: { etat: o.panne === 'numero' ? casse('numero') : lu('numero', o.numero ?? NUMERO_CONNECTE) },
      agentIa: {
        gestion: {
          agents: {
            listToutes: o.panne === 'agents' ? casse('agents') : lu('agents', [
              { id: '0b8b2a3e-1c4d-4e5f-8a9b-0c1d2e3f4a5b', label: 'Accueil', status: 'draft' as const, sorties: [], modele: 'm' },
            ]),
          },
          creditIa: { etat: o.panne === 'credit' ? casse('credit') : lu('credit', o.creditIa ?? ETAT_PREPAYE) },
          etatPourLint: async (t: string) => { o.lus?.push(`manques:${t}`); return null; },
        },
        repondeur: { reglages: { get: lu('repondeur', { ...EQUIPE, repondeurDelaiScenarioS: 0 }) } },
        // Sur la ligne seulement quand le test donne un solde du Crédit WhatsApp ; illimité, une Entreprise.
        creditWhatsapp: {
          surLaLigne: async () => o.soldeWa !== undefined,
          vue: {
            solde: async () => o.soldeWa ?? 0, conditions: async () => ({ openBar: o.illimite === true }),
            lignes: lu('lignes_credit', []),
            // Aucun numéro arrivé par la fenêtre du partenaire : l'hypothèse dite (`attendLigne` est requis).
            numeros: lu('numeros_credit', (o.numeros ?? []).map((n) => ({ ...n, attendLigne: false }))),
          },
          // L'état de la ligne (lot B) : un Pro dont l'option se prend (V1 du 2026-11-10), son option seulement si le test
          // la donne.
          option: {
            offre: lu('offre_ligne', 'pro' as const), optionPrenable: lu('option_prenable', true),
            options: { enCours: lu('option_credit', o.option ?? null) },
            numeroAvecCarte: lu('numero_avec_carte', o.numeroAvecCarte ?? false),
          },
        },
      },
      widgets: { gestion: { widgets: { lister: lu('bulles', []) } } },
      // Le nom de l'espace (B10, livraison 7e-2) ; illisible quand le test le casse.
      compte: { espace: { users: { getTenantName: o.panne === 'espace' ? casse('espace') : lu('espace', 'Boutique d’essai') } } },
      // La checklist « Bien démarrer » (B10, livraison 7g-1) ; illisible quand le test la casse.
      demarrage: { etat: o.panne === 'bien_demarrer' ? casse('bien_demarrer') : lu('bien_demarrer', o.demarrage ?? DEMARRAGE_NUMERO) },
      // Les pages du oui ouvertes : une classe dont la méthode lit `this`, comme le vrai dépôt (appelée sur son objet).
      misesEnLigne: {
        store: new (class {
          constructor(private readonly lignes: Array<{ id: string; libelle: string; expireLe: string }>) {}
          async ouvertes(t: string, limite: number) {
            if (o.panne === 'boutons') throw new Error('panne boutons');
            o.lus?.push(`boutons_en_attente:${t}`);
            o.limites?.push(limite);
            return this.lignes;
          }
        })(o.boutons ?? []),
      },
    };
  }

  it('🔴 chaque source est lue pour l’espace demandé, et lui seul', async () => {
    const lus: string[] = [];
    await lireMiseEnService(deps({ lus }), 't1');
    expect(lus.sort()).toEqual([
      'agents:t1', 'bien_demarrer:t1', 'boutons_en_attente:t1', 'bulles:t1', 'credit:t1', 'espace:t1', 'lignes_credit:t1', 'manques:t1', 'numero:t1', 'numero_avec_carte:t1',
      'numeros_credit:t1', 'offre:t1', 'offre_ligne:t1', 'option_credit:t1', 'option_prenable:t1', 'repondeur:t1',
    ]);
  });

  it('🔴 les boutons en attente : ceux du dépôt, sous les noms de l’outil qui les a préparés, et la borne annoncée', async () => {
    const id = '7e82ad0f-6bdf-4e70-bb1d-732d2242e6f6';
    const limites: number[] = [];
    const e = await lireMiseEnService(deps({ limites, boutons: [{ id, libelle: 'Activer sur WhatsApp', expireLe: '2026-12-08T20:46:00.000Z' }] }), 't1');
    expect(e.boutons_en_attente).toEqual([{
      go_live_id: id, bouton: 'Activer sur WhatsApp', lien: adresseEcran(ECRANS.miseEnLigne(id)), expire_le: '2026-12-08T20:46:00.000Z',
    }]);
    expect(e.boutons_en_attente![0]!.lien).toContain(`/mise-en-ligne?id=${id}`);
    expect(limites).toEqual([BOUTONS_EN_ATTENTE_MAX]);
    expect(CATALOGUE_MCP).toHaveProperty('get_setup_state');
    expect(OUTILS.find((o) => o.nom === 'get_setup_state')!.description).toContain(`the ${BOUTONS_EN_ATTENTE_MAX} most recent`);
    expect((await lireMiseEnService(deps(), 't1')).boutons_en_attente).toEqual([]);
  });

  it('🔴 les boutons en attente ne changent jamais l’étape suivante ; illisibles, ils valent null et n’arrêtent rien', async () => {
    const id = '7e82ad0f-6bdf-4e70-bb1d-732d2242e6f6';
    const [sans, avec, panne] = await Promise.all([
      lireMiseEnService(deps(), 't1'),
      lireMiseEnService(deps({ boutons: [{ id, libelle: 'Faire répondre l’agent IA', expireLe: '2026-12-08T20:46:00.000Z' }] }), 't1'),
      lireMiseEnService(deps({ panne: 'boutons' }), 't1'),
    ]);
    expect([avec.etape_suivante, panne.etape_suivante]).toEqual([sans.etape_suivante, sans.etape_suivante]);
    expect(avec.avertissements).toEqual(sans.avertissements);
    expect(panne.avertissements).toEqual(sans.avertissements);
    expect(panne.boutons_en_attente).toBeNull();
    expect(panne.nom_espace).toBe('Boutique d’essai');
  });

  it('le nom de l’espace est rendu (B10, livraison 7e-2) ; illisible, il vaut null et n’arrête rien', async () => {
    const e = await lireMiseEnService(deps(), 't1');
    expect(e.nom_espace).toBe('Boutique d’essai');
    const panne = await lireMiseEnService(deps({ panne: 'espace' }), 't1');
    expect(panne.nom_espace).toBeNull();
    expect(panne.etape_suivante).toBe(e.etape_suivante);
  });

  it('🔴 « Bien démarrer » (B10, livraison 7g-1) : les cinq oui ou non de la checklist, sous les noms de l’outil', async () => {
    const tout: EtatDemarrage = { numero: true, outil: true, scenarioOuCampagne: true, agent: false, bulle: true };
    expect((await lireMiseEnService(deps({ demarrage: tout }), 't1')).bien_demarrer).toEqual({
      numero: true, outil: true, scenario_ou_campagne: true, agent: false, bulle: true,
    });
    expect((await lireMiseEnService(deps(), 't1')).bien_demarrer).toEqual({
      numero: true, outil: false, scenario_ou_campagne: false, agent: false, bulle: false,
    });
  });

  it('🔴 le chat du site compte comme un canal : une bulle allumée qui l’ouvre, là où il est permis ; la checklist le dit (2026-12-24)', async () => {
    const bulle = (o: { ouvre: 'site' | 'whatsapp'; actif: boolean }) => ({ id: 'w1', nom: 'Site', ...o }) as WidgetRow;
    const etat = (w: WidgetRow, permis: boolean) => lireMiseEnService({
      ...deps({ demarrage: { ...DEMARRAGE_NUMERO, numero: false, ...(permis ? { chat: true as const } : {}) } }),
      numero: { etat: async () => SANS_NUMERO },
      widgets: { gestion: { widgets: { lister: async () => [w] } }, ...(permis ? { chatDuSite: (t: string) => t === 't1' } : {}) },
    }, 't1');
    const ouvert = await etat(bulle({ ouvre: 'site', actif: true }), true);
    expect(ouvert.etape_suivante).toBe('completer_agent');
    expect(ouvert.bien_demarrer).toEqual({ numero: false, outil: false, scenario_ou_campagne: false, agent: false, bulle: false, chat: true });
    for (const [w, permis] of [
      [bulle({ ouvre: 'site', actif: false }), true], [bulle({ ouvre: 'whatsapp', actif: true }), true], [bulle({ ouvre: 'site', actif: true }), false],
    ] as const) expect((await etat(w, permis)).etape_suivante).toBe('connecter_numero');
  });

  it('🔴 « Bien démarrer » ne change jamais l’étape suivante, ni les avertissements ; illisible, il vaut null et n’arrête rien', async () => {
    const rien: EtatDemarrage = { numero: false, outil: false, scenarioOuCampagne: false, agent: false, bulle: false };
    const tout: EtatDemarrage = { numero: true, outil: true, scenarioOuCampagne: true, agent: true, bulle: true };
    const [a, b, panne] = await Promise.all([
      lireMiseEnService(deps({ demarrage: rien }), 't1'), lireMiseEnService(deps({ demarrage: tout }), 't1'),
      lireMiseEnService(deps({ panne: 'bien_demarrer' }), 't1'),
    ]);
    // L'espace des faux a un brouillon d'agent à compléter : la checklist « agent : oui » ne le fait pas sauter.
    expect([a.etape_suivante, b.etape_suivante, panne.etape_suivante]).toEqual(['completer_agent', 'completer_agent', 'completer_agent']);
    expect(b.avertissements).toEqual(a.avertissements);
    expect(panne.bien_demarrer).toBeNull();
    // Rien d'autre ne manque : la checklist n'est pas une source de l'étape, sa panne n'en saute aucune.
    expect(panne.avertissements).toEqual(a.avertissements);
    expect(panne.nom_espace).toBe('Boutique d’essai');
  });

  it('🔴 une option payée qui attend sa ligne (lot B) : Claude ne dit pas d’enregistrer une carte chez Meta', async () => {
    const bloque = { ...NUMERO_CONNECTE, connecte: { chiffres: '33612345678', aActiver: false, paiementBloque: true } };
    expect((await lireMiseEnService(deps({ numero: bloque }), 't1')).avertissements).toContain('carte_meta_a_regler');
    const enAttente = await lireMiseEnService(deps({ numero: bloque, option: { places: 1, statut: 'actif' } }), 't1');
    expect(enAttente.avertissements).not.toContain('carte_meta_a_regler');
    // 🔴 Son numéro garde l'application (jaune 2) : la ligne ne le couvrira pas, la carte chez Meta reste à régler.
    const avecApplication = await lireMiseEnService(deps({ numero: bloque, option: { places: 1, statut: 'actif' }, numeros: [{ coexistence: true, delie: false }] }), 't1');
    expect(avecApplication.avertissements).toContain('carte_meta_a_regler');
    // 🔴 Son numéro est connecté avec sa carte chez Meta (décision du 2026-11-13) : la ligne ne le prendra jamais, l'option
    // payée ne l'attend pas, sa carte reste à régler.
    const avecCarte = await lireMiseEnService(deps({ numero: bloque, option: { places: 1, statut: 'actif' }, numeroAvecCarte: true }), 't1');
    expect(avecCarte.avertissements).toContain('carte_meta_a_regler');
  });

  it('assemble les lectures, une par source', async () => {
    const e = await lireMiseEnService(deps(), 't1');
    expect(e.offre).toBe('free');
    expect(e.credit_eur).toBe(0.5);
    expect(e.numero?.connecte).toBe(true);
    // Les manques d'un brouillon viennent de la lecture de la console ; illisibles, ils sont null et l'agent reste à compléter.
    expect(e.agents?.a_completer).toEqual([{ id: '0b8b2a3e-1c4d-4e5f-8a9b-0c1d2e3f4a5b', label: 'Accueil', nb_manques: null }]);
    expect(e.etape_suivante).toBe('completer_agent');
  });

  it('🔴 une source en panne ne fait pas échouer l’outil', async () => {
    for (const panne of ['numero', 'agents', 'credit'] as const) {
      const e = await lireMiseEnService(deps({ panne }), 't1');
      expect(e.avertissements.some((a) => a.startsWith('lecture_manquee:')), panne).toBe(true);
    }
  });

  it('🔴 le Crédit WhatsApp à zéro d’un espace sur la ligne est signalé ; positif, ou hors ligne, il ne l’est pas', async () => {
    expect((await lireMiseEnService(deps({ soldeWa: 0 }), 't1')).avertissements).toContain('credit_whatsapp_epuise');
    expect((await lireMiseEnService(deps({ soldeWa: -1 }), 't1')).avertissements).toContain('credit_whatsapp_epuise');
    // 🔴 Un reste positif sous un euro aussi : il ne couvre plus le prix d'un message (relecture du lot 2).
    expect((await lireMiseEnService(deps({ soldeWa: 999_999 }), 't1')).avertissements).toContain('credit_whatsapp_epuise');
    expect((await lireMiseEnService(deps({ soldeWa: 1_000_000 }), 't1')).avertissements).not.toContain('credit_whatsapp_epuise');
    expect((await lireMiseEnService(deps(), 't1')).avertissements).not.toContain('credit_whatsapp_epuise');
  });

  it('🔴 une Entreprise sur la ligne, illimitée, n’est JAMAIS avertie, même à solde nul : son solde ne bouge pas et n’arrête rien', async () => {
    for (const soldeWa of [0, -1, 999_999]) {
      expect((await lireMiseEnService(deps({ soldeWa, illimite: true }), 't1')).avertissements, String(soldeWa)).not.toContain('credit_whatsapp_epuise');
    }
  });

  it('🔴 le Crédit IA d’une Entreprise : illimité, jamais « épuisé » à solde nul, et son plafond du mois atteint le dit', async () => {
    const entreprise: EtatCreditIa = { acces: 'ok', illimite: true, soldeMicroEur: 0, consommationDuMoisMicroEur: 1_380_000, plafondMicroEur: 100_000_000, agence: null };
    const sous = await lireMiseEnService(deps({ creditIa: entreprise }), 't1');
    expect(sous).toMatchObject({ credit_eur: null, credit_illimite: true });
    expect(sous.avertissements).not.toContain('credit_epuise');
    expect(sous.avertissements).not.toContain('plafond_ia_atteint');
    const auPlafond = await lireMiseEnService(deps({ creditIa: { ...entreprise, acces: 'plafond' } }), 't1');
    expect(auPlafond.avertissements).toContain('plafond_ia_atteint');
    expect(auPlafond.avertissements).not.toContain('credit_epuise');
    // La preuve inverse : un prépayé à sec est toujours « épuisé », et ne porte pas la clé de l'illimité.
    const sec = await lireMiseEnService(deps({ creditIa: { acces: 'epuise', illimite: false, soldeMicroEur: 0, consommationDuMoisMicroEur: 0, plafondMicroEur: null, agence: null } }), 't1');
    expect(sec.avertissements).toContain('credit_epuise');
    expect(sec).not.toHaveProperty('credit_illimite');
    // 0373 : un client d'agence n'a pas de solde. Ni montant, ni « épuisé » : il n'a rien à recharger.
    const marchand = await lireMiseEnService(deps({ creditIa: { ...ETAT_PREPAYE, acces: 'agence', soldeMicroEur: 0, agence: { nom: 'Agence', mode: 'aucune', pourcentUtilise: null } } }), 't1');
    expect(marchand.credit_eur).toBeNull();
    expect(marchand.avertissements).not.toContain('credit_epuise');
    // Ni « illisible » : Claude relirait sans fin un solde qui n'existe pas (Julien, essai 456).
    expect(marchand.avertissements).not.toContain('lecture_manquee:credit');
  });
});

describe('l’outil get_setup_state', () => {
  const outil = OUTILS.find((o) => o.nom === 'get_setup_state');

  it('🔴 en lecture (mcp:read), sans argument, ouvert à une clé d’API comme à une personne, et dans toutes les offres', () => {
    expect(outil).toBeDefined();
    expect(outil!.scope).toBe('mcp:read');
    expect(outil!.exigePersonne).not.toBe(true);
    expect(outil!.fonction).toBeNull();
    expect(outil!.entree).toEqual({ type: 'object', properties: {} });
    expect(outil!.annotations.readOnlyHint).toBe(true);
  });

  it('🔴 sa description nomme CHAQUE avertissement que l’outil peut rendre (relecture du lot 2 du Crédit WhatsApp)', () => {
    // Un avertissement que la description tait, Claude le reçoit sans savoir quoi en faire.
    for (const a of AVERTISSEMENTS) expect(outil!.description, a).toContain(a);
  });

  it('il lit l’espace du jeton, et sa description nomme chaque étape et ses outils', async () => {
    const lus: string[] = [];
    const d = {
      offre: { vue: async (t: string) => { lus.push(t); return { offre: 'free' as const, fonctions: [] }; } },
      numero: { etat: async () => SANS_NUMERO },
      agentIa: {
        gestion: { agents: { listToutes: async () => [] }, creditIa: { etat: async () => ({ ...ETAT_PREPAYE, acces: 'epuise' as const, soldeMicroEur: 0 }) }, etatPourLint: async () => null },
        repondeur: { reglages: { get: async () => ({ ...EQUIPE, repondeurDelaiScenarioS: 86_400 }) } },
        creditWhatsapp: {
          surLaLigne: async () => false,
          vue: { solde: async () => 0, conditions: async () => ({ openBar: false }), lignes: async () => [], numeros: async () => [] },
          option: {
            offre: async () => 'base' as const, optionPrenable: async () => false, options: { enCours: async () => null },
            numeroAvecCarte: async () => false,
          },
        },
      },
      widgets: { gestion: { widgets: { lister: async () => [] } } },
      compte: { espace: { users: { getTenantName: async () => 'Espace' } } },
      demarrage: { etat: async (t: string) => { lus.push(t); return DEMARRAGE_NUMERO; } },
      misesEnLigne: { store: { ouvertes: async () => [] } },
    } satisfies DepsMiseEnService;
    const r = await outil!.executer(d as unknown as DepsMcp, 't1', {}, null) as { etape_suivante: string; bien_demarrer: unknown };
    expect(lus).toEqual(['t1', 't1']);
    expect(r.etape_suivante).toBe('connecter_numero');
    expect(r.bien_demarrer).toEqual({ numero: true, outil: false, scenario_ou_campagne: false, agent: false, bulle: false });
    for (const [etape, outils] of Object.entries(OUTILS_DE_L_ETAPE)) {
      expect(outil!.description, etape).toContain(etape);
      for (const o of outils) expect(outil!.description, o).toContain(o);
    }
  });
});
