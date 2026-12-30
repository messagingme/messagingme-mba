import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { LigneCoutAgence } from '../../web/lib/partage/couts-agence';
import type { PageHistoriqueAgence } from '../../web/lib/partage/historique-agence';
import { OPTIONS_AGENCE, type OptionAgence } from '../../web/lib/partage/options-agence';
import { compteDeLAgence, PRIX_AGENCE_HT_CENTIMES, type EtatDuCompte } from '../agences/prix';
import { AGENCE_INDISPONIBLE, ESPACE_EN_COMPTE, ESPACE_MARCHAND } from '../agences/ouverture';
import { creditInsuffisant } from '../agences/gestes';
import type { PeriodeHistoriqueAgence } from '../agences/historique.pg';
import { makeJournal, type AuditSink } from '../audit/journal';
import { gardeEtendue, type Guard, type PreHandler } from '../auth/middleware';
import { corpsDuRefus, refus, type Refus } from '../lib/issue';
import { lirePeriodeDuJournal, type PeriodeDuJournal } from './contacts';
import { espaceVerifie } from './scope';

/**
 * DEVENIR UNE AGENCE (0380) : la page `/agence` de la console, où un espace devient une agence d'un clic, sans payer et sans que personne
 * n'intervienne. Administrateurs seulement ; ouverte à la Free, l'offre d'un espace neuf et celle de l'espace d'une agence. Elle charge
 * ensuite le crédit qu'elle veut (`src/http/credit-stripe.ts`), dont se déduit chaque mois ce que coûtent ses clients.
 */
export interface AgenceRouteDeps {
  /** L'offre est-elle en vente pour cette personne (en mode test, un exploitant seulement) ? */
  enVente(payeur: string): Promise<boolean>;
  /** L'agence de cet espace, `null` s'il n'en est pas une. */
  agence(tenantId: string): Promise<{ nom: string; suspendue: boolean; options: OptionAgence[] } | null>;
  /** `PgComptesAgenceStore.choisirOption` : `false` quand rien n'a changé ; `manque`, ce que son crédit n'a pas. */
  choisirOption(tenantId: string, option: OptionAgence, prise: boolean): Promise<boolean | { manque: number }>;
  /** Ouvre l'agence de cet espace (`PgComptesAgenceStore.ouvrir`). */
  ouvrir(tenantId: string): Promise<'ouverte' | 'existante' | 'marchand' | 'compte'>;
  /** Prévenir l'équipe (Telegram) : une agence vient de s'ouvrir. */
  prevenir(texte: string): void;
  /** Son crédit, ce qu'elle a et ce qu'elle a payé (`PgComptesAgenceStore.compte`) ; `null` : pas une agence. */
  compte(tenantId: string): Promise<EtatDuCompte | null>;
  /** `historiqueDeLAgence` : vide pour un espace qui n'est pas une agence. */
  historique(tenantId: string, periode: PeriodeHistoriqueAgence): Promise<PageHistoriqueAgence>;
  /** `coutsDeLAgence` : ce que chaque client a coûté sur la période ; vide pour un espace qui n'est pas une agence. */
  couts(tenantId: string, periode: PeriodeHistoriqueAgence): Promise<LigneCoutAgence[]>;
  /** `refusDevenirAgence` (`src/agences/ouverture.ts`). */
  refus(tenantId: string): Promise<Refus | null>;
  /** Le cache de l'offre de CETTE copie : la page voit l'espace d'agence dès qu'il est ouvert. */
  invaliderOffre(tenantId: string): void;
  audit: AuditSink;
}

const PAS_UNE_AGENCE = refus(409, 'Votre compte agence n’est pas ouvert.', { code: 'agence_fermee' });
const corpsOption = z.object({ option: z.enum(OPTIONS_AGENCE), prise: z.boolean() });

const jour = (d: Date | null): string | null => d?.toISOString() ?? null;

/** Le compte d'une agence, chaque client à sa date : la page « Facturation », et `get_agency_billing` (`src/mcp/outils-agence.ts`). */
export async function vueDeLAgence(deps: AgenceRouteDeps, tenant: string, payeur: string) {
  const [enVente, agence, non, etat] = await Promise.all([deps.enVente(payeur), deps.agence(tenant), deps.refus(tenant), deps.compte(tenant)]);
  const compte = etat && compteDeLAgence(etat);
  return {
    enVente,
    prix: PRIX_AGENCE_HT_CENTIMES,
    agence: agence && { nom: agence.nom, suspendue: agence.suspendue },
    // `payee` sans `prise` : arrêtée, elle reste jusqu'à la fin de son mois, `payeJusquAu`.
    options: OPTIONS_AGENCE.map((option) => {
      const payee = etat?.vivants.find((v) => v.vendu.objet === option);
      return {
        option, centimes: PRIX_AGENCE_HT_CENTIMES.options[option], prise: agence?.options.includes(option) === true,
        payee: payee !== undefined, payeJusquAu: jour(payee?.payeJusquAu ?? null),
      };
    }),
    // `manque` : le premier jour que le crédit ne couvre pas, et ce qu'il faut pour le mois qui vient.
    compte: compte && {
      soldeCentimes: Math.floor(compte.soldeMicroEur / 10_000), totalCentimes: compte.totalCentimes,
      lignes: compte.lignes.map((l) => ({ ...l, payeJusquAu: jour(l.payeJusquAu) })),
      manque: compte.manque && { le: compte.manque.le.toISOString(), centimes: compte.manque.centimes },
    },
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

  /** Ce que chacun de ses clients a coûté sur la période : formules, options, IA, messages. L'écran y cherche un mot. */
  app.get('/tenants/:tenantId/agence/couts', { preHandler: garde }, async (req, reply) => {
    const lu = lirePeriodeDuJournal(req.query as PeriodeDuJournal);
    if (!lu.ok) return reply.code(400).send({ error: lu.erreur });
    return reply.code(200).send({ couts: await deps.couts(espaceVerifie(req), lu.valeur) });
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
    if (r === 'compte') return reply.code(ESPACE_EN_COMPTE.statut).send(corpsDuRefus(ESPACE_EN_COMPTE));
    if (r === 'ouverte') {
      await journal(tenant, req, 'agence.ouverte', { kind: 'tenant', id: tenant });
      deps.prevenir(`Nouvelle agence, ouverte seule : espace ${tenant}. À regarder dans /ops, onglet Agences.`);
    }
    return reply.code(200).send({ ouverte: true });
  });

  /** Une option se prend tout de suite, son mois débité du crédit ; arrêtée, elle finit le mois payé. */
  app.post('/tenants/:tenantId/agence/options', lourd, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const lu = corpsOption.safeParse(req.body);
    if (!lu.success) return reply.code(400).send({ error: 'option ou prise invalide' });
    const { option, prise } = lu.data;
    const agence = await deps.agence(tenant);
    if (agence === null || agence.suspendue) return reply.code(PAS_UNE_AGENCE.statut).send(corpsDuRefus(PAS_UNE_AGENCE));
    const r = await deps.choisirOption(tenant, option, prise);
    if (typeof r !== 'boolean') return reply.code(409).send(corpsDuRefus(creditInsuffisant(r.manque)));
    if (r) {
      deps.invaliderOffre(tenant);
      await journal(tenant, req, prise ? 'agence.option_prise' : 'agence.option_arretee', { kind: 'tenant', id: tenant }, { option });
    }
    return reply.code(200).send({ option, prise });
  });
}
