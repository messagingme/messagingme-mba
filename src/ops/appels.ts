import type { CompteurDebit, LigneCompteur } from '../db/debit';
import { bornesDuJour, jourDeParis } from '../api/quotas';
import { addDays } from '../stats/range';
import {
  GARDER_JOUR_MS, PLAFOND_JOUR_DES_LE, PREFIXE_HEURES_D_APPELS, PREFIXE_JOURS_D_APPELS, lireCleDeLHeure, lireCleDuJour, plafondDuJourEnVigueur,
} from '../auth/plafond-jour';
import {
  plafondsDAppelsEffectifs, type LecteurReglagePlafond, type PlafondsAppelsParDefaut,
} from '../auth/plafond-espace';
import { GARDER_MOIS_MS, PREFIXE_MOIS_D_APPELS, lireCleDuMois } from '../auth/plafond-mois';
import { moisDeParis } from '../offres/compteurs';
import type { SourceOffres } from '../offres/offre.pg';
import { JOURS_PLEINS_APPELS, type LigneAppels, type VueAppels } from '../../web/lib/partage/appels';

/**
 * LE SUIVI DES APPELS DANS `/ops` (demande de Julien du 2026-12-27) : par espace, la moyenne par jour et le pic sur une
 * heure des appels à l'API et au MCP, lus dans les lignes que le plafond écrit et garde (`src/auth/plafond-jour.ts`).
 *
 * 🔴 TROIS LECTURES DU COMPTEUR EN TOUT, une par préfixe, jamais une par espace. Les clés se lisent sous les préfixes que
 * le plafond exporte, jamais recopiées : `tests/ops-appels.test.ts` écrit par le vrai plafond et relit par ici.
 *
 * Lecture d'exploitation cross-espace, sans filtre `tenant_id` : sa seule autorité est la session d'exploitation.
 */

const JOUR_MS = 86_400_000;
const HEURE_MS = 3_600_000;

/** Les plafonds d'appels d'un espace à un instant : `null` = aucun. */
export interface PlafondsDUnInstant {
  heure: number | null;
  jour: number | null;
  mois: number | null;
}

/** Ce que la vue sait d'un espace avant de compter : qui il est, et les plafonds que le limiteur lui applique. */
export interface EspaceDesAppels {
  id: string;
  code: string;
  nom: string;
  offre: string;
  /** Les plafonds à l'instant de la lecture : ceux que l'écran montre. */
  plafondHeure: number | null;
  plafondJour: number | null;
  plafondMois: number | null;
  /**
   * Les plafonds qui s'appliquaient à un instant PASSÉ de la fenêtre (`plafondsDAppelsEffectifs`, donc le plancher de
   * l'heure et la date d'application du jour). 🔴 Un jour ou une heure n'est « au plafond » que contre le plafond de CE
   * moment-là : avant la date d'application, et pendant les 24 premières heures d'un espace, l'heure valait 500 et le
   * jour n'avait pas de plafond. Les juger contre le plafond d'aujourd'hui ferait dire qu'un client a été bloqué alors que
   * rien ne lui a été refusé. L'offre et le réglage sont ceux d'aujourd'hui : un changement d'offre n'est pas rejoué.
   */
  plafondsLe(instantMs: number): PlafondsDUnInstant;
}

/** La fenêtre de la vue : aujourd'hui (jour de Paris), ses jours pleins du plus ancien au plus récent, et son début. */
export function fenetreDesAppels(maintenantMs: number): { jour: string; pleins: string[]; debutMs: number } {
  const jour = jourDeParis(maintenantMs);
  const pleins = Array.from({ length: JOURS_PLEINS_APPELS }, (_, i) => addDays(jour, i - JOURS_PLEINS_APPELS));
  return { jour, pleins, debutMs: bornesDuJour(pleins[0]!).debutMs };
}

/** Une ligne du jour et une ligne de l'heure, relues par les lecteurs du plafond (`src/auth/plafond-jour.ts`). */
const ligneDuJour = (l: LigneCompteur): { id: string; jour: string; n: number } | null => {
  const j = lireCleDuJour(l);
  return j === null ? null : { id: j.tenantId, jour: j.jour, n: j.n };
};
const ligneDeLHeure = (l: LigneCompteur): { id: string; debutMs: number; n: number } | null => {
  const h = lireCleDeLHeure(l);
  return h === null ? null : { id: h.tenantId, debutMs: h.debutMs, n: h.n };
};

