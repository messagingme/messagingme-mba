import type { Pool } from 'pg';

/**
 * LA CONNEXION GOOGLE D'UN ESPACE ET SES SHEETS (intégration Google Sheets, tâche 3 du plan
 * `2026-12-04-integration-google-sheets.md`, tables de la migration 0346). Toute requête nomme l'espace.
 *
 * 🔴 Le jeton de rafraîchissement est CHIFFRÉ ici et ne sort que vers l'OAuth (`src/google/oauth.ts`) : la vue de la carte
 * (`VueConnexionGoogle`) ne le porte pas.
 */

export type EtatConnexionGoogle = 'valide' | 'refuse';

export interface ConnexionGoogle {
  tenantId: string;
  email: string;
  connectePar: string | null;
  jetonChiffre: string;
  etat: EtatConnexionGoogle;
  connecteLe: string;
  refuseLe: string | null;
}

/** Ce que la carte montre d'une connexion : jamais le jeton. */
export interface VueConnexionGoogle {
  email: string;
  connectePar: string | null;
  /** L'adresse du membre qui l'a connectée, s'il est encore membre de l'espace. */
  connecteParEmail: string | null;
  etat: EtatConnexionGoogle;
  connecteLe: string;
  refuseLe: string | null;
}

export interface SheetGoogle { spreadsheetId: string; nom: string; choisieLe: string }

interface LigneConnexion {
  tenant_id: string; email: string; connecte_par: string | null; jeton_chiffre: string; etat: EtatConnexionGoogle;
  connecte_le: Date; refuse_le: Date | null; connecte_par_email?: string | null;
}
interface LigneSheet { spreadsheet_id: string; nom: string; choisie_le: Date }

const versSheet = (r: LigneSheet): SheetGoogle => ({ spreadsheetId: r.spreadsheet_id, nom: r.nom, choisieLe: r.choisie_le.toISOString() });

export class PgConnexionsGoogle {
  constructor(private readonly pool: Pool) {}

  async connexion(tenantId: string): Promise<ConnexionGoogle | null> {
    const r = await this.pool.query<LigneConnexion>(
      `select tenant_id, email, connecte_par, jeton_chiffre, etat, connecte_le, refuse_le from google_connexions where tenant_id = $1`,
      [tenantId],
    );
    const l = r.rows[0];
    return l ? {
      tenantId: l.tenant_id, email: l.email, connectePar: l.connecte_par, jetonChiffre: l.jeton_chiffre, etat: l.etat,
      connecteLe: l.connecte_le.toISOString(), refuseLe: l.refuse_le?.toISOString() ?? null,
    } : null;
  }

  async vue(tenantId: string): Promise<VueConnexionGoogle | null> {
    // Le membre qui a connecté le compte, s'il appartient toujours à CET espace : jamais l'adresse d'un autre espace.
    const r = await this.pool.query<LigneConnexion>(
      `select c.tenant_id, c.email, c.connecte_par, c.jeton_chiffre, c.etat, c.connecte_le, c.refuse_le, u.email as connecte_par_email
         from google_connexions c
         left join users u on u.id = c.connecte_par and u.tenant_id = c.tenant_id
        where c.tenant_id = $1`,
      [tenantId],
    );
    const l = r.rows[0];
    return l ? {
      email: l.email, connectePar: l.connecte_par, connecteParEmail: l.connecte_par_email ?? null, etat: l.etat,
      connecteLe: l.connecte_le.toISOString(), refuseLe: l.refuse_le?.toISOString() ?? null,
    } : null;
  }

  /**
   * Range la connexion de l'espace (une neuve, ou un autre compte à la place de l'ancien), valide. Un AUTRE compte Google
   * n'ouvre pas les Sheets choisies par le premier (droit `drive.file`) : elles sont retirées, et leur nombre rendu.
   */
  async ranger(tenantId: string, d: { email: string; connectePar: string | null; jetonChiffre: string }): Promise<{ sheetsRetirees: number }> {
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      const avant = await client.query<{ email: string }>('select email from google_connexions where tenant_id = $1 for update', [tenantId]);
      await client.query(
        `insert into google_connexions (tenant_id, email, connecte_par, jeton_chiffre, etat, connecte_le, refuse_le)
         values ($1, $2, $3, $4, 'valide', now(), null)
         on conflict (tenant_id) do update set email = excluded.email, connecte_par = excluded.connecte_par,
           jeton_chiffre = excluded.jeton_chiffre, etat = 'valide', connecte_le = now(), refuse_le = null`,
        [tenantId, d.email, d.connectePar, d.jetonChiffre],
      );
      const ancien = avant.rows[0]?.email;
      let sheetsRetirees = 0;
      if (ancien !== undefined && ancien.toLowerCase() !== d.email.toLowerCase()) {
        sheetsRetirees = (await client.query('delete from google_sheets where tenant_id = $1', [tenantId])).rowCount ?? 0;
      }
      await client.query('commit');
      return { sheetsRetirees };
    } catch (e) {
      await client.query('rollback').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }

