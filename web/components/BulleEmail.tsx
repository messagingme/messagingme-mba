'use client';

import { useState } from 'react';
import { useT } from '@/lib/i18n';
import { lirePieceEmail, type InboxMessage, type PieceEmail } from '@/lib/api';
import { ApiError } from '@/lib/http';
import { DUREE_MEDIA_RECU_JOURS_AFFICHEE } from '@/lib/piece-jointe';
import { Icone } from '@/components/Icone';

/**
 * UN E-MAIL DANS LE FIL : son objet, ce que la personne vient d'écrire, et ses pièces jointes. L'historique cité sous la réponse est
 * replié : il redit les messages d'au-dessus.
 *
 * 🔴 Une pièce se TÉLÉCHARGE, retypée en octets bruts, jamais ouverte dans l'origine de la console : elle porte le type que son
 * expéditeur annonce (voir `PieceJointeRecue`).
 */
export function BulleEmail({ tenantId, conversationId, message }: { tenantId: string; conversationId: string; message: InboxMessage }) {
  const t = useT();
  const email = message.email;
  const [entier, setEntier] = useState(false);
  if (!email) return <>{message.body}</>;
  const replie = email.texteEntier !== null && email.texteEntier !== message.body;
  return (
    <div className="space-y-1.5" data-testid={`email-${message.id}`}>
      <p className="flex items-start gap-1.5 font-semibold">
        <Icone nom="email" taille="petite" className="mt-0.5 shrink-0 text-ink-500" />
        <span className="min-w-0 break-words">{email.sujet.trim() === '' ? t('(sans objet)', '(no subject)') : email.sujet}</span>
      </p>
      {message.direction === 'in' && email.expediteur ? <p className="break-all text-xs text-ink-500">{email.expediteur}</p> : null}
      <p className="whitespace-pre-wrap">{entier && email.texteEntier !== null ? email.texteEntier : message.body}</p>
      {replie && (
        <button type="button" onClick={() => setEntier((v) => !v)} data-testid={`email-entier-${message.id}`}
          className="text-xs font-medium text-brand-600 hover:underline">
          {entier ? t('Masquer les messages précédents', 'Hide previous messages') : t('Afficher les messages précédents', 'Show previous messages')}
        </button>
      )}
      {email.pieces.length > 0 && (
        <ul className="space-y-1 border-t border-ink-100 pt-1.5">
          {email.pieces.map((p, rang) => (
            <li key={`${rang}-${p.nom}`}>
              <PieceDeLEmail tenantId={tenantId} conversationId={conversationId} emailId={message.id} rang={rang} piece={p} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PieceDeLEmail({ tenantId, conversationId, emailId, rang, piece }: {
  tenantId: string; conversationId: string; emailId: string; rang: number; piece: PieceEmail;
}) {
  const t = useT();
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  if (piece.refus) {
    const raison = piece.refus === 'type' ? t('type de fichier non accepté', 'file type not accepted')
      : piece.refus === 'poids' ? t('fichier trop lourd', 'file too large')
        : piece.refus === 'nombre' ? t('trop de pièces jointes dans cet e-mail', 'too many attachments in this email')
          : t('espace de stockage plein', 'storage full');
    return (
      <p className="flex items-center gap-1 text-xs italic text-ink-500" data-testid={`email-piece-refusee-${emailId}-${rang}`}>
        <Icone nom="piece" taille="petite" />{piece.nom} · {t('non gardée', 'not kept')} ({raison})
      </p>
    );
  }
  async function telecharger(): Promise<void> {
    setOccupe(true); setErreur(null);
    try {
      const brut = await lirePieceEmail(tenantId, conversationId, emailId, rang);
      const url = URL.createObjectURL(new Blob([brut], { type: 'application/octet-stream' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = piece.nom;
      document.body.appendChild(a);
      a.click();
      a.remove();
      // Révoquée après que le navigateur a pris le relais, sinon certains annulent le téléchargement.
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (err) {
      setErreur(err instanceof ApiError && err.status === 410
        ? t(`Fichier expiré : les pièces jointes d’un e-mail se gardent ${DUREE_MEDIA_RECU_JOURS_AFFICHEE} jours.`, `File expired: email attachments are kept for ${DUREE_MEDIA_RECU_JOURS_AFFICHEE} days.`)
        : t('Ce fichier n’a pas pu être récupéré.', 'This file could not be fetched.'));
    } finally {
      setOccupe(false);
    }
  }
  return (
    <>
      <button type="button" onClick={() => { void telecharger(); }} disabled={occupe} data-testid={`email-piece-${emailId}-${rang}`}
        className="flex max-w-full items-center gap-1 text-left text-xs font-medium text-brand-600 hover:underline disabled:opacity-60">
        <Icone nom="piece" taille="petite" className="shrink-0" /><span className="min-w-0 break-all">{piece.nom}</span>
      </button>
      {erreur && <p role="alert" className="text-xs text-danger-700">{erreur}</p>}
    </>
  );
}
