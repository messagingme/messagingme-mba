'use client';

import { useCallback, useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import {
  changePassword, lireSecondFacteur, enrolerMoi, activerMoi, regenererCodesSecours, desactiverSecondFacteur, estCodeRefuse,
  lirePreferencesEmails, ecrirePreferencesEmails, lirePartageMeta, ecrirePartageMeta,
  type EtatSecondFacteur, type CleTotp, type PreferencesEmails, type PartageMeta,
} from '@/lib/api';
import { getSession, remplacerJeton, type Session } from '@/lib/session';
import { useT, useLocale } from '@/lib/i18n';
import { inputCls } from '@/lib/ui';
import { erreurDeChargement } from '@/lib/http';
import { formatDate } from '@/lib/day';
import { LANGUES, NOMS_LANGUES, estLangue } from '@/lib/locale';
import { aideMotDePasse } from '@/lib/mot-de-passe';
import { MIN_MOT_DE_PASSE } from '@/lib/partage/mot-de-passe';
import { choixCourant, ecrireChoix } from '@/lib/mesure';
import { Bouton } from '@/components/Bouton';
import { TitrePage } from '@/components/TitrePage';
import { Squelette } from '@/components/Squelette';
import { Enrolement, CodesSecours } from '@/components/SecondFacteur';
import { TESTID_CSM } from '@/lib/partage/cibles-console';

/**
 * MON COMPTE, DANS LA COQUILLE DE LA CONSOLE (passe 2, 2026-09-25). La page vivait seule, avec un lien
 * « ← Retour » : on quittait la console pour changer un mot de passe, et on la retrouvait en rechargeant la
 * page d'arrivée. Elle garde son contenu, et tous les rôles y ont accès (`accesAutorise`).
 */
export default function ComptePage() {
  return <AppShell active="compte">{(session) => <Compte session={session} />}</AppShell>;
}

function Compte({ session }: { session: Session }) {
  const t = useT();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    setLoading(true);
    try {
      // Le serveur coupe les sessions d'avant, celle-ci comprise : on range la neuve qu'il rend.
      remplacerJeton((await changePassword(current, next)).token);
      setMsg({ kind: 'ok', text: t('Mot de passe mis à jour.', 'Password updated.') });
      setCurrent('');
      setNext('');
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : t('Changement impossible', 'Unable to change password') });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-formulaire">
      <TitrePage>{t('Mon compte', 'My account')}</TitrePage>
      <p className="mt-1 text-sm text-ink-500">{session.email}</p>

      <form onSubmit={onSubmit} className="mt-6 max-w-md space-y-4 rounded-carte border border-ink-200 bg-white p-6">
        <h2 className="text-sm font-semibold text-ink-900">{t('Changer le mot de passe', 'Change password')}</h2>
        <div>
          <label className="mb-1 block text-sm font-medium text-ink-900">{t('Mot de passe actuel', 'Current password')}</label>
          <input type="password" required value={current} onChange={(e) => setCurrent(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium text-ink-900">{t('Nouveau mot de passe', 'New password')}</label>
          <input type="password" required minLength={MIN_MOT_DE_PASSE} value={next} onChange={(e) => setNext(e.target.value)} className={inputCls} placeholder={t(aideMotDePasse().fr, aideMotDePasse().en)} />
        </div>
        {msg && <p className={`rounded-controle px-3 py-2 text-sm ${msg.kind === 'ok' ? 'bg-succes-50 text-succes-800' : 'bg-danger-50 text-danger-700'}`}>{msg.text}</p>}
        <Bouton enCours={loading} type="submit" disabled={loading} className="w-full">
          {loading ? t('Mise à jour…', 'Updating…') : t('Mettre à jour', 'Update')}
        </Bouton>
      </form>

      {/* En observation, la session n'a pas d'identité à elle : rien à montrer. */}
      {!getSession()?.observation && <DoubleAuthentification />}
      {!getSession()?.observation && <EmailsDuProduit tenantId={session.tenantId} />}
      {!getSession()?.observation && <PartageAvecMeta tenantId={session.tenantId} />}
    </div>
  );
}

/** Une réponse du serveur qui a bien la forme attendue : une API plus ancienne, ou une réponse vide, masque la section. */
function estPreferences(p: unknown): p is PreferencesEmails {
  const o = p as Partial<PreferencesEmails> | null;
  return o !== null && typeof o === 'object' && estLangue(o.langue)
    && typeof o.commerciaux === 'boolean' && typeof o.transferts === 'boolean';
}

/**
 * LES E-MAILS DE MESSAGING ME POUR LA PERSONNE CONNECTÉE (lot 7) : leur langue, et les deux familles qu'elle peut
 * couper (les e-mails d'information, les transferts d'une conversation à l'équipe) ; un lien de désinscription d'un
 * e-mail coupe la même chose, ici on la rétablit. Les alertes de service (crédit, numéro, limites) partent toujours,
 * et la phrase le dit. Masquée si l'API n'a pas encore la route.
 */
function EmailsDuProduit({ tenantId }: { tenantId: string }) {
  const t = useT();
  const [prefs, setPrefs] = useState<PreferencesEmails | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);

  useEffect(() => {
    let vivant = true;
    lirePreferencesEmails(tenantId)
      .then((p) => { if (vivant && estPreferences(p)) setPrefs(p); })
      .catch(() => { /* masquée : une API plus ancienne n'a pas la route */ });
    return () => { vivant = false; };
  }, [tenantId]);

  async function changer(maj: Partial<PreferencesEmails>): Promise<void> {
    setEnCours(true);
    setErreur(null);
    try {
      const p = await ecrirePreferencesEmails(tenantId, maj);
      if (estPreferences(p)) setPrefs(p);
    } catch (err) {
      setErreur(err instanceof Error ? err.message : t('Enregistrement impossible.', 'Could not save.'));
    } finally {
      setEnCours(false);
    }
  }

  if (prefs === null) return null;
  return (
    <section className="mt-6 max-w-md space-y-4 rounded-carte border border-ink-200 bg-white p-6" data-testid={TESTID_CSM.emailsDeLaPersonne}>
      <h2 className="text-sm font-semibold text-ink-900">{t('E-mails de Messaging Me', 'Messaging Me e-mails')}</h2>
      <div>
        <label htmlFor="emails-langue" className="mb-1 block text-sm font-medium text-ink-900">{t('Langue des e-mails', 'E-mail language')}</label>
        <select
          id="emails-langue" value={prefs.langue} disabled={enCours} className={inputCls} data-testid="emails-langue"
          onChange={(e) => { if (estLangue(e.target.value)) void changer({ langue: e.target.value }); }}
        >
          {LANGUES.map((l) => <option key={l} value={l}>{NOMS_LANGUES[l]}</option>)}
        </select>
      </div>
      <label className="flex items-start gap-2 text-sm text-ink-900">
        <input
          type="checkbox" className="mt-1" checked={prefs.transferts} disabled={enCours} data-testid="emails-transferts"
          onChange={(e) => { void changer({ transferts: e.target.checked }); }}
        />
        <span>{t('Me prévenir quand une conversation attend l’équipe', 'Tell me when a conversation is waiting for the team')}</span>
      </label>
      <label className="flex items-start gap-2 text-sm text-ink-900">
        <input
          type="checkbox" className="mt-1" checked={prefs.commerciaux} disabled={enCours} data-testid="emails-commerciaux"
          onChange={(e) => { void changer({ commerciaux: e.target.checked }); }}
        />
        <span>{t('Recevoir les e-mails d’information (bienvenue, conseils, récapitulatif, offres)', 'Receive news e-mails (welcome, tips, summary, offers)')}</span>
      </label>
      <p className="text-xs text-ink-500">
        {t(
          'Les alertes de service (crédit IA, numéro, limites de l’offre) partent toujours aux administrateurs : elles disent quand un geste est nécessaire.',
          'Service alerts (AI credit, number, plan limits) are always sent to administrators: they say when action is needed.',
        )}
      </p>
      {erreur && <p className="rounded-controle bg-danger-50 px-3 py-2 text-sm text-danger-700">{erreur}</p>}
    </section>
  );
}

