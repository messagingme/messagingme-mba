import { createHash } from 'node:crypto';
import type { AccesPage } from '../auth/token';
import { journaliser } from '../lib/journal';
import { adresseValide, manquesAvantMiseEnLigne, type ReglagesPage } from '../../web/lib/partage/proposition';
import { memeMotDePasse, nouveauMotDePasse } from './mot-de-passe';
import { marqueDuLogo, type FichiersDesPages } from './fichiers';
import type { DevisDesPages } from './generation';
import { reglagesDeZero, reglagesRepris } from './reglages';
import type { ChampsProposition, DocumentRssi, EtatProposition, MagasinPropositions, PageProposition } from './store.pg';

/**
 * LES RÈGLES DES PAGES DE PROPOSITION (plan `docs/superpowers/plans/2026-12-22-pages-devis.md`) : ce que `/ops` peut faire
 * d'une page, et ce qu'il faut pour l'ouvrir.
 */
export interface PropositionsDeps {
  store: MagasinPropositions;
  chiffrer(clair: string): string;
  dechiffrer(chiffre: string): string;
  devis: DevisDesPages;
  fichiers: FichiersDesPages;
  maintenant?: () => Date;
}

type Issue<K extends string> = { issue: K };
type Incomplete = { issue: 'incomplete'; manques: string[] };

/** Ce que reçoit la page du client : rien de l'exploitation, ni SIREN, ni auteur, ni secret. */
export interface PagePublique {
  nom: string;
  entreprise: string;
  version: number;
  reglages: ReglagesPage;
  hypotheses: unknown;
  /** `aJour` à `false` : la page a changé depuis, le montant et le PDF ne sont plus les bons. */
  devis: { numero: string; montantMicroEur: number; ecritLe: string; aJour: boolean } | null;
  /** Change avec le logo, que la page va chercher à part. */
  logo: string | null;
  /** Les documents RSSI ; aucun quand la case de la page est décochée. */
  documents: Array<Pick<DocumentRssi, 'id' | 'titre' | 'groupe'>>;
}

/**
 * L'empreinte que porte le jeton d'une page : changer le mot de passe coupe les jetons déjà donnés.
 * 🔴 Celle du texte CHIFFRÉ, qui ne sort jamais d'ici. Un jeton se lit : l'empreinte du mot de passe, dont on devine le nom,
 * se retrouverait hors ligne en cent millions d'essais.
 */
const empreinte = (motDePasseChiffre: string): string => createHash('sha256').update(motDePasseChiffre).digest('hex').slice(0, 32);

export class Propositions {
  /** Ce qu'on déchiffre pour une page absente. Calculé au premier besoin : l'API démarre sans `ENCRYPTION_KEY`. */
  private leurre: string | null = null;

  constructor(private readonly deps: PropositionsDeps) {}

  private maintenant(): Date {
    return this.deps.maintenant?.() ?? new Date();
  }

  get devis(): DevisDesPages {
    return this.deps.devis;
  }

  get fichiers(): FichiersDesPages {
    return this.deps.fichiers;
  }

  documents(): Promise<DocumentRssi[]> {
    return this.deps.store.documents();
  }

  async pagePublique(p: PageProposition): Promise<PagePublique> {
    const documents = p.reglages.documentsRssi ? await this.documents() : [];
    return {
      nom: p.nom, entreprise: p.entreprise, version: p.version, reglages: p.reglages, hypotheses: p.hypotheses ?? {},
      devis: p.devis && { numero: p.devis.numero, montantMicroEur: p.devis.montantMicroEur, ecritLe: p.devis.ecritLe, aJour: p.devisAJour },
      logo: marqueDuLogo(p.logo), documents: documents.map(({ id, titre, groupe }) => ({ id, titre, groupe })),
    };
  }

  lister(): Promise<EtatProposition[]> {
    return this.deps.store.lister();
  }

  lire(id: string): Promise<PageProposition | null> {
    return this.deps.store.lire(id);
  }

  /**
   * Une page neuve, en brouillon. `depuis` : la page dont elle reprend les réglages. 🔴 Eux seuls : ni son client, ni son mot
   * de passe, ni ce que son client a réglé.
   */
  async creer(
    identite: Omit<ChampsProposition, 'reglages'>, depuis: string | null, par: string,
  ): Promise<{ issue: 'ok'; page: PageProposition } | Issue<'source_inconnue' | 'adresse_prise'>> {
    let reglages = reglagesDeZero(this.maintenant());
    if (depuis !== null) {
      const source = await this.deps.store.lire(depuis);
      if (!source) return { issue: 'source_inconnue' };
      reglages = reglagesRepris(source, this.maintenant());
    }
    const page = await this.deps.store.creer({ ...identite, reglages }, par);
    return page === 'adresse_prise' ? { issue: page } : { issue: 'ok', page };
  }

