import { getCountryCallingCode } from 'libphonenumber-js';
import type { CountryCode } from 'libphonenumber-js';
import type { Pool } from 'pg';
import { DOMAINE_INTERNE } from '../../web/lib/partage/activation';
import { paysDuNumero } from '../crm/phone';

/** Un pays allumé sur le globe de la vitrine : son code ISO et son indicatif, sans le « + ». */
export interface PaysAllume {
  iso: string;
  indicatif: string;
}

/**
 * 🔴 Ce que la vitrine publie : des pays, jamais un nombre, une date, un numéro ni un espace (décision de Julien, 2026-12-25).
 * Qui la relit chaque minute voit quand un pays s'allume ou s'éteint : c'est le « en direct » demandé, et rien de plus.
 */
export interface PaysDesClients {
  pays: PaysAllume[];
  /** Le pays du dernier numéro relié, `null` sans aucun pays. */
  dernier: string | null;
}

/**
 * Les pays, depuis les numéros du plus récent au plus ancien. Un numéro sans pays reconnu n'allume rien : `paysDuNumero`
 * ne devine jamais un pays sur l'indicatif seul, que plusieurs pays partagent.
 */
export function paysDepuisNumeros(numeros: readonly (string | null)[]): PaysDesClients {
  const vus = [...new Set(numeros.map(paysDuNumero).filter((p) => p !== null))];
  const pays = vus
    .map((iso) => ({ iso, indicatif: String(getCountryCallingCode(iso as CountryCode)) }))
    // L'ordre de l'annuaire, pas celui des arrivées, qui en dirait plus que `dernier`.
    .sort((a, b) => a.indicatif.localeCompare(b.indicatif) || a.iso.localeCompare(b.iso));
  return { pays, dernier: vus[0] ?? null };
}

/**
 * Les numéros reliés des clients. Un espace compte dès qu'un de ses membres actifs n'est pas des nôtres : l'équipe est
 * aussi membre d'espaces de clients. Un numéro que nous fournissons porte NOTRE indicatif, il ne dit rien du client.
 */
const SQL_NUMEROS = `
  select p.display_phone_number as numero
    from phone_numbers p
   where p.delie_le is null
     and exists (select 1 from users u
                  where u.tenant_id = p.tenant_id and u.disabled_at is null and not u.invitation_en_attente
                    and lower(u.email) not like $1)
     and not exists (select 1 from numeros_fournis f
                      where f.numero = regexp_replace(coalesce(p.display_phone_number, ''), '[^0-9]', '', 'g'))
   order by p.created_at desc, p.id`;

export class PgPaysDesClients {
  constructor(private readonly pool: Pool) {}

  async lire(): Promise<PaysDesClients> {
    const { rows } = await this.pool.query<{ numero: string | null }>(SQL_NUMEROS, [`%${DOMAINE_INTERNE}`]);
    return paysDepuisNumeros(rows.map((r) => r.numero));
  }
}
