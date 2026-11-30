'use client';

import { useT } from '@/lib/i18n';

/**
 * LE PIED D'UNE LISTE DE CONTACTS PAGINÉE : combien par page, où on en est, et les deux pas.
 *
 * 🔴 PARTAGÉ ENTRE LE MINI-CRM ET L'AUDIENCE D'UNE CAMPAGNE (2026-11-30), et c'est la raison d'être de ce
 * fichier. Il vivait dans `web/app/contacts/page.tsx` ; quand l'audience a demandé les mêmes pages, le
 * recopier aurait donné deux paginations à tenir d'accord à la main, donc deux échelles le jour où l'une
 * gagne une taille (« comme dans le mini CRM », demande de Julien). Il n'a RIEN changé pour le mini-CRM :
 * mêmes libellés, mêmes `data-testid`, même comportement.
 *
 * ⚠️ « SUIVANT » RESTE POSSIBLE SUR UN TOTAL INCONNU tant que la page est pleine : un comptage en échec ne
 * doit pas enfermer sur la première page.
 */

/** Le nombre de contacts par page : 20 par défaut, 50 ou 100 au plus (demande de Julien, 2026-11-24). */
export const TAILLES_PAGE = [20, 50, 100] as const;
export type TaillePage = (typeof TAILLES_PAGE)[number];

export function Pagination({ taille, page, affiches, total, onTaille, onPage, nommerLesPages = false }: {
  taille: TaillePage;
  page: number;
  affiches: number;
  total: number | null;
  onTaille: (n: TaillePage) => void;
  onPage: (p: number) => void;
  /**
   * 🔴 NOMMER LES PAS « PAGE D'AVANT » ET « PAGE D'APRÈS » PLUTÔT QUE « PRÉCÉDENT » ET « SUIVANT », et ce
   * n'est pas un goût : l'assistant de campagne a déjà un bouton « Suivant » qui change d'ÉTAPE, à quelques
   * centimètres de cette barre. Deux commandes voisines dont l'une CONTIENT le nom de l'autre, c'est une
   * erreur de clic pour la personne, et une ambiguïté stricte pour toute recherche par rôle (deux e2e de
   * l'assistant sont tombés dessus). Le mini-CRM, lui, n'a pas ce voisin et garde ses mots.
   */
  nommerLesPages?: boolean;
}) {
  const t = useT();
  const debut = page * taille;
  const aSuivre = total != null ? debut + affiches < total : affiches === taille;
  const bouton = 'rounded-controle border border-ink-200 px-3 py-1.5 text-sm text-ink-900 transition-colors duration-150 hover:bg-ink-50 disabled:opacity-50 disabled:hover:bg-transparent';
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm text-ink-500" data-testid="contacts-pagination">
      <label className="flex items-center gap-2">
        {t('Afficher', 'Show')}
        <select
          value={taille}
          onChange={(e) => onTaille(Number(e.target.value) as TaillePage)}
          data-testid="contacts-taille-page"
          className="rounded-controle border border-ink-200 bg-white px-2 py-1 text-sm text-ink-900"
        >
          {TAILLES_PAGE.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        {t('contacts par page', 'contacts per page')}
      </label>
      <div className="flex items-center gap-3">
        <span className="tabular-nums">
          {affiches === 0
            ? t('Aucun contact sur cette page', 'No contacts on this page')
            : t(`${debut + 1} à ${debut + affiches}`, `${debut + 1} to ${debut + affiches}`) + (total != null ? t(` sur ${total}`, ` of ${total}`) : '')}
        </span>
        <button onClick={() => onPage(page - 1)} disabled={page === 0} data-testid="contacts-page-precedente" className={bouton}>
          {nommerLesPages ? t('Page d’avant', 'Previous page') : t('Précédent', 'Previous')}
        </button>
        <button onClick={() => onPage(page + 1)} disabled={!aSuivre} data-testid="contacts-page-suivante" className={bouton}>
          {nommerLesPages ? t('Page d’après', 'Next page') : t('Suivant', 'Next')}
        </button>
      </div>
    </div>
  );
}
