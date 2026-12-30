import type { Pool } from 'pg';
import { enTransaction } from '../db/transaction';
import { ficheActive } from '../crm/contact-store.pg';
import { DROITS, appelsHorsVente, droitsDe, ORDRE_DES_OFFRES, type Droits, type Offre } from './offres';
import { automationComptee } from './automations';
import { PERSONNES_COMPTEES_SQL } from './membres';
import { COMPTE_DE_SQL, ESPACES_COMPTES_SQL } from '../comptes/sql';
import { PACKS_BUSINESS_VIVANTS_SQL } from './packs-business.pg';
import { optionActiveSql } from '../agences/options';
import { PUBLIQUES, marquePublique, type LignePublique, type MarquePublique } from '../agences/marque.pg';
import { SOLDE_REPRISE_CREDIT_MICRO_EUR } from '../../web/lib/partage/credit-whatsapp';

/**
 * L'OFFRE D'UN ESPACE (lot 6, spec `docs/superpowers/specs/2026-10-07-offres-et-limites-design.md`, § 3).
 *
 * 🔴 UNE SEULE DÉFINITION, EN SQL : `offre_de_l_espace` (migration 0218). Ce store la lit, les balayages qui dépendent
 * de l'offre (l'analyse, la purge des conversations) l'appellent dans leur requête. Une seconde définition en TypeScript
 * finirait par diverger de celle des balayages. La lecture passe par `OffresEnCache` (`src/offres/cache.ts`).
 */
export interface OffreEspace {
  offre: Offre;
  droits: Droits;
  /** La fin effective du dernier Pro d'un espace revenu en Base (le gel, le délai de la conservation) ; `null` sinon. */
  retourEnBaseLe: Date | null;
  /**
   * Le Pro vivant (livraison 7) : ses sièges payés et ses packs de contacts (2026-11-24), déjà comptés dans `droits`, et sa
   * formule, qui fixe le prix du siège et du pack suivants. `null` ou absent hors Pro.
   */
  pro?: { sieges: number; packsContacts: number; periodicite: 'mois' | 'an' } | null;
  /**
   * Le Business (2026-11-26) : les contacts qu'il comprend (la limite de `/ops`, ou les 5 000 de la grille) et ses packs
   * payés sur leur abonnement à part (`packs_contacts_business`), déjà comptés dans `droits`. `null` ou absent hors Business.
   */
  business?: { contactsInclus: number; packsContacts: number } | null;
  /**
   * Le lien de l'espace avec une agence (0367) : il EST l'espace d'une agence, ou celui d'un marchand qu'elle règle (`nom`,
   * le sien), ou ni l'un ni l'autre. Requis : l'oublier ouvrirait les achats chez un marchand sans rien signaler.
   */
  agence: AgenceDeLEspace;
  /**
   * La création de l'espace, lue avec son offre pour ne rien coûter de plus : le plafond d'appels par heure d'un espace de
   * moins de 24 heures la lit à chaque appel, dans ce cache (`src/auth/plafond-espace.ts`). Absente ou `null` (un espace
   * inconnu, une offre illisible) : un espace ancien, sans la marge du premier jour. Celle du principal pour un espace ajouté.
   */
  creeLe?: Date | null;
  /**
   * Le compte de l'espace (spec du 2026-12-29) : son espace principal (lui-même s'il est seul ou principal), et s'il lui a
   * été AJOUTÉ. L'offre, ses achats et ses réglages sont ceux du principal. Absent quand l'offre est illisible : rien n'est
   * alors tenu pour ajouté, donc rien n'est gelé pendant une panne (`src/comptes/gel.ts`).
   */
  compte?: { principalId: string; ajoute: boolean };
}

/** `marque` : celle de l'agence, validée et servie (0377), dont la console d'un marchand s'habille ; `null` sans elle. */
/** `suspendue` : une agence suspendue ne pilote plus rien, son espace n'est plus que celui de sa propre offre. */
/** `supportPrioritaire`, `nomSousLeWidget` : ses options (`src/agences/options.ts`). Sans la seconde, le widget d'un marchand ne porte aucun nom. */
export type AgenceDeLEspace = { role: 'agence'; suspendue: boolean; supportPrioritaire: boolean }
  | { role: 'marchand'; nom: string; marque?: MarquePublique | null; nomSousLeWidget: string | null } | null;

