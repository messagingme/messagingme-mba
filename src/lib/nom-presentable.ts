/**
 * UN NOM QUI PART DANS UN E-MAIL DE NOTRE DOMAINE D'ENVOI : le nom d'une agence, de sa marque, d'un espace, de qui invite. Chacun
 * se choisit librement et arrive chez une personne qui ne l'a pas choisi : il ne se fait passer ni pour WhatsApp, ni pour Meta,
 * ni pour nous, et ne porte ni lien ni numéro à rappeler.
 *
 * Deux usages, une seule règle : la SAISIE d'une marque refuse avec sa phrase (`src/agences/marque.ts`), l'ENVOI écarte le nom
 * (`nomPresentable`). 🔴 L'envoi ne se fie pas à la saisie : un nom écrit avant ces règles, ou par un chemin qui ne les applique
 * pas (le nom d'un espace, d'un membre, d'une agence sans marque), n'entre pas davantage dans l'e-mail.
 */

/** Contrôle, format et largeur nulle (`src/user/nom-espace.ts`) : un texte invisible ou à l'envers. Le retour à la ligne reste permis. */
export const INVISIBLE = /(?!\n)[<>\p{Cc}\p{Cf}\p{Zl}\p{Zp}\u115F\u1160\u3164\uFFA0]/u;

/**
 * 🔴 Une messagerie rend CLIQUABLE un nom de domaine nu (« connexion-espace.com »), sans `https` ni barre, et une seule lettre
 * suffit devant le point (« t.me/x », « x.com »). Aucun `mot.mot` n'entre, quitte à refuser « prêt.Merci » ou « J.Paul » sans espace.
 */
export const LIEN = /https?:|www[.。．｡]|[\p{L}\p{N}-]+[.。．｡]\p{L}{2,}/iu;

/** Un numéro à rappeler : neuf chiffres ou plus, quels que soient leurs séparateurs. « 2019-2026 » en a huit. */
export const NUMERO = /(?:\p{Nd}[\s.()/+-]*){9,}/u;

/** Les marques qu'un nom ne prend pas : écrites collées, sans casse ni accent, telles que `lettresLues` les rend. */
const USURPE = /whatsapp|facebook|instagram|messagingme/;

/**
 * La lettre latine qu'un œil lit : les sosies cyrilliques et grecs (par leur minuscule, la majuscule y mène), les petites
 * capitales, et les chiffres mis pour une lettre. La pleine largeur et les alphabets mathématiques tombent avec `NFKD`.
 */
const SOSIES: ReadonlyMap<string, string> = new Map(Object.entries({
  а: 'a', в: 'b', е: 'e', к: 'k', м: 'm', н: 'h', о: 'o', р: 'p', с: 'c', т: 't', у: 'y', х: 'x', ѕ: 's', і: 'i', ј: 'j', һ: 'h',
  ԁ: 'd', ԛ: 'q', ԝ: 'w', ӏ: 'l',
  α: 'a', β: 'b', ε: 'e', ζ: 'z', η: 'h', ι: 'i', κ: 'k', μ: 'm', ν: 'n', ο: 'o', ρ: 'p', τ: 't', υ: 'y', χ: 'x', ω: 'w',
  ᴀ: 'a', ʙ: 'b', ᴄ: 'c', ᴅ: 'd', ᴇ: 'e', ꜰ: 'f', ɢ: 'g', ʜ: 'h', ɪ: 'i', ᴊ: 'j', ᴋ: 'k', ʟ: 'l', ᴍ: 'm', ɴ: 'n', ᴏ: 'o', ᴘ: 'p',
  ʀ: 'r', ꜱ: 's', ᴛ: 't', ᴜ: 'u', ᴠ: 'v', ᴡ: 'w', ʏ: 'y', ᴢ: 'z', ı: 'i', ɑ: 'a', ɡ: 'g',
  0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't',
}));

/** Les mots d'un nom tels qu'un œil les lit : sans casse ni accent, chaque sosie ramené à sa lettre latine. */
function motsLus(nom: string): string[] {
  const lu = [...nom.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()].map((c) => SOSIES.get(c) ?? c).join('');
  return lu.split(/[^\p{L}\p{N}]+/u).filter((mot) => mot !== '');
}

/**
 * Ce nom se fait-il passer pour WhatsApp, pour Meta ou pour nous ? Lu collé (« What's App », « Face-book ») et par ses sosies
 * (« WhatsАpp » au А cyrillique, « Faceb00k »). « Meta » se refuse en mot entier : « Meta Business » oui, « Metaverse » non.
 */
export function usurpe(nom: string): boolean {
  const mots = motsLus(nom);
  const colle = mots.join('');
  return USURPE.test(colle) || colle === 'meta' || mots.includes('meta');
}

const ALPHABETS = [/\p{Script=Latin}/u, /\p{Script=Cyrillic}/u, /\p{Script=Greek}/u];

/** Un mot qui mêle deux alphabets se lit d'une façon et s'écrit d'une autre. « Agence Москва », deux mots entiers, passe. */
export function meleDeuxAlphabets(nom: string): boolean {
  return nom.normalize('NFKC').split(/[^\p{L}]+/u).some((mot) => ALPHABETS.filter((a) => a.test(mot)).length > 1);
}

/** Ce nom peut-il partir dans un e-mail de notre domaine d'envoi ? Le filet de l'envoi : il écarte, il ne corrige pas. */
export function nomPresentable(nom: string | null | undefined): nom is string {
  return typeof nom === 'string' && nom.trim() !== '' && !INVISIBLE.test(nom) && !nom.includes('\n') && !LIEN.test(nom)
    && !NUMERO.test(nom) && !usurpe(nom) && !meleDeuxAlphabets(nom);
}
