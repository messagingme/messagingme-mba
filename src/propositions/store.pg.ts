import type { Pool } from 'pg';
import type { ReglagesPage } from '../../web/lib/partage/proposition';
import type { StatutDevis } from './pennylane';

/**
 * LES PAGES DE PROPOSITION (migration 0371). Elles n'appartiennent à aucun espace : `/ops` les écrit, et chacune ne s'ouvre
 * qu'avec son mot de passe. Ici, seulement les écritures et leurs conditions ; les règles sont dans `service.ts`.
 */
export type StatutProposition = 'brouillon' | 'en_ligne' | 'archivee';

/** Ce que `/ops` règle : l'identité de la page et ses réglages. */
export interface ChampsProposition {
  entreprise: string;
  /** L'adresse, sous `/devis/`. */
  nom: string;
  siren: string | null;
  site: string | null;
  reglages: ReglagesPage;
}

/** Le devis de la page chez Pennylane, tel qu'à notre dernier échange avec elle. */
export interface DevisRange {
  id: string;
  numero: string;
  statut: StatutDevis | 'supprime';
  /** Hors taxes, comme la comptabilité l'a compté. */
  montantMicroEur: number;
  ecritLe: string;
}

/** Un fichier de nos pages, au stockage objet. `cle` ne sort jamais de l'API. */
export interface LogoRange {
  cle: string;
  /** Lu dans ses octets (`logo.ts`). */
  type: string;
}

/** Un PDF de sécurité, commun à toutes les pages qui montrent les documents RSSI. */
export interface DocumentRssi {
  id: string;
  titre: string;
  /** Le thème sous lequel la page le range ; vide : aucun. */
  groupe: string;
  octets: number;
  cle: string;
  /** Qui a déposé ce fichier, et quand : un remplacement les change. */
  ajoutePar: string;
  ajouteLe: Date;
}

/** Une ligne de la liste : ni réglages, ni secret. */
export interface EtatProposition extends Omit<ChampsProposition, 'reglages'> {
  id: string;
  statut: StatutProposition;
  devis: DevisRange | null;
  /** `false` : la page a changé depuis que son devis a été écrit, ou on ne sait pas si l'écriture a abouti. */
  devisAJour: boolean;
  /** Monte à chaque écriture de la page : enregistrer exige celle qu'on a lue. */
  version: number;
  creePar: string;
  creeLe: Date;
  modifiePar: string;
  modifieLe: Date;
}

export interface PageProposition extends EtatProposition {
  reglages: ReglagesPage;
  /** Ce que le client avait changé au dernier devis généré ; `null` tant qu'aucun ne l'a été. */
  hypotheses: unknown;
  /** Refusés, expirés, archivés ou supprimés, du plus ancien au plus récent. */
  anciensDevis: DevisRange[];
  /** `null` tant que la page n'a jamais été mise en ligne. */
  motDePasseChiffre: string | null;
  logo: LogoRange | null;
}

