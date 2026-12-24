import type { Pool } from 'pg';
import { PREFIXE_ENVOI_API } from '../api/cible-rcs';
import { PREFIXE_LIGNE_HUBSPOT } from '../hubspot-workflow/envoi';
import { PREFIXE_LIGNE_WOO } from '../woocommerce/lignes';
import { ficheActive } from '../crm/contact-store.pg';
import { BOUNDS_CTE, STATS_TZ, type DateRange } from '../stats/range';
import { LIGNE_RELANCE_PANIER, PREFIXE_LIGNE_SHOPIFY, type SourceVente, type Touche, type VenteAttribuee } from './attribution';
import { campagneLevier, ligneDuMessage, origineLevier, sourceDeCampagne, sourceDeLaLigne, sourceDeLOrigine } from './perimetre-leviers';
import { BORNES_ACHATS, type AchatsShopifyVue, type LigneCommandeVue } from '../../web/lib/partage/achats-shopify';
import { journaliser } from '../lib/journal';
import { messageDe } from '../lib/erreur';

/**
 * Ce que la base somme pour une période (plan 2026-10-30, lot 2) : les montants sont des décimaux en TEXTE, additionnés
 * par Postgres et par devise, jamais par du code. `test` sépare les commandes de la passerelle de test de Shopify.
 */
export interface LignesChiffre {
  totaux: Array<{ test: boolean; devise: string; brut: string; prouve: string; commandes: number }>;
  ventes: Array<{
    test: boolean; source: SourceVente; campaignId: string | null; nom: string | null; devise: string; brut: string; prouve: string;
    commandes: number;
  }>;
  /** Les relances parties dans la période, par leur jour de Paris (`relances_panier_jour`). */
  relances: number;
  /** Les ventes `relance_panier` dont la RELANCE tombe dans la période (et non le paiement). */
  recuperes: Array<{ test: boolean; devise: string; montant: string; commandes: number }>;
}

/** Le chiffre cumulé jour par jour, par devise : un point par jour qui a une vente, décimaux en texte. */
export type SerieChiffre = Array<{ jour: string; devise: string; brutCumule: string; prouveCumule: string }>;

/** La somme, et la part prouvée, d'un groupe de ventes : `trim_scale` rend `150.5` plutôt que `150.500`. */
const SOMMES = `trim_scale(sum(v.montant))::text as brut,
       trim_scale(coalesce(sum(v.montant) filter (where v.preuve is not null), 0))::text as prouve,
       count(*)::int as commandes`;

/** Une vente à figer : la commande, son montant dans la devise de la boutique, et son attribution. */
export type VenteAEnregistrer = {
  commandeId: string;
  /** `null` : une vente prouvée par les seuls UTM, d'une commande sans téléphone ni fiche. */
  contactId: string | null;
  /** Décimal en texte (`49.90`) : jamais un flottant entre Shopify et la base. */
  montant: string;
  devise: string;
  payeeLe: Date;
  test: boolean;
} & VenteAttribuee;

interface LigneTouche { source: SourceVente; le: Date; campaign_id: string | null; modele: string | null; lance_scenario: boolean }

/**
 * LES TOUCHES D'UN CONTACT (migration 0261, plan 2026-10-28, tâche 2), lues à deux endroits :
 * - les DESTINATAIRES de Campagnes, pour les campagnes et la relance de panier. Les autres lignes Shopify (confirmation,
 *   expédition), les envois `[API]` (API publique, `send_template_to_contact`) et ceux des workflows HubSpot n'en sont
 *   jamais une, bien qu'elles partagent l'origine `campagne` : elles se reconnaissent par leur nom (`attribution.ts`,
 *   `PREFIXE_ENVOI_API`, `PREFIXE_LIGNE_HUBSPOT`) ;
 * - les MESSAGES du fil du contact, pour le scénario (`scenario`), l'agent IA (`ia`) et l'agent de Meta (`mba`). Le fil
 *   se trouve par son `wa_id` (chiffres du numéro, BSUID ou visiteur), la règle de `matchWaIdPredicat`, par l'index unique. Un
 *   message du scénario d'une LIGNE Shopify est une touche de son automation (`ligneDuMessage`, décision 32).
 * « Livré » = `delivered` ou `read`. En filière `application`, aucun accusé n'arrive jamais : parti sans échec suffit.
 * Une campagne qui lance un scénario n'a pas d'accusé non plus (identifiant de message synthétique) : partie suffit.
 */