  /**
   * Enregistre la page lue en `version`. 🔴 En ligne, elle reste complète : son client l'a sous les yeux, et un prix vidé lui
   * montrerait un total faux.
   * 🔴 Dès qu'elle a un mot de passe, même archivée, elle garde son adresse : renommée pour un autre client, elle s'ouvrirait
   * avec le mot de passe du premier, qui lirait ses prix. Un autre client se fait par une copie.
   */
  async enregistrer(
    id: string, version: number, champs: ChampsProposition, par: string,
  ): Promise<{ issue: 'ok'; page: PageProposition } | Issue<'inconnue' | 'version' | 'adresse_prise' | 'adresse_figee'> | Incomplete> {
    const avant = await this.deps.store.lire(id);
    if (!avant) return { issue: 'inconnue' };
    if (avant.version !== version) return { issue: 'version' };
    if (avant.motDePasseChiffre !== null && champs.nom !== avant.nom) return { issue: 'adresse_figee' };
    if (avant.statut === 'en_ligne') {
      const manques = manquesAvantMiseEnLigne(champs);
      if (manques.length > 0) return { issue: 'incomplete', manques };
    }
    // L'écriture exige encore cette version : une mise en ligne arrivée entre-temps rend `depassee`.
    const page = await this.deps.store.enregistrer(id, version, champs, par);
    if (page === 'depassee') return { issue: 'version' };
    return page === 'adresse_prise' ? { issue: page } : { issue: 'ok', page };
  }

  /** Met en ligne la page lue en `version`. Une page qui revient de l'archive garde son mot de passe. */
  async mettreEnLigne(
    id: string, version: number, par: string,
  ): Promise<{ issue: 'ok'; page: PageProposition; motDePasse: string } | Issue<'inconnue' | 'version'> | Incomplete> {
    const avant = await this.deps.store.lire(id);
    if (!avant) return { issue: 'inconnue' };
    if (avant.version !== version) return { issue: 'version' };
    const manques = manquesAvantMiseEnLigne(avant);
    if (manques.length > 0) return { issue: 'incomplete', manques };
    const page = await this.deps.store.mettreEnLigne(id, version, this.deps.chiffrer(nouveauMotDePasse(avant.nom)), par);
    if (!page) return { issue: 'version' };
    return { issue: 'ok', page, motDePasse: this.deps.dechiffrer(page.motDePasseChiffre!) };
  }

  archiver(id: string, par: string): Promise<PageProposition | null> {
    return this.deps.store.archiver(id, par);
  }

  /** `null` : page inconnue, ou jamais mise en ligne. */
  async motDePasse(id: string): Promise<string | null> {
    const chiffre = (await this.deps.store.lire(id))?.motDePasseChiffre;
    return chiffre ? this.deps.dechiffrer(chiffre) : null;
  }

  async changerMotDePasse(id: string, par: string): Promise<string | null> {
    const page = await this.deps.store.lire(id);
    if (!page) return null;
    const nouveau = nouveauMotDePasse(page.nom);
    return (await this.deps.store.changerMotDePasse(id, this.deps.chiffrer(nouveau), par)) ? nouveau : null;
  }

  /**
   * Ouvre une page avec son mot de passe. 🔴 Adresse inconnue ou mal formée, brouillon, page archivée, mot de passe faux : la
   * même réponse, au même travail (une lecture, un déchiffrement, une comparaison). Une adresse devinée ne dit pas qu'une
   * entreprise est notre prospect.
   */
  async ouvrir(nom: string, saisi: string): Promise<{ page: PagePublique; acces: AccesPage } | null> {
    const cherche = nom.toLowerCase();
    // Aucune page n'a une adresse vide : ce qui n'a pas la forme d'une adresse se cherche quand même, sans atteindre la base tel quel.
    const trouve = await this.deps.store.accesDe(adresseValide(cherche) ? cherche : '');
    this.leurre ??= this.deps.chiffrer(nouveauMotDePasse('leurre'));
    const attendu = this.lisible(trouve?.motDePasseChiffre ?? this.leurre, trouve?.id);
    if (attendu === null || !memeMotDePasse(saisi, attendu) || trouve === null) return null;
    const acces = { page: trouve.id, empreinte: empreinte(trouve.motDePasseChiffre) };
    const page = await this.relire(cherche, acces);
    return page && { page, acces };
  }

  /** `null` : illisible, la clé a changé. 🔴 Répondu comme un mauvais mot de passe : une erreur 500 dirait que la page existe. */
  private lisible(chiffre: string, id: string | undefined): string | null {
    try {
      return this.deps.dechiffrer(chiffre);
    } catch (err) {
      journaliser('error', 'proposition_mot_de_passe_illisible', { id, err });
      return null;
    }
  }

  /** La page qu'un jeton ouvre encore : la bonne adresse, toujours en ligne, et le mot de passe pas changé depuis. */
  async relire(nom: string, acces: AccesPage): Promise<PagePublique | null> {
    const page = await this.deps.store.lire(acces.page);
    if (!page || page.nom !== nom.toLowerCase() || page.statut !== 'en_ligne' || page.motDePasseChiffre === null) return null;
    return empreinte(page.motDePasseChiffre) === acces.empreinte ? this.pagePublique(page) : null;
  }
}
