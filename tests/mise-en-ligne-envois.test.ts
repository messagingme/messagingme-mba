import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { FicheASupprimer } from '../src/crm/contact-store.pg';

/**
 * LES ENVOIS AU OUI (lot 1 du CSM virtuel, B8, plan `docs/superpowers/plans/2026-11-26-csm-lot1-h-envois-au-oui.md`) : une
 * campagne ne part, et des contacts ne s'effacent, que sur le clic d'un admin, qui relit ce qui a été montré ; une
 * exécution coupée se reprend sans rien renvoyer. Le lancement et l'effacement réels sont ceux de la console
 * (`lancerCampagne`, `effacerContacts`) : ici des espions, pour compter ce qui part.
 */
const lancements = vi.hoisted(() => ({
  appels: [] as Array<{ campagne: string; quand: Date | null }>,
  issue: null as unknown,
  /** Après un lancement réussi : ce que la base en a fait (le run a démarré). */
  apres: null as null | (() => void),
  /** Avant de lever : ce que la base a fait de la campagne (la coupure tombe APRÈS le lancement). */
  panne: null as null | (() => void),
}));
vi.mock('../src/campaign/lancement', async (orig) => ({
  ...(await orig<typeof import('../src/campaign/lancement')>()),
  lancerCampagne: vi.fn(async (_d: unknown, _t: string, campagne: string, quand: Date | null) => {
    lancements.appels.push({ campagne, quand });
    if (lancements.panne) { const p = lancements.panne; lancements.panne = null; p(); throw new Error('coupure'); }
    if (lancements.apres) { const a = lancements.apres; lancements.apres = null; a(); }
    return lancements.issue ?? (quand ? { ok: true, programmee: quand } : { ok: true, enfilee: true, reprise: false });
  }),
}));
const effacements = vi.hoisted(() => ({
  appels: [] as string[][],
  refus: null as null | { max: number },
  /** Les fiches vivantes de l'espace, que l'effacement retire. */
  fiches: new Map<string, FicheASupprimer>(),
  /** Coupé après la première fiche effacée. */
  panne: false,
}));
vi.mock('../src/crm/effacement', async (orig) => ({
  ...(await orig<typeof import('../src/crm/effacement')>()),
  effacerContacts: vi.fn(async (_d: unknown, _t: string, ids: readonly string[]) => {
    effacements.appels.push([...ids]);
    if (effacements.refus) return { ok: false, max: effacements.refus.max };
    if (effacements.panne) { effacements.panne = false; effacements.fiches.delete(ids[0]!); throw new Error('coupure'); }
    for (const id of ids) effacements.fiches.delete(id);
    return { ok: true, bilan: { purges: ids.length, conversations: 2 * ids.length, messages: 5 * ids.length }, retirerChezMeta: () => {} };
  }),
}));

import { accepter, proposer, reprendre } from '../src/mise-en-ligne/mise-en-ligne';
import type { DepsEnvoisAuOui } from '../src/mise-en-ligne/envois';
import type { EtatConfirme, ScenarioDeCampagne } from '../src/campaign/confirmation';
import type { WorkflowGraph, WorkflowNode } from '../src/workflow/graph';
import { REFUS_HEURES_SANS_OUVERTURE, type MotifDePause } from '../src/campaign/pause';
import type { BusinessHours } from '../src/workflow/conditions';
import { ADMIN, APPEL_DECLARE, AUTRE, BOITE_EMAIL, CSM, MODELE_EMAIL, T, WF, monter } from './mise-en-ligne-fixtures';

const CAMPAGNE = '44444444-4444-4444-8444-444444444444';
const C1 = '55555555-5555-4555-8555-555555555551';
const C2 = '55555555-5555-4555-8555-555555555552';
const C3 = '55555555-5555-4555-8555-555555555553';
const brouillon = (o: Partial<EtatConfirme> = {}): EtatConfirme => ({
  templateName: 'promo_noel', templateLanguage: 'fr', category: 'marketing', prevueLe: null, paramMapping: [], recipientCount: 12, status: 'draft',
  ratePerMinute: 60, reessayer: true,
  // Une campagne de Claude à ses défauts (B10, livraison 9b) : à toute heure, le répondeur de l'espace, sans répartition.
  heuresOuvrees: false, rattrapageHorsHoraires: true, devenir: null, assignation: null, assignationUserId: null, assignationEmail: null,
  assignationNom: null, repondeur: null, repondeurAgentId: null, repondeurAgentNom: null,
  // Une campagne de modèle (B10, livraison 9c) : ni scénario, ni ouverture figée (9d).
  workflowId: null, scenario: null, ouverture: null, scenarioSupprime: false, ...o,
});

/** Des heures d'ouverture : du lundi au vendredi, de 9 h à 18 h (le défaut du serveur), ou aucun jour ouvert. */
const OUVERT = { closed: false, open: '09:00', close: '18:00' };
const FERME = { closed: true, open: '', close: '' };
const HEURES_DU_SERVEUR: BusinessHours = { '0': FERME, '1': OUVERT, '2': OUVERT, '3': OUVERT, '4': OUVERT, '5': OUVERT, '6': FERME };
const JAMAIS_OUVERT: BusinessHours = Object.fromEntries(['0', '1', '2', '3', '4', '5', '6'].map((j) => [j, FERME])) as BusinessHours;

function monterEnvois(o: { offre?: 'base' | 'pro' } = {}) {
  const campagnes = new Map<string, EtatConfirme>();
  const pauses = new Map<string, MotifDePause>();
  /** L'échéance d'une pause (relecture de la 9b). */
  const jusquas = new Map<string, Date>();
  /** Les heures de l'espace, que le clic d'un brouillon aux heures ouvrées relit, et les espaces lus. */
  const horaires = { heures: HEURES_DU_SERVEUR, lus: [] as string[] };
  const envois = {
    campagnes: {
      repo: {
        etatPourConfirmation: async (t: string, id: string) => (t === T ? campagnes.get(id) ?? null : null),
        pauseDe: async (t: string, id: string) => (t === T ? { motif: pauses.get(id) ?? null, jusqua: jusquas.get(id) ?? null } : null),
      },
    },
    horaires: {
      horairesEffectifs: async (t: string) => { horaires.lus.push(t); return { timezone: 'Europe/Paris', businessHours: horaires.heures }; },
    },
    suppression: {
      selection: async (t: string, cible: { ids?: string[] }, limite: number) => (t !== T || !cible.ids
        ? []
        : cible.ids.map((id) => effacements.fiches.get(id)).filter((f): f is FicheASupprimer => f !== undefined).slice(0, limite)),
      effacement: {},
    },
  } as unknown as DepsEnvoisAuOui;
  const m = monter({ envois, ...(o.offre ? { offre: o.offre } : {}) });
  return { ...m, campagnes, pauses, jusquas, horaires };
}

const fiche = (id: string, nom: string): FicheASupprimer => ({ id, profileName: nom, phoneE164: '+33612345678', bsuid: null, createdAt: '2026-01-01T00:00:00.000Z' });

beforeEach(() => {
  lancements.appels.length = 0; lancements.issue = null; lancements.panne = null; lancements.apres = null;
  effacements.appels.length = 0; effacements.refus = null; effacements.panne = false; effacements.fiches.clear();
});

async function proposeeCampagne(m: ReturnType<typeof monterEnvois>): Promise<string> {
  const r = await proposer(m.deps, T, CSM, [{ type: 'campagne', campagne: CAMPAGNE }]);
  if (!r.ok) throw new Error(`refusée : ${r.erreur}`);
  return r.valeur.id;
}

