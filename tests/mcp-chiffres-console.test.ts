import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { OUTILS, outilsPour, type DepsMcp } from '../src/mcp/outils';
import { traiterMessage } from '../src/mcp/serveur';
import { CODE_ERREUR_MAX, LISTE_FILTRE_MAX, PLAFOND_CONTACTS_ERREUR, contactsDuCode, type StatsRouteDeps } from '../src/http/stats';
import { FILTRE_JOURNAL_MAX, lireJournalAudit } from '../src/http/contacts';
import { BORNES_MODELE } from '../src/api/modele-meta';
import { addDays, todayParis, type DateRange } from '../src/stats/range';
import { NOM_DU_SCENARIO } from '../src/shopify/lignes';
import type { ErrorBreakdownRow, TemplateBreakdownRow } from '../src/stats/store.pg';
import type { PricingSummary } from '../src/meta/pricing';
import type { ErreurLivraison } from '../src/ops/erreurs-livraison.pg';
import type { Performance } from '../src/stats/performance';
import type { ChiffresEquipe, PerformanceEquipe } from '../src/stats/equipe';
import type { RoiVentes } from '../src/shopify/roi';
import type { JoignabiliteShopify } from '../web/lib/partage/joignabilite-shopify';
import type { AuditEntry } from '../src/audit/store.pg';

/**
 * LES CHIFFRES DU RESTE DE LA CONSOLE DEPUIS CLAUDE (lot 1 du CSM virtuel, B10, livraison 7f-1) : les statistiques par
 * modèle, les échecs par code et leurs contacts, la performance de l'équipe, celle de chaque personne affectée, le ROI, la joignabilité
 * des commandes, le journal d'audit. Huit lectures, par les MÊMES fonctions que leurs routes (`statistiquesDesModeles`, `contactsDuCode`,
 * `lireJournalAudit`, et les lectures du câblage), sur le MÊME câblage (`chiffres.route`, `compte.journal`). Les routes
 * elles-mêmes ont leurs tests, inchangés : `tests/http-stats-settings.test.ts` et `tests/contacts-purge-audit.test.ts`.
 * 🔴 Le journal d'audit, au nom d'une personne seulement (rouge de la relecture) : ses détails gardent l'adresse entière
 * d'un webhook sortant, les clés d'API, les applications autorisées.
 */
const T = 't1';
const AILLEURS = 't2';
const PERSONNE = { userId: 'u-admin', autorisationId: 'a-1' };
/** Les contacts d'un code que l'outil rend, au plus (relecture : la route en montre 200, au-delà du budget d'un client MCP). */
const CONTACTS_PAR_L_OUTIL = 100;
const C1 = '11111111-1111-4111-8111-111111111111';
const C2 = '22222222-2222-4222-8222-222222222222';
const DU = '2026-09-28';
const AU = '2026-10-11';
const PERIODE = { du: DU, au: AU };
const NOMS = [
  'get_template_stats', 'get_error_stats', 'list_error_contacts', 'get_team_performance', 'get_assignment_performance',
  'get_roi_stats', 'get_reachability_stats', 'get_audit_log',
];
const outil = (nom: string) => OUTILS.find((o) => o.nom === nom)!;

