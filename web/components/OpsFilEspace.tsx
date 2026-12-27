'use client';

import { useEffect, useRef, useState } from 'react';
import { getOpsFil } from '@/lib/api/compte';
import { ApiError } from '@/lib/http';
import { useT, useLocale } from '@/lib/i18n';
import type { Locale } from '@/lib/locale';
import { Bouton } from '@/components/Bouton';
import { MbaNotice } from '@/components/MbaNotice';
import { Squelette } from '@/components/Squelette';
import { LIMITE_FIL_ACTIONS, LIMITE_FIL_EMAILS, type EvenementFil, type VueFil } from '@/lib/partage/activation';

/**
 * LE FIL D'UN ESPACE (plan `docs/superpowers/plans/2026-12-18-fil-d-un-espace-ops.md`), ouvert depuis l'onglet
 * « Activation » : dans l'ordre, du plus récent au plus ancien, ce que l'espace a fait et les e-mails du produit qu'on lui
 * a envoyés, avec leur état. Une ouverture est un indice, un clic la preuve : la mention le dit sous le titre.
 */
export function OpsFilEspace({ jeton, code, onPerdue, onFermer }: {
  jeton: string; code: string; onPerdue: () => void; onFermer: () => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const [vue, setVue] = useState<VueFil | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const cadre = useRef<HTMLDivElement>(null);
  // Ouvert par un clic au bas du tableau, le fil s'affiche en haut de l'onglet : on l'amène sous les yeux.
  useEffect(() => { cadre.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }); }, []);

  useEffect(() => {
    let vivant = true;
    setVue(null);
    setErreur(null);
    getOpsFil(jeton, code)
      .then((v) => { if (vivant) setVue(v); })
      .catch((e: unknown) => {
        if (!vivant) return;
        if (e instanceof ApiError && e.status === 401) { onPerdue(); return; }
        setErreur(e instanceof ApiError && e.status === 404
          ? t(`Aucun espace ne porte le code « ${code} », ou cette version de l’API n’a pas encore le fil.`, `No workspace has the code “${code}”, or this API version has no thread yet.`)
          : e instanceof ApiError && e.status === 400
            ? t('Code d’espace invalide.', 'Invalid workspace code.')
            : `${t('Fil illisible', 'Thread unreadable')}${e instanceof Error && e.message ? ` : ${e.message}` : ''}`);
      });
    return () => { vivant = false; };
  }, [jeton, code, onPerdue, t]);

  return (
    <div ref={cadre} className="scroll-mt-28 rounded-carte border border-ink-200 bg-white p-5" data-testid="ops-fil">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-ink-900">
            {vue ? `${vue.nom} · ${vue.code}` : t(`Fil de ${code}`, `Thread of ${code}`)}
          </h3>
          {vue && (
            <p className="mt-0.5 text-xs text-ink-500">
              {t(`Créé le ${quand(vue.creeLe, locale)}`, `Created ${quand(vue.creeLe, locale)}`)}
              {vue.origine ? ` · ${t('origine', 'origin')} ${vue.origine}` : ''}
            </p>
          )}
          <p className="mt-1 text-xs text-ink-500">
            {t(
              'E-mails : une ouverture est un indice (Apple Mail la compte à la réception, d’autres messageries bloquent l’image et ne la comptent jamais) ; un clic est la preuve. Les deux ne se comptent que depuis l’allumage du suivi chez Resend.',
              'Emails: an open is a hint (Apple Mail counts it on delivery, other clients block the image and never count it); a click is proof. Both are only counted since tracking was turned on at Resend.',
            )}
          </p>
        </div>
        <Bouton variante="secondaire" taille="petite" onClick={onFermer} data-testid="ops-fil-fermer">{t('Fermer', 'Close')}</Bouton>
      </div>

      {erreur && <div className="mt-3"><MbaNotice kind="error" testid="ops-fil-erreur">{erreur}</MbaNotice></div>}
      {!erreur && !vue && <div className="mt-3"><Squelette forme="carte" /></div>}
      {vue?.tronque && (
        <div className="mt-3">
          <MbaNotice kind="warning" testid="ops-fil-tronque">
            {t(
              `Plus de ${LIMITE_FIL_ACTIONS} actions ou de ${LIMITE_FIL_EMAILS} e-mails : les plus anciens manquent.`,
              `More than ${LIMITE_FIL_ACTIONS} actions or ${LIMITE_FIL_EMAILS} emails: the oldest are missing.`,
            )}
          </MbaNotice>
        </div>
      )}
      {vue && (
        <ol className="mt-4 divide-y divide-ink-100 text-sm" data-testid="ops-fil-evenements">
          {vue.evenements.map((e, i) => (
            <li key={`${e.le}-${i}`} className="flex gap-4 py-2" data-testid={`ops-fil-${e.genre}`}>
              <span className="w-36 shrink-0 text-xs tabular-nums text-ink-500">{quand(e.le, locale)}</span>
              <div className="min-w-0">
                <div className={e.genre === 'action' || e.genre === 'espace' ? 'text-ink-900' : 'font-medium text-brand-700'}>
                  {libelle(e, t)}
                  {e.canal && <span className="ml-2 text-xs text-ink-500">{e.canal}</span>}
                </div>
                {e.email && <EtatEmail e={e} locale={locale} />}
                {e.genre === 'action' && e.detail && (
                  <div className="truncate text-xs text-ink-500" title={JSON.stringify(e.detail)}>{JSON.stringify(e.detail)}</div>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function EtatEmail({ e, locale }: { e: EvenementFil; locale: Locale }) {
  const t = useT();
  const m = e.email!;
  const marque = (nom: string, le: string | null) => (
    <span className={le ? 'text-ink-900' : 'text-ink-300'}>{le ? `${nom} ${heure(le, locale)}` : `${nom} ·`}</span>
  );
  return (
    <div className="flex flex-wrap gap-x-3 text-xs" data-testid="ops-fil-etat-email">
      <span className="text-ink-500">{m.statut}</span>
      {marque(t('livré', 'delivered'), m.livreLe)}
      {marque(t('ouvert', 'opened'), m.ouvertLe)}
      {marque(t('cliqué', 'clicked'), m.cliqueLe)}
      {m.rebondLe && <span className="text-red-700">{t('rebond', 'bounce')} {heure(m.rebondLe, locale)}</span>}
      {m.plainteLe && <span className="text-red-700">{t('plainte', 'complaint')} {heure(m.plainteLe, locale)}</span>}
    </div>
  );
}

function libelle(e: EvenementFil, t: (fr: string, en: string) => string): string {
  const occasion = typeof e.detail?.occasion === 'string' && e.detail.occasion !== e.quoi ? ` (${e.detail.occasion})` : '';
  switch (e.genre) {
    case 'espace': return t('Espace créé', 'Workspace created');
    case 'action': return e.cible ? `${e.quoi} · ${e.cible}` : e.quoi;
    case 'email': return t(`E-mail « ${e.quoi} »${occasion}`, `Email “${e.quoi}”${occasion}`);
    case 'email_ouvert': return t(`A ouvert l’e-mail « ${e.quoi} »`, `Opened the email “${e.quoi}”`);
    case 'email_clique': return t(`A cliqué dans l’e-mail « ${e.quoi} »`, `Clicked in the email “${e.quoi}”`);
    case 'email_rebond': return t(`Rebond de l’e-mail « ${e.quoi} »`, `Bounce of the email “${e.quoi}”`);
    case 'email_plainte': return t(`Plainte sur l’e-mail « ${e.quoi} »`, `Complaint on the email “${e.quoi}”`);
  }
}

/** L'heure de Paris : c'est celle de Julien, quelle que soit celle du navigateur. */
function quand(iso: string, locale: Locale): string {
  return new Date(iso).toLocaleString(locale === 'en' ? 'en-GB' : 'fr-FR', {
    timeZone: 'Europe/Paris', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
}

function heure(iso: string, locale: Locale): string {
  return new Date(iso).toLocaleString(locale === 'en' ? 'en-GB' : 'fr-FR', {
    timeZone: 'Europe/Paris', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}
