import { z } from 'zod';
import { rcsOutboundSchema } from '../rcs/schema';
import type { CreateCampaignInput } from '../campaign/store.pg';
import { refusDePlafond } from '../campaign/plafond';
import { scanOpening } from '../workflow/engine';
import { ouvertureFigee, type OuvertureFigee } from '../workflow/ouverture-api';
import { donneesDEvenementLues } from '../workflow/evenement';
import type { WorkflowGraph } from '../workflow/graph';
import { nonEmpty, estUuid } from './scope';
import {
  normaliserChaine, problemeDeChaine, problemeDeRepondeur, RANG_INITIAL, REPONDEURS_ETAGE, type EtageEntrant, type RepondeurEtage,
} from '../campaign/etages';
import { parseBulkTarget } from './contacts';
import type { BulkTarget } from '../crm/contact-store.pg';
import { STATUT_REFUS_OFFRE, corpsRefusFonction } from '../offres/refus';
import type { SourceOffres } from '../offres/offre.pg';
import type { AgentStore } from '../agent/agent-store';
import { sourceDeVariable } from '../templates/corps';
import { objetOuNull } from '../webhooks/json';

/** Lectures requises pour préparer une campagne, toutes scopées à l'espace. Aucune écriture. */
export interface PreparationCampagneDeps {
  repo: { phoneNumberBelongsToTenant(phoneNumberId: string, tenantId: string): Promise<boolean> };
  contacts: { contactIdsForTarget(tenantId: string, target: BulkTarget, limite?: number): Promise<string[]> };
  identifiantsDeTousLesContacts(tenantId: string, limite: number): Promise<string[]>;
  plafondDestinataires: number;
  rcs: { belongsToTenant(agentId: string, tenantId: string): Promise<boolean> };
  emailTemplateBelongsToTenant(templateId: string, tenantId: string): Promise<boolean>;
  webhookUsableByTenant(webhookId: string, tenantId: string): Promise<boolean>;
  getWorkflowGraph(workflowId: string, tenantId: string): Promise<WorkflowGraph | null>;
  offres: Pick<SourceOffres, 'offreDe'>;
  /**
   * Les agents IA, pour l'agent qu'un étage désigne comme répondeur (migration 0263) : le magasin entier
   * (`PgAgentStore`), dont `byId` est scopée `tenant_id = $1`. 🔴 La clé étrangère de 0263 ne scope pas l'espace : sans
   * cette lecture, un identifiant recopié d'un autre espace serait accepté, et son agent répondrait aux clients de
   * celui-ci.
   */
  agents: Pick<AgentStore, 'byId'>;
}

/**
 * L'agent désigné est-il un agent ACTIF de CET espace ? Par la lecture scopée du magasin, l'espace de la requête en
 * premier argument. Actif : un brouillon n'a été relu par personne, et un agent désactivé ne répond plus (le démarreur le
 * refuserait à chaque réponse, et l'équipe recevrait tout sans que la campagne l'ait dit).
 */
async function agentActifDeLEspace(deps: PreparationCampagneDeps, tenantId: string, agentId: string): Promise<boolean> {
  return (await deps.agents.byId(tenantId, agentId))?.status === 'active';
}

export type PreparationCampagne =
  | { ok: true; input: CreateCampaignInput }
  | { ok: false; status: number; body: { error: string } | ReturnType<typeof corpsRefusFonction> };

function refuser(status: number, body: { error: string } | ReturnType<typeof corpsRefusFonction>): PreparationCampagne {
  return { ok: false, status, body };
}

/**
 * Un texte non blanc, gardé tel quel : `min(1)` le dit au schéma JSON, le `refine` refuse un texte fait de blancs. Une
 * instance par champ, comme pour chaque schéma de champ ci-dessous : un champ se lit par le sien, et par lui seul.
 */
const texteNonBlanc = () => z.string().min(1).refine(nonEmpty);

/**
 * Un texte que la route ne lit que selon la campagne (son canal, sa nature, l'agent d'un étage RCS) et qu'elle ignore
 * ailleurs : une autre forme y compte pour absente, comme avant. Sa règle (non vide, de l'espace) se juge à sa place.
 */
const texteSelonLaCampagne = () => z.string().optional().catch(undefined);

/**
 * Les variables du modèle (`paramMapping`), la règle de `validateParamMapping` : une entrée par variable, ses positions
 * 1..N chacune une fois, des sources bien formées, un repli en texte. `null` ou absent : aucune.
 */
