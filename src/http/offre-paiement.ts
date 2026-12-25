import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { gardeEtendue, type Guard, type PreHandler } from '../auth/middleware';
import { espaceVerifie } from './scope';
import { corpsDuRefus, type Issue } from '../lib/issue';
import type { PeriodicitePro } from '../stripe/pro';
import type { FormulePayee } from '../offres/offres';
import type { DemandeSieges } from '../stripe/sieges';
import type { DemandePacks } from '../stripe/packs-contacts';
import type { FactureEspace, TarifPro } from '../stripe/gestion-pro';
import type { PgDevisesStore } from '../offres/devise.pg';
import { DEVISES } from '../../web/lib/partage/devises';
import { makeJournal, type AuditSink } from '../audit/journal';

/**
 * PAYER LE PRO DEPUIS LA CONSOLE (lot 6, livraison B1, tâche 10, spec § 6). Deux routes d'administrateur, sous le plafond
 * des opérations coûteuses (chaque clic crée des objets chez Stripe), qui ne rendent qu'une ADRESSE : le paiement reste un
 * geste humain sur la page de Stripe, et seul le webhook signé fait passer l'espace en Pro.
 *
 * ⚠️ AUCUNE GARDE D'OFFRE sur ce module (son entrée du registre n'en déclare pas) : c'est une Base qui doit pouvoir payer.
 */
export interface OffrePaiementRouteDeps {
  /** `ouvrirPro` (`src/stripe/pro.ts`) : un espace déjà Pro reçoit l'adresse du portail (`portail: true`). */
  ouvrir(tenantId: string, periodicite: PeriodicitePro, payeur: string, formule: FormulePayee): Promise<Issue<{ url: string; portail: boolean; essai?: { finLe: string | null } }>>;
  /** `ouvrirPortailPro` : carte, factures, périodicité, résiliation. */
  portail(tenantId: string, payeur: string): Promise<Issue<{ url: string }>>;
  /**
   * Rendre le numéro fourni à la fin du Pro (lot 6, B2b, `PgAbonnementsOffreStore.rendreLeNumero`) : `false` sans Pro
   * vivant.
   */
  rendreLeNumero(tenantId: string, rendre: boolean): Promise<boolean>;
  /**
   * Les sièges du Pro (spec offres v2, livraison 7, `changerSieges`, `src/stripe/sieges.ts`) : Stripe d'abord, la limite
   * ensuite, et un ajout seulement si son prorata est payé.
   */
  sieges(tenantId: string, demande: DemandeSieges, payeur: string): Promise<Issue<{ sieges: number }>>;
  /**
   * Les packs de 1 000 contacts (`changerPacksContactsDeLOffre`, `src/stripe/packs-business.ts`) : ceux du Pro (2026-11-24),
   * sur son abonnement, aux mêmes règles que les sièges ; ceux du Business (2026-11-26), sur un abonnement à part, dont le
   * premier rend l'adresse de la page de paiement (`url`). Un retrait est refusé tant que les contacts comptés ne tiennent
   * pas dans ce qui reste.
   */
  packsContacts(tenantId: string, demande: DemandePacks, payeur: string): Promise<Issue<{ packs: number } | { url: string }>>;
  /** Résilier le Pro à la fin de sa période, ou annuler cette résiliation (`changerResiliationPro`, `src/stripe/gestion-pro.ts`). */
  resiliation(tenantId: string, resilier: boolean, payeur: string): Promise<Issue<{ finPrevueLe: string | null }>>;
  /**
   * Démarrer la formule Pro avant la fin de l'essai (`demarrerProMaintenant`, révision du Crédit WhatsApp du 2026-11-04) :
   * Stripe prélève tout de suite ; un refus laisse l'essai tel quel. `paye` : la facture relue payée, que la console lit
   * pour annoncer le démarrage et enchaîner sur l'option (jaune 2 de la relecture du lot A5).
   */
  demarrerPro(tenantId: string, payeur: string): Promise<Issue<{ essaiFini: true; paye: boolean }>>;
  /** Les dernières factures de l'espace chez Stripe (`facturesDeLEspace`) : Pro, numéro et recharges. */
  factures(tenantId: string, payeur: string): Promise<Issue<{ factures: FactureEspace[]; plusSurStripe: boolean }>>;
  /** Le tarif réel du Pro vivant, lu sur son abonnement chez Stripe (`tarifDuPro`) : le prix de l'abonné, pas la grille. */
  tarif(tenantId: string, payeur: string): Promise<Issue<TarifPro>>;
  /**
   * L'essai gratuit sans carte (`ouvrirEssai`, `src/offres/essai.ts`, 2026-12-17) : la formule tout de suite, sans Stripe,
   * une fois par espace ; le même essai en cours se rend tel quel.
   */
  essai(tenantId: string, formule: FormulePayee): Promise<Issue<{ formule: FormulePayee; finLe: string | null; nouveau: boolean }>>;
  /** Le retour en Free dans le tunnel (`abandonnerEssai`, 2026-12-18) : l'essai EN ATTENTE du numéro s'efface. */
  abandonnerEssai(tenantId: string): Promise<Issue<{ abandonne: boolean }>>;
  /** La devise de l'espace (`src/offres/devise.pg.ts`), le magasin passé entier : ses méthodes lisent `this.pool`. */
  devises: Pick<PgDevisesStore, 'retenir' | 'enVente'>;
  /**
   * Le journal d'audit (lot J2) : chaque geste d'écriture de cette page, au clic, après son succès. Ce que Stripe confirme
   * ensuite arrive par le webhook, sans personne derrière, et vit dans les tables d'abonnement.
   */
  audit: AuditSink;
}

