'use client';

import { useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { RangeBar } from '@/components/RangeBar';
import { IntroPage, TitrePage } from '@/components/TitrePage';
import { Chiffre, CommentOnCompte, Compteur } from '@/components/analytics/Chiffres';
import type { Session } from '@/lib/session';
import { getEquipe, type StatsRange } from '@/lib/api';
import { ApiError, erreurDeChargement } from '@/lib/http';
import { useT, useLocale } from '@/lib/i18n';
import { presetRange } from '@/lib/range';
import { fmtNum } from '@/lib/format';
import { cleDe, fmtDuree, nomDeQui } from '@/lib/performance';
import { lireEquipe, type PerformanceEquipe } from '@/lib/equipe';
import { inputClsAuto } from '@/lib/ui';

/**
 * Analytics > Quantitatif > **Team performance** : comment chaque personne traite les conversations qu'on lui affecte
 * (cadrage du 2026-12-31). Ce qu'est une prise en charge, et ce que chaque chiffre compte : `src/stats/equipe.ts`.
 *
 * 🔴 UN CHIFFRE INCONNU S'ÉCRIT « NON DISPONIBLE », JAMAIS 0 : ici il jugerait une personne, pas seulement une équipe.
 *
 * ⚠️ LA CONSOLE PART SUR VERCEL AVANT L'API : tant que la route n'est pas déployée, elle rend 404, et l'écran dit
 * « pas encore disponible » au lieu d'une erreur brute.
 */
export default function EquipeQuantiPage() {
  return <AppShell active="quanti-equipe">{(session) => <EquipeInner session={session} />}</AppShell>;
}

type Etat =
  | { etat: 'chargement' }
  | { etat: 'pret'; equipe: PerformanceEquipe }
  | { etat: 'indisponible' }
  | { etat: 'illisible' }
  | { etat: 'erreur'; message: string };

function EquipeInner({ session }: { session: Session }) {
  const t = useT();
  // La même période par défaut que les sous-onglets voisins : passer de l'un à l'autre ne change pas la fenêtre.
  const [range, setRange] = useState<StatsRange>(() => presetRange(30));
  const [etat, setEtat] = useState<Etat>({ etat: 'chargement' });
  // Ces deux choix vivent ici, et pas dans le tableau : celui-ci se démonte pendant le chargement d'une autre période.
  const [personne, setPersonne] = useState('');
  const [deduire, setDeduire] = useState(true);

  useEffect(() => {
    // Une réponse arrivée après un changement de période ne doit pas écraser celle de la période affichée.
    let actif = true;
    setEtat({ etat: 'chargement' });
    getEquipe(session.tenantId, range)
      .then((brut) => {
        if (!actif) return;
        const equipe = lireEquipe(brut);
        setEtat(equipe ? { etat: 'pret', equipe } : { etat: 'illisible' });
      })
      .catch((err: unknown) => {
        if (!actif) return;
        setEtat(err instanceof ApiError && err.status === 404 ? { etat: 'indisponible' } : { etat: 'erreur', message: erreurDeChargement(err, t) });
      });
    return () => { actif = false; };
  }, [session.tenantId, range, t]);

  return (
    <div className="space-y-4">
      {/* La barre reste un enfant DIRECT de la page : elle est collante, et un conteneur à sa mesure la bornerait. */}
      <RangeBar title={<TitrePage>{t('Team performance', 'Team performance')}</TitrePage>} range={range} onChange={setRange} />
      <IntroPage>
        {t(
          'Comment chaque personne traite les conversations qui lui sont affectées : en combien de temps elle répond, en combien de temps elle clôt.',
          'How each person handles the conversations assigned to them: how fast they reply, and how fast they close.',
        )}
      </IntroPage>
      {etat.etat === 'chargement' && <p className="text-sm text-ink-500">{t('Chargement des statistiques…', 'Loading statistics…')}</p>}
      {etat.etat === 'indisponible' && (
        <p data-testid="equipe-indisponible" className="rounded-controle bg-ink-50 px-3 py-2 text-sm text-ink-500">
          {t('Ces indicateurs ne sont pas encore disponibles.', 'These metrics are not available yet.')}
        </p>
      )}
      {etat.etat === 'illisible' && (
        <p data-testid="equipe-illisible" className="rounded-controle bg-ink-50 px-3 py-2 text-sm text-ink-500">
          {t('Ces indicateurs ne sont pas lisibles pour le moment. Réessayez dans quelques minutes.', 'These metrics cannot be read right now. Try again in a few minutes.')}
        </p>
      )}
      {etat.etat === 'erreur' && <p className="rounded-controle bg-danger-50 px-3 py-2 text-sm text-danger-700">{etat.message}</p>}
      {etat.etat === 'pret' && (
        <Tableau equipe={etat.equipe} personne={personne} onPersonne={setPersonne} deduire={deduire} onDeduire={setDeduire} />
      )}
    </div>
  );
}

function Tableau({ equipe, personne, onPersonne, deduire, onDeduire }: {
  equipe: PerformanceEquipe;
  /** La clé de la personne choisie, vide = toute l'équipe. */
  personne: string;
  onPersonne: (cle: string) => void;
  deduire: boolean;
  onDeduire: (deduire: boolean) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  // Le mode décide de l'écriture : en heures d'ouverture, jamais de jours (`fmtDuree`).
  const duree = (ms: number | null): string => fmtDuree(ms, locale, equipe.mode);
  const nombre = (n: number): string => fmtNum(n, locale);
  // La personne choisie peut n'avoir aucune ligne sur une autre période : le sélecteur et les cartes reviennent ENSEMBLE à
  // l'équipe, sinon les chiffres de l'équipe se liraient sous le nom de quelqu'un.
  const ligne = equipe.parPersonne.find((l) => cleDe(l.qui) === personne);
  const c = ligne ?? equipe.total;
  // Les deux temps sont déjà dans la réponse : la case choisit, sans nouvel appel.
  const cloture = deduire ? 'clotureHorsAttente' : 'clotureBrute';

  return (
    <>
      <CommentOnCompte prefixe="equipe" mesure={equipe} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-sm text-ink-900">
          {t('Personne', 'Person')}
          <select data-testid="equipe-personne" value={ligne ? personne : ''} onChange={(e) => onPersonne(e.target.value)} className={`${inputClsAuto} bg-white`}>
            <option value="">{t('Toute l’équipe', 'Whole team')}</option>
            {equipe.parPersonne.map((l) => <option key={cleDe(l.qui)} value={cleDe(l.qui)}>{nomDeQui(l.qui, t)}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm text-ink-900">
          <input type="checkbox" data-testid="equipe-deduire" checked={deduire} onChange={(e) => onDeduire(e.target.checked)} className="h-4 w-4 accent-brand-500" />
          {t('Déduire le temps « En attente »', 'Deduct “Pending” time')}
        </label>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Chiffre testid="equipe-affectees" libelle={t('Affectées', 'Assigned')} valeur={nombre(c.affectees)} vide={false} />
        <div className="rounded-carte border border-ink-200 bg-white p-5">
          <h3 className="mb-3 text-xs font-medium text-ink-500">{t('Prise en charge', 'First reply')}</h3>
          <dl className="grid grid-cols-2 gap-3">
            <Compteur testid="equipe-reponse-moyenne" libelle={t('moyenne', 'average')} valeur={duree(c.reponse.moyenne)} vide={c.reponse.moyenne === null} />
            <Compteur testid="equipe-reponse-mediane" libelle={t('médiane', 'median')} valeur={duree(c.reponse.mediane)} vide={c.reponse.mediane === null} />
          </dl>
        </div>
        <div className="rounded-carte border border-ink-200 bg-white p-5">
          <h3 className="mb-3 text-xs font-medium text-ink-500">{t('Clôture', 'Closing time')}</h3>
          <dl className="grid grid-cols-2 gap-3">
            <Compteur testid="equipe-cloture-moyenne" libelle={t('moyenne', 'average')} valeur={duree(c[cloture].moyenne)} vide={c[cloture].moyenne === null} />
            <Compteur testid="equipe-cloture-mediane" libelle={t('médiane', 'median')} valeur={duree(c[cloture].mediane)} vide={c[cloture].mediane === null} />
          </dl>
        </div>
      </div>

      <div className="rounded-carte border border-ink-200 bg-white p-5">
        <h3 data-testid="equipe-prises" className="mb-3 text-sm font-semibold text-ink-900">
          {t(`Demandes ${nombre(c.prises)}, dont ${nombre(c.revenues)} ${c.revenues > 1 ? 'revenues' : 'revenue'}`, `Requests ${nombre(c.prises)}, of which ${nombre(c.revenues)} returning`)}
        </h3>
        <dl className="grid gap-3 text-sm sm:grid-cols-4">
          <Compteur testid="equipe-closes" libelle={t('Closes', 'Closed')} valeur={nombre(c.closes)} />
          <Compteur testid="equipe-closes-sans-reponse" libelle={t('Closes sans réponse', 'Closed without a reply')} valeur={nombre(c.closesSansReponse)} />
          <Compteur testid="equipe-sans-cloture" libelle={t('Sans clôture', 'Ended without closing')} valeur={nombre(c.sansCloture)} />
          <Compteur testid="equipe-ouvertes-periode" libelle={t('En cours', 'In progress')} valeur={nombre(c.enCoursDeLaPeriode)} />
        </dl>
        {/* Maintenant, et non sur la période : l'étiquette le dit, sinon ces nombres sembleraient contredire ceux du dessus. */}
        <p data-testid="equipe-maintenant" className="mt-3 text-sm text-ink-900">
          {t(`En ce moment, toutes dates : ${nombre(c.enCours)} en cours, ${nombre(c.enAttente)} en attente.`,
            `Right now, any date: ${nombre(c.enCours)} in progress, ${nombre(c.enAttente)} pending.`)}
        </p>
        <p data-testid="equipe-explication" className="mt-3 border-t border-ink-100 pt-2 text-xs text-ink-500">
          {t(
            'Une demande est une conversation qu’un robot a passée à l’équipe, ou que le client a relancée alors que l’équipe la tenait. Le chrono part quand le client attend la personne : dès l’affectation s’il a déjà écrit, sinon à son prochain message. « Revenue » : la conversation était déjà à cette personne. La réponse comptée est le premier message que la personne affectée écrit elle-même dans la console. Un message écrit depuis l’application WhatsApp Business, ou une réponse par e-mail, ne compte pas. La clôture est le premier « Traité » ou archivage pendant que la conversation est à elle, quel que soit l’auteur du clic. Les conversations closes sans réponse de sa part sont comptées à part et n’entrent pas dans le temps de clôture. « Sans clôture » : réaffectée, libérée, passée à un groupe ou rendue à un robot. Le temps « En attente » n’est mesuré que depuis la mise en service de ce statut : sur une période plus ancienne, la case ne change rien. « Affectées » compte toutes les affectations reçues sur la période, que le client attende ou non : ce nombre ne se recoupe pas avec les demandes. Dans « En ce moment », « En cours » ne compte pas les conversations « En attente », comptées à part. « En attente » ne compte que les conversations affectées à une personne, pas celles d’un groupe ni celles que personne n’a prises.',
            'A request is a conversation that a bot handed over to the team, or that the customer resumed while the team held it. The clock starts when the customer is waiting for that person: on assignment if they have already written, otherwise at their next message. “Returning”: the conversation already belonged to that person. The reply counted is the first message the assigned person writes themselves in the console. A message written from the WhatsApp Business app, or a reply by email, does not count. Closing is the first “Done” or archive while the conversation is theirs, whoever clicks. Conversations closed without a reply from them are counted apart and left out of the closing time. “Ended without closing”: reassigned, released, passed to a group or handed back to a bot. “Pending” time is only measured since that status was introduced: over an earlier period, the checkbox changes nothing. “Assigned” counts every assignment received in the period, whether or not the customer is waiting: it does not add up with the requests. Under “Right now”, “In progress” leaves out “Pending” conversations, which are counted apart. “Pending” only counts conversations assigned to a person, not those of a group or those nobody has taken.',
          )}
        </p>
      </div>

      <div className="rounded-carte border border-ink-200 bg-white p-5">
        <h3 className="mb-3 text-sm font-semibold text-ink-900">{t('Par personne', 'By person')}</h3>
        {equipe.parPersonne.length === 0 ? (
          <p data-testid="equipe-vide" className="text-sm text-ink-500">{t('Aucune conversation affectée sur la période.', 'No conversation assigned in the period.')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-left text-xs" data-testid="equipe-personnes">
              <thead>
                <tr className="text-ink-500">
                  <th className="py-1 pr-2 font-medium">{t('Personne', 'Person')}</th>
                  <th className="py-1 pr-2 text-right font-medium">{t('Affectées', 'Assigned')}</th>
                  <th className="py-1 pr-2 text-right font-medium">{t('Demandes', 'Requests')}</th>
                  <th className="py-1 pr-2 text-right font-medium">{t('Prise en charge', 'First reply')}</th>
                  <th className="py-1 pr-2 text-right font-medium">{t('Closes', 'Closed')}</th>
                  <th className="py-1 pr-2 text-right font-medium">{t('Clôture', 'Closing time')}</th>
                  <th className="py-1 pr-2 text-right font-medium">{t('En cours', 'In progress')}</th>
                  <th className="py-1 text-right font-medium">{t('En attente', 'Pending')}</th>
                </tr>
              </thead>
              <tbody>
                {equipe.parPersonne.map((l) => (
                  <tr key={cleDe(l.qui)} data-testid={`equipe-ligne-${cleDe(l.qui)}`} className="border-t border-ink-100">
                    <td className="py-1 pr-2 text-ink-900">{nomDeQui(l.qui, t)}</td>
                    <td className="py-1 pr-2 text-right tabular-nums text-ink-900">{nombre(l.affectees)}</td>
                    <td className="py-1 pr-2 text-right tabular-nums text-ink-900">{nombre(l.prises)}</td>
                    <td className={`py-1 pr-2 text-right tabular-nums ${l.reponse.moyenne === null ? 'text-ink-400' : 'text-ink-900'}`}>{duree(l.reponse.moyenne)}</td>
                    <td className="py-1 pr-2 text-right tabular-nums text-ink-900">{nombre(l.closes)}</td>
                    <td className={`py-1 pr-2 text-right tabular-nums ${l[cloture].moyenne === null ? 'text-ink-400' : 'text-ink-900'}`}>{duree(l[cloture].moyenne)}</td>
                    <td className="py-1 pr-2 text-right tabular-nums text-ink-900">{nombre(l.enCours)}</td>
                    <td className="py-1 text-right tabular-nums text-ink-900">{nombre(l.enAttente)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-xs text-ink-500">
          {t(
            'Les temps du tableau sont des moyennes. « En cours » et « En attente » disent où en est chacun en ce moment, quelle que soit la période.',
            'Times in the table are averages. “In progress” and “Pending” show where each person stands right now, whatever the period.',
          )}
        </p>
      </div>
    </>
  );
}
