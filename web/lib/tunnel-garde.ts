import { estReponseQuestionNumero, type ReponseQuestionNumero } from './parcours-numero';
import { estModeNumero, type ModeNumero } from './partage/parcours-numero';

/**
 * LE TUNNEL « CONNECTER WHATSAPP » GARDÉ DANS L'ONGLET (Julien, 2026-12-17 : aller sur la page Support puis revenir
 * faisait tout recommencer). Ses réponses vivaient dans l'état des composants, qui meurt à chaque changement d'écran.
 * `sessionStorage` survit à la navigation et au rechargement, et meurt avec l'onglet : un nouvel onglet repart de zéro,
 * c'est voulu (un autre essai, un collègue). Clé par espace. Une commodité : illisible ou refusé, le tunnel repart de
 * zéro et rien ne lève. Ce que le serveur sait reprendre (un numéro attribué, le retour de Stripe) garde la priorité :
 * les composants le lisent après ce qui est gardé ici.
 */
export interface TunnelGarde {
  /** La voie de la carte chez Meta (`true`) ou celle de la ligne de crédit (`false`), choisie d'un clic. */
  carte: boolean | null;
  /** La réponse à « Votre numéro, ou le nôtre ? » de la ligne de crédit. */
  ligne: 'mien' | 'notre' | null;
  /** Les réponses aux questions du numéro, dans l'ordre de l'arbre (`reponsesDeLEtat`). */
  reponses: ReponseQuestionNumero[];
  /** L'issue choisie au bout des questions. */
  choix: ModeNumero | null;
  /** « Reprendre vos conversations récentes ? » : relue au seul retour de Meta, où la connexion se reprend sans reposer la question. */
  historique: 'oui' | 'non' | null;
}

/**
 * 2 depuis le 2026-12-17 : la réponse `oui` à la question du numéro de l'API a changé de sens (« fournissez-moi un
 * numéro », elle voulait dire « j'ai le mien »). Une mémoire de la version 1 repart de zéro plutôt que d'être rejouée.
 */
const VERSION = 2;
const cle = (tenantId: string) => `mba.tunnel-numero.${tenantId}`;
const VIDE: TunnelGarde = { carte: null, ligne: null, reponses: [], choix: null, historique: null };

export function lireTunnel(tenantId: string): TunnelGarde | null {
  try {
    const brut = sessionStorage.getItem(cle(tenantId));
    if (brut === null) return null;
    const lu: unknown = JSON.parse(brut);
    if (typeof lu !== 'object' || lu === null) return null;
    const { v, carte, ligne, reponses, choix, historique } = lu as Record<string, unknown>;
    if (v !== VERSION || !Array.isArray(reponses)) return null;
    if (carte !== null && typeof carte !== 'boolean') return null;
    if (ligne !== null && ligne !== 'mien' && ligne !== 'notre') return null;
    if (choix !== null && !estModeNumero(choix)) return null;
    return { carte, ligne, reponses: reponses.filter(estReponseQuestionNumero), choix, historique: historique === 'oui' || historique === 'non' ? historique : null };
  } catch {
    return null;
  }
}

/** Lit, fusionne, écrit : chaque composant ne garde que ses champs. */
export function garderTunnel(tenantId: string, patch: Partial<TunnelGarde>): void {
  try {
    sessionStorage.setItem(cle(tenantId), JSON.stringify({ v: VERSION, ...(lireTunnel(tenantId) ?? VIDE), ...patch }));
  } catch {
    /* stockage plein ou refusé (navigation privée) : le tunnel vit le temps de l'écran */
  }
}

/** Le numéro connecté, le tunnel n'a plus rien à reprendre. */
export function oublierTunnel(tenantId: string): void {
  try { sessionStorage.removeItem(cle(tenantId)); } catch { /* rien à faire de plus */ }
}
