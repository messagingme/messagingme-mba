'use client';

import { useRef, useState, type ReactNode } from 'react';
import { Bouton } from '@/components/Bouton';
import { ApiError } from '@/lib/http';
import { useT } from '@/lib/i18n';
import { BORNES, type Borne } from '@/lib/partage/proposition';
import { ecrireNombre, enMicroEur, lireNombre } from '@/lib/saisie-proposition';
import { cardCls, inputCls } from '@/lib/ui';

/** Ce que les écrans de « Pages devis » (`/ops`) ont en commun : un appel à l'API, et les champs du formulaire. */

export interface Refus { texte: string; code?: string }

/** Un appel à l'API : son refus reste à l'écran, et une session tombée rend la main à `/ops`. `null` : il n'a pas abouti. */
export function useGeste(onPerdue: () => void) {
  const t = useT();
  const [enCours, setEnCours] = useState(false);
  const [refus, setRefus] = useState<Refus | null>(null);
  const faire = async <T,>(geste: () => Promise<T>): Promise<T | null> => {
    setEnCours(true);
    setRefus(null);
    try {
      return await geste();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) onPerdue();
      else if (e instanceof ApiError) {
        const code = typeof e.corps === 'object' && e.corps !== null ? (e.corps as { code?: unknown }).code : undefined;
        setRefus({ texte: e.message, ...(typeof code === 'string' ? { code } : {}) });
      } else setRefus({ texte: t('L’API ne répond pas : réessayez dans un instant.', 'The API is not responding: try again in a moment.') });
      return null;
    } finally {
      setEnCours(false);
    }
  };
  return { enCours, refus, faire };
}

const FAUX = 'border-danger-500 focus:border-danger-500 focus:ring-danger-100';
const LIBELLE = 'block text-xs font-medium text-ink-700';

