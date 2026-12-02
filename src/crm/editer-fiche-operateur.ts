import { z } from 'zod';
import type { AuditSink } from '../audit/journal';
import { tenter } from '../lib/tenter';
import { objetOuNull } from '../webhooks/json';
import { messageDe } from '../lib/erreur';
import type { ContactRow } from './contact-store.pg';
import { canonicalizeFieldValue, defPourEcriture, refusSaisieJson, validateFieldValue, type ChampsPourEcriture } from './fields';
import { nettoyerEtiquettes, type PoseEtiquette } from './poser-etiquette';

/** L'écriture atomique fournie par le dépôt de contacts au cas d'usage opérateur. */
export interface ContactsEditionOperateur {
  applyEdits(
    tenantId: string,
    contactId: string,
    edits: {
      fields: Record<string, string>;
      removeFields?: string[];
      addTags: string[];
      removeTags: string[];
      profileName?: string | null;
      optInStatus?: 'opted_in' | 'opted_out';
    },
  ): Promise<{ contact: ContactRow; addedTags: string[]; consentementChange: boolean } | null>;
}

export interface DepsEditionFicheOperateur extends ChampsPourEcriture {
  contacts: ContactsEditionOperateur;
  audit: AuditSink;
  etiquettes: Pick<PoseEtiquette, 'apresPose'>;
}

export interface DemandeEditionFicheOperateur {
  tenantId: string;
  contactId: string;
  acteur: { userId: string | null; email: string | null };
  /** Corps venant de l'adapter. Le module le considère comme une donnée non fiable. */
  entree: unknown;
}

export type IssueEditionFicheOperateur =
  | { statut: 'modifiee'; contact: ContactRow }
  | { statut: 'inconnue' }
  | { statut: 'invalide'; erreur: string };

export interface EditionFicheOperateur {
  editer(demande: DemandeEditionFicheOperateur): Promise<IssueEditionFicheOperateur>;
}

/**
 * Les bornes de l'édition, au-delà desquelles la console coupe : le nom d'une fiche, et les champs vidés d'un coup.
 * Exportées pour `update_contact` (B10, livraison 7g-4), qui refuse au-delà, et l'annonce dans son schéma.
 */
export const LONGUEUR_MAX_NOM_FICHE = 200;
export const CHAMPS_A_RETIRER_MAX = 50;

/**
 * Une liste d'étiquettes reçue de la console : une liste, nettoyée comme toute pose et bornée à 50 ; sinon aucune. Une
 * instance par champ : chaque champ se lit par SA part du schéma.
 */
const etiquettesDe = () => z.array(z.unknown()).catch([]).transform((valeur) => nettoyerEtiquettes(valeur.map(String), 50));

/**
 * LA SAISIE DE L'ÉDITION D'UNE FICHE (B10, livraison 8c-3), exportée pour la parité des champs : le corps de
 * `PATCH .../contacts/:contactId`, et ce que donne `update_contact`. Les tolérances de la lecture d'avant restent : des
 * champs ou des listes qui n'ont pas leur forme ne posent rien, chaque valeur de champ se lit par sa forme texte (et se
 * juge au type du champ, plus loin), une étiquette ou une clé à retirer aussi, sans ses blancs ; un nom vide efface le nom,
 * et un nom trop long se coupe. Ne se refusent ici qu'un nom qui n'est ni un texte ni `null`, et un consentement autre que
 * les deux permis.
 */
export const saisieFicheOperateur = z.object({
  fields: z.record(z.string(), z.unknown()).catch({}),
  addTags: etiquettesDe(),
  removeTags: etiquettesDe(),
  // Les clés à retirer restent permises sans définition : c'est la sortie d'un champ devenu orphelin.
  removeFields: z.array(z.unknown()).catch([]).transform((valeur) => [
    ...new Set(valeur.map(String).map((cle) => cle.trim()).filter((cle) => cle !== '')),
  ].slice(0, CHAMPS_A_RETIRER_MAX)),
  profileName: z.string().nullable().optional()
    .transform((nom) => (typeof nom === 'string' ? nom.trim().slice(0, LONGUEUR_MAX_NOM_FICHE) || null : nom)),
  optInStatus: z.enum(['opted_in', 'opted_out']).optional(),
});

