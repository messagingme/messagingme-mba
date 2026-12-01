import type { Pool } from 'pg';
import { buildContactWhere, type ContactFilters } from '../crm/contact-store.pg';

/**
 * LES AUDIENCES PERSONNALISÉES POUSSÉES CHEZ META (`audiences_pub`, migration 0332), lot 1 du plan
 * docs/superpowers/plans/2026-12-01-audiences-meta-depuis-segment.md.
 *
 * Deux choses dans ce fichier : le suivi d'une audience (sa ligne, son curseur, ses comptes) et la lecture paginée
 * des numéros de son segment. 🔴 La lecture passe par `buildContactWhere`, le point de passage obligé du ciblage :
 * un second analyseur de filtres ferait pousser dans l'audience autre chose que ce que le mini-CRM montrait.
 */

/** Une audience suivie, telle que le travail de file et l'écran la lisent. */
export interface AudiencePoussee {
  id: string;
  tenantId: string;
  audienceId: string;
  comptePubId: string;
  nom: string;
  filtres: ContactFilters;
  statut: 'en_cours' | 'a_jour' | 'echec';
  curseur: string | null;
  pousses: number;
  recus: number;
  invalides: number;
  erreur: string | null;
  creeLe: Date;
  majLe: Date;
}

/** Un contact à pousser : son identifiant (qui sert de curseur) et son numéro, encore brut. */
export interface NumeroAPousser {
  id: string;
  numero: string;
}

interface Ligne {
  id: string;
  tenant_id: string;
  audience_id: string;
  compte_pub_id: string;
  nom: string;
  filtres: ContactFilters;
  statut: 'en_cours' | 'a_jour' | 'echec';
  curseur: string | null;
  pousses: number;
  recus: number;
  invalides: number;
  erreur: string | null;
  cree_le: Date;
  maj_le: Date;
}

const COLONNES = `id, tenant_id, audience_id, compte_pub_id, nom, filtres, statut, curseur,
                  pousses, recus, invalides, erreur, cree_le, maj_le`;

function versAudience(l: Ligne): AudiencePoussee {
  return {
    id: l.id,
    tenantId: l.tenant_id,
    audienceId: l.audience_id,
    comptePubId: l.compte_pub_id,
    nom: l.nom,
    filtres: l.filtres,
    statut: l.statut,
    curseur: l.curseur,
    pousses: l.pousses,
    recus: l.recus,
    invalides: l.invalides,
    erreur: l.erreur,
    creeLe: l.cree_le,
    majLe: l.maj_le,
  };
}

export class PgAudiencesPubStore {
  constructor(private readonly pool: Pool) {}

  /** Inscrit une audience déjà créée chez Meta. La ligne naît `en_cours` : rien n'a encore été poussé. */
  async creer(tenantId: string, v: {
    audienceId: string;
    comptePubId: string;
    nom: string;
    filtres: ContactFilters;
    creePar: string | null;
  }): Promise<AudiencePoussee> {
    const res = await this.pool.query<Ligne>(
      `insert into audiences_pub (tenant_id, audience_id, compte_pub_id, nom, filtres, cree_par)
       values ($1, $2, $3, $4, $5::jsonb, $6)
       returning ${COLONNES}`,
      [tenantId, v.audienceId, v.comptePubId, v.nom, JSON.stringify(v.filtres), v.creePar],
    );
    const ligne = res.rows[0];
    if (ligne === undefined) throw new Error('l’audience n’a pas été inscrite');
    return versAudience(ligne);
  }

  /**
   * Une audience par son identifiant. 🔴 SANS espace en paramètre, et c'est délibéré : l'appelant est le travail de
   * file, qui n'a que l'identifiant du job et dont l'espace est celui de la ligne. Toute lecture venue d'une route
   * passe par {@link lirePourEspace}.
   */
  async lire(id: string): Promise<AudiencePoussee | null> {
    const res = await this.pool.query<Ligne>(`select ${COLONNES} from audiences_pub where id = $1`, [id]);
    const ligne = res.rows[0];
    return ligne === undefined ? null : versAudience(ligne);
  }

  /** Une audience d'un espace donné : la lecture des routes, filtrée sur l'espace. */
  async lirePourEspace(tenantId: string, id: string): Promise<AudiencePoussee | null> {
    const res = await this.pool.query<Ligne>(
      `select ${COLONNES} from audiences_pub where tenant_id = $1 and id = $2`,
      [tenantId, id],
    );
    const ligne = res.rows[0];
    return ligne === undefined ? null : versAudience(ligne);
  }

