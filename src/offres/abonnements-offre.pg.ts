import type { Pool } from 'pg';
import { enTransaction } from '../db/transaction';
import { VERROU_NUMERO_PRO_SQL } from '../numero/verrou-numero-pro';
import type { FormulePayee } from './offres';
import { ESPACES_DU_COMPTE_SQL } from '../comptes/sql';

/**
 * L'ABONNEMENT PRO D'UN ESPACE (lot 6, livraison B1, tâche 11, migration 0218). Écrit par le seul webhook signé de Stripe ;
 * l'offre de l'espace se calcule dessus (`offre_de_l_espace` : Pro tant qu'un abonnement est vivant, `fini_le` nul). Même
 * conduite que l'abonnement du numéro (`src/stripe/abonnements.pg.ts`) : rejouer un événement ne duplique rien (clé =
 * l'abonnement Stripe), l'ordre d'arrivée ne change pas l'état final, et un abonnement fini le reste (un événement en
 * retard ne le ressuscite jamais).
 */
export type PeriodiciteOffre = 'mois' | 'an';
export type StatutOffre = 'actif' | 'en_retard' | 'resilie';
export type RaisonFinOffre = 'resiliation' | 'impaye';

export interface AbonnementOffre {
  abonnementId: string;
  tenantId: string;
  periodicite: PeriodiciteOffre;
  livemode: boolean;
  statut: StatutOffre;
  periodeFin: Date | null;
  finPrevueLe: Date | null;
  finiLe: Date | null;
  finRaison: RaisonFinOffre | null;
  /** Le client rend son numéro fourni à la fin de ce Pro (0220, B2b) : il n'est pas recréé, il suit le lot 4. */
  rendreNumero: boolean;
  /** L'e-mail qui annonce la suite du numéro à la fin prévue est parti (0220, B2b) ; `null` sinon. */
  suiteAnnonceeLe: Date | null;
  /** La fin de l'essai de 14 jours (0243, spec offres v2), lue sur `trial_end` ; `null` pour un Pro payé dès le départ. */
  essaiFinLe: Date | null;
  /** Les sièges payés en plus des 3 utilisateurs (0244, livraison 7), relus chez Stripe ; 0 sans siège. */
  sieges: number;
  /** Les packs de 1 000 contacts payés en plus (0321, 2026-11-24), relus chez Stripe ; 0 sans pack. */
  packsContacts: number;
  /**
   * La formule payée (0360, spec Solo du 2026-12-16) : `solo` ou `pro`. Posée à la création, sur la marque de l'abonnement
   * (`metadata.formule`, absente = Pro) ; `offre_de_l_espace` la lit.
   */
  formule: FormulePayee;
  /**
   * La descente en Solo programmée (0361, lot 1b, décision de Julien du 2026-12-16) : ce Pro est résilié à l'échéance, et un
   * Solo sera créé sur sa carte quand le webhook verra sa fin. Effacée avec la fin prévue (résiliation retirée).
   */
  descenteSolo: boolean;
}

/** Ce que la vue de l'offre dit du Pro (2026-10-26) : l'abonnement, plus sa souscription (`cree_le`). */
export type ResumePro = Pick<AbonnementOffre, 'statut' | 'periodicite' | 'periodeFin' | 'finPrevueLe' | 'essaiFinLe' | 'finiLe' | 'finRaison' | 'formule' | 'descenteSolo'> & {
  creeLe: Date;
};

/**
 * Ce que l'enregistrement a produit. `doublon` : l'espace a déjà un AUTRE Pro vivant (deux paiements ouverts en même
 * temps, l'index `abonnements_offre_un_vivant_par_espace`) ; rien n'est écrit, Julien l'annule chez Stripe. `fini` : un
 * événement en retard pour un abonnement déjà fini, rien ne change.
 */
export type IssueEnregistrementPro = { etat: 'enregistre'; tenantId: string; nouveau: boolean } | { etat: 'doublon' } | { etat: 'fini' };

