import { randomBytes } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { enTransaction } from '../db/transaction';
import type { MimeLogo, SaisieMarque } from './marque';

export interface ImageMarque { bytes: Buffer; mime: MimeLogo }

/** Une version de la marque, telle que l'agence et l'exploitation la relisent, logo compris. */
export interface VersionMarque {
  nom: string; couleur: string; emailSupport: string; sousDomaine: string;
  logo: string | null; icone: string | null;
  accueil: string | null; invitation: string | null; menuFonce: boolean; lienAide: string | null;
  version: string; le: string;
  /** Qui l'a mise en ligne ; `null` sur une proposition, dont l'auteur est au journal de l'agence. */
  par: string | null;
}
export interface MarqueAgence { proposee: VersionMarque | null; validee: VersionMarque | null }

/** La marque servie : validée, d'une agence à jour. */
export interface MarqueServie extends MarquePublique { agenceId: string; sousDomaine: string; domainePropre: string | null }

interface Ligne {
  agence_id: string; etat: 'proposee' | 'validee'; nom: string; couleur: string; email_support: string; sous_domaine: string;
  logo: Buffer | null; logo_mime: MimeLogo | null; icone: Buffer | null; icone_mime: MimeLogo | null;
  accueil: string | null; invitation: string | null; menu_fonce: boolean; lien_aide: string | null;
  version: string; le: Date; par: string | null;
}
const COLONNES = `agence_id, etat, nom, couleur, email_support, sous_domaine, logo, logo_mime, icone, icone_mime, accueil, invitation, menu_fonce,
  lien_aide, version, le, par`;
/** Ce qu'une mise en ligne recopie de la saisie, sans l'auteur. */
const COPIEES = `nom, couleur, email_support, sous_domaine, logo, logo_mime, logo_code, icone, icone_mime, icone_code, accueil, invitation, menu_fonce,
  lien_aide, version`;
const enDataUrl = (octets: Buffer | null, mime: MimeLogo | null): string | null => (octets === null ? null : `data:${mime};base64,${octets.toString('base64')}`);
const versVersion = (r: Ligne): VersionMarque => ({
  nom: r.nom, couleur: r.couleur, emailSupport: r.email_support, sousDomaine: r.sous_domaine,
  logo: enDataUrl(r.logo, r.logo_mime), icone: enDataUrl(r.icone, r.icone_mime),
  accueil: r.accueil, invitation: r.invitation, menuFonce: r.menu_fonce, lienAide: r.lien_aide,
  version: r.version, le: r.le.toISOString(), par: r.par,
});

const fichier = (code: string | null, mime: MimeLogo | null): string | null => (code === null ? null : `/marque/logo/${code}.${mime === 'image/png' ? 'png' : 'jpg'}`);
/** Ce que la console d'un marchand et la page de connexion d'une agence lisent d'une marque servie. */
export interface MarquePublique {
  nom: string; couleur: string; emailSupport: string; logo: string | null; icone: string | null; accueil: string | null; menuFonce: boolean; lienAide: string | null;
}
export interface LignePublique {
  nom: string; couleur: string; email_support: string; logo_code: string | null; logo_mime: MimeLogo | null; icone_code: string | null; icone_mime: MimeLogo | null;
  accueil: string | null; menu_fonce: boolean; lien_aide: string | null;
}
/** Les colonnes de `LignePublique`, dans une requête où la marque s'appelle `m`. */
export const PUBLIQUES = ['nom', 'couleur', 'email_support', 'logo_code', 'logo_mime', 'icone_code', 'icone_mime', 'accueil', 'menu_fonce', 'lien_aide'] as const;
export const PUBLIQUES_SQL = PUBLIQUES.map((c) => `m.${c}`).join(', ');
export const marquePublique = (m: LignePublique): MarquePublique => ({
  nom: m.nom, couleur: m.couleur, emailSupport: m.email_support, logo: fichier(m.logo_code, m.logo_mime), icone: fichier(m.icone_code, m.icone_mime),
  accueil: m.accueil, menuFonce: m.menu_fonce, lienAide: m.lien_aide,
});
export const FICHIER_LOGO = /^([0-9a-f]{32})\.(png|jpg)$/;

/** Combien de temps une copie du serveur sert les marques lues ; la réponse publique se garde une minute de plus. */
const FRAICHEUR_MS = 30_000;