function estPartage(p: unknown): p is PartageMeta {
  const o = p as Partial<PartageMeta> | null;
  return o !== null && typeof o === 'object' && typeof o.accord === 'boolean' && (o.depuis === null || typeof o.depuis === 'string');
}

/**
 * L'ACCORD PUBLICITAIRE DE LA PERSONNE CONNECTÉE (pixel Meta, lot 3) : la case cochée à l'inscription, ou non. Il
 * s'accorde et se retire ici, aussi simplement l'un que l'autre ; retirer arrête aussitôt ce qui attendait d'être
 * envoyé. Masqué sur une API qui n'a pas la route.
 */
function PartageAvecMeta({ tenantId }: { tenantId: string }) {
  const t = useT();
  const { locale } = useLocale();
  const [partage, setPartage] = useState<PartageMeta | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);

  useEffect(() => {
    let vivant = true;
    lirePartageMeta(tenantId)
      .then((p) => { if (vivant && estPartage(p)) setPartage(p); })
      .catch(() => { /* masqué : une API plus ancienne n'a pas la route */ });
    return () => { vivant = false; };
  }, [tenantId]);

  async function changer(accord: boolean): Promise<void> {
    setEnCours(true);
    setErreur(null);
    try {
      const p = await ecrirePartageMeta(tenantId, accord);
      if (estPartage(p)) setPartage(p);
      // Coupé ici, le pixel des pages d'entrée l'est aussi dans ce navigateur.
      const choix = choixCourant();
      if (!accord && choix?.pub) ecrireChoix({ ...choix, pub: false });
    } catch (err) {
      setErreur(err instanceof Error ? err.message : t('Enregistrement impossible.', 'Could not save.'));
    } finally {
      setEnCours(false);
    }
  }

  if (partage === null) return null;
  return (
    <section className="mt-6 max-w-md space-y-3 rounded-carte border border-ink-200 bg-white p-6" data-testid="partage-meta-bloc">
      <h2 className="text-sm font-semibold text-ink-900">{t('Publicités de Messaging Me', 'Messaging Me ads')}</h2>
      <label className="flex items-start gap-2 text-sm text-ink-900">
        <input
          type="checkbox" className="mt-1" checked={partage.accord} disabled={enCours} data-testid="partage-meta"
          onChange={(e) => { void changer(e.target.checked); }}
        />
        <span>{t('Partager avec Meta (Facebook) mon inscription, la connexion de mon premier numéro WhatsApp et mon premier paiement, avec mon adresse e-mail sous une forme non lisible, pour mesurer les publicités de Messaging Me, me les montrer et les montrer à des personnes au profil proche', 'Share with Meta (Facebook) my sign-up, the connection of my first WhatsApp number and my first payment, with my e-mail address in an unreadable form, to measure Messaging Me ads, show them to me and to people with a similar profile')}</span>
      </label>
      <p className="text-xs text-ink-500">
        {partage.accord && partage.depuis
          ? t(`Accordé le ${formatDate(partage.depuis, locale)}. Le retirer arrête aussitôt tout envoi.`, `Granted on ${formatDate(partage.depuis, locale)}. Withdrawing it stops any sending at once.`)
          : t('Rien n’est partagé avec Meta.', 'Nothing is shared with Meta.')}
      </p>
      {erreur && <p className="rounded-controle bg-danger-50 px-3 py-2 text-sm text-danger-700">{erreur}</p>}
    </section>
  );
}

