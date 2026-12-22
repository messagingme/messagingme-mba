'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bouton } from '@/components/Bouton';
import { Icone } from '@/components/Icone';
import { MbaNotice } from '@/components/MbaNotice';
import { Modale } from '@/components/Modale';
import { Squelette } from '@/components/Squelette';
import { ChampTexte, useGeste } from '@/components/proposition/commun';
import { DocumentsRssi } from '@/components/proposition/DocumentsRssi';
import { EditeurPage } from '@/components/proposition/EditeurPage';
import { FenetreAcces } from '@/components/proposition/FenetreAcces';
import { Statut, useNomDuDevis } from '@/components/proposition/Statut';
import { creerProposition, lireProposition, listerPropositions, type EtatProposition, type PageProposition } from '@/lib/api/propositions';
import { formatDate } from '@/lib/day';
import { ApiError } from '@/lib/http';
import { useLocale, useT } from '@/lib/i18n';
import { adresseProposee, adresseValide, ecrireEuros } from '@/lib/partage/proposition';
import { cadreCls, inputCls } from '@/lib/ui';

/**
 * L'ONGLET « PAGES DEVIS » DE `/ops` (plan `docs/superpowers/plans/2026-12-22-pages-devis.md`) : une page de proposition par
 * client, créée en recopiant une autre ou de zéro, réglée ici, ouverte par le client avec son mot de passe.
 */
export function OpsPropositions({ jeton, onPerdue, onSaisie }: { jeton: string; onPerdue: () => void; onSaisie: (enCours: boolean) => void }) {
  const t = useT();
  const [pages, setPages] = useState<EtatProposition[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  /** `fois` : une page rechargée est un autre formulaire, ses champs gardent le texte tapé et ne se relisent qu'au montage. */
  const [ouverte, setOuverte] = useState<{ page: PageProposition; fois: number } | null>(null);
  const montrer = (page: PageProposition) => setOuverte((o) => ({ page, fois: (o?.fois ?? 0) + 1 }));
  const [creation, setCreation] = useState(false);
  const [acces, setAcces] = useState<EtatProposition | null>(null);
  const { enCours, refus, faire } = useGeste(onPerdue);

  const relire = useCallback(() => {
    let vivant = true;
    listerPropositions(jeton)
      .then((r) => { if (vivant) { setPages(r.pages); setErreur(null); } })
      .catch((e: unknown) => {
        if (!vivant) return;
        if (e instanceof ApiError && e.status === 401) { onPerdue(); return; }
        setErreur(e instanceof ApiError && e.status === 404
          ? t('Les pages devis ne sont pas encore disponibles sur cette version de l’API.', 'Quote pages are not available on this API version yet.')
          : t('Les pages devis ne se lisent pas pour l’instant.', 'Quote pages cannot be read right now.'));
      });
    return () => { vivant = false; };
  }, [jeton, onPerdue, t]);
  useEffect(relire, [relire]);

  const ouvrir = async (id: string) => {
    const r = await faire(() => lireProposition(jeton, id));
    if (r) montrer(r.page);
  };

  if (ouverte) {
    return (
      <EditeurPage
        key={ouverte.fois} jeton={jeton} initiale={ouverte.page} onPerdue={onPerdue} onRecharger={montrer} onSaisie={onSaisie}
        onFermer={() => { setOuverte(null); relire(); }}
      />
    );
  }
  if (erreur) {
    return (
      <div className="space-y-3">
        <MbaNotice kind="error" testid="propositions-erreur">{erreur}</MbaNotice>
        <Bouton type="button" variante="secondaire" taille="petite" data-testid="propositions-reessayer" onClick={() => { setErreur(null); relire(); }}>
          {t('Réessayer', 'Try again')}
        </Bouton>
      </div>
    );
  }
  if (!pages) return <Squelette forme="carte" />;

  const actives = pages.filter((p) => p.statut !== 'archivee');
  const archivees = pages.filter((p) => p.statut === 'archivee');
  const liste = (lignes: EtatProposition[]) => (
    <ul className={`${cadreCls} divide-y divide-ink-100`}>
      {lignes.map((p) => <Ligne key={p.id} page={p} enCours={enCours} onOuvrir={() => { void ouvrir(p.id); }} onAcces={() => setAcces(p)} />)}
    </ul>
  );
  return (
    <div className="space-y-4" data-testid="propositions">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-ink-900">{t('Pages devis', 'Quote pages')}</h2>
          <p className="mt-1 text-xs text-ink-500">
            {t('Une page par client : il règle ses volumes et voit son prix, derrière un mot de passe.', 'One page per customer: they set their volumes and see their price, behind a password.')}
          </p>
        </div>
        <Bouton type="button" data-testid="propositions-nouvelle" onClick={() => setCreation(true)}><Icone nom="ajouter" />{t('Nouvelle page', 'New page')}</Bouton>
      </div>
      {refus && <MbaNotice kind="error" testid="propositions-refus">{refus.texte}</MbaNotice>}
      {actives.length > 0 ? liste(actives) : (
        <p className={`${cadreCls} px-5 py-8 text-center text-sm text-ink-500`} data-testid="propositions-vide">
          {t('Aucune page pour l’instant. « Nouvelle page » en prépare une en quelques minutes.', 'No page yet. “New page” prepares one in a few minutes.')}
        </p>
      )}
      {archivees.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs font-medium text-ink-700" data-testid="propositions-archivees">
            {t(`Pages archivées (${archivees.length})`, `Archived pages (${archivees.length})`)}
          </summary>
          <div className="mt-2">{liste(archivees)}</div>
        </details>
      )}
      <DocumentsRssi jeton={jeton} onPerdue={onPerdue} />
      {creation && (
        <NouvellePage
          jeton={jeton} pages={pages} onPerdue={onPerdue} onFermer={() => setCreation(false)}
          onCreee={(p) => { setCreation(false); montrer(p); }}
        />
      )}
      {acces && <FenetreAcces jeton={jeton} page={acces} onPerdue={onPerdue} onFermer={() => setAcces(null)} />}
    </div>
  );
}