interface Ligne {
  stripe_subscription_id: string;
  tenant_id: string;
  periodicite: PeriodiciteOffre;
  livemode: boolean;
  statut: StatutOffre;
  periode_fin: Date | null;
  fin_prevue_le: Date | null;
  fini_le: Date | null;
  fin_raison: RaisonFinOffre | null;
  rendre_numero: boolean;
  suite_annoncee_le: Date | null;
  essai_fin_le: Date | null;
  sieges: number;
  packs_contacts: number;
  formule: FormulePayee;
  descente_solo: boolean;
}
const COLONNES = 'stripe_subscription_id, tenant_id, periodicite, livemode, statut, periode_fin, fin_prevue_le, fini_le, fin_raison, '
  + 'rendre_numero, suite_annoncee_le, essai_fin_le, sieges, packs_contacts, formule, descente_solo';
const versAbonnement = (l: Ligne): AbonnementOffre => ({
  abonnementId: l.stripe_subscription_id, tenantId: l.tenant_id, periodicite: l.periodicite, livemode: l.livemode, statut: l.statut,
  periodeFin: l.periode_fin, finPrevueLe: l.fin_prevue_le, finiLe: l.fini_le, finRaison: l.fin_raison,
  rendreNumero: l.rendre_numero, suiteAnnonceeLe: l.suite_annoncee_le, essaiFinLe: l.essai_fin_le, sieges: l.sieges,
  packsContacts: l.packs_contacts, formule: l.formule, descenteSolo: l.descente_solo,
});

export class PgAbonnementsOffreStore {
  constructor(private readonly pool: Pool) {}

  /**
   * Le paiement est confirmé (`checkout.session.completed`, ou une première facture payée arrivée avant) : l'espace passe
   * en Pro. Rejoué : la fin de période ne recule jamais, et un abonnement fini le reste. `nouveau` dit si la ligne vient
   * d'être créée (l'alerte « nouveau Pro » ne part qu'une fois).
   * 🟡 La fin de l'essai suit la garde de `modifier` : une fin déjà PASSÉE ne bouge plus, sans quoi une création rejouée en
   * retard rouvrirait un essai écourté (jaune 3 de la relecture du lot A).
   */
  async enregistrer(a: {
    tenantId: string; abonnementId: string; periodicite: PeriodiciteOffre; livemode: boolean; periodeFin: Date | null;
    /**
     * La formule de la marque de l'abonnement. 🔴 Écrite à la CRÉATION de la ligne seulement : un rejeu de la session ou de
     * la première facture ne la change jamais (le lot 1b change la formule d'un abonnement vivant, sans le recréer). Absente,
     * le Pro, comme un abonnement sans marque.
     */
    formule?: FormulePayee;
    /** La fin de l'essai (`customer.subscription.created`), quand on la connaît ; absente, celle déjà notée reste. */
    essaiFinLe?: Date | null;
    /**
     * Une fin APPROCHÉE (la session d'un essai, sa facture à 0 €) : elle ne remplit qu'un vide, et la fin exacte la
     * remplace. Sans elle, un essai enregistré avant la création de son abonnement était lu « payé dès le départ ».
     */
    essaiFinProvisoire?: Date | null;
  }): Promise<IssueEnregistrementPro> {
    for (let essai = 0; ; essai += 1) {
      try {
        return await this.enregistrerUneFois(a);
      } catch (err) {
        const e = err as { code?: unknown; constraint?: unknown };
        if (e.code !== '23505' || e.constraint !== 'abonnements_offre_un_vivant_par_espace') throw err;
        // 🟡 La session et la première facture du MÊME abonnement arrivent ensemble (jaune 1 de la relecture de B1, comme
        // le jaune 4 du numéro) : l'index d'espace, qui n'arbitre pas le `on conflict`, peut refuser la seconde avant que
        // la clé primaire ne la voie. Si la ligne de CET abonnement existe, ce n'est pas un doublon : un seul nouvel
        // essai, qui passe par la mise à jour. Sinon, un AUTRE Pro vivant tient l'espace.
        if (essai > 0 || !(await this.existe(a.abonnementId))) return { etat: 'doublon' };
      }
    }
  }

