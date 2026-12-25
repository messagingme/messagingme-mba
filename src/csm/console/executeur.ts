import type { OutilExpose } from '../../agent/llm/chat-client';
import type { DepsMcp } from '../../mcp/outils';
import { traiterMessage, type ContexteMcp, type ReponseRpc } from '../../mcp/serveur';
import { connecteurHttp } from '../../http/agent-sources';
import { agentIdDe } from '../../http/mba';
import { listerOutilsMba } from '../../http/mba-outils';
import type { ConfigRdv } from '../../hubspot/lignes';
import type { MbaClient } from '../../mba/client';
import { estUuid } from '../../http/scope';
import { estAutomationShopify, LIBELLES_AUTOMATIONS } from '../../../web/lib/partage/shopify-messages';
import { LIBELLES_AUTOMATIONS_WOO } from '../../../web/lib/partage/woocommerce-messages';
import { TARIFS_HT } from '../../../web/lib/partage/devises';
import type { ChangementDAbonnement } from './fil';
import { outilsDuCsmConsole } from './outils';

/**
 * LES OUTILS MCP DU CSM DE LA CONSOLE, SUR LE CHEMIN DU SERVEUR MCP (lot 4, livraison 4.2). L'exécuteur ne réécrit aucune
 * garde : il passe par `traiterMessage`, comme Claude Code, donc par le gel de l'offre, la filière application, le refus
 * des clés inconnues, l'écran de ce qui vient d'être fait et le journal (`via: 'csm'`, l'accès `csm:<séance>`). Au nom de
 * l'admin dont la séance est ouverte (`autorisationId: null` : il n'a pas d'autorisation OAuth), et seulement pour les
 * outils de la console (`outilsDuCsmConsole`), vérifiés une seconde fois au pas.
 */

/** Ce qu'un outil a rendu, tel que le fil le garde : son texte, s'il a refusé ou échoué, et l'écran de ce qu'il a fait. */
export interface ResultatOutilCsm {
  texte: string;
  erreur: boolean;
  ecran: string | null;
  /**
   * Le résultat lui-même, relu du premier bloc de texte JSON (4.4 c) : la table des cibles y lit l'identifiant de l'objet
   * écrit, pour que la console l'entoure. Jamais gardé dans le fil ; absent quand rien ne se relit.
   */
  valeur?: unknown;
}

/** Qui appelle : l'espace, l'admin, sa séance. */
export interface AppelantCsm {
  tenantId: string;
  userId: string;
  seanceId: string;
  /**
   * L'accès que le journal écrit pour chaque écriture : `csm:<séance>` par défaut (la console) ; la correction du suivi
   * après séance (6.2) signe `suivi:<constat>`, sa séance ne vivant qu'en mémoire.
   */
  acces?: string;
}

export interface ExecuteurOutilsCsm {
  /** Les outils MCP de la console, tels que le modèle les reçoit (leur schéma, celui que `tools/list` annonce). */
  lister(): Promise<OutilExpose[]>;
  /**
   * TOUS les outils de `tools/list`, la console comprise (parité des deux CSM, lot 1) : ce que `chercher_outils` parcourt
   * et ce que `lire_outil` décrit. Gardés pour la vie du processus, comme la liste.
   */
  catalogue(): Promise<OutilExpose[]>;
  appeler(qui: AppelantCsm, nom: string, args: Record<string, unknown>): Promise<ResultatOutilCsm>;
  /**
   * Où un essai de connecteur partirait, lu en base : l'adresse du système, suivie du chemin demandé (`test_connector_system`)
   * ou de celui de l'appel enregistré (`test_connector_call`). Le panneau la montre avant l'accord ; `null` pour tout autre
   * outil, ou un système introuvable dans l'espace (l'essai le refusera).
   */
  destination(tenantId: string, nom: string, args: Record<string, unknown>): Promise<string | null>;
  /**
   * Le nom ACTUEL de l'objet dont une écriture remplace le contenu (`ECRITURES_QUI_REMPLACENT_UN_CONTENU`, parité des deux
   * CSM, lot 8), lu en base et filtré par l'espace : l'accord nomme le formulaire ou le modèle, dont l'appel ne porte que
   * l'identifiant. `null` pour tout autre outil, ou un objet introuvable dans l'espace (l'outil le refusera).
   */
  nomActuel(tenantId: string, nom: string, args: Record<string, unknown>): Promise<string | null>;
  /**
   * Ce que cet appel changerait à l'abonnement que l'espace paie déjà (`ACCORDS_LUS_EN_BASE`, parité des deux CSM, lot 12) :
   * la formule demandée n'est pas celle qui court, et Stripe la changerait aussitôt, à la période de l'abonnement. `null` : rien
   * (un autre outil, aucun abonnement, la même formule, ou une période que l'outil refusera sans rien changer).
   */
  changementDAbonnement(tenantId: string, nom: string, args: Record<string, unknown>): Promise<ChangementDAbonnement | null>;
}