function Ligne({ page, enCours, onOuvrir, onAcces }: { page: EtatProposition; enCours: boolean; onOuvrir: () => void; onAcces: () => void }) {
  const t = useT();
  const { locale } = useLocale();
  const nomDuDevis = useNomDuDevis();
  const { devis } = page;
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3" data-testid={`propositions-ligne-${page.nom}`}>
      <div className="min-w-0 flex-1 basis-56">
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 break-words text-sm font-medium text-ink-900">{page.entreprise}</span>
          <Statut statut={page.statut} />
        </div>
        <p className="mt-0.5 break-words text-xs text-ink-500">
          /devis/{page.nom} · {t(`modifiée le ${formatDate(page.modifieLe, locale)} par ${page.modifiePar}`, `edited on ${formatDate(page.modifieLe, locale)} by ${page.modifiePar}`)}
        </p>
      </div>
      <div className="w-48 text-xs text-ink-700" data-testid="propositions-devis">
        {devis ? (
          <>
            <p className="break-words font-medium text-ink-900">{devis.numero}</p>
            <p className="mt-0.5 tabular-nums">
              {ecrireEuros(devis.montantMicroEur)} {t('HT', 'before tax')}
              {devis.statut !== 'en_attente' && ` · ${nomDuDevis(devis.statut)}`}
              {!page.devisAJour && <span className="text-danger-700"> · {t('pas à jour', 'out of date')}</span>}
            </p>
          </>
        ) : <p className="text-ink-500">{t('Pas de devis', 'No quote')}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {page.statut === 'en_ligne' && (
          <Bouton type="button" variante="discret" taille="petite" data-testid="propositions-acces" onClick={onAcces}>{t('Adresse et mot de passe', 'Address and password')}</Bouton>
        )}
        <Bouton type="button" variante="secondaire" taille="petite" disabled={enCours} data-testid="propositions-ouvrir" onClick={onOuvrir}>{t('Modifier', 'Edit')}</Bouton>
      </div>
    </li>
  );
}

