import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import type { DepsMcp, OutilMcp, ProprieteEntree } from './outils';
import { RefusOutil, valeurOuRefus } from './saisie';
import { ecriture, lecture, signataire } from './outils-agent';
import { CHAMPS_CIBLE_FILTRES, CHAMPS_CIBLE_IDENTIFIANTS, criteresDesFiltres, lireCibleMcp, segmentDesigne } from './cible';
import {
  creerSegment, modifierSegment, relireFiltres, supprimerSegment, type SegmentsEnregistresRouteDeps,
} from '../http/segments-enregistres';
import { MAX_NOM_SEGMENT, MAX_SEGMENTS_PAR_ESPACE, type SegmentEnregistre } from '../crm/segments-enregistres.pg';
import type { ContactFilters } from '../../web/lib/partage/contact-filters';
import { LISTES } from './ecran';

/**
 * LES SEGMENTS ENREGISTRÉS DEPUIS CLAUDE (lot 1 du CSM virtuel, B10, livraison 7g-5, plan
 * `docs/superpowers/plans/2026-11-26-csm-lot1-i-reste-du-lot.md`) : les quatre routes de la console, par les MÊMES gestes
 * (`creerSegment`, `modifierSegment`, `supprimerSegment`) et la MÊME relecture (`relireFiltres`), extraits de
 * `src/http/segments-enregistres.ts`. Rien n'y touche un contact : directs, au nom d'une personne pour écrire, fonction
 * `console` comme l'écran.
 * - Claude donne les critères de `find_contacts`, jamais les filtres de la console : ils passent d'abord par la cible
 *   commune (`lireCibleMcp`, tous ses contrôles), puis par ceux de la route (le nom, son unicité, le plafond par espace).
 * - Claude relit les critères sous la même forme (`criteresDesFiltres`, le chemin inverse de la cible), et un segment
 *   illisible avec la raison de sa relecture : il ne s'applique jamais.
 * - Appliquer un segment, c'est `saved_segment` dans la cible commune (`src/mcp/cible.ts`).
 */
export interface DepsSegmentsMcp {
  /** Les segments enregistrés : le MÊME dépôt que leur route (`PgSegmentsEnregistresStore`, passé entier : ses méthodes lisent `this`). */
  segmentsEnregistres: SegmentsEnregistresRouteDeps['store'];
}

/** Les critères d'un segment : ceux de `find_contacts`, sans `saved_segment` (un segment ne s'enregistre pas depuis un autre). */
const CRITERES: Record<string, ProprieteEntree> = Object.fromEntries(Object.entries(CHAMPS_CIBLE_FILTRES).filter(([k]) => k !== 'saved_segment'));

/**
 * Les critères que l'outil a reçus, et eux seuls ; aucun : `null`. Des identifiants de fiches passent aussi, pour que la
 * cible les refuse en le disant (un segment garde des critères, jamais une liste) : le serveur les refuse déjà, hors du
 * schéma de ces outils.
 */
function criteresDonnes(args: Record<string, unknown>): Record<string, unknown> | null {
  const c = Object.fromEntries([...Object.keys(CRITERES), ...Object.keys(CHAMPS_CIBLE_IDENTIFIANTS)]
    .filter((k) => args[k] !== undefined && args[k] !== null).map((k) => [k, args[k]]));
  return Object.keys(c).length > 0 ? c : null;
}

/** Les filtres de critères donnés, lus par la cible commune ENTIÈRE, comme `find_contacts` les lirait. */
async function filtresDesCriteres(deps: DepsMcp, tenantId: string, criteres: Record<string, unknown>): Promise<ContactFilters> {
  const fonctions = (await deps.offres.offreDe(tenantId)).droits.fonctions;
  const cible = await lireCibleMcp(criteres, fonctions, deps, tenantId, { identifiants: false });
  // `identifiants: false` : une liste de contacts est refusée avant, la cible est un jeu de filtres.
  if (!('filters' in cible)) throw new RefusOutil('un segment garde des critères, jamais une liste de contacts', 'invalid_args');
  return cible.filters;
}

/** Un segment tel que Claude le lit : ses critères sous la forme de `find_contacts`, ou illisible, et pourquoi. */
function segmentLu(s: SegmentEnregistre): Record<string, unknown> {
  const lu = relireFiltres(s.filtres);
  let criteres: Record<string, unknown> | null = null;
  let raison = lu.ok ? null : lu.raison;
  if (lu.ok) {
    try { criteres = criteresDesFiltres(lu.filtres); } catch (e) {
      if (!(e instanceof RefusOutil)) throw e;
      raison = e.message;
    }
  }
  return {
    id: s.id, name: s.nom, criteria: criteres, unreadable: criteres === null,
    ...(raison === null ? {} : { unreadable_reason: raison }),
    updated_at: s.modifieLe.toISOString(),
  };
}

const NOM: ProprieteEntree = {
  type: 'string', minLength: 1, maxLength: MAX_NOM_SEGMENT, pattern: '\\S',
  description: `The segment name, unique in the workspace (case ignored), ${MAX_NOM_SEGMENT} characters at most.`,
};
const DESIGNATION = (quoi: string): ProprieteEntree => ({ ...CHAMPS_CIBLE_FILTRES.saved_segment!, description: `The saved segment to ${quoi}: its id or its name, case ignored (list_saved_segments).` });

