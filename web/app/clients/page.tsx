'use client';

import { useCallback, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { AppShell } from '@/components/AppShell';
import { Bouton } from '@/components/Bouton';
import { useConfirmation } from '@/components/Confirmation';
import { DemarrageAgence } from '@/components/DemarrageAgence';
import { MarqueAgence } from '@/components/MarqueAgence';
import { MbaNotice } from '@/components/MbaNotice';
import { MbaTabs } from '@/components/MbaTabs';
import { Modale } from '@/components/Modale';
import { Squelette } from '@/components/Squelette';
import { IntroPage, TitrePage } from '@/components/TitrePage';
import { eurosDepuisMicro } from '@/lib/agent-solde';
import {
  BUDGET_IA_MAX_EUROS, FORMULES_AGENCE, MODES_IA, changerFormuleClient, creerClient, inviterChezClient, lireClients, offreDeLaFormule,
  reglerIaClient, type ClientAgence, type ClientsAgence, type FormuleAgence, type ModeIa, type ReglageIa,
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
 * comme à l'arrivée d'un collègue. Suspendue, elle lit encore sa liste et rien ne se modifie. « Ma marque » (0377) publie ce
 * que ses clients verront à la place de notre nom.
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
  const [onglet, setOnglet] = useState<'clients' | 'marque'>('clients');
  const [creer, setCreer] = useState(false);
  const [invite, setInvite] = useState<ClientAgence | null>(null);
  const [regleIa, setRegleIa] = useState<ClientAgence | null>(null);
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
          <Link href="/agence" className="ml-1 font-medium text-brand-600 hover:underline">{t('Ouvrir mon agence', 'Open my agency')}</Link>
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
          <p className="mt-1 text-sm text-ink-500" data-testid="clients-credit-ia">
            {t('L’IA de vos clients est décomptée de votre Crédit IA. S’il est vide, elle s’arrête chez tous.',
              'Your clients’ AI is deducted from your AI credit. If it runs out, it stops for all of them.')}
            <Link href="/offre?tab=credit" className="ml-1 font-medium text-brand-600 hover:underline">{t('Voir mon Crédit IA', 'See my AI credit')}</Link>
          </p>
          <Link href="/agence" className="text-sm font-medium text-brand-600 hover:underline" data-testid="clients-abonnement">{t('Mon abonnement agence', 'My agency subscription')}</Link>
        </div>
        {donnees && !suspendue && onglet === 'clients' && (
          <Bouton onClick={() => { setFait(null); setCreer(true); }} data-testid="clients-creer">{t('Créer un client', 'Create a client')}</Bouton>
        )}
      </div>

      {donnees && !suspendue && (
        <MbaTabs active={onglet} onSelect={(k) => setOnglet(k === 'marque' ? 'marque' : 'clients')}
          tabs={[{ key: 'clients', label: t('Clients', 'Clients') }, { key: 'marque', label: t('Ma marque', 'My brand') }]} />
      )}
      {onglet === 'marque' && donnees && !suspendue ? <MarqueAgence tenantId={session.tenantId} nomAgence={donnees.agence.nom} /> : <>
      {suspendue && (
        <MbaNotice kind="warning" testid="clients-suspendue">
          {t('Votre compte agence est suspendu : les espaces de vos clients sont en Free, et rien ne se modifie ici.',
            'Your agency account is suspended: your clients’ workspaces are on Free, and nothing can be changed here.')}
          <Link href="/agence" className="ml-1 font-medium underline">{t('Voir mon abonnement', 'See my subscription')}</Link>
        </MbaNotice>
      )}
      {erreur && <MbaNotice kind="error" testid="clients-erreur">{erreur}</MbaNotice>}
      {fait && <MbaNotice kind="success" testid="clients-fait">{fait}</MbaNotice>}

      {donnees && !suspendue && (
        <DemarrageAgence tenantId={session.tenantId} clients={donnees.clients} onMarque={() => setOnglet('marque')}
          onCreer={() => { setFait(null); setCreer(true); }} onEntrer={(c) => { void entrer(c); }} />
      )}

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
                <th className="px-4 py-2 font-medium">{t('IA', 'AI')}</th>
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
                  <td className="px-4 py-3 text-ink-700" data-testid={`client-ia-${c.id}`}>
                    <div>
                      {c.ia.mode === 'aucune' && <span className="text-ink-400">{t('Pas d’IA', 'No AI')}</span>}
                      {c.ia.mode === 'illimite' && t('Illimitée', 'Unlimited')}
                      {c.ia.mode === 'budget' && (c.ia.resteMicroEur > 0
                        ? t(`Reste ${euros(c.ia.resteMicroEur)} sur ${euros(c.ia.donneMicroEur)}`, `${euros(c.ia.resteMicroEur)} left of ${euros(c.ia.donneMicroEur)}`)
                        : <span className="text-danger-700">{t(`Budget de ${euros(c.ia.donneMicroEur)} épuisé`, `Budget of ${euros(c.ia.donneMicroEur)} used up`)}</span>)}
                    </div>
                    {c.ia.coutDuMoisMicroEur > 0 && (
                      <div className="text-xs text-ink-500">{t(`${euros(c.ia.coutDuMoisMicroEur)} ce mois-ci`, `${euros(c.ia.coutDuMoisMicroEur)} this month`)}</div>
                    )}
                    {!suspendue && (
                      <button type="button" disabled={enCours !== null} onClick={() => { setFait(null); setRegleIa(c); }} data-testid={`client-ia-regler-${c.id}`} className="text-xs font-medium text-brand-600 hover:underline disabled:text-ink-400">
                        {t('Régler l’IA', 'Set the AI')}
                      </button>
                    )}
                  </td>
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
      {regleIa && (
        <ReglerIaClient
          tenantId={session.tenantId}
          client={regleIa}
          euros={euros}
          onClose={() => setRegleIa(null)}
          onRegle={async () => {
            setRegleIa(null);
            await recharger();
            setFait(t(`L’IA de ${regleIa.nom} est réglée.`, `The AI of ${regleIa.nom} is set.`));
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
      </>}
    </div>
  );
}

/** Les euros entiers saisis, ou `null` hors des bornes du serveur. */
function eurosSaisis(v: string): number | null {
  const n = Number(v.trim());
  return v.trim() !== '' && Number.isInteger(n) && n >= 1 && n <= BUDGET_IA_MAX_EUROS ? n : null;
}
/** Le réglage prêt à partir, ou `null` tant que rien n'est choisi ou que le montant manque. */
function reglageChoisi(mode: ModeIa | null, montant: string): ReglageIa | null {
  if (mode !== 'budget') return mode === null ? null : { mode };
  const euros = eurosSaisis(montant);
  return euros === null ? null : { mode, euros };
}

/** Le choix de l'IA d'un client. `ajout` : il a déjà un budget, le montant s'y ajoute. */
function ChoixIa({ mode, setMode, montant, setMontant, ajout = null }: {
  mode: ModeIa | null; setMode: (m: ModeIa) => void; montant: string; setMontant: (v: string) => void; ajout?: string | null;
}) {
  const t = useT();
  const libelle: Record<ModeIa, [string, string]> = {
    aucune: [t('Pas d’IA', 'No AI'), t('Ses agents IA ne répondent pas, l’Inbox ne traduit pas.', 'Their AI agents do not answer, the Inbox does not translate.')],
    budget: [t('Un budget', 'A budget'), t('Donné une fois. Au bout, l’IA de ce client s’arrête jusqu’à ce que vous en rajoutiez.', 'Given once. When it runs out, this client’s AI stops until you add more.')],
    illimite: [t('Illimitée', 'Unlimited'), t('Tant que votre Crédit IA n’est pas vide.', 'As long as your AI credit is not empty.')],
  };
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-xs font-medium text-ink-500">{t('IA, décomptée de votre Crédit IA', 'AI, deducted from your AI credit')}</legend>
      {MODES_IA.map((m) => (
        <div key={m} className={`rounded-carte border p-3 text-sm ${mode === m ? 'border-brand-500 bg-brand-50' : 'border-ink-200 bg-white'}`}>
          <label className="flex cursor-pointer gap-3">
            <input type="radio" name="ia" value={m} checked={mode === m} onChange={() => setMode(m)} className="mt-1" data-testid={`client-ia-choix-${m}`} />
            <span>
              <span className="block font-semibold text-ink-900">{libelle[m][0]}</span>
              <span className="block text-ink-500">{libelle[m][1]}</span>
            </span>
          </label>
          {m === 'budget' && mode === 'budget' && (
            <div className="mt-2 pl-6">
              <label htmlFor="client-ia-montant" className="mb-1 block text-xs font-medium text-ink-500">
                {ajout === null ? t('Montant, en euros', 'Amount, in euros') : t('Montant à ajouter, en euros', 'Amount to add, in euros')}
              </label>
              <input id="client-ia-montant" inputMode="numeric" value={montant} onChange={(e) => setMontant(e.target.value)} className={`${inputCls} max-w-[10rem]`} data-testid="client-ia-montant" />
              {montant.trim() !== '' && eurosSaisis(montant) === null && (
                <p className="mt-1 text-xs text-danger" data-testid="client-ia-montant-refus">
                  {t(`Un nombre entier, de 1 à ${fmtNum(BUDGET_IA_MAX_EUROS, 'fr')}.`, `A whole number, from 1 to ${fmtNum(BUDGET_IA_MAX_EUROS, 'en')}.`)}
                </p>
              )}
              {ajout !== null && <p className="mt-1 text-xs text-ink-500">{ajout}</p>}
            </div>
          )}
        </div>
      ))}
    </fieldset>
  );
}

function ReglerIaClient({ tenantId, client, euros, onClose, onRegle }: {
  tenantId: string; client: ClientAgence; euros: (micro: number) => string; onClose: () => void; onRegle: () => Promise<void>;
}) {
  const t = useT();
  const [mode, setMode] = useState<ModeIa | null>(client.ia.mode);
  const [montant, setMontant] = useState('');
  const [busy, setBusy] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const choix = reglageChoisi(mode, montant);
  // Sans changement, rien à enregistrer ; un budget en cours, lui, se complète.
  const inchange = mode === client.ia.mode && mode !== 'budget';
  const reste = euros(Math.max(0, client.ia.resteMicroEur));

  async function valider(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (choix === null || inchange || busy) return;
    setBusy(true);
    setErreur(null);
    try {
      await reglerIaClient(tenantId, client.id, choix);
      await onRegle();
    } catch (err) {
      setErreur(messageDe(err, t));
      setBusy(false);
    }
  }

  return (
    <Modale titre={t(`L’IA de ${client.nom}`, `The AI of ${client.nom}`)} onClose={onClose} testId="clients-ia">
      <form onSubmit={(e) => { void valider(e); }} className="space-y-4">
        <ChoixIa
          mode={mode} setMode={setMode} montant={montant} setMontant={setMontant}
          ajout={client.ia.mode === 'budget' ? t(`Il lui reste ${reste}. Ce montant s’y ajoute.`, `They have ${reste} left. This amount is added to it.`) : null}
        />
        {client.ia.mode === 'budget' && client.ia.resteMicroEur > 0 && mode !== 'budget' && (
          <p className="text-sm text-alerte-700" data-testid="client-ia-perte">
            {t(`Le budget en cours (reste ${reste}) sera effacé.`, `The current budget (${reste} left) will be cleared.`)}
          </p>
        )}
        {erreur && <p className="text-sm text-danger" data-testid="client-ia-erreur">{erreur}</p>}
        <div className="flex justify-end gap-2">
          <Bouton type="button" variante="secondaire" onClick={onClose} disabled={busy}>{t('Annuler', 'Cancel')}</Bouton>
          <Bouton type="submit" enCours={busy} disabled={busy || choix === null || inchange} data-testid="client-ia-valider">{t('Enregistrer', 'Save')}</Bouton>
        </div>
      </form>
    </Modale>
  );
}

/** La fenêtre de création : le nom, la formule, puis l'IA. Rien n'y est pré-choisi. */
function CreerClient({ tenantId, vue, onClose, onCree }: {
  tenantId: string; vue: VueOffre | null | undefined; onClose: () => void; onCree: (nom: string) => Promise<void>;
}) {
  const t = useT();
  const [nom, setNom] = useState('');
  const [formule, setFormule] = useState<FormuleAgence | null>(null);
  const [mode, setMode] = useState<ModeIa | null>(null);
  const [montant, setMontant] = useState('');
  const ia = reglageChoisi(mode, montant);
  const [busy, setBusy] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const propre = nom.trim();

  async function valider(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (formule === null || ia === null || propre === '' || busy) return;
    setBusy(true);
    setErreur(null);
    try {
      await creerClient(tenantId, propre, formule, ia);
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
        <ChoixIa mode={mode} setMode={setMode} montant={montant} setMontant={setMontant} />
        {erreur && <p className="text-sm text-danger" data-testid="client-creation-erreur">{erreur}</p>}
        <div className="flex justify-end gap-2">
          <Bouton type="button" variante="secondaire" onClick={onClose} disabled={busy}>{t('Annuler', 'Cancel')}</Bouton>
          <Bouton type="submit" enCours={busy} disabled={busy || formule === null || ia === null || propre === ''} data-testid="client-creation-valider">{t('Créer', 'Create')}</Bouton>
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
