'use client';

import { useCallback, useState, type FormEvent } from 'react';
import { AppShell } from '@/components/AppShell';
import { Bouton } from '@/components/Bouton';
import { useConfirmation } from '@/components/Confirmation';
import { MbaNotice } from '@/components/MbaNotice';
import { Modale } from '@/components/Modale';
import { Squelette } from '@/components/Squelette';
import { IntroPage, TitrePage } from '@/components/TitrePage';
import { eurosDepuisMicro } from '@/lib/agent-solde';
import {
  FORMULES_AGENCE, changerFormuleClient, creerClient, inviterChezClient, lireClients, offreDeLaFormule,
  type ClientAgence, type ClientsAgence, type FormuleAgence,
} from '@/lib/api/clients';
import { basculerVers } from '@/lib/basculer';
import { fmtNum } from '@/lib/format';
import { ApiError } from '@/lib/http';
import { useLocale, useT } from '@/lib/i18n';
import { balise } from '@/lib/locale';
import { nomDeLOffre, type VueOffre } from '@/lib/offre';
import type { Session } from '@/lib/session';
import { inputCls } from '@/lib/ui';
import { useChargement } from '@/lib/use-chargement';
import { useOffre } from '@/lib/use-offre';

/**
 * LES CLIENTS D'UNE AGENCE (0367) : l'agence crée l'espace de chacun, choisit sa formule, invite son client et entre dans
 * son espace. Chaque administrateur de l'agence est membre de tous : c'est le serveur qui l'y met, à la création du client
 * comme à l'arrivée d'un collègue. Suspendue, elle lit encore sa liste et rien ne se modifie.
 */
export default function ClientsPage() {
  return <AppShell active="clients">{(session) => <Clients session={session} />}</AppShell>;
}

type Traduire = ReturnType<typeof useT>;

const messageDe = (err: unknown, t: Traduire): string => (err instanceof Error ? err.message : t('Une erreur est survenue', 'Something went wrong'));

/** Ce que donne une formule, avec les limites que rend la grille du serveur. */
function detailFormule(f: FormuleAgence, vue: VueOffre | null | undefined, t: Traduire): string {
  const l = vue?.grille[offreDeLaFormule(f)]?.limites;
  const acces = f === 'base'
    ? t('Votre client pilote son espace depuis Claude, sans la console complète.', 'Your client runs their workspace from Claude, without the full console.')
    : t('Votre client a la console : l’Inbox, les campagnes, les scénarios.', 'Your client has the console: the Inbox, campaigns, scenarios.');
  if (l?.contacts == null || l.utilisateurs == null) return acces;
  const n = fmtNum(l.contacts, 'fr');
  const en = fmtNum(l.contacts, 'en');
  return l.utilisateurs > 1
    ? t(`${acces} ${l.utilisateurs} utilisateurs, ${n} contacts.`, `${acces} ${l.utilisateurs} users, ${en} contacts.`)
    : t(`${acces} 1 utilisateur, ${n} contacts.`, `${acces} 1 user, ${en} contacts.`);
}

