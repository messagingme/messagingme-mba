/**
 * QUI VOIT, ÉCRIT, PREND ET AFFECTE UNE CONVERSATION. Fonctions pures, appelées par toutes les routes de l'Inbox et par la
 * carte HubSpot : une règle d'accès recopiée par route diverge, et la route oubliée devient la faille.
 *
 * Depuis les groupes (plan `docs/superpowers/plans/2026-12-02-groupes-affectation.md`, spec § 7.2), une conversation va
 * à une personne (`assignedTo`), OU à un groupe (`assignedGroup`), OU à personne (le pot commun), et l'espace règle ce
 * que voient et réaffectent ses agents et ses managers (`ReglesAffectation`, six colonnes de `tenant_settings`, 0334,
 * dont les défauts reproduisent le comportement d'avant). Le rôle lu est le rôle EFFECTIF : en Pro, tout le monde est
 * admin (`roleEffectif`), donc ces règles n'y restreignent rien.
 *
 * 🔴 C'est la seule barrière qui compte : le refus doit venir du serveur, griser un bouton n'empêche personne d'appeler
 * l'API.
 */
export interface ActeurConversation {
  userId: string | null;
  role: string | null;
}

export type VisibiliteAgents = 'siennes' | 'groupes' | 'collegues' | 'entreprise';
export type VisibiliteManagers = 'groupes' | 'entreprise';
export const VISIBILITES_AGENTS: readonly VisibiliteAgents[] = ['siennes', 'groupes', 'collegues', 'entreprise'];
export const VISIBILITES_MANAGERS: readonly VisibiliteManagers[] = ['groupes', 'entreprise'];

/** Les règles de l'espace (Paramètres > Général, admins seulement). */
export interface ReglesAffectation {
  /** Un agent peut réaffecter (ou désaffecter) une conversation qui lui est affectée. */
  agentsPeuventReaffecter: boolean;
  /** Un manager peut affecter en dehors de ses groupes. */
  managersHorsGroupes: boolean;
  visibiliteAgents: VisibiliteAgents;
  /** Les agents voient aussi les conversations à personne (ni membre ni groupe). */
  visibiliteAgentsNonAffectees: boolean;
  visibiliteManagers: VisibiliteManagers;
  visibiliteManagersNonAffectees: boolean;
}

/** Le comportement d'avant les groupes : les défauts de la migration 0334. */
export const REGLES_PAR_DEFAUT: ReglesAffectation = {
  agentsPeuventReaffecter: false,
  managersHorsGroupes: true,
  visibiliteAgents: 'entreprise',
  visibiliteAgentsNonAffectees: true,
  visibiliteManagers: 'entreprise',
  visibiliteManagersNonAffectees: true,
};

/**
 * Ce que la règle sait de l'acteur : son identité, ses groupes, ses collègues (les membres de ses groupes, lui compris) et
 * les règles de l'espace. Lue une fois par requête (`PgInboxStore.porteeDe`) ; un admin n'en a pas besoin.
 */
export interface PorteeActeur {
  acteur: ActeurConversation;
  mesGroupes: ReadonlySet<string>;
  mesCollegues: ReadonlySet<string>;
  regles: ReglesAffectation;
}

/** À qui est la conversation : une personne, un groupe, ou ni l'un ni l'autre. Jamais les deux (0334). */
export interface CibleConversation {
  assignedTo: string | null;
  assignedGroup: string | null;
}

/** Où l'on veut envoyer la conversation : un membre, un groupe, ou personne (« Désaffecter »). */
export type CibleAffectation = { membre: string } | { groupe: string } | null;

const estAdmin = (p: PorteeActeur): boolean => p.acteur.role === 'admin';
const estManager = (p: PorteeActeur): boolean => p.acteur.role === 'manager';
const aMoi = (p: PorteeActeur, c: CibleConversation): boolean => p.acteur.userId !== null && c.assignedTo === p.acteur.userId;
const aPersonne = (c: CibleConversation): boolean => c.assignedTo === null && c.assignedGroup === null;

/**
 * La conversation est-elle visible de l'acteur ? Un admin voit tout ; chacun voit les siennes ; le reste dépend des règles
 * (spec § 7.2) : un manager en `groupes` voit comme un agent en `collegues` (ses groupes et les conversations de leurs
 * membres). Un rôle inconnu suit les règles des agents : fermé par défaut.
 */