export const OUTILS_SEGMENTS: OutilMcp[] = [
  {
    ...ficheOutilMcp('list_saved_segments'),
    fonction: 'console',
    description: 'The saved segments of the workspace, as the Contacts page offers them (Saved segments), by name: each with '
      + 'its id, its criteria in the form of find_contacts, and updated_at. A saved segment keeps criteria, never a list of '
      + 'contacts: targeted with saved_segment (find_contacts, prepare_campaign, tag_contacts, set_contact_field), it reaches '
      + 'the contacts who match them at that moment. unreadable: its stored criteria no longer pass (a criterion withdrawn, a '
      + 'value no longer accepted); it never applies, and unreadable_reason says why. Not the Shopify segments '
      + '(shopify_segments), nor the Klaviyo segments (klaviyo_segments).',
    annotations: lecture('List saved segments'),
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps, tenantId) {
      return { segments: (await deps.segmentsEnregistres.lister(tenantId)).map(segmentLu) };
    },
  },
  {
    ...ficheOutilMcp('create_saved_segment'),
    fonction: 'console',
    description: 'Saves the criteria of a target under a name, as "Save as segment" does on the Contacts page: the criteria '
      + 'of find_contacts (at least one that selects, an exclusion never alone), never a list of contacts. They are checked '
      + 'as find_contacts checks them, then as the console checks a segment: the name is unique in the workspace (case '
      + `ignored), ${MAX_NOM_SEGMENT} characters at most, and a workspace keeps ${MAX_SEGMENTS_PAR_ESPACE} segments at most. `
      + 'Touches no contact and starts nothing; the whole team sees the segment in the console. To use it: saved_segment in '
      + 'find_contacts, prepare_campaign, tag_contacts or set_contact_field, which reach the contacts who match the criteria '
      + 'at that moment.',
    // Un segment de plus à chaque appel, ou un refus du nom déjà pris : pas idempotente. Rien ne sort de l'espace.
    annotations: ecriture('Save a segment', false, false),
    entree: {
      type: 'object',
      properties: { name: NOM, ...CRITERES },
      required: ['name'],
    },
    ecran: () => LISTES.contacts,
    async executer(deps, tenantId, args, personne) {
      const userId = signataire(personne);
      const criteres = criteresDonnes(args);
      if (criteres === null) throw new RefusOutil('aucun critère : un segment garde au moins un critère de find_contacts qui sélectionne', 'invalid_args');
      const filtres = await filtresDesCriteres(deps, tenantId, criteres);
      // Les contrôles de la route, par son geste : le nom, son unicité sans la casse, le plafond par espace.
      return segmentLu(valeurOuRefus(await creerSegment(deps.segmentsEnregistres, tenantId, { nom: args.name, filtres }, userId)));
    },
  },
  {
    ...ficheOutilMcp('update_saved_segment'),
    fonction: 'console',
    description: 'Renames a saved segment, or replaces its criteria, as Rename and Replace do on the Contacts page. Only the '
      + 'fields provided change: name renames; criteria, when at least one is given, replace ALL the criteria of the segment, '
      + 'so they describe the whole target (list_saved_segments shows the current ones in this form). Same checks as '
      + 'create_saved_segment. Touches no contact and starts nothing: a campaign already prepared keeps its recipients.',
    // Renommer ou remplacer par la même chose ne change rien de plus ; rien ne sort de l'espace.
    annotations: ecriture('Update a saved segment', true, false),
    entree: {
      type: 'object',
      properties: { saved_segment: DESIGNATION('change'), name: { ...NOM, description: `${NOM.description} Omitted: the name stays.` }, ...CRITERES },
      required: ['saved_segment'],
    },
    ecran: () => LISTES.contacts,
    async executer(deps, tenantId, args, personne) {
      signataire(personne);
      const renomme = args.name !== undefined && args.name !== null;
      const criteres = criteresDonnes(args);
      if (!renomme && criteres === null) throw new RefusOutil('rien à modifier : name, ou les critères qui remplacent ceux du segment', 'invalid_args');
      const segment = await segmentDesigne(deps, tenantId, args.saved_segment);
      const filtres = criteres === null ? undefined : await filtresDesCriteres(deps, tenantId, criteres);
      const r = await modifierSegment(deps.segmentsEnregistres, tenantId, segment.id, {
        ...(renomme ? { nom: args.name } : {}),
        ...(filtres === undefined ? {} : { filtres }),
      });
      return segmentLu(valeurOuRefus(r));
    },
  },
  {
    ...ficheOutilMcp('delete_saved_segment'),
    fonction: 'console',
    description: 'Deletes a saved segment for the whole team, as Delete does on the Contacts page: only its criteria go, no '
      + 'contact is touched and nothing stops (a campaign already prepared keeps its recipients). It cannot be undone.',
    // Supprimer deux fois ne supprime rien de plus (le second appel ne trouve plus le segment) ; rien ne sort de l'espace.
    annotations: ecriture('Delete a saved segment', true, false),
    entree: {
      type: 'object',
      properties: { saved_segment: DESIGNATION('delete') },
      required: ['saved_segment'],
      additionalProperties: false,
    },
    ecran: () => LISTES.contacts,
    async executer(deps, tenantId, args, personne) {
      signataire(personne);
      const segment = await segmentDesigne(deps, tenantId, args.saved_segment);
      valeurOuRefus(await supprimerSegment(deps.segmentsEnregistres, tenantId, segment.id));
      return { deleted: true, id: segment.id, name: segment.nom };
    },
  },
];