function Clients({ session }: { session: Session }) {
  const t = useT();
  const { locale } = useLocale();
  const confirmer = useConfirmation();
  const vue = useOffre(session.tenantId);
  const [donnees, setDonnees] = useState<ClientsAgence | null>(null);
  const [reservee, setReservee] = useState(false);
  const [creer, setCreer] = useState(false);
  const [invite, setInvite] = useState<ClientAgence | null>(null);
  const [enCours, setEnCours] = useState<string | null>(null);
  const [fait, setFait] = useState<string | null>(null);

  const charger = useCallback(async () => {
    try {
      setDonnees(await lireClients(session.tenantId));
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 404)) throw err;
      setReservee(true);
    }
  }, [session.tenantId]);
  const { chargement, erreur, setErreur, recharger } = useChargement(charger);

  async function changerFormule(c: ClientAgence, formule: FormuleAgence): Promise<void> {
    const nom = nomDeLOffre(offreDeLaFormule(formule), t);
    if (!(await confirmer({
      titre: t(`Passer ${c.nom} en ${nom}`, `Move ${c.nom} to ${nom}`),
      message: detailFormule(formule, vue, t),
      confirmer: t('Changer la formule', 'Change the plan'),
    }))) return;
    setEnCours(c.id);
    setFait(null);
    try {
      await changerFormuleClient(session.tenantId, c.id, formule);
      await recharger();
      setFait(t(`${c.nom} est maintenant en ${nom}.`, `${c.nom} is now on ${nom}.`));
    } catch (err) {
      setErreur(messageDe(err, t));
    } finally {
      setEnCours(null);
    }
  }

  async function entrer(c: ClientAgence): Promise<void> {
    setEnCours(c.id);
    setErreur(null);
    try {
      await basculerVers(session.tenantId, c.id);
    } catch (err) {
      setErreur(messageDe(err, t));
      setEnCours(null);
    }
  }

  const euros = (micro: number): string =>
    new Intl.NumberFormat(balise(locale), { style: 'currency', currency: 'EUR' }).format(eurosDepuisMicro(micro));
  const suspendue = donnees?.agence.suspendue === true;

  if (reservee) {
    return (
      <div className="mx-auto max-w-liste">
        <TitrePage>{t('Clients', 'Clients')}</TitrePage>
        <p className="mt-4 text-sm text-ink-500" data-testid="clients-reserve">
          {t('Cette page est réservée aux agences.', 'This page is for agencies only.')}
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-liste space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <TitrePage>{t('Clients', 'Clients')}</TitrePage>
          <IntroPage>
            {t('Un espace par client. Vous y entrez quand vous voulez, et vous invitez votre client dans le sien.',
              'One workspace per client. You can enter it at any time, and you invite your client into theirs.')}
          </IntroPage>
        </div>
        {donnees && !suspendue && (
          <Bouton onClick={() => { setFait(null); setCreer(true); }} data-testid="clients-creer">{t('Créer un client', 'Create a client')}</Bouton>
        )}
      </div>

      {suspendue && (
        <MbaNotice kind="warning" testid="clients-suspendue">
          {t('Votre compte agence est suspendu : les espaces de vos clients sont en Free, et rien ne se modifie ici. Écrivez-nous depuis le Support.',
            'Your agency account is suspended: your clients’ workspaces are on Free, and nothing can be changed here. Write to us from Support.')}
        </MbaNotice>
      )}
      {erreur && <MbaNotice kind="error" testid="clients-erreur">{erreur}</MbaNotice>}
      {fait && <MbaNotice kind="success" testid="clients-fait">{fait}</MbaNotice>}

      {chargement && donnees === null ? <Squelette forme="carte" /> : donnees && (donnees.clients.length === 0 ? (
        <p className="rounded-carte border border-ink-200 bg-white p-5 text-sm text-ink-500" data-testid="clients-vide">
          {t('Aucun client pour l’instant. Créez le premier : son espace est prêt tout de suite.', 'No client yet. Create the first one: their workspace is ready right away.')}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-carte border border-ink-200 bg-white">
          <table className="w-full min-w-[46rem] text-sm">
            <thead>
              <tr className="border-b border-ink-100 text-left text-xs text-ink-500">
                <th className="px-4 py-2 font-medium">{t('Client', 'Client')}</th>
                <th className="px-4 py-2 font-medium">{t('Formule', 'Plan type')}</th>
                <th className="px-4 py-2 font-medium">{t('Numéro WhatsApp', 'WhatsApp number')}</th>
                <th className="px-4 py-2 text-right font-medium">{t('Crédit IA', 'AI credit')}</th>
                <th className="px-4 py-2 text-right font-medium">{t('Utilisateurs', 'Users')}</th>
                <th className="px-4 py-2 text-right font-medium">{t('Actions', 'Actions')}</th>
              </tr>
            </thead>
            <tbody>
              {donnees.clients.map((c) => (
                <tr key={c.id} className="border-b border-ink-50 last:border-0" data-testid={`client-${c.id}`}>
                  <td className="px-4 py-3">
                    <div className="font-medium text-ink-900">{c.nom}</div>
                    <div className="font-mono text-xs text-ink-400">{c.code}</div>
                  </td>
                  <td className="px-4 py-3">
                    <select
                      value={c.formule}
                      disabled={suspendue || enCours !== null}
                      onChange={(e) => { void changerFormule(c, e.target.value as FormuleAgence); }}
                      aria-label={t(`Formule de ${c.nom}`, `Plan of ${c.nom}`)}
                      data-testid={`client-formule-${c.id}`}
                      className="rounded-controle border border-ink-300 bg-white px-2 py-1 text-sm text-ink-900 disabled:bg-ink-50 disabled:text-ink-400"
                    >
                      {FORMULES_AGENCE.map((f) => <option key={f} value={f}>{nomDeLOffre(offreDeLaFormule(f), t)}</option>)}
                    </select>
                  </td>
                  <td className="px-4 py-3 text-ink-700">
                    {c.numero === null ? <span className="text-ink-400">{t('Pas encore connecté', 'Not connected yet')}</span> : (
                      <>
                        {c.numero.numero ?? t('Connecté', 'Connected')}
                        {c.numero.etat === 'delie' && <span className="ml-2 text-xs text-alerte-700">{t('Délié', 'Unlinked')}</span>}
                        {c.numero.etat === 'coupe' && <span className="ml-2 text-xs text-danger-700">{t('Coupé par Meta', 'Cut by Meta')}</span>}
                      </>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-ink-700">{euros(c.creditIaMicroEur)}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-ink-700">{c.utilisateurs}</td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      {!suspendue && (
                        <Bouton variante="secondaire" taille="petite" disabled={enCours !== null} onClick={() => { setFait(null); setInvite(c); }} data-testid={`client-inviter-${c.id}`}>
                          {t('Inviter', 'Invite')}
                        </Bouton>
                      )}
                      <Bouton taille="petite" disabled={enCours !== null} enCours={enCours === c.id} onClick={() => { void entrer(c); }} data-testid={`client-entrer-${c.id}`}>
                        {t('Entrer', 'Open workspace')}
                      </Bouton>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}

      {creer && (
        <CreerClient
          tenantId={session.tenantId}
          vue={vue}
          onClose={() => setCreer(false)}
          onCree={async (nom) => {
            setCreer(false);
            await recharger();
            setFait(t(`L’espace de ${nom} est créé. Invitez votre client, ou entrez pour le préparer.`, `The workspace of ${nom} is created. Invite your client, or enter it to set it up.`));
          }}
        />
      )}
      {invite && (
        <InviterClient
          tenantId={session.tenantId}
          client={invite}
          onClose={() => setInvite(null)}
          onInvite={async (email, envoye) => {
            setInvite(null);
            await recharger();
            setFait(envoye
              ? t(`Invitation envoyée à ${email}.`, `Invitation sent to ${email}.`)
              : t(`Invitation créée pour ${email}, mais l’e-mail n’est pas parti. Entrez dans l’espace : « Compte & équipe » donne un lien à copier.`,
                `Invitation created for ${email}, but the email did not go out. Enter the workspace: “Account & team” gives you a link to copy.`));
          }}
        />
      )}
    </div>
  );
}

/** La fenêtre de création : le nom, puis la formule, que rien ne pré-choisit. */
function CreerClient({ tenantId, vue, onClose, onCree }: {
  tenantId: string; vue: VueOffre | null | undefined; onClose: () => void; onCree: (nom: string) => Promise<void>;
}) {
  const t = useT();
  const [nom, setNom] = useState('');
  const [formule, setFormule] = useState<FormuleAgence | null>(null);
  const [busy, setBusy] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const propre = nom.trim();

  async function valider(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (formule === null || propre === '' || busy) return;
    setBusy(true);
    setErreur(null);
    try {
      await creerClient(tenantId, propre, formule);
      await onCree(propre);
    } catch (err) {
      setErreur(messageDe(err, t));
      setBusy(false);
    }
  }

  return (
    <Modale titre={t('Créer un client', 'Create a client')} onClose={onClose} testId="clients-creation">
      <form onSubmit={(e) => { void valider(e); }} className="space-y-4">
        <div>
          <label htmlFor="client-nom" className="mb-1 block text-xs font-medium text-ink-500">{t('Nom du client', 'Client name')}</label>
          <input id="client-nom" value={nom} onChange={(e) => setNom(e.target.value)} maxLength={80} required className={inputCls} data-testid="client-nom" />
        </div>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-xs font-medium text-ink-500">{t('Formule', 'Plan type')}</legend>
          {FORMULES_AGENCE.map((f) => (
            <label key={f} className={`flex cursor-pointer gap-3 rounded-carte border p-3 text-sm ${formule === f ? 'border-brand-500 bg-brand-50' : 'border-ink-200 bg-white'}`}>
              <input type="radio" name="formule" value={f} checked={formule === f} onChange={() => setFormule(f)} className="mt-1" data-testid={`client-choix-${f}`} />
              <span>
                <span className="block font-semibold text-ink-900">{nomDeLOffre(offreDeLaFormule(f), t)}</span>
                <span className="block text-ink-500">{detailFormule(f, vue, t)}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {erreur && <p className="text-sm text-danger" data-testid="client-creation-erreur">{erreur}</p>}
        <div className="flex justify-end gap-2">
          <Bouton type="button" variante="secondaire" onClick={onClose} disabled={busy}>{t('Annuler', 'Cancel')}</Bouton>
          <Bouton type="submit" enCours={busy} disabled={busy || formule === null || propre === ''} data-testid="client-creation-valider">{t('Créer', 'Create')}</Bouton>
        </div>
      </form>
    </Modale>
  );
}

function InviterClient({ tenantId, client, onClose, onInvite }: {
  tenantId: string; client: ClientAgence; onClose: () => void; onInvite: (email: string, envoye: boolean) => Promise<void>;
}) {
  const t = useT();
  const [email, setEmail] = useState('');
  const [nom, setNom] = useState('');
  const [busy, setBusy] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  async function valider(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErreur(null);
    try {
      const r = await inviterChezClient(tenantId, client.id, email.trim(), nom.trim());
      await onInvite(email.trim(), r.emailSent !== false);
    } catch (err) {
      setErreur(err instanceof ApiError && err.status === 402
        ? t(`La formule de ${client.nom} n’a plus de place pour un utilisateur. Changez-la dans la liste, puis invitez.`,
          `The plan of ${client.nom} has no seat left for another user. Change it in the list, then invite.`)
        : messageDe(err, t));
      setBusy(false);
    }
  }

  return (
    <Modale titre={t(`Inviter dans l’espace de ${client.nom}`, `Invite to the workspace of ${client.nom}`)} taille="petite" onClose={onClose} testId="clients-invitation">
      <form onSubmit={(e) => { void valider(e); }} className="space-y-4">
        <p className="text-sm text-ink-500">
          {t('Votre client reçoit un e-mail pour choisir son mot de passe et entrer dans son espace.', 'Your client receives an email to choose their password and enter their workspace.')}
        </p>
        <div>
          <label htmlFor="invite-email" className="mb-1 block text-xs font-medium text-ink-500">{t('Email', 'Email')}</label>
          <input id="invite-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} data-testid="invite-email" />
        </div>
        <div>
          <label htmlFor="invite-nom" className="mb-1 block text-xs font-medium text-ink-500">{t('Prénom (facultatif)', 'First name (optional)')}</label>
          <input id="invite-nom" value={nom} onChange={(e) => setNom(e.target.value)} maxLength={60} className={inputCls} data-testid="invite-nom" />
        </div>
        {erreur && <p className="text-sm text-danger" data-testid="invite-erreur">{erreur}</p>}
        <div className="flex justify-end gap-2">
          <Bouton type="button" variante="secondaire" onClick={onClose} disabled={busy}>{t('Annuler', 'Cancel')}</Bouton>
          <Bouton type="submit" enCours={busy} disabled={busy} data-testid="invite-valider">{t('Inviter', 'Invite')}</Bouton>
        </div>
      </form>
    </Modale>
  );
}
