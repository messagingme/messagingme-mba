import type { Pool } from 'pg';
import { ESPACES_COMPTES_SQL, RANG_DANS_LE_COMPTE_SQL } from '../comptes/sql';
import { LimiteOffreError, type ContexteLimite } from './refus';
import type { Offre } from './offres';
import { TARIFS_HT, type Devise } from '../../web/lib/partage/devises';
import type { SourceOffres } from './offre.pg';

/**
 * 🔴 LE RÔLE EFFECTIF D'UN MEMBRE (spec du 2026-10-27, décision de Julien : « en Pro, tout le monde administrateur »,
 * promus d'office, même un membre restreint d'un Business qui redescend). Appliqué là où le rôle se relit à chaque
 * requête (la session, le jeton OAuth), donc par toutes les gardes et par l'Inbox. Le rôle ENREGISTRÉ ne bouge pas :
 * il reprend effet si l'espace remonte en Business.
 */
export function roleEffectif(offre: Offre, role: string): string {
  return offre === 'pro' ? 'admin' : role;
}

/**
 * Sa jumelle SQL, pour les lectures qui comparent le rôle en base (la validité d'un jeton OAuth, les destinataires des
 * e-mails du produit) : `u` est l'alias de `users`. Une seule définition, sur l'offre calculée (`offre_de_l_espace`).
 */
export function roleAdminEffectifSql(u: string): string {
  return `(${u}.role = 'admin' or offre_de_l_espace(${u}.tenant_id) = 'pro')`;
}

/**
 * 🔴 UN COMPTE QUI OCCUPE UNE PLACE DE L'OFFRE : actif, et tenu ni par l'agence de l'espace (0367) ni par le compte dont
 * l'espace est un numéro ajouté (0396 : la personne occupe déjà sa place dans le principal). Le seul texte, lu par la
 * limite à l'invitation, le rang des membres et l'usage affiché : un écart ferait refuser une place que l'écran dit libre.
 * `u` est l'alias de `users`.
 */
export const OCCUPE_UNE_PLACE_SQL = (u: string): string => `${u}.disabled_at is null and not ${u}.membre_agence and not ${u}.membre_du_compte`;

/**
 * La personne derrière un accès : son adresse, sans casse. Deux accès de la même adresse dans deux numéros d'un compte sont
 * la même personne, qu'elle y ait déjà son identité ou une invitation en attente (`MEME_PERSONNE`, `src/agences/membres.pg.ts`).
 */
export const PERSONNE_SQL = (u: string): string => `lower(${u}.email)`;

/**
 * 🔴 LES PERSONNES QUE COMPTE LA LIMITE DE MEMBRES (lot 2 des comptes) : une ligne par personne qui occupe une place dans
 * les numéros comptés du compte de `espace` (`ESPACES_COMPTES_SQL`), administratrice si elle l'est dans un de ses accès,
 * rangée par son PREMIER accès : le rang de l'espace dans le compte (le principal d'abord, puis les numéros ajoutés dans
 * l'ordre de leur ajout), puis l'ancienneté. La limite à l'invitation et le rang du gel lisent ce texte, et lui seul : une
 * personne compte une fois, et celle qui dépasse la formule la dépasse dans tous ses numéros. Pour un espace seul, ce sont
 * ses comptes, dans l'ordre d'aujourd'hui. Une table dérivée (`cle`, `admin`, `rang`, `created_at`, `id`).
 * `exclure` : l'accès qu'on modifie, qui ne se compte pas lui-même (une expression SQL d'uuid, nulle sinon).
 */
