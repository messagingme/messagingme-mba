import type { Pool } from 'pg';
import { randomBytes } from 'node:crypto';
import { decryptSecret, encryptSecret } from '../crypto/secretbox';
import { enTransaction } from '../db/transaction';
import { baseDe, langueOuFrancais } from '../../web/lib/partage/langues';
import type { ClesWoo } from './api';
import { BAIL_EVENEMENT_S, type Reservation } from '../shopify/store.pg';
import type { AutomationWoo } from '../../web/lib/partage/woocommerce-messages';

/**
 * LE MAGASIN DE L'INTÉGRATION WOOCOMMERCE (plan 2026-12-05, lot 1, tâche 3), seul à écrire les tables `woocommerce_*`
 * (migration 0347).
 *
 * 🔴 `tenant_id = $1` SUR CHAQUE REQUÊTE, sauf CINQ exceptions nommées ici : deux lectures qui DONNENT l'espace,
 * `parReception` (le chemin d'un webhook) et `recevoirAutorisation` (le jeton que WooCommerce renvoie avec les clés) ;
 * deux regards sur l'adresse dans les AUTRES espaces, `tenueAilleurs` (un refus avant d'envoyer le marchand chez WordPress)
 * et la reprise d'une adresse coupée ailleurs dans `connecter` ; et `boutiquesBranchees`, la liste de la relecture de
 * sûreté (lot 2), qui passe sur chaque boutique branchée.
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

/** La ligne d'une automation (lot 2, migration 0348) : son scénario du rayon `woocommerce` et son interrupteur. */
export interface LigneWoo {
  evenement: AutomationWoo;
  workflowId: string;
  actif: boolean;
  modifieLe: string;
}

/** La boutique d'un webhook reçu : de quoi vérifier sa signature et juger ce qu'elle envoie. */
export interface BoutiqueDeReception {
  tenantId: string;
  adresse: string;
  etat: EtatBoutiqueWoo;
  secret: string;
  /** Une commande payée avant ce moment (le branchement) ne déclenche rien : elle relève du rattrapage. */
  commandesDepuis: number;
}

/** Une boutique branchée, pour la relecture de sûreté : ses clés, ses webhooks et la marque de la dernière relecture. */
export interface BoutiqueARelire extends AccesWoo {
  tenantId: string;
  commandesDepuis: number;
  /** Les commandes modifiées après cet instant restent à relire ; nulle avant la première relecture. */
  relueJusqua: number | null;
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

interface LigneWooLue { evenement: AutomationWoo; workflow_id: string; actif: boolean; modifie_le: Date }
const versLigneWoo = (r: LigneWooLue): LigneWoo => ({
  evenement: r.evenement, workflowId: r.workflow_id, actif: r.actif, modifieLe: r.modifie_le.toISOString(),
});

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