const BREAKDOWN: TemplateBreakdownRow[] = [{ name: 'promo', category: 'marketing', count: 4 }, { name: 'suivi', category: null, count: 1 }];
const PRICING: PricingSummary = {
  byCategory: {
    marketing: { category: 'marketing', cost: 12.3456, volume: 100, ratePerMessage: 0.123456 },
    utility: { category: 'utility', cost: 1, volume: 50, ratePerMessage: 0.02 },
  },
  totalCost: 13.3456,
  currency: 'EUR',
};
// Le code le moins fréquent vient en premier : l'ordre rendu est celui du total, pas celui de la lecture.
const ERREURS: ErrorBreakdownRow[] = [
  { code: 131026, count: 5, templateName: 'promo', campaignId: C1, campaignName: 'Soldes' },
  { code: 131049, count: 3, templateName: 'promo', campaignId: C1, campaignName: 'Soldes' },
  // Une campagne RCS porte un nom de modèle vide.
  { code: 131049, count: 4, templateName: '', campaignId: C2, campaignName: 'Canal RCS' },
];
const lignesContacts = (n: number): ErreurLivraison[] => Array.from({ length: n }, (_, i) => ({
  recipientId: `r${i}`, campaignId: C1, campaignName: 'Soldes', telephone: `+3361234${String(i).padStart(4, '0')}`,
  contactId: `ct${i}`, contactNom: null, code: 131049, message: 'Re-engagement message', origine: 'envoi' as const,
  at: '2026-10-01T10:00:00.000Z',
}));
const PERF: Performance = {
  mesureDepuis: '2026-09-29T00:00:00.000Z', mode: 'ouvre', fuseau: 'Europe/Paris',
  reponse: { mediane: 60_000, p90: 120_000, n: 3 }, resolution: { mediane: 3_600_000, p90: null, n: 1 },
  demandes: 4, resolues: 2, resoluesSansReponse: 1, ouvertes: 2, plusAncienneOuverte: '2026-09-20T10:00:00.000Z',
  parJour: [{ jour: '2026-10-01', demandes: 4, reponseMediane: 60_000, resolutionMediane: null }],
  parCollaborateur: [
    { qui: { genre: 'collaborateur', userId: 'u1', nom: 'Camille' }, reponses: 2, reponseMediane: 60_000, closes: 1, resolutionMediane: 3_600_000 },
    { qui: { genre: 'ancien' }, reponses: 1, reponseMediane: 30_000, closes: 0, resolutionMediane: null },
    { qui: { genre: 'automatique' }, reponses: 0, reponseMediane: null, closes: 1, resolutionMediane: null },
  ],
};
const PERF_VIDE: Performance = {
  ...PERF, mesureDepuis: null, mode: 'brut', reponse: { mediane: null, p90: null, n: 0 }, resolution: { mediane: null, p90: null, n: 0 },
  demandes: 0, resolues: 0, resoluesSansReponse: 0, ouvertes: 0, plusAncienneOuverte: null, parJour: [], parCollaborateur: [],
};
const MESURE_VIDE = { moyenne: null, mediane: null, n: 0 };
const CHIFFRES: ChiffresEquipe = {
  affectees: 9, prises: 8, revenues: 2, closes: 3, closesSansReponse: 1, sansCloture: 2, enCoursDeLaPeriode: 2, enCours: 4, enAttente: 1,
  reponse: { moyenne: 90_000, mediane: 60_000, n: 6 }, clotureBrute: { moyenne: 7_200_000, mediane: 3_600_000, n: 3 },
  clotureHorsAttente: { moyenne: 3_600_000, mediane: 1_800_000, n: 3 },
};
const CHIFFRES_VIDES: ChiffresEquipe = {
  affectees: 0, prises: 0, revenues: 0, closes: 0, closesSansReponse: 0, sansCloture: 0, enCoursDeLaPeriode: 0, enCours: 0, enAttente: 0,
  reponse: MESURE_VIDE, clotureBrute: MESURE_VIDE, clotureHorsAttente: MESURE_VIDE,
};
const EQUIPE: PerformanceEquipe = {
  mesureDepuis: '2026-09-29T00:00:00.000Z', mode: 'ouvre', fuseau: 'Europe/Paris', total: CHIFFRES,
  parPersonne: [
    { qui: { genre: 'collaborateur', userId: 'u1', nom: 'Camille' }, ...CHIFFRES },
    { qui: { genre: 'ancien' }, ...CHIFFRES_VIDES, affectees: 1 },
  ],
};
/** Le ROI d'une période : une série dense, le chiffre cumulé de 10 en 10 (du texte), le coût de 1 en 1. */
function roi(range: DateRange, vide: boolean): RoiVentes {
  const serie: RoiVentes['serie'] = [];
  let i = 0;
  for (let j = range.from; j <= range.to; j = addDays(j, 1)) {
    i += 1;
    serie.push({ jour: j, chiffreCumule: vide ? '0' : `${i * 10}.00`, coutCumule: vide ? 0 : i });
  }
  if (vide) {
    return { devise: null, serie, depense: 0, ramene: '0', prouve: '0', roiPct: null, ia: 0, estime: false, partiel: false, autresDevises: [], sources: [], autres: null };
  }
  return {
    devise: 'EUR', serie, depense: 14, ramene: '140.00', prouve: '20.00', roiPct: 900, ia: 2, estime: true, partiel: false,
    autresDevises: [{ devise: 'USD', cout: 3 }],
    sources: [
      { source: 'relance_panier', campaignId: null, nom: null, cout: 5, brut: '80.00', roiPct: 1500, partiel: false },
      { source: 'campagne', campaignId: C1, nom: 'Soldes', cout: 7, brut: '60.00', roiPct: 757, partiel: false },
    ],
    autres: { sources: 3, cout: 2 },
  };
}
const JOIGNABILITE: JoignabiliteShopify = {
  expediees: 10, messagesLivres: 12, livrees: 6, supprimees: 1, sansNumero: 1, invalides: 1, enAttente: 0, pasLivrable: 1, testExpediees: 2,
};
const JOIGNABILITE_VIDE: JoignabiliteShopify = {
  expediees: 0, messagesLivres: 0, livrees: 0, supprimees: 0, sansNumero: 0, invalides: 0, enAttente: 0, pasLivrable: 0, testExpediees: 0,
};
const ENTREES: AuditEntry[] = [
  { id: 'a1', at: '2026-10-01T10:00:00.000Z', actorEmail: 'admin@exemple.fr', action: 'contact.purged', targetKind: 'contact', targetId: C1, detail: { lot: 1 }, ip: '203.0.113.7', agentUtilisateur: 'Mozilla/5.0', canal: 'console' },
];

type Appel = { quoi: string; tenant: string; range?: DateRange; plus?: unknown };

/**
 * Le journal d'audit, comme le vrai dépôt (`PgAuditStore`) : une classe dont la méthode lit `this`, pour qu'une méthode
 * détachée par un câblage lève ici au lieu de passer.
 */
class FauxJournal {
  constructor(private readonly appels: Appel[], private readonly entrees: AuditEntry[] = ENTREES) {}
  async list(tenant: string, opts: Record<string, unknown>): Promise<AuditEntry[]> {
    this.appels.push({ quoi: 'journal', tenant, plus: opts });
    return tenant === T ? this.entrees : [];
  }
}

