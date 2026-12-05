import type { Pool } from 'pg';
import { randomBytes } from 'node:crypto';
import { decryptSecret, encryptSecret } from '../crypto/secretbox';
import { enTransaction } from '../db/transaction';
import type { ClesWoo } from './api';

/**
 * LE MAGASIN DE L'INTÉGRATION WOOCOMMERCE (plan 2026-12-05, lot 1, tâche 3), seul à écrire les tables `woocommerce_*`
 * (migration 0347).
 *
 * 🔴 `tenant_id = $1` SUR CHAQUE REQUÊTE, sauf QUATRE exceptions nommées ici : deux lectures qui DONNENT l'espace,
 * `parReception` (le chemin d'un webhook) et `recevoirAutorisation` (le jeton que WooCommerce renvoie avec les clés) ; et
 * deux regards sur l'adresse dans les AUTRES espaces, `tenueAilleurs` (un refus avant d'envoyer le marchand chez WordPress)
 * et la reprise d'une adresse coupée ailleurs dans `connecter`.
 *
 * 🔴 LES CLÉS ET LE SECRET NE SORTENT JAMAIS VERS UN ÉCRAN : `lire` ne les sélectionne pas ; `acces`,
 * `autorisationRecue` et `parReception` les rendent déchiffrés, pour appeler la boutique ou vérifier une signature, et à
 * personne d'autre.
 */

export type OrigineWoo = 'console' | 'claude_code';
export type EtatBoutiqueWoo = 'connectee' | 'coupee';

export interface VueBoutiqueWoo {
  adresse: string;
  nom: string | null;
  devise: string | null;
  email: string | null;
  etat: EtatBoutiqueWoo;
  motifCoupure: string | null;
  coupeeLe: string | null;
  brancheeLe: string;
  origine: OrigineWoo;
  /** Les identifiants de nos webhooks chez la boutique ; moins de deux : à refaire (la relecture du lot 2 s'en charge). */
  webhooks: number[];
  avisEnvoyeLe: string | null;
  commandesDepuis: string;
}

export interface AccesWoo {
  adresse: string;
  /** Nulles une fois la boutique coupée : rebrancher redemande « Approuver ». */
  cles: ClesWoo | null;
  secretWebhooks: string;
  reception: string;
  webhooks: number[];
  etat: EtatBoutiqueWoo;
}

export interface AutorisationWoo {
  adresse: string;
  origine: OrigineWoo;
  creeLe: string;
  expireLe: string;
  recueLe: string | null;
  finieLe: string | null;
  echec: string | null;
}

export interface AutorisationRecue {
  adresse: string;
  origine: OrigineWoo;
  par: string | null;
  /** Nulles une fois la finalisation passée (réussie ou non) : un rejeu ne peut plus rien brancher. */
  cles: ClesWoo | null;
  finie: boolean;
}

export type IssueReception = { issue: 'recue'; tenantId: string } | { issue: 'inconnue' | 'expiree' | 'deja' };
export type IssueConnexionWoo = 'connectee' | 'boutique_ailleurs' | 'autre_plateforme';

export interface AttestationWoo {
  coche: boolean;
  texte: string;
  email: string | null;
  le: string;
  adresse: string;
}

interface LigneBoutique {
  adresse: string; nom: string | null; devise: string | null; email: string | null; etat: EtatBoutiqueWoo;
  motif_coupure: string | null; coupee_le: Date | null; branchee_le: Date; origine: OrigineWoo; webhooks: string[];
  avis_envoye_le: Date | null; commandes_depuis: Date;
}

/** `bigint[]` arrive en chaînes : les identifiants de WooCommerce tiennent dans un nombre. */
const nombres = (ids: readonly (string | number)[]): number[] => ids.map(Number);

export class PgWooStore {
  constructor(private readonly pool: Pool, private readonly cle: string) {}

  private chiffrerCles(c: ClesWoo): string {
    return encryptSecret(JSON.stringify({ cle: c.cle, secret: c.secret }), this.cle);
  }