describe('le oui d’une campagne (CSM, B8)', () => {
  it('le bouton nomme l’effet (envoyer, programmer, reprendre) ; le récapitulatif dit le modèle et le nombre', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, brouillon());
    let r = await proposer(m.deps, T, CSM, [{ type: 'campagne', campagne: CAMPAGNE }]);
    expect(r.ok && r.valeur.libelle).toBe('Envoyer à 12 contacts');
    expect(r.ok && r.valeur.recapitulatif.join(' ')).toContain('« promo_noel » (fr, marketing) à 12 contacts');
    m.campagnes.set(CAMPAGNE, brouillon({ prevueLe: new Date(m.horloge.now + 3_600_000).toISOString() }));
    r = await proposer(m.deps, T, CSM, [{ type: 'campagne', campagne: CAMPAGNE }]);
    expect(r.ok && r.valeur.libelle).toBe('Programmer l’envoi à 12 contacts');
    m.campagnes.set(CAMPAGNE, brouillon({ status: 'paused', recipientCount: 1 }));
    r = await proposer(m.deps, T, CSM, [{ type: 'campagne', campagne: CAMPAGNE }]);
    expect(r.ok && r.valeur.libelle).toBe('Reprendre l’envoi à 1 contact');
  });

  it('🔴 rien ne part avant le clic ; le clic lance par le chemin de la console, UNE fois', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, brouillon());
    const id = await proposeeCampagne(m);
    expect(lancements.appels).toEqual([]);
    const v = await accepter(m.deps, T, id, ADMIN);
    expect(lancements.appels).toEqual([{ campagne: CAMPAGNE, quand: null }]);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ type: 'campagne', campagne: CAMPAGNE, resultat: { ok: true, etat: 'envoyee', destinataires: 12 } }] });
    // Un second clic rend le résultat, sans rien relancer.
    await accepter(m.deps, T, id, ADMIN);
    expect(lancements.appels).toHaveLength(1);
  });

  it('🔴 une campagne datée est PROGRAMMÉE à sa date', async () => {
    const m = monterEnvois();
    const date = new Date(m.horloge.now + 3_600_000);
    m.campagnes.set(CAMPAGNE, brouillon({ prevueLe: date.toISOString() }));
    const v = await accepter(m.deps, T, await proposeeCampagne(m), ADMIN);
    expect(lancements.appels).toEqual([{ campagne: CAMPAGNE, quand: date }]);
    expect(v.ok && v.valeur.actions[0]!.resultat).toEqual({ ok: true, etat: 'programmee', destinataires: 12 });
  });

  it('🔴 la reprise d’une campagne en pause repart TOUT DE SUITE : sa date passée ne la fait pas refuser', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, brouillon({ status: 'paused', recipientCount: 4, prevueLe: new Date(m.horloge.now - 86_400_000).toISOString() }));
    const v = await accepter(m.deps, T, await proposeeCampagne(m), ADMIN);
    expect(lancements.appels).toEqual([{ campagne: CAMPAGNE, quand: null }]);
    expect(v.ok && v.valeur.actions[0]!.resultat).toEqual({ ok: true, etat: 'reprise', destinataires: 4 });
  });

  it('🔴 une pause que seul un autre geste lève (numéro délié) : refusée dès la préparation', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, brouillon({ status: 'paused' }));
    m.pauses.set(CAMPAGNE, 'numero_delie');
    const r = await proposer(m.deps, T, CSM, [{ type: 'campagne', campagne: CAMPAGNE }]);
    expect(r).toMatchObject({ ok: false, statut: 409 });
  });

  it('🔴 la campagne a changé depuis le bouton : le clic est refusé, rien ne part', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, brouillon());
    const id = await proposeeCampagne(m);
    m.campagnes.set(CAMPAGNE, brouillon({ recipientCount: 13 }));
    expect(await accepter(m.deps, T, id, ADMIN)).toMatchObject({ ok: false, statut: 409, details: { code: 'modifiee' } });
    expect(lancements.appels).toEqual([]);
  });

  it('🔴 lancée entre-temps depuis la console : le clic est refusé, et ne renvoie JAMAIS vers prepare_campaign', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, brouillon());
    const id = await proposeeCampagne(m);
    m.campagnes.set(CAMPAGNE, brouillon({ status: 'running' }));
    const r = await accepter(m.deps, T, id, ADMIN);
    expect(r).toMatchObject({ ok: false, statut: 409, details: { code: 'impossible' } });
    expect(r.ok ? '' : r.erreur).not.toContain('prepare_campaign');
    expect(lancements.appels).toEqual([]);
  });

  it('une date devenue passée avant le clic : refusée, rien ne part', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, brouillon({ prevueLe: new Date(m.horloge.now + 3_600_000).toISOString() }));
    const id = await proposeeCampagne(m);
    m.horloge.now += 2 * 3_600_000;
    expect(await accepter(m.deps, T, id, ADMIN)).toMatchObject({ ok: false, statut: 409 });
    expect(lancements.appels).toEqual([]);
  });

  it('🔴 le Crédit WhatsApp manque, ou la limite des modèles du mois : le clic note le refus, rien n’est parti', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, brouillon());
    lancements.issue = { ok: false, raison: 'credit_whatsapp', manqueMicroEur: 5_000_000, montantMicroEur: 6_000_000 };
    let v = await accepter(m.deps, T, await proposeeCampagne(m), ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'whatsapp_credit_exhausted' } }] });
    lancements.issue = { ok: false, raison: 'limite', max: 1000, reste: 0, demandes: 12 };
    v = await accepter(m.deps, T, await proposeeCampagne(m), ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'plan_limit_reached' } }] });
  });

  it('🔴 une exécution coupée APRÈS le lancement ne relance rien : la reprise rend « déjà partie »', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, brouillon());
    const id = await proposeeCampagne(m);
    lancements.panne = () => m.campagnes.set(CAMPAGNE, brouillon({ status: 'running' }));
    const coupee = await accepter(m.deps, T, id, ADMIN);
    expect(coupee.ok && coupee.valeur.etat).toBe('interrompue');
    const v = await reprendre(m.deps, T, id);
    expect(lancements.appels).toHaveLength(1);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'deja_partie', destinataires: 12 } }] });
  });

  /** Une coupure APRÈS le lancement, avant que le résultat soit noté : l'écriture du résultat lève une fois. */
  function couperApresLeLancement(m: ReturnType<typeof monterEnvois>): void {
    const noter = m.store.noterResultat.bind(m.store);
    let panne = true;
    m.store.noterResultat = (async (...a: Parameters<typeof noter>) => {
      if (panne) { panne = false; throw new Error('base en panne'); }
      return noter(...a);
    }) as typeof m.store.noterResultat;
  }

  it('🔴 coupée APRÈS le lancement d’un brouillon, puis mise en pause par l’admin : la reprise ne relance RIEN', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, brouillon());
    const id = await proposeeCampagne(m);
    lancements.apres = () => m.campagnes.set(CAMPAGNE, brouillon({ status: 'running' }));
    couperApresLeLancement(m);
    await expect(accepter(m.deps, T, id, ADMIN)).rejects.toThrow('base en panne');
    // L'admin voit l'envoi partir et le met en pause ; le bail de l'exécution coupée échoit.
    m.campagnes.set(CAMPAGNE, brouillon({ status: 'paused', recipientCount: 7 }));
    m.pauses.set(CAMPAGNE, 'manuelle' as MotifDePause);
    m.horloge.now += 121_000;
    const v = await reprendre(m.deps, T, id);
    expect(lancements.appels).toHaveLength(1);
    expect(v.ok && v.valeur.actions[0]!.resultat).toEqual({ ok: true, etat: 'deja_partie', destinataires: 12 });
  });

  it('🔴 coupée APRÈS une reprise, puis remise en pause : la reprise rejouée refuse, rien n’est relancé', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, brouillon({ status: 'paused', recipientCount: 4 }));
    m.pauses.set(CAMPAGNE, 'debit');
    const id = await proposeeCampagne(m);
    lancements.apres = () => m.campagnes.set(CAMPAGNE, brouillon({ status: 'running', recipientCount: 4 }));
    couperApresLeLancement(m);
    await expect(accepter(m.deps, T, id, ADMIN)).rejects.toThrow('base en panne');
    // Remise en pause pour la qualité du numéro, que seul un humain lève ; le bail échoit.
    m.campagnes.set(CAMPAGNE, brouillon({ status: 'paused', recipientCount: 4 }));
    m.pauses.set(CAMPAGNE, 'qualite' as MotifDePause);
    m.horloge.now += 121_000;
    const v = await reprendre(m.deps, T, id);
    expect(lancements.appels).toHaveLength(1);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'modifiee' } }] });
  });

  it('le motif de la pause est montré au-dessus du bouton de reprise', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, brouillon({ status: 'paused' }));
    m.pauses.set(CAMPAGNE, 'debit');
    const r = await proposer(m.deps, T, CSM, [{ type: 'campagne', campagne: CAMPAGNE }]);
    expect(r.ok && r.valeur.recapitulatif.join(' ')).toContain('Elle s’était arrêtée');
  });

  it('🔴 l’offre est relue à la reprise : un espace redescendu en Free depuis le clic ne relance rien', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, brouillon());
    const id = await proposeeCampagne(m);
    lancements.panne = () => {};
    expect((await accepter(m.deps, T, id, ADMIN)).ok).toBe(true);
    m.offre.valeur = 'base';
    const v = await reprendre(m.deps, T, id);
    expect(lancements.appels).toHaveLength(1);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'plan_feature_unavailable' } }] });
  });

  it('🔴 sans la console (Free) : refusée à la préparation', async () => {
    const m = monterEnvois({ offre: 'base' });
    m.campagnes.set(CAMPAGNE, brouillon());
    const r = await proposer(m.deps, T, CSM, [{ type: 'campagne', campagne: CAMPAGNE }]);
    expect(r).toMatchObject({ ok: false, details: { code: 'plan_feature_unavailable' } });
  });

  it('un envoi est SEUL dans sa mise en ligne ; une campagne d’un autre espace est introuvable', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, brouillon());
    expect(await proposer(m.deps, T, CSM, [{ type: 'campagne', campagne: CAMPAGNE }, { type: 'publier', scenario: WF }]))
      .toMatchObject({ ok: false, statut: 400 });
    expect(await proposer(m.deps, AUTRE, CSM, [{ type: 'campagne', campagne: CAMPAGNE }])).toMatchObject({ ok: false, statut: 404 });
  });
});