/** L'adresse d'un système suivie d'un chemin, pour la lire : une seule barre entre les deux. */
export function adresseDEssai(base: string, chemin: string): string {
  return `${base.replace(/\/+$/, '')}/${chemin.replace(/^\/+/, '')}`;
}

/** L'identifiant d'un appel, en minuscules comme la base le rend ; `''`, qui ne trouve rien, s'il ne s'y lit pas. */
const uuidDe = (v: unknown): string => (typeof v === 'string' && estUuid(v) ? v.toLowerCase() : '');
/** Un identifiant de Meta, opaque ; `''` sans lui : une entrée que Meta rendrait sans identifiant ne doit pas passer pour elle. */
const idMeta = (v: unknown): string => (typeof v === 'string' ? v : '');

/**
 * Où lire ce nom, outil par outil : par le MÊME dépôt que l'outil, l'espace d'abord. ⚠️ Un brouillon de publicité par la
 * liste, qui ne porte pas les octets de son visuel ; un tableau par son identifiant, sinon son nom, comme l'outil le désigne.
 */
type LecteurDeNom = (deps: DepsMcp, tenantId: string, args: Record<string, unknown>) => Promise<string | null | undefined>;
/** Une lecture chez Meta, sur le numéro de l'espace ; `null` sans numéro. */
async function chezMeta<T>(d: DepsMcp, tenantId: string, lire: (client: MbaClient, pn: string) => Promise<T>): Promise<T | null> {
  const pn = await d.agentMeta.repo.getTenantPhoneNumberId(tenantId);
  return pn ? await lire(await d.agentMeta.meta.mbaClientForTenant(tenantId), pn) : null;
}
const NOMS_ACTUELS: Readonly<Record<string, LecteurDeNom>> = {
  update_whatsapp_form: async (d, t, a) => (typeof a.form_id === 'string' ? (await d.formulaires.flows.getById(a.form_id, t))?.name : null),
  update_rcs_message: async (d, t, a) => (await d.rcs.messages.list(t)).find((m) => m.id === uuidDe(a.id))?.name,
  update_email_template: async (d, t, a) => (uuidDe(a.template_id) === '' ? null : (await d.email.modeles.getById(t, uuidDe(a.template_id)))?.name),
  update_ad_draft: async (d, t, a) => (await d.publicites.brouillons.lister(t)).find((b) => b.id === uuidDe(a.draft_id))?.nom,
  update_scenario_report: async (d, t, a) => {
    const tableaux = await d.tableaux.list(t);
    const ref = typeof a.report === 'string' ? a.report.trim() : '';
    return (tableaux.find((x) => x.id === ref) ?? tableaux.find((x) => x.name === ref))?.name;
  },
  // L'agent de Meta (lot 9) : ce qu'il garde se lit chez Meta, par le numéro de l'espace. Ses informations, ses réglages,
  // l'import de sa FAQ et son plafond ne désignent aucun objet : leur phrase suffit.
  update_meta_agent_faq: async (d, t, a) => chezMeta(d, t, async (c, pn) => (await c.listFaqs(pn)).find((f) => f.id === idMeta(a.faq_id))?.question),
  update_meta_agent_skill: async (d, t, a) => chezMeta(d, t, async (c, pn) => {
    const agent = await agentIdDe(c, pn);
    return agent === null ? null : (await c.listSkills(pn, agent)).find((s) => s.id === idMeta(a.skill_id))?.title;
  }),
  update_meta_agent_interactive_message: async (d, t, a) =>
    chezMeta(d, t, async (c, pn) => (await c.listMessagesInteractifs(pn)).find((m) => m.id === idMeta(a.message_id))?.titre),
  update_meta_agent_tool: async (d, t, a) => (await listerOutilsMba(d.mbaOutils, t)).outils.find((o) => o.id === uuidDe(a.tool_id))?.title,
  // L'automation qu'un appel allume ou remplace (lot 10) : celle de HubSpot, ce que l'écran montre de sa ligne (le nom gardé à
  // la création est le même pour tous les workflows, et pour deux délais d'un même rendez-vous) ; celles des boutiques, leur
  // libellé à l'écran.
  set_hubspot_line: async (d, t, a) => {
    const l = uuidDe(a.line_id) === '' ? null : await d.hubspot.lignes.lignes.lire(t, uuidDe(a.line_id));
    if (l === null) return null;
    if (l.famille === 'workflow') {
      // `getById` ignore le rayon : un scénario d'un autre rayon n'est pas celui de la ligne (comme `vueDe`).
      const wf = await d.hubspot.lignes.workflows.getById(l.workflowId, t);
      return wf !== null && wf.rayon === 'hubspot' ? wf.name : l.nom;
    }
    if (l.famille !== 'rdv') return l.nom;
    const { delaiMinutes: m, sens } = l.config as ConfigRdv;
    const delai = m % 1440 === 0 ? `${m / 1440} j` : m % 60 === 0 ? `${m / 60} h` : `${m} min`;
    return `${l.nom}, ${delai} ${sens === 'apres' ? 'après' : 'avant'}`;
  },
  set_shopify_message: async (_d, _t, a) => (estAutomationShopify(a.event) ? `${LIBELLES_AUTOMATIONS[a.event][0]} (Shopify)` : null),
  set_woocommerce_automation: async (_d, _t, a) => {
    // L'attestation retirée éteint les DEUX messages : n'en nommer qu'un tromperait.
    if (a.customers_consent_attested === false) return null;
    const automation = a.automation === 'order_paid' ? 'commande_payee' : a.automation === 'order_completed' ? 'commande_expediee' : null;
    return automation === null ? null : `${LIBELLES_AUTOMATIONS_WOO[automation][0]} (WooCommerce)`;
  },
  // Lot 11 : la fiche, l'action et l'outil MCP, leur titre ; le serveur, son nom ; un lien de chaîne n'a que sa phrase.
  update_knowledge: async (d, t, a) => (uuidDe(a.agent_id) === '' ? null
    : (await d.agentIa.connaissance.connaissance.lister(t, uuidDe(a.agent_id))).find((f) => f.id === uuidDe(a.fiche_id))?.titre),
  set_agent_action: async (d, t, a) => (uuidDe(a.agent_id) === '' ? null
    : (await d.agentIa.outils.listToutes(t, uuidDe(a.agent_id))).find((o) => o.id === uuidDe(a.action_id))?.title),
  update_mcp_tool: async (d, t, a) => (uuidDe(a.server_id) === '' ? null
    : (await d.serveursMcpApi.mcp.outilsPourEcran(t, uuidDe(a.server_id))).find((o) => o.id === uuidDe(a.tool_id))?.title),
  import_mcp_tools: async (d, t, a) => (await d.serveursMcpApi.mcp.listerServeurs(t)).find((s) => s.id === uuidDe(a.server_id))?.label,
  set_channel_link: async (d, t, a) => (await d.chaine.liens.list(t)).find((l) => l.id === uuidDe(a.link_id))?.phrase,
  update_connector_call: async (d, t, a) => (uuidDe(a.call_id) === '' ? null : (await d.appelsApi.requetes.parId(t, uuidDe(a.call_id)))?.label),
  update_webhook_endpoint: async (d, t, a) => {
    const adresse = uuidDe(a.adresse_id) === '' ? null : await d.evenements.gestion.adresses.lire(t, uuidDe(a.adresse_id));
    return adresse === null ? null : adresse.description || adresse.url;
  },
  update_widget: async (d, t, a) => (await d.widgets.gestion.widgets.lister(t)).find((w) => w.id === uuidDe(a.widget_id))?.nom,
};