  private dechiffrerCles(chiffre: string | null): ClesWoo | null {
    if (chiffre === null) return null;
    const c = JSON.parse(decryptSecret(chiffre, this.cle)) as { cle?: unknown; secret?: unknown };
    return typeof c.cle === 'string' && typeof c.secret === 'string' ? { cle: c.cle, secret: c.secret } : null;
  }

  async lire(tenantId: string): Promise<VueBoutiqueWoo | null> {
    const r = (await this.pool.query<LigneBoutique>(
      `select adresse, nom, devise, email, etat, motif_coupure, coupee_le, branchee_le, origine, webhooks, avis_envoye_le,
              commandes_depuis
         from woocommerce_boutiques where tenant_id = $1`,
      [tenantId],
    )).rows[0];
    if (!r) return null;
    return {
      adresse: r.adresse, nom: r.nom, devise: r.devise, email: r.email, etat: r.etat, motifCoupure: r.motif_coupure,
      coupeeLe: r.coupee_le?.toISOString() ?? null, brancheeLe: r.branchee_le.toISOString(), origine: r.origine,
      webhooks: nombres(r.webhooks), avisEnvoyeLe: r.avis_envoye_le?.toISOString() ?? null,
      commandesDepuis: r.commandes_depuis.toISOString(),
    };
  }

  /** Cette adresse est-elle branchée dans un AUTRE espace ? (un refus avant d'envoyer le marchand chez WordPress) */
  async tenueAilleurs(tenantId: string, adresse: string): Promise<boolean> {
    return (await this.pool.query(
      `select 1 from woocommerce_boutiques where adresse = $2 and tenant_id <> $1 and etat = 'connectee'`, [tenantId, adresse],
    )).rowCount === 1;
  }

  /** Le nom de l'espace : il nomme la clé sur l'écran « Approuver » de WordPress, et dans l'e-mail de sécurité. */
  async nomEspace(tenantId: string): Promise<string | null> {
    return (await this.pool.query<{ name: string }>(`select name from tenants where id = $1`, [tenantId])).rows[0]?.name ?? null;
  }

  /** La langue de la personne de CET espace qui a demandé le branchement (celle de ses e-mails), français à défaut. */
  async langueDe(tenantId: string, par: string | null): Promise<'fr' | 'en'> {
    if (par === null) return 'fr';
    const l = (await this.pool.query<{ langue: string }>(
      `select i.langue from users u join identities i on i.id = u.identity_id where u.id = $2::uuid and u.tenant_id = $1`, [tenantId, par],
    )).rows[0]?.langue;
    return l === 'en' ? 'en' : 'fr';
  }

  /** La boutique avec ses clés et son secret déchiffrés, pour appeler la boutique ; rien de ce qui est rendu ne sort. */
  async acces(tenantId: string): Promise<AccesWoo | null> {
    const r = (await this.pool.query<{
      adresse: string; cles_chiffrees: string | null; secret_webhooks_chiffre: string; reception: string; webhooks: string[]; etat: EtatBoutiqueWoo;
    }>(
      `select adresse, cles_chiffrees, secret_webhooks_chiffre, reception, webhooks, etat from woocommerce_boutiques where tenant_id = $1`,
      [tenantId],
    )).rows[0];
    if (!r) return null;
    return {
      adresse: r.adresse, cles: this.dechiffrerCles(r.cles_chiffrees), secretWebhooks: decryptSecret(r.secret_webhooks_chiffre, this.cle),
      reception: r.reception, webhooks: nombres(r.webhooks), etat: r.etat,
    };
  }

