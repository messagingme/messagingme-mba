import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import type { OutilMcp } from './outils';
import { RefusOutil, booleen, valeurOuRefus } from './saisie';
import { ecriture, personneRequise } from './outils-agent';
import { estUuid } from '../http/scope';
import { changerEtatMembre, changerRoleMembre, renommerMembre, type MembresDep } from '../http/users';
import type { AuditSink } from '../audit/journal';
import type { GroupesMcpDep } from './outils-groupes';
import { proposer } from '../mise-en-ligne/mise-en-ligne';
import { boutonDuOui } from './outils-mise-en-ligne';
import { LISTES } from './ecran';

/**
 * L'ÉQUIPE DEPUIS CLAUDE (lot 1 du CSM virtuel, B10, livraison 6c) : inviter, renommer, changer un rôle, désactiver ou
 * réactiver, retirer un membre, par les MÊMES fonctions que la page Compte & équipe (`inviterMembre`, `renommerMembre`,
 * `changerRoleMembre`, `changerEtatMembre`, `retirerMembre`). 🔴 Tout geste qui DONNE accès à l'espace (inviter, nommer
 * administrateur, réactiver un compte) et le retrait, qui ne se défait pas, sont PRÉPARÉS au oui d'un administrateur : une
 * consigne glissée dans un message lu par Claude ferait sinon entrer un inconnu, ou revenir un ancien collaborateur. Ce qui
 * ne fait que retirer un accès (désactiver, rétrograder) ou renommer est direct, au nom de la personne, avec les gardes de
 * la console (pas sur soi-même, un administrateur actif au moins). Le lien d'une invitation, un secret au porteur, ne
 * passe jamais par la conversation : il se tire sur la page Compte & équipe.
 */
export interface DepsEquipeMcp {
  /** Le MÊME dépôt que Compte & équipe (`PgUserStore`, passé entier : ses méthodes lisent `this`). */
  users: Pick<MembresDep, 'setName' | 'setRole' | 'setDisabled' | 'list' | 'getById'>;
  /** Les groupes de l'Inbox (plan du 2026-12-02, lot 2) : le MÊME magasin que la carte Groupes de Compte & équipe. */
  groupes: GroupesMcpDep;
  /** Le MÊME journal que la route : un changement de rôle ou d'état, signé de la personne. */
  audit: AuditSink;
}

const MEMBRE = { type: 'string' as const, format: 'uuid', minLength: 1, maxLength: 100, description: 'The member id (list_members).' };
const ROLES = ['admin', 'manager', 'agent'];
const QUE_PREPARE = 'Nothing changes before an administrator clicks the button of go_live in the console (the person clicks it, '
  + 'never you): show the summary, then give the link. Returns the summary and go_live.';

/**
 * Un membre désigné par son identifiant : mal formé, refusé avant toute lecture (`22P02` sinon) ; en minuscules, la forme
 * que rend la base, pour que « pas sur soi-même » ne se contourne pas par la casse.
 */
function membre(args: Record<string, unknown>): string {
  const v = args.member_id;
  if (typeof v !== 'string' || !estUuid(v)) throw new RefusOutil('paramètre « member_id » : un identifiant est attendu (list_members)', 'invalid_args');
  return v.toLowerCase();
}

