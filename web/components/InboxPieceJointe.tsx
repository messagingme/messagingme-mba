'use client';

import { useRef, useState } from 'react';
import { sendFileInConversation } from '@/lib/api';
import { refusAvantEnvoi, typesAcceptes } from '@/lib/champ-fichier';
import { deposerDansLaMediatheque } from '@/lib/depot-mediatheque';
import { useT } from '@/lib/i18n';
import { inputCls } from '@/lib/ui';
import { Bouton } from '@/components/Bouton';
import { ChoixMediatheque } from '@/components/ChoixMediatheque';
import { Modale } from '@/components/Modale';
import type { ReponseEnvoiInteractif } from '@/lib/partage/journal-sortant';

/** La borne de Meta pour la légende d'un média (`LEGENDE_MAX`, `src/inbox/fichier-joint.ts`). */
const LEGENDE_MAX = 1024;

/**
 * JOINDRE UN FICHIER À UNE RÉPONSE (2026-12-09) : une image (JPEG, PNG), une vidéo MP4 ou un PDF, dans la fenêtre de 24 h.
 *
 * Le fichier vient du poste OU de la médiathèque, comme partout ailleurs dans la console (`ChampImageHebergee`) : un
 * fichier du poste entre d'abord dans la médiathèque, et c'est son adresse qui part au serveur. Un seul stockage, donc un
 * seul chemin d'envoi (le serveur le dépose chez Meta, jamais par son adresse) et le même quota.
 *
 * La légende reprend ce que l'opérateur avait commencé à écrire dans la barre : il joint souvent un fichier à la phrase
 * qu'il tapait. Elle se relit et se corrige ici avant l'envoi.
 */
export function InboxPieceJointe({
  tenantId, conversationId, brouillon, onClose, onSent,
}: {
  tenantId: string;
  conversationId: string;
  /** Le texte de la barre de réponse au moment d'ouvrir : la légende de départ. */
  brouillon: string;
  onClose: () => void;
  /** `brouillonParti` : le brouillon de la barre est parti en légende, la barre peut se vider. */
  onSent: (resultat: ReponseEnvoiInteractif, brouillonParti: boolean) => Promise<void>;
}) {
  const t = useT();
  const [fichier, setFichier] = useState<{ url: string; nom: string } | null>(null);
  // Un brouillon plus long que la légende de Meta ne s'y coupe pas : il reste dans la barre, la légende part vide.
  const repris = brouillon.trim() !== '' && brouillon.length <= LEGENDE_MAX;
  const [legende, setLegende] = useState(repris ? brouillon : '');
  const [depot, setDepot] = useState(false);
  const [mediatheque, setMediatheque] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const entree = useRef<HTMLInputElement>(null);

  async function deposer(f: File) {
    setError(null);
    // Type et poids vérifiés AVANT la lecture, par la règle du champ « message rapide » (JPEG, PNG, MP4, PDF).
    const refus = refusAvantEnvoi(f, 'image-video-pdf', t);
    if (refus) {
      setError(refus);
      return;
    }
    setDepot(true);
    try {
      const r = await deposerDansLaMediatheque(tenantId, f);
      setFichier({ url: r.url, nom: r.media.nom ?? f.name });
    } catch (err) {
      // Le serveur NOMME la cause (format refusé, trop lourd, quota de l'offre) : affichée telle quelle.
      setError(err instanceof Error ? err.message : t('Dépôt impossible', 'Upload failed'));
    } finally {
      setDepot(false);
      // Remis à zéro : re-choisir LE MÊME fichier après une erreur doit émettre un événement.
      if (entree.current) entree.current.value = '';
    }
  }

  async function envoyer() {
    if (!fichier) return;
    setBusy(true);
    setError(null);
    try {
      // Le brouillon n'est parti que si la légende, qui l'avait repris, n'a pas été vidée.
      await onSent(await sendFileInConversation(tenantId, conversationId, fichier.url, legende), repris && legende.trim() !== '');
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Envoi impossible', 'Failed to send'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modale
      titre={t('Joindre un fichier', 'Attach a file')}
      sousTitre={t('Une image JPEG ou PNG, une vidéo MP4 ou un PDF, envoyé dans la fenêtre de 24 h.', 'A JPEG or PNG image, an MP4 video or a PDF, sent within the 24-hour window.')}
      testId="joindre-fichier"
      onClose={onClose}
      pied={(
        <>
          <Bouton variante="secondaire" onClick={onClose} disabled={busy}>{t('Annuler', 'Cancel')}</Bouton>
          <Bouton enCours={busy} onClick={envoyer} disabled={!fichier || busy || depot} data-testid="joindre-fichier-envoyer">
            {busy ? t('Envoi…', 'Sending…') : t('Envoyer', 'Send')}
          </Bouton>
        </>
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Bouton variante="secondaire" enCours={depot} type="button" onClick={() => entree.current?.click()} disabled={depot || busy}
          data-testid="joindre-fichier-poste">
          {depot ? t('Dépôt…', 'Uploading…') : t('Depuis l’ordinateur', 'From the computer')}
        </Bouton>
        <Bouton variante="secondaire" type="button" onClick={() => setMediatheque(true)} disabled={depot || busy}
          data-testid="joindre-fichier-mediatheque-ouvrir">
          {t('Depuis la médiathèque', 'From the media library')}
        </Bouton>
      </div>
      <p className="mt-2 text-xs text-ink-500">
        {t('Un fichier pris sur l’ordinateur reste dans votre médiathèque.', 'A file taken from the computer stays in your media library.')}
      </p>
      <input
        ref={entree}
        type="file"
        accept={typesAcceptes('image-video-pdf')}
        data-testid="joindre-fichier-fichier"
        className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void deposer(f); }}
      />

      {fichier && (
        <p className="mt-3 truncate rounded-controle bg-ink-50 px-3 py-2 text-sm text-ink-900" data-testid="joindre-fichier-choisi">
          {fichier.nom}
        </p>
      )}

      <label className="mt-3 mb-1 block text-sm font-medium text-ink-900" htmlFor="joindre-fichier-legende">
        {t('Légende (facultative)', 'Caption (optional)')}
      </label>
      <textarea
        id="joindre-fichier-legende"
        value={legende}
        onChange={(e) => setLegende(e.target.value)}
        maxLength={LEGENDE_MAX}
        rows={3}
        data-testid="joindre-fichier-legende"
        className={inputCls}
      />

      {error && <p className="mt-3 rounded-controle bg-danger-50 px-3 py-2 text-sm text-danger-700" data-testid="joindre-fichier-erreur">{error}</p>}

      {mediatheque && (
        <ChoixMediatheque
          tenantId={tenantId}
          accepte="image-video-pdf"
          testIdPrefix="joindre-fichier"
          onChoisir={(url, f) => { setError(null); setFichier({ url, nom: f.nom ?? f.code }); }}
          onClose={() => setMediatheque(false)}
        />
      )}
    </Modale>
  );
}