export interface SourceOffres {
  offreDe(tenantId: string): Promise<OffreEspace>;
}

const OFFRES: ReadonlySet<string> = new Set<Offre>(ORDRE_DES_OFFRES);

export class PgOffresStore implements SourceOffres {
  constructor(private readonly pool: Pool) {}

  /**
   * Un espace inconnu est en Base : la fonction SQL le dit aussi.
   * 🔴 Tout ce qui fait l'offre se lit sur le PRINCIPAL du compte (`p`, spec du 2026-12-29) : un espace ajouté n'a ni
   * abonnement ni réglage à lui. Les lectures d'agence restent sur l'espace : ni une agence ni son client n'entre dans un compte.
   */
  async offreDe(tenantId: string): Promise<OffreEspace> {
    const P = '(select id from p)';
    const r = await this.pool.query<{
      offre: string; principal: string | null; ajoute: boolean | null; entreprise_numeros: number | null;
      entreprise_utilisateurs: number | null; entreprise_contacts: number | null;
      entreprise_commission_pct: number | null; conservation: number | null; dernier_fini: Date | null;
      sieges: number | null; packs_contacts: number | null; periodicite: 'mois' | 'an' | null; business_utilisateurs: number | null;
      business_contacts: number | null; packs_business: number | null; agence_du_marchand: string | null; agence_suspendue: boolean | null;
      agence_support: boolean | null; agence_widget: boolean | null;
      marque: LignePublique | null; cree_le: Date | null;
    }>(
      `with p as (select ${COMPTE_DE_SQL('$1::uuid')} as id)
       select offre_de_l_espace($1::uuid) as offre,
              ${P} as principal, ${P} <> $1::uuid as ajoute,
              (select t.created_at from tenants t where t.id = ${P}) as cree_le,
              ${PACKS_BUSINESS_VIVANTS_SQL(P)} as packs_business,
              (select t.entreprise_utilisateurs from tenants t where t.id = ${P}) as entreprise_utilisateurs,
              (select t.entreprise_numeros from tenants t where t.id = ${P}) as entreprise_numeros,
              (select t.business_utilisateurs from tenants t where t.id = ${P}) as business_utilisateurs,
              (select t.business_contacts from tenants t where t.id = ${P}) as business_contacts,
              (select t.entreprise_contacts from tenants t where t.id = ${P}) as entreprise_contacts,
              (select t.entreprise_commission_pct from tenants t where t.id = ${P}) as entreprise_commission_pct,
              (select s.conversation_retention_days from tenant_settings s where s.tenant_id = ${P}) as conservation,
              (select max(a.fini_le) from abonnements_offre a where a.tenant_id = ${P}) as dernier_fini,
              (select a.sieges from abonnements_offre a where a.tenant_id = ${P} and a.fini_le is null) as sieges,
              (select a.packs_contacts from abonnements_offre a where a.tenant_id = ${P} and a.fini_le is null) as packs_contacts,
              (select a.periodicite from abonnements_offre a where a.tenant_id = ${P} and a.fini_le is null) as periodicite,
              (select g.nom from tenants t join agences g on g.id = t.agence_id where t.id = $1::uuid) as agence_du_marchand,
              (select json_build_object(${PUBLIQUES.map((c) => `'${c}', m.${c}`).join(', ')})
                 from tenants t join agences g on g.id = t.agence_id join agences_marques m on m.agence_id = g.id
                where t.id = $1::uuid and m.etat = 'validee' and g.suspendue_le is null) as marque,
              (select ${optionActiveSql('g', 'widget')} from tenants t join agences g on g.id = t.agence_id where t.id = $1::uuid) as agence_widget,
              (select ${optionActiveSql('g', 'support')} from agences g where g.tenant_id = $1::uuid) as agence_support,
              (select g.suspendue_le is not null from agences g where g.tenant_id = $1::uuid) as agence_suspendue`,
      [tenantId],
    );
    const l = r.rows[0];
    const offre: Offre = l && OFFRES.has(l.offre) ? (l.offre as Offre) : 'base';
    // Les sièges et les packs ne comptent qu'en Pro : une Entreprise qui garde un Pro vivant a ses propres limites (/ops).
    const pro = offre === 'pro' && l?.periodicite
      ? { sieges: l.sieges ?? 0, packsContacts: l.packs_contacts ?? 0, periodicite: l.periodicite }
      : null;
    // Ses packs ne comptent qu'en Business : retiré dans /ops, l'espace perd leur limite tout de suite (leur fin de droit
    // résilie l'abonnement chez Stripe).
    const business = offre === 'business'
      ? { contactsInclus: l?.business_contacts ?? DROITS.business.limites.contacts ?? 0, packsContacts: l?.packs_business ?? 0 }
      : null;
    const droits = droitsDe(offre, offre === 'entreprise'
      ? {
        utilisateurs: l?.entreprise_utilisateurs ?? null, conservationJours: l?.conservation ?? null,
        contacts: l?.entreprise_contacts ?? null, commissionPct: l?.entreprise_commission_pct ?? null,
        numeros: l?.entreprise_numeros ?? null,
      }
      // Le Business ne prend de /ops que ses limites d'utilisateurs et de contacts (`droitsDe`) : vides, la grille.
      : offre === 'business'
        ? { utilisateurs: l?.business_utilisateurs ?? null, conservationJours: null, contacts: l?.business_contacts ?? null }
        : null,
    pro?.sieges ?? 0, pro?.packsContacts ?? business?.packsContacts ?? 0);
    const marque = l?.marque ? marquePublique(l.marque) : null;
    const agence: AgenceDeLEspace = l?.agence_du_marchand != null
      ? { role: 'marchand', nom: l.agence_du_marchand, marque, nomSousLeWidget: l.agence_widget ? marque?.nom ?? l.agence_du_marchand : null }
      : l?.agence_suspendue != null ? { role: 'agence', suspendue: l.agence_suspendue, supportPrioritaire: l.agence_support === true } : null;
    // L'équipe d'une agence pilote ses clients (0384) : elle ne se compte pas, quelle que soit la formule de son propre espace.
    if (agence?.role === 'agence' && !agence.suspendue) Object.assign(droits.limites, { utilisateurs: null, admins: null });
    // Le numéro inclus dans la formule est celui du PRINCIPAL (comptes à plusieurs numéros) : un numéro ajouté ne l'est pas,
    // sinon un Pro à quatre numéros aurait quatre numéros fournis offerts.
    if (l?.ajoute === true) Object.assign(droits.limites, { numeroInclus: false });
    // Une agence, suspendue ou non, et ses marchands n'achètent aucune formule : les plafonds d'appels vendus ne valent pas pour eux.
    if (agence !== null) Object.assign(droits.limites, appelsHorsVente(droits.limites));
    return {
      offre,
      droits,
      retourEnBaseLe: offre === 'base' ? (l?.dernier_fini ?? null) : null,
      pro,
      business,
      agence,
      creeLe: l?.cree_le ?? null,
      ...(l?.principal ? { compte: { principalId: l.principal, ajoute: l.ajoute === true } } : {}),
    };
  }

