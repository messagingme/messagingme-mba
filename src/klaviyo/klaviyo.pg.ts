import type { Pool, PoolClient } from 'pg';
import { enTransaction } from '../db/transaction';
import { ficheActive, type PgContactStore } from '../crm/contact-store.pg';
import { synchroVivante } from '../shopify/etiquettes-garde';
import type { CauseRefusSignauxKlaviyo } from '../signaux/integration-klaviyo.pg';
import { MESSAGE_SYNCHRO_KLAVIYO_MAX, NOM_SEGMENT_KLAVIYO_MAX, SEGMENTS_KLAVIYO_MAX } from './bornes';
import type { SegmentKlaviyo } from './client';

/**
 * LE MAGASIN DE L'INTÉGRATION KLAVIYO (lot B, plan `docs/superpowers/plans/2026-12-04-klaviyo-lot-b-segments.md`, tâche 3 ;
 * migration 0342), calqué sur celui des segments Shopify (`src/shopify/etiquettes.pg.ts`, lot 6c) : le branchement de
 * l'espace (sa clé privée CHIFFRÉE, jamais relue ici en clair), l'attestation du consentement des profils (un historique
 * jamais réécrit), les segments lus et suivis, leurs membres, et le profil Klaviyo de chaque fiche.
 *
 * 🔴 UNE SYNCHRONISATION À LA FOIS : pg-boss ne déduplique rien. Le job la prend par un BAIL (`for update skip locked`, puis
 * `bail_jusqua` et un JETON) ; chaque écriture se fait dans une transaction qui verrouille d'abord la ligne de
 * l'intégration PAR CE JETON (`tenir`) : un porteur dont le bail a été repris, ou dont le branchement a été effacé, n'écrit
 * plus rien.
 *
 * 🔴 LES MEMBRES D'UN SEGMENT NE SONT REMPLACÉS QU'À LA FIN D'UNE LECTURE COMPLÈTE : chaque page les date (`vu_le`), la
 * dernière efface ceux d'avant le début de la lecture. Une lecture interrompue (clé refusée, panne, budget épuisé) garde
 * l'ancienne cible entière.
 *
 * 🔴 AUCUNE FICHE SUPPRIMÉE N'EST TOUCHÉE : les fiches d'une page sont verrouillées (`for key share`, en conflit avec le
 * `for update` de `purgeMany`) et seules les ACTIVES entrent ; les fiches neuves naissent par `upsertManyByPhone`, le chemin
 * de l'import (STOP gardé, limite de l'offre revérifiée, aucun événement d'automation), DANS la transaction de la page :
 * une fiche créée l'est avec son lien, jamais sans.
 *
 * 🔴 `tenant_id = $1` sur CHAQUE requête et chaque sous-requête : le rôle de l'application contourne la RLS, ce filtre est le
 * seul contrôle. UNE EXCEPTION TRANSVERSE, nommée : `dues`, la relecture quotidienne des espaces branchés.
 */

/** Le bail d'une synchronisation tenue : plus long qu'une page lue (30 s, réessais compris) et son écriture. */
export const BAIL_KLAVIYO_SECONDES = 180;
/** La relecture quotidienne : une synchronisation au plus toutes les 24 h par espace. */
export const RELECTURE_KLAVIYO_HEURES = 24;
/** L'étiquette posée sur les fiches que la synchronisation crée : le marchand les retrouve, et les cible. */
export const ETIQUETTE_KLAVIYO = 'Klaviyo';

export type IssueSynchroKlaviyo = 'lue' | 'cle_refusee' | 'sans_attestation' | 'erreur';
export type OrigineAttestationKlaviyo = 'console' | 'claude_code';

/** L'état de l'intégration d'un espace, tel que la table le garde, sans la clé. */
export interface EtatKlaviyo {
  etat: 'branchee' | 'cle_refusee';
  refusCleLe: Date | null;
  brancheeLe: Date;
  /** La dernière synchronisation aboutie. */
  synchroLe: Date | null;
  demandeeLe: Date | null;
  /** Le début de la synchronisation en cours ; nul : aucune. */
  enCoursDepuis: Date | null;
  majLe: Date;
  issue: IssueSynchroKlaviyo | null;
  issueLe: Date | null;
  message: string | null;
  /** Les profils lus et les fiches créées par la synchronisation en cours, ou la dernière. */
  profilsLus: number;
  fichesCreees: number;
  /** Un job tient la synchronisation : son bail court encore. */
  tenue: boolean;
  /** La remontée des signaux WhatsApp vers Klaviyo (lot C, migration 0344), sur la même ligne. */
  signaux: EtatSignauxKlaviyo;
}

