'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { Session } from '@/lib/session';
import { basculerVers } from '@/lib/basculer';
import { ouvrirMonWhatsApp } from '@/lib/espace-agence';
import { getMe, getEspaces, type EspaceDuCompte } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useFermerDehors } from '@/lib/use-fermer-dehors';
import { Icone } from '@/components/Icone';
import { useOffre } from '@/lib/use-offre';
import { agenceDuMarchand, nomDeLOffre } from '@/lib/offre';
import { portailPro } from '@/lib/api/offre';
import { ApiError } from '@/lib/http';
import { BoutonCopier } from '@/components/doc-api/elements';

/** Initiales pour la pastille (nom si dispo, sinon partie locale de l'email). */
function initials(email: string): string {
  const local = email.split('@')[0] ?? email;
  const parts = local.split(/[._-]+/).filter(Boolean);
  const s = parts.length >= 2 ? parts[0]![0]! + parts[1]![0]! : local.slice(0, 2);
  return s.toUpperCase();
}

/** Le libellé d'un rôle, court (« Admin ») pour laisser la place au nom de l'espace. Un manager n'est pas un agent : il affecte les conversations et lit la conformité. */
function libelleRole(role: string, t: (fr: string, en: string) => string): string {
  if (role === 'admin') return t('Admin', 'Admin');
  if (role === 'manager') return t('Manager', 'Manager');
  if (role === 'agent') return t('Agent', 'Agent');
  return role;
}

/**
 * Menu « Compte » en dropdown, à droite du header. Clic-dehors + Échap pour fermer. Items rôle-aware :
 * admin -> Compte (gestion équipe), Abonnement (l'offre de l'espace, vers la page Offre) et Billing (le portail de
 * Stripe, pour les factures), Déconnexion ; agent -> Déconnexion seule. Pour tous, « Changer d'espace » juste au-dessus de Déconnexion quand l'adresse en ouvre
 * plusieurs, et le nom de l'espace actuel en tête. Tailwind pur, aucune dépendance.
 * `agence` : dans la coquille d'une agence, l'équipe et les factures sont des onglets ; le menu ouvre son propre WhatsApp et le support.
 */
