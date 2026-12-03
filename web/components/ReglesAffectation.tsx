'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { lireReglesAffectation, poserReglesAffectation, type ReglesDeReaffectation } from '@/lib/api/groupes';
import { useT } from '@/lib/i18n';
import { routeInconnue } from '@/lib/canaux-services';
import { nomDeLOffre, offreQuiOuvre } from '@/lib/offre';
import { useOffre } from '@/lib/use-offre';
import { classesBouton } from './Bouton';
import { Icone } from './Icone';
import { Toggle } from './Toggle';

/**
 * LES DEUX RÈGLES DE RÉAFFECTATION, PARAMÈTRES > GÉNÉRAL (plan `docs/superpowers/plans/2026-12-02-groupes-affectation.md`,
 * lot 3) : un agent peut-il réaffecter ce qui lui est confié, un manager peut-il affecter hors de ses groupes. Elles n'ont
 * de sens qu'avec les groupes : admins seulement, Business et Entreprise, comme la carte Groupes ; fermée en Pro avec
 * l'offre qui l'ouvre, absente si l'API déployée ne connaît pas encore la route. Le refus réel vient du serveur
 * (`src/http/groupes.ts`), les règles elles-mêmes de `src/inbox/assignment.ts`.
 *
 * ⚠️ OPTIMISTE, comme la prise par les agents : on bascule tout de suite, et on revient en arrière si le serveur refuse.
 */
export function ReglesAffectation({ tenantId }: { tenantId: string }) {
  const t = useT();
  const vue = useOffre(tenantId);
  const ouverte = vue ? vue.fonctions.has('groupes') : null;
  const [regles, setRegles] = useState<ReglesDeReaffectation | null>(null);
  const [absente, setAbsente] = useState(false);
  const [statut, setStatut] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  useEffect(() => {
    if (!ouverte) return;
    let vivant = true;
    lireReglesAffectation(tenantId)
      .then((r) => { if (vivant) setRegles(r); })
      .catch((err) => {
        if (!vivant) return;
        if (routeInconnue(err)) setAbsente(true);
        else setStatut('error');
      });
    return () => { vivant = false; };
  }, [tenantId, ouverte]);

  const basculer = useCallback((cle: keyof ReglesDeReaffectation) => {
    if (regles === null) return;
    const avant = regles;
    const valeur = !regles[cle];
    setRegles({ ...regles, [cle]: valeur });
    setStatut('saving');
    poserReglesAffectation(tenantId, { [cle]: valeur })
      .then((r) => { setRegles(r); setStatut('saved'); })
      .catch(() => { setRegles(avant); setStatut('error'); });
  }, [regles, tenantId]);

  if (ouverte === null || absente) return null;
  const carte = 'rounded-carte border border-ink-200 bg-white p-5';
  if (!ouverte) {
    const offre = vue ? offreQuiOuvre(vue, 'groupes') : null;
    // Aucune offre ne l'ouvre : l'API déployée ne connaît pas encore la fonction. Ne rien dire plutôt qu'un faux refus.
    if (offre === null) return null;
    return (
      <section className={carte} data-testid="param-regles-affectation-fermee">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-900">
          <Icone nom="cadenas" className="text-ink-400" />{t('Réaffectation des conversations', 'Reassigning conversations')}
        </h3>
        <p className="mt-1 text-sm text-ink-500">
          {t(`Régler qui peut confier une conversation à qui, groupe par groupe, fait partie de l’offre ${nomDeLOffre(offre, t)}.`,
            `Setting who can hand a conversation to whom, group by group, is part of the ${nomDeLOffre(offre, t)} plan.`)}
        </p>
        <Link href="/offre" className={`${classesBouton('secondaire', 'petite')} mt-3`}>{t('Voir les offres', 'See the plans')}</Link>
      </section>
    );
  }

  const libelle = statut === 'saving' ? t('enregistrement…', 'saving…') : statut === 'saved' ? t('enregistré', 'saved') : statut === 'error' ? t('erreur', 'error') : '';
  const ligne = (cle: keyof ReglesDeReaffectation, testid: string, titre: string, aide: string) => (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm font-medium text-ink-900">{titre}</p>
        <p className="mt-0.5 text-sm text-ink-500">{aide}</p>
      </div>
      {regles !== null && (
        <Toggle testid={testid} checked={regles[cle]} onChange={() => basculer(cle)} disabled={statut === 'saving'} libelle={titre} />
      )}
    </div>
  );

  return (
    <section className={carte} data-testid="param-regles-affectation">
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-sm font-semibold text-ink-900">{t('Réaffectation des conversations', 'Reassigning conversations')}</h3>
        <span className={`text-xs ${statut === 'error' ? 'text-danger' : 'text-ink-500'}`}>{libelle}</span>
      </div>
      <div className="mt-3 space-y-4">
        {ligne('agentsPeuventReaffecter', 'param-agents-reaffectent-toggle',
          t('Un agent peut réaffecter une conversation qui lui est confiée', 'An agent can reassign a conversation assigned to them'),
          t('Aux membres et aux groupes de ses groupes, ou à toute l’équipe s’il n’est dans aucun groupe. Désactivé, seuls les managers et les admins réaffectent.',
            'To the members and groups of their groups, or to the whole team if they are in no group. Off, only managers and admins reassign.'))}
        {ligne('managersHorsGroupes', 'param-managers-hors-groupes-toggle',
          t('Un manager peut affecter hors de ses groupes', 'A manager can assign outside their groups'),
          t('Désactivé, un manager ne confie une conversation qu’aux membres et aux groupes de ses groupes (à toute l’équipe s’il n’est dans aucun groupe). Les admins affectent partout.',
            'Off, a manager only hands a conversation to the members and groups of their groups (to the whole team if they are in no group). Admins assign everywhere.'))}
      </div>
    </section>
  );
}
