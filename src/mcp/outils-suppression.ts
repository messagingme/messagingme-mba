import { FICHES_DE_L_APERCU, MAX_FICHES_PAR_SUPPRESSION, ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import type { DepsMcp, OutilMcp, ProprieteEntree } from './outils';
import { RefusOutil, limiteEntiere } from './saisie';
import { CHAMPS_CIBLE_FILTRES, CHAMPS_CIBLE_IDENTIFIANTS, MAX_IDENTIFIANTS_CIBLE, lireCibleMcp } from './cible';
import { ecriture, LOURDE, plafondCouteux, signataire } from './outils-agent';
import type { BulkTarget, FicheASupprimer } from '../crm/contact-store.pg';
import { DROITS, type Fonction } from '../offres/offres';
import { numeroMasque } from '../emails-produit/alertes';
import { effacerContacts, type DepsEffacement } from '../crm/effacement';
import { LimiteOffreError, corpsRefusLimite } from '../offres/refus';
import { LISTES } from './ecran';

/**
 * LA SUPPRESSION DE CONTACTS EN MASSE DEPUIS CLAUDE (plan `docs/superpowers/plans/2026-10-26-free-au-dela-de-100-contacts.md`,
 * décisions de Julien du 2026-10-26) : un espace revenu en Free au-delà de sa limite ne crée plus rien, et un nouveau
 * client qui écrit n'y entre pas, tant qu'il n'a pas supprimé ce qui dépasse. La Free n'a pas la console : c'est Claude
 * qui supprime, d'un coup, une sélection (les plus anciens, une étiquette, une liste).
 *
 * 🔴 PAS DE CRITÈRE D'INACTIVITÉ (relecture du lot, 2026-10-26). Le seul « dernier message » qu'on ait est celui des fils
 * (`conversations.last_message_at`), or la conservation les purge (30 jours en Free) et la déconnexion du numéro les
 * efface tous : un client qui a écrit il y a trois mois paraîtrait « jamais actif », et l'outil effacerait des clients
 * actifs. `inactive_days` est donc une clé inconnue, refusée comme les autres. L'inactivité reviendra quand la fiche
 * gardera sa propre date de dernier message (`todo.md`).
 *
 * 🔴 CLAUDE SUPPRIME LUI-MÊME (décision de Julien du 2026-12-17) : le oui de B8 (un clic dans la console) est retiré,
 * il renvoyait vers la console un client Free qui n'en a pas. `prepare_contacts_deletion` montre le compte et un
 * échantillon sans rien effacer ; `delete_contacts` reçoit la MÊME sélection et efface par `effacerContacts`, l'effacement
 * de la purge de la console et de `DELETE /v1/contacts/{id}` : la même limite du jour (levée tant que l'espace dépasse sa
 * limite de contacts, `QuotaSuppressions`), la même purge, le même retrait chez l'agent de Meta, une ligne d'audit
 * `contact.purged` par fiche, signée de la personne du jeton. Les oui de suppression déjà proposés restent cliquables
 * dans la console jusqu'à leur expiration (`src/mise-en-ligne/envois.ts`).
 *
 * 🔴 Une personne nommée (`exigePersonne`, un jeton OAuth d'administrateur, jamais une clé d'API) : une clé branchée sur un
 * agent qui lit des messages de clients ne doit pas pouvoir effacer l'espace sur l'injection d'un message. Ouverts à
 * toutes les offres : c'est la Free qui en a besoin.
 */

// Les fiches au plus par appel (`MAX_FICHES_PAR_SUPPRESSION`) et celles de l'aperçu (`FICHES_DE_L_APERCU`) viennent du
// catalogue partagé : la documentation publique les cite.
/** La limite du jour de la Free, lue dans la grille, que les descriptions citent. */
const SUPPRESSIONS_DU_JOUR = DROITS.base.limites.suppressionsJour ?? 0;

export interface DepsSuppressionMcp {
  /** Les fiches vivantes d'une sélection, DANS l'espace, les plus anciennes d'abord (`PgContactStore.selectionAEffacer`). */
  selection(tenantId: string, cible: BulkTarget, limite: number): Promise<FicheASupprimer[]>;
  /** L'effacement de la purge de la console (`effacerContacts`), les MÊMES objets. */
  effacement: DepsEffacement;
}

/** Les critères d'une sélection : ceux de la cible d'une campagne, sans l'analyse ni les conversations, et `oldest`. */
const CLES_DE_SELECTION = ['tags', 'tag_mode', 'opt_in', 'contact_ids', 'oldest'] as const;

/** Les paramètres de la sélection, annoncés par les deux outils. Toute borne appliquée ici y figure. */
const CHAMPS_DE_SELECTION: Record<(typeof CLES_DE_SELECTION)[number], ProprieteEntree> = {
  tags: { ...CHAMPS_CIBLE_FILTRES.tags!, description: 'Contacts carrying these tags.' },
  tag_mode: CHAMPS_CIBLE_FILTRES.tag_mode!,
  opt_in: { ...CHAMPS_CIBLE_FILTRES.opt_in!, description: 'Marketing consent of the contacts: opted_in, opted_out (they replied STOP) or unknown.' },
  contact_ids: {
    ...CHAMPS_CIBLE_IDENTIFIANTS.contact_ids!,
    description: `Contacts by id (contact_id of list_conversations, id of search_contacts), ${MAX_IDENTIFIANTS_CIBLE} at most. `
      + 'Not combined with tags or opt_in; oldest narrows them.',
  },
  oldest: {
    type: 'integer', minimum: 1, maximum: MAX_FICHES_PAR_SUPPRESSION,
    description: 'Keeps the N oldest contacts of the selection, by creation date.',
  },
};

/** L'analyse n'est pas un critère de ces outils : `lireCibleMcp` ne reçoit aucune fonction à ouvrir. */
const SANS_ANALYSE: ReadonlySet<Fonction> = new Set();

const present = (v: unknown): boolean => v !== undefined && v !== null;

/** Une sélection lue, avant toute lecture en base. */
interface SelectionLue {
  args: Record<string, unknown>;
  parCible: boolean;
  plusAnciennes: number | null;
}

/**
 * Lit une sélection, sans rien lire en base. 🔴 Une clé inconnue est REFUSÉE, jamais ignorée : un critère jeté (une
 * analyse, des conversations, une inactivité) élargirait ce qu'on efface. Sans aucun critère, refusée : ce ne sera jamais
 * « tout l'espace ».
 */
function lireSelection(args: Record<string, unknown>): SelectionLue {
  const permises: readonly string[] = CLES_DE_SELECTION;
  const inconnues = Object.keys(args).filter((k) => !permises.includes(k));
  if (inconnues.length > 0) throw new RefusOutil(`paramètre inconnu : ${inconnues.join(', ')} (la sélection se fait par ${permises.join(', ')})`, 'invalid_args');
  if (present(args.tag_mode) && !present(args.tags)) throw new RefusOutil('paramètre « tag_mode » : il ne vaut qu’avec tags', 'invalid_args');
  if (Array.isArray(args.tags) && args.tags.length === 0) throw new RefusOutil('paramètre « tags » : au moins une étiquette, ou pas de paramètre', 'invalid_args');
  const plusAnciennes = present(args.oldest) ? limiteEntiere(args.oldest, 'oldest', 1, MAX_FICHES_PAR_SUPPRESSION) : null;
  const parCible = ['tags', 'opt_in', 'contact_ids'].some((k) => present(args[k]));
  if (!parCible && plusAnciennes === null) {
    throw new RefusOutil('précisez au moins un critère : tags, opt_in, contact_ids ou oldest', 'invalid_args');
  }
  return { args, parCible, plusAnciennes };
}

/**
 * Les fiches d'une sélection, DANS l'espace. La cible passe par l'analyseur des campagnes (`lireCibleMcp`, donc
 * `parseBulkTarget`) ; sans aucun de ses critères, c'est tout l'espace, que `oldest` resserre.
 */
async function resoudreSelection(deps: DepsMcp, tenantId: string, s: SelectionLue): Promise<FicheASupprimer[]> {
  const cible: BulkTarget = s.parCible
    ? await lireCibleMcp(s.args, SANS_ANALYSE, deps, tenantId, { identifiants: true })
    : { filters: {}, excludeIds: [] };
  // Une de plus que le plafond, sans `oldest` : c'est elle qui dit que la sélection le dépasse.
  const fiches = await deps.suppression.selection(tenantId, cible, s.plusAnciennes ?? MAX_FICHES_PAR_SUPPRESSION + 1);
  if (fiches.length > MAX_FICHES_PAR_SUPPRESSION) {
    throw new RefusOutil(`cette sélection compte plus de ${MAX_FICHES_PAR_SUPPRESSION} contacts : resserrez-la (oldest, tags), `
      + `${MAX_FICHES_PAR_SUPPRESSION} au plus par appel`, 'too_large');
  }
  return fiches;
}

const PLAFOND_DU_JOUR = `In Free, deletions are capped at ${SUPPRESSIONS_DU_JOUR} a day while the workspace is within its contact `
  + 'limit, and not capped while it is above it (get_plan: contactsEnTrop, the contacts above the limit).';

export const OUTILS_SUPPRESSION: OutilMcp[] = [
  {
    ...ficheOutilMcp('prepare_contacts_deletion'),
    fonction: null,
    description:
      'Shows what a deletion of contacts would remove, WITHOUT deleting anything: how many contacts the selection '
      + `holds and ${FICHES_DE_L_APERCU} of them at most (name, masked number, creation date). Show it to the person, then `
      + 'call delete_contacts with the same selection once they agree. The selection: tags (all or any), marketing '
      + 'consent or a list of contact_ids, narrowed or not by oldest (the oldest contacts of the selection, by creation '
      + `date). At least one criterion is required, and a selection of more than ${MAX_FICHES_PAR_SUPPRESSION} contacts is `
      + `refused: oldest narrows it. A deleted contact is never counted. ${PLAFOND_DU_JOUR} ${LOURDE}`,
    // Rien n'est effacé ni ne part chez un tiers. Gardée au scope `mcp:write` et au nom d'une personne, comme l'effacement
    // qu'elle précède : la règle du répertoire de Claude fait d'une écriture un geste destructeur (`AnnotationsMcp`).
    annotations: ecriture('Preview a contact deletion', true, false),
    entree: { type: 'object', properties: { ...CHAMPS_DE_SELECTION }, additionalProperties: false },
    ecran: () => LISTES.contacts,
    async executer(deps, tenantId, args, personne) {
      signataire(personne);
      const selection = lireSelection(args);
      // Le plafond des opérations coûteuses, comme `prepare_campaign` : la sélection lit jusqu'au plafond de fiches, plus une.
      await plafondCouteux(deps, tenantId);
      const fiches = await resoudreSelection(deps, tenantId, selection);
      if (fiches.length === 0) throw new RefusOutil('aucun contact de cet espace ne correspond à cette sélection : rien à supprimer', 'conflict');
      return {
        count: fiches.length,
        // Les plus anciennes d'abord, comme la sélection : un numéro masqué, jamais entier (plan).
        sample: fiches.slice(0, FICHES_DE_L_APERCU).map((f) => ({
          name: f.profileName, phone: numeroMasque(f.phoneE164 ?? f.bsuid ?? ''), created_at: f.createdAt,
        })),
        a_savoir: 'Rien n’a été supprimé. La suppression est définitive : chaque fiche part avec ses conversations, ses messages '
          + 'et son analyse. Montre l’échantillon à la personne ; si elle confirme, delete_contacts avec la même sélection supprime.',
      };
    },
  },
  {
    ...ficheOutilMcp('delete_contacts'),
    fonction: null,
    description:
      'Deletes a selection of contacts, for good: each contact is erased with its conversations, messages and analysis, as '
      + 'by the deletion of the console, and a contact who replied STOP stays unsubscribed if they come back. Irreversible: '
      + 'call prepare_contacts_deletion first with the same selection, show its summary, and delete only once the person '
      + 'agrees. The selection: tags (all or any), marketing consent or a list of contact_ids (exact), narrowed or not by '
      + 'oldest. At least one criterion is required, and a selection of more than '
      + `${MAX_FICHES_PAR_SUPPRESSION} contacts is refused: oldest narrows it. Returns how many contacts, conversations and `
      + `messages were deleted. ${PLAFOND_DU_JOUR} ${LOURDE}`,
    // Un second appel efface ce que la sélection désigne ALORS : pas idempotente. Monde ouvert : la purge retire aussi les
    // contacts de la liste de l'agent de Meta, chez Meta (comme `control_conversation`).
    annotations: ecriture('Delete contacts', false, true),
    entree: { type: 'object', properties: { ...CHAMPS_DE_SELECTION }, additionalProperties: false },
    ecran: () => LISTES.contacts,
    async executer(deps, tenantId, args, personne) {
      const userId = signataire(personne);
      const selection = lireSelection(args);
      await plafondCouteux(deps, tenantId);
      const fiches = await resoudreSelection(deps, tenantId, selection);
      if (fiches.length === 0) throw new RefusOutil('aucun contact de cet espace ne correspond à cette sélection : rien à supprimer', 'conflict');
      const ids = fiches.map((f) => f.id);
      // L'effacement partagé : la limite du jour d'abord, tout ou rien (levée au-delà de la limite de contacts), puis la purge.
      const e = await effacerContacts(deps.suppression.effacement, tenantId, ids);
      if (!e.ok) {
        const c = corpsRefusLimite(new LimiteOffreError(tenantId, 'suppressionsJour', e.max));
        throw new RefusOutil(c.error, 'plan_limit', { cause: c.code, action: c.upgradeUrl });
      }
      // L'audit de la purge de la console, une ligne par fiche, au mieux : un journal en panne ne défait pas l'effacement.
      for (const id of ids) {
        try {
          await deps.journal(tenantId, { userId, email: null }, 'contact.purged', { kind: 'contact', id }, { lot: ids.length, via: 'mcp', effacement: e.bilan.effacement });
        } catch (err) {
          // eslint-disable-next-line no-console
          console.error('audit ignoré:', err);
        }
      }
      // Le retrait chez l'agent de Meta part en fond, suivi (`effacerContacts`) : il ne retient pas la réponse.
      e.retirerChezMeta();
      return { deleted: e.bilan.purges, conversations: e.bilan.conversations, messages: e.bilan.messages };
    },
  },
];
