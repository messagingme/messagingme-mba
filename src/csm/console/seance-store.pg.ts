import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { z } from 'zod';
import { filSchema, mettreEnPause, type EntreeFil } from './fil';

/**
 * LA SÉANCE DU CSM DE LA CONSOLE, EN BASE (lot 4, livraison 4.2 ; migration 0356). Une séance par admin et par espace
 * (l'index partiel unique sur les séances ouvertes), filtrée par espace ET par personne sur chaque requête : la RLS est
 * contournée (le rôle de l'application possède les tables), ce filtre est le seul contrôle.
 *
 * 🔴 LE BAIL : un seul pas à la fois sur une séance. Il se prend avec un jeton (deux pas simultanés : le second ne l'a
 * pas), chaque écriture du pas le porte et le prolonge (un pas plus long que le bail le garde), et il se rend avec le
 * même jeton (le porteur d'un bail périmé ne rend pas celui de qui l'a repris). Modèle : `src/campaign/run-lock.ts`.
 */

export interface SeanceCsm {
  id: string;
  tenantId: string;
  userId: string;
  ouverte: boolean;
  fil: EntreeFil[];
  fiche: unknown;
  pasDepuisMessage: number;
  bailJusqua: Date | null;
}

/** Un texte que le panneau affiche : un message de la personne, ou la réponse du CSM (jamais un résultat d'outil). */
export interface TexteVisible {
  id: string;
  role: 'client' | 'csm';
  texte: string;
}

/** Une séance de l'historique, réduite à ce que la liste et la recherche lisent. */
export interface LigneHistorique {
  id: string;
  ouverte: boolean;
  majLe: Date;
  /** Le premier message de la personne, coupé : le titre de la séance. */
  premier: string;
  /** Ses textes visibles, dans la borne du volume total ; vide quand on ne cherche pas. */
  textes: TexteVisible[];
}

/**
 * 🔴 LES BORNES DE L'HISTORIQUE (relecture du lot) : sans elles, un admin qui remplit ses séances de messages de 4 000
 * caractères faisait décoder et parcourir 120 millions de caractères à chaque recherche, la copie de l'API gelée pour
 * tous les espaces. La borne porte sur le volume TOTAL, les textes les plus récents d'abord : une borne par séance ou par
 * message coupait l'usage ordinaire (mesuré le 2026-12-22 : un quart des messages dépasse 1 000 caractères, la personne la
 * plus active en a 260 000 en six jours), sans protéger mieux. Un message se lit en entier jusqu'à la borne de la saisie.
 */
export const HISTORIQUE_CARACTERES_MAX = 2_000_000;
export const TEXTE_HISTORIQUE_MAX = 4000;
const PREMIER_MAX = 300;

const textesSchema = z.array(z.object({ id: z.string(), role: z.enum(['client', 'csm']), texte: z.string() }));

/** Ce qu'une écriture sous bail change : le fil toujours, la fiche et le compte des pas quand ils sont donnés. */
export interface ChangementSeance {
  fil: EntreeFil[];
  fiche?: unknown;
  pasDepuisMessage?: number;
}

export interface SeanceCsmStore {
  /** La séance ouverte de cette personne dans cet espace, créée s'il n'y en a pas. */
  ouvrirOuReprendre(tenantId: string, userId: string): Promise<SeanceCsm>;
  lire(tenantId: string, userId: string, id: string): Promise<SeanceCsm | null>;
  /** Le jeton du bail, ou `null` : un pas tourne déjà (ou la séance n'est pas à cette personne, ou elle est fermée). */
  prendreBail(tenantId: string, userId: string, id: string, secondes: number): Promise<string | null>;
  /** Écrit sous bail, et le prolonge ; `false` : le bail n'est plus à ce jeton, rien n'est écrit. */
  ecrire(tenantId: string, id: string, jeton: string, changement: ChangementSeance, secondes: number): Promise<boolean>;
  rendreBail(tenantId: string, id: string, jeton: string): Promise<void>;
  fermer(tenantId: string, userId: string, id: string): Promise<boolean>;
  /**
   * L'historique de cette personne dans cet espace : ses séances qui portent au moins un message d'elle, les plus récentes
   * d'abord, avec leurs seuls textes visibles (jamais le fil entier, jamais un résultat d'outil).
   */
  historique(tenantId: string, userId: string, limite: number, avecTextes: boolean): Promise<LigneHistorique[]>;
  /**
   * Ferme la séance ouverte de la personne (si c'en est une autre) et rouvre celle-ci, en pause si elle n'avait pas fini
   * (`mettreEnPause`) ; déjà ouverte, elle est rendue telle quelle. `null` : pas à elle, ou absente.
   */
  rouvrir(tenantId: string, userId: string, id: string): Promise<SeanceCsm | null>;
  /** Efface les séances sans activité depuis `jours` jours ; rend leur nombre. */
  purgerInactives(jours: number): Promise<number>;
}

