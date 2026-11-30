/**
 * Coupe un texte à `max` unités UTF-16 sans laisser de moitié de caractère à la fin (un emoji coupé en deux) : une moitié
 * isolée casse le JSON que Postgres relit (jsonb refuse une moitié de caractère) et le libellé que Meta affiche (relecture
 * de la livraison 7c du CSM virtuel).
 */
export function couperSansDemi(texte: string, max: number): string {
  if (texte.length <= max) return texte;
  const derniere = texte.charCodeAt(max - 1);
  return texte.slice(0, derniere >= 0xd800 && derniere <= 0xdbff ? max - 1 : max);
}
