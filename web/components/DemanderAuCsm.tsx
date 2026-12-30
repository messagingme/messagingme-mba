'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { useT } from '@/lib/i18n';
import { CSM_OUVRIR_EVENT } from '@/lib/use-panneau-csm';
import { Icone } from '@/components/Icone';

/**
 * LE CSM VIRTUEL PROPOSÉ LÀ OÙ ON EN A BESOIN (2026-12-30, demande de Julien : le valoriser à fond). Il ne s'ouvrait que
 * par « Aide » : la carte de l'Accueil demande ce qu'on veut faire, un écran encore vide propose de le remplir avec lui.
 * La phrase arrive ÉCRITE dans la saisie du panneau, jamais envoyée : la personne la complète, puis l'envoie.
 *
 * `CsmOuvrable` : la coquille dit si cet espace et cette personne y ont droit ; ailleurs, rien ne paraît.
 */
export const CsmOuvrable = createContext(false);
const demander = (phrase: string): void => { window.dispatchEvent(new CustomEvent<string>(CSM_OUVRIR_EVENT, { detail: phrase })); };

/** La carte masquée d'un clic sur sa croix, sur ce navigateur et pour cet espace. */
const cleMasquee = (tenantId: string): string => `mba.carte-csm.${tenantId}`;

/** `agence` : la même carte, en tête des clients d'une agence, pour ce que SON CSM sait faire. */
export function CarteCsm({ tenantId, agence = false }: { tenantId: string; agence?: boolean }) {
  const t = useT();
  const ouvrable = useContext(CsmOuvrable);
  // Masquée jusqu'à la lecture du navigateur : une carte déjà fermée ne clignote pas.
  const [masquee, setMasquee] = useState(true);
  useEffect(() => {
    try { setMasquee(window.localStorage.getItem(cleMasquee(tenantId)) === '1'); } catch { setMasquee(false); }
  }, [tenantId]);
  if (!ouvrable || masquee) return null;
  const masquer = (): void => {
    setMasquee(true);
    try { window.localStorage.setItem(cleMasquee(tenantId), '1'); } catch { /* stockage indisponible : elle revient au prochain chargement */ }
  };
  const choix: ReadonlyArray<readonly [cle: string, bouton: string, phrase: string]> = agence ? [
    ['client', t('Mettre un client en route', 'Get a client started'), t('Je veux créer un client et le mettre en route.', 'I want to create a client and get them started.')],
    ['formule', t('Choisir la formule d’un client', 'Choose a client’s plan'), t('Je veux choisir la formule d’un client.', 'I want to choose a client’s plan.')],
    ['marque', t('Mettre ma marque en ligne', 'Put my brand online'), t('Je veux mettre ma marque en ligne.', 'I want to put my brand online.')],
    ['facture', t('Comprendre ma facture', 'Understand my bill'), t('Je veux comprendre ce que je paie ce mois-ci.', 'I want to understand what I pay this month.')],
    ['autre', t('Autre chose', 'Something else'), ''],
  ] : [
    ['panier', t('Relancer les paniers abandonnés', 'Remind abandoned carts'), t('Je veux relancer les clients qui laissent leur panier.', 'I want to remind the customers who leave their cart.')],
    ['soir', t('Répondre le soir et le week-end', 'Answer evenings and weekends'), t('Je veux qu’un agent IA réponde le soir et le week-end.', 'I want an AI agent to answer in the evening and at weekends.')],
    ['campagne', t('Lancer une campagne', 'Launch a campaign'), t('Je veux lancer une campagne.', 'I want to launch a campaign.')],
    ['rendez-vous', t('Prendre des rendez-vous', 'Book appointments'), t('Je veux que mes clients prennent rendez-vous sur WhatsApp.', 'I want my customers to book appointments on WhatsApp.')],
    ['autre', t('Autre chose', 'Something else'), ''],
  ];
  return (
    <section data-testid="carte-csm" className="flex gap-4 rounded-carte border border-ink-200 bg-white px-5 py-4">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700" aria-hidden="true"><Icone nom="ia" taille="nav" /></span>
      <div className="min-w-0 flex-1">
        <h2 className="text-sm font-semibold text-ink-900">{agence ? t('Que voulez-vous faire ?', 'What do you want to do?') : t('Que voulez-vous faire sur WhatsApp ?', 'What do you want to do on WhatsApp?')}</h2>
        <p className="mt-0.5 text-xs text-ink-500">{agence
          ? t('Votre CSM virtuel crée vos clients et vous guide jusqu’à leur premier message.', 'Your virtual CSM creates your clients and guides you to their first message.')
          : t('Votre CSM virtuel le met en place avec vous, écran par écran.', 'Your virtual CSM sets it up with you, screen by screen.')}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {choix.map(([cle, bouton, phrase]) => (
            <button key={cle} type="button" data-testid={`carte-csm-${cle}`} onClick={() => demander(phrase)}
              className="rounded-full border border-ink-200 px-3 py-1.5 text-xs font-medium text-ink-900 transition-colors duration-150 hover:border-brand-200 hover:bg-brand-50">
              {bouton}
            </button>
          ))}
        </div>
      </div>
      <button type="button" onClick={masquer} data-testid="carte-csm-masquer" title={t('Ne plus afficher', 'Don’t show again')}
        className="-mr-2 self-start rounded-controle px-2 py-1 text-ink-500 hover:bg-ink-100">
        <Icone nom="fermer" taille="petite" titre={t('Ne plus afficher', 'Don’t show again')} />
      </button>
    </section>
  );
}

/** Sous un écran encore vide : le CSM ouvert à côté, la demande déjà écrite. */
export function LienCsm({ phrase }: { phrase: string }) {
  const t = useT();
  if (!useContext(CsmOuvrable)) return null;
  return (
    <button type="button" data-testid="lien-csm" onClick={() => demander(phrase)}
      className="mt-3 inline-flex items-center gap-1.5 rounded-controle text-sm font-medium text-brand-700 hover:text-brand-800">
      <Icone nom="ia" taille="petite" />
      {t('Le faire avec votre CSM virtuel', 'Do it with your virtual CSM')}
    </button>
  );
}
