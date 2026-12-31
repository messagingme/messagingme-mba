'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useT } from '@/lib/i18n';
import { getSettings, type BusinessHours } from '@/lib/api';
import { PLAGES_AGENT, nomDeLaPlage, type PlageAgent } from '@/lib/repondeur';
import { Bouton } from '@/components/Bouton';
import { HorairesEditeur } from '@/components/HorairesEditeur';

/**
 * QUAND L'AGENT IA RÉPONDEUR RÉPOND (0401, Julien, 2026-12-31) : à toute heure, ou seulement quand l'espace est fermé. Le
 * même choix sur la carte « Qui répond au client » de l'Accueil et sur la ligne « Agent IA sur les messages entrants »
 * des automations Shopify : les deux écrivent le même réglage, et doivent le dire avec les mêmes mots.
 *
 * « Fermé » se lit dans les heures d'ouverture de l'espace, celles de Paramètres : elles se voient et se changent ici,
 * sans quitter l'écran (le même éditeur). 🔴 L'éditeur ne s'ouvre que sur des horaires LUS : sur une lecture ratée, des
 * défauts écraseraient les vrais à la première frappe, donc on renvoie à Paramètres.
 */
export function ChoixPlageAgent({ tenantId, plage, onChange, disabled = false, prefixe }: {
  tenantId: string;
  plage: PlageAgent;
  onChange: (p: PlageAgent) => void;
  disabled?: boolean;
  /** Le préfixe des identifiants de test : `<prefixe>-plage-toujours`, `-plage-ferme`, `-horaires`. */
  prefixe: string;
}) {
  const t = useT();
  /** `null` : pas encore lues ; `'echec'` : lecture ratée, aucun éditeur. */
  const [heures, setHeures] = useState<BusinessHours | undefined | null | 'echec'>(null);
  const [horairesOuverts, setHorairesOuverts] = useState(false);
  useEffect(() => {
    if (plage !== 'ferme' || heures !== null) return;
    let vivant = true;
    void getSettings(tenantId).then((s) => { if (vivant) setHeures(s.businessHours); }).catch(() => { if (vivant) setHeures('echec'); });
    return () => { vivant = false; };
  }, [plage, heures, tenantId]);

  const lues = heures !== null && heures !== 'echec';
  const heuresLues: BusinessHours | undefined = heures !== null && heures !== 'echec' ? heures : undefined;
  return (
    <div className="flex flex-col gap-2 text-sm" data-testid={`${prefixe}-plage`}>
      <span className="font-medium text-ink-900">{t('Quand répond-il ?', 'When does it answer?')}</span>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('Quand répond-il ?', 'When does it answer?')}>
        {PLAGES_AGENT.map((p) => (
          <Bouton
            key={p} type="button" role="radio" aria-checked={plage === p} taille="petite" disabled={disabled}
            variante={plage === p ? 'principal' : 'choix'} data-testid={`${prefixe}-plage-${p}`} onClick={() => onChange(p)}
          >
            {/* La majuscule : le nom s'écrit en bas de casse dans les phrases, en tête sur un bouton. */}
            {nomDeLaPlage(p, t).replace(/^./, (c) => c.toUpperCase())}
          </Bouton>
        ))}
      </div>
      {plage === 'ferme' ? (
        <>
          <p className="max-w-prose text-xs text-ink-500">
            {t(
              'Pendant vos heures d’ouverture, les messages vont à votre équipe, dans « À traiter ». Fermé, l’agent IA répond. Un client que votre équipe n’a pas repris retrouve l’agent une fois fermé, passé le délai de reprise.',
              'During your business hours, messages go to your team, in “To handle”. Closed, the AI agent answers. A customer your team has not picked up gets the agent back once you are closed, after the takeover delay.',
            )}
          </p>
          {heures === 'echec' && (
            <p className="text-xs text-danger" data-testid={`${prefixe}-horaires-illisibles`}>
              {t('Vos heures d’ouverture n’ont pas pu être lues : voyez-les dans ', 'Your business hours could not be read: see them in ')}
              <Link href="/parametres" className="font-medium underline">{t('Paramètres', 'Settings')}</Link>.
            </p>
          )}
          {lues && (
            <div>
              <Bouton type="button" variante="discret" taille="petite" data-testid={`${prefixe}-horaires`} onClick={() => setHorairesOuverts((o) => !o)}>
                {horairesOuverts ? t('Fermer les horaires', 'Close hours') : t('Voir et modifier les horaires', 'See and edit the hours')}
              </Bouton>
            </div>
          )}
          {lues && horairesOuverts && <HorairesEditeur tenantId={tenantId} initial={heuresLues} />}
        </>
      ) : (
        <p className="max-w-prose text-xs text-ink-500">
          {t('L’agent IA répond de jour comme de nuit ; votre équipe ne prend que ce qu’il lui passe.', 'The AI agent answers day and night; your team only takes what it hands over.')}
        </p>
      )}
    </div>
  );
}
