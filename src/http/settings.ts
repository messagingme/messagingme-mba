import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { Guard } from '../auth/middleware';
import type { TenantSettings, MbaHandoffMode, ChoixHubspot } from '../settings/store.pg';
import type { BusinessHours } from '../workflow/conditions';
import { espaceVerifie } from './scope';
import { objetOuNull } from '../webhooks/json';
import { estFrequenceMention, FREQUENCES_MENTION_IA, type FrequenceMentionIa } from '../agent/agent-store';
import { MODE_TRANSFERT_DEFAUT, MODES_TRANSFERT, type ModeTransfert } from '../agent/disponibilite-equipe';
import { HHMM, isValidTimeZone, normalizeBusinessHours, reglerModeTransfert } from '../agent/reglages';
import { corpsDuRefus, refus, type Issue } from '../lib/issue';
import { valideGrille, BORNES_GRILLE } from '../stats/prix';
import { makeJournal, type AuditSink } from '../audit/journal';
import { ConnecteurEnReveil } from '../crm/hubspot-service';
import { offreRemplaceLesAnciens, type Offre } from '../offres/offres';
import { joursInactifsMax } from '../crm/contacts-inactifs';

/** Ce que les routes lisent et écrivent des réglages de l'espace. */
export interface ReglagesDep {
  get(tenantId: string): Promise<TenantSettings>;
  setMbaEnabled(tenantId: string, enabled: boolean): Promise<void>;
  setHubspotListsEnabled(tenantId: string, enabled: boolean): Promise<void>;
  /** Durée du gel après prise de main par un opérateur, en secondes. null = défaut du serveur. */
  setControlHandbackSeconds(tenantId: string, seconds: number | null): Promise<void>;
  /** Fuseau IANA du tenant. */
  setTimezone(tenantId: string, timezone: string): Promise<void>;
  /** Heures d'ouverture par jour ('0'..'6'). */
  setBusinessHours(tenantId: string, hours: BusinessHours): Promise<void>;
  /** Branche (ou débranche, avec `null`) le connecteur prévenu à chaque désabonnement. */
  setOptoutRequestId(tenantId: string, requestId: string | null): Promise<void>;
  /** Règle quand les agents de cet espace annoncent qu'ils sont des IA. */
  setMentionIaFrequence(tenantId: string, frequence: FrequenceMentionIa): Promise<void>;
  /** Quand l'équipe est joignable pour les agents IA. */
  setAgentTransfertMode(tenantId: string, mode: ModeTransfert): Promise<void>;
  /** Autorise (ou non) les agents à prendre une conversation du pot commun. */
  setAgentsPeuventPrendre(tenantId: string, actif: boolean): Promise<void>;
  /**
   * Allume ou éteint l'interrupteur HubSpot de l'espace. Toujours câblé, contrairement à
   * `disconnectHubspot` (Compte), qui dépend de `HUBSPOT_SERVICE_URL`.
   */
  setHubspotActif(tenantId: string, actif: boolean): Promise<void>;
}

