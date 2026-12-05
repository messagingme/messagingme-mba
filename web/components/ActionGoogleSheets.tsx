'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useT } from '@/lib/i18n';
import type { UserFieldDef } from '@/lib/api';
import { champsEcrivables } from '@/lib/fields';
import { routeInconnue } from '@/lib/canaux-services';
import { lireGoogleSheets, ongletsDeLaSheet, type IntegrationGoogleSheetsVue, type OngletGoogleVue } from '@/lib/api-google-sheets';
import { MODES_SHEETS, VALEURS_CALCULEES, type ColonneSheets, type ModeSheets, type SourceColonne, type ValeurCalculee } from '@/lib/partage/action-sheets';

/**
 * LE RÉGLAGE DE L'ACTION « ÉCRIRE DANS GOOGLE SHEETS » d'un bloc Action (tâche 7 du plan
 * `2026-12-04-integration-google-sheets.md` ; la forme : `web/lib/partage/action-sheets.ts`, lue aussi par le moteur).
 * La Sheet parmi celles choisies dans l'espace, l'onglet, le mode, la colonne du téléphone (repérage), celle de l'espace
 * (facultative), puis, en-tête par en-tête de la première ligne de l'onglet, ce qui s'y écrit.
 *
 * ⚠️ Les clés de cette sous-action (`CLES_ACTION_SHEETS`) entrent dans celles que le panneau efface en changeant d'action.
 * ⚠️ Une colonne réglée dont l'en-tête a disparu de l'onglet fait ÉCHOUER l'écriture entière (`travail-ecriture.ts`) : elle
 * se montre en rouge, à retirer.
 */
export const CLES_ACTION_SHEETS = ['spreadsheetId', 'spreadsheetNom', 'onglet', 'mode', 'colonneTelephone', 'colonneEspace', 'colonnes'] as const;

const cls = 'w-full rounded-controle border border-ink-300 px-2.5 py-1.5 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100';
const ADRESSE_INTEGRATION = '/integrations#integration-google-sheets';
/** L'en-tête qui porte sans doute le téléphone, proposé au choix de l'onglet (le client peut en choisir un autre). */
const ENTETE_TELEPHONE = /t[ée]l[ée]phone|phone|mobile|portable|num[ée]ro|whatsapp/i;

const texte = (v: unknown): string => (typeof v === 'string' ? v : '');

function colonnesDe(sa: Record<string, unknown>): ColonneSheets[] {
  return (Array.isArray(sa.colonnes) ? sa.colonnes : []).flatMap((c): ColonneSheets[] => {
    const o = c !== null && typeof c === 'object' ? (c as Record<string, unknown>) : {};
    const s = o.source !== null && typeof o.source === 'object' ? (o.source as Record<string, unknown>) : {};
    const entete = texte(o.entete);
    if (entete === '') return [];
    if (s.type === 'champ' && texte(s.cle) !== '') return [{ entete, source: { type: 'champ', cle: texte(s.cle) } }];
    if (s.type === 'calcul' && (VALEURS_CALCULEES as readonly string[]).includes(texte(s.valeur))) return [{ entete, source: { type: 'calcul', valeur: s.valeur as ValeurCalculee } }];
    if (s.type === 'texte') return [{ entete, source: { type: 'texte', valeur: texte(s.valeur) } }];
    return [];
  });
}

/** La valeur du sélecteur d'une colonne : `champ:<clé>`, `calcul:<valeur>`, `texte`, ou vide (ne pas écrire). */
const choixDe = (s: SourceColonne | undefined): string => (!s ? '' : s.type === 'champ' ? `champ:${s.cle}` : s.type === 'calcul' ? `calcul:${s.valeur}` : 'texte');