const variablesDuModele = z.array(z.object({
  position: z.number().int(),
  source: sourceDeVariable,
  fallback: z.string().optional(),
})).refine((v) => v.map((p) => p.position).sort((x, y) => x - y).every((p, i) => p === i + 1));

/**
 * Les répartitions des réponses dans l'équipe (`campaigns.assignation`), celles de l'assistant de la console : la route
 * les juge par elles, et `prepare_campaign` les annonce telles quelles (B10, livraison 9b), jamais recopiées.
 */
export const ASSIGNATIONS = ['personne', 'tour_de_role'] as const;

/** La cible par intention (filtres et exclusions, ou identifiants), lue par `parseBulkTarget` : toute autre forme est refusée. */
const cibleDeContacts = z.unknown().transform((v, ctx) => {
  const cible = parseBulkTarget(v);
  if (cible === null) {
    ctx.addIssue({ code: 'custom', message: 'contactTarget invalide' });
    return z.NEVER;
  }
  return cible;
});

/**
 * 🔴 LE CORPS DE `POST /campaigns`, ET DE `prepare_campaign` QUI PASSE PAR ICI (CSM, B10, livraison 8c-4), que la parité
 * des champs compare à l'outil (`tests/parite/champs.ts`). `preparerCampagne` le lit champ par champ, et chaque refus
 * tombe à sa place d'avant, entre les lectures de l'espace qui s'intercalent (l'agent RCS, le scénario, le webhook, la
 * cible, le numéro) : l'ordre, le statut et la phrase de chaque refus sont ceux d'avant. Les tolérances aussi : `null`
 * vaut absent pour le canal, le débit, les variables, la répartition, le devenir et le répondeur ; un champ que la
 * campagne ne lit pas (l'agent et le message RCS d'une campagne WhatsApp, le modèle d'une campagne de scénario) accepte
 * toute forme ; `businessHoursOnly` ne vaut que `true`, et `reessayer` ou `rattrapageHorsHoraires` donnés d'une autre
 * forme valent `false`. Les règles qui lient deux champs restent à leur place : le canal du premier étage et la forme
 * de chaque étage (`problemeDeChaine`), le répondeur (`problemeDeRepondeur`), la personne d'une répartition.
 */
export const corpsCampagne = z.object({
  category: z.enum(['marketing', 'utility']),
  channel: z.enum(['whatsapp', 'rcs']).nullish(),
  rcsAgentId: texteSelonLaCampagne(),
  rcsMessage: rcsOutboundSchema.optional().catch(undefined),
  ratePerMinute: z.number().int().min(1).max(80).nullish(),
  phoneNumberId: texteSelonLaCampagne(),
  name: texteNonBlanc(),
  workflowId: texteSelonLaCampagne(),
  templateName: texteSelonLaCampagne(),
  templateLanguage: texteSelonLaCampagne(),
  webhookId: texteSelonLaCampagne(),
  contactIds: z.array(texteNonBlanc()).min(1).optional(),
  contactTarget: cibleDeContacts.optional(),
  paramMapping: variablesDuModele.nullish(),
  chaine: z.array(z.unknown()).optional(),
  assignation: z.enum(ASSIGNATIONS).nullish(),
  assignationUserId: z.string().refine(estUuid).optional().catch(undefined),
  devenir: z.enum(['mba', 'inbox']).nullish(),
  repondeur: z.enum(REPONDEURS_ETAGE as readonly [RepondeurEtage, ...RepondeurEtage[]]).nullish(),
  repondeurAgentId: z.string().refine(estUuid).nullish(),
  businessHoursOnly: z.boolean().optional().catch(undefined),
  reessayer: z.boolean().optional().catch(false),
  rattrapageHorsHoraires: z.boolean().optional().catch(false),
});

type ChampsLus<S extends Record<string, z.ZodType>> = { [K in keyof S]: z.ZodSafeParseResult<z.output<S[K]>> };

/**
 * Chaque champ du schéma, lu par son schéma depuis le corps : un champ du corps hors du schéma n'est jamais lu. 🔴
 * PARESSEUSE (relecture de la 8c-4) : un champ se lit à sa première lecture, une seule fois (son `safeParse` mémorisé),
 * donc à sa place dans l'ordre des refus. Lus tous au départ, la cible, dont la lecture peut lever (`parseBulkTarget` : un
 * filtre inconnu en 400, un identifiant illisible en 500), passait devant chaque refus et chaque lecture de l'espace qui la
 * précédaient.
 */
