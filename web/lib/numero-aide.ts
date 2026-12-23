import type { Langue } from './locale';

/**
 * L'INDICATIF MIS D'OFFICE DANS LE CHAMP « votre numéro WhatsApp » (l'aide à la connexion, 2026-12-22) : celui de la région
 * du navigateur (`fr-BE`), sinon du pays de la langue affichée. Le client le voit et le corrige ; le serveur refuse un
 * numéro sans indicatif, jamais il ne le devine. L'anglais sans région, ou une région de plusieurs pays (`es-419`), ne
 * dit aucun pays : le champ garde le seul « + ».
 */
const INDICATIFS: Readonly<Record<string, string>> = {
  FR: '33', BE: '32', CH: '41', LU: '352', MC: '377', MA: '212', DZ: '213', TN: '216', SN: '221', CI: '225', CM: '237',
  RE: '262', GP: '590', MQ: '596', GF: '594', CA: '1', US: '1', GB: '44', IE: '353', AU: '61', NZ: '64', IN: '91', ZA: '27',
  NG: '234', AE: '971', ES: '34', MX: '52', AR: '54', CO: '57', CL: '56', PE: '51', EC: '593', UY: '598', BR: '55',
  PT: '351', AO: '244', MZ: '258', DE: '49', AT: '43', IT: '39', TR: '90',
};
const PAYS_DE_LA_LANGUE: Readonly<Partial<Record<Langue, string>>> = { fr: 'FR', es: 'ES', pt: 'BR', de: 'DE', it: 'IT', tr: 'TR' };

export function indicatifDepart(navigateur: string | null | undefined, langue: Langue): string {
  if (/[-_]\d{3}\b/.test(navigateur ?? '')) return '+';
  const region = /[-_]([a-z]{2})\b/i.exec(navigateur ?? '')?.[1]?.toUpperCase();
  const code = (region && INDICATIFS[region]) ?? INDICATIFS[PAYS_DE_LA_LANGUE[langue] ?? ''];
  return code ? `+${code} ` : '+';
}

/** Rien de saisi : le champ vide, ou l'indicatif seul. */
export const numeroVide = (saisi: string, depart: string): boolean => {
  const chiffres = saisi.replace(/\D/g, '');
  return chiffres === '' || chiffres === depart.replace(/\D/g, '');
};
