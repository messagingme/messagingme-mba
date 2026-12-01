import type { FastifyInstance } from 'fastify';
import type { Guard } from '../auth/middleware';
import { espaceVerifie, estUuid } from './scope';
import { normalizeContactFilters } from './contacts';
import { FiltreContactInvalide } from '../crm/contact-filters';
import {
  MAX_NOM_SEGMENT, MAX_SEGMENTS_PAR_ESPACE, NomDeSegmentPris, TropDeSegments, type SegmentEnregistre,
} from '../crm/segments-enregistres.pg';
import { refus, type Issue } from '../lib/issue';
import { CONTACT_FILTER_QUERY_KEYS, filtresQuiSelectionnent, type ContactFilters } from '../../web/lib/partage/contact-filters';

/**
 * LES SEGMENTS ENREGISTRÉS DU MINI CRM (spec du 2026-12-01) : lister, créer, renommer ou remplacer, supprimer. Sous la
 * garde des routes du mini CRM (admin) : qui compose les filtres est qui les enregistre.
 *
 * 🔴 LES FILTRES SONT REVALIDÉS À L'ÉCRITURE ET À LA LECTURE, par le même analyseur que la cible d'une action en masse et
 * d'une campagne (`normalizeContactFilters`) : un second analyseur ferait appliquer autre chose que ce qui a été vu.
 * Des filtres qui ne désignent rien de précis (`{}` une fois normalisés) visent TOUT l'espace, et une exclusion seule
 * presque tout (`filtresQuiSelectionnent`, la règle des outils MCP) : refusés à l'écriture, marqués `illisible` à la
 * lecture. Un critère que l'analyseur JETTE (clé inconnue de ce serveur, valeur qu'il ne reconnaît pas, filtre de champ
 * tronqué) aussi : relu sans lui, le segment viserait plus large que ce qui a été enregistré (`criteresPerdus`).
 * L'écran n'applique jamais un segment illisible.
 *
 * DEUX PORTES, UNE VÉRITÉ (B10, livraison 7g-5) : les routes et les outils de Claude (`src/mcp/outils-segments.ts`)
 * passent par les MÊMES gestes (`creerSegment`, `modifierSegment`, `supprimerSegment`) et la MÊME relecture
 * (`relireFiltres`), qui rendent une issue ; chaque porte la traduit (un statut et `{ error }`, ou un refus d'outil).
 * Qui applique un segment ailleurs (la cible de Claude, une audience) relit ses filtres par `relireFiltres` et n'applique
 * jamais un segment illisible.
 */
export interface SegmentsEnregistresRouteDeps {
  store: {
    lister(tenantId: string): Promise<SegmentEnregistre[]>;
    creer(tenantId: string, nom: string, filtres: ContactFilters, par: string | null): Promise<SegmentEnregistre>;
    modifier(tenantId: string, id: string, patch: { nom?: string; filtres?: ContactFilters }): Promise<SegmentEnregistre | null>;
    supprimer(tenantId: string, id: string): Promise<boolean>;
  };
}

export interface SegmentVue {
  id: string;
  nom: string;
  /** `null` quand le segment est illisible. */
  filtres: ContactFilters | null;
  illisible: boolean;
  modifieLe: string;
}

class Refus extends Error {
  constructor(readonly code: 400, message: string) { super(message); }
}

/** Une valeur reçue qui pose un critère : une chaîne non vide, une liste qui en porte une, tout autre valeur présente. */
function pose(v: unknown): boolean {
  if (v === undefined || v === null) return false;
  if (typeof v === 'string') return v.trim() !== '';
  if (Array.isArray(v)) return v.some((x) => typeof x !== 'string' || x.trim() !== '');
  return true;
}

/**
 * Les critères reçus que la normalisation a jetés : une clé que ce serveur ne connaît pas, une valeur posée qu'il n'a pas
 * reconnue (un consentement, une joignabilité), des filtres de champ perdus. `tagMode: 'and'` est le défaut, jamais perdu.
 */
