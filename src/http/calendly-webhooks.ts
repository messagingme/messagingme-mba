import type { FastifyInstance, FastifyRequest } from 'fastify';
import { verifierSignatureCalendly } from '../calendly/signature';
import { journaliser } from '../lib/journal';
import { schemaInviteCalendly, schemaLivraisonCalendly, type EvenementInvite, type InviteCalendly } from '../calendly/traitement';

/**
 * LA RÉCEPTION DES WEBHOOKS CALENDLY (tâche 4 du plan `2026-12-04-integration-calendly.md`). Classe `signature-service` :
 * ni garde, ni étape d'espace, ni étape d'offre ; l'autorité est la signature de Calendly, faite avec la clé de
 * l'abonnement du compte (`Calendly-Webhook-Signature`, `src/calendly/signature.ts`). Le traitement vérifie l'offre de
 * l'espace lui-même.
 *
 * Les réponses, et ce que Calendly en fait (relevé le 2026-12-04, « Webhooks overview ») :
 *   - 401 : signature absente, fausse ou périmée, ou un compte qui n'a pas (encore) de clé ou plus de branchement : un
 *     abonnement tout juste créé dont la clé n'est pas encore rangée, ou un compte que la surveillance va effacer.
 *     Calendly réessaie, puis désactive l'abonnement au bout de 24 h ;
 *   - 410 : la ligne du compte a disparu chez nous (débranché partout, effacé par la surveillance). 🔴 Calendly SUPPRIME
 *     alors l'abonnement sur-le-champ : c'est voulu pour un abonnement orphelin, et JAMAIS rendu pour un compte qui existe
 *     (une panne de lecture rend 500, pas 410) ;
 *   - 500 : une panne de notre côté ; Calendly réessaie pendant 24 h ;
 *   - 200 : rangé, ou ignoré exprès (un autre événement, un invité sans notre marque, une livraison illisible mais
 *     signée : la rejouer ne la rendrait pas lisible).
 * Le traitement se fait DANS la requête, comme Shopify et Stripe : quelques écritures, bien sous les 15 s de Calendly.
 */
export interface CalendlyWebhooksRouteDeps {
  /** Le compte d'un abonnement : sa clé de signature (chiffrée) et le nombre d'espaces qui l'ont branché. */
  compte(compteId: string): Promise<{ cleSignatureChiffree: string | null; branchements: number } | null>;
  dechiffrer(chiffre: string): string;
  traiter(compteId: string, evenement: EvenementInvite, invite: InviteCalendly): Promise<unknown>;
  noterReception(compteId: string): Promise<void>;
  maintenant?: () => number;
}

type AvecCorpsBrut = FastifyRequest & { rawBody?: Buffer };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EVENEMENTS: Record<string, EvenementInvite> = { 'invitee.created': 'cree', 'invitee.canceled': 'annule' };

export function registerCalendlyWebhooks(app: FastifyInstance, deps: CalendlyWebhooksRouteDeps): void {
  const maintenant = deps.maintenant ?? (() => Date.now());

  app.post('/calendly/webhooks/:compteId', async (req, reply) => {
    // L'en-tête d'abord : une requête qui n'en porte aucun ne coûte pas une lecture en base.
    const entete = req.headers['calendly-webhook-signature'];
    const signature = Array.isArray(entete) ? entete[0] : entete;
    if (!signature || signature.trim() === '') return reply.code(401).send({ error: 'signature absente' });

    const compteId = (req.params as { compteId?: unknown }).compteId;
    if (typeof compteId !== 'string' || !UUID.test(compteId)) return reply.code(410).send({ error: 'abonnement inconnu' });
    const compte = await deps.compte(compteId);
    if (!compte) return reply.code(410).send({ error: 'abonnement inconnu' });
    if (compte.branchements === 0 || !compte.cleSignatureChiffree) return reply.code(401).send({ error: 'abonnement pas prêt' });

    const brut = (req as AvecCorpsBrut).rawBody;
    if (!brut) return reply.code(401).send({ error: 'signature fausse' });
    const verdict = verifierSignatureCalendly(signature, brut, deps.dechiffrer(compte.cleSignatureChiffree), maintenant());
    if (verdict !== 'ok') return reply.code(401).send({ error: `signature ${verdict}` });

    await deps.noterReception(compteId);
    const livraison = schemaLivraisonCalendly.safeParse(req.body);
    const evenement = livraison.success ? EVENEMENTS[livraison.data.event] : undefined;
    if (!livraison.success || !evenement) return reply.code(200).send({ ok: true, ignore: 'evenement' });
    const invite = schemaInviteCalendly.safeParse(livraison.data.payload);
    if (!invite.success) {
      journaliser('warn', 'calendly_livraison_illisible', { compteId, evenement });
      return reply.code(200).send({ ok: true, ignore: 'illisible' });
    }
    await deps.traiter(compteId, evenement, invite.data);
    return reply.code(200).send({ ok: true });
  });
}