function NouvellePage({ jeton, pages, onPerdue, onFermer, onCreee }: {
  jeton: string;
  pages: EtatProposition[];
  onPerdue: () => void;
  onFermer: () => void;
  onCreee: (p: PageProposition) => void;
}) {
  const t = useT();
  const { enCours, refus, faire } = useGeste(onPerdue);
  // La dernière touchée d'abord : c'est presque toujours celle qui ressemble à la suivante.
  const [depuis, setDepuis] = useState(() => (pages.find((p) => p.statut !== 'archivee') ?? pages[0])?.id ?? '');
  const [entreprise, setEntreprise] = useState('');
  /** `null` : l'adresse suit le nom de l'entreprise, jusqu'à ce qu'on la tape soi-même. */
  const [saisie, setSaisie] = useState<string | null>(null);
  const nom = saisie ?? adresseProposee(entreprise);
  const fausse = nom !== '' && !adresseValide(nom);

  const creer = async () => {
    const r = await faire(() => creerProposition(jeton, { entreprise, nom, siren: null, site: null, depuis: depuis === '' ? null : depuis }));
    if (r) onCreee(r.page);
  };

  // Pendant l'envoi, la fenêtre reste : fermée, sa réponse viendrait remplacer la page qu'on aurait ouverte entre-temps.
  return (
    <Modale titre={t('Nouvelle page devis', 'New quote page')} testId="proposition-nouvelle" onClose={() => { if (!enCours) onFermer(); }}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void creer(); }}>
        <label className="block text-xs font-medium text-ink-700">
          {t('Partir de', 'Start from')}
          <select className={`${inputCls} mt-1 bg-white`} value={depuis} data-testid="proposition-nouvelle-depuis" onChange={(e) => setDepuis(e.target.value)}>
            {pages.map((p) => <option key={p.id} value={p.id}>{t(`La page de ${p.entreprise}`, `The ${p.entreprise} page`)}</option>)}
            <option value="">{t('Zéro : nos textes habituels, aucun prix', 'Scratch: our usual texts, no prices')}</option>
          </select>
          {depuis !== '' && (
            <span className="mt-1 block font-normal leading-relaxed text-ink-500">
              {t(
                'Ses prix, ses textes et ses cas d’usage sont repris. Son nom, son SIREN, son site, son logo et son mot de passe, non : relisez quand même les textes.',
                'Its prices, texts and use cases are copied. Its name, SIREN, website, logo and password are not: still, read the texts again.',
              )}
            </span>
          )}
        </label>
        <ChampTexte libelle={t('Entreprise', 'Company')} valeur={entreprise} max={120} testid="proposition-nouvelle-entreprise" onValeur={setEntreprise} />
        <ChampTexte
          libelle={t('Adresse de la page, après app.messagingme.fr/devis/', 'Page address, after app.messagingme.fr/devis/')} valeur={nom} max={40}
          testid="proposition-nouvelle-nom" onValeur={(v) => setSaisie(v.toLowerCase())}
          faux={fausse ? t('Des lettres sans accent, des chiffres et des tirets, 2 au moins', 'Letters without accents, digits and dashes, at least 2') : null}
        />
        {refus && <MbaNotice kind="error" testid="proposition-nouvelle-refus">{refus.texte}</MbaNotice>}
        <div className="flex justify-end gap-2">
          <Bouton type="button" variante="secondaire" disabled={enCours} onClick={onFermer}>{t('Annuler', 'Cancel')}</Bouton>
          <Bouton type="submit" enCours={enCours} disabled={enCours || entreprise.trim() === '' || !adresseValide(nom)} data-testid="proposition-nouvelle-creer">
            {t('Créer la page', 'Create the page')}
          </Bouton>
        </div>
      </form>
    </Modale>
  );
}
