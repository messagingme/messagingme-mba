import type { Pool } from 'pg';
import type { AuditAction } from '../../web/lib/partage/actions-journal';
import type { VerrousCourts } from '../db/verrous-courts';
import { enTransaction } from '../db/transaction';
import { journaliser } from '../lib/journal';
import type { IssueTelegram } from '../ops/telegram';

/**
 * FINI CHEZ META, SANS RETOUR CHEZ NOUS (plan `docs/superpowers/plans/2026-12-25-tunnel-numero-tous-assistants.md`). Meta
 * annonce par webhook (`account_update`, `PARTNER_ADDED`) chaque compte qu'un client vient de nous partager, juste avant que
 * la page reçoive le code qui relie le numéro. Quand ce code n'arrive jamais (onglet fermé, téléphone, autre navigateur), la
 * personne a tout fait et rien n'est relié : cette annonce est le seul signe qui nous reste.
 *
 * 🔴 L'ESPACE SE DEVINE : le compte annoncé n'est encore à personne chez nous. On ne marque que si UN SEUL espace attend, et la
 * marque ne porte RIEN du compte de Meta : le client lit son journal (console, `get_audit_log`), une attribution fausse y
 * montrerait le compte d'un autre. Le compte ne va que dans le journal du serveur.
 */
const MARQUE = 'numero.fini_chez_meta' satisfies AuditAction;
const OUVERTE = 'numero.fenetre_ouverte' satisfies AuditAction;
/**
 * Les trois issues qu'écrit la route qui reçoit le code : chacune prouve que notre serveur A REÇU le retour de la fenêtre,
 * même sans numéro relié. L'espace n'est alors plus « sans retour », et n'attend plus d'annonce : elle précède toujours le code.
 */
const RETOURS_RECUS = ['numero.connecte', 'compte.relie_sans_numero', 'numero.connexion_echouee'] as const satisfies readonly AuditAction[];

/** Un espace attend l'annonce de Meta pendant l'heure qui suit l'ouverture de sa fenêtre, que Meta coupe au bout d'une heure. */
export const ATTENTE_ANNONCE_MS = 60 * 60_000;
/**
 * Avant ce délai, on ne dit rien : dans une connexion normale, l'annonce précède le code de 17 à 94 secondes, et la dire
 * dérangerait quelqu'un pour qui tout va bien.
 */
export const FINI_DIT_APRES_MS = 2 * 60_000;
/** Au-delà d'une journée, « il reste un bouton à toucher » n'a plus de sens : le même horizon que l'e-mail d'aide. */
export const FINI_PERIME_MS = 24 * 3_600_000;
/** Julien est prévenu quand rien n'est relié dix minutes après l'annonce. */
export const ALERTE_FINI_APRES_MS = 10 * 60_000;
/** Une retenue tient plus longtemps que la marque : elle ne peut pas tomber pendant qu'on la lit encore. */
const RETENUE_MS = FINI_PERIME_MS + 3_600_000;

/** Un numéro relié, par Meta ou par l'application WhatsApp Business : la même lecture que `numeroRelie` (`src/worker.ts`). */
const RELIE_SQL = (tenant: string): string => `(exists (select 1 from phone_numbers n where n.tenant_id = ${tenant})
       or exists (select 1 from comptes_application c where c.tenant_id = ${tenant} and c.statut = 'relie'))`;

/** Un espace fini chez Meta, et rien de relié chez nous. */
export interface FiniSansRetour {
  tenantId: string;
  /** L'heure de la marque. */
  depuis: Date;
  /** Le client d'une agence : elle le suit, aucun e-mail ne lui part. */
  marchand: boolean;
  /** Une fenêtre a été rouverte depuis la marque. */
  rouverte: boolean;
}

export interface FinisChezMeta {
  /** Marque le seul espace qui attend ; `tenantId` est `null` quand ils sont zéro ou plusieurs, et rien n'est écrit. */
  marquer(): Promise<{ attendent: number; tenantId: string | null }>;
  /** Tous les espaces finis chez Meta sans retour, dont la marque a plus de `ageMs`. */
  sansRetour(ageMs: number): Promise<FiniSansRetour[]>;
  /** Cet espace est-il fini chez Meta sans retour ? L'heure de sa marque, ou `null`. */
  depuis(tenantId: string): Promise<Date | null>;
}

/** `marquer` et `sansRetour` parcourent tous les espaces, comme tout balayage du worker ; `depuis` porte le sien. */
export class PgFinisChezMeta implements FinisChezMeta {
  constructor(private readonly pool: Pool) {}

  async marquer(): Promise<{ attendent: number; tenantId: string | null }> {
    return enTransaction(this.pool, async (client) => {
      // 🔴 Une marque à la fois : deux jobs de webhook en parallèle liraient tous deux « personne n'est marqué », et le même
      // espace le serait deux fois. L'instruction qui suit ne voit la base qu'une fois le verrou pris.
      await client.query(`select pg_advisory_xact_lock(hashtext('fini-chez-meta'))`);
      const r = await client.query<{ attendent: number; tenant_id: string | null }>(
        `with ouvertes as (
           select tenant_id, max(at) as at from audit_log
            where at > now() - make_interval(secs => $1::double precision / 1000) and action = $2 and tenant_id is not null
            group by tenant_id
         ), attendent as (
           select o.tenant_id from ouvertes o join tenants t on t.id = o.tenant_id and t.status <> 'locked'
            where not exists (select 1 from audit_log j where j.tenant_id = o.tenant_id and j.action = any($3::text[]) and j.at > o.at)
              and not ${RELIE_SQL('o.tenant_id')}
         ), marquee as (
           insert into audit_log (tenant_id, action, target_kind, target_id, canal, at)
           select tenant_id, $4, 'tenant', tenant_id::text, 'systeme', clock_timestamp() from attendent
            where (select count(*) from attendent) = 1
           returning tenant_id
         )
         select (select count(*) from attendent)::int as attendent, (select tenant_id from marquee) as tenant_id`,
        [ATTENTE_ANNONCE_MS, OUVERTE, [...RETOURS_RECUS, MARQUE], MARQUE],
      );
      const l = r.rows[0]!;
      return { attendent: l.attendent, tenantId: l.tenant_id };
    });
  }

