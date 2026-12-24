import type { Pool, PoolClient } from 'pg';
import { enTransaction } from '../db/transaction';
import { waIdOf } from '../crm/identity';
import type { ExecuteurSql } from '../queue/queue';
import type { PorteeCalendly } from './api';

/**
 * LE MAGASIN DE L'INTÉGRATION CALENDLY (tables de la migration 0343). Tâches 3, 4 et 7 du plan
 * `2026-12-04-integration-calendly.md`.
 *
 * 🔴 `tenant_id` DANS CHAQUE REQUÊTE QUI TOUCHE UN ESPACE : le rôle de l'application contourne la RLS. Un compte Calendly
 * (`calendly_comptes`) n'a pas d'espace, il en sert plusieurs ; ses branchements, ses RDV et les fiches en ont un.
 * 🔴 Les jetons et la clé de signature ne sortent d'ici que CHIFFRÉS : le câblage chiffre et déchiffre.
 */

export type EtatAbonnement = 'aucun' | 'actif' | 'desactive';

export interface CompteStocke {
  id: string;
  portee: PorteeCalendly;
  cibleUri: string;
  organisationUri: string;
  nom: string;
  abonnementUri: string | null;
  abonnementEtat: EtatAbonnement;
  cleSignatureChiffree: string | null;
  derniereReceptionLe: Date | null;
  rattrapageDepuis: Date | null;
}

/** Ce que la carte d'un espace montre de chacun de ses comptes : jamais un jeton. */
export interface VueBranchement {
  compteId: string;
  nom: string;
  portee: PorteeCalendly;
  abonnementEtat: EtatAbonnement;
  jetonRefuse: boolean;
  brancheLe: string;
  derniereReceptionLe: string | null;
  /** Les RDV rangés dans CET espace depuis sept jours (leur premier rangement, qui ne bouge plus). */
  rdvSeptJours: number;
  /** Les réservations de ce compte ignorées (sans marque, ou d'une fiche inconnue), tous espaces confondus. */
  ignores: number;
  dernierIgnoreLe: string | null;
}

export interface RdvStocke {
  inviteUri: string;
  inviteId: string;
  debut: Date;
  conseiller: string | null;
  typeRdv: string | null;
  actif: boolean;
  remplaceParUri: string | null;
}

/** Ce qu'une livraison écrit d'un invité. */
export type RdvAEcrire = RdvStocke & { compteId: string };

/** Les gestes sur UNE fiche, sous son verrou, par le client qui le tient. */
export interface FicheVerrouillee {
  rdv(): Promise<RdvStocke[]>;
  ranger(r: RdvAEcrire): Promise<void>;
  /** L'ancien invité d'un report : remplacé, il cesse de compter (son remplaçant, présent, compte à sa place). */
  marquerRemplace(ancienUri: string, nouveauUri: string): Promise<void>;
  ecrireChamps(poser: Record<string, string>, retirer: readonly string[]): Promise<void>;
  /** Le numéro WhatsApp de la fiche (`waIdOf`, la règle de routage de référence), lu par la transaction. */
  waId(): Promise<string | null>;
  /** La transaction de la fiche, pour y écrire l'événement de son déclencheur (`enfilerEvenementAutomation`). */
  transaction: ExecuteurSql;
}

interface LigneCompte {
  id: string; portee: PorteeCalendly; cible_uri: string; organisation_uri: string; nom: string; abonnement_uri: string | null;
  abonnement_etat: EtatAbonnement; cle_signature_chiffree: string | null; derniere_reception_le: Date | null; rattrapage_depuis: Date | null;
}
const versCompte = (r: LigneCompte): CompteStocke => ({
  id: r.id, portee: r.portee, cibleUri: r.cible_uri, organisationUri: r.organisation_uri, nom: r.nom,
  abonnementUri: r.abonnement_uri, abonnementEtat: r.abonnement_etat, cleSignatureChiffree: r.cle_signature_chiffree,
  derniereReceptionLe: r.derniere_reception_le, rattrapageDepuis: r.rattrapage_depuis,
});
const COLONNES_COMPTE = `id, portee, cible_uri, organisation_uri, nom, abonnement_uri, abonnement_etat, cle_signature_chiffree,
  derniere_reception_le, rattrapage_depuis`;

/** La clé du verrou d'une fiche : deux livraisons du même contact (un report) passent l'une après l'autre. */
const VERROU_FICHE_SQL = `select pg_advisory_xact_lock(hashtext('calendly-fiche:' || $1::text))`;