export function criteresPerdus(brut: Record<string, unknown>, f: ContactFilters): string[] {
  const connues = Object.keys(CONTACT_FILTER_QUERY_KEYS) as Array<keyof ContactFilters>;
  return Object.keys(brut).filter((k) => {
    if (!pose(brut[k])) return false;
    if (!(connues as string[]).includes(k)) return true;
    if (k === 'tagMode') return brut[k] !== 'and' && f.tagMode === undefined;
    if (k === 'fieldFilters') return (Array.isArray(brut[k]) ? (brut[k] as unknown[]).length : 1) !== (f.fieldFilters?.length ?? 0);
    return f[k as keyof ContactFilters] === undefined;
  });
}

/** Des filtres reçus, normalisés ; refus 400 s'ils ne sélectionnent personne de précis, perdent un critère ou sont invalides. */
function filtresValides(brut: unknown): ContactFilters {
  if (!brut || typeof brut !== 'object' || Array.isArray(brut)) throw new Refus(400, 'filtres attendus');
  let f: ContactFilters;
  try { f = normalizeContactFilters(brut); } catch (e) {
    if (e instanceof FiltreContactInvalide) throw new Refus(400, e.message);
    throw e;
  }
  if (!filtresQuiSelectionnent(f)) {
    throw new Refus(400, 'aucun filtre qui sélectionne : sans filtre, ou avec une exclusion seule, le segment viserait (presque) tous les contacts');
  }
  const perdus = criteresPerdus(brut as Record<string, unknown>, f);
  if (perdus.length > 0) throw new Refus(400, `critère inconnu ou illisible : ${perdus.join(', ')}`);
  return f;
}

function nomValide(brut: unknown): string {
  const nom = typeof brut === 'string' ? brut.trim() : '';
  if (nom === '') throw new Refus(400, 'nom du segment attendu');
  if ([...nom].length > MAX_NOM_SEGMENT) throw new Refus(400, `nom du segment : ${MAX_NOM_SEGMENT} caractères au plus`);
  return nom;
}

/**
 * Les filtres stockés d'un segment, relus par l'analyseur commun (`filtresValides`, les contrôles de l'écriture) ;
 * illisibles, la raison du refus. 🔴 Un segment illisible ne s'applique JAMAIS : relu sans ce qui ne passe plus, il
 * viserait plus large que ce qui a été enregistré, et des filtres vides visent tout l'espace.
 * 🔴 LE CONTRAT, ET SES LIMITES (relecture de la livraison 7g-5) : « lisible » veut dire que l'analyseur commun lit ces
 * filtres sans rien en perdre, et qu'un critère y sélectionne selon `filtresQuiSelectionnent`, sur la FORME des filtres.
 * Ce n'est PAS la preuve que le SQL en retiendra un, et AUCUN contrôle de l'espace n'est refait ici : une étiquette
 * exclue ou un champ qui n'existe plus, l'analyse hors de l'offre, un critère de commande sans boutique. Qui applique un
 * segment hors de l'écran refait ces contrôles, comme la cible des outils de Claude (`cibleDuSegment`, `src/mcp/cible.ts`).
 */
export function relireFiltres(brut: unknown): { ok: true; filtres: ContactFilters } | { ok: false; raison: string } {
  try { return { ok: true, filtres: filtresValides(brut) }; } catch (e) {
    if (e instanceof Refus) return { ok: false, raison: e.message };
    throw e;
  }
}

/** La vue d'un segment, ses filtres stockés relus par l'analyseur commun. */
export function vueSegment(s: SegmentEnregistre): SegmentVue {
  const lu = relireFiltres(s.filtres);
  return { id: s.id, nom: s.nom, filtres: lu.ok ? lu.filtres : null, illisible: !lu.ok, modifieLe: s.modifieLe.toISOString() };
}

/** Les refus du store, et les nôtres, traduits en issue ; le reste remonte (une panne, 500 sur la route). */
function refusDuSegment(e: unknown): Issue<never> {
  if (e instanceof Refus) return refus(e.code, e.message);
  if (e instanceof NomDeSegmentPris) return refus(409, 'un segment porte déjà ce nom');
  if (e instanceof TropDeSegments) return refus(409, `${MAX_SEGMENTS_PAR_ESPACE} segments au plus par espace : supprimez-en un`);
  throw e;
}

