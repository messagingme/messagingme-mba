import type { Pool } from 'pg';
import { ESPACES_COMPTES_SQL } from '../comptes/sql';
import { reponseFormulaireStockee, type MessageRecu, type PubDuMessage } from './types';
import type { LigneEnvoi } from './distribution';
import type { MajEnvoi } from './envoi';
import { enTransaction } from '../db/transaction';
import { clientDeLAutorisation, type ClientAffiche } from '../oauth/clients';
import { AUTORISATION_REVOQUEE, accesDeLaPersonneSql, autorisationVivanteSql, verrouillerAutorisationVivante } from '../oauth/store.pg';
import { canalLu } from '../../web/lib/partage/canaux';
import type { FiltreIa, MessagePourIa } from './abonnements-ia';

/**
 * 🔴 Les webhooks sortants en Postgres (migration 0223). `tenant_id = $1` sur chaque requête qui sert un espace : le
 * pooler est en rôle superuser, la RLS est contournée, ce filtre est le seul contrôle. Une seule lecture transverse,
 * `espacesEtTypes`, qui alimente le cache de l'émetteur.
 *
 * Le secret ne sort jamais vers un écran : `lister` et `lire` ne le sélectionnent pas, seul `pourEnvoi` (le worker et
 * l'essai) le rend, chiffré.
 *
 * 🔴 DEUX SORTES DE LIGNES DANS LA TABLE depuis 0395 : les adresses d'un client (`ia_evenement` nul), et les abonnements d'une
 * IA connectée (`abonnements-ia.pg.ts`). La gestion (lister, compter, modifier, supprimer) ne voit que les premières ; la
 * distribution et l'envoi servent les deux, chacune avec sa limite. Toute requête sur la table dit laquelle elle lit
 * (`tests/evenements-ia-inventaire.test.ts`).
 */
export interface AdresseVue {
  id: string;
  url: string;
  description: string;
  types: string[];
  active: boolean;
  creeLe: string;
  /** Fin de la fenêtre où l'ancien secret signe encore, après une rotation. `null` = aucune rotation en cours. */
  ancienSecretJusqua: string | null;
  derniereLivraisonLe: string | null;
  /** Envois qui ont échoué au moins une fois et se réessaient encore. */
  enReessai: number;
  /** Envois abandonnés (24 h d'échecs, 410, adresse en pause ou au-delà de l'offre). */
  echecs: number;
  /**
   * L'application connectée qui a créé l'adresse (`create_webhook_endpoint`, lot D de l'audit), tant que son
   * autorisation existe en base ; `null` pour la console, l'API publique et les adresses d'avant le lot. La vue publique
   * (`webhookV1`) ne la rend pas.
   */
  application: ClientAffiche | null;
}

export interface SecretsAdresse {
  url: string;
  active: boolean;
  /** Place de l'adresse parmi les actives de l'espace, la plus ancienne d'abord : au-delà de l'offre, elle est gelée. */
  rang: number;
  secretChiffre: string;
  secretPrecedentChiffre: string | null;
  secretPrecedentJusqua: Date | null;
  /**
   * Un abonnement d'IA, et non une adresse du client (`null`) : ses en-têtes, sa fenêtre de réessai et sa limite sont les siens.
   * `userId` : la personne qui l'a demandé, `null` si son autorisation n'existe plus (la ligne n'est alors plus active).
   */
  ia: { userId: string | null } | null;
}

/** Une ligne servie, vue par la distribution : `ia` porte le filtre d'un abonnement et sa personne, `null` pour une adresse ordinaire. */
export interface AdresseServie { id: string; types: string[]; ia: { filtre: FiltreIa; userId: string } | null; rang: number }

type LigneAdresse = {
  id: string; url: string; description: string; types: string[]; active: boolean; cree_le: Date;
  secret_precedent_jusqua: Date | null; derniere_livraison: Date | null; en_reessai: number; echecs: number;
  application: { client_id: string; client_nom: string | null; client_marque: 'domaine' | 'declaree' | null; client_hote: string | null } | null;
};

