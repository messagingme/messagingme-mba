'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useLocale, useT } from '@/lib/i18n';
import { formatDate, hourMin } from '@/lib/day';
import { inputCls } from '@/lib/ui';
import { Bouton, classesBouton } from '@/components/Bouton';
import { useConfirmation } from '@/components/Confirmation';
import { routeInconnue } from '@/lib/canaux-services';
import {
  brancherKlaviyo, debrancherKlaviyo, lireKlaviyo, reglerSignauxKlaviyo, suivreSegmentsKlaviyo, synchroniserKlaviyo,
  type IntegrationKlaviyoVue, type SignauxKlaviyoVue,
} from '@/lib/api-klaviyo';
import { TESTID_CSM } from '@/lib/partage/cibles-console';

/** Une synchronisation qui tourne : le volet la relit à ce rythme, jusqu'à sa fin. */
const RELECTURE_MS = 10_000;

/**
 * LE VOLET « KLAVIYO » DE TOOLS > INTÉGRATIONS. Trois usages, l'un sous l'autre :
 * - l'envoi depuis un flow (lot A, 2026-12-04) : rien ne se branche, un flow Klaviyo appelle l'API ; le volet oriente
 *   vers la page qui fabrique ce qu'on colle dans le flow, et vers la fiche du centre d'aide ;
 * - les segments (lot B, livraison B1-console) : la clé privée collée avec l'attestation du consentement des profils, les
 *   segments suivis (20 au plus), « Synchroniser maintenant », le débranchement (`SegmentsKlaviyo`) ;
 * - les événements WhatsApp (lot C, livraison C1-console) : la remontée des signaux vers les profils Klaviyo connus
 *   (`EvenementsKlaviyo`), sur l'annonce de l'API.
 */
export function IntegrationKlaviyo({ tenantId }: { tenantId: string }) {
  const t = useT();
  return (
    <div className="space-y-4" data-testid="integration-klaviyo">
      <div className="flex items-center justify-between gap-4" data-testid="klaviyo-envoi-flow">
        <span className="min-w-0 flex-1 text-sm text-ink-700">
          {t(
            'Un flow Klaviyo envoie un modèle WhatsApp, ou lance un scénario : préparez l’adresse, la clé et le corps à coller dans son action Webhook.',
            'A Klaviyo flow sends a WhatsApp template, or starts a scenario: prepare the address, the key and the body to paste into its Webhook action.',
          )}
        </span>
        <Link href="/automations/klaviyo" className={classesBouton('secondaire', 'petite', 'shrink-0 whitespace-nowrap')}>
          {t('Automation Klaviyo', 'Klaviyo automation')}
        </Link>
      </div>
      <SegmentsKlaviyo tenantId={tenantId} />
      <a
        href={t('https://app.messagingme.fr/aide/envoyer-un-whatsapp-depuis-un-flow-klaviyo/', 'https://app.messagingme.fr/en/help/send-whatsapp-from-a-klaviyo-flow/')}
        target="_blank" rel="noopener noreferrer" data-testid="klaviyo-guide"
        className="inline-block text-sm font-medium text-brand-600 hover:underline"
      >
        {t('Le guide pas à pas', 'The step-by-step guide')}
      </a>
    </div>
  );
}

/**
 * LES SEGMENTS KLAVIYO (lot B ; les routes : `src/http/klaviyo.ts`). Non branché, ou la clé refusée par Klaviyo : le champ
 * de la clé privée et la case d'attestation, dont la phrase vient du serveur (`texteAttestation`, celle qu'il historisera
 * mot pour mot). Branché : l'état de la synchronisation, les segments à cocher, « Synchroniser maintenant », le
 * débranchement (confirmé : la clé, les segments et leurs membres partent), et la section des événements WhatsApp du
 * lot C (`EvenementsKlaviyo`), qui reçoit le formulaire de clé pour remplacer une clé sans attendre un refus.
 *
 * 🔴 LA CLÉ NE REVIENT JAMAIS À L'ÉCRAN : le serveur ne la rend pas, et celle qu'on vient de coller est effacée du champ
 * dès le branchement. ⚠️ `autoComplete="new-password"`, pas `off` : Chrome ignore `off` sur un champ mot de passe, et y
 * remplirait le mot de passe de la console.
 * Rien quand l'API est plus ancienne que l'écran (404 du routeur).
 */