/** Le réglage et les comptes de la remontée (`src/signaux/integration-klaviyo.pg.ts` les écrit). */
export interface EtatSignauxKlaviyo {
  actifs: boolean;
  resume: boolean;
  /** La suspension : Klaviyo a refusé la clé (401) ou son droit d'écrire des événements (403). */
  refus: CauseRefusSignauxKlaviyo | null;
  refusLe: Date | null;
  envoyes: number;
  envoyesLe: Date | null;
  /** Les signaux d'une fiche sans profil Klaviyo connu, jamais poussés. */
  sansProfil: number;
  sansProfilLe: Date | null;
}

/** L'attestation EN VIGUEUR se lit dans la DERNIÈRE ligne de l'historique : cochée, elle vaut. */
export interface AttestationKlaviyo { coche: boolean; texte: string; email: string | null; le: Date }

/** Un segment lu de l'espace, pour la carte, le volet et l'outil. */
export interface SegmentKlaviyoEnBase {
  segmentId: string; nom: string; suivi: boolean; absent: boolean; luLe: Date | null;
  /** Une lecture en cours, ou la dernière interrompue : les membres sont ceux de la dernière lecture complète. */
  partiel: boolean;
  /** Les profils Klaviyo du segment à la dernière lecture complète, et les fiches qui en sont membres. */
  membres: number; fiches: number;
  /** Les profils comptés, jamais gardés : sans mobile utilisable, au-delà de la limite de contacts de l'offre. */
  sansMobile: number; horsLimite: number;
}

/** Un segment suivi à lire dans cette synchronisation, et où sa lecture en était. */
export interface SegmentKlaviyoALire { segmentId: string; nom: string; curseur: string | null }

/** Un profil d'une page, rattaché à une fiche par son mobile (E.164). */
export interface ProfilARelier { profileId: string; numero: string }

/**
 * Une page de profils à écrire. `aCreer` : les fiches neuves que la synchronisation a décidées (numéro inconnu de l'espace,
 * ni effacé ni en refus, dans les places de l'offre), nées consentantes sous `source`. `liens` : chaque profil au mobile
 * utilisable dont la fiche existe ou naît ici. `lus`, `sansMobile`, `horsLimite` : les comptes de la page.
 */
export interface PageKlaviyoAEcrire {
  /** Le curseur d'où la page a été lue (nul : la première) ; la page ne s'écrit que si la lecture en est là. */
  apres: string | null;
  /** Le curseur de la page suivante ; nul : la dernière, qui clôt la lecture. */
  suivant: string | null;
  lus: number;
  sansMobile: number;
  horsLimite: number;
  aCreer: ReadonlyArray<{ numero: string; nom: string | null }>;
  liens: readonly ProfilARelier[];
  /** La trace du consentement des fiches créées : l'attestation en vigueur, par sa date. */
  source: string;
}

/** Ce que la synchronisation, la carte et les routes demandent au magasin : `PgKlaviyoStore`, ou le faux des tests. */
export interface MagasinKlaviyo {
  etat(tenantId: string): Promise<EtatKlaviyo | null>;
  cleChiffree(tenantId: string): Promise<string | null>;
  brancher(tenantId: string, cleChiffree: string): Promise<void>;
  debrancher(tenantId: string): Promise<boolean>;
  refuserCle(tenantId: string, cleChiffree: string): Promise<void>;
  attester(tenantId: string, a: { coche: boolean; texte: string; par: string | null; origine: OrigineAttestationKlaviyo }): Promise<void>;
  attestation(tenantId: string): Promise<AttestationKlaviyo | null>;
  demander(tenantId: string): Promise<Date | null>;
  annulerDemande(tenantId: string, le: Date): Promise<void>;
  dues(limite: number): Promise<Array<{ tenantId: string; le: Date }>>;
  prendre(tenantId: string): Promise<{ jeton: string } | null>;
  relacher(tenantId: string, jeton: string): Promise<void>;
  finir(tenantId: string, jeton: string, issue: IssueSynchroKlaviyo, message: string | null): Promise<boolean>;
  ecrireSegments(tenantId: string, jeton: string, segments: readonly SegmentKlaviyo[]): Promise<boolean>;
  suivre(tenantId: string, segmentIds: readonly string[]): Promise<{ inconnus: string[] }>;
  prochainSegment(tenantId: string, jeton: string, sauf: readonly string[]): Promise<SegmentKlaviyoALire | null | 'perdu'>;
  ecrirePage(tenantId: string, jeton: string, segmentId: string, p: PageKlaviyoAEcrire): Promise<{ creees: number } | 'perdu' | 'ignoree'>;
  segments(tenantId: string): Promise<SegmentKlaviyoEnBase[]>;
}

