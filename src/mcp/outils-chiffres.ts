import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import type { OutilMcp, ProprieteEntree } from './outils';
import { RefusOutil, booleen } from './saisie';
import { addDays, inclusiveDays, parseRange, todayParis, STATS_TZ, type DateRange } from '../stats/range';
import type {
  ActionsAgentJour, CampaignFunnel, DailyPoint, DashboardStats, ErrorBreakdownRow, FiltreCampagneOuTemplate, StatutsModelesJour,
} from '../stats/store.pg';
import { round2, type CostSeries, type CoutParCampagne } from '../stats/cost';
import type { CoutMessages } from '../stats/cout-messages';
import type { CoutIa } from '../stats/cout-ia';
import type {
  AnalyzedConversationRow, AnalyzedConversationsFilter, ConversationAnalysisSummary, JourAnalyse, NuageQualitatif,
} from '../stats/conversation-stats.pg';
import { eurosDepuisMicro } from '../agent/devise';
import { estUuid } from '../http/scope';
import { adresseOffre } from '../offres/refus';
import type { BlocVentes, ChiffreVentes } from '../shopify/chiffre';
import type { SourceVente } from '../shopify/attribution';
import { NOM_DU_SCENARIO } from '../shopify/lignes';
import { LISTE_FILTRE_MAX, filtreDesListes, statistiquesDesModeles, type StatsRouteDeps } from '../http/stats';
import type { Centiles, Qui } from '../stats/performance';
import type { ChiffresEquipe, Mesure } from '../stats/equipe';
import { PLAFOND_SOURCES_ROI, type PointRoi } from '../shopify/roi';
import { BORNES_MODELE } from '../api/modele-meta';

/** Le nom de l’automation Shopify d’une source de vente (décision 32 du menu « Scénario ») ; les autres n’en ont pas. */
const AUTOMATION_DE_LA_SOURCE: Partial<Record<SourceVente, string>> = {
  relance_panier: NOM_DU_SCENARIO.checkout_abandoned, commande_payee: NOM_DU_SCENARIO.order_paid, commande_expediee: NOM_DU_SCENARIO.order_fulfilled,
};

/**
 * LES CHIFFRES DE L'ESPACE POUR CLAUDE CODE (plan `docs/superpowers/plans/2026-10-13-donnees-graphiques-mcp.md`).
 *
 * 🔴 DES AGRÉGATS, JAMAIS UNE PERSONNE : aucun outil d'ici ne rend un message, un contact ou une conversation un par un.
 * 🔴 LES MÊMES CHIFFRES QUE L'ÉCRAN STATISTIQUES : chaque outil appelle les fonctions de la route de la console
 * (`src/http/stats.ts`), sur les mêmes périodes (`parseRange`, heure de Paris, 366 jours au plus). Seule la maille
 * (semaine, mois) est calculée ici, depuis les séries par jour.
 *
 * L'OFFRE : un espace sans la fonction `statistiques` (le Free) ne lit que l'essentiel de `get_message_stats`, sur la
 * fenêtre de sa conservation (30 jours) ; le découpage entre Pro et Entreprise se fait par la fonction de l'outil
 * (décision de Julien du 2026-10-13) : `get_conversation_insights` demande `analyse_avancee`, donc l'Entreprise (spec offres v2).
 * Les chiffres de la livraison 7f-1 (lot 1 du CSM virtuel, B10) prennent la fonction que l'offre applique à leur route
 * (`fonctionDesStatistiques`, puis la console fermée en Free) : `console` pour les statistiques par modèle et les échecs
 * par code, `statistiques` pour la performance (l'équipe, et chaque personne affectée), le ROI et la joignabilité. Ils lisent le câblage de la route (`route`).
 */

export interface DepsChiffresMcp {
  /** Le dépôt des statistiques de la console (`PgStatsStore`). */
  stats: {
    getDashboard(tenantId: string, range: DateRange): Promise<DashboardStats>;
    statutsDesModelesParJour(tenantId: string, range: DateRange): Promise<StatutsModelesJour[]>;
    getCampaignFunnel(tenantId: string, campaignId: string): Promise<CampaignFunnel>;
    getErrorBreakdown(tenantId: string, range: DateRange, templateName?: string): Promise<ErrorBreakdownRow[]>;
    ficheCampagne(tenantId: string, campaignId: string): Promise<{ id: string; nom: string; template: string | null; workflowId: string | null } | null>;
    demandesEquipeParJour(tenantId: string, range: DateRange): Promise<DailyPoint[]>;
    actionsAgentParJour(tenantId: string, range: DateRange): Promise<ActionsAgentJour[]>;
  };
  /**
   * L'analyse des conversations de la console (`PgConversationStatsStore`, passé entier) : la synthèse, les journées et le
   * damier pour `get_conversation_insights`, la liste pour `list_analyzed_conversations` (livraison 7.12).
   */
  conversationStats: {
    getSummary(tenantId: string, range: DateRange): Promise<ConversationAnalysisSummary>;
    joursAnalyse(tenantId: string, range: DateRange): Promise<JourAnalyse[]>;
    getNuageQualitatif(tenantId: string, range: DateRange): Promise<NuageQualitatif>;
    listAnalyzed(tenantId: string, range: DateRange, filters: AnalyzedConversationsFilter): Promise<AnalyzedConversationRow[]>;
  };
  /** Les coûts de la route de la console (`src/stats/chiffrage.ts`). */
  getCostSeries(tenantId: string, range: DateRange, filter: FiltreCampagneOuTemplate): Promise<CostSeries>;
  getCoutMessages(tenantId: string, range: DateRange): Promise<CoutMessages>;
  getCoutParCampagne(tenantId: string, range: DateRange, opts: { inclureArchivees: boolean }): Promise<CoutParCampagne>;
  getCoutIa(tenantId: string, range: DateRange): Promise<CoutIa>;
  /** Le chiffre d'affaires attribué (`chiffreVentes`), la MÊME lecture que Quantitatif > Shopify (plan 2026-10-30). */
  chiffreVentes(tenantId: string, range: DateRange): Promise<ChiffreVentes>;
  /**
   * Le câblage de la route des statistiques de la console, le MÊME objet (`src/index.ts`, B10, livraison 7f-1) : les
   * statistiques par modèle, les échecs par code et leurs contacts, la performance de l'équipe, le ROI et la joignabilité.
   */
  route: StatsRouteDeps;
}

export const MAILLES = ['jour', 'semaine', 'mois'] as const;
export type Maille = (typeof MAILLES)[number];

/**
 * Au-delà, une série au jour est trop longue pour être lue par un modèle (366 jours au jour, en Pro : plus de 200 Ko de
 * JSON) : une maille `jour` explicite est refusée, et sans maille donnée, la semaine est prise. Annoncé dans le schéma.
 */
export const MAX_JOURS_MAILLE_JOUR = 92;

/**
 * L'entrée commune des outils de chiffres. Les descriptions disent « the first day » et « the last day » plutôt que
 * les noms `du` et `au` : `du` est un mot français que `tests/mcp-repertoire.test.ts` refuse dans un texte.
 */
export const ENTREE_PERIODE: Record<string, ProprieteEntree> = {
  du: {
    type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$',
    description: 'The first day (YYYY-MM-DD, Paris time), given together with the last day. Both absent: the last 30 days.',
  },
  au: {
    type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$',
    description: 'The last day, included (YYYY-MM-DD), today at the latest; 366 days at most from the first day.',
  },
  maille: {
    type: 'string', enum: [...MAILLES],
    description: `jour (day), semaine (week, from Monday) or mois (calendar month): each row of the series covers one `
      + `of them. jour for ${MAX_JOURS_MAILLE_JOUR} days at most; absent: jour up to ${MAX_JOURS_MAILLE_JOUR} days, `
      + 'semaine beyond.',
  },
};