export function AccountMenu({ session, onLogout, agence = false }: { session: Session; onLogout: () => void; agence?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const isAdmin = session.role === 'admin';
  const t = useT();
  /**
   * L'adresse ouvre-t-elle l'exploitation ? Demandé au serveur (`/me`) à la première ouverture du menu, jamais
   * deviné ici. Un confort d'accès : `/ops` a sa propre garde, et ce lien n'ouvre rien à lui seul.
   */
  const [exploitation, setExploitation] = useState(false);
  /**
   * Les espaces de l'adresse (RC3), lus à la première ouverture comme `/me`, jamais à chaque page. `[]` tant qu'ils ne
   * sont pas lus, et pour toujours si la lecture échoue (API d'avant la route) : l'entrée n'apparaît simplement pas.
   */
  const [espaces, setEspaces] = useState<EspaceDuCompte[]>([]);
  const [bascule, setBascule] = useState<string | null>(null);
  const [erreurBascule, setErreurBascule] = useState<string | null>(null);
  const demande = useRef(false);
  /**
   * L'offre de l'espace (Free, Pro, Business ou Entreprise), affichée à côté de « Abonnement » (demande de Julien du 2026-10-13).
   * La même lecture que la barre (`useOffre`, une par minute au plus) : ouvrir le menu ne coûte aucun appel de plus.
   * Admins seuls, comme l'entrée. Inconnue (API plus ancienne, panne) : l'entrée reste, sans nom d'offre.
   */
  const vueOffre = useOffre(isAdmin ? session.tenantId : null);
  const [factures, setFactures] = useState(false);
  const [erreurFactures, setErreurFactures] = useState<string | null>(null);

  /**
   * « Billing » : le portail de Stripe de l'espace (factures, carte, résiliation), la même route que « Gérer mon
   * abonnement » de la page Offre (`POST /offre/portail`, admins seuls). La console redirige vers l'adresse rendue. Un
   * espace qui n'a jamais rien payé en ligne n'a pas de client Stripe : le serveur le dit (409), le menu aussi.
   */
  async function ouvrirFactures(): Promise<void> {
    setFactures(true);
    setErreurFactures(null);
    try {
      const r = await portailPro(session.tenantId);
      window.location.assign(r.url);
    } catch (e) {
      setFactures(false);
      setErreurFactures(e instanceof ApiError && e.status === 409
        ? t('Aucune facture en ligne : cet espace n’a encore rien payé par carte.', 'No online invoice: this workspace has not paid anything by card yet.')
        : e instanceof Error ? e.message : t('Ouverture des factures impossible.', 'Could not open the invoices.'));
    }
  }

  useEffect(() => {
    if (!open || demande.current || session.observation) return;
    demande.current = true;
    getMe(session.tenantId).then((m) => setExploitation(m.exploitation === true)).catch(() => {});
    getEspaces(session.tenantId).then(setEspaces).catch(() => {});
  }, [open, session.tenantId, session.observation]);

  const actuel = espaces.find((e) => e.actuel);
  const autres = espaces.filter((e) => !e.actuel);

  async function basculer(cible: string): Promise<void> {
    setBascule(cible);
    setErreurBascule(null);
    try {
      await basculerVers(session.tenantId, cible);
    } catch (e) {
      setBascule(null);
      setErreurBascule(e instanceof Error ? e.message : t('Changement d’espace impossible.', 'Could not switch workspace.'));
    }
  }

  useFermerDehors(ref, open, () => setOpen(false));

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        data-testid="menu-compte"
        className="flex items-center gap-2 rounded-controle border border-ink-200 py-1 pl-1 pr-2 text-sm text-ink-900 transition-colors duration-150 hover:bg-ink-50"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-600 text-xs font-semibold text-white">{initials(session.email)}</span>
        <span className="hidden max-w-[192px] truncate sm:inline">{session.email}</span>
        <Icone nom="deplier" taille="petite" className={`text-ink-400 transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute right-0 z-40 mt-2 max-h-[calc(100dvh-5rem)] w-[270px] overflow-y-auto overscroll-contain rounded-carte border border-ink-200 bg-white py-1 shadow-mm-md" role="menu">
          <div className="border-b border-ink-100 px-3 py-2">
            <div className="truncate text-sm font-medium text-ink-900">{session.email}</div>
            {actuel && <div className="truncate text-xs text-ink-700" data-testid="menu-espace-actuel">{actuel.tenantName}</div>}
            {/* Le code d'espace, à donner au support (2026-11-19) ; rien tant que l'API ne l'envoie pas. */}
            {actuel?.tenantCode && (
              <div className="mt-1 flex items-center justify-between gap-2 text-xs text-ink-500">
                <span data-testid="menu-code-espace">
                  {t('Code d’espace', 'Workspace code')} : <span className="font-mono text-ink-700">{actuel.tenantCode}</span>
                </span>
                <BoutonCopier texte={actuel.tenantCode} quoi={t('Code d’espace', 'Workspace code')} testid="menu-copier-code" />
              </div>
            )}
            <div className="text-xs text-ink-500">{libelleRole(session.role, t)}</div>
          </div>
          {/* La page personnelle (mot de passe, double authentification), pour tous les rôles. Absente en
              observation : cette session n'a pas d'identité à elle. */}
          {!session.observation && (
            <Link href="/compte" onClick={() => setOpen(false)} data-testid="menu-mon-compte" className="block px-3 py-2 text-sm text-ink-900 hover:bg-ink-50">{t('Mon compte', 'My account')}</Link>
          )}
          {exploitation && (
            <Link href="/ops" onClick={() => setOpen(false)} data-testid="menu-exploitation" className="block px-3 py-2 text-sm text-ink-900 hover:bg-ink-50">{t('Exploitation', 'Operations')}</Link>
          )}
          {agence && (
            <>
              {/* L'espace qui avait déjà sa console la garde ; une agence neuve se crée un client à son nom. Un lien ordinaire : la
                  console se recharge, sans rien garder de la coquille de l'agence. */}
              {vueOffre?.fonctions.has('console') && (
                <a href="/accueil" onClick={() => ouvrirMonWhatsApp(session.tenantId)} data-testid="menu-mon-whatsapp" className="block px-3 py-2 text-sm text-ink-900 hover:bg-ink-50">{t('Mon propre WhatsApp', 'My own WhatsApp')}</a>
              )}
              <Link href="/developers/keys" onClick={() => setOpen(false)} data-testid="menu-ia-api" className="block px-3 py-2 text-sm text-ink-900 hover:bg-ink-50">{t('IA et API', 'AI and API')}</Link>
              <Link href="/support" onClick={() => setOpen(false)} data-testid="menu-support" className="block px-3 py-2 text-sm text-ink-900 hover:bg-ink-50">{t('Support', 'Support')}</Link>
            </>
          )}
          {isAdmin && !agence && (
            <>
              {/* Compte & équipe est un écran de la console, fermé à la Free (spec offres v2) : pas de lien vers l'encart. */}
              {!(vueOffre && !vueOffre.fonctions.has('console')) && (
                <Link href="/admin" onClick={() => setOpen(false)} data-testid="menu-compte-equipe" className="block px-3 py-2 text-sm text-ink-900 hover:bg-ink-50">{t('Compte & équipe', 'Account & team')}</Link>
              )}
              <Link href="/offre" onClick={() => setOpen(false)} data-testid="menu-abonnement" className="flex items-center justify-between px-3 py-2 text-sm text-ink-900 hover:bg-ink-50">
                {t('Abonnement', 'Subscription')}
                {vueOffre && (
                  <span data-testid="menu-abonnement-offre" className="rounded-controle bg-brand-50 px-1.5 py-0.5 text-xs font-medium text-brand-700">{nomDeLOffre(vueOffre.offre, t)}</span>
                )}
              </Link>
              {/* Les factures d'un marchand sont chez son agence. */}
              {agenceDuMarchand(vueOffre) === null && (
              <button type="button" onClick={() => { void ouvrirFactures(); }} disabled={factures} data-testid="menu-billing" className="block w-full px-3 py-2 text-left text-sm text-ink-900 hover:bg-ink-50 disabled:text-ink-500">
                {factures ? t('Ouverture des factures…', 'Opening invoices…') : t('Billing', 'Billing')}
              </button>
              )}
              {erreurFactures && <p data-testid="menu-billing-erreur" className="px-3 pb-2 text-xs text-danger-700">{erreurFactures}</p>}
            </>
          )}
          {/* Changer d'espace : seulement si l'adresse en ouvre un autre. Aucune preuve redemandée (décision de Julien) :
              la connexion propose déjà ces espaces-là avec cette preuve-là. */}
          {autres.length > 0 && (
            <div className="border-t border-ink-100 py-1" data-testid="menu-changer-espace">
              <div className="px-3 py-1 text-xs text-ink-500">{t('Changer d’espace', 'Switch workspace')}</div>
              {autres.map((e) => (
                <button
                  key={e.tenantId}
                  onClick={() => void basculer(e.tenantId)}
                  disabled={bascule !== null}
                  data-testid={`menu-espace-${e.tenantId}`}
                  title={e.tenantName}
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm text-ink-900 transition-colors duration-150 hover:bg-brand-50 hover:text-brand-700 disabled:cursor-wait disabled:opacity-60"
                >
                  <span className="truncate">
                    {e.tenantName}
                    {e.tenantCode && <span className="ml-1.5 font-mono text-xs text-ink-500">{e.tenantCode}</span>}
                  </span>
                  <span className="shrink-0 text-xs text-ink-500">{bascule === e.tenantId ? t('Ouverture…', 'Opening…') : libelleRole(e.role, t)}</span>
                </button>
              ))}
              {erreurBascule && <p className="px-3 py-1 text-xs text-danger" role="alert">{erreurBascule}</p>}
            </div>
          )}
          <button onClick={onLogout} className="block w-full border-t border-ink-100 px-3 py-2 text-left text-sm text-danger hover:bg-ink-50">{t('Déconnexion', 'Log out')}</button>
        </div>
      )}
    </div>
  );
}
