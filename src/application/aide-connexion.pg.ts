import type { Pool } from 'pg';
import { ETAPES_FENETRE } from '../../web/lib/partage/parcours-connexion';
import { cleAide, type AideEchue, type AidesConnexion, type EtatAide, type LangueAide } from './aide-connexion';

/**
 * Les numéros laissés pour l'aide WhatsApp à la connexion (migration 0370). `echues` et `issues` parcourent tous les
 * espaces, comme tout balayage du worker ; le reste porte son espace.
 */
export class PgAidesConnexion implements AidesConnexion {
  constructor(private readonly pool: Pool) {}

  async laisser(tenantId: string, waId: string, langue: LangueAide): Promise<void> {
    await this.pool.query(
      `insert into aides_connexion (tenant_id, wa_id, langue) values ($1, $2, $3)
       on conflict (tenant_id) do update set wa_id = excluded.wa_id, langue = excluded.langue, laisse_le = now()
        where aides_connexion.etat = 'attente'`,
      [tenantId, waId, langue],
    );
  }

  async retirer(tenantId: string): Promise<void> {
    await this.pool.query(`delete from aides_connexion where tenant_id = $1 and etat = 'attente'`, [tenantId]);
  }

  async etat(tenantId: string): Promise<EtatAide | null> {
    const r = await this.pool.query<{ etat: EtatAide }>('select etat from aides_connexion where tenant_id = $1', [tenantId]);
    return r.rows[0]?.etat ?? null;
  }

  async echues(espaceAide: string, apresMs: number): Promise<AideEchue[]> {
    // La dernière OUVERTURE dit l'heure ; la dernière ÉTAPE dit où la personne en est. Sans ouverture, aucune aide : elle
    // n'a pas commencé. `greatest` : un numéro laissé après la fenêtre attend aussi ses quinze minutes.
    const r = await this.pool.query<{
      tenant_id: string; espace: string; wa_id: string; langue: LangueAide; depuis: Date; etape: string | null; ecran: string | null;
      agent: string | null; deja_en_file: boolean; deja_aide: boolean;
    }>(
      `select a.tenant_id, t.name as espace, a.wa_id, a.langue, greatest(o.at, a.laisse_le) as depuis,
              e.action as etape, e.ecran, e.agent,
              exists (select 1 from application_premiers_messages p
                       where p.tenant_id = $1::uuid and p.cle = $5::text || a.tenant_id::text) as deja_en_file,
              exists (select 1 from application_premiers_messages p
                       where p.tenant_id = $1::uuid and p.origine = 'aide_connexion' and p.wa_id = a.wa_id
                         and p.cle <> $5::text || a.tenant_id::text) as deja_aide
         from aides_connexion a
         join tenants t on t.id = a.tenant_id
         join lateral (select at from audit_log
                        where tenant_id = a.tenant_id and action = 'numero.fenetre_ouverte' order by at desc limit 1) o on true
         left join lateral (select action, detail->>'ecran' as ecran, agent_utilisateur as agent from audit_log
                             where tenant_id = a.tenant_id and action = any($2::text[]) order by at desc limit 1) e on true
        where a.etat = 'attente' and a.wa_id is not null and a.tenant_id <> $1::uuid
          and greatest(o.at, a.laisse_le) <= now() - make_interval(secs => $3::double precision / 1000)
        order by depuis
        limit $4`,
      [espaceAide, [...ETAPES_FENETRE], apresMs, 50, cleAide('')],
    );
    return r.rows.map((l) => ({
      tenantId: l.tenant_id, espace: l.espace, waId: l.wa_id, langue: l.langue, depuis: l.depuis, etape: l.etape, ecran: l.ecran,
      agent: l.agent, dejaEnFile: l.deja_en_file, dejaAide: l.deja_aide,
    }));
  }

  async issues(espaceAide: string): Promise<Array<{ tenantId: string; partie: boolean; issue: string }>> {
    const r = await this.pool.query<{ tenant_id: string; statut: string; issue: string | null }>(
      `select a.tenant_id, p.statut, p.issue
         from aides_connexion a
         join application_premiers_messages p on p.tenant_id = $1::uuid and p.cle = $2::text || a.tenant_id::text
        where (a.etat = 'en_file' and p.statut in ('envoye', 'abandonne'))
           or (a.etat = 'envoyee' and a.motif is null and p.statut = 'abandonne')`,
      [espaceAide, cleAide('')],
    );
    return r.rows.map((l) => ({ tenantId: l.tenant_id, partie: l.statut === 'envoye', issue: l.issue ?? 'abandonne' }));
  }

  async marquer(tenantId: string, etat: EtatAide, motif: string | null): Promise<void> {
    await this.pool.query('update aides_connexion set etat = $2, motif = $3, traite_le = now() where tenant_id = $1', [tenantId, etat, motif]);
  }

  async comptees(espaceAide: string, ms: number): Promise<number> {
    const r = await this.pool.query<{ n: number }>(
      `select count(*)::int as n from application_premiers_messages
        where tenant_id = $1 and origine = 'aide_connexion' and cree_le > now() - make_interval(secs => $2::double precision / 1000)`,
      [espaceAide, ms],
    );
    return r.rows[0]?.n ?? 0;
  }

  async effacerNumeros(jours: number): Promise<number> {
    // Une ligne encore en attente (aucune fenêtre ouverte depuis) s'efface entière : sans numéro, elle ferait taire l'e-mail pour rien.
    const attente = await this.pool.query(
      `delete from aides_connexion where etat = 'attente' and laisse_le < now() - make_interval(days => $1)`, [jours],
    );
    const r = await this.pool.query(
      `update aides_connexion set wa_id = null where wa_id is not null and laisse_le < now() - make_interval(days => $1)`, [jours],
    );
    return (attente.rowCount ?? 0) + (r.rowCount ?? 0);
  }
}
