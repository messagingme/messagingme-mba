import { describe, it, expect } from 'vitest';
import Fastify from 'fastify';
import { STATUT_PAR_CODE, refuser } from '../src/api/erreurs';

/**
 * LE VOCABULAIRE D'ERREUR DE L'API PUBLIQUE (spec du 2026-09-24, § 9).
 *
 * 🔴 UN MÊME REFUS PORTE LE MÊME CODE PARTOUT, qu'il sorte en erreur d'une route ou en motif d'écart d'un
 * envoi. C'est la TABLE qui le garantit, pas la mémoire de celui qui écrit la route suivante.
 */
describe('les codes d’erreur de l’API publique', () => {
  it('🔴 la table est celle du § 9, code par code ET statut par statut ; `duplicate` et `missing_variable` ne sont que des motifs d’écart', () => {
    // Recopiée du tableau du § 9 : un statut changé dans la table deviendrait un mauvais statut sur le fil
    // pour qui relaie le code d'un service (`STATUT_PAR_CODE[code] ?? 400`), sans qu'aucune route ne le montre.
    expect(STATUT_PAR_CODE).toEqual({
      invalid_body: 400, invalid_recipient: 400, invalid_phone: 400,
      unauthorized: 401, missing_scope: 403, tenant_locked: 403,
      unknown_contact: 404, duplicate: null, identity_conflict: 409, blocked_contact: 409, opted_out: 409, no_consent: 409,
      window_closed: 422, missing_variable: null, no_phone: 422, rcs_unreachable: 422,
      rcs_not_enabled: 409, no_whatsapp_number: 409, number_unlinked: 409, number_suspended: 409, number_frozen: 409,
      whatsapp_credit_exhausted: 402, whatsapp_credit_line_inactive: 409, whatsapp_budget_reached: 402, budget_raise_forbidden: 403,
      agency_required: 403, client_not_found: 404, agency_suspended: 409, client_limit_reached: 409,
      scenario_not_found: 404, node_not_found: 404, template_not_found: 404, rcs_message_not_found: 404, send_not_found: 404,
      meta_rejected: 422, invalid_header_media: 422, template_rejected: 422, meta_auth_failed: 409,
      webhook_not_found: 404, delivery_not_found: 404, delivery_not_replayable: 409, webhooks_unavailable: 503, field_exists: 409, conversation_not_found: 404, message_not_found: 404, invalid_cursor: 400, no_media: 404, media_expired: 410, media_unavailable: 422,
      scenario_ambiguous: 409, unsendable_target: 422, template_category_unknown: 422,
      template_not_approved: 422, template_button_unknown: 422, quick_reply_unwired: 422, agent_unavailable: 422,
      field_unknown: 422, file_refused: 422, scenario_name_taken: 409, scenario_managed_in_console: 409,
      scenario_changed: 409, scenario_not_describable: 409, scenario_in_use: 409, precondition_required: 428,
      idempotency_key_required: 400, idempotency_in_progress: 409, idempotency_key_reused: 422,
      rate_limited: 429, quota_exceeded: 429,
      plan_feature_unavailable: 402, plan_limit_reached: 402,
      route_not_found: 404, internal_error: 500,
    });
  });

  it('chaque code est un identifiant anglais en snake_case : il est lu par des programmes', () => {
    for (const code of Object.keys(STATUT_PAR_CODE)) expect(code).toMatch(/^[a-z]+(_[a-z]+)*$/);
  });

  it('🔴 `refuser` rend `{ error, code }` avec le statut demandé', async () => {
    const app = Fastify();
    app.get('/x', async (_req, reply) => refuser(reply, 409, 'identity_conflict', 'deux fiches différentes'));
    const res = await app.inject({ method: 'GET', url: '/x' });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'deux fiches différentes', code: 'identity_conflict' });
    await app.close();
  });
});
