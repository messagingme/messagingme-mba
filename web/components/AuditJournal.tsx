'use client';

import { useEffect, useState } from 'react';
import { listAudit, type AuditEntry } from '@/lib/api';
import { useT, useLocale } from '@/lib/i18n';
import { formatDate, hourMin } from '@/lib/day';
import { cardCls, inputCls } from '@/lib/ui';
import { toCsv, downloadCsv } from '@/lib/csv';
import { resumeDetail, lignesJournalCsv, bornesDePeriode, lireToutLeJournal } from '@/lib/journal';
import { ACTIONS_JOURNAL } from '@/lib/partage/actions-journal';
import { Bouton } from '@/components/Bouton';
import { Squelette } from '@/components/Squelette';

/**
 * Historique des actions sensibles sur les contacts : qui a ajouté, supprimé, effacé, ou basculé un
 * consentement, et quand.
 *
 * ⚠️ Ce journal ne porte JAMAIS de donnée personnelle, seulement l'identifiant interne du contact. Ce n'est
 * pas une omission d'affichage : y écrire le numéro annulerait la purge, en réinscrivant la personne dans une
 * table faite pour ne jamais être modifiée. Un identifiant reste rapprochable d'une fiche VIVANTE ; après une
 * purge, il ne désigne plus personne, et c'est exactement ce qu'on veut.
 *
 * Lecture seule, et il n'existe aucun chemin d'écriture depuis l'écran : un journal qu'on peut retoucher ne
 * prouve rien.
 */
/** Rouge pour ce qui détruit, ambre pour ce qui coupe les envois, vert pour ce qui les ouvre. */
const TONS: Record<string, string> = {
  'contact.purged': 'bg-danger-50 text-danger-700',
  'contacts.remplaces': 'bg-danger-50 text-danger-700',
  'contact.optout': 'bg-alerte-50 text-alerte-800',
  'contact.optin': 'bg-succes-50 text-succes-800',
};

/** Une page de l'export : le plafond serveur. L'export relit le journal page après page (lot J3). */
const LIMITE_EXPORT = 1000;
/** Au plus 100 pages, donc 100 000 lignes : au-delà, l'écran demande une période plus courte. */
const PAGES_EXPORT = 100;