/** Les espaces qui ont au moins un appel compté dans la fenêtre, aujourd'hui compris. */
export function espacesDeLaFenetre(jours: readonly LigneCompteur[], heures: readonly LigneCompteur[], maintenantMs: number): string[] {
  const { pleins, debutMs } = fenetreDesAppels(maintenantMs);
  const premier = pleins[0]!;
  const ids = new Set<string>();
  for (const l of jours) { const j = ligneDuJour(l); if (j && j.n > 0 && j.jour >= premier) ids.add(j.id); }
  for (const l of heures) { const h = ligneDeLHeure(l); if (h && h.n > 0 && h.debutMs >= debutMs) ids.add(h.id); }
  return [...ids];
}

/**
 * La vue, calculée sur les lignes lues. Pure : `tests/ops-appels.test.ts` la joue sur un jeu de lignes connu.
 * Un espace absent de `espaces` (supprimé depuis ses appels) n'a pas de ligne.
 */
export function vueDesAppels(o: {
  jours: readonly LigneCompteur[]; heures: readonly LigneCompteur[]; mois: readonly LigneCompteur[]; espaces: readonly EspaceDesAppels[]; maintenantMs: number;
  plafondsDesLe: string | null; suiviEteint: boolean;
}): VueAppels {
  const { jour, pleins, debutMs } = fenetreDesAppels(o.maintenantMs);
  const parJour = new Map<string, Map<string, number>>();
  for (const l of o.jours) {
    const j = ligneDuJour(l);
    if (!j) continue;
    const m = parJour.get(j.id) ?? new Map<string, number>();
    m.set(j.jour, (m.get(j.jour) ?? 0) + j.n);
    parJour.set(j.id, m);
  }
  const ceMois = moisDeParis(o.maintenantMs);
  const duMois = new Map<string, number>();
  for (const l of o.mois) {
    const m = lireCleDuMois(l);
    if (m && m.mois === ceMois) duMois.set(m.tenantId, (duMois.get(m.tenantId) ?? 0) + m.n);
  }
  const parHeure = new Map<string, Array<{ debutMs: number; n: number }>>();
  for (const l of o.heures) {
    const h = ligneDeLHeure(l);
    if (!h || h.debutMs < debutMs) continue;
    const liste = parHeure.get(h.id) ?? [];
    liste.push({ debutMs: h.debutMs, n: h.n });
    parHeure.set(h.id, liste);
  }

  const lignes: LigneAppels[] = o.espaces.map((e) => {
    const jours = parJour.get(e.id) ?? new Map<string, number>();
    const heures = parHeure.get(e.id) ?? [];
    // Le premier jour où l'espace a une ligne, sur tout ce que le compteur garde : avant lui, aucun jour ne compte.
    const premier = [...jours.keys()].sort()[0];
    const comptes = premier === undefined ? [] : pleins.filter((d) => d >= premier);
    const somme = comptes.reduce((t, d) => t + (jours.get(d) ?? 0), 0);
    const pic = heures.reduce<{ debutMs: number; n: number } | null>((a, b) => (a === null || b.n > a.n ? b : a), null);
    const aujourdhui = jours.get(jour) ?? 0;
    return {
      code: e.code, nom: e.nom, offre: e.offre, plafondHeure: e.plafondHeure, plafondJour: e.plafondJour, plafondMois: e.plafondMois,
      aujourdhui,
      // Le mois n'est compté que pour un espace plafonné, dès l'application du plafond : ailleurs, inconnu plutôt que zéro.
      ceMois: e.plafondMois === null ? null : duMois.get(e.id) ?? 0,
      moyenneJour: comptes.length === 0 ? null : Math.round(somme / comptes.length),
      joursComptes: comptes.length,
      picHeure: pic?.n ?? 0,
      picHeureLe: pic === null ? null : new Date(pic.debutMs).toISOString(),
      // Chaque jour et chaque heure contre le plafond qui s'appliquait ALORS (`plafondsLe`), jamais contre celui d'aujourd'hui.
      joursAuPlafond: [...pleins, jour].filter((d) => {
        const plafond = e.plafondsLe(bornesDuJour(d).debutMs).jour;
        return plafond !== null && (jours.get(d) ?? 0) >= plafond;
      }).length,
      heuresAuPlafond: heures.filter((h) => {
        const plafond = e.plafondsLe(h.debutMs).heure;
        return plafond !== null && h.n >= plafond;
      }).length,
    };
  });
  const poids = (l: LigneAppels): number => l.moyenneJour ?? l.aujourdhui;
  lignes.sort((a, b) => poids(b) - poids(a) || b.aujourdhui - a.aujourdhui || a.code.localeCompare(b.code));
  return {
    genereLe: new Date(o.maintenantMs).toISOString(), jour, depuis: pleins[0]!, jusqua: pleins[pleins.length - 1]!,
    plafondsDesLe: o.plafondsDesLe, suiviEteint: o.suiviEteint, espaces: lignes,
  };
}

