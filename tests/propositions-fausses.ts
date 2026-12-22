import { randomBytes, randomUUID } from 'node:crypto';
import type { AuthRouteDeps } from '../src/auth/routes';
import { decryptSecret, encryptSecret } from '../src/crypto/secretbox';
import { FichiersDesPages, type FichiersDesPagesDeps } from '../src/propositions/fichiers';
import { DevisDesPages, type DevisDesPagesDeps } from '../src/propositions/generation';
import { Pennylane } from '../src/propositions/pennylane';
import { Propositions } from '../src/propositions/service';
import type { DocumentRssi, MagasinPropositions, PageProposition } from '../src/propositions/store.pg';
import type { PropositionsPubliquesDeps } from '../src/http/propositions';
import { buildServer, type ServerDeps } from '../src/server';
import type { ReglagesPage } from '../web/lib/partage/proposition';
import { FakeQueue } from './fake-queue';
import { magasinFaux } from './magasin-objets-faux';
import { FauxPennylane, JETON } from './pennylane-faux';
import { verrousEnMemoire } from './verrous';

const EUR = 1_000_000;

/** 🔴 Ce dépôt est public : l'entreprise, les prix et les volumes sont INVENTÉS, jamais ceux d'une vraie page. */
export const reglagesInventes = (): ReglagesPage => ({
  format: 1,
  calendrier: { dureeTotale: 6, miseEnPlace: 3, debut: '2027-03' },
  miseEnPlace: {
    cartes: [{ titre: 'Cadrage', points: ['Revue des attendus chez {entreprise}'] }],
    prixJourneeMicroEur: 800 * EUR,
    joursParSemaine: 1,
    options: [{ id: 'renfort', nom: 'Renfort technique', joursParSemaine: 0.5 }],
    formation: { sessions: 2, heuresParSession: 1.5, prixHeureMicroEur: 90 * EUR },
  },
  licence: {
    prixMensuelMicroEur: 250 * EUR,
    utilisateursInclus: 3, prixUtilisateurMicroEur: 12 * EUR,
    conversationsIncluses: 8000, tranche: 2000, prixTrancheMicroEur: 40 * EUR,
    heuresCsmIncluses: 4, prixHeureCsmMicroEur: 75 * EUR,
    jetonsInclusMicroEur: 10 * EUR, jetonsParTrancheMicroEur: 5 * EUR,
  },
  messages: { prixMarketingMicroEur: 70_000, prixUtilityMicroEur: 30_000, prixServiceMicroEur: 20_000, gratuitsParMois: 500 },
  cas: [
    { id: 'promo', nom: 'Promotions', description: '', destinataires: 'clients', categorie: 'marketing', periode: 'an',
      volumeAnnuel: 48_000, delivrance: 90, reponse: 10, echanges: 4 },
    { id: 'suivi', nom: 'Suivi de commande', description: '', destinataires: 'acheteurs', categorie: 'utility', periode: 'mois',
      volumeAnnuel: 24_000, delivrance: 95, reponse: 20, echanges: 2 },
  ],
  documentsRssi: true,
});

/**
 * Les pages en mémoire, aux règles de `PgPropositionsStore` : une adresse est unique, archivée comprise, et une écriture qui
 * porte une version n'a lieu que si elle est encore celle de la page. Le vrai SQL est joué par
 * `tests/integration/propositions.integration.test.ts`.
 */
export class PropositionsEnMemoire implements MagasinPropositions {
  readonly pages = new Map<string, PageProposition>();
  readonly rssi: DocumentRssi[] = [];

  private prise(nom: string, sauf?: string): boolean {
    return [...this.pages.values()].some((p) => p.nom === nom && p.id !== sauf);
  }

  private ecrire(p: PageProposition): PageProposition {
    this.pages.set(p.id, structuredClone(p));
    return structuredClone(p);
  }

  async lister() {
    return [...this.pages.values()].map(({ reglages: _r, hypotheses: _h, motDePasseChiffre: _m, anciensDevis: _a, logo: _l, ...p }) => structuredClone(p));
  }

  async lire(id: string) {
    const p = this.pages.get(id);
    return p ? structuredClone(p) : null;
  }

  async accesDe(nom: string) {
    const p = [...this.pages.values()].find((x) => x.nom === nom && x.statut === 'en_ligne');
    return p && p.motDePasseChiffre !== null ? { id: p.id, motDePasseChiffre: p.motDePasseChiffre } : null;
  }

  async creer(p: Parameters<MagasinPropositions['creer']>[0], par: string) {
    if (this.prise(p.nom)) return 'adresse_prise' as const;
    const le = new Date('2027-01-15T09:00:00Z');
    return this.ecrire({
      ...p, id: randomUUID(), statut: 'brouillon', version: 1, hypotheses: null, motDePasseChiffre: null, devis: null, devisAJour: true, anciensDevis: [], logo: null,
      creePar: par, creeLe: le, modifiePar: par, modifieLe: le,
    });
  }