function lireChampParChamp<S extends Record<string, z.ZodType>>(schema: z.ZodObject<S>, corps: Record<string, unknown>): ChampsLus<S> {
  const lu = {} as ChampsLus<S>;
  for (const [cle, s] of Object.entries(schema.shape)) {
    let r: unknown;
    Object.defineProperty(lu, cle, { enumerable: true, get: () => (r ??= s.safeParse(corps[cle])) });
  }
  return lu;
}

/**
 * Une liste de destinataires non vide, quelle que soit la forme de ses identifiants : la garde du webhook la juge avant
 * leur forme. Refusée par le schéma, elle l'est sur un identifiant (un chemin sous la liste) ou sur la liste elle-même.
 */
function listeNonVide(lu: z.ZodSafeParseResult<string[] | undefined>): boolean {
  return lu.success ? (lu.data?.length ?? 0) > 0 : lu.error.issues.some((i) => i.path.length > 0);
}

/**
 * Ce qu'un champ refusé devient pour une règle partagée qui dit la phrase (`problemeDeRepondeur`) : une valeur qu'elle
 * refuse, hors de `REPONDEURS_ETAGE` et qui n'est pas un uuid. Une chaîne, jamais un `Symbol` (relecture de la 8c-4) : une
 * phrase qui citerait la valeur l'écrirait, là où un `Symbol` ferait lever son gabarit (500).
 */
const REFUSEE = '(refusée par le schéma)';
const valeurLue = <T>(lu: z.ZodSafeParseResult<T>): T | typeof REFUSEE => (lu.success ? lu.data : REFUSEE);

/**
 * Prépare la création sans écrire : contrôle canal, ouverture, propriétés de l'espace et étages ;
 * résout l'audience une seule fois, bornée au plafond, avant de rendre l'input figé à la création.
 * Une liste explicitement vide ne devient jamais « tous les contacts ».
 */
