'use client';

import { useCallback, useEffect, useState } from 'react';
import { chargerPageOps, lirePageOps, lirePagesOps, type PageOps } from '@/lib/api/compte';
import { ApiError } from '@/lib/http';
import { useLocale, useT } from '@/lib/i18n';
import { inputCls } from '@/lib/ui';
import { fmtNum } from '@/lib/format';
import { Bouton } from '@/components/Bouton';

/**
 * L'ONGLET « VILLES » DE /ops (2026-12-15, plan `docs/superpowers/plans/2026-12-15-villes-dans-ops.md`) : la ville
 * Scaleway et la poste des e-mails, deux jouets de simulation écrits en artifacts.
 *
 * Les pages vivent en base (`/ops/pages`), jamais dans la console : le dépôt est public et elles portent des coûts et des
 * noms de clients. 🔴 Une page s'affiche dans un cadre isolé (`sandbox="allow-scripts"`, sans `allow-same-origin`) : son
 * script tourne, mais il ne voit ni le jeton d'exploitation, ni le stockage, ni la page de la console.
 * Charger une version demande un fichier `.html` et une note, que le serveur signe de l'adresse de l'exploitant.
 * Silencieux et sobre si l'API n'a pas encore la route (une console publiée avant l'API).
 */
/**
 * Le cadre hérite de la CSP de la console, qui refuse Google Fonts : ses liens sont retirés avant l'affichage, sinon chaque
 * ouverture enverrait des rapports de violation pour rien. La page prend ses polices de repli dans les deux cas.
 */
export function sansPolicesExternes(html: string): string {
  return html.replace(/<link\b[^>]*fonts\.(?:googleapis|gstatic)\.com[^>]*>/gi, '');
}

