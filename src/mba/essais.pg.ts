import type { Pool } from 'pg';
import type { EssaiMba, EssaiMbaAEcrire, EssaisMbaStore } from './essais';

interface Ligne {
  id: string;
  conversation_id: string | null;
  message: string;
  reponse: string | null;
  raison_passage: string | null;
  raison_sans_reponse: string | null;
  created_at: Date;
}

/** Les essais de l'onglet « Tester » de l'agent de Meta, en base (`mba_test_runs`, migration 0340). */
export class PgEssaisMbaStore implements EssaisMbaStore {
  constructor(private readonly pool: Pool) {}

  /** Lève en cas d'échec : c'est la route qui protège la réponse, et avaler ici priverait son journal de la cause. */
  async ecrire(tenantId: string, phoneNumberId: string, essai: EssaiMbaAEcrire): Promise<void> {
    await this.pool.query(
      `insert into mba_test_runs
              (tenant_id, phone_number_id, conversation_id, message, reponse, raison_passage, raison_sans_reponse)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [tenantId, phoneNumberId, essai.conversationId, essai.message, essai.reponse, essai.raisonPassage, essai.raisonSansReponse],
    );
  }

  /** 🔴 L'espace ET le numéro : la route a vérifié que le numéro est à l'espace, la requête ne lit que cet espace. */
  async lister(tenantId: string, phoneNumberId: string, limite: number): Promise<EssaiMba[]> {
    const { rows } = await this.pool.query<Ligne>(
      `select id, conversation_id, message, reponse, raison_passage, raison_sans_reponse, created_at
         from mba_test_runs
        where tenant_id = $1 and phone_number_id = $2
        order by created_at desc
        limit $3`,
      [tenantId, phoneNumberId, Math.max(1, Math.min(100, Math.floor(limite)))],
    );
    return rows.map((r) => ({
      id: r.id,
      conversationId: r.conversation_id,
      message: r.message,
      reponse: r.reponse,
      raisonPassage: r.raison_passage,
      raisonSansReponse: r.raison_sans_reponse,
      createdAt: r.created_at.toISOString(),
    }));
  }

  /** Sans plafond par passage, comme `PgTestRunStore.purger` : une ligne par message d'essai n'en fait jamais assez. */
  async purger(jours: number): Promise<number> {
    const res = await this.pool.query(
      'delete from mba_test_runs where created_at < now() - make_interval(days => $1)',
      [Math.max(1, Math.floor(jours))],
    );
    return res.rowCount ?? 0;
  }
}
