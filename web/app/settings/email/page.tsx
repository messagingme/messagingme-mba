'use client';

import { useCallback, useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import type { Session } from '@/lib/session';
import type { VueOffre } from '@/lib/offre';
import {
  listEmailAccounts, createEmailAccount, updateEmailAccount, deleteEmailAccount, testEmailAccount, autoriserGmail,
  type EmailAccount, type EmailAccountInput,
} from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useFermeture } from '@/lib/use-offre';
import { HorsOffre } from '@/components/HorsOffre';
import { Toggle } from '@/components/Toggle';
import { useChezNous } from '@/lib/marque-contexte';
import { inputCls } from '@/lib/ui';
import { Bouton } from '@/components/Bouton';
import { IntroPage, TitrePage } from '@/components/TitrePage';
import { useConfirmation } from '@/components/Confirmation';
import { Modale } from '@/components/Modale';
import { Squelette } from '@/components/Squelette';
import { useChargement } from '@/lib/use-chargement';
import { Icone } from '@/components/Icone';
import { TESTID_CSM } from '@/lib/partage/cibles-console';

/**
 * Écran « SMTP email » (menu Tools, admin-only ; « Boîtes email » du menu du compte jusqu'au 2026-10-13) : connecte une ou plusieurs boîtes SMTP, utilisées par le
 * node « Envoi de mail » des scénarios. Le mot de passe est chiffré côté serveur et n'est JAMAIS renvoyé : le
 * champ reste vide à l'édition, `hasPassword` sert juste d'indice « déjà défini ».
 *
 * « Connecter Gmail » (plan 2026-12-06-gmail-smtp-email.md) envoie l'admin chez Google ; Google le ramène sur
 * `/settings/email/gmail`, qui crée la boîte puis revient ici avec `?gmail=connectee`. Une boîte Gmail ne modifie que son
 * libellé, son nom d'expéditeur et sa réponse à, et se reconnecte quand Google lui retire l'accès.
 */
export default function EmailAccountsPage() {
  return <AppShell active="email-accounts">{(session) => <EmailAccountsInner session={session} />}</AppShell>;
}

const EMPTY: EmailAccountInput = { label: '', host: '', port: 465, secure: true, username: '', password: '', fromAddress: '', fromName: '', replyTo: '' };

