'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useT } from '@/lib/i18n';
import { Bouton } from '@/components/Bouton';
import { Icone } from '@/components/Icone';
import { MbaNotice } from '@/components/MbaNotice';
import type { NomIcone } from '@/lib/icones';
import { listUserFields, type UserFieldDef } from '@/lib/api';
import { champsEcrivables } from '@/lib/fields';
import {
  CHAMP_SUIVI, COMMANDES, ECHANGES, ETIQUETTES, SUIVI, casesCochees, cleDeChamp, estChampHubspot, rangerDonnees,
  type DonneesDisponibles,
} from '@/lib/partage/donnees-agent';

/**
 * CE QUE L'AGENT PEUT UTILISER D'UN CLIENT, UNE CASE PAR DONNÉE (Julien, 2026-12-22). Le même bloc dans le mode Simple et dans
 * l'onglet Outils (« Lire la fiche du contact », Modifier). 🔴 Tout ce que l'outil rend a sa case : une donnée lue que l'écran
 * tairait serait envoyée au modèle dans le dos du client.
 */
interface Case { cle: string; libelle: string; detail?: string }
interface Groupe { id: string; icone: NomIcone; titre: string; cases: Case[] }

/** La boutique branchée ; `inconnue` montre ses cases sans la nommer (l'onglet Outils ne la lit pas). */
export type BoutiqueLue = 'shopify' | 'woocommerce' | 'inconnue' | null;

export interface ChoixDonnees {
  groupes: Groupe[];
  disponibles: DonneesDisponibles;
  total: number;
  /** Les champs de l'espace n'ont pas pu être lus : aucun choix n'est proposé, on relance. */
  echec: boolean;
  relire: () => void;
}

/** Les cases de cet espace ; `null` tant que ses champs ne sont pas lus. */
export function useDonneesDisponibles(tenantId: string, boutique: BoutiqueLue, actif: boolean): ChoixDonnees | null {
  const t = useT();
  const [champs, setChamps] = useState<UserFieldDef[] | null>(null);
  const [echec, setEchec] = useState(false);
  const [essai, setEssai] = useState(0);
  useEffect(() => {
    if (!actif) return;
    let vivant = true;
    setEchec(false);
    void listUserFields(tenantId)
      .then((r) => { if (vivant) setChamps(r.fields); })
      .catch(() => { if (vivant) setEchec(true); });
    return () => { vivant = false; };
  }, [tenantId, actif, essai]);
  const relire = useCallback(() => setEssai((n) => n + 1), []);

  return useMemo(() => {
    if (champs === null) return echec ? { groupes: [], disponibles: { champs: [], hubspot: [], autres: [] }, total: 0, echec, relire } : null;
    const tous = champsEcrivables(champs, t, { avecJson: true }).filter((c) => c.key !== CHAMP_SUIVI);
    const propres = tous.filter((c) => !estChampHubspot(c.key));
    const hubspot = tous.filter((c) => estChampHubspot(c.key));
    const enCases = (liste: UserFieldDef[]): Case[] => liste.map((c) => ({ cle: cleDeChamp(c.key), libelle: c.label }));
    const suivi = boutique === 'shopify' || boutique === 'inconnue';
    const groupes: Groupe[] = [
      {
        id: 'fiche', icone: 'contact', titre: t('Sa fiche', 'Their record'),
        cases: [...enCases(propres), { cle: ETIQUETTES, libelle: t('Ses étiquettes', 'Their tags') }],
      },
      ...(hubspot.length > 0 ? [{ id: 'hubspot', icone: 'entreprise' as const, titre: t('Vos champs HubSpot', 'Your HubSpot fields'), cases: enCases(hubspot) }] : []),
      ...(boutique !== null ? [{
        id: 'boutique', icone: 'boutique' as const, titre: t('Votre boutique', 'Your store'),
        cases: [
          { cle: COMMANDES, libelle: t('Ses commandes récentes', 'Their recent orders'), detail: t('Paiement, produits et expédition des cinq dernières', 'Payment, products and shipping of the last five') },
          ...(suivi ? [{ cle: SUIVI, libelle: t('Le lien de suivi de son colis', 'Their parcel tracking link'), detail: t('« Où en est ma commande ? » : l’agent donne ce lien', '“Where is my order?”: the agent gives this link') }] : []),
        ],
      }] : []),
      {
        id: 'echanges', icone: 'message', titre: t('Ses échanges précédents', 'Their past conversations'),
        cases: [{ cle: ECHANGES, libelle: t('La dernière analyse et son résumé', 'The latest analysis and its summary'), detail: t('Ce qu’il voulait, et comment cela s’est terminé', 'What they wanted, and how it ended') }],
      },
    ];
    const disponibles: DonneesDisponibles = {
      champs: propres.map((c) => c.key), hubspot: hubspot.map((c) => c.key),
      autres: [ETIQUETTES, ...(boutique !== null ? [COMMANDES] : []), ...(suivi ? [SUIVI] : []), ECHANGES],
    };
    return { groupes, disponibles, total: groupes.reduce((n, g) => n + g.cases.length, 0), echec: false, relire };
  }, [champs, echec, boutique, relire, t]);
}