export class PgCalendlyStore {
  constructor(private readonly pool: Pool) {}

  // ---------------------------------------------------------------------------------------------------- les comptes

  async branchementsDeLEspace(tenantId: string): Promise<VueBranchement[]> {
    const res = await this.pool.query<{
      compte_id: string; nom: string; portee: PorteeCalendly; abonnement_etat: EtatAbonnement; jeton_refuse_le: Date | null;
      branche_le: Date; derniere_reception_le: Date | null; rdv: number; ignores_total: number; dernier_ignore_le: Date | null;
    }>(
      `select b.compte_id, c.nom, c.portee, c.abonnement_etat, b.jeton_refuse_le, b.branche_le, c.derniere_reception_le,
              c.ignores_total, c.dernier_ignore_le,
              (select count(*) from calendly_rdv r
                where r.tenant_id = b.tenant_id and r.compte_id = b.compte_id and r.recu_le > now() - interval '7 days')::int as rdv
         from calendly_branchements b
         join calendly_comptes c on c.id = b.compte_id
        where b.tenant_id = $1
        order by b.branche_le`,
      [tenantId],
    );
    return res.rows.map((r) => ({
      compteId: r.compte_id, nom: r.nom, portee: r.portee, abonnementEtat: r.abonnement_etat, jetonRefuse: r.jeton_refuse_le !== null,
      brancheLe: r.branche_le.toISOString(), derniereReceptionLe: r.derniere_reception_le?.toISOString() ?? null, rdvSeptJours: r.rdv,
      ignores: r.ignores_total, dernierIgnoreLe: r.dernier_ignore_le?.toISOString() ?? null,
    }));
  }

  /** Le compte d'une cible, créé au premier branchement ; un second jeton de la même cible le retrouve. */
  async trouverOuCreerCompte(c: { portee: PorteeCalendly; cibleUri: string; organisationUri: string; nom: string }): Promise<CompteStocke> {
    const res = await this.pool.query<LigneCompte>(
      `insert into calendly_comptes (portee, cible_uri, organisation_uri, nom) values ($1, $2, $3, $4)
       on conflict (portee, cible_uri) do update set nom = excluded.nom
       returning ${COLONNES_COMPTE}`,
      [c.portee, c.cibleUri, c.organisationUri, c.nom],
    );
    return versCompte(res.rows[0]!);
  }

  async compte(compteId: string): Promise<CompteStocke | null> {
    const res = await this.pool.query<LigneCompte>(`select ${COLONNES_COMPTE} from calendly_comptes where id = $1`, [compteId]);
    return res.rows[0] ? versCompte(res.rows[0]) : null;
  }

  /** Ce que la route du webhook lit d'un compte : sa clé (chiffrée) et le nombre d'espaces qui l'ont branché. */
  async compteDuWebhook(compteId: string): Promise<{ cleSignatureChiffree: string | null; branchements: number } | null> {
    const res = await this.pool.query<{ cle: string | null; n: number }>(
      `select c.cle_signature_chiffree as cle, (select count(*) from calendly_branchements b where b.compte_id = c.id)::int as n
         from calendly_comptes c where c.id = $1`,
      [compteId],
    );
    const r = res.rows[0];
    return r ? { cleSignatureChiffree: r.cle, branchements: r.n } : null;
  }

  async comptes(): Promise<CompteStocke[]> {
    const res = await this.pool.query<LigneCompte>(`select ${COLONNES_COMPTE} from calendly_comptes order by cree_le`);
    return res.rows.map(versCompte);
  }

  async poserAbonnement(compteId: string, a: { uri: string | null; etat: EtatAbonnement; cleChiffree: string | null }): Promise<void> {
    await this.pool.query(
      `update calendly_comptes set abonnement_uri = $2, abonnement_etat = $3, cle_signature_chiffree = $4 where id = $1`,
      [compteId, a.uri, a.etat, a.cleChiffree],
    );
  }

  async poserEtatAbonnement(compteId: string, etat: EtatAbonnement): Promise<void> {
    await this.pool.query(`update calendly_comptes set abonnement_etat = $2 where id = $1`, [compteId, etat]);
  }

  async supprimerCompte(compteId: string): Promise<void> {
    await this.pool.query(`delete from calendly_comptes where id = $1`, [compteId]);
  }