/**
 * Le réessai que la page promet (livraisons 8d et 9e de B10) : le numéro non délivrable, et la limite de Meta (131049) par
 * les nombres du balayage (`RELANCE_131049`, écrits ici en dur : changés là-bas, la page change et ce test le voit), à
 * toute heure ou, sans le rattrapage à toute heure, pendant les heures d'ouverture (`AUX_HEURES`). L'heure dite est celle
 * de la remise en attente, dans le fuseau de l'espace, et l'envoi suit au débit de la campagne (relecture de la 9e).
 */
const AUX_HEURES = ', pendant les heures d’ouverture de l’espace';
const REESSAI = (horaires = ''): string =>
  `Un envoi vers un numéro non délivrable est réessayé une fois${horaires} ; s’il échoue encore, le numéro est marqué injoignable. `
  + `Un envoi bloqué par une limite de Meta est remis en attente une fois, un matin entre 8 h et 12 h (heure de l’espace)${horaires}, `
  + 'au moins 24 heures et au plus 72 heures après son échec, puis repart au débit de la campagne.';

/**
 * LE DÉBIT ET LE RÉESSAI DES ÉCHECS D'UNE CAMPAGNE (B10, livraison 8d, décision de Julien du 2026-12-02) : la page qui lance
 * les dit, et le clic les relit avec le reste de ce qu'elle a montré.
 */
describe('le oui d’une campagne dit son débit et son réessai (B10, livraison 8d)', () => {
  const recap = async (m: ReturnType<typeof monterEnvois>): Promise<string[]> => {
    const r = await proposer(m.deps, T, CSM, [{ type: 'campagne', campagne: CAMPAGNE }]);
    if (!r.ok) throw new Error(`refusée : ${r.erreur}`);
    return r.valeur.recapitulatif;
  };

  it('🔴 un lancement, maintenant ou à sa date : le débit, puis le réessai des échecs', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, brouillon());
    expect(await recap(m)).toEqual([
      'La campagne envoie le modèle « promo_noel » (fr, marketing) à 12 contacts, dès votre clic. Un message parti ne se rattrape pas.',
      'Elle part à 60 messages par minute au plus.',
      // Les heures (B10, livraison 9b), à leur défaut.
      'Elle envoie à toute heure, sans attendre les heures d’ouverture de l’espace.',
      // Ce qui se fait (relecture de la 8d) : le numéro non délivrable, et la limite de Meta (131049) depuis la livraison 9e,
      // qui a réparé la fenêtre du matin (elle ne s'ouvrait jamais) et borné l'âge de l'échec.
      REESSAI(),
      // La réponse d'un contact (B10, livraison 9b), à son défaut.
      'Quand un contact répond, le répondeur de l’espace (Accueil) prend la main, comme pour toute conversation.',
    ]);
    m.campagnes.set(CAMPAGNE, brouillon({ ratePerMinute: 1, reessayer: false, prevueLe: new Date(m.horloge.now + 3_600_000).toISOString() }));
    const datee = await recap(m);
    expect([datee[1], datee[3]]).toEqual(['Elle part à 1 message par minute au plus.', 'Un envoi qui échoue n’est pas réessayé.']);
    // Le débit du serveur, qu'une campagne préparée par Claude ne laisse plus : la page ne dit pas de nombre.
    m.campagnes.set(CAMPAGNE, brouillon({ ratePerMinute: null }));
    expect((await recap(m))[1]).toBe('Elle part au débit par défaut des campagnes.');
  });

  it('la reprise d’une campagne en pause ne les redit pas : ce sont ceux de sa préparation', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, brouillon({ status: 'paused', ratePerMinute: 20, reessayer: false }));
    const lignes = (await recap(m)).join('\n');
    expect(lignes).toContain('en pause, reprend');
    expect(lignes).not.toMatch(/par minute|réessayé/);
  });

  it('🔴 le débit ou le réessai changé depuis le bouton : le clic est refusé, rien ne part', async () => {
    for (const change of [{ ratePerMinute: 30 }, { ratePerMinute: null }, { reessayer: false }]) {
      const m = monterEnvois();
      m.campagnes.set(CAMPAGNE, brouillon());
      const id = await proposeeCampagne(m);
      m.campagnes.set(CAMPAGNE, brouillon(change));
      expect(await accepter(m.deps, T, id, ADMIN), JSON.stringify(change)).toMatchObject({ ok: false, statut: 409, details: { code: 'modifiee' } });
    }
    expect(lancements.appels).toEqual([]);
  });

  it('🔴 une exécution coupée avant le lancement, reprise après un changement du débit : rien n’est lancé', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, brouillon());
    const id = await proposeeCampagne(m);
    // Le relevé du clic lit l'état, puis l'exécution le relit : cette seconde lecture tombe en panne une fois.
    const repo = (m.deps.envois as unknown as { campagnes: { repo: { etatPourConfirmation: (t: string, c: string) => Promise<EtatConfirme | null> } } }).campagnes.repo;
    const lire = repo.etatPourConfirmation;
    let lectures = 0;
    repo.etatPourConfirmation = async (t, c) => { lectures += 1; if (lectures === 2) throw new Error('base en panne'); return lire(t, c); };
    const coupee = await accepter(m.deps, T, id, ADMIN);
    expect(coupee.ok && coupee.valeur.etat).toBe('interrompue');
    m.campagnes.set(CAMPAGNE, brouillon({ ratePerMinute: 80 }));
    const v = await reprendre(m.deps, T, id);
    expect(lancements.appels).toEqual([]);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'modifiee' } }] });
  });
});

/**
 * LES HEURES OUVRÉES, LES RÉPONSES À L'ÉQUIPE ET LEUR RÉPARTITION (B10, livraison 9b, décisions de Julien du 2026-12-02) :
 * la page qui lance une campagne les dit, par la règle même qui les applique, et le clic les relit avec le reste de ce
 * qu'elle a montré.
 */
