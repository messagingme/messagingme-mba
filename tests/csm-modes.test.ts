import { describe, it, expect } from 'vitest';
import {
  AVERTISSEMENTS, OUTILS_DE_L_ETAPE, bienDemarrerDe, etatMiseEnService, type LecturesMiseEnService,
} from '../src/mcp/mise-en-service';
import type { EtatConnexion } from '../src/otp/etat-connexion';
import type { ReglageDuRepondeur } from '../src/repondeur/mode';
import type { EtatDemarrage } from '../src/demarrage/store.pg';
import { MODE_DE_L_ETAPE, PLACE_DE_L_AVERTISSEMENT, bilanDeSante, etapeDeSeance, modeDeSeance } from '../src/csm/modes';

/**
 * LES TROIS MODES ET LE BILAN DE SANTÉ DU CSM (lot 2, livraison 1), lus sur le résultat de `get_setup_state` : chaque cas
 * est CONSTRUIT par `etatMiseEnService` sur de fausses lectures, puis complété comme `lireMiseEnService` le complète (le
 * nom de l'espace, la checklist « Bien démarrer » par `bienDemarrerDe`), jamais recopié à la main. Un changement de la
 * règle de l'étape suivante se voit donc ici aussi.
 */

const NUMERO_CONNECTE: EtatConnexion = {
  fourni: null, code: null, connecte: { chiffres: '33612345678', aActiver: false }, abonnement: null, inclusDansLePro: false,
};
const EQUIPE: ReglageDuRepondeur = {
  mbaEnabled: false, repondeurMode: 'equipe', repondeurAgentId: null, repondeurWorkflowId: null, repondeurAdresseId: null,
};
/** Un espace dont la mise en service est faite : numéro connecté, un agent actif qui répond, une bulle allumée, du crédit. */
const EN_SERVICE: LecturesMiseEnService = {
  offre: { offre: 'free', fonctions: [] },
  soldeMicroEur: 1_000_000,
  numero: NUMERO_CONNECTE,
  agents: [{ id: 'a1', label: 'Accueil', status: 'active', nbManques: null }],
  reglages: { ...EQUIPE, repondeurMode: 'agent', repondeurAgentId: 'a1' },
  widgets: [{ id: 'w1', nom: 'Site', actif: true }],
};
/** La checklist d'un espace qui a publié un scénario (`PgDemarrageStore.etat`). */
const AVEC_SCENARIO: EtatDemarrage = { numero: true, outil: false, scenarioOuCampagne: true, agent: true, bulle: true };
const SANS_SCENARIO: EtatDemarrage = { ...AVEC_SCENARIO, scenarioOuCampagne: false };

/** Le résultat de `get_setup_state` sur ces lectures ; `null` pour la checklist ou le nom : leur lecture a échoué. */
function resultat(l: Partial<LecturesMiseEnService>, demarrage: EtatDemarrage | null = AVEC_SCENARIO, nom: string | null = 'Espace') {
  return { nom_espace: nom, ...etatMiseEnService({ ...EN_SERVICE, ...l }), bien_demarrer: demarrage === null ? null : bienDemarrerDe(demarrage) };
}

describe('chaque étape et chaque avertissement de get_setup_state a sa place', () => {
  it('🔴 un mode pour chaque étape, plus les premiers scénarios ; une place au bilan pour chaque avertissement', () => {
    // Le `satisfies Record` les tient à la compilation ; ici, la même chose vue à l'exécution.
    expect(Object.keys(MODE_DE_L_ETAPE).sort()).toEqual([...Object.keys(OUTILS_DE_L_ETAPE), 'premiers_scenarios'].sort());
    expect(Object.keys(PLACE_DE_L_AVERTISSEMENT).sort()).toEqual([...AVERTISSEMENTS].sort());
  });
});