/** Le début de la synchronisation tenue : une lecture de segment plus ancienne appartient à une synchronisation morte. */
const DEBUT_SYNCHRO = `(select e.en_cours_depuis from integration_klaviyo e where e.tenant_id = $1)`;
/** Un segment qui n'est plus lu : ni lecture en cours, ni comptes de lecture. */
const SANS_LECTURE = `lecture_debut = null, curseur = null, lecture_membres = 0`;
/** Une synchronisation qui (re)commence : ses comptes repartent de zéro. */
const RECOMMENCER = `demandee_le = now(), en_cours_depuis = now(), maj_le = now(), profils_lus = 0, fiches_creees = 0`;

/** Un message tient dans sa colonne : vide, il devient nul. */
const messageEcrit = (m: string | null): string | null => (m === null || m.trim() === '' ? null : m.slice(0, MESSAGE_SYNCHRO_KLAVIYO_MAX));

const parIdentifiant = <T extends { segmentId: string }>(a: T, b: T): number => (a.segmentId < b.segmentId ? -1 : a.segmentId > b.segmentId ? 1 : 0);

/**
 * La ligne de l'intégration tenue par CE jeton, verrouillée pour la transaction : sans elle (bail repris, synchronisation
 * close, branchement effacé), rien ne s'écrit.
 */
async function tenir(client: PoolClient, tenantId: string, jeton: string): Promise<boolean> {
  const r = await client.query(`select 1 from integration_klaviyo where tenant_id = $1 and jeton = $2 for update`, [tenantId, jeton]);
  return (r.rowCount ?? 0) > 0;
}

interface LigneEtat {
  etat: 'branchee' | 'cle_refusee'; refus_cle_le: Date | null; branchee_le: Date; synchro_le: Date | null; demandee_le: Date | null;
  en_cours_depuis: Date | null; maj_le: Date; issue: IssueSynchroKlaviyo | null; issue_le: Date | null; message: string | null;
  profils_lus: number; fiches_creees: number; tenue: boolean;
  signaux: boolean; signaux_resume: boolean; signaux_refus: CauseRefusSignauxKlaviyo | null; signaux_refus_le: Date | null;
  /** `bigint` : node-pg le rend en texte, d'où le `::text` explicite et le `Number` de la lecture. */
  signaux_envoyes: string; signaux_envoyes_le: Date | null; signaux_sans_profil: string; signaux_sans_profil_le: Date | null;
}

export class PgKlaviyoStore implements MagasinKlaviyo {
  /**
   * @param contacts le magasin des fiches, ENTIER (ses méthodes lisent `this`) : les fiches neuves d'une page naissent par
   *   son `upsertManyByPhone`, et se relisent par son `fichesParNumeros`, dans la transaction de la page.
   */
  constructor(private readonly pool: Pool, private readonly contacts: Pick<PgContactStore, 'upsertManyByPhone' | 'fichesParNumeros'>) {}

  async etat(tenantId: string): Promise<EtatKlaviyo | null> {
    const res = await this.pool.query<LigneEtat>(
      `select e.etat, e.refus_cle_le, e.branchee_le, e.synchro_le, e.demandee_le, e.en_cours_depuis, e.maj_le, e.issue, e.issue_le,
              e.message, e.profils_lus, e.fiches_creees, (e.bail_jusqua is not null and e.bail_jusqua > now()) as tenue,
              e.signaux, e.signaux_resume, e.signaux_refus, e.signaux_refus_le, e.signaux_envoyes::text as signaux_envoyes,
              e.signaux_envoyes_le, e.signaux_sans_profil::text as signaux_sans_profil, e.signaux_sans_profil_le
         from integration_klaviyo e where e.tenant_id = $1`,
      [tenantId],
    );
    const r = res.rows[0];
    return r ? {
      etat: r.etat, refusCleLe: r.refus_cle_le, brancheeLe: r.branchee_le, synchroLe: r.synchro_le, demandeeLe: r.demandee_le,
      enCoursDepuis: r.en_cours_depuis, majLe: r.maj_le, issue: r.issue, issueLe: r.issue_le, message: r.message,
      profilsLus: r.profils_lus, fichesCreees: r.fiches_creees, tenue: r.tenue,
      signaux: {
        actifs: r.signaux, resume: r.signaux_resume, refus: r.signaux_refus, refusLe: r.signaux_refus_le,
        envoyes: Number(r.signaux_envoyes), envoyesLe: r.signaux_envoyes_le,
        sansProfil: Number(r.signaux_sans_profil), sansProfilLe: r.signaux_sans_profil_le,
      },
    } : null;
  }

