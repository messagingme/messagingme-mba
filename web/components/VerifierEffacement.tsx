'use client';

import { useState } from 'react';
import { certificatEffacement, type CertificatEffacement } from '@/lib/api';
import { useT, useLocale } from '@/lib/i18n';
import { formatDate, hourMin } from '@/lib/day';
import { cardCls, inputCls } from '@/lib/ui';
import { ACTIONS_JOURNAL } from '@/lib/partage/actions-journal';
import { Bouton } from '@/components/Bouton';

/**
 * LE CERTIFICAT D'EFFACEMENT (décision de Julien du 2026-12-09) : à la demande d'une personne, dire si sa fiche a été
 * effacée, quand, par quelle ligne du journal, et montrer que son numéro ne reste nulle part. Le numéro tapé ne s'écrit
 * nulle part : l'API le cherche par son empreinte. Lecture seule.
 */
const TABLES: Record<string, [string, string]> = {
  contacts: ['Fiches contact', 'Contact records'],
  conversations: ['Conversations et messages', 'Conversations and messages'],
  parcours: ['Parcours de scénario', 'Scenario runs'],
  evenements_meta: ['Événements reçus de Meta', 'Events received from Meta'],
  echecs: ['Échecs d’envoi', 'Send failures'],
  campagnes: ['Destinataires de campagne', 'Campaign recipients'],
  liste_agent_meta: ['Liste de l’agent de Meta', 'Meta agent list'],
  paniers_shopify: ['Paniers Shopify', 'Shopify carts'],
};

export function VerifierEffacement({ tenantId }: { tenantId: string }) {
  const t = useT();
  const { locale } = useLocale();
  const [numero, setNumero] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [c, setC] = useState<CertificatEffacement | null>(null);

  const quand = (iso: string): string => `${formatDate(iso, locale, { day: '2-digit', month: 'long', year: 'numeric' })} ${t('à', 'at')} ${hourMin(iso, locale)}`;
  const restes = c?.presences.filter((p) => p.lignes > 0) ?? [];

  async function verifier(): Promise<void> {
    setEnCours(true);
    setErreur(null);
    setC(null);
    try {
      setC(await certificatEffacement(tenantId, numero.trim()));
    } catch (err) {
      setErreur(err instanceof Error ? err.message : t('Vérification impossible', 'Check failed'));
    } finally {
      setEnCours(false);
    }
  }

  return (
    <section className={cardCls} data-testid="verifier-effacement">
      <h3 className="text-sm font-semibold text-ink-900">{t('Vérifier un effacement', 'Check an erasure')}</h3>
      <p className="mt-1 text-xs text-ink-500">
        {t(
          'Une personne vous demande si ses données ont bien été effacées : saisissez son numéro. Le numéro n’est enregistré nulle part.',
          'Someone asks whether their data was erased: enter their number. The number is not stored anywhere.',
        )}
      </p>
      <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(ev) => { ev.preventDefault(); void verifier(); }}>
        <input
          className={`${inputCls} w-48`} data-testid="effacement-numero" value={numero} inputMode="tel"
          onChange={(e) => setNumero(e.target.value)} placeholder="+33 6 12 34 56 78"
        />
        <Bouton variante="secondaire" taille="petite" type="submit" enCours={enCours} disabled={enCours || numero.trim() === ''} data-testid="effacement-verifier">
          {t('Vérifier', 'Check')}
        </Bouton>
      </form>

      {erreur && <p className="mt-3 rounded-controle bg-danger-50 px-3 py-2 text-sm text-danger-700">{erreur}</p>}

      {c && !c.efface && (
        <p className="mt-3 text-sm text-ink-700" data-testid="effacement-aucun">
          {t(
            `Aucun effacement du ${c.numero} dans cet espace. La trace des effacements est tenue depuis le 24 novembre 2026 et gardée 25 mois.`,
            `No erasure of ${c.numero} in this workspace. Erasures are tracked since 24 November 2026 and kept for 25 months.`,
          )}
        </p>
      )}

      {c && c.efface && c.effaceLe && (
        <dl className="mt-3 space-y-2 text-sm" data-testid="effacement-certificat">
          <div>
            <dt className="text-xs text-ink-500">{t('Effacé le', 'Erased on')}</dt>
            <dd className="font-medium text-ink-900">{quand(c.effaceLe)}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-500">{t('Numéro d’effacement', 'Erasure number')}</dt>
            <dd className="font-mono text-xs text-ink-900" data-testid="effacement-lot">
              {c.effacement ?? t('aucun : effacement antérieur au 9 décembre 2026', 'none: erasure before 9 December 2026')}
            </dd>
          </div>
          {c.journal && (
            <div>
              <dt className="text-xs text-ink-500">{t('Ligne du journal des actions', 'Action log entry')}</dt>
              <dd className="text-ink-900">
                {ACTIONS_JOURNAL[c.journal.action] ? t(...ACTIONS_JOURNAL[c.journal.action]!) : c.journal.action}
                {' · '}{quand(c.journal.at)}{' · '}
                {t(`${c.journal.contacts} contact(s) dans cette opération`, `${c.journal.contacts} contact(s) in this operation`)}
              </dd>
            </div>
          )}
          <div>
            <dt className="text-xs text-ink-500">{t('Données encore présentes', 'Data still present')}</dt>
            <dd className="text-ink-900" data-testid="effacement-restes">
              {restes.length === 0
                ? t(`Aucune : ce numéro n’apparaît dans aucune des ${c.presences.length} tables vérifiées.`, `None: this number appears in none of the ${c.presences.length} tables checked.`)
                : t(
                  `Ce numéro est revenu depuis l’effacement : ${restes.map((p) => `${t(...(TABLES[p.table] ?? [p.table, p.table]))} (${p.lignes})`).join(', ')}.`,
                  `This number came back after the erasure: ${restes.map((p) => `${t(...(TABLES[p.table] ?? [p.table, p.table]))} (${p.lignes})`).join(', ')}.`,
                )}
            </dd>
          </div>
          {c.sauvegardesJusquau && (
            <div>
              <dt className="text-xs text-ink-500">{t('Sauvegardes', 'Backups')}</dt>
              <dd className="text-ink-900">
                {t(`Sorti des sauvegardes de la base le ${quand(c.sauvegardesJusquau)} au plus tard.`, `Out of the database backups by ${quand(c.sauvegardesJusquau)} at the latest.`)}
              </dd>
            </div>
          )}
          {c.stopGarde && (
            <p className="text-xs text-ink-500">
              {t(
                'Cette personne avait refusé vos messages (STOP) : ce refus reste gardé 3 ans, sous une empreinte chiffrée, pour qu’elle ne soit jamais recontactée.',
                'This person had opted out (STOP): the opt-out is kept for 3 years, as an encrypted fingerprint, so they are never contacted again.',
              )}
            </p>
          )}
        </dl>
      )}
    </section>
  );
}
