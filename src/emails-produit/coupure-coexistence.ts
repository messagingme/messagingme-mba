import type { Pool } from 'pg';
import type { CoupureMarquee } from '../account/numero-delie.pg';
import { journaliser } from '../lib/journal';
import type { CleEmail } from './catalogue';
import type { EmetteurEmails, IssueEmission } from './emission';

/**
 * L'E-MAIL D'UNE COEXISTENCE COUPÉE PAR META, ET QUAND IL PART (décision de Julien du 2026-12-28). `PARTNER_REMOVED` prévient
 * tout de suite (`src/webhooks/coupures-coexistence.ts`). Un compte parti (`ACCOUNT_OFFBOARDED`) revient souvent de lui-même en
 * quelques minutes : sa coupure ne se dit que si elle tient encore trente minutes après, et c'est le balayage d'ici qui la dit.
 * Aucune file : une reconnexion efface `phone_numbers.coexistence_coupee_le`, et le balayage ne voit plus rien.
 */
const CLE = 'coexistence_coupee' satisfies CleEmail;

/** L'âge à partir duquel une coupure que personne n'a encore dite se dit. */
export const COUPURE_DITE_APRES_MS = 30 * 60_000;
/** Au-delà, elle ne se dit plus par e-mail : l'Accueil et « Connecter WhatsApp » la montrent tant qu'elle dure. */
export const COUPURE_PERIMEE_MS = 24 * 60 * 60_000;

/** Ce que l'e-mail dit d'une coupure. */
export type CoupureADire = Pick<CoupureMarquee, 'phoneNumberId' | 'numero' | 'coupeeLe'>;

export interface AvisDeCoupure {
  emettre: EmetteurEmails['emettre'];
  /** La page « Connecter WhatsApp » de la console. */
  pageNumero: string;
}

/**
 * L'e-mail d'une coupure, le même tout de suite et trente minutes après. L'instant de la PREMIÈRE livraison, gardé aux
 * suivantes, fait l'occasion : une personne ne le reçoit qu'une fois par coupure. Sans raison de Meta, `INCONNUE`.
 */
export function direLaCoupure(d: AvisDeCoupure, tenantId: string, coupure: CoupureADire, raison: string | null): Promise<IssueEmission> {
  return d.emettre({
    cle: CLE, tenantId, a: 'admins',
    occasion: `coupure:${coupure.phoneNumberId}:${coupure.coupeeLe.toISOString()}`,
    valeurs: { numero: coupure.numero, cause: raison ?? 'INCONNUE', lien_numero: d.pageNumero },
  });
}

/** Une coupure encore en place, que personne n'a dite. */
export interface CoupureEnPlace extends CoupureADire {
  tenantId: string;
  raison: string | null;
}

/** La lecture du balayage. Elle parcourt tous les espaces, comme tout balayage du worker : l'espace rendu est celui de la ligne. */
export class PgCoupuresADire {
  constructor(private readonly pool: Pool) {}

  /**
   * Les coupures en place depuis plus de `apresMs` et moins de `perimeeMs`, dont l'e-mail n'existe pas encore.
   *
   * 🔴 « N'existe pas » se lit par la date, pour l'ESPACE : un e-mail né depuis la coupure la dit déjà. L'occasion ne suffit pas,
   * elle se réserve par personne : un administrateur qui se connecte dans la journée recevrait à son tour l'e-mail d'une coupure
   * déjà dite. Et sans cette condition, chaque passe réémettrait. Celui d'une coupure précédente est né avant : il ne tait rien.
   * Jamais un espace verrouillé, ni celui d'un marchand (0367) : pour lui, aucun e-mail du produit ne se réserve (`reserver`).
   */
  async aDire(apresMs: number, perimeeMs: number): Promise<CoupureEnPlace[]> {
    const r = await this.pool.query<{ tenant_id: string; id: string; numero: string; coupee_le: Date; raison: string | null }>(
      `select p.tenant_id, p.id, coalesce(p.display_phone_number, '') as numero, p.coexistence_coupee_le as coupee_le,
              p.coexistence_coupure_raison as raison
         from phone_numbers p
         join tenants t on t.id = p.tenant_id and t.status <> 'locked' and t.agence_id is null
        where p.coexistence
          and p.coexistence_coupee_le <= now() - make_interval(secs => $1::double precision / 1000)
          and p.coexistence_coupee_le > now() - make_interval(secs => $2::double precision / 1000)
          and not exists (select 1 from emails_produit_envois e
                           where e.tenant_id = p.tenant_id and e.cle = $3 and e.cree_le >= p.coexistence_coupee_le)
        order by p.coexistence_coupee_le`,
      [apresMs, perimeeMs, CLE],
    );
    return r.rows.map((l) => ({ tenantId: l.tenant_id, phoneNumberId: l.id, numero: l.numero, coupeeLe: l.coupee_le, raison: l.raison }));
  }
}

export interface DepsBalayageCoupures extends AvisDeCoupure {
  coupures: Pick<PgCoupuresADire, 'aDire'>;
  /** Les administrateurs à prévenir (`PgEmailsProduitStore.adminsConnectes`). */
  adminsConnectes(tenantId: string): Promise<string[]>;
}

/** La passe. Un espace en échec n'arrête pas les autres : la suivante le reprend. Rend le nombre de coupures dites. */
export async function balayerCoupures(d: DepsBalayageCoupures): Promise<number> {
  let n = 0;
  for (const c of await d.coupures.aDire(COUPURE_DITE_APRES_MS, COUPURE_PERIMEE_MS)) {
    try {
      // Personne à prévenir : rien ne serait réservé, et l'émission le journaliserait à chaque minute de la journée.
      if ((await d.adminsConnectes(c.tenantId)).length === 0) continue;
      if ((await direLaCoupure(d, c.tenantId, c, c.raison)).reserves > 0) n += 1;
    } catch (err) {
      journaliser('error', 'coexistence_coupee_email_impossible', { tenantId: c.tenantId, err });
    }
  }
  return n;
}