/** Le corps ne porte qu'une périodicité, jamais un prix ni un montant : une clé inconnue est refusée. */
// La formule (lot 1b du Solo) : `pro` par défaut, ce qu'envoie une console d'avant le Solo ; `solo` ouvre le Solo depuis la Free, ou
// programme la descente d'un Pro, et `pro` fait monter un Solo.
export const corpsSchema = z.object({ periodicite: z.enum(['mois', 'an']), formule: z.enum(['pro', 'solo']).default('pro') }).strict();
/**
 * Un siège à la fois, depuis l'état que l'écran a lu : jamais un prix ni un montant (le prix vient de la configuration et de
 * Stripe), et jamais un saut (une requête ne charge pas mille sièges sur la carte, Y7 de la relecture).
 */
export const corpsSiegesSchema = z.object({ depuis: z.number().int().min(0).max(1000), cible: z.number().int().min(0).max(1000) })
  .strict()
  .refine((c) => Math.abs(c.cible - c.depuis) === 1);
/** Un pack de contacts à la fois, sur le même modèle : ni prix ni montant, jamais un saut. */
export const corpsPacksSchema = z.object({ depuis: z.number().int().min(0).max(1000), cible: z.number().int().min(0).max(1000) })
  .strict()
  .refine((c) => Math.abs(c.cible - c.depuis) === 1);
/** L'essai : la formule, rien d'autre (ni durée ni date : elles viennent du serveur). */
export const corpsEssaiSchema = z.object({ formule: z.enum(['pro', 'solo']) }).strict();
/** La devise, et si la personne l'a choisie (`false` : l'écran la propose d'après le pays du visiteur). */
export const corpsDeviseSchema = z.object({ devise: z.enum(DEVISES), choisie: z.boolean() }).strict();
/** Rendre le numéro : un booléen, rien d'autre. */
export const corpsRendreSchema = z.object({ rendre: z.boolean() }).strict();
/** Résilier ou annuler la résiliation : un booléen, rien d'autre (ni date, ni abonnement : c'est celui de l'espace). */
export const corpsResiliationSchema = z.object({ resilier: z.boolean() }).strict();