export const TOUCHES = `
  with fils as (
    select v.id from conversations v
     where v.tenant_id = $1 and v.wa_id in (
       select x from contacts c,
              lateral (values (regexp_replace(coalesce(c.phone_e164, ''), '[^0-9]', '', 'g')), (c.bsuid), (c.visiteur_id)) as t(x)
        where c.tenant_id = $1 and c.id = $2 and x is not null and x <> ''
     )
  )
  select ${sourceDeCampagne('k', '$6')} as source,
         r.sent_at as le,
         case when k.name = $6 then null else k.id end as campaign_id,
         k.template_name as modele,
         (k.workflow_id is not null and k.name <> $6) as lance_scenario
    from campaign_recipients r join campaigns k on k.id = r.campaign_id
   where k.tenant_id = $1 and r.contact_id = $2 and r.status = 'sent'
     and ($3::timestamptz is null or r.sent_at >= $3) and r.sent_at <= $4
     and ${campagneLevier('k', { relance: '$6', shopify: '$7', api: '$8', hubspot: '$10' })}
     and ($9::text is null or k.template_name = $9)
     and (r.delivery_status in ('delivered', 'read')
          or (r.delivery_status is distinct from 'failed' and ($5 or k.workflow_id is not null)))
  union all
  select coalesce(${sourceDeLaLigne('lg')}, ${sourceDeLOrigine('m')}),
         m.created_at, null::uuid, m.template_name, false
    from conversation_messages m
    ${ligneDuMessage('m', '$1', 'lg')}
   where m.conversation_id in (select id from fils)
     and m.direction = 'out' and ${origineLevier('m')}
     and ($3::timestamptz is null or m.created_at >= $3) and m.created_at <= $4
     and ($9::text is null or m.template_name = $9)
     and (m.statut in ('delivered', 'read') or ($5 and m.statut is distinct from 'failed'))
  order by le desc`;

/**
 * LA DERNIÈRE CAMPAGNE DE L'ESPACE QUI A ENVOYÉ UN MODÈLE, sans contact (plan 2026-10-30, attribution sans téléphone) :
 * la preuve par UTM d'une commande sans téléphone ni fiche. La même règle de « livré » que `TOUCHES`, et ses exclusions
 * étendues à TOUTES les lignes Shopify, relance comprise (la relance ne se prouve que par son panier). Les messages d'un
 * scénario ou d'un agent n'y sont pas : ils supposent un contact, et les retrouver sans lui balaierait tous les fils de
 * l'espace. Le chemin : les campagnes de l'espace qui portent ce modèle, puis leurs destinataires par la clé de
 * `campaign_recipients`. ⚠️ Sans contact, rien ne dit que ce client a reçu CETTE campagne : deux campagnes du même modèle
 * se départagent par leur dernier envoi avant le paiement.
 */
const CAMPAGNE_DU_MODELE = `
  select k.id as campaign_id, max(r.sent_at) as le, (k.workflow_id is not null) as lance_scenario
    from campaigns k join campaign_recipients r on r.campaign_id = k.id
   where k.tenant_id = $1 and k.template_name = $2 and r.status = 'sent' and r.sent_at <= $3
     and not (starts_with(k.name, $5) or starts_with(k.name, $6) or starts_with(k.name, $7) or starts_with(k.name, $8))
     and (r.delivery_status in ('delivered', 'read')
          or (r.delivery_status is distinct from 'failed' and ($4 or k.workflow_id is not null)))
   group by k.id
   order by le desc
   limit 1`;

export class PgVentesStore {
  constructor(private readonly pool: Pool) {}

  /** Les touches du contact entre deux dates, la plus récente d'abord. */
  async touches(tenantId: string, contactId: string, depuis: Date, jusqua: Date, filiereApplication: boolean): Promise<Touche[]> {
    return this.lire(tenantId, contactId, depuis, jusqua, filiereApplication, null);
  }

  /** La dernière touche qui a envoyé ce modèle au contact, sans limite de date (la preuve par UTM). */
  async derniereToucheDuModele(tenantId: string, contactId: string, modele: string, jusqua: Date, filiereApplication: boolean): Promise<Touche | null> {
    return (await this.lire(tenantId, contactId, null, jusqua, filiereApplication, modele))[0] ?? null;
  }

