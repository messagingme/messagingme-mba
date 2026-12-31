import { describe, it, expect } from 'vitest';
import { creerAgentSimple, nomCandidat, terminerAgentSimple, ESSAIS_NOM_MAX, type DepsAgentSimple } from '../src/agent/simple';
import type { AgentComplet, PatchAgent } from '../src/agent/agent-store';
import { LabelAgentDejaPris } from '../src/agent/agent-store';
import { ficheVide } from '../src/agent/fiche';
import { CreditInsuffisantPourCle } from '../src/agent/provisionner-cle';
import { MAX_LABEL_AGENT, type AuteurModification } from '../src/agent/gestion';
import type { OutilComplet } from '../src/agent/catalog';
import type { IntegrationsFiche } from '../src/agent/setup/couverture';
import type { DepsRedactionObjectif } from '../src/agent/simple-objectif';
import { SANS_MCP } from './outils-mcp';
import { AUCUN_GESTE } from './gestes';
import { TOUTES_LES_DONNEES } from '../web/lib/partage/donnees-agent';

/**
 * LE MODE SIMPLE DE L'AGENT IA (plan `docs/superpowers/plans/2026-12-21-agent-ia-mode-simple.md`, tâches 1 et 3).
 * Un agent et des outils en mémoire, que le patch fusionne comme le SQL : la fin du parcours passe par la VRAIE gestion
 * (`creerAgent`, `modifierAgent`, `changerStatut` et son lint) et les VRAIES fonctions d'outils de la console.
 */
const AG = '11111111-1111-4111-8111-111111111111';
const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const AUTEUR: AuteurModification = { userId: USER, origine: 'formulaire' };
const ESPACE = 'Boutique Lumière';
const HAIKU = 'anthropic/claude-haiku-4.5';

interface Options {
  pris?: string[];
  fiches?: string[];
  creditRefuse?: boolean;
  integrations?: IntegrationsFiche;
  boutiqueCasse?: boolean;
  accesIa?: 'epuise' | 'agence';
  redaction?: DepsRedactionObjectif | null;
}