export async function preparerCampagne(body: unknown, tenantId: string, deps: PreparationCampagneDeps): Promise<PreparationCampagne> {
  // Le corps se lit par `corpsCampagne`, champ par champ, chacun à sa première lecture (B10, 8c-4). Un corps qui n'est
  // pas un objet se lit vide.
  const corps = objetOuNull(body) ?? {};
  const lu = lireChampParChamp(corpsCampagne, corps);

  if (!lu.category.success) return refuser(400, { error: 'category invalide (marketing|utility)' });
  const category = lu.category.data;

  // Canal. Absent = 'whatsapp'. Un canal inconnu est refusé, jamais ramené à WhatsApp en silence (une campagne
  // partie sur le mauvais canal est irrattrapable).
  if (!lu.channel.success) return refuser(400, { error: 'channel invalide (whatsapp|rcs)' });
  const channel = lu.channel.data ?? 'whatsapp';
  const isRcs = channel === 'rcs';
  const agentRcs = lu.rcsAgentId.data;
  const workflowId = lu.workflowId.data;
  let rcsMessage: unknown;
  if (isRcs) {
    if (!nonEmpty(agentRcs)) return refuser(400, { error: 'rcsAgentId requis pour une campagne RCS' });
    if (!(await deps.rcs.belongsToTenant(agentRcs, tenantId))) {
      return refuser(400, { error: 'rcsAgentId inconnu pour ce tenant' });
    }
    // `rcsOutboundSchema` : un message absent ou mal formé ne passe pas.
    if (lu.rcsMessage.data === undefined) return refuser(400, { error: 'rcsMessage invalide' });
    rcsMessage = lu.rcsMessage.data;
    if (nonEmpty(workflowId)) {
      return refuser(400, { error: "Une campagne RCS envoie un message direct. Le declenchement d'un scenario par campagne n'est pas disponible sur ce canal." });
    }
  }
  // Débit optionnel : entier 1..80 messages/min (le client ne peut que baisser sous le plafond métier). Absent ou
  // null = aucun throttle ; 0, 81, décimal ou négatif -> 400. 80 est la borne de saisie, pas le plafond appliqué :
  // il dépend du canal (`plafondDuCanal`), et une campagne RCS qui demande 80 est ramenée au plafond RCS.
  if (!lu.ratePerMinute.success) return refuser(400, { error: 'ratePerMinute invalide (entier 1..80 ou null)' });
  const ratePerMinute = lu.ratePerMinute.data ?? undefined;
  // Numéro Meta : exigé sur WhatsApp uniquement. Une campagne RCS part d'un agent, pas d'un numéro.
  const numero = lu.phoneNumberId.data;
  if (!isRcs && !nonEmpty(numero)) return refuser(400, { error: 'phoneNumberId requis' });
  if (!lu.name.success) return refuser(400, { error: 'name requis' });
  const name = lu.name.data;
  // Une campagne envoie soit un template soit un workflow (exactement un des deux). Sur RCS, ni l'un ni
  // l'autre : le message est porté par la campagne elle-même.
  const isWorkflow = nonEmpty(workflowId);
  const scenariosOuverts = async () => (await deps.offres.offreDe(tenantId)).droits.fonctions.has('scenarios');
  /**
   * 🔴 L'ouverture sur laquelle la campagne de scénario est figée (B10, livraison 9d, décision de Julien du 2026-12-03),
   * lue sur le graphe que cette préparation juge, et nulle part ailleurs : la console et Claude passent par ici, et le
   * moteur la comparera au départ de chaque contact.
   */
  let figee: OuvertureFigee | undefined;
  if (isWorkflow) {
    if (!(await scenariosOuverts())) return refuser(STATUT_REFUS_OFFRE, corpsRefusFonction('scenarios'));
    const graph = await deps.getWorkflowGraph(workflowId, tenantId);
    if (!graph) {
      return refuser(400, { error: 'workflowId inconnu pour ce tenant' });
    }
    // Ce qui ouvre la campagne, jugé par la règle partagée avec `prepare_campaign` (B10, livraison 9c) : chaque refus
    // garde sa phrase, son rang et son statut.
    const ouverture = refusDOuverture(graph);
    if (ouverture) return refuser(400, { error: ouverture });
    figee = ouvertureFigee(graph);
  } else if (!isRcs) {
    if (!nonEmpty(lu.templateName.data)) return refuser(400, { error: 'templateName ou workflowId requis' });
    if (!nonEmpty(lu.templateLanguage.data)) return refuser(400, { error: 'templateLanguage requis' });
  }

  // Campagne au fil de l'eau : les destinataires n'existent pas encore, ils arriveront un par un par ce
  // webhook entrant. Trois refus explicites plutôt qu'une campagne qui a l'air créée et n'attrape rien.
  let webhookId: string | undefined;
  const webhookLu = lu.webhookId.data;
  if (nonEmpty(webhookLu)) {
    if (!(await deps.webhookUsableByTenant(webhookLu, tenantId))) {
      return refuser(400, { error: 'webhookId inconnu (ou désactivé) pour ce tenant' });
    }
    // Une liste figée ET un flux d'arrivants sont deux façons contradictoires de désigner les destinataires.
    // Accepter les deux en n'en honorant qu'une laisserait l'appelant croire que sa liste va partir.
    if (listeNonVide(lu.contactIds)) {
      return refuser(400, { error: "Une campagne alimentée par un webhook ne prend pas de liste de contacts : ses destinataires arrivent au fil de l'eau." });
    }
    webhookId = webhookLu;
  }

  // Sélection de contacts optionnelle : tableau de chaînes non vides. Absent -> tous les contacts.
  // Le plafond est lu ici, avant toute résolution de cible : il sert de borne aux requêtes de sélection, pas
  // seulement de verdict après coup. Une garde qui arrive après le chargement ne protège que la suite.
  const plafond = deps.plafondDestinataires;
  if (!lu.contactIds.success) {
    /**
     * 🔴 Une liste vide n'est pas « tout le monde » : sans ce refus, une sélection explicitement vide retombait sur
     * « tous les contacts de l'espace ». `contactIds` absent veut toujours dire « tous les contacts » ; ce qu'on
     * refuse, c'est de désigner une liste et de n'y mettre personne (422), ou de la donner sous une autre forme (400).
     */
    const vide = lu.contactIds.error.issues.every((i) => i.code === 'too_small' && i.path.length === 0);
    return vide
      ? refuser(422, { error: 'Aucun contact ne correspond à cette sélection.' })
      : refuser(400, { error: 'contactIds invalide (tableau d\'ids)' });
  }
  let contactIds = lu.contactIds.data;

  /**
   * Cible par intention (filtres + exclusions) plutôt que par liste d'identifiants. Deux façons de désigner les
   * mêmes destinataires ne coexistent pas dans une requête : on n'en honorerait qu'une. Donnée, même illisible, elle passe
   * d'abord ces deux gardes : le bloc s'ouvre sur sa PRÉSENCE dans le corps, comme avant, et elle ne se lit qu'ensuite
   * (relecture de la 8c-4 : sa lecture peut lever). C'est la seule clé lue hors de son schéma, et seulement pour sa présence.
   */
  if (corps.contactTarget !== undefined) {
    if (contactIds !== undefined) {
      return refuser(400, { error: 'contactIds et contactTarget désignent tous les deux les destinataires : n’en envoyer qu’un.' });
    }
    if (webhookId) {
      return refuser(400, { error: "Une campagne alimentée par un webhook ne prend pas de cible de contacts : ses destinataires arrivent au fil de l'eau." });
    }
    // Une cible illisible est refusée plutôt que de retomber sur « tous les contacts » : une cible mal formée qui
    // viserait tout l'espace est exactement l'accident qu'on ne veut jamais.
    const target = lu.contactTarget.data;
    if (target === undefined) return refuser(400, { error: 'contactTarget invalide (ids non vides, ou filters)' });
    // Borné à `plafond + 1` : inutile de matérialiser au-delà de ce que le plafond refusera.
    contactIds = await deps.contacts.contactIdsForTarget(tenantId, target, plafond + 1);
    // Une cible qui ne résout personne est une erreur de l'appelant, pas une campagne à tout le monde :
    // sans ce refus, `contactIds` vide retomberait sur « tous les contacts » un peu plus bas.
    if (contactIds.length === 0) {
      return refuser(422, { error: 'Aucun contact ne correspond à cette sélection.' });
    }
  }

  /**
   * 🔴 Le plafond de taille, ici parce que c'est le seul point où se rejoignent les trois façons de désigner des
   * destinataires (liste, cible par filtres, « tous les contacts »). Une campagne au fil de l'eau en est exclue :
   * elle naît vide, ses destinataires arrivent un par un.
   */
  if (!webhookId) {
    /**
     * « Tous les contacts » résout ses identifiants ici, il ne les compte pas : la garde juge exactement ce que la
     * campagne emportera. Un contact créé après la validation n'entre pas dans la campagne : l'opérateur a confirmé
     * un nombre, il obtient ce nombre.
     */
    if (contactIds === undefined) {
      contactIds = await deps.identifiantsDeTousLesContacts(tenantId, plafond + 1);
    }
    const vises = contactIds ? contactIds.length : 0;
    const refus = refusDePlafond(vises, plafond);
    if (refus) return refuser(422, { error: refus });
  }

  // Le numéro doit appartenir à l'espace (sinon envoi depuis le numéro d'un autre client). Sur RCS, c'est
  // l'agent qui a été contrôlé plus haut, il n'y a pas de numéro à vérifier.
  if (!isRcs && !(await deps.repo.phoneNumberBelongsToTenant(numero ?? '', tenantId))) {
    return refuser(400, { error: 'phoneNumberId inconnu pour ce tenant' });
  }

  // Valider paramMapping avant toute écriture, pour un workflow aussi : le mapping cible les variables du 1er
  // template du workflow (résolues par contact, contacts sans la valeur sautés). Invalide -> 400 déterministe.
  if (!lu.paramMapping.success) {
    return refuser(400, { error: 'paramMapping invalide (positions 1..N contiguës, sources valides)' });
  }
  const paramMapping = lu.paramMapping.data ?? [];

  /**
   * La chaîne d'étages, quand l'assistant en envoie une. Refusée en 422, jamais en 5xx : la table porte ses CHECK
   * (rang 1 à 3, canal) et sa clé primaire `(campaign_id, rang)`, et un corps brut ferait trancher Postgres.
   * Absente = une campagne à un seul étage (API publique, clients existants).
   */
  let chaine: EtageEntrant[] | undefined;
  if (!lu.chaine.success) {
    return refuser(400, { error: 'chaine invalide (tableau d\'étages)' });
  }
  if (lu.chaine.data !== undefined) {
    // La forme de chaque étage, qui dépend du canal de la campagne, est jugée par `problemeDeChaine`.
    const etages = lu.chaine.data as EtageEntrant[];
    const probleme = problemeDeChaine(etages, channel);
    if (probleme) return refuser(422, { error: probleme });
    const normalisee = normaliserChaine(etages);
    /**
     * Le contenu des étages au-delà du premier, et seulement lui : le rang 1 est la campagne elle-même, déjà
     * contrôlée plus haut, et `insertCampaignRow` le réécrit depuis `campaigns` (une seule source par étage).
     */
    for (const e of normalisee) {
      if (e.rang === RANG_INITIAL) continue;
      if (e.canal === 'rcs') {
        const parsed = rcsOutboundSchema.safeParse(e.rcsMessage);
        if (!parsed.success) {
          return refuser(422, { error: `L'étage ${e.rang} part en RCS : son message n'est pas valide.` });
        }
        e.rcsMessage = parsed.data;
      }
      if (e.canal === 'email') {
        if (!estUuid(e.emailTemplateId ?? '')) {
          return refuser(422, { error: `L'étage ${e.rang} part en e-mail : il lui faut un modèle de mail.` });
        }
        /**
         * Sans la clé du champ, l'étage est mort-né : `contacts` n'a pas de colonne `email`, l'adresse vit dans le
         * jsonb `fields` sous un nom que le client choisit. Sans cette clé, l'étage serait sauté à chaque bascule
         * (`prochainEtageServable`) sans explication.
         */
        if (typeof e.emailChamp !== 'string' || e.emailChamp.trim() === '') {
          return refuser(422, { error: `L'étage ${e.rang} part en e-mail : il faut dire quel champ de la fiche porte l'adresse.` });
        }
        e.emailChamp = e.emailChamp.trim();
        if (!(await deps.emailTemplateBelongsToTenant(e.emailTemplateId as string, tenantId))) {
          return refuser(422, { error: `L'étage ${e.rang} vise un modèle de mail inconnu de cet espace.` });
        }
      }
      // 🔴 Même garde que `workflowId` sur la campagne : sans elle, un identifiant recopié démarrerait le scénario
      // d'un autre espace. `getWorkflowGraph` est scopée, elle rend null hors espace.
      if (e.workflowId !== undefined) {
        if (!(await scenariosOuverts())) return refuser(STATUT_REFUS_OFFRE, corpsRefusFonction('scenarios'));
        const grapheEtage = estUuid(e.workflowId) ? await deps.getWorkflowGraph(e.workflowId, tenantId) : null;
        if (!grapheEtage) {
          return refuser(422, { error: `L'étage ${e.rang} vise un scénario inconnu de cet espace.` });
        }
        const lues = refusDonneesDEvenement(grapheEtage, `Le scénario de l'étage ${e.rang}`);
        if (lues) return refuser(422, { error: lues });
      }
      // 🔴 La garde du répondeur du premier étage, sur l'agent de cet étage (sa forme est déjà jugée par
      // `problemeDeChaine`) : un agent recopié d'un autre espace, un brouillon ou un agent désactivé sont refusés.
      if (e.repondeur === 'agent' && e.repondeurAgentId !== undefined && !(await agentActifDeLEspace(deps, tenantId, e.repondeurAgentId))) {
        return refuser(422, { error: `L'étage ${e.rang} confie ses réponses à un agent IA qui n'est pas un agent actif de cet espace.` });
      }
    }
    /**
     * Un étage RCS exige un agent, même sur une campagne WhatsApp : sans lui, `senderForCampaign` rend `null` et le
     * run se met en pause. Poser `rcs_agent_id` sur une campagne WhatsApp est inerte : c'est `campaign.channel` qui
     * gouverne le sender (`src/campaign/run-job.ts`).
     */
    if (!isRcs && normalisee.some((e) => e.canal === 'rcs')) {
      if (!nonEmpty(agentRcs)) {
        return refuser(422, { error: "Cette chaîne comporte un étage RCS : il lui faut un agent RCS." });
      }
      if (!(await deps.rcs.belongsToTenant(agentRcs, tenantId))) {
        return refuser(422, { error: 'rcsAgentId inconnu pour ce tenant' });
      }
    }
    chaine = normalisee;
  }

  /**
   * L'assignation des réponses ; `null` ou absente = aucune. `personne` sans personne est refusé : sinon les
   * réponses tomberaient dans « À traiter » alors que l'opérateur croit les avoir routées.
   */
  if (!lu.assignation.success) {
    return refuser(400, { error: 'assignation invalide (personne|tour_de_role)' });
  }
  const assignation = lu.assignation.data ?? undefined;
  // Un identifiant de membre bien formé, lu seulement quand les réponses vont à une personne.
  const assignationUserId = lu.assignationUserId.data;
  if (assignation === 'personne' && assignationUserId === undefined) {
    return refuser(422, { error: "Cette campagne confie ses réponses à une personne : il faut la choisir." });
  }

  /**
   * Ce qui se passe quand le contact répond au premier étage. Refusé ici plutôt qu'en base (le CHECK lèverait,
   * donc 500). Les étages suivants portent le leur dans `chaine[].devenir`, validé par `problemeDeChaine`.
   */
  if (!lu.devenir.success) {
    return refuser(400, { error: 'devenir invalide (mba|inbox)' });
  }
  const devenir = lu.devenir.data ?? undefined;

  /**
   * Qui prend la main quand le répondeur automatique la prend au premier étage (plan du 2026-10-30, migration 0263) :
   * l'agent de Meta, ou un agent IA de l'espace. Au niveau de la campagne, pour la même raison que `devenir` (le rang 1
   * EST la campagne). La règle est celle de chaque étage de la chaîne et de l'outil MCP (`problemeDeRepondeur`), qui dit
   * la phrase : un champ que le schéma refuse lui arrive comme une valeur qu'elle refuse (`REFUSEE`). Puis l'agent est lu
   * scopé ; la forme de son identifiant est jugée avant, la lecture ne lève donc jamais 22P02.
   */
  const problemeDuRepondeur = problemeDeRepondeur({
    devenir, repondeur: valeurLue(lu.repondeur), repondeurAgentId: valeurLue(lu.repondeurAgentId), canal: channel,
  });
  if (problemeDuRepondeur) return refuser(422, { error: problemeDuRepondeur });
  const repondeur = lu.repondeur.data ?? undefined;
  const repondeurAgentId = repondeur === 'agent' ? (lu.repondeurAgentId.data ?? undefined) : undefined;
  if (repondeurAgentId !== undefined && !(await agentActifDeLEspace(deps, tenantId, repondeurAgentId))) {
    return refuser(422, { error: "Cette campagne confie ses réponses à un agent IA qui n'est pas un agent actif de cet espace." });
  }
  /**
   * L'agent de Meta désigné alors que l'OFFRE ne le comprend pas (relecture de la livraison A) : refusé ici en 402, comme
   * un scénario hors de l'offre, plutôt qu'accepté puis replié à chaque réponse (frise `mba_indisponible`, puis l'équipe).
   * La console le grise déjà ; l'API et l'outil MCP n'avaient pas cette garde. Le rang 1 de la chaîne ne compte pas : son
   * contenu est réécrit depuis la campagne. L'agent de Meta éteint, lui, reste accepté : il peut être rallumé avant les
   * réponses, et le repli à la réponse le dit.
   */
  const veutLAgentDeMeta = repondeur === 'mba' || (chaine ?? []).some((e) => e.rang !== RANG_INITIAL && e.repondeur === 'mba');
  if (veutLAgentDeMeta && !(await deps.offres.offreDe(tenantId)).droits.fonctions.has('agent_meta')) {
    return refuser(STATUT_REFUS_OFFRE, corpsRefusFonction('agent_meta'));
  }

  const input: CreateCampaignInput = {
    tenantId: tenantId,
    ...(devenir ? { devenir } : {}),
    ...(repondeur ? { repondeur } : {}),
    ...(repondeurAgentId ? { repondeurAgentId } : {}),
    phoneNumberId: isRcs ? '' : (numero ?? ''),
    name,
    category,
    templateName: isWorkflow || isRcs ? '' : (lu.templateName.data ?? ''),
    templateLanguage: isWorkflow || isRcs ? '' : (lu.templateLanguage.data ?? ''),
    paramMapping,
    channel,
    ...(contactIds ? { contactIds } : {}),
    ...(isWorkflow ? { workflowId } : {}),
    ...(figee !== undefined ? { ouvertureFigee: figee } : {}),
    ...(ratePerMinute !== undefined ? { ratePerMinute } : {}),
    ...(isRcs ? { rcsAgentId: agentRcs, rcsMessage } : {}),
    ...(lu.businessHoursOnly.data === true ? { businessHoursOnly: true } : {}),
    ...(webhookId ? { webhookId } : {}),
    ...(chaine ? { chaine } : {}),
    // Un étage RCS de repli sur une campagne WhatsApp : l'agent voyage avec la campagne, contrôlé juste
    // au-dessus. Inerte tant que `channel` n'est pas `rcs`.
    ...(!isRcs && chaine?.some((e) => e.canal === 'rcs') ? { rcsAgentId: agentRcs } : {}),
    ...(lu.reessayer.data !== undefined ? { reessayer: lu.reessayer.data } : {}),
    ...(lu.rattrapageHorsHoraires.data !== undefined ? { rattrapageHorsHoraires: lu.rattrapageHorsHoraires.data } : {}),
    ...(assignation !== undefined ? { assignation } : {}),
    ...(assignation === 'personne' ? { assignationUserId } : {}),
  };

  return { ok: true, input };
}

