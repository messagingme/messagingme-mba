'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { useT, useLocale } from '@/lib/i18n';
import { getSettings, setTimezone as apiSetTimezone, agentsPeuventPrendre as apiAgentsPeuventPrendre, setAgentsPeuventPrendre as apiSetAgentsPeuventPrendre, type BusinessHours } from '@/lib/api';
import { TIMEZONES, timezoneLabel, DEFAULT_TIMEZONE } from '@/lib/timezones';
import { inputClsAuto } from '@/lib/ui';
import { BlockedContacts } from '@/components/BlockedContacts';
import { Toggle } from '@/components/Toggle';
import { RemplacementContacts } from '@/components/RemplacementContacts';
import { ContactsInactifs } from '@/components/ContactsInactifs';
import { ReglesAffectation } from '@/components/ReglesAffectation';
import { IntroPage, TitrePage } from '@/components/TitrePage';
import { Squelette } from '@/components/Squelette';
import { HorairesEditeur } from '@/components/HorairesEditeur';
import { TESTID_CSM } from '@/lib/partage/cibles-console';

/**
 * 🔴 DEUX PAGES SOUS LA MÊME ADRESSE, SELON LE RÔLE (2026-09-19). Paramètres était réservé aux admins ; il
 * s'ouvre aux MANAGERS pour UN réglage, « les agents peuvent prendre une conversation du pot commun », que
 * Julien a voulu à leur main. Un manager ne voit QUE cette section : lui montrer le fuseau ou les prix pour
 * les lui refuser ensuite serait promettre une porte fermée. Le serveur tient la même frontière de son côté.
 */
export default function ParametresPage() {
  return (
    <AppShell active="parametres">
      {(session) => (session.role === 'admin'
        ? <Parametres tenantId={session.tenantId} />
        : <ParametresEncadrement tenantId={session.tenantId} />)}
    </AppShell>
  );
}

/** Ce qu'un MANAGER voit de Paramètres : la seule section qu'il peut régler. */
function ParametresEncadrement({ tenantId }: { tenantId: string }) {
  const t = useT();
  return (
    <div className="mx-auto max-w-formulaire space-y-6">
      <header className="space-y-1">
        <span className="text-xs font-medium text-ink-500">{t('Paramètres', 'Settings')}</span>
        <TitrePage>{t('Votre équipe', 'Your team')}</TitrePage>
      </header>
      <SectionPriseAgents tenantId={tenantId} />
    </div>
  );
}

/**
 * LES AGENTS PEUVENT-ILS PRENDRE UNE CONVERSATION DU POT COMMUN ? (migration 0160)
 *
 * 🔴 PRENDRE, JAMAIS RÉAFFECTER (arbitrage de Julien du 2026-09-19) : activé, un agent voit « Je m'en occupe »
 * sur une conversation que personne n'a, et peut se l'affecter. Il ne peut ni la passer à un collègue ni la
 * rendre ensuite ; la distribution reste le geste de l'encadrement. Le texte le DIT, parce que « prendre »
 * se confond facilement avec « réaffecter ».
 *
 * ⚠️ OPTIMISTE, comme la relance automatique : on bascule tout de suite, et on revient en arrière si le
 * serveur refuse. `null` tant que la valeur n'est pas lue : un interrupteur affiché « coupé » avant la
 * lecture ferait croire à un réglage qui n'existe pas encore.
 */