export interface SettingsRouteDeps {
  reglages: ReglagesDep;
  /** Le journal des actions (lot 5) : la fréquence de la mention IA réglée, avant et après. */
  audit: AuditSink;
  rcs: {
    /**
     * Le canal RCS est-il exploitable pour ce tenant ? Vrai dès qu'un agent RCS lui est rattaché : dérivé de
     * l'état réel plutôt que d'un réglage, pour que l'interface ne promette jamais un canal qui ne peut pas
     * envoyer.
     */
    hasAgent(tenantId: string): Promise<boolean>;
  };
  /** Enregistre le choix et tente de faire converger Meta ; le module MBA possède l'ordre et la reprise. */
  reglerMbaHandoff(tenantId: string, mode: MbaHandoffMode): Promise<{ appliqueChezMeta: boolean }>;
  /**
   * Un portail HubSpot est-il lié à cet espace ? Seul signal qui dise si la source HubSpot d'une campagne
   * est possible : `hubspotListsEnabled` dit si le client la veut, et un client qui délie son portail garde
   * l'interrupteur allumé. Lue PAR LE CONNECTEUR (`lireHubspotPortal`, un seul essai sous une échéance de
   * quelques secondes) : une panne du connecteur ralentit donc `GET /settings` d'autant, au plus.
   * Requise : optionnelle, elle vaudrait `undefined`, donc « pas connecté » sur un câblage qui l'oublie.
   * 🔴 Elle lève sur une vraie panne de lecture, et chaque lecteur choisit son repli : l'affichage
   * (`GET /settings`) la lit « pas relié », l'extinction de l'interrupteur la refuse (503), sinon on
   * éteindrait HubSpot par-dessus un portail relié.
   */
  hubspotPortalConnecte(tenantId: string): Promise<boolean>;
  /** Ce que le client a branché entre Messaging Me et HubSpot (lot 1bis, `lireChoixHubspot`), rendu par `GET /settings`. */
  choixHubspot(tenantId: string): Promise<ChoixHubspot>;
  /** Les requêtes de connecteur de l'espace (Tools > Connecteurs API), réduites à ce que l'écran affiche. */
  listerRequetesConnecteur(tenantId: string): Promise<Array<{ id: string; label: string }>>;
  /**
   * L'option « le plus ancien laisse sa place » (lot 2 du 2026-11-24) : sa valeur, son écriture, et l'offre de l'espace,
   * relue SANS cache (un Business tout juste posé coche la case). Le Business et l'Entreprise seulement.
   */
  remplacement: {
    lire(tenantId: string): Promise<boolean>;
    ecrire(tenantId: string, actif: boolean): Promise<void>;
    offreDe(tenantId: string): Promise<Offre>;
  };
  /**
   * La règle « effacer les contacts sans message depuis X jours » (2026-12-07) : X (`null` = éteinte), son écriture, la
   * conservation des conversations de l'espace qui la borne (`0` = jamais), et combien de contacts partiraient avec un X
   * donné. L'offre se lit par `remplacement.offreDe` : les mêmes offres, relues sans cache.
   */
  inactifs: {
    lire(tenantId: string): Promise<number | null>;
    ecrire(tenantId: string, jours: number | null): Promise<void>;
    conservation(tenantId: string): Promise<number>;
    compter(tenantId: string, jours: number): Promise<number>;
  };
  agents: {
    /**
     * Les agents de l'espace et la phrase que chacun dit. Le régime dit quand on annonce, pas ce qu'on
     * annonce, qui reste propre à chaque agent : un écran de conformité qui cacherait le texte promettrait
     * une vérification qu'il ne permet pas de faire.
     */
    listerPourConformite(tenantId: string): Promise<Array<{ id: string; label: string; status: string; mentionIa: string }>>;
  };
}

/**
 * La borne haute de la reprise automatique : au-delà de 7 jours, c'est un abandon qui n'apparaîtrait nulle part, et la
 * promesse « le client finit toujours par avoir une réponse » serait cassée en silence.
 */
export const MAX_REPRISE_S = 7 * 24 * 3600;

/*
 * LES CORPS DES RÉGLAGES, LUS PAR LEUR SCHÉMA (B10, livraison 8c-1). Chaque route d'écriture ci-dessous lisait son corps
 * sans schéma ; elle applique désormais le sien, exporté pour la parité des champs (`tests/parite/champs.ts`), qui le
 * compare à l'outil MCP du même réglage. 🔴 Chaque schéma accepte ce que la lecture d'avant acceptait, et rien d'autre :
 * un corps qui n'est pas un objet se lit comme un objet vide (`objetOuNull`), une clé inconnue est ignorée, et un refus
 * garde son statut et sa phrase. Quand une fonction partagée avec l'outil dit la phrase (`reglerMentionIa`,
 * `reglerModeTransfert`, `reglerReprise`, `normalizeBusinessHours`), la route lui passe la valeur lue, ou rien quand le
 * schéma refuse : elle refuse alors comme avant.
 */

/** `PATCH .../settings/mention-ia` : la fréquence, une valeur fermée (`set_ai_disclosure` la prend sous `frequency`). */
export const corpsMentionIa = z.object({ frequence: z.enum(FREQUENCES_MENTION_IA) });

/** `PATCH .../settings/transfert-agent` : la promesse de l'équipe, pour tous les agents (`set_transfer_mode`). */
export const corpsModeTransfert = z.object({ mode: z.enum(MODES_TRANSFERT) });

/**
 * `PATCH .../settings/poussee-optout` : l'appel de connecteur prévenu à chaque désabonnement, sans ses blancs, ou `null`
 * qui débranche. Son existence dans l'espace se vérifie ensuite (`appelDeLEspace`).
 */
export const corpsPousseeOptout = z.object({ requestId: z.string().trim().min(1).nullable() });

