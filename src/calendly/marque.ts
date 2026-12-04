import { UTM_MEDIUM, UTM_SOURCE } from '../links/utm';
import { journaliser } from '../lib/journal';

/**
 * MARQUER UN LIEN DE RÉSERVATION CALENDLY (tâche 5 du plan `2026-12-04-integration-calendly.md`). L'identifiant de la
 * fiche voyage dans l'adresse (`utm_content`) ; Calendly le rend dans le `tracking` de l'invité, et la réservation se
 * range sur cette fiche (`src/calendly/traitement.ts`). Deux chemins le posent : l'envoi d'un bouton de message de
 * session (`src/workflow/envois-bloc.ts`), et la redirection d'un lien suivi de modèle (`src/http/links.ts`).
 *
 * 🔴 SEULEMENT dans un espace qui a branché Calendly : les envois d'un espace qui n'a rien branché ne changent pas, ses
 * propres UTM non plus. Et seulement les BOUTONS : un lien écrit dans le texte part tel quel (limite assumée de la spec).
 */

/** Une page de réservation Calendly : `calendly.com` ou l'un de ses sous-domaines, jamais l'API. */
export function estLienCalendly(url: string): boolean {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== 'https:') return false;
  const hote = u.hostname.toLowerCase();
  return (hote === 'calendly.com' || hote.endsWith('.calendly.com')) && hote !== 'api.calendly.com';
}

/**
 * L'adresse avec la marque : `utm_content=<identifiant de la fiche>`, plus nos UTM quand l'adresse n'en porte aucun (la
 * règle de `avecUtm`). La requête du marchand se garde OCTET POUR OCTET : on AJOUTE au texte, jamais par `searchParams`.
 * Une adresse qui porte déjà un `utm_content` est rendue telle quelle (un lien marqué à la main, ou la marque du
 * marchand : on ne l'écrase pas). Une adresse qui n'est pas une page Calendly, telle quelle.
 */
export function marquerLienCalendly(url: string, contactId: string): string {
  if (!estLienCalendly(url) || contactId === '') return url;
  const u = new URL(url);
  const cles = [...u.searchParams.keys()].map((k) => k.toLowerCase());
  if (cles.includes('utm_content')) return url;
  const nos = cles.some((k) => k.startsWith('utm_'))
    ? new URLSearchParams({ utm_content: contactId })
    : new URLSearchParams({ utm_source: UTM_SOURCE, utm_medium: UTM_MEDIUM, utm_content: contactId });
  const ajout = nos.toString();
  const requete = u.search.replace(/^\?/, '');
  u.search = requete === '' ? ajout : `${requete}&${ajout}`;
  return u.toString();
}

export interface DepsMarqueur {
  /** L'espace a-t-il au moins un compte Calendly branché ? Lu en cache court. */
  espaceABranchement(tenantId: string): Promise<boolean>;
  /** La fiche d'un numéro WhatsApp de l'espace, pour un envoi de session (qui ne connaît que le `waId`). */
  ficheDuWaId(tenantId: string, waId: string): Promise<string | null>;
  /** Durée du cache « l'espace a-t-il Calendly ? », 60 s par défaut : un branchement neuf prend effet en une minute. */
  dureeCacheMs?: number;
  maintenant?: () => number;
}

/**
 * Le marqueur câblé : pour un contact désigné par sa fiche (`parFiche`) ou par son numéro (`parWaId`). Une adresse qui
 * n'est pas une page Calendly ne coûte aucune lecture ; une lecture en échec rend l'adresse telle quelle (un bouton ne
 * se refuse jamais pour ça : la réservation sera seulement ignorée).
 */
export function creerMarqueurCalendly(deps: DepsMarqueur) {
  const duree = deps.dureeCacheMs ?? 60_000;
  const maintenant = deps.maintenant ?? (() => Date.now());
  const cache = new Map<string, { branche: boolean; jusqua: number }>();
  const branche = async (tenantId: string): Promise<boolean> => {
    const t = maintenant();
    const c = cache.get(tenantId);
    if (c && c.jusqua > t) return c.branche;
    const lu = await deps.espaceABranchement(tenantId);
    cache.set(tenantId, { branche: lu, jusqua: t + duree });
    return lu;
  };
  const parFiche = async (tenantId: string, contactId: string, url: string): Promise<string> => {
    if (!estLienCalendly(url)) return url;
    try {
      return (await branche(tenantId)) ? marquerLienCalendly(url, contactId) : url;
    } catch (e: unknown) {
      // Le lien part non marqué plutôt que pas du tout : la réservation sera ignorée, et la carte la comptera.
      journaliser('warn', 'calendly_marque_impossible', { tenantId, erreur: e instanceof Error ? e.message : String(e) });
      return url;
    }
  };
  const parWaId = async (tenantId: string, waId: string, url: string): Promise<string> => {
    if (!estLienCalendly(url)) return url;
    try {
      if (!(await branche(tenantId))) return url;
      const fiche = await deps.ficheDuWaId(tenantId, waId);
      return fiche ? marquerLienCalendly(url, fiche) : url;
    } catch (e: unknown) {
      journaliser('warn', 'calendly_marque_impossible', { tenantId, erreur: e instanceof Error ? e.message : String(e) });
      return url;
    }
  };
  return { parFiche, parWaId };
}

/**
 * Le corps d'un message au FORMAT DE META (`POST /v1/messages`, `send_message` de Claude) : son bouton de lien
 * (`interactive.type = "cta_url"`) part marqué comme celui d'un scénario. `marquer` décide (une page Calendly d'un espace
 * branché) ; tout autre corps, ou une adresse inchangée, repart tel quel.
 */
export async function marquerCorpsDeMessage(
  corps: Record<string, unknown>, marquer: (url: string) => Promise<string>,
): Promise<Record<string, unknown>> {
  if (corps.type !== 'interactive') return corps;
  const interactif = corps.interactive;
  if (interactif === null || typeof interactif !== 'object') return corps;
  const i = interactif as { type?: unknown; action?: { parameters?: Record<string, unknown> } & Record<string, unknown> };
  const url = i.action?.parameters?.url;
  if (i.type !== 'cta_url' || typeof url !== 'string') return corps;
  const marquee = await marquer(url);
  if (marquee === url) return corps;
  return { ...corps, interactive: { ...i, action: { ...i.action, parameters: { ...i.action?.parameters, url: marquee } } } };
}