  /** La dernière campagne de l'espace qui a envoyé ce modèle avant `jusqua`, sans contact (`CAMPAGNE_DU_MODELE`). */
  async derniereCampagneDuModele(tenantId: string, modele: string, jusqua: Date, filiereApplication: boolean): Promise<Touche | null> {
    const res = await this.pool.query<{ campaign_id: string; le: Date; lance_scenario: boolean }>(CAMPAGNE_DU_MODELE, [
      tenantId, modele, jusqua, filiereApplication, PREFIXE_LIGNE_SHOPIFY, PREFIXE_ENVOI_API, PREFIXE_LIGNE_HUBSPOT, PREFIXE_LIGNE_WOO,
    ]);
    const r = res.rows[0];
    return r ? { source: 'campagne', le: r.le, campaignId: r.campaign_id, modele, lanceScenario: r.lance_scenario } : null;
  }

  /** La relance PARTIE d'un panier (`issue = 'envoye'`), ou `null` : pas relancé, relance refusée, panier inconnu ou purgé. */
  async panierRelance(tenantId: string, jeton: string): Promise<{ relanceLe: Date } | null> {
    const res = await this.pool.query<{ relance_le: Date }>(
      `select relance_le from shopify_paniers where tenant_id = $1 and jeton = $2 and relance_le is not null and issue = 'envoye'`,
      [tenantId, jeton],
    );
    return res.rows[0] ? { relanceLe: res.rows[0].relance_le } : null;
  }

  /** Fige une vente. `deja` : la commande est déjà là (Shopify réessaie `orders/paid`). */
  async enregistrer(tenantId: string, v: VenteAEnregistrer): Promise<'enregistree' | 'deja'> {
    const res = await this.pool.query(
      `insert into ventes_attribuees
         (tenant_id, commande_id, contact_id, montant, devise, payee_le, source, campaign_id, preuve, relance_le, test)
       values ($1, $2, $3, $4::numeric, $5, $6, $7, $8, $9, $10, $11)
       on conflict (tenant_id, commande_id) where commande_id is not null do nothing`,
      [tenantId, v.commandeId, v.contactId, v.montant, v.devise, v.payeeLe, v.source, v.campaignId, v.preuve, v.relanceLe, v.test],
    );
    return (res.rowCount ?? 0) > 0 ? 'enregistree' : 'deja';
  }

  /**
   * La preuve par UTM, relue après coup (`src/shopify/preuve-utm.ts`) : la vente de la commande prend sa source prouvée,
   * sauf si son panier relancé la prouve déjà (la preuve `panier` ne se remplace jamais) ; absente (aucune touche dans la
   * fenêtre à la réception), elle se crée, mais seulement pour une fiche encore VIVANTE (une demande d'effacement arrivée
   * entre-temps ne doit pas recréer de lien vers la personne) et une boutique branchée AVANT le paiement (un rebranchement
   * suit un effacement qui a pu anonymiser la vente : la recréer la doublerait). Une seule instruction : l'instantané commun des CTE fait
   * que l'insertion ne voit pas la mise à jour, et n'insère que s'il n'existait aucune vente. Sans contact (aucune fiche
   * derrière la commande), il n'y a pas de fiche vivante à exiger : la garde de la boutique, elle, reste.
   */
  async appliquerPreuveUtm(tenantId: string, v: VenteAEnregistrer): Promise<'appliquee' | 'ignoree'> {
    const res = await this.pool.query<{ n: number }>(
      `with maj as (
         update ventes_attribuees set source = $7, campaign_id = $8, preuve = $9, relance_le = $10
          where tenant_id = $1 and commande_id = $2 and preuve is distinct from 'panier'
         returning 1
       ), ins as (
         insert into ventes_attribuees
           (tenant_id, commande_id, contact_id, montant, devise, payee_le, source, campaign_id, preuve, relance_le, test)
         select $1, $2, $3, $4::numeric, $5, $6, $7, $8, $9, $10, $11
          where not exists (select 1 from ventes_attribuees where tenant_id = $1 and commande_id = $2)
            and ($3::uuid is null or exists (select 1 from contacts c where c.tenant_id = $1 and c.id = $3 and ${ficheActive('c')}))
            -- Une boutique (re)branchée APRÈS le paiement : l'effacement d'avant a peut-être anonymisé la vente de cette
            -- commande, introuvable par son numéro ; la recréer la compterait deux fois (relecture du lot 6).
            and exists (select 1 from shopify_boutiques b where b.tenant_id = $1 and b.connectee_le <= $6)
         on conflict (tenant_id, commande_id) where commande_id is not null do nothing
         returning 1
       )
       select ((select count(*) from maj) + (select count(*) from ins))::int as n`,
      [tenantId, v.commandeId, v.contactId, v.montant, v.devise, v.payeeLe, v.source, v.campaignId, v.preuve, v.relanceLe, v.test],
    );
    return (res.rows[0]?.n ?? 0) > 0 ? 'appliquee' : 'ignoree';
  }