  /** EXCEPTION TRANSVERSE 1 : la boutique d'un chemin de réception, qui DONNE l'espace d'un webhook, et son secret. */
  async parReception(reception: string): Promise<{ tenantId: string; etat: EtatBoutiqueWoo; secret: string } | null> {
    const r = (await this.pool.query<{ tenant_id: string; etat: EtatBoutiqueWoo; secret_webhooks_chiffre: string }>(
      `select tenant_id, etat, secret_webhooks_chiffre from woocommerce_boutiques where reception = $1`,
      [reception],
    )).rows[0];
    return r ? { tenantId: r.tenant_id, etat: r.etat, secret: decryptSecret(r.secret_webhooks_chiffre, this.cle) } : null;
  }

  async ouvrirAutorisation(tenantId: string, a: { empreinte: string; adresse: string; origine: OrigineWoo; par: string | null; expireLe: Date }): Promise<void> {
    // Une demande reçue que la finalisation n'a jamais close (la boutique en panne jusqu'à la file des morts) garde ses
    // clés : la demande suivante de l'espace les efface, au-delà d'une heure (relecture du lot 1).
    await this.pool.query(
      `update woocommerce_autorisations set finie_le = now(), cles_chiffrees = null, echec = 'La boutique n’a pas pu être jointe : recommencez le branchement.'
        where tenant_id = $1 and finie_le is null and recue_le < now() - interval '1 hour'`,
      [tenantId],
    );
    await this.pool.query(
      `insert into woocommerce_autorisations (empreinte, tenant_id, adresse, origine, par, expire_le) values ($1, $2, $3, $4, $5::uuid, $6)`,
      [a.empreinte, tenantId, a.adresse, a.origine, a.par, a.expireLe],
    );
  }

  /**
   * EXCEPTION TRANSVERSE 2 : le retour de WooCommerce, que seul le jeton relie à un espace. 🔴 UNE SEULE mise à jour
   * conditionnelle pose `recue_le` : deux retours du même jeton, même simultanés, n'en font gagner qu'un (cas 2).
   */
  async recevoirAutorisation(empreinte: string, cles: ClesWoo): Promise<IssueReception> {
    const gagnee = (await this.pool.query<{ tenant_id: string }>(
      `update woocommerce_autorisations set recue_le = now(), cles_chiffrees = $2
        where empreinte = $1 and recue_le is null and expire_le > now()
        returning tenant_id`,
      [empreinte, this.chiffrerCles(cles)],
    )).rows[0];
    if (gagnee) return { issue: 'recue', tenantId: gagnee.tenant_id };
    const l = (await this.pool.query<{ recue: boolean }>(
      `select recue_le is not null as recue from woocommerce_autorisations where empreinte = $1`, [empreinte],
    )).rows[0];
    if (!l) return { issue: 'inconnue' };
    return { issue: l.recue ? 'deja' : 'expiree' };
  }

  /** L'autorisation reçue que la finalisation éprouve, par son espace ET son empreinte. */
  async autorisationRecue(tenantId: string, empreinte: string): Promise<AutorisationRecue | null> {
    const r = (await this.pool.query<{ adresse: string; origine: OrigineWoo; par: string | null; cles_chiffrees: string | null; finie: boolean }>(
      `select adresse, origine, par, cles_chiffrees, finie_le is not null as finie
         from woocommerce_autorisations where tenant_id = $1 and empreinte = $2 and recue_le is not null`,
      [tenantId, empreinte],
    )).rows[0];
    return r ? { adresse: r.adresse, origine: r.origine, par: r.par, cles: this.dechiffrerCles(r.cles_chiffrees), finie: r.finie } : null;
  }

  /** La dernière demande de branchement de l'espace : en cours, réussie, ou son échec. */
  async autorisation(tenantId: string): Promise<AutorisationWoo | null> {
    const r = (await this.pool.query<{
      adresse: string; origine: OrigineWoo; cree_le: Date; expire_le: Date; recue_le: Date | null; finie_le: Date | null; echec: string | null;
    }>(
      `select adresse, origine, cree_le, expire_le, recue_le, finie_le, echec
         from woocommerce_autorisations where tenant_id = $1 order by cree_le desc limit 1`,
      [tenantId],
    )).rows[0];
    if (!r) return null;
    return {
      adresse: r.adresse, origine: r.origine, creeLe: r.cree_le.toISOString(), expireLe: r.expire_le.toISOString(),
      recueLe: r.recue_le?.toISOString() ?? null, finieLe: r.finie_le?.toISOString() ?? null, echec: r.echec,
    };
  }