function EmailAccountsInner({ session }: { session: Session }) {
  const t = useT();
  const confirmer = useConfirmation();
  const [accounts, setAccounts] = useState<EmailAccount[]>([]);
  const [form, setForm] = useState<EmailAccountInput>(EMPTY);
  // id du compte en édition, 'new' pour une création, null = formulaire fermé.
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [busy, setBusy] = useState(false);
  const [testFor, setTestFor] = useState<string | null>(null);
  const [testTo, setTestTo] = useState('');
  const [testMsg, setTestMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  // Google ne ramène que vers les adresses que nous lui avons déclarées : chez une agence, une boîte se branche en SMTP.
  const chezNous = useChezNous();
  const [gmailCable, setGmailCable] = useState(false);
  const gmailDisponible = gmailCable && chezNous;
  const [gmailConnectee, setGmailConnectee] = useState(false);
  /** L'instance sait-elle recevoir les réponses par e-mail ? Sans elle, le réglage ne s'affiche pas. */
  const [reponsesDisponibles, setReponsesDisponibles] = useState(false);
  /** L'offre si elle ferme « Recevoir les réponses dans l'Inbox », `null` si elle l'ouvre. */
  const reponsesFermees = useFermeture(session.tenantId, 'email_aller_retour');

  const charger = useCallback(async () => {
    const r = await listEmailAccounts(session.tenantId);
    setAccounts(r.accounts);
    setGmailCable(r.gmailDisponible === true);
    setReponsesDisponibles(r.reponsesDisponibles === true);
  }, [session.tenantId]);
  const { chargement: loading, erreur: error, setErreur: setError, recharger: load } = useChargement(charger);

  // Le retour de la page de Google : un mot de confirmation, puis l'adresse nettoyée (un rechargement ne le redit pas).
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('gmail') !== 'connectee') return;
    setGmailConnectee(true);
    window.history.replaceState(null, '', window.location.pathname);
  }, []);

  /** Envoie l'admin chez Google, pour une boîte neuve ou pour reconnecter `boiteId`. */
  async function connecterGmail(boiteId?: string) {
    setBusy(true);
    setError(null);
    try {
      const { adresse } = await autoriserGmail(session.tenantId, { origine: window.location.origin, ...(boiteId ? { boiteId } : {}) });
      window.location.assign(adresse);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Connexion à Gmail impossible', 'Unable to connect Gmail'));
      setBusy(false);
    }
  }

  function startCreate() {
    setEditing('new');
    // Une boîte neuve range les réponses dans l'Inbox dès que l'offre le permet : le serveur en décide, l'écran montre ce qu'il fera.
    // Offre pas encore lue (`undefined`) : comme ouverte, le serveur tranche de toute façon.
    setForm({ ...EMPTY, reponsesDansInbox: reponsesDisponibles && (reponsesFermees ?? null) === null });
  }
  function startEdit(a: EmailAccount) {
    setEditing(a.id);
    setForm({ label: a.label, host: a.host, port: a.port, secure: a.secure, username: a.username, password: '', fromAddress: a.fromAddress, fromName: a.fromName ?? '', replyTo: a.replyTo ?? '', reponsesDansInbox: a.reponsesDansInbox === true });
  }
  function cancelEdit() {
    setEditing(null);
    setForm(EMPTY);
  }

  /**
   * Le réglage ne part que s'il est montré et s'il a changé : l'écran renvoie tout le formulaire à chaque édition, et une boîte dont
   * l'offre est redescendue refuserait sinon jusqu'à son changement de libellé.
   */
  function reponsesSiChangees(): { reponsesDansInbox?: boolean } {
    if (!reponsesDisponibles || form.reponsesDansInbox === undefined) return {};
    const avant = editing === 'new' ? undefined : accounts.find((a) => a.id === editing)?.reponsesDansInbox === true;
    return form.reponsesDansInbox === avant ? {} : { reponsesDansInbox: form.reponsesDansInbox };
  }

  async function save() {
    const isNew = editing === 'new';
    if (enEditionGmail && editing) {
      // Une boîte Gmail : seuls le libellé, le nom d'expéditeur et la réponse à se modifient.
      if (!form.label.trim()) return;
      setBusy(true);
      setError(null);
      try {
        await updateEmailAccount(session.tenantId, editing, { label: form.label, fromName: form.fromName?.trim() || null, replyTo: form.replyTo?.trim() || null, ...reponsesSiChangees() });
        cancelEdit();
        await load();
      } catch (err) {
        setError(err instanceof Error ? err.message : t('Enregistrement impossible', 'Unable to save'));
      } finally {
        setBusy(false);
      }
      return;
    }
    if (!form.label.trim() || !form.host.trim() || !form.username.trim() || !form.fromAddress.trim()) return;
    if (isNew && !form.password.trim()) return; // création : mot de passe obligatoire
    setBusy(true);
    setError(null);
    try {
      const { reponsesDansInbox: _r, ...saisi } = form;
      const clean = { ...saisi, fromName: form.fromName?.trim() || null, replyTo: form.replyTo?.trim() || null, ...reponsesSiChangees() };
      if (isNew) {
        await createEmailAccount(session.tenantId, clean);
      } else if (editing) {
        // Édition : mot de passe laissé vide -> on ne l'envoie pas du tout (il reste inchangé côté serveur).
        const { password, ...rest } = clean;
        await updateEmailAccount(session.tenantId, editing, password.trim() ? clean : rest);
      }
      cancelEdit();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Enregistrement impossible', 'Unable to save'));
    } finally {
      setBusy(false);
    }
  }

  async function remove(a: EmailAccount) {
    if (!(await confirmer({ titre: t('Supprimer la boîte', 'Delete the mailbox'), message: t(
      `Supprimer la boîte « ${a.label} » ? Les scénarios qui l’utilisent resteront enregistrés mais n’enverront plus rien tant qu’une autre boîte n’est pas choisie.`,
      `Delete mailbox "${a.label}"? Scenarios using it stay saved but will stop sending until another mailbox is picked.`,
    ), confirmer: t('Supprimer', 'Delete') }))) return;
    setError(null);
    try {
      await deleteEmailAccount(session.tenantId, a.id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Suppression impossible', 'Unable to delete'));
    }
  }

  function startTest(id: string) {
    setTestFor(id);
    setTestTo('');
    setTestMsg(null);
  }
  async function runTest() {
    if (!testFor || !testTo.trim()) return;
    setBusy(true);
    setTestMsg(null);
    try {
      await testEmailAccount(session.tenantId, testFor, testTo.trim());
      setTestMsg({ kind: 'ok', text: t('Email de test envoyé.', 'Test email sent.') });
      await load(); // rafraîchit la pastille « vérifiée »
    } catch (err) {
      setTestMsg({ kind: 'err', text: err instanceof Error ? err.message : t('Envoi impossible', 'Unable to send') });
    } finally {
      setBusy(false);
    }
  }

  const isNew = editing === 'new';
  const enEditionGmail = editing !== null && editing !== 'new' && accounts.find((a) => a.id === editing)?.fournisseur === 'gmail';

  return (
    <div className="max-w-formulaire space-y-6">
      <div>
        <TitrePage>{t('SMTP email', 'SMTP email')}</TitrePage>
        <IntroPage>
          {t(
            'Elles envoient les mails du bloc « Envoi de mail » des scénarios. Une boîte Gmail se connecte avec Google, sans mot de passe. Pour une autre boîte, le mot de passe est chiffré et ne se réaffiche plus une fois enregistré.',
            'They send the emails of the "Send email" scenario block. A Gmail mailbox connects with Google, without a password. For any other mailbox, the password is encrypted and is never shown again once saved.',
          )}
        </IntroPage>
      </div>
      {error && <p className="rounded-controle bg-danger-50 px-3 py-2 text-sm text-danger-700">{error}</p>}
      {gmailConnectee && (
        <p className="rounded-controle bg-succes-50 px-3 py-2 text-sm text-succes-700">
          {t('Boîte Gmail connectée. Envoyez-vous un test avec « Tester ».', 'Gmail mailbox connected. Send yourself a test with “Test”.')}
        </p>
      )}

      {editing ? (
        <AccountForm form={form} setForm={setForm} isNew={isNew} gmail={enEditionGmail} busy={busy} onSave={() => void save()} onCancel={cancelEdit}
          reponses={reponsesDisponibles ? { fermees: reponsesFermees ?? null } : null} />
      ) : (
        <div className="flex flex-wrap gap-2">
          {gmailDisponible && (
            <Bouton onClick={() => void connecterGmail()} disabled={busy} enCours={busy}>
              <Icone nom="email" />{t('Connecter Gmail', 'Connect Gmail')}
            </Bouton>
          )}
          <Bouton variante={gmailDisponible ? 'secondaire' : 'principal'} onClick={startCreate}>
            <Icone nom="ajouter" />{t('Connecter une boîte SMTP', 'Connect an SMTP mailbox')}
          </Bouton>
        </div>
      )}

      {/* overflow-x-auto et non overflow-hidden : une colonne trop large défile au lieu de cacher un bouton (« Supprimer »
          a disparu le 2026-12-07 quand « Reconnecter » s'est ajouté sur la ligne d'une boîte Gmail). */}
      <div className="overflow-x-auto rounded-carte border border-ink-200 bg-white">
        <div className="border-b border-ink-100 px-5 py-3 text-sm font-semibold text-ink-900">{t('Boîtes', 'Mailboxes')} ({accounts.length})</div>
        {loading ? (
          <Squelette forme="lignes" className="px-5 py-6" />
        ) : accounts.length === 0 ? (
          <p className="px-5 py-6 text-sm text-ink-500">
            {t('Aucune boîte connectée : connectez-en une ci-dessus pour activer le bloc « Envoi de mail ».', 'No mailbox connected: connect one above to enable the “Send email” block.')}
          </p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-ink-100 text-left text-xs text-ink-500">
                <th className="px-5 py-2 font-medium">{t('Libellé', 'Label')}</th>
                <th className="px-5 py-2 font-medium">{t('Adresse d’envoi', 'Sending address')}</th>
                <th className="px-5 py-2 font-medium">{t('Statut', 'Status')}</th>
                <th className="px-5 py-2 text-right font-medium">{t('Actions', 'Actions')}</th>
              </tr>
            </thead>
            <tbody>
              {accounts.map((a) => (
                <tr key={a.id} data-testid={TESTID_CSM.boiteEmail(a.id)} className="border-b border-ink-50 last:border-0">
                  <td className="px-5 py-3 font-medium text-ink-900">
                    {a.label}
                    {a.fournisseur === 'gmail' && (
                      <span className="ml-2 inline-flex items-center rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">Gmail</span>
                    )}
                    {a.reponsesDansInbox === true && (
                      <span data-testid={`boite-reponses-${a.id}`} className="ml-2 inline-flex items-center rounded-full bg-ink-100 px-2 py-0.5 text-xs font-medium text-ink-700">
                        {t('Réponses dans l’Inbox', 'Replies in the Inbox')}
                      </span>
                    )}
                  </td>
                  <td className="px-5 py-3 text-ink-500">{a.fromAddress}</td>
                  <td className="px-5 py-3">
                    {a.accesRetireLe ? (
                      <span className="inline-flex items-center rounded-full bg-danger-50 px-2 py-0.5 text-xs font-medium text-danger-700">{t('Accès retiré', 'Access withdrawn')}</span>
                    ) : a.verifiedAt ? (
                      <span className="inline-flex items-center rounded-full bg-succes-50 px-2 py-0.5 text-xs font-medium text-succes-700">{t('Vérifiée', 'Verified')}</span>
                    ) : (
                      <span className="inline-flex items-center rounded-full bg-ink-100 px-2 py-0.5 text-xs font-medium text-ink-500">{t('Non testée', 'Not tested')}</span>
                    )}
                  </td>
                  <td className="px-5 py-3">
                    <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
                      {a.fournisseur === 'gmail' && (
                        <button onClick={() => void connecterGmail(a.id)} disabled={busy}
                          className={a.accesRetireLe ? 'font-semibold text-danger hover:underline' : 'text-ink-500 hover:text-ink-900'}>
                          {t('Reconnecter', 'Reconnect')}
                        </button>
                      )}
                      <button onClick={() => startTest(a.id)} className="text-brand-600 hover:underline">{t('Tester', 'Test')}</button>
                      <button data-testid={TESTID_CSM.boiteEmailModifier(a.id)} onClick={() => startEdit(a)} className="text-ink-500 hover:text-ink-900">{t('Modifier', 'Edit')}</button>
                      <button data-testid={TESTID_CSM.boiteEmailSupprimer(a.id)} onClick={() => void remove(a)} className="text-danger hover:text-danger-500">{t('Supprimer', 'Delete')}</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {testFor && (
        <Modale titre={t('Envoyer un test', 'Send a test')} taille="petite" onClose={() => setTestFor(null)}>
          <label className="mb-1 mt-4 block text-xs font-medium text-ink-500">{t('Adresse de destination', 'Destination address')}</label>
          <input
            type="email"
            autoFocus
            value={testTo}
            onChange={(e) => setTestTo(e.target.value)}
            className={inputCls}
            placeholder={t('vous@exemple.fr', 'you@example.com')}
          />
          {testMsg && (
            <p className={`mt-3 rounded-controle px-3 py-2 text-sm ${testMsg.kind === 'ok' ? 'bg-succes-50 text-succes-700' : 'bg-danger-50 text-danger-700'}`}>{testMsg.text}</p>
          )}
          <div className="mt-5 flex justify-end gap-2">
            <button onClick={() => setTestFor(null)} className="rounded-controle px-3 py-2 text-sm text-ink-500 hover:text-ink-900">{t('Fermer', 'Close')}</button>
            <Bouton enCours={busy}
              onClick={() => void runTest()}
              disabled={busy || !testTo.trim()}
            >
              {busy ? t('Envoi…', 'Sending…') : t('Envoyer', 'Send')}
            </Bouton>
          </div>
        </Modale>
      )}
    </div>
  );
}

function AccountForm({ form, setForm, isNew, gmail, busy, reponses, onSave, onCancel }: {
  form: EmailAccountInput;
  setForm: (updater: (f: EmailAccountInput) => EmailAccountInput) => void;
  isNew: boolean;
  /** Une boîte Gmail : son adresse est celle du compte connecté, son serveur celui de Google ; rien de cela ne s'édite. */
  gmail: boolean;
  busy: boolean;
  /** « Recevoir les réponses dans l'Inbox » : `null` quand l'instance ne reçoit pas d'e-mail ; `fermees` porte l'offre qui le ferme. */
  reponses: { fermees: VueOffre | null } | null;
  onSave: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  const canSave = gmail
    ? form.label.trim() !== ''
    : form.label.trim() !== '' && form.host.trim() !== '' && form.username.trim() !== '' && form.fromAddress.trim() !== '' && (!isNew || form.password.trim() !== '');

  return (
    <div className="space-y-3 rounded-carte border border-ink-200 bg-white p-5">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-500">{t('Libellé', 'Label')}</label>
          <input data-testid="email-account-label" value={form.label} onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))} className={inputCls} placeholder={t('Support', 'Support')} />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-500">{t('Adresse d’envoi', 'Sending address')}</label>
          <input data-testid="email-account-from" type="email" value={form.fromAddress} disabled={gmail} onChange={(e) => setForm((f) => ({ ...f, fromAddress: e.target.value }))} className={inputCls} placeholder="support@exemple.fr" />
        </div>
      </div>
      {!gmail && (<>
      <div className="flex flex-wrap gap-3">
        <div className="min-w-[220px] flex-1">
          <label className="mb-1 block text-xs font-medium text-ink-500">{t('Hôte SMTP', 'SMTP host')}</label>
          <input data-testid="email-account-host" value={form.host} onChange={(e) => setForm((f) => ({ ...f, host: e.target.value }))} className={inputCls} placeholder="ssl0.ovh.net" />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-500">{t('Port', 'Port')}</label>
          <input
            data-testid="email-account-port"
            type="number"
            min={1}
            max={65535}
            value={form.port}
            onChange={(e) => setForm((f) => ({ ...f, port: Math.max(1, Math.min(65535, Math.floor(Number(e.target.value) || 1))) }))}
            className={`${inputCls} w-24`}
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-500">{t('TLS', 'TLS')}</label>
          <select
            data-testid="email-account-secure"
            value={form.secure ? '1' : '0'}
            onChange={(e) => setForm((f) => ({ ...f, secure: e.target.value === '1' }))}
            className="rounded-controle border border-ink-300 bg-white px-2 py-2 text-sm text-ink-900 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
          >
            <option value="1">{t('Oui (465)', 'Yes (465)')}</option>
            <option value="0">{t('Non (587/25)', 'No (587/25)')}</option>
          </select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-500">{t('Identifiant', 'Username')}</label>
          <input data-testid="email-account-username" value={form.username} onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))} className={inputCls} placeholder="support@exemple.fr" />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-500">{t('Mot de passe', 'Password')}</label>
          <input
            data-testid="email-account-password"
            type="password"
            autoComplete="new-password"
            value={form.password}
            onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
            className={inputCls}
            placeholder={isNew ? '' : t('inchangé si laissé vide', 'unchanged if left blank')}
          />
        </div>
      </div>
      </>)}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-500">{t('Nom affiché (optionnel)', 'Display name (optional)')}</label>
          <input data-testid="email-account-fromname" value={form.fromName ?? ''} onChange={(e) => setForm((f) => ({ ...f, fromName: e.target.value }))} className={inputCls} placeholder={t('Support Exemple', 'Example Support')} />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-500">{t('Reply-to (optionnel)', 'Reply-to (optional)')}</label>
          <input data-testid="email-account-replyto" type="email" value={form.replyTo ?? ''} onChange={(e) => setForm((f) => ({ ...f, replyTo: e.target.value }))} className={inputCls} placeholder="contact@exemple.fr" />
        </div>
      </div>
      {reponses && (
        <div className="rounded-controle border border-ink-200 p-3" data-testid="email-account-reponses">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-ink-900">{t('Recevoir les réponses dans l’Inbox', 'Receive replies in the Inbox')}</p>
              <p className="mt-0.5 text-xs text-ink-500">
                {t(
                  'Quand un contact répond à un e-mail d’un scénario, sa réponse arrive dans sa conversation de l’Inbox, et votre équipe lui répond de là. Le Reply-to ci-dessus ne sert alors plus que pour les autres destinataires du bloc.',
                  'When a contact replies to a scenario email, their reply lands in their conversation in the Inbox, and your team answers from there. The Reply-to above is then only used for the other recipients of the block.',
                )}
              </p>
            </div>
            <Toggle
              checked={form.reponsesDansInbox === true}
              onChange={() => setForm((f) => ({ ...f, reponsesDansInbox: f.reponsesDansInbox !== true }))}
              // Hors offre, il ne s'allume pas ; allumé avant un changement d'offre, il s'éteint encore.
              disabled={reponses.fermees !== null && form.reponsesDansInbox !== true}
              libelle={t('Recevoir les réponses dans l’Inbox', 'Receive replies in the Inbox')}
              testid="email-account-reponses-toggle"
            />
          </div>
          {reponses.fermees !== null && <HorsOffre fonction="email_aller_retour" vue={reponses.fermees} className="mt-2" />}
        </div>
      )}
      <div className="flex justify-end gap-2">
        <button onClick={onCancel} className="rounded-controle px-3 py-2 text-sm text-ink-500 hover:text-ink-900">{t('Annuler', 'Cancel')}</button>
        <Bouton enCours={busy} data-testid="email-account-save" onClick={onSave} disabled={busy || !canSave}>
          {busy ? t('Enregistrement…', 'Saving…') : t('Enregistrer', 'Save')}
        </Bouton>
      </div>
    </div>
  );
}