  /** La langue de la personne de CET espace qui a demandé le branchement (celle de ses e-mails), français à défaut. L'avis
   * n'est écrit qu'en français et en anglais : une autre langue reçoit l'anglais. */
  async langueDe(tenantId: string, par: string | null): Promise<'fr' | 'en'> {
    if (par === null) return 'fr';
    const l = (await this.pool.query<{ langue: string }>(
      `select i.langue from users u join identities i on i.id = u.identity_id where u.id = $2::uuid and u.tenant_id = $1`, [tenantId, par],
    )).rows[0]?.langue;
    return baseDe(langueOuFrancais(l));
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
  async parReception(reception: string): Promise<BoutiqueDeReception | null> {
    const r = (await this.pool.query<{ tenant_id: string; adresse: string; etat: EtatBoutiqueWoo; secret_webhooks_chiffre: string; commandes_depuis: Date }>(
      `select tenant_id, adresse, etat, secret_webhooks_chiffre, commandes_depuis from woocommerce_boutiques where reception = $1`,
      [reception],
    )).rows[0];
    return r ? {
      tenantId: r.tenant_id, adresse: r.adresse, etat: r.etat, secret: decryptSecret(r.secret_webhooks_chiffre, this.cle),
      commandesDepuis: r.commandes_depuis.getTime(),
    } : null;
  }

  /**
   * EXCEPTION TRANSVERSE 5 : les boutiques BRANCHÉES de tous les espaces, pour la relecture de sûreté (lot 2, tâche 6).
   * Leurs clés déchiffrées servent à appeler chaque boutique, et ne sortent vers personne. Une boutique aux clés illisibles
   * est rendue sans clés : la relecture la passe.
   */
  async boutiquesBranchees(): Promise<BoutiqueARelire[]> {
    const r = await this.pool.query<{
      tenant_id: string; adresse: string; cles_chiffrees: string | null; secret_webhooks_chiffre: string; reception: string;
      webhooks: string[]; etat: EtatBoutiqueWoo; commandes_depuis: Date; relue_jusqua: Date | null;
    }>(
      `select tenant_id, adresse, cles_chiffrees, secret_webhooks_chiffre, reception, webhooks, etat, commandes_depuis, relue_jusqua
         from woocommerce_boutiques where etat = 'connectee' order by tenant_id`,
    );
    return r.rows.map((b) => {
      let cles: ClesWoo | null = null;
      let secretWebhooks = '';
      try {
        cles = this.dechiffrerCles(b.cles_chiffrees);
        secretWebhooks = decryptSecret(b.secret_webhooks_chiffre, this.cle);
      } catch {
        cles = null;
      }
      return {
        tenantId: b.tenant_id, adresse: b.adresse, cles, secretWebhooks, reception: b.reception, webhooks: nombres(b.webhooks),
        etat: b.etat, commandesDepuis: b.commandes_depuis.getTime(), relueJusqua: b.relue_jusqua?.getTime() ?? null,
      };
    });
  }

  /**
   * La relecture de sûreté, UNE copie de l'API à la fois : un verrou consultatif de session, pris sans attendre (une copie
   * qui le trouve pris passe son tour). Deux copies recréeraient chacune un webhook absent, et la boutique livrerait deux
   * fois. Le travail passe par le pool : une seule connexion est tenue par copie (le modèle de la surveillance Calendly).
   */
  async avecVerrouRelecture<T>(travail: () => Promise<T>): Promise<T | null> {
    const client = await this.pool.connect();
    try {
      const pris = await client.query<{ ok: boolean }>("select pg_try_advisory_lock(hashtext('woocommerce-relecture')) as ok");
      if (!pris.rows[0]?.ok) return null;
      try {
        return await travail();
      } finally {
        await client.query("select pg_advisory_unlock(hashtext('woocommerce-relecture'))");
      }
    } finally {
      client.release();
    }
  }

  /** La marque de la relecture avance, jamais ne recule (deux passes qui se croisent gardent la plus avancée). */
  async noterRelecture(tenantId: string, jusqua: Date): Promise<void> {
    await this.pool.query(
      `update woocommerce_boutiques set relue_jusqua = greatest(coalesce(relue_jusqua, $2), $2) where tenant_id = $1`,
      [tenantId, jusqua],
    );
  }

  async noterDernierEvenement(tenantId: string): Promise<void> {
    await this.pool.query(`update woocommerce_boutiques set dernier_evenement_le = now() where tenant_id = $1`, [tenantId]);
  }

  /** Ce que lit la règle « encore voulu » d'un parcours WooCommerce : la boutique de l'espace et la ligne de l'automation. */
  async etatPourParcours(tenantId: string, automation: AutomationWoo): Promise<{ adresse: string | null; branchee: boolean; ligneActive: boolean }> {
    const r = (await this.pool.query<{ adresse: string; etat: EtatBoutiqueWoo; actif: boolean | null }>(
      `select b.adresse, b.etat, l.actif from woocommerce_boutiques b
         left join woocommerce_lignes l on l.tenant_id = b.tenant_id and l.evenement = $2
        where b.tenant_id = $1`,
      [tenantId, automation],
    )).rows[0];
    return { adresse: r?.adresse ?? null, branchee: r?.etat === 'connectee', ligneActive: r?.actif === true };
  }

  /** Les lignes de l'espace, une par automation au plus. */
  async lignes(tenantId: string): Promise<LigneWoo[]> {
    const r = await this.pool.query<LigneWooLue>(
      `select evenement, workflow_id, actif, modifie_le from woocommerce_lignes where tenant_id = $1 order by evenement`, [tenantId],
    );
    return r.rows.map(versLigneWoo);
  }

  async ligne(tenantId: string, evenement: AutomationWoo): Promise<LigneWoo | null> {
    const r = (await this.pool.query<LigneWooLue>(
      `select evenement, workflow_id, actif, modifie_le from woocommerce_lignes where tenant_id = $1 and evenement = $2`, [tenantId, evenement],
    )).rows[0];
    return r ? versLigneWoo(r) : null;
  }

  /** Pose la ligne, ÉTEINTE. Une ligne déjà là est rendue telle quelle : son scénario n'est jamais remplacé. */
  async poserLigne(tenantId: string, l: { evenement: AutomationWoo; workflowId: string; par: string | null }): Promise<LigneWoo> {
    await this.pool.query(
      `insert into woocommerce_lignes (tenant_id, evenement, workflow_id, actif, modifie_par, modifie_le)
       values ($1, $2, $3, false, $4, now()) on conflict (tenant_id, evenement) do nothing`,
      [tenantId, l.evenement, l.workflowId, l.par],
    );
    const ligne = await this.ligne(tenantId, l.evenement);
    if (ligne === null) throw new Error(`ligne WooCommerce ${l.evenement} introuvable après sa pose`);
    return ligne;
  }

  /** Allume la ligne ; `false` si elle l'était déjà ou n'existe pas. */
  async allumerLigne(tenantId: string, evenement: AutomationWoo, par: string | null): Promise<boolean> {
    const r = await this.pool.query(
      `update woocommerce_lignes set actif = true, modifie_par = $3, modifie_le = now() where tenant_id = $1 and evenement = $2 and not actif`,
      [tenantId, evenement, par],
    );
    return (r.rowCount ?? 0) > 0;
  }

  /** Éteint la ligne ; `false` si elle l'était déjà ou n'existe pas. L'arrêt de ses parcours revient à l'appelant. */
  async eteindreLigne(tenantId: string, evenement: AutomationWoo, par: string | null): Promise<boolean> {
    const r = await this.pool.query(
      `update woocommerce_lignes set actif = false, modifie_par = $3, modifie_le = now() where tenant_id = $1 and evenement = $2 and actif`,
      [tenantId, evenement, par],
    );
    return (r.rowCount ?? 0) > 0;
  }

  /**
   * Réserve un événement par sa clé métier. `nouveau` : à traiter ; `servi` : déjà traité ; `en_cours` : un autre
   * traitement le tient. Une réservation sans issue depuis plus de `BAIL_EVENEMENT_S` se reprend (traitement mort en
   * route ; l'envoi qu'il a pu lancer est protégé par sa clé d'idempotence).
   */
  async reserverEvenement(tenantId: string, cle: string, evenement: AutomationWoo): Promise<Reservation> {
    const pose = await this.pool.query(
      `insert into woocommerce_evenements (tenant_id, cle, evenement) values ($1, $2, $3) on conflict (tenant_id, cle) do nothing`,
      [tenantId, cle, evenement],
    );
    if ((pose.rowCount ?? 0) > 0) return 'nouveau';
    const repris = await this.pool.query(
      `update woocommerce_evenements set maj_le = now()
        where tenant_id = $1 and cle = $2 and issue is null and maj_le < now() - make_interval(secs => $3)`,
      [tenantId, cle, BAIL_EVENEMENT_S],
    );
    if ((repris.rowCount ?? 0) > 0) return 'nouveau';
    const r = (await this.pool.query<{ issue: string | null }>(
      `select issue from woocommerce_evenements where tenant_id = $1 and cle = $2`, [tenantId, cle],
    )).rows[0];
    return r?.issue === null ? 'en_cours' : 'servi';
  }

  async noterIssue(tenantId: string, cle: string, issue: string): Promise<void> {
    await this.pool.query(
      `update woocommerce_evenements set issue = $3, maj_le = now() where tenant_id = $1 and cle = $2`, [tenantId, cle, issue.slice(0, 60)],
    );
  }

  /** Une réservation abandonnée sans effet (panne avant l'envoi) : la clé repart à zéro. */
  async libererEvenement(tenantId: string, cle: string): Promise<void> {
    await this.pool.query(`delete from woocommerce_evenements where tenant_id = $1 and cle = $2 and issue is null`, [tenantId, cle]);
  }

  /** Les issues des `jours` derniers jours, par issue : les chiffres de l'écran et de Claude. */
  async compteurs(tenantId: string, jours: number): Promise<Record<string, number>> {
    const r = await this.pool.query<{ issue: string; n: string }>(
      `select issue, count(*)::text as n from woocommerce_evenements
        where tenant_id = $1 and issue is not null and recu_le > now() - make_interval(days => $2) group by issue`,
      [tenantId, jours],
    );
    return Object.fromEntries(r.rows.map((l) => [l.issue, Number(l.n)]));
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
        // 🔴 Une AUTRE boutique (ou celle-ci après une coupure) : les lignes s'éteignent (relecture du lot 2). Allumées, elles
        // enverraient pour une boutique dont personne n'a attesté le consentement des clients ; rallumer est un geste.
        const avant = (await client.query<{ adresse: string; etat: EtatBoutiqueWoo }>(
          `select adresse, etat from woocommerce_boutiques where tenant_id = $1 for update`, [tenantId],
        )).rows[0];
        if (avant && (avant.adresse !== b.adresse || avant.etat === 'coupee')) {
          await client.query(
            `update woocommerce_lignes set actif = false, modifie_par = $2::uuid, modifie_le = now() where tenant_id = $1 and actif`,
            [tenantId, b.par],
          );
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
             relue_jusqua = case when woocommerce_boutiques.etat = 'coupee' or woocommerce_boutiques.adresse <> excluded.adresse
                                 then null else woocommerce_boutiques.relue_jusqua end,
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
    // Une boutique coupée entre-temps garde sa liste vide : nos webhooks n'y sont plus à nous.
    await this.pool.query(`update woocommerce_boutiques set webhooks = $2::bigint[] where tenant_id = $1 and etat = 'connectee'`, [tenantId, [...ids]]);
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
    // 🔴 Les lignes s'éteignent avec la boutique, dans la même requête (relecture du lot 2 ; Shopify fait de même) : un
    // rebranchement, même de la même adresse, ne rallume rien sans un geste.
    const r = await this.pool.query<{ n: number }>(
      `with c as (
         update woocommerce_boutiques set etat = 'coupee', motif_coupure = $2, coupee_le = now(), cles_chiffrees = null, webhooks = '{}'
          where tenant_id = $1 and etat <> 'coupee' returning tenant_id
       ), l as (
         update woocommerce_lignes set actif = false, modifie_le = now() where tenant_id = $1 and actif and exists (select 1 from c) returning 1
       )
       select (select count(*) from c)::int as n`,
      [tenantId, motif.slice(0, 200)],
    );
    return r.rows[0]?.n === 1;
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
