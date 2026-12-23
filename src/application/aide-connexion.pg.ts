import type { Pool } from 'pg';
import { ECHECS_DITS, ETAPES_FENETRE } from '../../web/lib/partage/parcours-connexion';
import { matchWaIdPredicat } from '../crm/contact-store.pg';
import { formesDuNumero } from '../mba/liste';
import { cleAide, TAG_AIDE, type AideEchue, type AidesConnexion, type EtatAide, type LangueAide, type SuiviAide } from './aide-connexion';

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

  async echues(espaceAide: string, echecMs: number, ouverteMs: number): Promise<AideEchue[]> {
    // La dernière ÉTAPE dit l'heure, le délai et où la personne en est ; la dernière OUVERTURE, son chemin. Sans ouverture,
    // aucune aide : elle n'a pas commencé. `greatest` : un numéro laissé après elle attend aussi son délai.
    // 🔴 Le délai court demande un échec de la connexion EN COURS : dit par l'appareil de la dernière ouverture (un ancien
    // onglet d'ordinateur se ferme pendant qu'elle réussit au téléphone), et pas la veille du numéro laissé (elle s'y remet).
    const r = await this.pool.query<{
      tenant_id: string; espace: string; wa_id: string; langue: LangueAide; depuis: Date; etape: string | null; ecran: string | null;
      agent: string | null; coexistence: boolean; deja_en_file: boolean; deja_aide: boolean;
    }>(
      `select a.tenant_id, t.name as espace, a.wa_id, a.langue, greatest(e.at, a.laisse_le) as depuis,
              e.action as etape, e.ecran, e.agent, coalesce(o.coexistence, false) as coexistence,
              exists (select 1 from application_premiers_messages p
                       where p.tenant_id = $1::uuid and p.cle = $5::text || a.tenant_id::text) as deja_en_file,
              exists (select 1 from application_premiers_messages p
                       where p.tenant_id = $1::uuid and p.origine = 'aide_connexion' and p.wa_id = a.wa_id
                         and p.cle <> $5::text || a.tenant_id::text) as deja_aide
         from aides_connexion a
         join tenants t on t.id = a.tenant_id
         join lateral (select detail->>'coexistence' = 'true' as coexistence, agent_utilisateur as agent from audit_log
                        where tenant_id = a.tenant_id and action = 'numero.fenetre_ouverte' order by at desc limit 1) o on true
         join lateral (select action, at, detail->>'ecran' as ecran, agent_utilisateur as agent from audit_log
                             where tenant_id = a.tenant_id and action = any($2::text[]) order by at desc limit 1) e on true
        where a.etat = 'attente' and a.wa_id is not null and a.tenant_id <> $1::uuid
          and greatest(e.at, a.laisse_le) <= now() - make_interval(secs => case
                when e.action = any($6::text[]) and coalesce(e.agent, o.agent) is not distinct from o.agent
                 and e.at >= a.laisse_le - interval '30 minutes' then $3::double precision
                else $7::double precision end / 1000)
        order by depuis
        limit $4`,
      [espaceAide, [...ETAPES_FENETRE], echecMs, 50, cleAide(''), [...ECHECS_DITS], ouverteMs],
    );
    return r.rows.map((l) => ({
      tenantId: l.tenant_id, espace: l.espace, waId: l.wa_id, langue: l.langue, depuis: l.depuis, etape: l.etape, ecran: l.ecran,
      agent: l.agent, coexistence: l.coexistence, dejaEnFile: l.deja_en_file, dejaAide: l.deja_aide,
    }));
  }

  async suivi(espaceAide: string, waId: string): Promise<SuiviAide | null> {
    // Le tag de la fiche dit qu'on lui a écrit, et reste ; la file des premiers messages dit pour quel espace, trente jours.
    // 🔴 Sous toutes les formes du numéro : WhatsApp normalise un mobile brésilien ou mexicain, sa réponse n'arrive pas sous
    // le numéro qu'il nous a laissé, et l'agent se tairait devant quelqu'un que nous aidons.
    const r = await this.pool.query<{ reference: string | null; etape: string | null; ecran: string | null; code: string | null; at: Date | null }>(
      `select p.reference, e.action as etape, e.ecran, e.code, e.at
         from (select 1 from contacts c
                where c.tenant_id = $1::uuid and c.deleted_at is null and c.tags @> array[$3::text]
                  and exists (select 1 from unnest($2::text[]) f where ${matchWaIdPredicat('c.', 'f')}) limit 1) c
         left join lateral (select reference from application_premiers_messages
                             where tenant_id = $1::uuid and wa_id = any($2::text[]) and origine = 'aide_connexion' order by cree_le desc limit 1) p on true
         left join lateral (select action, detail->>'ecran' as ecran, detail->>'code' as code, at from audit_log
                             where tenant_id = p.reference::uuid and action = any($4::text[]) order by at desc limit 1) e on true`,
      [espaceAide, formesDuNumero(waId), TAG_AIDE, [...ETAPES_FENETRE]],
    );
    const l = r.rows[0];
    return l === undefined ? null : { tenantId: l.reference, etape: l.etape, ecran: l.ecran, code: l.code, at: l.at };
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
