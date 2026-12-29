'use client';

import Link from 'next/link';
import { Icone } from '@/components/Icone';
import type { ClientAgence } from '@/lib/api/clients';
import { pageCommentFaire } from '@/lib/comment-faire';
import { useLocale, useT } from '@/lib/i18n';
import { cardCls } from '@/lib/ui';

const LIEN = 'text-sm font-medium text-brand-600 hover:underline';

/**
 * LES QUATRE ÉTAPES D'UNE AGENCE NEUVE (0380), sur la page « Clients » : sa marque, son crédit, son premier client, le numéro de ce client.
 * Chacune se coche d'après ce que la base dit, jamais d'après un clic ; tout coché, le bloc disparaît. Le crédit ne retient personne :
 * un client en Free n'en demande pas, donc le créer se propose en même temps. Chaque étape mène à la sienne dans le guide « Lancer mon agence »,
 * dont le film est en tête : `guide` est son numéro là-bas.
 */
export function DemarrageAgence({ clients, marque, credit, prixPremier, onCreer, onEntrer }: {
  /** `prixPremier` : ce que coûte son premier client en Solo, écrit ; vide sans les prix. */
  clients: ClientAgence[]; marque: boolean; credit: boolean; prixPremier: string; onCreer: () => void; onEntrer: (c: ClientAgence) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const guide = pageCommentFaire('agence-demarrage', locale);
  const sansNumero = clients.find((c) => c.numero === null) ?? null;
  const etapes: Array<{ cle: string; guide: number; faite: boolean; titre: string; detail: string; geste: React.ReactNode }> = [
    {
      cle: 'marque', guide: 2, faite: marque, titre: t('Mettez votre marque en ligne', 'Put your brand online'),
      detail: t('Votre nom, votre logo, votre couleur : vos clients ne voient que vous.', 'Your name, your logo, your color: your clients only see you.'),
      geste: <Link href="/clients/marque" className={LIEN} data-testid="demarrage-marque">{t('Régler ma marque', 'Set up my brand')}</Link>,
    },
    {
      cle: 'credit', guide: 3, faite: credit || clients.some((c) => c.numero !== null), titre: t('Chargez votre crédit', 'Top up your credit'),
      detail: [prixPremier !== '' && t(`Le montant que vous voulez : il faut ${prixPremier} pour démarrer votre premier client en Solo.`, `The amount you want: you need ${prixPremier} to start your first client on Solo.`),
        t('Rien à charger si tous vos clients sont en Free.', 'Nothing to top up if all your clients are on Free.')].filter(Boolean).join(' '),
      geste: <Link href="/agence#credit" className={LIEN} data-testid="demarrage-credit">{t('Charger mon crédit', 'Add credit')}</Link>,
    },
    {
      cle: 'client', guide: 4, faite: clients.length > 0, titre: t('Créez votre premier client', 'Create your first client'),
      detail: t('Son nom et sa formule : son espace est prêt tout de suite.', 'Their name and plan: their workspace is ready right away.'),
      geste: <Geste onClick={onCreer} testid="demarrage-client">{t('Créer un client', 'Create a client')}</Geste>,
    },
    {
      cle: 'numero', guide: 5, faite: clients.some((c) => c.numero !== null), titre: t('Connectez son numéro WhatsApp', 'Connect their WhatsApp number'),
      detail: t('Entrez dans son espace et connectez le numéro avec lui, ou invitez-le à le faire.', 'Enter their workspace and connect the number with them, or invite them to do it.'),
      geste: sansNumero && <Geste onClick={() => onEntrer(sansNumero)} testid="demarrage-numero">{t(`Entrer chez ${sansNumero.nom}`, `Open ${sansNumero.nom}`)}</Geste>,
    },
  ];
  if (etapes.every((e) => e.faite)) return null;
  // Une seule étape à la fois montre son geste : la première qui reste ; le crédit laisse voir la suivante.
  const suivante = etapes.find((e) => !e.faite)!.cle;
  return (
    <section className={cardCls} data-testid="demarrage-agence">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 className="text-base font-semibold text-ink-900">{t('Pour démarrer', 'Getting started')}</h2>
        {guide && <a href={guide} target="_blank" rel="noreferrer" className={LIEN} data-testid="demarrage-film">{t('Voir la vidéo', 'Watch the video')}</a>}
      </div>
      <ol className="mt-3 space-y-3">
        {etapes.map((e, i) => (
          <li key={e.cle} className="flex gap-3" data-testid={`demarrage-etape-${e.cle}`} data-faite={e.faite ? 'oui' : 'non'}>
            <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${e.faite ? 'bg-succes-50 text-succes-800' : e.cle === suivante ? 'bg-brand-600 text-white' : 'bg-ink-100 text-ink-500'}`}>
              {e.faite ? <Icone nom="valide" taille="petite" /> : i + 1}
            </span>
            <div>
              <p className={`text-sm font-medium ${e.faite ? 'text-ink-500' : 'text-ink-900'}`}>{e.titre}</p>
              {!e.faite && <p className="text-sm text-ink-500">{e.detail}</p>}
              {(e.cle === suivante || (suivante === 'credit' && e.cle === 'client' && !e.faite)) && (
                <span className="flex flex-wrap gap-x-4">
                  {e.geste}
                  {guide && <a href={`${guide}#etape-${e.guide}`} target="_blank" rel="noreferrer" className="text-sm text-ink-500 hover:underline" data-testid={`demarrage-guide-${e.cle}`}>{t('Comment faire', 'How to')}</a>}
                </span>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Geste({ onClick, testid, children }: { onClick: () => void; testid: string; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} data-testid={testid} className={LIEN}>{children}</button>;
}
