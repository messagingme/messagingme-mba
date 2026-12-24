'use client';

import { useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import Link from 'next/link';
import { Bouton } from '@/components/Bouton';
import { Icone } from '@/components/Icone';
import { Modale } from '@/components/Modale';
import { ApiError } from '@/lib/http';
import { useT } from '@/lib/i18n';
import { useChezNous } from '@/lib/marque-contexte';
import { reduireImage, type CaptureReduite } from '@/lib/reduire-image';
import { CAPTURES_MAX, MESSAGE_MAX, type ContexteDeclare, type DemandeSupportConnexion } from '@/lib/support-connexion';
import { inputCls } from '@/lib/ui';

type Texte = { readonly fr: string; readonly en: string };

/**
 * « Ce que nous joignons », dit en clair : la personne lit CE QUI part, pas les clés que l'équipe reçoit
 * (`compte=non, application=non…` n'apprend rien à qui les a cliquées). Tenu aligné sur `contexteDeclare` et sur ce que
 * la route lit elle-même.
 */
const JOINT: ReadonlyArray<Texte> = [
  { fr: 'Vos réponses aux questions de cette page, et le chemin que vous avez ouvert.', en: 'Your answers to the questions on this page, and the path you opened.' },
  { fr: 'Le dernier état de la connexion : une erreur affichée, par exemple.', en: 'The last state of the connection: an error shown on screen, for instance.' },
  { fr: 'La page, la langue, la taille de votre écran et votre navigateur.', en: 'The page, the language, your screen size and your browser.' },
  { fr: 'Votre formule, l’état de votre numéro et l’historique de votre connexion sur 30 jours.', en: 'Your plan, the state of your number and the history of your connection over 30 days.' },
];

export const DELAI_REPONSE: Texte = { fr: 'Réponse sous 4 h ouvrées', en: 'Reply within 4 business hours' };

/**
 * « ÉCRIVEZ-NOUS » PENDANT LA CONNEXION DU NUMÉRO (lot 4 du tunnel, spec § 10.1) : la personne bloquée écrit sans quitter
 * la page, avec jusqu'à trois captures collées (Ctrl+V), glissées ou choisies. Les captures sont réduites dans le
 * navigateur avant de partir ; ce que la page sait de son parcours part avec le message, et « Ce que nous joignons » le
 * dit avant l'envoi. L'adresse de réponse est celle du compte, lue par le serveur, qui la rend une fois le message parti.
 *
 * Sur une API d'avant la route (404), la fenêtre renvoie à la page Support, le message toujours affiché pour être recopié.
 */
export function EcrireAuSupport({ envoyer, contexte, onClose }: {
  envoyer(demande: DemandeSupportConnexion): Promise<{ ok: boolean; reponseA?: string | null }>;
  /** Lu à l'envoi : ce que la page sait à cet instant. */
  contexte(): ContexteDeclare;
  onClose(): void;
}) {
  const t = useT();
  // Le délai est NOTRE promesse : chez une agence, c'est elle qui répond.
  const chezNous = useChezNous();
  const [message, setMessage] = useState('');
  const [captures, setCaptures] = useState<CaptureReduite[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [glisse, setGlisse] = useState(false);
  /** L'adresse où la réponse arrivera, une fois le message parti (`null` : le serveur ne l'a pas rendue). */
  const [envoye, setEnvoye] = useState<{ adresse: string | null } | null>(null);
  /** L'API en service n'a pas encore la route : la page Support prend le relais. */
  const [routeAbsente, setRouteAbsente] = useState(false);
  const fichier = useRef<HTMLInputElement>(null);
  /** Le compte des captures, hors de l'état : deux ajouts qui se suivent (un collage, puis un glissé) le lisent à jour. */
  const compte = useRef(0);

  const TROP = t('Trois captures au plus.', 'Three screenshots at most.');

  async function ajouter(fichiers: ReadonlyArray<Blob>): Promise<void> {
    setErreur(null);
    for (const f of fichiers) {
      if (compte.current >= CAPTURES_MAX) { setErreur(TROP); return; }
      compte.current += 1;
      const r = await reduireImage(f);
      if (typeof r === 'string') {
        compte.current -= 1;
        setErreur(r === 'illisible'
          ? t('Ce fichier n’est pas une image que nous savons lire (PNG, JPEG ou WebP).', 'This file is not an image we can read (PNG, JPEG or WebP).')
          : t('Cette image est trop lourde, même réduite. Recadrez-la sur la partie utile.', 'This image is too heavy, even reduced. Crop it to the useful part.'));
        continue;
      }
      setCaptures((avant) => [...avant, r]);
    }
  }

  function retirer(rang: number): void {
    compte.current -= 1;
    setErreur(null);
    setCaptures((avant) => avant.filter((_, i) => i !== rang));
  }

  // Une image collée devient une capture ; un texte collé va dans le champ, comme d'habitude.
  function coller(e: ClipboardEvent<HTMLDivElement>): void {
    const images = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith('image/'));
    if (images.length === 0) return;
    e.preventDefault();
    void ajouter(images);
  }

  function deposer(e: DragEvent<HTMLDivElement>): void {
    e.preventDefault();
    setGlisse(false);
    void ajouter(Array.from(e.dataTransfer.files));
  }

  async function partir(): Promise<void> {
    const texte = message.trim();
    if (texte.length === 0 || enCours) return;
    setErreur(null);
    setEnCours(true);
    try {
      const r = await envoyer({ message: texte, captures: captures.map((c) => ({ donnees: c.donnees })), contexte: contexte() });
      setEnvoye({ adresse: r.reponseA ?? null });
    } catch (e) {
      const statut = e instanceof ApiError ? e.status : 0;
      if (statut === 404) setRouteAbsente(true);
      else if (statut === 429) setErreur(t('Trop de messages en une minute. Réessayez dans un instant.', 'Too many messages in one minute. Try again in a moment.'));
      else if (statut === 413) setErreur(t('Vos captures sont trop lourdes ensemble. Retirez-en une.', 'Your screenshots are too heavy together. Remove one.'));
      else setErreur(t('Votre message n’est pas parti. Réessayez dans quelques minutes.', 'Your message was not sent. Try again in a few minutes.'));
    } finally {
      setEnCours(false);
    }
  }

  if (envoye) {
    return (
      <Modale titre={t('Écrivez-nous', 'Write to us')} taille="moyenne" testId="support-connexion" onClose={onClose}
        pied={<Bouton type="button" onClick={onClose} data-testid="support-connexion-fermer">{t('Fermer', 'Close')}</Bouton>}>
        <p data-testid="support-connexion-envoye" role="status" className="text-sm text-ink-900">
          {chezNous
            ? t('Message envoyé. Nous vous répondons sous 4 h ouvrées, à ', 'Message sent. We will reply within 4 business hours, at ')
            : t('Message envoyé. Nous vous répondons à ', 'Message sent. We will reply at ')}
          <strong className="font-semibold">{envoye.adresse ?? t('l’adresse de votre compte', 'your account’s address')}</strong>.
        </p>
      </Modale>
    );
  }

  const saisi = message.trim().length > 0 || captures.length > 0;
  return (
    <Modale
      titre={t('Écrivez-nous', 'Write to us')}
      sousTitre={chezNous
        ? <><strong className="font-semibold text-ink-900">{t(DELAI_REPONSE.fr, DELAI_REPONSE.en)}</strong>{t(', à l’adresse de votre compte.', ', at your account’s address.')}</>
        : t('Réponse à l’adresse de votre compte.', 'Reply at your account’s address.')}
      taille="moyenne"
      testId="support-connexion"
      // Un clic à côté ne doit pas coûter un message déjà écrit ni des captures déjà posées.
      fermeture={saisi ? 'boutons' : 'partout'}
      onClose={onClose}
      pied={(
        <>
          <Bouton type="button" variante="secondaire" onClick={onClose}>{t('Annuler', 'Cancel')}</Bouton>
          <Bouton type="button" enCours={enCours} disabled={enCours || message.trim().length === 0} onClick={() => { void partir(); }} data-testid="support-connexion-envoyer">
            {t('Envoyer', 'Send')}
          </Bouton>
        </>
      )}
    >
      <div
        onPaste={coller}
        onDragOver={(e) => { e.preventDefault(); setGlisse(true); }}
        onDragLeave={() => setGlisse(false)}
        onDrop={deposer}
        data-testid="support-connexion-zone"
        className={`space-y-4 rounded-carte ${glisse ? 'outline outline-2 outline-offset-4 outline-brand-500' : ''}`}
      >
        <label className="block text-sm font-medium text-ink-900">
          {t('Où bloquez-vous ?', 'Where are you stuck?')}
          <textarea
            autoFocus
            rows={5}
            maxLength={MESSAGE_MAX}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            data-testid="support-connexion-message"
            className={`${inputCls} mt-1 font-normal`}
            placeholder={t('Dites-nous ce que vous voyez à l’écran, et ce que vous attendiez.', 'Tell us what you see on screen, and what you expected.')}
          />
        </label>

        <div>
          <p className="text-sm font-medium text-ink-900">{t('Vos captures d’écran', 'Your screenshots')}</p>
          <p className="mt-1 text-xs text-ink-500">
            {t('Collez une capture (Ctrl+V), glissez-la ici, ou choisissez un fichier. Trois au plus.', 'Paste a screenshot (Ctrl+V), drop it here, or choose a file. Three at most.')}
          </p>
          {captures.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-3">
              {captures.map((c, i) => (
                <li key={c.apercu.slice(-40) + i} data-testid="support-connexion-capture" className="relative">
                  <img src={c.apercu} alt={`${t('Capture', 'Screenshot')} ${i + 1}`} className="h-24 w-32 rounded-controle border border-ink-200 object-cover" />
                  <button
                    type="button"
                    onClick={() => retirer(i)}
                    data-testid="support-connexion-retirer"
                    aria-label={`${t('Retirer la capture', 'Remove screenshot')} ${i + 1}`}
                    className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full border border-ink-200 bg-white text-ink-700 shadow hover:bg-ink-50"
                  >
                    <Icone nom="fermer" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <input
            ref={fichier}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            multiple
            hidden
            data-testid="support-connexion-fichier"
            onChange={(e) => { const liste = Array.from(e.target.files ?? []); e.target.value = ''; void ajouter(liste); }}
          />
          <Bouton type="button" variante="secondaire" taille="petite" className="mt-3" disabled={captures.length >= CAPTURES_MAX} onClick={() => fichier.current?.click()} data-testid="support-connexion-ajouter">
            <Icone nom="image" />
            {t('Ajouter une capture', 'Add a screenshot')}
          </Bouton>
        </div>

        <details data-testid="support-connexion-joint" className="text-sm text-ink-700">
          <summary className="cursor-pointer font-medium text-ink-900">{t('Ce que nous joignons', 'What we attach')}</summary>
          <p className="mt-2">
            {t('Pour vous répondre sans vous faire répéter, votre message part avec :', 'So we can answer without asking you again, your message goes with:')}
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {JOINT.map((ligne) => <li key={ligne.fr}>{t(ligne.fr, ligne.en)}</li>)}
          </ul>
          <p className="mt-2 font-medium text-ink-900">
            {t('Aucun mot de passe, aucun code de vérification.', 'No password, no verification code.')}
          </p>
        </details>

        {erreur && <p data-testid="support-connexion-erreur" role="alert" className="rounded-controle bg-danger-50 px-3 py-2 text-xs text-danger-700">{erreur}</p>}
        {routeAbsente && (
          <p data-testid="support-connexion-ancienne" role="alert" className="rounded-controle bg-alerte-50 px-3 py-2 text-sm text-ink-900">
            {t('Cette fenêtre n’est pas encore disponible. Copiez votre message, puis écrivez-nous depuis ', 'This window is not available yet. Copy your message, then write to us from ')}
            <Link href="/support" className="font-medium text-brand-600 hover:underline">{t('la page Support', 'the Support page')}</Link>.
          </p>
        )}
      </div>
    </Modale>
  );
}