export function Bloc({ titre, aide, testid, children }: { titre: string; aide?: ReactNode; testid?: string; children: ReactNode }) {
  return (
    <section className={cardCls} {...(testid ? { 'data-testid': testid } : {})}>
      <h3 className="text-sm font-semibold text-ink-900">{titre}</h3>
      {aide && <p className="mt-1 text-xs leading-relaxed text-ink-500">{aide}</p>}
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}

export const Grille = ({ children }: { children: ReactNode }) => <div className="grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-3">{children}</div>;

export function ChampTexte({ libelle, valeur, onValeur, onSortie, testid, max, lignes, exemple, suggestions, faux, fige }: {
  libelle: string;
  valeur: string;
  onValeur: (v: string) => void;
  /** On a quitté le champ. */
  onSortie?: () => void;
  testid: string;
  max: number;
  /** Présent : une zone de plusieurs lignes. */
  lignes?: number;
  exemple?: string;
  /** L'identifiant d'une `datalist`. */
  suggestions?: string;
  /** Ce qui ne va pas dans ce qui est tapé. */
  faux?: string | null;
  fige?: boolean;
}) {
  const commun = {
    className: `${inputCls} mt-1 disabled:bg-ink-50 disabled:text-ink-500 ${faux ? FAUX : ''}`, value: valeur, maxLength: max, 'data-testid': testid,
    'aria-invalid': Boolean(faux), ...(exemple ? { placeholder: exemple } : {}), ...(fige ? { disabled: true } : {}), ...(onSortie ? { onBlur: onSortie } : {}),
  };
  return (
    <label className={LIBELLE}>
      {libelle}
      {lignes
        ? <textarea {...commun} rows={lignes} onChange={(e) => onValeur(e.target.value)} />
        : <input {...commun} {...(suggestions ? { list: suggestions } : {})} onChange={(e) => onValeur(e.target.value)} />}
      {faux && <span className="mt-1 block font-normal text-danger-700">{faux}</span>}
    </label>
  );
}

/** Un bouton qui ouvre le poste. Le même fichier peut se choisir deux fois de suite. */
export function BoutonFichier({ accept, plusieurs, enCours, onFichiers, testid, children }: {
  accept: string; plusieurs?: boolean; enCours: boolean; onFichiers: (fichiers: File[]) => void; testid: string; children: ReactNode;
}) {
  const champ = useRef<HTMLInputElement>(null);
  return (
    <>
      <Bouton type="button" variante="secondaire" taille="petite" disabled={enCours} onClick={() => champ.current?.click()}>{children}</Bouton>
      <input
        ref={champ} type="file" className="hidden" accept={accept} multiple={plusieurs ?? false} data-testid={testid}
        onChange={(e) => { const choisis = [...(e.target.files ?? [])]; e.target.value = ''; if (choisis.length > 0) onFichiers(choisis); }}
      />
    </>
  );
}

interface PropsNombre {
  libelle: string;
  /** Lue au montage seulement : ensuite, le champ garde le texte tapé. Une valeur changée d'ailleurs demande une autre `key`. */
  valeur: number | null;
  borne: Borne;
  /** `null` : vide. `NaN` : illisible, et le formulaire refuse alors de partir. */
  onValeur: (n: number | null) => void;
  testid: string;
  unite?: string;
}

export function ChampNombre({ libelle, valeur, borne, onValeur, testid, unite }: PropsNombre) {
  const t = useT();
  const [texte, setTexte] = useState(() => ecrireNombre(valeur));
  const lu = lireNombre(texte, borne);
  const faux = Number.isNaN(lu);
  const bornes = [ecrireNombre(borne.min), ecrireNombre(borne.max)];
  return (
    <label className={LIBELLE}>
      {libelle}
      <span className="mt-1 flex items-center gap-2">
        <input
          className={`${inputCls} tabular-nums ${faux ? FAUX : ''}`} inputMode="decimal" autoComplete="off" value={texte} data-testid={testid}
          aria-invalid={faux}
          onChange={(e) => { setTexte(e.target.value); onValeur(lireNombre(e.target.value, borne)); }}
          onBlur={() => { if (!faux) setTexte(ecrireNombre(lu)); }}
        />
        {unite && <span className="shrink-0 font-normal text-ink-500">{unite}</span>}
      </span>
      {faux && (
        <span className="mt-1 block font-normal text-danger-700">
          {borne.decimales === 0
            ? t(`Un nombre entier, de ${bornes[0]} à ${bornes[1]}`, `A whole number, from ${bornes[0]} to ${bornes[1]}`)
            : t(`De ${bornes[0]} à ${bornes[1]}, ${borne.decimales} décimales au plus`, `From ${bornes[0]} to ${bornes[1]}, ${borne.decimales} decimals at most`)}
        </span>
      )}
    </label>
  );
}

/** Un prix, tapé en euros et rangé en micro-euros. */
export const ChampEuros = ({ valeur, onValeur, borne = BORNES.prix, unite = '€', ...reste }: Omit<PropsNombre, 'borne'> & { borne?: Borne }) => (
  <ChampNombre {...reste} borne={borne} unite={unite} valeur={valeur === null ? null : valeur / 1_000_000} onValeur={(n) => onValeur(enMicroEur(n))} />
);

export function ChampListe<V extends string | number>({ libelle, valeur, choix, onValeur, testid }: {
  libelle: string; valeur: V; choix: ReadonlyArray<{ valeur: V; nom: string }>; onValeur: (v: V) => void; testid: string;
}) {
  return (
    <label className={LIBELLE}>
      {libelle}
      <select
        className={`${inputCls} mt-1 bg-white`} value={valeur} data-testid={testid}
        onChange={(e) => { const c = choix.find((x) => String(x.valeur) === e.target.value); if (c) onValeur(c.valeur); }}
      >
        {choix.map((c) => <option key={c.valeur} value={c.valeur}>{c.nom}</option>)}
      </select>
    </label>
  );
}
