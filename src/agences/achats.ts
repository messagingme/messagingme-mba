import type { FastifyReply, FastifyRequest } from 'fastify';
import { scopeTenant, type EtapeApresEspace } from '../http/scope';
import { corpsDuRefus, refus, type Refus } from '../lib/issue';
import type { AgenceDeLEspace, SourceOffres } from '../offres/offre.pg';

/**
 * RIEN NE S'ACHÈTE CHEZ UN MARCHAND (0367) : son agence tient sa formule et ses crédits. Trois portes, une règle : les
 * routes (`etapeAchats`, posée au montage), les outils de Claude et du CSM (`src/mcp/serveur.ts`), et le « oui » d'une mise
 * en ligne (`src/mise-en-ligne/mise-en-ligne.ts`).
 */
const CODE = 'gere_par_agence';
const refusMarchand = (nom: string): Refus =>
  refus(409, `C’est votre agence qui gère les achats de cet espace. Voyez avec ${nom}.`, { code: CODE });
const REFUS_ESPACE_AGENCE = refus(409, 'Pour votre propre WhatsApp, créez un client à votre nom depuis « Clients » : il aura son numéro et sa formule, à votre tarif.', { code: CODE });

/**
 * Le refus d'un achat, ou `null`. `aussiPourLAgence` : l'espace d'une agence pilote ses clients, il ne prend ni formule, ni essai,
 * ni numéro fourni ; le reste (le crédit, le portail, la résiliation d'un ancien abonnement) lui reste ouvert.
 */
export function refusDAchat(agence: AgenceDeLEspace, aussiPourLAgence: boolean): Refus | null {
  if (agence?.role === 'marchand') return refusMarchand(agence.nom);
  return agence?.role === 'agence' && aussiPourLAgence ? REFUS_ESPACE_AGENCE : null;
}

/** Ce qu'un module de routes vend. Ses écritures sont refusées à un marchand ; ses lectures, seulement celles déclarées. */
export interface AchatsDuModule {
  /** Les écritures qu'un marchand garde, `METHODE /chemin` après `/tenants/:tenantId`, avec leur raison à la déclaration. */
  readonly marchandGarde?: readonly string[];
  /** Les lectures qui montreraient au marchand ce que son agence paie. */
  readonly marchandNeLitPas?: readonly string[];
  /** Celles que l'espace d'une agence ne fait pas non plus. */
  readonly agenceRefuse?: readonly string[];
}

/** L'étape d'achat d'une route, ou `null` si elle ne vend rien. Comme `etapeOffre`, elle suit `etapeEspace`. */
export function etapeAchats(achats: AchatsDuModule, offres: SourceOffres, route: Parameters<EtapeApresEspace>[0]): ReturnType<EtapeApresEspace> {
  const ecritures = route.methodes.filter((m) => m !== 'GET' && m !== 'HEAD');
  const dans = (liste: readonly string[] = []): boolean =>
    route.methodes.some((m) => liste.includes(`${m} ${route.chemin.replace(/^\/tenants\/:tenantId/, '')}`));
  if ((ecritures.length === 0 && !dans(achats.marchandNeLitPas)) || dans(achats.marchandGarde)) return null;
  const aussiPourLAgence = dans(achats.agenceRefuse);
  return async function etapeAchatsDuModule(req: FastifyRequest, reply: FastifyReply) {
    if (reply.sent) return;
    const tenant = scopeTenant(req);
    if (tenant === null) return;
    const r = refusDAchat((await offres.offreDe(tenant)).agence, aussiPourLAgence);
    if (r !== null) await reply.code(r.statut).send(corpsDuRefus(r));
  };
}
