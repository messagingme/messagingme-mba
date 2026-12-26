'use client';

import { Icone } from '@/components/Icone';
import { ListeConversations } from '@/components/MaquettesTelephone';
import { Modale } from '@/components/Modale';
import { dateDeLaGrille, GRILLE_META_FRANCE, prixEnEuros } from '@/lib/grille-meta';
import { useLocale, useT } from '@/lib/i18n';
import { useChezNous } from '@/lib/marque-contexte';
import { AIDE_COMPTE_META_BUSINESS, AIDE_PAYER_META } from '@/lib/partage/aide-connexion';
import { FENETRE_COMPTE_META, FENETRE_NOM, FENETRE_PAIEMENT } from '@/lib/questions-numero';

/**
 * LES FENÊTRES D'EXPLICATION DU TUNNEL DU NUMÉRO (lot 2, Julien, 2026-12-17 : « un truc visuel, qu'on comprenne en un
 * coup d'œil » ; conception `docs/superpowers/specs/2026-12-17-tunnel-numero-accompagne-design.md`, § 8). Chacune dans la
 * modale de la console, l'image d'abord, un lien vers la fiche qui détaille, ouvert dans un nouvel onglet.
 */

const lienFiche = 'text-sm font-semibold text-ink-900 underline';

/** « Pourquoi un moyen de paiement ? » : les trois catégories de Meta, leurs prix (la grille, avec sa date), la franchise. */
export function FenetrePaiement({ ligneDeCredit, onClose }: {
  /** Hors Free : la ligne de crédit est l'autre façon de payer. */
  ligneDeCredit: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const langue = locale === 'en' ? 'en' : 'fr';
  const prix = (c: keyof typeof GRILLE_META_FRANCE.prix) => prixEnEuros(GRILLE_META_FRANCE.prix[c], langue);
  const F = FENETRE_PAIEMENT;
  const intertitre = 'mt-5 text-xs font-semibold uppercase tracking-wide text-ink-500';
  return (
    <Modale titre={t(F.titre.fr, F.titre.en)} taille="moyenne" onClose={onClose} testId="fenetre-paiement">
      <p className="text-sm text-ink-700">{t(F.tete.fr, F.tete.en)}</p>
      <div className={intertitre}>{t(F.premier.fr, F.premier.en)}</div>
      <div className="mt-2 grid gap-2 sm:grid-cols-3">
        {F.categories.map((c) => (
          <div key={c.cle} data-testid={`fenetre-paiement-${c.cle}`} className="rounded-carte border border-ink-200 bg-white p-3">
            <div className="text-sm font-semibold text-ink-900">{t(c.nom.fr, c.nom.en)}</div>
            <div className="text-xs text-ink-500">{t(c.exemples.fr, c.exemples.en)}</div>
            <div className="mt-2 text-lg font-semibold text-ink-900">{prix(c.cle)}</div>
          </div>
        ))}
      </div>
      <div className={intertitre}>{t(F.reponse.fr, F.reponse.en)}</div>
      <div data-testid="fenetre-paiement-franchise" className="mt-2 rounded-carte border border-succes-200 bg-succes-50 p-3 text-sm font-semibold text-ink-900">
        {t(F.franchise.fr, F.franchise.en).replace('{prix}', prix('service'))}
      </div>
      <p className="mt-4 text-sm text-ink-700">{t(F.sansCarte.fr, F.sansCarte.en)}</p>
      {ligneDeCredit && <p data-testid="fenetre-paiement-ligne" className="mt-1 text-sm text-ink-700">{t(F.ligne.fr, F.ligne.en)}</p>}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
        <span data-testid="fenetre-paiement-date" className="text-xs text-ink-500">
          {t(F.date.fr, F.date.en).replace('{date}', dateDeLaGrille(GRILLE_META_FRANCE.enVigueurLe, langue))}
        </span>
        <a href={t(AIDE_PAYER_META.fr, AIDE_PAYER_META.en)} target="_blank" rel="noopener noreferrer" className={lienFiche}>{t(F.lien.fr, F.lien.en)}</a>
      </div>
    </Modale>
  );
}

/**
 * « Qu'est-ce qu'un compte Meta Business ? » : la capture de Julien (l'accueil de Meta Business Suite du portefeuille
 * « Messaging Me »), un rond sur le nom du compte, une flèche sur son menu, trois lignes. Les repères sont posés en
 * pourcentages de l'image (1320 sur 445), ils suivent sa taille. Chez une agence, les lignes seules : la capture porte notre nom.
 */
export function FenetreCompteMeta({ onClose }: { onClose: () => void }) {
  const t = useT();
  const F = FENETRE_COMPTE_META;
  const chezNous = useChezNous();
  return (
    <Modale titre={t(F.titre.fr, F.titre.en)} taille="large" onClose={onClose} testId="fenetre-compte-meta">
      {chezNous && <div className="relative mb-4 overflow-hidden rounded-carte border border-ink-200">
        {/* eslint-disable-next-line @next/next/no-img-element -- une capture fixe, déjà au bon format */}
        <img src={F.image} alt={t(F.alt.fr, F.alt.en)} width={1320} height={445} className="block h-auto w-full" />
        <span data-testid="repere-portefeuille" aria-hidden className="absolute rounded-full border-2 border-danger-600" style={{ left: '12.6%', top: '0.5%', width: '11.4%', height: '10%' }} />
        <span data-testid="repere-menu" aria-hidden className="absolute text-danger-600" style={{ left: '12.4%', top: '52%' }}>
          <Icone nom="designer" taille="grande" />
        </span>
      </div>}
      <ul className="space-y-1.5 text-sm text-ink-700">
        {F.lignes.map((l) => (
          <li key={l.fr} className="flex gap-2">
            <Icone nom="valide" taille="ligne" className="mt-0.5 shrink-0 text-succes" />
            <span>{t(l.fr, l.en)}</span>
          </li>
        ))}
      </ul>
      <a href={t(AIDE_COMPTE_META_BUSINESS.fr, AIDE_COMPTE_META_BUSINESS.en)} target="_blank" rel="noopener noreferrer" className={`mt-4 inline-block ${lienFiche}`}>
        {t(F.lien.fr, F.lien.en)}
      </a>
    </Modale>
  );
}

/** « Ce que vos clients voient » : deux téléphones, le numéro avec l'application, le nom de l'entreprise par l'API. */
export function FenetreNomAffiche({ onClose }: { onClose: () => void }) {
  const t = useT();
  const F = FENETRE_NOM;
  const message = t(F.message.fr, F.message.en);
  return (
    <Modale titre={t(F.titre.fr, F.titre.en)} taille="moyenne" onClose={onClose} testId="fenetre-nom-affiche">
      <div className="flex flex-wrap justify-center gap-6">
        <ListeConversations testid="telephone-application" titre={t(F.application.fr, F.application.en)} nom={F.numero} message={message} />
        <ListeConversations testid="telephone-api" titre={t(F.api.fr, F.api.en)} nom={F.nom} message={message} />
      </div>
      <p className="mt-4 text-center text-sm text-ink-700">{t(F.legende.fr, F.legende.en)}</p>
    </Modale>
  );
}