  /** Les audiences d'un espace, la plus récente d'abord (index `audiences_pub_tenant_cree_idx`). */
  async lister(tenantId: string, limite = 50): Promise<AudiencePoussee[]> {
    const res = await this.pool.query<Ligne>(
      `select ${COLONNES} from audiences_pub where tenant_id = $1 order by cree_le desc limit $2`,
      [tenantId, limite],
    );
    return res.rows.map(versAudience);
  }

  /**
   * Les contacts du segment après le curseur, dans l'ordre des identifiants (le même ordre que le curseur, sinon la
   * poussée sauterait des contacts ou en répéterait).
   *
   * 🔴 TROIS EXCLUSIONS, qui ne sont pas des options d'écran :
   *  - `opt_out_at is null` : qui a dit STOP ne part JAMAIS dans une audience publicitaire. Son refus porte sur le
   *    fait d'être sollicité, pas sur le canal par lequel on le sollicite.
   *  - `blocked_at is null` : un contact bloqué par l'espace n'est pas un prospect.
   *  - `phone_e164 is not null` : une fiche née d'un fil sans numéro (bsuid seul) n'a rien à hacher.
   *
   * ⚠️ Le tri sur `id` avec un filtre d'espace n'a pas d'index dédié : mesuré nulle part, assumé pour des volumes
   * de quelques dizaines de milliers de fiches par espace. Un espace beaucoup plus gros se verra dans la durée des
   * jobs, et c'est à ce moment-là qu'un index `(tenant_id, id)` se justifiera, pas avant.
   */
  async numerosApres(
    tenantId: string,
    filtres: ContactFilters,
    curseur: string | null,
    limite: number,
  ): Promise<NumeroAPousser[]> {
    const { where, params } = buildContactWhere(tenantId, filtres);
    const p: unknown[] = [...params];
    const add = (v: unknown): string => { p.push(v); return `$${p.length}`; };
    const apres = curseur === null ? '' : ` and id > ${add(curseur)}::uuid`;
    const borne = add(limite);
    const res = await this.pool.query<{ id: string; phone_e164: string }>(
      `select id, phone_e164 from contacts
        where ${where}
          and phone_e164 is not null
          and opt_out_at is null
          and blocked_at is null${apres}
        order by id
        limit ${borne}`,
      p,
    );
    return res.rows.map((r) => ({ id: r.id, numero: r.phone_e164 }));
  }

