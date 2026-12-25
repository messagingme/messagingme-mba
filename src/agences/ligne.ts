import { journaliser } from '../lib/journal';

/**
 * LA LIGNE DE CRÉDIT QU'UNE AGENCE PAIE POUR UN CLIENT (0386) : une PLACE, celle du numéro de ce client `t`, tant que `g`, son agence,
 * n'est pas suspendue, qu'il est en Pro et que le crédit de l'agence paie l'un et l'autre (0389). Arrêtée, elle court jusqu'à la fin du
 * mois payé. La fenêtre de connexion, la garde des envois et la passe qui arrête ou relance la ligne lisent cette condition, et aucune autre.
 */
export const LIGNE_PAYEE_SQL = (t: string, g: string): string =>
  `(${g}.suspendue_le is null and ${t}.formule_agence = 'pro' and not ${t}.agence_sans_credit and not ${t}.agence_ligne_sans_credit
    and coalesce(${t}.agence_ligne_jusqu_au > now(), false))`;

/**
 * Le numéro du client `t` passe-t-il PAR sa ligne ? C'est ce qui la rend due : prise sans numéro, ou à côté d'un numéro connecté avec la
 * carte du client, elle ne sert à rien et ne coûte rien.
 */
export const LIGNE_SERVIE_SQL = (t: string): string =>
  `exists (select 1 from lignes_credit_whatsapp l where l.tenant_id = ${t}.id and l.retiree_le is null)`;

/** Un passage : chaque client dont les lignes ne suivent plus ce que son agence paie. L'échec de l'un n'arrête pas les autres, il repasse. */
export async function alignerLesLignes(d: {
  lister(max: number): Promise<ReadonlyArray<{ tenantId: string; payee: boolean }>>;
  arreter(tenantId: string): Promise<unknown>;
  relancer(tenantId: string): Promise<unknown>;
}): Promise<void> {
  for (const { tenantId, payee } of await d.lister(100)) {
    try {
      await (payee ? d.relancer(tenantId) : d.arreter(tenantId));
      journaliser('info', payee ? 'ligne_agence_relancee' : 'ligne_agence_arretee', { tenantId });
    } catch (err) {
      journaliser('error', 'ligne_agence_impossible', { tenantId, payee, err });
    }
  }
}