export const PERSONNES_COMPTEES_SQL = (espace: string, exclure = 'null::uuid'): string => `(
    select distinct on (${PERSONNE_SQL('v')}) ${PERSONNE_SQL('v')} as cle,
           bool_or(v.role = 'admin') over (partition by ${PERSONNE_SQL('v')}) as admin,
           ${RANG_DANS_LE_COMPTE_SQL('e')} as rang, v.created_at, v.id
      from users v join tenants e on e.id = v.tenant_id
     where v.tenant_id = any(${ESPACES_COMPTES_SQL(espace)}) and ${OCCUPE_UNE_PLACE_SQL('v')}
       and (${exclure} is null or v.id <> ${exclure})
     order by ${PERSONNE_SQL('v')}, ${RANG_DANS_LE_COMPTE_SQL('e')}, v.created_at, v.id)`;

/** Les limites de membres d'une offre (`droits.limites`) : `null` = sans limite. */
export interface LimitesMembres {
  utilisateurs: number | null;
  admins: number | null;
  /** L'offre de l'espace, quand l'appelant la connaît : la phrase du refus en dépend (livraison 7). */
  offre?: Offre;
  /** L'espace d'une agence (0384) : ses invités sont administrateurs, comme en Pro. */
  agence?: boolean;
  /**
   * Les sièges du Pro vivant (livraison 7) : ceux déjà payés, la formule et la devise, qui fixent le prix du suivant. `null` ou absent :
   * pas de siège à vendre (pas de Pro, ou les prix des sièges pas posés), le refus ne propose rien à acheter.
   */
  siege?: { achetes: number; periodicite: 'mois' | 'an'; devise: Devise } | null;
}

/**
 * Le rang d'un membre actif dans son espace (`PgUserStore.rangMembre`) : ce qu'il faut pour savoir s'il tient dans
 * l'offre. `adminsAvant` et `autresAvant` : les membres actifs du même genre créés avant lui ; `admins` : tous les
 * administrateurs actifs.
 */
export interface RangMembre {
  estAdmin: boolean;
  adminsAvant: number;
  autresAvant: number;
  admins: number;
}

/**
 * 🔴 LES MEMBRES EN TROP AU RETOUR EN BASE (lot 6, livraison B2a, spec § 7) : la limite que ce membre dépasse, `null`
 * s'il tient. L'ordre qui fait foi : les administrateurs d'abord, du plus ancien au plus récent, dans la limite
 * d'administrateurs (le plus ancien garde toujours l'accès) ; puis les autres membres, du plus ancien au plus récent,
 * jusqu'à la limite d'utilisateurs. Un administrateur au-delà de sa limite ne prend pas la place d'un autre membre.
 */
export function limiteDepassee(r: RangMembre, l: LimitesMembres): 'utilisateurs' | 'admins' | null {
  if (r.estAdmin) {
    if (l.admins !== null && r.adminsAvant >= l.admins) return 'admins';
    if (l.utilisateurs !== null && r.adminsAvant >= l.utilisateurs) return 'utilisateurs';
    return null;
  }
  const adminsGardes = l.admins === null ? r.admins : Math.min(r.admins, l.admins);
  if (l.utilisateurs !== null && adminsGardes + r.autresAvant >= l.utilisateurs) return 'utilisateurs';
  return null;
}

/** Un membre au-delà de l'offre : la limite dépassée et son maximum, pour le refus 402 (`corpsRefusLimite`). */
export interface HorsOffreMembre {
  limite: 'utilisateurs' | 'admins';
  max: number;
  /** L'offre de l'espace : un Pro à 4 utilisateurs (un siège) n'est la limite d'aucune offre de la grille. */
  offre?: Offre;
}

/** La question que posent la garde des sessions et celle des jetons de Claude, au même endroit. */
export interface GelMembres {
  horsOffre(tenantId: string, userId: string): Promise<HorsOffreMembre | null>;
}

/**
 * Le gel des membres, sur l'offre en cache : le rang n'est lu que pour un espace limité (Base, Pro), une seule requête
 * de plus par appel de ces espaces. Un membre introuvable n'est pas gelé ici : la garde le refuse déjà (session révoquée).
 * Un compte de l'agence n'a pas de rang (`rangMembre`), donc jamais gelé.
 * 🔴 En Entreprise, jamais (décision de Julien du 2026-10-07) : une limite posée depuis `/ops` est un contrat négocié,
 * elle ne bloque que les invitations (`verifierPlaceMembre`) et ne coupe personne sur un chiffre tapé. Le Business, posé
 * à la main comme elle (spec du 2026-10-27), suit la même règle.
 */