/**
 * POURQUOI CE SCÉNARIO NE PEUT PAS OUVRIR UNE CAMPAGNE, ou `null` (sa phrase, telle que la route la rend en 400). Une
 * campagne part sur une audience froide : le premier message doit être un template. On juge sur ce qui ouvre réellement
 * (un tag, une action ou une condition avant n'envoient rien), pas sur le type du 1er bloc. 🔴 UNE règle, deux lecteurs :
 * la route (`preparerCampagne`) et `prepare_campaign` (B10, livraison 9c, décision de Julien du 2026-12-02), qui la juge
 * avant de lire chez Meta le modèle d'ouverture, puis passe par `preparerCampagne`, qui la rejuge : recopiée, Claude
 * dirait un autre refus que la console.
 */
export function refusDOuverture(graph: WorkflowGraph): string | null {
  const scan = scanOpening(graph);
  if (scan.sessionOpen) {
    return "Ce scénario ouvre par un message rapide, une question ou un formulaire, qui exigent que le contact ait écrit dans les 24 h. Une campagne part sur une audience froide : il lui faut un envoi de template en ouverture.";
  }
  if (scan.waitBeforeTemplate) {
    return "Ce scénario attend avant son premier envoi : rien ne partirait au lancement. Pour différer une campagne, utilise « Plus tard » au moment de la lancer.";
  }
  // Un « Aller à » vers un autre scénario avant tout envoi (RC5) : l'ouverture se joue dans un graphe que cette
  // garde ne lit pas, et la campagne ne saurait ni quel template paramétrer, ni si un message de session part.
  if (scan.sautsHorsScenario.length > 0) {
    return "Ce scénario saute vers un autre scénario (« Aller à ») avant son premier envoi : une campagne doit ouvrir sur un envoi de ce scénario. Choisis directement le scénario d'arrivée.";
  }
  const lues = refusDonneesDEvenement(graph, 'Ce scénario');
  if (lues) return lues;
  // Un bloc RCS configuré ouvre à froid : il ne passe pas par WhatsApp, donc aucune fenêtre de 24 h ne
  // s'y applique. Exiger un template en ouverture fermait la porte à toute campagne RCS par scénario.
  if (!scan.firstTemplate && !scan.rcsOpen) return 'Le scénario doit ouvrir par un envoi : un template WhatsApp, ou un message RCS.';
  // Les deux contrôles suivants portent sur le template d'ouverture, s'il y en a un (un scénario qui ouvre en
  // RCS n'en a pas). Chaque refus doit être rendu explicitement, sinon la préparation pourrait produire
  // une campagne incomplète.
  if (scan.firstTemplate) {
    if (scan.ambiguousTemplate) {
      return "Ce scénario peut ouvrir sur plusieurs templates différents : impossible de savoir lequel paramétrer pour la campagne.";
    }
    // `unnamedOpeningTemplate` couvre aussi les branches : une condition dont une sortie mène à un template
    // sans nom laisserait ces destinataires sans message, tout en les comptant « envoyés ».
    if (scan.unnamedOpeningTemplate || String(scan.firstTemplate.data.templateName ?? '').trim() === '') {
      return "Un template d'ouverture du scénario n'est pas encore choisi.";
    }
  }
  return null;
}

/**
 * 🔴 UNE CAMPAGNE N'A PAS D'ÉVÉNEMENT DERRIÈRE ELLE (scénarios Shopify et HubSpot admis, Julien, 2026-11-26) : un scénario
 * qui lit une donnée de la commande plus loin que son template d'ouverture est refusé, la donnée nommée, plutôt que
 * d'envoyer un message troué à chaque contact. Vaut pour la console, l'API publique et le MCP (`preparerCampagne`).
 */
function refusDonneesDEvenement(graph: WorkflowGraph, sujet: string): string | null {
  const lues = donneesDEvenementLues(graph, scanOpening(graph).firstTemplate?.id ?? null);
  if (lues.length === 0) return null;
  return `${sujet} lit une donnée de la commande (${lues.map((k) => `« ${k} »`).join(', ')}) : une campagne n'a pas de `
    + 'commande derrière elle, le message partirait vide à cet endroit. Retirez cette donnée du scénario, ou lancez-le par son automation.';
}