export interface MagasinPropositions {
  lister(): Promise<EtatProposition[]>;
  lire(id: string): Promise<PageProposition | null>;
  /** Ce qui ouvre une page EN LIGNE. Une page absente, en brouillon ou archivée rend la même chose : rien. */
  accesDe(nom: string): Promise<{ id: string; motDePasseChiffre: string } | null>;
  creer(champs: ChampsProposition, par: string): Promise<PageProposition | 'adresse_prise'>;
  enregistrer(id: string, version: number, champs: ChampsProposition, par: string): Promise<PageProposition | 'depassee' | 'adresse_prise'>;
  /** Le mot de passe proposé ne sert que si la page n'en a pas encore. `null` : la version n'est plus celle-là. */
  mettreEnLigne(id: string, version: number, motDePasseChiffre: string, par: string): Promise<PageProposition | null>;
  archiver(id: string, par: string): Promise<PageProposition | null>;
  /** `false` : page inconnue, ou jamais mise en ligne. */
  changerMotDePasse(id: string, motDePasseChiffre: string, par: string): Promise<boolean>;
  /** À appeler juste AVANT de réécrire chez Pennylane : si sa réponse se perd, le PDF a peut-être changé sans nous. */
  devisEnEcriture(id: string): Promise<void>;
  /**
   * Range ce que la comptabilité a répondu. Il n'est à jour que si la page est encore celle qu'on avait lue (`version`).
   * Ne monte pas la version : l'éditeur ouvert dans `/ops` n'a rien perdu. `hypotheses` à `null` : celles d'avant restent.
   */
  rangerDevis(id: string, e: EcritureDevis): Promise<void>;
  /**
   * `ancienne` : la clé du fichier remplacé, à effacer du stockage. Comme le devis, un logo ne monte pas la version : il
   * se change à part du formulaire, qui reste enregistrable.
   */
  rangerLogo(id: string, logo: LogoRange | null): Promise<{ page: PageProposition; ancienne: string | null } | null>;
  /** Dans l'ordre où ils ont été ajoutés, celui de la page. */
  documents(): Promise<DocumentRssi[]>;
  ajouterDocument(d: Pick<DocumentRssi, 'titre' | 'groupe' | 'octets' | 'cle'>, par: string): Promise<DocumentRssi>;
  modifierDocument(id: string, patch: PatchDocument, par: string): Promise<{ document: DocumentRssi; ancienne: string | null } | null>;
  /** La clé de son fichier, à effacer du stockage. */
  retirerDocument(id: string): Promise<string | null>;
}

/** Un fichier remplacé donne sa clé et son poids ensemble. */
export type PatchDocument = { titre?: string; groupe?: string } & ({ cle: string; octets: number } | { cle?: undefined });

export interface EcritureDevis {
  version: number;
  devis: DevisRange | null;
  anciensDevis: DevisRange[];
  hypotheses: Record<string, unknown> | null;
}

interface LigneEtat {
  id: string; nom: string; entreprise: string; siren: string | null; site: string | null; statut: StatutProposition; version: number;
  cree_par: string; cree_le: Date; modifie_par: string; modifie_le: Date; devis: DevisRange | null; devis_a_jour: boolean;
}
interface LignePage extends LigneEtat {
  reglages: ReglagesPage; hypotheses: unknown; anciens_devis: DevisRange[]; mot_de_passe_chiffre: string | null; logo_cle: string | null; logo_type: string | null;
}
interface LigneDocument { id: string; titre: string; groupe: string; octets: number; cle_objet: string; ajoute_par: string; ajoute_le: Date }

const COLONNES_ETAT = 'id, nom, entreprise, siren, site, statut, version, cree_par, cree_le, modifie_par, modifie_le, devis, devis_a_jour';
const COLONNES_PAGE = `${COLONNES_ETAT}, reglages, hypotheses, anciens_devis, mot_de_passe_chiffre, logo_cle, logo_type`;
const COLONNES_DOCUMENT = 'id, titre, groupe, octets, cle_objet, ajoute_par, ajoute_le';

const etat = (l: LigneEtat): EtatProposition => ({
  id: l.id, nom: l.nom, entreprise: l.entreprise, siren: l.siren, site: l.site, statut: l.statut, version: l.version,
  creePar: l.cree_par, creeLe: l.cree_le, modifiePar: l.modifie_par, modifieLe: l.modifie_le, devis: l.devis, devisAJour: l.devis_a_jour,
});
const page = (l: LignePage): PageProposition => ({
  ...etat(l), reglages: l.reglages, hypotheses: l.hypotheses, anciensDevis: l.anciens_devis, motDePasseChiffre: l.mot_de_passe_chiffre,
  logo: l.logo_cle !== null && l.logo_type !== null ? { cle: l.logo_cle, type: l.logo_type } : null,
});
const document = (l: LigneDocument): DocumentRssi => ({
  id: l.id, titre: l.titre, groupe: l.groupe, octets: l.octets, cle: l.cle_objet, ajoutePar: l.ajoute_par, ajouteLe: l.ajoute_le,
});