  /** `customers/redact` : ces commandes perdent leur numéro et leur contact ; le montant, la devise et la source restent. */
  async anonymiserCommandes(tenantId: string, commandeIds: readonly string[]): Promise<number> {
    if (commandeIds.length === 0) return 0;
    const res = await this.pool.query(
      `update ventes_attribuees set commande_id = null, contact_id = null where tenant_id = $1 and commande_id = any($2::text[])`,
      [tenantId, commandeIds],
    );
    return res.rowCount ?? 0;
  }

  /**
   * Le chiffre d'une période, en trois lectures : les ventes par leur date de PAIEMENT (par source, avec le nom actuel de
   * la campagne ; une campagne supprimée garde sa ligne, sans nom), les relances par leur jour, et les récupérés par leur
   * date de RELANCE (la décision de la spec : relancés et récupérés se comptent sur la même date). `payee_le >= start_ts`
   * y est toujours vrai (une relance précède le paiement) et laisse l'index `(tenant_id, payee_le)` servir.
   */
  async lireChiffre(tenantId: string, range: DateRange): Promise<LignesChiffre> {
    const p = [tenantId, range.from, range.to, STATS_TZ];
    const [totaux, ventes, relances, recuperes] = await Promise.all([
      this.pool.query<{ test: boolean; devise: string; brut: string; prouve: string; commandes: number }>(
        `with ${BOUNDS_CTE}
         select v.test, v.devise, ${SOMMES}
           from ventes_attribuees v, bounds b
          where v.tenant_id = $1 and v.payee_le >= b.start_ts and v.payee_le < b.end_ts
          group by v.test, v.devise
          order by v.test, v.devise`,
        p,
      ),
      this.pool.query<{
        test: boolean; source: SourceVente; campaign_id: string | null; nom: string | null; devise: string; brut: string; prouve: string;
        commandes: number;
      }>(
        `with ${BOUNDS_CTE}
         select v.test, v.source, v.campaign_id, k.name as nom, v.devise, ${SOMMES}
           from ventes_attribuees v
           cross join bounds b
           left join campaigns k on k.id = v.campaign_id and k.tenant_id = v.tenant_id
          where v.tenant_id = $1 and v.payee_le >= b.start_ts and v.payee_le < b.end_ts
          group by v.test, v.source, v.campaign_id, k.name, v.devise
          order by sum(v.montant) desc, v.source, k.name`,
        p,
      ),
      this.pool.query<{ n: number }>(
        `select coalesce(sum(n), 0)::int as n from relances_panier_jour where tenant_id = $1 and jour between $2::date and $3::date`,
        p.slice(0, 3),
      ),
      this.pool.query<{ test: boolean; devise: string; montant: string; commandes: number }>(
        `with ${BOUNDS_CTE}
         select v.test, v.devise, trim_scale(sum(v.montant))::text as montant, count(*)::int as commandes
           from ventes_attribuees v, bounds b
          where v.tenant_id = $1 and v.source = 'relance_panier'
            and v.relance_le >= b.start_ts and v.relance_le < b.end_ts and v.payee_le >= b.start_ts
          group by v.test, v.devise
          order by v.test, v.devise`,
        p,
      ),
    ]);
    return {
      totaux: totaux.rows.map((r) => ({ test: r.test, devise: r.devise, brut: r.brut, prouve: r.prouve, commandes: r.commandes })),
      ventes: ventes.rows.map((r) => ({
        test: r.test, source: r.source, campaignId: r.campaign_id, nom: r.nom, devise: r.devise, brut: r.brut, prouve: r.prouve,
        commandes: r.commandes,
      })),
      relances: relances.rows[0]?.n ?? 0,
      recuperes: recuperes.rows.map((r) => ({ test: r.test, devise: r.devise, montant: r.montant, commandes: r.commandes })),
    };
  }