describe('le oui d’une campagne dit ses heures, ce que devient une réponse et sa répartition (B10, livraison 9b)', () => {
  const JULIEN = '99999999-9999-4999-8999-999999999999';
  const AGENT = '77777777-7777-4777-8777-777777777777';
  const recap = async (m: ReturnType<typeof monterEnvois>): Promise<string[]> => {
    const r = await proposer(m.deps, T, CSM, [{ type: 'campagne', campagne: CAMPAGNE }]);
    if (!r.ok) throw new Error(`refusée : ${r.erreur}`);
    return r.valeur.recapitulatif;
  };
  const lignes = async (o: Partial<EtatConfirme>): Promise<string[]> => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, brouillon(o));
    return recap(m);
  };
  const EQUIPE = 'Quand un contact répond, la conversation passe à l’équipe : aucun répondeur automatique ne lui répond, et elle arrive dans l’Inbox';
  /** Ce que la phrase de l'équipe ajoute (relecture de la 9b) : une conversation déjà assignée ne passe pas par la campagne. */
  const DEJA = '; une conversation déjà assignée reste à qui la tient.';
  /** La personne d'une répartition, telle que la base la rend : son adresse et son nom. */
  const AU_NOM_DE_JULIEN: Partial<EtatConfirme> = {
    devenir: 'inbox', assignation: 'personne', assignationUserId: JULIEN, assignationEmail: 'julien@exemple.test', assignationNom: 'Julien Martin',
  };

  it('🔴 aux heures ouvrées : la page le dit, et le réessai d’un échec attend alors les heures d’ouverture', async () => {
    // Un lancement immédiat, puis daté (le lendemain de l'horloge du montage).
    for (const prevueLe of [null, '2026-11-25T10:00:00.000Z']) {
      const l = await lignes({ heuresOuvrees: true, rattrapageHorsHoraires: false, prevueLe });
      expect(l[2]).toBe('Elle n’envoie que pendant les heures d’ouverture de l’espace (Paramètres) : lancée hors de ces heures, ou interrompue par la fermeture, elle attend l’ouverture suivante et reprend seule.');
      // Les deux réessais attendent l'ouverture, la limite de Meta comme le numéro non délivrable (livraison 9e).
      expect(l[3]).toBe(REESSAI(AUX_HEURES));
      // Puis ce que devient une réponse, pour un lancement daté comme immédiat.
      expect(l).toHaveLength(5);
      expect(l[4]).toMatch(/^Quand un contact répond/);
    }
    // Sans réessai, rien à attendre : la phrase du réessai coupé ne change pas.
    expect((await lignes({ heuresOuvrees: true, rattrapageHorsHoraires: false, reessayer: false }))[3]).toBe('Un envoi qui échoue n’est pas réessayé.');
  });

  it('🔴 aux heures ouvrées, « dès votre clic » dit qu’elle ne part qu’aux heures d’ouverture, et le bouton aussi (relecture de la 9b)', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, brouillon({ heuresOuvrees: true, rattrapageHorsHoraires: false }));
    const r = await proposer(m.deps, T, CSM, [{ type: 'campagne', campagne: CAMPAGNE }]);
    expect(r.ok && r.valeur.libelle).toBe('Envoyer à 12 contacts, pendant les heures d’ouverture de l’espace');
    expect(r.ok && r.valeur.recapitulatif[0]).toBe('La campagne envoie le modèle « promo_noel » (fr, marketing) à 12 contacts, dès votre clic, pendant les heures d’ouverture de l’espace. Un message parti ne se rattrape pas.');
    // À toute heure, rien ne change.
    m.campagnes.set(CAMPAGNE, brouillon());
    const t = await proposer(m.deps, T, CSM, [{ type: 'campagne', campagne: CAMPAGNE }]);
    expect(t.ok && t.valeur.libelle).toBe('Envoyer à 12 contacts');
  });

  it('🔴 un brouillon aux heures ouvrées dans un espace dont les heures réglées n’ouvrent aucun jour : refusé au bouton et au clic, rien ne part (relecture de la 9b)', async () => {
    const m = monterEnvois();
    m.horaires.heures = JAMAIS_OUVERT;
    m.campagnes.set(CAMPAGNE, brouillon({ heuresOuvrees: true, rattrapageHorsHoraires: false }));
    expect(await proposer(m.deps, T, CSM, [{ type: 'campagne', campagne: CAMPAGNE }])).toMatchObject({ ok: false, statut: 409, erreur: REFUS_HEURES_SANS_OUVERTURE });
    // Les heures fermées après le bouton : le clic les relit, par la lecture du moteur, dans l'espace du clic.
    m.horaires.heures = HEURES_DU_SERVEUR;
    const id = await proposeeCampagne(m);
    m.horaires.heures = JAMAIS_OUVERT;
    expect(await accepter(m.deps, T, id, ADMIN)).toMatchObject({ ok: false, statut: 409 });
    expect(lancements.appels).toEqual([]);
    expect(new Set(m.horaires.lus)).toEqual(new Set([T]));
    // À toute heure, les heures de l'espace ne sont pas lues.
    const toute = monterEnvois();
    toute.horaires.heures = JAMAIS_OUVERT;
    toute.campagnes.set(CAMPAGNE, brouillon());
    expect((await proposer(toute.deps, T, CSM, [{ type: 'campagne', campagne: CAMPAGNE }])).ok).toBe(true);
    expect(toute.horaires.lus).toEqual([]);
  });

  it('🔴 le réessai suit la colonne du balayage (`rattrapage_hors_horaires`), pas la case des heures', async () => {
    // Des couples que ni la console ni Claude n'écrivent (une campagne de l'API publique garde le rattrapage par défaut de
    // la table, faux) : la page dit ce que le balayage fera, puisqu'il ne lit que cette colonne.
    expect((await lignes({ heuresOuvrees: false, rattrapageHorsHoraires: false }))[3]).toBe(REESSAI(AUX_HEURES));
    expect((await lignes({ heuresOuvrees: true, rattrapageHorsHoraires: true }))[3]).toBe(REESSAI());
  });

  it('🔴 les réponses à l’équipe : assignées à une personne dite par son adresse et son nom, réparties à tour de rôle, ou sans répartition', async () => {
    expect((await lignes(AU_NOM_DE_JULIEN))[4]).toBe(`${EQUIPE}, assignée à « julien@exemple.test » (Julien Martin) ${DEJA}`);
    expect((await lignes({ devenir: 'inbox', assignation: 'tour_de_role' }))[4])
      .toBe(`${EQUIPE}, répartie à tour de rôle : chacune va au membre suivant de l’équipe, au moment où elle arrive ${DEJA}`);
    expect((await lignes({ devenir: 'inbox' }))[4]).toBe(`${EQUIPE}, sans assignation, dans « À traiter » ${DEJA}`);
  });

  it('🔴 deux homonymes se distinguent par leur adresse, et un nom fait de blancs ne donne pas « «  » » (relecture de la 9b)', async () => {
    const autreJulien = await lignes({ ...AU_NOM_DE_JULIEN, assignationEmail: 'julien.m@exemple.test' });
    expect(autreJulien[4]).toContain('assignée à « julien.m@exemple.test » (Julien Martin)');
    expect(autreJulien[4]).not.toBe((await lignes(AU_NOM_DE_JULIEN))[4]);
    for (const assignationNom of ['   ', '', null]) {
      const l = (await lignes({ ...AU_NOM_DE_JULIEN, assignationNom }))[4]!;
      expect(l, JSON.stringify(assignationNom)).toContain('assignée à « julien@exemple.test » ;');
      expect(l, JSON.stringify(assignationNom)).not.toMatch(/« *»|\(\s*\)/);
    }
  });

  it('🔴 une personne qui ne reçoit plus de conversation de cet espace (désactivée, partie) : la page le dit, sans la nommer', async () => {
    expect((await lignes({ ...AU_NOM_DE_JULIEN, assignationEmail: null, assignationNom: null }))[4])
      .toBe(`${EQUIPE}, assignée à une personne qui ne reçoit plus de conversation de cet espace : elle reste sans assignation, dans « À traiter » ${DEJA}`);
  });

  it('🔴 le répondeur automatique : l’agent de Meta s’il est allumé, l’agent IA nommé tant qu’il est actif, sinon celui de l’espace', async () => {
    expect((await lignes({ devenir: 'mba', repondeur: 'mba' }))[4]).toBe('Quand un contact répond, l’agent de Meta prend la main s’il est allumé, sinon l’équipe.');
    expect((await lignes({ devenir: 'mba', repondeur: 'agent', repondeurAgentId: AGENT, repondeurAgentNom: 'Léa' }))[4])
      .toBe('Quand un contact répond, l’agent IA « Léa » prend la main.');
    // Désactivé (ou d'un autre espace) : il ne répondrait pas, le démarreur donne la conversation à l'équipe.
    expect((await lignes({ devenir: 'mba', repondeur: 'agent', repondeurAgentId: AGENT, repondeurAgentNom: null }))[4])
      .toBe('Quand un contact répond, l’agent IA que la campagne désigne n’est plus un agent actif de cet espace : la conversation va à l’équipe.');
    // Un agent IA supprimé depuis ne désigne plus rien (`repondeurDeLaReponse`) : c'est le répondeur de l'espace.
    const espace = 'Quand un contact répond, le répondeur de l’espace (Accueil) prend la main, comme pour toute conversation.';
    expect((await lignes({ devenir: 'mba', repondeur: 'agent', repondeurAgentId: null }))[4]).toBe(espace);
    expect((await lignes({ devenir: 'mba' }))[4]).toBe(espace);
  });

  it('une campagne d’avant le devenir, avec une répartition : à l’Inbox, sans dire qu’aucun répondeur ne répond (`devenirEffectif`)', async () => {
    expect((await lignes({ devenir: null, assignation: 'tour_de_role' }))[4])
      .toBe(`Quand un contact répond, la conversation arrive dans l’Inbox, répartie à tour de rôle : chacune va au membre suivant de l’équipe, au moment où elle arrive ${DEJA}`);
  });

  it('la reprise d’une campagne en pause ne redit ni la cadence ni la réponse : ce sont celles de sa préparation', async () => {
    const l = (await lignes({ status: 'paused', heuresOuvrees: true, rattrapageHorsHoraires: false, devenir: 'inbox', assignation: 'tour_de_role' })).join('\n');
    expect(l).toContain('en pause, reprend');
    expect(l).not.toMatch(/par minute|réessayé|Quand un contact répond/);
  });

  it('🔴 la reprise d’une pause hors des heures d’ouverture : son échéance dite, et l’envoi aux heures d’ouverture, pas « maintenant » (relecture de la 9b)', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, brouillon({ status: 'paused', recipientCount: 4, heuresOuvrees: true, rattrapageHorsHoraires: false }));
    m.pauses.set(CAMPAGNE, 'hors_horaires');
    m.jusquas.set(CAMPAGNE, new Date('2026-11-25T08:00:00.000Z'));
    const l = await recap(m);
    expect(l[0]).toBe('La campagne du modèle « promo_noel » (fr, marketing), en pause, reprend : 4 contacts en attente le reçoivent pendant les heures d’ouverture de l’espace.');
    expect(l[1]).toContain('Reprise automatique prévue vers 2026-11-25T08:00:00.000Z');
    expect(l.join('\n')).not.toMatch(/AUCUNE reprise automatique/);
    // Sans échéance (les heures réglées n'ouvrent aucun jour), le message le dit, comme la console.
    m.jusquas.delete(CAMPAGNE);
    expect((await recap(m))[1]).toMatch(/AUCUNE reprise automatique/);
    // Une campagne à toute heure, en pause pour une autre raison : elle repart maintenant.
    const debit = monterEnvois();
    debit.campagnes.set(CAMPAGNE, brouillon({ status: 'paused', recipientCount: 4 }));
    debit.pauses.set(CAMPAGNE, 'debit');
    expect((await recap(debit))[0]).toContain('4 contacts en attente le reçoivent maintenant.');
  });

  it('🔴 l’échéance d’une pause est gardée : changée depuis le bouton, le clic est refusé, rien ne part', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, brouillon({ status: 'paused', recipientCount: 4, heuresOuvrees: true, rattrapageHorsHoraires: false }));
    m.pauses.set(CAMPAGNE, 'hors_horaires');
    m.jusquas.set(CAMPAGNE, new Date('2026-11-25T08:00:00.000Z'));
    const id = await proposeeCampagne(m);
    m.jusquas.set(CAMPAGNE, new Date('2026-11-26T08:00:00.000Z'));
    expect(await accepter(m.deps, T, id, ADMIN)).toMatchObject({ ok: false, statut: 409, details: { code: 'modifiee' } });
    expect(lancements.appels).toEqual([]);
  });

  it('🔴 un réglage changé depuis le bouton : le clic est refusé, rien ne part', async () => {
    for (const change of [
      { heuresOuvrees: true }, { rattrapageHorsHoraires: false }, { devenir: 'mba' }, { devenir: null }, { assignation: 'tour_de_role' },
      { assignationUserId: '88888888-8888-4888-8888-888888888888' }, { assignationEmail: null, assignationNom: null },
      { assignationNom: 'Julien M.' }, { assignationEmail: 'julien.m@exemple.test' }, { repondeur: 'mba' }, { repondeurAgentId: AGENT },
      { repondeurAgentNom: 'Léa' },
    ] as Array<Partial<EtatConfirme>>) {
      const m = monterEnvois();
      m.campagnes.set(CAMPAGNE, brouillon(AU_NOM_DE_JULIEN));
      const id = await proposeeCampagne(m);
      m.campagnes.set(CAMPAGNE, brouillon({ ...AU_NOM_DE_JULIEN, ...change }));
      expect(await accepter(m.deps, T, id, ADMIN), JSON.stringify(change)).toMatchObject({ ok: false, statut: 409, details: { code: 'modifiee' } });
    }
    expect(lancements.appels).toEqual([]);
    // Rien de changé : le clic lance.
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, brouillon(AU_NOM_DE_JULIEN));
    expect((await accepter(m.deps, T, await proposeeCampagne(m), ADMIN)).ok).toBe(true);
    expect(lancements.appels).toEqual([{ campagne: CAMPAGNE, quand: null }]);
  });

  it('🔴 un agent IA désactivé entre le bouton et le clic : le clic est refusé, rien ne part (relecture de la 9b)', async () => {
    const montre: Partial<EtatConfirme> = { devenir: 'mba', repondeur: 'agent', repondeurAgentId: AGENT, repondeurAgentNom: 'Léa' };
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, brouillon(montre));
    const id = await proposeeCampagne(m);
    m.campagnes.set(CAMPAGNE, brouillon({ ...montre, repondeurAgentNom: null }));
    expect(await accepter(m.deps, T, id, ADMIN)).toMatchObject({ ok: false, statut: 409, details: { code: 'modifiee' } });
    expect(lancements.appels).toEqual([]);
  });

  it('🔴 une exécution coupée avant le lancement, reprise après la désactivation de la personne : rien n’est lancé', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, brouillon(AU_NOM_DE_JULIEN));
    const id = await proposeeCampagne(m);
    // Le relevé du clic lit l'état, puis l'exécution le relit : cette seconde lecture tombe en panne une fois.
    const repo = (m.deps.envois as unknown as { campagnes: { repo: { etatPourConfirmation: (t: string, c: string) => Promise<EtatConfirme | null> } } }).campagnes.repo;
    const lire = repo.etatPourConfirmation;
    let lectures = 0;
    repo.etatPourConfirmation = async (t, c) => { lectures += 1; if (lectures === 2) throw new Error('base en panne'); return lire(t, c); };
    const coupee = await accepter(m.deps, T, id, ADMIN);
    expect(coupee.ok && coupee.valeur.etat).toBe('interrompue');
    // Désactivée entre-temps, la personne ne reçoit plus de conversation : la base ne la rend plus.
    m.campagnes.set(CAMPAGNE, brouillon({ ...AU_NOM_DE_JULIEN, assignationEmail: null, assignationNom: null }));
    const v = await reprendre(m.deps, T, id);
    expect(lancements.appels).toEqual([]);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'modifiee' } }] });
  });
});

