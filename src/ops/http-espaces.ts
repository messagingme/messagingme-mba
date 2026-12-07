/**
 * La charge HTTP de l'API PAR ESPACE (migration 0353, incident 12 du 2026-12-06). `latence-http.ts` dit quelle route
 * a peiné ; ceci dit QUI appelait : par espace authentifié, le nombre de requêtes, leur durée cumulée, la plus longue
 * et sa route. Même modèle : un accumulateur par copie, vidé en base chaque minute, et rien ici ne lève.
 */

/**
 * Au-delà de ce nombre d'espaces entre deux vidages, un espace NEUF n'est plus compté (ceux déjà là continuent). Le
 * trafic réel en tient quelques dizaines par minute ; la borne protège la mémoire et la table, pas la mesure.
 */
export const MAX_ESPACES_PAR_VIDAGE = 500;

/** Rétention en base : de quoi relire un incident de la semaine, pas plus. */
export const RETENTION_HTTP_ESPACES_JOURS = 7;

/** Un identifiant d'espace plausible : ce qui sort de cette forme (vide, trop long) n'est pas compté. */
const ESPACE_VALIDE = /^[0-9A-Za-z_-]{1,64}$/;

export interface LigneEspace {
  espace: string;
  requetes: number;
  sommeMs: number;
  maxMs: number;
  /** La route (le motif) de la plus longue requête. */
  routeMax: string;
}

export class MesureHttpEspaces {
  private lignes = new Map<string, LigneEspace>();

  enregistrer(espace: string | undefined, route: string | undefined, ms: number): void {
    if (espace === undefined || !ESPACE_VALIDE.test(espace)) return;
    const duree = Number.isFinite(ms) && ms > 0 ? ms : 0;
    let ligne = this.lignes.get(espace);
    if (!ligne) {
      if (this.lignes.size >= MAX_ESPACES_PAR_VIDAGE) return;
      ligne = { espace, requetes: 0, sommeMs: 0, maxMs: 0, routeMax: '' };
      this.lignes.set(espace, ligne);
    }
    ligne.requetes += 1;
    ligne.sommeMs += duree;
    if (ligne.requetes === 1 || duree > ligne.maxMs) {
      ligne.maxMs = duree;
      ligne.routeMax = route ?? '';
    }
  }

  /** Rend ce qui s'est accumulé et repart à vide. */
  vider(): LigneEspace[] {
    const lignes = [...this.lignes.values()];
    this.lignes = new Map();
    return lignes;
  }

  /** Remet des lignes qu'on n'a pas pu écrire, fusionnées avec ce qui s'est accumulé entre-temps. */
  reinjecter(lignes: LigneEspace[]): void {
    for (const l of lignes) {
      let courante = this.lignes.get(l.espace);
      if (!courante) {
        if (this.lignes.size >= MAX_ESPACES_PAR_VIDAGE) continue;
        courante = { espace: l.espace, requetes: 0, sommeMs: 0, maxMs: 0, routeMax: '' };
        this.lignes.set(l.espace, courante);
      }
      if (courante.requetes === 0 || l.maxMs > courante.maxMs) {
        courante.maxMs = l.maxMs;
        courante.routeMax = l.routeMax;
      }
      courante.requetes += l.requetes;
      courante.sommeMs += l.sommeMs;
    }
  }
}