  /**
   * Note un paquet poussé : le curseur avance, les comptes s'ajoutent. `fini` passe la ligne `a_jour` (le segment
   * est épuisé) et efface l'erreur d'un essai précédent, pour qu'une audience repartie ne garde pas un message
   * qui n'est plus vrai.
   *
   * 🔴 LE CURSEUR NE RECULE JAMAIS, et c'est ce qui tient la poussée en l'absence de verrou. Aucune file de ce dépôt
   * ne déduplique : deux jobs peuvent vivre pour la même audience. Sans cette garde, le plus lent ferait reculer le
   * curseur et rejouerait indéfiniment le même paquet en gonflant les compteurs. Rend `false` quand un autre job est
   * déjà passé plus loin : l'appelant s'arrête alors, c'est l'autre qui tient la suite.
   */
  async avancer(id: string, v: {
    curseur: string;
    pousses: number;
    recus: number;
    invalides: number;
    fini: boolean;
  }): Promise<boolean> {
    const res = await this.pool.query(
      `update audiences_pub
          set curseur = $2::uuid,
              pousses = pousses + $3,
              recus = recus + $4,
              invalides = invalides + $5,
              statut = case when $6 then 'a_jour' else 'en_cours' end,
              erreur = case when $6 then null else erreur end,
              maj_le = now()
        where id = $1 and (curseur is null or curseur < $2::uuid)`,
      [id, v.curseur, v.pousses, v.recus, v.invalides, v.fini],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /**
   * Les contacts de l'espace qui doivent SORTIR de toute audience : ceux qui ont répondu STOP, ceux que l'espace a
   * bloqués, et les fiches supprimées dont le numéro est encore là (l'entretien, lot 2).
   *
   * 🔴 TOUS, pas seulement les nouveaux depuis le dernier passage, et c'est délibéré : le retrait est idempotent chez
   * Meta, la liste est petite (13 au maximum sur la production, mesuré le 2026-12-01), et la repasser entière rattrape
   * ce qu'un passage manqué aurait laissé dans l'audience. Dater le dernier passage aurait coûté une colonne et un
   * calcul de fenêtre, pour un gain nul.
   *
   * ⚠️ Un numéro déjà anonymisé par la purge RGPD ne peut plus être retiré, faute de l'avoir : c'est pourquoi
   * l'entretien tourne tous les jours, bien avant la rétention.
   */
  async sortantsDuSegment(tenantId: string, limite: number): Promise<string[]> {
    const res = await this.pool.query<{ phone_e164: string }>(
      `select phone_e164 from contacts
        where tenant_id = $1
          and phone_e164 is not null
          and (opt_out_at is not null or blocked_at is not null or deleted_at is not null)
        order by id
        limit $2`,
      [tenantId, limite],
    );
    return res.rows.map((r) => r.phone_e164);
  }

  /**
   * Les audiences à entretenir : celles qui sont `a_jour` (donc ni en cours de poussée, ni en échec) et dont le
   * dernier passage est plus vieux que `ageMinutes`. Une audience en échec n'est PAS reprise automatiquement : sa
   * cause est écrite, et la reprendre en boucle masquerait un refus définitif de Meta.
   */
  async aEntretenir(ageMinutes: number, limite: number): Promise<AudiencePoussee[]> {
    const res = await this.pool.query<Ligne>(
      `select ${COLONNES} from audiences_pub
        where statut = 'a_jour' and maj_le < now() - make_interval(mins => $1)
        order by maj_le
        limit $2`,
      [ageMinutes, limite],
    );
    return res.rows.map(versAudience);
  }

  /**
   * Les audiences dont un passage est RESTÉ en route : `en_cours` et sans nouvelle depuis `ageMinutes`, donc un job
   * perdu (worker tué entre deux paquets, job parti en DLQ). Elles sont réenfilées SANS toucher au curseur : la
   * poussée reprend où elle s'était arrêtée.
   *
   * 🔴 C'est cette requête que l'index partiel `audiences_pub_a_reprendre_idx` sert, et son prédicat
   * (`where statut = 'en_cours'`) est repris MOT POUR MOT ici. S'en écarter ne produirait pas d'erreur, seulement un
   * balayage de toute la table, en silence.
   */
  async aReprendre(ageMinutes: number, limite: number): Promise<AudiencePoussee[]> {
    const res = await this.pool.query<Ligne>(
      `select ${COLONNES} from audiences_pub
        where statut = 'en_cours' and maj_le < now() - make_interval(mins => $1)
        order by maj_le
        limit $2`,
      [ageMinutes, limite],
    );
    return res.rows.map(versAudience);
  }

  /**
   * Rouvre une audience pour un nouveau passage : le curseur repart de zéro et le statut redevient `en_cours`, ce qui
   * fait repousser TOUT le segment par le travail du lot 1. Rend `false` si la ligne n'est plus `a_jour` (un autre
   * passage l'a déjà rouverte), pour que deux balayages ne lancent pas deux poussées de la même audience.
   */
  async rouvrir(id: string): Promise<boolean> {
    const res = await this.pool.query(
      `update audiences_pub set statut = 'en_cours', curseur = null, maj_le = now()
        where id = $1 and statut = 'a_jour'`,
      [id],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /** Le segment n'a plus personne à pousser alors qu'aucun paquet n'est parti : l'audience est à jour, sans curseur. */
  async terminer(id: string): Promise<void> {
    await this.pool.query(
      `update audiences_pub set statut = 'a_jour', erreur = null, maj_le = now() where id = $1`,
      [id],
    );
  }

  /**
   * Un entretien qui a échoué : la cause s'écrit, le statut NE bouge PAS (lot 2).
   *
   * 🔴 La différence avec {@link noterEchec} décide si l'audience revit : `aEntretenir` ne prend que les `a_jour`,
   * donc la marquer `echec` l'exclurait de tous les passages futurs pour une panne peut-être passagère (un espace
   * momentanément déconnecté). `maj_le` n'est pas touché non plus : le prochain passage la reprend au même titre.
   */
  async noterErreurEntretien(id: string, raison: string): Promise<void> {
    await this.pool.query(
      `update audiences_pub set erreur = left($2, 2000) where id = $1 and statut = 'a_jour'`,
      [id, raison],
    );
  }

  /** Un refus définitif de Meta : l'audience porte sa cause, lisible par l'écran, et ne se réessaie plus seule. */
  async noterEchec(id: string, raison: string): Promise<void> {
    await this.pool.query(
      `update audiences_pub set statut = 'echec', erreur = left($2, 2000), maj_le = now() where id = $1`,
      [id, raison],
    );
  }
}