  /**
   * Le chiffre d'une période, JOUR PAR JOUR et CUMULÉ (plan 2026-11-06, tâche 2) : la courbe « ramené » du ROI. Ventes
   * réelles seulement (jamais une commande de test), datées de leur PAIEMENT en jour de Paris, comme `lireChiffre`, et
   * par devise. Le cumul est fait par Postgres (fenêtre), jamais en JavaScript : les montants restent des décimaux en
   * texte, et le dernier point d'une devise égale le `brut` de `lireChiffre` sur la même plage. Seuls les jours qui ont
   * une vente ont une ligne : l'écran porte le cumul d'un jour sur les suivants.
   */
  async lireSerieChiffre(tenantId: string, range: DateRange): Promise<SerieChiffre> {
    const res = await this.pool.query<{ jour: string; devise: string; brut: string; prouve: string }>(
      `with ${BOUNDS_CTE},
       jours as (
         select to_char(v.payee_le at time zone $4, 'YYYY-MM-DD') as jour, v.devise,
                sum(v.montant) as brut, coalesce(sum(v.montant) filter (where v.preuve is not null), 0) as prouve
           from ventes_attribuees v, bounds b
          where v.tenant_id = $1 and not v.test and v.payee_le >= b.start_ts and v.payee_le < b.end_ts
          group by 1, 2
       )
       select jour, devise,
              trim_scale(sum(brut) over (partition by devise order by jour))::text as brut,
              trim_scale(sum(prouve) over (partition by devise order by jour))::text as prouve
         from jours
        order by jour, devise`,
      [tenantId, range.from, range.to, STATS_TZ],
    );
    return res.rows.map((r) => ({ jour: r.jour, devise: r.devise, brutCumule: r.brut, prouveCumule: r.prouve }));
  }

