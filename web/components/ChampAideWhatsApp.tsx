'use client';

import { useEffect, useRef, useState } from 'react';
import type { ApiConnexionNumero } from '@/lib/api/connexion-numero';
import { ApiError } from '@/lib/http';
import { useLocale, useT } from '@/lib/i18n';
import { indicatifDepart, numeroVide } from '@/lib/numero-aide';

/**
 * LE NUMÉRO LAISSÉ POUR ÊTRE AIDÉ (2026-12-22). `laisser` l'envoie : quand on quitte le champ, et 🔴 AU TOUCHER DU BOUTON qui
 * ouvre la fenêtre de Meta. Sur un iPhone, toucher un bouton ne fait pas toujours quitter le champ, et l'onglet part aussitôt
 * chez Meta : sans ce second envoi (`keepalive`), le numéro serait perdu pour ceux qui bloquent le plus. Le même numéro ne part
 * qu'une fois, et rien ici ne retient la fenêtre.
 */
export function useNumeroAide(api: Pick<ApiConnexionNumero, 'laisserNumeroAide'>) {
  const { langue } = useLocale();
  const depart = useRef('+');
  /** Ce que le serveur garde ; `null` après un échec : on ne le sait plus, donc tout repart, un retrait compris. */
  const envoye = useRef<string | null>('');
  const [saisi, setSaisi] = useState('');
  const [etat, setEtat] = useState<'vide' | 'note' | 'refuse' | 'panne'>('vide');
  useEffect(() => {
    const neuf = indicatifDepart(navigator.language, langue);
    const avant = depart.current;
    // Une langue changée en cours de saisie ne touche pas ce qui est déjà écrit.
    setSaisi((s) => (numeroVide(s, avant) ? neuf : s));
    depart.current = neuf;
  }, [langue]);

  async function laisser(): Promise<void> {
    const numero = numeroVide(saisi, depart.current) ? '' : saisi.trim();
    const garde = envoye.current;
    if (numero === garde) return;
    envoye.current = numero;
    try {
      await api.laisserNumeroAide(numero, langue);
      setEtat(numero === '' ? 'vide' : 'note');
    } catch (err) {
      envoye.current = null;
      const refuse = err instanceof ApiError && err.status === 400;
      setEtat(refuse ? 'refuse' : 'panne');
      // Un numéro remplacé par un numéro refusé ne vaut plus accord : l'ancien se retire, sinon l'assistant lui écrirait.
      if (refuse && garde !== '') await api.laisserNumeroAide('', langue).catch(() => {});
    }
  }

  return { saisi, etat, laisser, saisir: (s: string) => { setSaisi(s); setEtat('vide'); } };
}

/** « Votre numéro WhatsApp, pour vous aider si ça bloque », au-dessus du bouton : facultatif, et le laisser vaut accord, dit dessous. */
export function ChampAideWhatsApp({ aide }: { aide: ReturnType<typeof useNumeroAide> }) {
  const t = useT();
  const { saisi, etat, laisser, saisir } = aide;
  return (
    <div data-testid="aide-whatsapp" className="mb-4">
      <label className="block text-sm font-medium text-ink-900">
        {t('Votre numéro WhatsApp, pour vous aider si ça bloque (facultatif)', 'Your WhatsApp number, so we can help if you get stuck (optional)')}
        <input
          type="tel"
          autoComplete="tel"
          inputMode="tel"
          maxLength={32}
          value={saisi}
          onChange={(e) => saisir(e.target.value)}
          onBlur={() => { void laisser(); }}
          data-testid="aide-whatsapp-numero"
          aria-invalid={etat === 'refuse'}
          className="mt-1 block w-full max-w-xs rounded-controle border border-ink-300 bg-white px-3 py-2 text-sm font-normal text-ink-900"
        />
      </label>
      <p role="status" data-testid="aide-whatsapp-etat" data-etat={etat} className={`mt-1 text-xs ${etat === 'refuse' || etat === 'panne' ? 'text-danger-700' : 'text-ink-500'}`}>
        {etat === 'refuse' ? t('Ce numéro n’est pas valide. Écrivez-le avec l’indicatif du pays, par exemple +33 6 12 34 56 78.', 'This number is not valid. Write it with the country code, for example +44 7911 123456.')
          : etat === 'panne' ? t('Votre numéro n’a pas pu être enregistré. Vous pouvez continuer sans.', 'Your number could not be saved. You can continue without it.')
          : etat === 'note' ? t('C’est noté : si la connexion n’aboutit pas, notre assistant IA vous écrit sur WhatsApp. Pour retirer votre numéro, videz le champ.', 'Noted: if the connection does not go through, our AI assistant will message you on WhatsApp. To remove your number, clear the field.')
          : t('En laissant votre numéro, vous acceptez que notre assistant IA vous écrive sur WhatsApp si la connexion n’aboutit pas.', 'By leaving your number, you agree that our AI assistant may message you on WhatsApp if the connection does not go through.')}
      </p>
    </div>
  );
}