/**
 * Le câblage de la route des statistiques, réduit à ce que les outils lisent, et qui note chaque appel. Les données
 * n'existent que dans l'espace T : un outil qui lirait un autre espace que le sien rendrait celles de T, ou du vide.
 */
function monter(o: { contacts?: number; erreurs?: ErrorBreakdownRow[]; entrees?: AuditEntry[] } = {}) {
  const appels: Appel[] = [];
  const dans = <V>(tenant: string, v: V, vide: V): V => (tenant === T ? v : vide);
  const route = {
    stats: {
      getTemplateBreakdown: async (tenant: string, range: DateRange) => {
        appels.push({ quoi: 'modeles', tenant, range });
        return dans(tenant, BREAKDOWN, []);
      },
      getErrorBreakdown: async (tenant: string, range: DateRange, templateName?: string) => {
        appels.push({ quoi: 'erreurs', tenant, range, plus: templateName });
        return dans(tenant, o.erreurs ?? ERREURS, []);
      },
    },
    getPricing: async (tenant: string, range: DateRange) => {
      appels.push({ quoi: 'facture', tenant, range });
      return dans(tenant, PRICING, null);
    },
    margeTemplate: async (tenant: string) => {
      appels.push({ quoi: 'marge', tenant });
      return 150;
    },
    getErrorContacts: async (tenant: string, range: DateRange, code: number, filter: unknown) => {
      appels.push({ quoi: 'contacts', tenant, range, plus: { code, filter } });
      return dans(tenant, lignesContacts(o.contacts ?? 2), []);
    },
    getPerformance: async (tenant: string, range: DateRange) => {
      appels.push({ quoi: 'performance', tenant, range });
      return dans(tenant, PERF, PERF_VIDE);
    },
    getEquipe: async (tenant: string, range: DateRange) => {
      appels.push({ quoi: 'equipe', tenant, range });
      return dans(tenant, EQUIPE, { ...EQUIPE, total: CHIFFRES_VIDES, parPersonne: [] });
    },
    getRoiVentes: async (tenant: string, range: DateRange) => {
      appels.push({ quoi: 'roi', tenant, range });
      return roi(range, tenant !== T);
    },
    getJoignabilite: async (tenant: string, range: DateRange) => {
      appels.push({ quoi: 'joignabilite', tenant, range });
      return dans(tenant, JOIGNABILITE, JOIGNABILITE_VIDE);
    },
  } as unknown as StatsRouteDeps;
  const deps = { chiffres: { route }, compte: { journal: new FauxJournal(appels, o.entrees) } } as unknown as DepsMcp;
  return { deps, appels };
}

/** Un appel d'outil, au nom d'une personne : les sept chiffres l'ignorent, le journal d'audit l'exige. */
const appeler = (deps: DepsMcp, nom: string, args: Record<string, unknown> = {}, tenant = T) =>
  outil(nom).executer(deps, tenant, args, PERSONNE) as Promise<Record<string, any>>;