  private async existe(abonnementId: string): Promise<boolean> {
    const res = await this.pool.query(`select 1 from abonnements_offre where stripe_subscription_id = $1`, [abonnementId]);
    return (res.rowCount ?? 0) > 0;
  }

  private async enregistrerUneFois(
    a: {
      tenantId: string; abonnementId: string; periodicite: PeriodiciteOffre; livemode: boolean; periodeFin: Date | null;
      formule?: FormulePayee; essaiFinLe?: Date | null; essaiFinProvisoire?: Date | null;
    },
  ): Promise<IssueEnregistrementPro> {
    // J2 (lot 6, B2b) : le verrou d'espace commun avec la libération du numéro (`src/numero/verrou-numero-pro.ts`), sur
    // l'espace de l'événement ; un rejeu sur un autre espace ne ferait que prendre un verrou de trop.
    const res = await enTransaction(this.pool, async (client) => {
      await client.query(VERROU_NUMERO_PRO_SQL, [a.tenantId]);
      return client.query<{ tenant_id: string; fini_le: Date | null; nouveau: boolean }>(
        `insert into abonnements_offre (stripe_subscription_id, tenant_id, periodicite, livemode, statut, periode_fin, essai_fin_le, formule)
         values ($1, $2, $3, $4, 'actif', $5, coalesce($6::timestamptz, $7::timestamptz), $8)
         on conflict (stripe_subscription_id) do update
           set periode_fin = greatest(abonnements_offre.periode_fin, excluded.periode_fin),
               essai_fin_le = case
                 when abonnements_offre.essai_fin_le is not null and abonnements_offre.essai_fin_le <= now()
                   then abonnements_offre.essai_fin_le
                 else coalesce($6::timestamptz, abonnements_offre.essai_fin_le, $7::timestamptz) end,
               maj_le = now()
         returning tenant_id, fini_le, (xmax = 0) as nouveau`,
        [a.abonnementId, a.tenantId, a.periodicite, a.livemode, a.periodeFin, a.essaiFinLe ?? null, a.essaiFinProvisoire ?? null, a.formule ?? 'pro'],
      );
    });
    const l = res.rows[0]!;
    if (l.fini_le !== null) return { etat: 'fini' };
    // L'espace de la ligne, jamais celui de l'événement rejoué : un abonnement appartient à son premier espace.
    return { etat: 'enregistre', tenantId: l.tenant_id, nouveau: l.nouveau };
  }

  /**
   * Un renouvellement payé ou un échec : le statut et la fin de période (qui ne recule jamais). Un abonnement fini ne
   * change plus. 🔴 `finFactureEchouee` : un échec dont la période est DÉJÀ payée est un rejeu arrivé après le paiement
   * (Stripe ne garantit pas l'ordre) : rien n'est écrit, `null` comme pour un abonnement inconnu.
   */
  async majStatut(
    abonnementId: string, statut: 'actif' | 'en_retard', periodeFin: Date | null, finFactureEchouee: Date | null = null,
  ): Promise<AbonnementOffre | null> {
    const res = await this.pool.query<Ligne>(
      `update abonnements_offre
          set statut = $2, periode_fin = greatest(periode_fin, $3), maj_le = now()
        where stripe_subscription_id = $1 and fini_le is null
          and not ($2 = 'en_retard' and $4::timestamptz is not null and periode_fin is not null and periode_fin >= $4::timestamptz)
        returning ${COLONNES}`,
      [abonnementId, statut, periodeFin, finFactureEchouee],
    );
    return res.rows[0] ? versAbonnement(res.rows[0]) : null;
  }