/** `PATCH .../settings/agents-peuvent-prendre` : un booléen, rien d'autre (`update_inbox_settings`, `agents_can_take`). */
export const corpsAgentsPeuventPrendre = z.object({ actif: z.boolean() });

/**
 * `PATCH .../settings/control-handback` : la durée du gel, un entier de secondes jusqu'à 7 jours ; `null` remet le
 * défaut du serveur, `0` supprime la reprise automatique (`update_inbox_settings`, `handback_seconds`).
 */
export const corpsReprise = z.object({ seconds: z.number().int().min(0).max(MAX_REPRISE_S).nullable() });

/** Quand l'agent de Meta passe la main à l'équipe : la route et son outil (`set_meta_agent_hand_off_mode`) lisent ces valeurs. */
export const MODES_PASSAGE_MBA = ['always', 'business_hours', 'never'] as const satisfies readonly MbaHandoffMode[];

/** `PATCH .../settings/mba-handoff` : le mode, rien d'autre (`set_meta_agent_hand_off_mode`, lot 7 du CSM, livraison 7.4). */
export const corpsModePassage = z.object({ mode: z.enum(MODES_PASSAGE_MBA) });

/** Une heure d'ouverture, lue comme `normalizeBusinessHours` la lit : sa forme texte (`String`), au format HH:MM. */
const heureDOuverture = z.coerce.string().regex(HHMM);
/**
 * Un jour, selon la règle de `normalizeBusinessHours` : fermé (`closed` à true, ses heures ignorées : la console garde
 * celles d'avant quand on coche « fermé », ou les envoie vides après un rechargement), ou ouvert, quelle que soit l'autre
 * valeur de `closed`, sur une plage dont la fin suit le début.
 */
const jourDOuverture = z.union([
  z.object({ closed: z.boolean().refine((ferme) => ferme) }),
  z.object({ closed: z.unknown().optional(), open: heureDOuverture, close: heureDOuverture }).refine((j) => j.close > j.open),
]);
/** `PATCH .../settings/business-hours` : les sept jours, de « 0 » (dimanche) à « 6 » (`set_business_hours`, `hours`). */
export const corpsHeuresOuverture = z.object({
  businessHours: z.object({
    0: jourDOuverture, 1: jourDOuverture, 2: jourDOuverture, 3: jourDOuverture, 4: jourDOuverture, 5: jourDOuverture, 6: jourDOuverture,
  }),
});

/**
 * Règle la durée du gel d'une conversation après qu'un opérateur a pris la main : `null` remet le défaut du serveur, `0`
 * supprime la reprise automatique (la conversation reste à l'humain jusqu'à ce qu'il la rende). Partagée par
 * `PATCH .../settings/control-handback` et l'outil `update_inbox_settings` (B10, livraison 2a).
 */
export async function reglerReprise(
  reglages: Pick<ReglagesDep, 'setControlHandbackSeconds'>, tenant: string, raw: unknown,
): Promise<{ ok: true; valeur: number | null } | { ok: false; erreur: string }> {
  if (raw === null) {
    await reglages.setControlHandbackSeconds(tenant, null);
    return { ok: true, valeur: null };
  }
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0 || raw > MAX_REPRISE_S) {
    return { ok: false, erreur: `seconds invalide (entier 0..${MAX_REPRISE_S}, ou null pour le défaut)` };
  }
  await reglages.setControlHandbackSeconds(tenant, raw);
  return { ok: true, valeur: raw };
}

/**
 * Lire la mention d'IA de l'espace et ce que chaque agent dit (la route `GET .../settings/mention-ia` et
 * `get_ai_disclosure`, B10 livraison 3a). `null` en base = rien n'a été réglé : le défaut effectif, celui que le runtime
 * appliquera, jamais une case vide.
 */
export async function lireMentionIa(
  deps: { reglages: Pick<ReglagesDep, 'get'>; agents: { listerPourConformite(tenantId: string): Promise<Array<{ id: string; label: string; status: string; mentionIa: string }>> } },
  tenant: string,
): Promise<{ frequence: FrequenceMentionIa; reglee: boolean; agents: Array<{ id: string; label: string; status: string; mentionIa: string }> }> {
  const [{ mentionIaFrequence }, agents] = await Promise.all([deps.reglages.get(tenant), deps.agents.listerPourConformite(tenant)]);
  return { frequence: mentionIaFrequence ?? 'session', reglee: mentionIaFrequence !== null, agents };
}