  /** Demande un rattrapage depuis `depuis` ; deux demandes gardent la plus ancienne date. */
  async demanderRattrapage(compteId: string, depuis: Date): Promise<void> {
    await this.pool.query(
      `update calendly_comptes set rattrapage_depuis = least(coalesce(rattrapage_depuis, $2::timestamptz), $2::timestamptz)
        where id = $1`,
      [compteId, depuis],
    );
  }

  /**
   * La demande de rattrapage d'un compte, LUE sans être retirée : elle reste posée tant que le rattrapage n'a pas abouti
   * (`solderRattrapage`). Une demande retirée avant le travail était perdue au premier échec. Une seule copie de la
   * surveillance la sert à la fois (`avecVerrouSurveillance`) : c'est le verrou qui tient lieu de bail.
   */
  async lireRattrapage(compteId: string): Promise<Date | null> {
    const res = await this.pool.query<{ depuis: Date | null }>(`select rattrapage_depuis as depuis from calendly_comptes where id = $1`, [compteId]);
    return res.rows[0]?.depuis ?? null;
  }

  /**
   * Retire la demande servie, SEULEMENT si elle n'a pas changé pendant le rattrapage : une demande plus ancienne posée
   * entre-temps (« Relire l'historique ») reste pour la passe suivante. La date relue n'a que des millisecondes, d'où la
   * fenêtre d'une milliseconde.
   */
  async solderRattrapage(compteId: string, depuis: Date): Promise<void> {
    await this.pool.query(
      `update calendly_comptes set rattrapage_depuis = null
        where id = $1 and rattrapage_depuis between $2::timestamptz - interval '1 millisecond' and $2::timestamptz + interval '1 millisecond'`,
      [compteId, depuis],
    );
  }

  /** Un rattrapage arrêté au plafond d'une passe : la demande avance au dernier RDV lu, si personne ne l'a changée. */
  async avancerRattrapage(compteId: string, depuis: Date, reprise: Date): Promise<void> {
    await this.pool.query(
      `update calendly_comptes set rattrapage_depuis = $3::timestamptz
        where id = $1 and rattrapage_depuis between $2::timestamptz - interval '1 millisecond' and $2::timestamptz + interval '1 millisecond'`,
      [compteId, depuis, reprise],
    );
  }

  /** Une réservation ignorée par le webhook (sans marque, ou d'une fiche inconnue) : comptée pour la carte (0345). */
  async noterIgnore(compteId: string): Promise<void> {
    await this.pool.query(
      `update calendly_comptes set ignores_total = ignores_total + 1, dernier_ignore_le = now() where id = $1`, [compteId],
    );
  }

  async noterReception(compteId: string): Promise<void> {
    await this.pool.query(`update calendly_comptes set derniere_reception_le = now() where id = $1`, [compteId]);
  }

  /**
   * La surveillance, UNE copie du worker à la fois : un verrou consultatif de session, pris sans attendre (une copie qui
   * le trouve pris passe son tour). Deux copies recréeraient chacune un abonnement désactivé, et Calendly livrerait deux
   * fois. Le travail passe par le pool : une seule connexion est tenue, il n'y a pas N appels concurrents.
   */
  async avecVerrouSurveillance<T>(travail: () => Promise<T>): Promise<T | null> {
    const client = await this.pool.connect();
    try {
      const pris = await client.query<{ ok: boolean }>("select pg_try_advisory_lock(hashtext('calendly-surveillance')) as ok");
      if (!pris.rows[0]?.ok) return null;
      try {
        return await travail();
      } finally {
        await client.query("select pg_advisory_unlock(hashtext('calendly-surveillance'))");
      }
    } finally {
      client.release();
    }
  }

  // ------------------------------------------------------------------------------------------------ les branchements

  async brancher(tenantId: string, compteId: string, jetonChiffre: string, par: string | null): Promise<void> {
    await this.pool.query(
      `insert into calendly_branchements (tenant_id, compte_id, jeton_chiffre, branche_par) values ($1, $2, $3, $4)
       on conflict (tenant_id, compte_id) do update
         set jeton_chiffre = excluded.jeton_chiffre, jeton_refuse_le = null, branche_par = excluded.branche_par`,
      [tenantId, compteId, jetonChiffre, par],
    );
  }

