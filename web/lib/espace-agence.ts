import type { Session } from './session';
import type { VueOffre } from './offre';

/**
 * L'ESPACE « MESSAGING ME FOR AGENCIES » (demande de Julien, 2026-12-24) : une agence pilote ses clients depuis sa propre
 * coquille (`CoquilleAgence`), pas depuis la console, qui sert un marchand. La console s'ouvre pour elle dans deux cas, retenus par
 * l'onglet du navigateur : le WhatsApp de l'agence elle-même, et l'espace d'un client où elle vient d'entrer.
 * 🔴 Ces marques ne règlent que l'affichage : c'est le serveur qui dit qui est une agence et quels espaces elle ouvre.
 */
const CLE_WHATSAPP = 'mba.agence.whatsapp';
const CLE_CLIENT = 'mba.agence.client';

const lire = (cle: string): string | null => { try { return window.sessionStorage.getItem(cle); } catch { return null; } };
const poser = (cle: string, valeur: string | null): void => {
  try {
    if (valeur === null) window.sessionStorage.removeItem(cle); else window.sessionStorage.setItem(cle, valeur);
  } catch { /* stockage bloqué : la console s'ouvre sans son bandeau de retour, rien d'autre ne change */ }
};

/** L'administrateur d'une agence qui n'a pas ouvert son propre WhatsApp : l'accueil, son compte et le support prennent sa coquille. */
export const enEspaceAgence = (vue: VueOffre | null | undefined, session: Session | null): boolean =>
  vue?.agence?.role === 'agence' && session?.role === 'admin' && !session.observation && lire(CLE_WHATSAPP) !== session.tenantId;

/** « Mon WhatsApp » : l'agence ouvre la console de son propre espace, jusqu'à ce qu'elle revienne à ses clients. */
export const ouvrirMonWhatsApp = (tenantId: string): void => poser(CLE_WHATSAPP, tenantId);

/** De retour chez ses clients : ni son WhatsApp ni l'espace d'un client n'est ouvert. */
export const revenueALAgence = (): void => { poser(CLE_WHATSAPP, null); poser(CLE_CLIENT, null); };

export interface ClientOuvert { agence: string; client: string; nom: string }
export const noterClientOuvert = (c: ClientOuvert): void => poser(CLE_CLIENT, JSON.stringify(c));

/** Le client dont l'agence a ouvert l'espace depuis sa liste, s'il s'agit bien de l'espace affiché. */
export function clientOuvert(tenantId: string): ClientOuvert | null {
  try {
    const c = JSON.parse(lire(CLE_CLIENT) ?? 'null') as Partial<ClientOuvert> | null;
    return c && c.client === tenantId && typeof c.agence === 'string' && typeof c.nom === 'string' ? (c as ClientOuvert) : null;
  } catch {
    return null;
  }
}
