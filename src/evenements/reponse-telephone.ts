import { createHash } from 'node:crypto';
import { distribuerEvenementEspace, type DepsDistributionEspace } from './distribution';
import { TYPE_REPONSE_TELEPHONE, donneesReponseTelephone, idEvenement, type ContactPublic } from './types';

/**
 * LA RÉPONSE TAPÉE SUR LE TÉLÉPHONE, ENVOYÉE À L'APPLICATION DU CLIENT (`message.sent_from_phone`, plan
 * `docs/superpowers/plans/2026-12-31-reponse-du-telephone-dans-les-webhooks.md`). Un espace en coexistence garde son
 * application WhatsApp Business : sans cet événement, son outil ignore que la personne a déjà répondu.
 *
 * 🔴 À partir du Solo (décision de Julien du 2026-12-31). L'abonnement est déjà refusé en Free (`src/evenements/gestion.ts`) ;
 * la porte est relue ici pour un espace revenu en Free, dont l'adresse garde le type coché.
 */
export interface ReponseTelephone {
  waId: string;
  /** L'identifiant du message chez Meta : il rend l'événement stable, un écho redélivré ne part pas deux fois. */
  messageId: string;
  type: string;
  /** Le texte, ou la légende d'un média ; `null` quand il n'y en a pas. */
  texte: string | null;
  /** L'instant où le message est parti du téléphone. */
  le: string;
}

export interface DepsReponseTelephone {
  distribution: DepsDistributionEspace;
  /** L'offre de l'espace comprend-elle cet événement ? */
  ouverte(tenantId: string): Promise<boolean>;
  /** 🔴 Filtrées sur l'espace, toutes les deux. */
  fiche(tenantId: string, waId: string): Promise<ContactPublic | null>;
  conversationId(tenantId: string, waId: string): Promise<string | null>;
}

/** Rend le nombre d'envois neufs : 0 quand personne ne s'est abonné, quand l'offre ne le comprend pas, ou sans fiche. */
export function creerEnvoiReponseTelephone(deps: DepsReponseTelephone): (tenantId: string, m: ReponseTelephone) => Promise<number> {
  return async (tenantId, m) => {
    // D'abord l'abonnement : la plupart des espaces n'en ont pas, et cette lecture est alors la seule.
    const adresses = await deps.distribution.adresses(tenantId);
    if (!adresses.some((a) => a.ia === null && a.types.includes(TYPE_REPONSE_TELEPHONE))) return 0;
    if (!(await deps.ouverte(tenantId))) return 0;
    const [contact, conversationId] = await Promise.all([deps.fiche(tenantId, m.waId), deps.conversationId(tenantId, m.waId)]);
    // 🔴 Sans fiche, rien ne part : l'effacement du contact ne retrouverait pas la ligne d'envoi, qui porte son numéro et le texte.
    if (contact === null) return 0;
    return distribuerEvenementEspace(deps.distribution, tenantId, {
      id: idEvenement(createHash('sha256').update(`${TYPE_REPONSE_TELEPHONE}:${m.messageId}`).digest('hex').slice(0, 32)),
      type: TYPE_REPONSE_TELEPHONE,
      le: m.le,
      data: donneesReponseTelephone({ contact, conversationId, messageId: m.messageId, type: m.type, texte: m.texte }),
      contactId: contact.id,
    });
  };
}