  /** Retire le branchement ; rend son jeton (pour supprimer l'abonnement au dernier) et le nombre d'espaces qui restent. */
  async debrancher(tenantId: string, compteId: string): Promise<{ jetonChiffre: string; restants: number } | null> {
    return enTransaction(this.pool, async (client) => {
      const sup = await client.query<{ jeton_chiffre: string }>(
        `delete from calendly_branchements where tenant_id = $1 and compte_id = $2 returning jeton_chiffre`, [tenantId, compteId],
      );
      if (!sup.rows[0]) return null;
      const reste = await client.query<{ n: number }>(`select count(*)::int as n from calendly_branchements where compte_id = $1`, [compteId]);
      return { jetonChiffre: sup.rows[0].jeton_chiffre, restants: reste.rows[0]?.n ?? 0 };
    });
  }

  /** Les espaces branchés à un compte : le SEUL périmètre où une réservation cherche sa fiche. */
  async espacesDuCompte(compteId: string): Promise<string[]> {
    const res = await this.pool.query<{ tenant_id: string }>(
      `select tenant_id from calendly_branchements where compte_id = $1 order by branche_le`, [compteId],
    );
    return res.rows.map((r) => r.tenant_id);
  }

  /** Un jeton valide pour parler à Calendly au nom du compte (abonnement, rattrapage) : le plus ancien non refusé. */
  async jetonDuCompte(compteId: string): Promise<{ tenantId: string; jetonChiffre: string } | null> {
    const res = await this.pool.query<{ tenant_id: string; jeton_chiffre: string }>(
      `select tenant_id, jeton_chiffre from calendly_branchements
        where compte_id = $1 and jeton_refuse_le is null order by branche_le limit 1`,
      [compteId],
    );
    const r = res.rows[0];
    return r ? { tenantId: r.tenant_id, jetonChiffre: r.jeton_chiffre } : null;
  }

  async marquerJetonRefuse(tenantId: string, compteId: string): Promise<boolean> {
    const res = await this.pool.query(
      `update calendly_branchements set jeton_refuse_le = now()
        where tenant_id = $1 and compte_id = $2 and jeton_refuse_le is null`,
      [tenantId, compteId],
    );
    return (res.rowCount ?? 0) > 0;
  }

  async espaceABranchement(tenantId: string): Promise<boolean> {
    const res = await this.pool.query(`select 1 from calendly_branchements where tenant_id = $1 limit 1`, [tenantId]);
    return (res.rowCount ?? 0) > 0;
  }

  // -------------------------------------------------------------------------------------------------------- les fiches

  /** La fiche que désigne un identifiant, parmi les espaces donnés seulement ; une fiche supprimée ne compte pas. */
  async ficheParmi(espaces: readonly string[], contactId: string): Promise<{ tenantId: string; contactId: string } | null> {
    if (espaces.length === 0 || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(contactId)) return null;
    const res = await this.pool.query<{ tenant_id: string; id: string }>(
      `select tenant_id, id from contacts where id = $1::uuid and tenant_id = any($2::uuid[]) and deleted_at is null`,
      [contactId, espaces],
    );
    const r = res.rows[0];
    return r ? { tenantId: r.tenant_id, contactId: r.id } : null;
  }

  /**
   * La fiche d'un invité déjà rangé (l'ancien invité d'un report, quand Calendly n'a pas recopié la marque sur le
   * nouveau), parmi les espaces donnés seulement ; une fiche supprimée ne compte pas.
   */
  async ficheDeLInvite(espaces: readonly string[], inviteUri: string): Promise<{ tenantId: string; contactId: string } | null> {
    if (espaces.length === 0) return null;
    const res = await this.pool.query<{ tenant_id: string; contact_id: string }>(
      `select r.tenant_id, r.contact_id from calendly_rdv r
         join contacts c on c.tenant_id = r.tenant_id and c.id = r.contact_id and c.deleted_at is null
        where r.invite_uri = $1 and r.tenant_id = any($2::uuid[])`,
      [inviteUri, espaces],
    );
    const r = res.rows[0];
    return r ? { tenantId: r.tenant_id, contactId: r.contact_id } : null;
  }

