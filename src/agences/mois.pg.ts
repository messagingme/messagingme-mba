import type { Pool, PoolClient } from 'pg';
import { OPTIONS_AGENCE, type OptionAgence } from '../../web/lib/partage/options-agence';
import { debiterForfait } from '../agent/credits.pg';
import type { AuditAction } from '../audit/store.pg';
import { enTransaction } from '../db/transaction';
import { DANS_UN_COMPTE_SQL } from '../comptes/sql';
import { LIGNE_SERVIE_SQL } from './ligne';
import { gestesDuMois, microEurDe, prixCentimes, type ClientFacture, type EtatDuCompte, type GesteDuMois, type Vendu } from './prix';

interface LigneMois { id: string; tenant_id: string; objet: Vendu['objet']; client_id: string | null; formule: 'solo' | 'pro' | null; prix_normal: boolean; depuis: Date; paye_jusqu_au: Date; nom: string | null }
/** La contrainte `agences_mois_objet_chk` tient ce que ces `!` supposent. */
const versVendu = (l: LigneMois): Vendu => (l.objet === 'client' ? { objet: 'client', clientId: l.client_id!, formule: l.formule!, premier: l.prix_normal }
  : l.objet === 'ligne' ? { objet: 'ligne', clientId: l.client_id! } : { objet: l.objet });
/** N mois après l'ancre, à l'heure de Paris : pris le 31 janvier, payé jusqu'au 28 février, puis au 31 mars. */
const APRES_SQL = (debut: string, mois: string): string => `(((${debut}) at time zone 'Europe/Paris') + make_interval(months => ${mois})) at time zone 'Europe/Paris'`;

/**
 * Le compte d'une agence ; `null` : toutes. Les clients qu'elle paie sont ceux en Solo ou en Pro au numéro relié ; `depuis` : son numéro
 * relié ET sa formule choisie.
 */
export async function lireComptes(q: Pool | PoolClient, tenantId: string | null): Promise<EtatDuCompte[]> {
  const { rows } = await q.query<{ tenant_id: string; suspendue: boolean; options: OptionAgence[]; solde: string; ia: boolean }>(
    `select g.tenant_id, g.suspendue_le is not null as suspendue, g.options, coalesce(c.solde_micro_eur, 0) as solde,
            exists (select 1 from tenants t join phone_numbers p on p.tenant_id = t.id and p.delie_le is null
                     where t.agence_id = g.id and t.ia_agence in ('budget', 'illimite')) as ia
       from agences g left join agent_credits c on c.tenant_id = g.tenant_id where $1::uuid is null or g.tenant_id = $1::uuid`, [tenantId],
  );
  const ids = rows.map((r) => r.tenant_id);
  const clients = (await q.query<{ agence: string } & ClientFacture>(
    `select g.tenant_id as agence, t.id, t.name as nom, t.formule_agence as formule, greatest(min(p.created_at), t.formule_agence_le) as depuis,
            t.formule_agence = 'pro' and coalesce(t.agence_ligne_jusqu_au = 'infinity', false) and ${LIGNE_SERVIE_SQL('t')} as ligne,
            t.agence_sans_credit as "sansCredit", t.agence_ligne_sans_credit as "ligneSansCredit"
       from agences g join tenants t on t.agence_id = g.id join phone_numbers p on p.tenant_id = t.id and p.delie_le is null
      where g.tenant_id = any($1::uuid[]) and t.formule_agence in ('solo', 'pro')
      group by g.tenant_id, t.id order by depuis, t.id`, [ids],
  )).rows;
  const mois = (await q.query<LigneMois>(
    `select m.id, m.tenant_id, m.objet, m.client_id, m.formule, m.prix_normal, m.paye_jusqu_au, t.name as nom, ${APRES_SQL('m.debut_le', 'm.mois - 1')} as depuis
       from agences_mois m left join tenants t on t.id = m.client_id where m.tenant_id = any($1::uuid[]) and m.fini_le is null order by m.debut_le, m.id`, [ids],
  )).rows;
  return rows.map((r) => ({
    tenantId: r.tenant_id, suspendue: r.suspendue, options: r.options, soldeMicroEur: Number(r.solde), iaOuverte: r.ia,
    clients: clients.filter((c) => c.agence === r.tenant_id).map(({ agence: _agence, ...c }) => c),
    vivants: mois.filter((m) => m.tenant_id === r.tenant_id).map((m) => ({ id: m.id, vendu: versVendu(m), nom: m.nom, depuis: m.depuis, payeJusquAu: m.paye_jusqu_au })),
  }));
}