/**
 * LA MARQUE D'UNE AGENCE (0377). 🔴 Elle habille, elle n'autorise jamais : aucune de ses lectures n'ouvre un espace. L'agence
 * la publie elle-même (2026-12-24) : `proposer` écrit sa saisie, `valider` la met en ligne une fois son adresse ouverte. Seule
 * la version en ligne (`validee`) sort d'ici vers le public ; une saisie dont l'adresse ne s'ouvre pas reste `proposee`.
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

  /** Écrit la saisie de l'agence et rend sa version. Un logo, ou une icône, absent garde celui de la saisie d'avant. */
  async proposer(agenceId: string, m: Omit<SaisieMarque, 'logo' | 'icone'>, logo: ImageMarque | null | undefined, icone?: ImageMarque | null): Promise<string> {
    const { rows } = await this.pool.query<{ version: string }>(
      `insert into agences_marques as a (agence_id, etat, nom, couleur, email_support, sous_domaine, logo, logo_mime, logo_code,
         accueil, invitation, menu_fonce, lien_aide, icone, icone_mime, icone_code)
       values ($1, 'proposee', $2, $3, $4, $5, $6, $7, $8, $10, $11, $12, $13, $14, $15, $16)
       on conflict (agence_id, etat) do update set nom = excluded.nom, couleur = excluded.couleur, email_support = excluded.email_support,
         sous_domaine = excluded.sous_domaine, version = gen_random_uuid(), le = now(), accueil = excluded.accueil,
         invitation = excluded.invitation, menu_fonce = excluded.menu_fonce, lien_aide = excluded.lien_aide,
         icone = case when $17::boolean then a.icone else excluded.icone end,
         icone_mime = case when $17::boolean then a.icone_mime else excluded.icone_mime end,
         icone_code = case when $17::boolean then a.icone_code else excluded.icone_code end,
         logo = case when $9::boolean then a.logo else excluded.logo end,
         logo_mime = case when $9::boolean then a.logo_mime else excluded.logo_mime end,
         logo_code = case when $9::boolean then a.logo_code else excluded.logo_code end
       returning version`,
      [agenceId, m.nom, m.couleur, m.emailSupport, m.sousDomaine, logo?.bytes ?? null, logo?.mime ?? null,
        logo ? randomBytes(16).toString('hex') : null, logo === undefined, m.accueil, m.invitation, m.menuFonce, m.lienAide,
        icone?.bytes ?? null, icone?.mime ?? null, icone ? randomBytes(16).toString('hex') : null, icone === undefined],
    );
    return rows[0]!.version;
  }

  /**
   * Met en ligne la saisie que `version` nomme. 🔴 Changée entre-temps par un autre onglet, rien n'est mis en ligne : l'adresse
   * ouverte chez Vercel ne serait pas la sienne.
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
          `insert into agences_marques (agence_id, etat, ${COPIEES}, par)
           select agence_id, 'validee', ${COPIEES}, $2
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
    const lues = this.pool.query<LignePublique & { agence_id: string; sous_domaine: string; domaine_propre: string | null }>(
      `select m.agence_id, m.sous_domaine, g.domaine_propre, ${PUBLIQUES_SQL}
         from agences_marques m join agences g on g.id = m.agence_id
        where m.etat = 'validee' and g.suspendue_le is null`,
    ).then(({ rows }) => rows.map((r) => ({ agenceId: r.agence_id, sousDomaine: r.sous_domaine, domainePropre: r.domaine_propre, ...marquePublique(r) })));
    const garde = { le: t, lues };
    this.servies = garde;
    lues.catch(() => { if (this.servies === garde) this.servies = null; });
    return lues;
  }

  /** La marque servie sous ce sous-domaine. */
  async duSousDomaine(sousDomaine: string): Promise<MarqueServie | null> {
    return (await this.toutes()).find((m) => m.sousDomaine === sousDomaine) ?? null;
  }

  /** La marque servie sous le domaine propre d'une agence (0383). */
  async duDomainePropre(hote: string): Promise<MarqueServie | null> {
    return (await this.toutes()).find((m) => m.domainePropre === hote) ?? null;
  }

  /** Le logo ou l'icône d'une marque servie, par le code de son adresse. Agence suspendue : aucun, comme sa marque. */
  async logo(code: string): Promise<ImageMarque | null> {
    const servie = `from agences_marques m join agences g on g.id = m.agence_id where m.etat = 'validee' and g.suspendue_le is null`;
    const r = (await this.pool.query<ImageMarque>(
      `select m.logo as bytes, m.logo_mime as mime ${servie} and m.logo_code = $1
       union all select m.icone, m.icone_mime ${servie} and m.icone_code = $1`, [code],
    )).rows[0];
    return r ?? null;
  }
}