  /**
   * Ce que l'espace a consommé de ses limites, en une requête : les fiches que la limite de contacts compte (les fiches
   * actives, quelle que soit leur origine et dans toutes les offres, décision de Julien du 2026-11-25), les automations allumées du client (aucun propriétaire, rayon général), les membres actifs (invitations en attente comprises).
   * Les mêmes comptes que les gardes (`PgContactStore.verifierPlaceContacts` et `src/offres/automations.ts`, dont les
   * prédicats sont importés, `src/offres/membres.ts`) ; ce que voient la console et `get_plan`, et ce que lisent les courriels
   * de franchissement.
   * 🔴 AU COMPTE (lot 2 des comptes) : ce sont les fiches, les automations et les PERSONNES des numéros que compte l'espace
   * (`ESPACES_COMPTES_SQL`, `PERSONNES_COMPTEES_SQL`), les mêmes textes que les gardes. Le retrait d'un siège ou d'un pack
   * se mesure donc à l'usage du compte.
   */
  async usage(tenantId: string): Promise<{ contacts: number; automations: number; membres: number }> {
    const r = await this.pool.query<{ contacts: number; automations: number; membres: number }>(
      `select (select count(*) from contacts c where c.tenant_id = any(${ESPACES_COMPTES_SQL('$1::uuid')}) and ${ficheActive('c')})::int as contacts,
              (select count(*) from automations a where a.tenant_id = any(${ESPACES_COMPTES_SQL('$1::uuid')}) and ${automationComptee('a')})::int as automations,
              (select count(*) from ${PERSONNES_COMPTEES_SQL('$1::uuid')} p)::int as membres`,
      [tenantId],
    );
    const l = r.rows[0];
    return l ? { contacts: l.contacts, automations: l.automations, membres: l.membres } : { contacts: 0, automations: 0, membres: 0 };
  }