describe('le oui d’une suppression de contacts (CSM, B8)', () => {
  const trois = () => {
    for (const [id, nom] of [[C1, 'Alice Martin'], [C2, 'Bruno Petit'], [C3, 'Chloé Roux']] as const) effacements.fiches.set(id, fiche(id, nom));
  };
  async function proposeeSuppression(m: ReturnType<typeof monterEnvois>, ids = [C3, C1, C2]): Promise<string> {
    const r = await proposer(m.deps, T, CSM, [{ type: 'suppression', contacts: ids }]);
    if (!r.ok) throw new Error(`refusée : ${r.erreur}`);
    return r.valeur.id;
  }

  it('le bouton dit combien ; rien n’est effacé avant le clic ; 🔴 rien du contact n’est gardé, ni nom ni numéro', async () => {
    const m = monterEnvois();
    trois();
    const id = await proposeeSuppression(m);
    expect(effacements.appels).toEqual([]);
    const gardee = JSON.stringify(await m.store.lire(T, id));
    expect(gardee).toContain('Supprimer 3 contacts');
    for (const donnee of ['Alice', 'Bruno', 'Chloé', '612345678']) expect(gardee).not.toContain(donnee);
  });

  it('🔴 le clic efface EXACTEMENT les fiches montrées, et laisse la trace de la purge, signée de l’admin', async () => {
    const m = monterEnvois();
    trois();
    const v = await accepter(m.deps, T, await proposeeSuppression(m), ADMIN);
    expect(effacements.appels).toEqual([[C1, C2, C3]]);
    expect(v.ok && v.valeur.actions[0]!.resultat).toEqual({ ok: true, etat: 'supprimes', contacts: 3, conversations: 6, messages: 15 });
    const purges = m.audit.filter((a) => a.action === 'contact.purged');
    expect(purges).toHaveLength(3);
    for (const p of purges) expect(p).toMatchObject({ userId: ADMIN.userId, detail: { lot: 3, via: 'mise_en_ligne' } });
  });

  it('🔴 une fiche a changé depuis le bouton (effacée ailleurs) : le clic est refusé, rien n’est effacé', async () => {
    const m = monterEnvois();
    trois();
    const id = await proposeeSuppression(m);
    effacements.fiches.delete(C2);
    expect(await accepter(m.deps, T, id, ADMIN)).toMatchObject({ ok: false, statut: 409, details: { code: 'modifiee' } });
    expect(effacements.appels).toEqual([]);
  });

  it('la limite du jour de la Free : le refus est noté, rien n’est effacé ; la Free peut dire oui', async () => {
    const m = monterEnvois({ offre: 'base' });
    trois();
    effacements.refus = { max: 50 };
    const v = await accepter(m.deps, T, await proposeeSuppression(m), ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'plan_limit_reached' } }] });
    expect(effacements.fiches.size).toBe(3);
  });

  it('🔴 une exécution coupée se reprend avec les fiches qui RESTENT', async () => {
    const m = monterEnvois();
    trois();
    const id = await proposeeSuppression(m);
    effacements.panne = true;
    const coupee = await accepter(m.deps, T, id, ADMIN);
    expect(coupee.ok && coupee.valeur.etat).toBe('interrompue');
    const v = await reprendre(m.deps, T, id);
    expect(effacements.appels).toEqual([[C1, C2, C3], [C2, C3]]);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'supprimes', contacts: 2 } }] });
  });

  it('aucun de ces contacts n’existe plus : refusée dès la préparation', async () => {
    const m = monterEnvois();
    expect(await proposer(m.deps, T, CSM, [{ type: 'suppression', contacts: [C1] }])).toMatchObject({ ok: false, statut: 409 });
  });
});