  /** La clé CHIFFRÉE, pour le seul job qui appelle Klaviyo ; jamais rendue à un écran. */
  async cleChiffree(tenantId: string): Promise<string | null> {
    const r = await this.pool.query<{ cle_chiffree: string }>(`select cle_chiffree from integration_klaviyo where tenant_id = $1`, [tenantId]);
    return r.rows[0]?.cle_chiffree ?? null;
  }

  /**
   * Branche l'espace, ou remplace sa clé : elle arrive CHIFFRÉE et déjà acceptée par Klaviyo (la route l'a essayée). Une clé
   * neuve lève le refus de l'ancienne, celui de la synchronisation comme celui de la remontée des signaux (lot C) ; les
   * segments lus restent, la synchronisation suivante relit la liste ; l'interrupteur de la remontée garde sa position.
   */
  async brancher(tenantId: string, cleChiffree: string): Promise<void> {
    await this.pool.query(
      `insert into integration_klaviyo (tenant_id, cle_chiffree) values ($1, $2)
       on conflict (tenant_id) do update set cle_chiffree = excluded.cle_chiffree, etat = 'branchee', refus_cle_le = null,
         signaux_refus = null, signaux_refus_le = null, branchee_le = now(), maj_le = now()`,
      [tenantId, cleChiffree],
    );
  }

  /**
   * DÉBRANCHE : la clé, les segments et leurs membres (en cascade), les profils reliés. L'historique des attestations
   * reste. La ligne de l'intégration part d'abord : une page en cours d'écriture la tient (`tenir`), l'effacement l'attend,
   * puis emporte aussi ce qu'elle a écrit. `false` : rien n'était branché.
   */
  async debrancher(tenantId: string): Promise<boolean> {
    return enTransaction(this.pool, async (client) => {
      const r = await client.query(`delete from integration_klaviyo where tenant_id = $1`, [tenantId]);
      await client.query(`delete from klaviyo_segments where tenant_id = $1`, [tenantId]);
      await client.query(`delete from klaviyo_profils where tenant_id = $1`, [tenantId]);
      return (r.rowCount ?? 0) > 0;
    });
  }

  /**
   * Klaviyo a refusé la clé (401, 403) : la synchronisation s'arrête jusqu'à une clé neuve, rien n'est effacé. Seulement
   * pour LA clé refusée : une clé collée entre la lecture et le refus n'est pas marquée.
   */
  async refuserCle(tenantId: string, cleChiffree: string): Promise<void> {
    await this.pool.query(
      `update integration_klaviyo set etat = 'cle_refusee', refus_cle_le = coalesce(refus_cle_le, now()), maj_le = now()
        where tenant_id = $1 and cle_chiffree = $2`,
      [tenantId, cleChiffree],
    );
  }

  /**
   * L'ATTESTATION DU CONSENTEMENT DES PROFILS : chaque geste AJOUTE une ligne, aucune ne se modifie. L'e-mail se lit en base
   * depuis l'utilisateur DE CET ESPACE, jamais d'un corps reçu.
   */
  async attester(tenantId: string, a: { coche: boolean; texte: string; par: string | null; origine: OrigineAttestationKlaviyo }): Promise<void> {
    await this.pool.query(
      `insert into klaviyo_attestations (tenant_id, coche, texte, par, email, origine)
       values ($1, $2, $3, $4::uuid, (select email from users where id = $4::uuid and tenant_id = $1), $5)`,
      [tenantId, a.coche, a.texte, a.par, a.origine],
    );
  }