  /**
   * L'ONGLET « SHOPIFY » DE LA FICHE (plan 2026-11-16) : la boutique, les commandes du contact et leur attribution, et
   * les paniers de son numéro. `null` : contact inconnu de l'espace (ou effacé). 🔴 Chaque requête porte `tenant_id = $1`,
   * le seul contrôle d'isolation ici (le rôle de l'application contourne la RLS).
   * Le résumé suit la règle des filtres « Achats et activité » (toutes les commandes, test compris, dépense dans la devise
   * de la boutique, `src/crm/segments.ts`) ; ce que WhatsApp a rapporté suit celle du chiffre attribué (test exclu).
   */
  async achatsDuContact(tenantId: string, contactId: string): Promise<AchatsShopifyVue | null> {
    const fiche = await this.pool.query<{ telephone: string | null }>(
      `select c.phone_e164 as telephone from contacts c where c.tenant_id = $1 and c.id = $2 and ${ficheActive('c')}`,
      [tenantId, contactId],
    );
    if (fiche.rows.length === 0) return null;
    // La boutique de l'espace : Shopify, sinon WooCommerce (lot 3 ; une plateforme par espace). Ses commandes sont dans les
    // MÊMES tables (`shopify_commandes`, identifiants `wc:` pour WooCommerce), ses ventes dans `ventes_attribuees`.
    type LigneBoutique = { plateforme: 'shopify' | 'woocommerce'; nom: string | null; domaine: string; devise: string | null; commandes_depuis: Date; coupee_le: Date | null };
    const boutique = await this.pool.query<LigneBoutique>(
      `select 'shopify' as plateforme, nom, domaine, devise, commandes_depuis, coupee_le from shopify_boutiques where tenant_id = $1
       union all
       select 'woocommerce', nom, adresse, devise, commandes_depuis, coupee_le from woocommerce_boutiques where tenant_id = $1
       order by 1
       limit 1`,
      [tenantId],
    );
    const b = boutique.rows[0];
    const vide: AchatsShopifyVue = {
      boutique: null, resume: { commandes: 0, commandesTest: 0, depense: '0', derniereLe: null }, rapporte: [], commandes: [], paniers: [],
    };
    if (!b) return vide;
    const telephone = fiche.rows[0]?.telephone ?? null;
    const [resume, rapporte, commandes, paniers] = await Promise.all([
      this.pool.query<{ commandes: number; commandes_test: number; depense: string; derniere_le: Date | null }>(
        `select count(*)::int as commandes, (count(*) filter (where o.test))::int as commandes_test,
                trim_scale(coalesce(sum(o.montant) filter (where o.devise = coalesce($3::text, o.devise)), 0))::text as depense,
                max(o.payee_le) as derniere_le
           from shopify_commandes o
          where o.tenant_id = $1 and o.contact_id = $2`,
        [tenantId, contactId, b.devise],
      ),
      this.pool.query<{ devise: string; montant: string; prouve: string; commandes: number }>(
        `select v.devise, trim_scale(sum(v.montant))::text as montant,
                trim_scale(coalesce(sum(v.montant) filter (where v.preuve is not null), 0))::text as prouve,
                count(*)::int as commandes
           from ventes_attribuees v
           join shopify_commandes o on o.tenant_id = v.tenant_id and o.commande_id = v.commande_id
          where v.tenant_id = $1 and o.contact_id = $2 and not v.test
          group by v.devise
          order by v.devise`,
        [tenantId, contactId],
      ),
      this.pool.query<{
        commande_id: string; payee_le: Date; montant: string | null; devise: string | null; test: boolean;
        source: SourceVente | null; campagne: string | null; preuve: 'panier' | 'utm' | null; expediee_le: Date | null;
      }>(
        `select o.commande_id, o.payee_le, trim_scale(o.montant)::text as montant, o.devise, o.test,
                v.source, k.name as campagne, v.preuve, j.expediee_le
           from shopify_commandes o
           left join ventes_attribuees v on v.tenant_id = o.tenant_id and v.commande_id = o.commande_id
           left join campaigns k on k.id = v.campaign_id and k.tenant_id = o.tenant_id
           left join shopify_joignabilite j on j.tenant_id = o.tenant_id and j.commande_id = o.commande_id
          where o.tenant_id = $1 and o.contact_id = $2
          order by o.payee_le desc, o.commande_id desc
          limit ${BORNES_ACHATS.commandes}`,
        [tenantId, contactId],
      ),
      telephone === null
        ? Promise.resolve({ rows: [] as Array<{ ouvert_le: Date; relance_le: Date | null; ferme_le: Date | null; issue: string | null }> })
        : this.pool.query<{ ouvert_le: Date; relance_le: Date | null; ferme_le: Date | null; issue: string | null }>(
          `select ouvert_le, relance_le, ferme_le, issue from shopify_paniers
            where tenant_id = $1 and telephone = $2
            order by ouvert_le desc
            limit ${BORNES_ACHATS.paniers}`,
          [tenantId, telephone],
        ),
    ]);
    const r = resume.rows[0];
    const lignes = await this.lignesDesCommandes(tenantId, commandes.rows.map((x) => x.commande_id));
    const etiquettesShopify = await this.etiquettesShopifyDuContact(tenantId, contactId);
    return {
      ...(etiquettesShopify ? { etiquettesShopify } : {}),
      boutique: {
        plateforme: b.plateforme, nom: b.nom, domaine: b.domaine, devise: b.devise, commandesDepuis: b.commandes_depuis.toISOString(),
        coupeeLe: b.coupee_le?.toISOString() ?? null,
      },
      resume: {
        commandes: r?.commandes ?? 0, commandesTest: r?.commandes_test ?? 0, depense: r?.depense ?? '0', derniereLe: r?.derniere_le?.toISOString() ?? null,
      },
      rapporte: rapporte.rows.map((x) => ({ devise: x.devise, montant: x.montant, prouve: x.prouve, commandes: x.commandes })),
      commandes: commandes.rows.map((x) => ({
        commandeId: x.commande_id, payeeLe: x.payee_le.toISOString(), montant: x.montant, devise: x.devise, test: x.test,
        attribution: x.source === null ? null : { source: x.source, campagne: x.campagne, preuve: x.preuve },
        expedieeLe: x.expediee_le?.toISOString() ?? null,
        ...(lignes === null ? {} : { lignes: lignes.get(x.commande_id)?.lignes ?? [], lignesTronquees: lignes.get(x.commande_id)?.tronquees ?? false }),
      })),
      paniers: paniers.rows.map((x) => ({
        ouvertLe: x.ouvert_le.toISOString(), relanceLe: x.relance_le?.toISOString() ?? null, fermeLe: x.ferme_le?.toISOString() ?? null, issue: x.issue,
      })),
    };
  }

