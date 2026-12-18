import type { Pool } from 'pg';
import type { ContexteDuClic } from './bouton-apres-parcours';

/**
 * Ce que la relance d'un ancien bouton lit en base (`./bouton-apres-parcours.ts`), en UNE requête : le bloc qui a envoyé
 * le message cité par le clic, à CE contact, et quand ; le modèle parti avec ce message, s'il vient d'un scénario ; un
 * parcours du contact en cours ; un parcours d'événement de ce scénario pour ce contact ; ce bouton de ce bloc déjà pris
 * par ce contact depuis moins de `doubleAppuiMs` (le double appui).
 *
 * 🔴 CHAQUE SOUS-REQUÊTE SUIT UN INDEX EXISTANT, son prédicat repris mot pour mot (un index partiel est un contrat avec
 * une requête) : `idx_wf_node_events_message` (0063, `meta_message_id is not null`, prouvé par l'égalité),
 * `conversation_messages_wamid_uidx` (0009, même règle), `workflow_runs_actif_idx` (0115, `status in ('waiting',
 * 'sleeping')`), `workflow_runs_evenement_idx` (0300, `evenement is not null`), et pour le double appui
 * `idx_wf_node_events_rapport` (0063, `tenant_id, workflow_id, at`). Chaque table est filtrée par l'espace.
 */
export class PgBoutonApresParcours {
  constructor(private readonly pool: Pool) {}

  async contexteDuClic(
    tenantId: string, waId: string, messageCite: string, bouton: string, doubleAppuiMs: number,
  ): Promise<ContexteDuClic | null> {
    const res = await this.pool.query<{
      workflow_id: string; node_id: string; envoye_le: Date; modele: string | null; parcours_en_cours: boolean; scenario_d_evenement: boolean;
      pris_recemment: boolean;
    }>(
      `select e.workflow_id, e.node_id, e.at as envoye_le,
              (select m.template_name
                 from conversation_messages m
                 join conversations c on c.id = m.conversation_id
                where m.meta_message_id = $3 and m.direction = 'out' and m.origin = 'scenario'
                  and c.tenant_id = $1 and c.wa_id = $2) as modele,
              exists (select 1 from workflow_runs r
                       where r.tenant_id = $1 and r.wa_id = $2 and r.status in ('waiting', 'sleeping')) as parcours_en_cours,
              exists (select 1 from workflow_runs r
                       where r.tenant_id = $1 and r.wa_id = $2 and r.evenement is not null
                         and r.workflow_id = e.workflow_id) as scenario_d_evenement,
              exists (select 1 from workflow_node_events d
                       where d.tenant_id = $1 and d.workflow_id = e.workflow_id
                         and d.at > now() - make_interval(secs => $5::double precision)
                         and d.node_id = e.node_id and d.wa_id = $2 and d.kind = 'reply_button' and d.handle = $4) as pris_recemment
         from workflow_node_events e
        where e.meta_message_id = $3 and e.tenant_id = $1 and e.wa_id = $2 and e.kind = 'sent'
        order by e.at desc
        limit 1`,
      [tenantId, waId, messageCite, bouton, doubleAppuiMs / 1000],
    );
    const l = res.rows[0];
    if (!l) return null;
    return {
      workflowId: l.workflow_id, nodeId: l.node_id, envoyeLe: l.envoye_le, modele: l.modele,
      parcoursEnCours: l.parcours_en_cours, scenarioDEvenement: l.scenario_d_evenement, prisRecemment: l.pris_recemment,
    };
  }
}