function monter(o: Options = {}) {
  let agent: AgentComplet | null = null;
  const outils: OutilComplet[] = [];
  let n = 0;
  const cap = { creations: [] as Array<{ label: string; modele: string }>, patches: [] as PatchAgent[], repondeur: 0, ajouts: 0 };
  const fiches = o.fiches ?? ['Livraison et retours', 'Guide des tailles'];
  const deps: DepsAgentSimple = {
    agents: {
      complet: async (_t, id) => (agent !== null && id === agent.id ? agent : null),
      create: async (_t, label, mentionIa, modele) => {
        if ((o.pris ?? []).includes(label)) throw new LabelAgentDejaPris();
        cap.creations.push({ label, modele });
        agent = {
          id: AG, label, status: 'draft', mentionIa, modele, maxTours: 8, maxAppelsOutils: 12, budgetMicroEur: 30_000,
          inactiviteMinutes: 30, contactInconnu: 'lecture_seule', transfertMode: null, contenu: ficheVide(), ficheVersion: 1,
        };
        return agent;
      },
      patch: async (_t, id, patch) => {
        if (agent === null || id !== agent.id) return null;
        cap.patches.push(patch);
        const { contenu, ficheVersionAttendue: _v, ...colonnes } = patch;
        agent = { ...agent, ...colonnes, contenu: { ...agent.contenu, ...(contenu ?? {}) }, ficheVersion: agent.ficheVersion + (contenu ? 1 : 0) };
        return agent;
      },
    },
    modeleParDefaut: 'zai/glm-4.7-flash',
    etatPourLint: async () => (agent === null ? null : {
      fiche: agent.contenu, fichesConnaissance: fiches.length,
      outilsActifs: outils.filter((x) => x.actif).length,
      handlersActifs: outils.filter((x) => x.actif).map((x) => String(x.binding.handler)),
      outilsMcpDebranches: [],
    }),
    ...(o.creditRefuse ? { assurerCleModele: async () => { throw new CreditInsuffisantPourCle(0); } } : {}),
    creditIa: { acces: async () => o.accesIa ?? 'epuise' },
    historique: { ecrire: async () => undefined },
    audit: async () => undefined,
    oublierRepondeur: async () => { cap.repondeur++; return false; },
    langueDeLaPersonne: async (_t, userId) => (userId === USER ? 'de' : 'fr'),
    nomDeLEspace: async () => ESPACE,
    boutique: async () => {
      if (o.boutiqueCasse) throw new Error('shopify indisponible');
      return { plateforme: 'shopify', adresse: 'https://lumiere.example' };
    },
    integrations: async () => o.integrations ?? { shopify: true, hubspot: [{ cle: 'hs_contact_statut', libelle: 'Statut client' }] },
    outils: {
      listToutes: async () => outils,
      ajouter: async (_t, _a, x) => {
        cap.ajouts++;
        const outil: OutilComplet = {
          ...SANS_MCP, ...AUCUN_GESTE(), id: `bbbbbbbb-bbbb-4bbb-8bbb-${String(++n).padStart(12, '0')}`, tenantId: 't1',
          origin: 'mba', name: x.name, title: x.title, description: x.description, nePasUtiliser: x.nePasUtiliser,
          params: x.params as OutilComplet['params'], binding: { handler: x.handler }, sourceId: null, requestId: null,
          nature: 'integre', outputPaths: [], risk: x.risk, timeoutMs: 8000, maxBytes: 16384, autonome: false,
          actif: false, activeLe: null, autonomeLe: null, inappelable: null,
        };
        outils.push(outil);
        return outil;
      },
      patch: async (_t, _a, id, p) => {
        const i = outils.findIndex((x) => x.id === id);
        if (i < 0) return null;
        outils[i] = { ...outils[i]!, ...(p.description !== undefined ? { description: p.description } : {}), ...(p.nePasUtiliser !== undefined ? { nePasUtiliser: p.nePasUtiliser } : {}), ...(p.donneesLues ? { outputPaths: [...p.donneesLues] } : {}) };
        return outils[i]!;
      },
      activer: async (_t, _a, id, actif) => {
        const i = outils.findIndex((x) => x.id === id);
        if (i < 0) return null;
        outils[i] = { ...outils[i]!, actif, activeLe: actif ? '2026-12-21T00:00:00.000Z' : null };
        return outils[i]!;
      },
    },
    sortiesDeLAgent: async () => [],
    connaissance: { lister: async () => fiches.map((titre) => ({ titre })) },
    redaction: o.redaction ?? null,
  };
  return { deps, cap, outils, lire: () => agent, remettreEnBrouillon: () => { if (agent) agent = { ...agent, status: 'draft' }; } };
}

const parHandler = (outils: OutilComplet[], h: string) => outils.filter((x) => x.binding.handler === h);