export function voit(p: PorteeActeur, c: CibleConversation): boolean {
  if (estAdmin(p)) return true;
  if (aPersonne(c)) return estManager(p) ? p.regles.visibiliteManagersNonAffectees : p.regles.visibiliteAgentsNonAffectees;
  if (aMoi(p, c)) return true;
  const mode: VisibiliteAgents = estManager(p)
    ? (p.regles.visibiliteManagers === 'entreprise' ? 'entreprise' : 'collegues')
    : p.regles.visibiliteAgents;
  if (mode === 'entreprise') return true;
  if (mode === 'siennes') return false;
  if (c.assignedGroup !== null) return p.mesGroupes.has(c.assignedGroup);
  return mode === 'collegues' && c.assignedTo !== null && p.mesCollegues.has(c.assignedTo);
}

/**
 * Peut-il écrire dans la conversation (répondre, envoyer un modèle, lancer un scénario) ? Il faut la voir. Admin et
 * manager : oui. Agent : les siennes, celles du pot commun, et celles laissées à un de ses groupes.
 */
export function peutEcrire(p: PorteeActeur, c: CibleConversation): boolean {
  if (!voit(p, c)) return false;
  if (estAdmin(p) || estManager(p)) return true;
  if (c.assignedTo !== null) return aMoi(p, c);
  if (c.assignedGroup !== null) return p.mesGroupes.has(c.assignedGroup);
  return true;
}

/**
 * Peut-il PRENDRE la conversation, se l'affecter à lui (« Je m'en occupe ») ? Prendre, jamais réaffecter : elle n'est à
 * personne, ou à un de ses groupes, et il la voit. L'encadrement peut toujours ; un agent, si l'espace l'y autorise
 * (`agents_peuvent_prendre`, inchangé). Une seule règle pour la route qui écrit et le bouton qui s'affiche.
 */
export function peutPrendre(p: PorteeActeur, c: CibleConversation, agentsPeuventPrendre: boolean): boolean {
  if (p.acteur.userId === null || c.assignedTo !== null || !voit(p, c)) return false;
  const encadrement = estAdmin(p) || estManager(p);
  if (c.assignedGroup !== null && !encadrement && !p.mesGroupes.has(c.assignedGroup)) return false;
  return encadrement || agentsPeuventPrendre;
}

/**
 * Peut-il réaffecter (ou désaffecter) CETTE conversation ? Admin : toujours. Manager : celles qu'il voit. Agent : les
 * siennes, si l'espace l'y autorise (`agents_peuvent_reaffecter`). Vers QUI, c'est `cibleAutorisee`.
 */
export function peutReaffecter(p: PorteeActeur, c: CibleConversation): boolean {
  if (estAdmin(p)) return true;
  if (!voit(p, c)) return false;
  if (estManager(p)) return true;
  return p.regles.agentsPeuventReaffecter && aMoi(p, c);
}

/**
 * La cible est-elle permise à cet acteur ? « Désaffecter » suit le droit de réaffecter (choix annoncé à Julien). Un admin
 * vise tout. Un manager vise tout si l'espace le lui permet (`managers_hors_groupes`) ou s'il n'est dans aucun groupe ;
 * sinon ses collègues et ses groupes. Un agent vise tout s'il n'est dans aucun groupe ; sinon ses collègues et ses groupes.
 */
export function cibleAutorisee(p: PorteeActeur, cible: CibleAffectation): boolean {
  if (estAdmin(p) || cible === null) return true;
  const libre = p.mesGroupes.size === 0 || (estManager(p) && p.regles.managersHorsGroupes);
  if (libre) return true;
  return 'groupe' in cible ? p.mesGroupes.has(cible.groupe) : p.mesCollegues.has(cible.membre);
}

/** La portée d'un admin : rien à lire, tout est permis. */
export function porteeAdmin(acteur: ActeurConversation): PorteeActeur {
  return { acteur, mesGroupes: new Set(), mesCollegues: new Set(), regles: REGLES_PAR_DEFAUT };
}

/**
 * L'identifiant de l'acteur tel que la base peut le comparer : un uuid, sinon rien. Une clé d'API (`apikey:...`) ou
 * l'identité d'observation de /ops n'en sont pas : passés à `::uuid`, ils feraient échouer la requête entière.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const idComparable = (p: PorteeActeur): string | null => (p.acteur.userId !== null && UUID.test(p.acteur.userId) ? p.acteur.userId : null);

/** Le mode de visibilité de l'acteur, managers ramenés au vocabulaire des agents (`groupes` d'un manager = `collegues`). */
function modeDe(p: PorteeActeur): VisibiliteAgents {
  if (estManager(p)) return p.regles.visibiliteManagers === 'entreprise' ? 'entreprise' : 'collegues';
  return p.regles.visibiliteAgents;
}