  /**
   * Une modification (`customer.subscription.updated`) : la résiliation programmée posée ou retirée, et la périodicité
   * (relue sur le prix : la montée au Pro, par la page Offre ou par la page de Stripe, change le prix du même abonnement). Un abonnement fini ne
   * change plus. Une fin retirée efface l'annonce de la suite du numéro (B2b) : reposée, elle s'annonce de nouveau.
   */
  async modifier(
    abonnementId: string,
    m: {
      finPrevueLe: Date | null; periodicite: PeriodiciteOffre | null; essaiFinLe?: Date | null;
      /** Les sièges relus chez Stripe (livraison 7) ; absents, ceux déjà notés restent. */
      sieges?: number;
      /** Les packs de contacts relus chez Stripe (2026-11-24) ; absents, ceux déjà notés restent. */
      packsContacts?: number;
      /**
       * La formule lue sur le PRIX de l'abonnement (lot 1b du Solo) : la montée du Solo au Pro change le prix du même
       * abonnement. Absente (prix inconnu), celle déjà notée reste.
       */
      formule?: FormulePayee;
    },
  ): Promise<(AbonnementOffre & { formuleAvant: FormulePayee }) | null> {
    // La formule d'AVANT, verrouillée : l'alerte de la montée ne part qu'au changement réel, et deux événements concurrents
    // ne se croient pas tous deux le premier. 🔴 Le CTE est JOINT à la mise à jour (`from avant`) : lu seulement au
    // `returning`, il était évalué APRÈS la mise à jour et ne voyait plus la ligne (`null`, mesuré sur Postgres le
    // 2026-12-16 par le test d'intégration de la 0361).
    const res = await this.pool.query<Ligne & { formule_avant: FormulePayee }>(
      `with avant as (
         select stripe_subscription_id as id, formule as formule_avant from abonnements_offre
          where stripe_subscription_id = $1 and fini_le is null for update
       )
       update abonnements_offre
          set fin_prevue_le = $2, periodicite = coalesce($3, periodicite),
              essai_fin_le = case when essai_fin_le is not null and essai_fin_le <= now() then essai_fin_le else coalesce($4, essai_fin_le) end,
              sieges = coalesce($5, sieges), packs_contacts = coalesce($6, packs_contacts),
              -- 🔴 La formule ne fait que MONTER ici (rouge 2 de la relecture du lot 1b) : un événement ancien ou rejoué qui
              -- porte encore le prix du Solo ne fait jamais redescendre un Pro monté (son numéro seul est déjà arrêté).
              formule = case when $7 = 'pro' then 'pro' else formule end,
              suite_annoncee_le = case when $2::timestamptz is null then null else suite_annoncee_le end,
              -- La résiliation retirée retire la descente (0361) : sans fin, il n'y a plus de Solo à créer à la fin.
              descente_solo = case when $2::timestamptz is null then false else descente_solo end,
              maj_le = now()
         from avant
        where abonnements_offre.stripe_subscription_id = avant.id
        returning ${COLONNES.split(', ').map((c) => `abonnements_offre.${c}`).join(', ')}, avant.formule_avant`,
      [abonnementId, m.finPrevueLe, m.periodicite, m.essaiFinLe ?? null, m.sieges ?? null, m.packsContacts ?? null, m.formule ?? null],
    );
    const l = res.rows[0];
    return l ? { ...versAbonnement(l), formuleAvant: l.formule_avant } : null;
  }

  /** La formule notée d'un abonnement d'offre VIVANT (lot 1b), `null` s'il est inconnu ou fini. */
  async formuleDe(abonnementId: string): Promise<FormulePayee | null> {
    const res = await this.pool.query<{ formule: FormulePayee }>(
      `select formule from abonnements_offre where stripe_subscription_id = $1 and fini_le is null`, [abonnementId],
    );
    return res.rows[0]?.formule ?? null;
  }

  /**
   * LA DESCENTE EN SOLO PROGRAMMÉE (0361, lot 1b) : posée sur le Pro VIVANT de l'espace, de formule Pro, APRÈS que sa
   * résiliation a été posée chez Stripe ; retirée (`false`) quand le client y renonce. `null` : aucun Pro vivant.
   */
  async noterDescenteSolo(tenantId: string, descente: boolean): Promise<{ abonnementId: string } | null> {
    const res = await this.pool.query<{ stripe_subscription_id: string }>(
      `update abonnements_offre set descente_solo = $2, maj_le = now()
        where tenant_id = $1 and fini_le is null and formule = 'pro'
        returning stripe_subscription_id`,
      [tenantId, descente],
    );
    return res.rows[0] ? { abonnementId: res.rows[0].stripe_subscription_id } : null;
  }