  /**
   * Travaille sur UNE fiche sous son verrou, toutes les requêtes par le client qui le tient. Rend `null` SANS RIEN
   * ÉCRIRE quand la fiche a été supprimée ou purgée depuis qu'on l'a trouvée : `for share` la relit vivante APRÈS le
   * verrou et la garde telle jusqu'à la validation. La purge prend ses fiches `for update` avant d'effacer leurs RDV :
   * elle passe donc avant (la fiche n'est plus vivante ici) ou après (elle efface ce qu'on vient d'écrire), jamais entre.
   */
  async avecFiche<T>(tenantId: string, contactId: string, travail: (f: FicheVerrouillee) => Promise<T>): Promise<T | null> {
    return enTransaction(this.pool, async (client) => {
      await client.query(VERROU_FICHE_SQL, [contactId]);
      const vivante = await client.query(
        `select 1 from contacts where tenant_id = $1 and id = $2 and deleted_at is null for share`,
        [tenantId, contactId],
      );
      if (vivante.rows.length === 0) return null;
      return travail(ficheSur(client, tenantId, contactId));
    });
  }
}

function ficheSur(client: PoolClient, tenantId: string, contactId: string): FicheVerrouillee {
  return {
    async rdv() {
      const res = await client.query<{
        invite_uri: string; invite_id: string; debut: Date; conseiller: string | null; type_rdv: string | null; actif: boolean;
        remplace_par_uri: string | null;
      }>(
        `select invite_uri, invite_id, debut, conseiller, type_rdv, actif, remplace_par_uri from calendly_rdv
          where tenant_id = $1 and contact_id = $2 order by debut`,
        [tenantId, contactId],
      );
      return res.rows.map((r) => ({
        inviteUri: r.invite_uri, inviteId: r.invite_id, debut: r.debut, conseiller: r.conseiller, typeRdv: r.type_rdv,
        actif: r.actif, remplaceParUri: r.remplace_par_uri,
      }));
    },
    async ranger(r) {
      // Un invité reste attaché à sa fiche : un `invite_uri` déjà rangé ailleurs n'est pas déplacé (le `where` du conflit).
      // `recu_le` est son PREMIER rangement et ne bouge plus : la carte compte les RDV rangés sur sept jours, qu'une
      // relivraison ou un rattrapage ne doivent pas rajeunir.
      // 🔴 Un invité annulé ou remplacé ne redevient JAMAIS actif : chez Calendly, une annulation est définitive (un report
      // crée un autre invité). Calendly réessaie une livraison ratée pendant 24 h, donc un `invitee.created` peut arriver
      // APRÈS l'annulation du même invité ; le laisser écrire `actif` ressusciterait le RDV, et « RDV pris » et son rappel
      // partiraient pour un RDV annulé.
      await client.query(
        `insert into calendly_rdv (invite_uri, tenant_id, contact_id, compte_id, invite_id, debut, conseiller, type_rdv, actif, remplace_par_uri)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         on conflict (invite_uri) do update set debut = excluded.debut, conseiller = excluded.conseiller,
           type_rdv = excluded.type_rdv, actif = calendly_rdv.actif and excluded.actif,
           remplace_par_uri = coalesce(excluded.remplace_par_uri, calendly_rdv.remplace_par_uri)
         where calendly_rdv.tenant_id = excluded.tenant_id and calendly_rdv.contact_id = excluded.contact_id`,
        [r.inviteUri, tenantId, contactId, r.compteId, r.inviteId, r.debut, r.conseiller, r.typeRdv, r.actif, r.remplaceParUri],
      );
    },
    async marquerRemplace(ancienUri, nouveauUri) {
      await client.query(
        `update calendly_rdv set remplace_par_uri = $4, actif = false where tenant_id = $1 and contact_id = $2 and invite_uri = $3`,
        [tenantId, contactId, ancienUri, nouveauUri],
      );
    },
    async ecrireChamps(poser, retirer) {
      // La même écriture que `PgContactStore.ecrireChampsFiche`, par le client qui tient le verrou.
      await client.query(
        `update contacts set fields = (fields - $4::text[]) || $3::jsonb, updated_at = now()
          where tenant_id = $1 and id = $2 and deleted_at is null`,
        [tenantId, contactId, JSON.stringify(poser), [...retirer]],
      );
    },
    async waId() {
      const res = await client.query<{ phone_e164: string | null; bsuid: string | null; visiteur_id: string | null }>(
        `select phone_e164, bsuid, visiteur_id from contacts where tenant_id = $1 and id = $2 and deleted_at is null`,
        [tenantId, contactId],
      );
      const r = res.rows[0];
      return r ? waIdOf(r.phone_e164, r.bsuid, r.visiteur_id) : null;
    },
    transaction: { executeSql: (text, values) => client.query(text, values) },
  };
}
