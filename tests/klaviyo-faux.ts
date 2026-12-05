import type { HttpGet } from '../src/lib/http-get';
import { API_KLAVIYO } from '../src/klaviyo/client';
import type { EtatSignauxKlaviyo } from '../src/klaviyo/klaviyo.pg';

/** La remontée des signaux d'un espace qui vient de brancher Klaviyo (lot C) : éteinte, sans refus ni compte. */
export const SIGNAUX_ETEINTS: EtatSignauxKlaviyo = {
  actifs: false, resume: false, refus: null, refusLe: null, envoyes: 0, envoyesLe: null, sansProfil: 0, sansProfilLe: null,
};

/**
 * UN COMPTE KLAVIYO SIMULÉ, derrière le vrai client (`src/klaviyo/client.ts`) : la liste des segments (10 par page, comme
 * Klaviyo), et les profils de chaque segment, page par page, au curseur `p<n>`. Le compte se modifie entre deux
 * synchronisations (un profil qui sort, un segment supprimé) ; `refuser` fait répondre un statut au N-ième appel de profils
 * (401 d'une clé révoquée en pleine lecture, 404 d'un segment supprimé, 500 d'une panne).
 */
export interface ProfilSimule { id: string; tel: string | null; prenom?: string; nom?: string }
export interface SegmentSimule { id: string; nom: string; pages: ProfilSimule[][] }

export interface FauxKlaviyo extends HttpGet {
  compte: { segments: SegmentSimule[] };
  appels: string[];
  /** Le statut rendu au prochain appel de profils qui correspond, puis oublié. */
  refuser(statut: number, o?: { segmentId?: string; curseur?: string | null }): void;
}

const PAR_PAGE_SEGMENTS = 10;

export function fauxKlaviyo(segments: SegmentSimule[]): FauxKlaviyo {
  const refus: Array<{ statut: number; segmentId?: string; curseur?: string | null }> = [];
  const faux: FauxKlaviyo = {
    compte: { segments },
    appels: [],
    refuser(statut, o = {}) { refus.push({ statut, ...o }); },
    async get(url) {
      faux.appels.push(url);
      const u = new URL(url);
      const curseur = u.searchParams.get('page[cursor]');
      if (u.pathname === '/api/segments/') {
        const debut = curseur === null ? 0 : Number(curseur.slice(1));
        const tranche = faux.compte.segments.slice(debut, debut + PAR_PAGE_SEGMENTS);
        const suite = debut + PAR_PAGE_SEGMENTS < faux.compte.segments.length ? `${API_KLAVIYO}/segments/?page%5Bcursor%5D=s${debut + PAR_PAGE_SEGMENTS}` : null;
        return { status: 200, json: { data: tranche.map((s) => ({ type: 'segment', id: s.id, attributes: { name: s.nom } })), links: { next: suite } } };
      }
      const m = /^\/api\/segments\/([^/]+)\/profiles\/$/.exec(u.pathname);
      if (!m) return { status: 404, json: null };
      const segmentId = m[1]!;
      const i = refus.findIndex((r) => (r.segmentId === undefined || r.segmentId === segmentId) && (r.curseur === undefined || r.curseur === curseur));
      if (i >= 0) {
        const [r] = refus.splice(i, 1);
        return { status: r!.statut, json: { errors: [] } };
      }
      const seg = faux.compte.segments.find((s) => s.id === segmentId);
      if (!seg) return { status: 404, json: { errors: [] } };
      const n = curseur === null ? 0 : Number(curseur.slice(1));
      const page = seg.pages[n] ?? [];
      const suite = n + 1 < seg.pages.length ? `${API_KLAVIYO}/segments/${segmentId}/profiles/?page%5Bcursor%5D=p${n + 1}&page%5Bsize%5D=100` : null;
      return {
        status: 200,
        json: {
          data: page.map((p) => ({ type: 'profile', id: p.id, attributes: { phone_number: p.tel, first_name: p.prenom ?? null, last_name: p.nom ?? null } })),
          links: { next: suite },
        },
      };
    },
  };
  return faux;
}
