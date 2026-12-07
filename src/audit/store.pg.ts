import type { Pool } from 'pg';
import type { AuditAction } from '../../web/lib/partage/actions-journal';
import { contexteRequete, type Canal } from '../lib/contexte-requete';

export type { AuditAction } from '../../web/lib/partage/actions-journal';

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
   * Historique d'un espace, du plus récent au plus ancien, avec une recherche.
   *
   * Le journal ne porte aucune donnée personnelle : chercher par numéro est une résolution préalable du numéro en
   * contacts. Un numéro inconnu ne trouve donc rien, et un contact anonymisé ne se retrouve plus par son numéro
   * (droit à l'effacement) : l'écran doit le dire.
   * `q` cherche dans ce qui est non personnel (action, email de l'acteur, identifiant de la cible), en `ilike` : la
   * table est petite et ses valeurs sont des identifiants.
   */
  async list(
    tenantId: string,
    opts: { limit?: number; targetId?: string; q?: string; acteur?: string; telephone?: string } = {},
  ): Promise<AuditEntry[]> {
    const limit = Math.min(Math.max(opts.limit ?? 200, 1), 1000);
    const where = ['tenant_id = $1'];
    const params: unknown[] = [tenantId];
    const ajouter = (fragment: (n: number) => string, valeur: unknown): void => {
      params.push(valeur);
      where.push(fragment(params.length));
    };
    if (opts.targetId) ajouter((n) => `target_id = $${n}`, opts.targetId);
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
         from audit_log where ${where.join(' and ')} order by at desc limit $${params.length}`,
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
    const res = await this.pool.query(
      `update audit_log set ip = null, agent_utilisateur = null
        where id in (select id from audit_log
                      where at < now() - make_interval(days => $1)
                        and (ip is not null or agent_utilisateur is not null)
                      limit $2)`,
      [Math.floor(jours), Math.max(1, maxParPassage)],
    );
    return res.rowCount ?? 0;
  }

  /**
   * Purge les entrées plus vieilles que la rétention. L'IP et le navigateur sont partis avant (`effacerOrigine`) : il ne
   * reste que l'adresse de l'auteur, gardée comme preuve, et la purge répond à la croissance.
   * 🔴 Rétention longue (deux ans par défaut) : ce journal prouve qu'une purge a eu lieu et qui l'a demandée, le
   * raccourcir effacerait l'attestation en gardant l'obligation.
   */
  async purgeOlderThan(days: number, maxParPassage = 50_000): Promise<number> {
    if (days <= 0) return 0;
    const res = await this.pool.query(
      `delete from audit_log
        where id in (select id from audit_log where at < now() - make_interval(days => $1) limit $2)`,
      [Math.floor(days), Math.max(1, maxParPassage)],
    );
    return res.rowCount ?? 0;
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