  /** La dernière ligne de l'historique ; `null` si l'espace n'a jamais attesté. */
  async attestation(tenantId: string): Promise<AttestationKlaviyo | null> {
    const r = await this.pool.query<{ coche: boolean; texte: string; email: string | null; le: Date }>(
      `select coche, texte, email, le from klaviyo_attestations where tenant_id = $1 order by le desc, id desc limit 1`,
      [tenantId],
    );
    return r.rows[0] ?? null;
  }

  /**
   * UNE SYNCHRONISATION DEMANDÉE (le geste du marchand, la route ou l'outil) : la commence et rend sa date, à moins qu'une
   * autre vive encore ou que la clé soit refusée. `null` : rien à enfiler.
   */
  async demander(tenantId: string): Promise<Date | null> {
    const res = await this.pool.query<{ demandee_le: Date }>(
      `update integration_klaviyo e set ${RECOMMENCER}
        where e.tenant_id = $1 and e.etat = 'branchee' and not ${synchroVivante('e')}
       returning e.demandee_le`,
      [tenantId],
    );
    return res.rows[0]?.demandee_le ?? null;
  }

  /**
   * Le job de cette demande n'a pas pu être enfilé : elle s'efface. Comparée à la MILLISECONDE (Postgres garde la
   * microseconde de `now()`, `pg` rend une `Date` à la milliseconde), et seulement si aucun job ne l'a prise.
   */
  async annulerDemande(tenantId: string, le: Date): Promise<void> {
    await this.pool.query(
      `update integration_klaviyo set en_cours_depuis = null, demandee_le = null
        where tenant_id = $1 and jeton is null and date_trunc('milliseconds', demandee_le) = date_trunc('milliseconds', $2::timestamptz)`,
      [tenantId, le],
    );
  }

  /**
   * EXCEPTION TRANSVERSE : la relecture quotidienne, par le balayage horaire du worker. Les espaces branchés (clé acceptée),
   * hors Free, qui suivent au moins un segment, dont la dernière demande date de plus de 24 h, sans synchronisation vivante :
   * chacun recommence et rend sa date. `for update skip locked` : deux copies du worker ne prennent jamais le même espace.
   */
  async dues(limite: number): Promise<Array<{ tenantId: string; le: Date }>> {
    const res = await this.pool.query<{ tenant_id: string; demandee_le: Date }>(
      `with dues as (
         select e.tenant_id from integration_klaviyo e
          where e.etat = 'branchee' and offre_de_l_espace(e.tenant_id) <> 'base'
            and exists (select 1 from klaviyo_segments s where s.tenant_id = e.tenant_id and s.suivi and s.absent_le is null)
            and (e.demandee_le is null or e.demandee_le < now() - make_interval(hours => $1))
            and not ${synchroVivante('e')}
          order by e.demandee_le nulls first
          limit $2
          for update of e skip locked
       )
       update integration_klaviyo s set ${RECOMMENCER}
         from dues where s.tenant_id = dues.tenant_id
       returning s.tenant_id, s.demandee_le`,
      [RELECTURE_KLAVIYO_HEURES, Math.max(1, Math.round(limite))],
    );
    return res.rows.map((r) => ({ tenantId: r.tenant_id, le: r.demandee_le }));
  }

  /**
   * Prend le bail d'une synchronisation commencée dont le bail est libre ou mort : un jeton neuf. `null` : aucune
   * synchronisation commencée, ou tenue par un autre passage. `skip locked` : le job n'attend jamais une écriture en cours.
   */
  async prendre(tenantId: string): Promise<{ jeton: string } | null> {
    const res = await this.pool.query<{ jeton: string }>(
      `with libre as (
         select tenant_id from integration_klaviyo
          where tenant_id = $1 and en_cours_depuis is not null and (bail_jusqua is null or bail_jusqua < now())
          for update skip locked
       )
       update integration_klaviyo e set jeton = gen_random_uuid(), bail_jusqua = now() + make_interval(secs => $2), maj_le = now()
         from libre
        where e.tenant_id = $1 and e.tenant_id = libre.tenant_id
       returning e.jeton`,
      [tenantId, BAIL_KLAVIYO_SECONDES],
    );
    return res.rows[0] ?? null;
  }

  /** La fin d'un passage dont la suite est réenfilée, ou une panne : le bail se libère, la synchronisation reste commencée. */
  async relacher(tenantId: string, jeton: string): Promise<void> {
    await this.pool.query(
      `update integration_klaviyo set bail_jusqua = null, jeton = null, maj_le = now() where tenant_id = $1 and jeton = $2`,
      [tenantId, jeton],
    );
  }