  sansRetour(ageMs: number): Promise<FiniSansRetour[]> {
    return this.lire(ageMs, null);
  }

  async depuis(tenantId: string): Promise<Date | null> {
    return (await this.lire(FINI_DIT_APRES_MS, tenantId))[0]?.depuis ?? null;
  }

  /** 🔴 LA définition, une seule fois : la page, l'attente de l'IA, l'e-mail, l'aide WhatsApp et l'alerte la lisent toutes ici. */
  private async lire(ageMs: number, tenantId: string | null): Promise<FiniSansRetour[]> {
    const r = await this.pool.query<{ tenant_id: string; at: Date; marchand: boolean; rouverte: boolean }>(
      `select m.tenant_id, m.at, t.agence_id is not null as marchand,
              exists (select 1 from audit_log o where o.tenant_id = m.tenant_id and o.action = $5 and o.at > m.at) as rouverte
         from audit_log m join tenants t on t.id = m.tenant_id and t.status <> 'locked'
        where m.action = $1
          and m.at > now() - make_interval(secs => $2::double precision / 1000)
          and m.at <= now() - make_interval(secs => $3::double precision / 1000)
          ${tenantId === null ? '' : 'and m.tenant_id = $6::uuid'}
          and not exists (select 1 from audit_log j where j.tenant_id = m.tenant_id and j.action = any($4::text[]) and j.at > m.at)
          and not ${RELIE_SQL('m.tenant_id')}
        order by m.at desc`,
      [MARQUE, FINI_PERIME_MS, ageMs, [...RETOURS_RECUS], OUVERTE, ...(tenantId === null ? [] : [tenantId])],
    );
    return r.rows.map((l) => ({ tenantId: l.tenant_id, depuis: l.at, marchand: l.marchand, rouverte: l.rouverte }));
  }
}

/**
 * L'ANNONCE D'UN COMPTE QUI N'EST À AUCUN ESPACE. 🔴 Un compte ne marque qu'une fois (la retenue, posée par compte) : l'annonce
 * redélivrée d'un premier client déjà marqué trouverait sinon, comme seul espace en attente, le client suivant, et marquerait
 * celui-là à tort. Rien de marqué : la retenue est rendue, le client qui refait sa fenêtre peut encore l'être.
 */
export async function marquerFiniChezMeta(
  d: { finis: Pick<FinisChezMeta, 'marquer'>; verrous: Pick<VerrousCourts, 'prendre' | 'relacher'> },
  comptes: readonly string[],
): Promise<void> {
  const [compte] = comptes;
  // Sans compte, une redélivrance ne se reconnaît pas : elle pourrait marquer le client suivant.
  if (compte === undefined) {
    journaliser('info', 'fini_chez_meta_sans_compte');
    return;
  }
  const prise = await d.verrous.prendre([[`fini-chez-meta:compte:${compte}`, RETENUE_MS]]);
  if (prise === null) {
    journaliser('info', 'fini_chez_meta_redelivre', { comptes });
    return;
  }
  let marque: string | null = null;
  try {
    const { attendent, tenantId } = await d.finis.marquer();
    marque = tenantId;
    journaliser('info', tenantId === null ? 'fini_chez_meta_non_attribue' : 'fini_chez_meta', { comptes, attendent, ...(tenantId === null ? {} : { tenantId }) });
  } finally {
    if (marque === null) await d.verrous.relacher(prise);
  }
}

/**
 * L'ALERTE À JULIEN, une par marque : la retenue vit en base, donc un redémarrage du worker ne la redit pas et un worker arrêté
 * ne la perd pas. Une alerte que Telegram n'a pas reçue rend sa retenue, la passe suivante la redit. L'espace est cité par son
 * identifiant : le libelleur des alertes y ajoute son nom et son code. Rend le nombre d'alertes parties.
 */
export async function alerterFinisSansRetour(d: {
  finis: Pick<FinisChezMeta, 'sansRetour'>;
  verrous: Pick<VerrousCourts, 'prendre' | 'relacher'>;
  alerter(texte: string): Promise<IssueTelegram>;
  maintenant?: () => number;
}): Promise<number> {
  let n = 0;
  for (const f of await d.finis.sansRetour(ALERTE_FINI_APRES_MS)) {
    try {
      const prise = await d.verrous.prendre([[`fini-chez-meta:alerte:${f.tenantId}:${f.depuis.toISOString()}`, RETENUE_MS]]);
      if (prise === null) continue;
      const minutes = Math.round(((d.maintenant ?? Date.now)() - f.depuis.getTime()) / 60_000);
      const issue = await d.alerter(
        `Fini chez Meta, rien de relié chez nous : espace ${f.tenantId}, depuis ${minutes} min. Meta a annoncé un compte partagé `
        + 'pendant que cet espace était le seul à attendre (déduit du moment, à vérifier). Le client n’a plus qu’à rouvrir la page '
        + `et reprendre la connexion${f.rouverte ? ' ; il a déjà rouvert la fenêtre' : ''}. Son parcours : onglet Connexions de /ops.`,
      );
      if (issue === 'non_recue') await d.verrous.relacher(prise);
      else n += 1;
    } catch (err) {
      journaliser('error', 'alerte_fini_chez_meta_impossible', { tenantId: f.tenantId, err });
    }
  }
  return n;
}
