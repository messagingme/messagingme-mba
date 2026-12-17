'use client';

import { Bouton } from '@/components/Bouton';
import { Icone } from '@/components/Icone';
import { useT } from '@/lib/i18n';
import type { CarteChoix } from '@/lib/questions-numero';

/**
 * UNE CARTE D'UN CHOIX QUI ENGAGE (Julien, 2026-12-17, conception `docs/superpowers/specs/2026-12-17-tunnel-numero-accompagne-design.md`,
 * § 7.5) : son titre, ce qu'on gagne (puces vertes), ce qu'on n'a pas (puces grises), une ligne au pied, un lien « En
 * savoir plus » quand une fiche détaille, et la réponse dessous. Les deux questions qui engagent la posent côte à côte
 * (« Voulez-vous utiliser ce numéro-là ? », « Comment voulez-vous utiliser WhatsApp ? »).
 *
 * `choisie` : `null` tant qu'aucune carte de la question n'est choisie ; sinon, la carte choisie est encadrée et les
 * autres passent en retrait, toujours cliquables pour changer de chemin (règle du tunnel, 2026-11-17).
 */
export function CarteDeChoix({ carte, choisie, choisir, testid, testidReponse, enSavoirPlus, voirSur, surVoir }: {
  carte: CarteChoix;
  choisie: boolean | null;
  choisir(): void;
  /** Le `data-testid` de la carte. */
  testid: string;
  /** Celui de sa réponse, que le CSM vise (`TESTID_TUNNEL.reponse`). */
  testidReponse: string;
  /** L'adresse de la fiche qui détaille, ouverte dans un nouvel onglet. */
  enSavoirPlus?: string;
  /** Les puces (leur texte français) qui portent un lien « Voir » vers une fenêtre (le nom affiché, lot 2, 2026-12-17). */
  voirSur?: readonly string[];
  surVoir?: () => void;
}) {
  const t = useT();
  const voir = (fr: string) => (surVoir && voirSur?.includes(fr) ? (
    <>
      {' '}
      <button type="button" onClick={surVoir} className="font-semibold text-ink-900 underline">{t('Voir', 'See')}</button>
    </>
  ) : null);
  return (
    <div
      data-testid={testid}
      className={`flex flex-col rounded-carte border p-4 ${choisie === true ? 'border-brand-500' : 'border-ink-200'} ${choisie === false ? 'opacity-60 hover:opacity-100' : ''}`}
    >
      <div className="text-sm font-semibold text-ink-900">{t(carte.titre.fr, carte.titre.en)}</div>
      {carte.plus.length + carte.moins.length > 0 && (
        <ul className="mt-2 space-y-1.5 text-sm">
          {carte.plus.map((p) => (
            <li key={p.fr} className="flex gap-2 text-ink-700">
              <Icone nom="valide" taille="ligne" className="mt-0.5 shrink-0 text-succes" titre={t('Oui', 'Yes')} />
              <span>{t(p.fr, p.en)}{voir(p.fr)}</span>
            </li>
          ))}
          {carte.moins.map((m) => (
            <li key={m.fr} className="flex gap-2 text-ink-500">
              <Icone nom="refuse" taille="ligne" className="mt-0.5 shrink-0 text-ink-500" titre={t('Non', 'No')} />
              <span>{t(m.fr, m.en)}{voir(m.fr)}</span>
            </li>
          ))}
        </ul>
      )}
      {carte.pied && <p className="mt-2 text-xs text-ink-500">{t(carte.pied.fr, carte.pied.en)}</p>}
      {enSavoirPlus && (
        <a href={enSavoirPlus} target="_blank" rel="noopener noreferrer" className="mt-2 text-xs font-semibold text-ink-900 underline">
          {t('En savoir plus', 'Learn more')}
        </a>
      )}
      {/* La réponse au pied de la carte : les deux cartes d'une rangée ont leurs boutons à la même hauteur. */}
      <div className="mt-auto pt-3">
        <Bouton
          type="button"
          variante={choisie === true ? 'principal' : 'choix'}
          aria-pressed={choisie === true}
          onClick={choisir}
          data-testid={testidReponse}
        >
          {t(carte.libelle.fr, carte.libelle.en)}
        </Bouton>
      </div>
    </div>
  );
}
