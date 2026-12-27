import { randomBytes } from 'node:crypto';
import type { Pool } from 'pg';
import { sha256Hex } from '../lib/signature';
import { LIMITE_ADRESSES_SANS_SUITE, type VueAdressesSansSuite } from '../../web/lib/partage/inscription';
import type { Langue } from '../../web/lib/partage/langues';

/**
 * LES ADRESSES LAISSÉES À L'INSCRIPTION SANS SUITE (plan docs/superpowers/plans/2026-12-23-relance-des-inscriptions.md) :
 * les garder, les relancer, les montrer dans `/ops`, les effacer. Même table que les demandes (`inscriptions_attente`) : une
 * relance est une ligne de plus, copiée de la dernière demande avec un lien neuf, donc le clic, qui efface toutes les
 * lignes de l'adresse (`PgUserStore.confirmerInscription`), arrête aussi les relances.
 */

/** Le délai de chaque relance après la dernière demande de la personne. Leur nombre est aussi celui du CHECK de 0378. */
export const DELAIS_RELANCE_MS: readonly [number, number] = [3 * 3_600_000, 3 * 24 * 3_600_000];
/** Entre deux relances de la même adresse, même quand la première est partie en retard. */
const ECART_RELANCES_MS = 48 * 3_600_000;
/** Au-delà, « votre espace vous attend » n'a plus de sens (un arrêt du worker, un plafond du jour longtemps plein). */
const DEMANDE_PERIMEE_MS = 10 * 24 * 3_600_000;
/** Au plus par passe : Resend ne prend que quelques e-mails par seconde. */
const PAR_PASSE = 5;

/** La durée que notre politique de confidentialité annonce pour un prospect. */
export const RETENTION_INSCRIPTIONS_ANS = 3;
/** La vie des cookies `_fbc` et `_fbp` (`web/public/mesure.js`) : au-delà, ces identifiants ne relient plus rien. */
const RETENTION_IDENTIFIANTS_PUB_JOURS = 90;
const PAQUET_PURGE = 500;

/**
 * 🔴 L'adresse a-t-elle déjà un compte, par n'importe quelle porte (Google ne passe pas par ces demandes) ? La même règle
 * que le clic sur le lien (`AdresseDejaConnue`) : une identité née d'une invitation jamais acceptée n'en est pas un.
 */
const aUnCompte = (adresse: string): string => `exists (
  select 1 from identities i where lower(i.email) = ${adresse}
     and (i.password_hash is not null or exists (select 1 from users u where u.identity_id = i.id and not u.invitation_en_attente)))`;

export interface RelanceReservee {
  id: string;
  /** Le jeton du lien neuf, en clair : la base n'en garde que le sha256. */
  jeton: string;
  email: string;
  langue: Langue;
}

export class PgInscriptionsSansSuite {
  constructor(private readonly pool: Pool) {}

  /** Les relances dues, les plus anciennes d'abord, sous le plafond des dernières vingt-quatre heures. */
  async aRelancer(parJour: number): Promise<Array<{ demandeId: string; relance: 1 | 2 }>> {
    const r = await this.pool.query<{ id: string; relance: 1 | 2 }>(
      `select d.id, a.faites + 1 as relance
         from (select lower(email) as adresse,
                      max(cree_le) filter (where relance is null) as demandee_le,
                      count(*) filter (where relance is not null)::int as faites,
                      max(cree_le) filter (where relance is not null) as relancee_le
                 from inscriptions_attente group by 1) a
         join lateral (select id from inscriptions_attente
                        where lower(email) = a.adresse and relance is null order by cree_le desc limit 1) d on true
        where a.faites < 2
          and a.demandee_le > now() - make_interval(secs => $1::double precision / 1000)
          and a.demandee_le <= now() - make_interval(secs => (case a.faites when 0 then $2::double precision else $3::double precision end) / 1000)
          and (a.relancee_le is null or a.relancee_le <= now() - make_interval(secs => $4::double precision / 1000))
          and not ${aUnCompte('a.adresse')}
        order by a.demandee_le
        limit greatest(0, least($5::int, $6::int - (
          select count(*)::int from inscriptions_attente where relance is not null and cree_le > now() - interval '24 hours')))`,
      [DEMANDE_PERIMEE_MS, DELAIS_RELANCE_MS[0], DELAIS_RELANCE_MS[1], ECART_RELANCES_MS, PAR_PASSE, parJour],
    );
    return r.rows.map((l) => ({ demandeId: l.id, relance: l.relance }));
  }