export function creerGelMembres(d: {
  offres: SourceOffres;
  rang(tenantId: string, userId: string): Promise<RangMembre | null>;
}): GelMembres {
  return {
    async horsOffre(tenantId, userId) {
      const { offre, droits } = await d.offres.offreDe(tenantId);
      if (offre === 'entreprise' || offre === 'business') return null;
      const { limites } = droits;
      const l: LimitesMembres = { utilisateurs: limites.utilisateurs, admins: limites.admins };
      if (l.utilisateurs === null && l.admins === null) return null;
      const r = await d.rang(tenantId, userId);
      if (r === null) return null;
      const limite = limiteDepassee(r, l);
      const max = limite === null ? null : l[limite];
      return limite === null || max === null ? null : { limite, max, offre };
    },
  };
}

/**
 * LA LIMITE DE MEMBRES DE L'OFFRE (lot 6, spec § 4) : les comptes actifs de l'espace, invitations en attente comprises (un
 * invité qui ne s'est pas encore connecté occupe sa place), et les administrateurs à part. Vérifiée à l'invitation, au
 * passage en administrateur et à la réactivation d'un compte (`PgUserStore`).
 *
 * ⚠️ Lecture puis écriture, sans verrou : deux invitations simultanées à la dernière place peuvent passer toutes les deux.
 * 🔴 Au COMPTE (lot 2 des comptes) : ce sont les personnes du compte de l'espace qui se comptent (`PERSONNES_COMPTEES_SQL`).
 */
export async function verifierPlaceMembre(
  q: Pick<Pool, 'query'>,
  tenantId: string,
  limites: LimitesMembres,
  /** Le rôle que le compte aura : un administrateur compte aussi dans la limite des administrateurs. */
  role: string,
  /** Le compte qu'on modifie : il ne se compte pas lui-même. */
  exclure: string | null,
): Promise<void> {
  if (limites.utilisateurs === null && limites.admins === null) return;
  const r = await q.query<{ membres: number; admins: number }>(
    `select count(*)::int as membres, (count(*) filter (where p.admin))::int as admins
       from ${PERSONNES_COMPTEES_SQL('$1::uuid', '$2::uuid')} p`,
    [tenantId, exclure],
  );
  const { membres, admins } = r.rows[0] ?? { membres: 0, admins: 0 };
  const offre: ContexteLimite = limites.offre ? { offre: limites.offre } : {};
  // Les administrateurs ne s'achètent pas (2 au plus en Pro, quels que soient ses sièges) : un administrateur de trop se
  // refuse D'ABORD, sinon un siège serait proposé et payé pour une invitation refusée ensuite (Y1 de la relecture).
  if (role === 'admin' && limites.admins !== null && admins >= limites.admins) throw new LimiteOffreError(tenantId, 'admins', limites.admins, offre);
  if (limites.utilisateurs !== null && membres >= limites.utilisateurs) {
    // Le siège qui lève la limite d'un Pro (livraison 7), au prix de sa formule : proposé à une INVITATION seulement
    // (`exclure` nul ; une réactivation garde son bandeau), et seulement si un siège suffit (exactement à la limite : des
    // membres déjà au-delà, un Pro repris après une Free, n'entreraient pas avec un seul).
    const s = limites.siege;
    const unSiegeSuffit = s && exclure === null && membres === limites.utilisateurs;
    throw new LimiteOffreError(tenantId, 'utilisateurs', limites.utilisateurs, unSiegeSuffit
      ? { ...offre, siege: { cible: s.achetes + 1, periodicite: s.periodicite, prixHtCentimes: TARIFS_HT[s.devise].siege[s.periodicite], devise: s.devise } }
      : offre);
  }
}
