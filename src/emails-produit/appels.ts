import { journaliser } from '../lib/journal';
import type { CompteurDebit } from '../db/debit';
import { jourDeParis } from '../api/quotas';
import { PREFIXE_HEURES_D_APPELS, PREFIXE_JOURS_D_APPELS, lireCleDeLHeure, lireCleDuJour } from '../auth/plafond-jour';
import { GARDER_MOIS_MS, PREFIXE_MOIS_D_APPELS, lireCleDuMois } from '../auth/plafond-mois';
import { plafondsDAppelsEffectifs, type PlafondsAppelsParDefaut, type ReglagePlafondApi } from '../auth/plafond-espace';
import { DROITS, ORDRE_DES_OFFRES } from '../offres/offres';
import type { SourceOffres } from '../offres/offre.pg';
import { moisDeParis } from '../offres/compteurs';
import type { EmetteurEmails } from './emission';

/**
 * LES E-MAILS DES PLAFONDS D'APPELS (décisions de Julien du 2026-12-27, plan
 * `docs/superpowers/plans/2026-12-27-plafond-appels-jour.md`) : dès qu'un espace Free ou Solo bute sur son plafond
 * d'appels, un e-mail le dit, avec la formule suivante et la page Offre.
 * - **Le jour atteint** (`limite_appels_100`, `limite_appels_solo_100`) : CHAQUE jour où l'espace atteint son plafond.
 * - **L'heure atteinte** (`limite_appels_heure`, `limite_appels_solo_heure`) : AU PLUS UN par espace et par jour de Paris,
 *   même quand dix heures se remplissent.
 * - **80 % du jour** (`limite_appels_80`, `limite_appels_solo_80`) : une fois par mois.
 * - **Le mois** (décision du 2026-12-30, `limite_appels_mois_*`) : un à 80 %, un quand il est atteint. 🔴 Une fois atteint, plus
 *   aucun e-mail du jour ni de l'heure : les appels sont refusés jusqu'au 1er, « jusqu'à minuit » serait faux.
 * L'occasion de chaque e-mail (le jour, le mois) fait le reste : le journal des envois ne réserve qu'une fois, et nous ne
 * sommes prévenus sur Telegram qu'à la réservation.
 *
 * 🔴 UN BALAYAGE À PART, TOUTES LES CINQ MINUTES (« dès que ») : celui des limites ne passe que toutes les trente. Il lit le
 * compteur en TROIS lectures pour tous les espaces (les lignes du mois, du jour et des deux dernières heures, sous les
 * préfixes que le plafond écrit), puis ne lit l'offre et le réglage que des espaces qui approchent un seuil de la grille.
 *
 * 🔴 LES PLAFONDS SONT CEUX DU LIMITEUR (`plafondsDAppelsEffectifs`), rejoués à l'instant du jour ou de l'heure jugée : un
 * espace de moins de 24 heures (500 par heure), une agence et ses marchands, un Pro, et tout le monde avant la date
 * d'application ne reçoivent donc rien. Une heure n'est « atteinte » que quand c'est la grille de la formule qui s'applique :
 * ni un réglage de `/ops`, ni un plancher. Le levier d'urgence (`API_PLAFOND_JOUR=0`) éteint ce balayage avec le comptage.
 */

/** Le pas du balayage : cinq minutes entre le plafond atteint et son e-mail, au plus. */
export const PERIODE_BALAYAGE_APPELS_MS = 5 * 60_000;

const HEURE_MS = 3_600_000;
/** Les formules qui vendent leurs appels : celles de la grille qui ont un plafond du jour (la Free, le Solo). */
const VENDEUSES = ORDRE_DES_OFFRES.filter((o) => DROITS[o].limites.appelsJour !== null);
const pct80 = (max: number): number => Math.ceil((max * 80) / 100);
/** Sous ces comptes, aucun seuil d'aucune formule n'est atteint : l'offre de l'espace n'est même pas lue. */
export const SEUIL_JOUR_A_LIRE = Math.min(...VENDEUSES.map((o) => pct80(DROITS[o].limites.appelsJour!)));
export const SEUIL_MOIS_A_LIRE = Math.min(...VENDEUSES.map((o) => pct80(DROITS[o].limites.appelsMois ?? Number.POSITIVE_INFINITY)));
export const SEUIL_HEURE_A_LIRE = Math.min(...VENDEUSES.map((o) => DROITS[o].limites.appelsHeure ?? Number.POSITIVE_INFINITY));

/** Un nombre tel qu'un e-mail l'écrit (« 1 000 »), comme les contacts d'un pack : la même écriture dans toutes les langues. */
const nombreLisible = (n: number): string => n.toLocaleString('fr-FR');

