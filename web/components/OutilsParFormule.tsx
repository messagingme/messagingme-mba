'use client';

import { Fragment, useState } from 'react';
import { TEINTES } from '@/components/CarteFormule';
import { Icone } from '@/components/Icone';
import { ENDPOINTS, GROUPES_ENDPOINTS } from '@/lib/api-doc-endpoints';
import { FORMULE_DES_OUTILS, FORMULE_DES_POINTS_API } from '@/lib/formule-des-outils';
import { useT } from '@/lib/i18n';
import { OUTILS_MCP } from '@/lib/mcp-outils';
import { compter, FORMULES } from '@/lib/outils-par-formule';
import { FAMILLES_OUTILS } from '@/lib/partage/familles-outils';
import { CARTES_OFFRE, type FormuleChoisie } from '@/lib/questions-numero';

/**
 * LES OUTILS MCP ET LES POINTS D'API, FORMULE PAR FORMULE (Julien, 2026-12-24 : « un tableau très clair de ce qu'il y a comme
 * outil selon les formules »). Une ligne par famille, une colonne par formule ; un nombre en couleur est un nombre qui monte.
 * Une famille ouverte dit chacun de ses outils, rangé sous la plus petite formule qui l'ouvre.
 *
 * Rien n'est compté à la main : la formule de chaque outil est émise depuis le serveur (`formule-des-outils.ts`). Les mêmes
 * données servent la carte du tunnel (`outils-par-formule.ts`), qui ouvre ce tableau dans une fenêtre, et la page Serveur MCP.
 */
interface Outil { nom: string; quoi: string; formule: FormuleChoisie }
interface Famille { cle: string; titre: string; outils: Outil[] }

const FICHES = new Map(OUTILS_MCP.map((o) => [o.nom, o]));

export function OutilsParFormule() {
  const t = useT();
  const [ouverte, setOuverte] = useState<string | null>(null);
  const nomDe = (f: FormuleChoisie): string => { const c = CARTES_OFFRE.find((x) => x.offre === f)!; return t(c.titre.fr, c.titre.en); };

  const parties: Array<{ cle: string; titre: string; familles: Famille[] }> = [
    {
      cle: 'mcp', titre: t('Outils MCP', 'MCP tools'),
      familles: FAMILLES_OUTILS.map((f) => ({
        cle: `mcp-${f.titre.en}`, titre: t(f.titre.fr, f.titre.en),
        outils: f.outils.map((nom) => { const o = FICHES.get(nom); return { nom, quoi: o ? t(...o.quoi) : '', formule: FORMULE_DES_OUTILS[nom] }; }),
      })),
    },
    {
      cle: 'api', titre: t('Points d’API', 'API endpoints'),
      familles: GROUPES_ENDPOINTS.map((g) => ({
        cle: `api-${g.cle}`, titre: t(g.titre[0], g.titre[1]),
        outils: ENDPOINTS.filter((e) => e.groupe === g.cle).flatMap((e) => {
          const nom = `${e.methode} ${e.chemin}`;
          const formule = FORMULE_DES_POINTS_API[nom];
          return formule ? [{ nom, quoi: t(e.resume[0], e.resume[1]), formule }] : [];
        }),
        // Les points d'API d'une agence n'appartiennent à aucune formule : leur famille est vide ici.
      })).filter((f) => f.outils.length > 0),
    },
  ];

  const nombres = (outils: readonly Outil[], fort: boolean) => {
    const petites = outils.map((o) => o.formule);
    return FORMULES.map((f, i) => {
      const n = compter(petites, f);
      const monte = i > 0 && n > compter(petites, FORMULES[i - 1]!);
      return (
        <td key={f} className={`px-2 py-2 text-center tabular-nums sm:px-3 ${fort ? 'text-base font-bold' : ''} ${monte ? `font-bold ${TEINTES[f].coche}` : n === 0 ? 'text-ink-400' : 'text-ink-900'}`}>{n}</td>
      );
    });
  };

  return (
    <div className="space-y-3" data-testid="outils-par-formule">
      <p className="text-sm text-ink-700">
        {t(
          'Un outil MCP est un geste que Claude Code, Codex ou ChatGPT fait pour vous. Un point d’API fait la même chose depuis votre code.',
          'An MCP tool is something Claude Code, Codex or ChatGPT does for you. An API endpoint does the same from your code.',
        )}
        <span data-md="ignorer">{' '}{t('Un nombre en couleur : la formule en ajoute. Touchez une ligne pour voir ses outils.', 'A number in colour: the plan adds some. Tap a row to see its tools.')}</span>
      </p>
      <div className="overflow-x-auto rounded-controle border border-ink-200">
        <table className="w-full text-start text-sm">
          <thead>
            <tr>
              <td className="sticky start-0 z-10 bg-white px-3 py-2" />
              {FORMULES.map((f) => <th key={f} scope="col" className={`px-2 py-2 text-center text-xs font-bold sm:px-3 sm:text-sm ${TEINTES[f].tete}`}>{nomDe(f)}</th>)}
            </tr>
          </thead>
          {parties.map((p) => (
            <tbody key={p.cle}>
              <tr className="border-t border-ink-200 bg-ink-50" data-testid={`outils-total-${p.cle}`}>
                <th scope="row" className="sticky start-0 z-10 bg-ink-50 px-3 py-2 font-bold text-ink-900">{p.titre}</th>
                {nombres(p.familles.flatMap((f) => f.outils), true)}
              </tr>
              {p.familles.map((f) => {
                const depliee = ouverte === f.cle;
                return (
                  <Fragment key={f.cle}>
                    <tr className="border-t border-ink-100">
                      <th scope="row" className="sticky start-0 z-10 bg-white p-0 font-normal">
                        <button
                          type="button" data-md="garder" aria-expanded={depliee} onClick={() => setOuverte(depliee ? null : f.cle)}
                          className="flex w-full min-w-[8.5rem] items-center gap-1.5 px-3 py-2 text-start text-ink-900 hover:underline"
                        >
                          <Icone nom="deplier" taille="petite" className={`shrink-0 text-ink-400 transition-transform duration-150 motion-reduce:transition-none ${depliee ? '' : '-rotate-90 rtl:rotate-90'}`} />
                          {f.titre}
                        </button>
                      </th>
                      {nombres(f.outils, false)}
                    </tr>
                    {depliee && (
                      <tr>
                        <td colSpan={FORMULES.length + 1} className="bg-ink-50 p-0">
                          {/* Collé au cadre, pas au tableau : au téléphone, le texte tient dans l'écran quand les colonnes défilent. */}
                          <div className="sticky start-0 w-[min(100%,calc(100vw-4.75rem))] space-y-4 px-3 py-3">
                            {FORMULES.map((formule) => {
                              const siens = f.outils.filter((o) => o.formule === formule);
                              return siens.length > 0 && (
                                <div key={formule}>
                                  <p className={`text-xs font-bold ${TEINTES[formule].coche}`}>{t(`Dès ${nomDe(formule)}`, `From ${nomDe(formule)}`)}</p>
                                  <ul className="mt-1.5 space-y-1.5">
                                    {siens.map((o) => (
                                      <li key={o.nom} className="text-xs text-ink-700">
                                        <span className="break-all font-mono text-ink-900">{o.nom}</span><br />{o.quoi}
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              );
                            })}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  );
}
