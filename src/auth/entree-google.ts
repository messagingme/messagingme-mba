import type { GoogleIdentity } from './google';
import { marquerConnexion, type CompteParAdresse, type ComptesAuthDep, type JournalCompte } from './comptes';
import { nomEspace } from '../user/nom-espace';
import type { OrigineEspace } from '../user/store.pg';
import type { Langue } from '../../web/lib/partage/langues';

type ComptesGoogle = Required<Pick<ComptesAuthDep, 'getByEmail' | 'retirerMotDePasseNonProuve'>> & Pick<ComptesAuthDep, 'createTenantWithAdmin' | 'touchLastLogin'>;

export interface EntreeGoogleDeps {
  verifyGoogle(idToken: string): Promise<GoogleIdentity | null>;
  comptes: ComptesGoogle;
  /** La ligne `connexion.reussie` d'un espace créé par Google ; absent (le consentement OAuth) : l'heure seule. */
  journalCompte?: JournalCompte;
}

export type ResultatEntreeGoogle =
  | { statut: 'invalide' }
  | { statut: 'inconnue'; identite: GoogleIdentity }
  | { statut: 'revoquee'; identite: GoogleIdentity }
  | { statut: 'ouverte'; identite: GoogleIdentity; comptes: CompteParAdresse[]; /** Un espace naît. */ nouveau: boolean; /** Son identité aussi : une personne retirée de son dernier espace garde la sienne. */ identiteNeuve: boolean };

const NOMS_ESPACE: Readonly<Record<Langue, { de(nom: string): string; sansNom: string }>> = {
  fr: { de: (nom) => `Espace de ${nom}`, sansNom: 'Mon espace' },
  en: { de: (nom) => `${nom}’s workspace`, sansNom: 'My workspace' },
  es: { de: (nom) => `Espacio de ${nom}`, sansNom: 'Mi espacio' },
  pt: { de: (nom) => `Espaço de ${nom}`, sansNom: 'Meu espaço' },
  de: { de: (nom) => `Arbeitsbereich von ${nom}`, sansNom: 'Mein Arbeitsbereich' },
  it: { de: (nom) => `Spazio di ${nom}`, sansNom: 'Il mio spazio' },
  // Le nom reste nu : un suffixe turc collé à un nom propre dépend de sa dernière voyelle.
  tr: { de: (nom) => `${nom} çalışma alanı`, sansNom: 'Çalışma alanım' },
  id: { de: (nom) => `Ruang kerja ${nom}`, sansNom: 'Ruang kerja saya' },
  ar: { de: (nom) => `مساحة عمل ${nom}`, sansNom: 'مساحة عملي' },
};

/** Le nom de l'espace qu'une adresse inconnue crée par Google, dans la langue de l'écran où elle s'est connectée. */
function nomDuNouvelEspace(identite: Pick<GoogleIdentity, 'name'>, langue: Langue): string {
  const nomGoogle = (identite.name ?? '').slice(0, 60).trim();
  const construit = nomEspace.safeParse(nomGoogle === '' ? '' : NOMS_ESPACE[langue].de(nomGoogle));
  return construit.success ? construit.data : NOMS_ESPACE[langue].sansNom;
}

/**
 * Vérifie l'identité Google, résout ses comptes actifs et, si une origine est fournie, crée l'espace d'une
 * adresse inconnue. Les adaptateurs HTTP gardent leurs réponses, leurs sessions et leurs preuves OAuth.
 * Sans `origine`, une adresse inconnue est seulement signalée : l'entrée Ops peut ainsi interdire toute création.
 * `langue` (lot 2b de l'aide à la connexion) : celle de l'écran, qui nomme l'espace créé et devient celle des e-mails
 * de l'identité qui naît ; sans effet sur une adresse connue. `provenance` : d'où vient la visite, gardée sur l'espace créé.
 */
export async function entrerParGoogle(
  deps: EntreeGoogleDeps,
  idToken: string,
  origine?: OrigineEspace,
  langue: Langue = 'fr',
  provenance: string | null = null,
): Promise<ResultatEntreeGoogle> {
  const identite = await deps.verifyGoogle(idToken);
  if (!identite?.emailVerified) return { statut: 'invalide' };

  const tous = await deps.comptes.getByEmail(identite.email);
  if (tous.length > 0) {
    await deps.comptes.retirerMotDePasseNonProuve(identite.email);
    const actifs = tous.filter((compte) => !compte.disabled);
    return actifs.length === 0
      ? { statut: 'revoquee', identite }
      : { statut: 'ouverte', identite, comptes: actifs, nouveau: false, identiteNeuve: false };
  }

  if (origine === undefined) return { statut: 'inconnue', identite };
  if (!deps.comptes.createTenantWithAdmin) throw new Error('entrerParGoogle : création d’espace non câblée');
  const tenantName = nomDuNouvelEspace(identite, langue);
  // Appel de méthode, jamais détaché : le store est une classe et y perdrait son `this`.
  const { tenantId, userId, identiteNeuve = false } = await deps.comptes.createTenantWithAdmin(
    tenantName,
    { email: identite.email, name: identite.name, passwordHash: null, langue },
    origine,
    provenance,
  );
  // L'identité peut précéder l'espace (un compte supprimé la laisse) : son mot de passe tombe aussi, le compte neuf ouvert.
  await deps.comptes.retirerMotDePasseNonProuve(identite.email);
  marquerConnexion(deps, userId, 'google');
  return {
    statut: 'ouverte',
    identite,
    nouveau: true,
    identiteNeuve,
    comptes: [{ id: userId, tenantId, tenantName, role: 'admin', disabled: false }],
  };
}
