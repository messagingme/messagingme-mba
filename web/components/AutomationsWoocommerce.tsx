'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, Fragment } from 'react';
import { useLocale, useT } from '@/lib/i18n';
import { cardCls } from '@/lib/ui';
import { formatDate } from '@/lib/day';
import { Bouton } from '@/components/Bouton';
import { Toggle } from '@/components/Toggle';
import { CaseAttestationShopify } from '@/components/ShopifyBrancher';
import { Squelette } from '@/components/Squelette';
import { TemplateBodyText } from '@/components/WhatsAppPreview';
import { ScenarioDeLAutomation } from '@/components/ScenarioOuvert';
import { LibelleDAccordeon } from '@/components/AccordeonDeLigne';
import { routeInconnue } from '@/lib/canaux-services';
import { clicSurPlace } from '@/lib/ouvrir-sur-place';
import { TESTID_CSM } from '@/lib/partage/cibles-console';
import { attesterWoo, lireWoo, reglerLigneWoo, type EtatWooVue, type LigneWooVue } from '@/lib/api-woocommerce';
import { etatDeLAutomation, type EtatAutomation } from '@/lib/shopify-lignes';
import { AUTOMATIONS_WOO, LIBELLES_AUTOMATIONS_WOO, type AutomationWoo } from '@/lib/partage/woocommerce-messages';

/**
 * LES AUTOMATIONS WOOCOMMERCE (intégration WooCommerce, lot 2), le corps de Scénario > Automation > WooCommerce : une ligne
 * par message de commande, son interrupteur, son état chez Meta, son aperçu au survol, et son scénario, où se règle le
 * message (le premier bloc, verrouillé). Le schéma d'`AutomationsShopify`, sans panier, sans agent IA ni pause.
 *
 * L'attestation du consentement des clients en tête : sans elle, le serveur refuse tout allumage (409, dit sur la ligne),
 * et la retirer éteint les deux messages, d'où la confirmation. Les deux messages standard sont proposés à Meta dès
 * qu'elle est cochée.
 */
const ETATS: Record<EtatAutomation, readonly [string, string]> = {
  a_creer: ['pas encore créée', 'not created yet'],
  eteinte: ['éteinte', 'off'],
  prete: ['prête : allumez-la pour l’envoyer', 'ready: turn it on to send it'],
  eteinte_en_validation: ['éteinte, message en validation chez Meta', 'off, message under review at Meta'],
  a_completer: ['à compléter : choisissez son message dans le scénario', 'to complete: choose its message in the scenario'],
  en_validation: ['en validation chez Meta', 'awaiting Meta’s approval'],
  refuse: ['message refusé ou bloqué par Meta : changez-le dans le scénario', 'message refused or blocked by Meta: change it in the scenario'],
  active: ['active', 'active'],
  active_nouvelle_version: ['active, nouvelle version en validation chez Meta', 'active, new version awaiting Meta’s approval'],
  meta_non_lu: ['allumée, l’état de son message chez Meta n’a pas pu être lu', 'on, its message status at Meta could not be read'],
};
const ETATS_EN_SERVICE: readonly EtatAutomation[] = ['active', 'active_nouvelle_version'];