describe('mode Simple : créer l’agent au premier clic', () => {
  it('crée un brouillon sur Claude Haiku 4.5, pas sur le défaut du serveur', async () => {
    const m = monter();
    const r = await creerAgentSimple(m.deps, 't1', AUTEUR);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valeur.agent.modele).toBe(HAIKU);
    // La langue de la personne qui crée, et non celle par défaut.
    expect(r.valeur.agent.mentionIa).toBe('Sie schreiben mit einem automatischen Assistenten.');
    expect(r.valeur.agent.status).toBe('draft');
    expect(m.cap.creations[0]?.modele).toBe(HAIKU);
  });

  it('nomme l’agent « Assistant <espace> », dans sa liste comme dans sa fiche', async () => {
    const m = monter();
    const r = await creerAgentSimple(m.deps, 't1', AUTEUR);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.agent.label).toBe(`Assistant ${ESPACE}`);
    expect(r.valeur.agent.contenu.nom).toBe(`Assistant ${ESPACE}`);
  });

  it('ajoute 2, puis 3 quand le nom est pris ; la fiche garde le nom sans suffixe', async () => {
    const m = monter({ pris: [`Assistant ${ESPACE}`, `Assistant ${ESPACE} 2`] });
    const r = await creerAgentSimple(m.deps, 't1', AUTEUR);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.agent.label).toBe(`Assistant ${ESPACE} 3`);
    expect(r.valeur.agent.contenu.nom).toBe(`Assistant ${ESPACE}`);
  });

  it('prend le nom saisi pour la liste ; le nom que l’agent se donne reste déduit de l’espace', async () => {
    const m = monter();
    const r = await creerAgentSimple(m.deps, 't1', AUTEUR, { label: '  Service client  ' });
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.agent.label).toBe('Service client');
    expect(r.valeur.agent.contenu.nom).toBe(`Assistant ${ESPACE}`);
  });

  it('🔴 un nom saisi déjà pris est refusé (409), jamais suffixé dans le dos du client', async () => {
    const m = monter({ pris: ['Service client'] });
    const r = await creerAgentSimple(m.deps, 't1', AUTEUR, { label: 'Service client' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.statut).toBe(409);
    expect(m.cap.creations).toHaveLength(0);
  });

  it('un nom vide ou trop long est refusé (400) avant toute création', async () => {
    for (const label of ['   ', 'x'.repeat(MAX_LABEL_AGENT + 1), 12]) {
      const m = monter();
      const r = await creerAgentSimple(m.deps, 't1', AUTEUR, { label });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.statut).toBe(400);
      expect(m.cap.creations).toHaveLength(0);
    }
  });

  it('refuse lisiblement quand aucun suffixe n’est libre, sans boucler', async () => {
    const pris = Array.from({ length: ESSAIS_NOM_MAX }, (_, i) => nomCandidat(ESPACE, i + 1));
    const r = await creerAgentSimple(monter({ pris }).deps, 't1', AUTEUR);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.statut).toBe(409);
  });

  it('borne le nom AVANT le suffixe', () => {
    const long = 'x'.repeat(300);
    expect(nomCandidat(long, 1).length).toBeLessThanOrEqual(MAX_LABEL_AGENT);
    expect(nomCandidat(long, 12).length).toBeLessThanOrEqual(MAX_LABEL_AGENT);
    expect(nomCandidat(long, 12).endsWith(' 12')).toBe(true);
  });

  it('rend le refus de crédit tel quel (422), avant toute création', async () => {
    const m = monter({ creditRefuse: true });
    const r = await creerAgentSimple(m.deps, 't1', AUTEUR);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.statut).toBe(422);
    expect(m.cap.creations).toHaveLength(0);
    // 0373 : chez le client d'une agence, il n'y a rien à recharger, le refus renvoie vers elle.
    const marchand = await creerAgentSimple(monter({ creditRefuse: true, accesIa: 'agence' }).deps, 't1', AUTEUR);
    if (marchand.ok || r.ok) throw new Error('les deux refusent');
    expect(marchand.erreur).toMatch(/votre agence/);
    expect(marchand.erreur).not.toMatch(/recharge/);
    expect(r.erreur).not.toMatch(/agence/);
  });

  it('rend la boutique et les libellés des champs HubSpot', async () => {
    const r = await creerAgentSimple(monter().deps, 't1', AUTEUR);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.boutique).toEqual({ plateforme: 'shopify', adresse: 'https://lumiere.example' });
    expect(r.valeur.champsHubspot).toEqual(['Statut client']);
  });

  it('une boutique illisible ne bloque pas la création', async () => {
    const r = await creerAgentSimple(monter({ boutiqueCasse: true }).deps, 't1', AUTEUR);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.valeur.boutique).toBeNull();
  });
});

