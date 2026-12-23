import { slugify } from './fields';

export interface ColumnSuggestion {
  header: string;
  target: 'phone' | 'name' | 'custom';
  /** Key du champ perso proposé quand target === 'custom'. */
  suggestedKey?: string;
}

/**
 * 🔴 Ce qu'on lit d'un nom de colonne, au plus. La reconnaissance tourne dans le fil principal, après la lecture du CSV par
 * le worker : un fichier piégé (un guillemet jamais fermé) n'a qu'un en-tête, de 660 000 caractères, et chaque alias le
 * redécoupait en mots. La boucle perdait 0,4 s sur la CI (`tests/http-import.test.ts`, rouge trois fois en deux jours). 255 :
 * le plus long nom de colonne d'un tableau Excel.
 */
const NOM_LU_MAX = 255;

function norm(h: string): string {
  return h
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// Attributs standard (colonnes du contact).
const STANDARD: Record<'phone' | 'name', string[]> = {
  phone: ['phone', 'telephone', 'tel', 'mobile', 'portable', 'whatsapp', 'gsm', 'msisdn', 'phone number', 'mobile number', 'numero de telephone', 'numero mobile'],
  // `name` = nom d'affichage (profile_name). Le prénom est traité à part pour ne pas écraser le nom.
  name: ['name', 'nom', 'fullname', 'contact', 'full name', 'nom complet', 'lastname', 'last name', 'nom de famille'],
};
// Prénom -> champ perso `prenom`. Vérifié avant `name` (« first name » contient le token « name »).
const PRENOM = ['prenom', 'firstname', 'first name', 'given name'];
// Alias ambigus : ne matchent phone que si l'en-tête normalisé est exactement ça
// (`numéro` seul -> phone, mais `numéro de commande` -> custom).
const PHONE_EXACT = ['numero', 'number', 'num'];
// Champs perso à key normalisée (reconnus mais stockés en custom).
const CUSTOM_KEYS: Record<string, string[]> = {
  email: ['email', 'mail', 'courriel', 'e mail', 'adresse mail'],
};

function matches(normalized: string, mots: ReadonlySet<string>, alias: string): boolean {
  // alias multi-mots : sous-chaîne ; alias mono-mot : match d'un token entier.
  return alias.includes(' ') ? normalized.includes(alias) : mots.has(alias);
}

/** Suggère une cible pour chaque en-tête CSV (alias FR + EN). */
export function recognizeColumns(headers: string[]): ColumnSuggestion[] {
  return headers.map((header) => {
    const lu = header.slice(0, NOM_LU_MAX);
    const n = norm(lu);
    const mots = new Set(n.split(' '));
    const un = (aliases: readonly string[]): boolean => aliases.some((a) => matches(n, mots, a));
    if (un(STANDARD.phone) || PHONE_EXACT.includes(n)) {
      return { header, target: 'phone' };
    }
    if (un(PRENOM)) {
      return { header, target: 'custom', suggestedKey: 'prenom' };
    }
    if (un(STANDARD.name)) {
      return { header, target: 'name' };
    }
    for (const [key, aliases] of Object.entries(CUSTOM_KEYS)) {
      if (un(aliases)) return { header, target: 'custom', suggestedKey: key };
    }
    return { header, target: 'custom', suggestedKey: slugify(lu) };
  });
}