  /**
   * L'offre posée à la main d'un espace telle que l'exploitation l'a réglée (l'Entreprise, et depuis le 2026-10-27 le
   * Business), `null` pour un espace inconnu.
   */
  async lireEntreprise(tenantId: string): Promise<ReglageEntreprise | null> {
    const r = await this.pool.query<{
      offre_entreprise: boolean; entreprise_utilisateurs: number | null; conversation_retention_days: number | null;
      entreprise_contacts: number | null; entreprise_commission_pct: number | null;
      offre_business: boolean; business_utilisateurs: number | null; offre_business_essai_fin_le: Date | null;
      entreprise_commission_messages_pct: number | null; entreprise_plafond_ia_micro_eur: string | null;
      contacts_remplacer_anciens: boolean | null; business_contacts: number | null; contacts_inactifs_jours: number | null;
      agence_du_marchand: string | null; numero_ajoute: boolean;
    }>(
      `select t.offre_entreprise, t.entreprise_utilisateurs, s.conversation_retention_days,
              t.entreprise_contacts, t.entreprise_commission_pct, t.offre_business, t.business_utilisateurs, t.business_contacts,
              t.offre_business_essai_fin_le, t.entreprise_commission_messages_pct, t.entreprise_plafond_ia_micro_eur,
              s.contacts_remplacer_anciens, s.contacts_inactifs_jours, g.nom as agence_du_marchand, t.compte_id is not null as numero_ajoute
         from tenants t left join tenant_settings s on s.tenant_id = t.id left join agences g on g.id = t.agence_id
        where t.id = $1`,
      [tenantId],
    );
    const l = r.rows[0];
    return l
      ? {
        entreprise: l.offre_entreprise, utilisateurs: l.entreprise_utilisateurs, conservationJours: l.conversation_retention_days,
        contacts: l.entreprise_contacts, commissionPct: l.entreprise_commission_pct,
        business: l.offre_business, utilisateursBusiness: l.business_utilisateurs, contactsBusiness: l.business_contacts,
        businessEssaiFinLe: l.offre_business_essai_fin_le,
        commissionMessagesPct: l.entreprise_commission_messages_pct,
        remplacerAnciens: l.contacts_remplacer_anciens === true,
        contactsInactifsJours: l.contacts_inactifs_jours ?? null,
        // En euros entiers à l'écran, en micro-euros en base (0268) : la colonne n'accepte que des euros ronds d'ici.
        plafondIaMoisEuros: l.entreprise_plafond_ia_micro_eur === null ? null : Math.round(Number(l.entreprise_plafond_ia_micro_eur) / 1_000_000),
        agenceDuMarchand: l.agence_du_marchand,
        // Dit seulement quand il l'est : un espace seul rend le même objet qu'avant.
        ...(l.numero_ajoute ? { numeroAjoute: true } : {}),
      }
      : null;
  }