export interface LecteurDesAppelsDeps {
  /** Le nom et le code public des espaces, en UNE lecture ; un espace supprimé depuis n'y est pas. */
  espaces: { nommer(ids: readonly string[]): Promise<Array<{ id: string; code: string; nom: string }>> };
  /** L'offre, les droits et la création de chaque espace : le cache du serveur, celui que lit le limiteur. */
  offres: SourceOffres;
  /** Le réglage du plafond de chaque espace (`/ops`), dans le cache du limiteur. */
  reglages: LecteurReglagePlafond;
  /** Les défauts de la configuration, levier d'urgence compris. */
  defauts: PlafondsAppelsParDefaut;
  /** Le compteur partagé : les lignes du jour et de l'heure, sous les préfixes que le plafond écrit. */
  compteur: Pick<CompteurDebit, 'lister'>;
  maintenant?: () => number;
}

/**
 * Combien d'espaces se lisent à la fois (leur offre et leur réglage, en cache pour qui appelle l'API) : deux lectures par
 * espace, donc huit requêtes au plus, sur un pool que `/v1` partage.
 */
const EN_VOL = 4;

/**
 * Lit la vue. Lève si le compteur ne répond pas, ou la lecture des noms : la route dit « illisible », jamais une liste
 * vide. Une OFFRE illisible, elle, ne lève pas : le cache des offres rend « entreprise », sans limite
 * (`OFFRE_ILLISIBLE`, `src/offres/cache.ts`), et la ligne de l'espace se lit ainsi le temps de la panne, que le
 * journal signale. Un réglage illisible retombe de même sur le dernier connu, sinon sur les défauts.
 */
export async function lireLesAppels(d: LecteurDesAppelsDeps): Promise<VueAppels> {
  const maintenantMs = (d.maintenant ?? Date.now)();
  // Un jour de marge sur ce que le compteur garde : `lister` compare à l'horloge de la base, pas à celle de la copie.
  const [mois, jours, heures] = await Promise.all([
    d.compteur.lister(PREFIXE_MOIS_D_APPELS, GARDER_MOIS_MS),
    d.compteur.lister(PREFIXE_JOURS_D_APPELS, GARDER_JOUR_MS + 2 * JOUR_MS),
    d.compteur.lister(PREFIXE_HEURES_D_APPELS, (JOURS_PLEINS_APPELS + 1) * JOUR_MS + 2 * HEURE_MS),
  ]);
  const ids = espacesDeLaFenetre(jours, heures, maintenantMs);
  const noms = ids.length === 0 ? [] : await d.espaces.nommer(ids);
  const espaces: EspaceDesAppels[] = [];
  for (let i = 0; i < noms.length; i += EN_VOL) {
    espaces.push(...await Promise.all(noms.slice(i, i + EN_VOL).map(async (e): Promise<EspaceDesAppels> => {
      const [offre, reglage] = await Promise.all([d.offres.offreDe(e.id), d.reglages.reglage(e.id)]);
      const limites = { ...offre.droits.limites, creeLe: offre.creeLe ?? null };
      // La règle du limiteur, rejouée à l'instant voulu : celui de la lecture pour l'écran, celui de chaque jour et de
      // chaque heure pour dire s'ils ont atteint leur plafond.
      const plafondsLe = (instantMs: number): PlafondsDUnInstant => plafondsDAppelsEffectifs(reglage, limites, d.defauts, instantMs);
      const plafonds = plafondsLe(maintenantMs);
      return { id: e.id.toLowerCase(), code: e.code, nom: e.nom, offre: offre.offre, plafondHeure: plafonds.heure, plafondJour: plafonds.jour, plafondMois: plafonds.mois, plafondsLe };
    })));
  }
  return vueDesAppels({
    jours, heures, mois, espaces, maintenantMs,
    plafondsDesLe: plafondDuJourEnVigueur(maintenantMs) ? null : PLAFOND_JOUR_DES_LE,
    suiviEteint: d.defauts.jour === 0,
  });
}