export function ActionGoogleSheets({ tenantId, sa, fields, onPatch }: {
  tenantId: string;
  sa: Record<string, unknown>;
  fields: UserFieldDef[];
  onPatch: (p: Record<string, unknown>) => void;
}) {
  const t = useT();
  const [vue, setVue] = useState<IntegrationGoogleSheetsVue | null | 'erreur'>(null);
  const [onglets, setOnglets] = useState<OngletGoogleVue[] | null | { erreur: string }>(null);
  const spreadsheetId = texte(sa.spreadsheetId);
  const onglet = texte(sa.onglet);
  const mode: ModeSheets = (MODES_SHEETS as readonly string[]).includes(texte(sa.mode)) ? (sa.mode as ModeSheets) : 'mettre_a_jour_ou_ajouter';
  const colonneTelephone = texte(sa.colonneTelephone);
  const colonneEspace = texte(sa.colonneEspace);
  const colonnes = colonnesDe(sa);

  useEffect(() => {
    let vivant = true;
    lireGoogleSheets(tenantId)
      .then((v) => { if (vivant) setVue(v); })
      .catch((e: unknown) => { if (vivant) setVue(routeInconnue(e) ? { disponible: false, connexion: null, sheets: [], selecteur: null } : 'erreur'); });
    return () => { vivant = false; };
  }, [tenantId]);

  useEffect(() => {
    if (spreadsheetId === '') { setOnglets(null); return; }
    let vivant = true;
    setOnglets(null);
    ongletsDeLaSheet(tenantId, spreadsheetId)
      .then((o) => { if (vivant) setOnglets(o); })
      .catch((e: unknown) => { if (vivant) setOnglets({ erreur: e instanceof Error ? e.message : t('Lecture des onglets impossible.', 'Unable to read the tabs.') }); });
    return () => { vivant = false; };
  }, [tenantId, spreadsheetId, t]);

  if (vue === null) return <p className="text-xs text-ink-500">{t('Lecture…', 'Loading…')}</p>;
  if (vue === 'erreur') return <p className="text-xs text-danger">{t('L’état de Google Sheets n’a pas pu être lu.', 'The Google Sheets state could not be read.')}</p>;

  const lien = (
    <Link href={ADRESSE_INTEGRATION} className="text-brand-600 hover:underline">{t('Tools > Intégrations > Google Sheets', 'Tools > Integrations > Google Sheets')}</Link>
  );
  if (!vue.disponible) {
    return <p className="text-xs text-ink-500" data-testid="action-sheets-indisponible">{t('Google Sheets n’est pas disponible sur cette instance.', 'Google Sheets is not available on this instance.')}</p>;
  }
  const sheetConnue = vue.sheets.find((s) => s.spreadsheetId === spreadsheetId);
  if (vue.sheets.length === 0 && spreadsheetId === '') {
    return (
      <p className="text-xs leading-snug text-ink-500" data-testid="action-sheets-a-brancher">
        {vue.connexion === null
          ? t('Connectez d’abord un compte Google et choisissez vos Sheets dans ', 'First connect a Google account and pick your Sheets in ')
          : t('Choisissez d’abord une Sheet dans ', 'First pick a Sheet in ')}
        {lien}.
      </p>
    );
  }

  const ongletChoisi = Array.isArray(onglets) ? onglets.find((o) => o.onglet === onglet) : undefined;
  const entetes = ongletChoisi?.entetes.filter((e) => e.trim() !== '') ?? [];
  const champs = champsEcrivables(fields, t);
  const calculs: Record<ValeurCalculee, string> = {
    telephone: t('Téléphone du contact', 'Contact’s phone'),
    date_ecriture: t('Date de l’écriture', 'Date written'),
    resume: t('Résumé de la conversation', 'Conversation summary'),
    nom_espace: t('Nom de l’espace', 'Workspace name'),
  };
  const ecrire = (suivantes: ColonneSheets[]) => onPatch({ colonnes: suivantes });
  const sourceDe = (entete: string) => colonnes.find((c) => c.entete === entete)?.source;
  const choisirSource = (entete: string, choix: string) => {
    const autres = colonnes.filter((c) => c.entete !== entete);
    if (choix === '') return ecrire(autres);
    const source: SourceColonne = choix === 'texte'
      ? { type: 'texte', valeur: '' }
      : choix.startsWith('champ:') ? { type: 'champ', cle: choix.slice('champ:'.length) } : { type: 'calcul', valeur: choix.slice('calcul:'.length) as ValeurCalculee };
    // L'ordre de la liste suit celui des en-têtes de l'onglet : une relecture du bloc retrouve la Sheet de gauche à droite.
    const rang = (e: string) => { const i = entetes.indexOf(e); return i === -1 ? Number.MAX_SAFE_INTEGER : i; };
    ecrire([...autres, { entete, source }].sort((a, b) => rang(a.entete) - rang(b.entete)));
  };
  const absentes = ongletChoisi ? colonnes.filter((c) => !entetes.includes(c.entete)) : [];
  const reperageAbsent = ongletChoisi !== undefined && colonneTelephone !== '' && !entetes.includes(colonneTelephone);
  const espaceAbsent = ongletChoisi !== undefined && colonneEspace !== '' && !entetes.includes(colonneEspace);

  return (
    <div className="space-y-2" data-testid="action-sheets">
      <div>
        <label className="mb-1 block text-xs font-medium text-ink-500">{t('Sheet', 'Sheet')}</label>
        <select
          value={spreadsheetId}
          onChange={(e) => {
            const choisie = vue.sheets.find((s) => s.spreadsheetId === e.target.value);
            onPatch({ spreadsheetId: e.target.value || undefined, spreadsheetNom: choisie?.nom, onglet: undefined, colonneTelephone: undefined, colonneEspace: undefined, colonnes: undefined });
          }}
          data-testid="action-sheets-sheet"
          className={`${cls} bg-white`}
        >
          <option value="">{t('Choisir une Sheet…', 'Pick a Sheet…')}</option>
          {vue.sheets.map((s) => <option key={s.spreadsheetId} value={s.spreadsheetId}>{s.nom}</option>)}
          {spreadsheetId !== '' && !sheetConnue && (
            <option value={spreadsheetId}>{`${texte(sa.spreadsheetNom) || spreadsheetId} ${t('(retirée de l’espace)', '(removed from the workspace)')}`}</option>
          )}
        </select>
        {spreadsheetId !== '' && !sheetConnue && (
          <p className="mt-1 text-xs text-danger" data-testid="action-sheets-retiree">
            {t('Cette Sheet n’est plus choisie dans l’espace : rien ne s’y écrira. Choisissez-en une autre, ou rajoutez-la dans ', 'This Sheet is no longer picked in the workspace: nothing will be written. Pick another one, or add it again in ')}
            {lien}.
          </p>
        )}
      </div>

      {spreadsheetId !== '' && (
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-500">{t('Onglet', 'Tab')}</label>
          {onglets === null ? (
            <p className="text-xs text-ink-500">{t('Lecture des onglets…', 'Reading the tabs…')}</p>
          ) : !Array.isArray(onglets) ? (
            <p className="text-xs text-danger" data-testid="action-sheets-onglets-erreur">{onglets.erreur}</p>
          ) : (
            <select
              value={onglet}
              onChange={(e) => {
                const choisi = onglets.find((o) => o.onglet === e.target.value);
                const devine = choisi?.entetes.find((x) => ENTETE_TELEPHONE.test(x));
                onPatch({ onglet: e.target.value || undefined, colonneTelephone: devine, colonneEspace: undefined, colonnes: undefined });
              }}
              data-testid="action-sheets-onglet"
              className={`${cls} bg-white`}
            >
              <option value="">{t('Choisir un onglet…', 'Pick a tab…')}</option>
              {onglets.map((o) => <option key={o.onglet} value={o.onglet}>{o.onglet}</option>)}
              {onglet !== '' && !ongletChoisi && <option value={onglet}>{`${onglet} ${t('(introuvable)', '(not found)')}`}</option>}
            </select>
          )}
          {Array.isArray(onglets) && onglet !== '' && !ongletChoisi && (
            <p className="mt-1 text-xs text-danger">{t('Cet onglet n’existe plus dans la Sheet : l’écriture échouera.', 'This tab no longer exists in the Sheet: the write will fail.')}</p>
          )}
        </div>
      )}

      {ongletChoisi && entetes.length === 0 && (
        <p className="text-xs leading-snug text-danger" data-testid="action-sheets-sans-entetes">
          {t('La première ligne de cet onglet est vide : écrivez-y les en-têtes de vos colonnes (Téléphone, Prénom…), puis rouvrez ce bloc.', 'The first row of this tab is empty: write your column headers in it (Phone, First name…), then reopen this block.')}
        </p>
      )}

      {ongletChoisi && entetes.length > 0 && (
        <>
          <div>
            <label className="mb-1 block text-xs font-medium text-ink-500">{t('Mode', 'Mode')}</label>
            <select value={mode} onChange={(e) => onPatch({ mode: e.target.value })} data-testid="action-sheets-mode" className={`${cls} bg-white`}>
              <option value="mettre_a_jour_ou_ajouter">{t('Mettre à jour la ligne du contact, ou l’ajouter', 'Update the contact’s row, or add it')}</option>
              <option value="ajouter">{t('Ajouter une ligne à chaque passage', 'Add a row on every pass')}</option>
              <option value="mettre_a_jour">{t('Mettre à jour la ligne du contact seulement', 'Update the contact’s row only')}</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-ink-500">{t('Colonne du téléphone', 'Phone column')}</label>
            <select value={colonneTelephone} onChange={(e) => onPatch({ colonneTelephone: e.target.value || undefined, colonnes: colonnes.filter((c) => c.entete !== e.target.value) })} data-testid="action-sheets-telephone" className={`${cls} bg-white`}>
              <option value="">{t('Choisir une colonne…', 'Pick a column…')}</option>
              {entetes.map((e) => <option key={e} value={e}>{e}</option>)}
              {reperageAbsent && <option value={colonneTelephone}>{`${colonneTelephone} ${t('(introuvable)', '(not found)')}`}</option>}
            </select>
            <p className={`mt-1 text-xs ${reperageAbsent ? 'text-danger' : 'text-ink-500'}`}>
              {reperageAbsent
                ? t('Cet en-tête n’existe plus dans l’onglet : l’écriture échouera.', 'This header no longer exists in the tab: the write will fail.')
                : t('Le téléphone du contact s’y écrit à chaque passage : c’est par lui que sa ligne se retrouve.', 'The contact’s phone is written there on every pass: it is how their row is found.')}
            </p>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-ink-500">{t('Colonne de l’espace (facultatif)', 'Workspace column (optional)')}</label>
            <select value={colonneEspace} onChange={(e) => onPatch({ colonneEspace: e.target.value || undefined, colonnes: colonnes.filter((c) => c.entete !== e.target.value) })} data-testid="action-sheets-espace" className={`${cls} bg-white`}>
              <option value="">{t('Aucune', 'None')}</option>
              {entetes.filter((e) => e !== colonneTelephone).map((e) => <option key={e} value={e}>{e}</option>)}
              {espaceAbsent && <option value={colonneEspace}>{`${colonneEspace} ${t('(introuvable)', '(not found)')}`}</option>}
            </select>
            <p className={`mt-1 text-xs ${espaceAbsent ? 'text-danger' : 'text-ink-500'}`}>
              {espaceAbsent
                ? t('Cet en-tête n’existe plus dans l’onglet : l’écriture échouera.', 'This header no longer exists in the tab: the write will fail.')
                : t('Pour une Sheet partagée par plusieurs espaces : le nom de l’espace s’y écrit, et la ligne se retrouve par le téléphone ET l’espace.', 'For a Sheet shared by several workspaces: the workspace name is written there, and the row is found by phone AND workspace.')}
            </p>
          </div>
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-ink-500">{t('Ce qui s’écrit dans chaque colonne', 'What is written in each column')}</span>
            {entetes.filter((e) => e !== colonneTelephone && e !== colonneEspace).map((entete) => {
              const source = sourceDe(entete);
              return (
                <div key={entete} className="space-y-1" data-testid="action-sheets-colonne">
                  <div className="flex items-center gap-2">
                    <span className="w-1/3 truncate text-xs text-ink-900" title={entete}>{entete}</span>
                    <select value={choixDe(source)} onChange={(e) => choisirSource(entete, e.target.value)} className={`${cls} bg-white`} aria-label={entete}>
                      <option value="">{t('Ne pas écrire', 'Do not write')}</option>
                      <optgroup label={t('Champ de la fiche', 'Contact field')}>
                        {champs.map((f) => <option key={f.key} value={`champ:${f.key}`}>{f.label}</option>)}
                        {source?.type === 'champ' && !champs.some((f) => f.key === source.cle) && <option value={`champ:${source.cle}`}>{source.cle}</option>}
                      </optgroup>
                      <optgroup label={t('Valeur calculée', 'Computed value')}>
                        {VALEURS_CALCULEES.map((v) => <option key={v} value={`calcul:${v}`}>{calculs[v]}</option>)}
                      </optgroup>
                      <option value="texte">{t('Texte fixe…', 'Fixed text…')}</option>
                    </select>
                  </div>
                  {source?.type === 'texte' && (
                    <input
                      value={source.valeur}
                      onChange={(e) => ecrire(colonnes.map((c) => (c.entete === entete ? { entete, source: { type: 'texte', valeur: e.target.value } } : c)))}
                      placeholder={t('Le texte à écrire (vide : la cellule est vidée)', 'The text to write (empty: the cell is cleared)')}
                      className={cls}
                      data-testid="action-sheets-texte"
                    />
                  )}
                </div>
              );
            })}
            {absentes.map((c) => (
              <div key={c.entete} className="flex items-center justify-between gap-2 text-xs text-danger" data-testid="action-sheets-absente">
                <span>{t(`« ${c.entete} » n’existe plus dans l’onglet : l’écriture échouera.`, `"${c.entete}" no longer exists in the tab: the write will fail.`)}</span>
                <button type="button" onClick={() => ecrire(colonnes.filter((x) => x.entete !== c.entete))} className="shrink-0 text-ink-500 hover:text-danger">
                  {t('Retirer', 'Remove')}
                </button>
              </div>
            ))}
            {colonnes.length === 0 && (
              <p className="text-xs text-ink-500">{t('Choisissez au moins une colonne à écrire : sans elle, l’action ne fait rien.', 'Pick at least one column to write: without one, the action does nothing.')}</p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
