import type { Pool } from 'pg';
import { adressesPubliques, type AdressesPubliques } from '../lib/adresses-publiques';
import type { MimeLogo } from './marque';
import { marquePublique } from './marque.pg';
import type { Signature } from './signature';

/** L'adresse d'un espace, sans barre finale. */
export type AdresseParEspace = (tenantId: string) => Promise<string>;

/** L'espace d'un marchand entre par là quand son agence n'a aucune marque validée. Réservé (`src/agences/marque.ts`). */
const CONSOLE_NEUTRE = 'connexion';
const FRAICHEUR_MS = 30_000;
const MARCHANDS_SQL = `select t.id, m.sous_domaine from tenants t
  left join agences_marques m on m.agence_id = t.agence_id and m.etat = 'validee'
 where t.agence_id is not null`;

const MARQUE_COLS = 'm.nom, m.couleur, m.email_support, m.logo_code, m.logo_mime';
interface LigneMarque { nom: string | null; couleur: string | null; email_support: string | null; logo_code: string | null; logo_mime: MimeLogo | null }

/** Une agence porte-t-elle ce sous-domaine ? `connexion` est réservé : aucune ne le porte jamais. */
const PORTEE_SQL = "select 1 from agences_marques p where p.etat = 'validee' and p.sous_domaine = $1";
const sousDomaineDeLaPage = (origine: string): string => origine.slice('https://'.length).split('.')[0]!;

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

  /** La même, `null` pour un espace qui n'est pas celui d'un marchand. */
  readonly consoleDuMarchand = async (tenantId: string): Promise<string | null> => {
    const carte = await this.marchands();
    return carte.has(tenantId.toLowerCase()) ? this.neutreConsole(carte.get(tenantId.toLowerCase()) ?? null) : null;
  };

  /**
   * La console d'où vient cette demande sans session (mot de passe perdu). 🔴 L'origine est écrite par l'appelant : elle choisit
   * parmi les adresses OUVERTES, jamais tout nom du domaine, sinon un jeton partirait vers une adresse que personne ne tient.
   * Un nom qu'aucune agence ne porte (marque retirée, adresse changée) ramène à la console neutre, jamais à la nôtre.
   */
  async consoleDeLaPage(origine: string | undefined): Promise<string> {
    if (this.neutre === null || origine === undefined || !originesDesAgences(this.config.DOMAINE_AGENCES)!.test(origine)) return this.notreConsole;
    const { rows } = await this.pool.query(PORTEE_SQL, [sousDomaineDeLaPage(origine)]);
    return rows.length > 0 ? origine : this.neutreConsole(null);
  }

  /**
   * Parmi ces espaces, ceux qui s'ouvrent sous l'adresse d'où l'on se connecte. Chez nous, tous ; chez une agence, les siens et
   * ceux de ses marchands ; sous un nom qu'aucune agence ne porte (l'adresse neutre, une marque retirée, une adresse changée), ceux
   * de tous les marchands : la page répond encore, et y refuser un bon mot de passe les enfermerait dehors. ⚠️ Un tri d'affichage, pas une garde : la même
   * personne ouvre ses autres espaces depuis leur adresse.
   */
  async espacesDeLaPage(origine: string | undefined, tenantIds: readonly string[]): Promise<ReadonlySet<string>> {
    if (this.neutre === null || origine === undefined || !originesDesAgences(this.config.DOMAINE_AGENCES)!.test(origine)) return new Set(tenantIds);
    const { rows } = await this.pool.query<{ id: string }>(
      `select t.id from tenants t
         left join agences g on g.tenant_id = t.id
         left join agences_marques m on m.agence_id = coalesce(t.agence_id, g.id) and m.etat = 'validee'
        where t.id = any($1::uuid[]) and (m.sous_domaine = $2 or (t.agence_id is not null and not exists (${PORTEE_SQL.replace('$1', '$2')})))`,
      [[...tenantIds], sousDomaineDeLaPage(origine)],
    );
    return new Set(rows.map((r) => r.id));
  }

  /**
   * La console de chaque espace sans attendre, relue toutes les trente secondes. Un marchand créé depuis moins longtemps n'a
   * encore ni numéro ni conversation : aucun lien ne part avant que la carte le connaisse. Une relecture ratée garde la carte
   * d'avant ; la première, elle, LÈVE : le processus ne démarre pas en donnant notre adresse aux clients des agences.
   */
  async suivre(poser: (consoleDe: (tenantId: string) => string) => void): Promise<void> {
    if (this.neutre === null) return;
    let carte = await this.marchands();
    poser((t) => {
      const sousDomaine = carte.get(t.toLowerCase());
      return sousDomaine === undefined ? this.notreConsole : this.neutreConsole(sousDomaine);
    });
    setInterval(() => { this.marchands().then((c) => { carte = c; }, () => {}); }, FRAICHEUR_MS).unref();
  }

  /**
   * Au nom de qui écrire à une personne de cet espace. `null` : au nôtre. 🔴 Lue à chaque fois, comme `console`, et LÈVE sur une
   * panne : l'appelant n'écrit alors rien, plutôt qu'un e-mail à notre nom chez le client d'une agence.
   */
  readonly signature = async (tenantId: string): Promise<Signature | null> => {
    if (this.neutre === null) return null;
    const { rows } = await this.pool.query<{ agence: string } & LigneMarque>(
      `select g.nom as agence, ${MARQUE_COLS} from tenants t join agences g on g.id = t.agence_id
         left join agences_marques m on m.agence_id = g.id and m.etat = 'validee' and g.suspendue_le is null
        where t.id = $1::uuid`, [tenantId],
    );
    return rows[0] === undefined ? null : this.signatureDe(rows[0], rows[0].agence);
  };

  /** Le nom sous lequel le produit se présente à cet espace : dans l'administration de sa boutique, par exemple. */
  readonly nomDuProduit = async (tenantId: string): Promise<string> => (await this.signature(tenantId))?.nom ?? 'Messaging Me';

  /** `racine`, mais vide tant que l'instance n'a pas d'adresse publique : l'appelant s'abstient alors, au lieu de donner un repli. */
  readonly racinePublique: AdresseParEspace = async (tenantId) => (this.config.PUBLIC_API_URL.trim() === '' ? '' : this.racine(tenantId));

  /** La même, d'après l'adresse rendue par `consoleDeLaPage` (mot de passe perdu : l'espace n'est pas connu). */
  async signatureDeLaConsole(laConsole: string): Promise<Signature | null> {
    if (this.neutre === null || laConsole === this.notreConsole) return null;
    const { rows } = await this.pool.query<LigneMarque>(
      `select ${MARQUE_COLS} from agences_marques m join agences g on g.id = m.agence_id
        where m.etat = 'validee' and g.suspendue_le is null and m.sous_domaine = $1`,
      [sousDomaineDeLaPage(laConsole)],
    );
    return this.signatureDe(rows[0] ?? null, 'Console');
  }

  private signatureDe(l: LigneMarque | null, nomSansMarque: string): Signature {
    const m = l === null || l.nom === null ? null : marquePublique({ ...l, nom: l.nom, couleur: l.couleur!, email_support: l.email_support! });
    return {
      nom: m?.nom ?? nomSansMarque, couleur: m?.couleur ?? null, support: m?.emailSupport ?? null,
      logo: m?.logo ? `${this.neutre}${m.logo}` : null, domaine: this.config.DOMAINE_AGENCES,
    };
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
