'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AccountMenu } from '@/components/AccountMenu';
import { BandeauSessionExpiree } from '@/components/BandeauSessionExpiree';
import { CsmOuvrable } from '@/components/DemanderAuCsm';
import { LocaleToggle } from '@/components/LocaleToggle';
import { Logo, LogoComplet } from '@/components/Logo';
import { MenuAide } from '@/components/MenuAide';
import { PanneauCsm } from '@/components/PanneauCsm';
import { ContenuGarde } from './GardeDeRendu';
import { ecrirePreferencesEmails } from '@/lib/api';
import { revenueALAgence } from '@/lib/espace-agence';
import { connexionPuisIci } from '@/lib/lien-espace';
import { useT } from '@/lib/i18n';
import { useChezNous } from '@/lib/marque-contexte';
import { clearSession, getSession, type Session } from '@/lib/session';
import { useOffre } from '@/lib/use-offre';
import { usePanneauCsm } from '@/lib/use-panneau-csm';

export type OngletAgence = 'clients' | 'marque' | 'facturation' | 'equipe';
/** Le nom du produit ne se traduit pas. */
const SUITE_DU_NOM = 'for Agencies';

/**
 * LA COQUILLE D'UNE AGENCE (demande de Julien, 2026-12-24) : piloter ses clients, et rien d'autre. Quatre onglets, aucune barre
 * latérale, ni bulle d'aide, ni guide : ceux-là servent un marchand, dans SA console (`AppShell`). Une agence en règle a son CSM
 * (2026-12-30) : ses clients et son compte, jamais un réglage chez un client. Un espace qui n'est pas encore une agence y lit son offre sans onglet. ⚠️ Un confort : la barrière est au serveur, route par route.
 */
export function CoquilleAgence({ onglet, children }: { onglet: OngletAgence | 'aucun'; children: (session: Session) => ReactNode }) {
  const t = useT();
  const router = useRouter();
  const chezNous = useChezNous();
  const [session, setSession] = useState<Session | null>(null);
  useEffect(() => {
    const s = getSession();
    if (!s) router.replace(connexionPuisIci());
    else if (s.role !== 'admin') router.replace('/inbox');
    else { revenueALAgence(); setSession(s); }
  }, [router]);
  const vue = useOffre(session?.tenantId ?? null);
  const csm = usePanneauCsm(session?.tenantId ?? null);
  if (!session) return null;

  const agence = vue?.agence?.role === 'agence';
  // Suspendue, elle lit ses clients et règle sa facture, le reste est fermé.
  const ouverte = vue?.agence?.role === 'agence' && !vue.agence.suspendue;
  const onglets: Array<{ cle: OngletAgence; href: string; nom: string }> = !agence ? [] : [
    { cle: 'clients', href: '/clients', nom: t('Clients', 'Clients') },
    ...(ouverte ? [{ cle: 'marque' as const, href: '/clients/marque', nom: t('Ma marque', 'My brand') }] : []),
    { cle: 'facturation', href: '/agence', nom: t('Facturation', 'Billing') },
    ...(ouverte ? [{ cle: 'equipe' as const, href: '/admin', nom: t('Équipe', 'Team') }] : []),
  ];
  const panneau = ouverte && csm.ouvert;
  const sortir = (): void => { clearSession(); router.replace('/login'); };

  return (
    <div className="flex min-h-screen flex-col bg-surface-subtle" data-testid="coquille-agence">
      {/* Au-dessus de la feuille du panneau, comme l'entête de la console : ses menus restent lisibles. */}
      <header className={`sticky top-0 ${panneau ? 'z-[41]' : 'z-30'} border-b border-ink-200 bg-white`}>
        <div className="mx-auto flex w-full max-w-liste flex-wrap items-center gap-x-6 px-4 sm:px-6">
          <Link href={agence ? '/clients' : '/accueil'} className="flex h-14 items-center gap-2" title={t('Accueil', 'Home')}>
            <Logo className="h-5 w-auto shrink-0 sm:hidden" />
            <LogoComplet className="hidden h-5 w-auto shrink-0 sm:block" nomCls="hidden sm:block" />
            {chezNous && <span className="whitespace-nowrap text-sm font-medium text-ink-500">{SUITE_DU_NOM}</span>}
          </Link>
          {onglets.length > 0 && (
            // Au téléphone, les onglets passent sous le nom, sur leur propre ligne.
            <nav aria-label={t('Sections', 'Sections')} data-testid="onglets-agence" className="order-last flex w-full gap-1 overflow-x-auto pb-2 lg:order-none lg:w-auto lg:pb-0">
              {onglets.map((o) => (
                <Link key={o.cle} href={o.href} data-testid={`onglet-agence-${o.cle}`} aria-current={o.cle === onglet ? 'page' : undefined}
                  className={`whitespace-nowrap rounded-controle px-3 py-1.5 text-sm font-medium transition-colors duration-150 ${
                    o.cle === onglet ? 'bg-brand-50 text-brand-700' : 'text-ink-500 hover:bg-ink-100 hover:text-ink-900'}`}>
                  {o.nom}
                </Link>
              ))}
            </nav>
          )}
          <div className="ml-auto flex h-14 items-center gap-1">
            <MenuAide ecran="clients" csm={ouverte ? csm.ouvert : null} onCsm={() => csm.basculer(!csm.ouvert)} onQuestion={null} />
            <LocaleToggle onChoisir={(l) => { void ecrirePreferencesEmails(session.tenantId, { langue: l }).catch(() => {}); }} />
            <AccountMenu session={session} onLogout={sortir} agence={agence} />
          </div>
        </div>
      </header>
      <div className="flex flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <BandeauSessionExpiree espace={session.tenantId} />
          <main key={csm.version} className="mx-auto w-full max-w-liste flex-1 px-4 py-8 sm:px-6">
            <CsmOuvrable.Provider value={ouverte}><ContenuGarde session={session} rendre={children} /></CsmOuvrable.Provider>
          </main>
        </div>
        {/* Les largeurs de la console (`AppShell`) ; sous 1024 px, l'entête a sa seconde ligne d'onglets, d'où `top-24`. */}
        {panneau && (
          <aside data-testid="colonne-csm"
            className="fixed bottom-0 right-0 top-24 z-40 w-full border-l border-ink-200 bg-white shadow-mm-lg lg:top-14 lg:w-96 xl:sticky xl:bottom-auto xl:right-auto xl:z-auto xl:h-[calc(100vh-3.5rem)] xl:shrink-0 xl:self-start xl:shadow-none lg:[body[data-fenetre-du-csm]_&]:z-[65]">
            <PanneauCsm agence tenantId={session.tenantId} ecranCle={`agence-${onglet}`} amorce={csm.amorce} onFermer={() => csm.basculer(false)} />
          </aside>
        )}
      </div>
    </div>
  );
}
