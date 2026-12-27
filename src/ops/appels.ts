import type { CompteurDebit, LigneCompteur } from '../db/debit';
import { bornesDuJour, jourDeParis } from '../api/quotas';
import { addDays } from '../stats/range';
import {
  GARDER_JOUR_MS, PLAFOND_JOUR_DES_LE, PREFIXE_HEURES_D_APPELS, PREFIXE_JOURS_D_APPELS, plafondDuJourEnVigueur,
} from '../auth/plafond-jour';
import {
  plafondsDAppelsEffectifs, type LecteurReglagePlafond, type PlafondsAppelsParDefaut,
} from '../auth/plafond-espace';
import type { SourceOffres } from '../offres/offre.pg';
import { JOURS_PLEINS_APPELS, type LigneAppels, type VueAppels } from '../../web/lib/partage/appels';

/**
 * LE SUIVI DES APPELS DANS `/ops` (demande de Julien du 2026-12-27) : par espace, la moyenne par jour et le pic sur une
 * heure des appels à l'API et au MCP, lus dans les lignes que le plafond écrit et garde (`src/auth/plafond-jour.ts`).
 *
 * 🔴 DEUX LECTURES DU COMPTEUR EN TOUT, une par préfixe, jamais une par espace. Les clés se lisent sous les préfixes que
 * le plafond exporte, jamais recopiées : `tests/ops-appels.test.ts` écrit par le vrai plafond et relit par ici.
 *
 * Lecture d'exploitation cross-espace, sans filtre `tenant_id` : sa seule autorité est la session d'exploitation.
 */

const JOUR_MS = 86_400_000;
const HEURE_MS = 3_600_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ce que la vue sait d'un espace avant de compter : qui il est, et les plafonds que le limiteur lui applique. */
export interface EspaceDesAppels {
  id: string;
  code: string;
  nom: string;
  offre: string;
  plafondHeure: number | null;
  plafondJour: number | null;
}

/** La fenêtre de la vue : aujourd'hui (jour de Paris), ses jours pleins du plus ancien au plus récent, et son début. */
export function fenetreDesAppels(maintenantMs: number): { jour: string; pleins: string[]; debutMs: number } {
  const jour = jourDeParis(maintenantMs);
  const pleins = Array.from({ length: JOURS_PLEINS_APPELS }, (_, i) => addDays(jour, i - JOURS_PLEINS_APPELS));
  return { jour, pleins, debutMs: bornesDuJour(pleins[0]!).debutMs };
}

/** Une ligne du jour, lue sous son préfixe : `<espace>|<AAAA-MM-JJ>`. `null` pour une clé qui n'a pas cette forme. */
function ligneDuJour(l: LigneCompteur): { id: string; jour: string; n: number } | null {
  if (!l.cle.startsWith(PREFIXE_JOURS_D_APPELS)) return null;
  const [id, jour, ...reste] = l.cle.slice(PREFIXE_JOURS_D_APPELS.length).split('|');
  return id !== undefined && jour !== undefined && reste.length === 0 && UUID.test(id) && /^\d{4}-\d{2}-\d{2}$/.test(jour) ? { id: id.toLowerCase(), jour, n: l.n } : null;
}

/** Une ligne de l'heure, lue sous son préfixe : `<espace>`, sa fenêtre disant l'heure. */
function ligneDeLHeure(l: LigneCompteur): { id: string; debutMs: number; n: number } | null {
  if (!l.cle.startsWith(PREFIXE_HEURES_D_APPELS)) return null;
  const id = l.cle.slice(PREFIXE_HEURES_D_APPELS.length);
  return UUID.test(id) ? { id: id.toLowerCase(), debutMs: l.debutMs, n: l.n } : null;
}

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
  jours: readonly LigneCompteur[]; heures: readonly LigneCompteur[]; espaces: readonly EspaceDesAppels[]; maintenantMs: number;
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
      code: e.code, nom: e.nom, offre: e.offre, plafondHeure: e.plafondHeure, plafondJour: e.plafondJour,
      aujourdhui,
      moyenneJour: comptes.length === 0 ? null : Math.round(somme / comptes.length),
      joursComptes: comptes.length,
      picHeure: pic?.n ?? 0,
      picHeureLe: pic === null ? null : new Date(pic.debutMs).toISOString(),
      joursAuPlafond: e.plafondJour === null ? 0 : [...pleins, jour].filter((d) => (jours.get(d) ?? 0) >= e.plafondJour!).length,
      heuresAuPlafond: e.plafondHeure === null ? 0 : heures.filter((h) => h.n >= e.plafondHeure!).length,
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

/** Combien d'espaces se lisent à la fois (leur offre et leur réglage, en cache pour qui appelle l'API). */
const EN_VOL = 8;

/** Lit la vue. Lève si le compteur ou une offre ne répond pas : la route dit « illisible », jamais une liste vide. */
export async function lireLesAppels(d: LecteurDesAppelsDeps): Promise<VueAppels> {
  const maintenantMs = (d.maintenant ?? Date.now)();
  // Un jour de marge sur ce que le compteur garde : `lister` compare à l'horloge de la base, pas à celle de la copie.
  const [jours, heures] = await Promise.all([
    d.compteur.lister(PREFIXE_JOURS_D_APPELS, GARDER_JOUR_MS + 2 * JOUR_MS),
    d.compteur.lister(PREFIXE_HEURES_D_APPELS, (JOURS_PLEINS_APPELS + 1) * JOUR_MS + 2 * HEURE_MS),
  ]);
  const ids = espacesDeLaFenetre(jours, heures, maintenantMs);
  const noms = ids.length === 0 ? [] : await d.espaces.nommer(ids);
  const espaces: EspaceDesAppels[] = [];
  for (let i = 0; i < noms.length; i += EN_VOL) {
    espaces.push(...await Promise.all(noms.slice(i, i + EN_VOL).map(async (e): Promise<EspaceDesAppels> => {
      const [offre, reglage] = await Promise.all([d.offres.offreDe(e.id), d.reglages.reglage(e.id)]);
      const plafonds = plafondsDAppelsEffectifs(reglage, { ...offre.droits.limites, creeLe: offre.creeLe ?? null }, d.defauts, maintenantMs);
      return { id: e.id.toLowerCase(), code: e.code, nom: e.nom, offre: offre.offre, plafondHeure: plafonds.heure, plafondJour: plafonds.jour };
    })));
  }
  return vueDesAppels({
    jours, heures, espaces, maintenantMs,
    plafondsDesLe: plafondDuJourEnVigueur(maintenantMs) ? null : PLAFOND_JOUR_DES_LE,
    suiviEteint: d.defauts.jour === 0,
  });
}
