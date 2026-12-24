/**
 * UN VISITEUR DU CHAT DU SITE, RECONNU À SON ADRESSE. Son identifiant (`contacts.visiteur_id`) est aussi le `wa_id` de sa
 * conversation : `site_` et trente-deux caractères. Partagé par l'API (`src/crm/identity.ts`) et la console.
 */
export const PREFIXE_VISITEUR = 'site_';

export function estAdresseDeVisiteur(adresse: string): boolean {
  return adresse.trim().startsWith(PREFIXE_VISITEUR);
}

/** De quoi distinguer deux visiteurs qui n'ont pas dit leur nom : les quatre premiers caractères de leur identifiant. */
export const codeDuVisiteur = (adresse: string): string => adresse.trim().slice(PREFIXE_VISITEUR.length, PREFIXE_VISITEUR.length + 4);

/**
 * Sous quel nom montrer un contact qui n'a pas donné le sien : « Visiteur » et son code sur le site, son numéro ailleurs. En
 * français puis en anglais, pour `profileName ?? t(...nomSansProfil(waId))`. 🔴 Le nom de la personne ne passe jamais par `t`,
 * qui chercherait à le traduire.
 */
export function nomSansProfil(waId: string): [string, string] {
  if (!estAdresseDeVisiteur(waId)) return [`+${waId}`, `+${waId}`];
  const code = codeDuVisiteur(waId);
  return [`Visiteur ${code}`, `Visitor ${code}`];
}

/** Le nom d'une FICHE : celui de la personne, sinon son adresse (numéro ou compte WhatsApp), sinon « Visiteur » et son code. */
export function nomDeLaFiche(
  c: { profileName: string | null; phoneE164: string | null; bsuid?: string | null; visiteurId?: string },
  t: (fr: string, en: string) => string,
): string {
  return c.profileName ?? c.phoneE164 ?? c.bsuid ?? (c.visiteurId ? t(...nomSansProfil(c.visiteurId)) : '-');
}

/**
 * Ce qu'on tape pour retrouver un visiteur, c'est ce que la liste montre de lui : « Visiteur 3f9a », « 3f9a », ou son identifiant
 * entier. Rendu en début d'adresse ; `null` quand le texte ne le désigne pas. La loupe de l'Inbox s'en sert des deux côtés.
 */
export function debutDAdresseCherche(texte: string): string | null {
  const m = /^(?:(?:visiteur|visitor)(?:\s+([0-9a-f]{0,32}))?|(?:site_)?([0-9a-f]{4,32}))$/i.exec(texte.trim());
  return m ? `${PREFIXE_VISITEUR}${(m[1] ?? m[2] ?? '').toLowerCase()}` : null;
}