const SCOPES: string[] = ['mcp:read', 'mcp:write'];

/** Le contexte d'un appel : l'admin de la séance, sans autorisation OAuth, au nom de sa séance (ou du constat qu'il suit). */
export function contexte(qui: AppelantCsm): ContexteMcp {
  return {
    tenantId: qui.tenantId,
    scopes: SCOPES,
    personne: { userId: qui.userId, autorisationId: null },
    acces: qui.acces ?? `csm:${qui.seanceId}`,
    via: 'csm',
  };
}

/** Un bloc de texte qui ne porte que `{ ecran }` : celui que le serveur ajoute après une écriture (`adresseEcran`). */
function ecranDuBloc(texte: string): string | null {
  try {
    const v: unknown = JSON.parse(texte);
    if (typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).length === 1) {
      const ecran = (v as { ecran?: unknown }).ecran;
      return typeof ecran === 'string' ? ecran : null;
    }
  } catch {
    // Ce n'est pas le bloc de l'écran.
  }
  return null;
}

/** La réponse JSON-RPC lue en résultat d'outil : ses blocs de texte, une image dite, l'écran rendu à part. */
export function resultatDeLaReponse(r: ReponseRpc): ResultatOutilCsm {
  if (r === null) return { texte: 'Aucune réponse de l’outil.', erreur: true, ecran: null };
  if ('error' in r) return { texte: r.error.message, erreur: true, ecran: null };
  const res = r.result as { content?: unknown; isError?: unknown } | null;
  const blocs = Array.isArray(res?.content) ? res.content as Array<{ type?: unknown; text?: unknown }> : [];
  let ecran: string | null = null;
  let valeur: unknown;
  let valeurLue = false;
  const textes: string[] = [];
  for (const b of blocs) {
    if (b.type === 'text' && typeof b.text === 'string') {
      const ecranDeCeBloc = ecranDuBloc(b.text);
      ecran = ecran ?? ecranDeCeBloc;
      // Le premier bloc qui n'est pas celui de l'écran : le résultat de l'outil, en JSON d'ordinaire (4.4 c).
      if (!valeurLue && ecranDeCeBloc === null) {
        valeurLue = true;
        valeur = jsonOuRien(b.text);
      }
      textes.push(b.text);
    } else if (b.type === 'image') {
      textes.push('[une image, que la console montre à la personne]');
    }
  }
  const lu: ResultatOutilCsm = { texte: textes.join('\n'), erreur: res?.isError === true, ecran };
  return valeur === undefined ? lu : { ...lu, valeur };
}