describe('le mode de la séance', () => {
  it('🔴 sans numéro : brancher', () => {
    const e = resultat({ numero: { ...NUMERO_CONNECTE, connecte: null }, agents: [] });
    expect(e.etape_suivante).toBe('connecter_numero');
    expect(modeDeSeance(e)).toBe('brancher');
    expect(bilanDeSante(e)).toEqual({ alertes: [], aRelire: [] });
  });

  it('🔴 un numéro à activer : brancher, et le bilan ne le redit pas (l’étape le mène)', () => {
    const e = resultat({ numero: { ...NUMERO_CONNECTE, connecte: { chiffres: '336', aActiver: true } } });
    expect(e.etape_suivante).toBe('activer_numero');
    expect(e.avertissements).toContain('numero_a_activer');
    expect(modeDeSeance(e)).toBe('brancher');
    expect(bilanDeSante(e).alertes).toEqual([]);
  });

  it('🔴 un agent à faire : prendre en main', () => {
    const e = resultat({ agents: [], reglages: EQUIPE }, SANS_SCENARIO);
    expect(e.etape_suivante).toBe('creer_agent');
    expect(modeDeSeance(e)).toBe('prendre_en_main');
  });

  it('une bulle à poser, même avec un scénario publié : prendre en main', () => {
    const e = resultat({ widgets: [] });
    expect(e.etape_suivante).toBe('poser_bulle');
    expect(modeDeSeance(e)).toBe('prendre_en_main');
  });

  it('🔴 prêt sans scénario publié ni campagne lancée : les premiers scénarios, prendre en main', () => {
    const e = resultat({}, SANS_SCENARIO);
    expect(e.etape_suivante).toBe('pret');
    expect(etapeDeSeance(e)).toBe('premiers_scenarios');
    expect(modeDeSeance(e)).toBe('prendre_en_main');
  });

  it('🔴 prêt avec un scénario publié : le projet', () => {
    const e = resultat({});
    expect(etapeDeSeance(e)).toBe('pret');
    expect(modeDeSeance(e)).toBe('projet');
  });
});

describe('le bilan de santé, quel que soit le mode', () => {
  it('🔴 une alerte présente passe avant la demande, même dans un espace en projet', () => {
    const e = resultat({ numero: { ...NUMERO_CONNECTE, connecte: { chiffres: '336', aActiver: false, paiementBloque: true } } });
    expect(modeDeSeance(e)).toBe('projet');
    expect(bilanDeSante(e)).toEqual({ alertes: ['carte_meta_a_regler'], aRelire: [] });
  });

  it('🔴 chaque alerte, dans l’ordre de l’outil : numéro coupé, crédits épuisés, répondeur gelé par l’offre', () => {
    const e = resultat({
      numero: { ...NUMERO_CONNECTE, application: { statut: 'banni', numero: '336' } },
      reglages: { ...EQUIPE, repondeurMode: 'mba', mbaEnabled: true },
      soldeMicroEur: 0,
      soldeWhatsappMicroEur: 0,
    });
    expect(bilanDeSante(e).alertes).toEqual(['numero_coupe', 'repondeur_gele_par_l_offre', 'credit_epuise', 'credit_whatsapp_epuise']);
    const autres = resultat({ numero: { ...NUMERO_CONNECTE, application: { statut: 'sommeil', numero: '336' } }, creditIa: { illimite: true, plafondAtteint: true } });
    expect(bilanDeSante(autres).alertes).toEqual(['numero_en_sommeil', 'plafond_ia_atteint']);
  });

  it('🔴 une lecture manquée se dit et se relit : sa source, la checklist et le nom de l’espace illisibles compris', () => {
    const e = resultat({ numero: null }, null, null);
    expect(e.avertissements).toEqual(['lecture_manquee:numero']);
    expect(bilanDeSante(e)).toEqual({ alertes: [], aRelire: ['numero', 'bien_demarrer', 'espace'] });
    // Les boutons en attente illisibles (plan `2026-12-07-boutons-en-attente.md`) se relisent aussi ; absents, rien.
    expect(bilanDeSante({ ...e, boutons_en_attente: null }).aRelire).toEqual(['numero', 'bien_demarrer', 'espace', 'boutons_en_attente']);
    expect(bilanDeSante({ ...e, boutons_en_attente: [] }).aRelire).toEqual(['numero', 'bien_demarrer', 'espace']);
    // Le mode se lit sur ce qui a été lu : la checklist illisible laisse l'étape de l'outil.
    expect(etapeDeSeance(e)).toBe('pret');
  });

  it('🔴 un avertissement que le module ne connaît pas (un serveur plus récent) est une alerte, jamais tu', () => {
    const e = resultat({});
    expect(bilanDeSante({ ...e, avertissements: ['avertissement_neuf', 'constructor'] }).alertes).toEqual(['avertissement_neuf', 'constructor']);
  });
});