/** La période et la maille d'un appel, lues comme la console lit les siennes. Un refus dit quoi corriger. */
export function lirePeriode(args: Record<string, unknown>): { range: DateRange; maille: Maille } {
  const absente = args.maille === undefined || args.maille === null || args.maille === '';
  if (!absente && (typeof args.maille !== 'string' || !(MAILLES as readonly string[]).includes(args.maille))) {
    throw new RefusOutil(`maille : ${MAILLES.join(', ')}`, 'invalid_args');
  }
  const r = parseRange({ from: args.du, to: args.au });
  if ('error' in r) throw new RefusOutil(r.error.replace(/\bfrom\b/g, 'du').replace(/\bto\b/g, 'au').replace('YYYY-MM-DD', 'AAAA-MM-JJ'), 'invalid_args');
  const longue = inclusiveDays(r.range.from, r.range.to) > MAX_JOURS_MAILLE_JOUR;
  if (absente) return { range: r.range, maille: longue ? 'semaine' : 'jour' };
  if (args.maille === 'jour' && longue) {
    throw new RefusOutil(`la maille jour couvre ${MAX_JOURS_MAILLE_JOUR} jours au plus : choisir semaine ou mois`, 'invalid_args');
  }
  return { range: r.range, maille: args.maille as Maille };
}

/**
 * Une liste facultative d'un filtre par campagnes ou par modèles (`list_error_contacts`, et la série du coût de
 * `get_message_stats`, B10, livraison 8b), dédupliquée : refusée au-delà de `LISTE_FILTRE_MAX` valeurs ou sur une valeur
 * mal formée, jamais coupée en silence (les routes, qui lisent du CSV, coupent au-delà).
 */
export function listeDuFiltre(args: Record<string, unknown>, cle: string, valide: (v: unknown) => v is string, quoi: string): string[] {
  const v: unknown = args[cle];
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > LISTE_FILTRE_MAX || !v.every(valide)) {
    throw new RefusOutil(`paramètre « ${cle} » : une liste de ${LISTE_FILTRE_MAX} ${quoi} au plus`, 'invalid_args');
  }
  return [...new Set(v)];
}

/** La maille d'un jour : le jour lui-même, le lundi de sa semaine, ou son mois (`AAAA-MM`). */
export function cleDeMaille(jour: string, maille: Maille): string {
  if (maille === 'jour') return jour;
  if (maille === 'mois') return jour.slice(0, 7);
  const [y, m, d] = jour.split('-').map(Number) as [number, number, number];
  const decalage = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
  return addDays(jour, -decalage);
}

/** Les jours de la période, du premier au dernier inclus. */
function joursDe(range: DateRange): string[] {
  const jours: string[] = [];
  for (let j = range.from; j <= range.to; j = addDays(j, 1)) jours.push(j);
  return jours;
}

export type LigneSerie = { periode: string } & Record<string, number>;

/**
 * Un coût par clic ou par engagement est un TARIF : sous l'euro, quatre décimales, comme la console (`fmtCost`,
 * `web/lib/format.ts`). Au centime, 0,0425 € deviendrait 0,04 €.
 */
function prixUnitaire(n: number): number {
  return n !== 0 && Math.abs(n) < 1 ? Math.round(n * 10_000) / 10_000 : round2(n);
}

/**
 * Les séries par jour ramenées à la maille : chaque colonne de `sommes` s'additionne, chaque colonne de `niveaux`
 * (un stock, les contacts) garde la valeur du DERNIER jour de la maille. La série est dense : une maille sans donnée
 * vaut 0, jamais une ligne absente (un graphique la lirait comme un trou).
 */
export function aLaMaille(
  range: DateRange, maille: Maille,
  sommes: Record<string, ReadonlyArray<DailyPoint>>, niveaux: Record<string, ReadonlyArray<DailyPoint>> = {},
): LigneSerie[] {
  const lignes = new Map<string, LigneSerie>();
  // Une date peut revenir (une ligne par jour ET par action) : elle s'additionne, sinon la dernière écraserait les autres.
  const index = (serie: ReadonlyArray<DailyPoint>): Map<string, number> => {
    const m = new Map<string, number>();
    for (const p of serie) m.set(p.date, (m.get(p.date) ?? 0) + p.count);
    return m;
  };
  const s = Object.entries(sommes).map(([nom, serie]) => [nom, index(serie)] as const);
  const n = Object.entries(niveaux).map(([nom, serie]) => [nom, index(serie)] as const);
  for (const jour of joursDe(range)) {
    const cle = cleDeMaille(jour, maille);
    let ligne = lignes.get(cle);
    if (!ligne) {
      ligne = { periode: cle } as LigneSerie;
      for (const [nom] of s) ligne[nom] = 0;
      for (const [nom] of n) ligne[nom] = 0;
      lignes.set(cle, ligne);
    }
    for (const [nom, valeurs] of s) ligne[nom] = (ligne[nom] ?? 0) + (valeurs.get(jour) ?? 0);
    for (const [nom, valeurs] of n) {
      const v = valeurs.get(jour);
      if (v !== undefined) ligne[nom] = v;
    }
  }
  return [...lignes.values()];
}

/** La somme d'une colonne sur toute la série. */
function total(lignes: readonly LigneSerie[], colonne: string): number {
  return lignes.reduce((acc, l) => acc + (l[colonne] ?? 0), 0);
}

/** Une série par jour tirée d'une colonne des statuts. */
function colonne(statuts: readonly StatutsModelesJour[], nom: keyof Omit<StatutsModelesJour, 'date'>): DailyPoint[] {
  return statuts.map((s) => ({ date: s.date, count: s[nom] }));
}

/** Un nom de modèle dans un filtre : un texte non vide de la longueur d'un nom de Meta au plus. */
const estNomDeModele = (v: unknown): v is string => typeof v === 'string' && v !== '' && v.length <= BORNES_MODELE.nom;

/** Le nom d'un modèle, facultatif : refusé s'il n'est pas un texte non vide de la longueur d'un nom de Meta, jamais coupé. */
function nomDeModeleFacultatif(args: Record<string, unknown>): string | undefined {
  const v = args.template_name;
  if (v === undefined || v === null) return undefined;
  if (!estNomDeModele(v)) {
    throw new RefusOutil(`paramètre « template_name » : le nom d’un modèle, ${BORNES_MODELE.nom} caractères au plus`, 'invalid_args');
  }
  return v;
}

/** Une médiane, un 90e centile et leur nombre de mesures, en millisecondes, comme la route les rend. */
function centilesMs(c: Centiles) {
  return { mediane_ms: c.mediane, p90_ms: c.p90, mesures: c.n };
}

function mesureMs(m: Mesure) {
  return { moyenne_ms: m.moyenne, mediane_ms: m.mediane, mesures: m.n };
}

/** Les chiffres de Team performance, pour l'équipe comme pour une personne. */
function chiffresEquipe(c: ChiffresEquipe) {
  return {
    affectees: c.affectees, prises: c.prises, revenues: c.revenues, closes: c.closes, closes_sans_reponse: c.closesSansReponse,
    sans_cloture: c.sansCloture, en_cours_de_la_periode: c.enCoursDeLaPeriode, en_cours: c.enCours, en_attente: c.enAttente,
    reponse: mesureMs(c.reponse), cloture_brute: mesureMs(c.clotureBrute), cloture_hors_attente: mesureMs(c.clotureHorsAttente),
  };
}

/** Qui a répondu ou clos : un membre nommé, un membre supprimé depuis (`ancien`) ou un geste sans auteur (`automatique`). */
function quiDuMembre(q: Qui) {
  return q.genre === 'collaborateur' ? { genre: q.genre, user_id: q.userId, nom: q.nom } : { genre: q.genre };
}

