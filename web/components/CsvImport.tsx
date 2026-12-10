'use client';

import { useEffect, useState } from 'react';
import { useT } from '@/lib/i18n';
import { previewImport, importCsv, listUserFields, createUserField, ApiError, type ImportReport, type ImportPreview, type ColumnMapping, type UserFieldDef } from '@/lib/api';
import { inputCls } from '@/lib/ui';
import { Bouton } from '@/components/Bouton';
import { Icone } from '@/components/Icone';
import { slugify } from '@/lib/partage/cle-champ';
import { lireTexteCsv } from '@/lib/lire-csv';

// --- Import CSV avec mapping des colonnes (composant partagé Contacts + Campagne) ---

// Catégories proposées pour chaque colonne IMPORTÉE. phone/name = attributs standard ; les
// autres presets, les champs perso de l'espace (`champ:<clé>`) et « custom » (un champ créé à la volée)
// sont des champs perso (fields.<key>). L'inclusion (importer ou non la colonne) est gérée à part par une
// case à cocher. Les CATEGORIES (avec labels traduits) sont construites DANS CsvImport car useT() est
// inappelable au niveau module.
const PRESET_KEYS = ['prenom', 'nom_de_famille', 'email', 'ville', 'societe'];
/** Préfixe de la valeur d'un champ perso EXISTANT dans le menu ; « custom » reste le champ créé à la volée. */
const CHAMP = 'champ:';

interface Choice {
  /** Importer cette colonne ? (case à cocher) */
  include: boolean;
  choice: string;
  /** Le NOM du champ à créer (libellé), quand `choice === 'custom'` ; sa clé en est le slug. */
  customKey: string;
}

function initChoices(preview: ImportPreview, existants: ReadonlySet<string>): Record<string, Choice> {
  const out: Record<string, Choice> = {};
  for (const h of preview.headers) {
    const m = preview.mapping.columns[h] ?? { target: 'ignore' as const };
    let choice = 'custom';
    let customKey = '';
    if (m.target === 'phone') choice = 'phone';
    else if (m.target === 'name') choice = 'name';
    else if (m.target === 'custom') {
      const k = m.key ?? '';
      if (PRESET_KEYS.includes(k)) choice = k;
      else if (existants.has(k)) choice = CHAMP + k;
      // Le nom proposé pour le nouveau champ : l'en-tête (« Conseiller lien Calendly »), dont la clé est le slug, sauf
      // si l'aperçu a proposé une autre clé, gardée telle quelle.
      else customKey = k === '' || k === slugify(h) ? h : k;
    }
    // Par défaut : on coche ce qui est reconnu (téléphone, nom, prénom, email, ville, société, un champ perso
    // qui existe déjà), on laisse décoché le reste (bruit CRM), à l'utilisateur de cocher ce qu'il veut garder.
    const include = choice !== 'custom';
    out[h] = { include, choice, customKey };
  }
  return out;
}

function buildMapping(headers: string[], choices: Record<string, Choice>): ColumnMapping {
  const columns: ColumnMapping['columns'] = {};
  for (const h of headers) {
    const c = choices[h] ?? { include: false, choice: 'custom', customKey: '' };
    if (!c.include) columns[h] = { target: 'ignore' };
    else if (c.choice === 'phone') columns[h] = { target: 'phone' };
    else if (c.choice === 'name') columns[h] = { target: 'name' };
    else if (c.choice === 'custom') columns[h] = { target: 'custom', key: c.customKey.trim() ? slugify(c.customKey) : slugify(h) };
    else columns[h] = { target: 'custom', key: c.choice.startsWith(CHAMP) ? c.choice.slice(CHAMP.length) : c.choice };
  }
  return { columns };
}

/**
 * Flux d'import CSV réutilisable : fichier/collage -> previewImport -> mapping des colonnes -> opt-in + tags
 * -> importCsv -> rapport. Utilisé tel quel dans l'onglet Contacts (tags optionnels) et comme source
 * « Import fichier » d'une campagne (requireTag : les tags servent alors à cibler les contacts importés).
 *
 * `onImported` reçoit `{ report, tags }` où `tags` = la liste normalisée réellement envoyée à importCsv
 * (trim, non vides, dédupliqués) : l'appelant campagne s'en sert pour filtrer.
 */
