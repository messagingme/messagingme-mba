import { setTimeout as dormir } from 'node:timers/promises';
import type { VerrousCourts } from '../db/verrous-courts';
import { journaliser } from '../lib/journal';
import { accorderHypotheses, calculer, ecartsAuDepart } from '../../web/lib/partage/proposition';
import { lireEntreprise } from './annuaire';
import { PanneExterne } from './appel-externe';
import { contenuDuDevis } from './devis';
import { memeMotDePasse } from './mot-de-passe';
import type { DevisPennylane, Pennylane } from './pennylane';
import type { DevisRange, MagasinPropositions, PageProposition } from './store.pg';

/**
 * LE DEVIS D'UNE PAGE DE PROPOSITION. Une page a UN devis vivant : on le réécrit tant qu'il est en attente, on n'y touche plus
 * dès qu'il est accepté ou facturé, et un devis mort (refusé, expiré, archivé, supprimé) laisse la place à un neuf.
 */
export interface DevisDesPagesDeps {
  store: MagasinPropositions;
  verrous: VerrousCourts;
  /** `null` tant que `PENNYLANE_TOKEN` et `PROPOSITIONS_CODE_EQUIPE` ne sont pas posés tous les deux. */
  comptabilite: { api: Pennylane; codeEquipe: string } | null;
  annuaire?: typeof lireEntreprise;
  maintenant?: () => Date;
  attendre?: (ms: number) => Promise<unknown>;
}

/** Tous les appels d'une écriture tiennent dans ce délai, plus court que le bail : le verrou ne tombe jamais sous un appel en cours. */
const DELAI_MS = 45_000;
const BAIL_MS = 60_000;
/** `/ops` attend l'état du devis avant de montrer la page : on préfère vite celui de la dernière fois. */
const DELAI_LECTURE_MS = 4_000;
/** Pennylane refait le PDF environ une seconde après l'écriture : servi plus tôt, il montrerait les montants d'avant. */
const PDF_PRET_MS = 3_000;

export type IssueDevis = 'ok' | 'inconnue' | 'en_cours' | 'ferme' | 'siren_introuvable' | 'panne' | 'pas_configure';
/** `page` : relue après coup, avec son devis tel qu'il est maintenant. */
export interface ResultatDevis { issue: IssueDevis; page: PageProposition | null }
/** Ce que le client a réglé, quand il demande un devis ; `null` pour suivre seulement un changement fait dans `/ops`. */
type Demande = { recues: unknown } | null;

const estFerme = (d: Pick<DevisRange, 'statut'>) => d.statut === 'accepte' || d.statut === 'facture';
const estVivant = (d: Pick<DevisRange, 'statut'>) => d.statut === 'en_attente' || estFerme(d);
/** Un devis déjà rangé, tel que Pennylane le dit maintenant (`null` : il n'existe plus). 🔴 Son montant aussi : c'est celui du PDF. */
const selonPennylane = (range: DevisRange, lu: DevisPennylane | null): DevisRange =>
  ({ ...range, ...(lu ? { statut: lu.statut, montantMicroEur: lu.montantMicroEur } : { statut: 'supprime' as const }) });

/** Propre à la page, à son client et au rang du devis : c'est elle qui retrouve un devis créé dont la réponse s'est perdue. */
const reference = (page: string, client: string, rang: number) => `proposition-${page}-${client}-${rang}`;

export class DevisDesPages {
  constructor(private readonly deps: DevisDesPagesDeps) {}

  codeJuste(saisi: string): boolean {
    return this.deps.comptabilite !== null && memeMotDePasse(saisi, this.deps.comptabilite.codeEquipe);
  }

  get configure(): boolean {
    return this.deps.comptabilite !== null;
  }

  /** Le devis de la page, avec ce que son client a réglé. Réécrit celui qui existe, en crée un sinon. */
  generer(id: string, recues: unknown): Promise<ResultatDevis> {
    return this.ecrire(id, { recues });
  }

  /**
   * Après un changement fait dans `/ops` : le devis en retard prend les nouveaux prix, avec les derniers réglages du client. N'en
   * crée jamais. 🔴 Celui d'une page hors ligne attend qu'elle y revienne : on peut y vider un prix, et il partirait gratuit.
   */
  async suivre(id: string): Promise<ResultatDevis> {
    const page = await this.deps.store.lire(id);
    if (page?.devis && !page.devisAJour && page.statut === 'en_ligne') return this.ecrire(id, null);
    return { issue: page ? 'ok' : 'inconnue', page };
  }

  private async ecrire(id: string, demande: Demande): Promise<ResultatDevis> {
    const issue = await this.sousVerrou(id, demande);
    return { issue, page: await this.deps.store.lire(id) };
  }

  private async sousVerrou(id: string, demande: Demande): Promise<IssueDevis> {
    const { store, verrous, comptabilite } = this.deps;
    if (!comptabilite) return 'pas_configure';
    const prise = await verrous.prendre([[`proposition-devis:${id}`, BAIL_MS]]);
    if (!prise) return 'en_cours';
    try {
      // Relue sous le verrou : une demande finie à l'instant a pu créer le devis qu'on allait créer.
      const page = await store.lire(id);
      return page?.statut === 'en_ligne' ? await this.accorder(page, demande, comptabilite.api, AbortSignal.timeout(DELAI_MS)) : 'inconnue';
    } catch (err) {
      if (!(err instanceof PanneExterne)) throw err;
      journaliser('error', 'proposition_devis_panne', { id, err });
      return 'panne';
    } finally {
      await verrous.relacher(prise).catch((err: unknown) => journaliser('warn', 'proposition_devis_verrou', { id, err }));
    }
  }

