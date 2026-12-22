'use client';

import { useEffect, useState } from 'react';
import { Bouton, classesBouton } from '@/components/Bouton';
import { BoutonConfirme } from '@/components/Confirmation';
import { MbaNotice } from '@/components/MbaNotice';
import {
  ajouterDocumentRssi, lireDocumentRssi, listerDocumentsRssi, modifierDocumentRssi, retirerDocumentRssi, type DocumentRssi,
} from '@/lib/api/propositions';
import { formatDate } from '@/lib/day';
import { ApiError } from '@/lib/http';
import { useLocale, useT } from '@/lib/i18n';
import { fileToDataUrl } from '@/lib/image';
import { poids } from '@/lib/medias';
import { DOCUMENT_RSSI_MAX } from '@/lib/partage/proposition';
import { titreDeFichier } from '@/lib/saisie-proposition';
import { cadreCls, inputCls } from '@/lib/ui';
import { BoutonFichier, ChampTexte, useGeste } from './commun';

/**
 * LES DOCUMENTS RSSI, communs à toutes les pages : le client les trouve rangés par thème, dans l'ordre où ils sont ici. Un titre
 * ou un thème retouché s'enregistre en quittant son champ, et ce qui n'a pas pu l'être reste à l'écran.
 */
export function DocumentsRssi({ jeton, onPerdue }: { jeton: string; onPerdue: () => void }) {
  const t = useT();
  const { enCours, refus, faire } = useGeste(onPerdue);
  /** `null` : pas encore lus, ou une API d'avant qui ne les connaît pas. */
  const [documents, setDocuments] = useState<DocumentRssi[] | null>(null);
  const [panne, setPanne] = useState(false);
  const [theme, setTheme] = useState('');
  const [envoi, setEnvoi] = useState<string | null>(null);
  const [tropLourds, setTropLourds] = useState<string[]>([]);
  /** Ceux qu'un refus a laissés de côté, lui compris. */
  const [restes, setRestes] = useState<string[]>([]);

  useEffect(() => {
    let vivant = true;
    listerDocumentsRssi(jeton)
      .then((r) => { if (vivant) setDocuments(r.documents); })
      // Une session perdue se dit déjà par la liste des pages, lue en même temps.
      .catch((e: unknown) => { if (vivant) setPanne(!(e instanceof ApiError && (e.status === 404 || e.status === 401))); });
    return () => { vivant = false; };
  }, [jeton]);
  if (panne) return <MbaNotice kind="error">{t('Les documents RSSI ne se lisent pas pour l’instant : rechargez la page.', 'The security documents cannot be read right now: reload the page.')}</MbaNotice>;
  if (!documents) return null;

  const occupe = enCours || envoi !== null;
  const changer = (f: (tous: DocumentRssi[]) => DocumentRssi[]) => setDocuments((tous) => tous && f(tous));
  const mettre = (d: DocumentRssi) => changer((tous) => tous.map((x) => (x.id === d.id ? d : x)));
  const peser = (fichiers: File[]) => {
    setTropLourds(fichiers.filter((f) => f.size > DOCUMENT_RSSI_MAX).map((f) => f.name));
    return fichiers.filter((f) => f.size <= DOCUMENT_RSSI_MAX);
  };

  /** Un à la fois, dans l'ordre du choix. Un refus arrête la suite : ceux d'avant sont rangés, et la liste le montre. */
  const ajouter = async (choisis: File[]) => {
    const bons = peser(choisis);
    setRestes([]);
    for (const [i, f] of bons.entries()) {
      setEnvoi(t(`Envoi de ${f.name}, ${i + 1} sur ${bons.length}`, `Uploading ${f.name}, ${i + 1} of ${bons.length}`));
      const r = await faire(async () => ajouterDocumentRssi(jeton, { titre: titreDeFichier(f.name), groupe: theme, fichier: await fileToDataUrl(f) }));
      if (!r) { setRestes(bons.slice(i).map((x) => x.name)); break; }
      changer((tous) => [...tous, r.document]);
    }
    setEnvoi(null);
  };

  const modifier = async (id: string, champs: { titre?: string; groupe?: string }) => {
    const r = await faire(() => modifierDocumentRssi(jeton, id, champs));
    if (r) mettre(r.document);
    return r?.document ?? null;
  };
  const remplacer = async (id: string, choisis: File[]) => {
    const [f] = peser(choisis);
    const r = f && await faire(async () => modifierDocumentRssi(jeton, id, { fichier: await fileToDataUrl(f) }));
    if (r) mettre(r.document);
  };
  const retirer = async (id: string) => {
    if (await faire(() => retirerDocumentRssi(jeton, id))) changer((tous) => tous.filter((x) => x.id !== id));
  };
  const telecharger = async (d: DocumentRssi) => {
    const pdf = await faire(() => lireDocumentRssi(jeton, d.id));
    if (!pdf) return;
    const href = URL.createObjectURL(pdf);
    Object.assign(document.createElement('a'), { href, download: `${d.titre}.pdf` }).click();
    // Libérée après coup : tout de suite, certains navigateurs annulent le téléchargement qu'ils venaient de commencer.
    setTimeout(() => URL.revokeObjectURL(href), 30_000);
  };

  return (
    <section className="space-y-3 pt-4" data-testid="documents-rssi">
      <div>
        <h2 className="text-sm font-semibold text-ink-900">{t('Documents RSSI', 'Security documents')}</h2>
        <p className="mt-1 text-xs text-ink-500">
          {t('Vos PDF de conformité, les mêmes sur toutes les pages qui les montrent. Le client les trouve rangés par thème.', 'Your compliance PDFs, the same on every page that shows them. The customer finds them sorted by topic.')}
        </p>
      </div>
      <datalist id="themes-rssi">{[...new Set(documents.map((d) => d.groupe))].filter(Boolean).map((g) => <option key={g} value={g} />)}</datalist>
      {documents.length > 0 && (
        <ul className={`${cadreCls} divide-y divide-ink-100`}>
          {documents.map((d) => (
            <LigneDocument
              key={d.id} document={d} enCours={occupe} onModifier={(champs) => modifier(d.id, champs)} onTelecharger={() => { void telecharger(d); }}
              onRemplacer={(fichiers) => { void remplacer(d.id, fichiers); }} onRetirer={() => { void retirer(d.id); }}
            />
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-full max-w-xs">
          <ChampTexte
            libelle={t('Thème des PDF à ajouter', 'Topic of the PDFs to add')} valeur={theme} max={80} testid="documents-rssi-theme" suggestions="themes-rssi"
            exemple={t('Politiques', 'Policies')} onValeur={setTheme}
          />
        </div>
        <BoutonFichier accept="application/pdf" plusieurs enCours={occupe} testid="documents-rssi-fichiers" onFichiers={(f) => { void ajouter(f); }}>
          {t('Ajouter des PDF', 'Add PDFs')}
        </BoutonFichier>
        {envoi && <p className="pb-2 text-xs text-ink-700" role="status">{envoi}</p>}
      </div>
      {tropLourds.length > 0 && (
        <MbaNotice kind="error">{t(`Trop lourd, 10 Mo au plus : ${tropLourds.join(', ')}`, `Too heavy, 10 MB at most: ${tropLourds.join(', ')}`)}</MbaNotice>
      )}
      {refus && <MbaNotice kind="error" testid="documents-rssi-refus">{refus.texte}</MbaNotice>}
      {restes.length > 0 && <MbaNotice kind="error">{t(`Pas ajoutés : ${restes.join(', ')}`, `Not added: ${restes.join(', ')}`)}</MbaNotice>}
    </section>
  );
}

function LigneDocument({ document: d, enCours, onModifier, onRemplacer, onTelecharger, onRetirer }: {
  document: DocumentRssi;
  enCours: boolean;
  onModifier: (champs: { titre?: string; groupe?: string }) => Promise<DocumentRssi | null>;
  onRemplacer: (fichiers: File[]) => void;
  onTelecharger: () => void;
  onRetirer: () => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const [titre, setTitre] = useState(d.titre);
  const [groupe, setGroupe] = useState(d.groupe);
  const quitterTitre = async () => {
    if (titre.trim() === '') { setTitre(d.titre); return; }
    const garde = titre === d.titre ? null : await onModifier({ titre });
    // Seulement si rien n'a été retapé pendant l'envoi.
    if (garde) setTitre((t0) => (t0 === titre ? garde.titre : t0));
  };
  const quitterTheme = async () => {
    const garde = groupe === d.groupe ? null : await onModifier({ groupe });
    if (garde) setGroupe((g0) => (g0 === groupe ? garde.groupe : g0));
  };
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3" data-testid="document-rssi">
      <input
        className={`${inputCls} min-w-0 flex-1 basis-64`} aria-label={t('Titre', 'Title')} value={titre} maxLength={160} data-testid="document-rssi-titre"
        onChange={(e) => setTitre(e.target.value)} onBlur={() => { void quitterTitre(); }}
      />
      <input
        className={`${inputCls} min-w-0 flex-1 basis-40 sm:max-w-48`} aria-label={t('Thème', 'Topic')} placeholder={t('Sans thème', 'No topic')} value={groupe} maxLength={80}
        list="themes-rssi" data-testid="document-rssi-theme" onChange={(e) => setGroupe(e.target.value)} onBlur={() => { void quitterTheme(); }}
      />
      <p className="text-xs tabular-nums text-ink-500">{poids(d.octets)} · {formatDate(d.ajouteLe, locale)}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Bouton type="button" variante="discret" taille="petite" disabled={enCours} data-testid="document-rssi-telecharger" onClick={onTelecharger}>{t('Télécharger', 'Download')}</Bouton>
        <BoutonFichier accept="application/pdf" enCours={enCours} testid="document-rssi-fichier" onFichiers={onRemplacer}>{t('Remplacer', 'Replace')}</BoutonFichier>
        <BoutonConfirme
          question={t('Retirer ce document de toutes les pages ?', 'Remove this document from all pages?')} className={classesBouton('discret', 'petite')} disabled={enCours}
          testId="document-rssi-retirer" onConfirme={onRetirer}
        >
          {t('Retirer', 'Remove')}
        </BoutonConfirme>
      </div>
    </li>
  );
}