const vue = (r: LigneAdresse): AdresseVue => ({
  id: r.id, url: r.url, description: r.description, types: r.types, active: r.active, creeLe: r.cree_le.toISOString(),
  ancienSecretJusqua: r.secret_precedent_jusqua && r.secret_precedent_jusqua.getTime() > Date.now() ? r.secret_precedent_jusqua.toISOString() : null,
  derniereLivraisonLe: r.derniere_livraison?.toISOString() ?? null,
  enReessai: r.en_reessai, echecs: r.echecs,
  application: r.application === null ? null : clientDeLAutorisation({
    clientId: r.application.client_id, clientNom: r.application.client_nom,
    clientMarque: r.application.client_marque, clientHote: r.application.client_hote,
  }),
});

/**
 * Les colonnes d'une adresse vue par l'écran, avec l'état de ses envois (servi par l'index du journal), et le client de
 * l'autorisation qui l'a créée (0282), `tenant_id` reposé : le lien seul ne suffit pas à l'isolation.
 */
const COLONNES_VUE = `a.id, a.url, a.description, a.types, a.active, a.cree_le, a.secret_precedent_jusqua,
  (select max(e.livre_le) from envois_evenements e where e.adresse_id = a.id) as derniere_livraison,
  (select count(*)::int from envois_evenements e where e.adresse_id = a.id and e.statut = 'en_cours' and e.tentatives > 0) as en_reessai,
  (select count(*)::int from envois_evenements e where e.adresse_id = a.id and e.statut = 'echec') as echecs,
  (select json_build_object('client_id', o.client_id, 'client_nom', o.client_nom, 'client_marque', o.client_marque, 'client_hote', o.client_hote)
     from oauth_autorisations o where o.id = a.oauth_autorisation_id and o.tenant_id = a.tenant_id) as application`;

/**
 * Cette ligne reçoit-elle ? Une adresse ordinaire, tant qu'elle est active. 🔴 Un abonnement d'IA, tant qu'il n'est pas échu ET
 * que son accès tient : l'autorisation vit, sa personne administre toujours l'espace. Les mêmes conditions que la garde de
 * chaque appel (`resoudreAcces`) : l'IA à qui l'on ferme la porte ne reçoit plus rien non plus. Lu à la distribution et relu à
 * l'envoi. La dernière condition de la garde, le membre au-delà de l'offre, ne se lit pas en SQL : `membreGele`, aux deux mêmes endroits.
 */
const PERSONNE_IA_SQL = `(select o.user_id from oauth_autorisations o where o.id = a.oauth_autorisation_id and o.tenant_id = a.tenant_id)`;
export const serviSql = (a: string): string => `(${a}.active and (${a}.ia_evenement is null or (${a}.expire_le > now() and exists (
   select 1 from oauth_autorisations o join users u on u.id = o.user_id and u.tenant_id = o.tenant_id
    where o.id = ${a}.oauth_autorisation_id and o.tenant_id = ${a}.tenant_id and ${autorisationVivanteSql('o')} and ${accesDeLaPersonneSql('u')}))))`;

/**
 * Le rang d'une ligne parmi celles qui reçoivent dans son COMPTE (lot 2 des comptes : les numéros servis du compte de son
 * espace, et le sien s'il est gelé, `ESPACES_COMPTES_SQL`), la plus ancienne d'abord, à égalité par identifiant, à partir
 * de 1. La distribution et l'envoi lisent CE rang, sinon ils ne gèleraient pas la même. Les abonnements d'IA se rangent
 * entre eux : ils ont leur propre limite, et ne gèlent jamais l'adresse d'un client.
 */
const RANG_SQL = `(select count(*)::int from adresses_evenements b
   where b.tenant_id = any(${ESPACES_COMPTES_SQL('a.tenant_id')}) and (b.ia_evenement is null) = (a.ia_evenement is null) and ${serviSql('b')}
     and (b.cree_le, b.id) <= (a.cree_le, a.id))`;

export class PgAdressesEvenementsStore {
  constructor(private readonly pool: Pool) {}

  async lister(tenantId: string): Promise<AdresseVue[]> {
    const res = await this.pool.query<LigneAdresse>(
      `select ${COLONNES_VUE} from adresses_evenements a where a.tenant_id = $1 and a.ia_evenement is null order by a.cree_le, a.id`,
      [tenantId],
    );
    return res.rows.map(vue);
  }