export function AuditJournal({ tenantId }: { tenantId: string }) {
  const t = useT();
  const { locale } = useLocale();
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exportEnCours, setExportEnCours] = useState(false);
  /** La période de l'export, au calendrier (`AAAA-MM-JJ`) ; vide = tout le journal. */
  const [periode, setPeriode] = useState({ du: '', au: '' });
  /** Ce qui est TAPÉ, et ce qui est APPLIQUÉ. Séparés pour ne pas relancer une requête à chaque frappe. */
  const [saisie, setSaisie] = useState({ q: '', acteur: '', telephone: '' });
  const [filtre, setFiltre] = useState({ q: '', acteur: '', telephone: '' });
  const cherche = filtre.q !== '' || filtre.acteur !== '' || filtre.telephone !== '';

  const libelleAction = (action: string): string => (ACTIONS_JOURNAL[action] ? t(...ACTIONS_JOURNAL[action]!) : action);
  const CANAUX: Record<string, [string, string]> = {
    console: ['Console', 'Console'], api: ['API', 'API'], mcp: ['IA connectée', 'Connected AI'], ops: ['Équipe Messaging Me', 'Messaging Me team'],
    systeme: ['Système', 'System'],
  };
  const libelleCanal = (canal: string): string => (CANAUX[canal] ? t(...CANAUX[canal]!) : canal);

  useEffect(() => {
    let alive = true;
    setEntries(null);
    listAudit(tenantId, 100, filtre)
      .then((r) => { if (alive) setEntries(Array.isArray(r?.entries) ? r.entries : []); })
      .catch((err: unknown) => { if (alive) setError(err instanceof Error ? err.message : t('Journal illisible', 'Journal unreadable')); });
    return () => { alive = false; };
  }, [tenantId, t, filtre]);

  /**
   * Export CSV. Il RELIT le journal jusqu'au plafond serveur au lieu de reprendre les lignes affichées :
   * l'écran n'en montre que les dernières, et un export tronqué à ce qu'on avait sous les yeux se présenterait
   * comme le journal complet.
   */
  async function exporter(): Promise<void> {
    setError(null);
    const bornes = bornesDePeriode(periode.du, periode.au);
    if (bornes === null) {
      setError(t('Période illisible : la date de fin doit suivre la date de début.', 'Invalid period: the end date must follow the start date.'));
      return;
    }
    setExportEnCours(true);
    try {
      const lu = await lireToutLeJournal(
        (avant) => listAudit(tenantId, LIMITE_EXPORT, {}, { ...bornes, ...(avant ? { avant } : {}) }),
        { periode: bornes.depuis !== undefined || bornes.jusqua !== undefined, plafondPages: PAGES_EXPORT },
      );
      if ('ancienne' in lu) {
        setError(t('L’export par période arrive dans quelques minutes : réessayez plus tard, ou exportez sans période.', 'Export by period arrives in a few minutes: try again later, or export without a period.'));
        return;
      }
      if (lu.tronque) {
        setError(t('Plus de 100 000 lignes : choisissez une période plus courte.', 'More than 100,000 lines: choose a shorter period.'));
        return;
      }
      const toutes = lu.entries;
      const entetes = [
        t('Date (ISO)', 'Date (ISO)'), t('Action', 'Action'), t('Auteur', 'Author'),
        t('Type de cible', 'Target type'), t('Cible', 'Target'), t('Détail', 'Detail'),
        t('Canal', 'Channel'), t('Adresse IP', 'IP address'), t('Navigateur', 'Browser'),
      ];
      const lignes = lignesJournalCsv(toutes, {
        action: libelleAction, oui: t('oui', 'yes'), non: t('non', 'no'), systeme: t('Système', 'System'), canal: libelleCanal,
      });
      const suffixe = periode.du || periode.au ? `-${periode.du || 'debut'}-${periode.au || 'fin'}` : '';
      downloadCsv(`${t('journal-des-actions', 'action-log')}${suffixe}.csv`, toCsv(entetes, lignes));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Export impossible', 'Export failed'));
    } finally {
      setExportEnCours(false);
    }
  }

  return (
    <section className={cardCls} data-testid="audit-journal">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-ink-900">{t('Journal des actions', 'Action log')}</h3>
          <p className="text-xs text-ink-500">
            {t(
              'Qui a fait quoi, quand, d’où et par où. Aucune ligne ne se modifie. Les contacts y figurent par identifiant, jamais par numéro.',
              'Who did what, when, from where and through which channel. No line can be changed. Contacts appear by identifier, never by phone number.',
            )}
          </p>
        </div>
        {/* `!entries` et non `entries === null` : une réponse sans `entries` (instance sans journal, coupure en
            vol) laisse `undefined`, et lire `.length` dessus fait tomber TOUTE la page Paramètres. */}
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          {/* La période de l'export (lot J3) : vide, tout le journal. */}
          <label className="flex items-center gap-1 text-xs text-ink-500">
            {t('Du', 'From')}
            <input type="date" className={`${inputCls} w-36`} data-testid="journal-du" value={periode.du}
              onChange={(e) => setPeriode({ ...periode, du: e.target.value })} />
          </label>
          <label className="flex items-center gap-1 text-xs text-ink-500">
            {t('au', 'to')}
            <input type="date" className={`${inputCls} w-36`} data-testid="journal-au" value={periode.au}
              onChange={(e) => setPeriode({ ...periode, au: e.target.value })} />
          </label>
          <Bouton variante="secondaire" taille="petite" enCours={exportEnCours}
            type="button"
            onClick={() => void exporter()}
            // L'export relit le journal sans les filtres de la recherche : une recherche vide ne le grise pas.
            disabled={exportEnCours || !entries}
            data-testid="journal-export-csv"
          >
            {exportEnCours ? t('Export…', 'Exporting…') : t('Exporter en CSV', 'Export to CSV')}
          </Bouton>
        </div>
      </div>

      {/* La recherche. Trois champs plutôt qu'un seul, parce que ce sont trois questions différentes : « quoi »,
          « qui a fait » et « sur quel client ». Un champ unique obligerait à deviner ce qu'on a tapé. */}
      <form
        className="mb-3 flex flex-wrap items-end gap-2"
        onSubmit={(ev) => { ev.preventDefault(); setFiltre({ ...saisie }); }}
      >
        <input
          className={`${inputCls} w-40`} data-testid="journal-q" value={saisie.q}
          onChange={(e) => setSaisie({ ...saisie, q: e.target.value })} placeholder={t('mot-clé', 'keyword')}
        />
        <input
          className={`${inputCls} w-40`} data-testid="journal-acteur" value={saisie.acteur}
          onChange={(e) => setSaisie({ ...saisie, acteur: e.target.value })} placeholder={t('utilisateur', 'user')}
        />
        <input
          className={`${inputCls} w-40`} data-testid="journal-telephone" value={saisie.telephone}
          onChange={(e) => setSaisie({ ...saisie, telephone: e.target.value })} placeholder={t('numéro du client', 'client number')}
        />
        <Bouton variante="secondaire" taille="petite" type="submit" data-testid="journal-chercher">
          {t('Chercher', 'Search')}
        </Bouton>
        {cherche && (
          <button
            type="button" data-testid="journal-effacer-filtre"
            onClick={() => { setSaisie({ q: '', acteur: '', telephone: '' }); setFiltre({ q: '', acteur: '', telephone: '' }); }}
            className="text-xs text-ink-500 hover:underline"
          >
            {t('tout afficher', 'show all')}
          </button>
        )}
      </form>

      {error && <p className="rounded-controle bg-danger-50 px-3 py-2 text-sm text-danger-700">{error}</p>}
      {!error && entries === null && <Squelette forme="lignes" />}
      {!error && entries?.length === 0 && (
        <p className="text-sm text-ink-500" data-testid="journal-vide">
          {cherche
            ? t('Aucune action ne correspond.', 'No action matches.')
            : t('Aucune action enregistrée pour le moment.', 'No action recorded yet.')}
          {/* 🔴 DIRE POURQUOI on ne trouve rien. Ce journal ne porte aucun numéro : chercher par numéro le
              résout d'abord vers un contact. Sans cette phrase, une recherche sur un contact effacé rendrait
              une liste vide qu'on prendrait pour « il ne s'est rien passé », alors que la trace existe. */}
          {cherche && filtre.telephone !== '' && (
            <span className="mt-1 block text-xs text-ink-500">
              {t(
                'Ce journal ne contient aucun numéro : la recherche par numéro passe par la fiche du contact. Un contact effacé ne s’y retrouve donc plus, même si ses actions y figurent toujours.',
                'This log contains no phone numbers: searching by number goes through the contact record. An erased contact can no longer be found this way, even though its actions are still logged.',
              )}
            </span>
          )}
        </p>
      )}

      {entries && entries.length > 0 && (
        <ul className="max-h-96 divide-y divide-ink-100 overflow-y-auto">
          {entries.map((e) => (
            <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2 text-sm">
              <span className="w-36 shrink-0 text-xs tabular-nums text-ink-500">
                {formatDate(e.at, locale, { day: '2-digit', month: '2-digit', year: '2-digit' })} {hourMin(e.at, locale)}
              </span>
              <span className={`rounded-controle px-1.5 py-0.5 text-xs font-medium ${TONS[e.action] ?? 'bg-ink-100 text-ink-900'}`}>
                {libelleAction(e.action)}
              </span>
              {/* Acteur absent = le système (webhook, balayage), pas un humain : le dire plutôt que laisser un blanc. */}
              <span className="text-ink-900">{e.actorEmail ?? t('Système', 'System')}</span>
              <span className="font-mono text-xs text-ink-500">{e.targetId}</span>
              {/* D'où et par où (migration 0351) : rien sur les lignes d'avant, ni après 12 mois pour l'IP. */}
              {(e.canal || e.ip) && (
                <span className="text-xs text-ink-500" title={e.agentUtilisateur ?? undefined}>
                  {[e.canal ? libelleCanal(e.canal) : null, e.ip].filter(Boolean).join(' · ')}
                </span>
              )}
              {Object.keys(e.detail).length > 0 && (
                <span className="text-xs text-ink-500">{resumeDetail(e.detail, t('oui', 'yes'), t('non', 'no'))}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
