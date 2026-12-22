/**
 * CE QU'UN AGENT IA A LE DROIT DE LIRE D'UN CONTACT (décision de Julien du 2026-12-22 : « il faut pouvoir choisir et cocher
 * ce que l'agent va utiliser »). Commun au serveur, qui FILTRE (`lire_contact`, `src/agent/resolvers/mba.ts`), et à la
 * console, qui coche (mode Simple, onglet Outils) : une clé écrite d'un côté et lue autrement de l'autre ouvrirait une donnée
 * que le client croit fermée.
 *
 * Le choix se range dans `agent_tools.output_paths` de l'outil « Lire la fiche du contact ». 🔴 VIDE = TOUT : c'est l'état des
 * agents d'avant ce choix. « Rien » ne s'écrit donc jamais par une liste vide, il s'écrit en n'activant pas l'outil, et la
 * route refuse une liste vide.
 */
export const TOUS_LES_CHAMPS = 'champs:*';
export const TOUS_LES_CHAMPS_HUBSPOT = 'hubspot:*';
export const ETIQUETTES = 'etiquettes';
export const COMMANDES = 'commandes';
/** La dernière analyse de ses conversations et leur résumé. */
export const ECHANGES = 'echanges';
/** Le champ de fiche qui porte le lien de suivi Shopify (`CHAMP_LIEN_SUIVI`, `src/shopify/traitement.ts`). */
export const CHAMP_SUIVI = 'shopify_lien_suivi';

export const cleDeChamp = (cle: string): string => `champ:${cle}`;
export const SUIVI = cleDeChamp(CHAMP_SUIVI);

/** Tout, écrit en clair : le même effet qu'une liste vide, mais choisi. */
export const TOUTES_LES_DONNEES: readonly string[] = [TOUS_LES_CHAMPS, ETIQUETTES, TOUS_LES_CHAMPS_HUBSPOT, SUIVI, COMMANDES, ECHANGES];

export const DONNEES_MAX = 1000;
/**
 * Une donnée reconnue ; tout le reste est refusé à l'écriture. La clé d'un champ est libre : un import CSV n'en fait pas un
 * slug (`src/crm/import.ts`), et une clé refusée ici bloquerait la fin du mode Simple.
 */
export const DONNEE_RE = /^(?:champs:\*|hubspot:\*|etiquettes|commandes|echanges|champ:.{1,300})$/s;

/** Les champs importés de HubSpot (`cleChampHubspot`) : une carte à part, un joker à part. */
export const estChampHubspot = (cle: string): boolean => /^hs_(contact|deal|calc)_/.test(cle);

export interface DonneesPermises {
  /** Aucun choix enregistré : l'agent d'avant, qui lit tout. */
  tout: boolean;
  champ(cle: string): boolean;
  /** 🔴 Le nom de profil WhatsApp porte souvent les deux : décocher le prénom OU le nom de famille le retire. */
  nom: boolean;
  etiquettes: boolean;
  commandes: boolean;
  echanges: boolean;
}

/** 🔴 Une clé inconnue ne permet rien : elle ne ressemble à aucune donnée, elle n'en ouvre aucune. */
export function donneesPermises(lues: readonly string[]): DonneesPermises {
  if (lues.length === 0) {
    return { tout: true, champ: () => true, nom: true, etiquettes: true, commandes: true, echanges: true };
  }
  const s = new Set(lues);
  const champ = (cle: string): boolean => {
    if (s.has(cleDeChamp(cle))) return true;
    if (cle === CHAMP_SUIVI) return false;
    return s.has(estChampHubspot(cle) ? TOUS_LES_CHAMPS_HUBSPOT : TOUS_LES_CHAMPS);
  };
  return {
    tout: false, champ, nom: champ('prenom') && champ('nom_de_famille'),
    etiquettes: s.has(ETIQUETTES), commandes: s.has(COMMANDES), echanges: s.has(ECHANGES),
  };
}

/** Ce que l'écran propose de cocher dans CET espace, champ par champ. */
export interface DonneesDisponibles { champs: readonly string[]; hubspot: readonly string[]; autres: readonly string[] }

const casesDe = (d: DonneesDisponibles): string[] => [...[...d.champs, ...d.hubspot].map(cleDeChamp), ...d.autres];

/** Les cases cochées pour un choix enregistré : la même lecture que le filtre du serveur. */
export function casesCochees(lues: readonly string[], d: DonneesDisponibles): Set<string> {
  const p = donneesPermises(lues);
  const ouverte: Record<string, boolean> = {
    [ETIQUETTES]: p.etiquettes, [COMMANDES]: p.commandes, [ECHANGES]: p.echanges, [SUIVI]: p.champ(CHAMP_SUIVI),
  };
  const champs = [...d.champs, ...d.hubspot].filter((c) => p.champ(c)).map(cleDeChamp);
  return new Set([...champs, ...d.autres.filter((a) => ouverte[a] === true)]);
}

/**
 * Le choix à enregistrer. Tout ce qui est montré est coché : tout, y compris ce que l'espace branchera demain. Une famille
 * de champs entièrement cochée se range en joker, donc un champ créé ensuite y entre ; sinon ses champs un à un, et un champ
 * neuf reste dehors jusqu'à ce qu'on le coche.
 */
export function rangerDonnees(cochees: ReadonlySet<string>, d: DonneesDisponibles): string[] {
  if (casesDe(d).every((c) => cochees.has(c))) return [...TOUTES_LES_DONNEES];
  const famille = (champs: readonly string[], joker: string): string[] => {
    const cles = champs.map(cleDeChamp);
    return cles.length > 0 && cles.every((c) => cochees.has(c)) ? [joker] : cles.filter((c) => cochees.has(c));
  };
  return [...famille(d.champs, TOUS_LES_CHAMPS), ...famille(d.hubspot, TOUS_LES_CHAMPS_HUBSPOT), ...d.autres.filter((a) => cochees.has(a))];
}