  /**
   * L'ESSAI ÉCOURTÉ (révision du Crédit WhatsApp, 2026-11-04, décision 6) : la console a arrêté l'essai chez Stripe, sa fin
   * s'avance tout de suite, sans attendre le webhook (la formule se lit payée dans la foulée). Seulement un essai EN COURS, et
   * seulement vers plus tôt : un Pro payé dès le départ n'a rien à écourter. Rend l'espace touché, `null` si rien n'a changé.
   */
  async noterFinEssai(abonnementId: string, finLe: Date): Promise<{ tenantId: string } | null> {
    const res = await this.pool.query<{ tenant_id: string }>(
      `update abonnements_offre set essai_fin_le = $2, maj_le = now()
        where stripe_subscription_id = $1 and fini_le is null and essai_fin_le is not null and essai_fin_le > $2
        returning tenant_id`,
      [abonnementId, finLe],
    );
    return res.rows[0] ? { tenantId: res.rows[0].tenant_id } : null;
  }

  /**
   * Les sièges payés du Pro (livraison 7), tels que Stripe vient de les rendre à la route d'achat : la limite d'utilisateurs
   * suit sans attendre le webhook, qui les relira aussi. Un Pro fini ne change plus ; `null` s'il est inconnu ou fini.
   */
  async noterSieges(abonnementId: string, sieges: number): Promise<{ tenantId: string } | null> {
    const res = await this.pool.query<{ tenant_id: string }>(
      `update abonnements_offre set sieges = $2, maj_le = now()
        where stripe_subscription_id = $1 and fini_le is null
        returning tenant_id`,
      [abonnementId, sieges],
    );
    return res.rows[0] ? { tenantId: res.rows[0].tenant_id } : null;
  }

  /** Les packs de contacts du Pro (2026-11-24), comme `noterSieges` : la limite suit sans attendre le webhook. */
  async noterPacksContacts(abonnementId: string, packs: number): Promise<{ tenantId: string } | null> {
    const res = await this.pool.query<{ tenant_id: string }>(
      `update abonnements_offre set packs_contacts = $2, maj_le = now()
        where stripe_subscription_id = $1 and fini_le is null
        returning tenant_id`,
      [abonnementId, packs],
    );
    return res.rows[0] ? { tenantId: res.rows[0].tenant_id } : null;
  }