describe('les chiffres du reste de la console depuis Claude (CSM, B10, livraison 7f-1)', () => {
  it('🔴 huit lectures : sept sans personne exigée, qu’une clé mcp:read voit ; le journal d’audit, au nom d’une personne seulement', () => {
    const parCle = outilsPour({ scopes: ['mcp:read'], personne: null }).map((o) => o.nom);
    const parPersonne = outilsPour({ scopes: ['mcp:read'], personne: PERSONNE }).map((o) => o.nom);
    for (const nom of NOMS) {
      expect(outil(nom), nom).toMatchObject({ scope: 'mcp:read', annotations: { readOnlyHint: true } });
      expect(parPersonne, nom).toContain(nom);
    }
    for (const nom of NOMS.filter((n) => n !== 'get_audit_log')) {
      expect(outil(nom).exigePersonne, nom).toBeUndefined();
      expect(parCle, nom).toContain(nom);
    }
    // 🔴 Ses détails gardent l'adresse entière d'un webhook sortant, les clés d'API et leurs droits, les applications
    // autorisées : ce que list_webhook_endpoints, list_api_keys et list_authorized_apps réservent à une personne.
    expect(outil('get_audit_log').exigePersonne).toBe(true);
    expect(parCle).not.toContain('get_audit_log');
    expect(Object.fromEntries(NOMS.map((n) => [n, outil(n).fonction]))).toEqual({
      get_template_stats: 'console', get_error_stats: 'console', list_error_contacts: 'console', get_team_performance: 'statistiques',
      get_assignment_performance: 'statistiques', get_roi_stats: 'statistiques', get_reachability_stats: 'statistiques', get_audit_log: 'console',
    });
  });

  it('🔴 une clé mcp:read ne lit pas le journal d’audit, ni par le serveur ni en appelant l’outil : rien n’est lu', async () => {
    const { deps, appels } = monter();
    const URL_MAKE = 'https://hook.eu1.make.com/k3x9q2jetonsecretdemake7f1';
    const serveur = {
      ...deps,
      offres: { offreDe: async () => ({ offre: 'pro', droits: { fonctions: new Set(['console', 'statistiques']), limites: {} } }) },
      numero: { abonnement: async () => null, suiteDuPro: async () => null },
      application: { filiere: async () => 'api' },
      journal: async () => {},
      compte: { journal: { list: async (t: string, o: unknown) => { appels.push({ quoi: 'journal', tenant: t, plus: o }); return [{ ...ENTREES[0]!, action: 'evenements.adresse_creee', detail: { url: URL_MAKE } }]; } } },
    } as unknown as DepsMcp;
    const message = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_audit_log', arguments: {} } };
    const parCle = JSON.stringify(await traiterMessage(serveur, { tenantId: T, scopes: ['mcp:read'], personne: null, acces: 'k1' }, message));
    expect(parCle).toContain('outil inconnu ou non autorisé');
    expect(parCle).not.toContain(URL_MAKE);
    await expect(outil('get_audit_log').executer(deps, T, {}, null)).rejects.toMatchObject({ code: 'forbidden' });
    expect(appels).toEqual([]);
    // Au nom d'une personne : la même lecture que l'écran.
    expect(JSON.stringify(await traiterMessage(serveur, { tenantId: T, scopes: ['mcp:read'], personne: PERSONNE, acces: 'oauth:a1' }, message))).toContain('evenements.adresse_creee');
    expect(appels).toHaveLength(1);
  });

  it('🔴 chaque outil lit l’espace du jeton, et lui seul', async () => {
    const args: Record<string, Record<string, unknown>> = { list_error_contacts: { code: 131049 } };
    for (const nom of NOMS) {
      const { deps, appels } = monter();
      await appeler(deps, nom, args[nom] ?? {}, AILLEURS);
      expect(appels.length, nom).toBeGreaterThan(0);
      expect(appels.map((a) => a.tenant), nom).toEqual(appels.map(() => AILLEURS));
    }
  });

  it('🔴 une période mal formée est refusée avant toute lecture ; absente, ce sont les 30 derniers jours', async () => {
    for (const nom of NOMS.filter((n) => n !== 'get_audit_log')) {
      const { deps, appels } = monter();
      const args = { du: '2026-10-05', au: '2026-10-01', ...(nom === 'list_error_contacts' ? { code: 131049 } : {}) };
      await expect(appeler(deps, nom, args), nom).rejects.toMatchObject({ code: 'invalid_args' });
      await expect(appeler(deps, nom, { du: DU, ...(nom === 'list_error_contacts' ? { code: 131049 } : {}) }), nom).rejects.toMatchObject({ code: 'invalid_args' });
      expect(appels, nom).toEqual([]);
      await appeler(deps, nom, nom === 'list_error_contacts' ? { code: 131049 } : {});
      const au = todayParis();
      expect(appels.filter((a) => a.range !== undefined).map((a) => a.range), nom)
        .toEqual(appels.filter((a) => a.range !== undefined).map(() => ({ from: addDays(au, -29), to: au })));
    }
  });
});

describe('get_template_stats : les modèles envoyés et la facture de Meta', () => {
  it('🔴 les envois par modèle, ce que Meta a facturé et la marge, par la fonction de la route, sur la période', async () => {
    const { deps, appels } = monter();
    expect(await appeler(deps, 'get_template_stats', PERIODE)).toMatchObject({
      periode: { du: DU, au: AU, fuseau: 'Europe/Paris' },
      modeles: [{ nom: 'promo', categorie: 'marketing', envois: 4 }, { nom: 'suivi', categorie: null, envois: 1 }],
      facture_meta: {
        devise: 'EUR', total: 13.35,
        // Le coût au centime, un tarif à quatre décimales sous l'euro, comme la console.
        par_categorie: { marketing: { cout: 12.35, volume: 100, prix_par_message: 0.1235 }, utility: { cout: 1, volume: 50, prix_par_message: 0.02 } },
      },
      marge_pct: 150,
    });
    expect(appels).toEqual([
      { quoi: 'modeles', tenant: T, range: { from: DU, to: AU } },
      { quoi: 'facture', tenant: T, range: { from: DU, to: AU } },
      { quoi: 'marge', tenant: T },
    ]);
  });

  it('Meta ne donne pas sa facture : elle vaut null, les envois restent', async () => {
    const { deps } = monter();
    expect(await appeler(deps, 'get_template_stats', PERIODE, AILLEURS)).toMatchObject({ modeles: [], facture_meta: null, marge_pct: 150 });
  });

  it('🔴 relecture : la description dit les trois causes d’une facture absente et ce que comptent les envois', () => {
    // `getPricing` rend null quand Meta refuse `pricing_analytics` (code 10) sur un compte que le client paie lui-même, sans
    // compte WhatsApp, ou quand Meta ne répond pas (`src/stats/chiffrage.ts`) ; les envois comptent les modèles de toute
    // origine, et seul l'échec d'un envoi de campagne en est retiré (`envoisTemplateFacturables`, `src/stats/store.pg.ts`).
    const d = outil('get_template_stats').description;
    for (const morceau of ['code 10', 'that the client pays itself', 'no WhatsApp account', 'does not answer', 'scenarios, Inbox, API and a connected AI', 'left out for campaigns only']) {
      expect(d, morceau).toContain(morceau);
    }
    expect(d).not.toContain('campaigns and Inbox');
  });
});