/**
 * Les lignes d'un code d'échec que `get_error_stats` rend, au plus : les plus touchées, le reste regroupé. Une ligne par
 * modèle et par campagne, sans borne à la source : trois cents campagnes en échec feraient neuf cents lignes, au-delà du
 * budget d'un client MCP (relecture de 7f-1).
 */
const LIGNES_PAR_CODE_MAX = 20;

const A_SAVOIR_MODELES = [
  'envoyes : les modèles partis (marketing et utilitaires), comptés comme le tableau de bord de la console ; livres '
    + 'compte aussi les lus.',
  'sans_accuse : aucun statut de Meta (un modèle hors campagne n’en reçoit que depuis le 2026-10-09).',
  'echecs : pour une campagne, refusés à l’envoi ou annoncés en échec par Meta, et alors hors des envoyés ; pour un '
    + 'modèle hors campagne, annoncés en échec, et alors compris dans les envoyés.',
  'La première et la dernière maille peuvent être partielles : la période va de du à au.',
  'Un message effacé par la durée de conservation de l’offre ne compte plus.',
];

export const OUTILS_CHIFFRES: OutilMcp[] = [
  {
    ...ficheOutilMcp('get_message_stats'),
    // Toutes les offres : l'essentiel pour le Free, le reste pour qui a les statistiques (décision du 2026-10-13).
    fonction: null,
    description:
      'The workspace\'s message figures, as chart-ready series (one row per maille: day, week or month) and their totals: TEMPLATES '
      + 'sent, delivered, read, failed and without receipt. With the plan\'s statistics (Pro, Business, Enterprise), in addition: '
      + 'templates by category, messages exchanged and service messages, service by origin (AI, scenario, human), '
      + 'contacts (cumulative, active) and the ESTIMATED cost (the prices of the Statistics screen: an estimate, the '
      + 'invoice prevails). The same figures as the console\'s Statistics screen. Without statistics (Free): the '
      + 'essentials only, over the last 30 days; an older period is refused with the link to the Pro plan. Comparing '
      + 'two periods takes two calls. campaign_ids narrows the estimated cost SERIES to some campaigns, and template_names '
      + 'to all the billable sends of some templates, in a campaign or not; one or the other, never both, as the cost '
      + 'chart of the console keeps them apart (crossed, they would only give their intersection). Every other figure, '
      + 'and the cost of the whole period, stays the one of the whole workspace. No personal data.',
    annotations: { title: 'Read message figures', readOnlyHint: true, openWorldHint: false },
    entree: {
      type: 'object',
      properties: {
        ...ENTREE_PERIODE,
        campaign_ids: {
          type: 'array', items: { type: 'string', format: 'uuid' }, maxItems: LISTE_FILTRE_MAX,
          description: 'Only these campaigns in the estimated cost series (their campaign_id, from get_campaign_stats or list_campaigns). Not with template_names. Needs the plan\'s statistics.',
        },
        template_names: {
          type: 'array', items: { type: 'string', minLength: 1, maxLength: BORNES_MODELE.nom }, maxItems: LISTE_FILTRE_MAX,
          description: 'Only the billable sends of these templates, in a campaign or not, in the estimated cost series. Not with campaign_ids. Needs the plan\'s statistics.',
        },
      },
      additionalProperties: false,
    },
    async executer(deps, tenantId, args) {
      const { range, maille } = lirePeriode(args);
      // Le filtre du graphe du coût de la console (`/stats/cost`, la même fonction `filtreDesListes`) : il ne porte que sur
      // la série du coût, comme à l'écran, où le coût de la période et les autres graphiques restent ceux de l'espace. Un
      // modèle compte tous ses envois facturables, en campagne ou non (`getCostVolume`) ; une campagne, les siens.
      const campaignIds = listeDuFiltre(args, 'campaign_ids', estUuid, 'identifiants de campagne');
      const templateNames = listeDuFiltre(args, 'template_names', estNomDeModele, 'noms de modèle');
      // Les deux listes s'excluent, comme les deux sélecteurs de l'écran (choisir l'un vide l'autre) : croisées, elles ne
      // donneraient que leur intersection, qui ne décrit rien (relecture de la 8b).
      if (campaignIds.length > 0 && templateNames.length > 0) {
        throw new RefusOutil(
          'campaign_ids ou template_names, pas les deux : comme le graphe du coût de la console, où choisir l’un vide l’autre',
          'invalid_args',
        );
      }
      const filtree = campaignIds.length > 0 || templateNames.length > 0;
      const offre = await deps.offres.offreDe(tenantId);
      const complet = offre.droits.fonctions.has('statistiques');
      if (!complet) {
        // Le coût n'existe qu'avec les statistiques : son filtre, sans elles, est refusé plutôt que jeté en silence.
        if (filtree) {
          throw new RefusOutil(
            `Le coût et son filtre par campagnes ou par modèles sont dans les statistiques de la formule Pro : ${adresseOffre()}`,
            'plan_limit', { action: adresseOffre() },
          );
        }
        const jours = offre.droits.limites.conservationJours;
        const aujourdhui = todayParis();
        const premier = addDays(aujourdhui, -(jours - 1));
        if (range.from < premier) {
          throw new RefusOutil(
            `Votre offre lit les ${jours} derniers jours (du ${premier} au ${aujourdhui}). `
            + `Passez en Pro pour remonter plus loin : ${adresseOffre()}`, 'plan_limit', { action: adresseOffre() },
          );
        }
      }
      const c = deps.chiffres;
      const statuts = await c.stats.statutsDesModelesParJour(tenantId, range);
      const series = aLaMaille(range, maille, {
        envoyes: colonne(statuts, 'envoyes'), livres: colonne(statuts, 'livres'), lus: colonne(statuts, 'lus'),
        echecs: colonne(statuts, 'echecs'), sans_accuse: colonne(statuts, 'sansAccuse'),
      });
      const periode = { du: range.from, au: range.to, maille, fuseau: STATS_TZ };
      const modeles = {
        series,
        totaux: Object.fromEntries(['envoyes', 'livres', 'lus', 'echecs', 'sans_accuse'].map((k) => [k, total(series, k)])),
      };
      if (!complet) {
        return { periode, detail: 'essentiel', modeles, a_savoir: A_SAVOIR_MODELES };
      }

      const [tableau, cout, coutPeriode] = await Promise.all([
        c.stats.getDashboard(tenantId, range),
        c.getCostSeries(tenantId, range, filtreDesListes({ campaignIds, templateNames })),
        c.getCoutMessages(tenantId, range),
      ]);
      const parCategorie = aLaMaille(range, maille, { marketing: tableau.templates.marketing, utility: tableau.templates.utility });
      const messages = aLaMaille(range, maille, { echanges: tableau.exchanged, service: tableau.service });
      const contacts = aLaMaille(range, maille, {}, { cumules: tableau.contacts, actifs: tableau.contactsActifs });
      const coutSeries = aLaMaille(range, maille, { marketing: cout.marketing, utility: cout.utility })
        .map((l) => ({ ...l, marketing: round2(l.marketing ?? 0), utility: round2(l.utility ?? 0) }));
      return {
        periode,
        detail: 'complet',
        modeles,
        modeles_par_categorie: parCategorie,
        messages,
        service_par_origine: tableau.serviceParOrigine,
        service_ia: tableau.serviceIaDetail,
        contacts,
        cout_estime: {
          estimation: true,
          devise: coutPeriode.currency ?? cout.currency,
          // Faux : la grille des prix n'est pas connue, et les séries valent 0 sans que ce soit un coût nul.
          tarifs_connus: cout.hasRates,
          // Les modèles seulement ; `periode.total` ajoute le service et le RCS.
          series: coutSeries,
          // Ce que la série ne compte plus que (B10, livraison 8b) : absent, elle vaut pour tout l'espace.
          ...(filtree ? { filtre: { campaign_ids: campaignIds, template_names: templateNames } } : {}),
          periode: {
            modeles: coutPeriode.templates, service: coutPeriode.service, rcs: coutPeriode.rcs, total: coutPeriode.total,
          },
          non_chiffrables: coutPeriode.nonChiffrables,
        },
        a_savoir: [
          ...A_SAVOIR_MODELES,
          'contacts : un stock, la valeur du dernier jour de chaque maille.',
          'cout_estime : les prix de l’écran Statistiques, une estimation (la facture fait foi). series : les modèles '
            + 'seulement ; periode.total y ajoute le service et le RCS ; non_chiffrables : des envois sans prix connu, '
            + 'absents du coût.',
          ...(filtree
            ? ['cout_estime.filtre : la série du coût ne compte que ces campagnes, ou tous les envois facturables de ces '
              + 'modèles, en campagne ou non, comme le graphe du coût de la console ; cout_estime.periode et les autres '
              + 'chiffres valent pour tout l’espace.']
            : []),
        ],
      };
    },
  },
  {
    ...ficheOutilMcp('get_campaign_stats'),
    fonction: 'statistiques',
    description:
      'Campaign figures. Without campaign_id: the campaigns of the period (first and last day), each with its sends '
      + '(and among them the billable ones), its clicks, its engagements and its ESTIMATED cost (an estimate, the '
      + 'invoice prevails), and Meta\'s errors by code and by template; the archived campaigns are left out unless '
      + 'include_archived is true, as the switch of the console\'s cost table does. With campaign_id: the funnel of the '
      + 'whole campaign (sent, delivered, read, replies, replies by button, clicks, failures, without receipt, targeted '
      + 'contacts), the period then being ignored. The same figures as the console\'s Statistics screen. No personal '
      + 'data.',
    annotations: { title: 'Read campaign figures', readOnlyHint: true, openWorldHint: false },
    entree: {
      type: 'object',
      properties: {
        du: ENTREE_PERIODE.du!, au: ENTREE_PERIODE.au!,
        campaign_id: { type: 'string', format: 'uuid', minLength: 1, maxLength: 100, description: 'A campaign of the workspace: its funnel.' },
        include_archived: {
          type: 'boolean', description: 'true also lists the archived campaigns of the period, with their cost (without campaign_id).',
        },
      },
      additionalProperties: false,
    },
    async executer(deps, tenantId, args) {
      const c = deps.chiffres;
      // La bascule des archivées du tableau du coût (`/stats/cost/campaigns?archivees=1`), vers le même `inclureArchivees`.
      // `null` vaut absence, comme les autres arguments de l'outil (`booleen` le refuserait, relecture de la 8b).
      const inclureArchivees = args.include_archived !== null && booleen(args, 'include_archived') === true;
      if (args.campaign_id !== undefined && args.campaign_id !== null && args.campaign_id !== '') {
        const id = String(args.campaign_id);
        const fiche = estUuid(id) ? await c.stats.ficheCampagne(tenantId, id) : null;
        if (!fiche) throw new RefusOutil('campagne introuvable dans cet espace', 'not_found');
        const f = await c.stats.getCampaignFunnel(tenantId, id);
        return {
          campagne: { id: fiche.id, nom: fiche.nom, modele: fiche.template, scenario: fiche.workflowId !== null },
          entonnoir: {
            envoyes: f.sent, livres: f.delivered, lus: f.read, reponses: f.replied, reponses_boutons: f.buttonReplies,
            clics: f.urlClicks, echecs: f.failed, sans_accuse: f.sansAccuse, contacts_vises: f.contactsVises,
          },
          par_canal: f.parCanal.map((p) => ({
            canal: p.canal, envois: p.envois, reussis: p.reussis, livres: p.delivres, lus: p.lus, reponses: p.repondus,
            sans_accuse: p.sansAccuse,
          })),
          a_savoir: [
            'L’entonnoir couvre toute la campagne, pas une période. livres compte aussi les lus ; clics vaut null quand le '
              + 'modèle n’a pas de lien tracé.',
          ],
        };
      }
      const { range } = lirePeriode({ du: args.du, au: args.au });
      const [cout, erreurs] = await Promise.all([
        c.getCoutParCampagne(tenantId, range, { inclureArchivees }),
        c.stats.getErrorBreakdown(tenantId, range),
      ]);
      const parCode = new Map<number, { total: number; par_modele: Map<string, number> }>();
      for (const e of erreurs) {
        const ligne = parCode.get(e.code) ?? { total: 0, par_modele: new Map<string, number>() };
        ligne.total += e.count;
        // Une campagne RCS porte un nom de modèle vide, pas null.
        const modele = e.templateName || '(sans modèle)';
        ligne.par_modele.set(modele, (ligne.par_modele.get(modele) ?? 0) + e.count);
        parCode.set(e.code, ligne);
      }
      return {
        periode: { du: range.from, au: range.to, fuseau: STATS_TZ },
        campagnes: cout.lignes.map((l) => ({
          campaign_id: l.campaignId, nom: l.nom, modele: l.template, envoyes: l.envois, envois_facturables: l.envoyes,
          cout_estime: l.cout === null ? null : round2(l.cout), clics: l.clics,
          cout_par_clic: l.coutParClic === null ? null : prixUnitaire(l.coutParClic),
          engagements: l.engagements ?? null,
          cout_par_engagement: l.coutParEngagement === undefined || l.coutParEngagement === null ? null : prixUnitaire(l.coutParEngagement),
        })),
        devise: cout.currency,
        tarifs_connus: cout.hasRates,
        tronque: cout.tronque,
        erreurs: [...parCode.entries()]
          .sort((a, b) => b[1].total - a[1].total)
          .map(([code, v]) => ({ code, total: v.total, par_modele: [...v.par_modele.entries()].map(([modele, n]) => ({ modele, n })) })),
        a_savoir: [
          'cout_estime : les prix de l’écran Statistiques, une estimation (la facture fait foi), sur les envois '
            + 'facturables ; null sans prix connu ou quand la conservation a effacé les envois.',
          'envoyes : les personnes touchées sur la période, facturable ou non (une campagne RCS ou à scénario peut n’avoir '
            + 'aucun envoi facturable).',
          'clics : comptés par modèle ; deux campagnes du même modèle partagent leurs clics, ne pas les additionner.',
          // La note suit la bascule (relecture de la 8b) : avec include_archived, les archivées sont dans la liste.
          inclureArchivees
            ? 'campagnes : les campagnes archivées comprises (include_archived) ; erreurs : toutes les campagnes, archivées '
              + 'comprises, par code puis par modèle.'
            : 'campagnes : sans les campagnes archivées (include_archived les ajoute) ; erreurs : toutes les campagnes, '
              + 'archivées comprises, par code puis par modèle.',
        ],
      };
    },
  },
  {
    ...ficheOutilMcp('get_conversation_insights'),
    fonction: 'analyse_avancee',
    description:
      'What the analysis understood of the period\'s conversations: the number of analyzed conversations, sentiment '
      + '(positive, neutral, negative), intents, resolved conversations, who handled them, suggested actions and the '
      + 'most frequent topics; and, as a series per maille, the analyzed conversations and the average '
      + 'satisfaction and urgency (out of 10); and damier, the satisfaction x urgency grid: how many conversations carry '
      + 'each pair of scores (cases), the average of the scored ones, and how many carry no score (sans_mesure). The '
      + 'series goes back up to 12 months (aggregates without personal data); the summary and the grid cover what '
      + 'retention keeps. The same figures as the Analysis screen. list_analyzed_conversations reads the conversations '
      + 'one by one.',
    annotations: { title: 'Read the conversation analysis', readOnlyHint: true, openWorldHint: false },
    entree: { type: 'object', properties: { ...ENTREE_PERIODE }, additionalProperties: false },
    async executer(deps, tenantId, args) {
      const { range, maille } = lirePeriode(args);
      const c = deps.chiffres;
      const [synthese, jours, nuage] = await Promise.all([
        c.conversationStats.getSummary(tenantId, range), c.conversationStats.joursAnalyse(tenantId, range),
        // Le damier de la synthèse (`GET /stats/conversations/nuage`, livraison 7.12) : 121 cases au plus.
        c.conversationStats.getNuageQualitatif(tenantId, range),
      ]);
      // Une moyenne se re-agrège par sa somme et son nombre de mesures, jamais en moyenne de moyennes (0155).
      const pond = (cle: 'satisfaction' | 'urgence'): DailyPoint[] => jours
        .filter((j) => j[cle] !== null)
        .map((j) => ({ date: j.jour, count: (j[cle] ?? 0) * j.mesurees }));
      const series = aLaMaille(range, maille, {
        conversations: jours.map((j) => ({ date: j.jour, count: j.conversations })),
        mesurees: jours.map((j) => ({ date: j.jour, count: j.mesurees })),
        satisfaction: pond('satisfaction'),
        urgence: pond('urgence'),
      }).map((l) => ({
        periode: l.periode,
        conversations: l.conversations ?? 0,
        mesurees: l.mesurees ?? 0,
        satisfaction: (l.mesurees ?? 0) > 0 ? round2((l.satisfaction ?? 0) / (l.mesurees ?? 1)) : null,
        urgence: (l.mesurees ?? 0) > 0 ? round2((l.urgence ?? 0) / (l.mesurees ?? 1)) : null,
      }));
      return {
        periode: { du: range.from, au: range.to, maille, fuseau: STATS_TZ },
        analyse_active: synthese.enabled,
        synthese: {
          conversations: synthese.total,
          sentiment: synthese.sentiment,
          intentions: synthese.intent,
          resolution: synthese.resolution,
          traitees_par: synthese.handledBy,
          echanges: synthese.exchanges,
          actions_suggerees: synthese.actions,
          sujets: synthese.topTopics,
        },
        series,
        damier: {
          cases: nuage.points.map((p) => ({ satisfaction: p.satisfaction, urgence: p.urgence, conversations: p.n })),
          moyenne: nuage.moyenne,
          mesurees: nuage.mesurees,
          sans_mesure: nuage.sansMesure,
        },
        a_savoir: [
          'satisfaction et urgence : sur 10, moyennes des conversations qui portent les notes (mesurees) ; null sans mesure.',
          'damier : une case par couple de notes porté par au moins une conversation ; sans_mesure compte les analyses sans les deux notes, jamais placées en (0, 0).',
          synthese.retentionDays > 0
            ? `La synthèse couvre les conversations encore gardées (${synthese.retentionDays} jours) ; la série remonte plus loin.`
            : 'La synthèse couvre les conversations analysées de la période (aucune n’est effacée dans cet espace).',
          'La première et la dernière maille peuvent être partielles : la période va de du à au.',
        ],
      };
    },
  },
  {
    ...ficheOutilMcp('get_ai_stats'),
    fonction: 'statistiques',
    description:
      'AI agent figures over the period: the cost of AI agent turns on the credit (in euros, sessions and tokens; '
      + 'translation is not included), the messages written by AI (AI agent, Meta Business Agent, assistant connected '
      + 'through MCP), the requests opened for the team per maille, and the actions triggered (per maille and '
      + 'per action). The cost and the messages are those of the console\'s Statistics screen.',
    annotations: { title: 'Read AI agent figures', readOnlyHint: true, openWorldHint: false },
    entree: { type: 'object', properties: { ...ENTREE_PERIODE }, additionalProperties: false },
    async executer(deps, tenantId, args) {
      const { range, maille } = lirePeriode(args);
      const c = deps.chiffres;
      const [coutIa, tableau, demandes, actions] = await Promise.all([
        c.getCoutIa(tenantId, range), c.stats.getDashboard(tenantId, range),
        c.stats.demandesEquipeParJour(tenantId, range), c.stats.actionsAgentParJour(tenantId, range),
      ]);
      const parAction = new Map<string, { nom: string; total: number }>();
      for (const a of actions) {
        const l = parAction.get(a.actionId) ?? { nom: a.nom, total: 0 };
        l.total += a.n;
        parAction.set(a.actionId, l);
      }
      return {
        periode: { du: range.from, au: range.to, maille, fuseau: STATS_TZ },
        credit_des_tours_d_agent: {
          // La part des tours d'agent seule : `coutMicroEur` est désormais le total de tout le crédit IA (essais,
          // connaissance, traduction compris), et ce champ promet les tours d'agent.
          eur: eurosDepuisMicro(coutIa.parNature.agent), sessions: coutIa.sessions,
          jetons_entree: coutIa.tokensEntree, jetons_sortie: coutIa.tokensSortie,
        },
        messages_ia: { ...tableau.serviceIaDetail, total: tableau.serviceParOrigine.ia },
        demandes_pour_l_equipe: aLaMaille(range, maille, { demandes }),
        actions: {
          series: aLaMaille(range, maille, { declenchees: actions.map((a) => ({ date: a.date, count: a.n })) }),
          par_action: [...parAction.entries()].map(([id, v]) => ({ action_id: id, nom: v.nom, total: v.total })),
        },
        a_savoir: [
          'messages_ia : sur la période entière (agent IA, agent de Meta, assistant MCP) ; pour une série, appeler mois par mois.',
          'demandes_pour_l_equipe : une conversation confiée à l’équipe (un agent IA, l’agent de Meta ou un scénario '
            + 'qui passe la main), ou rouverte par le contact après « Traité » ou en réponse à une campagne confiée à '
            + 'l’Inbox. Les fils de test n’y sont pas.',
          'credit_des_tours_d_agent : ce que les tours d’agent IA ont coûté sur le crédit prépayé de l’espace, au tarif '
            + 'de son offre. La traduction des conversations et les essais « Tester » sont débités du même crédit sans '
            + 'être comptés ici : l’historique du crédit, dans la console (Crédit IA), les montre.',
          'Une conversation effacée par la conservation emporte ses passages et ses actions.',
        ],
      };
    },
  },
  {
    ...ficheOutilMcp('get_revenue_stats'),
    // Toutes les offres, Free comprise (décision de Julien du 2026-10-28) : Free n'a pas de console, le chiffre est ici.
    fonction: null,
    description:
      'The revenue that WhatsApp sends brought in over the period (default: the last 30 days), from the connected store '
      + '(Shopify, or WooCommerce, read the same way, without checkout reminders): orders paid within 5 days after a delivered message from a campaign (each by its name), a Shopify automation '
      + '(abandoned checkout, order paid, order shipped: its reminder and the next steps of its scenario, one line each), a '
      + 'Builder scenario, an AI agent or the Meta Business Agent, each order credited to the last one. Per currency '
      + '(never add two currencies), gross (refunds and cancellations are not deducted), with the proven part: the reminded '
      + 'checkout itself paid, or a visit that the store ties to a WhatsApp link by its UTM parameters. The rest is a match in '
      + 'time, not a proven cause: present it as such. Also the abandoned checkouts reminded and recovered, and the amount '
      + 'recovered, by reminder date. Orders from the Shopify test gateway are returned apart and never counted. Only orders '
      + 'paid since the store was connected: from a contact already in the workspace, or, without one, through a campaign '
      + 'link (proven by UTM); order confirmations and shipping updates themselves (the first message of those automations), '
      + 'team replies and API sends are never a source.',
    annotations: { title: 'Read the revenue from WhatsApp sends', readOnlyHint: true, openWorldHint: false },
    entree: { type: 'object', properties: { du: ENTREE_PERIODE.du!, au: ENTREE_PERIODE.au! }, additionalProperties: false },
    async executer(deps, tenantId, args) {
      // La période seule : l'outil ne déclare aucune maille, et le serveur ne valide pas les arguments contre le schéma.
      const { range } = lirePeriode({ du: args.du, au: args.au });
      const c = await deps.chiffres.chiffreVentes(tenantId, range);
      const sources = (b: BlocVentes) => b.sources.map((s) => ({
        source: s.source, automation: AUTOMATION_DE_LA_SOURCE[s.source] ?? null, campagne_id: s.campaignId, campagne: s.nom, devise: s.devise, brut: s.brut, prouve: s.prouve, commandes: s.commandes,
      }));
      return {
        periode: { du: range.from, au: range.to, fuseau: STATS_TZ },
        regle: 'Commandes Shopify payées dans les 5 jours après un message WhatsApp reçu, attribuées au dernier envoi ; '
          + 'prouvé : le panier relancé lui-même payé, ou une visite venue d’un lien WhatsApp ; remboursements non déduits.',
        chiffre: c.reel.totaux,
        par_source: sources(c.reel),
        paniers: { relances: c.paniers.relances, recuperes: c.paniers.recuperes, montant_recupere: c.paniers.montants },
        commandes_de_test: { chiffre: c.test.totaux, par_source: sources(c.test), paniers_recuperes: c.paniers.recuperesTest },
        a_savoir: [
          'Montants BRUTS en texte décimal, dans la devise de la boutique : le total payé, livraison comprise. Jamais '
            + 'additionner deux devises.',
          'prouve : la part dont la preuve existe. Le reste est une concordance dans le temps (un message reçu dans les 5 '
            + 'jours), à présenter comme telle, jamais comme une cause.',
          'source : campagne (campagne null : supprimée depuis), relance_panier (l’automation « Panier abandonné » de '
            + 'Shopify : sa relance et la suite de son scénario), commande_payee et commande_expediee (la suite des scénarios '
            + 'des automations « Commande payée » et « Commande expédiée » ; leur premier message suit la vente, il n’en est '
            + 'jamais une source), scenario (les scénarios du Builder, en bloc), agent (l’agent IA), agent_meta (l’agent de '
            + 'Meta). automation : le nom de l’automation Shopify d’une source qui en est une.',
          'paniers : relancés, récupérés et montant récupéré se comptent à la date de la RELANCE ; la source relance_panier, '
            + 'elle, à la date du paiement : à la lisière de la période, les deux peuvent différer.',
          'Le chiffre des trois dernières heures peut encore bouger : une commande peut changer de source, ou apparaître, '
            + 'quand sa preuve par UTM arrive ; jamais après.',
          'commandes_de_test : la passerelle de test de Shopify, jamais comptée dans le chiffre.',
          'Sans boutique branchée (Shopify ou WooCommerce), rien ne s’enregistre : avant de conclure à un chiffre nul, '
            + 'get_shopify_state ou get_woocommerce_state dit si '
            + 'une boutique l’est.',
        ],
      };
    },
  },
  {
    ...ficheOutilMcp('get_template_stats'),
    // La fonction effective de `/stats/templates` : ouverte à toutes les offres qui ont la console, fermée en Free.
    fonction: 'console',
    description:
      'The templates sent over the period (default: the last 30 days), one line per template with its category and its '
      + 'sends: campaigns, scenarios, Inbox, API and a connected AI, without the messages Meta does not bill after an ad click; a '
      + 'send reported failed is left out for campaigns only. And what Meta billed the WhatsApp account over the period: '
      + 'its total and, per pricing category, the cost and the volume Meta counted and the price per message that the '
      + 'estimate of the Statistics screen uses. marge_pct is the margin that this estimate applies (100: none); Meta\'s '
      + 'total never includes it. facture_meta is null when Meta does not give its invoice: it refuses this reading (code '
      + '10) on a WhatsApp account that the client pays itself, the workspace has no WhatsApp account, or Meta does not '
      + 'answer; the sends remain. The same figures as the console\'s Statistics screen. No personal data.',
    // Le monde ouvert : l'outil rend la facture de Meta elle-même, ce que Meta a compté sur le compte. get_message_stats,
    // get_campaign_stats et get_roi_stats ne rendent qu'une estimation, calculée chez nous depuis des tarifs gardés en cache.
    annotations: { title: 'Read template figures', readOnlyHint: true, openWorldHint: true },
    entree: { type: 'object', properties: { du: ENTREE_PERIODE.du!, au: ENTREE_PERIODE.au! }, additionalProperties: false },
    async executer(deps, tenantId, args) {
      const { range } = lirePeriode({ du: args.du, au: args.au });
      const s = await statistiquesDesModeles(deps.chiffres.route, tenantId, range);
      return {
        periode: { du: range.from, au: range.to, fuseau: STATS_TZ },
        modeles: s.breakdown.map((b) => ({ nom: b.name, categorie: b.category, envois: b.count })),
        facture_meta: s.pricing === null ? null : {
          devise: s.pricing.currency,
          total: round2(s.pricing.totalCost),
          par_categorie: Object.fromEntries(Object.entries(s.pricing.byCategory).map(([categorie, c]) => [categorie, {
            cout: round2(c.cost), volume: c.volume, prix_par_message: prixUnitaire(c.ratePerMessage),
          }])),
        },
        marge_pct: s.margeTemplate,
        a_savoir: [
          'modeles : les envois de modèles de la période, par nom et par catégorie : campagnes, scénarios, Inbox, API et '
            + 'une IA connectée, sans les conversations de test ni les messages que Meta ne facture pas après un clic sur une publicité. '
            + 'Seul l’échec d’un envoi de campagne en est retiré : un modèle hors campagne refusé après coup reste compté. '
            + 'categorie null : un envoi hors campagne sans catégorie connue.',
          'facture_meta null : Meta ne donne pas sa facture. Il refuse cette lecture (code 10) sur un compte WhatsApp que le '
            + 'client paie lui-même, l’espace n’a pas de compte WhatsApp, ou Meta ne répond pas ; les envois restent.',
          'facture_meta : ce que Meta a compté sur le compte WhatsApp pour la période, tous modèles confondus. total et cout '
            + 'sont les charges de Meta ; prix_par_message est le tarif moyen de la catégorie, marge de l’espace comprise pour '
            + 'marketing et utility : celui que l’estimation de l’écran Statistiques multiplie par un volume.',
          'marge_pct : la marge du coût estimé de l’écran Statistiques (100 : aucune). Cette estimation ne retombe jamais '
            + 'exactement sur le total de Meta : c’est un volume multiplié par un tarif moyen.',
        ],
      };
    },
  },
  {
    ...ficheOutilMcp('get_error_stats'),
    // La fonction effective de `/stats/errors` : le journal des erreurs, ouvert aux offres qui ont la console.
    fonction: 'console',
    description:
      'The errors Meta returned on the campaign sends of the period (default: the last 30 days), by error code, the most '
      + 'frequent first: each code with its total and its lines by template (modele) and by campaign (campaign_id, '
      + `campagne), each with its count (n), the ${LIGNES_PAR_CODE_MAX} most hit lines of a code only: the rest is grouped `
      + 'in autres (how many lines, how many errors), and tronque says a code was cut. '
      + 'template_name narrows to the campaigns of one template. Only campaign sends carry an error code here: a failed '
      + 'scenario or Inbox message is in list_delivery_errors. list_error_contacts lists the contacts behind one code. The '
      + 'same counts as the error card of the console\'s Statistics screen. No personal data.',
    annotations: { title: 'Read campaign errors by code', readOnlyHint: true, openWorldHint: false },
    entree: {
      type: 'object',
      properties: {
        du: ENTREE_PERIODE.du!, au: ENTREE_PERIODE.au!,
        template_name: {
          type: 'string', minLength: 1, maxLength: BORNES_MODELE.nom, description: 'A template name: only the errors of its campaigns.',
        },
      },
      additionalProperties: false,
    },
    async executer(deps, tenantId, args) {
      const { range } = lirePeriode({ du: args.du, au: args.au });
      const modele = nomDeModeleFacultatif(args);
      const lignes = await deps.chiffres.route.stats.getErrorBreakdown(tenantId, range, modele);
      const parCode = new Map<number, { total: number; lignes: Array<{ modele: string | null; campaign_id: string; campagne: string; n: number }> }>();
      for (const e of lignes) {
        const c = parCode.get(e.code) ?? { total: 0, lignes: [] };
        c.total += e.count;
        // Une campagne RCS porte un nom de modèle vide, pas null.
        c.lignes.push({ modele: e.templateName || null, campaign_id: e.campaignId, campagne: e.campaignName, n: e.count });
        parCode.set(e.code, c);
      }
      const erreurs = [...parCode.entries()].sort((a, b) => b[1].total - a[1].total).map(([code, v]) => {
        const triees = [...v.lignes].sort((a, b) => b.n - a.n);
        const reste = triees.slice(LIGNES_PAR_CODE_MAX);
        return {
          code, total: v.total, lignes: triees.slice(0, LIGNES_PAR_CODE_MAX),
          autres: reste.length === 0 ? null : { lignes: reste.length, n: reste.reduce((somme, l) => somme + l.n, 0) },
        };
      });
      return {
        periode: { du: range.from, au: range.to, fuseau: STATS_TZ },
        modele: modele ?? null,
        erreurs,
        tronque: erreurs.some((e) => e.autres !== null),
        a_savoir: [
          'Les seules campagnes : leurs destinataires portent le code de Meta. Un message de scénario ou de l’Inbox en échec se '
            + 'lit dans list_delivery_errors.',
          `lignes : une par modèle et par campagne, les ${LIGNES_PAR_CODE_MAX} plus touchées d’un code ; autres : le reste, `
            + 'regroupé (son nombre de lignes et d’erreurs), null sans reste. modele null : une campagne sans modèle (RCS).',
          'list_error_contacts nomme les contacts touchés par un code, avec la réponse de Meta mot pour mot.',
        ],
      };
    },
  },
  {
    ...ficheOutilMcp('get_team_performance'),
    fonction: 'statistiques',
    description:
      'The team\'s response and resolution times over the period (default: the last 30 days), as the console\'s Performance '
      + 'screen shows them. A request opens when a robot (scenario, AI agent, Meta Business Agent) hands a conversation to '
      + 'the team, or when a contact reopens a conversation the team still holds; its clock starts when the contact wrote. '
      + 'Median and 90th percentile, in milliseconds, of the time to the first reply of a team member and of the time to '
      + 'resolution, in the opening hours of the workspace (mode ouvre) or in plain time when it has none (mode brut); the '
      + 'requests started, resolved, resolved without a reply, still open (whatever the period) and the oldest open one; '
      + 'per day and per team member.',
    annotations: { title: 'Read the team performance', readOnlyHint: true, openWorldHint: false },
    entree: { type: 'object', properties: { du: ENTREE_PERIODE.du!, au: ENTREE_PERIODE.au! }, additionalProperties: false },
    async executer(deps, tenantId, args) {
      const { range } = lirePeriode({ du: args.du, au: args.au });
      const p = await deps.chiffres.route.getPerformance(tenantId, range);
      return {
        periode: { du: range.from, au: range.to, fuseau: STATS_TZ },
        mode: p.mode,
        fuseau_de_l_espace: p.fuseau,
        mesure_depuis: p.mesureDepuis,
        demandes: p.demandes,
        resolues: p.resolues,
        resolues_sans_reponse: p.resoluesSansReponse,
        ouvertes: p.ouvertes,
        plus_ancienne_ouverte: p.plusAncienneOuverte,
        reponse: centilesMs(p.reponse),
        resolution: centilesMs(p.resolution),
        par_jour: p.parJour.map((j) => ({
          jour: j.jour, demandes: j.demandes, reponse_mediane_ms: j.reponseMediane, resolution_mediane_ms: j.resolutionMediane,
        })),
        par_membre: p.parCollaborateur.map((l) => ({
          ...quiDuMembre(l.qui), reponses: l.reponses, reponse_mediane_ms: l.reponseMediane, closes: l.closes,
          resolution_mediane_ms: l.resolutionMediane,
        })),
        a_savoir: [
          'Une demande s’ouvre quand un robot passe la main à l’équipe, ou quand le contact rouvre une conversation que '
            + 'l’équipe tient encore ; son chrono part quand le contact a écrit. Sa réponse : le premier message d’un membre de '
            + 'l’équipe ; sa fin : Traité, archivée, ou rendue à un robot.',
          'Durées en millisecondes ; null : aucune mesure. mode ouvre : en heures d’ouverture de l’espace (fuseau_de_l_espace) ; '
            + 'mode brut : l’espace n’en a aucune d’exploitable, en temps continu.',
          'demandes, resolues et resolues_sans_reponse portent sur les demandes commencées dans la période ; ouvertes et '
            + 'plus_ancienne_ouverte, sur toutes celles encore ouvertes, quelle que soit la période. resolues_sans_reponse : '
            + 'closes sans réponse d’un membre, hors du temps de résolution.',
          'par_jour : les jours qui ont au moins une demande. par_membre : collaborateur (un membre nommé, ses demandes '
            + 'répondues en premier et closes), ancien (un membre supprimé depuis) ou automatique (un geste sans auteur : délai '
            + 'de reprise, scénario, API).',
          'mesure_depuis : aucune demande antérieure n’est comptée.',
        ],
      };
    },
  },
  {
    ...ficheOutilMcp('get_assignment_performance'),
    fonction: 'statistiques',
    description:
      'How each team member handles the conversations assigned to them over the period (default: the last 30 days), as the '
      + 'console\'s Team performance screen shows it, for the whole team (total) and per person (par_personne): the '
      + 'assignments received, the requests taken in charge and how they ended, the time to the first reply of the assigned '
      + 'person and the time to closing (mean and median, in milliseconds), the latter twice: with the time spent on hold '
      + '(cloture_brute) and without it (cloture_hors_attente). Also, right now and whatever the period, what is in progress '
      + 'and what is on hold. In the opening hours of the workspace (mode ouvre) or in plain time when it has none (mode '
      + 'brut). Use get_team_performance for the response times of the team as a whole, whoever the conversation is assigned to.',
    annotations: { title: 'Read the performance per assignee', readOnlyHint: true, openWorldHint: false },
    entree: { type: 'object', properties: { du: ENTREE_PERIODE.du!, au: ENTREE_PERIODE.au! }, additionalProperties: false },
    async executer(deps, tenantId, args) {
      const { range } = lirePeriode({ du: args.du, au: args.au });
      const p = await deps.chiffres.route.getEquipe(tenantId, range);
      return {
        periode: { du: range.from, au: range.to, fuseau: STATS_TZ },
        mode: p.mode,
        fuseau_de_l_espace: p.fuseau,
        mesure_depuis: p.mesureDepuis,
        total: chiffresEquipe(p.total),
        par_personne: p.parPersonne.map((l) => ({ ...quiDuMembre(l.qui), ...chiffresEquipe(l) })),
        a_savoir: [
          'Une prise en charge : le temps qu’une demande (un robot a passé la main à l’équipe, ou le contact a rouvert une '
            + 'conversation que l’équipe tient encore) passe affectée à une personne. Son chrono part quand le contact attend '
            + 'cette personne : à l’affectation s’il a écrit en dernier, sinon à son prochain message.',
          'reponse : jusqu’au premier message de la personne elle-même ; celui d’un collègue ne compte pas pour elle, ni un '
            + 'message écrit dans l’application WhatsApp Business, qui n’est signé de personne. Clôture : Traité ou archivée '
            + 'pendant que la conversation est à elle, quel que soit l’auteur du clic. cloture_brute comprend le temps « En '
            + 'attente », cloture_hors_attente le déduit.',
          'prises : celles commencées dans la période, dont revenues (la demande s’est ouverte sur une conversation déjà à la '
            + 'personne). Elles se partagent entre closes, closes_sans_reponse (hors des temps de clôture), sans_cloture '
            + '(réaffectée, libérée, passée à un groupe ou rendue à un robot) et en_cours_de_la_periode.',
          'affectees : les affectations reçues dans la période, que le contact attende ou non ; un compte à part, qui ne se '
            + 'recoupe pas avec prises. en_cours et en_attente : en ce moment, quelle que soit la période.',
          'Durées en millisecondes ; null : aucune mesure. mode ouvre : en heures d’ouverture de l’espace (fuseau_de_l_espace) ; '
            + 'mode brut : l’espace n’en a aucune d’exploitable, en temps continu. genre ancien : les membres supprimés depuis, '
            + 'ensemble. mesure_depuis : rien d’antérieur n’est compté.',
        ],
      };
    },
  },
  {
    ...ficheOutilMcp('get_roi_stats'),
    fonction: 'statistiques',
    description:
      'The return of the WhatsApp sends on the store (Shopify or WooCommerce) over the period (default: the last 30 days), as the console\'s '
      + 'Shopify statistics show it: what the levers cost (campaigns, Shopify automations, scenarios, AI agent, Meta Business '
      + 'Agent; a message at '
      + 'its real cost on the credit line, otherwise at the estimated prices of the Statistics screen) against the gross '
      + 'revenue attributed to them (the rule of get_revenue_stats), the ROI in percent, per source, and the two cumulative '
      + 'series (revenue and cost) per maille for a chart. A cost in another currency than the store\'s is returned apart, '
      + 'never added. Without a connected store, nothing is recorded (get_shopify_state, get_woocommerce_state).',
    annotations: { title: 'Read the return of WhatsApp sends', readOnlyHint: true, openWorldHint: false },
    entree: { type: 'object', properties: { ...ENTREE_PERIODE }, additionalProperties: false },
    async executer(deps, tenantId, args) {
      const { range, maille } = lirePeriode(args);
      const roi = await deps.chiffres.route.getRoiVentes(tenantId, range);
      // Deux cumuls : la valeur d'une maille est celle de son dernier jour, prise telle quelle (le chiffre reste du texte).
      const serie = new Map<string, PointRoi>();
      for (const pt of roi.serie) serie.set(cleDeMaille(pt.jour, maille), pt);
      return {
        periode: { du: range.from, au: range.to, maille, fuseau: STATS_TZ },
        devise: roi.devise,
        depense: roi.depense,
        ramene: roi.ramene,
        prouve: roi.prouve,
        roi_pct: roi.roiPct,
        ia: roi.ia,
        estime: roi.estime,
        partiel: roi.partiel,
        autres_devises: roi.autresDevises,
        sources: roi.sources.map((s) => ({
          source: s.source, automation: AUTOMATION_DE_LA_SOURCE[s.source] ?? null, campagne_id: s.campaignId, nom: s.nom,
          cout: s.cout, brut: s.brut, roi_pct: s.roiPct, partiel: s.partiel,
        })),
        autres_sources: roi.autres,
        serie: [...serie.entries()].map(([periode, pt]) => ({ periode, chiffre_cumule: pt.chiffreCumule, cout_cumule: pt.coutCumule })),
        a_savoir: [
          'depense, ia et les coûts : des nombres, dans la devise du ROI (celle de la boutique) ; ramene et prouve : le chiffre '
            + 'brut attribué, en texte décimal, comme get_revenue_stats. autres_devises : des coûts dans une autre devise, '
            + 'jamais additionnés.',
          'roi_pct : (ramené - dépensé) / dépensé, en pourcentage arrondi ; null quand rien n’a coûté sur la période.',
          'estime : une part du coût est une estimation (tarifs de Meta, prix de la grille) ; partiel : des messages n’ont '
            + 'pas pu être chiffrés (un e-mail, une catégorie ou un tarif inconnus), le coût est alors un plancher.',
          'ia : la part de l’IA dans depense (les tours d’agent IA, au prix débité sur le crédit IA de l’espace).',
          `sources : les ${PLAFOND_SOURCES_ROI} plus coûteuses (cout null : rien de chiffrable), chacune avec ce qu’elle a `
            + 'ramené ; autres_sources : le reste, regroupé (leur nombre et leur coût), null sans reste.',
          'serie : les deux cumuls depuis le début de la période, à la valeur du dernier jour de chaque maille.',
        ],
      };
    },
  },
  {
    ...ficheOutilMcp('get_reachability_stats'),
    fonction: 'statistiques',
    description:
      'The WhatsApp reachability of the Shopify orders shipped over the period (by shipping date, Paris time; default: the '
      + 'last 30 days), as the console\'s Shopify statistics show it: the real orders shipped, the order confirmations and '
      + 'shipping updates delivered or read, and the orders split into parts that never overlap and add up to the orders '
      + 'shipped: delivered (a message delivered or read), contact deleted, without a number, invalid or landline number, '
      + 'pending (a message still on its way) and without a deliverable message (none sent, or all failed: automation off, '
      + 'pause, STOP, final failure). Test orders are counted apart. Without a connected Shopify store, nothing is recorded '
      + '(get_shopify_state).',
    annotations: { title: 'Read the reachability of shipped orders', readOnlyHint: true, openWorldHint: false },
    entree: { type: 'object', properties: { du: ENTREE_PERIODE.du!, au: ENTREE_PERIODE.au! }, additionalProperties: false },
    async executer(deps, tenantId, args) {
      const { range } = lirePeriode({ du: args.du, au: args.au });
      const j = await deps.chiffres.route.getJoignabilite(tenantId, range);
      return {
        periode: { du: range.from, au: range.to, fuseau: STATS_TZ },
        commandes_expediees: j.expediees,
        messages_livres: j.messagesLivres,
        parts: {
          livrees: j.livrees, contact_supprime: j.supprimees, sans_numero: j.sansNumero, numero_invalide: j.invalides,
          en_attente: j.enAttente, sans_message_livrable: j.pasLivrable ?? 0,
        },
        commandes_de_test_expediees: j.testExpediees,
        a_savoir: [
          'Les commandes réelles expédiées de la période, à leur date d’expédition (jour de Paris), une commande en plusieurs '
            + 'colis comptant une fois. Les parts ne se recouvrent pas, la première qui s’applique gagne, et leur somme vaut '
            + 'commandes_expediees.',
          'messages_livres : les confirmations et avis d’expédition livrés ou lus de ces commandes ; il peut dépasser livrees.',
          'contact_supprime : un échec 131026 dont la fiche a été supprimée ; sans_message_livrable : aucun message parti, ou '
            + 'tous en échec (automation éteinte, pause, STOP, échec définitif).',
          'commandes_de_test_expediees : la passerelle de test de Shopify, jamais dans les parts.',
        ],
      };
    },
  },
];