  /** Clôt une demande : ses clés en attente sont effacées, réussite ou échec ; l'échec dit sa raison. */
  async finirAutorisation(tenantId: string, empreinte: string, echec: string | null): Promise<void> {
    await this.pool.query(
      `update woocommerce_autorisations set finie_le = now(), cles_chiffrees = null, echec = $3
        where tenant_id = $1 and empreinte = $2 and finie_le is null`,
      [tenantId, empreinte, echec === null ? null : echec.slice(0, 500)],
    );
  }

  /**
   * Relie la boutique à l'espace, ou la reprend. 🔴 UNE PLATEFORME PAR ESPACE : une boutique Shopify de l'espace, même
   * coupée, refuse le branchement. Une adresse tenue par un AUTRE espace : refusée si elle y est branchée ; reprise si
   * elle y est coupée (des clés neuves de cette boutique prouvent qu'on la tient). Le chemin de réception et le secret
   * des webhooks restent ceux de la ligne pour la même adresse (nos webhooks déjà créés restent valides), et changent
   * avec l'adresse (ceux de l'ancienne boutique ne seraient plus acceptés).
   */
  async connecter(tenantId: string, b: {
    adresse: string; cles: ClesWoo; nom: string | null; devise: string | null; email: string | null; origine: OrigineWoo; par: string | null;
  }): Promise<IssueConnexionWoo> {
    const cles = this.chiffrerCles(b.cles);
    const reception = randomBytes(16).toString('hex');
    const secret = encryptSecret(randomBytes(32).toString('base64url'), this.cle);
    try {
      return await enTransaction(this.pool, async (client): Promise<IssueConnexionWoo> => {
        // 🔴 Une plateforme par espace, SOUS VERROU : la ligne de l'espace, prise aussi par le branchement Shopify, sérialise
        // deux branchements simultanés. `no key update` ne gêne pas les clés étrangères qui la lisent (`key share`).
        await client.query(`select 1 from tenants where id = $1 for no key update`, [tenantId]);
        if ((await client.query(`select 1 from shopify_boutiques where tenant_id = $1`, [tenantId])).rowCount !== 0) return 'autre_plateforme';
        const tenue = (await client.query<{ tenant_id: string; etat: EtatBoutiqueWoo }>(
          `select tenant_id, etat from woocommerce_boutiques where adresse = $1 for update`, [b.adresse],
        )).rows[0];
        if (tenue && tenue.tenant_id !== tenantId) {
          if (tenue.etat === 'connectee') return 'boutique_ailleurs';
          await client.query(`delete from woocommerce_boutiques where tenant_id = $1 and adresse = $2`, [tenue.tenant_id, b.adresse]);
        }
        await client.query(
          `insert into woocommerce_boutiques
             (tenant_id, adresse, cles_chiffrees, secret_webhooks_chiffre, reception, nom, devise, email, etat, origine, branchee_par, branchee_le)
           values ($1, $2, $3, $4, $5, $6, $7, $8, 'connectee', $9, $10::uuid, now())
           on conflict (tenant_id) do update set
             cles_chiffrees = excluded.cles_chiffrees, nom = excluded.nom, devise = excluded.devise, email = excluded.email,
             etat = 'connectee', motif_coupure = null, coupee_le = null, origine = excluded.origine,
             branchee_par = excluded.branchee_par, branchee_le = now(),
             avis_envoye_le = case when woocommerce_boutiques.adresse = excluded.adresse and woocommerce_boutiques.etat = 'connectee'
                                   then woocommerce_boutiques.avis_envoye_le else null end,
             reception = case when woocommerce_boutiques.adresse = excluded.adresse then woocommerce_boutiques.reception else excluded.reception end,
             secret_webhooks_chiffre = case when woocommerce_boutiques.adresse = excluded.adresse
                                            then woocommerce_boutiques.secret_webhooks_chiffre else excluded.secret_webhooks_chiffre end,
             webhooks = case when woocommerce_boutiques.adresse = excluded.adresse then woocommerce_boutiques.webhooks else '{}' end,
             commandes_depuis = case when woocommerce_boutiques.etat = 'coupee' or woocommerce_boutiques.adresse <> excluded.adresse
                                     then now() else woocommerce_boutiques.commandes_depuis end,
             adresse = excluded.adresse`,
          [tenantId, b.adresse, cles, secret, reception, b.nom, b.devise, b.email, b.origine, b.par],
        );
        return 'connectee';
      });
    } catch (err) {
      // Deux espaces qui branchent la même boutique neuve en même temps : l'unicité de l'adresse départage.
      if ((err as { code?: string }).code === '23505') return 'boutique_ailleurs';
      throw err;
    }
  }

