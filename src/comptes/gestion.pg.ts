import type { Pool, PoolClient } from 'pg';
import type { ApercuDeRattachement, CompteLu, OffreDuCompte, RefusDeDetachement, RefusDeRattachement } from '../../web/lib/partage/comptes';
import { ficheActive } from '../crm/contact-store.pg';
import { enTransaction } from '../db/transaction';
import { ABONNE, EN_AGENCE } from '../offres/devise.pg';
import { PERSONNES_COMPTEES_SQL } from '../offres/membres';
import type { OffreEspace } from '../offres/offre.pg';
import { alignerEquipeDuCompte, verrouillerLeCompte } from './equipe.pg';
import { AJOUTE_AU_COMPTE_SQL, ESPACES_COMPTES_SQL, ESPACES_DU_COMPTE_SQL, ESPACES_SERVIS_SQL, NUMEROS_DE_L_OFFRE_SQL, ORDRE_D_AJOUT_SQL } from './sql';

export type { ApercuDeRattachement, CompteLu, RefusDeRattachement };

export type IssueDeRattachement = { refus: RefusDeRattachement } | { refus: null; apercu: ApercuDeRattachement };

interface LigneEspace {
  id: string; name: string; compte_id: string | null; principal: boolean; en_agence: boolean; abonne: boolean; essai: boolean; offre: string;
}

/**
 * RÉUNIR DEUX ESPACES SOUS UN COMPTE, ET LES SÉPARER (spec du 2026-12-29, « Réunir des comptes déjà séparés » ; lot 2,
 * livraison C). Le geste est celui de l'exploitation (`src/http/ops-comptes.ts`) : le premier numéro garde sa formule,
 * l'espace rattaché la prend, l'équipe du premier numéro y entre, et les limites se comptent ensemble.
 *
 * 🔴 L'APERÇU JOUE LE VRAI RATTACHEMENT, puis l'annule : ce qu'il annonce est compté par les fragments du compte
 * (`src/comptes/sql.ts`) sur l'état que le geste laisserait. Une seconde définition finirait par mentir avant la
 * confirmation.
 * 🔴 CHAQUE REFUS SE LIT AVANT LA PREMIÈRE ÉCRITURE, sous le verrou du compte puis celui des deux lignes : un geste refusé
 * n'a donc rien à défaire, et `rattacher` peut valider ce que la lecture rend.
 * 🔴 L'offre du principal se lit AVANT la transaction : sous le verrou du compte, rien ne passe par le pool
 * (`verrouillerLeCompte`).
 */
export class PgGestionDesComptes {
  constructor(private readonly pool: Pool, private readonly offres: { offreDe(tenantId: string): Promise<OffreEspace> }) {}