export function registerOffrePaiement(app: FastifyInstance, deps: OffrePaiementRouteDeps, garde: Guard, limiteCouteuse: PreHandler): void {
  const couteux = gardeEtendue(garde, limiteCouteuse);
  const journal = makeJournal(deps.audit);
  const espace = (tenant: string) => ({ kind: 'tenant', id: tenant });

  app.post('/tenants/:tenantId/offre/paiement', couteux, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const lu = corpsSchema.safeParse(req.body ?? {});
    if (!lu.success) return reply.code(400).send({ error: 'periodicite requise : mois ou an ; formule : pro ou solo' });
    const r = await deps.ouvrir(tenant, lu.data.periodicite, req.auth?.userId ?? '', lu.data.formule);
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    // Un espace déjà Pro reçoit le portail à la place : la ligne dit lequel des deux s'est ouvert.
    // L'essai sans carte ouvert à la place du paiement (2026-12-17, une console d'avant) : la ligne dit ce qui s'est passé.
    if (r.valeur.essai) await journal(tenant, req, 'offre.essai_ouvert', espace(tenant), { formule: lu.data.formule, finLe: r.valeur.essai.finLe });
    else await journal(tenant, req, r.valeur.portail ? 'offre.portail_ouvert' : 'offre.paiement_ouvert', espace(tenant), { periodicite: lu.data.periodicite, formule: lu.data.formule });
    return reply.code(200).send(r.valeur);
  });

  /**
   * L'essai gratuit sans carte (2026-12-17) : un administrateur, sous la garde seule (une écriture en base, rien chez
   * Stripe). 409 `essai_deja_pris`, `deja_abonne` ou `offre_manuelle`.
   */
  app.post('/tenants/:tenantId/offre/essai', { preHandler: garde }, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const lu = corpsEssaiSchema.safeParse(req.body ?? {});
    if (!lu.success) return reply.code(400).send({ error: 'formule requise : pro ou solo' });
    const r = await deps.essai(tenant, lu.data.formule);
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    await journal(tenant, req, 'offre.essai_ouvert', espace(tenant), { formule: r.valeur.formule, finLe: r.valeur.finLe });
    return reply.code(200).send(r.valeur);
  });

  /**
   * Le retour en Free dans le tunnel (2026-12-18) : l'essai EN ATTENTE du numéro s'efface, sans être consommé. 409
   * `essai_demarre` une fois le numéro connecté : l'essai lancé va à son terme.
   */
  app.delete('/tenants/:tenantId/offre/essai', { preHandler: garde }, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const r = await deps.abandonnerEssai(tenant);
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    if (r.valeur.abandonne) await journal(tenant, req, 'offre.essai_abandonne', espace(tenant), {});
    return reply.code(200).send(r.valeur);
  });

  /**
   * La devise où l'espace lit et paie ses abonnements : un administrateur, sous la garde seule (une écriture en base, rien
   * chez Stripe). Une proposition refusée n'est pas une erreur, la réponse dit la devise de l'espace ; un choix refusé rend
   * 409 `devise_figee`, et l'écran garde l'ancienne.
   */
  app.post('/tenants/:tenantId/offre/devise', { preHandler: garde }, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const lu = corpsDeviseSchema.safeParse(req.body ?? {});
    if (!lu.success) return reply.code(400).send({ error: `devise requise : ${DEVISES.join(', ')} ; choisie : vrai ou faux` });
    const { devise, choisie } = lu.data;
    if (!deps.devises.enVente.includes(devise)) {
      return reply.code(422).send({ error: 'Nos prix ne sont pas encore proposés dans cette devise.', code: 'devise_indisponible' });
    }
    const r = await deps.devises.retenir(tenant, devise, choisie);
    if (choisie && r.devise !== devise) {
      return reply.code(409).send({ error: 'La devise de votre abonnement ne se change plus.', code: 'devise_figee' });
    }
    if (r.changee) await journal(tenant, req, 'offre.devise', espace(tenant), { devise, choisie });
    return reply.code(200).send({ devise: r.devise, figee: r.figee });
  });

  app.post('/tenants/:tenantId/offre/portail', couteux, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const r = await deps.portail(tenant, req.auth?.userId ?? '');
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    // Carte, factures, résiliation se règlent chez Stripe : la ligne dit qui y est entré.
    await journal(tenant, req, 'offre.portail_ouvert', espace(tenant));
    return reply.code(200).send(r.valeur);
  });

  /**
   * Les utilisateurs en plus du Pro (livraison 7) : un administrateur, sous le plafond coûteux (chaque ajout écrit chez
   * Stripe et facture un prorata). La console l'appelle après un refus d'invitation qui propose le siège.
   */
  app.post('/tenants/:tenantId/offre/sieges', couteux, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const lu = corpsSiegesSchema.safeParse(req.body ?? {});
    if (!lu.success) return reply.code(400).send({ error: 'depuis et cible requis : un siège de plus ou de moins à la fois' });
    const r = await deps.sieges(tenant, lu.data, req.auth?.userId ?? '');
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    await journal(tenant, req, 'offre.sieges', espace(tenant), { depuis: lu.data.depuis, sieges: r.valeur.sieges });
    return reply.code(200).send(r.valeur);
  });

  /**
   * Les packs de 1 000 contacts du Pro (2026-11-24) et du Business (2026-11-26) : un administrateur, sous le plafond coûteux
   * (chaque ajout écrit chez Stripe et facture un prorata, ou ouvre une page de paiement). La page Offre l'appelle :
   * « Ajouter 1 000 contacts » et « Retirer ». Rend `{ packs }`, ou `{ url }` pour le premier pack d'un Business.
   */
  app.post('/tenants/:tenantId/offre/packs-contacts', couteux, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const lu = corpsPacksSchema.safeParse(req.body ?? {});
    if (!lu.success) return reply.code(400).send({ error: 'depuis et cible requis : un pack de plus ou de moins à la fois' });
    const r = await deps.packsContacts(tenant, lu.data, req.auth?.userId ?? '');
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    // Le premier pack d'un Business ouvre une page de paiement (`url`) : rien n'est encore payé, la ligne le dit.
    await journal(tenant, req, 'offre.packs_contacts', espace(tenant), 'url' in r.valeur
      ? { depuis: lu.data.depuis, cible: lu.data.cible, paiementOuvert: true }
      : { depuis: lu.data.depuis, packs: r.valeur.packs });
    return reply.code(200).send(r.valeur);
  });

  /**
   * Résilier le Pro, ou annuler la résiliation (2026-10-26) : un administrateur, sous le plafond coûteux (chaque clic écrit
   * chez Stripe). Rend la fin prévue que Stripe dit après le changement (`null` : plus aucune fin).
   */
  app.post('/tenants/:tenantId/offre/resiliation', couteux, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const lu = corpsResiliationSchema.safeParse(req.body ?? {});
    if (!lu.success) return reply.code(400).send({ error: 'resilier requis : true ou false' });
    const r = await deps.resiliation(tenant, lu.data.resilier, req.auth?.userId ?? '');
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    await journal(tenant, req, 'offre.resiliation', espace(tenant), { resilier: lu.data.resilier, finPrevueLe: r.valeur.finPrevueLe });
    return reply.code(200).send(r.valeur);
  });

  /**
   * Démarrer la formule Pro avant la fin de l'essai (révision du Crédit WhatsApp, 2026-11-04, décision 6) : un
   * administrateur, sous le plafond coûteux (chaque clic peut prélever une carte). Aucun corps : ni prix ni montant, tout
   * vient de l'abonnement chez Stripe.
   */
  app.post('/tenants/:tenantId/offre/pro/demarrer', couteux, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const r = await deps.demarrerPro(tenant, req.auth?.userId ?? '');
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    await journal(tenant, req, 'offre.pro_demarre', espace(tenant), { paye: r.valeur.paye });
    return reply.code(200).send(r.valeur);
  });

  /**
   * Les factures de l'espace (2026-10-26), lues chez Stripe à chaque ouverture de l'onglet : un administrateur, sous la
   * garde seule (et le plafond par utilisateur qu'elle porte). 🟡 PAS le plafond coûteux : il est partagé avec le lancement
   * de campagne et l'import, et une lecture de l'onglet n'a pas à les épuiser (relecture du 2026-10-26). Ouverte à la Free,
   * qui paie des recharges et un numéro.
   */
  app.get('/tenants/:tenantId/offre/factures', { preHandler: garde }, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const r = await deps.factures(tenant, req.auth?.userId ?? '');
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    return reply.code(200).send(r.valeur);
  });

  /**
   * Le tarif réel du Pro (2026-10-26), lu chez Stripe à l'ouverture de l'onglet Offre : un administrateur, sous la garde seule
   * (comme les factures). 409 `aucun_pro` sans Pro vivant.
   */
  app.get('/tenants/:tenantId/offre/tarif', { preHandler: garde }, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const r = await deps.tarif(tenant, req.auth?.userId ?? '');
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    return reply.code(200).send(r.valeur);
  });

  /**
   * Rendre le numéro fourni à la FIN du Pro (lot 6, B2b, décision de Julien du 2026-10-07), ou revenir sur ce choix tant
   * que le Pro court. Une écriture en base, rien chez Stripe : la garde d'administrateur seule, sans le plafond coûteux.
   */
  app.put('/tenants/:tenantId/offre/numero', { preHandler: garde }, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const lu = corpsRendreSchema.safeParse(req.body ?? {});
    if (!lu.success) return reply.code(400).send({ error: 'rendre requis : true ou false' });
    if (!(await deps.rendreLeNumero(tenant, lu.data.rendre))) {
      return reply.code(409).send({ error: 'Cet espace n’a pas de formule Pro en cours : il n’y a pas de fin de formule Pro où rendre le numéro.', cause: 'aucun_pro' });
    }
    await journal(tenant, req, 'offre.numero_rendu', espace(tenant), { rendre: lu.data.rendre });
    return reply.code(200).send({ rendreNumero: lu.data.rendre });
  });
}