describe('get_error_stats : les échecs par code', () => {
  it('🔴 par code, le plus fréquent d’abord, chacun avec ses lignes par modèle et par campagne, les plus touchées d’abord', async () => {
    const { deps, appels } = monter();
    const r = await appeler(deps, 'get_error_stats', PERIODE);
    expect(r.modele).toBeNull();
    expect(r.tronque).toBe(false);
    expect(r.erreurs).toEqual([
      {
        code: 131049, total: 7, autres: null,
        lignes: [{ modele: null, campaign_id: C2, campagne: 'Canal RCS', n: 4 }, { modele: 'promo', campaign_id: C1, campagne: 'Soldes', n: 3 }],
      },
      { code: 131026, total: 5, autres: null, lignes: [{ modele: 'promo', campaign_id: C1, campagne: 'Soldes', n: 5 }] },
    ]);
    expect(appels).toEqual([{ quoi: 'erreurs', tenant: T, range: { from: DU, to: AU }, plus: undefined }]);
  });

  it('🔴 relecture : au plus 20 lignes par code, les plus touchées ; le reste regroupé et compté, tronque le dit', async () => {
    // Trois cents campagnes en échec feraient neuf cents lignes, au-delà du budget d'un client MCP.
    const erreurs: ErrorBreakdownRow[] = Array.from({ length: 25 }, (_, i) => ({
      code: 131049, count: i + 1, templateName: 'promo', campaignId: `11111111-1111-4111-8111-${String(i).padStart(12, '0')}`, campaignName: `Campagne ${i}`,
    }));
    const r = await appeler(monter({ erreurs }).deps, 'get_error_stats', PERIODE);
    expect(r.tronque).toBe(true);
    expect(r.erreurs).toHaveLength(1);
    const code = r.erreurs[0];
    // Le total reste celui de toutes les lignes : 1 + 2 + ... + 25.
    expect([code.total, code.lignes.length, code.lignes[0].n, code.lignes[19].n]).toEqual([325, 20, 25, 6]);
    expect(code.autres).toEqual({ lignes: 5, n: 15 });
    expect(outil('get_error_stats').description).toContain('the 20 most hit lines');
    // Vingt lignes tout juste : rien n'est coupé.
    const juste = await appeler(monter({ erreurs: erreurs.slice(0, 20) }).deps, 'get_error_stats', PERIODE);
    expect([juste.tronque, juste.erreurs[0].lignes.length, juste.erreurs[0].autres]).toEqual([false, 20, null]);
  });

  it('🔴 template_name arrive au dépôt tel quel ; mal formé ou plus long qu’un nom de Meta, il est refusé sans rien lire', async () => {
    const { deps, appels } = monter();
    const max = 'n'.repeat(BORNES_MODELE.nom);
    expect(await appeler(deps, 'get_error_stats', { template_name: 'promo' })).toMatchObject({ modele: 'promo' });
    await appeler(deps, 'get_error_stats', { template_name: max });
    expect(appels.map((a) => a.plus)).toEqual(['promo', max]);
    for (const template_name of ['', `${max}n`, 42]) {
      await expect(appeler(deps, 'get_error_stats', { template_name }), String(template_name).slice(0, 10)).rejects.toMatchObject({ code: 'invalid_args' });
    }
    expect(appels).toHaveLength(2);
    expect(outil('get_error_stats').entree.properties.template_name).toMatchObject({ minLength: 1, maxLength: BORNES_MODELE.nom });
  });
});