function SegmentsKlaviyo({ tenantId }: { tenantId: string }) {
  const t = useT();
  const { locale } = useLocale();
  const confirmer = useConfirmation();
  const [vue, setVue] = useState<IntegrationKlaviyoVue | null | 'absente' | 'erreur'>(null);
  const [cle, setCle] = useState('');
  const [atteste, setAtteste] = useState(false);
  const [choix, setChoix] = useState<Set<string> | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [message, setMessage] = useState<{ genre: 'ok' | 'erreur'; texte: string } | null>(null);
  const [tour, setTour] = useState(0);

  const relire = useCallback(() => lireKlaviyo(tenantId)
    .then((v) => setVue(v))
    .catch((e: unknown) => setVue(routeInconnue(e) ? 'absente' : 'erreur'))
    .finally(() => setTour((n) => n + 1)), [tenantId]);

  useEffect(() => { void relire(); }, [relire]);
  const v = vue !== null && vue !== 'absente' && vue !== 'erreur' ? vue : null;
  useEffect(() => {
    if (!v?.synchro.enCours) return undefined;
    const minuterie = setTimeout(() => { void relire(); }, RELECTURE_MS);
    return () => clearTimeout(minuterie);
  }, [v?.synchro.enCours, tour, relire]);

  if (vue === 'absente') return null;
  const date = (iso: string): string => `${formatDate(iso, locale)} ${hourMin(iso, locale)}`;
  const echec = (e: unknown, repli: string) => setMessage({ genre: 'erreur', texte: e instanceof Error ? e.message : repli });

  const geste = async (travail: () => Promise<void>): Promise<void> => {
    setEnCours(true);
    setMessage(null);
    try {
      await travail();
    } finally {
      setEnCours(false);
    }
  };

  const brancher = () => geste(async () => {
    // Une clé qui en remplace une autre n'est pas un premier branchement : le message ne redit pas « cochez les segments ».
    const remplacee = v?.branchee === true;
    try {
      setVue(await brancherKlaviyo(tenantId, cle.trim(), locale === 'en' ? 'en' : 'fr'));
      setCle('');
      setAtteste(false);
      setChoix(null);
      setMessage({ genre: 'ok', texte: remplacee
        ? t('Clé remplacée : la synchronisation et l’envoi des événements reprennent avec elle.', 'Key replaced: the sync and the sending of events resume with it.')
        : t(
          'Klaviyo est branché : la liste de vos segments se lit en arrière-plan, puis cochez ceux à suivre.',
          'Klaviyo is connected: your segments list is read in the background, then tick the ones to follow.',
        ) });
    } catch (e: unknown) {
      echec(e, t('Branchement impossible', 'Unable to connect'));
    }
  });

  const synchroniser = () => geste(async () => {
    try {
      const { vue: rendue, lancee } = await synchroniserKlaviyo(tenantId);
      setVue(rendue);
      setMessage({ genre: 'ok', texte: lancee
        ? t('La synchronisation tourne en arrière-plan.', 'The sync runs in the background.')
        : t('Une synchronisation tourne déjà.', 'A sync is already running.') });
    } catch (e: unknown) {
      echec(e, t('Synchronisation impossible', 'Unable to sync'));
    }
  });

  /** La remontée des signaux (lot C) : l'interrupteur et l'option du résumé, un geste chacun, et son message à lui. */
  const regler = (r: { actifs: boolean; resume: boolean }, quoi: 'actifs' | 'resume') => geste(async () => {
    try {
      setVue(await reglerSignauxKlaviyo(tenantId, r));
      const messages = {
        actifs: r.actifs
          ? t('Les événements WhatsApp partent vers Klaviyo.', 'WhatsApp events now go to Klaviyo.')
          : t('Les événements WhatsApp ne partent plus vers Klaviyo.', 'WhatsApp events no longer go to Klaviyo.'),
        resume: r.resume
          ? t('Le résumé des conversations analysées part avec les événements.', 'The summary of analyzed conversations goes with the events.')
          : t('Le résumé des conversations ne part plus.', 'The conversation summary no longer goes out.'),
      };
      setMessage({ genre: 'ok', texte: messages[quoi] });
    } catch (e: unknown) {
      echec(e, t('Réglage impossible', 'Unable to save'));
    }
  });

  const debrancher = async () => {
    if (!(await confirmer({ titre: t('Débrancher Klaviyo', 'Disconnect Klaviyo'), message: t(
      'Débrancher Klaviyo ? La clé, les segments suivis et leurs membres seront effacés, et l’envoi des événements WhatsApp s’arrête (ses comptes repartent de zéro). Les contacts déjà créés restent dans votre espace.',
      'Disconnect Klaviyo? The key, the followed segments and their members will be erased, and sending WhatsApp events stops (its counts start again from zero). Contacts already created stay in your workspace.',
    ), confirmer: t('Débrancher', 'Disconnect') }))) return;
    await geste(async () => {
      try {
        setVue(await debrancherKlaviyo(tenantId));
        setChoix(null);
      } catch (e: unknown) {
        echec(e, t('Débranchement impossible', 'Unable to disconnect'));
      }
    });
  };

  const formulaire = (refusee: boolean) => (
    <div className="space-y-3" data-testid={TESTID_CSM.klaviyoBrancher}>
      <label className="block text-sm text-ink-900">
        {t('Clé privée Klaviyo', 'Klaviyo private key')}
        <input
          type="password" autoComplete="new-password" placeholder="pk_…" value={cle} disabled={enCours}
          onChange={(e) => setCle(e.target.value)} data-testid="klaviyo-cle" className={`${inputCls} mt-1`}
        />
        <span className="mt-1 block text-xs text-ink-500">
          {t(
            'Dans Klaviyo : Settings > API keys > Create Private API Key, avec Segments et Profiles en lecture (Read Access), et Events en accès complet (Full Access) pour envoyer les événements WhatsApp.',
            'In Klaviyo: Settings > API keys > Create Private API Key, with Segments and Profiles read access, and Events full access to send WhatsApp events.',
          )}
        </span>
      </label>
      <label className="flex items-start gap-2 text-sm text-ink-900">
        <input
          type="checkbox" className="mt-0.5 h-4 w-4 rounded-controle border-ink-300" checked={atteste} disabled={enCours}
          onChange={(e) => setAtteste(e.target.checked)} data-testid="klaviyo-attestation"
        />
        <span>{v?.texteAttestation[locale === 'en' ? 'en' : 'fr']}</span>
      </label>
      <Bouton type="button" taille="petite" disabled={enCours || cle.trim() === '' || !atteste} onClick={() => void brancher()} data-testid="klaviyo-brancher">
        {refusee ? t('Remplacer la clé', 'Replace the key') : t('Brancher Klaviyo', 'Connect Klaviyo')}
      </Bouton>
    </div>
  );

  const corps = (() => {
    if (vue === null) return <p className="text-sm text-ink-500">{t('Lecture…', 'Loading…')}</p>;
    if (vue === 'erreur' || v === null) return <p className="text-sm text-ink-500">{t('État inconnu : la lecture a échoué.', 'Unknown state: the read failed.')}</p>;
    if (!v.branchee) return formulaire(false);

    const listes = v.segments.filter((s) => !s.absent);
    const suivisLus = new Set(listes.filter((s) => s.suivi).map((s) => s.segmentId));
    const coches = choix ?? suivisLus;
    const change = coches.size !== suivisLus.size || [...coches].some((id) => !suivisLus.has(id));
    const basculer = (id: string) => {
      const suivant = new Set(coches);
      if (suivant.has(id)) suivant.delete(id);
      else if (suivant.size < v.segmentsMax) suivant.add(id);
      setChoix(suivant);
    };
    const enregistrer = () => geste(async () => {
      try {
        const { vue: rendue, lancee } = await suivreSegmentsKlaviyo(tenantId, [...coches]);
        setVue(rendue);
        setChoix(null);
        setMessage({ genre: 'ok', texte: coches.size === 0
          ? t('Plus aucun segment suivi.', 'No segment followed any more.')
          : lancee
            ? t('Segments suivis enregistrés : la lecture de leurs profils tourne en arrière-plan.', 'Followed segments saved: reading their profiles runs in the background.')
            : t('Segments suivis enregistrés : ils seront lus à la prochaine synchronisation.', 'Followed segments saved: they will be read at the next sync.') });
      } catch (e: unknown) {
        echec(e, t('Réglage impossible', 'Unable to save'));
      }
    });
    const disparus = v.segments.filter((s) => s.absent && s.suivi);

    return (
      <div className="space-y-3">
        {v.etat === 'cle_refusee' ? (
          <>
            <p className="rounded-controle border border-danger-500 px-3 py-2 text-sm text-danger" data-testid="klaviyo-cle-refusee">
              {t(
                'Klaviyo a refusé la clé (révoquée, ou sans les droits de lecture) : collez une nouvelle clé privée. Vos segments et leurs membres sont gardés.',
                'Klaviyo rejected the key (revoked, or without read access): paste a new private key. Your segments and their members are kept.',
              )}
            </p>
            {formulaire(true)}
          </>
        ) : (
          <p className="text-sm text-ink-500" data-testid="klaviyo-synchro">
            {v.synchro.enCours
              ? t('Synchronisation en cours…', 'Sync in progress…')
              : v.synchro.synchroLe
                ? t(
                  `Dernière synchronisation le ${date(v.synchro.synchroLe)} : ${v.synchro.profilsLus} profils lus, ${v.synchro.fichesCreees} contacts créés.`,
                  `Last sync on ${date(v.synchro.synchroLe)}: ${v.synchro.profilsLus} profiles read, ${v.synchro.fichesCreees} contacts created.`,
                )
                : t('Branché : la première synchronisation lit vos segments.', 'Connected: the first sync reads your segments.')}
          </p>
        )}
        {v.synchro.refus && v.etat !== 'cle_refusee' && (
          <p className="rounded-controle border border-danger-500 px-3 py-2 text-sm text-danger" data-testid="klaviyo-synchro-refus">{v.synchro.refus.message}</p>
        )}
        {v.attestation && (
          <p className="text-xs text-ink-500" data-testid="klaviyo-attestation-en-vigueur">
            {v.attestation.email
              ? t(`Consentement des profils attesté le ${date(v.attestation.le)} par ${v.attestation.email}.`, `Profile consent confirmed on ${date(v.attestation.le)} by ${v.attestation.email}.`)
              : t(`Consentement des profils attesté le ${date(v.attestation.le)}.`, `Profile consent confirmed on ${date(v.attestation.le)}.`)}
          </p>
        )}

        <div className="space-y-1" data-testid={TESTID_CSM.klaviyoSegments}>
          <p className="text-sm font-medium text-ink-900">
            {t(`Segments Klaviyo à suivre, ${v.segmentsMax} au plus`, `Klaviyo segments to follow, ${v.segmentsMax} at most`)}
          </p>
          <p className="text-xs text-ink-500">
            {t(
              'Leurs profils au mobile utilisable deviennent des contacts, relus chaque jour : vous les ciblez dans vos campagnes.',
              'Their profiles with a usable mobile become contacts, read again every day: you target them in your campaigns.',
            )}
          </p>
          {listes.length === 0 ? (
            <p className="text-sm text-ink-500" data-testid="klaviyo-segments-aucun">
              {t('Aucun segment lu dans votre compte Klaviyo : la prochaine synchronisation les liste.', 'No segment read in your Klaviyo account yet: the next sync lists them.')}
            </p>
          ) : (
            <ul className="space-y-0.5">
              {listes.map((s) => (
                <li key={s.segmentId}>
                  <label className="flex items-start gap-2 text-sm text-ink-700">
                    <input
                      type="checkbox" className="mt-0.5" checked={coches.has(s.segmentId)} disabled={enCours}
                      onChange={() => basculer(s.segmentId)} data-testid="klaviyo-segment"
                    />
                    <span>
                      {s.nom}
                      {s.suivi && (
                        <span className="text-ink-400">
                          {s.luLe
                            ? ` · ${t(`${s.fiches} contacts`, `${s.fiches} contacts`)} · ${t(`lu le ${formatDate(s.luLe, locale)}`, `read on ${formatDate(s.luLe, locale)}`)}`
                              + (s.sansMobile > 0 ? ` · ${t(`${s.sansMobile} sans mobile`, `${s.sansMobile} without a mobile`)}` : '')
                              + (s.horsLimite > 0 ? ` · ${t(`${s.horsLimite} au-delà de la limite de votre offre`, `${s.horsLimite} beyond your plan’s limit`)}` : '')
                              + (s.partiel ? t(', dernière lecture inachevée', ', last reading unfinished') : '')
                            : ` · ${t('pas encore lu', 'not read yet')}`}
                        </span>
                      )}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          {disparus.length > 0 && (
            <p className="text-xs text-ink-500" data-testid="klaviyo-segments-disparus">
              {t(
                `Supprimé chez Klaviyo, plus suivi : ${disparus.map((s) => s.nom).join(', ')}.`,
                `Deleted in Klaviyo, no longer followed: ${disparus.map((s) => s.nom).join(', ')}.`,
              )}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {change && (
            <Bouton type="button" taille="petite" disabled={enCours} onClick={() => void enregistrer()} data-testid="klaviyo-segments-enregistrer">
              {t('Enregistrer les segments suivis', 'Save the followed segments')}
            </Bouton>
          )}
          {v.etat === 'branchee' && (
            <Bouton type="button" taille="petite" variante="secondaire" disabled={enCours || v.synchro.enCours} onClick={() => void synchroniser()} data-testid="klaviyo-synchroniser">
              {t('Synchroniser maintenant', 'Sync now')}
            </Bouton>
          )}
          <Bouton type="button" taille="petite" variante="secondaire" disabled={enCours} onClick={() => void debrancher()} data-testid={TESTID_CSM.klaviyoDebrancher}>
            {t('Débrancher', 'Disconnect')}
          </Bouton>
        </div>

        {v.signaux && (
          <EvenementsKlaviyo
            s={v.signaux} enCours={enCours} date={date} regler={(r, quoi) => void regler(r, quoi)}
            // Une clé refusée par la synchronisation montre déjà son formulaire en tête : pas deux.
            formulaireCle={v.etat === 'branchee' ? formulaire(true) : null}
          />
        )}
      </div>
    );
  })();

  return (
    <div className="space-y-3 border-t border-ink-100 pt-4" data-testid="klaviyo-segments-volet">
      <p className="text-sm text-ink-700">
        {t(
          'Vos segments Klaviyo deviennent des audiences WhatsApp : branchez votre compte avec une clé privée, puis choisissez les segments à suivre.',
          'Your Klaviyo segments become WhatsApp audiences: connect your account with a private key, then choose the segments to follow.',
        )}
      </p>
      {corps}
      {message && (
        <p className={`text-sm ${message.genre === 'ok' ? 'text-ink-700' : 'text-danger'}`} data-testid="klaviyo-message">{message.texte}</p>
      )}
    </div>
  );
}

/**
 * LES ÉVÉNEMENTS WHATSAPP DANS KLAVIYO (lot C, livraison C1-console ; la route : `PUT .../klaviyo/signaux`). Montrés
 * seulement sur l'annonce de l'API (`signaux`). Chaque événement part sur le profil Klaviyo CONNU du contact (relié par les
 * segments suivis), jamais un profil créé : le texte le dit, et le compte des signaux sans profil le rappelle. Une remontée
 * suspendue (clé refusée, ou sans le droit Events) se lève en collant une nouvelle clé ; « Remplacer la clé » le permet
 * aussi sans attendre un refus (une clé branchée sans le droit Events). `formulaireCle` à `null` : la clé refusée par la
 * synchronisation montre déjà son formulaire en tête de carte, et la section y renvoie.
 */
function EvenementsKlaviyo({ s, enCours, date, regler, formulaireCle }: {
  s: SignauxKlaviyoVue;
  enCours: boolean;
  date: (iso: string) => string;
  regler: (r: { actifs: boolean; resume: boolean }, quoi: 'actifs' | 'resume') => void;
  formulaireCle: React.ReactNode;
}) {
  const t = useT();
  const [remplacer, setRemplacer] = useState(false);
  const enTete = formulaireCle === null;
  const ou = enTete ? t('en haut de la carte', 'at the top of the card') : t('ci-dessous', 'below');
  return (
    <div className="space-y-2 border-t border-ink-100 pt-3" data-testid="klaviyo-evenements">
      <p className="text-sm font-medium text-ink-900">{t('Événements WhatsApp dans Klaviyo', 'WhatsApp events in Klaviyo')}</p>
      <p className="text-xs text-ink-500">
        {t(
          'Réponse, message lu, lien cliqué, désabonnement, conversation analysée : chaque événement arrive dans l’activité du profil Klaviyo du contact, pour vos flows et vos segments. Seulement pour les contacts que Klaviyo connaît déjà, ceux de vos segments suivis : aucun profil n’est créé.',
          'Reply, message read, link clicked, unsubscribe, conversation analyzed: each event lands in the activity of the contact’s Klaviyo profile, for your flows and segments. Only for contacts Klaviyo already knows, those of your followed segments: no profile is created.',
        )}
      </p>
      <label className="flex items-start gap-2 text-sm text-ink-900">
        <input
          type="checkbox" className="mt-0.5" checked={s.actifs} disabled={enCours}
          onChange={(e) => regler({ actifs: e.target.checked, resume: s.resume }, 'actifs')} data-testid="klaviyo-evenements-actifs"
        />
        <span>{t('Envoyer les événements WhatsApp à Klaviyo', 'Send WhatsApp events to Klaviyo')}</span>
      </label>
      <label className="flex items-start gap-2 text-sm text-ink-700">
        <input
          type="checkbox" className="mt-0.5" checked={s.resume} disabled={enCours || !s.actifs}
          onChange={(e) => regler({ actifs: s.actifs, resume: e.target.checked }, 'resume')} data-testid="klaviyo-evenements-resume"
        />
        <span>
          {t(
            'Joindre le résumé de chaque conversation analysée : il contient des propos de vos clients.',
            'Attach the summary of each analyzed conversation: it contains your customers’ words.',
          )}
        </span>
      </label>
      {s.refus ? (
        <div className="space-y-3">
          <p className="rounded-controle border border-danger-500 px-3 py-2 text-sm text-danger" data-testid="klaviyo-evenements-refus">
            {s.refus.cause === 'droits'
              ? t(
                `La clé Klaviyo n’a pas le droit d’écrire des événements : ils ne partent plus. Créez une clé avec Events en accès complet (Full Access), en plus de Segments et Profiles en lecture, puis collez-la ${ou}.`,
                `The Klaviyo key may not write events: they no longer go out. Create a key with Events full access, on top of Segments and Profiles read access, then paste it ${ou}.`,
              )
              : t(
                `Klaviyo a refusé la clé : les événements ne partent plus. Collez une nouvelle clé privée ${ou}.`,
                `Klaviyo rejected the key: events no longer go out. Paste a new private key ${ou}.`,
              )}
          </p>
          {formulaireCle}
        </div>
      ) : !enTete && (
        <div className="space-y-3">
          <button
            type="button" className="text-xs font-medium text-brand-600 hover:underline" disabled={enCours}
            onClick={() => setRemplacer((r) => !r)} data-testid="klaviyo-evenements-remplacer"
          >
            {remplacer ? t('Garder la clé actuelle', 'Keep the current key') : t('Remplacer la clé', 'Replace the key')}
          </button>
          {remplacer && formulaireCle}
        </div>
      )}
      <p className="text-xs text-ink-500" data-testid="klaviyo-evenements-comptes">
        {s.envoyes > 0 && s.envoyesLe
          ? (s.envoyes === 1
            ? t(`1 événement envoyé, le ${date(s.envoyesLe)}.`, `1 event sent, on ${date(s.envoyesLe)}.`)
            : t(`${s.envoyes} événements envoyés, le dernier le ${date(s.envoyesLe)}.`, `${s.envoyes} events sent, the last one on ${date(s.envoyesLe)}.`))
          : t('Aucun événement envoyé pour l’instant.', 'No event sent yet.')}
        {s.sansProfil > 0 && ` ${s.sansProfil === 1
          ? t(
            '1 signal d’un contact sans profil Klaviyo relié, jamais envoyé : suivre un segment qui contient ce contact peut le relier.',
            '1 signal from a contact with no linked Klaviyo profile, never sent: following a segment that contains this contact can link it.',
          )
          : t(
            `${s.sansProfil} signaux de contacts sans profil Klaviyo relié, jamais envoyés : suivre un segment qui contient ces contacts peut les relier.`,
            `${s.sansProfil} signals from contacts with no linked Klaviyo profile, never sent: following a segment that contains these contacts can link them.`,
          )}`}
      </p>
      <a
        href={t('https://app.messagingme.fr/aide/envoyer-les-evenements-whatsapp-a-klaviyo/', 'https://app.messagingme.fr/en/help/send-whatsapp-events-to-klaviyo/')}
        target="_blank" rel="noopener noreferrer" data-testid="klaviyo-evenements-guide"
        className="inline-block text-xs font-medium text-brand-600 hover:underline"
      >
        {t('Le guide des événements WhatsApp', 'The WhatsApp events guide')}
      </a>
    </div>
  );
}