/**
 * Le cas d'usage de l'édition opérateur d'une fiche. Il possède la préparation, l'écriture et les effets qui ne
 * doivent arriver qu'après son succès. L'adapter HTTP ne décide plus de leur ordre.
 */
export function creerEditionFicheOperateur(deps: DepsEditionFicheOperateur): EditionFicheOperateur {
  return {
    async editer({ tenantId, contactId, acteur, entree }) {
      // L'entrée se lit par son schéma (`saisieFicheOperateur`, B10, 8c-3), un champ après l'autre, dans l'ordre de la
      // lecture d'avant : un champ inconnu refusé avant un nom illisible, une conversion qui lèverait à sa place d'avant.
      // ⚠️ Un à un, pour tenir cet ordre : un champ ajouté à l'entrée entre donc ici par `saisieFicheOperateur.shape`,
      // jamais lu par `b.x`, sinon la parité comparerait à l'outil un schéma qui ne le dit pas.
      const b = objetOuNull(entree) ?? {};
      const s = saisieFicheOperateur.shape;
      const rawFields = s.fields.safeParse(b.fields).data ?? {};
      const addTags = s.addTags.safeParse(b.addTags).data ?? [];
      const removeTags = s.removeTags.safeParse(b.removeTags).data ?? [];
      const fields: Record<string, string> = {};

      for (const [key, raw] of Object.entries(rawFields)) {
        const def = await defPourEcriture(deps, tenantId, key);
        if (!def) return { statut: 'invalide', erreur: `champ inconnu : ${key}` };
        const refusJson = refusSaisieJson(def.type, def.label);
        if (refusJson !== null) return { statut: 'invalide', erreur: refusJson };
        const valeur = String(raw);
        if (!validateFieldValue(def.type, valeur)) {
          return { statut: 'invalide', erreur: `valeur invalide pour « ${def.label} » (${def.type})` };
        }
        fields[key] = canonicalizeFieldValue(def.type, valeur);
      }

      const removeFields = s.removeFields.safeParse(b.removeFields).data ?? [];
      const nomLu = s.profileName.safeParse(b.profileName);
      if (!nomLu.success) return { statut: 'invalide', erreur: 'profileName invalide' };
      const profileName = nomLu.data;
      const consentementLu = s.optInStatus.safeParse(b.optInStatus);
      if (!consentementLu.success) return { statut: 'invalide', erreur: 'consentement invalide (opted_in | opted_out)' };
      const optInStatus = consentementLu.data;

      if (Object.keys(fields).length === 0 && removeFields.length === 0 && addTags.length === 0
        && removeTags.length === 0 && profileName === undefined && optInStatus === undefined) {
        return { statut: 'invalide', erreur: 'rien à modifier (fields / removeFields / addTags / removeTags / profileName / optInStatus)' };
      }

      const updated = await deps.contacts.applyEdits(tenantId, contactId, {
        fields,
        removeFields,
        addTags,
        removeTags,
        ...(profileName !== undefined ? { profileName } : {}),
        ...(optInStatus !== undefined ? { optInStatus } : {}),
      });
      if (!updated) return { statut: 'inconnue' };

      if (optInStatus !== undefined && updated.consentementChange) {
        await tenter('audit ignoré:', () => deps.audit(
          tenantId,
          acteur,
          optInStatus === 'opted_in' ? 'contact.optin' : 'contact.optout',
          { kind: 'contact', id: contactId },
          { source: 'fiche' },
        ));
      }

      if (addTags.length > 0) {
        const pose = {
          posees: addTags.filter((tag) => updated.contact.tags.includes(tag)),
          nouvelles: updated.addedTags,
        };
        await deps.etiquettes.apresPose(tenantId, contactId, pose, { publier: true }).catch((err: unknown) => {
          // eslint-disable-next-line no-console
          console.error('publication « tag ajouté » ignorée (best-effort):', messageDe(err));
        });
      }

      return { statut: 'modifiee', contact: updated.contact };
    },
  };
}
