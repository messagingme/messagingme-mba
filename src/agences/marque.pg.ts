import { randomBytes } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { enTransaction } from '../db/transaction';
import type { MimeLogo, SaisieMarque } from './marque';

/** Une version de la marque, telle que l'agence et l'exploitation la relisent, logo compris. */
export interface VersionMarque {
  nom: string; couleur: string; emailSupport: string; sousDomaine: string;
  logo: string | null;
  version: string; le: string;
  /** Qui a validé ; `null` sur une proposition, dont l'auteur est au journal de l'agence. */
  par: string | null;
}
export interface MarqueAgence { proposee: VersionMarque | null; validee: VersionMarque | null }

/** La marque servie : validée, d'une agence à jour. `logo` est le nom de son fichier public. */
export interface MarqueServie { agenceId: string; nom: string; couleur: string; emailSupport: string; sousDomaine: string; logo: string | null }

interface Ligne {
  agence_id: string; etat: 'proposee' | 'validee'; nom: string; couleur: string; email_support: string; sous_domaine: string;
  logo: Buffer | null; logo_mime: MimeLogo | null; version: string; le: Date; par: string | null;
}
const COLONNES = 'agence_id, etat, nom, couleur, email_support, sous_domaine, logo, logo_mime, version, le, par';
const versVersion = (r: Ligne): VersionMarque => ({
  nom: r.nom, couleur: r.couleur, emailSupport: r.email_support, sousDomaine: r.sous_domaine,
  logo: r.logo === null ? null : `data:${r.logo_mime};base64,${r.logo.toString('base64')}`,
  version: r.version, le: r.le.toISOString(), par: r.par,
});

const fichierDuLogo = (code: string, mime: MimeLogo): string => `${code}.${mime === 'image/png' ? 'png' : 'jpg'}`;
/** Ce que la console d'un marchand et la page de connexion d'une agence lisent d'une marque servie. */
export interface MarquePublique { nom: string; couleur: string; emailSupport: string; logo: string | null }
export const marquePublique = (m: { nom: string; couleur: string; email_support: string; logo_code: string | null; logo_mime: MimeLogo | null }): MarquePublique => ({
  nom: m.nom, couleur: m.couleur, emailSupport: m.email_support,
  logo: m.logo_code === null ? null : `/marque/logo/${fichierDuLogo(m.logo_code, m.logo_mime!)}`,
});
export const FICHIER_LOGO = /^([0-9a-f]{32})\.(png|jpg)$/;

/** Combien de temps une copie du serveur sert les marques lues ; la réponse publique se garde une minute de plus. */
const FRAICHEUR_MS = 30_000;

/**
 * LA MARQUE D'UNE AGENCE (0377). 🔴 Elle habille, elle n'autorise jamais : aucune de ses lectures n'ouvre un espace. Seule la
 * version validée sort d'ici vers le public ; la proposition ne se lit que par l'agence et par `/ops`.
 */
export class PgMarquesStore {
  private servies: { le: number; lues: Promise<MarqueServie[]> } | null = null;

  constructor(private readonly pool: Pool, private readonly maintenant: () => number = Date.now) {}

  /** Les deux versions de chaque agence demandée. */
  async deAgences(agenceIds: readonly string[]): Promise<Map<string, MarqueAgence>> {
    const { rows } = await this.pool.query<Ligne>(`select ${COLONNES} from agences_marques where agence_id = any($1::uuid[])`, [[...agenceIds]]);
    const par = new Map<string, MarqueAgence>(agenceIds.map((id) => [id, { proposee: null, validee: null }]));
    for (const r of rows) par.get(r.agence_id)![r.etat] = versVersion(r);
    return par;
  }

  /** Écrit la proposition de l'agence. Un `logo` absent garde celui de la proposition en cours. */
  async proposer(agenceId: string, m: Omit<SaisieMarque, 'logo'>, logo: { bytes: Buffer; mime: MimeLogo } | null | undefined): Promise<void> {
    await this.pool.query(
      `insert into agences_marques as a (agence_id, etat, nom, couleur, email_support, sous_domaine, logo, logo_mime, logo_code)
       values ($1, 'proposee', $2, $3, $4, $5, $6, $7, $8)
       on conflict (agence_id, etat) do update set nom = excluded.nom, couleur = excluded.couleur, email_support = excluded.email_support,
         sous_domaine = excluded.sous_domaine, version = gen_random_uuid(), le = now(),
         logo = case when $9::boolean then a.logo else excluded.logo end,
         logo_mime = case when $9::boolean then a.logo_mime else excluded.logo_mime end,
         logo_code = case when $9::boolean then a.logo_code else excluded.logo_code end`,
      [agenceId, m.nom, m.couleur, m.emailSupport, m.sousDomaine, logo?.bytes ?? null, logo?.mime ?? null,
        logo ? randomBytes(16).toString('hex') : null, logo === undefined],
    );
  }