  /**
   * Ce que l'exploitant doit savoir avant de poser ou de retirer une offre à la main (spec Business) : un Pro payé encore
   * vivant chez Stripe (poser le Business sans le résilier ferait payer deux fois), un numéro payé à part (inclus en
   * Business, à arrêter quand le Business est confirmé), un numéro fourni que plus rien ne couvrirait au retrait. Et
   * depuis l'Entreprise illimitée (2026-11-02) : un numéro sur la ligne du Crédit WhatsApp sans de quoi payer un message.
   * Hors Entreprise, il ne pourrait plus rien envoyer, réponses comprises, avant un achat.
   */
  async alertes(tenantId: string): Promise<AlertesOffreManuelle> {
    const r = await this.pool.query<{
      pro: boolean; pro_couvre: boolean; numero_seul: boolean; fourni: boolean; ligne_sans_credit: boolean; option_wa: boolean;
    }>(
      `select exists (select 1 from abonnements_offre where tenant_id = $1 and fini_le is null) as pro,
              exists (select 1 from abonnements_offre where tenant_id = $1 and fini_le is null and formule = 'pro') as pro_couvre,
              exists (select 1 from abonnements_numero where tenant_id = $1 and statut <> 'resilie') as numero_seul,
              exists (select 1 from numeros_fournis where tenant_id = $1 and statut = 'attribue') as fourni,
              exists (select 1 from lignes_credit_whatsapp l where l.tenant_id = $1 and l.retiree_le is null and l.arretee_le is null)
                and coalesce((select w.solde_micro_eur from credits_whatsapp w where w.tenant_id = $1), 0) < $2 as ligne_sans_credit,
              exists (select 1 from options_credit_whatsapp where tenant_id = $1 and fini_le is null) as option_wa`,
      [tenantId, SOLDE_REPRISE_CREDIT_MICRO_EUR],
    );
    const l = r.rows[0] ?? { pro: false, pro_couvre: false, numero_seul: false, fourni: false, ligne_sans_credit: false, option_wa: false };
    // 🔴 Un Solo vivant est un abonnement payé (`proPayeVivant`) mais il ne couvre ni le numéro fourni ni l'option du
    // Crédit WhatsApp (spec du 2026-12-16) : seul un Pro les couvre (jaune 3 de la relecture du lot 1a).
    return {
      proPayeVivant: l.pro, numeroSeulVivant: l.numero_seul, numeroFourniSansCouverture: l.fourni && !l.pro_couvre && !l.numero_seul,
      ligneCreditWhatsappSansCredit: l.ligne_sans_credit,
      // Sans Pro, retirer le Business ou l'Entreprise résiliera l'option du Crédit WhatsApp (sa fin de droit, lot 4a).
      optionCreditWhatsappSansDroit: l.option_wa && !l.pro_couvre,
      // Poser l'Entreprise la rend inutile (illimitée), sans la résilier : elle resterait facturée (relecture du lot 4a).
      optionCreditWhatsappVivante: l.option_wa,
    };
  }