/** L'unicité de l'adresse vit en base : deux créations simultanées ne peuvent pas la prendre toutes les deux. */
const adressePrise = (err: unknown): 'adresse_prise' => {
  const e = err as { code?: string; constraint?: string } | null;
  if (e?.code === '23505' && e.constraint === 'propositions_nom_key') return 'adresse_prise';
  throw err;
};

export class PgPropositionsStore implements MagasinPropositions {
  constructor(private readonly pool: Pool) {}

  async lister(): Promise<EtatProposition[]> {
    const res = await this.pool.query<LigneEtat>(`select ${COLONNES_ETAT} from propositions order by modifie_le desc, id`);
    return res.rows.map(etat);
  }

  async lire(id: string): Promise<PageProposition | null> {
    const res = await this.pool.query<LignePage>(`select ${COLONNES_PAGE} from propositions where id = $1`, [id]);
    return res.rows[0] ? page(res.rows[0]) : null;
  }

  async accesDe(nom: string): Promise<{ id: string; motDePasseChiffre: string } | null> {
    const res = await this.pool.query<{ id: string; mot_de_passe_chiffre: string }>(
      `select id, mot_de_passe_chiffre from propositions where nom = $1 and statut = 'en_ligne'`, [nom],
    );
    const l = res.rows[0];
    return l ? { id: l.id, motDePasseChiffre: l.mot_de_passe_chiffre } : null;
  }

  async creer(c: ChampsProposition, par: string): Promise<PageProposition | 'adresse_prise'> {
    try {
      const res = await this.pool.query<LignePage>(
        `insert into propositions (nom, entreprise, siren, site, reglages, cree_par, modifie_par)
         values ($1, $2, $3, $4, $5::jsonb, $6, $6) returning ${COLONNES_PAGE}`,
        [c.nom, c.entreprise, c.siren, c.site, JSON.stringify(c.reglages), par],
      );
      return page(res.rows[0]!);
    } catch (err) {
      return adressePrise(err);
    }
  }

  async enregistrer(id: string, version: number, c: ChampsProposition, par: string): Promise<PageProposition | 'depassee' | 'adresse_prise'> {
    try {
      const res = await this.pool.query<LignePage>(
        `update propositions set nom = $3, entreprise = $4, siren = $5, site = $6, reglages = $7::jsonb, devis_a_jour = (devis is null),
                version = version + 1, modifie_par = $8, modifie_le = now()
          where id = $1 and version = $2 returning ${COLONNES_PAGE}`,
        [id, version, c.nom, c.entreprise, c.siren, c.site, JSON.stringify(c.reglages), par],
      );
      return res.rows[0] ? page(res.rows[0]) : 'depassee';
    } catch (err) {
      return adressePrise(err);
    }
  }

  async mettreEnLigne(id: string, version: number, motDePasseChiffre: string, par: string): Promise<PageProposition | null> {
    const res = await this.pool.query<LignePage>(
      `update propositions set statut = 'en_ligne', mot_de_passe_chiffre = coalesce(mot_de_passe_chiffre, $3),
              version = version + 1, modifie_par = $4, modifie_le = now()
        where id = $1 and version = $2 returning ${COLONNES_PAGE}`,
      [id, version, motDePasseChiffre, par],
    );
    return res.rows[0] ? page(res.rows[0]) : null;
  }

  async archiver(id: string, par: string): Promise<PageProposition | null> {
    const res = await this.pool.query<LignePage>(
      `update propositions set statut = 'archivee', version = version + 1, modifie_par = $2, modifie_le = now()
        where id = $1 returning ${COLONNES_PAGE}`,
      [id, par],
    );
    return res.rows[0] ? page(res.rows[0]) : null;
  }