  /**
   * L'issue de la synchronisation, qui la clôt et rend son bail ; `lue` pose sa date. Une lecture de segment en cours, sur
   * toute autre issue, se dit partielle : ses membres d'avant restent. `false` : le jeton ne tient plus. 🔴 Une mise à
   * jour, jamais une création : un job qui finit après le débranchement ne ressuscite pas la ligne.
   */
  async finir(tenantId: string, jeton: string, issue: IssueSynchroKlaviyo, message: string | null): Promise<boolean> {
    return enTransaction(this.pool, async (client) => {
      if (!(await tenir(client, tenantId, jeton))) return false;
      if (issue !== 'lue') {
        await client.query(`update klaviyo_segments set partiel = true where tenant_id = $1 and lecture_debut is not null`, [tenantId]);
      }
      await client.query(
        `update integration_klaviyo
            set issue = $3, issue_le = now(), message = $4, synchro_le = case when $3 = 'lue' then now() else synchro_le end,
                en_cours_depuis = null, maj_le = now(), bail_jusqua = null, jeton = null
          where tenant_id = $1 and jeton = $2`,
        [tenantId, jeton, issue, messageEcrit(message)],
      );
      return true;
    });
  }

  /**
   * LA LISTE DES SEGMENTS lue chez Klaviyo, toujours COMPLÈTE (le client lit toutes les pages ou refuse), sous le jeton :
   * chaque segment écrit (nom, vu le) ; un segment absent a disparu chez Klaviyo : marqué `absent_le`, ses membres et sa
   * lecture partent, son nom reste pour le refus du critère. `false` : le jeton ne tient plus.
   */
  async ecrireSegments(tenantId: string, jeton: string, segments: readonly SegmentKlaviyo[]): Promise<boolean> {
    return enTransaction(this.pool, async (client) => {
      if (!(await tenir(client, tenantId, jeton))) return false;
      const lignes = [...new Map(segments.map((s) => [s.id, s])).values()]
        .map((s) => ({ segmentId: s.id, nom: s.nom.slice(0, NOM_SEGMENT_KLAVIYO_MAX) })).sort(parIdentifiant);
      if (lignes.length > 0) {
        await client.query(
          `insert into klaviyo_segments (tenant_id, segment_id, nom, vu_le)
           select $1, x.segment_id, x.nom, now() from jsonb_to_recordset($2::jsonb) as x(segment_id text, nom text)
           on conflict (tenant_id, segment_id) do update set nom = excluded.nom, vu_le = excluded.vu_le, absent_le = null`,
          [tenantId, JSON.stringify(lignes.map((x) => ({ segment_id: x.segmentId, nom: x.nom })))],
        );
      }
      await client.query(
        `with disparus as (
           update klaviyo_segments s set absent_le = coalesce(s.absent_le, now()), lu_le = null, partiel = false, membres = 0, fiches = 0,
                  sans_mobile = 0, hors_limite = 0, ${SANS_LECTURE}
            where s.tenant_id = $1 and not (s.segment_id = any($2::text[])) and s.absent_le is null
            returning s.segment_id
         )
         delete from klaviyo_segment_membres m using disparus d where m.tenant_id = $1 and m.segment_id = d.segment_id`,
        [tenantId, lignes.map((x) => x.segmentId)],
      );
      return true;
    });
  }

  /**
   * LE CHOIX DU MARCHAND : les segments suivis deviennent exactement `segmentIds` (`SEGMENTS_KLAVIYO_MAX` au plus, la route
   * le vérifie avant), chacun connu et encore chez Klaviyo, sinon rien ne change et les inconnus sont rendus. Un segment qui
   * n'est plus suivi perd ses membres et sa lecture : le suivre de nouveau le relit. Le verrou de la ligne du segment
   * sérialise ce choix avec l'écriture d'une page (`ecrirePage` ne l'écrit que suivi).
   */
  async suivre(tenantId: string, segmentIds: readonly string[]): Promise<{ inconnus: string[] }> {
    const ids = [...new Set(segmentIds)].slice(0, SEGMENTS_KLAVIYO_MAX);
    return enTransaction(this.pool, async (client) => {
      const connus = new Set((await client.query<{ segment_id: string }>(
        `select segment_id from klaviyo_segments where tenant_id = $1 and segment_id = any($2::text[]) and absent_le is null
          order by segment_id for update`,
        [tenantId, ids],
      )).rows.map((x) => x.segment_id));
      const inconnus = ids.filter((id) => !connus.has(id));
      if (inconnus.length > 0) return { inconnus };
      await client.query(
        `with quittes as (
           update klaviyo_segments s set suivi = false, lu_le = null, partiel = false, membres = 0, fiches = 0, sans_mobile = 0,
                  hors_limite = 0, ${SANS_LECTURE}
            where s.tenant_id = $1 and s.suivi and not (s.segment_id = any($2::text[]))
            returning s.segment_id
         )
         delete from klaviyo_segment_membres m using quittes q where m.tenant_id = $1 and m.segment_id = q.segment_id`,
        [tenantId, ids],
      );
      await client.query(`update klaviyo_segments set suivi = true where tenant_id = $1 and segment_id = any($2::text[])`, [tenantId, ids]);
      return { inconnus: [] };
    });
  }

