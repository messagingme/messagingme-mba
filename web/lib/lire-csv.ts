/**
 * Le texte d'un fichier CSV déposé, quel que soit l'encodage qu'Excel lui a donné.
 *
 * `File.text()` suppose toujours de l'UTF-8 : un CSV enregistré par Excel sous Windows (« CSV (séparateur : point-virgule) »)
 * est en Windows-1252, et chaque « é », « ï » devenait un « � », enregistré tel quel dans les fiches (vécu le 2026-12-10,
 * un import Eduservices). On lit donc en UTF-8 strict, et seulement s'il échoue, en Windows-1252 : un fichier UTF-8 ne
 * contient jamais de séquence invalide, un fichier Windows-1252 accentué presque toujours. La marque d'ordre (BOM) d'un
 * « CSV UTF-8 » d'Excel est retirée par le décodeur.
 */
export async function lireTexteCsv(fichier: Blob): Promise<string> {
  const octets = await fichier.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(octets);
  } catch {
    return new TextDecoder('windows-1252').decode(octets);
  }
}
