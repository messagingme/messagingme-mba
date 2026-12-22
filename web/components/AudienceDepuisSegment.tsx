'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bouton } from '@/components/Bouton';
import { Modale } from '@/components/Modale';
import { useT } from '@/lib/i18n';
import { balise } from '@/lib/locale';
import {
  creerAudienceDeSegment, listerAudiencesDeSegment, type AudienceDeSegment,
} from '@/lib/api-pubs';

/**
 * CRÉER UNE AUDIENCE META DEPUIS SES CONTACTS, et suivre celles qui existent (lot 3 du plan
 * docs/superpowers/plans/2026-12-01-audiences-meta-ecran.md).
 *
 * 🔴 CE QUE L'ÉCRAN PROMET DOIT ÊTRE EXACTEMENT CE QUE LE SERVEUR FAIT, parce qu'il s'agit de numéros de contacts
 * qui partent chez un tiers. Deux conséquences dans ce fichier : la phrase dit les TROIS exclusions du serveur (qui
 * a répondu STOP, un contact bloqué, une fiche sans numéro), et aucun chiffre n'est présenté comme un « nombre de
 * personnes reconnues par Meta ». Ce nombre n'existe pas : l'audience ne rend qu'un plancher d'affichage (mesuré le
 * 2026-12-01, 1000 pour 26 001 empreintes). On montre donc ce qu'on a poussé, et ce que Meta a dit avoir reçu.
 *
 * ⚠️ La poussée est ASYNCHRONE (une file, par paquets de 10 000) : à la création, le suivi affiche « en cours » et
 * non un résultat. Le relire est un geste du client, pas une attente masquée par un sablier.
 */

const NOM_MAX = 200;

export function AudienceDepuisSegment({ tenantId }: { tenantId: string }) {
  const t = useT();
  const [liste, setListe] = useState<AudienceDeSegment[] | null>(null);
  const [erreurListe, setErreurListe] = useState<string | null>(null);
  const [ouverte, setOuverte] = useState(false);
  const [nom, setNom] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  const relire = useCallback(async () => {
    try {
      setListe((await listerAudiencesDeSegment(tenantId)).audiences ?? []);
      setErreurListe(null);
    } catch (err) {
      // Une lecture qui échoue ne cache pas le bouton : créer une audience reste possible.
      setErreurListe(err instanceof Error ? err.message : t('Nous n’avons pas pu lire vos audiences.', 'We could not read your audiences.'));
    }
  }, [tenantId, t]);

  useEffect(() => { void relire(); }, [relire]);

  const creer = async () => {
    const propre = nom.trim();
    if (propre === '') return;
    setEnCours(true);
    setErreur(null);
    try {
      await creerAudienceDeSegment(tenantId, propre);
      setOuverte(false);
      setNom('');
      await relire();
    } catch (err) {
      setErreur(err instanceof Error ? err.message : t('L’audience n’a pas pu être créée.', 'The audience could not be created.'));
    } finally {
      setEnCours(false);
    }
  };

  const etat = (a: AudienceDeSegment): string => {
    if (a.statut === 'en_cours') return t('envoi en cours', 'sending');
    if (a.statut === 'echec') return t('arrêtée', 'stopped');
    return t('à jour', 'up to date');
  };

  return (
    <div className="mt-3" data-testid="audiences-segment">
      <Bouton variante="secondaire" taille="petite" onClick={() => setOuverte(true)} data-testid="audience-segment-ouvrir">
        {t('Créer une audience depuis vos contacts', 'Create an audience from your contacts')}
      </Bouton>

      {liste !== null && liste.length > 0 && (
        <ul className="mt-2 divide-y divide-ink-100 rounded-carte border border-ink-200" data-testid="audience-segment-liste">
          {liste.map((a) => (
            <li key={a.id} className="px-3 py-2">
              <div className="flex items-center justify-between gap-3">
                <p className="truncate text-sm text-ink-900">{a.nom}</p>
                <span className="shrink-0 text-xs text-ink-500" data-testid={`audience-segment-etat-${a.id}`}>{etat(a)}</span>
              </div>
              <p className="mt-0.5 text-xs text-ink-500">
                {t(`${a.pousses.toLocaleString('fr-FR')} contacts envoyés, ${a.recus.toLocaleString('fr-FR')} reçus par Meta`,
                   `${a.pousses.toLocaleString(balise('en'))} contacts sent, ${a.recus.toLocaleString(balise('en'))} received by Meta`)}
                {a.invalides > 0 && t(`, ${a.invalides} refusés`, `, ${a.invalides} refused`)}
              </p>
              {a.erreur !== null && (
                <p className="mt-0.5 text-xs text-alerte-800" data-testid={`audience-segment-erreur-${a.id}`}>{a.erreur}</p>
              )}
            </li>
          ))}
        </ul>
      )}
      {erreurListe !== null && (
        <p role="alert" className="mt-2 text-xs text-ink-500" data-testid="audience-segment-liste-erreur">{erreurListe}</p>
      )}

      {ouverte && (
        <Modale
          titre={t('Créer une audience depuis vos contacts', 'Create an audience from your contacts')}
          taille="petite"
          testId="audience-segment-modale"
          onClose={() => { setOuverte(false); setErreur(null); }}
          pied={(
            <>
              <Bouton variante="secondaire" onClick={() => { setOuverte(false); setErreur(null); }}>
                {t('Annuler', 'Cancel')}
              </Bouton>
              <Bouton onClick={() => void creer()} enCours={enCours} disabled={nom.trim() === '' || enCours} data-testid="audience-segment-creer">
                {t('Créer l’audience', 'Create the audience')}
              </Bouton>
            </>
          )}
        >
          <label className="block text-xs font-medium text-ink-500" htmlFor="audience-segment-nom">
            {t('Nom de l’audience', 'Audience name')}
          </label>
          <input
            id="audience-segment-nom"
            className="mt-1 w-full rounded-controle border border-ink-200 px-3 py-2 text-sm"
            value={nom}
            maxLength={NOM_MAX}
            onChange={(e) => setNom(e.target.value)}
            placeholder={t('Mes clients WhatsApp', 'My WhatsApp customers')}
            data-testid="audience-segment-nom"
          />
          <p className="mt-2 text-xs text-ink-500">
            {t('Vous le retrouverez sous ce nom dans votre Gestionnaire de publicités Meta.',
               'You will find it under this name in your Meta Ads Manager.')}
          </p>
          {/* 🔴 Les trois exclusions sont celles que le serveur applique en SQL : l'écran ne les choisit pas, il les dit. */}
          <p className="mt-3 text-xs text-ink-500" data-testid="audience-segment-qui">
            {t('Tous vos contacts joignables partiront dans cette audience. N’y entrent jamais : les personnes qui ont répondu STOP, les contacts que vous avez bloqués, et les fiches sans numéro de téléphone.',
               'All your reachable contacts will go into this audience. Never included: people who replied STOP, contacts you blocked, and records without a phone number.')}
          </p>
          <p className="mt-2 text-xs text-ink-500">
            {t('Meta reçoit une empreinte de chaque numéro, jamais le numéro lui-même, et met jusqu’à 24 heures à constituer l’audience.',
               'Meta receives a fingerprint of each number, never the number itself, and takes up to 24 hours to build the audience.')}
          </p>
          {erreur !== null && (
            <p role="alert" className="mt-3 text-xs text-danger-700" data-testid="audience-segment-erreur">{erreur}</p>
          )}
        </Modale>
      )}
    </div>
  );
}