describe('mode Simple : terminer et activer', () => {
  const OUI = { donnees: true, transfert: { mode: 'business_hours', quand: 'Les réclamations et les demandes de remboursement.' } };

  async function cree(o: Options = {}) {
    const m = monter(o);
    const r = await creerAgentSimple(m.deps, 't1', AUTEUR);
    if (!r.ok) throw new Error(r.erreur);
    return m;
  }

  it('active l’agent avec son objectif, son ton et les outils voulus', async () => {
    const m = await cree();
    const r = await terminerAgentSimple(m.deps, 't1', AG, OUI, AUTEUR);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valeur.status).toBe('active');
    expect(r.valeur.transfertMode).toBe('business_hours');
    expect(r.valeur.contenu.ton).toMatch(/Vouvoie/);
    expect(r.valeur.contenu.objectif).toContain(ESPACE);
    const chercher = parHandler(m.outils, 'chercher_connaissance');
    const fiche = parHandler(m.outils, 'lire_contact');
    const main = parHandler(m.outils, 'escalader');
    expect(chercher.map((x) => x.actif)).toEqual([true]);
    expect(fiche.map((x) => x.actif)).toEqual([true]);
    // La carte de « Lire la fiche du contact » est écrite d'après ce qui est branché (Shopify : le lien de suivi).
    expect(fiche[0]!.description).toContain('shopify_lien_suivi');
    expect(main.map((x) => x.actif)).toEqual([true]);
    expect(main[0]!.description).toBe('Les réclamations et les demandes de remboursement.');
  });

  it('branche non : aucun outil de transfert, mode never, et la réclamation recopiée en tête', async () => {
    const m = await cree();
    const reclamation = 'Écrivez à sav@lumiere.example, réponse sous 48 h.';
    const r = await terminerAgentSimple(m.deps, 't1', AG, { donnees: false, transfert: { mode: 'never', reclamation } }, AUTEUR);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.transfertMode).toBe('never');
    expect(r.valeur.contenu.objectif.startsWith('RÈGLE PRIORITAIRE')).toBe(true);
    expect(r.valeur.contenu.objectif).toContain(`« ${reclamation} »`);
    expect(parHandler(m.outils, 'escalader')).toHaveLength(0);
    expect(parHandler(m.outils, 'lire_contact')).toHaveLength(0);
  });

  it('relancer la fin ne pose aucun outil en double', async () => {
    const m = await cree();
    await terminerAgentSimple(m.deps, 't1', AG, OUI, AUTEUR);
    const ajoutsApresPremiere = m.cap.ajouts;
    // Une relance après une fin coupée en route : l'agent est encore en brouillon, ses outils sont déjà posés.
    m.remettreEnBrouillon();
    const r = await terminerAgentSimple(m.deps, 't1', AG, OUI, AUTEUR);
    expect(r.ok).toBe(true);
    expect(m.cap.ajouts).toBe(ajoutsApresPremiere);
    for (const h of ['chercher_connaissance', 'lire_contact', 'escalader']) expect(parHandler(m.outils, h)).toHaveLength(1);
  });

  it('un second clic sur un agent déjà actif est refusé (409), sans rien écrire', async () => {
    const m = await cree();
    await terminerAgentSimple(m.deps, 't1', AG, OUI, AUTEUR);
    const patches = m.cap.patches.length;
    const r = await terminerAgentSimple(m.deps, 't1', AG, OUI, AUTEUR);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.statut).toBe(409);
    expect(m.cap.patches.length).toBe(patches);
  });

  it('refuse un corps invalide (400) en nommant le champ', async () => {
    const m = await cree();
    const r = await terminerAgentSimple(m.deps, 't1', AG, { donnees: true, transfert: { mode: 'always' } }, AUTEUR);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.statut).toBe(400);
      expect(r.erreur).toContain('transfert');
    }
  });

  it('refuse une règle de transfert qui dit « jamais » (400)', async () => {
    const m = await cree();
    const r = await terminerAgentSimple(m.deps, 't1', AG, { donnees: true, transfert: { mode: 'always', quand: 'Jamais.' } }, AUTEUR);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.statut).toBe(400);
  });

  it('refuse sans fiche de connaissance (422), avant tout appel au modèle', async () => {
    let appels = 0;
    const redaction: DepsRedactionObjectif = {
      completer: async () => { appels++; throw new Error('ne doit pas partir'); },
      modele: 'm',
      budget: { depenses: { lire: async () => 0, ajouter: async () => undefined, reserver: async () => true }, plafondEuros: 2, tauxEurParDollar: 0.9 },
    };
    const m = await cree({ fiches: [], redaction });
    const r = await terminerAgentSimple(m.deps, 't1', AG, OUI, AUTEUR);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.statut).toBe(422);
    expect(appels).toBe(0);
    expect(m.lire()?.status).toBe('draft');
  });

  it('un identifiant inconnu ou mal formé rend 404', async () => {
    const m = await cree();
    const inconnu = await terminerAgentSimple(m.deps, 't1', '22222222-2222-4222-8222-222222222222', OUI, AUTEUR);
    const malForme = await terminerAgentSimple(m.deps, 't1', 'pas-un-uuid', OUI, AUTEUR);
    expect(inconnu.ok || malForme.ok).toBe(false);
    if (!inconnu.ok) expect(inconnu.statut).toBe(404);
    if (!malForme.ok) expect(malForme.statut).toBe(404);
  });

  it('sans utilisateur identifié : refus (403) avant toute écriture', async () => {
    const m = await cree();
    const patches = m.cap.patches.length;
    const r = await terminerAgentSimple(m.deps, 't1', AG, OUI, { userId: null, origine: 'formulaire' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.statut).toBe(403);
    expect(m.cap.patches.length).toBe(patches);
    expect(m.cap.ajouts).toBe(0);
  });

  it('données oui sans aucune intégration : « Lire la fiche du contact » actif, avec les mots du catalogue', async () => {
    const m = await cree({ integrations: { shopify: false, hubspot: [] } });
    const r = await terminerAgentSimple(m.deps, 't1', AG, OUI, AUTEUR);
    expect(r.ok).toBe(true);
    const fiche = parHandler(m.outils, 'lire_contact');
    expect(fiche.map((x) => x.actif)).toEqual([true]);
    expect(fiche[0]!.description).not.toContain('shopify_lien_suivi');
  });

  it('🔴 le choix coché part sur l’outil, et sa carte ne parle que de lui', async () => {
    const m = await cree();
    const r = await terminerAgentSimple(m.deps, 't1', AG, { ...OUI, donnees: ['champ:prenom', 'commandes', 'commandes'] }, AUTEUR);
    expect(r.ok).toBe(true);
    const fiche = parHandler(m.outils, 'lire_contact');
    expect(fiche.map((x) => [x.actif, x.outputPaths])).toEqual([[true, ['champ:prenom', 'commandes']]]);
    expect(fiche[0]!.description).not.toContain('shopify_lien_suivi');
    expect(fiche[0]!.description).not.toContain('hs_contact_statut');
  });

  it('rien de coché : l’outil n’est pas posé (une liste vide se lirait « tout »)', async () => {
    const m = await cree();
    expect((await terminerAgentSimple(m.deps, 't1', AG, { ...OUI, donnees: [] }, AUTEUR)).ok).toBe(true);
    expect(parHandler(m.outils, 'lire_contact')).toHaveLength(0);
  });

  it('relancer la fin sans rien de coché éteint l’outil posé la première fois', async () => {
    const m = await cree();
    await terminerAgentSimple(m.deps, 't1', AG, OUI, AUTEUR);
    m.remettreEnBrouillon();
    await terminerAgentSimple(m.deps, 't1', AG, { ...OUI, donnees: [] }, AUTEUR);
    expect(parHandler(m.outils, 'lire_contact').map((x) => x.actif)).toEqual([false]);
  });

  it('la console d’avant ce choix envoie un oui : tout est coché', async () => {
    const m = await cree();
    await terminerAgentSimple(m.deps, 't1', AG, OUI, AUTEUR);
    expect(parHandler(m.outils, 'lire_contact')[0]!.outputPaths).toEqual([...TOUTES_LES_DONNEES]);
  });

  it('une donnée inconnue est refusée (400)', async () => {
    const m = await cree();
    const r = await terminerAgentSimple(m.deps, 't1', AG, { ...OUI, donnees: ['tout'] }, AUTEUR);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.statut).toBe(400);
  });

  it('ne touche jamais au répondeur de l’espace', async () => {
    const m = await cree();
    await terminerAgentSimple(m.deps, 't1', AG, OUI, AUTEUR);
    expect(m.cap.repondeur).toBe(0);
  });
});