  private async accorder(page: PageProposition, demande: Demande, api: Pennylane, signal: AbortSignal): Promise<IssueDevis> {
    const { store } = this.deps;
    let anciensDevis = page.anciensDevis;
    const vu = (d: DevisPennylane): DevisRange =>
      ({ id: d.id, numero: d.numero, statut: d.statut, montantMicroEur: d.montantMicroEur, ecritLe: this.maintenant().toISOString() });
    const ranger = (devis: DevisRange | null, hypotheses: Record<string, unknown> | null = null) =>
      store.rangerDevis(page.id, { version: page.version, devis, anciensDevis, hypotheses });

    let devis = page.devis && await api.lireDevis(page.devis.id, signal);
    if (page.devis && (!devis || !estVivant(devis))) {
      anciensDevis = [...anciensDevis, selonPennylane(page.devis, devis)];
      devis = null;
    }
    if (page.devis && devis && estFerme(devis)) {
      await ranger(selonPennylane(page.devis, devis));
      return 'ferme';
    }
    if (!devis && !demande) {
      await ranger(null);
      return 'ok';
    }

    const client = page.siren && (await api.clientParSiren(page.siren, signal) ?? await this.creerClient(page.siren, api, signal));
    if (!client) return 'siren_introuvable';
    // Un devis créé dont la réponse s'est perdue existe chez Pennylane, et la page l'ignore : le reprendre, pas en faire un second.
    const suivante = () => reference(page.id, client, anciensDevis.length + 1);
    while (!devis) {
      const perdu = await api.devisParReference(client, suivante(), signal);
      if (!perdu) break;
      if (estVivant(perdu)) devis = perdu;
      else anciensDevis = [...anciensDevis, vu(perdu)];
    }
    if (devis && estFerme(devis)) {
      await ranger(vu(devis));
      return 'ferme';
    }

    const hypotheses = accorderHypotheses(page.reglages, demande ? demande.recues : page.hypotheses);
    const contenu = contenuDuDevis(page, hypotheses, this.maintenant());
    const ecrit = devis
      ? await api.reecrireDevis(devis.id, client, contenu, signal, () => store.devisEnEcriture(page.id))
      : await api.creerDevis(client, suivante(), contenu, signal);
    const attendu = calculer(page.reglages, hypotheses).totalMicroEur;
    // Le client a vu l'un, il signerait l'autre. Le devis reste rangé : c'est lui qui engage, et la page montre son montant.
    if (ecrit.montantMicroEur !== attendu) {
      journaliser('error', 'proposition_devis_ecart', { id: page.id, numero: ecrit.numero, devisMicroEur: ecrit.montantMicroEur, pageMicroEur: attendu });
    }
    journaliser('warn', 'proposition_devis', { geste: devis ? 'reecrit' : 'cree', id: page.id, numero: ecrit.numero, demande: demande !== null });
    await ranger(vu(ecrit), demande && ecartsAuDepart(page.reglages, hypotheses));
    return 'ok';
  }

  private async creerClient(siren: string, api: Pennylane, signal: AbortSignal): Promise<string | null> {
    const entreprise = await (this.deps.annuaire ?? lireEntreprise)(siren, signal);
    return entreprise && api.creerClient(entreprise, signal);
  }

  /** Le PDF du devis de la page. 🔴 Jamais celui d'un devis qui n'a pas suivi les derniers prix. */
  async pdf(id: string): Promise<{ issue: 'ok'; numero: string; pdf: Buffer } | { issue: 'aucun' | 'pas_a_jour' | 'panne' | 'pas_configure' }> {
    const page = await this.deps.store.lire(id);
    if (!page?.devis) return { issue: 'aucun' };
    if (!page.devisAJour) return { issue: 'pas_a_jour' };
    if (!this.deps.comptabilite) return { issue: 'pas_configure' };
    const reste = new Date(page.devis.ecritLe).getTime() + PDF_PRET_MS - this.maintenant().getTime();
    if (reste > 0) await (this.deps.attendre ?? dormir)(Math.min(reste, PDF_PRET_MS));
    try {
      const signal = AbortSignal.timeout(DELAI_MS);
      const lu = await this.deps.comptabilite.api.lireDevis(page.devis.id, signal);
      return lu ? { issue: 'ok', numero: lu.numero, pdf: await this.deps.comptabilite.api.pdf(lu, signal) } : { issue: 'aucun' };
    } catch (err) {
      if (!(err instanceof PanneExterne)) throw err;
      journaliser('error', 'proposition_devis_panne', { id, err });
      return { issue: 'panne' };
    }
  }

  /** La page avec l'état ACTUEL de son devis, pour que `/ops` dise avant d'enregistrer qu'un devis accepté ne suivra pas. N'écrit rien. */
  async relire(page: PageProposition): Promise<PageProposition> {
    if (!page.devis || !this.deps.comptabilite) return page;
    try {
      const lu = await this.deps.comptabilite.api.lireDevis(page.devis.id, AbortSignal.timeout(DELAI_LECTURE_MS));
      return { ...page, devis: selonPennylane(page.devis, lu) };
    } catch (err) {
      if (!(err instanceof PanneExterne)) throw err;
      return page;
    }
  }

  private maintenant(): Date {
    return this.deps.maintenant?.() ?? new Date();
  }
}