  async lire(tenantId: string, id: string): Promise<AdresseVue | null> {
    const res = await this.pool.query<LigneAdresse>(
      `select ${COLONNES_VUE} from adresses_evenements a where a.tenant_id = $1 and a.id = $2 and a.ia_evenement is null`,
      [tenantId, id],
    );
    return res.rows[0] ? vue(res.rows[0]) : null;
  }

  /** L'adresse existe-t-elle dans cet espace ? Sans agrégat : la garde du journal et du rejeu ne lit pas le journal. */
  async existe(tenantId: string, id: string): Promise<boolean> {
    const res = await this.pool.query(`select 1 from adresses_evenements where tenant_id = $1 and id = $2 and ia_evenement is null`, [tenantId, id]);
    return (res.rowCount ?? 0) > 0;
  }

  /** Les adresses actives du COMPTE de l'espace (`ESPACES_COMPTES_SQL`), `exclure` à part (celle qu'on réactive ne se compte pas elle-même). */
  async compterActives(tenantId: string, exclure: string | null = null): Promise<number> {
    const res = await this.pool.query<{ n: number }>(
      `select count(*)::int as n from adresses_evenements
        where tenant_id = any(${ESPACES_COMPTES_SQL('$1::uuid')}) and active and ia_evenement is null and ($2::uuid is null or id <> $2::uuid)`,
      [tenantId, exclure],
    );
    return res.rows[0]?.n ?? 0;
  }

  /**
   * `autorisationId` : l'autorisation de l'application qui crée l'adresse (`create_webhook_endpoint`), `null` pour la
   * console et l'API publique. 🔴 Rattachée, l'adresse est mise en pause quand un admin révoque l'application (lot D de
   * l'audit) : l'autorisation se verrouille dans la transaction de l'insertion (`verrouillerAutorisationVivante`), et
   * `null` dit qu'elle vient d'être révoquée, rien n'est créé.
   */
  async creer(
    tenantId: string, a: { url: string; description: string; types: readonly string[]; secretChiffre: string }, autorisationId: string | null,
  ): Promise<AdresseVue | null> {
    const inserer = `insert into adresses_evenements (tenant_id, url, description, types, secret_chiffre, oauth_autorisation_id)
       values ($1, $2, $3, $4::text[], $5, $6) returning id`;
    const valeurs = [tenantId, a.url, a.description, [...a.types], a.secretChiffre, autorisationId];
    const id = autorisationId === null
      ? (await this.pool.query<{ id: string }>(inserer, valeurs)).rows[0]!.id
      : await enTransaction(this.pool, async (client) => {
        if (!(await verrouillerAutorisationVivante(client, tenantId, autorisationId))) return null;
        return (await client.query<{ id: string }>(inserer, valeurs)).rows[0]!.id;
      });
    return id === null ? null : (await this.lire(tenantId, id))!;
  }

  /**
   * `autorisationId` : l'autorisation de l'application connectée qui modifie, `null` pour la console et l'API publique.
   * 🔴 Une RÉACTIVATION sous une autorisation (lot D de l'audit) passe par le même verrou que la création, dans la
   * transaction de l'update : si l'application vient d'être révoquée, rien n'est écrit (`AUTORISATION_REVOQUEE`) ; si la
   * révocation arrive pendant, elle attend et remet l'adresse en pause. `null` = adresse inconnue dans cet espace.
   */
  async modifier(
    tenantId: string, id: string, m: { description?: string; types?: readonly string[]; active?: boolean }, autorisationId: string | null,
  ): Promise<AdresseVue | null | typeof AUTORISATION_REVOQUEE> {
    const maj = `update adresses_evenements set
         description = coalesce($3::text, description),
         types = coalesce($4::text[], types),
         active = coalesce($5::boolean, active),
         maj_le = now()
       where tenant_id = $1 and id = $2 and ia_evenement is null`;
    const valeurs = [tenantId, id, m.description ?? null, m.types === undefined ? null : [...m.types], m.active ?? null];
    const n = autorisationId === null || m.active !== true
      ? (await this.pool.query(maj, valeurs)).rowCount ?? 0
      : await enTransaction(this.pool, async (client) => {
        if (!(await verrouillerAutorisationVivante(client, tenantId, autorisationId))) return AUTORISATION_REVOQUEE;
        return (await client.query(maj, valeurs)).rowCount ?? 0;
      });
    if (n === AUTORISATION_REVOQUEE) return AUTORISATION_REVOQUEE;
    return n > 0 ? this.lire(tenantId, id) : null;
  }

