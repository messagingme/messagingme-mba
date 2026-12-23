'use client';

import { useEffect, useState } from 'react';
import { confierAuGroupe, listCiblesAffectables, prendreConversationPourMoi, setConversationAssignee, type Conversation } from '@/lib/api';
import type { Session } from '@/lib/session';
import { useT } from '@/lib/i18n';
import { libelleAffectation } from '@/lib/inbox-affectation';

/**
 * L'AFFECTATION DE LA CONVERSATION OUVERTE : le badge qui dit à qui elle est, et le geste qui la confie (lot 1 du plan
 * `docs/superpowers/plans/2026-12-02-groupes-affectation.md`).
 *
 * 🔴 LE BADGE DIT L'ÉTAT, LE MENU FAIT LE GESTE (demande de Julien, 2026-12-02). Le sélecteur portait l'état dans sa
 * valeur (« Non affectée » en tête) : affectée depuis le dossier « Non affecté », la conversation en sortait, la copie
 * ouverte n'était plus resynchronisée, et le sélecteur restait sur « Non affectée ». Le badge, à côté de celui du
 * statut, se lit comme « Traité » ; le menu est un menu d'action, comme « Ranger dans… », qui commence par
 * « Désaffecter », et l'affectation réussie est posée sur la conversation ouverte par la page (`apresAffectation`).
 *
 * ⚠️ Le refus réel vient du SERVEUR (`peutAffecter`, `src/inbox/assignment.ts`) : ce composant ne propose le menu qu'aux
 * rôles qui y ont droit, pour ne pas promettre un geste refusé.
 */

/** L'affectation qui vient de réussir, telle que la page la pose sur la conversation ouverte. */
export interface AffectationFaite {
  assignee: string | null;
  nom: string | null;
  /** Le groupe qui garde désormais la conversation (sa règle n'a choisi personne), ou `null`. */
  groupe: { id: string; nom: string } | null;
  /**
   * L'affectation est à la SESSION : « Je m'en occupe », que le serveur pose toujours sur celui qui la demande.
   * Sans lui, l'agent qui vient de prendre une conversation la verrait « confiée à un autre », réponse fermée.
   */
  moi?: true;
}

/** La valeur de l'option « Désaffecter » : jamais un identifiant de membre (un uuid). */
const DESAFFECTER = '__desaffecter__';
/** Le préfixe d'une option de groupe : un groupe et un membre ont tous deux un uuid. */
const GROUPE = 'groupe:';

/** Le badge d'affectation de l'en-tête, pour TOUS les rôles : le nom de la personne, le groupe, ou « Non affectée ». */
export function BadgeAffectation({ conversation, className = '' }: { conversation: Conversation; className?: string }) {
  const t = useT();
  const affectee = (conversation.assignedTo ?? null) !== null || (conversation.assignedGroup ?? null) !== null;
  return (
    <span
      data-testid="assignment-badge"
      title={affectee ? t('Affectée à', 'Assigned to') : undefined}
      className={`shrink-0 whitespace-nowrap rounded-full px-1.5 py-px text-xs font-medium ${affectee ? 'bg-brand-50 text-brand-700' : 'bg-ink-100 text-ink-500'} ${className}`}
    >
      {libelleAffectation(conversation, t)}
    </span>
  );
}

/**
 * Le geste d'affectation, à droite de l'en-tête : le menu de l'encadrement, ou « Je m'en occupe » pour un agent que
 * l'espace autorise à prendre une conversation du pot commun.
 */
