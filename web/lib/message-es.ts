import { ECRAN_META } from './partage/parcours-connexion';

/**
 * Ce que la fenêtre Meta (Embedded Signup) annonce par `postMessage` : le compte WhatsApp, le numéro s'il y en a un, et
 * le nom de l'événement. Sortie de l'écoute de `useConnexionNumero` pour être testée.
 *
 * 🔴 LE COMPTE SEUL SUFFIT (lot 3b) : en v4, le client peut finir SANS numéro (`FINISH_ONLY_WABA`), et c'est le
 * parcours du numéro fourni. L'écoute n'acceptait que le couple compte et numéro, et jetait ce cas.
 */
export interface MessageEs {
  wabaId: string;
  phoneNumberId?: string;
  /** Le nom de l'événement (`FINISH`, `FINISH_ONLY_WABA`...), seulement s'il a la forme attendue. */
  evenement?: string;
}

/**
 * Origine ANCRÉE sur la frontière de point : accepte www./business.facebook.com, REJETTE evilfacebook.com
 * (`endsWith('facebook.com')` l'aurait laissé passer, donc des identifiants forgés par `postMessage`).
 */
const FB_ORIGIN = /^https:\/\/([a-z0-9-]+\.)*facebook\.com$/;

/** Un identifiant envoyé en chaîne OU en nombre (Meta n'est pas constant). */
function enTexte(v: unknown): string | undefined {
  if (typeof v === 'string' && v !== '') return v;
  if (typeof v === 'number') return String(v);
  return undefined;
}

/** `null` : le message ne vient pas de Meta, ou n'annonce aucun compte. Ne lève jamais (données arbitraires). */
export function lireMessageEs(origine: unknown, donnees: unknown): MessageEs | null {
  if (typeof origine !== 'string' || !FB_ORIGIN.test(origine)) return null;
  // Une CHAÎNE JSON (SDK) ou déjà un objet selon le canal.
  let d: unknown;
  try {
    d = typeof donnees === 'string' ? JSON.parse(donnees) : donnees;
  } catch {
    return null;
  }
  if (typeof d !== 'object' || d === null || (d as { type?: unknown }).type !== 'WA_EMBEDDED_SIGNUP') return null;
  const brut = d as { event?: unknown; data?: unknown };
  const p = (typeof brut.data === 'object' && brut.data !== null ? brut.data : d) as { waba_id?: unknown; phone_number_id?: unknown };
  const wabaId = enTexte(p.waba_id);
  if (!wabaId) return null;
  const phoneNumberId = enTexte(p.phone_number_id);
  const evenement = typeof brut.event === 'string' && /^[A-Z_]{1,40}$/.test(brut.event) ? brut.event : undefined;
  return { wabaId, ...(phoneNumberId ? { phoneNumberId } : {}), ...(evenement ? { evenement } : {}) };
}

/**
 * L'ERREUR QUE LA FENÊTRE REND EN SE FERMANT (essai 263, 2026-11-16) : après une erreur affichée dans la fenêtre, Meta
 * annonce sa fermeture (`CANCEL`) avec `error_id` (l'erreur #2388386 d'un portefeuille déjà à deux numéros, par exemple).
 * `null` : pas de Meta, pas de fermeture, ou un code qui n'est pas un nombre. Ne lève jamais (données arbitraires).
 */
export interface ErreurEs { code: string }
export function lireErreurEs(origine: unknown, donnees: unknown): ErreurEs | null {
  if (typeof origine !== 'string' || !FB_ORIGIN.test(origine)) return null;
  let d: unknown;
  try {
    d = typeof donnees === 'string' ? JSON.parse(donnees) : donnees;
  } catch {
    return null;
  }
  if (typeof d !== 'object' || d === null) return null;
  const brut = d as { type?: unknown; event?: unknown; data?: unknown };
  if (brut.type !== 'WA_EMBEDDED_SIGNUP' || brut.event !== 'CANCEL' || typeof brut.data !== 'object' || brut.data === null) return null;
  const code = enTexte((brut.data as { error_id?: unknown }).error_id);
  return code !== undefined && /^\d{1,12}$/.test(code) ? { code } : null;
}

