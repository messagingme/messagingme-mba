import type { Pool } from 'pg';
import { adressesPubliques, type AdressesPubliques } from '../lib/adresses-publiques';

/** L'adresse d'un espace, sans barre finale. */
export type AdresseParEspace = (tenantId: string) => Promise<string>;

/** L'espace d'un marchand entre par là quand son agence n'a aucune marque validée. Réservé (`src/agences/marque.ts`). */
const CONSOLE_NEUTRE = 'connexion';
const FRAICHEUR_MS = 30_000;
const MARCHANDS_SQL = `select t.id, m.sous_domaine from tenants t
  left join agences_marques m on m.agence_id = t.agence_id and m.etat = 'validee'
 where t.agence_id is not null`;

/**
 * Les pages de la console servies sous le domaine des agences, ou `null` sans lui. 🔴 Le domaine est à nous, donc aucun de ses
 * noms n'appartient à un tiers : la règle ne lit pas la base, et un marchand entre encore quand la marque de son agence est
 * retirée. Ancrée aux deux bouts : `https://<nom>.<domaine>`, un seul niveau, sans port.
 */
export function originesDesAgences(domaine: string): RegExp | null {
  return domaine === '' ? null : new RegExp(`^https://[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]\\.${domaine.replaceAll('.', '\\.')}$`);
}

/**
 * LES ADRESSES D'UN ESPACE (marque blanche, lot 2). L'espace d'un marchand s'ouvre et distribue ses liens sous le domaine
 * neutre ; tout autre espace, l'agence comprise, garde `APP_URL` et `PUBLIC_API_URL` au caractère près.
 *
 * 🔴 Une adresse distribuée est DÉFINITIVE dès le premier message envoyé : `api.<domaine>` ne se retire plus.
 * 🔴 Sans `DOMAINE_AGENCES`, rien n'est lu en base et rien ne change.
 */
export class AdressesDesEspaces {
  private readonly notres: AdressesPubliques;
  private readonly notreConsole: string;
  private readonly neutre: string | null;
  private lus: { le: number; marchands: Promise<Map<string, string | null>> } | null = null;

  constructor(
    private readonly pool: Pick<Pool, 'query'>,
    private readonly config: { APP_URL: string; PUBLIC_API_URL: string; DOMAINE_AGENCES: string },
    private readonly maintenant: () => number = Date.now,
  ) {
    this.notres = adressesPubliques(config.APP_URL, config.PUBLIC_API_URL);
    this.notreConsole = config.APP_URL.trim().replace(/\/+$/, '');
    this.neutre = config.DOMAINE_AGENCES === '' ? null : `https://api.${config.DOMAINE_AGENCES}`;
  }

  /**
   * La console où une personne de cet espace entre. 🔴 Lue en base à chaque fois : une agence invite son client dans la seconde
   * où elle le crée, et une carte d'il y a trente secondes le prendrait pour un client direct, notre nom dans son e-mail.
   */
  readonly console: AdresseParEspace = async (tenantId) => {
    if (this.neutre === null) return this.notreConsole;
    const { rows } = await this.pool.query<{ sous_domaine: string | null }>(`${MARCHANDS_SQL} and t.id = $1::uuid`, [tenantId]);
    return rows[0] === undefined ? this.notreConsole : this.neutreConsole(rows[0].sous_domaine);
  };

  /**
   * La console d'où vient cette demande sans session (mot de passe perdu), sinon la nôtre. 🔴 L'origine est écrite par
   * l'appelant : elle choisit parmi les adresses OUVERTES, jamais tout nom du domaine, sinon un jeton partirait vers une adresse
   * que personne ne tient.
   */
  async consoleDeLaPage(origine: string | undefined): Promise<string> {
    if (this.neutre === null || origine === undefined || !originesDesAgences(this.config.DOMAINE_AGENCES)!.test(origine)) return this.notreConsole;
    const ouvertes = new Set([null, ...(await this.marchands()).values()].map((s) => this.neutreConsole(s)));
    return ouvertes.has(origine) ? origine : this.notreConsole;
  }

  /**
   * Parmi ces espaces, ceux qui s'ouvrent sous l'adresse d'où l'on se connecte. Chez nous, tous ; chez une agence, les siens et
   * ceux de ses marchands ; sous l'adresse neutre, ceux de tous les marchands. ⚠️ Un tri d'affichage, pas une garde : la même
   * personne ouvre ses autres espaces depuis leur adresse.
   */
  async espacesDeLaPage(origine: string | undefined, tenantIds: readonly string[]): Promise<ReadonlySet<string>> {
    if (this.neutre === null || origine === undefined || !originesDesAgences(this.config.DOMAINE_AGENCES)!.test(origine)) return new Set(tenantIds);
    const sousDomaine = origine.slice('https://'.length).split('.')[0]!;
    const { rows } = await this.pool.query<{ id: string }>(
      `select t.id from tenants t
         left join agences g on g.tenant_id = t.id
         left join agences_marques m on m.agence_id = coalesce(t.agence_id, g.id) and m.etat = 'validee'
        where t.id = any($1::uuid[]) and (m.sous_domaine = $2 or ($2 = $3 and t.agence_id is not null))`,
      [[...tenantIds], sousDomaine, CONSOLE_NEUTRE],
    );
    return new Set(rows.map((r) => r.id));
  }

  private neutreConsole(sousDomaine: string | null): string {
    return `https://${sousDomaine ?? CONSOLE_NEUTRE}.${this.config.DOMAINE_AGENCES}`;
  }

  /** Les adresses servies à la racine : liens tracés `/r/`, fichiers `/m/`. */
  readonly racine: AdresseParEspace = async (tenantId) => (await this.neutreDe(tenantId)) ?? this.notres.racine;

  /** Les routes d'API distribuées : `/w/`, `/widget/`, `/f/`. */
  readonly api: AdresseParEspace = async (tenantId) => (await this.neutreDe(tenantId)) ?? this.notres.avecPrefixe;

  /** Toutes les racines que nous servons : un lien qui commence par l'une est déjà le nôtre, quel que soit son espace. */
  get racines(): readonly string[] {
    return this.neutre === null ? [this.notres.racine] : [this.notres.racine, this.neutre];
  }

  private async neutreDe(tenantId: string): Promise<string | null> {
    return (await this.marchands()).has(tenantId.toLowerCase()) ? this.neutre : null;
  }

  /**
   * Chaque espace marchand et le sous-domaine de son agence, gardés une demi-minute : une campagne le demande à chaque
   * destinataire. Une agence suspendue garde son adresse, sinon ses clients resteraient dehors. Une lecture ratée n'est pas
   * gardée, et LÈVE : mieux vaut un lien non mesuré que notre nom chez le client d'une agence.
   */
  private async marchands(): Promise<Map<string, string | null>> {
    if (this.neutre === null) return new Map();
    const t = this.maintenant();
    if (this.lus !== null && t - this.lus.le < FRAICHEUR_MS) return this.lus.marchands;
    const marchands = this.pool.query<{ id: string; sous_domaine: string | null }>(
      MARCHANDS_SQL,
    ).then(({ rows }) => new Map(rows.map((r) => [r.id, r.sous_domaine] as const)));
    const garde = { le: t, marchands };
    this.lus = garde;
    marchands.catch(() => { if (this.lus === garde) this.lus = null; });
    return marchands;
  }
}