  /**
   * Pose ou retire l'Entreprise, sa limite d'utilisateurs et sa conservation (lot 6, `/ops`), en une transaction. La
   * conservation (`tenant_settings.conversation_retention_days`) s'écrit par un upsert ciblé, qui ne touche aucun autre
   * réglage, et SEULEMENT si elle est donnée : changer d'offre ne doit jamais déclencher une purge. `false` pour un espace
   * inconnu, sans rien écrire.
   */
  async ecrireEntreprise(tenantId: string, r: EcritureEntreprise): Promise<boolean> {
    return enTransaction(this.pool, async (client) => {
      // La sortie de l'Entreprise est datée (migration 0221, lot 6, C) : la conservation de la Base n'y mord qu'après
      // 30 jours de grâce. Seulement au passage de l'Entreprise à la Base ; y rester ne repousse pas la date.
      // Les contacts et la commission (spec offres v2) ne s'écrivent que DONNÉS : absents, ils restent tels quels.
      // Le Business (spec du 2026-10-27) : une seule offre posée à la main, l'Entreprise le fait tomber ; absent, il reste
      // tel quel. Sa sortie est datée comme celle de l'Entreprise (la grâce de la conservation, la couverture du numéro).
      // Les deux colonnes de date relisent l'état AVANT la mise à jour (Postgres évalue tout `set` sur l'ancienne ligne).
      // Le Crédit WhatsApp (plan du 2026-10-30, tâche 8) : la commission des messages ne s'écrit que DONNÉE. L'illimité ne
      // s'écrit nulle part : il se lit sur l'Entreprise seule (décision du 2026-11-02, `PgConditionsCreditStore`).
      const maj = await client.query(
        `update tenants
            set offre_entreprise = $2, entreprise_utilisateurs = $3,
                entreprise_quittee_le = case when offre_entreprise and not $2 then now() else entreprise_quittee_le end,
                entreprise_contacts = case when $4 then $5::int else entreprise_contacts end,
                entreprise_commission_pct = case when $6 then $7::int else entreprise_commission_pct end,
                offre_business = case when $2 then false when $8::boolean is null then offre_business else $8::boolean end,
                business_quitte_le = case
                  when offre_business and ($2 or $8::boolean = false) then now() else business_quitte_le end,
                business_utilisateurs = case when $9 then $10::int else business_utilisateurs end,
                offre_business_essai_fin_le = case
                  when $2 or $8::boolean = false then null when $15 then $16::timestamptz else offre_business_essai_fin_le end,
                entreprise_commission_messages_pct = case when $11 then $12::int else entreprise_commission_messages_pct end,
                entreprise_plafond_ia_micro_eur = case when $13 then $14::bigint else entreprise_plafond_ia_micro_eur end,
                business_contacts = case when $17 then $18::int else business_contacts end
          where id = $1`,
        [
          tenantId, r.entreprise, r.utilisateurs, r.contacts !== undefined, r.contacts ?? null, r.commissionPct !== undefined,
          r.commissionPct ?? null, r.business ?? null, r.utilisateursBusiness !== undefined, r.utilisateursBusiness ?? null,
          r.commissionMessagesPct !== undefined, r.commissionMessagesPct ?? null,
          r.plafondIaMoisEuros !== undefined, r.plafondIaMoisEuros == null ? null : r.plafondIaMoisEuros * 1_000_000,
          r.businessEssaiFinLe !== undefined, r.businessEssaiFinLe ?? null,
          r.contactsBusiness !== undefined, r.contactsBusiness ?? null,
        ],
      );
      if ((maj.rowCount ?? 0) === 0) return false;
      if (r.remplacerAnciens !== undefined) {
        await client.query(
          `insert into tenant_settings (tenant_id, contacts_remplacer_anciens, updated_at) values ($1, $2, now())
           on conflict (tenant_id) do update set contacts_remplacer_anciens = excluded.contacts_remplacer_anciens, updated_at = now()`,
          [tenantId, r.remplacerAnciens],
        );
      }
      if (r.contactsInactifsJours !== undefined) {
        await client.query(
          `insert into tenant_settings (tenant_id, contacts_inactifs_jours, updated_at) values ($1, $2, now())
           on conflict (tenant_id) do update set contacts_inactifs_jours = excluded.contacts_inactifs_jours, updated_at = now()`,
          [tenantId, r.contactsInactifsJours],
        );
      }
      if (r.conservationJours === undefined) return true;
      await client.query(
        `insert into tenant_settings (tenant_id, conversation_retention_days, updated_at) values ($1, $2, now())
         on conflict (tenant_id) do update set conversation_retention_days = excluded.conversation_retention_days, updated_at = now()`,
        [tenantId, r.conservationJours],
      );
      return true;
    });
  }
}

/**
 * Ce que l'exploitation ÉCRIT : la conservation ABSENTE est laissée telle quelle (relecture finale du lot 6). `null` = sans
 * limite pour les utilisateurs, le défaut de l'instance pour la conservation.
 */
