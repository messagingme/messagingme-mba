import type { Pool } from 'pg';
import type { AuditAction as ActionAuCatalogue } from '../../web/lib/partage/actions-journal';
import { contexteRequete, type Canal } from '../lib/contexte-requete';
import { enTransaction } from '../db/transaction';

/**
 * Le drapeau de transaction qui permet à une purge de rétention de supprimer des lignes du journal ou de son archive
 * (migration 0354, `journal_audit_garde`). Local à la transaction : il tombe à son `commit`, et une connexion rendue au
 * pool ne le garde pas.
 */
/** Une action ou une liste d'actions, en liste pour `= any($n::text[])`. */
const enListe = (a: AuditAction | readonly AuditAction[]): string[] => (typeof a === 'string' ? [a] : [...a]);

const DRAPEAU_PURGE = `select set_config('mba.purge_journal', 'on', true)`;

/** Une page de la lecture du journal : la ligne de départ de la suivante, `(at, id)`, du plus récent au plus ancien. */
export interface CurseurJournal { at: string; id: string }

/** Ce que la lecture du journal accepte (`PgAuditStore.list`). */
export interface OptionsLectureJournal {
  limit?: number; targetId?: string; q?: string; acteur?: string; telephone?: string;
  /** La période (lot J3) : `depuis` inclus, `jusqua` exclu. */
  depuis?: Date; jusqua?: Date;
  /** La page suivante : les lignes strictement plus anciennes que ce curseur, dans l'ordre `(at, id)`. */
  avant?: CurseurJournal;
}

/** La taille d'une page lue : 200 par défaut, 1 000 au plus. La route la recalcule pour savoir s'il y a une suite. */
export function limiteDuJournal(limit?: number): number {
  // Entier : `limit 1.5` partirait tel quel à Postgres, qui le refuse (500).
  return Math.min(Math.max(Math.floor(limit ?? 200), 1), 1000);
}

/**
 * Les gestes d'une agence (0367), écrits par le serveur avant que la console ne les montre. ⚠️ Leurs deux libellés entrent au
 * catalogue avec elle, et ce type disparaît alors : d'ici là, le journal affiche leur code.
 */
type ActionAgence = 'agence.client_cree' | 'agence.formule_changee' | 'agence.client_invite' | 'ops.agence_reglee';
export type AuditAction = ActionAuCatalogue | ActionAgence;

/**
 * Journal d'audit des actions sensibles.
 *
 * 🔴 En ajout seul : ce store n'expose ni update ni delete. Un journal modifiable ne prouve rien.
 * 🔴 Aucune donnée d'un CONTACT n'y entre : son identifiant interne, jamais son numéro ni son nom. Écrire le numéro au
 * moment d'une purge réinscrirait la personne dans une table faite pour ne jamais être modifiée. Celles de l'UTILISATEUR
 * qui agit, si : son adresse, et depuis la migration 0351 l'IP et le navigateur de sa requête, vidés au bout de
 * `AUDIT_ORIGINE_RETENTION_DAYS` (`effacerOrigine`).
 */

export interface AuditEntry {
  id: string;
  at: string;
  actorEmail: string | null;
  /** Une ancienne ligne peut porter une action inconnue du catalogue actuel. */
  action: string;
  targetKind: string;
  targetId: string;
  detail: Record<string, unknown>;
  /** L'adresse du client ; vidée au bout de `AUDIT_ORIGINE_RETENTION_DAYS`, absente des lignes d'avant la migration 0351. */
  ip: string | null;
  agentUtilisateur: string | null;
  /** Par où le geste est passé ; absent des lignes d'avant la migration 0351. */
  canal: Canal | null;
}

/** Qui agit. `null` = le système (balayage, worker, webhook), pas un humain. */
export interface AuditActor {
  userId: string | null;
  email: string | null;
}

/**
 * Les clés qu'un `detail` n'a pas le droit de porter.
 *
 * 🔴 Une garde mécanique, pas une convention : cette table n'est jamais purgée par la rétention des contacts, et
 * une donnée personnelle qui y entre devient ineffaçable.
 * Comparaison sur la clé exacte, jamais en sous-chaîne : `emailSent` contient « email » sans être une donnée
 * personnelle. `name` n'est pas dans la liste : le libellé d'un webhook ou d'une clé n'est pas une personne.
 */
export const CLES_INTERDITES = new Set([
  'email', 'mail', 'e_mail', 'emails',
  'phone', 'phonee164', 'phone_e164', 'telephone', 'tel', 'numero', 'number', 'msisdn',
  'waid', 'wa_id', 'recipient', 'recipient_id',
  'body', 'text', 'texte', 'contenu', 'message', 'messages_texte',
  'nom', 'prenom', 'profilename', 'profile_name', 'displayphonenumber', 'display_phone_number',
  'adresse', 'address',
]);

