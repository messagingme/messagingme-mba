import { validerMapping } from './mapping';
import type { WebhookInput, WebhookRow } from './modele';

/** Même borne que l'anti-rebond d'une automation : au-delà de 7 jours, ce n'est plus un anti-rebond. */
const MAX_COOLDOWN = 7 * 24 * 3600;

/** Le même réglage, nom mis à part (renommer reste direct) : tout ce qui décide de ce qu'un appel fait. */
export function memeReglage(a: Omit<WebhookInput, 'name'>, b: Omit<WebhookInput, 'name'>): boolean {
  return a.enabled === b.enabled && a.createContact === b.createContact && a.optIn === b.optIn
    && a.workflowId === b.workflowId && a.startNodeId === b.startNodeId && a.cooldownSeconds === b.cooldownSeconds
    && a.mapping.length === b.mapping.length
    && a.mapping.every((r, i) => r.chemin === b.mapping[i]!.chemin && r.cible === b.mapping[i]!.cible);
}

/**
 * 🔴 UN WEBHOOK QUI ENVOIE (lot 1 du CSM virtuel, B10, livraison 7a) : actif, il lance un scénario ou nourrit une campagne
 * au fil de l'eau, donc chaque appel fait partir des messages vers les contacts qu'il désigne, sans autre clic. Depuis
 * Claude, tout changement d'un webhook qui ENVOIE APRÈS ce changement, son nom mis à part, passe au oui d'un admin :
 * brancher un scénario, l'allumer, changer ce qu'il range ou qui il crée. L'éteindre, le débrancher ou le renommer restent
 * directs (ils ne font que retirer), comme tout réglage d'un webhook qui n'envoie pas.
 */
export function changementAuOui(actuel: WebhookRow, resultat: WebhookInput, nourritUneCampagne: boolean): boolean {
  if (!resultat.enabled || (resultat.workflowId === null && !nourritUneCampagne)) return false;
  return !memeReglage(actuel, resultat);
}

/**
 * 🔴 CE QU'UNE ÉCRITURE DEPUIS CLAUDE PORTE : LE RÉGLAGE JUGÉ, PAS LE CORPS PARTIEL (B10, livraison 7a, le rouge de la
 * relecture). `modifierWebhook` relit le webhook et y refusionne ce qu'on lui donne : un corps partiel jugé sur un état
 * puis écrit sur un autre composerait un webhook qui envoie sans que personne l'ait jugé, deux appels directs en
 * parallèle branchant l'un le scénario d'un webhook éteint, l'autre l'allumage d'un webhook sans scénario. Écrire le
 * réglage jugé ferme la composition : la dernière écriture gagne, entre deux états jugés. Le mapping reste partiel quand il
 * ne change pas : il ne fait jamais envoyer, et le réécrire le revaliderait contre un contenu reçu depuis.
 */
export function reglageAEcrire(reglage: WebhookInput, changeLeMapping: boolean): Record<string, unknown> {
  const { mapping, ...reste } = reglage;
  return changeLeMapping ? { ...reste, mapping } : reste;
}

export type PreparationConfigurationWebhook =
  | { ok: true; input: WebhookInput }
  | { ok: false; error: string };

function texteNonVide(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}
/**
 * Prépare l'état complet qu'écrit le store. Une création part des défauts du domaine ; une modification fusionne le
 * corps partiel avec l'état relu. Le transport n'a donc pas à connaître les champs qui doivent survivre à un PATCH.
 */
export function preparerConfigurationWebhook(args: {
  saisie: unknown;
  actuel: WebhookRow | null;
}): PreparationConfigurationWebhook {
  const { actuel } = args;
  const b = (args.saisie ?? {}) as Record<string, unknown>;

  let name = actuel?.name ?? '';
  if (b.name !== undefined || actuel === null) {
    if (!texteNonVide(b.name)) return { ok: false, error: 'name requis' };
    name = b.name.trim().slice(0, 120);
  }

  let enabled = actuel?.enabled ?? true;
  if (b.enabled !== undefined) {
    if (typeof b.enabled !== 'boolean') return { ok: false, error: 'enabled (booléen)' };
    enabled = b.enabled;
  }

  let createContact = actuel?.createContact ?? true;
  if (b.createContact !== undefined) {
    if (typeof b.createContact !== 'boolean') return { ok: false, error: 'createContact (booléen)' };
    createContact = b.createContact;
  }

  // L'opérateur affirme que sa source recueille le consentement, comme pour l'import CSV.
  let optIn = actuel?.optIn ?? true;
  if (b.optIn !== undefined) {
    if (typeof b.optIn !== 'boolean') return { ok: false, error: 'optIn (booléen)' };
    optIn = b.optIn;
  }

  let mapping = actuel?.mapping ?? [];
  if (b.mapping !== undefined) {
    const issue = validerMapping(b.mapping, actuel?.lastPayload ?? null);
    if (!issue.ok) return issue;
    mapping = issue.mapping;
  }

  let workflowId = actuel?.workflowId ?? null;
  if (b.workflowId !== undefined) {
    if (b.workflowId !== null && !texteNonVide(b.workflowId)) {
      return { ok: false, error: 'workflowId invalide (chaîne ou null)' };
    }
    workflowId = b.workflowId === null ? null : (b.workflowId as string);
  }

  let startNodeId = actuel?.startNodeId ?? null;
  if (b.startNodeId !== undefined) {
    if (b.startNodeId !== null && !texteNonVide(b.startNodeId)) {
      return { ok: false, error: 'startNodeId invalide (chaîne ou null)' };
    }
    startNodeId = b.startNodeId === null ? null : (b.startNodeId as string);
  }

  let cooldownSeconds = actuel?.cooldownSeconds ?? null;
  if (b.cooldownSeconds !== undefined) {
    const c = b.cooldownSeconds;
    if (c !== null && (typeof c !== 'number' || !Number.isInteger(c) || c < 0 || c > MAX_COOLDOWN)) {
      return { ok: false, error: `cooldownSeconds invalide (entier 0..${MAX_COOLDOWN}, ou null pour le défaut)` };
    }
    cooldownSeconds = c as number | null;
  }

  if (workflowId === null && startNodeId !== null) {
    return { ok: false, error: 'startNodeId n’a de sens qu’avec un scénario' };
  }
  // L'anti-rebond vit sur l'automation compagnon, qui n'existe qu'avec un scénario : sans scénario, il n'est écrit nulle
  // part, et le garder ici ferait croire à un réglage qu'aucune relecture ne retrouve (B10, livraison 7a).
  if (workflowId === null) cooldownSeconds = null;

  return {
    ok: true,
    input: { name, enabled, mapping, createContact, optIn, workflowId, startNodeId, cooldownSeconds },
  };
}