export function CsvImport({ tenantId, requireTag = false, onImported, onBusyChange }: {
  tenantId: string;
  requireTag?: boolean;
  onImported: (result: { report: ImportReport; tags: string[] }) => void;
  /** Remonte l'état « occupé » (analyse/import en vol) : l'appelant peut geler ce qui le démonterait. */
  onBusyChange?: (busy: boolean) => void;
}): React.JSX.Element {
  const t = useT();
  // Catégories des colonnes importées : les `value` restent des clés techniques, seuls les labels sont traduits.
  const CATEGORIES: Array<{ value: string; label: string }> = [
    { value: 'phone', label: t('Téléphone', 'Phone') },
    { value: 'name', label: t('Nom', 'Name') },
    { value: 'prenom', label: t('Prénom', 'First name') },
    { value: 'nom_de_famille', label: t('Nom de famille', 'Last name') },
    { value: 'email', label: t('Email', 'Email') },
    { value: 'ville', label: t('Ville', 'City') },
    { value: 'societe', label: t('Société', 'Company') },
  ];
  // Les champs perso de l'espace, proposés dans le menu de chaque colonne. Un champ JSON ne se remplit pas par un
  // import (le serveur ignore sa colonne) : il n'est pas proposé. Un relevé en échec laisse le menu sans eux, et
  // « Nouveau champ… » reste là.
  const [champsPerso, setChampsPerso] = useState<UserFieldDef[]>([]);
  useEffect(() => {
    let vivant = true;
    listUserFields(tenantId)
      .then(({ fields }) => { if (vivant) setChampsPerso(fields.filter((f) => f.type !== 'json' && !PRESET_KEYS.includes(f.key))); })
      .catch(() => { if (vivant) setChampsPerso([]); });
    return () => { vivant = false; };
  }, [tenantId]);
  const clesExistantes = new Set(champsPerso.map((f) => f.key));
  const [csv, setCsv] = useState('');
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [optIn, setOptIn] = useState(true);
  const [tagsInput, setTagsInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [showPaste, setShowPaste] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);

  // Tags réellement posés : trim, non vides, dédup. Sert au bouton (requireTag) ET à onImported.
  const normalizedTags = Array.from(new Set(tagsInput.split(',').map((s) => s.trim()).filter((s) => s !== '')));
  const tagsMissing = requireTag && normalizedTags.length === 0;
  // Remonte l'état occupé (l'appelant désactive ce qui démonterait ce composant pendant un import en vol).
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);

  // Analyse le CSV (depuis un fichier ou du texte collé) et enchaîne DIRECTEMENT sur le mapping.
  // On n'affiche jamais les données brutes.
  async function analyze(src?: string) {
    const text = src ?? csv;
    if (text.trim() === '') return;
    setBusy(true);
    setError(null);
    try {
      const p = await previewImport(tenantId, text);
      setCsv(text);
      setPreview(p);
      setChoices(initChoices(p, clesExistantes));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Analyse impossible', 'Analysis failed'));
    } finally {
      setBusy(false);
    }
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    await analyze(await lireTexteCsv(file));
  }

  async function submit() {
    if (!preview) return;
    setBusy(true);
    setError(null);
    setReport(null);
    try {
      const mapping = buildMapping(preview.headers, choices);
      // Un « Nouveau champ… » se crée d'abord sous le nom saisi : l'import le créerait seul, mais avec sa clé pour
      // libellé (« conseiller_lien_calendly »). Un 409 (le champ existe déjà, ou c'est un champ de base) laisse l'import
      // écrire sur la clé comme avant.
      const nouveaux = new Map<string, string>();
      for (const h of preview.headers) {
        const c = choices[h];
        if (!c?.include || c.choice !== 'custom') continue;
        const libelle = c.customKey.trim() || h;
        const cle = slugify(libelle);
        if (!clesExistantes.has(cle) && !PRESET_KEYS.includes(cle)) nouveaux.set(cle, libelle);
      }
      for (const libelle of nouveaux.values()) {
        try {
          await createUserField(tenantId, { label: libelle, type: 'text' });
        } catch (err) {
          if (!(err instanceof ApiError && err.status === 409)) throw err;
        }
      }
      const r = await importCsv(tenantId, csv, optIn, normalizedTags, mapping);
      setReport(r);
      onImported({ report: r, tags: normalizedTags });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Import impossible', 'Import failed'));
    } finally {
      setBusy(false);
    }
  }

  function setChoice(header: string, patch: Partial<Choice>) {
    setChoices((prev) => {
      const cur = prev[header] ?? { include: true, choice: 'custom', customKey: '' };
      const next: Choice = { ...cur, ...patch };
      // En passant sur « Nouveau champ… », pré-remplir son nom (l'en-tête) pour qu'il soit éditable, plutôt
      // qu'un champ vide.
      if (patch.choice === 'custom' && next.customKey.trim() === '') next.customKey = header;
      return { ...prev, [header]: next };
    });
  }

  function toggleInclude(header: string) {
    setChoices((prev) => {
      const cur = prev[header] ?? { include: false, choice: 'custom', customKey: '' };
      return { ...prev, [header]: { ...cur, include: !cur.include } };
    });
  }

  const includedCount = preview ? preview.headers.filter((h) => choices[h]?.include).length : 0;
  const hasPhone = preview ? preview.headers.some((h) => choices[h]?.include && choices[h]?.choice === 'phone') : false;
  // Les dates que l'import refusera (plan 2026-12-07, B3) : l'aperçu les juge sur le mapping PROPOSÉ, où chaque colonne
  // est importée ; ici, seulement celles que la personne importe encore vers le même champ.
  const colonnesChoisies = preview ? buildMapping(preview.headers, choices).columns : {};
  const datesRefusees = (preview?.datesRefusees ?? []).filter((d) => {
    const m = colonnesChoisies[d.colonne];
    return m?.target === 'custom' && m.key === d.champ;
  });

  // Étape 1 : choisir le fichier. On lit juste les en-têtes et on enchaîne sur le mapping,
  // sans jamais afficher les données.
  if (!preview) {
    return (
      <section className="rounded-carte border border-ink-200 bg-white p-6">
        <h2 className="text-base font-semibold text-ink-900">{t('Importer un CSV', 'Import a CSV')}</h2>
        <p className="mt-1 text-xs text-ink-500">{t('Vous associez chaque colonne à un champ ; vos données ne s’affichent pas ici.', 'You map each column to a field; your data is not displayed here.')}</p>

        <label className="mt-4 flex cursor-pointer flex-col items-center justify-center gap-1 rounded-carte border-2 border-dashed border-ink-300 px-3 py-10 text-center hover:border-brand-500">
          <Icone nom="televerser" taille="grande" className="text-ink-400" />
          <span className="text-sm font-medium text-ink-900">{busy ? t('Analyse en cours…', 'Analyzing…') : t('Choisir un fichier .csv', 'Choose a .csv file')}</span>
          <span className="text-xs text-ink-500">{fileName ?? t('ou glissez-le ici', 'or drag it here')}</span>
          <input type="file" accept=".csv,text/csv" onChange={onFile} className="hidden" disabled={busy} />
        </label>

        {error && <p className="mt-3 rounded-controle bg-danger-50 px-3 py-2 text-sm text-danger-700">{error}</p>}

        <div className="mt-3 text-center">
          <button onClick={() => setShowPaste((s) => !s)} className="text-xs text-ink-500 hover:text-brand-600">
            {showPaste ? t('masquer', 'hide') : t('ou coller le texte à la place', 'or paste the text instead')}
          </button>
        </div>
        {showPaste && (
          <div className="mt-2">
            <textarea
              value={csv}
              onChange={(e) => setCsv(e.target.value)}
              rows={4}
              placeholder={t('Prénom,Nom,Téléphone\nJulie,Dumas,+33612345678', 'First name,Name,Phone\nJulie,Dumas,+33612345678')}
              className="w-full rounded-controle border border-ink-300 px-3 py-2 font-mono text-xs outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
            />
            <Bouton enCours={busy}
              onClick={() => analyze()}
              disabled={busy || csv.trim() === ''}
              className="mt-2 w-full"
            >
              {busy ? t('Analyse…', 'Analyzing…') : t('Analyser →', 'Analyze →')}
            </Bouton>
          </div>
        )}
      </section>
    );
  }

  // Étape 3 : l'import tourne. Le mapping DISPARAÎT, son bouton avec : sur un gros fichier, l'attente dure, et un
  // bouton qui reste à l'écran se fait recliquer (demande de Julien, 2026-11-30).
  if (busy) {
    return (
      <section className="rounded-carte border border-ink-200 bg-white p-6 text-center" data-testid="import-en-cours" aria-live="polite">
        <Icone nom="attente" taille="grande" className="mx-auto text-brand-600 motion-safe:animate-spin [animation-duration:2s]" />
        <h2 className="mt-3 text-base font-semibold text-ink-900">{t('Import en cours…', 'Import in progress…')}</h2>
        <p className="mt-1 text-sm text-ink-500">
          {t(
            `${preview.estime ? 'Environ ' : ''}${preview.rowCount} ligne${preview.rowCount > 1 ? 's' : ''} à importer. Un gros fichier peut prendre quelques minutes : gardez cette page ouverte.`,
            `${preview.estime ? 'About ' : ''}${preview.rowCount} row${preview.rowCount > 1 ? 's' : ''} to import. A large file can take a few minutes: keep this page open.`,
          )}
        </p>
      </section>
    );
  }

  // Étape 4 : l'import est fait. Le résultat, et AUCUN bouton pour le relancer : le refaire passe par
  // « Rajouter des contacts » puis « Importer un CSV », un geste délibéré.
  if (report) {
    return (
      <section className="rounded-carte border border-succes-200 bg-succes-50 p-6" data-testid="import-termine" aria-live="polite">
        <div className="flex items-center gap-2 text-succes-800">
          <Icone nom="valide" taille="grande" />
          <h2 className="text-base font-semibold">{t('Votre import a été réalisé', 'Your import is complete')}</h2>
        </div>
        <p className="mt-3 text-sm text-succes-800">
          <b>{report.created}</b> {t('créés,', 'created,')} <b>{report.updated}</b> {t('mis à jour,', 'updated,')} <b>{report.skipped}</b> {t('ignorés.', 'skipped.')}
        </p>
        {report.errors.length > 0 && (
          <ul className="mt-2 list-inside list-disc text-xs text-succes-700">
            {report.errors.slice(0, 5).map((e, i) => (
              <li key={i}>{t('ligne', 'row')} {e.line} : {e.reason}</li>
            ))}
          </ul>
        )}
      </section>
    );
  }

  // Étape 2 : mapping des colonnes.
  return (
    <section className="rounded-carte border border-ink-200 bg-white p-6">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-ink-900">{t('Associer les colonnes', 'Map the columns')}</h2>
        <button onClick={() => { setPreview(null); setReport(null); }} className="text-xs text-brand-600 hover:underline">
          {t('Changer de fichier', 'Change file')}
        </button>
      </div>
      <p className="mt-1 text-xs text-ink-500">
        {preview.headers.length} {t('colonnes', 'columns')} · {preview.estime ? '≈ ' : ''}{preview.rowCount} {t('lignes.', 'rows.')} <b>{t('Cochez les colonnes à importer', 'Check the columns to import')}</b> {t('et associez chacune à un champ.', 'and map each one to a field.')} <b>{includedCount}</b> {t(`cochée${includedCount > 1 ? 's' : ''}`, 'checked')}.
      </p>

      <div className="mt-4 space-y-2">
        {preview.headers.map((h) => {
          const samples = preview.sampleRows.map((r) => r[h]).filter((v) => v && v.trim()).slice(0, 2).join(' · ');
          const c = choices[h] ?? { include: false, choice: 'custom', customKey: '' };
          return (
            <div key={h} data-testid="import-colonne" className={`flex flex-wrap items-center gap-2 rounded-controle border p-2.5 ${c.include ? 'border-ink-200 bg-white' : 'border-ink-200 bg-ink-50 opacity-70'}`}>
              <input
                type="checkbox"
                checked={c.include}
                onChange={() => toggleInclude(h)}
                title={c.include ? t('Importer cette colonne', 'Import this column') : t('Colonne ignorée', 'Ignored column')}
                className="h-4 w-4 shrink-0 accent-brand-500"
              />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-ink-900">{h}</div>
                {samples && <div className="truncate text-xs text-ink-500">{samples}</div>}
              </div>
              {c.include ? (
                <>
                  <span className="text-ink-400">→</span>
                  <select
                    value={c.choice}
                    onChange={(e) => setChoice(h, { choice: e.target.value })}
                    className="shrink-0 rounded-controle border border-ink-300 px-2.5 py-1.5 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat.value} value={cat.value}>{cat.label}</option>
                    ))}
                    {champsPerso.length > 0 && (
                      <optgroup label={t('Vos champs perso', 'Your custom fields')}>
                        {champsPerso.map((f) => (
                          <option key={f.key} value={CHAMP + f.key}>{f.label}</option>
                        ))}
                      </optgroup>
                    )}
                    <option value="custom">{t('+ Nouveau champ…', '+ New field…')}</option>
                  </select>
                  {c.choice === 'custom' && (
                    <input
                      value={c.customKey}
                      onChange={(e) => setChoice(h, { customKey: e.target.value })}
                      placeholder={t('nom du nouveau champ', 'new field name')}
                      aria-label={t('Nom du nouveau champ', 'New field name')}
                      className="w-44 shrink-0 rounded-controle border border-ink-300 px-2.5 py-1.5 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
                    />
                  )}
                </>
              ) : (
                <span className="shrink-0 text-xs text-ink-500">{t('non importée', 'not imported')}</span>
              )}
            </div>
          );
        })}
      </div>

      {!hasPhone && (
        <p className="mt-3 rounded-controle bg-alerte-50 px-3 py-2 text-xs text-alerte-700">
          {t('Associez au moins une colonne à', 'Map at least one column to')} <b>{t('Téléphone', 'Phone')}</b> {t(": c’est la clé d’un contact.", ": it's a contact's key.")}
        </p>
      )}

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-sm font-medium text-ink-900">
            {requireTag ? t('Étiquettes (obligatoire)', 'Tags (required)') : t('Étiquettes (optionnel)', 'Tags (optional)')}
          </label>
          <input value={tagsInput} onChange={(e) => setTagsInput(e.target.value)} placeholder={t('salon-2026, prospect', 'expo-2026, prospect')} className={inputCls} />
          {requireTag && tagsMissing && (
            <p className="mt-1 text-xs text-alerte-600">{t('Ajoutez au moins une étiquette pour retrouver ces contacts dans votre campagne.', 'Add at least one tag to find these contacts in your campaign.')}</p>
          )}
        </div>
        <label className="flex items-end gap-2 pb-2 text-sm text-ink-900">
          <input type="checkbox" checked={optIn} onChange={(e) => setOptIn(e.target.checked)} className="rounded-controle" />
          {t('Consentement (opt-in) donné', 'Consent (opt-in) given')}
        </label>
      </div>

      {error && <p className="mt-3 rounded-controle bg-danger-50 px-3 py-2 text-sm text-danger-700">{error}</p>}
      {/* Le plus ancien laisse sa place (lot 2 du 2026-11-24) : l'espace plein efface ses plus anciens pour faire entrer le
          fichier, et le dit AVANT la confirmation. */}
      {preview.effacements !== undefined && preview.effacements > 0 && (
        <p className="mt-4 text-sm text-danger" data-testid="import-effacements">
          {t(
            `Votre espace est plein : cet import effacera définitivement ${preview.estime ? 'environ ' : ''}${preview.effacements} de vos contacts les plus anciens (leur conversation, leurs messages et leur analyse).`,
            `Your workspace is full: this import will permanently delete ${preview.estime ? 'about ' : ''}${preview.effacements} of your oldest contacts (their conversation, messages and analysis).`,
          )}
        </p>
      )}
      {datesRefusees.length > 0 && (
        <div className="mt-4 text-sm text-danger" data-testid="import-dates-refusees">
          {datesRefusees.map((d) => (
            <p key={d.colonne}>
              {t(
                `${preview.estime ? 'Au moins ' : ''}${d.lignes} ligne${d.lignes > 1 ? 's' : ''} sans cette date (le contact est importé) : ${d.phrase}`,
                `${preview.estime ? 'At least ' : ''}${d.lignes} row${d.lignes > 1 ? 's' : ''} without this date (the contact is imported): ${d.phrase}`,
              )}
            </p>
          ))}
        </div>
      )}

      <Bouton enCours={busy}
        onClick={submit}
        disabled={busy || !hasPhone || tagsMissing}
        className="mt-4 w-full"
      >
        {busy
          ? t('Import en cours…', 'Importing…')
          : t(
              `Importer ${includedCount} colonne${includedCount > 1 ? 's' : ''} et ${preview.estime ? '≈ ' : ''}${preview.rowCount} ligne${preview.rowCount > 1 ? 's' : ''}`,
              `Import ${includedCount} column${includedCount > 1 ? 's' : ''} and ${preview.estime ? '≈ ' : ''}${preview.rowCount} row${preview.rowCount > 1 ? 's' : ''}`,
            )}
      </Bouton>
    </section>
  );
}