/** Un texte relu en JSON, ou `undefined` : un outil qui répond en phrases n'a pas d'objet à désigner. */
function jsonOuRien(texte: string): unknown {
  try {
    return JSON.parse(texte) as unknown;
  } catch {
    return undefined;
  }
}

let compteur = 0;

export function creerExecuteurCsm(deps: DepsMcp): ExecuteurOutilsCsm {
  let tous: OutilExpose[] | null = null;
  const catalogue = async (): Promise<OutilExpose[]> => {
    if (tous !== null) return tous;
    // La liste de `tools/list` ne dépend ni de l'espace ni de la personne au-delà de « une personne est là » : un appelant
    // factice suffit, et le résultat se garde pour la vie du processus (les schémas ne changent qu'au déploiement).
    const r = await traiterMessage(deps, contexte({ tenantId: '', userId: '', seanceId: '' }), { jsonrpc: '2.0', id: 0, method: 'tools/list' });
    const lus = r !== null && 'result' in r ? (r.result as { tools?: Array<{ name: string; description: string; inputSchema: unknown }> }).tools ?? [] : [];
    const outils = lus.map((o) => ({ name: o.name, description: o.description, parameters: o.inputSchema }));
    // Une liste vide (`tools/list` en échec) ne se garde pas (jaune du lot 1) : la prochaine lecture la redemande, au lieu
    // d'un CSM sans aucun outil pour la vie du processus.
    if (outils.length > 0) tous = outils;
    return outils;
  };
  return {
    catalogue,
    async lister() {
      const permis = new Set(outilsDuCsmConsole());
      return (await catalogue()).filter((o) => permis.has(o.name));
    },
    async appeler(qui, nom, args) {
      compteur += 1;
      const r = await traiterMessage(deps, contexte(qui), { jsonrpc: '2.0', id: compteur, method: 'tools/call', params: { name: nom, arguments: args } });
      return resultatDeLaReponse(r);
    },
    async destination(tenantId, nom, args) {
      const id = (cle: string): string | null => {
        const v = args[cle];
        return typeof v === 'string' && estUuid(v) ? v : null;
      };
      if (nom === 'test_connector_system') {
        const systeme = id('system_id');
        const s = systeme === null ? null : await connecteurHttp(deps.systemesApi, tenantId, systeme);
        return s === null ? null : adresseDEssai(s.baseUrl, typeof args.path === 'string' ? args.path : '/');
      }
      if (nom === 'test_connector_call') {
        const appel = id('call_id');
        const r = appel === null ? null : await deps.appelsApi.requetes.parId(tenantId, appel);
        const s = r === null ? null : await connecteurHttp(deps.systemesApi, tenantId, r.sourceId);
        return s === null || r === null ? null : adresseDEssai(s.baseUrl, r.chemin);
      }
      return null;
    },
    async nomActuel(tenantId, nom, args) {
      const lire = Object.hasOwn(NOMS_ACTUELS, nom) ? NOMS_ACTUELS[nom] : undefined;
      return lire === undefined ? null : (await lire(deps, tenantId, args)) ?? null;
    },
    async changementDAbonnement(tenantId, nom, args) {
      if (nom !== 'subscribe_pro') return null;
      const { abonnement: a, devise } = await deps.offre.vue(tenantId);
      if (a === null || a.statut === 'termine' || a.formule === (args.formule ?? 'pro')) return null;
      // `ouvrirPro` refuse une autre période que celle de l'abonnement, avec le prix qui vaut : aucun accord à demander avant.
      if (args.periodicite !== a.periodicite) return null;
      const formule = a.formule === 'solo' ? 'pro' : 'solo';
      return {
        formule, periodicite: a.periodicite, prix_ht_centimes: TARIFS_HT[devise.code][formule][a.periodicite],
        ...(devise.code !== 'eur' ? { devise: devise.code } : {}),
        ...(formule === 'pro' && a.finPrevueLe !== null ? { reprise: true } : {}),
      };
    },
  };
}

/** L'exécuteur d'un serveur monté sans le câblage MCP (les tests, l'auto-attaque) : chaque outil refuse, rien ne casse. */
export const executeurSansOutils: ExecuteurOutilsCsm = {
  lister: async () => [],
  catalogue: async () => [],
  appeler: async () => ({ texte: 'Les outils de Messaging Me ne sont pas branchés sur ce serveur.', erreur: true, ecran: null }),
  destination: async () => null,
  nomActuel: async () => null,
  changementDAbonnement: async () => null,
};