interface LigneSeance {
  id: string;
  tenant_id: string;
  user_id: string;
  ouverte: boolean;
  fil: unknown;
  fiche: unknown;
  pas_depuis_message: number;
  bail_jusqua: Date | null;
}

const COLONNES = 'id, tenant_id, user_id, ouverte, fil, fiche, pas_depuis_message, bail_jusqua';

function seanceDe(l: LigneSeance): SeanceCsm {
  const fil = filSchema.safeParse(l.fil);
  // Une ligne illisible est une panne : rendre un fil vide ferait tout oublier au CSM en silence.
  if (!fil.success) throw new Error(`séance du CSM illisible (${l.id}) : ${fil.error.issues[0]?.message ?? 'fil invalide'}`);
  return {
    id: l.id, tenantId: l.tenant_id, userId: l.user_id, ouverte: l.ouverte, fil: fil.data, fiche: l.fiche,
    pasDepuisMessage: l.pas_depuis_message, bailJusqua: l.bail_jusqua,
  };
}

export class PgSeanceCsmStore implements SeanceCsmStore {
  constructor(private readonly pool: Pool) {}

  async ouvrirOuReprendre(tenantId: string, userId: string): Promise<SeanceCsm> {
    // L'insertion bute sur l'index partiel quand une séance est déjà ouverte : on la relit alors. Deux ouvertures
    // simultanées n'en créent qu'une.
    await this.pool.query(
      `insert into csm_seances (tenant_id, user_id) values ($1, $2)
       on conflict (tenant_id, user_id) where ouverte do nothing`,
      [tenantId, userId],
    );
    const r = await this.pool.query<LigneSeance>(
      `select ${COLONNES} from csm_seances where tenant_id = $1 and user_id = $2 and ouverte`,
      [tenantId, userId],
    );
    const ligne = r.rows[0];
    if (!ligne) throw new Error('séance du CSM introuvable juste après son ouverture');
    return seanceDe(ligne);
  }

  async lire(tenantId: string, userId: string, id: string): Promise<SeanceCsm | null> {
    const r = await this.pool.query<LigneSeance>(
      `select ${COLONNES} from csm_seances where id = $1 and tenant_id = $2 and user_id = $3`,
      [id, tenantId, userId],
    );
    return r.rows[0] ? seanceDe(r.rows[0]) : null;
  }

  async prendreBail(tenantId: string, userId: string, id: string, secondes: number): Promise<string | null> {
    const jeton = randomUUID();
    const r = await this.pool.query(
      `update csm_seances set bail_jeton = $4, bail_jusqua = now() + make_interval(secs => $5)
       where id = $1 and tenant_id = $2 and user_id = $3 and ouverte
         and (bail_jusqua is null or bail_jusqua < now())
       returning id`,
      [id, tenantId, userId, jeton, Math.max(1, Math.ceil(secondes))],
    );
    return (r.rowCount ?? 0) > 0 ? jeton : null;
  }

  async ecrire(tenantId: string, id: string, jeton: string, c: ChangementSeance, secondes: number): Promise<boolean> {
    const r = await this.pool.query(
      `update csm_seances
          set fil = $4::jsonb,
              fiche = case when $5 then $6::jsonb else fiche end,
              pas_depuis_message = coalesce($7, pas_depuis_message),
              bail_jusqua = now() + make_interval(secs => $8),
              maj_le = now()
        where id = $1 and tenant_id = $2 and bail_jeton = $3 and ouverte
        returning id`,
      [
        id, tenantId, jeton, JSON.stringify(c.fil), c.fiche !== undefined,
        c.fiche === undefined ? null : JSON.stringify(c.fiche), c.pasDepuisMessage ?? null, Math.max(1, Math.ceil(secondes)),
      ],
    );
    return (r.rowCount ?? 0) > 0;
  }

