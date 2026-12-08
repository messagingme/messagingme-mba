/**
 * LES OUTILS TIERS QUE LA DOCUMENTATION NE NOMME PAS (décision de Julien du 2026-09-24) : elle sert à tous
 * les intégrateurs. « batch » est cherché sans égard à la casse et hors d'un chemin, pour laisser passer
 * `/v1/contacts/batch`. Les deux derniers motifs sont le vocabulaire propre à un outil, qui le trahirait sans
 * le nommer.
 *
 * ⚠️ UNE SEULE LISTE, partagée par `tests/api-exemples.test.ts` (la page et ses exemples) et
 * `tests/web-signaux-parite.test.ts` (la section « Ce que nous remontons ») : deux copies divergeraient, et la
 * plus courte laisserait passer un nom que l'autre refuse. La seule copie, dans l'e2e des pages de la documentation
 * (`web/e2e/developers-api.spec.ts`, qui ne lit pas `tests/`), est tenue par `tests/outils-tiers-parite.test.ts`.
 *
 * Klaviyo en est sorti le 2026-12-04 (intégration Klaviyo, lot B2) : c'est désormais une intégration que nous livrons,
 * avec sa carte dans Tools > Intégrations et ses outils de Claude (`get_klaviyo_state`...), nommée comme Shopify, qui
 * n'a jamais été dans cette liste. La décision de Julien de la construire (« A, puis B, puis C », le même jour) l'emporte
 * sur celle du 2026-09-24, prise quand Klaviyo n'était qu'un outil du client parmi d'autres.
 * HubSpot en est sorti le 2026-12-08 pour la même raison (lot 7 du CSM, livraison 7.8) : ses outils de Claude
 * (`get_hubspot_state`...), décidés par Julien le même jour, portent son nom, que la page MCP montre forcément.
 */
export const OUTILS_TIERS: ReadonlyArray<readonly [string, RegExp]> = [
  ['Batch', /(?<![/\w])batch(?!\w)/i],
  ['Brevo', /Brevo/i],
  ['Salesforce', /Salesforce|SFMC/],
  ['Splio', /Splio/i],
  ['Braze', /Braze/i],
  ['Zapier', /Zapier/i],
  ['smsmode', /smsmode/i],
  ['custom_id', /custom_id/],
  ['Universal Channel', /Universal Channel/i],
  // L'infrastructure sous-jacente de messagingme.app : elle reste invisible de tout ce qu'un client lit.
  ['UChat', /uchat/i],
];
