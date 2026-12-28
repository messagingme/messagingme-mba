'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { META_N_A_PAS_TOUT_ACCEPTE } from '@/lib/partage/gestes-numero';
import Link from 'next/link';
import { AppShell } from '@/components/AppShell';
import { Bouton } from '@/components/Bouton';
import { EspaceDuLien, type MessageDuLien } from '@/components/EspaceDuLien';
import { IntroPage, TitrePage } from '@/components/TitrePage';
import { Squelette } from '@/components/Squelette';
import { ApiError, accepterMiseEnLigne, lireMiseEnLigne } from '@/lib/api';
import { annoncerOuiAuCsm } from '@/lib/api-csm';
import { REFUS_DU_OUI, type RefusDuOui } from '@/lib/partage/cibles-console';
import { useArme } from '@/lib/armement';
import { useLocale, useT } from '@/lib/i18n';
import { balise } from '@/lib/locale';
import type { ResultatAction, VueMiseEnLigne } from '@/lib/partage/mise-en-ligne';
import type { Session } from '@/lib/session';

/**
 * LE OUI DE MISE EN LIGNE (lot 1 du CSM virtuel, B2) : Claude a préparé une mise en ligne et donné ce lien
 * (`propose_go_live`). La page montre ce que le clic va faire, avec le récapitulatif écrit par le SERVEUR, et UN bouton
 * qui nomme l'effet. Le clic d'un administrateur connecté vaut accord : il n'y a rien d'autre à confirmer. Ensuite elle
 * dit où en est chaque action. Sous la garde d'admin de l'API : un autre rôle lit un refus, et la page le dit.
 * 🔴 Le bouton ne part qu'une demi-seconde après chaque retour sur la page (`useArme`), comme ceux qui accordent un accès.
 */
export default function MiseEnLignePage() {
  // L'accueil, ouvert à toutes les offres : la Free y vient dire oui à un modèle envoyé à une personne, par exemple (B8). Le
  // serveur juge chaque action (une publication exige les scénarios).
  // Le lien de l'e-mail du suivi après séance porte l'espace (`&e=`, lot 6 du CSM, 6.3) : `EspaceDuLien` bascule sur lui
  // AVANT que la page ne lise la mise en ligne dans le mauvais. Suspense : `useSearchParams` l'exige au build (Next 15).
  return (
    <AppShell active="accueil">
      {(session) => (
        <Suspense fallback={null}>
          <EspaceDuLien session={session} bascule={BASCULE} refus={REFUS}>
            <MiseEnLigneParSonId session={session} />
          </EspaceDuLien>
        </Suspense>
      )}
    </AppShell>
  );
}

/** Les messages de la bascule d'espace sur cette page. */
const BASCULE: MessageDuLien = {
  fr: 'Ouverture de l’espace de cette mise en ligne…',
  en: 'Opening this go-live’s workspace…',
  testid: 'mise-en-ligne-lien-bascule',
};
const REFUS: MessageDuLien = {
  fr: 'Cette mise en ligne appartient à un espace auquel vous n’avez pas accès.',
  en: 'This go-live belongs to a workspace you cannot access.',
  testid: 'mise-en-ligne-lien-refuse',
};

/**
 * 🔴 LA MISE EN LIGNE DE L'ADRESSE AFFICHÉE, REMONTÉE À CHAQUE IDENTIFIANT (parité des deux CSM, lot 6, la cause du retour 5
 * de l'essai 401). Le panneau du CSM ouvre la page du oui suivante par `router.replace` sur le même chemin : la page n'était
 * pas remontée, elle lisait son `id` une seule fois et gardait le bouton DÉJÀ CLIQUÉ, l'adresse changée sous elle (« cette
 * fois-ci tu ne m'ouvres pas la page »). Remontée par sa clé, elle relit la nouvelle, et son bouton se réarme (`useArme`) :
 * un clic parti vers l'ancienne ne tombe jamais sur la nouvelle.
 */
function MiseEnLigneParSonId({ session }: { session: Session }) {
  const id = useSearchParams().get('id');
  return <MiseEnLigneInner key={id ?? ''} session={session} id={id} />;
}

/** Le temps entre deux relectures d'une mise en ligne en cours, et leur nombre au plus (deux minutes) avant d'en rester là. */
const RELECTURE_MS = 1500;
const RELECTURES_MAX = 80;