export interface DepsAppels {
  /** Le compteur partagé : les lignes du jour et de l'heure, sous les préfixes que le plafond écrit. */
  compteur: Pick<CompteurDebit, 'lister'>;
  /** L'offre, les droits et la création de l'espace (la règle des agences y est déjà appliquée). */
  offres: SourceOffres;
  /** Le réglage de l'heure posé par `/ops` ; `null` : la grille de la formule. */
  reglage(tenantId: string): Promise<Pick<ReglagePlafondApi, 'heure'>>;
  /** Les défauts de la configuration, levier d'urgence compris. */
  defauts: PlafondsAppelsParDefaut;
  emettre: EmetteurEmails['emettre'];
  /** Nous prévenir sur Telegram ; ne lève jamais (`sendTelegram`). */
  alerterEquipe(texte: string): Promise<void>;
  pageOffre: string;
  maintenant?: () => number;
}

/** Un tour du balayage. Rend le nombre d'émissions tentées. Un espace en échec n'arrête pas les autres ; un compteur muet lève. */
export async function balayerAppels(d: DepsAppels): Promise<number> {
  // Le levier d'urgence a éteint le plafond et le comptage : les comptes déjà faits ne disent plus qu'un appel est refusé.
  if (d.defauts.jour === 0) return 0;
  const maintenant = (d.maintenant ?? Date.now)();
  const jour = jourDeParis(maintenant);
  // Le jour de Paris a commencé il y a 25 heures au plus ; les deux dernières heures, il y a moins de deux heures. Un quart
  // d'heure de marge : `lister` compare à l'horloge de la base, pas à celle de la copie.
  const mois = moisDeParis(maintenant);
  const [lignesDuMois, lignesDuJour, lignesDeLHeure] = await Promise.all([
    d.compteur.lister(PREFIXE_MOIS_D_APPELS, GARDER_MOIS_MS),
    d.compteur.lister(PREFIXE_JOURS_D_APPELS, 25 * HEURE_MS + 15 * 60_000),
    d.compteur.lister(PREFIXE_HEURES_D_APPELS, 2 * HEURE_MS),
  ]);
  const duJour = new Map<string, number>();
  for (const l of lignesDuJour) {
    const j = lireCleDuJour(l);
    if (j && j.jour === jour) duJour.set(j.tenantId, (duJour.get(j.tenantId) ?? 0) + j.n);
  }
  const duMois = new Map<string, number>();
  for (const l of lignesDuMois) {
    const m = lireCleDuMois(l);
    if (m && m.mois === mois) duMois.set(m.tenantId, (duMois.get(m.tenantId) ?? 0) + m.n);
  }
  const heures = new Map<string, Array<{ debutMs: number; n: number }>>();
  for (const l of lignesDeLHeure) {
    const h = lireCleDeLHeure(l);
    if (!h || h.n < SEUIL_HEURE_A_LIRE) continue;
    heures.set(h.tenantId, [...(heures.get(h.tenantId) ?? []), { debutMs: h.debutMs, n: h.n }]);
  }
  const aLire = new Set([
    ...[...duMois].filter(([, n]) => n >= SEUIL_MOIS_A_LIRE).map(([t]) => t), ...[...duJour].filter(([, n]) => n >= SEUIL_JOUR_A_LIRE).map(([t]) => t),
    ...heures.keys(),
  ]);

  // Chaque e-mail dit aussi ce que le Pro ouvre (décision de Julien du 2026-12-27) : sa limite par heure, lue dans la grille.
  const heurePro = nombreLisible(DROITS.pro.limites.appelsHeure ?? 0);
  let emissions = 0;
  for (const tenantId of aLire) {
    try {
      const offre = await d.offres.offreDe(tenantId);
      const limites = { ...offre.droits.limites, creeLe: offre.creeLe ?? null };
      // Seules la Free et le Solo vendent leurs appels ; une agence et ses marchands n'ont plus de plafond du jour dans leurs droits.
      if ((offre.offre !== 'base' && offre.offre !== 'solo') || limites.appelsJour === null) continue;
      const solo = offre.offre === 'solo';
      const reglage = await d.reglage(tenantId);
      const nom = solo ? 'Solo' : 'Free';

      const { jour: plafondJour, mois: plafondMois } = plafondsDAppelsEffectifs(reglage, limites, d.defauts, maintenant);
      // LE MOIS : un e-mail à 80 %, un quand il est atteint. Le seuil le plus haut franchi seul.
      const faitsDuMois = duMois.get(tenantId) ?? 0;
      if (plafondMois !== null && faitsDuMois >= pct80(plafondMois)) {
        const atteint = faitsDuMois >= plafondMois;
        const pro = { limite_mois: nombreLisible(plafondMois), limite_heure_pro: heurePro, lien_offre: d.pageOffre };
        const r = await d.emettre({
          cle: solo ? (atteint ? 'limite_appels_mois_solo_100' : 'limite_appels_mois_solo_80') : (atteint ? 'limite_appels_mois_100' : 'limite_appels_mois_80'),
          tenantId, occasion: `mois:${mois}`, a: 'admins',
          valeurs: solo ? pro : { ...pro, limite_mois_solo: nombreLisible(DROITS.solo.limites.appelsMois ?? 0) },
        });
        emissions += 1;
        if (atteint && r.reserves > 0) {
          await d.alerterEquipe(`Appels du mois : l'espace ${tenantId} (${nom}) a atteint son plafond de ${plafondMois} appels par mois (API, `
            + 'MCP et webhooks entrants). Ses appels sont refusés jusqu\'au 1er du mois prochain.');
        }
        if (atteint) continue;
      }

      // LE JOUR : atteint, un e-mail par jour ; à 80 %, un par mois. Le seuil le plus haut franchi seul.
      const faits = duJour.get(tenantId) ?? 0;
      if (plafondJour !== null && faits >= pct80(plafondJour)) {
        const atteint = faits >= plafondJour;
        const r = await d.emettre({
          cle: atteint ? (solo ? 'limite_appels_solo_100' : 'limite_appels_100') : (solo ? 'limite_appels_solo_80' : 'limite_appels_80'),
          tenantId, occasion: atteint ? `jour:${jour}` : `mois:${mois}`, a: 'admins',
          valeurs: solo
            ? { limite: nombreLisible(plafondJour), limite_heure_pro: heurePro, lien_offre: d.pageOffre }
            : { limite: nombreLisible(plafondJour), limite_solo: nombreLisible(DROITS.solo.limites.appelsJour ?? 0), limite_heure_pro: heurePro, lien_offre: d.pageOffre },
        });
        emissions += 1;
        if (atteint && r.reserves > 0) {
          await d.alerterEquipe(`Appels du jour : l'espace ${tenantId} (${nom}) a atteint son plafond de ${plafondJour} appels par jour (API, `
            + 'MCP et webhooks entrants). Ses appels sont refusés jusqu\'à minuit, heure de Paris.');
        }
      }

      // L'HEURE : atteinte quand son compte vaut son plafond (il s'y arrête), et que ce plafond est bien celui de la grille
      // à ce moment-là. La plus récente d'abord ; l'occasion est le jour de Paris de cette heure : un e-mail par jour au plus.
      for (const h of [...(heures.get(tenantId) ?? [])].sort((a, b) => b.debutMs - a.debutMs)) {
        // Le jour déjà atteint : son refus laisse compter l'appel dans l'heure, et les réessais d'une intégration la remplissent.
        // Mais c'est jusqu'à MINUIT que les appels sont refusés, et l'e-mail du jour l'a dit : « jusqu'à l'heure suivante » serait faux.
        if (plafondJour !== null && faits >= plafondJour && jourDeParis(h.debutMs) === jour) continue;
        const plafondHeure = plafondsDAppelsEffectifs(reglage, limites, d.defauts, h.debutMs).heure;
        if (reglage.heure !== null || plafondHeure === null || plafondHeure !== limites.appelsHeure || h.n < plafondHeure) continue;
        const r = await d.emettre({
          cle: solo ? 'limite_appels_solo_heure' : 'limite_appels_heure', tenantId, occasion: `jour:${jourDeParis(h.debutMs)}`, a: 'admins',
          valeurs: solo
            ? { limite_heure: nombreLisible(plafondHeure), limite_heure_pro: heurePro, lien_offre: d.pageOffre }
            : {
              limite_heure: nombreLisible(plafondHeure), limite_heure_solo: nombreLisible(DROITS.solo.limites.appelsHeure ?? 0),
              limite_jour_solo: nombreLisible(DROITS.solo.limites.appelsJour ?? 0), limite_heure_pro: heurePro, lien_offre: d.pageOffre,
            },
        });
        emissions += 1;
        if (r.reserves > 0) {
          await d.alerterEquipe(`Appels de l'heure : l'espace ${tenantId} (${nom}) a atteint son plafond de ${plafondHeure} appels par heure (API, `
            + 'MCP et webhooks entrants). Ses appels sont refusés jusqu\'à l\'heure suivante.');
        }
        break;
      }
    } catch (err) {
      journaliser('error', 'email_produit_appels_impossible', { err, tenantId });
    }
  }
  return emissions;
}