  async enregistrer(id: string, version: number, champs: Parameters<MagasinPropositions['enregistrer']>[2], par: string) {
    const p = this.pages.get(id);
    if (!p || p.version !== version) return 'depassee' as const;
    if (this.prise(champs.nom, id)) return 'adresse_prise' as const;
    return this.ecrire({ ...p, ...champs, version: version + 1, modifiePar: par, devisAJour: p.devis === null });
  }

  async mettreEnLigne(id: string, version: number, motDePasseChiffre: string, par: string) {
    const p = this.pages.get(id);
    if (!p || p.version !== version) return null;
    return this.ecrire({ ...p, statut: 'en_ligne', motDePasseChiffre: p.motDePasseChiffre ?? motDePasseChiffre, version: version + 1, modifiePar: par });
  }

  async archiver(id: string, par: string) {
    const p = this.pages.get(id);
    return p ? this.ecrire({ ...p, statut: 'archivee', version: p.version + 1, modifiePar: par }) : null;
  }

  async changerMotDePasse(id: string, motDePasseChiffre: string, par: string) {
    const p = this.pages.get(id);
    if (!p || p.motDePasseChiffre === null) return false;
    this.ecrire({ ...p, motDePasseChiffre, modifiePar: par });
    return true;
  }

  async devisEnEcriture(id: string) {
    const p = this.pages.get(id);
    if (p) this.ecrire({ ...p, devisAJour: false });
  }

  async rangerDevis(id: string, e: Parameters<MagasinPropositions['rangerDevis']>[1]) {
    const p = this.pages.get(id);
    if (!p) return;
    this.ecrire({
      ...p, devis: e.devis, anciensDevis: e.anciensDevis, hypotheses: e.hypotheses ?? p.hypotheses, devisAJour: p.version === e.version || e.devis === null,
    });
  }

  async rangerLogo(id: string, logo: PageProposition['logo']) {
    const p = this.pages.get(id);
    return p ? { page: this.ecrire({ ...p, logo }), ancienne: p.logo?.cle ?? null } : null;
  }

  async documents() {
    return structuredClone(this.rssi);
  }

  async ajouterDocument(d: Parameters<MagasinPropositions['ajouterDocument']>[0], par: string) {
    const document = { ...d, id: randomUUID(), ajoutePar: par, ajouteLe: new Date('2027-01-15T09:00:00Z') };
    this.rssi.push(document);
    return structuredClone(document);
  }

  async modifierDocument(id: string, patch: Parameters<MagasinPropositions['modifierDocument']>[1], par: string) {
    const d = this.rssi.find((x) => x.id === id);
    if (!d) return null;
    const ancienne = d.cle;
    Object.assign(d, patch, patch.cle === undefined ? {} : { ajoutePar: par });
    return { document: structuredClone(d), ancienne: d.cle === ancienne ? null : ancienne };
  }

  async retirerDocument(id: string) {
    const i = this.rssi.findIndex((x) => x.id === id);
    return i < 0 ? null : this.rssi.splice(i, 1)[0]!.cle;
  }
}

export const CODE_EQUIPE = 'Code-Invente';

/** Le vrai serveur avec les pages de proposition, le vrai chiffrement, une comptabilité et un stockage en mémoire, et l'horloge au 15 janvier 2027. */
export function monterPropositions(
  auth: AuthRouteDeps, autres: Partial<ServerDeps> = {}, devis: Partial<DevisDesPagesDeps> = {}, fichiers: Partial<FichiersDesPagesDeps> = {},
) {
  const store = new PropositionsEnMemoire();
  const { magasin, objets } = magasinFaux();
  const cle = randomBytes(32).toString('hex');
  const compte = { dechiffrements: 0 };
  const pennylane = new FauxPennylane();
  const propositions = new Propositions({
    store,
    devis: new DevisDesPages({
      store, verrous: verrousEnMemoire(), comptabilite: { api: new Pennylane(JETON, pennylane.fetch), codeEquipe: CODE_EQUIPE },
      annuaire: async (siren) => ({ siren, nom: 'EXEMPLE SA', adresse: '1 rue du Test', codePostal: '75001', ville: 'PARIS' }),
      maintenant: () => new Date('2027-01-15T09:00:00Z'), attendre: async () => undefined, ...devis,
    }),
    fichiers: new FichiersDesPages({ store, objets: magasin, chercher: async () => null, ...fichiers }),
    chiffrer: (clair) => encryptSecret(clair, cle),
    dechiffrer: (chiffre) => { compte.dechiffrements += 1; return decryptSecret(chiffre, cle); },
    maintenant: () => new Date('2027-01-15T09:00:00Z'),
  });
  const publiques: PropositionsPubliquesDeps = { propositions, secret: auth.secret, alerter: () => undefined };
  const server = buildServer({ queue: new FakeQueue(), auth, opsPropositions: propositions, propositionsPubliques: publiques, ...autres });
  return { server, store, objets, propositions, compte, pennylane, publiques };
}
