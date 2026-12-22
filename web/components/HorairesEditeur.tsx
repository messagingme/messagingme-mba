'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '@/lib/i18n';
import { setBusinessHours as apiSetBusinessHours, type BusinessHours } from '@/lib/api';
import { inputClsAuto } from '@/lib/ui';
import { Bouton } from '@/components/Bouton';
import { TESTID_CSM } from '@/lib/partage/cibles-console';

/**
 * L'ÉDITEUR DES HEURES D'OUVERTURE, sorti de la page Paramètres le 2026-12-21 pour que le mode Simple de l'agent IA règle
 * les horaires sans quitter son chat. Même comportement, mêmes `data-testid` : la page Paramètres l'affiche à l'endroit
 * exact où vivait sa section. `initial` vient de la lecture des réglages faite par le parent, qui n'affiche l'éditeur
 * qu'une fois cette lecture réussie (sinon des défauts écraseraient les vrais horaires à la première frappe).
 */

// Ordre d'AFFICHAGE Lun -> Dim ; les clés restent '0'..'6' (0 = dimanche), alignées sur le serveur.
const DAY_ORDER = ['1', '2', '3', '4', '5', '6', '0'] as const;
const DAY_LABELS: Record<string, [string, string]> = {
  '1': ['Lundi', 'Monday'], '2': ['Mardi', 'Tuesday'], '3': ['Mercredi', 'Wednesday'],
  '4': ['Jeudi', 'Thursday'], '5': ['Vendredi', 'Friday'], '6': ['Samedi', 'Saturday'], '0': ['Dimanche', 'Sunday'],
};

/** Complète une semaine partielle : 7 jours garantis, un jour manquant -> fermé. */
function normalize(hours: BusinessHours | undefined): BusinessHours {
  const out: BusinessHours = {};
  for (const d of ['0', '1', '2', '3', '4', '5', '6']) {
    const day = hours?.[d];
    out[d] = day ? { closed: !!day.closed, open: day.open ?? '', close: day.close ?? '' } : { closed: true, open: '', close: '' };
  }
  return out;
}

/** Un jour est valide s'il est fermé, ou ouvert avec open < close (les inputs type=time garantissent HH:MM). */
function dayValid(d: { closed: boolean; open: string; close: string }): boolean {
  return d.closed || (d.open !== '' && d.close !== '' && d.close > d.open);
}