  /**
   * RENDRE LE NUMÉRO À LA FIN DU PRO (lot 6, B2b, décision de Julien du 2026-10-07) : posé ou retiré sur le Pro VIVANT de
   * l'espace, tant qu'il court. `false` : aucun Pro vivant (rien à rendre « à la fin »). À la fin du Pro, un numéro rendu
   * n'est pas recréé en numéro seul : il suit le chemin du lot 4 (`src/offres/numero-inclus.ts`).
   */
  async rendreLeNumero(tenantId: string, rendre: boolean): Promise<boolean> {
    const res = await this.pool.query(
      `update abonnements_offre set rendre_numero = $2, maj_le = now() where tenant_id = $1 and fini_le is null and formule = 'pro'`,
      [tenantId, rendre],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /**
   * La suite du numéro fourni que le Pro vivant de l'espace annonce (B2b) : sa fin prévue et le choix de rendre. `null`
   * sans Pro vivant ou sans numéro fourni attribué : rien à annoncer. Lue par la vue de l'offre et le rappel de Claude.
   * 🔴 Le Pro SEUL (`formule = 'pro'`, offre Solo) : le Solo n'inclut pas le numéro, payé à part pendant qu'il court ; sans
   * ce filtre, sa fin annoncerait par e-mail un numéro « qui passe à 3,50 € », et « rendre à la fin » s'y noterait sans
   * effet (`surFinDuPro` ne tourne que pour un Pro). Même filtre dans `aAnnoncer` et `rendreLeNumero`.
   */
  async suiteDuNumero(tenantId: string): Promise<{ finPrevueLe: Date | null; rendreNumero: boolean } | null> {
    const res = await this.pool.query<{ fin_prevue_le: Date | null; rendre_numero: boolean }>(
      `select o.fin_prevue_le, o.rendre_numero from abonnements_offre o
        where o.tenant_id = $1 and o.fini_le is null and o.formule = 'pro'
          and exists (select 1 from numeros_fournis n where n.tenant_id = o.tenant_id and n.statut = 'attribue')`,
      [tenantId],
    );
    const l = res.rows[0];
    return l ? { finPrevueLe: l.fin_prevue_le, rendreNumero: l.rendre_numero } : null;
  }

  /**
   * Les Pro dont la suite du numéro est à annoncer par e-mail (B2b) : vivants, fin prévue, numéro fourni attribué et
   * gardé, pas encore annoncés. Lu par le balayage des abonnements du worker, toutes les 15 minutes.
   */
  async aAnnoncer(): Promise<Array<{ tenantId: string; abonnementId: string; finPrevueLe: Date }>> {
    const res = await this.pool.query<{ tenant_id: string; stripe_subscription_id: string; fin_prevue_le: Date }>(
      `select o.tenant_id, o.stripe_subscription_id, o.fin_prevue_le from abonnements_offre o
        where o.fini_le is null and o.formule = 'pro' and o.fin_prevue_le is not null and o.suite_annoncee_le is null and not o.rendre_numero
          and exists (select 1 from numeros_fournis n where n.tenant_id = o.tenant_id and n.statut = 'attribue')
        order by o.fin_prevue_le`,
    );
    return res.rows.map((r) => ({ tenantId: r.tenant_id, abonnementId: r.stripe_subscription_id, finPrevueLe: r.fin_prevue_le }));
  }

  /** L'annonce est partie (B2b) : notée une fois par fin prévue. `false` : déjà notée, ou plus rien à annoncer. */
  async noterAnnonce(abonnementId: string): Promise<boolean> {
    const res = await this.pool.query(
      `update abonnements_offre set suite_annoncee_le = now(), maj_le = now()
        where stripe_subscription_id = $1 and fini_le is null and fin_prevue_le is not null and suite_annoncee_le is null`,
      [abonnementId],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /**
   * La fin effective (`customer.subscription.deleted`) : l'espace revient en Base. Datée et raisonnée UNE fois : un rejeu
   * ne déplace ni la date ni la raison. Rend l'abonnement, `null` s'il est inconnu. `premiereFin` dit si CET appel l'a
   * fini (jaune 11 de la relecture de B1) : un rejeu de `customer.subscription.deleted` ne réalerte pas. Lue sur l'état
   * d'avant, verrouillé, pour que deux fins concurrentes ne se croient pas toutes deux premières.
   */
  async finir(abonnementId: string, raison: RaisonFinOffre, finiLe: Date): Promise<(AbonnementOffre & { premiereFin: boolean }) | null> {
    const res = await this.pool.query<Ligne & { premiere_fin: boolean }>(
      `with avant as (select fini_le as fini_avant from abonnements_offre where stripe_subscription_id = $1 for update)
       update abonnements_offre
          set statut = 'resilie', fini_le = coalesce(fini_le, $3), fin_raison = coalesce(fin_raison, $2), maj_le = now()
        where stripe_subscription_id = $1
        returning ${COLONNES}, (select fini_avant from avant) is null as premiere_fin`,
      [abonnementId, raison, finiLe],
    );
    const l = res.rows[0];
    return l ? { ...versAbonnement(l), premiereFin: l.premiere_fin } : null;
  }

  /**
   * L'espace a-t-il un abonnement d'offre vivant, Pro OU Solo ? 🔴 Ce n'est pas « il a le Pro » : un Solo vivant répond vrai
   * aussi. Qui veut le Pro lit l'offre, ou `formuleVivante`.
   */
  async vivant(tenantId: string): Promise<boolean> {
    const res = await this.pool.query(`select 1 from abonnements_offre where tenant_id = $1 and fini_le is null`, [tenantId]);
    return (res.rowCount ?? 0) > 0;
  }

  /** La formule de l'abonnement d'offre vivant de l'espace (spec Solo), `null` sans abonnement vivant. */
  async formuleVivante(tenantId: string): Promise<FormulePayee | null> {
    const res = await this.pool.query<{ formule: FormulePayee }>(
      `select formule from abonnements_offre where tenant_id = $1 and fini_le is null`, [tenantId],
    );
    return res.rows[0]?.formule ?? null;
  }

  /**
   * Le Pro VIVANT de l'espace s'il est en essai (`essai_fin_le` à venir), `null` sinon (2026-11-17, lot 2 du plan
   * `docs/superpowers/plans/2026-11-17-numero-fourni-application-et-essai.md`). Pendant l'essai, le numéro fourni n'est
   * plus inclus : il se paie 3,50 €, déduits de la première facture du Pro. 🔴 `essai_fin_le` reste en base après l'essai
   * (une date passée), et l'essai ÉCOURTÉ (`trial_end=now`) la ramène à maintenant (`noterFinEssai`) : seule une date à
   * venir dit un essai en cours. 🔴 Un Pro seulement (2026-12-17) : un Solo en essai n’inclut pas le numéro, n’a pas de
   * remise de 3,50 € et ne déduit rien du Pro.
   */
  async enEssai(tenantId: string): Promise<{ abonnementId: string; livemode: boolean } | null> {
    const res = await this.pool.query<{ stripe_subscription_id: string; livemode: boolean }>(
      `select stripe_subscription_id, livemode from abonnements_offre
        where tenant_id = $1 and fini_le is null and essai_fin_le is not null and essai_fin_le > now() and formule = 'pro'
        order by cree_le desc limit 1`,
      [tenantId],
    );
    const l = res.rows[0];
    return l ? { abonnementId: l.stripe_subscription_id, livemode: l.livemode } : null;
  }

  /**
   * Le COMPTE de l'espace a-t-il déjà eu une formule payée, dans l'un de ses numéros, même finie ? L'essai gratuit se
   * donne une fois par compte (comptes à plusieurs numéros) : l'abonnement passé d'un numéro rattaché vaut pour tous. Pour
   * un espace seul, c'est « a-t-il déjà eu un abonnement ».
   */
  async dejaDansLeCompte(tenantId: string): Promise<boolean> {
    const res = await this.pool.query<{ deja: boolean }>(
      `select exists (select 1 from abonnements_offre a where a.tenant_id = any(${ESPACES_DU_COMPTE_SQL('$1::uuid')})) as deja`,
      [tenantId],
    );
    return res.rows[0]?.deja === true;
  }

  /** Le Pro de l'espace : le vivant s'il y en a un, sinon le dernier fini ; `null` s'il n'en a jamais eu. */
  async deLEspace(tenantId: string): Promise<AbonnementOffre | null> {
    const res = await this.pool.query<Ligne>(
      `select ${COLONNES} from abonnements_offre where tenant_id = $1 order by (fini_le is null) desc, cree_le desc limit 1`,
      [tenantId],
    );
    return res.rows[0] ? versAbonnement(res.rows[0]) : null;
  }

  /**
   * Le Pro de l'espace pour la vue de l'offre (2026-10-26) : le même que `deLEspace`, avec sa date de souscription. Une
   * méthode à part, pour ne rien ajouter à ce que rendent les autres (leurs tests d'intégration comparent des objets).
   */
  async resume(tenantId: string): Promise<ResumePro | null> {
    const res = await this.pool.query<Ligne & { cree_le: Date }>(
      `select ${COLONNES}, cree_le from abonnements_offre where tenant_id = $1 order by (fini_le is null) desc, cree_le desc limit 1`,
      [tenantId],
    );
    const l = res.rows[0];
    if (!l) return null;
    const a = versAbonnement(l);
    return {
      statut: a.statut, periodicite: a.periodicite, periodeFin: a.periodeFin, finPrevueLe: a.finPrevueLe,
      essaiFinLe: a.essaiFinLe, finiLe: a.finiLe, finRaison: a.finRaison, formule: a.formule, descenteSolo: a.descenteSolo,
      creeLe: l.cree_le,
    };
  }
}
