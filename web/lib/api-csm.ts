import { request } from './http';

/**
 * LA SÉANCE DU CSM DE LA CONSOLE (lot 4 du CSM virtuel) : les routes de `src/http/csm.ts`, sous la session de l'admin. Le
 * panneau mène la boucle : un message, puis un pas après l'autre tant que la suite est due (`pas` rend `suite`).
 */

/** Une entrée du fil telle que le serveur la montre : les textes, et de chaque outil son nom et son état, jamais son résultat. */
export type EntreeCsm =
  | { id: string; role: 'client'; texte: string; le: string }
  | { id: string; role: 'csm'; texte: string; le: string }
  | {
    id: string; role: 'outil'; outil: string; etat: EtatAppelCsm; erreur: boolean;
    /** L'écran de ce que l'outil a fait, une adresse complète de la console. */
    ecran: string | null;
    /** L'écran que le CSM ouvre à côté du panneau (`emmener`), un chemin de la console. */
    emmener: string | null;
    /** Le `data-testid` du bouton que le CSM entoure d'un cadre (`montrer`, `src/csm/reperes.ts`). */
    montrer?: string | null;
    le: string;
  };

export type EtatAppelCsm = 'a_accorder' | 'accorde' | 'en_cours' | 'fait' | 'inconnu' | 'refuse' | 'annule';

/** Ce qu'une action du chantier est devenue (`ETATS_ACTION` de `src/csm/fiche-besoin.ts`). */
export type EtatActionCsm = 'propose' | 'valide' | 'construit' | 'teste' | 'en_ligne';

/** La fiche de besoin, telle que le CSM la tient ; lue sans confiance (le panneau n'en affiche que ce qu'il reconnaît). */
export interface FicheCsm {
  demande?: string;
  besoin?: string | null;
  niveau_choisi?: number | null;
  niveaux_proposes?: Array<{ titre?: string; offre?: string; limites?: string }>;
  plan?: string[];
  actions?: Array<{ quoi?: string; etat?: EtatActionCsm }>;
  /** Ce qui a été créé ou réglé, et où le retrouver (un écran de la console, une fiche d'aide). */
  ecrans?: Array<{ quoi?: string; ou?: string }>;
  questions_ouvertes?: string[];
}

export interface SeanceCsm {
  id: string;
  fil: EntreeCsm[];
  fiche: FicheCsm | null;
  en_cours: boolean;
  suite_due: boolean;
  accord: { appel_id: string; outil: string; arguments: string; destination: string | null; raison: 'sortie' | 'ecriture_apres_lecture' } | null;
  budget: { offert_restant_eur: number; sur_credit: boolean };
  /** L'outil que le prochain pas exécutera, pour dire l'activité en clair ; `null` : le modèle réfléchit. */
  prochain_outil: string | null;
  ouverte: boolean;
}

/** L'écran que la personne regarde : la clé de nav de la page et son chemin. */
export interface EcranCsm {
  cle: string | null;
  chemin: string;
}

/**
 * L'écran affiché vient d'être écrit par le CSM (l'adresse `ecran` d'un outil fait) : la coquille remonte le contenu de la
 * page, qui relit ses données. Un événement de fenêtre, comme la session expirée.
 */
export const CSM_ECRAN_A_JOUR_EVENT = 'mm:csm-ecran-a-jour';

const base = (tenantId: string): string => `/tenants/${encodeURIComponent(tenantId)}/csm/seance`;
const json = (corps: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(corps), headers: { 'content-type': 'application/json' } });

/** La séance ouverte de l'admin, créée s'il n'y en a pas. */
export const ouvrirSeanceCsm = (tenantId: string): Promise<{ seance: SeanceCsm }> =>
  request(base(tenantId), json({}));

export const lireSeanceCsm = (tenantId: string, id: string): Promise<{ seance: SeanceCsm }> =>
  request(`${base(tenantId)}/${encodeURIComponent(id)}`);

export const ecrireAuCsm = (tenantId: string, id: string, texte: string, ecran: EcranCsm): Promise<{ seance: SeanceCsm }> =>
  request(`${base(tenantId)}/${encodeURIComponent(id)}/message`, json({ texte, ecran }));

/** Un pas : un appel d'outil en attente, ou un appel au modèle. `suite` : un autre pas est dû. */
export const pasDuCsm = (tenantId: string, id: string): Promise<{ seance: SeanceCsm; suite: boolean }> =>
  request(`${base(tenantId)}/${encodeURIComponent(id)}/pas`, json({}));

export const accorderAuCsm = (tenantId: string, id: string, appelId: string, accorde: boolean): Promise<{ seance: SeanceCsm }> =>
  request(`${base(tenantId)}/${encodeURIComponent(id)}/accord`, json({ appel_id: appelId, accorde }));

export const fermerSeanceCsm = (tenantId: string, id: string): Promise<void> =>
  request(`${base(tenantId)}/${encodeURIComponent(id)}/fermer`, json({}));