/**
 * Régler la fréquence à laquelle les agents IA se déclarent comme tels : une des valeurs fermées, et la trace
 * `ia.mention_reglee` quand elle change (au nom de qui règle). Partagée par `PATCH .../settings/mention-ia` et l'outil
 * `set_ai_disclosure` (B10, livraison 3a). `jamais` est un choix explicite du client, jamais un défaut posé en silence ;
 * pas de retour à « non réglé », qui ferait retomber le client sur un défaut qu'il n'a pas choisi.
 */
export async function reglerMentionIa(
  deps: { reglages: Pick<ReglagesDep, 'get' | 'setMentionIaFrequence'>; audit?: AuditSink },
  tenant: string, brut: unknown, auteur: Parameters<ReturnType<typeof makeJournal>>[1],
): Promise<Issue<{ frequence: FrequenceMentionIa }>> {
  if (!estFrequenceMention(brut)) return refus(400, `frequence requise (${FREQUENCES_MENTION_IA.join(' | ')})`);
  // La valeur d'avant, pour la trace seulement : sa lecture en échec ne bloque pas le réglage, elle saute la trace.
  const avant = await deps.reglages.get(tenant).then((r) => r.mentionIaFrequence, () => undefined);
  await deps.reglages.setMentionIaFrequence(tenant, brut);
  if (avant !== undefined && avant !== brut) {
    // `null` = rien n'était réglé (le défaut s'appliquait).
    await makeJournal(deps.audit)(tenant, auteur, 'ia.mention_reglee', { kind: 'tenant', id: tenant }, { frequence: brut, frequenceAvant: avant });
  }
  return { ok: true, valeur: { frequence: brut } };
}

/**
 * L'appel de connecteur de CET espace, ou `null` : 🔴 jamais accepté sur sa seule forme, un identifiant pris ailleurs ferait
 * partir la poussée des désabonnements chez un autre client, et la clé étrangère ignore l'espace. Partagée par
 * `PATCH .../settings/poussee-optout` et le oui de `set_optout_push` (B10, livraison 1c) : une seule règle.
 */
export async function appelDeLEspace(
  source: { lister(tenantId: string): Promise<Array<{ id: string; label: string }>> }, tenant: string, id: string,
): Promise<{ id: string; label: string } | null> {
  return (await source.lister(tenant)).find((r) => r.id === id) ?? null;
}

/**
 * Réglages tenant.
 * 🔴 Tout le module est monté avec la garde d'administration (`g.admin`, `src/server.ts`), lectures
 * comprises ; le paramètre s'appelle `garde`. Exceptions, toutes nommées ici : `GET /settings/mention-ia` et
 * `GET /settings/transfert-agent`, lectures ouvertes à l'encadrement (`gardeEncadrement`), et une seule
 * écriture ouverte à l'encadrement, `/settings/agents-peuvent-prendre` (un réglage d'équipe, pas une
 * décision de la marque).
 */