export function AffectationDuFil({ session, conversation, peutPrendre, onAffecte, onChange }: {
  session: Session; conversation: Conversation;
  /**
   * Le serveur dit que je peux PRENDRE une conversation du pot commun (migration 0160). Le drapeau de la conversation
   * (`conversation.peutPrendre`, lot 3 des groupes) l'emporte : il sait aussi qu'un membre prend celle de son groupe.
   */
  peutPrendre: boolean;
  /** Une affectation vient de réussir : la page la pose sur la conversation ouverte, puis recharge la liste. */
  onAffecte: (r: AffectationFaite) => void;
  /** Un geste a eu lieu (réussi ou refusé) : la liste se recharge. */
  onChange: () => void;
}) {
  const t = useT();
  // Le drapeau du serveur d'abord (un agent que l'espace autorise à réaffecter les siennes) ; à défaut, la règle par le rôle.
  const peutAffecter = conversation.peutAffecter ?? (session.role === 'admin' || session.role === 'manager');
  const peutPrendreIci = conversation.peutPrendre ?? peutPrendre;
  const [membres, setMembres] = useState<Array<{ id: string; nom: string }>>([]);
  const [groupes, setGroupes] = useState<Array<{ id: string; nom: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const affecte = conversation.assignedTo ?? null;
  const groupeActuel = conversation.assignedGroup ?? null;

  useEffect(() => {
    if (!peutAffecter) return;
    /**
     * 🔴 `listCiblesAffectables` ET PAS `listUsers` (2026-09-19) : `GET /users` est réservé aux admins, et le menu
     * d'un manager revenait vide. Validé côté client : une réponse mal formée ne fait tomber que ce menu.
     */
    listCiblesAffectables(session.tenantId)
      .then((c) => { setMembres(c.membres); setGroupes(c.groupes); })
      .catch(() => { setMembres([]); setGroupes([]); });
  }, [session.tenantId, peutAffecter]);

  /**
   * « JE M'EN OCCUPE » : l'agent se sert dans le pot commun (migration 0160). Le serveur l'affecte à la SESSION, jamais
   * à un identifiant qu'on lui passerait, et répond 409 si un collègue a été plus rapide : on le dit, puis la liste
   * rechargée montre qui l'a prise.
   */
  async function prendre(): Promise<void> {
    setBusy(true); setRefus(null);
    try {
      const r = await prendreConversationPourMoi(session.tenantId, conversation.id);
      // La conversation ouverte prend aussitôt son nouvel état (lot 4), même si elle quitte « Non affecté ». Sans nom (une
      // API d'avant le lot 4), « Vous » : c'est vrai, là où un nom vide afficherait « Membre retiré ».
      onAffecte({ assignee: r.assignee, nom: r.assigneeNom ?? t('Vous', 'You'), groupe: null, moi: true });
    } catch (err) {
      setRefus(err instanceof Error ? err.message : t('Impossible de prendre cette conversation.', 'Could not take this conversation.'));
      onChange();
    } finally {
      setBusy(false);
    }
  }

  async function choisir(valeur: string): Promise<void> {
    if (valeur === '') return;
    setBusy(true); setRefus(null);
    try {
      if (valeur.startsWith(GROUPE)) {
        // La règle du groupe choisit la personne, ou le groupe garde la conversation : le serveur rend l'état final.
        const r = await confierAuGroupe(session.tenantId, conversation.id, valeur.slice(GROUPE.length));
        onAffecte({ assignee: r.assignee, nom: r.assigneeNom, groupe: r.groupe });
        return;
      }
      const assignee = valeur === DESAFFECTER ? null : valeur;
      await setConversationAssignee(session.tenantId, conversation.id, assignee);
      onAffecte({ assignee, nom: assignee === null ? null : membres.find((m) => m.id === assignee)?.nom ?? null, groupe: null });
    } catch (err) {
      setRefus(err instanceof Error ? err.message : t('Affectation impossible.', 'Could not assign.'));
      onChange();
    } finally {
      setBusy(false);
    }
  }

  /**
   * 🔴 LE REFUS RESTE AFFICHÉ APRÈS LE RECHARGEMENT (revue du 2026-09-19) : il vit à côté de tout ce que ce composant
   * rend, pas dans la seule branche du bouton qui peut disparaître avec la liste rechargée.
   */
  const message = refus ? <span className="text-xs text-danger-600" data-testid="prendre-refus">{refus}</span> : null;

  if (!peutAffecter) {
    // Personne ne l'a, et l'espace permet aux agents de se servir : le bouton. Rien d'autre n'est offert, ni la passer
    // à un collègue ni la rendre ensuite : prendre n'est pas réaffecter.
    if (affecte === null && peutPrendreIci) {
      return (
        <span className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => { void prendre(); }}
            disabled={busy}
            data-testid="prendre-conversation"
            className="rounded-full border border-brand-500 px-2 py-0.5 text-xs font-medium text-brand-700 hover:bg-brand-50 disabled:opacity-50"
          >
            {t('Je m’en occupe', 'I’ll take it')}
          </button>
          {message}
        </span>
      );
    }
    return message;
  }
  return (
    <span className="flex items-center gap-1.5 max-lg:w-full max-lg:flex-wrap">
      <select
        data-testid="assignment-select"
        value=""
        disabled={busy}
        onChange={(e) => { void choisir(e.target.value); }}
        className="rounded-controle border border-ink-300 px-2 py-0.5 text-xs text-ink-900 disabled:opacity-50"
        title={t('Affecter cette conversation', 'Assign this conversation')}
      >
        {/* Le libellé du menu fermé, caché de la liste ouverte : elle commence par « Désaffecter » (Julien, 2026-12-02). */}
        <option value="" disabled hidden>{t('Affecter…', 'Assign…')}</option>
        {(affecte !== null || groupeActuel !== null) && <option value={DESAFFECTER}>{t('Désaffecter', 'Unassign')}</option>}
        {/* Les groupes, puis les personnes (Julien, 2026-12-02). La cible actuelle n'est pas proposée : le badge la nomme
            déjà, et la choisir ne changerait rien. */}
        {groupes.some((g) => g.id !== groupeActuel) && (
          <optgroup label={t('Groupes', 'Groups')}>
            {groupes.filter((g) => g.id !== groupeActuel).map((g) => (
              <option key={g.id} value={`${GROUPE}${g.id}`}>{g.nom}</option>
            ))}
          </optgroup>
        )}
        {membres.filter((m) => m.id !== affecte).map((m) => (
          <option key={m.id} value={m.id}>{m.nom}</option>
        ))}
      </select>
      {refus ? <span className="text-xs text-danger-600" data-testid="affectation-refus">{refus}</span> : null}
    </span>
  );
}
