/**
 * Comment le nom d'un client est établi (lot 15) : recopié par nous (Claude, Claude Code), prouvé par le domaine de sa
 * fiche d'identité (ChatGPT), ou déclaré par l'application qui s'est enregistrée (Cursor, VS Code).
 */
export type MarqueClient = 'epingle' | 'domaine' | 'declaree';

type Traduire = (fr: string, en: string) => string;

/**
 * Ce qui se dit d'un client à côté de son nom, partout où il s'affiche (« Applications autorisées », provenance d'une
 * clé ou d'une adresse, et la page du oui de mise en ligne, où Claude prépare leur révocation : B10, livraison 6b) : un
 * nom DÉCLARÉ se dit tel, et l'hôte où il reçoit son code se montre. 🔴 Un client enregistré peut se déclarer « Claude
 * Code » : la mention « non vérifié » ne doit manquer à aucun de ces écrans. `null` : rien à dire.
 */
export function provenanceClient(marque: MarqueClient | undefined, hote: string | null | undefined, t: Traduire): string | null {
  const mentions = [marque === 'declaree' ? t('non vérifié', 'unverified') : null, hote ? t(`retour vers ${hote}`, `returns to ${hote}`) : null]
    .filter((x): x is string => x !== null);
  return mentions.length === 0 ? null : mentions.join(' · ');
}