  /** La rotation : le secret actuel devient l'ancien, qui signe encore jusqu'à `ancienJusqua`. */
  async tourner(tenantId: string, id: string, secretChiffre: string, ancienJusqua: Date): Promise<boolean> {
    const res = await this.pool.query(
      `update adresses_evenements set
         secret_precedent_chiffre = secret_chiffre, secret_precedent_jusqua = $4, secret_chiffre = $3, maj_le = now()
       where tenant_id = $1 and id = $2 and ia_evenement is null`,
      [tenantId, id, secretChiffre, ancienJusqua],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /** Supprimer une adresse emporte son journal (cascade) : ses envois en attente deviennent périmés. */
  async supprimer(tenantId: string, id: string): Promise<boolean> {
    const res = await this.pool.query(`delete from adresses_evenements where tenant_id = $1 and id = $2 and ia_evenement is null`, [tenantId, id]);
    return (res.rowCount ?? 0) > 0;
  }

  /**
   * Ce qui reçoit dans l'espace, adresses et abonnements d'IA, la plus ancienne d'abord, chacune avec son rang dans le
   * COMPTE (`RANG_SQL`) : c'est ce rang, pas la place dans cette liste, que la limite de l'offre compare.
   */
  async activesPourDistribution(tenantId: string): Promise<AdresseServie[]> {
    const res = await this.pool.query<{ id: string; types: string[]; ia_arguments: FiltreIa | null; ia_user: string; rang: number }>(
      `select a.id, a.types, a.ia_arguments, ${PERSONNE_IA_SQL} as ia_user, ${RANG_SQL} as rang from adresses_evenements a
        where a.tenant_id = $1 and ${serviSql('a')} order by a.cree_le, a.id`,
      [tenantId],
    );
    return res.rows.map((r) => ({ id: r.id, types: r.types, ia: r.ia_arguments === null ? null : { filtre: r.ia_arguments, userId: r.ia_user }, rang: r.rang }));
  }

  async pourEnvoi(tenantId: string, id: string): Promise<SecretsAdresse | null> {
    const res = await this.pool.query<{
      url: string; active: boolean; ia: boolean; ia_user: string | null; rang: number; secret_chiffre: string; secret_precedent_chiffre: string | null; secret_precedent_jusqua: Date | null;
    }>(
      `select a.url, ${serviSql('a')} as active, a.ia_evenement is not null as ia, ${PERSONNE_IA_SQL} as ia_user, ${RANG_SQL} as rang, a.secret_chiffre, a.secret_precedent_chiffre, a.secret_precedent_jusqua
         from adresses_evenements a where a.tenant_id = $1 and a.id = $2`,
      [tenantId, id],
    );
    const r = res.rows[0];
    return r ? {
      url: r.url, active: r.active, ia: r.ia ? { userId: r.ia_user } : null, rang: r.rang, secretChiffre: r.secret_chiffre,
      secretPrecedentChiffre: r.secret_precedent_chiffre, secretPrecedentJusqua: r.secret_precedent_jusqua,
    } : null;
  }

  /** La seule lecture transverse : les espaces qui ont au moins une adresse active, et les types qu'elles veulent. */
  async espacesEtTypes(): Promise<Map<string, Set<string>>> {
    const res = await this.pool.query<{ tenant_id: string; types: string[] }>(
      `select tenant_id, array_agg(distinct t) as types
         from adresses_evenements, unnest(types) as t
        where active and (ia_evenement is null or expire_le > now()) group by tenant_id`,
    );
    return new Map(res.rows.map((r) => [r.tenant_id, new Set(r.types)]));
  }
}

export interface EnvoiVue {
  id: string;
  evenementId: string;
  type: string;
  statut: 'en_cours' | 'livre' | 'echec';
  tentatives: number;
  dernierCode: number | null;
  derniereReponse: string | null;
  prochainEssaiLe: string | null;
  creeLe: string;
  livreLe: string | null;
  corps: string;
}

type LigneEnvoiVue = {
  id: string; evenement_id: string; type: string; statut: EnvoiVue['statut']; tentatives: number; dernier_code: number | null;
  derniere_reponse: string | null; prochain_essai_le: Date | null; cree_le: Date; livre_le: Date | null; corps: string;
};

/**
 * Un envoi « en cours » dont l'essai est en retard de plus de 15 minutes : son job est perdu (un arrêt du worker au
 * mauvais moment, un job parti en DLQ, un espace verrouillé puis rouvert). Un essai programmé l'est au plus à une heure,
 * et un retard de 15 minutes ne s'explique que par une file très chargée : le rejouer ajoute au pire un job périmé.
 */
export const ORPHELIN_SQL = `coalesce(prochain_essai_le, cree_le) < now() - interval '15 minutes'`;

export class PgEnvoisEvenementsStore {
  constructor(private readonly pool: Pool) {}

  /**
   * Insère les lignes en une instruction. Reviennent les lignes neuves, ET celles qui existaient sans avoir jamais été
   * tentées : une distribution rejouée après un arrêt entre l'écriture et l'enfilement les réenfile (le job en trop se
   * retrouvera périmé). Un événement déjà tenté (livré, en réessai, en échec) n'est jamais renvoyé par là.
   */
  /**
   * Une ligne seule, écrite si elle n'existe pas : son identifiant, ou `null` si l'événement est déjà là pour cette
   * adresse. Pour la demande de réponse à l'application (`besoin-reponse.ts`), qui ne doit pas être enfilée deux fois.
   */
  async creerNeuf(l: LigneEnvoi): Promise<string | null> {
    const res = await this.pool.query<{ id: string }>(
      `insert into envois_evenements (tenant_id, adresse_id, evenement_id, type, contact_id, corps)
       values ($1, $2, $3, $4, $5, $6)
       on conflict (adresse_id, evenement_id) do nothing
       returning id`,
      [l.tenantId, l.adresseId, l.evenementId, l.type, l.contactId, l.corps],
    );
    return res.rows[0]?.id ?? null;
  }

  async creer(lignes: readonly LigneEnvoi[]): Promise<Array<{ id: string; type: string }>> {
    if (lignes.length === 0) return [];
    const res = await this.pool.query<{ id: string; type: string }>(
      `insert into envois_evenements (tenant_id, adresse_id, evenement_id, type, contact_id, corps)
       select * from unnest($1::uuid[], $2::uuid[], $3::text[], $4::text[], $5::uuid[], $6::text[])
       on conflict (adresse_id, evenement_id) do update set prochain_essai_le = envois_evenements.prochain_essai_le
         where envois_evenements.tentatives = 0 and envois_evenements.statut = 'en_cours'
       returning id, type`,
      [
        lignes.map((l) => l.tenantId), lignes.map((l) => l.adresseId), lignes.map((l) => l.evenementId),
        lignes.map((l) => l.type), lignes.map((l) => l.contactId), lignes.map((l) => l.corps),
      ],
    );
    return res.rows;
  }

  async pourEnvoi(tenantId: string, envoiId: string): Promise<{
    id: string; adresseId: string; statut: EnvoiVue['statut']; tentatives: number; essaisDepuis: Date; evenementId: string; type: string; corps: string;
  } | null> {
    const res = await this.pool.query<{
      id: string; adresse_id: string; statut: EnvoiVue['statut']; tentatives: number; essais_depuis: Date; evenement_id: string; type: string; corps: string;
    }>(
      `select id, adresse_id, statut, tentatives, essais_depuis, evenement_id, type, corps
         from envois_evenements where tenant_id = $1 and id = $2`,
      [tenantId, envoiId],
    );
    const r = res.rows[0];
    return r ? {
      id: r.id, adresseId: r.adresse_id, statut: r.statut, tentatives: r.tentatives, essaisDepuis: r.essais_depuis,
      evenementId: r.evenement_id, type: r.type, corps: r.corps,
    } : null;
  }

  /**
   * L'issue de la tentative `tentativeAttendue`, écrite seulement si la ligne en est toujours là : un job périmé (un
   * doublon d'enfilement, un rejeu passé entre-temps) n'écrase rien.
   */
  async noter(tenantId: string, envoiId: string, tentativeAttendue: number, maj: MajEnvoi): Promise<void> {
    await this.pool.query(
      `update envois_evenements set
         statut = $4, tentatives = tentatives + 1, dernier_code = $5, derniere_reponse = $6, prochain_essai_le = $7,
         livre_le = case when $4 = 'livre' then now() else livre_le end
       where tenant_id = $1 and id = $2 and tentatives = $3 and statut = 'en_cours'`,
      [tenantId, envoiId, tentativeAttendue, maj.statut, maj.code, maj.extrait === '' ? null : maj.extrait, maj.prochainEssai],
    );
  }

  /** Le journal d'une adresse, le plus récent d'abord, par pages (`avant` : la date de création de la dernière ligne lue). */
  async journal(tenantId: string, adresseId: string, o: { avant: Date | null; limite: number }): Promise<EnvoiVue[]> {
    const res = await this.pool.query<LigneEnvoiVue>(
      `select id, evenement_id, type, statut, tentatives, dernier_code, derniere_reponse, prochain_essai_le, cree_le, livre_le, corps
         from envois_evenements
        where tenant_id = $1 and adresse_id = $2 and ($3::timestamptz is null or cree_le < $3)
        order by cree_le desc limit $4`,
      [tenantId, adresseId, o.avant, o.limite],
    );
    return res.rows.map((r) => ({
      id: r.id, evenementId: r.evenement_id, type: r.type, statut: r.statut, tentatives: r.tentatives, dernierCode: r.dernier_code,
      derniereReponse: r.derniere_reponse, prochainEssaiLe: r.prochain_essai_le?.toISOString() ?? null, creeLe: r.cree_le.toISOString(),
      livreLe: r.livre_le?.toISOString() ?? null, corps: r.corps,
    }));
  }

  /**
   * Rejouer un envoi terminé (livré ou en échec) : il repart avec le même corps et le même identifiant, et la fenêtre
   * des 24 h se rouvre. Rend la tentative à faire et son adresse, ou `null` si l'envoi est introuvable ou encore en cours.
   */
  async rejouer(tenantId: string, envoiId: string): Promise<{ tentative: number; adresseId: string } | null> {
    const res = await this.pool.query<{ tentatives: number; adresse_id: string }>(
      `update envois_evenements set statut = 'en_cours', essais_depuis = now(), prochain_essai_le = now()
        where tenant_id = $1 and id = $2 and type <> 'test' and (statut <> 'en_cours' or ${ORPHELIN_SQL})
        returning tentatives, adresse_id`,
      [tenantId, envoiId],
    );
    return res.rows[0] ? { tentative: res.rows[0].tentatives, adresseId: res.rows[0].adresse_id } : null;
  }

  /** Rejouer les échecs d'une adresse depuis une date, au plus `max` (les plus anciens d'abord). */
  async rejouerEchecs(tenantId: string, adresseId: string, depuis: Date, max: number): Promise<Array<{ id: string; tentative: number }>> {
    const res = await this.pool.query<{ id: string; tentatives: number }>(
      `update envois_evenements set statut = 'en_cours', essais_depuis = now(), prochain_essai_le = now()
        where id in (
          select id from envois_evenements
           where tenant_id = $1 and adresse_id = $2 and type <> 'test' and cree_le >= $3
             and (statut = 'echec' or (statut = 'en_cours' and ${ORPHELIN_SQL}))
           order by cree_le limit $4)
          and tenant_id = $1
        returning id, tentatives`,
      [tenantId, adresseId, depuis, max],
    );
    return res.rows.map((r) => ({ id: r.id, tentative: r.tentatives }));
  }

  /** L'événement d'essai : une seule tentative, faite tout de suite par l'API, écrite au journal avec son issue. */
  async noterEssai(tenantId: string, adresseId: string, e: { evenementId: string; corps: string; livre: boolean; code: number | null; extrait: string }): Promise<void> {
    await this.pool.query(
      `insert into envois_evenements (tenant_id, adresse_id, evenement_id, type, corps, statut, tentatives, dernier_code, derniere_reponse, livre_le)
       values ($1, $2, $3, 'test', $4, $5, 1, $6, $7, case when $5 = 'livre' then now() end)`,
      [tenantId, adresseId, e.evenementId, e.corps, e.livre ? 'livre' : 'echec', e.code, e.extrait === '' ? null : e.extrait],
    );
  }

  /** La conversation d'un contact, pour que l'application sache à qui répondre (`conversation.needs_reply`). */
  async conversationDuContact(tenantId: string, waId: string): Promise<string | null> {
    const res = await this.pool.query<{ id: string }>(
      `select id from conversations where tenant_id = $1 and wa_id = $2 limit 1`,
      [tenantId, waId],
    );
    return res.rows[0]?.id ?? null;
  }

  /** Une suppression d'espace en cours (`tenants.status = 'locked'`), ou un espace disparu : rien ne part. */
  async espaceVerrouille(tenantId: string): Promise<boolean> {
    const res = await this.pool.query<{ status: string }>(`select status from tenants where id = $1`, [tenantId]);
    return (res.rows[0]?.status ?? 'locked') === 'locked';
  }

  /**
   * Le message d'un contact, pour `message.received` et `conversation.needs_reply` : relu par l'espace, jamais par le
   * seul identifiant de Meta. Un formulaire renvoyé rend aussi ses réponses (`formulaire`), et le premier message après le
   * clic d'une publicité, cette publicité (`pub`).
   */
  async messageRecu(tenantId: string, messageId: string): Promise<MessageRecu | null> {
    const res = await this.pool.query<{
      type: string | null; body: string | null; transcription: string | null; button_payload: string | null; pub: PubDuMessage | null;
    }>(
      `select m.type, m.body, m.transcription, m.button_payload,
              case when a.id is not null then json_build_object('source_id', a.ad_id, 'source_type', a.source_type, 'source_url', a.url,
                'headline', a.titre, 'ctwa_clid', a.ctwa_clid) end as pub
         from conversation_messages m join conversations c on c.id = m.conversation_id
         left join arrivees_pub a on a.tenant_id = c.tenant_id and a.meta_message_id = m.meta_message_id
        where c.tenant_id = $1 and m.meta_message_id = $2 and m.direction = 'in' limit 1`,
      [tenantId, messageId],
    );
    const r = res.rows[0];
    return r
      ? { type: r.type, text: r.body, transcription: r.transcription, formulaire: reponseFormulaireStockee(r.type, r.button_payload), pub: r.pub }
      : null;
  }

  /**
   * Le message d'un contact, tel qu'une IA abonnée le reçoit : les champs de `wait_for_messages`, relus par l'espace. `null` :
   * le message n'est pas (ou plus) là, rien ne part.
   */
  async messagePourIa(tenantId: string, messageId: string): Promise<MessagePourIa | null> {
    const res = await this.pool.query<{
      type: string; body: string | null; button_payload: string | null; channel: string | null; conversation_id: string; wa_id: string;
      contact_id: string | null; control_owner: string; profile_name: string | null; bloque: boolean;
    }>(
      `select m.type, m.body, m.button_payload, m.channel, c.id as conversation_id, c.wa_id, c.contact_id, c.control_owner, ct.profile_name,
              ct.blocked_at is not null as bloque
         from conversation_messages m join conversations c on c.id = m.conversation_id
         left join contacts ct on ct.id = c.contact_id and ct.tenant_id = c.tenant_id
        where c.tenant_id = $1 and m.meta_message_id = $2 and m.direction = 'in' limit 1`,
      [tenantId, messageId],
    );
    const r = res.rows[0];
    return r ? {
      messageId, conversationId: r.conversation_id, contactId: r.contact_id, contact: r.profile_name ?? r.wa_id, telephone: r.wa_id,
      canal: canalLu(r.channel), type: r.type, texte: r.body ?? r.button_payload, detenteur: r.control_owner, bloque: r.bloque,
    } : null;
  }

  /**
   * La purge du journal, selon l'offre de chaque espace (`offre_de_l_espace`, migration 0218). Les durées viennent de la
   * grille (`DROITS`), jamais écrites ici. L'offre se lit une fois par espace, pas une fois par ligne.
   */
  async purger(jours: { base: number; solo: number; pro: number; entreprise: number }): Promise<number> {
    const res = await this.pool.query(
      `with espaces as (
         select t.id, case offre_de_l_espace(t.id) when 'base' then $1::int when 'solo' then $4::int when 'pro' then $2::int else $3::int end as jours
           from tenants t where exists (select 1 from envois_evenements e where e.tenant_id = t.id)
       )
       delete from envois_evenements e using espaces s
        where e.tenant_id = s.id and e.cree_le < now() - make_interval(days => s.jours)`,
      [jours.base, jours.pro, jours.entreprise, jours.solo],
    );
    return res.rowCount ?? 0;
  }
}