export const OUTILS_EQUIPE: OutilMcp[] = [
  {
    ...ficheOutilMcp('invite_member'),
    fonction: null,
    description:
      'Prepares inviting someone into the team of the workspace, as the console Account & team page does: at the click, '
      + 'the address receives an e-mail with a link to join the workspace (valid 7 days), with the role given (on the Pro '
      + 'plan, every member is an administrator, who has access to everything). An invitation gives access to the '
      + 'workspace: it is never sent from here directly. A plan without a free seat refuses (plan_limit, with the seat '
      + 'that would lift it: change_plan_quantity). If the e-mail does not arrive, an administrator copies a new link on '
      + 'the Account & team page: an invitation link is never given in this conversation. ' + QUE_PREPARE,
    annotations: ecriture('Prepare inviting a member', false, false),
    entree: {
      type: 'object',
      properties: {
        email: { type: 'string', format: 'email', minLength: 3, maxLength: 254, description: 'The address to invite.' },
        role: { type: 'string', enum: ROLES, description: 'admin, manager or agent.' },
        name: { type: 'string', maxLength: 60, description: 'The name shown instead of the address, optional.' },
      },
      required: ['email', 'role'],
    },
    ecran: () => LISTES.equipe,
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      if (args.name !== undefined && typeof args.name !== 'string') throw new RefusOutil('paramètre « name » : un texte', 'invalid_args');
      const oui = valeurOuRefus(await proposer(deps.misesEnLigne, tenantId, p, [{
        type: 'invitation_membre', email: typeof args.email === 'string' ? args.email : '', role: typeof args.role === 'string' ? args.role : '',
        nom: typeof args.name === 'string' ? args.name : '',
      }]));
      return { recapitulatif: oui.recapitulatif, go_live: boutonDuOui(oui) };
    },
  },
  {
    ...ficheOutilMcp('rename_member'),
    fonction: null,
    description:
      'Renames a member of the team, as the console Account & team page does: the name every screen shows instead of '
      + 'the address, 60 characters at most; an empty name shows the address again. Returns the name.',
    annotations: ecriture('Rename a member', true, false),
    entree: {
      type: 'object',
      properties: { member_id: MEMBRE, name: { type: 'string', maxLength: 60, description: 'The new name, or empty.' } },
      required: ['member_id', 'name'],
    },
    ecran: () => LISTES.equipe,
    async executer(deps, tenantId, args, personne) {
      personneRequise(personne);
      return valeurOuRefus(await renommerMembre(deps.compte.equipe.users, tenantId, membre(args), { name: args.name }));
    },
  },
  {
    ...ficheOutilMcp('set_member_role'),
    fonction: null,
    description:
      'Changes the role of a member of the team (admin, manager or agent), as the console Account & team page does; '
      + 'roles are set on the Business plan (on the Pro plan, every member is an administrator). Making someone an '
      + 'administrator gives them access to everything (the plan and its billing, the API keys, the team): it is '
      + 'prepared, and nothing changes before an administrator clicks the button of go_live in the console (the person clicks it, '
      + 'never you). Another role changes at once (never the person\'s own role, and the workspace keeps an active administrator). '
      + 'Returns the role, or the summary and go_live.',
    annotations: ecriture('Change a member role', false, true),
    entree: {
      type: 'object',
      properties: { member_id: MEMBRE, role: { type: 'string', enum: ROLES, description: 'admin, manager or agent.' } },
      required: ['member_id', 'role'],
    },
    ecran: () => LISTES.equipe,
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const id = membre(args);
      // 🔴 Nommer administrateur DONNE tout l'espace : au oui d'un administrateur, jamais directement.
      if (args.role === 'admin') {
        const oui = valeurOuRefus(await proposer(deps.misesEnLigne, tenantId, p, [{ type: 'promotion_admin', membre: id }]));
        return { member_id: id, recapitulatif: oui.recapitulatif, go_live: boutonDuOui(oui) };
      }
      return valeurOuRefus(await changerRoleMembre(deps.compte.equipe, tenantId, id, { role: args.role }, { auth: { userId: p.userId } }));
    },
  },
  {
    ...ficheOutilMcp('set_member_disabled'),
    fonction: null,
    description:
      'Disables a member account (the person can no longer sign in; nothing is deleted) or reactivates it, as the console '
      + 'Account & team page does. Disabling changes at once (never your own account, and the workspace keeps an active '
      + 'administrator). Reactivating gives access to the workspace back: it is prepared, and nothing changes before an '
      + 'administrator clicks the button of go_live in the console (the person clicks it, never you). Returns the state, or the '
      + 'summary and go_live.',
    annotations: ecriture('Disable or reactivate a member', false, true),
    entree: {
      type: 'object',
      properties: { member_id: MEMBRE, disabled: { type: 'boolean', description: 'true disables the account, false reactivates it.' } },
      required: ['member_id', 'disabled'],
    },
    ecran: () => LISTES.equipe,
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const id = membre(args);
      const desactiver = booleen(args, 'disabled');
      if (desactiver === undefined) throw new RefusOutil('disabled : true ou false', 'invalid_args');
      // 🔴 Réactiver REND l'accès à l'espace : au oui d'un administrateur, jamais directement.
      if (!desactiver) {
        const oui = valeurOuRefus(await proposer(deps.misesEnLigne, tenantId, p, [{ type: 'reactivation_membre', membre: id }]));
        return { member_id: id, recapitulatif: oui.recapitulatif, go_live: boutonDuOui(oui) };
      }
      return valeurOuRefus(await changerEtatMembre(deps.compte.equipe, tenantId, id, { disabled: true }, { auth: { userId: p.userId } }));
    },
  },
  {
    ...ficheOutilMcp('remove_member'),
    fonction: null,
    description:
      'Prepares deleting a member account for good, as the console Account & team page does: irreversible, the person '
      + 'would have to be invited again (never the account of the administrator who clicks, and the workspace keeps an '
      + 'active administrator). set_member_disabled stops the access without deleting. ' + QUE_PREPARE,
    annotations: ecriture('Prepare removing a member', false, false),
    entree: { type: 'object', properties: { member_id: MEMBRE }, required: ['member_id'] },
    ecran: () => LISTES.equipe,
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const id = membre(args);
      const oui = valeurOuRefus(await proposer(deps.misesEnLigne, tenantId, p, [{ type: 'retrait_membre', membre: id }]));
      return { member_id: id, recapitulatif: oui.recapitulatif, go_live: boutonDuOui(oui) };
    },
  },
];