describe('list_error_contacts : les contacts touchés par un code', () => {
  it('🔴 la fonction de la route : le code, la période et les deux filtres (dédupliqués) arrivent à la lecture du journal', async () => {
    const { deps, appels } = monter();
    const r = await appeler(deps, 'list_error_contacts', { code: 131049, ...PERIODE, campaign_ids: [C1, C1, C2], template_names: ['promo', 'promo'] });
    expect(r).toEqual({
      periode: { du: DU, au: AU, fuseau: 'Europe/Paris' }, code: 131049,
      contacts: lignesContacts(2), tronque: false, plafond: CONTACTS_PAR_L_OUTIL,
    });
    // Sans liste, aucun filtre : une liste vide vaut « tout », jamais un `= any('{}')` qui ne trouverait rien.
    await appeler(deps, 'list_error_contacts', { code: 131026, ...PERIODE });
    expect(appels).toEqual([
      { quoi: 'contacts', tenant: T, range: { from: DU, to: AU }, plus: { code: 131049, filter: { campaignIds: [C1, C2], templateNames: ['promo'] } } },
      { quoi: 'contacts', tenant: T, range: { from: DU, to: AU }, plus: { code: 131026, filter: {} } },
    ]);
  });

  it('🔴 relecture : au plus 100 lignes pour un client MCP (la route en garde 200), et tronque le dit', async () => {
    const plein = await appeler(monter({ contacts: CONTACTS_PAR_L_OUTIL }).deps, 'list_error_contacts', { code: 131049 });
    expect([plein.contacts.length, plein.tronque]).toEqual([CONTACTS_PAR_L_OUTIL, false]);
    const coupe = await appeler(monter({ contacts: CONTACTS_PAR_L_OUTIL + 1 }).deps, 'list_error_contacts', { code: 131049 });
    expect([coupe.contacts.length, coupe.tronque, coupe.plafond]).toEqual([CONTACTS_PAR_L_OUTIL, true, CONTACTS_PAR_L_OUTIL]);
    // Le journal rend au plus le plafond de la route plus une ligne (le câblage) : tronque reste juste au bout.
    const auBout = await appeler(monter({ contacts: PLAFOND_CONTACTS_ERREUR + 1 }).deps, 'list_error_contacts', { code: 131049 });
    expect([auBout.contacts.length, auBout.tronque]).toEqual([CONTACTS_PAR_L_OUTIL, true]);
    expect(outil('list_error_contacts').description).toContain(`${CONTACTS_PAR_L_OUTIL} at most`);
  });

  it('la fonction de la route garde son plafond par défaut, et n’en accepte pas un plus haut que ce que le journal rend', async () => {
    const route = { getErrorContacts: async () => lignesContacts(PLAFOND_CONTACTS_ERREUR + 1) } as unknown as StatsRouteDeps;
    const listes = { campaignIds: [], templateNames: [] };
    const parDefaut = await contactsDuCode(route, T, { from: DU, to: AU }, 131049, listes);
    expect([parDefaut.contacts.length, parDefaut.tronque, parDefaut.plafond]).toEqual([PLAFOND_CONTACTS_ERREUR, true, PLAFOND_CONTACTS_ERREUR]);
    const tropHaut = await contactsDuCode(route, T, { from: DU, to: AU }, 131049, listes, PLAFOND_CONTACTS_ERREUR + 50);
    expect([tropHaut.contacts.length, tropHaut.tronque, tropHaut.plafond]).toEqual([PLAFOND_CONTACTS_ERREUR, true, PLAFOND_CONTACTS_ERREUR]);
  });

  it('🔴 un code, une campagne ou une liste mal formés sont refusés avant toute lecture, jamais coupés', async () => {
    const { deps, appels } = monter();
    const uuids = (n: number) => Array.from({ length: n }, (_, i) => `11111111-1111-4111-8111-${String(i).padStart(12, '0')}`);
    for (const args of [
      {}, { code: '131049' }, { code: -1 }, { code: 1.5 }, { code: CODE_ERREUR_MAX + 1 },
      { code: 131049, campaign_ids: ['pas-un-uuid'] }, { code: 131049, campaign_ids: C1 }, { code: 131049, campaign_ids: uuids(LISTE_FILTRE_MAX + 1) },
      { code: 131049, template_names: [''] }, { code: 131049, template_names: ['n'.repeat(BORNES_MODELE.nom + 1)] },
      { code: 131049, template_names: Array.from({ length: LISTE_FILTRE_MAX + 1 }, (_, i) => `m${i}`) },
    ]) {
      await expect(appeler(deps, 'list_error_contacts', args), JSON.stringify(args).slice(0, 80)).rejects.toMatchObject({ code: 'invalid_args' });
    }
    expect(appels).toEqual([]);
    await appeler(deps, 'list_error_contacts', { code: CODE_ERREUR_MAX, campaign_ids: uuids(LISTE_FILTRE_MAX), template_names: ['n'.repeat(BORNES_MODELE.nom)] });
    expect(appels).toHaveLength(1);
    expect(outil('list_error_contacts').entree.properties).toMatchObject({
      code: { minimum: 0, maximum: CODE_ERREUR_MAX }, campaign_ids: { maxItems: LISTE_FILTRE_MAX },
      template_names: { maxItems: LISTE_FILTRE_MAX, items: { minLength: 1, maxLength: BORNES_MODELE.nom } },
    });
  });
});