export function registerSettings(
  app: FastifyInstance,
  deps: SettingsRouteDeps,
  garde: Guard,
  /** La garde de l'encadrement (`admin` + `manager`), pour les exceptions nommées ci-dessus. */
  gardeEncadrement: Guard,
): void {
  const opts = { preHandler: garde };
  const optsEncadrement = { preHandler: gardeEncadrement };

  app.get('/tenants/:tenantId/settings', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const settings = await deps.reglages.get(tenant);
    const rcsEnabled = await deps.rcs.hasAgent(tenant);
    // Une panne de lecture vaut « pas relié » ici seulement : c'est un drapeau d'affichage, l'écran ne doit
    // pas tomber pour lui. L'extinction de l'interrupteur, elle, refuse (plus bas). Un connecteur qui se réveille
    // n'est ni relié ni délié : le drapeau reste absent, et `hubspotReveil` le dit à l'écran, qui relit.
    let hubspotReveil = false;
    const hubspotPortalConnecte = await deps.hubspotPortalConnecte(tenant).catch((err: unknown) => {
      if (!(err instanceof ConnecteurEnReveil)) return false;
      hubspotReveil = true;
      return undefined;
    });
    const choix = await deps.choixHubspot(tenant);
    return reply.code(200).send({
      ...settings, rcsEnabled, hubspotPortalConnecte, ...(hubspotReveil ? { hubspotReveil: true } : {}),
      // Lot 1bis : le choix des fonctions HubSpot (l'écran Tools > Intégrations > HubSpot et son étape de choix).
      hubspotAnalyse: choix.analyse,
      hubspotPassage: choix.passage,
      hubspotInjoignable: choix.injoignable,
      hubspotReponse: choix.reponse,
      hubspotModeles: choix.modeles,
      hubspotWorkflows: choix.workflows,
      hubspotAutomations: choix.automations,
      // Le désabonnement WhatsApp vers HubSpot (0292) : sa présence dit à la console que l'API le connaît.
      hubspotStop: choix.stop,
      hubspotChoixValideLe: choix.valideLe ? choix.valideLe.toISOString() : null,
    });
  });

  app.put('/tenants/:tenantId/settings', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const mbaEnabled = (req.body as { mbaEnabled?: unknown } | null)?.mbaEnabled;
    if (typeof mbaEnabled !== 'boolean') return reply.code(400).send({ error: 'mbaEnabled (booléen) requis' });
    await deps.reglages.setMbaEnabled(tenant, mbaEnabled);
    return reply.code(200).send({ mbaEnabled });
  });

  // Toggle « Campagnes via données HubSpot » (admin). Route dédiée : le PUT ci-dessus exige mbaEnabled.
  // OFF -> aucun appel au connecteur ; ON -> le client devra re-consentir crm.lists.read.
  app.patch('/tenants/:tenantId/settings/hubspot-lists', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const enabled = (req.body as { enabled?: unknown } | null)?.enabled;
    if (typeof enabled !== 'boolean') return reply.code(400).send({ error: 'enabled (booléen) requis' });
    await deps.reglages.setHubspotListsEnabled(tenant, enabled);
    return reply.code(200).send({ hubspotListsEnabled: enabled });
  });

  /**
   * L'interrupteur HubSpot de l'espace (Tools > Intégrations), admin. Sa lecture voyage avec
   * `GET /settings` (`hubspotActif`). Allumer n'est jamais refusé.
   * 🔴 Éteindre est refusé (409) tant qu'un portail est relié : les analyses continuent de partir vers lui,
   * un interrupteur éteint mentirait. Le client délie d'abord (« Déconnexion complète »). 409 et non 5xx,
   * dont Cloudflare remplace le corps.
   * Une lecture en échec refuse aussi l'extinction, en 503 (une vérification à retenter, pas un état à
   * corriger), jamais « pas relié » ; si le corps est remplacé en route, l'écran dit quand même de
   * réessayer (`messageDErreur`, `web/lib/http.ts`), et rien n'a été écrit.
   */
  app.patch('/tenants/:tenantId/settings/hubspot-actif', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const actif = (req.body as { actif?: unknown } | null)?.actif;
    // Un booléen, rien d'autre : une valeur bancale ne doit pas se lire « allumé » ni « éteint » par accident.
    if (typeof actif !== 'boolean') return reply.code(400).send({ error: 'actif (booléen) requis' });
    if (!actif) {
      let relie: boolean;
      try {
        relie = await deps.hubspotPortalConnecte(tenant);
      } catch {
        return reply.code(503).send({
          error: 'Impossible de vérifier pour l’instant si un portail HubSpot est relié à cet espace : HubSpot n’a pas été éteint. Réessayez dans un instant.',
        });
      }
      if (relie) {
        return reply.code(409).send({
          error: 'Un portail HubSpot est relié à cet espace : faites d’abord la « Déconnexion complète » depuis l’Accueil, puis éteignez HubSpot.',
        });
      }
    }
    await deps.reglages.setHubspotActif(tenant, actif);
    return reply.code(200).send({ hubspotActif: actif });
  });

  /**
   * Le connecteur prévenu à chaque désabonnement : lecture, admin seulement (alors que `mention-ia` est
   * ouverte à l'encadrement). Brancher un connecteur, c'est décider que des données de contact partent chez
   * un tiers : un manager consulte, il ne décide pas. L'écran n'affiche ce bloc qu'aux administrateurs.
   */
  app.get('/tenants/:tenantId/settings/poussee-optout', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { optoutRequestId } = await deps.reglages.get(tenant);
    return reply.code(200).send({ requestId: optoutRequestId, requetes: await deps.listerRequetesConnecteur(tenant) });
  });

  /**
   * Le connecteur prévenu à chaque désabonnement : écriture, admin seulement, comme la déclaration du
   * connecteur (c'est décider d'envoyer des données de contact à un système tiers).
   * 🔴 L'identifiant est vérifié contre les requêtes de cet espace, jamais accepté sur sa seule forme : un
   * uuid pris ailleurs ferait partir la poussée chez un autre client, et la clé étrangère ignore le tenant.
   */
  app.patch('/tenants/:tenantId/settings/poussee-optout', opts, async (req, reply) => {
    const lister = { lister: (t: string) => deps.listerRequetesConnecteur(t) };
    const tenant = espaceVerifie(req);
    const lu = corpsPousseeOptout.safeParse(objetOuNull(req.body) ?? {});
    if (!lu.success) return reply.code(400).send({ error: 'requestId (identifiant de requête, ou null) requis' });
    const { requestId } = lu.data;
    if (requestId === null) {
      await deps.reglages.setOptoutRequestId(tenant, null);
      return reply.code(200).send({ requestId: null });
    }
    if ((await appelDeLEspace(lister, tenant, requestId)) === null) {
      // 400 et non 500 : Cloudflare remplace le corps des 5xx, et c'est un message destiné à l'utilisateur.
      return reply.code(400).send({ error: 'cette requête n’existe pas dans cet espace' });
    }
    await deps.reglages.setOptoutRequestId(tenant, requestId);
    return reply.code(200).send({ requestId });
  });

  /**
   * « L'IA se déclare comme telle » : lecture de la politique de l'espace et de ce que chaque agent dit.
   * Une politique par espace : l'AI Act (article 50) fait peser l'obligation sur la marque déployante, et
   * trois agents ne sont pas trois marques. Le Meta Business Agent n'est pas dans la liste : Meta écrit déjà
   * « IA » sous ses messages, et l'écran le dit.
   */
  app.get('/tenants/:tenantId/settings/mention-ia', optsEncadrement, async (req, reply) => {
    return reply.code(200).send(await lireMentionIa(deps, espaceVerifie(req)));
  });

  /**
   * ...et son écriture, admin seulement. `jamais` est un choix explicite du client, jamais un défaut posé
   * en silence : l'obligation ne joue que si l'IA n'est pas évidente du contexte, et c'est à la marque de
   * trancher. Pas de retour à « non réglé » : il ferait retomber le client sur un défaut qu'il n'a pas choisi.
   */
  app.patch('/tenants/:tenantId/settings/mention-ia', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const lu = corpsMentionIa.safeParse(objetOuNull(req.body) ?? {});
    const r = await reglerMentionIa(deps, tenant, lu.data?.frequence, req);
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    return reply.code(200).send(r.valeur);
  });

  /**
   * Quand l'équipe est joignable, pour les agents IA. Mêmes trois valeurs que `mba_handoff_mode` pour
   * l'agent de Meta, les deux cohabitant sur l'écran. Ce réglage ne décide pas si on transfère (la
   * conversation arrive dans « À traiter » dans tous les cas), mais ce que l'agent a le droit de promettre.
   */
  app.get('/tenants/:tenantId/settings/transfert-agent', optsEncadrement, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { agentTransfertMode } = await deps.reglages.get(tenant);
    return reply.code(200).send({
      // Le défaut effectif, celui que le runtime appliquera, jamais une case vide (même raison que sa voisine).
      mode: agentTransfertMode ?? MODE_TRANSFERT_DEFAUT,
      reglee: agentTransfertMode !== null,
    });
  });

  /**
   * ...et son écriture, admin seulement, comme tout ce qui change ce qu'un robot dit à de vrais contacts. Depuis 0330 elle
   * vaut pour TOUS les agents : elle efface le choix propre de chacun (`setAgentTransfertMode`). La console ne l'appelle
   * plus (le choix se fait par agent, sur l'outil « Passer la main ») ; elle reste pour un onglet ancien.
   */
  app.patch('/tenants/:tenantId/settings/transfert-agent', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    // `reglerModeTransfert`, que l'outil MCP `set_transfer_mode` appelle aussi.
    const lu = corpsModeTransfert.safeParse(objetOuNull(req.body) ?? {});
    const r = await reglerModeTransfert(deps.reglages, tenant, lu.data?.mode);
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    return reply.code(200).send({ mode: r.valeur });
  });

  /**
   * Les agents peuvent-ils prendre une conversation du pot commun ? Lecture et écriture ouvertes à
   * l'encadrement, seule écriture du module qui l'est : un manager distribue déjà le travail de son équipe.
   * Prendre, jamais réaffecter : activé, ce réglage laisse un agent s'affecter une conversation que personne
   * n'a, et rien d'autre (`peutPrendre`, `src/inbox/assignment.ts`).
   */
  app.get('/tenants/:tenantId/settings/agents-peuvent-prendre', optsEncadrement, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { agentsPeuventPrendre } = await deps.reglages.get(tenant);
    return reply.code(200).send({ actif: agentsPeuventPrendre });
  });

  /**
   * « LE PLUS ANCIEN LAISSE SA PLACE » (décision de Julien du 2026-11-24, lot 2) : espace plein, chaque nouveau contact fait
   * purger le plus ancien, irréversiblement (`PgContactStore.faireDeLaPlace`). Un administrateur, le Business et
   * l'Entreprise seulement ; décocher reste toujours possible. `possible` dit à l'écran s'il peut proposer la case.
   */
  app.get('/tenants/:tenantId/settings/contacts-remplacer-anciens', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const [actif, offre] = await Promise.all([deps.remplacement.lire(tenant), deps.remplacement.offreDe(tenant)]);
    return reply.code(200).send({ actif, possible: offreRemplaceLesAnciens(offre) });
  });

  app.patch('/tenants/:tenantId/settings/contacts-remplacer-anciens', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const actif = (req.body as { actif?: unknown } | null)?.actif;
    if (typeof actif !== 'boolean') return reply.code(400).send({ error: 'actif (booléen) requis' });
    if (actif && !offreRemplaceLesAnciens(await deps.remplacement.offreDe(tenant))) {
      return reply.code(409).send({
        error: 'Le remplacement des contacts les plus anciens est réservé aux offres Business et Entreprise.', code: 'offre_business_requise',
      });
    }
    const avant = await deps.remplacement.lire(tenant);
    await deps.remplacement.ecrire(tenant, actif);
    if (avant !== actif) {
      await makeJournal(deps.audit)(tenant, req, 'settings.contacts_remplacer_anciens', { kind: 'tenant', id: tenant }, { actif, actifAvant: avant });
    }
    return reply.code(200).send({ actif });
  });

  /**
   * « EFFACER LES CONTACTS SANS MESSAGE DEPUIS X JOURS » (décision de Julien du 2026-12-07) : le balayage horaire du worker
   * efface chaque contact dont aucune conversation n'a de message depuis X jours, irréversiblement
   * (`src/crm/contacts-inactifs.ts`). Un administrateur, le Business et l'Entreprise seulement ; éteindre reste toujours
   * possible. X va de 1 à la conservation des conversations de l'espace (`joursInactifsMax`). `?jours=N` ajoute
   * `aEffacer`, le nombre de contacts qui partiraient au passage suivant : la confirmation l'annonce.
   */
  app.get('/tenants/:tenantId/settings/contacts-inactifs', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const [jours, offre, conservation] = await Promise.all([
      deps.inactifs.lire(tenant), deps.remplacement.offreDe(tenant), deps.inactifs.conservation(tenant),
    ]);
    const max = joursInactifsMax(conservation);
    const corps = { jours, possible: offreRemplaceLesAnciens(offre), max };
    const demande = (req.query as { jours?: unknown } | undefined)?.jours;
    if (demande === undefined) return reply.code(200).send(corps);
    const n = typeof demande === 'string' && /^[0-9]{1,4}$/.test(demande) ? Number(demande) : NaN;
    if (!(n >= 1 && n <= max)) return reply.code(400).send({ error: `jours : un nombre entier de 1 à ${max}`, code: 'jours_hors_bornes', max });
    return reply.code(200).send({ ...corps, aEffacer: await deps.inactifs.compter(tenant, n) });
  });

  app.patch('/tenants/:tenantId/settings/contacts-inactifs', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const jours = (req.body as { jours?: unknown } | null)?.jours;
    if (jours !== null && !(typeof jours === 'number' && Number.isInteger(jours))) {
      return reply.code(400).send({ error: 'jours (nombre entier, ou null pour éteindre) requis' });
    }
    if (jours !== null) {
      if (!offreRemplaceLesAnciens(await deps.remplacement.offreDe(tenant))) {
        return reply.code(409).send({
          error: 'L’effacement des contacts sans message est réservé aux offres Business et Entreprise.', code: 'offre_business_requise',
        });
      }
      const max = joursInactifsMax(await deps.inactifs.conservation(tenant));
      if (jours < 1 || jours > max) return reply.code(400).send({ error: `jours : un nombre entier de 1 à ${max}`, code: 'jours_hors_bornes', max });
    }
    const avant = await deps.inactifs.lire(tenant);
    await deps.inactifs.ecrire(tenant, jours);
    if (avant !== jours) {
      await makeJournal(deps.audit)(tenant, req, 'settings.contacts_inactifs', { kind: 'tenant', id: tenant }, { jours, joursAvant: avant });
    }
    return reply.code(200).send({ jours });
  });

  app.patch('/tenants/:tenantId/settings/agents-peuvent-prendre', optsEncadrement, async (req, reply) => {
    const tenant = espaceVerifie(req);
    // Un booléen, rien d'autre : une valeur bancale ne doit pas se lire « activé » par accident.
    const lu = corpsAgentsPeuventPrendre.safeParse(objetOuNull(req.body) ?? {});
    if (!lu.success) return reply.code(400).send({ error: 'actif (booléen) requis' });
    await deps.reglages.setAgentsPeuventPrendre(tenant, lu.data.actif);
    return reply.code(200).send({ actif: lu.data.actif });
  });

  // Pas de route `settings/auto-retry` : la relance obéit à la case de chaque campagne. `auto_retry_enabled`
  // reste lu pour les campagnes d'avant et ne s'écrit plus.

  /**
   * Durée du gel d'une conversation après qu'un opérateur a pris la main : ni le scénario ni l'agent de
   * Meta n'écrivent au client. `null` remet le défaut du serveur ; `0` supprime la reprise automatique (la
   * conversation reste à l'humain jusqu'à ce qu'il la rende).
   * Borne haute à 7 jours : au-delà, c'est un abandon qui n'apparaîtrait nulle part, et la promesse « le
   * client finit toujours par avoir une réponse » serait cassée en silence.
   */
  app.patch('/tenants/:tenantId/settings/control-handback', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const lu = corpsReprise.safeParse(objetOuNull(req.body) ?? {});
    const r = await reglerReprise(deps.reglages, tenant, lu.data?.seconds);
    return r.ok ? reply.code(200).send({ controlHandbackSeconds: r.valeur }) : reply.code(400).send({ error: r.erreur });
  });

  /**
   * Quand l'agent de Meta passe-t-il la main à un humain ? (admin, route dédiée comme ses voisines)
   * Le choix est enregistré en base d'abord : c'est la source de vérité, et le balayage s'en sert pour faire
   * varier `business_hours` au fil de la journée. L'écriture chez Meta suit en best-effort, pour que le
   * réglage soit vrai tout de suite ; un échec côté Meta ne fait pas échouer l'enregistrement, le balayage
   * rattrapera. `enabled` ne décide pas si l'agent transfère (il décide seul), mais s'il lâche le fil
   * ensuite : « jamais » laisse l'agent garder la conversation.
   */
  app.patch('/tenants/:tenantId/settings/mba-handoff', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const lu = corpsModePassage.safeParse(objetOuNull(req.body) ?? {});
    if (!lu.success) return reply.code(400).send({ error: "mode invalide ('always' | 'business_hours' | 'never')" });
    const { mode } = lu.data;
    const resultat = await deps.reglerMbaHandoff(tenant, mode);
    return reply.code(200).send({ mbaHandoffMode: mode, appliqueChezMeta: resultat.appliqueChezMeta });
  });


  // Fuseau horaire du tenant (admin-only). Base de NOW / weekday / heures d'ouverture du node condition.
  app.patch('/tenants/:tenantId/settings/timezone', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const tz = (req.body as { timezone?: unknown } | null)?.timezone;
    if (!isValidTimeZone(tz)) return reply.code(400).send({ error: 'timezone IANA invalide (ex. Europe/Paris)' });
    await deps.reglages.setTimezone(tenant, tz);
    return reply.code(200).send({ timezone: tz });
  });

  // Heures d'ouverture par jour (admin-only). Corps { '0'..'6': { closed, open 'HH:MM', close 'HH:MM' } }.
  app.patch('/tenants/:tenantId/settings/business-hours', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const lu = corpsHeuresOuverture.safeParse(objetOuNull(req.body) ?? {});
    // La forme rangée, celle que la route rend et écrit : un jour fermé y perd ses heures.
    const hours = normalizeBusinessHours(lu.data?.businessHours);
    if (hours === null) return reply.code(400).send({ error: 'businessHours invalide (7 jours, HH:MM, close > open)' });
    await deps.reglages.setBusinessHours(tenant, hours);
    return reply.code(200).send({ businessHours: hours });
  });
}