  /**
   * Met en service la proposition que l'exploitant a sous les yeux. 🔴 `version` la nomme : si l'agence l'a changée entre-temps,
   * rien n'est validé, sinon un logo jamais relu partirait en ligne.
   */
  async valider(tenantId: string, version: string, par: string): Promise<'ok' | 'inconnu' | 'changee' | 'prise'> {
    try {
      return await this.ecrire(tenantId, async (client, agenceId) => {
        const p = await client.query(
          `select 1 from agences_marques where agence_id = $1 and etat = 'proposee' and version = $2 for update`, [agenceId, version],
        );
        if (p.rowCount === 0) return 'changee';
        await client.query(`delete from agences_marques where agence_id = $1 and etat = 'validee'`, [agenceId]);
        await client.query(
          `insert into agences_marques (agence_id, etat, nom, couleur, email_support, sous_domaine, logo, logo_mime, logo_code, version, par)
           select agence_id, 'validee', nom, couleur, email_support, sous_domaine, logo, logo_mime, logo_code, version, $2
             from agences_marques where agence_id = $1 and etat = 'proposee'`,
          [agenceId, par],
        );
        return 'ok';
      });
    } catch (err) {
      if ((err as { code?: string; constraint?: string }).constraint === 'agences_marques_sous_domaine_idx') return 'prise';
      throw err;
    }
  }

  /** Le sous-domaine de cette version de la proposition, `null` si l'agence l'a changée ou n'existe pas. */
  async sousDomainePropose(tenantId: string, version: string): Promise<string | null> {
    const r = await this.pool.query<{ sous_domaine: string }>(
      `select m.sous_domaine from agences_marques m join agences g on g.id = m.agence_id
        where g.tenant_id = $1 and m.etat = 'proposee' and m.version = $2`, [tenantId, version],
    );
    return r.rows[0]?.sous_domaine ?? null;
  }

  /** Retire la marque servie : les pages de l'agence redeviennent neutres. La proposition reste. */
  async retirer(tenantId: string): Promise<'ok' | 'inconnu'> {
    return this.ecrire(tenantId, async (client, agenceId) => {
      await client.query(`delete from agences_marques where agence_id = $1 and etat = 'validee'`, [agenceId]);
      return 'ok' as const;
    });
  }

  private async ecrire<T>(tenantId: string, geste: (client: PoolClient, agenceId: string) => Promise<T>): Promise<T | 'inconnu'> {
    const r = await enTransaction(this.pool, async (client) => {
      const g = (await client.query<{ id: string }>('select id from agences where tenant_id = $1 for update', [tenantId])).rows[0];
      return g ? geste(client, g.id) : 'inconnu' as const;
    });
    this.servies = null;
    return r;
  }

  /**
   * Toutes les marques servies, gardées une demi-minute : la page de connexion d'une agence les demande avant toute session, et
   * ne doit pas coûter une requête par visiteur. Une lecture ratée n'est pas gardée.
   */
  private async toutes(): Promise<MarqueServie[]> {
    const t = this.maintenant();
    if (this.servies !== null && t - this.servies.le < FRAICHEUR_MS) return this.servies.lues;
    const lues = this.pool.query<{ agence_id: string; nom: string; couleur: string; email_support: string; sous_domaine: string; logo_code: string | null; logo_mime: MimeLogo | null }>(
      `select m.agence_id, m.nom, m.couleur, m.email_support, m.sous_domaine, m.logo_code, m.logo_mime
         from agences_marques m join agences g on g.id = m.agence_id
        where m.etat = 'validee' and g.suspendue_le is null`,
    ).then(({ rows }) => rows.map((r) => ({
      agenceId: r.agence_id, nom: r.nom, couleur: r.couleur, emailSupport: r.email_support, sousDomaine: r.sous_domaine,
      logo: r.logo_code === null ? null : fichierDuLogo(r.logo_code, r.logo_mime!),
    })));
    const garde = { le: t, lues };
    this.servies = garde;
    lues.catch(() => { if (this.servies === garde) this.servies = null; });
    return lues;
  }

  /** La marque servie sous ce sous-domaine. */
  async duSousDomaine(sousDomaine: string): Promise<MarqueServie | null> {
    return (await this.toutes()).find((m) => m.sousDomaine === sousDomaine) ?? null;
  }

  /** Le logo d'une marque servie, par le code de son adresse. Agence suspendue : aucun, comme sa marque. */
  async logo(code: string): Promise<{ bytes: Buffer; mime: MimeLogo } | null> {
    const r = (await this.pool.query<{ logo: Buffer; logo_mime: MimeLogo }>(
      `select m.logo, m.logo_mime from agences_marques m join agences g on g.id = m.agence_id
        where m.etat = 'validee' and m.logo_code = $1 and g.suspendue_le is null`, [code],
    )).rows[0];
    return r ? { bytes: r.logo, mime: r.logo_mime } : null;
  }
}