  async rendreBail(tenantId: string, id: string, jeton: string): Promise<void> {
    await this.pool.query(
      `update csm_seances set bail_jeton = null, bail_jusqua = null where id = $1 and tenant_id = $2 and bail_jeton = $3`,
      [id, tenantId, jeton],
    );
  }

  async fermer(tenantId: string, userId: string, id: string): Promise<boolean> {
    const r = await this.pool.query(
      `update csm_seances set ouverte = false, maj_le = now() where id = $1 and tenant_id = $2 and user_id = $3 and ouverte returning id`,
      [id, tenantId, userId],
    );
    return (r.rowCount ?? 0) > 0;
  }

  async historique(tenantId: string, userId: string, limite: number, avecTextes: boolean): Promise<LigneHistorique[]> {
    const r = await this.pool.query<{ id: string; ouverte: boolean; maj_le: Date; premier: string | null; textes: unknown }>(
      `with recentes as (
         select s.id, s.ouverte, s.maj_le, s.fil from csm_seances s
          where s.tenant_id = $1 and s.user_id = $2
            and exists (select 1 from jsonb_array_elements(s.fil) e where e->>'role' = 'client')
          order by s.maj_le desc, s.id
          limit $3
       ), visibles as (
         select r.id as seance, r.maj_le, x.n, x.e->>'id' as id, x.e->>'role' as role, left(x.e->>'texte', $6) as texte
           from recentes r, jsonb_array_elements(r.fil) with ordinality as x(e, n)
          where $4::boolean and x.e->>'role' in ('client', 'csm') and coalesce(x.e->>'texte', '') <> ''
       ), cumules as (
         select v.*, sum(length(v.texte)) over (order by v.maj_le desc, v.seance, v.n desc) as cumul from visibles v
       ), gardes as (
         select c.seance, jsonb_agg(jsonb_build_object('id', c.id, 'role', c.role, 'texte', c.texte) order by c.n) as textes
           from cumules c where c.cumul <= $7 group by c.seance
       )
       select r.id, r.ouverte, r.maj_le,
              (select left(x.e->>'texte', $5) from jsonb_array_elements(r.fil) with ordinality as x(e, n)
                where x.e->>'role' = 'client' order by x.n limit 1) as premier,
              coalesce(g.textes, '[]'::jsonb) as textes
         from recentes r left join gardes g on g.seance = r.id
        order by r.maj_le desc, r.id`,
      [tenantId, userId, Math.max(1, Math.floor(limite)), avecTextes, PREMIER_MAX, TEXTE_HISTORIQUE_MAX, HISTORIQUE_CARACTERES_MAX],
    );
    return r.rows.map((l) => {
      const textes = textesSchema.safeParse(l.textes);
      // Comme `seanceDe` : une ligne illisible est une panne, pas une séance vide.
      if (!textes.success) throw new Error(`séance du CSM illisible (${l.id}) : ${textes.error.issues[0]?.message ?? 'textes invalides'}`);
      return { id: l.id, ouverte: l.ouverte, majLe: l.maj_le, premier: l.premier ?? '', textes: textes.data };
    });
  }