  /**
   * Google refuse le jeton : la connexion passe refusée, datée. Seulement si c'est TOUJOURS ce jeton : le refus tardif
   * d'une ancienne connexion ne marque pas la neuve.
   */
  async refuser(tenantId: string, jetonChiffre: string): Promise<boolean> {
    const r = await this.pool.query(
      `update google_connexions set etat = 'refuse', refuse_le = now() where tenant_id = $1 and jeton_chiffre = $2 and etat = 'valide'`,
      [tenantId, jetonChiffre],
    );
    return (r.rowCount ?? 0) > 0;
  }

  /** Débranche : la connexion et, par la cascade, ses Sheets. Rend le jeton chiffré et l'adresse, pour la révocation. */
  async supprimer(tenantId: string): Promise<{ jetonChiffre: string; email: string } | null> {
    const r = await this.pool.query<{ jeton_chiffre: string; email: string }>(
      'delete from google_connexions where tenant_id = $1 returning jeton_chiffre, email', [tenantId],
    );
    const l = r.rows[0];
    return l ? { jetonChiffre: l.jeton_chiffre, email: l.email } : null;
  }

  /**
   * Combien d'AUTRES espaces ont connecté ce même compte Google. Révoquer chez Google retire l'accès de l'app à tout le
   * compte, pas à un seul jeton : débrancher un espace ne révoque que si aucun autre ne s'en sert (un client qui connecte
   * le même compte dans ses douze campus). Un nombre seulement : rien d'un autre espace ne sort.
   */
  /**
   * Le jeton chiffré d'une connexion VALIDE du même compte Google dans un AUTRE espace, ou `null`. 🔴 Lecture entre espaces
   * voulue, et gardée par la route : elle ne sert qu'après un échange dont Google a VÉRIFIÉ l'adresse, c'est-à-dire au
   * titulaire du compte, qui vient de consentir à la même application. Google ne rend le jeton de rafraîchissement qu'au
   * premier consentement : sans ce prêt, un client à plusieurs campus ne connecterait qu'un espace.
   */
  async jetonDuMemeCompte(tenantId: string, email: string): Promise<string | null> {
    const r = await this.pool.query<{ jeton_chiffre: string }>(
      `select jeton_chiffre from google_connexions
        where lower(email) = lower($2) and tenant_id <> $1 and etat = 'valide' order by connecte_le desc limit 1`,
      [tenantId, email],
    );
    return r.rows[0]?.jeton_chiffre ?? null;
  }

  async autresEspacesDuCompte(tenantId: string, email: string): Promise<number> {
    const r = await this.pool.query<{ n: number }>(
      'select count(*)::int as n from google_connexions where lower(email) = lower($2) and tenant_id <> $1', [tenantId, email],
    );
    return r.rows[0]?.n ?? 0;
  }

  /**
   * Les connexions Google Sheets d'un compte, TOUS espaces confondus, le sien compris : la suppression d'une boîte Gmail du
   * même compte ne révoque l'accès chez Google que s'il n'en reste aucune (`src/http/email.ts`).
   */
  async connexionsDuCompte(email: string): Promise<number> {
    const r = await this.pool.query<{ n: number }>('select count(*)::int as n from google_connexions where lower(email) = lower($1)', [email]);
    return r.rows[0]?.n ?? 0;
  }

  async sheets(tenantId: string): Promise<SheetGoogle[]> {
    const r = await this.pool.query<LigneSheet>(
      'select spreadsheet_id, nom, choisie_le from google_sheets where tenant_id = $1 order by choisie_le, spreadsheet_id', [tenantId],
    );
    return r.rows.map(versSheet);
  }

  async sheet(tenantId: string, spreadsheetId: string): Promise<SheetGoogle | null> {
    const r = await this.pool.query<LigneSheet>(
      'select spreadsheet_id, nom, choisie_le from google_sheets where tenant_id = $1 and spreadsheet_id = $2', [tenantId, spreadsheetId],
    );
    return r.rows[0] ? versSheet(r.rows[0]) : null;
  }

  /** Range une Sheet choisie (son nom relu chez Google), ou met son nom à jour. Exige la connexion de l'espace (clé étrangère). */
  async choisirSheet(tenantId: string, spreadsheetId: string, nom: string): Promise<void> {
    await this.pool.query(
      `insert into google_sheets (tenant_id, spreadsheet_id, nom) values ($1, $2, $3)
       on conflict (tenant_id, spreadsheet_id) do update set nom = excluded.nom`,
      [tenantId, spreadsheetId, nom],
    );
  }

  async retirerSheet(tenantId: string, spreadsheetId: string): Promise<boolean> {
    const r = await this.pool.query('delete from google_sheets where tenant_id = $1 and spreadsheet_id = $2', [tenantId, spreadsheetId]);
    return (r.rowCount ?? 0) > 0;
  }
}