/**
 * META ANNONCE QUE SA FENÊTRE SE FERME (`CANCEL`), avec ou sans erreur. Sans cette annonce, une réponse de `FB.login`
 * sans code ne veut pas dire « annulée » : voir `issueSansCode`. Ne lève jamais (données arbitraires).
 */
export function lireFermetureEs(origine: unknown, donnees: unknown): boolean {
  if (typeof origine !== 'string' || !FB_ORIGIN.test(origine)) return false;
  let d: unknown;
  try {
    d = typeof donnees === 'string' ? JSON.parse(donnees) : donnees;
  } catch {
    return false;
  }
  if (typeof d !== 'object' || d === null) return false;
  const brut = d as { type?: unknown; event?: unknown };
  return brut.type === 'WA_EMBEDDED_SIGNUP' && brut.event === 'CANCEL';
}

/**
 * L'ÉCRAN OÙ META A ANNONCÉ LA FERMETURE (`CANCEL`, `data.current_step`, par exemple `PHONE_NUMBER_SETUP`), pour le journal
 * du parcours. `null` : pas de Meta, pas de fermeture, ou un nom qui n'a pas la forme d'un écran. Ne lève jamais.
 */
export function lireEcranDeFermetureEs(origine: unknown, donnees: unknown): string | null {
  if (!lireFermetureEs(origine, donnees)) return null;
  const d = (typeof donnees === 'string' ? JSON.parse(donnees) : donnees) as { data?: unknown };
  const ecran = typeof d.data === 'object' && d.data !== null ? (d.data as { current_step?: unknown }).current_step : undefined;
  return typeof ecran === 'string' && ECRAN_META.test(ecran) ? ecran : null;
}

/**
 * 🔴 CE QUE VEUT DIRE UNE RÉPONSE SANS CODE (2026-12-15, retour d'un utilisateur de Claude Code). Le SDK de Facebook
 * rend sa réponse dès qu'il voit la fenêtre fermée (`_popupMonitor`). Or une page de Meta servie avec
 * `cross-origin-opener-policy: same-origin-allow-popups` coupe le lien entre la fenêtre et la page qui l'a ouverte, et la
 * page la voit alors « fermée » alors qu'elle est encore ouverte (mesuré dans Chromium sur `business.facebook.com`) : le
 * SDK rend une réponse vide, le client finit son parcours, et ni le code ni les identifiants n'ont plus de chemin vers
 * nous. Il disait « annulée » et le client recommençait après avoir redémarré son navigateur.
 * - `erreur` : Meta a fermé sur une erreur qu'elle a nommée (`AideErreurMeta`).
 * - `annulee` : Meta a annoncé la fermeture, le client a abandonné.
 * - `contact_perdu` : rien d'annoncé. La fenêtre a pu continuer sans nous : la console propose de reprendre, et Meta,
 *   qui reconnaît ce qui est déjà fait, ne redemande que la confirmation. ⚠️ Une fermeture par la croix tombe AUSSI ici
 *   (essai 377, 2026-12-15 : Meta n'annonce rien) ; le texte de `ContactPerdu` vaut pour les deux.
 */
export function issueSansCode(i: { erreur: string | null; fermetureAnnoncee: boolean }): 'erreur' | 'annulee' | 'contact_perdu' {
  if (i.erreur !== null) return 'erreur';
  return i.fermetureAnnoncee ? 'annulee' : 'contact_perdu';
}

/**
 * Ce que l'écoute garde quand un nouveau message arrive : le dernier, SAUF un compte seul qui écraserait le couple
 * compte et numéro déjà capturé pour le même compte. Le chemin avec numéro reste ainsi exact, quoi que la fenêtre
 * envoie après sa fin.
 */
export function retenirMessageEs(avant: MessageEs | undefined, lu: MessageEs): MessageEs {
  if (avant?.phoneNumberId && !lu.phoneNumberId && avant.wabaId === lu.wabaId) return avant;
  return lu;
}