  /** Ce que le compte deviendrait, ou pourquoi le rattachement est refusé. N'écrit rien. */
  async apercu(principalId: string, espaceId: string): Promise<IssueDeRattachement> {
    const offre = await this.offres.offreDe(principalId);
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      return await this.jouer(client, principalId, espaceId, offre);
    } finally {
      // Une annulation qui échoue laisse la connexion dans un état inconnu : elle est détruite, jamais rendue au pool.
      const rate = await client.query('rollback').then(() => undefined, (err: Error) => err);
      client.release(rate);
    }
  }

  /** Rattache l'espace au compte du principal. Rend ce que le compte est devenu. */
  async rattacher(principalId: string, espaceId: string): Promise<IssueDeRattachement> {
    const offre = await this.offres.offreDe(principalId);
    return enTransaction(this.pool, (client) => this.jouer(client, principalId, espaceId, offre));
  }

  private async jouer(client: PoolClient, principalId: string, espaceId: string, offre: OffreEspace): Promise<IssueDeRattachement> {
    await verrouillerLeCompte(client, principalId);
    // Les deux lignes, verrouillées dans l'ordre de leurs identifiants : deux gestes croisés ne s'attendent jamais l'un l'autre.
    await client.query('select 1 from tenants where id = any($1::uuid[]) order by id for no key update', [[principalId, espaceId]]);
    // 🔴 Les faits se lisent APRÈS les verrous, dans une requête à part : dans celle qui verrouille, un `exists` garderait
    // l'instantané d'avant l'attente, et deux gestes croisés feraient un compte à deux étages ou une agence dans un compte.
    const { rows } = await client.query<LigneEspace>(
      `select t.id, t.name, t.compte_id, exists (select 1 from tenants v where ${AJOUTE_AU_COMPTE_SQL('v', 't.id')}) as principal,
              ${EN_AGENCE} as en_agence, ${ABONNE} as abonne, coalesce(t.essai_fin_le > now(), false) as essai,
              offre_propre_de_l_espace(t.id) as offre
         from tenants t where t.id = any($1::uuid[])`,
      [[principalId, espaceId]],
    );
    const p = rows.find((l) => l.id === principalId);
    const e = rows.find((l) => l.id === espaceId);
    if (!p || !e) return { refus: 'inconnu' };
    if (principalId === espaceId) return { refus: 'meme_espace' };
    if (p.compte_id !== null) return { refus: 'principal_ajoute' };
    if (e.compte_id !== null) return { refus: 'deja_ajoute' };
    if (e.principal) return { refus: 'deja_principal' };
    if (p.en_agence || e.en_agence) return { refus: 'agence' };
    if (e.abonne) return { refus: 'abonne' };
    if (e.essai) return { refus: 'essai' };
    // Ce qui garantit « détacher rend un espace en Free » : il n'a aucune formule à lui (Business ou Entreprise posés dans /ops).
    if (e.offre !== 'base') return { refus: 'formule_propre' };
    const max = offre.droits.limites.numeros;
    // En Business et en Entreprise, la limite de numéros ne gèle rien : elle bloque l'ajout (`NUMEROS_DE_L_OFFRE_SQL`).
    const sansGel = (await client.query<{ sans_gel: boolean; numeros: number }>(
      `select ${NUMEROS_DE_L_OFFRE_SQL('offre_de_l_espace($1::uuid)')} is null as sans_gel, cardinality(${ESPACES_DU_COMPTE_SQL('$1::uuid')})::int as numeros`,
      [principalId],
    )).rows[0]!;
    if (sansGel.sans_gel && max !== null && sansGel.numeros + 1 > max) return { refus: 'numeros_atteints' };

    await client.query('update tenants set compte_id = $1, compte_ajoute_le = now() where id = $2', [principalId, espaceId]);
    await alignerEquipeDuCompte(client, principalId);
    const n = (await client.query<{ numeros: number; servis: number; personnes: number; contacts: number }>(
      `select cardinality(${ESPACES_DU_COMPTE_SQL('$1::uuid')})::int as numeros,
              cardinality(${ESPACES_SERVIS_SQL('$1::uuid')})::int as servis,
              (select count(*) from ${PERSONNES_COMPTEES_SQL('$1::uuid')} pc)::int as personnes,
              (select count(*) from contacts x where x.tenant_id = any(${ESPACES_COMPTES_SQL('$1::uuid')}) and ${ficheActive('x')})::int as contacts`,
      [principalId],
    )).rows[0]!;
    const limites = offre.droits.limites;
    return {
      refus: null,
      apercu: {
        principal: { id: p.id, nom: p.name, offre: offre.offre },
        espace: { id: e.id, nom: e.name },
        numeros: { apres: n.numeros, max, geles: n.numeros - n.servis },
        personnes: { apres: n.personnes, max: limites.utilisateurs },
        contacts: { apres: n.contacts, max: limites.contacts },
      },
    };
  }

  /**
   * Détache un numéro ajouté : il redevient un espace seul, en Free (le rattachement a refusé toute formule propre). Rien
   * n'est effacé. Les accès que le compte y tenait sont désactivés et gardent leur marque (`TENU_PAR_LE_COMPTE_SQL` : elle ne
   * lie plus un espace seul, et le compte les reprendrait s'il revenait). La date reposée ouvre la grâce de sa
   * conservation (`surLePrincipal`, `src/inbox/retention.ts`), et ses seuils de contacts sont relâchés : redevenu seul et
   * plein, il doit recevoir de nouveau son e-mail de limite.
   */
  async detacher(principalId: string, espaceId: string): Promise<{ refus: RefusDeDetachement } | { refus: null }> {
    return enTransaction(this.pool, async (client) => {
      await verrouillerLeCompte(client, principalId);
      const e = (await client.query<{ compte_id: string | null }>('select compte_id from tenants where id = $1 for no key update', [espaceId])).rows[0];
      if (!e) return { refus: 'inconnu' } as const;
      if (e.compte_id !== principalId) return { refus: 'pas_ajoute' } as const;
      // 🔴 Le détachement désactive les accès venus du compte : s'il ne restait aucun administrateur propre à l'espace (une
      // personne du premier numéro a pu désactiver le sien), plus personne n'y entrerait, son numéro et ses données vivants.
      const admin = await client.query(
        `select 1 from users u where u.tenant_id = $1 and u.role = 'admin' and u.disabled_at is null
            and not u.invitation_en_attente and not u.membre_du_compte and not u.membre_agence limit 1`,
        [espaceId],
      );
      if ((admin.rowCount ?? 0) === 0) return { refus: 'sans_administrateur' } as const;
      await client.query('update tenants set compte_id = null, compte_ajoute_le = now() where id = $1', [espaceId]);
      await client.query('update users set disabled_at = now() where tenant_id = $1 and membre_du_compte and disabled_at is null', [espaceId]);
      await client.query('update emails_produit_seuils set atteint = false, maj_le = now() where tenant_id = $1 and atteint', [espaceId]);
      return { refus: null } as const;
    });
  }

  /** Les comptes à plusieurs numéros : le premier numéro, sa formule, sa limite, puis chaque numéro dans l'ordre de son ajout. */
  async tous(): Promise<CompteLu[]> {
    const { rows } = await this.pool.query<{ principal: string; nom_principal: string; offre: OffreDuCompte; max: number | null; id: string; nom: string; le: Date | null; servi: boolean }>(
      `select p.id as principal, p.name as nom_principal, offre_de_l_espace(p.id) as offre,
              ${NUMEROS_DE_L_OFFRE_SQL('offre_de_l_espace(p.id)')} as max,
              v.id, v.name as nom, case when v.id = p.id then null else v.compte_ajoute_le end as le,
              v.id = any(${ESPACES_SERVIS_SQL('p.id')}) as servi
         from tenants p
         join tenants v on v.id = p.id or ${AJOUTE_AU_COMPTE_SQL('v', 'p.id')}
        where p.compte_id is null and exists (select 1 from tenants a where ${AJOUTE_AU_COMPTE_SQL('a', 'p.id')})
        order by lower(p.name), p.id, (v.id <> p.id), ${ORDRE_D_AJOUT_SQL('v')}`,
    );
    const comptes = new Map<string, CompteLu>();
    for (const r of rows) {
      let c = comptes.get(r.principal);
      if (!c) {
        c = { principal: { id: r.principal, nom: r.nom_principal, offre: r.offre }, numerosMax: r.max, espaces: [] };
        comptes.set(r.principal, c);
      }
      c.espaces.push({ id: r.id, nom: r.nom, premier: r.id === r.principal, ajouteLe: r.le ? r.le.toISOString() : null, gele: !r.servi });
    }
    // La limite de la formule, que la grille donne aussi en Business et en Entreprise (où rien n'est gelé).
    for (const c of comptes.values()) {
      if (c.numerosMax === null) c.numerosMax = (await this.offres.offreDe(c.principal.id)).droits.limites.numeros;
    }
    return [...comptes.values()];
  }
}