  async noterWebhooks(tenantId: string, ids: readonly number[]): Promise<void> {
    await this.pool.query(`update woocommerce_boutiques set webhooks = $2::bigint[] where tenant_id = $1`, [tenantId, [...ids]]);
  }

  /** Les branchements réussis de l'espace sur les dernières 24 heures (la borne des e-mails de sécurité). */
  async branchementsDuJour(tenantId: string): Promise<number> {
    const r = await this.pool.query<{ n: string }>(
      `select count(*) as n from woocommerce_autorisations where tenant_id = $1 and finie_le > now() - interval '1 day' and echec is null`,
      [tenantId],
    );
    return Number(r.rows[0]?.n ?? 0);
  }

  /** Réserve l'e-mail de sécurité de ce branchement : `true` pour le seul appel qui doit l'envoyer. */
  async reserverAvis(tenantId: string): Promise<boolean> {
    const r = await this.pool.query(
      `update woocommerce_boutiques set avis_envoye_le = now() where tenant_id = $1 and avis_envoye_le is null and etat = 'connectee'`,
      [tenantId],
    );
    return r.rowCount === 1;
  }

  /** Plus aucune clé ni webhook : rebrancher redemande « Approuver ». `false` si elle l'était déjà. */
  async couper(tenantId: string, motif: string): Promise<boolean> {
    const r = await this.pool.query(
      `update woocommerce_boutiques set etat = 'coupee', motif_coupure = $2, coupee_le = now(), cles_chiffrees = null, webhooks = '{}'
        where tenant_id = $1 and etat <> 'coupee'`,
      [tenantId, motif.slice(0, 200)],
    );
    return r.rowCount === 1;
  }

  /** L'attestation, en AJOUT SEUL ; l'e-mail se lit en base depuis l'utilisateur DE CET ESPACE. */
  async attester(tenantId: string, a: { adresse: string; coche: boolean; texte: string; par: string | null; origine: OrigineWoo }): Promise<void> {
    await this.pool.query(
      `insert into woocommerce_attestations (tenant_id, adresse, coche, texte, par, email, origine)
       values ($1, $2, $3, $4, $5::uuid, (select email from users where id = $5::uuid and tenant_id = $1), $6)`,
      [tenantId, a.adresse, a.coche, a.texte, a.par, a.origine],
    );
  }

  /** L'attestation en vigueur : la DERNIÈRE ligne de l'espace ; `null` si la case n'a jamais été touchée. */
  async attestation(tenantId: string): Promise<AttestationWoo | null> {
    const l = (await this.pool.query<{ coche: boolean; texte: string; email: string | null; le: Date; adresse: string }>(
      `select coche, texte, email, le, adresse from woocommerce_attestations where tenant_id = $1 order by le desc, id desc limit 1`,
      [tenantId],
    )).rows[0];
    return l ? { coche: l.coche, texte: l.texte, email: l.email, le: l.le.toISOString(), adresse: l.adresse } : null;
  }
}