/** Le code d'un refus du clic, tel que le CSM le lit ; un code inconnu de cette console est `autre`. */
function codeDuRefus(err: ApiError): RefusDuOui {
  const corps: unknown = err.corps;
  const code = typeof corps === 'object' && corps !== null && 'code' in corps ? corps.code : undefined;
  return REFUS_DU_OUI.find((r) => r === code) ?? 'autre';
}

function MiseEnLigneInner({ session, id }: { session: Session; id: string | null }) {
  const t = useT();
  const { locale } = useLocale();
  const [vue, setVue] = useState<VueMiseEnLigne | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const { arme, estArme } = useArme();
  /** La page est-elle encore montée : une relecture en cours s'arrête quand on la quitte. */
  const montee = useRef(true);
  useEffect(() => {
    montee.current = true;
    return () => { montee.current = false; };
  }, []);

  const motif = useCallback((err: unknown): string => {
    if (err instanceof ApiError && err.status === 403) {
      return t('Seul un administrateur de l’espace peut accepter une mise en ligne.', 'Only an administrator of the workspace can accept a go-live.');
    }
    if (err instanceof ApiError && err.status === 404) {
      return t(
        'Cette mise en ligne n’existe pas dans l’espace ouvert : vérifiez que vous êtes connecté à l’espace où votre IA l’a préparée.',
        'This go-live does not exist in the open workspace: check that you are signed in to the workspace where your AI prepared it.',
      );
    }
    return err instanceof Error ? err.message : t('Lecture impossible pour le moment.', 'Unable to read it right now.');
  }, [t]);

  useEffect(() => {
    if (!id) return;
    let vivant = true;
    lireMiseEnLigne(session.tenantId, id)
      .then((v) => { if (vivant) setVue(v); })
      .catch((err: unknown) => { if (vivant) setErreur(motif(err)); });
    return () => { vivant = false; };
  }, [session.tenantId, motif, id]);

  async function cliquer(): Promise<void> {
    // Relu dans le geste : un appui arrivé avant le rendu qui désactive le bouton ne part pas non plus.
    if (!id || !estArme() || enCours) return;
    setErreur(null);
    setEnCours(true);
    try {
      let v = await accepterMiseEnLigne(session.tenantId, id);
      setVue(v);
      // En cours (une autre copie l'exécute, ou elle dure) : relue jusqu'à son état final avant de rien annoncer (relecture
      // du lot 6) ; quittée avant, elle n'annonce rien.
      for (let i = 0; v.etat === 'en_cours' && i < RELECTURES_MAX; i++) {
        await new Promise((r) => setTimeout(r, RELECTURE_MS));
        if (!montee.current) return;
        v = await lireMiseEnLigne(session.tenantId, id);
        setVue(v);
      }
      // Le clic a abouti, ou s'est arrêté sur un refus d'une action : le CSM qui a préparé ce bouton enchaîne (lot 6).
      if (v.etat === 'faite' || v.etat === 'echouee') annoncerOuiAuCsm({ go_live_id: id });
    } catch (err) {
      setErreur(motif(err));
      // Un refus du clic (échu, modifié depuis, un service indisponible) : rien n'est parti, et le CSM qui a préparé ce
      // bouton le sait aussi, avec la raison (relecture du lot 6). Un autre espace (404) ou un membre (403) : rien.
      if (err instanceof ApiError && (err.status === 409 || err.status === 503)) annoncerOuiAuCsm({ go_live_id: id, refus: codeDuRefus(err) });
      // La page relit l'état pour montrer ce qui en est.
      lireMiseEnLigne(session.tenantId, id).then(setVue).catch(() => undefined);
    } finally {
      setEnCours(false);
    }
  }

  const date = (iso: string): string => new Date(iso).toLocaleString(balise(locale), {
    day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
  });

  // Un paiement à faire chez Stripe : la page du premier pack d'un Business, ou la facture d'un paiement qui attend. En https
  // seulement, comme la page Offre (`PacksContactsPro.tsx`).
  const lienDePaiement = (r: ResultatAction | null): string | null => {
    if (r === null) return null;
    const url = r.ok ? (r.etat === 'paiement_a_regler' ? r.url : null) : (r.url ?? null);
    return url !== null && url.startsWith('https://') ? url : null;
  };

  const etatAction = (r: ResultatAction | null): string => {
    if (r === null) return t('pas encore fait', 'not done yet');
    if (!r.ok) return `${t('refusé', 'refused')} : ${r.message}`;
    switch (r.etat) {
      case 'programme': return t('programmé : il part dès que Meta valide son template', 'scheduled: it goes live as soon as Meta approves its template');
      case 'branche': return t('branché', 'switched on');
      case 'debranche': return t('débranché', 'switched off');
      case 'publie': return t('publié', 'published');
      // Les envois au oui (B8) : une campagne.
      case 'envoyee': return t(`part à ${r.destinataires} contact(s)`, `sending to ${r.destinataires} contact(s)`);
      case 'programmee': return t('programmée à sa date', 'scheduled for its date');
      case 'reprise': return t(`reprise : ${r.destinataires} contact(s) en attente la reçoivent`, `resumed: ${r.destinataires} waiting contact(s) receive it`);
      case 'deja_partie': return t('déjà partie : rien n’a été renvoyé', 'had already left: nothing was sent again');
      // Une suppression de contacts acceptée avant le 2026-12-17 : plus aucune ne se propose (`ResultatAction`).
      case 'supprimes': return t(`${r.contacts} contact(s) supprimé(s)`, `${r.contacts} contact(s) deleted`);
      // Le consentement posé en masse (B10, livraison 7g-4) : les mots de la liste des contacts (« Passer en opt-in »).
      case 'consentement_pose': {
        const statut = r.accord === 'opted_in' ? 'opt-in' : 'opt-out';
        return t(
          `${r.contacts} contact(s) passé(s) en ${statut}${r.stopsGardes > 0 ? `, ${r.stopsGardes} STOP gardé(s)` : ''}`,
          `${r.contacts} contact(s) marked as ${r.accord === 'opted_in' ? 'opted in' : 'opted out'}${r.stopsGardes > 0 ? `, ${r.stopsGardes} STOP kept` : ''}`,
        );
      }
      case 'consentement_deja_pose': return t('déjà fait : rien n’a été écrit de plus', 'already done: nothing more was written');
      // Les messages d'une conversation (B10, livraison 2b).
      case 'effacee': return t(`${r.messages} message(s) effacé(s)`, `${r.messages} message(s) erased`);
      case 'deja_effacee': return t('déjà effacés : rien n’a été effacé de plus', 'already erased: nothing more was erased');
      // Un agent IA (B10, livraison 3b).
      case 'agent_supprime': return t('supprimé', 'deleted');
      case 'agent_deja_supprime': return t('déjà supprimé : rien n’a été refait', 'already deleted: nothing was done again');
      // Un destinataire de campagne renvoyé (B10, livraison 5a).
      case 'renvoye': return t('renvoyé', 'sent again');
      case 'deja_repris': return t('déjà repris : rien n’a été renvoyé de plus', 'already taken up: nothing more was sent');
      // Un modèle ou un scénario envoyé à une personne (B8, livraison 2).
      case 'envoye': return t('envoyé', 'sent');
      // Les gestes payants de l'offre (B10, livraison 6a).
      case 'quantite_changee': return t(`appliqué : ${r.quantite} désormais`, `applied: ${r.quantite} now`);
      case 'paiement_a_regler': return t('à payer sur la page de Stripe, que voici', 'to be paid on the Stripe page below');
      case 'resiliation_programmee': return r.finPrevueLe === null
        ? t('résiliée', 'cancelled')
        : t(`résiliée : elle s’arrête le ${date(r.finPrevueLe)}`, `cancelled: it ends on ${date(r.finPrevueLe)}`);
      case 'resiliation_annulee': return t('résiliation annulée : la formule Pro continue', 'cancellation withdrawn: the Pro plan goes on');
      case 'pro_demarre': return r.paye
        ? t('démarrée : le premier paiement est fait', 'started: the first payment is made')
        : t('démarrée : le premier paiement est en cours chez Stripe', 'started: the first payment is in progress at Stripe');
      case 'pro_deja_demarre': return t('déjà payée : rien n’a été prélevé de plus', 'already paid: nothing more was charged');
      // D'une formule payée à l'autre : le Solo programmé à l'échéance. `formule_changee`, la différence débitée au clic, vient de
      // l'API d'avant la page de Stripe : la console se publie avant elle, et une page déjà cliquée le garde.
      case 'formule_changee': return t('payée : votre espace passe en formule Pro dans quelques instants', 'paid: your workspace moves to Pro in a few moments');
      case 'descente_programmee': return r.finPrevueLe === null
        ? t('programmé : votre espace passe en formule Solo à la fin de la période en cours', 'scheduled: your workspace moves to Solo at the end of the current period')
        : t(`programmé : votre espace passe en formule Solo le ${date(r.finPrevueLe)}`, `scheduled: your workspace moves to Solo on ${date(r.finPrevueLe)}`);
      case 'formule_deja_changee': return t('déjà fait : rien n’a été débité de plus', 'already done: nothing more was charged');
      // Les révocations du compte (B10, livraison 6b).
      case 'revoquee': return t('révoquée', 'revoked');
      case 'deja_revoquee': return t('déjà révoquée : rien n’a été refait', 'already revoked: nothing was done again');
      // L'équipe (B10, livraison 6c).
      case 'invite': return r.emailEnvoye
        ? t('invitation envoyée', 'invitation sent')
        : t('invitation créée, son e-mail n’est pas parti : copiez son lien dans Compte & équipe', 'invitation created, its e-mail was not sent: copy its link in Account & team');
      case 'deja_invite': return t('invitation déjà créée : si son e-mail n’est pas arrivé, copiez son lien dans Compte & équipe', 'invitation already created: if its e-mail did not arrive, copy its link in Account & team');
      case 'admin_nomme': return t('nommé administrateur', 'made an administrator');
      case 'deja_admin': return t('déjà administrateur : rien n’a été refait', 'already an administrator: nothing was done again');
      case 'membre_reactive': return t('compte réactivé', 'account reactivated');
      case 'deja_actif': return t('déjà actif : rien n’a été refait', 'already active: nothing was done again');
      case 'membre_retire': return t('compte supprimé', 'account deleted');
      case 'deja_retire': return t('déjà supprimé : rien n’a été refait', 'already deleted: nothing was done again');
      // Le numéro (B10, livraison 6d).
      case 'delie': return t(`délié : ${r.campagnesEnPause} campagne(s) en pause`, `unlinked: ${r.campagnesEnPause} campaign(s) paused`);
      case 'relie': return t(
        `relié : ${r.campagnesReprises} campagne(s) reprise(s), ${r.campagnesReprogrammees} reprogrammée(s)`,
        `linked: ${r.campagnesReprises} campaign(s) resumed, ${r.campagnesReprogrammees} rescheduled`,
      );
      case 'deconnecte': return t(
        `déconnecté : ${r.conversations} conversation(s) effacée(s), ${r.campagnesArretees} campagne(s) arrêtée(s)`,
        `disconnected: ${r.conversations} conversation(s) erased, ${r.campagnesArretees} campaign(s) stopped`,
      ) + (r.echecsMeta > 0 ? ` ${t(...META_N_A_PAS_TOUT_ACCEPTE)}` : '');
      case 'deja_delie': return t('déjà délié : rien n’a été refait', 'already unlinked: nothing was done again');
      case 'deja_relie': return t('déjà relié : rien n’a été refait', 'already linked: nothing was done again');
      case 'deja_deconnecte': return t('déjà déconnecté : rien n’a été refait', 'already disconnected: nothing was done again');
      case 'webhook_modifie': return t('modifié', 'changed');
      case 'webhook_deja_modifie': return t('déjà modifié : rien n’a été refait', 'already changed: nothing was done again');
      case 'webhook_supprime': return t('supprimé', 'deleted');
      case 'webhook_deja_supprime': return t('déjà supprimé : rien n’a été refait', 'already deleted: nothing was done again');
      case 'secret_retire': return t('secret retiré', 'secret removed');
      case 'secret_deja_retire': return t('déjà sans secret : rien n’a été refait', 'already without a secret: nothing was done again');
      case 'boite_supprimee': return t('boîte supprimée', 'mailbox deleted');
      case 'boite_deja_supprimee': return t('déjà supprimée : rien n’a été refait', 'already deleted: nothing was done again');
      case 'modele_email_modifie': return t('modèle modifié', 'template changed');
      case 'modele_email_deja_modifie': return t('déjà modifié : rien n’a été refait', 'already changed: nothing was done again');
      case 'modele_email_supprime': return t('modèle supprimé', 'template deleted');
      case 'modele_email_deja_supprime': return t('déjà supprimé : rien n’a été refait', 'already deleted: nothing was done again');
      case 'formulaire_publie': return t('formulaire publié', 'form published');
      case 'formulaire_deja_publie': return t('déjà publié : rien n’a été refait', 'already published: nothing was done again');
      case 'formulaire_retire': return t('formulaire retiré', 'form withdrawn');
      case 'formulaire_deja_retire': return t('déjà retiré : rien n’a été refait', 'already withdrawn: nothing was done again');
      case 'automation_modifiee': return t('automation réglée', 'automation set');
      case 'automation_deja_modifiee': return t('déjà réglée : rien n’a été refait', 'already set: nothing was done again');
      case 'connecteur_modifie': return t('adresse du système changée', 'system address changed');
      case 'connecteur_deja_modifie': return t('déjà changée : rien n’a été refait', 'already changed: nothing was done again');
      case 'scenario_supprime': return t('scénario supprimé', 'scenario deleted');
      case 'scenario_deja_supprime': return t('déjà supprimé : rien n’a été refait', 'already deleted: nothing was done again');
      case 'bulle_supprimee': return t('bulle supprimée', 'widget deleted');
      case 'bulle_deja_supprimee': return t('déjà supprimée : rien n’a été refait', 'already deleted: nothing was done again');
      case 'post_publie': return t('publié sur la chaîne', 'posted on the channel');
      case 'post_deja_publie': return t('déjà paru : rien n’a été republié', 'already posted: nothing was posted again');
      case 'post_publie_bouton_eteint': return t('publié, mais son bouton est resté éteint : rallumez-le dans l’onglet Publications', 'posted, but its button stayed off: turn it back on in the Posts tab');
      case 'mba_publie': return t(`envoyé chez Meta : ${r.gestes} changement(s)`, `sent to Meta: ${r.gestes} change(s)`);
      case 'mba_deja_publie': return t('déjà chez Meta : rien n’a été renvoyé', 'already at Meta: nothing was sent again');
    }
  };

  return (
    <div className="max-w-formulaire space-y-6">
      <div>
        <TitrePage>{t('Préparé par votre IA, à votre clic', 'Prepared by your AI, awaiting your click')}</TitrePage>
        <IntroPage>{t('Voici ce que le bouton va faire. Rien n’est fait avant votre clic.', 'Here is what the button will do. Nothing happens before your click.')}</IntroPage>
      </div>

      {id === null && (
        <p className="rounded-carte border border-ink-200 bg-white p-5 text-sm text-ink-700">
          {t('Ce lien est incomplet : demandez à votre IA de vous le redonner.', 'This link is incomplete: ask your AI to give it to you again.')}
        </p>
      )}

      {erreur && <p className="rounded-controle bg-danger-50 px-3 py-2 text-sm text-danger-700" data-testid="mise-en-ligne-erreur">{erreur}</p>}

      {id !== null && vue === null && erreur === null && <Squelette />}

      {vue && (
        <div className="space-y-4 rounded-carte border border-ink-200 bg-white p-5">
          <ul className="list-disc space-y-2 pl-5 text-sm text-ink-700" data-testid="mise-en-ligne-recapitulatif">
            {vue.recapitulatif.map((ligne) => <li key={ligne}>{ligne}</li>)}
          </ul>

          {/* L'effacement des messages d'une conversation (B10, livraison 2b) : l'admin la voit avant de cliquer. */}
          {vue.actions.filter((a) => a.conversation !== undefined).map((a) => (
            <p key={a.conversation} className="text-sm">
              <Link href={`/inbox?c=${a.conversation}`} className="font-medium text-brand-600 hover:underline" data-testid="mise-en-ligne-conversation">
                {t('Voir la conversation dans l’Inbox', 'See the conversation in the inbox')}
              </Link>
            </p>
          ))}

          {vue.etat === 'proposee' && (
            <div className="space-y-2">
              {/* Ce bouton attend un clic : le panneau du CSM ne quitte pas la page d'office (`data-oui-attend`, relecture du lot 6). */}
              <Bouton enCours={enCours} disabled={enCours || !arme} onClick={() => { void cliquer(); }} data-testid="mise-en-ligne-bouton" data-oui-attend="">
                {enCours ? t('En cours…', 'Working…') : vue.libelle}
              </Bouton>
              <p className="text-xs text-ink-500">
                {t('Ce bouton sert une fois, jusqu’au', 'This button works once, until')} {date(vue.expireLe)}.
              </p>
            </div>
          )}

          {vue.etat === 'remplacee' && (
            <p className="text-sm text-ink-700" data-testid="mise-en-ligne-remplacee">{t('Une demande plus récente règle la même automation, ou qui répond au client : ce bouton est remplacé. Utilisez le dernier bouton que votre IA vous a donné.', 'A more recent request sets the same automation, or who answers the customer: this button is replaced. Use the latest button your AI gave you.')}</p>
          )}

          {vue.etat === 'expiree' && (
            <p className="text-sm text-ink-700">{t('Ce bouton a expiré : demandez à votre IA de le préparer à nouveau.', 'This button has expired: ask your AI to prepare it again.')}</p>
          )}

          {vue.etat === 'en_cours' && (
            <p className="text-sm text-ink-700">{t('C’est en cours. Rechargez la page dans un instant.', 'It is running. Reload the page in a moment.')}</p>
          )}

          {vue.etat === 'interrompue' && (
            <div className="space-y-2">
              <p className="text-sm text-ink-700">
                {t('Une panne l’a interrompu. Reprenez : il repart après la dernière action faite, sans rien refaire ni renvoyer.', 'An outage interrupted it. Resume: it starts again after the last action done, without redoing or resending anything.')}
              </p>
              <Bouton enCours={enCours} disabled={enCours || !arme} onClick={() => { void cliquer(); }} data-testid="mise-en-ligne-reprendre" data-oui-attend="">
                {t('Reprendre', 'Resume')}
              </Bouton>
            </div>
          )}

          {vue.etat === 'faite' && (vue.actions.some((a) => a.resultat?.ok === true && a.resultat.etat === 'paiement_a_regler')
            ? (
              <p className="rounded-controle bg-alerte-50 px-3 py-2 text-sm text-alerte-800" data-testid="mise-en-ligne-a-payer">
                {t('Il reste à payer : ouvrez la page de Stripe avec le lien ci-dessous. Rien n’est payé avant.', 'Payment is still due: open the Stripe page with the link below. Nothing is paid before.')}
              </p>
            )
            : (
              <p className="rounded-carte border border-succes-200 bg-succes-50 px-4 py-3 text-sm text-succes-700" data-testid="mise-en-ligne-faite">
                {t('C’est fait. Votre IA peut maintenant vérifier le résultat.', 'Done. Your AI can now check the result.')}
              </p>
            ))}

          {vue.etat === 'echouee' && (
            <p className="rounded-controle bg-danger-50 px-3 py-2 text-sm text-danger-700">
              {vue.actions.some((a) => a.resultat !== null && !a.resultat.ok && lienDePaiement(a.resultat) !== null)
                // Un changement de formule redemandé ne se facturerait pas deux fois : Stripe annule la facture qui attend (l'API d'avant la page de Stripe).
                ? vue.actions.some((a) => a.type === 'changer_formule')
                  ? t('Le paiement attend sur sa facture : réglez-la avec le lien ci-dessous, la formule Pro suivra.', 'The payment is waiting on its invoice: pay it with the link below, and Pro will follow.')
                  : t('Le paiement attend sur sa facture : réglez-la avec le lien ci-dessous. Ne redemandez pas de bouton, l’ajout serait facturé une seconde fois.', 'The payment is waiting on its invoice: pay it with the link below. Do not ask for a new button, the addition would be charged a second time.')
                : t('Il s’est arrêté sur un refus : ce qui suit n’a pas été fait. Demandez à votre IA de corriger, puis de vous redonner un bouton.', 'It stopped on a refusal: what follows was not done. Ask your AI to fix it, then to give you a new button.')}
            </p>
          )}

          {vue.etat !== 'proposee' && vue.etat !== 'expiree' && vue.etat !== 'remplacee' && (
            <ul className="space-y-1 text-sm text-ink-700" data-testid="mise-en-ligne-actions">
              {vue.actions.map((a, i) => {
                // Un paiement à faire chez Stripe, que l'administrateur règle lui-même.
                const lien = lienDePaiement(a.resultat);
                return (
                  <li key={`${a.type}-${a.scenario ?? a.campagne ?? ''}-${i}`}>
                    <span className="font-medium">{a.nom}</span> : {etatAction(a.resultat)}
                    {lien !== null && (
                      <>
                        {' '}
                        <a href={lien} className="font-medium text-brand-700 underline" data-testid="mise-en-ligne-paiement">
                          {a.resultat?.ok ? t('Payer sur Stripe', 'Pay on Stripe') : t('Régler la facture', 'Pay the invoice')}
                        </a>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