  /**
   * LES ÉTIQUETTES SHOPIFY DE LA FICHE (segments Shopify enrichis, lot 6b), AU MIEUX : celles que la dernière
   * synchronisation aboutie a lues sur son client, dans l'ordre alphabétique sans la casse, et la date de cette
   * synchronisation. `null` sans synchronisation aboutie, ou sur une panne (l'onglet reste celui d'avant). Dans l'espace.
   */
  private async etiquettesShopifyDuContact(tenantId: string, contactId: string): Promise<{ etiquettes: string[]; synchroLe: string } | null> {
    try {
      const synchro = await this.pool.query<{ synchro_le: Date | null }>(
        `select synchro_le from shopify_etiquettes_synchro where tenant_id = $1`, [tenantId],
      );
      const le = synchro.rows[0]?.synchro_le ?? null;
      if (le === null) return null;
      const res = await this.pool.query<{ etiquette: string }>(
        // Une fiche reliée à plusieurs clients Shopify (lot 6b bis) : la même étiquette donnée par deux clients n'apparaît qu'une fois.
        `select etiquette from shopify_etiquettes where tenant_id = $1 and contact_id = $2 group by etiquette order by lower(etiquette), etiquette`,
        [tenantId, contactId],
      );
      return { etiquettes: res.rows.map((x) => x.etiquette), synchroLe: le.toISOString() };
    } catch (err) {
      journaliser('warn', 'shopify_etiquettes_fiche_illisibles', { tenantId, erreur: messageDe(err) });
      return null;
    }
  }

  /**
   * 🔴 LES LIGNES DES COMMANDES AFFICHÉES (segments Shopify enrichis, lot 3), AU MIEUX : l'onglet existait avant elles, il
   * ne doit pas tomber avec elles. Une panne (la table pas encore créée, migration 0311 non bloquante) rend `null`, et
   * l'onglet reste celui d'avant, sans lignes. Dans l'ordre de Shopify (l'identifiant de ligne croît), dans l'espace.
   */
  private async lignesDesCommandes(
    tenantId: string, commandeIds: readonly string[],
  ): Promise<Map<string, { lignes: LigneCommandeVue[]; tronquees: boolean }> | null> {
    if (commandeIds.length === 0) return new Map();
    try {
      const [lignes, tronquees] = await Promise.all([
        this.pool.query<{ commande_id: string; titre: string; variante_titre: string | null; sku: string | null; quantite: number; carte_cadeau: boolean }>(
          `select commande_id, titre, variante_titre, sku, quantite, carte_cadeau
             from shopify_commande_lignes
            where tenant_id = $1 and commande_id = any($2::text[])
            order by commande_id, length(ligne_id), ligne_id`,
          [tenantId, commandeIds],
        ),
        this.pool.query<{ commande_id: string }>(
          `select commande_id from shopify_commandes where tenant_id = $1 and commande_id = any($2::text[]) and lignes_tronquees`,
          [tenantId, commandeIds],
        ),
      ]);
      const parCommande = new Map(commandeIds.map((id) => [id, { lignes: [] as LigneCommandeVue[], tronquees: false }]));
      for (const l of lignes.rows) {
        parCommande.get(l.commande_id)?.lignes.push({
          titre: l.titre, varianteTitre: l.variante_titre, sku: l.sku, quantite: l.quantite, carteCadeau: l.carte_cadeau,
        });
      }
      for (const t of tronquees.rows) {
        const c = parCommande.get(t.commande_id);
        if (c) c.tronquees = true;
      }
      return parCommande;
    } catch (err) {
      journaliser('warn', 'shopify_lignes_illisibles', { tenantId, erreur: messageDe(err) });
      return null;
    }
  }

  private async lire(
    tenantId: string, contactId: string, depuis: Date | null, jusqua: Date, filiereApplication: boolean, modele: string | null,
  ): Promise<Touche[]> {
    const res = await this.pool.query<LigneTouche>(TOUCHES, [
      tenantId, contactId, depuis, jusqua, filiereApplication, LIGNE_RELANCE_PANIER, PREFIXE_LIGNE_SHOPIFY, PREFIXE_ENVOI_API, modele,
      PREFIXE_LIGNE_HUBSPOT,
    ]);
    return res.rows.map((r) => ({ source: r.source, le: r.le, campaignId: r.campaign_id, modele: r.modele, lanceScenario: r.lance_scenario }));
  }
}