describe('🔴 la reprise par l’identifiant du oui n’accepte JAMAIS (CSM, B8)', () => {
  it('pas encore cliqué : refusée, en attente du clic ; expiré : refusée ; rien ne part', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, brouillon());
    const id = await proposeeCampagne(m);
    expect(await reprendre(m.deps, T, id)).toMatchObject({ ok: false, statut: 409, details: { code: 'en_attente_du_clic' } });
    m.horloge.now += 25 * 3_600_000;
    expect(await reprendre(m.deps, T, id)).toMatchObject({ ok: false, statut: 409, details: { code: 'expiree' } });
    expect(lancements.appels).toEqual([]);
  });

  it('cliqué : rend le résultat sans rien refaire ; un oui d’un autre espace est introuvable', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, brouillon());
    const id = await proposeeCampagne(m);
    await accepter(m.deps, T, id, ADMIN);
    expect(await reprendre(m.deps, T, id)).toMatchObject({ ok: true, valeur: { etat: 'faite' } });
    expect(lancements.appels).toHaveLength(1);
    expect(await reprendre(m.deps, AUTRE, id)).toMatchObject({ ok: false, statut: 404 });
  });
});

/**
 * LA CAMPAGNE DE SCÉNARIO PRÉPARÉE PAR CLAUDE (B10, livraison 9c, décision de Julien du 2026-12-02) : la page du oui dit TOUT
 * ce que le scénario enverra (son nom et sa version, son modèle d'ouverture et ses variables, chaque envoi possible de son
 * parcours, hors de WhatsApp compris, et ce qu'elle ne sait pas décrire), et la garde du clic porte le scénario : republié,
 * modifié, renommé ou supprimé depuis le bouton, le clic est caduc.
 */
