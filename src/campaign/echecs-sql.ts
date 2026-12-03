/**
 * Les fragments SQL qui définissent un échec d'envoi de campagne (population, date, code de Meta), partagés par
 * tous les lecteurs pour qu'ils ne rendent pas des chiffres différents du même fait.
 * Ils supposent que `campaign_recipients` est aliasée `r` dans la requête qui les emploie.
 */

/**
 * « En échec » a deux définitions en base, n'en prendre qu'une en cacherait la moitié :
 *  - `status = 'failed'` : refus synchrone à l'envoi (le message n'est jamais parti) ;
 *  - `delivery_status = 'failed'` : échec asynchrone signalé par le webhook (`status` reste `sent`).
 */
export const RECIPIENT_FAILED_SQL = `r.status = 'failed' or r.delivery_status = 'failed'`;

/**
 * Quand l'échec a été constaté. `claimed_at` est indispensable : un refus à l'envoi n'a ni
 * `delivery_updated_at` ni `sent_at` (c'est la majorité des échecs), et sans lui l'échec sortirait de
 * toute plage de dates.
 */
export const INSTANT_ECHEC_SQL = `coalesce(r.delivery_updated_at, r.sent_at, r.claimed_at)`;

/**
 * 🔴 UN CODE INTERNE, JAMAIS UN CODE DE META (B10, relecture de la 9d) : le `campaign_recipients.error_code` d'un
 * destinataire refusé pour de bon, que ni la bascule d'une chaîne de repli ni un réessai ne reprennent (`decider`). Son
 * seul auteur : le moteur des campagnes, quand le scénario d'une campagne figée ouvre maintenant autrement
 * (`OuvertureChangee`), la décision de Julien disant « rien ne part ». Négatif, il ne croise aucun code de Meta ; la
 * répartition des codes de Meta l'exclut (`CODE_META_SQL`), et ce qui montre un code de Meta le lit nul (`codeMeta`).
 */
export const CODE_REFUS_DEFINITIF = -1;

/** « Ce destinataire porte un code de Meta » : un code, et pas le code interne. Suppose `r`, comme les deux autres. */
export const CODE_META_SQL = `r.error_code is not null and r.error_code <> ${CODE_REFUS_DEFINITIF}`;

/** Le code de Meta d'un destinataire, tel qu'un écran, un outil ou l'API le montrent : `null` pour le code interne. */
export const codeMeta = (code: number | null): number | null => (code === CODE_REFUS_DEFINITIF ? null : code);
