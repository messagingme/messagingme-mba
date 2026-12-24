import type { FastifyInstance } from 'fastify';
import { DELAI_IMPAYE_AGENCE_JOURS, PRIX_AGENCE_HT_CENTIMES, totalMensuelCentimes } from '../agences/prix';
import type { AbonnementAgence } from '../agences/abonnement.pg';
import { makeJournal, type AuditSink } from '../audit/journal';
import { gardeEtendue, type Guard, type PreHandler } from '../auth/middleware';
import { corpsDuRefus, type Issue, type Refus } from '../lib/issue';
import { espaceVerifie } from './scope';

/**
 * DEVENIR UNE AGENCE (0380) : la page `/agence` de la console, où un espace paie son abonnement et devient une agence sans que
 * personne n'intervienne. Administrateurs seulement ; ouverte à la Free, qui est l'état d'un espace neuf et d'une agence
 * suspendue. Ces routes n'ouvrent rien elles-mêmes : seul le webhook signé de Stripe le fait.
 */
export interface AgenceRouteDeps {
  /** L'offre est-elle en vente pour cette personne (en mode test, un exploitant seulement) ? */
  enVente(payeur: string): Promise<boolean>;
  /** L'agence de cet espace, `null` s'il n'en est pas une ; `parNous` : suspendue par nous, pas par son paiement. */
  agence(tenantId: string): Promise<{ nom: string; suspendue: boolean; parNous: boolean } | null>;
  abonnement(tenantId: string): Promise<AbonnementAgence | null>;
  /** `refusDevenirAgence` (`src/stripe/agence.ts`). */
  refus(tenantId: string): Promise<Refus | null>;
  payer(tenantId: string, payeur: string): Promise<Issue<{ url: string }>>;
  /** Le portail de Stripe : carte, factures, résiliation. */
  portail(tenantId: string, payeur: string): Promise<Issue<{ url: string }>>;
  /** Le cache de l'offre de CETTE copie : la page qui attend son paiement voit le menu « Clients » dès l'agence ouverte. */
  invaliderOffre(tenantId: string): void;
  audit: AuditSink;
}

const jour = (d: Date | null): string | null => d?.toISOString() ?? null;

export function registerAgence(app: FastifyInstance, deps: AgenceRouteDeps, garde: Guard, limiteCouteuse?: PreHandler): void {
  const lourd = gardeEtendue(garde, limiteCouteuse);
  const journal = makeJournal(deps.audit);

  app.get('/tenants/:tenantId/agence', { preHandler: garde }, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const [enVente, agence, a, non] = await Promise.all([
      deps.enVente(req.auth?.userId ?? ''), deps.agence(tenant), deps.abonnement(tenant), deps.refus(tenant),
    ]);
    if (agence !== null) deps.invaliderOffre(tenant);
    return reply.code(200).send({
      enVente,
      prix: PRIX_AGENCE_HT_CENTIMES,
      agence,
      abonnement: a && {
        statut: a.statut, solo: a.solo, pro: a.pro, totalCentimes: totalMensuelCentimes(a),
        periodeFin: jour(a.periodeFin), finPrevueLe: jour(a.finPrevueLe),
        // Le jour de la suspension, tant que l'impayé court.
        coupureLe: a.enRetardLe && a.finRaison !== 'resiliation' ? jour(new Date(a.enRetardLe.getTime() + DELAI_IMPAYE_AGENCE_JOURS * 86_400_000)) : null,
      },
      refus: non && corpsDuRefus(non),
    });
  });

  for (const geste of ['paiement', 'portail'] as const) {
    app.post(`/tenants/:tenantId/agence/${geste}`, lourd, async (req, reply) => {
      const tenant = espaceVerifie(req);
      const payeur = req.auth?.userId ?? '';
      const r = geste === 'paiement' ? await deps.payer(tenant, payeur) : await deps.portail(tenant, payeur);
      if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
      await journal(tenant, req, geste === 'paiement' ? 'agence.paiement_ouvert' : 'agence.portail_ouvert', { kind: 'tenant', id: tenant });
      return reply.code(200).send(r.valeur);
    });
  }
}
