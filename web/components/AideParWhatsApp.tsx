'use client';

import { useEffect, useState } from 'react';
import { useT } from '@/lib/i18n';
import { lireNumeroAssistant } from '@/lib/api/compte';

/**
 * NOTRE NUMÉRO WHATSAPP (Julien, 2026-12-23) : la personne nous écrit, notre assistant IA répond. Jamais l'inverse : écrire en
 * premier fait couper le téléphone par WhatsApp (2026-12-24). `connexion` : sur la page qui relie un numéro, le message prêt à
 * partir dit déjà où elle bloque.
 */
export function EcrireSurWhatsApp({ numero, connexion = false }: { numero: string; connexion?: boolean }) {
  const t = useT();
  const texte = connexion
    ? t('Bonjour, je n’arrive pas à relier mon numéro WhatsApp à Messaging Me.', 'Hello, I cannot connect my WhatsApp number to Messaging Me.')
    : t('Bonjour, j’ai besoin d’aide avec Messaging Me.', 'Hello, I need help with Messaging Me.');
  return (
    <>
      <p>
        {t('Besoin d’aide ? Écrivez-nous sur WhatsApp : ', 'Need help? Write to us on WhatsApp: ')}
        <a href={`https://wa.me/${numero.replace(/\D/g, '')}?text=${encodeURIComponent(texte)}`} target="_blank" rel="noreferrer"
          className="whitespace-nowrap font-semibold text-brand-700 underline underline-offset-2 hover:text-brand-600">{numero}</a>
      </p>
      <p className="mt-0.5 text-xs text-ink-500">
        {t('Notre assistant IA vous répond, et lit vos captures d’écran.', 'Our AI assistant answers you, and reads your screenshots.')}
      </p>
    </>
  );
}

/** Sous un bouton qui ouvre la fenêtre de Meta : c'est là qu'on bloque. Sans numéro (ou avec une API d'avant), rien. */
export function AideSousLeBouton({ numero }: { numero: string | null | undefined }) {
  if (!numero) return null;
  return (
    <div data-testid="aide-whatsapp-connexion" className="mt-4 rounded-controle bg-brand-50 px-3 py-2.5 text-sm text-ink-900">
      <EcrireSurWhatsApp numero={numero} connexion />
    </div>
  );
}

/**
 * En tête du panneau d'aide. Montré à toutes les offres, y compris là où l'aide par questions est fermée : c'est là qu'on
 * connecte son numéro. Le numéro vient du serveur, qui n'en rend aucun quand le téléphone n'est plus relié : alors rien ne
 * s'affiche.
 */
export function AideParWhatsApp({ tenantId }: { tenantId: string }) {
  const [numero, setNumero] = useState<string | null>(null);
  useEffect(() => {
    let vivant = true;
    lireNumeroAssistant(tenantId).then((n) => { if (vivant) setNumero(n); }).catch(() => { /* Sans lui, le panneau reste entier. */ });
    return () => { vivant = false; };
  }, [tenantId]);
  if (numero === null) return null;
  return (
    <div className="border-b border-ink-100 bg-brand-50 px-4 py-2.5 text-sm text-ink-900" data-testid="aide-whatsapp">
      <EcrireSurWhatsApp numero={numero} />
    </div>
  );
}
