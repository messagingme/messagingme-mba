'use client';

import { useCallback, useEffect, useState } from 'react';
import { Toggle } from '@/components/Toggle';
import { Bouton } from '@/components/Bouton';
import { useConfirmation } from '@/components/Confirmation';
import { useT } from '@/lib/i18n';
import { inputClsAuto } from '@/lib/ui';
import { lireContactsInactifs, reglerContactsInactifs, type EtatContactsInactifs } from '@/lib/api/offre';

/** X proposé à l'activation, borné par la conservation de l'espace. */
const JOURS_PROPOSES = 30;

/**
 * « EFFACER LES CONTACTS SANS MESSAGE DEPUIS X JOURS » (décision de Julien du 2026-12-07) : en Business et en Entreprise,
 * chaque heure, un contact dont aucune conversation n'a de message depuis X jours est effacé, avec sa conversation. Un
 * administrateur l'active ici ou change X, après une confirmation qui dit l'irréversible et combien de contacts partiront
 * au passage suivant ; l'éteindre se fait sans confirmation. Rien ne s'affiche hors Business et Entreprise, ni sur une API
 * qui ne connaît pas encore la route : rien n'y serait réglable.
 */
export function ContactsInactifs({ tenantId }: { tenantId: string }) {
  const t = useT();
  const confirmer = useConfirmation();
  const [etat, setEtat] = useState<EtatContactsInactifs | null>(null);
  const [saisie, setSaisie] = useState('');
  const [statut, setStatut] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  useEffect(() => {
    let vivant = true;
    lireContactsInactifs(tenantId)
      .then((r) => {
        if (!vivant) return;
        setEtat(r);
        setSaisie(String(r.jours ?? Math.min(JOURS_PROPOSES, r.max)));
      })
      .catch(() => { if (vivant) setEtat(null); });
    return () => { vivant = false; };
  }, [tenantId]);

  const regler = useCallback(async (jours: number | null) => {
    if (etat === null) return;
    if (jours !== null) {
      let aEffacer: number;
      try {
        aEffacer = (await lireContactsInactifs(tenantId, jours)).aEffacer ?? 0;
      } catch {
        setStatut('error');
        return;
      }
      const duree = t(`${jours} jour${jours > 1 ? 's' : ''}`, `${jours} day${jours > 1 ? 's' : ''}`);
      const maintenant = aEffacer === 0
        ? t('Aucun contact n’est concerné aujourd’hui.', 'No contact is affected today.')
        : aEffacer === 1
          ? t('1 contact sera effacé dans l’heure, définitivement, avec sa conversation, ses messages et son analyse.',
            '1 contact will be deleted within the hour, permanently, with its conversation, messages and analysis.')
          : t(`${aEffacer} contacts seront effacés dans l’heure, définitivement, avec leur conversation, leurs messages et leur analyse.`,
            `${aEffacer} contacts will be deleted within the hour, permanently, with their conversation, messages and analysis.`);
      const ok = await confirmer({
        titre: t(`Effacer les contacts sans message depuis ${duree}`, `Delete contacts without messages for ${duree}`),
        message: `${t('Irréversible.', 'Irreversible.')} ${maintenant} ${t(
          `Ensuite, chaque contact qui passe ${duree} sans message est effacé à son tour. Aucun contact n’est protégé. Un contact qui a dit STOP reste désabonné.`,
          `Then each contact who goes ${duree} without a message is deleted in turn. No contact is protected. A contact who said STOP stays unsubscribed.`,
        )}`,
        confirmer: etat.jours === null ? t('Activer', 'Turn on') : t('Enregistrer', 'Save'),
      });
      if (!ok) return;
    }
    const avant = etat;
    setEtat({ ...etat, jours });
    setStatut('saving');
    reglerContactsInactifs(tenantId, jours)
      .then(() => setStatut('saved'))
      .catch(() => { setEtat(avant); setStatut('error'); });
  }, [confirmer, etat, t, tenantId]);

  if (etat === null || !etat.possible) return null;
  const n = Number(saisie);
  const valide = /^[0-9]{1,4}$/.test(saisie) && n >= 1 && n <= etat.max;
  const actif = etat.jours !== null;
  const libelle = statut === 'saving' ? t('enregistrement…', 'saving…') : statut === 'saved' ? t('enregistré', 'saved') : statut === 'error' ? t('erreur', 'error') : '';

  return (
    <section className="rounded-carte border border-ink-200 bg-white p-5" data-testid="param-contacts-inactifs">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-ink-900">{t('Effacer les contacts sans message depuis un nombre de jours', 'Delete contacts without messages after a number of days')}</h3>
          <p className="mt-1 text-sm text-ink-500">
            {t(
              `Activé, chaque heure, un contact dont la conversation n’a ni reçu ni envoyé de message depuis ce nombre de jours est effacé définitivement, avec sa conversation, ses messages et son analyse. Un contact importé sans conversation part ce nombre de jours après son arrivée. Au plus ${etat.max} jours : la durée de conservation de vos conversations.`,
              `On, every hour, a contact whose conversation has neither received nor sent a message for this number of days is permanently deleted, with its conversation, messages and analysis. An imported contact without a conversation goes this number of days after it arrived. At most ${etat.max} days: how long your conversations are kept.`,
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className={`text-xs ${statut === 'error' ? 'text-danger' : 'text-ink-500'}`}>{libelle}</span>
          <Toggle
            testid="param-contacts-inactifs-toggle"
            checked={actif}
            onChange={() => void (actif ? regler(null) : valide ? regler(n) : setStatut('error'))}
            disabled={statut === 'saving'}
            title={t('Effacer les contacts sans message depuis un nombre de jours', 'Delete contacts without messages after a number of days')}
          />
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-ink-700">
        <label htmlFor="contacts-inactifs-jours">{t('Sans message depuis', 'Without messages for')}</label>
        <input
          id="contacts-inactifs-jours"
          type="number" inputMode="numeric" min={1} max={etat.max} value={saisie}
          onChange={(e) => { setSaisie(e.target.value); setStatut('idle'); }}
          className={`${inputClsAuto} w-24`} data-testid="param-contacts-inactifs-jours"
        />
        <span>{t('jours', 'days')}</span>
        {actif && (
          <Bouton
            variante="secondaire" taille="petite" data-testid="param-contacts-inactifs-enregistrer"
            disabled={!valide || n === etat.jours || statut === 'saving'}
            onClick={() => void regler(n)}
          >
            {t('Enregistrer', 'Save')}
          </Bouton>
        )}
        {!valide && <span className="text-xs text-danger">{t(`De 1 à ${etat.max} jours.`, `From 1 to ${etat.max} days.`)}</span>}
      </div>
      {/* X réglé plus long que la conservation (elle a raccourci depuis) : la purge ne joue pas, elle effacerait trop tôt. */}
      {actif && etat.jours !== null && etat.jours > etat.max && (
        <p className="mt-2 text-xs text-danger" data-testid="param-contacts-inactifs-suspendue">
          {t(
            `Suspendue : ${etat.jours} jours dépasse la durée de conservation de vos conversations (${etat.max} jours). Réglez ${etat.max} jours au plus pour la reprendre.`,
            `Paused: ${etat.jours} days exceeds how long your conversations are kept (${etat.max} days). Set ${etat.max} days at most to resume it.`,
          )}
        </p>
      )}
    </section>
  );
}