  /**
   * Le prochain segment SUIVI, encore chez Klaviyo, que cette synchronisation n'a pas encore lu en entier (lu avant son
   * début), dans l'ordre de son identifiant, hors `sauf`. Une lecture commencée par une synchronisation précédente repart
   * de zéro. `perdu` : le jeton ne tient plus.
   */
  async prochainSegment(tenantId: string, jeton: string, sauf: readonly string[]): Promise<SegmentKlaviyoALire | null | 'perdu'> {
    return enTransaction(this.pool, async (client) => {
      if (!(await tenir(client, tenantId, jeton))) return 'perdu' as const;
      await client.query(`update klaviyo_segments set ${SANS_LECTURE} where tenant_id = $1 and lecture_debut < ${DEBUT_SYNCHRO}`, [tenantId]);
      const res = await client.query<{ segment_id: string; nom: string; curseur: string | null }>(
        `select s.segment_id, s.nom, s.curseur from klaviyo_segments s
          where s.tenant_id = $1 and s.suivi and s.absent_le is null and (s.lu_le is null or s.lu_le < ${DEBUT_SYNCHRO})
            and not (s.segment_id = any($2::text[]))
          order by s.segment_id limit 1`,
        [tenantId, [...sauf]],
      );
      const x = res.rows[0];
      return x ? { segmentId: x.segment_id, nom: x.nom, curseur: x.curseur } : null;
    });
  }