export function OpsVillesCard({ jeton, onPerdue }: { jeton: string; onPerdue: () => void }) {
  const t = useT();
  const { locale } = useLocale();
  const [pages, setPages] = useState<PageOps[] | null>(null);
  const [absente, setAbsente] = useState(false);
  const [ouverte, setOuverte] = useState<{ cle: string; titre: string; html: string } | null>(null);
  const [note, setNote] = useState('');
  const [enCours, setEnCours] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState<string | null>(null);

  const echec = useCallback((e: unknown): void => {
    if (e instanceof ApiError && e.status === 401) { onPerdue(); return; }
    setErreur(e instanceof Error ? e.message : String(e));
  }, [onPerdue]);

  const charger = useCallback(() => {
    lirePagesOps(jeton)
      .then((r) => { if (!Array.isArray(r?.pages)) { setAbsente(true); return; } setPages(r.pages); })
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 401) { onPerdue(); return; }
        // Seul un 404 dit une console en avance sur l'API ; une panne se dit comme une panne (relecture du lot).
        if (e instanceof ApiError && e.status === 404) { setAbsente(true); return; }
        setPages([]); setErreur(e instanceof Error ? e.message : String(e));
      });
  }, [jeton, onPerdue]);
  useEffect(() => { charger(); }, [charger]);

  const ouvrir = async (p: PageOps): Promise<void> => {
    setErreur(null); setFait(null); setEnCours(p.cle);
    try {
      const r = await lirePageOps(jeton, p.cle);
      setOuverte({ cle: p.cle, titre: p.titre, html: sansPolicesExternes(r.html) });
    } catch (e) { echec(e); } finally { setEnCours(null); }
  };

  const remplacer = async (p: PageOps, fichier: File | undefined): Promise<void> => {
    setErreur(null); setFait(null);
    if (!fichier) return;
    if (note.trim().length < 3) { setErreur(t('Écrivez d’abord la note : pourquoi cette version.', 'Write the note first: why this version.')); return; }
    setEnCours(p.cle);
    try {
      const html = await fichier.text();
      const r = await chargerPageOps(jeton, p.cle, html, note.trim());
      setNote('');
      setFait(t(`${p.titre} chargée : ${fmtNum(r.octets, locale)} octets.`, `${p.titre} loaded: ${fmtNum(r.octets, locale)} bytes.`));
      if (ouverte?.cle === p.cle) setOuverte({ cle: p.cle, titre: p.titre, html: sansPolicesExternes(html) });
      charger();
    } catch (e) { echec(e); } finally { setEnCours(null); }
  };

  if (absente) {
    return (
      <div className="rounded-carte border border-ink-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-ink-900">{t('Villes', 'Cities')}</h2>
        <p className="mt-1 text-xs text-ink-500">
          {t('Les pages ne sont pas encore servies par l’API de production.', 'The pages are not served by the production API yet.')}
        </p>
      </div>
    );
  }
  if (pages === null) return null;

  return (
    <div className="rounded-carte border border-ink-200 bg-white p-5" data-testid="ops-villes">
      <h2 className="text-sm font-semibold text-ink-900">{t('Villes', 'Cities')}</h2>
      <p className="mt-1 text-xs text-ink-500">
        {t(
          'Les jouets de simulation de la plateforme, servis depuis la base à la seule session d’exploitation. Une page s’ouvre dans un cadre isolé ; une nouvelle version se charge depuis son fichier HTML, avec une note.',
          'The platform’s simulation toys, served from the database to the operations session only. A page opens in an isolated frame; a new version is loaded from its HTML file, with a note.',
        )}
      </p>

      <div className="mt-4">
        <label htmlFor="villes-note" className="block text-xs font-medium text-ink-900">{t('Pourquoi cette version ?', 'Why this version?')}</label>
        <input id="villes-note" className={`${inputCls} mt-1`} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)}
          placeholder={t('Exemple : les vrais chiffres du 15 décembre', 'Example: the real figures of December 15')} />
      </div>

      <ul className="mt-4 divide-y divide-ink-100">
        {pages.map((p) => (
          <li key={p.cle} className="flex flex-wrap items-start justify-between gap-3 py-3" data-testid={`ops-ville-${p.cle}`}>
            <div className="min-w-0 flex-1">
              <div className="font-medium text-ink-900">{p.titre}</div>
              <div className="text-xs text-ink-500">{p.resume}</div>
              <div className="mt-1 text-xs text-ink-500">
                {p.chargee
                  ? t(`Chargée le ${new Date(p.le ?? '').toLocaleString('fr-FR')} par ${p.par ?? 'n/d'}, ${fmtNum(p.octets ?? 0, locale)} octets : « ${p.note ?? ''} »`,
                    `Loaded on ${new Date(p.le ?? '').toLocaleString('en-GB')} by ${p.par ?? 'n/a'}, ${fmtNum(p.octets ?? 0, locale)} bytes: “${p.note ?? ''}”`)
                  : t('Pas encore chargée.', 'Not loaded yet.')}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {p.chargee && (
                <Bouton type="button" variante="discret" taille="petite" disabled={enCours !== null} onClick={() => { void ouvrir(p); }} data-testid={`ops-ville-ouvrir-${p.cle}`}>
                  {t('Ouvrir', 'Open')}
                </Bouton>
              )}
              <label className="cursor-pointer text-xs font-medium text-brand-700">
                {enCours === p.cle ? t('Chargement…', 'Loading…') : t('Charger une version', 'Load a version')}
                <input type="file" accept=".html,text/html" className="sr-only" disabled={enCours !== null}
                  onChange={(e) => { void remplacer(p, e.target.files?.[0]); e.target.value = ''; }} data-testid={`ops-ville-charger-${p.cle}`} />
              </label>
            </div>
          </li>
        ))}
      </ul>

      {erreur && <p className="mt-3 rounded-controle bg-danger-50 px-3 py-2 text-sm text-danger-700">{erreur}</p>}
      {fait && <p className="mt-3 rounded-controle bg-brand-50 px-3 py-2 text-sm text-brand-700">{fait}</p>}

      {ouverte && (
        <div className="mt-6 border-t border-ink-100 pt-5">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-ink-900">{ouverte.titre}</h3>
            <Bouton type="button" variante="discret" taille="petite" onClick={() => setOuverte(null)}>{t('Fermer', 'Close')}</Bouton>
          </div>
          <iframe
            key={ouverte.cle}
            title={ouverte.titre}
            srcDoc={ouverte.html}
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            className="mt-3 h-[85vh] w-full rounded-carte border border-ink-200 bg-white"
            data-testid="ops-ville-cadre"
          />
        </div>
      )}
    </div>
  );
}