export function AutomationsWoocommerce({ tenantId }: { tenantId: string }) {
  const t = useT();
  const { locale } = useLocale();
  const [vue, setVue] = useState<EtatWooVue | 'lecture' | 'panne'>('lecture');
  const [enCours, setEnCours] = useState<AutomationWoo | 'attestation' | null>(null);
  const [erreur, setErreur] = useState<{ ou: AutomationWoo | 'attestation'; texte: string } | null>(null);
  const [retrait, setRetrait] = useState(false);
  const [ouvert, setOuvert] = useState<string | null>(null);

  const recharger = useCallback(() => lireWoo(tenantId).then(setVue).catch(() => setVue('panne')), [tenantId]);
  useEffect(() => { void recharger(); }, [recharger]);

  if (vue === 'lecture') return <Squelette forme="lignes" />;
  if (vue === 'panne') {
    return (
      <p className="rounded-controle bg-danger-50 px-3 py-2 text-sm text-danger-700" data-testid="automations-woocommerce-panne">
        {t('Vos automations WooCommerce n’ont pas pu être lues. Réessayez dans un instant.', 'Your WooCommerce automations could not be read. Try again shortly.')}
      </p>
    );
  }
  const b = vue.boutique;
  if (b === null || b.etat === 'coupee') {
    return (
      <section className={cardCls} data-testid="automations-woocommerce-sans-boutique">
        <p className="text-sm text-ink-900">
          {t('Aucune boutique WooCommerce n’est branchée à votre espace. Branchez-la dans ', 'No WooCommerce store is connected to your workspace. Connect it in ')}
          <Link href="/integrations#integration-woocommerce" className="text-brand-600 hover:underline">{t('Tools > Intégrations', 'Tools > Integrations')}</Link>
          {t(' : ses deux messages de commande s’allument ensuite ici.', ': its two order messages are then switched on here.')}
        </p>
      </section>
    );
  }

  const message = (err: unknown, defaut: string): string => (routeInconnue(err)
    ? t('La console est plus récente que l’API : réessayez dans quelques minutes.', 'The console is newer than the API: try again in a few minutes.')
    : err instanceof Error ? err.message : defaut);

  const regler = async (e: AutomationWoo, actif: boolean): Promise<void> => {
    setEnCours(e);
    setErreur(null);
    try {
      await reglerLigneWoo(tenantId, e, actif);
      await recharger();
    } catch (err: unknown) {
      setErreur({ ou: e, texte: message(err, t('Réglage impossible', 'Unable to save')) });
    } finally {
      setEnCours(null);
    }
  };

  const attester = async (coche: boolean): Promise<void> => {
    setRetrait(false);
    setEnCours('attestation');
    setErreur(null);
    try {
      // Cochée, les deux messages standard partent chez Meta ; retirée, les messages s'éteignent : la vue se relit.
      await attesterWoo(tenantId, coche, locale === 'en' ? 'en' : 'fr');
      await recharger();
    } catch (err: unknown) {
      setErreur({ ou: 'attestation', texte: message(err, t('Enregistrement impossible', 'Unable to save')) });
    } finally {
      setEnCours(null);
    }
  };

  // L'attestation vaut pour CETTE boutique : celle d'une autre adresse (l'espace a changé de boutique) est à redonner.
  const attestee = vue.attestation?.coche === true && (vue.attestation.adresse === null || vue.attestation.adresse === b.adresse);
  const fermerScenario = (): void => { setOuvert(null); void recharger(); };
  /** Le lien d'une ligne ouvre son scénario, et le referme s'il est déjà ouvert. */
  const basculerScenario = (workflowId: string): void => { if (ouvert === workflowId) fermerScenario(); else setOuvert(workflowId); };
  const scenarioOuvert = ouvert === null ? null
    : <ScenarioDeLAutomation key={ouvert} tenantId={tenantId} workflowId={ouvert} onFermer={fermerScenario} />;
  const ligneOuverte = vue.lignes.some((x) => x.workflowId === ouvert);

  return (
    <section className={cardCls} data-testid="automations-woocommerce">
      <p className="mb-3 text-sm text-ink-500" data-testid="automations-woocommerce-boutique">{b.nom ?? b.adresse}</p>
      <div className={`mb-3 rounded-controle border px-3 py-2 ${attestee ? 'border-ink-200' : 'border-brand-200 bg-brand-50'}`} data-testid={TESTID_CSM.wooAttestation}>
        <CaseAttestationShopify
          coche={attestee} disabled={enCours !== null || retrait} testid="automations-woocommerce-attestation-case"
          onChange={(c) => { if (c) void attester(true); else setRetrait(true); }}
        />
        {attestee && vue.attestation?.le ? (
          <p className="mt-1 pl-6 text-xs text-ink-500">
            {t('Attestée le ', 'Confirmed on ')}{formatDate(vue.attestation.le, locale, { day: 'numeric', month: 'long', year: 'numeric' })}
            {vue.attestation.email ? t(` par ${vue.attestation.email}`, ` by ${vue.attestation.email}`) : ''}
          </p>
        ) : (
          <p className="mt-1 pl-6 text-xs text-ink-500">
            {t('Cochez-la : vos deux messages standard partent en validation chez Meta, puis s’allument ici.', 'Tick it: your two standard messages go to Meta for review, then can be turned on here.')}
          </p>
        )}
        {retrait && (
          <span role="group" data-testid="confirmation-en-ligne" className="mt-2 flex flex-wrap items-center gap-1.5 pl-6">
            <span className="text-xs text-ink-900">{t('Retirer l’attestation éteint vos deux messages.', 'Withdrawing the confirmation turns your two messages off.')}</span>
            <Bouton type="button" taille="petite" data-testid="confirmation-oui" onClick={() => void attester(false)}>{t('Confirmer', 'Confirm')}</Bouton>
            <Bouton type="button" variante="secondaire" taille="petite" data-testid="confirmation-non" onClick={() => setRetrait(false)}>{t('Annuler', 'Cancel')}</Bouton>
          </span>
        )}
        {erreur?.ou === 'attestation' && <p className="mt-1 pl-6 text-sm text-danger" data-testid="automations-woocommerce-attestation-erreur">{erreur.texte}</p>}
      </div>
      <div className="space-y-3">
        <ul className="divide-y divide-ink-100 rounded-controle border border-ink-200">
          {AUTOMATIONS_WOO.map((e) => {
            const l: LigneWooVue | undefined = vue.lignes.find((x) => x.evenement === e);
            const etat = etatDeLAutomation(l);
            const allumee = l?.actif === true;
            const nom = t(...LIBELLES_AUTOMATIONS_WOO[e]);
            return (
              <Fragment key={e}>
              <li className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm" data-testid={TESTID_CSM.wooAutomation(e)}>
                <Toggle checked={allumee} onChange={() => void regler(e, !allumee)} disabled={enCours !== null} libelle={nom} testid={`automations-woocommerce-interrupteur-${e}`} />
                {l === undefined ? (
                  <>
                    <span className="font-medium text-ink-900">{nom}</span>
                    <span className="text-ink-500" data-testid={`automations-woocommerce-etat-${e}`}>{t(...ETATS[etat])}</span>
                  </>
                ) : (
                  <span className="group relative flex flex-wrap items-center">
                    <Link
                      href={`/workflows?open=${encodeURIComponent(l.workflowId)}`} className="flex flex-wrap items-center gap-3 rounded-controle"
                      onClick={(ev) => { if (clicSurPlace(ev)) basculerScenario(l.workflowId); }} data-testid={`automations-woocommerce-ligne-${e}`}
                      {...(l.apercu ? { 'aria-describedby': `automations-woocommerce-apercu-${e}` } : {})}
                    >
                      <span className="font-medium text-ink-900 group-hover:underline">{nom}</span>
                      <span className={ETATS_EN_SERVICE.includes(etat) ? 'text-succes-700' : 'text-ink-500'} data-testid={`automations-woocommerce-etat-${e}`}>
                        {t(...ETATS[etat])}
                      </span>
                    </Link>
                    {l.apercu && (
                      <span
                        id={`automations-woocommerce-apercu-${e}`} role="tooltip" data-testid={`automations-woocommerce-apercu-${e}`}
                        className="pointer-events-none invisible absolute left-0 top-full z-20 mt-1 w-72 max-w-[80vw] rounded-carte border border-ink-200 bg-[#efeae2] p-3 opacity-0 shadow-mm-md transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100"
                      >
                        <span className="block rounded-controle rounded-tl-none bg-white px-2.5 py-1.5 shadow-sm">
                          <span className="block whitespace-pre-wrap break-words text-[13px] leading-snug text-ink-900">
                            <TemplateBodyText body={l.apercu.corps} examples={l.apercu.exemples} />
                          </span>
                        </span>
                        {l.apercu.enValidation && <span className="mt-2 block text-xs text-ink-500">{t('En validation chez Meta', 'Under review at Meta')}</span>}
                      </span>
                    )}
                  </span>
                )}
                {l !== undefined && (
                  <Link
                    href={`/workflows?open=${encodeURIComponent(l.workflowId)}`} className="ml-auto text-brand-600 hover:underline"
                    onClick={(ev) => { if (clicSurPlace(ev)) basculerScenario(l.workflowId); }} data-testid={`automations-woocommerce-ouvrir-${e}`}
                    aria-expanded={ouvert === l.workflowId}
                  >
                    <LibelleDAccordeon ouvert={ouvert === l.workflowId} ouvrir={t('Ouvrir le scénario', 'Open the scenario')} fermer={t('Fermer le scénario', 'Close the scenario')} />
                  </Link>
                )}
                {erreur?.ou === e && <p className="basis-full text-sm text-danger" data-testid="automations-woocommerce-erreur">{erreur.texte}</p>}
              </li>
              {/* L'accordéon : le scénario de la ligne, juste sous elle (2026-12-31). */}
              {l !== undefined && ouvert === l.workflowId && <li className="p-2" data-testid={`automations-woocommerce-accordeon-${e}`}>{scenarioOuvert}</li>}
              </Fragment>
            );
          })}
        </ul>
        {/* Le repli : un scénario ouvert dont la ligne n'est pas (encore) dans la liste se montre quand même. */}
        {scenarioOuvert !== null && !ligneOuverte && <div className="mt-4">{scenarioOuvert}</div>}
      </div>
    </section>
  );
}