  async changerMotDePasse(id: string, motDePasseChiffre: string, par: string): Promise<boolean> {
    const res = await this.pool.query(
      `update propositions set mot_de_passe_chiffre = $2, modifie_par = $3, modifie_le = now()
        where id = $1 and mot_de_passe_chiffre is not null`,
      [id, motDePasseChiffre, par],
    );
    return res.rowCount === 1;
  }

  async devisEnEcriture(id: string): Promise<void> {
    await this.pool.query('update propositions set devis_a_jour = false where id = $1', [id]);
  }

  async rangerDevis(id: string, e: EcritureDevis): Promise<void> {
    await this.pool.query(
      `update propositions set devis = $3::jsonb, anciens_devis = $4::jsonb, hypotheses = coalesce($5::jsonb, hypotheses),
              devis_a_jour = (version = $2 or $3::jsonb is null)
        where id = $1`,
      [id, e.version, e.devis && JSON.stringify(e.devis), JSON.stringify(e.anciensDevis), e.hypotheses && JSON.stringify(e.hypotheses)],
    );
  }

  /** `for update` : de deux remplacements simultanés, chacun rend la clé qu'il a vraiment remplacée. */
  async rangerLogo(id: string, logo: LogoRange | null): Promise<{ page: PageProposition; ancienne: string | null } | null> {
    const res = await this.pool.query<LignePage & { ancienne: string | null }>(
      `with avant as (select id as cible, logo_cle as ancienne from propositions where id = $1 for update)
       update propositions set logo_cle = $2, logo_type = $3 from avant where id = cible returning ${COLONNES_PAGE}, ancienne`,
      [id, logo?.cle ?? null, logo?.type ?? null],
    );
    const l = res.rows[0];
    return l ? { page: page(l), ancienne: l.ancienne } : null;
  }

  async documents(): Promise<DocumentRssi[]> {
    const res = await this.pool.query<LigneDocument>(`select ${COLONNES_DOCUMENT} from proposition_documents order by rang, ajoute_le, id`);
    return res.rows.map(document);
  }

  async ajouterDocument(d: Pick<DocumentRssi, 'titre' | 'groupe' | 'octets' | 'cle'>, par: string): Promise<DocumentRssi> {
    const res = await this.pool.query<LigneDocument>(
      `insert into proposition_documents (titre, groupe, octets, cle_objet, ajoute_par, rang)
       values ($1, $2, $3, $4, $5, (select coalesce(max(rang), 0) + 1 from proposition_documents)) returning ${COLONNES_DOCUMENT}`,
      [d.titre, d.groupe, d.octets, d.cle, par],
    );
    return document(res.rows[0]!);
  }

  async modifierDocument(id: string, patch: PatchDocument, par: string): Promise<{ document: DocumentRssi; ancienne: string | null } | null> {
    const res = await this.pool.query<LigneDocument & { ancienne: string }>(
      `with avant as (select id as cible, cle_objet as ancienne from proposition_documents where id = $1 for update)
       update proposition_documents set titre = coalesce($2, titre), groupe = coalesce($3, groupe),
              octets = coalesce($4, octets), cle_objet = coalesce($5, cle_objet),
              ajoute_par = case when $5::text is null then ajoute_par else $6 end,
              ajoute_le = case when $5::text is null then ajoute_le else now() end
         from avant where id = cible returning ${COLONNES_DOCUMENT}, ancienne`,
      [id, patch.titre ?? null, patch.groupe ?? null, patch.cle === undefined ? null : patch.octets, patch.cle ?? null, par],
    );
    const l = res.rows[0];
    return l ? { document: document(l), ancienne: l.ancienne === l.cle_objet ? null : l.ancienne } : null;
  }

  async retirerDocument(id: string): Promise<string | null> {
    const res = await this.pool.query<{ cle_objet: string }>('delete from proposition_documents where id = $1 returning cle_objet', [id]);
    return res.rows[0]?.cle_objet ?? null;
  }
}
