import type { EtatConnexion } from './api/connexion-numero';
import { nomDIa } from './partage/nom-ia';
import { estModeNumero, type DestinationNumeroFourni, type FiliereNumero, type ModeNumero } from './partage/parcours-numero';

/**
 * LE JETON DU LIEN DE CONNEXION DU NUMÉRO, côté console (lot 3c). L'IA du client donne `…/brancher#<jeton>` : la page lit
 * ici l'espace, le mode s'il en porte un, et le nom de l'IA. 🔴 Lecture SANS vérification : c'est le serveur qui vérifie la signature à chaque
 * appel (`verifyLienNumero`, `src/auth/token.ts`). Un jeton forgé n'ouvre rien, il fait afficher une page dont chaque
 * appel sera refusé. L'identifiant d'espace est borné à un alphabet sûr, parce qu'il entre dans les adresses d'appel.
 */
export interface LienLu {
  tenantId: string;
  /**
   * `coexistence` (plan 2026-10-24) : le numéro reste dans l'application WhatsApp Business. `fourni_application` (plan
   * 2026-10-31) : un numéro fourni, mis dans l'application, puis relié en coexistence. `null` (2026-12-25) : le lien n'en
   * porte pas, la page pose les questions de la console.
   */
  mode: ModeNumero | null;
  /** `application` : la filière de l'application WhatsApp Business, reliée par QR code (2026-10-22). Absente du jeton : `api`. */
  filiere: FiliereNumero;
  /** Le nom de l'IA qui a demandé le lien, relu par `nomDIa`. 🔴 Ne s'affiche qu'une fois le lien accepté par le serveur. */
  ia: string | null;
  /** Notre numéro payant ne se propose pas (ChatGPT, Codex, l'espace d'une agence). */
  sansVente: boolean;
}

const ESPACE_RE = /^[A-Za-z0-9-]{1,64}$/;

export function lireLien(jeton: string): LienLu | null {
  const charge = jeton.split('.')[1];
  if (!charge) return null;
  try {
    const base64 = charge.replace(/-/g, '+').replace(/_/g, '/');
    const octets = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const brut: unknown = JSON.parse(new TextDecoder().decode(octets));
    if (typeof brut !== 'object' || brut === null) return null;
    const { kind, tenantId, mode, filiere, ia, sansVente } = brut as Record<string, unknown>;
    if (kind !== 'lien_numero') return null;
    if (typeof tenantId !== 'string' || !ESPACE_RE.test(tenantId)) return null;
    if (mode !== undefined && !estModeNumero(mode)) return null;
    return {
      tenantId, mode: mode ?? null,
      // Sans mode, les questions mènent à la fenêtre de Meta : la filière du QR code ne vaut qu'avec le sien.
      filiere: filiere === 'application' && mode !== undefined ? 'application' : 'api',
      ia: nomDIa(ia), sansVente: sansVente === true,
    };
  } catch {
    return null;
  }
}

/**
 * La page du lien a-t-elle fini ? Jugé sur l'ÉTAT, jamais sur le mode, qu'un lien peut ne pas porter : un numéro connecté,
 * activé, que Meta n'a pas coupé de son application. 🔴 Un compte de l'application relié par QR code est déjà « connecté »
 * (`application`, présent tant qu'aucun numéro de Meta n'est relié) : la page attend le numéro de Meta, sans quoi elle
 * renverrait vers l'IA avant la fenêtre de Meta. Sauf sur la filière application, dont ce compte est justement la fin.
 */
export function connexionFinie(etat: Pick<EtatConnexion, 'connecte' | 'application'>, filiere: FiliereNumero): boolean {
  if (!etat.connecte || etat.connecte.aActiver || etat.connecte.coupee === true) return false;
  return filiere === 'application' || etat.application === undefined;
}

export type VarianteNumeroFourni = 'fourni' | 'fourni_application';

/**
 * Où va un numéro fourni : la destination que le SERVEUR a retenue ; `repli` (la mémoire du navigateur) seulement quand il
 * n'en a retenu aucune. Rouvert sur un autre appareil, un numéro destiné à l'application s'ouvrait par la fenêtre de l'API.
 */
export function varianteDuNumeroFourni(destination: DestinationNumeroFourni | undefined, repli: VarianteNumeroFourni): VarianteNumeroFourni {
  return destination === 'application' ? 'fourni_application' : destination === 'api' ? 'fourni' : repli;
}

/**
 * Ce que le parcours reprend à son retour (rechargement, onglet rouvert, autre appareil) quand l'espace a déjà un numéro
 * fourni : le numéro, son code et sa voie. Un lien qui porte un mode garde la sienne ; sans mode, celle de
 * `varianteDuNumeroFourni`. `null` : rien à reprendre. 🔴 Jamais pour un lien de coexistence : son numéro peut être
 * justement un numéro fourni relié par QR code, et le parcours quitterait la fenêtre de coexistence.
 */
export function repriseDuNumeroFourni(
  choixInitial: LienLu['mode'],
  lu: { numero: string | null; code: string | null },
  voie: { destination: DestinationNumeroFourni | undefined; repli: VarianteNumeroFourni },
): { numero: string; code: string | null; choix: VarianteNumeroFourni } | null {
  if (choixInitial === 'coexistence' || !lu.numero) return null;
  const choix = choixInitial === null ? varianteDuNumeroFourni(voie.destination, voie.repli)
    : choixInitial === 'fourni_application' ? 'fourni_application' : 'fourni';
  return { numero: lu.numero, code: lu.code, choix };
}

/** Où la page garde le jeton : l'onglet (`sessionStorage`), qui survit au rechargement et au retour de Stripe, et meurt
 *  avec lui. Jamais `localStorage` : le lien n'a pas à survivre à la fermeture de l'onglet. */
export const CLE_JETON_LIEN = 'mba.lien-numero';
export function garderJeton(jeton: string): void {
  try { window.sessionStorage.setItem(CLE_JETON_LIEN, jeton); } catch { /* onglet sans stockage : le jeton vit en mémoire */ }
}