export function HorairesEditeur({ tenantId, initial }: { tenantId: string; initial: BusinessHours | undefined }) {
  const t = useT();
  const [hours, setHours] = useState<BusinessHours>(() => normalize(initial));
  const [bhStatus, setBhStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  // Une lecture des réglages arrivée après le premier rendu : l'éditeur la prend, tant que rien n'a été modifié ici.
  const touche = useRef(false);
  useEffect(() => { if (!touche.current) setHours(normalize(initial)); }, [initial]);

  /**
   * 🔴 LES HORAIRES S'ENREGISTRENT D'EUX-MÊMES (2026-10-05). Ils attendaient un clic sur « Enregistrer les
   * horaires », et rien ne disait qu'il manquait : chez un client, l'écran montrait du lundi au vendredi de
   * 9 h à 18 h quand la base portait `null`. Comme le fuseau juste au-dessus et la fiche d'un agent, chaque
   * modification VALIDE part donc seule, 800 ms après la dernière (une heure tapée chiffre par chiffre change de
   * valeur à chaque frappe). Les garde-fous sont ceux de l'enregistrement d'un scénario
   * (`useEnregistrementScenario`) : un seul envoi en vol, aucune relance après un échec, et un vidage au
   * démontage comme à la fermeture de l'onglet, sans lequel la toute dernière modification se perdrait.
   * ⚠️ Seul `patchDay`, donc un geste de l'utilisateur, planifie un envoi : le chargement n'écrit jamais rien.
   */
  const aEnvoyer = useRef<BusinessHours | null>(null);
  const enVol = useRef(false);
  const minuteur = useRef<ReturnType<typeof setTimeout> | null>(null);

  const envoyer = useCallback(async (keepalive = false) => {
    if (minuteur.current) { clearTimeout(minuteur.current); minuteur.current = null; }
    // Un envoi déjà en vol enverra, à son retour, la version la plus récente : c'est la boucle ci-dessous.
    if (!aEnvoyer.current || enVol.current) return;
    enVol.current = true;
    try {
      for (let h: BusinessHours | null = aEnvoyer.current; h; h = aEnvoyer.current) {
        aEnvoyer.current = null;
        setBhStatus('saving');
        await apiSetBusinessHours(tenantId, h, { keepalive });
      }
      setBhStatus('saved');
    } catch {
      setBhStatus('error');
    } finally {
      enVol.current = false;
    }
  }, [tenantId]);

  useEffect(() => {
    const vider = () => { void envoyer(true); };
    window.addEventListener('beforeunload', vider);
    return () => { window.removeEventListener('beforeunload', vider); vider(); };
  }, [envoyer]);

  const patchDay = (d: string, patch: Partial<{ closed: boolean; open: string; close: string }>) => {
    touche.current = true;
    const suivant = { ...hours, [d]: { ...hours[d]!, ...patch } };
    setHours(suivant);
    if (minuteur.current) clearTimeout(minuteur.current);
    // Un jour faux n'envoie rien : la semaine part entière, ou pas du tout.
    if (!DAY_ORDER.every((j) => dayValid(suivant[j]!))) { aEnvoyer.current = null; return; }
    aEnvoyer.current = suivant;
    setBhStatus('saving');
    minuteur.current = setTimeout(() => { void envoyer(); }, 800);
  };

  const allValid = DAY_ORDER.every((d) => dayValid(hours[d]!));

  const cardCls = 'rounded-carte border border-ink-200 bg-white p-5';
  const statusText = (s: typeof bhStatus) =>
    s === 'saving' ? t('enregistrement…', 'saving…') : s === 'saved' ? t('enregistré', 'saved') : s === 'error' ? t('erreur', 'error') : '';

  return (
    <section className={cardCls} data-testid={TESTID_CSM.horaires}>
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-ink-900">{t('Heures d’ouverture', 'Business hours')}</h3>
          <p className="text-xs text-ink-500">{t('Par jour : heure de début et de fin, ou fermé. Chaque modification s’enregistre d’elle-même.', 'Per day: opening and closing time, or closed. Every change is saved automatically.')}</p>
        </div>
        {/* Tant qu'un jour est faux, rien ne part : un « enregistré » resté affiché mentirait. */}
        <div className="flex shrink-0 items-center gap-2">
          <span data-testid="param-hours-statut" className={`text-xs ${bhStatus === 'error' ? 'text-danger' : 'text-ink-500'}`}>{statusText(allValid ? bhStatus : 'idle')}</span>
          {allValid && bhStatus === 'error' && (
            <Bouton variante="discret" taille="petite" data-testid="param-hours-reessayer" onClick={() => { aEnvoyer.current = hours; void envoyer(); }}>
              {t('réessayer', 'retry')}
            </Bouton>
          )}
        </div>
      </div>
      {/* Un jour par ligne, séparés par un filet : sept petites cartes dans la carte des horaires en
          faisaient un empilement de cadres. */}
      <div className="divide-y divide-ink-100 border-y border-ink-100">
        {DAY_ORDER.map((d) => {
          const day = hours[d]!;
          const invalid = !dayValid(day);
          return (
            <div key={d} className="flex flex-wrap items-center gap-3 py-2">
              <span className="w-24 shrink-0 text-sm font-medium text-ink-900">{t(...DAY_LABELS[d]!)}</span>
              <label className="flex items-center gap-1.5 text-sm text-ink-500">
                <input type="checkbox" data-testid={`param-hours-${d}-ferme`} checked={day.closed} onChange={(e) => patchDay(d, { closed: e.target.checked })} className="h-4 w-4 rounded-controle border-ink-300" />
                {t('Fermé', 'Closed')}
              </label>
              {!day.closed && (
                <div className="flex items-center gap-2">
                  <input type="time" data-testid={`param-hours-${d}-debut`} value={day.open} onChange={(e) => patchDay(d, { open: e.target.value })} className={`${inputClsAuto} bg-white`} />
                  <span className="text-sm text-ink-500">{t('à', 'to')}</span>
                  <input type="time" data-testid={`param-hours-${d}-fin`} value={day.close} onChange={(e) => patchDay(d, { close: e.target.value })} className={`${inputClsAuto} bg-white`} />
                  {invalid && <span className="text-xs text-danger">{t('l’heure de fin doit suivre le début', 'end time must be after start')}</span>}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {!allValid && <p className="mt-3 text-xs text-danger" data-testid="param-hours-invalide">{t('Corrigez les jours en rouge : vos modifications ne sont pas enregistrées tant qu’ils restent faux.', 'Fix the days in red: your changes are not saved while they are wrong.')}</p>}
    </section>
  );
}
