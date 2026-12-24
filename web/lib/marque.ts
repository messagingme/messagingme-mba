/**
 * LA MARQUE AFFICHÉE (marque blanche, lot 2), dans un `.ts` pur : le contexte React vit dans `marque-contexte.tsx`.
 *
 * Trois cas. Chez nous (`null`), rien ne change. Sous l'adresse d'une agence, ou dans l'espace d'un de ses marchands, sa
 * marque. Et tant qu'on ne sait pas, ou si elle n'en a pas de validée, une console NEUTRE : jamais la nôtre à sa place.
 */
export interface Marque {
  nom: string; couleur: string; emailSupport: string; logo: string | null; icone: string | null;
  /** La phrase de la page de connexion ; le menu à la couleur de l'agence ; sa page d'aide. */
  accueil: string | null; menuFonce: boolean; lienAide: string | null;
  /** Son propre domaine (0383), en plus de son adresse neutre. */
  domainePropre: string | null;
}

/** Figé au build, comme toute variable `NEXT_PUBLIC_*`. Vide : aucune agence n'a d'adresse, rien ne change. */
export const DOMAINE_AGENCES = process.env.NEXT_PUBLIC_DOMAINE_AGENCES ?? '';
export const NOM_NEUTRE = 'Console';
const NOTRE_NOM = 'Messaging Me';

/**
 * NOS adresses ; toute AUTRE est celle d'une agence, son adresse neutre ou son propre domaine, que ce build ne peut pas connaître.
 * 🔴 Un nom inconnu tombe donc sur la console neutre, jamais sur la nôtre. ⚠️ `next.config.mjs` porte la même expression, tenue
 * égale par `web/lib/marque.test.ts`.
 */
export const NOS_HOTES = '(?:localhost|127\\.0\\.0\\.1|(?:[a-z0-9-]+\\.)*messagingme\\.app|[a-z0-9-]+\\.vercel\\.app)';
const NOTRE_HOTE = new RegExp(`^${NOS_HOTES}$`);
export function estAdresseDAgence(hote: string, domaine: string = DOMAINE_AGENCES): boolean {
  return domaine !== '' && hote !== '' && !NOTRE_HOTE.test(hote.toLowerCase());
}
/** La console ouverte sous le domaine propre d'une agence (`app.son-agence.fr`), et non sous son adresse neutre. */
export function estDomainePropre(hote: string, domaine: string = DOMAINE_AGENCES): boolean {
  return estAdresseDAgence(hote, domaine) && !hote.toLowerCase().endsWith(`.${domaine}`);
}

/** Une marque telle que l'API la rend ; son logo devient une adresse complète. Une réponse incomplète n'en est pas une. */
export function lireMarque(v: unknown, base: string): Marque | null {
  const m = v as Partial<Record<keyof Marque, unknown>> | null | undefined;
  if (typeof m?.nom !== 'string' || m.nom === '' || typeof m.couleur !== 'string' || !/^#[0-9a-f]{6}$/i.test(m.couleur)) return null;
  const image = (x: unknown): string | null => (typeof x === 'string' && x.startsWith('/marque/logo/') ? `${base}${x}` : null);
  return {
    nom: m.nom, couleur: m.couleur, emailSupport: typeof m.emailSupport === 'string' ? m.emailSupport : '',
    logo: image(m.logo), icone: image(m.icone),
    accueil: typeof m.accueil === 'string' && m.accueil !== '' ? m.accueil : null, menuFonce: m.menuFonce === true,
    lienAide: typeof m.lienAide === 'string' && m.lienAide.startsWith('https://') ? m.lienAide : null,
    domainePropre: typeof m.domainePropre === 'string' && /^[a-z0-9.-]+$/.test(m.domainePropre) ? m.domainePropre : null,
  };
}

/** Notre nom dans un texte, remplacé par celui qu'on affiche. `null` : chez nous, le texte passe tel quel. */
export function nommer(texte: string, nom: string | null): string {
  return nom === null ? texte : texte.replaceAll(NOTRE_NOM, () => nom);
}

/** Le même nom pour les fonctions ordinaires (`dire`, `ici`, les erreurs de `http.ts`), posé par le contexte. */
let affiche: string | null = DOMAINE_AGENCES === '' ? null : NOM_NEUTRE;
export const poserNomAffiche = (nom: string | null): void => { affiche = nom; };
export const nommerIci = (texte: string): string => nommer(texte, affiche);

type Rvb = readonly [number, number, number];
const lireRvb = (hex: string): Rvb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as unknown as Rvb;
const vers = (c: Rvb, cible: number, part: number): Rvb => c.map((x) => Math.round(x + (cible - x) * part)) as unknown as Rvb;
/** Le contraste d'un texte blanc sur cette couleur (WCAG). */
export function contrasteSurBlanc(c: Rvb): number {
  const [r, v, b] = c.map((x) => { const s = x / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }) as unknown as Rvb;
  return 1.05 / (0.2126 * r + 0.7152 * v + 0.0722 * b + 0.05);
}

/**
 * L'échelle d'accent d'une agence, en « r v b » pour les variables CSS de `brand`. 🔴 La 600 porte un texte blanc et se lit
 * sur blanc : une couleur trop claire est foncée jusqu'à 4,5:1, sinon un jaune rendrait chaque bouton illisible.
 */
export function echelleDe(couleur: string): Record<string, string> {
  let base = lireRvb(couleur);
  while (contrasteSurBlanc(base) < 4.5) base = vers(base, 0, 0.05);
  const nuances: Record<string, Rvb> = {
    50: vers(base, 255, 0.92), 100: vers(base, 255, 0.8), 200: vers(base, 255, 0.6), 300: vers(base, 255, 0.4), 400: vers(base, 255, 0.2),
    500: vers(base, 255, 0.1), 600: base, 700: vers(base, 0, 0.22), 800: vers(base, 0, 0.45), 900: vers(base, 0, 0.68),
  };
  return Object.fromEntries(Object.entries(nuances).map(([n, c]) => [n, c.join(' ')]));
}