describe('le oui d’une campagne de scénario dit tout ce que le scénario enverra (B10, livraison 9c)', () => {
  const SCENARIO = '77777777-0000-4000-8000-000000000001';
  const noeud = (id: string, type: string, data: Record<string, unknown>): WorkflowNode => ({ id, type: type as WorkflowNode['type'], position: { x: 0, y: 0 }, data });
  const fleche = (source: string, target: string, sourceHandle?: string) => ({ id: `${source}>${target}`, source, target, ...(sourceHandle ? { sourceHandle } : {}) });
  /** Un parcours de chaque sorte de bloc qui écrit à un contact ou à un tiers, et un bloc d'un type que ce code ne connaît pas. */
  const PARCOURS: WorkflowGraph = {
    nodes: [
      noeud('t1', 'template', { templateName: 'relance_panier', language: 'fr', templateButtons: [{ type: 'QUICK_REPLY', text: 'Oui' }] }),
      noeud('m1', 'quick_message', { body: 'Merci, à bientôt !', quickReplies: ['Oui', 'Non'] }),
      noeud('q1', 'question', { body: 'Quel créneau ?', rows: [{ title: 'Matin' }, { title: 'Soir' }] }),
      noeud('f1', 'flow', { flowId: '123456', flowName: 'Inscription' }),
      noeud('r1', 'rcs_message', { text: 'Bonjour en RCS' }),
      noeud('a1', 'agent', { agentId: 'ag-1', agentLabel: 'Léa' }),
      noeud('t2', 'template', { templateName: 'suivi_commande', language: 'fr' }),
      noeud('h1', 'http', { requestId: APPEL_DECLARE }),
      noeud('e1', 'email', { emailAccountId: BOITE_EMAIL, templateId: MODELE_EMAIL, to: { kind: 'field', field: 'email' } }),
      noeud('i1', 'inbox', {}), noeud('v1', 'vers_mba', {}), noeud('o1', 'action', { actionKind: 'set_optout' }),
      noeud('j1', 'aller_a', { cible: 'nod_t_ailleurs_01', cibleLibelle: 'Menu principal' }), noeud('x1', 'futur', {}),
      // Rien qui parte vers le contact : une étiquette, une condition, une attente.
      noeud('g1', 'action', { actionKind: 'add_tag', tag: 'relance' }), noeud('c1', 'condition', { match: 'all', clauses: [] }), noeud('w1', 'wait', { delay: 1, unit: 'days' }),
    ],
    edges: [
      fleche('t1', 'm1', 'btn:0'), fleche('m1', 'q1'), fleche('q1', 'f1'), fleche('f1', 'r1'), fleche('r1', 'a1', 'sent'), fleche('a1', 't2'),
      fleche('t2', 'h1'), fleche('h1', 'e1'), fleche('e1', 'i1'), fleche('i1', 'v1'), fleche('v1', 'o1'), fleche('o1', 'j1'), fleche('j1', 'x1'),
      fleche('x1', 'g1'), fleche('g1', 'c1'), fleche('c1', 'w1', 'true'),
    ],
  };
  const VARIABLES = [
    { position: 2, source: { type: 'literal' as const, value: '-10 %' } },
    { position: 1, source: { type: 'attribute' as const, key: 'name' as const }, fallback: 'client' },
  ];
  /**
   * Le brouillon d'une campagne de scénario, tel que la base le relit (`etatPourConfirmation`) : figée sur l'ouverture de sa
   * création (B10, livraison 9d), celle de `PARCOURS`.
   */
  const FIGEE = { ouverture: 'whatsapp_template' as const, modele: 'relance_panier', langue: 'fr' };
  const deScenario = (o: Partial<EtatConfirme> = {}, s: Partial<ScenarioDeCampagne> = {}): EtatConfirme => brouillon({
    templateName: '', templateLanguage: '', paramMapping: VARIABLES, workflowId: SCENARIO, ouverture: FIGEE,
    scenario: { nom: 'Relance panier', version: 3, publieeLe: '2026-12-01T09:00:00.000Z', graphe: PARCOURS, ...s }, ...o,
  });
  const recap = async (m: ReturnType<typeof monterEnvois>): Promise<string[]> => {
    const r = await proposer(m.deps, T, CSM, [{ type: 'campagne', campagne: CAMPAGNE }]);
    if (!r.ok) throw new Error(`refusée : ${r.erreur}`);
    return r.valeur.recapitulatif;
  };
  const PARCOURS_DIT = [
    'Le scénario est lu au départ de chaque contact, puis à chacune de ses étapes : republié après votre clic, c’est sa nouvelle version qui joue pour la suite.',
    'Il ouvre par le modèle « relance_panier » (fr, marketing), avec {{1}} = le nom du contact (sinon « client »), {{2}} = « -10 % ».',
    // Ce que la campagne fige, elle, et ce que le moteur relit (relecture de la 9c) : son ouverture, que le moteur compare au
    // départ de chaque contact (B10, livraison 9d).
    'La campagne est figée sur cette ouverture, ses variables et sa catégorie : si le scénario est republié avec un autre modèle '
      + 'd’ouverture (ou s’il n’ouvre plus ainsi), les contacts suivants ne reçoivent rien, et la campagne dit pourquoi pour chacun.',
    'Selon chaque contact et ses réponses, son parcours peut ensuite lui envoyer : le message « Merci, à bientôt ! », avec 2 réponses rapides ; '
      + 'la question « Quel créneau ? » (2 choix) ; le formulaire « Inscription » ; un message RCS « Bonjour en RCS », si le contact est joignable en RCS ; '
      + 'une conversation avec l’agent IA « Léa », qui lui écrit lui-même ; le modèle « suivi_commande » (fr).',
    'Plus loin dans le parcours, un modèle marketing ne part qu’à un contact qui a donné son accord.',
    'Hors de WhatsApp, il fait partir l’appel « Chercher une commande » (GET api.boutique.fr), qui emporte « numéro du contact » et le champ « commande » du '
      + 'contact ; l’e-mail « Confirmation », de contact@boutique.fr à l’adresse du champ « email » du contact.',
    'Il peut passer la conversation à l’équipe (« Assigner à un agent »), ou à l’agent de Meta (« Envoyer au MBA »), qui répond aussitôt s’il est allumé, sinon l’équipe.',
    // Les outils d'un agent, que la page ne décrit pas (relecture de la 9c).
    'L’agent IA « Léa » peut aussi se servir de ses outils (lancer un scénario, envoyer un bloc, appeler une API), que cette page ne décrit pas : ouvrez-le dans la console avant de cliquer.',
    'L’agent de Meta peut aussi se servir de ses outils (lancer un scénario, envoyer un bloc, appeler une API), que cette page ne décrit pas : ouvrez ses réglages dans la console avant de cliquer.',
    'Il peut changer l’accord de la fiche : la passer en opt-out (bloc Action).',
    'Il peut continuer dans un autre scénario (« Aller à » vers « Menu principal »), dont les envois ne sont pas décrits ici : ouvrez-le dans la console avant de cliquer.',
    'Un bloc de type « futur » ne se décrit pas ici : il peut envoyer un message. Ouvrez le scénario dans la console avant de cliquer.',
    'Il reprend la conversation à l’équipe ou à l’agent IA qui la tenait, et remplace un scénario en cours.',
  ];

  it('🔴 un lancement immédiat : le scénario et sa version, son ouverture et ses variables, chaque envoi de son parcours, puis la cadence et la réponse', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, deScenario());
    expect(await recap(m)).toEqual([
      'La campagne démarre le scénario « Relance panier » (sa version 3, publiée le 1 décembre 2026) pour 12 contacts, dès votre clic. Un message parti ne se rattrape pas.',
      ...PARCOURS_DIT,
      'Elle part à 60 messages par minute au plus.',
      'Elle envoie à toute heure, sans attendre les heures d’ouverture de l’espace.',
      // Le réessai ne vaut pas pour un scénario : l'échec d'un de ses messages ne revient pas à la campagne.
      'Un message du scénario que Meta n’arrive pas à livrer n’est pas réessayé : son échec arrive au fil de la conversation, pas à la campagne.',
      'Quand un contact répond, le scénario lui répond tant que son parcours attend une réponse ; ensuite, le répondeur de l’espace (Accueil) prend la main, comme pour toute conversation.',
    ]);
    // Ce que le scénario fait partir hors de WhatsApp est lu par les dépôts de Connecteurs API et de l'e-mail, dans l'espace.
    expect(m.lecturesTiers).toEqual([`appel:${T}:${APPEL_DECLARE}`, `boite:${T}:${BOITE_EMAIL}`, `modele:${T}:${MODELE_EMAIL}`]);
  });

  it('🔴 un lancement daté, aux heures ouvrées : la date, ou « dès votre clic, pendant les heures d’ouverture » ; le réessai, case cochée ou non, n’est jamais promis', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, deScenario({ prevueLe: '2026-11-25T10:00:00.000Z', reessayer: false }));
    const datee = await recap(m);
    expect(datee[0]).toMatch(/^La campagne démarre le scénario « Relance panier » \(sa version 3, publiée le 1 décembre 2026\) pour 12 contacts, le mercredi 25 novembre 2026 à 11:00\.$/);
    expect(datee).toContain('Un message du scénario que Meta n’arrive pas à livrer n’est pas réessayé : son échec arrive au fil de la conversation, pas à la campagne.');
    m.campagnes.set(CAMPAGNE, deScenario({ heuresOuvrees: true, rattrapageHorsHoraires: false }));
    const ouvree = await recap(m);
    expect(ouvree[0]).toBe('La campagne démarre le scénario « Relance panier » (sa version 3, publiée le 1 décembre 2026) pour 12 contacts, dès votre clic, pendant les heures d’ouverture de l’espace. Un message parti ne se rattrape pas.');
    // 🔴 Seuls les départs attendent l'ouverture : la suite du parcours part à son heure (relecture de la 9c).
    expect(ouvree).toContain('Elle ne fait démarrer les contacts que pendant les heures d’ouverture de l’espace (Paramètres) : lancée hors de ces heures, '
      + 'ou interrompue par la fermeture, elle attend l’ouverture suivante et reprend seule. Seuls les départs attendent : les étapes suivantes du parcours '
      + 'partent à leur heure, sauf une Attente réglée sur les heures ouvrées.');
    expect(ouvree.join('\n')).not.toMatch(/Elle n’envoie que pendant/);
    expect(ouvree.join('\n')).not.toMatch(/réessayé une fois/);
  });

  it('le bouton nomme l’effet : lancer, programmer ou reprendre le scénario, sous la borne du libellé pour 20 000 contacts', async () => {
    const libelle = async (o: Partial<EtatConfirme>): Promise<string> => {
      const m = monterEnvois();
      m.campagnes.set(CAMPAGNE, deScenario(o));
      const r = await proposer(m.deps, T, CSM, [{ type: 'campagne', campagne: CAMPAGNE }]);
      return r.ok ? r.valeur.libelle : `refusée : ${r.erreur}`;
    };
    expect(await libelle({})).toBe('Lancer le scénario pour 12 contacts');
    // L'action se nomme par son scénario, jamais par un modèle vide.
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, deScenario());
    const r = await proposer(m.deps, T, CSM, [{ type: 'campagne', campagne: CAMPAGNE }]);
    expect(r.ok && r.valeur.actions[0]?.nom).toBe('la campagne du scénario « Relance panier »');
    expect(await libelle({ prevueLe: '2026-11-25T10:00:00.000Z' })).toBe('Programmer le scénario pour 12 contacts');
    expect(await libelle({ status: 'paused', recipientCount: 1 })).toBe('Reprendre le scénario pour 1 contact');
    const ouvree = await libelle({ heuresOuvrees: true, rattrapageHorsHoraires: false, recipientCount: 20000 });
    expect(ouvree).toBe('Lancer le scénario pour 20000 contacts, pendant les heures d’ouverture');
    expect(ouvree.length).toBeLessThanOrEqual(80);
  });

  it('🔴 la reprise d’une campagne de scénario en pause : sa version en ligne et son parcours, ni la cadence ni la réponse', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, deScenario({ status: 'paused', recipientCount: 4 }));
    m.pauses.set(CAMPAGNE, 'debit');
    const l = await recap(m);
    expect(l[0]).toBe('La campagne du scénario « Relance panier » (sa version 3, publiée le 1 décembre 2026), en pause, reprend : 4 contacts en attente le démarrent maintenant.');
    expect(l[1]).toMatch(/^Elle s’était arrêtée : /);
    expect(l.slice(2)).toEqual(PARCOURS_DIT);
  });

  it('🔴 un scénario sans rien d’autre à envoyer, et un texte trop long : la page le dit, jamais un silence ni une coupure muette', async () => {
    const seul: WorkflowGraph = { nodes: [PARCOURS.nodes[0]!], edges: [] };
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, deScenario({ paramMapping: [] }, { graphe: seul }));
    const l = await recap(m);
    expect(l[2]).toBe('Il ouvre par le modèle « relance_panier » (fr, marketing), sans variable.');
    expect(l[4]).toBe('Son parcours ne lui envoie rien d’autre par WhatsApp.');
    expect(l.join('\n')).not.toMatch(/Plus loin dans le parcours|Hors de WhatsApp/);
    const long = 'a'.repeat(1500);
    m.campagnes.set(CAMPAGNE, deScenario({}, { graphe: { nodes: [PARCOURS.nodes[0]!, noeud('m1', 'quick_message', { body: long })], edges: [fleche('t1', 'm1', 'btn:0')] } }));
    expect((await recap(m))[4]).toBe(`Selon chaque contact et ses réponses, son parcours peut ensuite lui envoyer : le message « ${'a'.repeat(1024)}… » (coupé ici : 1500 caractères en tout, que le scénario montre dans la console).`);
  });

  it('🔴 une ouverture RCS, ou illisible : le modèle qu’elle ferait partir est dit avec les autres, et l’accord qu’il ne vérifie pas (relecture de la 9c)', async () => {
    const m = monterEnvois();
    // Le repli d'une ouverture RCS, un modèle sur « non joignable » : aucune ligne ne le nomme à part, la liste le dit.
    const rcs: WorkflowGraph = {
      nodes: [noeud('r0', 'rcs_message', { text: 'Bonjour en RCS' }), noeud('t9', 'template', { templateName: 'repli_rcs', language: 'fr' })],
      edges: [fleche('r0', 't9', 'unreachable')],
    };
    // Une campagne de l'API (une cible `scenario`, seule à ouvrir en RCS) figée sur cette ouverture (B10, livraison 9d).
    m.campagnes.set(CAMPAGNE, deScenario({ ouverture: { ouverture: 'rcs', modele: 'repli_rcs', langue: 'fr' } }, { graphe: rcs }));
    expect((await recap(m)).slice(2, 6)).toEqual([
      'Il ouvre par un message RCS.',
      'La campagne est figée sur cette ouverture, ses variables et sa catégorie : si le scénario est republié avec un autre modèle '
        + 'd’ouverture (ou s’il n’ouvre plus ainsi), les contacts suivants ne reçoivent rien, et la campagne dit pourquoi pour chacun.',
      'Selon chaque contact et ses réponses, son parcours peut ensuite lui envoyer : un message RCS « Bonjour en RCS », si le contact est joignable en RCS ; '
        + 'le modèle « repli_rcs » (fr).',
      'Le premier modèle que son départ envoie part comme une ouverture, sans vérifier l’accord du contact (après le message RCS, ou à sa place quand le RCS '
        + 'ne joint pas le contact) ; un modèle marketing envoyé plus loin ne part qu’à un contact qui a donné son accord.',
    ]);
    // Illisible (une attente avant le modèle, republié depuis la préparation) : la page le dit, et le modèle est listé. Une
    // campagne d'avant la livraison 9d (aucune ouverture figée) : figée, elle serait refusée (le cas suivant).
    const illisible: WorkflowGraph = {
      nodes: [noeud('w0', 'wait', { delay: 1, unit: 'days' }), noeud('t9', 'template', { templateName: 'relance_panier', language: 'fr' })],
      edges: [fleche('w0', 't9')],
    };
    m.campagnes.set(CAMPAGNE, deScenario({ ouverture: null }, { graphe: illisible }));
    expect((await recap(m)).slice(2, 5)).toEqual([
      'Son ouverture ne se lit pas dans la version en ligne : ouvrez le scénario dans la console avant de cliquer.',
      'Selon chaque contact et ses réponses, son parcours peut ensuite lui envoyer : le modèle « relance_panier » (fr).',
      'Le premier modèle que son départ envoie part comme une ouverture, sans vérifier l’accord du contact ; un modèle marketing envoyé plus loin ne part '
        + 'qu’à un contact qui a donné son accord.',
    ]);
  });

  it('🔴 la ligne du scénario n’est plus celle que le moteur lancerait : refusée dès la préparation, rien ne part', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, deScenario({ scenario: null }));
    const r = await proposer(m.deps, T, CSM, [{ type: 'campagne', campagne: CAMPAGNE }]);
    expect(r).toMatchObject({ ok: false, statut: 409, erreur: expect.stringMatching(/n’est plus un scénario de cet espace/) });
  });

  /**
   * 🔴 LA CAMPAGNE FIGÉE SUR SON OUVERTURE (B10, livraison 9d, décision de Julien du 2026-12-03). La page dit la règle ; une
   * campagne d'avant la colonne n'est pas comparée, et la page dit ce qui vaut pour elle ; un scénario republié depuis la
   * création avec un autre modèle d'ouverture, ou une ouverture qu'une campagne ne peut pas envoyer, refuse le oui (chaque
   * contact serait refusé au départ) ; un scénario supprimé aussi, jamais proposé comme un modèle au nom vide.
   */
  it('🔴 (9d) une campagne d’avant la colonne : la page dit que le nouveau modèle partirait, jamais qu’elle est figée', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, deScenario({ ouverture: null }));
    const l = await recap(m);
    expect(l[3]).toBe('Cette campagne a été préparée avant que les campagnes de scénario ne soient figées sur leur '
      + 'modèle d’ouverture : ses variables et sa catégorie sont fixées sur ce modèle, et si le scénario est republié '
      + 'avec un autre modèle d’ouverture, c’est ce nouveau modèle qui partira, avec ces variables et sans nouvelle '
      + 'vérification de l’accord.');
    expect(l.join('\n')).not.toMatch(/est figée sur cette ouverture/);
  });

  it('🔴 (9d) figée, puis le scénario republié avec un autre modèle d’ouverture : le oui refusé dès la préparation, la raison nomme les deux', async () => {
    const m = monterEnvois();
    const autre: WorkflowGraph = { ...PARCOURS, nodes: [noeud('t1', 'template', { templateName: 'promo_noel', language: 'fr' }), ...PARCOURS.nodes.slice(1)] };
    m.campagnes.set(CAMPAGNE, deScenario({}, { graphe: autre }));
    expect(await proposer(m.deps, T, CSM, [{ type: 'campagne', campagne: CAMPAGNE }])).toEqual({
      ok: false, statut: 409,
      erreur: 'le scénario de cette campagne a été republié avec un autre modèle d’ouverture depuis sa création : la campagne est figée '
        + 'sur le modèle « relance_panier » (fr), et le scénario ouvre maintenant par le modèle « promo_noel » (fr). Aucun contact ne '
        + 'recevrait rien : republiez son ancienne ouverture, ou préparez une nouvelle campagne.',
    });
    // Une ouverture qu'une campagne ne peut pas envoyer (une attente avant le modèle) : refusée de même.
    const attente: WorkflowGraph = { nodes: [noeud('w0', 'wait', { delay: 1, unit: 'days' }), PARCOURS.nodes[0]!], edges: [fleche('w0', 't1')] };
    m.campagnes.set(CAMPAGNE, deScenario({}, { graphe: attente }));
    expect(await proposer(m.deps, T, CSM, [{ type: 'campagne', campagne: CAMPAGNE }])).toMatchObject({ ok: false, statut: 409, erreur: expect.stringMatching(/ne peut pas envoyer/) });
    // La même ouverture, republiée avec une autre suite : proposée.
    m.campagnes.set(CAMPAGNE, deScenario({}, { graphe: { nodes: [PARCOURS.nodes[0]!], edges: [] }, version: 4 }));
    expect((await proposer(m.deps, T, CSM, [{ type: 'campagne', campagne: CAMPAGNE }])).ok).toBe(true);
  });

  it('🔴 (9d) son scénario supprimé : le oui refusé, jamais proposé comme la campagne d’un modèle sans nom', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, deScenario({ workflowId: null, scenario: null, scenarioSupprime: true, status: 'paused' }));
    expect(await proposer(m.deps, T, CSM, [{ type: 'campagne', campagne: CAMPAGNE }])).toEqual({
      ok: false, statut: 409,
      erreur: 'le scénario de cette campagne a été supprimé : elle n’a plus rien à envoyer, et rien ne partirait. Préparez une nouvelle campagne.',
    });
  });

  it('🔴 le scénario republié, modifié, renommé ou supprimé depuis le bouton : le clic est refusé, rien ne part', async () => {
    const changements: Array<[string, EtatConfirme]> = [
      ['republié (une version de plus)', deScenario({}, { version: 4, publieeLe: '2026-12-02T09:00:00.000Z' })],
      ['modifié (un bloc de plus, même version)', deScenario({}, { graphe: { ...PARCOURS, nodes: [...PARCOURS.nodes, noeud('m9', 'quick_message', { body: 'Encore' })] } })],
      ['renommé', deScenario({}, { nom: 'Relance panier 2' })],
      // Supprimé : la clé étrangère vide la colonne (0024, `on delete set null`).
      ['supprimé', deScenario({ workflowId: null, scenario: null })],
    ];
    for (const [quoi, apres] of changements) {
      const m = monterEnvois();
      m.campagnes.set(CAMPAGNE, deScenario());
      const id = await proposeeCampagne(m);
      m.campagnes.set(CAMPAGNE, apres);
      expect(await accepter(m.deps, T, id, ADMIN), quoi).toMatchObject({ ok: false, statut: 409 });
    }
    expect(lancements.appels).toEqual([]);
    // Rien de changé : le clic lance la campagne, par le chemin de la console.
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, deScenario());
    expect((await accepter(m.deps, T, await proposeeCampagne(m), ADMIN)).ok).toBe(true);
    expect(lancements.appels).toEqual([{ campagne: CAMPAGNE, quand: null }]);
  });

  it('🔴 un appel de Connecteurs API changé depuis le bouton (ce qu’il emporte) : le clic est refusé, rien ne part', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, deScenario());
    const id = await proposeeCampagne(m);
    m.appelDeclare.valeur = { ...m.appelDeclare.valeur, donnees: [...m.appelDeclare.valeur.donnees, { libelle: 'le champ « iban » du contact', champ: 'iban' }] };
    expect(await accepter(m.deps, T, id, ADMIN)).toMatchObject({ ok: false, statut: 409, details: { code: 'modifiee' } });
    expect(lancements.appels).toEqual([]);
  });

  it('🔴 une exécution coupée avant le lancement, reprise après une republication du scénario : rien n’est lancé', async () => {
    const m = monterEnvois();
    m.campagnes.set(CAMPAGNE, deScenario());
    const id = await proposeeCampagne(m);
    const repo = (m.deps.envois as unknown as { campagnes: { repo: { etatPourConfirmation: (t: string, c: string) => Promise<EtatConfirme | null> } } }).campagnes.repo;
    const lire = repo.etatPourConfirmation;
    let lectures = 0;
    repo.etatPourConfirmation = async (t, c) => { lectures += 1; if (lectures === 2) throw new Error('base en panne'); return lire(t, c); };
    const coupee = await accepter(m.deps, T, id, ADMIN);
    expect(coupee.ok && coupee.valeur.etat).toBe('interrompue');
    m.campagnes.set(CAMPAGNE, deScenario({}, { version: 4 }));
    const v = await reprendre(m.deps, T, id);
    expect(lancements.appels).toEqual([]);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'modifiee' } }] });
  });
});
