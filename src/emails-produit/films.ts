import type { Langue as LangueCatalogue } from './catalogue';

/**
 * LES FILMS DES E-MAILS D'AIDE (demande de Julien, 2026-12-23) : un film par blocage relevé dans la fenêtre de Meta, montré
 * dans l'e-mail qui répond à CE blocage. Comme la ligne d'aide, il vient du code, jamais de `/ops`.
 *
 * 🔴 L'AFFICHE EST UN JPG : Gmail retire les autres formats que JPG et PNG. Et un film se publie AVANT le code qui le cite :
 * un e-mail parti avec une vidéo absente ne se rattrape pas (`tests/emails-produit-films.test.ts` exige les fichiers).
 * Montage : `~/messagingme-videos/videos/aide-emails-connexion/monter.cjs`.
 */
export interface FilmEmail {
  readonly video: Readonly<Record<LangueCatalogue, string>>;
  readonly affiche: Readonly<Record<LangueCatalogue, string>>;
  readonly secondes: number;
  /** Il montre l'application WhatsApp Business gardée : faux pour qui prend un numéro fourni ou relie le sien par l'API. */
  readonly application?: true;
}

const VITRINE = 'https://app.messagingme.fr/films/';
const surLaVitrine = (nom: string, ext: 'mp4' | 'jpg') => ({ fr: `${VITRINE}${nom}.${ext}`, en: `${VITRINE}${nom}-en.${ext}` });
const film = (nom: string, secondes: number): FilmEmail => ({ video: surLaVitrine(nom, 'mp4'), affiche: surLaVitrine(nom, 'jpg'), secondes });

export const FILMS = {
  parcours: { ...film('connexion-parcours', 108), application: true },
  code: { ...film('connexion-code', 87), application: true },
  compte: film('connexion-compte', 44),
  /** Le film de bienvenue du centre d'aide, avec une affiche à lui. */
  demarrer: { video: surLaVitrine('aide-bien-demarrer', 'mp4'), affiche: surLaVitrine('bienvenue-email', 'jpg'), secondes: 71 },
  /** Le même parcours fait depuis un téléphone : celui de la console (`ConseilOrdinateur`), vertical. */
  telephone: {
    video: { fr: 'https://console.messagingme.app/films/connecter-telephone.mp4', en: 'https://console.messagingme.app/films/connecter-telephone.en.mp4' },
    affiche: surLaVitrine('connexion-telephone', 'jpg'),
    secondes: 85,
    application: true,
  },
} as const satisfies Record<string, FilmEmail>;

/**
 * Le film d'un modèle, et celui de la même étape faite depuis un téléphone, quand il existe. `siApplication` : l'e-mail part
 * sans qu'on sache quel chemin la personne prendra, et le lien dit donc à qui le film s'adresse.
 */
export interface FilmsDuModele { readonly ordinateur: FilmEmail; readonly telephone?: FilmEmail; readonly siApplication?: true }

/**
 * L'appareil et le chemin de la personne, figés à l'émission avec les valeurs (comme le fuseau). Absents : l'ordinateur, et
 * l'application gardée, le chemin de 30 espaces sur 32 en trente jours.
 */
export const CLE_APPAREIL = '_appareil';
export const TELEPHONE = 'telephone';
export const CLE_VOIE = '_voie';
export const SANS_APPLICATION = 'sans_application';

/**
 * A-t-elle essayé depuis un téléphone ? 🔴 Un Android qui demande la « version ordinateur » s'annonce Linux : 8 espaces sur
 * 32 en trente jours, quand aucun client n'est sous Linux. Un iPad suit le film de l'ordinateur : il affiche le code QR, et
 * c'est un autre appareil qui le scanne. Un iPhone en « version ordinateur » s'annonce Mac, rien ne l'en distingue : l'autre
 * film, proposé dessous, le rattrape.
 */
export function estUnTelephone(agent: string | null | undefined): boolean {
  return !!agent && !/iPad|Windows|Macintosh|CrOS/.test(agent) && /iPhone|Android|Linux/.test(agent);
}

/** « 1 min 48 », « 44 s » : la même écriture dans toutes les langues. */
export function dureeLisible(secondes: number): string {
  const m = Math.floor(secondes / 60);
  const s = secondes % 60;
  if (m === 0) return `${s} s`;
  return s === 0 ? `${m} min` : `${m} min ${String(s).padStart(2, '0')}`;
}
