'use client';

import Link from 'next/link';
import { Icone } from '@/components/Icone';
import type { ClientAgence } from '@/lib/api/clients';
import { useT } from '@/lib/i18n';
import { cardCls } from '@/lib/ui';

const LIEN = 'text-sm font-medium text-brand-600 hover:underline';

/**
 * LES CINQ ÉTAPES D'UNE AGENCE NEUVE (0380), sur la page « Clients » : sa marque, son premier client, sa carte, le numéro de ce
 * client, son Crédit IA. Chacune se coche d'après ce que la base dit, jamais d'après un clic ; tout coché, le bloc disparaît.
 */
export function DemarrageAgence({ clients, marque, carte, credit, onCreer, onEntrer }: {
  clients: ClientAgence[]; marque: boolean; carte: boolean; credit: boolean; onCreer: () => void; onEntrer: (c: ClientAgence) => void;
}) {
  const t = useT();
  const sansNumero = clients.find((c) => c.numero === null) ?? null;
  const etapes: Array<{ cle: string; faite: boolean; titre: string; detail: string; geste: React.ReactNode }> = [
    {
      cle: 'marque', faite: marque, titre: t('Mettez votre marque en ligne', 'Put your brand online'),
      detail: t('Votre nom, votre logo, votre couleur : vos clients ne voient que vous.', 'Your name, your logo, your color: your clients only see you.'),
      geste: <Link href="/clients/marque" className={LIEN} data-testid="demarrage-marque">{t('Régler ma marque', 'Set up my brand')}</Link>,
    },
    {
      cle: 'client', faite: clients.length > 0, titre: t('Créez votre premier client', 'Create your first client'),
      detail: t('Son nom et sa formule : son espace est prêt tout de suite.', 'Their name and plan: their workspace is ready right away.'),
      geste: <Geste onClick={onCreer} testid="demarrage-client">{t('Créer un client', 'Create a client')}</Geste>,
    },
    {
      cle: 'carte', faite: carte, titre: t('Enregistrez votre carte', 'Save your card'),
      detail: t('Pour inviter votre client et lui donner Solo ou Pro. Rien n’est débité tant que son numéro n’est pas connecté.', 'To invite your client and give them Solo or Pro. Nothing is charged until their number is connected.'),
      geste: <Link href="/agence" className={LIEN} data-testid="demarrage-carte">{t('Enregistrer ma carte', 'Save my card')}</Link>,
    },
    {
      cle: 'numero', faite: clients.some((c) => c.numero !== null), titre: t('Connectez son numéro WhatsApp', 'Connect their WhatsApp number'),
      detail: t('Entrez dans son espace et connectez le numéro avec lui, ou invitez-le à le faire.', 'Enter their workspace and connect the number with them, or invite them to do it.'),
      geste: sansNumero && <Geste onClick={() => onEntrer(sansNumero)} testid="demarrage-numero">{t(`Entrer chez ${sansNumero.nom}`, `Open ${sansNumero.nom}`)}</Geste>,
    },
    {
      cle: 'credit', faite: credit, titre: t('Ajoutez du Crédit IA', 'Add AI credit'),
      detail: t('Pour les clients qui ont un agent IA. Sans IA, rien à faire.', 'For clients who have an AI agent. Without AI, nothing to do.'),
      geste: <Link href="/agence#credit" className={LIEN} data-testid="demarrage-credit">{t('Ajouter du crédit', 'Add credit')}</Link>,
    },
  ];
  if (etapes.every((e) => e.faite)) return null;
  // Une seule étape à la fois montre son geste : la première qui reste.
  const suivante = etapes.find((e) => !e.faite)!.cle;
  return (
    <section className={cardCls} data-testid="demarrage-agence">
      <h2 className="text-base font-semibold text-ink-900">{t('Pour démarrer', 'Getting started')}</h2>
      <ol className="mt-3 space-y-3">
        {etapes.map((e, i) => (
          <li key={e.cle} className="flex gap-3" data-testid={`demarrage-etape-${e.cle}`} data-faite={e.faite ? 'oui' : 'non'}>
            <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${e.faite ? 'bg-succes-50 text-succes-800' : e.cle === suivante ? 'bg-brand-600 text-white' : 'bg-ink-100 text-ink-500'}`}>
              {e.faite ? <Icone nom="valide" taille="petite" /> : i + 1}
            </span>
            <div>
              <p className={`text-sm font-medium ${e.faite ? 'text-ink-500' : 'text-ink-900'}`}>{e.titre}</p>
              {!e.faite && <p className="text-sm text-ink-500">{e.detail}</p>}
              {e.cle === suivante && e.geste}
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
