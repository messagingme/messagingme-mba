import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import type { OutilMcp, ProprieteEntree } from './outils';
import { RefusOutil, entierBorne, familleDuRefus, valeurOuRefus } from './saisie';
import { ecriture, lecture, personneRequise, signataire } from './outils-agent';
import { archiverCampagne, detailCampagne, listerCampagnes, supprimerCampagne } from '../http/campaigns';
import { RETRYABLE_TEMPLATE_VAR_CODES } from '../campaign/store.pg';
import { renvoiOuvert } from '../campaign/renvoi';
import { estUuid } from '../http/scope';
import type { Issue } from '../lib/issue';
import { proposer } from '../mise-en-ligne/mise-en-ligne';
import { boutonDuOui } from './outils-mise-en-ligne';
import { LISTES } from './ecran';

/**
 * LA GESTION DES CAMPAGNES DEPUIS CLAUDE (lot 1 du CSM virtuel, B10, livraison 5a, plan
 * `docs/superpowers/plans/2026-11-26-csm-lot1-i-reste-du-lot.md`) : les lister, en lire une (sa chaîne, ses variables, ses
 * destinataires en échec), l'archiver, la supprimer tant qu'elle n'a rien envoyé, et renvoyer à un destinataire en échec.
 * 🔴 Aucune logique propre : chaque outil passe par la fonction de sa route (`src/http/campaigns.ts`). Le renvoi fait partir
 * un message : il part sur le OUI d'un admin (l'action `renvoi_destinataire`, `src/mise-en-ligne/envois.ts`), comme tout
 * envoi depuis Claude, et seulement d'une campagne en cours ou terminée (`src/campaign/renvoi.ts`). L'arrêt définitif
 * d'une campagne au fil de l'eau est l'action `stop` de `control_campaign`. Fonction `console`, comme les campagnes. Les
 * mêmes dépendances que `prepare_campaign` (`deps.campagnes.route`).
 */

const CAMPAGNE_ID: ProprieteEntree = {
  type: 'string', format: 'uuid', minLength: 1, maxLength: 100, description: 'The campaign id (list_campaigns).',
};
/** Les destinataires en échec qu'une lecture rend, au plus : la console les montre tous, Claude en lit l'essentiel. */
export const MAX_ECHECS_LUS = 100;
/** Les campagnes qu'une liste rend, au plus : chaque envoi à une personne (l'API, une commande Shopify) en crée une. */
export const MAX_CAMPAGNES_LUES = 200;
/** Ce que disent les codes d'un échec de variable de modèle, les seuls qui se renvoient (repris par deux descriptions). */
const CODES_RENVOYABLES = '131009 (a value refused), 132012 (a value in the wrong format) or 132000 (the number of '
  + 'parameters: the template changed, fixed in the template, not on the contact)';

/** Un identifiant lu sur les arguments : un uuid, ou un refus qui le dit (une campagne d'ailleurs n'existe pas). */
function identifiant(args: Record<string, unknown>, cle: string): string {
  const v = args[cle];
  if (typeof v !== 'string' || !estUuid(v)) throw new RefusOutil(`paramètre « ${cle} » : identifiant mal formé`, 'invalid_args');
  return v;
}

/** Un refus de la fonction de la route, avec la liste des campagnes de la console. */
function ouRefus<T>(r: Issue<T>): T {
  if (r.ok) return r.valeur;
  throw new RefusOutil(r.erreur, familleDuRefus(r.statut), { action: LISTES.campagnes });
}