  async rouvrir(tenantId: string, userId: string, id: string): Promise<SeanceCsm | null> {
    // 🔴 L'index partiel unique (une séance ouverte par personne) impose l'ordre : fermer, puis ouvrir. Deux rouvertures
    // simultanées (un double clic sur deux séances) le heurteraient chacune après avoir fermé ce qu'elle voyait ouvert :
    // le verrou de la personne les sérialise, et toute requête passe par le client qui le tient.
    // Une séance mise en pause perd son bail : un pas encore en vol (fermée puis rouverte en moins d'une minute) écrirait
    // sinon son propre fil par-dessus la pause. Sans pause, le bail reste à qui le tient.
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      await client.query(`select pg_advisory_xact_lock(hashtext('csm-seance:' || $1::text || ':' || $2::text))`, [tenantId, userId]);
      const cible = await client.query<LigneSeance>(`select ${COLONNES} from csm_seances where id = $1 and tenant_id = $2 and user_id = $3 for update`, [id, tenantId, userId]);
      if (!cible.rows[0]) {
        await client.query('rollback');
        return null;
      }
      // Le fil se lit AVANT toute écriture (relecture du lot) : une séance qu'une image ne sait pas lire ne devient jamais
      // l'ouverte, sinon chaque ouverture du panneau répondrait 500.
      const avant = seanceDe(cible.rows[0]);
      const pause = avant.ouverte ? null : mettreEnPause(avant.fil, new Date().toISOString());
      await client.query(
        `update csm_seances set ouverte = false, maj_le = now() where tenant_id = $1 and user_id = $2 and ouverte and id <> $3`,
        [tenantId, userId, id],
      );
      const r = await client.query<LigneSeance>(
        `update csm_seances
            set ouverte = true, maj_le = now(), fil = coalesce($4::jsonb, fil),
                bail_jeton = case when $4::jsonb is null then bail_jeton end,
                bail_jusqua = case when $4::jsonb is null then bail_jusqua end
          where id = $1 and tenant_id = $2 and user_id = $3 returning ${COLONNES}`,
        [id, tenantId, userId, pause === null ? null : JSON.stringify(pause)],
      );
      const seance = seanceDe(r.rows[0]!);
      await client.query('commit');
      return seance;
    } catch (err) {
      await client.query('rollback').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async purgerInactives(jours: number): Promise<number> {
    const r = await this.pool.query(
      `delete from csm_seances where maj_le < now() - make_interval(days => $1)`,
      [Math.max(1, Math.floor(jours))],
    );
    return r.rowCount ?? 0;
  }
}

/**
 * CE QUE L'ACCOMPAGNEMENT A DÉPENSÉ SUR NOTRE CLÉ POUR UN ESPACE, une fois pour toutes (migration 0356). Le même
 * mécanisme que l'enveloppe mensuelle des assistants (`src/assistant/budget.ts`, `PgDepenseStore`), sans le mois :
 * une réservation avant l'appel, sous le verrou de la ligne, soldée au coût réel après.
 */
export interface EnveloppeCsmStore {
  depense(tenantId: string): Promise<number>;
  /** Réserve `microEuros` si la dépense, réservations en vol comprises, est encore sous `plafondMicro`. */
  reserver(tenantId: string, microEuros: number, plafondMicro: number): Promise<boolean>;
  /** Ajoute au compteur ; un montant négatif rend une réservation trop haute, sans jamais descendre sous zéro. */
  ajouter(tenantId: string, microEuros: number): Promise<void>;
}

export class PgEnveloppeCsmStore implements EnveloppeCsmStore {
  constructor(private readonly pool: Pool) {}

  async depense(tenantId: string): Promise<number> {
    const r = await this.pool.query<{ micro_euros: string }>(`select micro_euros from csm_enveloppes where tenant_id = $1`, [tenantId]);
    return r.rows[0] ? Number(r.rows[0].micro_euros) : 0;
  }

  async reserver(tenantId: string, microEuros: number, plafondMicro: number): Promise<boolean> {
    // Le `where` d'un `on conflict do update` se relit sous le verrou de la ligne : deux réservations simultanées se
    // sérialisent, la seconde voit la première. Sans ligne, l'insertion passe si le plafond est positif.
    const r = await this.pool.query(
      `insert into csm_enveloppes (tenant_id, micro_euros) select $1::uuid, $2::bigint where $3::bigint > 0
       on conflict (tenant_id) do update
         set micro_euros = csm_enveloppes.micro_euros + excluded.micro_euros
         where csm_enveloppes.micro_euros < $3
       returning micro_euros`,
      [tenantId, Math.round(microEuros), Math.round(plafondMicro)],
    );
    return (r.rowCount ?? 0) > 0;
  }

  async ajouter(tenantId: string, microEuros: number): Promise<void> {
    const montant = Math.round(microEuros);
    if (montant === 0) return;
    // `$2` ajouté à la ligne, jamais `excluded.micro_euros` (déjà borné à zéro : un solde négatif ne rendrait rien).
    await this.pool.query(
      `insert into csm_enveloppes (tenant_id, micro_euros) values ($1, greatest(0, $2::bigint))
       on conflict (tenant_id) do update set micro_euros = greatest(0, csm_enveloppes.micro_euros + $2::bigint)`,
      [tenantId, montant],
    );
  }
}