  /**
   * UNE PAGE DE PROFILS, en UNE transaction tenue par le jeton, seulement si la lecture du segment en est à cette page
   * (`apres`) et qu'il est encore suivi : les fiches neuves naissent (`upsertManyByPhone` : consentantes sous `source`,
   * étiquetées « Klaviyo », autorité `import` qui garde un STOP, limite de l'offre revérifiée : `LimiteOffreError` annule
   * la page entière), chaque profil se relie à la fiche ACTIVE de son mobile (`klaviyo_profils`), chaque fiche entre dans le
   * segment, datée. La dernière page (`suivant` nul) CLÔT la lecture : les membres plus anciens que son début partent, les
   * comptes s'écrivent. `perdu` : le jeton ne tient plus ; `ignoree` : segment quitté, ou page déjà écrite.
   */
  async ecrirePage(tenantId: string, jeton: string, segmentId: string, p: PageKlaviyoAEcrire): Promise<{ creees: number } | 'perdu' | 'ignoree'> {
    return enTransaction(this.pool, async (client) => {
      if (!(await tenir(client, tenantId, jeton))) return 'perdu' as const;
      const lecture = (await client.query<{ lecture_debut: Date }>(
        `update klaviyo_segments
            set sans_mobile = case when lecture_debut is null then 0 else sans_mobile end + $6,
                hors_limite = case when lecture_debut is null then 0 else hors_limite end + $7,
                lecture_debut = coalesce(lecture_debut, now()), lecture_membres = lecture_membres + $3, curseur = $4
          where tenant_id = $1 and segment_id = $2 and suivi and absent_le is null and curseur is not distinct from $5
          returning lecture_debut`,
        [tenantId, segmentId, p.lus, p.suivant, p.apres, p.sansMobile, p.horsLimite],
      )).rows[0];
      if (!lecture) return 'ignoree' as const;
      let creees = 0;
      if (p.aCreer.length > 0) {
        const issues = await this.contacts.upsertManyByPhone({
          tenantId, optInStatus: 'opted_in', optInSource: p.source, tags: [ETIQUETTE_KLAVIYO], autorite: 'import',
          contacts: p.aCreer.map((f) => ({ phoneE164: f.numero, profileName: f.nom, fields: {} })),
        }, client);
        creees = issues.filter((i) => i === 'created').length;
      }
      const fiches = await this.contacts.fichesParNumeros(tenantId, [...new Set(p.liens.map((l) => l.numero))], client);
      const vivantes = await verrouillerFiches(client, tenantId, [...fiches.values()]);
      const liens = p.liens.flatMap((l) => {
        const contactId = fiches.get(l.numero);
        return contactId !== undefined && vivantes.has(contactId) ? [{ profile_id: l.profileId, contact_id: contactId }] : [];
      });
      if (liens.length > 0) {
        await client.query(
          `insert into klaviyo_profils (tenant_id, profile_id, contact_id, vu_le)
           select $1, x.profile_id, x.contact_id, now() from jsonb_to_recordset($2::jsonb) as x(profile_id text, contact_id uuid)
           on conflict (tenant_id, profile_id) do update set contact_id = excluded.contact_id, vu_le = excluded.vu_le`,
          [tenantId, JSON.stringify([...new Map(liens.map((l) => [l.profile_id, l])).values()])],
        );
        await client.query(
          `insert into klaviyo_segment_membres (tenant_id, segment_id, contact_id, vu_le) select $1, $2, unnest($3::uuid[]), now()
           on conflict (tenant_id, segment_id, contact_id) do update set vu_le = excluded.vu_le`,
          [tenantId, segmentId, [...new Set(liens.map((l) => l.contact_id))]],
        );
      }
      if (p.suivant === null) {
        await client.query(`delete from klaviyo_segment_membres where tenant_id = $1 and segment_id = $2 and vu_le < $3`, [tenantId, segmentId, lecture.lecture_debut]);
        await client.query(
          `update klaviyo_segments s set lu_le = now(), partiel = false, membres = s.lecture_membres,
                  fiches = (select count(*)::int from klaviyo_segment_membres m where m.tenant_id = $1 and m.segment_id = $2), ${SANS_LECTURE}
            where s.tenant_id = $1 and s.segment_id = $2`,
          [tenantId, segmentId],
        );
      }
      await client.query(
        `update integration_klaviyo set profils_lus = profils_lus + $3, fiches_creees = fiches_creees + $4, maj_le = now(),
                bail_jusqua = now() + make_interval(secs => $5)
          where tenant_id = $1 and jeton = $2`,
        [tenantId, jeton, p.lus, creees, BAIL_KLAVIYO_SECONDES],
      );
      return { creees };
    });
  }

  /** Les segments lus de l'espace : suivis d'abord, puis par nom ; les disparus à la fin. */
  async segments(tenantId: string): Promise<SegmentKlaviyoEnBase[]> {
    const res = await this.pool.query<{
      segment_id: string; nom: string; suivi: boolean; absent: boolean; lu_le: Date | null; partiel: boolean; membres: number;
      fiches: number; sans_mobile: number; hors_limite: number;
    }>(
      `select segment_id, nom, suivi, absent_le is not null as absent, lu_le, partiel or lecture_debut is not null as partiel,
              membres, fiches, sans_mobile, hors_limite
         from klaviyo_segments where tenant_id = $1
        order by absent_le is not null, suivi desc, lower(nom), segment_id`,
      [tenantId],
    );
    return res.rows.map((x) => ({
      segmentId: x.segment_id, nom: x.nom, suivi: x.suivi, absent: x.absent, luLe: x.lu_le, partiel: x.partiel,
      membres: x.membres, fiches: x.fiches, sansMobile: x.sans_mobile, horsLimite: x.hors_limite,
    }));
  }
}

/**
 * Les fiches ACTIVES parmi `ids`, verrouillées (`for key share`) jusqu'à la fin de la transaction. 🔴 En conflit avec le
 * `for update` de `purgeMany` : une fiche purgée pendant l'écriture n'est pas rendue, et une purge qui arrive attend que la
 * page soit validée pour effacer ce qu'elle a écrit.
 */
async function verrouillerFiches(client: PoolClient, tenantId: string, ids: readonly string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const r = await client.query<{ id: string }>(
    `select x.id from contacts x where x.tenant_id = $1 and x.id = any($2::uuid[]) and ${ficheActive('x')} order by x.id for key share`,
    [tenantId, [...new Set(ids)]],
  );
  return new Set(r.rows.map((x) => x.id));
}