/**
 * LA JUMELLE SQL DE `voit` (lot 4, spec § 7.2), pour la liste, les compteurs et les dossiers : un fragment sur l'alias `c`
 * de `conversations`. Les valeurs de la portée sont connues ici : elles entrent dans `params` (le fragment numérote ses
 * paramètres à la suite), et le fragment ne garde que les branches qui s'appliquent, sans condition évaluée par ligne.
 * 🔴 Elle doit rendre le MÊME verdict que `voit`, conversation par conversation :
 * `tests/integration/inbox-visibilite.integration.test.ts` les compare sur une table de cas.
 */
export function visibiliteSql(p: PorteeActeur, params: unknown[]): string {
  if (estAdmin(p)) return 'true';
  const nonAffectees = estManager(p) ? p.regles.visibiliteManagersNonAffectees : p.regles.visibiliteAgentsNonAffectees;
  const mode = modeDe(p);
  const branches: string[] = [];
  if (nonAffectees) branches.push('(c.assigned_to is null and c.assigned_group is null)');
  const moi = idComparable(p);
  if (moi !== null) {
    params.push(moi);
    branches.push(`c.assigned_to = $${params.length}::uuid`);
  }
  if (mode === 'entreprise') {
    branches.push('(c.assigned_to is not null or c.assigned_group is not null)');
  } else if (mode !== 'siennes') {
    if (p.mesGroupes.size > 0) {
      params.push([...p.mesGroupes]);
      branches.push(`c.assigned_group = any($${params.length}::uuid[])`);
    }
    if (mode === 'collegues' && p.mesCollegues.size > 0) {
      params.push([...p.mesCollegues]);
      branches.push(`c.assigned_to = any($${params.length}::uuid[])`);
    }
  }
  return branches.length === 0 ? 'false' : `(${branches.join(' or ')})`;
}

/**
 * LA JUMELLE SQL DE `peutEcrire`, pour ce qui « me concerne » : le panneau Détail et la pastille des non-lus. Un agent
 * n'y a que les siennes, le pot commun et les conversations de ses groupes, comme avant les groupes (encadrement, pot
 * commun, ou à moi) ; l'encadrement, tout ce qu'il voit. Même table de cas que `visibiliteSql`.
 */
export function ecritureSql(p: PorteeActeur, params: unknown[]): string {
  const voir = visibiliteSql(p, params);
  if (estAdmin(p) || estManager(p)) return voir;
  const branches = ['(c.assigned_to is null and c.assigned_group is null)'];
  const moi = idComparable(p);
  if (moi !== null) {
    params.push(moi);
    branches.push(`c.assigned_to = $${params.length}::uuid`);
  }
  if (p.mesGroupes.size > 0) {
    params.push([...p.mesGroupes]);
    branches.push(`(c.assigned_to is null and c.assigned_group = any($${params.length}::uuid[]))`);
  }
  return `(${voir} and (${branches.join(' or ')}))`;
}

/**
 * Les lignes de la section Affectation de la colonne de gauche (spec § 7.5) : quels membres et quels groupes l'acteur
 * voit-il, et le pot commun ? Un admin et le mode `entreprise` : tout ; `collegues` : lui, ses collègues et ses groupes ;
 * `groupes` : lui et ses groupes ; `siennes` : lui seul.
 */
export function lignesVisibles(p: PorteeActeur): { tousLesMembres: boolean; membres: ReadonlySet<string>; tousLesGroupes: boolean; groupes: ReadonlySet<string>; nonAffectees: boolean } {
  const id = idComparable(p);
  const moi = new Set(id === null ? [] : [id]);
  if (estAdmin(p)) return { tousLesMembres: true, membres: moi, tousLesGroupes: true, groupes: new Set(), nonAffectees: true };
  const nonAffectees = estManager(p) ? p.regles.visibiliteManagersNonAffectees : p.regles.visibiliteAgentsNonAffectees;
  const mode = modeDe(p);
  if (mode === 'entreprise') return { tousLesMembres: true, membres: moi, tousLesGroupes: true, groupes: new Set(), nonAffectees };
  if (mode === 'siennes') return { tousLesMembres: false, membres: moi, tousLesGroupes: false, groupes: new Set(), nonAffectees };
  const membres = mode === 'collegues' ? new Set([...moi, ...p.mesCollegues]) : moi;
  return { tousLesMembres: false, membres, tousLesGroupes: false, groupes: p.mesGroupes, nonAffectees };
}
