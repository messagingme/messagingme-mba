/**
 * LE NOM DE L'IA QUI A DEMANDÉ LE LIEN DE CONNEXION DU NUMÉRO (plan `2026-12-25-tunnel-numero-tous-assistants.md`,
 * « Le bon nom »). La personne a lu ce nom à l'autorisation (« Muse demande l'accès à votre espace ») ; le lien signé le
 * porte, et la page du lien l'affiche à la place de « Claude Code ».
 *
 * 🔴 CE NOM EST DÉCLARÉ PAR L'IA, DONC NON VÉRIFIÉ : n'importe qui enregistre un client sous le nom qu'il veut, et le
 * lien qu'il obtient écrirait ce nom sur notre page. Il ne passe donc que s'il ressemble à un nom, et à rien d'autre :
 * des lettres (toute écriture), quatre chiffres au plus (pas un numéro de téléphone), des espaces et une ponctuation
 * simple, 40 caractères au plus, sans rien qui se lise comme une adresse, et jamais notre propre nom. Tout le reste rend
 * `null`, et la page dit alors « votre IA ».
 *
 * Une seule fonction pour celui qui signe le lien (`src/mcp/`) et pour celle qui le lit (`web/lib/lien-numero.ts`) : la
 * page ne fait pas confiance à ce qu'elle lit dans un jeton qu'elle ne peut pas vérifier.
 */
export const LONGUEUR_MAX_NOM_IA = 40;

/** Lettres et accents de toute écriture, chiffres, espace, et la ponctuation qu'un nom de produit porte vraiment. */
const ALPHABET = /^[\p{L}\p{M}\p{Nd} .&'’-]+$/u;

/** Un point collé entre deux lettres ou chiffres se lit comme un nom de domaine (« exemple.com »). */
const ADRESSE = /[\p{L}\p{Nd}]\.[\p{L}]/u;

export function nomDIa(brut: unknown): string | null {
  if (typeof brut !== 'string') return null;
  const nom = brut.trim().replace(/\s+/g, ' ');
  if (nom === '' || [...nom].length > LONGUEUR_MAX_NOM_IA) return null;
  if (!ALPHABET.test(nom) || !/\p{L}/u.test(nom) || ADRESSE.test(nom)) return null;
  if ((nom.match(/\p{Nd}/gu) ?? []).length > 4) return null;
  // Notre nom, seul ou dans un autre (« Messaging Me Assistance ») : la page dirait que nous avons ouvert le lien.
  if (nom.toLowerCase().replace(/[^a-z]/g, '').includes('messagingme')) return null;
  return nom;
}
