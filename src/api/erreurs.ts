import type { FastifyReply } from 'fastify';

/**
 * Les codes d'erreur de l'API publique, et le statut HTTP de chacun. Un code par situation qu'un programme
 * peut traiter : un défaut de forme est toujours `invalid_body`, le champ fautif nommé dans le message.
 * `null` = un code qui n'existe qu'en motif d'écart d'un destinataire (`/v1/sends`), jamais en erreur de
 * route. La documentation de l'API doit lister tous ces codes.
 */
export const STATUT_PAR_CODE = {
  invalid_body: 400,
  invalid_recipient: 400,
  invalid_phone: 400,
  unauthorized: 401,
  missing_scope: 403,
  tenant_locked: 403,
  unknown_contact: 404,
  duplicate: null,
  identity_conflict: 409,
  blocked_contact: 409,
  opted_out: 409,
  no_consent: 409,
  window_closed: 422,
  missing_variable: null,
  no_phone: 422,
  rcs_unreachable: 422,
  rcs_not_enabled: 409,
  no_whatsapp_number: 409,
  // Meta a refusé la demande : le contenu d'un message au format de Meta (`POST /v1/messages`, lot 13), ou tout refus de
  // Meta relancé jusqu'au gestionnaire commun (lot 17). Son motif suit « Meta: », et `metaCode` porte le numéro de Meta.
  meta_rejected: 422,
  // Le fichier d'en-tête d'un modèle (lot 13, domaine 3) n'a pas pu être pris à son adresse : son motif suit.
  invalid_header_media: 422,
  // Un modèle refusé AVANT Meta par les gardes de la console (le traçage d'un lien) : son motif suit.
  template_rejected: 422,
  // Meta refuse le JETON de l'espace (401, code 190) en créant ou lisant un modèle : le compte est à reconnecter.
  meta_auth_failed: 409,
  // Les webhooks sortants par l'API (lot 13, domaine 4) : une adresse ou un envoi inconnu de CET espace, un envoi encore
  // en cours (ou un essai) qu'on ne rejoue pas, et une instance qui ne sait pas chiffrer les secrets.
  webhook_not_found: 404,
  delivery_not_found: 404,
  delivery_not_replayable: 409,
  webhooks_unavailable: 503,
  // Les champs personnalisés par l'API (lot 13, domaine 5) : la clé dérivée du libellé existe déjà, ou c'est un champ de base.
  field_exists: 409,
  // Le numéro WhatsApp de l'espace est délié depuis l'Accueil : rien ne part avant qu'il soit relié. Distinct
  // de `no_whatsapp_number` : le numéro existe, et se relie d'un clic.
  number_unlinked: 409,
  // L'abonnement du numéro fourni est impayé depuis 7 jours, ou terminé (lot 4) : rien ne part avant le paiement.
  // Distinct de `number_unlinked` : ce n'est pas un administrateur qui le rend, c'est le renouvellement.
  number_suspended: 409,
  // Le numéro d'un espace ajouté à un compte, que la formule du compte ne couvre plus (comptes à plusieurs numéros) : rien
  // ne part de CE numéro tant que la formule ne le couvre pas. Distinct de `number_suspended` : aucun paiement en retard,
  // c'est la limite de numéros de la formule, et les autres numéros du compte envoient.
  number_frozen: 409,
  // Le Crédit WhatsApp (un numéro dont les messages sont payés par le crédit prépayé de l'espace) : épuisé, rien ne part
  // avant une recharge ; inactif sur ce numéro, une recharge n'y changerait rien. Refusé avant tout appel à Meta.
  whatsapp_credit_exhausted: 402,
  whatsapp_credit_line_inactive: 409,
  // Le budget mensuel des messages WhatsApp d'un numéro payé par carte chez Meta : ce message le dépasserait, rien ne part
  // avant qu'un administrateur le relève ou que le mois change. Refusé avant tout appel à Meta.
  whatsapp_budget_reached: 402,
  // Le réglage de ce budget par l'API (`PATCH /v1/message-budget`) : une clé ne fait que le resserrer.
  budget_raise_forbidden: 403,
  // Une agence et ses clients (`/v1/clients`, `X-Client-Id`) : l'espace de la clé n'est pas celui d'une agence, l'identifiant n'est pas un
  // de SES clients, son compte est suspendu, ou elle a déjà tous les clients en Free qu'elle peut avoir.
  agency_required: 403,
  client_not_found: 404,
  agency_suspended: 409,
  client_limit_reached: 409,
  scenario_not_found: 404,
  node_not_found: 404,
  template_not_found: 404,
  rcs_message_not_found: 404,
  send_not_found: 404,
  // La lecture des fils (lot 13, domaine 1) : un fil ou un message inconnu de CET espace, un curseur bricolé.
  conversation_not_found: 404,
  message_not_found: 404,
  invalid_cursor: 400,
  // Le fichier d'un message reçu : absent du message, passé le délai de Meta (7 jours), ou que Meta n'a pas rendu.
  no_media: 404,
  media_expired: 410,
  media_unavailable: 422,
  scenario_ambiguous: 409,
  unsendable_target: 422,
  template_category_unknown: 422,
  // La création de scénarios (spec 2026-11-02-scenarios-api) : ce que la recette nomme, et la garde des remplacements.
  template_not_approved: 422,
  template_button_unknown: 422,
  quick_reply_unwired: 422,
  agent_unavailable: 422,
  field_unknown: 422,
  file_refused: 422,
  scenario_name_taken: 409,
  scenario_managed_in_console: 409,
  scenario_changed: 409,
  scenario_not_describable: 409,
  scenario_in_use: 409,
  precondition_required: 428,
  idempotency_key_required: 400,
  idempotency_in_progress: 409,
  idempotency_key_reused: 422,
  rate_limited: 429,
  // Le quota QUOTIDIEN de l'espace (envois ou fiches, `src/api/quotas.ts`) : distinct de `rate_limited`, parce que
  // l'intégrateur ne réessaie pas dans une minute mais au minuit suivant (heure de Paris), que dit `retry-after`.
  quota_exceeded: 429,
  // L'OFFRE de l'espace (lot 6, `src/offres/refus.ts`) : 402, distinct du 403 d'un droit de clé manquant, qui ne se
  // règle pas en payant. Le corps porte en plus `upgradeUrl`, la page de l'offre.
  plan_feature_unavailable: 402,
  plan_limit_reached: 402,
  // Les deux réponses du gestionnaire commun sous `/v1` (lot 17, `src/server.ts`) : une adresse ou une méthode inconnue,
  // et une panne. Le corps d'un 5xx peut ne jamais arriver : Cloudflare remplace la page de l'origine (mesuré sur un 502).
  route_not_found: 404,
  internal_error: 500,
} as const satisfies Record<string, number | null>;

export type CodeApi = keyof typeof STATUT_PAR_CODE;

/**
 * Refuse une requête de l'API publique : `{ error, code }` avec le statut donné. Le statut reste un
 * paramètre : la route sait si son refus est un 404 ou un 409 ; la table ne sert que de défaut à qui relaie
 * le code d'un service (`STATUT_PAR_CODE[code] ?? 400`). `en plus` : des champs propres au refus, comme le
 * `metaCode` d'un `meta_rejected` (lot 17).
 */
export function refuser(reply: FastifyReply, statut: number, code: CodeApi, message: string, enPlus?: { metaCode?: number | null }): FastifyReply {
  return reply.code(statut).send({ error: message, code, ...enPlus });
}
