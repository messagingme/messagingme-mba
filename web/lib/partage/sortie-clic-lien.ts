/**
 * La sortie « A cliqué sur le lien » d'un bouton URL de template (Julien, 2026-11-30).
 *
 * 🔴 CE QU'ELLE RÉPARE. Un bouton lien ne renvoie RIEN à WhatsApp : le parcours qui attend sur le bloc n'en repart que
 * si le contact ÉCRIT. Mais notre redirection, elle, voit le clic passer (`GET /r/:code/:jeton`), et elle sait de quel
 * contact et de quel bouton il s'agit. Le clic peut donc faire repartir le parcours, exactement comme l'accusé `failed`
 * de Meta le fait par « En cas d'échec » (`SORTIE_NON_LIVRE`, 2026-11-20).
 *
 * UNE SORTIE PAR BOUTON, et son nom porte le rang du bouton dans la numérotation de META (celle de `tracked_links`,
 * donc celle que la redirection retrouve), jamais le rang parmi les seuls boutons lien : un template dont le premier
 * bouton est une réponse rapide et le second un lien se route sur le rang 1 des deux côtés.
 *
 * 🔴 ESPACE DE NOMS À PART, et c'est délibéré : `btn:<i>` est la sortie d'une RÉPONSE RAPIDE. Un index est soit l'un
 * soit l'autre, donc il n'y aurait pas de collision aujourd'hui ; mais « a cliqué sur le lien » et « a tapé Oui » sont
 * deux gestes différents (le dépôt les sépare déjà dans les mesures, `url_click` contre `reply_button`), et un bouton
 * qui passerait de lien à réponse rapide hériterait sinon de la branche de l'autre.
 */

/** Préfixe des poignées de clic. Hors de lui, aucune poignée ne commence par `clic:`. */
export const PREFIXE_CLIC_LIEN = 'clic:';

/**
 * La poignée du bouton visé, dans la numérotation de Meta. `cardIndex` non nul = bouton d'une carte de carousel,
 * nommé comme les sorties de carousel pour que les deux se lisent pareil.
 */
export function handleClicLien(cardIndex: number | null, buttonIndex: number): string {
  return cardIndex === null
    ? `${PREFIXE_CLIC_LIEN}btn:${buttonIndex}`
    : `${PREFIXE_CLIC_LIEN}card:${cardIndex}:btn:${buttonIndex}`;
}

/** Cette poignée est-elle une sortie de clic de lien ? Sert aux gardes qui ne doivent jamais la prendre pour une suite. */
export function estSortieClicLien(handle: string | null | undefined): boolean {
  return typeof handle === 'string' && handle.startsWith(PREFIXE_CLIC_LIEN);
}
