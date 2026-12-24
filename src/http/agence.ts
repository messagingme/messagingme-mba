import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { PageHistoriqueAgence } from '../../web/lib/partage/historique-agence';
import { OPTIONS_AGENCE, type OptionAgence } from '../../web/lib/partage/options-agence';
import { DELAI_IMPAYE_AGENCE_JOURS, moisDeLAgence, PRIX_AGENCE_HT_CENTIMES, RIEN_DE_PAYE } from '../agences/prix';
import type { AbonnementAgence, ClientFacture } from '../agences/abonnement.pg';
import type { PeriodeHistoriqueAgence } from '../agences/historique.pg';
import { makeJournal, type AuditSink } from '../audit/journal';
import { gardeEtendue, type Guard, type PreHandler } from '../auth/middleware';
import { corpsDuRefus, refus, type Issue, type Refus } from '../lib/issue';
import { AGENCE_INDISPONIBLE, ESPACE_MARCHAND } from '../stripe/agence';
import { lirePeriodeDuJournal, type PeriodeDuJournal } from './contacts';
import { espaceVerifie } from './scope';

/**
 * DEVENIR UNE AGENCE (0380, gratuit depuis la 0384) : la page `/agence` de la console, où un espace devient une agence d'un clic,
 * sans payer et sans que personne n'intervienne, puis pose sa carte. Administrateurs seulement ; ouverte à la Free, l'offre d'un
 * espace neuf et celle de l'espace d'une agence. La carte, elle, n'est enregistrée que par le webhook signé de Stripe.
 */
export interface AgenceRouteDeps {
  /** L'offre est-elle en vente pour cette personne (en mode test, un exploitant seulement) ? */
  enVente(payeur: string): Promise<boolean>;
  /** L'agence de cet espace, `null` s'il n'en est pas une ; `parNous` : suspendue par nous, pas par son paiement. */
  agence(tenantId: string): Promise<{ nom: string; suspendue: boolean; parNous: boolean; carteRequise: boolean; options: OptionAgence[] } | null>;
  /** `optionsEnVente` (`src/stripe/agence.ts`). */
  optionsEnVente: readonly OptionAgence[];
  /** `PgAbonnementsAgenceStore.choisirOption` : `false` quand rien n'a changé. */
  choisirOption(tenantId: string, option: OptionAgence, prise: boolean): Promise<boolean>;
  /** Ouvre l'agence de cet espace (`PgAbonnementsAgenceStore.ouvrir`). */
  ouvrir(tenantId: string): Promise<'ouverte' | 'existante' | 'marchand'>;
  /** Prévenir l'équipe (Telegram) : une agence vient de s'ouvrir. */
  prevenir(texte: string): void;
  abonnement(tenantId: string): Promise<AbonnementAgence | null>;
  /** Les clients que l'agence paie en ce moment, le premier d'abord. */
  clientsFactures(tenantId: string): Promise<ClientFacture[]>;
  /** `historiqueDeLAgence` : vide pour un espace qui n'est pas une agence. */
  historique(tenantId: string, periode: PeriodeHistoriqueAgence): Promise<PageHistoriqueAgence>;
  /** `refusDevenirAgence` (`src/stripe/agence.ts`). */
  refus(tenantId: string): Promise<Refus | null>;
  payer(tenantId: string, payeur: string): Promise<Issue<{ url: string }>>;
  /** Le portail de Stripe : carte, factures, résiliation. */
  portail(tenantId: string, payeur: string): Promise<Issue<{ url: string }>>;
  /** Le cache de l'offre de CETTE copie : la page voit l'espace d'agence dès qu'il est ouvert. */
  invaliderOffre(tenantId: string): void;
  audit: AuditSink;
}

const SANS_CARTE = refus(409, 'Enregistrez d’abord votre carte : une option s’ajoute à votre abonnement.', { code: 'carte_requise' });
const OPTION_INDISPONIBLE = refus(503, 'Cette option n’est pas encore en vente.', { code: 'option_indisponible' });
const FACTURE_D_ABORD = refus(409, 'Réglez d’abord votre facture en retard : une option s’ajoute ensuite.', { code: 'paiement_en_retard' });
const PAS_UNE_AGENCE = refus(409, 'Votre compte agence n’est pas ouvert.', { code: 'agence_fermee' });
const corpsOption = z.object({ option: z.enum(OPTIONS_AGENCE), prise: z.boolean() });

const jour = (d: Date | null): string | null => d?.toISOString() ?? null;