export const OUTILS_GESTION_CAMPAGNES: OutilMcp[] = [
  {
    ...ficheOutilMcp('list_campaigns'),
    fonction: 'console',
    description: 'The campaigns of the workspace, most recent first, as the Campaigns page lists them: name, status (draft, '
      + 'scheduled, running, paused, completed, failed), template or scenario, the counts of their recipients (pending, '
      + 'sent, failed, skipped), the scheduled date. Each send to one person (the API, a Shopify order) is a campaign too: '
      + `limit (50 by default, ${MAX_CAMPAGNES_LUES} at most) bounds the list, and total gives their number. archived true `
      + 'lists the archived ones instead.',
    annotations: lecture('List the campaigns'),
    entree: {
      type: 'object',
      properties: {
        archived: { type: 'boolean', description: 'true lists the archived campaigns instead of the active ones.' },
        limit: { type: 'integer', minimum: 1, maximum: 200, description: 'How many campaigns, most recent first (50 by default).' },
      },
      additionalProperties: false,
    },
    async executer(deps, tenantId, args) {
      const toutes = await listerCampagnes(deps.campagnes.route, tenantId, args.archived === true);
      return { campagnes: toutes.slice(0, entierBorne(args, 'limit', 50, 1, 200)), total: toutes.length };
    },
  },
  {
    ...ficheOutilMcp('get_campaign'),
    fonction: 'console',
    description: 'One campaign, as its page shows it: its chain stage by stage (message, scenario, fallback), the variables '
      + 'of its template and where each takes its value, the counts of its recipients, and its failed recipients (sending '
      + `or delivery failures, at most ${MAX_ECHECS_LUS}; echecs_tronques says when there are more), each with its error `
      + `and whether it can be sent again (renvoyable: a template variable failed, ${CODES_RENVOYABLES}, in a campaign `
      + 'running or completed, then retry_campaign_recipient). get_campaign_stats gives its delivery figures.',
    annotations: lecture('Read a campaign'),
    entree: { type: 'object', properties: { campaign_id: CAMPAGNE_ID }, required: ['campaign_id'], additionalProperties: false },
    async executer(deps, tenantId, args) {
      const { recipients, ...campagne } = ouRefus(await detailCampagne(deps.campagnes.route, tenantId, identifiant(args, 'campaign_id')));
      // Un échec d'envoi, ou de remise (parti, puis refusé par Meta) : ce que compte `counts.failed`.
      const echecs = recipients.filter((r) => r.status === 'failed' || r.deliveryStatus === 'failed');
      const ouverte = renvoiOuvert(campagne.status, campagne.webhookId);
      return {
        ...campagne,
        echecs: echecs.slice(0, MAX_ECHECS_LUS).map((r) => ({
          recipient_id: r.id, contact_id: r.contactId, to: r.toE164, error: r.error, error_code: r.errorCode, delivery_error: r.deliveryError,
          renvoyable: ouverte && r.status === 'failed' && r.toE164 !== 'anonyme' && r.errorCode !== null && RETRYABLE_TEMPLATE_VAR_CODES.has(r.errorCode),
        })),
        echecs_tronques: Math.max(campagne.counts.failed, echecs.length) > Math.min(echecs.length, MAX_ECHECS_LUS),
      };
    },
  },
  {
    ...ficheOutilMcp('archive_campaign'),
    fonction: 'console',
    description: 'Archives a campaign (archived true), or brings it back from the archive (false), as the Campaigns page '
      + 'does: an archived campaign leaves the list, keeps its status, its recipients and its figures, and nothing is '
      + 'sent or stopped by it.',
    annotations: ecriture('Archive a campaign', true, false),
    entree: {
      type: 'object',
      properties: { campaign_id: CAMPAGNE_ID, archived: { type: 'boolean', description: 'true archives it, false brings it back.' } },
      required: ['campaign_id', 'archived'],
      additionalProperties: false,
    },
    ecran: () => LISTES.campagnes,
    async executer(deps, tenantId, args, personne) {
      signataire(personne);
      if (typeof args.archived !== 'boolean') throw new RefusOutil('paramètre « archived » : true ou false', 'invalid_args');
      return ouRefus(await archiverCampagne(deps.campagnes.route, tenantId, identifiant(args, 'campaign_id'), args.archived));
    },
  },
  {
    ...ficheOutilMcp('delete_campaign'),
    fonction: 'console',
    description: 'Deletes, for good, a campaign that never sent anything (a draft), as the Campaigns page does after its '
      + 'confirmation: it cannot be undone, and it is meant for an explicit request from the person. A campaign that has '
      + 'sent carries the history of its figures: it is refused, and archive_campaign puts it away instead.',
    annotations: ecriture('Delete a campaign that never sent', true, false),
    entree: { type: 'object', properties: { campaign_id: CAMPAGNE_ID }, required: ['campaign_id'], additionalProperties: false },
    ecran: () => LISTES.campagnes,
    async executer(deps, tenantId, args, personne) {
      signataire(personne);
      return ouRefus(await supprimerCampagne(deps.campagnes.route, tenantId, identifiant(args, 'campaign_id')));
    },
  },
  {
    ...ficheOutilMcp('retry_campaign_recipient'),
    fonction: 'console',
    description: `Prepares sending a campaign again to ONE failed recipient whose template variable failed, ${CODES_RENVOYABLES}, `
      + 'once fixed (set_contact_field): the variables are read again on the contact. Only for a campaign running or '
      + 'completed (renvoyable in get_campaign): elsewhere its run would send its whole waiting list, or nothing. Nothing '
      + 'is sent before an administrator clicks the button of go_live in the console; the click refuses if a variable is '
      + 'still missing. Returns the summary and go_live.',
    annotations: ecriture('Prepare sending a campaign again to a recipient', false, false),
    entree: {
      type: 'object',
      properties: {
        campaign_id: CAMPAGNE_ID,
        recipient_id: { type: 'string', format: 'uuid', minLength: 1, maxLength: 100, description: 'The failed recipient (get_campaign, echecs).' },
      },
      required: ['campaign_id', 'recipient_id'],
      additionalProperties: false,
    },
    ecran: () => LISTES.campagnes,
    async executer(deps, tenantId, args, personne) {
      const campagne = identifiant(args, 'campaign_id');
      const destinataireId = identifiant(args, 'recipient_id');
      const oui = valeurOuRefus(await proposer(deps.misesEnLigne, tenantId, personneRequise(personne), [{ type: 'renvoi_destinataire', campagne, destinataireId }]));
      return { campaign_id: campagne, recipient_id: destinataireId, recapitulatif: oui.recapitulatif, go_live: boutonDuOui(oui) };
    },
  },
];