/** Le solde d'une agence, sa ligne verrouillée. 🔴 TOUJOURS après l'agence et AVANT un client : un débit d'IA prend le crédit puis le client. */
export async function verrouillerLeCredit(client: PoolClient, tenantId: string): Promise<number> {
  const r = await client.query<{ solde: string }>('select solde_micro_eur as solde from agent_credits where tenant_id = $1 for update', [tenantId]);
  return Number(r.rows[0]?.solde ?? 0);
}

/**
 * Débite et finit ce qui doit l'être sur le compte d'une agence, et rend ce qui a été fait. 🔴 L'appelant tient DÉJÀ les verrous de
 * l'agence, puis de son crédit (`verrouillerLeCredit`) : la passe et un geste simultanés se suivent, et un mois ne se débite qu'une fois.
 */
export async function reglerLeCompte(client: PoolClient, tenantId: string, maintenant = new Date()): Promise<GesteDuMois[]> {
  const e = (await lireComptes(client, tenantId))[0];
  if (e === undefined) return [];
  const gestes = gestesDuMois(e, maintenant);
  for (const g of gestes) await appliquer(client, tenantId, g, maintenant);
  return gestes;
}

async function appliquer(client: PoolClient, tenantId: string, g: GesteDuMois, maintenant: Date): Promise<void> {
  const v = g.type === 'finir' ? g.mois.vendu : g.vendu;
  const clientId = 'clientId' in v ? v.clientId : null;
  const formule = v.objet === 'client' ? v.formule : null;
  /** Écrite par le système dans la transaction qui la justifie : l'un ne va pas sans l'autre. */
  const tracer = (action: AuditAction, detail: Record<string, unknown>): Promise<unknown> => client.query(
    `insert into audit_log (tenant_id, action, target_kind, target_id, detail, canal) values ($1, $2, 'tenant', $3, $4::jsonb, 'systeme')`,
    [tenantId, action, clientId ?? tenantId, JSON.stringify({ objet: v.objet, ...(formule === null ? {} : { formule }), ...detail })],
  );
  /** Le client perd la formule qu'il avait : la grâce de la conservation de ses messages court d'aujourd'hui (`src/inbox/retention.ts`). */
  const descendre = (): Promise<unknown> => client.query('update tenants set formule_agence_le = $2 where id = $1', [clientId, maintenant]);
  /** Ce qui n'est plus payé s'arrête tout de suite ; une option se reprend, un client et sa ligne reviennent à la recharge. */
  const couper = async (): Promise<void> => {
    if (v.objet === 'client') await client.query('update tenants set agence_sans_credit = true where id = $1', [clientId]);
    else if (v.objet === 'ligne') await client.query('update tenants set agence_ligne_sans_credit = true where id = $1', [clientId]);
    else await client.query('update agences set options = array_remove(options, $2) where tenant_id = $1', [tenantId, v.objet]);
  };

  if (g.type === 'manque') {
    await couper();
    if (v.objet === 'client') await descendre();
    await tracer('agence.credit_insuffisant', { centimes: g.centimes });
    return;
  }
  if (g.type === 'finir') {
    await client.query('update agences_mois set fini_le = $2, fin_raison = $3 where id = $1', [g.mois.id, maintenant, g.raison]);
    if (g.raison === 'credit') await couper();
    if (v.objet === 'client') await descendre();
    await tracer('agence.mois_fini', { raison: g.raison });
    return;
  }

  await debiterForfait(client, tenantId, microEurDe(g.centimes), clientId === null ? v.objet : `${v.objet} ${clientId}`);
  if (v.objet === 'client') await client.query('update tenants set agence_sans_credit = false where id = $1 and agence_sans_credit', [clientId]);
  if (v.objet === 'ligne') await client.query('update tenants set agence_ligne_sans_credit = false where id = $1 and agence_ligne_sans_credit', [clientId]);
  const premier = v.objet === 'client' && v.premier;
  if (g.type === 'monter') {
    await client.query('update agences_mois set formule = $2 where id = $1', [g.mois.id, formule]);
    await tracer('agence.mois_debite', { centimes: g.centimes, jusquAu: g.mois.payeJusquAu.toISOString(), difference: true });
    return;
  }
  const { rows } = await client.query<{ paye_jusqu_au: Date }>(
    g.mois === null
      ? `insert into agences_mois (tenant_id, objet, client_id, formule, prix_normal, debut_le, paye_jusqu_au)
         values ($1, $2, $3, $4, $5, $6::timestamptz, ${APRES_SQL('$6::timestamptz', '1')}) returning paye_jusqu_au`
      : `update agences_mois set formule = $2, prix_normal = $3, mois = mois + 1, paye_jusqu_au = ${APRES_SQL('debut_le', 'mois + 1')} where id = $1 returning paye_jusqu_au`,
    g.mois === null ? [tenantId, v.objet, clientId, formule, premier, maintenant] : [g.mois.id, formule, premier],
  );
  if (g.mois?.vendu.objet === 'client' && g.mois.vendu.formule === 'pro' && formule === 'solo') await descendre();
  await tracer('agence.mois_debite', { centimes: g.centimes, jusquAu: rows[0]!.paye_jusqu_au.toISOString(), ...(premier ? { premier } : {}) });
}

