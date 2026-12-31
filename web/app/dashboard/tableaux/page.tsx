'use client';

import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { RangeBar } from '@/components/RangeBar';
import {
  listWorkflows, parRayon, nomDuScenario, getWorkflow, getWorkflowNodeCounts, listWorkflowReports, saveWorkflowReport, deleteWorkflowReport,
  type StatsRange, type WorkflowSummary, type TableauEnregistre,
} from '@/lib/api';
import type { Session } from '@/lib/session';
import { useT, useLocale } from '@/lib/i18n';
import { presetRange } from '@/lib/range';
import { useOffre } from '@/lib/use-offre';
import { cardCls, inputClsAuto } from '@/lib/ui';
import { ScenarioCanvas } from '@/components/ScenarioCanvas';
import { TableauHistogramme } from '@/components/TableauHistogramme';
import { BoutonPdf } from '@/components/BoutonPdf';
import {
  blocsDuScenario, mesuresDisponibles, handlesMesuresParBloc, handlesClicsLienParBloc, groupesDuTableau,
  type BlocMesurable, type CompteurBrut, type MesureDispo,
} from '@/lib/mesures-scenario';
import { Bouton } from '@/components/Bouton';
import { IntroPage, TitrePage } from '@/components/TitrePage';
import { Squelette } from '@/components/Squelette';
import { NON_ENREGISTRE } from '@/lib/api-csm';
import { CHEMIN_CSM, TESTID_CSM } from '@/lib/partage/cibles-console';

/**
 * Analytics > Mes tableaux : construire son propre tableau de mesures sur un scénario.
 *
 * ⚠️ Les mesures n'existent QUE depuis la mise en place de l'instrumentation : rien ne reliait auparavant un
 * message envoyé au bloc qui l'avait envoyé. Une période antérieure rend donc un tableau vide, et c'est le
 * comportement juste, pas une panne. L'écran le dit plutôt que de laisser chercher.
 *
 * Le scénario s'affiche TEL QU'IL EST DESSINÉ dans l'onglet Scénario (mêmes positions, mêmes flèches) : on
 * retrouve son parcours au lieu d'en lire une transcription. Le rendu vit dans `ScenarioCanvas`, un composant
 * SÉPARÉ du builder : celui-ci porte l'auto-save, et lui ajouter un mode « lecture seule » aurait mis un
 * enregistrement automatique à un clic d'un écran de consultation.
 *
 * L'ORDRE DU PARCOURS reste calculé (`blocsDuScenario`) : il ne sert plus à l'affichage du scénario, mais au
 * regroupement du tableau et à savoir quel bloc est le PREMIER message.
 */
export default function MesTableauxPage() {
  // Suspense : useSearchParams (`?tableau=` d'un tableau que le CSM montre) exige une frontière Suspense au build (Next 15).
  return (
    <AppShell active="dashboard-tableaux">
      {(session) => (
        <Suspense fallback={null}>
          <TableauxInner session={session} />
        </Suspense>
      )}
    </AppShell>
  );
}