/**
 * Retire du `detail` ce qui ne doit pas s'y trouver, et dit ce qu'il a retiré (`__refuses`). On filtre sans lever :
 * lever ferait perdre la ligne d'audit entière, et un retrait silencieux ferait croire la trace complète.
 */
export function detailSansDonneesPersonnelles(
  detail: Record<string, unknown>,
): { detail: Record<string, unknown>; refuses: string[] } {
  const refuses: string[] = [];
  const propre: Record<string, unknown> = {};
  for (const [cle, valeur] of Object.entries(detail)) {
    if (CLES_INTERDITES.has(cle.toLowerCase())) refuses.push(cle);
    else propre[cle] = valeur;
  }
  return refuses.length === 0 ? { detail: propre, refuses } : { detail: { ...propre, __refuses: refuses }, refuses };
}

export class PgAuditStore {
  constructor(private readonly pool: Pool) {}

  /**
   * Écrit une entrée. Best-effort côté appelant : un journal en échec ne doit jamais faire échouer l'action qu'il
   * observe. L'appelant attrape et journalise l'échec en console.
   */
  async record(
    tenantId: string,
    actor: AuditActor,
    action: AuditAction,
    target: { kind: string; id: string },
    detail: Record<string, unknown> = {},
  ): Promise<void> {
    // Le filtre est ici, au point de passage unique : plus haut, chaque appelant serait un endroit où l'oublier.
    const propre = detailSansDonneesPersonnelles(detail);
    if (propre.refuses.length > 0) {
      // eslint-disable-next-line no-console
      console.error(`audit ${action} : champ(s) NON journalisé(s) car identifiant(s) : ${propre.refuses.join(', ')}`);
    }
    // L'origine (IP, navigateur, canal) vient du contexte de la requête en cours, pas de l'appelant : aucun d'eux n'a à
    // la transporter, et aucun ne peut l'oublier (`src/lib/contexte-requete.ts`).
    const origine = contexteRequete();
    await this.pool.query(
      `insert into audit_log (tenant_id, actor_user_id, actor_email, action, target_kind, target_id, detail,
                              ip, agent_utilisateur, canal)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [tenantId, actor.userId, actor.email, action, target.kind, target.id, JSON.stringify(propre.detail),
        origine.ip, origine.agentUtilisateur, origine.canal],
    );
  }

  /**
   * Une ligne au nom d'un COMPTE, l'adresse lue en base au moment de l'écriture : la connexion réussie s'écrit dans
   * l'espace du compte (`portee: 'compte'`) ; un geste sur le mot de passe, qui vaut pour toute l'identité, dans chacun
   * de ses espaces (`portee: 'identite'`), sans les invitations en attente. Une seule requête : rien ne peut s'intercaler
   * entre la lecture des comptes et l'écriture.
   */
  async recordPourCompte(
    userId: string,
    action: AuditAction,
    detail: Record<string, unknown>,
    portee: 'compte' | 'identite',
  ): Promise<void> {
    const propre = detailSansDonneesPersonnelles(detail);
    const origine = contexteRequete();
    const comptes = portee === 'compte'
      ? `select u.id, u.tenant_id, u.email from users u where u.id = $1`
      : `select o.id, o.tenant_id, o.email from users u
           join users o on o.identity_id = u.identity_id and not o.invitation_en_attente and o.disabled_at is null
          where u.id = $1 and u.identity_id is not null
         union
         select u.id, u.tenant_id, u.email from users u where u.id = $1 and u.identity_id is null`;
    await this.pool.query(
      `insert into audit_log (tenant_id, actor_user_id, actor_email, action, target_kind, target_id, detail,
                              ip, agent_utilisateur, canal)
       select c.tenant_id, c.id, c.email, $2, 'user', c.id::text, $3, $4, $5, $6 from (${comptes}) c`,
      [userId, action, JSON.stringify(propre.detail), origine.ip, origine.agentUtilisateur, origine.canal],
    );
  }

  /**
   * L'heure de la dernière ligne `action` (une ou une liste) de l'espace écrite depuis moins de `dansLesMs`, `null` sans elle. Servie par
   * l'index `(tenant_id, at desc)` : l'attente de Claude la relit toutes les quelques secondes.
   */
  async derniere(tenantId: string, action: AuditAction | readonly AuditAction[], dansLesMs: number): Promise<Date | null> {
    const res = await this.pool.query<{ at: Date }>(
      `select at from audit_log
        where tenant_id = $1 and action = any($2::text[]) and at > now() - make_interval(secs => $3::double precision / 1000)
        order by at desc limit 1`,
      [tenantId, enListe(action), dansLesMs],
    );
    return res.rows[0]?.at ?? null;
  }

  /**
   * La dernière ligne parmi `actions` de l'espace écrite depuis moins de `dansLesMs`, avec son action et son agent
   * utilisateur, `null` sans elle
   * (même index que `derniere`). Sert à savoir si la dernière fenêtre de Meta ouverte a rendu quelque chose (2026-12-21).
   */
  async derniereParmi(
    tenantId: string, actions: readonly AuditAction[], dansLesMs: number,
  ): Promise<{ action: string; at: Date; agent: string | null } | null> {
    const res = await this.pool.query<{ action: string; at: Date; agent: string | null }>(
      `select action, at, agent_utilisateur as agent from audit_log
        where tenant_id = $1 and action = any($2::text[]) and at > now() - make_interval(secs => $3::double precision / 1000)
        order by at desc limit 1`,
      [tenantId, [...actions], dansLesMs],
    );
    return res.rows[0] ?? null;
  }

  /** Le nombre de lignes `action` (une ou une liste) de l'espace écrites depuis moins de `dansLesMs` (même index que `derniere`). */
  async compterDepuis(tenantId: string, action: AuditAction | readonly AuditAction[], dansLesMs: number): Promise<number> {
    const res = await this.pool.query<{ n: number }>(
      `select count(*)::int as n from audit_log
        where tenant_id = $1 and action = any($2::text[]) and at > now() - make_interval(secs => $3::double precision / 1000)`,
      [tenantId, enListe(action), dansLesMs],
    );
    return res.rows[0]?.n ?? 0;
  }

  /**
   * L'heure de la dernière fenêtre de Meta fermée sur l'un de `codes` (`numero.fenetre_erreur`, son `detail.code`) depuis
   * moins de `dansLesMs`, `null` sans elle. Même index que `derniere` : l'attente de Claude la relit aussi.
   */
  async derniereErreurFenetre(tenantId: string, codes: readonly string[], dansLesMs: number): Promise<Date | null> {
    const res = await this.pool.query<{ at: Date }>(
      `select at from audit_log
        where tenant_id = $1 and action = 'numero.fenetre_erreur' and detail->>'code' = any($2::text[])
          and at > now() - make_interval(secs => $3::double precision / 1000)
        order by at desc limit 1`,
      [tenantId, [...codes], dansLesMs],
    );
    return res.rows[0]?.at ?? null;
  }

  /**
   * Historique d'un espace, du plus récent au plus ancien, avec une recherche.
   *
   * Le journal ne porte aucune donnée personnelle : chercher par numéro est une résolution préalable du numéro en
   * contacts. Un numéro inconnu ne trouve donc rien, et un contact anonymisé ne se retrouve plus par son numéro
   * (droit à l'effacement) : l'écran doit le dire.
   * `q` cherche dans ce qui est non personnel (action, email de l'acteur, identifiant de la cible), en `ilike` : la
   * table est petite et ses valeurs sont des identifiants.
   */
  async list(tenantId: string, opts: OptionsLectureJournal = {}): Promise<AuditEntry[]> {
    const limit = limiteDuJournal(opts.limit);
    const where = ['tenant_id = $1'];
    const params: unknown[] = [tenantId];
    const ajouter = (fragment: (n: number) => string, valeur: unknown): void => {
      params.push(valeur);
      where.push(fragment(params.length));
    };
    if (opts.targetId) ajouter((n) => `target_id = $${n}`, opts.targetId);
    if (opts.depuis) ajouter((n) => `at >= $${n}`, opts.depuis);
    if (opts.jusqua) ajouter((n) => `at < $${n}`, opts.jusqua);
    if (opts.avant) {
      params.push(opts.avant.at, opts.avant.id);
      // 🔴 L'heure du curseur se RELIT en base : celle que l'écran renvoie est coupée à la milliseconde, Postgres la garde
      // à la microseconde, et les lignes d'une même transaction ont exactement la même. Comparer à l'heure coupée
      // sauterait celles qui suivent la coupure. Celle de l'écran ne sert que si la ligne a disparu entre deux pages.
      const nAt = params.length - 1;
      const nId = params.length;
      where.push(`(at, id) < (coalesce((select a.at from audit_log a where a.id = $${nId}::uuid and a.tenant_id = $1), $${nAt}::timestamptz), $${nId}::uuid)`);
    }
    if (opts.acteur) ajouter((n) => `actor_email ilike '%' || $${n} || '%'`, opts.acteur);
    if (opts.q) ajouter((n) => `(action ilike '%' || $${n} || '%' or actor_email ilike '%' || $${n} || '%' or target_id ilike '%' || $${n} || '%')`, opts.q);
    // Le numéro se résout en contacts dans la même requête : un aller-retour préalable laisserait une fenêtre où le
    // contact disparaît entre la résolution et la lecture.
    if (opts.telephone) {
      ajouter(
        (n) => `target_id in (select c.id::text from contacts c where c.tenant_id = $1
                   and (c.phone_e164 ilike '%' || $${n} || '%' or c.bsuid ilike '%' || $${n} || '%'))`,
        opts.telephone,
      );
    }
    params.push(limit);
    const res = await this.pool.query<Ligne>(
      `select id, at, actor_email, action, target_kind, target_id, detail, host(ip) as ip, agent_utilisateur, canal
         from audit_log where ${where.join(' and ')} order by at desc, id desc limit $${params.length}`,
      params,
    );
    return res.rows.map((r) => ({
      id: r.id,
      at: r.at.toISOString(),
      actorEmail: r.actor_email,
      action: r.action,
      targetKind: r.target_kind,
      targetId: r.target_id,
      detail: r.detail ?? {},
      ip: r.ip,
      agentUtilisateur: r.agent_utilisateur,
      canal: r.canal,
    }));
  }

  /**
   * Vide l'adresse IP et le navigateur des lignes plus vieilles que `jours` (12 mois par défaut, la fourchette haute de
   * la CNIL pour des journaux de sécurité), le reste de la ligne vivant sa rétention normale (`purgeOlderThan`). Par
   * paquets, comme la purge : une première passe sur deux ans de lignes ne doit pas tenir la table d'un coup.
   */
  async effacerOrigine(jours: number, maxParPassage = 50_000): Promise<number> {
    if (jours <= 0) return 0;
    let total = 0;
    // Le journal, puis l'archive d'un espace supprimé (lot J3) : l'IP n'y vit pas plus longtemps que dans le journal.
    for (const table of ['audit_log', 'audit_log_archive'] as const) {
      const res = await this.pool.query(
        `update ${table} set ip = null, agent_utilisateur = null
          where id in (select id from ${table}
                        where at < now() - make_interval(days => $1)
                          and (ip is not null or agent_utilisateur is not null)
                        limit $2)`,
        [Math.floor(jours), Math.max(1, maxParPassage)],
      );
      total += res.rowCount ?? 0;
    }
    return total;
  }

  /**
   * Purge les entrées plus vieilles que la rétention. L'IP et le navigateur sont partis avant (`effacerOrigine`) : il ne
   * reste que l'adresse de l'auteur, gardée comme preuve, et la purge répond à la croissance.
   * 🔴 Rétention longue (deux ans par défaut) : ce journal prouve qu'une purge a eu lieu et qui l'a demandée, le
   * raccourcir effacerait l'attestation en gardant l'obligation.
   */
  async purgeOlderThan(days: number, maxParPassage = 50_000): Promise<number> {
    if (days <= 0) return 0;
    // 🔴 Sous le drapeau de purge, dans SA transaction : hors de lui, le déclencheur de la migration 0354 refuse tout
    // `delete` (une ligne du journal ne disparaît que par sa rétention).
    return enTransaction(this.pool, async (client) => {
      await client.query(DRAPEAU_PURGE);
      const res = await client.query(
        `delete from audit_log
          where id in (select id from audit_log where at < now() - make_interval(days => $1) limit $2)`,
        [Math.floor(days), Math.max(1, maxParPassage)],
      );
      return res.rowCount ?? 0;
    });
  }

  /**
   * Purge l'archive des espaces supprimés (lot J3) : une ligne y vit `jours` après son archivage (un an, décision de
   * Julien du 2026-12-07), puis part, sous le même drapeau que la purge du journal.
   */
  async purgerArchive(jours: number, maxParPassage = 50_000): Promise<number> {
    if (jours <= 0) return 0;
    return enTransaction(this.pool, async (client) => {
      await client.query(DRAPEAU_PURGE);
      const res = await client.query(
        `delete from audit_log_archive
          where id in (select id from audit_log_archive where archive_le < now() - make_interval(days => $1) limit $2)`,
        [Math.floor(jours), Math.max(1, maxParPassage)],
      );
      return res.rowCount ?? 0;
    });
  }
}

interface Ligne {
  id: string;
  at: Date;
  actor_email: string | null;
  action: string;
  target_kind: string;
  target_id: string;
  detail: Record<string, unknown> | null;
  ip: string | null;
  agent_utilisateur: string | null;
  canal: Canal | null;
}