/** Ce qu'il manque pour payer `centimes`, en centimes ; `0` : le crédit suffit. */
export const manquePour = (centimes: number, soldeMicroEur: number): number => Math.max(0, Math.ceil((microEurDe(centimes) - soldeMicroEur) / microEurDe(1)));

/**
 * LE COMPTE D'UNE AGENCE (0389) : son crédit, dont se déduit chaque mois ce que coûtent ses clients, leurs lignes de crédit et ses options.
 * Tout ce qui s'y passe se décide dans `gestesDuMois`, et s'écrit avec sa ligne au journal de l'agence.
 */
export class PgComptesAgenceStore {
  constructor(private readonly pool: Pool) {}

  /** `null` : ce n'est pas une agence. */
  async compte(tenantId: string): Promise<EtatDuCompte | null> {
    return (await lireComptes(this.pool, tenantId))[0] ?? null;
  }

  tous(): Promise<EtatDuCompte[]> {
    return lireComptes(this.pool, null);
  }

  /** Un passage sur une agence : ce qui doit se débiter ou finir maintenant. */
  regler(tenantId: string): Promise<GesteDuMois[]> {
    return enTransaction(this.pool, async (client) => {
      await client.query('select 1 from agences where tenant_id = $1 for update', [tenantId]);
      await verrouillerLeCredit(client, tenantId);
      return reglerLeCompte(client, tenantId);
    });
  }

  /**
   * Prend une option, son mois débité tout de suite, ou l'arrête : elle finit alors son mois. Un nombre : ce qu'il manque au crédit, en
   * centimes, rien n'est pris. `false` : rien n'a changé, ou l'agence est suspendue.
   */
  choisirOption(tenantId: string, option: OptionAgence, prise: boolean): Promise<boolean | { manque: number }> {
    return enTransaction(this.pool, async (client) => {
      await client.query('select 1 from agences where tenant_id = $1 for update', [tenantId]);
      const solde = await verrouillerLeCredit(client, tenantId);
      // Reprise avant la fin de son mois, elle est déjà payée.
      const paye = await client.query('select 1 from agences_mois where tenant_id = $1 and objet = $2 and fini_le is null and paye_jusqu_au > now()', [tenantId, option]);
      const manque = prise && paye.rowCount === 0 ? manquePour(prixCentimes({ objet: option }), solde) : 0;
      if (manque > 0) return { manque };
      const res = await client.query(
        `update agences set options = array(select o from unnest($4::text[]) with ordinality c(o, rang)
                                            where case when o = $2 then $3::boolean else o = any(options) end order by rang)
          where tenant_id = $1 and suspendue_le is null and ($2::text = any(options)) <> $3::boolean`,
        [tenantId, option, prise, OPTIONS_AGENCE],
      );
      if (res.rowCount !== 1) return false;
      await reglerLeCompte(client, tenantId);
      return true;
    });
  }

  /** Ouvre l'agence de cet espace, à son nom, en libre-service. L'espace du client d'une agence n'en devient pas une. */
  async ouvrir(tenantId: string): Promise<'ouverte' | 'existante' | 'marchand' | 'compte'> {
    // La ligne se verrouille d'abord, dans sa transaction : le fait « dans un compte » se lit ensuite, pour voir un
    // rattachement validé pendant l'attente (dans la requête qui verrouille, il garderait l'instantané d'avant).
    const l = await enTransaction(this.pool, async (client) => {
      await client.query('select 1 from tenants where id = $1 for no key update', [tenantId]);
      return (await client.query<{ marchand: boolean; en_compte: boolean; ouverte: boolean }>(
        `with t as (select e.id, e.agence_id, ${DANS_UN_COMPTE_SQL('e')} as en_compte, coalesce(nullif(left(btrim(e.name), 100), ''), 'Agence') as nom
                      from tenants e where e.id = $1),
              neuve as (insert into agences (tenant_id, nom, libre_service) select id, nom, true from t where agence_id is null and not en_compte
                        on conflict (tenant_id) do nothing returning 1)
         select agence_id is not null as marchand, en_compte, exists (select 1 from neuve) as ouverte from t`,
        [tenantId],
      )).rows[0];
    });
    if (!l) return 'existante';
    // Un compte à plusieurs numéros ne devient pas une agence (deux offres distinctes) : ni son premier numéro, ni un numéro ajouté.
    return l.marchand ? 'marchand' : l.en_compte ? 'compte' : l.ouverte ? 'ouverte' : 'existante';
  }
}