export interface EcritureEntreprise {
  entreprise: boolean;
  utilisateurs: number | null;
  conservationJours?: number | null;
  /** Absent = inchangé, `null` = le défaut de l'Entreprise (sans limite). */
  contacts?: number | null;
  /** Absent = inchangée, `null` = le défaut (10 %). */
  commissionPct?: number | null;
  /** Le Business posé à la main (spec du 2026-10-27). Absent = inchangé ; l'Entreprise posée le fait tomber. */
  business?: boolean;
  /** La limite d'utilisateurs du Business : absente = inchangée, `null` = les 5 de la grille. */
  utilisateursBusiness?: number | null;
  /** La limite de contacts du Business (0324, 2026-11-25) : absente = inchangée, `null` = les 5 000 de la grille. */
  contactsBusiness?: number | null;
  /**
   * L'essai du Business (révision du Crédit WhatsApp, 2026-11-04) : une date = en essai jusqu'à elle, `null` = confirmé ;
   * absente = inchangée. L'Entreprise posée ou le Business retiré l'effacent.
   */
  businessEssaiFinLe?: Date | null;
  /** La commission des messages négociée : absente = inchangée, `null` = la globale de `/ops`. */
  commissionMessagesPct?: number | null;
  /** Le plafond de sécurité de l'IA du mois, en euros entiers : absent = inchangé, `null` = le défaut de l'instance. */
  plafondIaMoisEuros?: number | null;
  /**
   * L'option « le plus ancien laisse sa place » (0322, lot 2 du 2026-11-24) : absente = inchangée. Elle ne joue qu'en
   * Business et en Entreprise (`offreRemplaceLesAnciens`), cochée ici comme dans Réglages.
   */
  remplacerAnciens?: boolean;
  /**
   * X de la règle « effacer les contacts sans message depuis X jours » (0352, 2026-12-07) : absent = inchangé, `null` =
   * éteinte. Elle ne joue qu'en Business et en Entreprise, réglée ici comme dans Paramètres.
   */
  contactsInactifsJours?: number | null;
}

/** Ce que l'exploitant doit voir avant de poser ou de retirer une offre à la main (`PgOffresStore.alertes`). */
export interface AlertesOffreManuelle {
  proPayeVivant: boolean;
  numeroSeulVivant: boolean;
  numeroFourniSansCouverture: boolean;
  /** Un numéro est sur la ligne du Crédit WhatsApp et le solde ne couvre plus un message : hors Entreprise, tout s'arrête. */
  ligneCreditWhatsappSansCredit: boolean;
  /** L'espace a l'option du Crédit WhatsApp sans Pro : retirer l'offre posée à la main la résilie, ses envois s'arrêtent. */
  optionCreditWhatsappSansDroit: boolean;
  /**
   * L'espace a l'option du Crédit WhatsApp : poser l'Entreprise la rend inutile (illimitée) sans la résilier, elle reste
   * facturée tant que Julien ne la résilie pas chez Stripe. Ses lignes, elles, restent actives à sa fin.
   */
  optionCreditWhatsappVivante: boolean;
}

/** Ce que l'exploitation règle sur un espace (`/ops/offre/:tenantId`). `null` = sans limite, ou le défaut de l'instance. */
export interface ReglageEntreprise {
  entreprise: boolean;
  utilisateurs: number | null;
  conservationJours: number | null;
  contacts: number | null;
  commissionPct: number | null;
  /** Le Business posé à la main, et ses limites d'utilisateurs et de contacts (`null` = celles de la grille). */
  business: boolean;
  utilisateursBusiness: number | null;
  contactsBusiness: number | null;
  /**
   * La fin de l'essai du Business, tant que Julien ne l'a pas confirmé (`null` : confirmé, ou sans Business). Tant
   * qu'elle n'est pas effacée, même passée, l'option Crédit WhatsApp ne s'ouvre pas (`formulePayee`).
   */
  businessEssaiFinLe: Date | null;
  /** La commission des messages WhatsApp négociée par une Entreprise (`null` = la globale). Son illimité ne se règle pas. */
  commissionMessagesPct: number | null;
  /**
   * Le plafond de sécurité de l'IA d'une Entreprise, en euros par mois (Entreprise illimitée, lot B) : `null` = le défaut
   * de l'instance (`ENTREPRISE_PLAFOND_IA_EUROS_MOIS`). Sans effet hors Entreprise.
   */
  plafondIaMoisEuros: number | null;
  /** L'option « le plus ancien laisse sa place » (0322, lot 2 du 2026-11-24), lue dans les réglages de l'espace. */
  remplacerAnciens: boolean;
  /** X de la règle des contacts sans message (0352, 2026-12-07), `null` = éteinte, lu dans les réglages de l'espace. */
  contactsInactifsJours: number | null;
  /** L'agence dont cet espace est un client (0367), `null` sinon : c'est elle qui choisit sa formule. */
  agenceDuMarchand: string | null;
  /** L'espace est un numéro ajouté à un compte (0396) : sa formule est celle du premier numéro, aucune ne se pose ici. Absent : non. */
  numeroAjoute?: boolean;
}