/** Ce qu'une porte donne pour enregistrer ou modifier un segment : le nom et les filtres, tels que reçus. */
export interface SaisieSegment { nom?: unknown; filtres?: unknown }

/**
 * Crée un segment : le nom (`nomValide`) puis les filtres (`filtresValides`), dans cet ordre, sous l'unicité du nom et le
 * plafond par espace du store. Partagée par `POST .../segments-enregistres` et l'outil `create_saved_segment` (B10,
 * livraison 7g-5).
 */
export async function creerSegment(
  store: Pick<SegmentsEnregistresRouteDeps['store'], 'creer'>, tenantId: string, saisie: SaisieSegment, par: string | null,
): Promise<Issue<SegmentEnregistre>> {
  try {
    return { ok: true, valeur: await store.creer(tenantId, nomValide(saisie.nom), filtresValides(saisie.filtres), par) };
  } catch (e) {
    return refusDuSegment(e);
  }
}

/**
 * Renomme et/ou remplace les filtres d'un segment de l'espace (seul ce qui est donné change). Partagée par
 * `PATCH .../segments-enregistres/:id` et l'outil `update_saved_segment` (B10, livraison 7g-5). Un identifiant qui n'en
 * est pas un, ou un segment d'un autre espace : introuvable.
 */
export async function modifierSegment(
  store: Pick<SegmentsEnregistresRouteDeps['store'], 'modifier'>, tenantId: string, id: string, saisie: SaisieSegment,
): Promise<Issue<SegmentEnregistre>> {
  if (!estUuid(id)) return refus(404, 'segment introuvable');
  try {
    const patch: { nom?: string; filtres?: ContactFilters } = {
      ...(saisie.nom !== undefined ? { nom: nomValide(saisie.nom) } : {}),
      ...(saisie.filtres !== undefined ? { filtres: filtresValides(saisie.filtres) } : {}),
    };
    if (patch.nom === undefined && patch.filtres === undefined) return refus(400, 'rien à modifier');
    const modifie = await store.modifier(tenantId, id, patch);
    return modifie ? { ok: true, valeur: modifie } : refus(404, 'segment introuvable');
  } catch (e) {
    return refusDuSegment(e);
  }
}

/** Supprime un segment de l'espace. Partagée par `DELETE .../segments-enregistres/:id` et l'outil `delete_saved_segment`. */
export async function supprimerSegment(
  store: Pick<SegmentsEnregistresRouteDeps['store'], 'supprimer'>, tenantId: string, id: string,
): Promise<Issue<true>> {
  return estUuid(id) && await store.supprimer(tenantId, id) ? { ok: true, valeur: true } : refus(404, 'segment introuvable');
}

/** `garde` : la garde des routes du mini CRM (admin). */
export function registerSegmentsEnregistres(app: FastifyInstance, deps: SegmentsEnregistresRouteDeps, garde: Guard): void {
  const base = '/tenants/:tenantId/contacts/segments-enregistres';

  app.get(base, { preHandler: garde }, async (req, reply) => {
    const segments = await deps.store.lister(espaceVerifie(req));
    return reply.code(200).send({ segments: segments.map(vueSegment) });
  });

  app.post(base, { preHandler: garde }, async (req, reply) => {
    const r = await creerSegment(deps.store, espaceVerifie(req), (req.body ?? {}) as SaisieSegment, req.auth?.userId ?? null);
    return r.ok ? reply.code(201).send(vueSegment(r.valeur)) : reply.code(r.statut).send({ error: r.erreur });
  });

  app.patch(`${base}/:id`, { preHandler: garde }, async (req, reply) => {
    const tenantId = espaceVerifie(req);
    const { id } = req.params as { id: string };
    const r = await modifierSegment(deps.store, tenantId, id, (req.body ?? {}) as SaisieSegment);
    return r.ok ? reply.code(200).send(vueSegment(r.valeur)) : reply.code(r.statut).send({ error: r.erreur });
  });

  app.delete(`${base}/:id`, { preHandler: garde }, async (req, reply) => {
    const tenantId = espaceVerifie(req);
    const { id } = req.params as { id: string };
    const r = await supprimerSegment(deps.store, tenantId, id);
    return r.ok ? reply.code(204).send() : reply.code(r.statut).send({ error: r.erreur });
  });
}