export function DonneesLues({ choix, cochees, onChange, disabled = false }: {
  choix: ChoixDonnees; cochees: ReadonlySet<string>; onChange: (cochees: Set<string>) => void; disabled?: boolean;
}) {
  const t = useT();
  const toutes = choix.groupes.flatMap((g) => g.cases.map((c) => c.cle));
  const poser = (cles: readonly string[], valeur: boolean) => {
    const suite = new Set(cochees);
    for (const c of cles) { if (valeur) suite.add(c); else suite.delete(c); }
    onChange(suite);
  };
  if (choix.echec) {
    return (
      <MbaNotice kind="error" testid="donnees-illisibles">
        {t('Les champs de vos fiches n’ont pas pu être lus.', 'Your record fields could not be read.')}{' '}
        <button type="button" className="font-medium underline" onClick={choix.relire}>{t('Réessayer', 'Try again')}</button>
      </MbaNotice>
    );
  }
  const tout = toutes.every((c) => cochees.has(c));
  return (
    <div className="flex flex-col gap-2 self-stretch" data-testid="donnees-lues">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="text-ink-700" data-testid="donnees-compte">
          {t(`${cochees.size} sur ${choix.total} cochée${cochees.size > 1 ? 's' : ''}`, `${cochees.size} of ${choix.total} ticked`)}
        </span>
        <Bouton variante="discret" taille="petite" data-testid="donnees-tout" disabled={disabled} onClick={() => poser(toutes, !tout)}>
          {tout ? t('Tout décocher', 'Untick all') : t('Tout cocher', 'Tick all')}
        </Bouton>
      </div>
      {choix.groupes.map((g) => {
        const cles = g.cases.map((c) => c.cle);
        const n = cles.filter((c) => cochees.has(c)).length;
        return (
          <fieldset key={g.id} data-testid={`donnees-groupe-${g.id}`} disabled={disabled} className="rounded-controle border border-brand-100 bg-brand-50 px-3 py-3">
            <legend className="sr-only">{g.titre}</legend>
            <div className="flex items-center gap-3">
              <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-brand-600"><Icone nom={g.icone} /></span>
              <span aria-hidden className="flex-1 text-sm font-medium text-ink-900">{g.titre}</span>
              {g.cases.length > 1 && (
                <button type="button" className="text-xs font-medium text-brand-700 hover:underline" onClick={() => poser(cles, n < cles.length)}>
                  {n < cles.length ? t('Tout cocher ici', 'Tick all here') : t('Tout décocher ici', 'Untick all here')}
                </button>
              )}
            </div>
            <div className={`mt-2 grid gap-1 sm:grid-cols-2 ${g.cases.length > 24 ? 'max-h-72 overflow-y-auto' : ''}`}>
              {g.cases.map((c) => (
                <label key={c.cle} className="flex min-h-9 cursor-pointer items-start gap-2 rounded-controle bg-white px-3 py-2 text-sm">
                  <input type="checkbox" data-testid={`donnee-${c.cle}`} className="mt-0.5 h-4 w-4 shrink-0" checked={cochees.has(c.cle)} onChange={(e) => poser([c.cle], e.target.checked)} />
                  <span className="min-w-0">
                    <span className="block break-words text-ink-900">{c.libelle}</span>
                    {c.detail && <span className="block text-xs text-ink-500">{c.detail}</span>}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}

/** Le choix rouvert dans l'onglet Outils, enregistré d'un seul geste. */
export function ReglageDonneesLues({ tenantId, lues, busy, onSave }: {
  tenantId: string; lues: readonly string[]; busy: boolean; onSave: (lues: string[]) => void;
}) {
  const t = useT();
  const choix = useDonneesDisponibles(tenantId, 'inconnue', true);
  const [cochees, setCochees] = useState<Set<string> | null>(null);
  const enregistre = JSON.stringify(lues);
  useEffect(() => {
    if (choix !== null && !choix.echec) setCochees(casesCochees(JSON.parse(enregistre) as string[], choix.disponibles));
  }, [choix, enregistre]);
  if (choix === null || (cochees === null && !choix.echec)) return null;
  const actuelles = cochees ?? new Set<string>();
  const change = !choix.echec && JSON.stringify(rangerDonnees(actuelles, choix.disponibles))
    !== JSON.stringify(rangerDonnees(casesCochees(lues, choix.disponibles), choix.disponibles));
  return (
    <div className="flex flex-col gap-2" data-testid="outil-donnees-lues">
      <div>
        <p className="text-sm font-medium text-ink-900">{t('Ce que l’agent peut lire de ce client', 'What the agent can read about this customer')}</p>
        <p className="mt-1 text-xs leading-relaxed text-ink-500">
          {t(
            'Une donnée décochée n’est jamais transmise à l’agent. Si « Quand l’appeler » cite une donnée que vous retirez, corrigez-le aussi.',
            'An unticked item is never passed to the agent. If “When to call it” mentions an item you remove, fix it too.',
          )}
        </p>
      </div>
      <DonneesLues choix={choix} cochees={actuelles} onChange={setCochees} disabled={busy} />
      {!choix.echec && actuelles.size === 0 && (
        <p className="text-xs text-alerte-800" data-testid="donnees-aucune">
          {t('Pour que l’agent ne lise rien de la fiche, désactivez cet outil.', 'To have the agent read nothing from the record, deactivate this tool.')}
        </p>
      )}
      {change && actuelles.size > 0 && (
        <Bouton className="self-start" data-testid="donnees-enregistrer" disabled={busy} onClick={() => onSave(rangerDonnees(actuelles, choix.disponibles))}>
          {t('Enregistrer ce choix', 'Save this choice')}
        </Bouton>
      )}
    </div>
  );
}