/** Le compte d'une agence et son mois en cours : la page « Facturation », et `get_agency_billing` (`src/mcp/outils-agence.ts`). */
export async function vueDeLAgence(deps: AgenceRouteDeps, tenant: string, payeur: string) {
  const [enVente, agence, a, non, clients] = await Promise.all([
    deps.enVente(payeur), deps.agence(tenant), deps.abonnement(tenant), deps.refus(tenant), deps.clientsFactures(tenant),
  ]);
  const mois = moisDeLAgence(a === null || a.finiLe !== null ? RIEN_DE_PAYE : a, clients, agence?.options ?? []);
  return {
    enVente,
    prix: PRIX_AGENCE_HT_CENTIMES,
    agence: agence && { nom: agence.nom, suspendue: agence.suspendue, parNous: agence.parNous, carteRequise: agence.carteRequise },
    // Celles en vente, et celles qu'elle a encore. `payee` sans `prise` : arrêtée, elle reste jusqu'à la fin du mois payé.
    options: OPTIONS_AGENCE.map((option) => ({
      option, centimes: PRIX_AGENCE_HT_CENTIMES.options[option], enVente: deps.optionsEnVente.includes(option),
      prise: agence?.options.includes(option) === true, payee: a !== null && a.finiLe === null && a.options.includes(option),
    })).filter((o) => o.enVente || o.prise || o.payee),
    abonnement: a && {
      statut: a.statut, premier: a.premier, solo: a.solo, pro: a.pro, totalCentimes: mois.totalCentimes, libreCentimes: mois.libreCentimes,
      lignesFiniesCentimes: mois.lignesFinies * PRIX_AGENCE_HT_CENTIMES.ligne,
      periodeFin: jour(a.periodeFin), finPrevueLe: jour(a.finPrevueLe),
      // Le jour de la suspension, tant que l'impayé court.
      coupureLe: a.enRetardLe && a.finRaison !== 'resiliation' ? jour(new Date(a.enRetardLe.getTime() + DELAI_IMPAYE_AGENCE_JOURS * 86_400_000)) : null,
    },
    clients: mois.clients.map((c) => ({ ...c, depuis: c.depuis.toISOString() })),
    refus: non && corpsDuRefus(non),
  };
}
export type VueDeLAgence = Awaited<ReturnType<typeof vueDeLAgence>>;

export function registerAgence(app: FastifyInstance, deps: AgenceRouteDeps, garde: Guard, limiteCouteuse?: PreHandler): void {
  const lourd = gardeEtendue(garde, limiteCouteuse);
  const journal = makeJournal(deps.audit);

  app.get('/tenants/:tenantId/agence', { preHandler: garde }, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const vue = await vueDeLAgence(deps, tenant, req.auth?.userId ?? '');
    if (vue.agence !== null) deps.invaliderOffre(tenant);
    return reply.code(200).send(vue);
  });

  /** Tout ce qui s'est passé sur son compte, page par page : l'écran les enchaîne pour montrer et exporter la période. */
  app.get('/tenants/:tenantId/agence/historique', { preHandler: garde }, async (req, reply) => {
    const lu = lirePeriodeDuJournal(req.query as PeriodeDuJournal);
    if (!lu.ok) return reply.code(400).send({ error: lu.erreur });
    return reply.code(200).send(await deps.historique(espaceVerifie(req), lu.valeur));
  });

  app.post('/tenants/:tenantId/agence/ouvrir', lourd, async (req, reply) => {
    const tenant = espaceVerifie(req);
    if (!(await deps.enVente(req.auth?.userId ?? ''))) return reply.code(AGENCE_INDISPONIBLE.statut).send(corpsDuRefus(AGENCE_INDISPONIBLE));
    const non = await deps.refus(tenant);
    if (non !== null) return reply.code(non.statut).send(corpsDuRefus(non));
    const r = await deps.ouvrir(tenant);
    deps.invaliderOffre(tenant);
    // « Existante » est un second clic : rien à redire. « Marchand » : l'espace vient d'être pris par une agence, entre la lecture et ici.
    if (r === 'marchand') return reply.code(ESPACE_MARCHAND.statut).send(corpsDuRefus(ESPACE_MARCHAND));
    if (r === 'ouverte') {
      await journal(tenant, req, 'agence.ouverte', { kind: 'tenant', id: tenant });
      deps.prevenir(`Nouvelle agence, ouverte seule : espace ${tenant}. À regarder dans /ops, onglet Agences.`);
    }
    return reply.code(200).send({ ouverte: true });
  });

  /** Une option se prend tout de suite, sur la carte de l'agence ; arrêtée, elle finit le mois payé. */
  app.post('/tenants/:tenantId/agence/options', lourd, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const lu = corpsOption.safeParse(req.body);
    if (!lu.success) return reply.code(400).send({ error: 'option ou prise invalide' });
    const { option, prise } = lu.data;
    const [agence, a] = await Promise.all([deps.agence(tenant), deps.abonnement(tenant)]);
    const non = agence === null || agence.suspendue ? PAS_UNE_AGENCE
      : !prise ? null
        : !deps.optionsEnVente.includes(option) ? OPTION_INDISPONIBLE
          : a === null || a.finiLe !== null ? SANS_CARTE
            // La passe ne porte rien sur un abonnement en retard : l'option serait donnée le temps de l'impayé.
            : a.statut === 'en_retard' ? FACTURE_D_ABORD : null;
    if (non !== null) return reply.code(non.statut).send(corpsDuRefus(non));
    if (await deps.choisirOption(tenant, option, prise)) {
      deps.invaliderOffre(tenant);
      await journal(tenant, req, prise ? 'agence.option_prise' : 'agence.option_arretee', { kind: 'tenant', id: tenant }, { option });
    }
    return reply.code(200).send({ option, prise });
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
