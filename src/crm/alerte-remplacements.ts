import type { CompteurDebit } from '../db/debit';
import type { RemplacementFait } from './contact-store.pg';

/**
 * L'ALERTE DES CONTACTS REMPLACÉS PAR DES ENTRANTS (décision de Julien du 2026-12-27).
 *
 * « Le plus ancien laisse sa place » purge une fiche, irréversiblement, à chaque nouveau contact d'un espace plein
 * (`PgContactStore.faireDeLaPlace`). Quand c'est l'espace qui crée (import, console, API), il décide du rythme. Quand ce
 * sont des inconnus qui lui écrivent, par WhatsApp ou par le Live Chat, le rythme ne dépend plus de lui. La mécanique
 * reste telle quelle ; l'équipe est prévenue quand le compte du jour franchit un seuil, et regarde alors avec l'espace
 * si c'est ce qu'il attend.
 *
 * Une alerte par espace et par jour, sans retenue à tenir : elle part à l'appel qui FRANCHIT le seuil, jamais aux
 * suivants. Le compte vit dans le compteur partagé (`compteurs_debit`), donc il est le même pour toutes les copies et
 * pour les deux workers.
 */

/** Combien de fiches purgées par des entrants, dans la journée d'un espace, avant de prévenir l'équipe. */
export const SEUIL_REMPLACEMENTS_ENTRANTS = 50;

const JOUR_MS = 24 * 60 * 60 * 1000;

export interface DepsAlerteRemplacements {
  compteur: Pick<CompteurDebit, 'compter'>;
  /** Vers l'équipe (Telegram). Son issue n'est pas attendue. */
  alerter(texte: string): unknown;
  nomDeLEspace(tenantId: string): Promise<string | null>;
  seuil?: number;
}

/**
 * À appeler après chaque remplacement fait. Ne compte que le chemin `entrant` ; les autres sont des gestes de l'espace.
 * Peut lever (le compteur ne répond pas) : l'appelant l'isole, un remplacement ne dépend pas de son alerte.
 */
export function creerAlerteRemplacements(d: DepsAlerteRemplacements) {
  const seuil = d.seuil ?? SEUIL_REMPLACEMENTS_ENTRANTS;
  return async (r: Pick<RemplacementFait, 'tenantId' | 'contactIds' | 'chemin'>): Promise<void> => {
    const nombre = r.contactIds.length;
    if (r.chemin !== 'entrant' || nombre === 0) return;
    const verdict = await d.compteur.compter([
      { cle: `contacts.remplaces.entrant|${r.tenantId}`, dureeMs: JOUR_MS, max: null, pas: nombre },
    ]);
    const compte = verdict.fenetres[0]?.compte ?? null;
    // Le franchissement, pas le dépassement : un lot qui passe de 48 à 52 prévient, celui d'après (52 à 53) non.
    if (compte === null || compte < seuil || compte - nombre >= seuil) return;
    const nom = await d.nomDeLEspace(r.tenantId).catch(() => null);
    d.alerter(
      `Contacts remplacés : l’espace ${nom === null ? '' : `« ${nom} » `}(${r.tenantId}) a perdu ${compte} de ses plus anciens contacts `
      + 'aujourd’hui (UTC), purgés pour laisser entrer des inconnus qui lui écrivent, par WhatsApp ou par le Live Chat. '
      + 'Si ce n’est pas attendu : décocher « le plus ancien laisse sa place » dans ses réglages, ou le retirer de CHAT_SITE_ESPACES.',
    );
  };
}