  /**
   * Réserve la relance, avec son lien neuf : l'index unique de 0378 arrête la seconde. `null` : déjà réservée, ou la demande
   * n'est plus là (la personne vient de cliquer). « Venue d'une application » ne se recopie pas : l'onglet de connexion
   * qui attendait ce jour-là est fermé depuis, le lien mène au démarrage habituel.
   */
  async reserver(demandeId: string, relance: 1 | 2, dureeLienMs: number): Promise<RelanceReservee | null> {
    const jeton = randomBytes(32).toString('base64url');
    const r = await this.pool.query<{ id: string; email: string; langue: Langue }>(
      `insert into inscriptions_attente (jeton_hash, email, langue, offre_pro, offre_agence, offre_solo, application, pub_fbc, pub_fbp, provenance, expire_le, relance)
       select $2::text, email, langue, offre_pro, offre_agence, offre_solo, false, pub_fbc, pub_fbp, provenance,
              now() + make_interval(secs => $3::double precision / 1000), $4::smallint
         from inscriptions_attente where id = $1
       on conflict (lower(email), relance) where relance is not null do nothing
       returning id, email, langue`,
      [demandeId, sha256Hex(jeton), dureeLienMs, relance],
    );
    const l = r.rows[0];
    return l === undefined ? null : { ...l, jeton };
  }

  /** Rend la réservation d'une relance que Resend a refusée : la passe suivante la reprend. */
  async liberer(id: string): Promise<void> {
    await this.pool.query('delete from inscriptions_attente where id = $1 and relance is not null', [id]);
  }

  /** « Ne plus recevoir ces e-mails » : toutes les lignes de l'adresse de cette demande s'effacent. Rejouable. */
  async oublierParDemande(demandeId: string): Promise<void> {
    await this.pool.query(
      `delete from inscriptions_attente where lower(email) = (select lower(email) from inscriptions_attente where id = $1)`,
      [demandeId],
    );
  }

  /** Un rebond ou une plainte : cette adresse ne reçoit plus rien, elle s'efface. */
  async oublierAdresse(email: string): Promise<void> {
    await this.pool.query('delete from inscriptions_attente where lower(email) = lower($1)', [email]);
  }

  /** `/ops` : une ligne par adresse sans compte, à sa dernière demande, la plus récente d'abord. */
  async lister(): Promise<VueAdressesSansSuite> {
    const r = await this.pool.query<{
      email: string; demandee_le: Date; langue: string; offre_pro: boolean; offre_agence: boolean; offre_solo: boolean; application: boolean; provenance: string | null; relances: string[];
    }>(
      `select d.email, d.demandee_le, d.langue, d.offre_pro, d.offre_agence, d.offre_solo, d.application, d.provenance, r.relances
         from (select distinct on (lower(email)) lower(email) as adresse, email, cree_le as demandee_le, langue, offre_pro, offre_agence, offre_solo, application, provenance
                 from inscriptions_attente where relance is null order by lower(email), cree_le desc) d
        cross join lateral (select coalesce(json_agg(x.cree_le order by x.relance), '[]'::json) as relances
                              from inscriptions_attente x where lower(x.email) = d.adresse and x.relance is not null) r
        where not ${aUnCompte('d.adresse')}
        order by d.demandee_le desc
        limit $1`,
      [LIMITE_ADRESSES_SANS_SUITE + 1],
    );
    return {
      tronquee: r.rows.length > LIMITE_ADRESSES_SANS_SUITE,
      adresses: r.rows.slice(0, LIMITE_ADRESSES_SANS_SUITE).map((l) => ({
        email: l.email, demandeeLe: l.demandee_le.toISOString(), langue: l.langue, offrePro: l.offre_pro, offreAgence: l.offre_agence, offreSolo: l.offre_solo,
        application: l.application, provenance: l.provenance, relances: l.relances.map((d) => new Date(d).toISOString()),
      })),
    };
  }

  /**
   * La rétention (worker), par paquets bornés : au-delà de la durée annoncée, ou dès que l'adresse a un compte. 🔴 Un lien
   * encore valable reste dans ce second cas : son clic répond « cette adresse a déjà un compte », pas « lien mort ».
   */
  async purger(): Promise<number> {
    await this.pool.query(
      `update inscriptions_attente set pub_fbc = null, pub_fbp = null
        where cree_le <= now() - make_interval(days => $1::int) and (pub_fbc is not null or pub_fbp is not null)`,
      [RETENTION_IDENTIFIANTS_PUB_JOURS],
    );
    let total = 0;
    for (;;) {
      const n = (await this.pool.query(
        `delete from inscriptions_attente where id in (
           select a.id from inscriptions_attente a
            where a.expire_le <= now()
              and (a.cree_le <= now() - make_interval(years => $1::int) or ${aUnCompte('lower(a.email)')})
            limit $2)`,
        [RETENTION_INSCRIPTIONS_ANS, PAQUET_PURGE],
      )).rowCount ?? 0;
      total += n;
      if (n < PAQUET_PURGE) return total;
    }
  }
}
