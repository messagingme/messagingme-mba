import type { FastifyInstance } from 'fastify';
import type { Guard } from '../auth/middleware';
import { espaceVerifie, estUuid } from './scope';
import { normalizeContactFilters } from './contacts';
import { FiltreContactInvalide } from '../crm/contact-filters';
import {
  MAX_NOM_SEGMENT, MAX_SEGMENTS_PAR_ESPACE, NomDeSegmentPris, TropDeSegments, type SegmentEnregistre,
} from '../crm/segments-enregistres.pg';
import { filtersActive, type ContactFilters } from '../../web/lib/partage/contact-filters';

/**
 * LES SEGMENTS ENREGISTRÉS DU MINI CRM (spec du 2026-12-01) : lister, créer, renommer ou remplacer, supprimer. Sous la
 * garde des routes du mini CRM (admin) : qui compose les filtres est qui les enregistre.
 *
 * 🔴 LES FILTRES SONT REVALIDÉS À L'ÉCRITURE ET À LA LECTURE, par le même analyseur que la cible d'une action en masse et
 * d'une campagne (`normalizeContactFilters`) : un second analyseur ferait appliquer autre chose que ce qui a été vu.
 * Des filtres qui ne désignent rien de précis (`{}` une fois normalisés) visent TOUT l'espace : refusés à l'écriture,
 * et marqués `illisible` à la lecture, comme un critère qui n'existe plus. L'écran n'applique jamais un segment illisible.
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
  constructor(readonly code: number, message: string) { super(message); }
}

/** Des filtres reçus, normalisés ; refus 400 s'ils ne désignent rien de précis ou s'ils sont invalides. */
function filtresValides(brut: unknown): ContactFilters {
  if (!brut || typeof brut !== 'object' || Array.isArray(brut)) throw new Refus(400, 'filtres attendus');
  let f: ContactFilters;
  try { f = normalizeContactFilters(brut); } catch (e) {
    if (e instanceof FiltreContactInvalide) throw new Refus(400, e.message);
    throw e;
  }
  if (!filtersActive(f)) throw new Refus(400, 'aucun filtre : un segment sans filtre viserait tous les contacts');
  return f;
}

function nomValide(brut: unknown): string {
  const nom = typeof brut === 'string' ? brut.trim() : '';
  if (nom === '') throw new Refus(400, 'nom du segment attendu');
  if (nom.length > MAX_NOM_SEGMENT) throw new Refus(400, `nom du segment : ${MAX_NOM_SEGMENT} caractères au plus`);
  return nom;
}

/** La vue d'un segment, ses filtres stockés relus par l'analyseur commun. */
export function vueSegment(s: SegmentEnregistre): SegmentVue {
  let filtres: ContactFilters | null = null;
  try { filtres = filtresValides(s.filtres); } catch (e) {
    if (!(e instanceof Refus)) throw e;
  }
  return { id: s.id, nom: s.nom, filtres, illisible: filtres === null, modifieLe: s.modifieLe.toISOString() };
}

/** Les refus du store, et les nôtres, traduits ; le reste remonte (500). */
function traduire(e: unknown): { code: number; error: string } {
  if (e instanceof Refus) return { code: e.code, error: e.message };
  if (e instanceof NomDeSegmentPris) return { code: 409, error: 'un segment porte déjà ce nom' };
  if (e instanceof TropDeSegments) return { code: 409, error: `${MAX_SEGMENTS_PAR_ESPACE} segments au plus par espace : supprimez-en un` };
  throw e;
}

/** `garde` : la garde des routes du mini CRM (admin). */
export function registerSegmentsEnregistres(app: FastifyInstance, deps: SegmentsEnregistresRouteDeps, garde: Guard): void {
  const base = '/tenants/:tenantId/contacts/segments-enregistres';

  app.get(base, { preHandler: garde }, async (req, reply) => {
    const segments = await deps.store.lister(espaceVerifie(req));
    return reply.code(200).send({ segments: segments.map(vueSegment) });
  });

  app.post(base, { preHandler: garde }, async (req, reply) => {
    const tenantId = espaceVerifie(req);
    const corps = (req.body ?? {}) as { nom?: unknown; filtres?: unknown };
    try {
      const cree = await deps.store.creer(tenantId, nomValide(corps.nom), filtresValides(corps.filtres), req.auth?.userId ?? null);
      return reply.code(201).send(vueSegment(cree));
    } catch (e) {
      const { code, error } = traduire(e);
      return reply.code(code).send({ error });
    }
  });

  app.patch(`${base}/:id`, { preHandler: garde }, async (req, reply) => {
    const tenantId = espaceVerifie(req);
    const { id } = req.params as { id: string };
    if (!estUuid(id)) return reply.code(404).send({ error: 'segment introuvable' });
    const corps = (req.body ?? {}) as { nom?: unknown; filtres?: unknown };
    try {
      const patch: { nom?: string; filtres?: ContactFilters } = {
        ...(corps.nom !== undefined ? { nom: nomValide(corps.nom) } : {}),
        ...(corps.filtres !== undefined ? { filtres: filtresValides(corps.filtres) } : {}),
      };
      if (patch.nom === undefined && patch.filtres === undefined) return reply.code(400).send({ error: 'rien à modifier' });
      const modifie = await deps.store.modifier(tenantId, id, patch);
      if (!modifie) return reply.code(404).send({ error: 'segment introuvable' });
      return reply.code(200).send(vueSegment(modifie));
    } catch (e) {
      const { code, error } = traduire(e);
      return reply.code(code).send({ error });
    }
  });

  app.delete(`${base}/:id`, { preHandler: garde }, async (req, reply) => {
    const tenantId = espaceVerifie(req);
    const { id } = req.params as { id: string };
    if (!estUuid(id) || !(await deps.store.supprimer(tenantId, id))) return reply.code(404).send({ error: 'segment introuvable' });
    return reply.code(204).send();
  });
}