function SectionPriseAgents({ tenantId }: { tenantId: string }) {
  const t = useT();
  const [actif, setActif] = useState<boolean | null>(null);
  const [statut, setStatut] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  useEffect(() => {
    let vivant = true;
    apiAgentsPeuventPrendre(tenantId)
      .then((r) => { if (vivant) setActif(r.actif === true); })
      .catch(() => { if (vivant) setStatut('error'); });
    return () => { vivant = false; };
  }, [tenantId]);

  const basculer = useCallback(() => {
    if (actif === null) return;
    const suivant = !actif;
    setActif(suivant);
    setStatut('saving');
    apiSetAgentsPeuventPrendre(tenantId, suivant)
      .then(() => setStatut('saved'))
      .catch(() => { setActif(!suivant); setStatut('error'); });
  }, [actif, tenantId]);

  const libelle = statut === 'saving' ? t('enregistrement…', 'saving…') : statut === 'saved' ? t('enregistré', 'saved') : statut === 'error' ? t('erreur', 'error') : '';

  return (
    <section className="rounded-carte border border-ink-200 bg-white p-5" data-testid={TESTID_CSM.reglagePrise}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-ink-900">{t('Les agents peuvent prendre une conversation non affectée', 'Agents can take an unassigned conversation')}</h3>
          <p className="mt-1 text-sm text-ink-500">
            {t(
              'Un agent voit alors « Je m’en occupe » sur une conversation sans responsable, ou laissée à l’un de ses groupes. Prendre n’est pas réaffecter : la passer ensuite à un collègue reste le geste des managers et des admins, sauf si un admin l’ouvre aux agents.',
              'An agent then sees “I’ll take it” on an unowned conversation, or one left to one of their groups. Taking is not reassigning: handing it to a colleague afterwards stays with managers and admins, unless an admin opens it to agents.',
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className={`text-xs ${statut === 'error' ? 'text-danger' : 'text-ink-500'}`}>{libelle}</span>
          {actif !== null && (
            <Toggle
              testid="param-prise-agents-toggle"
              checked={actif}
              onChange={basculer}
              disabled={statut === 'saving'}
              title={t('Autoriser les agents à prendre une conversation non affectée', 'Allow agents to take an unassigned conversation')}
            />
          )}
        </div>
      </div>
    </section>
  );
}


/**
 * Une ancre d'avant le 2026-10-26 (`/parametres#integration-shopify`, dans des e-mails déjà partis, la page d'aide publique, des
 * favoris) : la carte vit désormais dans Tools > Intégrations, sous la même ancre. Le fragment n'arrive jamais au serveur,
 * d'où ce renvoi dans la page plutôt qu'une redirection de `next.config.mjs`.
 */
function RenvoiIntegrations() {
  const router = useRouter();
  useEffect(() => {
    const ancre = window.location.hash;
    if (ancre.startsWith('#integration-')) router.replace(`/integrations${ancre}`);
  }, [router]);
  return null;
}

function Parametres({ tenantId }: { tenantId: string }) {
  const t = useT();
  const { locale } = useLocale();
  const [timezone, setTz] = useState(DEFAULT_TIMEZONE);
  const [heures, setHeures] = useState<BusinessHours | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [tzStatus, setTzStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  // 🔴 Lecture ratée = aucun éditeur : il montrerait les défauts (7 jours fermés), et l'enregistrement automatique
  // écraserait les vrais réglages à la première frappe.
  const [lectureRatee, setLectureRatee] = useState(false);

  useEffect(() => {
    let alive = true;
    getSettings(tenantId)
      .then((s) => {
        if (!alive) return;
        setTz(s.timezone ?? DEFAULT_TIMEZONE);
        setHeures(s.businessHours);
      })
      .catch(() => { if (alive) setLectureRatee(true); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [tenantId]);

  const onTimezone = useCallback((iana: string) => {
    setTz(iana);
    setTzStatus('saving');
    apiSetTimezone(tenantId, iana).then(() => setTzStatus('saved')).catch(() => setTzStatus('error'));
  }, [tenantId]);


  const cardCls = 'rounded-carte border border-ink-200 bg-white p-5';
  const kicker = 'text-xs font-medium text-ink-500';

  const statusText = (s: typeof tzStatus) =>
    s === 'saving' ? t('enregistrement…', 'saving…') : s === 'saved' ? t('enregistré', 'saved') : s === 'error' ? t('erreur', 'error') : '';

  return (
    <div className="mx-auto max-w-formulaire space-y-6">
      <RenvoiIntegrations />
      <header className="space-y-1">
        <span className={kicker}>{t('Paramètres', 'Settings')}</span>
        <TitrePage>{t('Fuseau & heures d’ouverture', 'Time zone & business hours')}</TitrePage>
        <IntroPage>{t('Base des conditions temporelles de vos scénarios (maintenant, jour de semaine, heures d’ouverture).', 'The basis for the time conditions in your scenarios (now, weekday, business hours).')}</IntroPage>
      </header>

      {loading ? (
        <Squelette forme="carte" />
      ) : (
        <>
          {lectureRatee ? (
            <p className={`${cardCls} text-sm text-danger`} data-testid="param-lecture-ratee">
              {t('Impossible de lire le fuseau et les heures d’ouverture : rechargez la page. Ils restent masqués d’ici là, pour qu’aucune valeur par défaut n’écrase vos réglages.', 'Could not read the time zone and business hours: reload the page. They stay hidden until then, so no default value overwrites your settings.')}
            </p>
          ) : (<>
          {/* Fuseau horaire */}
          <section className={cardCls}>
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-ink-900">{t('Fuseau horaire', 'Time zone')}</h3>
                <p className="text-xs text-ink-500">{t('Toutes les conditions de temps sont évaluées dans ce fuseau.', 'All time conditions are evaluated in this zone.')}</p>
              </div>
              <span className={`text-xs ${tzStatus === 'error' ? 'text-danger' : 'text-ink-500'}`}>{statusText(tzStatus)}</span>
            </div>
            <select data-testid="param-timezone" value={timezone} onChange={(e) => onTimezone(e.target.value)} className={`${inputClsAuto} w-full bg-white sm:w-96`}>
              {TIMEZONES.map((o) => <option key={o.iana} value={o.iana}>{timezoneLabel(o, locale)}</option>)}
            </select>
          </section>

          {/* Heures d'ouverture : le même éditeur que le mode Simple de l'agent IA (2026-12-21). */}
          <HorairesEditeur tenantId={tenantId} initial={heures} />
          </>)}

          {/* ⚠️ « Relancer automatiquement les échecs » N'EST PLUS ICI (lot 3 de la liste du 2026-09-23, migration
              0165) : la relance obéit à la case « Réessayer les envois qui échouent » de chaque campagne. */}

          {/* La prise d'une conversation par un agent : la même section que celle du manager. */}
          <SectionPriseAgents tenantId={tenantId} />

          {/* Les deux règles de réaffectation, avec les groupes : Business et Entreprise (lot 3 des groupes). */}
          <ReglesAffectation tenantId={tenantId} />

          {/* L'espace plein, en Business et en Entreprise : le plus ancien laisse sa place (lot 2 du 2026-11-24). */}
          <RemplacementContacts tenantId={tenantId} />

          {/* Les contacts sans message depuis X jours, en Business et en Entreprise (2026-12-07). */}
          <ContactsInactifs tenantId={tenantId} />

          {/* « VOS PRIX » A QUITTE CET ECRAN LE 2026-09-23 (lot 8, migration 0168). Il y a desormais UNE
              grille pour tous les espaces, reglee dans /ops : le client ne fixe plus, et ne voit plus, ce
              qu on lui facture, alors que cette section vivait derriere un JWT qu il possede. Les six
              champs n ont pas ete reecrits, ils vivent dans `web/components/GrillePrixChamps.tsx`. */}

          {/* LES INTÉGRATIONS SONT PARTIES DANS TOOLS > INTÉGRATIONS LE 2026-10-26 (demande de Julien) : Batch, HubSpot,
              Salesforce et Shopify. Une ligne le dit ici, pour qui les cherche encore à leur ancienne place, et une
              ancienne ancre (`/parametres#integration-…`) y renvoie (`RenvoiIntegrations`). */}
          <p className={`${cardCls} text-sm text-ink-500`} data-testid="param-integrations-deplacees">
            {t('Batch, HubSpot, Salesforce et Shopify se règlent désormais dans ', 'Batch, HubSpot, Salesforce and Shopify are now set in ')}
            <Link href="/integrations" className="font-medium text-brand-600 hover:underline">{t('Tools > Intégrations', 'Tools > Integrations')}</Link>.
          </p>

          {/* Contacts bloqués : SEULE porte de sortie d'un blocage. Un contact bloqué n'apparaît nulle part
              ailleurs, donc sans cet écran il serait introuvable. La section se masque quand la liste est vide. */}
          <BlockedContacts tenantId={tenantId} />

          {/*
            ⚠️ LES DEUX JOURNAUX SONT PARTIS DANS « SÉCURITÉ » LE 2026-09-13, ensemble parce qu'ils étaient
            déjà ensemble, et parce qu'on ne les consulte pas pour la même raison qu'on vient ici : ils
            servent à RENDRE DES COMPTES, pas à régler l'espace. Aucune adresse n'a changé, `/parametres`
            existe à l'identique.
          */}
        </>
      )}
    </div>
  );
}