describe('get_team_performance, get_assignment_performance, get_roi_stats et get_reachability_stats', () => {
  it('🔴 la performance de l’équipe : les chiffres de la route, en millisecondes, par jour et par membre', async () => {
    const { deps, appels } = monter();
    expect(await appeler(deps, 'get_team_performance', PERIODE)).toMatchObject({
      periode: { du: DU, au: AU, fuseau: 'Europe/Paris' }, mode: 'ouvre', fuseau_de_l_espace: 'Europe/Paris',
      mesure_depuis: '2026-09-29T00:00:00.000Z', demandes: 4, resolues: 2, resolues_sans_reponse: 1, ouvertes: 2,
      plus_ancienne_ouverte: '2026-09-20T10:00:00.000Z',
      reponse: { mediane_ms: 60_000, p90_ms: 120_000, mesures: 3 }, resolution: { mediane_ms: 3_600_000, p90_ms: null, mesures: 1 },
      par_jour: [{ jour: '2026-10-01', demandes: 4, reponse_mediane_ms: 60_000, resolution_mediane_ms: null }],
      par_membre: [
        { genre: 'collaborateur', user_id: 'u1', nom: 'Camille', reponses: 2, reponse_mediane_ms: 60_000, closes: 1, resolution_mediane_ms: 3_600_000 },
        { genre: 'ancien', reponses: 1, reponse_mediane_ms: 30_000, closes: 0, resolution_mediane_ms: null },
        { genre: 'automatique', reponses: 0, reponse_mediane_ms: null, closes: 1, resolution_mediane_ms: null },
      ],
    });
    expect(appels).toEqual([{ quoi: 'performance', tenant: T, range: { from: DU, to: AU } }]);
  });

  it('🔴 la performance par personne affectée : les chiffres de la route, les deux temps de clôture, l’inconnu à null', async () => {
    const { deps, appels } = monter();
    const vide = { moyenne_ms: null, mediane_ms: null, mesures: 0 };
    const chiffres = {
      affectees: 9, prises: 8, revenues: 2, closes: 3, closes_sans_reponse: 1, sans_cloture: 2, en_cours_de_la_periode: 2, en_cours: 4, en_attente: 1,
      reponse: { moyenne_ms: 90_000, mediane_ms: 60_000, mesures: 6 },
      cloture_brute: { moyenne_ms: 7_200_000, mediane_ms: 3_600_000, mesures: 3 },
      cloture_hors_attente: { moyenne_ms: 3_600_000, mediane_ms: 1_800_000, mesures: 3 },
    };
    const { a_savoir, ...r } = await appeler(deps, 'get_assignment_performance', PERIODE);
    expect(r).toEqual({
      periode: { du: DU, au: AU, fuseau: 'Europe/Paris' }, mode: 'ouvre', fuseau_de_l_espace: 'Europe/Paris',
      mesure_depuis: '2026-09-29T00:00:00.000Z', total: chiffres,
      par_personne: [
        { genre: 'collaborateur', user_id: 'u1', nom: 'Camille', ...chiffres },
        {
          genre: 'ancien', affectees: 1, prises: 0, revenues: 0, closes: 0, closes_sans_reponse: 0, sans_cloture: 0,
          en_cours_de_la_periode: 0, en_cours: 0, en_attente: 0, reponse: vide, cloture_brute: vide, cloture_hors_attente: vide,
        },
      ],
    });
    // Comment on compte : les deux temps de clôture, et ce que « affectées » ne recoupe pas.
    expect(a_savoir.join(' ')).toMatch(/cloture_hors_attente/);
    expect(a_savoir.join(' ')).toMatch(/affectees/);
    expect(appels).toEqual([{ quoi: 'equipe', tenant: T, range: { from: DU, to: AU } }]);
  });

  it('🔴 le ROI : les montants de la route, les sources avec leur automation, et la série au dernier jour de chaque maille', async () => {
    const { deps, appels } = monter();
    const parJour = await appeler(deps, 'get_roi_stats', PERIODE);
    expect(parJour).toMatchObject({
      periode: { du: DU, au: AU, maille: 'jour' }, devise: 'EUR', depense: 14, ramene: '140.00', prouve: '20.00', roi_pct: 900,
      ia: 2, estime: true, partiel: false, autres_devises: [{ devise: 'USD', cout: 3 }], autres_sources: { sources: 3, cout: 2 },
      sources: [
        { source: 'relance_panier', automation: NOM_DU_SCENARIO.checkout_abandoned, campagne_id: null, nom: null, cout: 5, brut: '80.00', roi_pct: 1500, partiel: false },
        { source: 'campagne', automation: null, campagne_id: C1, nom: 'Soldes', cout: 7, brut: '60.00', roi_pct: 757, partiel: false },
      ],
    });
    expect(parJour.serie).toHaveLength(14);
    expect(parJour.serie[0]).toEqual({ periode: DU, chiffre_cumule: '10.00', cout_cumule: 1 });
    // Le 4 octobre est un dimanche : il ferme la semaine du 28 septembre.
    expect((await appeler(deps, 'get_roi_stats', { ...PERIODE, maille: 'semaine' })).serie).toEqual([
      { periode: '2026-09-28', chiffre_cumule: '70.00', cout_cumule: 7 }, { periode: '2026-10-05', chiffre_cumule: '140.00', cout_cumule: 14 },
    ]);
    expect((await appeler(deps, 'get_roi_stats', { ...PERIODE, maille: 'mois' })).serie).toEqual([
      { periode: '2026-09', chiffre_cumule: '30.00', cout_cumule: 3 }, { periode: '2026-10', chiffre_cumule: '140.00', cout_cumule: 14 },
    ]);
    await expect(appeler(deps, 'get_roi_stats', { ...PERIODE, maille: 'heure' })).rejects.toMatchObject({ code: 'invalid_args' });
    expect(appels.map((a) => [a.quoi, a.tenant, a.range])).toEqual(appels.map(() => ['roi', T, { from: DU, to: AU }]));
  });

  it('🔴 la joignabilité des commandes expédiées : les parts de la route, les commandes de test à part', async () => {
    const { deps, appels } = monter();
    expect(await appeler(deps, 'get_reachability_stats', PERIODE)).toMatchObject({
      periode: { du: DU, au: AU, fuseau: 'Europe/Paris' }, commandes_expediees: 10, messages_livres: 12,
      parts: { livrees: 6, contact_supprime: 1, sans_numero: 1, numero_invalide: 1, en_attente: 0, sans_message_livrable: 1 },
      commandes_de_test_expediees: 2,
    });
    expect(appels).toEqual([{ quoi: 'joignabilite', tenant: T, range: { from: DU, to: AU } }]);
  });
});