function TableauxInner({ session }: { session: Session }) {
  const t = useT();
  const { locale, langue } = useLocale();
  const [range, setRange] = useState<StatsRange>(() => presetRange(30));
  const [scenarios, setScenarios] = useState<WorkflowSummary[]>([]);
  const [choisi, setChoisi] = useState('');
  const [graph, setGraph] = useState<{ nodes: unknown[]; edges: unknown[] } | null>(null);
  const [counts, setCounts] = useState<CompteurBrut[]>([]);
  const [chargement, setChargement] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  /** Mesures retenues, par clé. L'ordre d'insertion est celui d'affichage : l'opérateur compose son tableau. */
  const [retenues, setRetenues] = useState<MesureDispo[]>([]);
  const [ouvert, setOuvert] = useState<string | null>(null);
  // Tableaux enregistrés de l'espace, et celui qui est ouvert (vide = un tableau neuf, pas encore enregistré).
  const [tableaux, setTableaux] = useState<TableauEnregistre[]>([]);
  const [ouvertId, setOuvertId] = useState('');
  const [nom, setNom] = useState('');
  const [etat, setEtat] = useState<string | null>(null);
  /** Les tableaux que l'offre permet (4 en Business), dits avant de composer : le serveur refuse la création au-delà. */
  const max = useOffre(session.tenantId)?.limites.tableaux ?? null;

  useEffect(() => {
    // Les trois rayons (Julien, 2026-11-26) : un scénario d'automation Shopify ou HubSpot se mesure comme un autre.
    listWorkflows(session.tenantId, 'tous').then((r) => setScenarios(Array.isArray(r.workflows) ? r.workflows : [])).catch(() => setScenarios([]));
    listWorkflowReports(session.tenantId).then((r) => setTableaux(r.reports)).catch(() => setTableaux([]));
  }, [session.tenantId]);

  // 🔴 Le chargement ne lit que le scénario et ses compteurs, il ne touche JAMAIS la sélection (`mesurer` la pose) : il la
  // posait à son retour, et un second tableau du même scénario choisi pendant une lecture lente gardait les mesures du
  // premier sous son nom, que « Mettre à jour » enregistrait ; un changement de période, lui, vidait les barres.
  useEffect(() => {
    if (choisi === '') { setGraph(null); setCounts([]); setChargement(false); return; }
    let vivant = true;
    setChargement(true);
    setErreur(null);
    Promise.all([getWorkflow(session.tenantId, choisi), getWorkflowNodeCounts(session.tenantId, choisi, range)])
      .then(([w, c]) => {
        if (!vivant) return;
        setGraph(w.workflow.graph as { nodes: unknown[]; edges: unknown[] });
        setCounts(c.counts);
      })
      .catch((err: unknown) => { if (vivant) setErreur(err instanceof Error ? err.message : t('Mesures illisibles', 'Measures unreadable')); })
      .finally(() => { if (vivant) setChargement(false); });
    return () => { vivant = false; };
  }, [session.tenantId, choisi, range, t]);

  const blocs = useMemo<BlocMesurable[]>(
    () => (graph ? blocsDuScenario(graph as never, locale, handlesMesuresParBloc(counts), handlesClicsLienParBloc(counts)) : []),
    // `langue` : l'espagnol et l'allemand ont la même `locale`, et les libellés des blocs changent avec elle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [graph, counts, locale, langue],
  );
  // Le PREMIER bloc de message du parcours : lui seul propose « Échecs » et « Délivrés » (cf. mesuresDisponibles).
  const premierMessage = useMemo(() => blocs.find((b) => b.mesurable)?.id ?? '', [blocs]);
  const blocOuvert = useMemo(() => blocs.find((b) => b.id === ouvert && b.mesurable) ?? null, [blocs, ouvert]);
  /** Combien de mesures retenues par bloc : la pastille sur la carte dit d'un coup d'oeil ce qui compose le tableau. */
  const retenuesParBloc = useMemo(() => {
    const out: Record<string, number> = {};
    for (const m of retenues) {
      const id = m.cle.split('|')[0]!;
      out[id] = (out[id] ?? 0) + 1;
    }
    return out;
  }, [retenues]);

  /** Les groupes de barres, dans l'ordre du parcours. Recalcules a chaque changement de selection ou de periode. */
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const groupes = useMemo(() => groupesDuTableau(retenues, counts, blocs, locale), [retenues, counts, blocs, locale, langue]);

  const basculer = (m: MesureDispo): void => {
    setEtat(null);
    setRetenues((prev) => (prev.some((x) => x.cle === m.cle) ? prev.filter((x) => x.cle !== m.cle) : [...prev, m]));
  };

  /**
   * Le scénario mesuré et la sélection, posés ENSEMBLE. Un autre scénario repart d'une sélection vide (ses mesures désignent
   * des blocs de l'ancien) ou de celle du tableau qu'on ouvre, et l'ancien dessin s'efface sans attendre le nouveau.
   */
  function mesurer(workflowId: string, mesures: MesureDispo[]): void {
    if (workflowId !== choisi) { setGraph(null); setCounts([]); }
    setChoisi(workflowId);
    setRetenues(mesures);
  }

  /** Ouvre un tableau enregistré : son nom, son scénario et sa sélection. */
  function ouvrirTableau(id: string): void {
    setOuvertId(id);
    setEtat(null);
    const tb = tableaux.find((x) => x.id === id);
    setNom(tb?.name ?? '');
    if (tb) mesurer(tb.workflowId, tb.mesures as MesureDispo[]);
    else setRetenues([]);
  }

  /**
   * Des changements non enregistrés (parité des deux CSM, lot 8) : une sélection, un scénario ou un nom qui diffèrent du
   * tableau ouvert, ou une composition commencée sans tableau. Déclarés sur la page : une mesure est une case cochée, que le
   * panneau du CSM ne prend pas pour une saisie.
   */
  const enregistre = tableaux.find((x) => x.id === ouvertId);
  const cles = (l: ReadonlyArray<{ cle: string }>): string => l.map((m) => m.cle).join('\n');
  const modifie = enregistre === undefined
    ? retenues.length > 0 || nom.trim() !== ''
    : nom.trim() !== enregistre.name || choisi !== enregistre.workflowId || cles(retenues) !== cles(enregistre.mesures);

  /**
   * 🔴 LE TABLEAU QUE L'ADRESSE DÉSIGNE (`?tableau=`, parité des deux CSM, lot 8) : le CSM l'ouvre après l'avoir enregistré ou
   * réglé, et entoure ses barres. Relu à CHAQUE changement d'adresse (le panneau emmène sans recharger la page), ouvert une
   * fois par valeur, dès que la liste le connaît ; un identifiant inconnu n'ouvre rien. La page n'enregistre rien d'elle-même :
   * l'ouvrir ne peut pas écraser l'écriture suivante du CSM.
   */
  const router = useRouter();
  const tableauDemande = useSearchParams().get('tableau');
  const demandeOuverte = useRef<string | null>(null);
  useEffect(() => {
    if (tableauDemande === null) { demandeOuverte.current = null; return; }
    if (demandeOuverte.current === tableauDemande || !tableaux.some((x) => x.id === tableauDemande)) return;
    demandeOuverte.current = tableauDemande;
    ouvrirTableau(tableauDemande);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tableauDemande, tableaux]);

  /** La personne en choisit un autre : l'adresse perd son `?tableau=`, qu'un remontage de la page rouvrirait sinon. */
  function choisirTableau(id: string): void {
    ouvrirTableau(id);
    if (tableauDemande !== null) router.replace(CHEMIN_CSM.tableaux, { scroll: false });
  }

  async function enregistrer(): Promise<void> {
    setEtat(null);
    try {
      const { report } = await saveWorkflowReport(session.tenantId, {
        ...(ouvertId ? { id: ouvertId } : {}),
        workflowId: choisi, name: nom.trim(), mesures: retenues,
      });
      setOuvertId(report.id);
      setTableaux((prev) => [report, ...prev.filter((x) => x.id !== report.id)]);
      setEtat(t('Tableau enregistré.', 'Report saved.'));
    } catch (err) {
      setEtat(err instanceof Error ? err.message : t('Enregistrement impossible', 'Could not save'));
    }
  }

  async function supprimer(): Promise<void> {
    if (!ouvertId) return;
    try {
      await deleteWorkflowReport(session.tenantId, ouvertId);
      setTableaux((prev) => prev.filter((x) => x.id !== ouvertId));
      setOuvertId('');
      setNom('');
      setRetenues([]);
      setEtat(t('Tableau supprimé.', 'Report deleted.'));
    } catch (err) {
      setEtat(err instanceof Error ? err.message : t('Suppression impossible', 'Could not delete'));
    }
  }

  return (
    <div className="space-y-5" {...(modifie ? { [NON_ENREGISTRE]: 'oui' } : {})}>
      <header className="space-y-1">
        <TitrePage>{t('Mes tableaux', 'My reports')}</TitrePage>
        <IntroPage>
          {t(
            'Choisissez un scénario, puis les mesures à suivre bloc par bloc.',
            'Pick a scenario, then the measures you want to follow block by block.',
          )}
        </IntroPage>
      </header>

      <RangeBar title={<span className="text-sm font-medium text-ink-900">{t('Période', 'Period')}</span>} range={range} onChange={setRange} />

      {tableaux.length > 0 && (
        <section className={cardCls}>
          <label className="mb-1 block text-sm font-medium text-ink-900">{t('Ouvrir un tableau enregistré', 'Open a saved report')}</label>
          <select
            value={ouvertId}
            onChange={(e) => choisirTableau(e.target.value)}
            data-testid="tableaux-enregistres"
            className={`${inputClsAuto} w-full bg-white sm:w-96`}
          >
            <option value="">{t('Nouveau tableau', 'New report')}</option>
            {tableaux.map((tb) => <option key={tb.id} value={tb.id}>{tb.name}</option>)}
          </select>
          {max !== null && (
            <p className="mt-2 text-xs text-ink-500" data-testid="tableaux-limite">
              {tableaux.length >= max
                ? t(`Votre formule garde ${max} tableaux : supprimez-en ${tableaux.length - max + 1} pour en créer un autre.`, `Your plan keeps ${max} reports: delete ${tableaux.length - max + 1} to create another.`)
                : t(`${tableaux.length} sur ${max} tableaux enregistrés.`, `${tableaux.length} of ${max} reports saved.`)}
            </p>
          )}
        </section>
      )}

      <section className={cardCls}>
        <label className="mb-1 block text-sm font-medium text-ink-900">{t('Scénario', 'Scenario')}</label>
        <select
          value={choisi}
          onChange={(e) => mesurer(e.target.value, [])}
          data-testid="tableaux-scenario"
          className={`${inputClsAuto} w-full bg-white sm:w-96`}
        >
          <option value="">{t('Choisir un scénario…', 'Choose a scenario…')}</option>
          {parRayon(scenarios).map((g) => (
            <optgroup key={g.rayon} label={g.nom}>
              {g.scenarios.map((w) => <option key={w.id} value={w.id}>{nomDuScenario(w, t)}</option>)}
            </optgroup>
          ))}
        </select>
      </section>

      {erreur && <p className="rounded-controle bg-danger-50 px-3 py-2 text-sm text-danger-700">{erreur}</p>}
      {chargement && <Squelette forme="lignes" />}

      {/* `graph` conditionne le rendu, et pas seulement `chargement` : entre le choix du scenario et le premier
          passage de l'effet, l'ecran se rend une fois avec `chargement` encore a faux et le graphe encore nul. */}
      {choisi !== '' && graph !== null && !chargement && !erreur && (
        <>
          <section className={cardCls} data-testid="tableaux-blocs">
            <h3 className="mb-1 text-sm font-semibold text-ink-900">{t('Le scénario', 'The scenario')}</h3>
            <p className="mb-3 text-xs text-ink-500">
              {t(
                'Cliquez sur un bloc de message pour choisir ses mesures. Les blocs grisés n’envoient rien.',
                'Click a message block to choose its measures. Greyed blocks send nothing.',
              )}
            </p>
            <div className="flex flex-col gap-4 lg:flex-row">
              <div className="min-w-0 flex-1">
                <ScenarioCanvas
                  graph={graph as never}
                  blocs={blocs}
                  selectionne={ouvert}
                  onSelect={(id) => setOuvert((o) => (o === id ? null : id))}
                  retenuesParBloc={retenuesParBloc}
                />
              </div>

              {/* Panneau du bloc choisi, à droite du canevas comme dans l'éditeur : le même geste (cliquer un
                  bloc, régler à droite) évite de réapprendre l'écran. */}
              <aside className="w-full shrink-0 lg:w-72">
                {blocOuvert ? (
                  <div className="rounded-carte border border-brand-200 bg-brand-50/30 p-3" data-testid="bloc-mesures">
                    <p className="mb-2 truncate text-sm font-semibold text-ink-900">{blocOuvert.titre}</p>
                    <div className="space-y-1.5">
                      {mesuresDisponibles(blocOuvert, locale, blocOuvert.id === premierMessage).map((m) => (
                        <label key={m.cle} className="flex items-center gap-2 text-sm text-ink-900">
                          <input
                            type="checkbox"
                            checked={retenues.some((x) => x.cle === m.cle)}
                            onChange={() => basculer(m)}
                            data-testid={`mesure-${m.kind}`}
                            className="h-4 w-4"
                          />
                          {m.label}
                        </label>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="py-3 text-sm text-ink-500">
                    {t('Choisissez un bloc dans le scénario.', 'Pick a block in the scenario.')}
                  </p>
                )}
              </aside>
            </div>
          </section>

          <section id="mes-tableaux-rendu" className={cardCls} data-testid={ouvertId === '' ? undefined : TESTID_CSM.tableauOuvert(ouvertId)}>
            <div className="mb-3 flex items-center gap-2">
              {/* Le nom du tableau sur la feuille : sorti sans lui, un PDF de barres ne dit pas ce qu'il mesure. */}
              <h3 className="text-sm font-semibold text-ink-900">{nom.trim() === '' ? t('Le tableau', 'The report') : nom.trim()}</h3>
              {retenues.length > 0 && <BoutonPdf zone="mes-tableaux-rendu" />}
            </div>
            {retenues.length === 0 ? (
              <p className="text-sm text-ink-500">
                {t('Cliquez sur un bloc du scénario pour choisir ses mesures.', 'Click a block in the scenario to choose its measures.')}
              </p>
            ) : (
              <>
                <TableauHistogramme groupes={groupes} />
                <p className="mt-3 text-xs text-ink-500">
                  {t(
                    'Les mesures démarrent à la mise en service du suivi : une période antérieure reste à zéro.',
                    'Measurement starts when tracking was switched on: an earlier period stays at zero.',
                  )}
                </p>
              </>
            )}
          </section>

          {retenues.length > 0 && (
            <section className={cardCls}>
              <div className="flex flex-wrap items-end gap-2">
                <div className="flex-1 min-w-[12rem]">
                  <label className="mb-1 block text-sm font-medium text-ink-900">{t('Nom du tableau', 'Report name')}</label>
                  <input
                    value={nom}
                    onChange={(e) => { setNom(e.target.value); setEtat(null); }}
                    placeholder={t('Ex. Entonnoir Randstad', 'e.g. Randstad funnel')}
                    data-testid="tableau-nom"
                    className={`${inputClsAuto} w-full`}
                  />
                </div>
                <Bouton
                  type="button"
                  onClick={() => void enregistrer()}
                  disabled={nom.trim() === ''}
                  data-testid="tableau-enregistrer"
                >
                  {ouvertId ? t('Mettre à jour', 'Update') : t('Enregistrer', 'Save')}
                </Bouton>
                {ouvertId !== '' && (
                  <Bouton variante="secondaire"
                    type="button"
                    onClick={() => void supprimer()}
                    data-testid={TESTID_CSM.tableauSupprimer(ouvertId)}
                  >
                    {t('Supprimer', 'Delete')}
                  </Bouton>
                )}
              </div>
              {etat && <p className="mt-2 text-sm text-ink-500" data-testid="tableau-etat">{etat}</p>}
            </section>
          )}
        </>
      )}
    </div>
  );
}