/**
 * LA DOUBLE AUTHENTIFICATION DE LA PERSONNE CONNECTÉE (plan du 2026-09-25) : son état, l'activer, régénérer ses
 * codes de secours, la désactiver. Les deux derniers gestes demandent un code, même avec une session : une
 * session volée ne doit ni se fabriquer des codes ni retirer le facteur.
 *
 * ⚠️ La désactivation n'est pas proposée à un administrateur (le serveur la refuserait) : le facteur est
 * obligatoire pour lui, et une phrase le dit.
 */
function DoubleAuthentification() {
  const t = useT();
  const { locale } = useLocale();
  const [etat, setEtat] = useState<EtatSecondFacteur | null>(null);
  const [erreurChargement, setErreurChargement] = useState<string | null>(null);
  const [geste, setGeste] = useState<'activer' | 'regenerer' | 'desactiver' | null>(null);
  /** Les codes régénérés, montrés une fois puis oubliés. */
  const [codes, setCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  /** La clé tirée APRÈS la vérification du mot de passe : l'enrôlement la reçoit telle quelle. */
  const [cle, setCle] = useState<CleTotp | null>(null);
  const [motDePasse, setMotDePasse] = useState('');

  const charger = useCallback(async () => {
    try {
      setEtat(await lireSecondFacteur());
      setErreurChargement(null);
    } catch (err) {
      setErreurChargement(erreurDeChargement(err, t));
    }
  }, [t]);

  useEffect(() => { void charger(); }, [charger]);

  function ouvrir(g: 'activer' | 'regenerer' | 'desactiver'): void {
    setGeste(g);
    setCode('');
    setCle(null);
    setMotDePasse('');
    setMsg(null);
  }

  async function verifierMotDePasse(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    setMsg(null);
    setEnvoi(true);
    try {
      setCle(await enrolerMoi(motDePasse));
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : t('Action impossible', 'Action failed') });
    } finally {
      setMotDePasse('');
      setEnvoi(false);
    }
  }

  function terminer(texte: string | null): void {
    setGeste(null);
    setCode('');
    setMsg(texte ? { kind: 'ok', text: texte } : null);
    void charger();
  }

  async function confirmerAvecCode(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    setMsg(null);
    setEnvoi(true);
    try {
      if (geste === 'regenerer') {
        const res = await regenererCodesSecours(code.trim());
        setGeste(null);
        setCode('');
        setCodes(res.codesSecours);
      } else {
        remplacerJeton((await desactiverSecondFacteur(code.trim())).token);
        terminer(t('Double authentification désactivée.', 'Two-factor authentication disabled.'));
      }
    } catch (err) {
      setCode('');
      setMsg({
        kind: 'err',
        text: estCodeRefuse(err) ? t('Code invalide ou expiré.', 'Invalid or expired code.') : err instanceof Error ? err.message : t('Action impossible', 'Action failed'),
      });
    } finally {
      setEnvoi(false);
    }
  }

  function contenu(): React.ReactNode {
    if (erreurChargement) return <p className="rounded-controle bg-danger-50 px-3 py-2 text-sm text-danger-700">{erreurChargement}</p>;
    if (etat === null) return <Squelette lignes={2} />;
    if (codes) return <CodesSecours codes={codes} onContinuer={() => { setCodes(null); terminer(t('Nouveaux codes de secours enregistrés.', 'New backup codes saved.')); }} />;
    if (geste === 'activer' && cle === null) {
      return (
        <form onSubmit={verifierMotDePasse} className="space-y-3" data-testid="mfa-demande-mot-de-passe">
          <div>
            <label htmlFor="mfa-mot-de-passe" className="mb-1 block text-sm font-medium text-ink-900">{t('Votre mot de passe', 'Your password')}</label>
            <input id="mfa-mot-de-passe" data-testid="mfa-mot-de-passe" type="password" required autoComplete="current-password" value={motDePasse} onChange={(e) => setMotDePasse(e.target.value)} className={inputCls} />
          </div>
          {msg && <p className="rounded-controle bg-danger-50 px-3 py-2 text-sm text-danger-700" data-testid="mfa-message">{msg.text}</p>}
          <div className="flex gap-2">
            <Bouton type="submit" enCours={envoi} disabled={envoi || motDePasse === ''}>{t('Continuer', 'Continue')}</Bouton>
            <Bouton type="button" variante="secondaire" onClick={() => setGeste(null)}>{t('Annuler', 'Cancel')}</Bouton>
          </div>
        </form>
      );
    }
    if (geste === 'activer' && cle !== null) {
      return (
        <Enrolement
          intro={t('Scannez ce code avec votre application d’authentification.', 'Scan this code with your authenticator app.')}
          demarrer={() => Promise.resolve(cle)}
          activer={activerMoi}
          onActive={() => terminer(t('Double authentification activée.', 'Two-factor authentication enabled.'))}
          abandon={{ libelle: t('Annuler', 'Cancel'), action: () => setGeste(null) }}
        />
      );
    }
    if (geste === 'regenerer' || geste === 'desactiver') {
      return (
        <form onSubmit={confirmerAvecCode} className="space-y-3" data-testid="mfa-demande-code">
          <p className="text-sm text-ink-900">
            {geste === 'regenerer'
              ? t('Les codes de secours actuels cesseront de fonctionner.', 'Your current backup codes will stop working.')
              : t('Vous vous connecterez ensuite avec votre seul mot de passe.', 'You will then sign in with your password only.')}
          </p>
          <div>
            <label htmlFor="mfa-code" className="mb-1 block text-sm font-medium text-ink-900">{t('Code de votre application, ou code de secours', 'Code from your app, or a backup code')}</label>
            <input
              id="mfa-code"
              data-testid="mfa-code"
              required
              autoFocus
              autoComplete="one-time-code"
              spellCheck={false}
              maxLength={24}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className={`${inputCls} font-mono tracking-widest`}
            />
          </div>
          {msg && <p className="rounded-controle bg-danger-50 px-3 py-2 text-sm text-danger-700" data-testid="mfa-message">{msg.text}</p>}
          <div className="flex flex-wrap gap-2">
            <Bouton type="submit" enCours={envoi} disabled={envoi || code.trim() === ''}>
              {geste === 'regenerer' ? t('Régénérer', 'Regenerate') : t('Désactiver', 'Disable')}
            </Bouton>
            <Bouton type="button" variante="secondaire" onClick={() => { setGeste(null); setMsg(null); }}>{t('Annuler', 'Cancel')}</Bouton>
          </div>
        </form>
      );
    }
    return (
      <div className="space-y-3">
        <p className="text-sm text-ink-900" data-testid="mfa-etat">
          {etat.actif
            ? `${etat.activeLe ? t(`Activée le ${formatDate(etat.activeLe, locale)}.`, `Enabled on ${formatDate(etat.activeLe, locale)}.`) : t('Activée.', 'Enabled.')} ${t(`Codes de secours restants : ${etat.codesSecoursRestants}.`, `Backup codes left: ${etat.codesSecoursRestants}.`)}`
            : t('Désactivée.', 'Disabled.')}
        </p>
        {msg && (
          <p className={`rounded-controle px-3 py-2 text-sm ${msg.kind === 'ok' ? 'bg-succes-50 text-succes-800' : 'bg-danger-50 text-danger-700'}`} data-testid="mfa-message">{msg.text}</p>
        )}
        {etat.actif ? (
          <>
            <div className="flex flex-wrap gap-2">
              <Bouton type="button" variante="secondaire" onClick={() => ouvrir('regenerer')} data-testid="mfa-regenerer">{t('Régénérer les codes de secours', 'Regenerate backup codes')}</Bouton>
              {!etat.obligatoire && (
                <Bouton type="button" variante="secondaire" onClick={() => ouvrir('desactiver')} data-testid="mfa-desactiver">{t('Désactiver', 'Disable')}</Bouton>
              )}
            </div>
            {etat.obligatoire && (
              <p className="text-xs text-ink-500" data-testid="mfa-obligatoire">{etat.raison === 'exploitation'
                ? t('Obligatoire pour l’exploitation : elle ne peut pas être désactivée.', 'Required for operations: it cannot be disabled.')
                : t('Un espace dont vous êtes administrateur l’exige : elle ne peut pas être désactivée.', 'A workspace you administer requires it: it cannot be disabled.')}</p>
            )}
          </>
        ) : (
          <Bouton type="button" onClick={() => ouvrir('activer')} data-testid="mfa-activer">{t('Activer', 'Enable')}</Bouton>
        )}
      </div>
    );
  }

  return (
    <section className="mt-6 max-w-md space-y-4 rounded-carte border border-ink-200 bg-white p-6" data-testid="mfa-bloc">
      <h2 className="text-sm font-semibold text-ink-900">{t('Double authentification', 'Two-factor authentication')}</h2>
      {contenu()}
    </section>
  );
}