describe('get_audit_log : le journal d’audit de l’espace', () => {
  it('🔴 la lecture de l’écran, appelée sur le dépôt lui-même : 50 entrées par défaut, et les filtres nettoyés', async () => {
    const { deps, appels } = monter();
    // Le canal part (lot J2) ; l'IP et le navigateur restent à la console : la réponse d'un outil part chez le fournisseur
    // du modèle, et Claude n'a pas besoin de l'adresse d'un membre de l'équipe pour dire qui a fait quoi.
    expect(await appeler(deps, 'get_audit_log')).toEqual({
      entries: ENTREES.map(({ ip: _ip, agentUtilisateur: _agent, ...e }) => e),
    });
    await appeler(deps, 'get_audit_log', { limit: 500, target_id: ` ${C1} `, q: '   ', actor: 'admin', telephone: '+33611' });
    await appeler(deps, 'get_audit_log', { limit: 0 });
    expect(appels.map((a) => [a.tenant, a.plus])).toEqual([
      [T, { limit: 50 }],
      // Un filtre vide ne filtre pas, comme sur l'écran ; la limite se ramène dans ses bornes (100 au plus, relecture).
      [T, { limit: 100, targetId: C1, acteur: 'admin', telephone: '+33611' }],
      [T, { limit: 1 }],
    ]);
    expect(outil('get_audit_log').entree.properties.limit).toMatchObject({ minimum: 1, maximum: 100 });
  });

  it('🔴 relecture : une liste du détail de plus de 20 valeurs n’est rendue que par son nombre ; 20 passent entières', async () => {
    // `contacts.remplaces` peut nommer cinq mille fiches, que le budget d'un client MCP ne tient pas.
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `c${i}`);
    const remplaces: AuditEntry = { ...ENTREES[0]!, action: 'contacts.remplaces', detail: { nombre: 5000, contactIds: ids(5000), chemin: 'import' } };
    const exporte: AuditEntry = { ...ENTREES[0]!, action: 'contacts.exportes', detail: { contacts: 3, colonnes: ids(20) } };
    const r = await appeler(monter({ entrees: [remplaces, exporte] }).deps, 'get_audit_log');
    expect(r.entries.map((e: AuditEntry) => e.detail)).toEqual([
      { nombre: 5000, contactIds: 5000, chemin: 'import' },
      { contacts: 3, colonnes: ids(20) },
    ]);
    expect(outil('get_audit_log').description).toContain('a list of more than 20 values in the details is replaced by its count');
  });

  it('🔴 un filtre plus long que ce que la route garde est refusé, jamais coupé ; un texte est attendu', async () => {
    const { deps, appels } = monter();
    for (const cle of ['target_id', 'q', 'actor', 'telephone']) {
      await expect(appeler(deps, 'get_audit_log', { [cle]: 'x'.repeat(FILTRE_JOURNAL_MAX + 1) }), cle)
        .rejects.toMatchObject({ code: 'invalid_args', message: expect.stringContaining(String(FILTRE_JOURNAL_MAX)) });
      await expect(appeler(deps, 'get_audit_log', { [cle]: 42 }), cle).rejects.toMatchObject({ code: 'invalid_args' });
      expect(outil('get_audit_log').entree.properties[cle], cle).toMatchObject({ maxLength: FILTRE_JOURNAL_MAX });
    }
    expect(appels).toEqual([]);
    // La longueur se compte une fois le texte nettoyé, comme la route le coupe.
    await appeler(deps, 'get_audit_log', { q: ` ${'x'.repeat(FILTRE_JOURNAL_MAX)} ` });
    expect(appels.map((a) => a.plus)).toEqual([{ limit: 50, q: 'x'.repeat(FILTRE_JOURNAL_MAX) }]);
  });

  it('la lecture de la route (`lireJournalAudit`) : un filtre trop long coupé, un filtre vide absent, la limite lue', async () => {
    // Ce que la route reçoit dans sa requête, non fiable : l'outil, lui, refuse au lieu de couper.
    const appels: Appel[] = [];
    const journal = new FauxJournal(appels);
    await lireJournalAudit(journal, T, { limit: '25', targetId: `  ${'c'.repeat(FILTRE_JOURNAL_MAX + 5)}`, q: '', acteur: '  ', telephone: 33611 });
    await lireJournalAudit(journal, T, { limit: 'beaucoup' });
    expect(appels.map((a) => a.plus)).toEqual([{ limit: 25, targetId: 'c'.repeat(FILTRE_JOURNAL_MAX) }, {}]);
  });
});

/** Le code de l'API sans ses commentaires : ce qui est câblé, pas ce qui en est dit. */
function sansCommentaires(source: string): string {
  return source.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
}

describe('🔴 le câblage : la route et les outils lisent le MÊME objet (`src/index.ts`)', () => {
  const index = sansCommentaires(readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8'));

  it('les statistiques : un seul câblage, celui de la route, que les outils de chiffres reprennent tel quel', () => {
    expect(index.match(/const depsStatistiques = \{/g)).toHaveLength(1);
    expect(index).toMatch(/\n\s+stats: depsStatistiques,\n/);
    expect(index).toMatch(/chiffres: \{[^}]*route: depsStatistiques,\s*\},/);
  });

  it('le journal d’audit : le dépôt de la route, passé entier', () => {
    expect(index).toMatch(/contacts: \{\s*contacts: contactStore,\s*audit: auditSink,\s*journal: auditStore,/);
    expect(index).toMatch(/compte: \{\s*cles: apiKeyStore,[\s\S]*?journal: auditStore,\s*\},\s*cles: \{ cles: apiKeyStore/);
  });
});
