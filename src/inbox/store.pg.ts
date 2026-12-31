import type { DernierRecu } from '../agent/relais';
import type { Pool, PoolClient } from 'pg';
import { journaliser } from '../lib/journal';
import { messageDe } from '../lib/erreur';
import type { InboxStore, InboundMessage } from '../webhooks/inbound';
import { MATCH_BY_WAID_SQL } from '../crm/contact-store.pg';
import { parcoursTientLeFilSql, DELAI_PARCOURS_TIENT_LE_FIL_MS, MARGE_DEMARRAGE_PARCOURS } from './parcours-tient-le-fil';
import { ENTRANT_SQL, vautReponseDeLEquipe, type OrigineMessage } from './origine';
import {
  porteeAdmin, visibiliteSql, ecritureSql, lignesVisibles, REGLES_PAR_DEFAUT, VISIBILITES_AGENTS, VISIBILITES_MANAGERS,
  type ActeurConversation, type CibleConversation, type PorteeActeur, type VisibiliteAgents, type VisibiliteManagers,
} from './assignment';
import { choisirDestinataire } from './distribution';
import type { RegleGroupe } from './groupes.pg';
import { roleAdminEffectifSql } from '../offres/membres';
import { MEDIA_EXPIRE_SQL } from './media-entrant';
import { MEMBRE_QUI_RECOIT_SQL } from './assignation-campagne';
import { dureeConservationSql } from './retention';
import { DROITS, GRACE_RETOUR_BASE_JOURS } from '../offres/offres';
import { FENETRE_SERVICE_MS } from '../workflow/engine';
import type { EcritureDuFil } from './fil';
import { canalDuFil, estAdresseDeVisiteur, estVisiteurSql } from '../crm/identity';
import { debutDAdresseCherche } from '../../web/lib/partage/visiteur';
import type { ContenuDuSite } from '../chat-site/contenu';
import type { ContenuDuModele, ModeleRecu } from '../../web/lib/partage/contenu-modele';
import { canalLu, type Canal } from '../../web/lib/partage/canaux';
import { lireEmailsDuFil, type EmailDuFil } from '../email/fils.pg';
import {
  CAUSE_MESSAGE_DU_CONTACT, HISTORIQUE_MAX, acteurSql, automatique, borner, colonnesAuteur,
  type AuteurDuChangement, type DetailConversation, type EvenementConversation, type QuiEvenement, type TypeEvenement,
} from './evenements';
import { STATUTS_CONVERSATION, type StatutConversation } from '../../web/lib/partage/statuts-conversation';

/**
 * Au-delà de cet âge, notre dernier envoi n'est plus « en vol » : Meta l'a traité (il acquitte en une seconde),
 * et rendre le fil ne peut plus faire la course avec lui. Lu par `demanderReleaseMba`. Large exprès : une file
 * d'accusés en retard ne doit pas rouvrir la course.
 */
export const ENVOI_EN_VOL = '10 minutes';

/**
 * Qui détient la conversation, et donc qui répond au client. `app_workflow` est le seul état qui autorise un
 * scénario à avancer ou à démarrer. `mba` ne s'écrit que sur la parole de Meta : un `release` qu'il a accepté, ou
 * un entrant `standby`. Qui écrit cette colonne, et dans quel ordre : `src/inbox/fil.ts`, seul.
 */
export type ControlOwner = 'app_workflow' | 'app_human' | 'mba';


export interface ConversationSummary {
  id: string;
  waId: string;
  profileName: string | null;
  lastPreview: string | null;
  lastMessageAt: string;
  /**
   * La fiche du contact (`conversations.contact_id`) : l'outil `list_conversations` la rend pour que l'assistant
   * étiquette les contacts d'un thème. Optionnel pour les faux de test.
   */
  contactId?: string | null;
  /**
   * Le point de reprise de la pagination, opaque, et surtout pas `lastMessageAt` : tronqué à la milliseconde
   * alors que Postgres stocke la microseconde, il ferait sauter sans bruit les conversations actives dans la
   * même milliseconde (`(last_message_at, id) < (curseur, id)`). Optionnel pour les faux de test.
   */
  curseur?: string;
  controlOwner: ControlOwner;
  /** Un message entrant est arrivé depuis la dernière ouverture du fil par un opérateur. */
  unread: boolean;
  /**
   * Membre à qui la conversation est confiée (`null` = personne, ouverte à tous). Indépendant de
   * `controlOwner`, qui dit ce qui parle : une conversation peut être affectée et tenue par le scénario.
   */
  assignedTo: string | null;
  /** Nom du membre affecté, pour l'afficher sans un second aller-retour. */
  assignedToName: string | null;
  /**
   * Le groupe qui garde la conversation (0334), `null` = aucun. Jamais avec `assignedTo` (CHECK d'exclusivité). Toujours
   * rendu par `listConversations` ; optionnel pour les lecteurs, qui lisent une absence comme « aucun groupe ».
   */
  assignedGroup?: string | null;
  assignedGroupName?: string | null;
  /**
   * La conversation a-t-elle été signalée à la main ? Distinct du dossier « Signalé », qui montre aussi le
   * constat de l'analyse : l'écran ne doit proposer « ne plus signaler » que sur un signalement manuel.
   * Optionnel, lu comme `false`.
   */
  signaleeMain?: boolean;
  /**
   * Un opérateur l'a marquée « Traité » et le contact n'a rien écrit depuis : la pastille de la ligne et le
   * geste inverse du menu. Optionnel, lu comme « pas traitée ».
   */
  traitee?: boolean;
  /**
   * « En attente » (0398) : l'équipe a répondu et attend le contact. Hors d'« À traiter » jusqu'à son prochain message,
   * et toujours un fil que l'équipe tient (`PgInboxStore.mettreEnAttente`).
   */
  enAttente: boolean;
  /**
   * Marquée urgente (migration 0216), par un collaborateur ou un agent IA : la pastille rouge, le geste inverse du
   * menu, et le RANG du curseur de « À traiter » (`ListConversationsOptions.before.urgente`). Optionnel, lu comme
   * « pas urgente ».
   */
  urgente?: boolean;
  /**
   * Les trois autres statuts du menu de dossiers, pour l'étiquette de la ligne (demande de Julien, 2026-12-01) :
   * dans « À traiter » (`A_TRAITER_SQL`, hors archivées comme le compteur), « Signalé » (l'union du signalement
   * manuel et du constat de l'analyse, comme le dossier) et « Archivé ». Optionnels, lus comme `false`.
   */
  aTraiter?: boolean;
  signalee?: boolean;
  archivee?: boolean;
}
/** Les chiffres du menu de dossiers de l'Inbox, lus ensemble puisqu'ils sont affichés ensemble. */
export interface CompteursInbox {
  /** Toutes les conversations non archivées de l'espace. */
  tout: number;
  aTraiter: number;
  /**
   * Celles de « À traiter » qui ont un message entrant pas encore ouvert (`UNREAD_SQL`, le même « non lu » que la
   * pastille) : le menu met « À traiter » en gras tant qu'il en reste (décision de Julien du 2026-10-13).
   */
  aTraiterNonLues: number;
  /** Non archivées et marquées urgentes (migration 0216). Elles sont aussi comptées dans `tout`. */
  urgentes: number;
  /** Non archivées, où le client a écrit au moins une fois (`CLIENT_A_REPONDU_SQL`). Elles sont aussi comptées dans `tout`. */
  repondues: number;
  signalees: number;
  archivees: number;
  /** Non archivées et marquées « Traité ». Elles sont aussi comptées dans `tout`. */
  traitees: number;
  /** Non archivées et « En attente » (0398). Elles sont aussi comptées dans `tout`. */
  enAttente: number;
  /** Non archivées et confiées à personne. */
  nonAffectees: number;
  /** L'acteur voit-il le pot commun (lot 4) ? Sinon l'écran ne montre pas la ligne « Non affecté ». */
  voitNonAffectees?: boolean;
  /**
   * Les membres de l'espace que l'acteur voit, y compris ceux qui n'ont aucune conversation. `nonLues` : celles qui lui
   * sont affectées et ont un message entrant pas encore ouvert ; son nom passe en gras tant qu'il en reste.
   */
  parMembre: Array<{ userId: string; nom: string; n: number; nonLues: number }>;
  /** La charge de chaque groupe (0334) : les conversations qu'il garde, ni à personne ni à un membre. */
  parGroupe?: Array<{ groupeId: string; nom: string; n: number; nonLues: number }>;
}

/** Options de lecture de l'inbox, toutes optionnelles : sans elles, la première page. */
export interface ListConversationsOptions {
  /**
   * Une conversation précise, par son identifiant (lien « Ouvrir la conversation » du mini-CRM). Ignore les
   * dossiers, sinon une conversation archivée ou traitée rendrait une liste vide ; la garde d'espace reste
   * posée.
   */
  id?: string;
  /** Taille de page. Défaut 100, borné à 200 : la valeur vient d'une query string. */
  limit?: number;
  /**
   * Curseur : reprendre strictement après cette conversation, dans l'ordre d'affichage. On passe le dernier
   * élément de la page précédente. `at` est l'horodatage de son dernier message, `id` départage les ex æquo.
   * `urgente` est son RANG dans « À traiter », le seul dossier qui trie d'abord sur l'urgence : la valeur que la page
   * précédente a rendue (`ConversationSummary.urgente`), jamais relue en base, sinon une urgence posée ou levée entre
   * deux pages déplacerait le point de reprise et ferait sauter des conversations. Absent = `false`, le rang de toute
   * conversation d'avant 0216 ; ignoré hors de « À traiter ».
   */
  before?: { at: string; id: string; urgente?: boolean };
  /** N'garder que les fils dont le scénario ne s'occupe plus (onglet « À traiter »). */
  aTraiter?: boolean;
  /** Le dossier « Urgent » : non archivées, marquées urgentes. Pas exclusif : elles restent dans « Tout ». */
  urgentes?: boolean;
  /**
   * Le dossier « Le client a répondu » (`CLIENT_A_REPONDU_SQL`) : non archivées, où le client a écrit au moins une fois,
   * quel que soit qui a parlé en dernier. Pas exclusif : elles restent dans « Tout ».
   */
  repondues?: boolean;
  /** Le dossier archivé. Absent ou faux = les dossiers ordinaires, qui excluent les archivées. */
  archivees?: boolean;
  /** Le dossier « Traité » : non archivées, marquées « Traité ». Pas exclusif : elles restent dans « Tout ». */
  traitees?: boolean;
  /** Le dossier « En attente » : non archivées, où l'équipe attend le contact. Pas exclusif : elles restent dans « Tout ». */
  enAttente?: boolean;
  /**
   * Filtrer sur l'affectation : un identifiant de membre, ou `'aucune'` pour les conversations que personne
   * ne s'est vu confier. Absent = toutes, affectées ou non.
   */
  affectee?: string | 'aucune';
  /** Les conversations laissées à ce groupe (0334, `?groupe=<id>`). */
  groupe?: string;
  /**
   * 🔴 Ce que voit cet acteur (lot 4 des groupes, `visibiliteSql`) : la route de l'Inbox la passe TOUJOURS. Absente,
   * toutes les conversations de l'espace : pour les lecteurs sans acteur de console (Claude, l'API publique, les tâches).
   */
  visibilite?: PorteeActeur;
  /**
   * Le dossier « Signalé » : l'union du signalement posé à la main (`signalee_le`) et du constat d'injure de
   * l'analyse.
   */
  signalees?: boolean;
  /**
   * La période du DERNIER message (`list_conversations` de l'assistant) : `depuis` incluse, `jusqua` exclue, en
   * instants ISO absolus. Servie par l'index de la pagination (`tenant_id, last_message_at desc, id desc`, 0069).
   */
  depuis?: string;
  jusqua?: string;
  /**
   * La loupe de l'Inbox : un texte cherché, sans casse, dans le nom du contact, son numéro et l'aperçu du dernier
   * message. Il se COMBINE au dossier (on cherche dans ce qu'on regarde). Les jokers de LIKE y sont littéraux, et un
   * numéro tapé avec espaces ou « + » se compare sur ses seuls chiffres. Vide = aucun filtre. Même règle à l'écran,
   * pour les conversations déjà chargées : `web/lib/inbox-recherche.ts`.
   */
  recherche?: string;
}

/**
 * La longueur de la loupe, au plus : le magasin coupe au-delà, l'outil MCP `list_conversations` refuse et l'annonce dans
 * son schéma (B10, livraison 8b).
 */
export const RECHERCHE_CONVERSATIONS_MAX = 80;

/** Le texte tapé dans la loupe, en motif LIKE littéral : `%`, `_` et l'antislash ne sont pas des jokers. */
function motifLitteral(texte: string): string {
  return `%${texte.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
}

export interface ConversationMessage {
  id: string;
  direction: 'in' | 'out';
  type: string | null;
  body: string | null;
  buttonPayload: string | null;
  createdAt: string;
  /**
   * Le point de reprise du delta, opaque, et surtout pas `createdAt` : un `Date` JavaScript n'a que la
   * milliseconde quand Postgres stocke la microseconde, et un curseur tronqué ferait revenir le dernier message
   * à chaque rafraîchissement. Un curseur est fabriqué par le serveur et renvoyé tel quel, jamais reconstruit.
   * Optionnel pour les faux de test.
   */
  curseur?: string;
  /** Un message d'avant la connexion du numéro, repris de l'application WhatsApp Business (`messages_repris`, 0365). */
  repris?: true;
  /**
   * L'identifiant de Meta (`wamid.…`), `null` pour un message qui n'en a pas : `get_messages` en fait l'identifiant
   * PUBLIC du message (`idPublic`), celui que lit `get_message_status`. Optionnel pour les faux de test.
   */
  metaMessageId?: string | null;
  /**
   * Le statut que Meta a annoncé pour un message sortant (`sent`, `delivered`, `read`, `failed`, migration 0225), nul
   * tant qu'aucun accusé n'est arrivé et pour un message reçu. Optionnel pour les faux de test.
   */
  statut?: string | null;
  /**
   * Ce que le contact a lu d'un modèle WhatsApp envoyé. Nul pour tout autre message, et pour un modèle parti avant le
   * 2026-12-24 : `body` n'en porte que le nom. Optionnel pour les faux de test.
   */
  modele?: ModeleRecu | null;
  /** Auteur d'un message sortant (name sinon partie locale de l'email). null = pas d'auteur (legacy/auto).
   *  Optionnel : les mocks de test qui omettent le champ restent valides. */
  senderName?: string | null;
  /** Canal de cette bulle : le fil est unique par contact, c'est le message qui porte le tuyau emprunté.
   *  Optionnel : les faux de test qui omettent le champ restent valides (traités en WhatsApp). */
  /** `email` : un e-mail de `conversation_emails` (0394), que seuls l'Inbox et `get_messages` reçoivent. */
  channel?: Canal | 'email';
  /** Seulement sur un e-mail. */
  email?: EmailDuFil;
  /**
   * Ce message porte-t-il un fichier chez Meta ? Un booléen, jamais l'identifiant : seul le serveur s'en sert
   * (l'URL de Meta exige notre jeton), l'écran doit seulement savoir s'il propose le fichier.
   */
  aMedia?: boolean;
  /**
   * Le fichier a-t-il dépassé le délai de Meta (`DUREE_MEDIA_RECU_JOURS`) ? L'écran dit alors « expiré » au
   * lieu d'un bouton qui échoue. Vrai seulement si le message porte un média.
   */
  mediaExpire?: boolean;
  /** Le nom de fichier d'un document reçu, tel que WhatsApp l'annonce. */
  mediaNom?: string | null;
  /**
   * La transcription du vocal, quand un opérateur l'a demandée. Séparée de `body` et marquée comme telle à
   * l'écran : c'est la lecture d'un modèle, pas ce que le client a dit.
   */
  transcription?: string | null;
  /**
   * La langue dans laquelle le vocal a été dit, selon le modèle de transcription : évite de traduire un vocal
   * déjà dans la langue du lecteur, et alimente la langue du contact.
   */
  transcriptionLangue?: string | null;
  /**
   * Notre lecture d'un message entrant, dans la langue de la console. À côté de `body`, jamais à sa place :
   * `body` garde ce que le client a écrit, et c'est lui qui fait foi.
   */
  traduction?: string | null;
  /** La langue de `traduction`, bornée à nos deux langues de console. */
  traductionLangue?: string | null;
  /**
   * Ce que l'opérateur a écrit avant de faire traduire, sur un message sortant. Le sens s'inverse ici : sur un
   * sortant, `body` porte ce qui est parti (le texte traduit), et cette colonne l'original.
   */
  redactionOrigine?: string | null;
}

/**
 * « Non lu » = un message entrant plus récent que la dernière ouverture du fil (`last_read_at` null = jamais
 * ouvert). Seul l'entrant compte, sinon chaque campagne rallumerait le compteur. Fragment partagé par la liste
 * et le compteur, pour que la pastille ne montre pas un nombre que la liste ignore. `c` = alias de
 * `conversations`. Un e-mail resté sans réponse compte aussi, sur la date que la conversation porte ; sous `coalesce`, sinon
 * une conversation sans e-mail rendrait « faux ou NULL », donc un `unread` nul.
 */
const UNREAD_SQL = `(exists (
  select 1 from conversation_messages m
  where m.conversation_id = c.id and m.direction = 'in'
    and m.created_at > coalesce(c.last_read_at, to_timestamp(0))
) or coalesce(c.email_a_traiter_le > coalesce(c.last_read_at, to_timestamp(0)), false))`;

/**
 * Le dossier « À traiter », défini une fois : « quelqu'un attend quelque chose de nous ». Fragment partagé par
 * la liste, les compteurs du menu et la vieille route de comptage. `c` = alias de `conversations`.
 *
 *  - le scénario ne gère plus le fil (`control_owner <> 'app_workflow'`) ;
 *  - le contact a parlé en dernier, quel que soit le détenteur (humain ou robot) : un fil où l'on vient de
 *    répondre attend le contact. Un sens nul veut dire aucun message (fil ouvert depuis la fiche), il n'y entre
 *    pas. `is not null and <> 'out'` et non `not (... = 'out')` : en logique à trois valeurs, un prédicat NULL
 *    exclut la ligne ;
 *  - ou l'agent de Meta a escaladé (`escaladee_le`) : sa dernière phrase est sortante, mais le client attend un
 *    humain, jusqu'à la première réponse d'un opérateur ;
 *  - et personne ne l'a marqué « Traité », ni « En attente » (0398 : l'équipe attend le contact, c'est l'inverse) : le
 *    prochain vrai message du contact efface ces statuts, une réaction (👍) non.
 *
 * 🔴 Sans les e-mails : la page HubSpot, l'API publique et le panneau du chat du site lisent ce fragment, et n'en montrent aucun.
 */
export const ATTEND_UN_MESSAGE_SQL = `c.control_owner <> 'app_workflow' and ((c.last_direction is not null and c.last_direction <> 'out') or c.escaladee_le is not null) and c.traitee_le is null and c.en_attente_le is null`;

/**
 * Le dossier « À traiter » de l'Inbox : ce qui précède, ou un e-mail reçu auquel personne n'a répondu, MÊME si un scénario ou un agent IA
 * suit le contact sur WhatsApp (décision de Julien du 2026-12-27 : le robot continue, l'e-mail attend l'équipe).
 */
export const A_TRAITER_SQL = `((${ATTEND_UN_MESSAGE_SQL}) or (c.email_a_traiter_le is not null and c.traitee_le is null and c.en_attente_le is null))`;

/** Pourquoi une conversation ne se met pas « En attente » (0398), quel que soit son détenteur. */
export type RefusEnAttente = 'client_a_ecrit' | 'archivee';

/**
 * Combien de secondes une dernière activité du contact que son message ne suit pas encore se lit comme un message EN
 * COURS D'ÉCRITURE (`refusEnAttenteSql`). L'intervalle réel est de quelques millisecondes ; cinq secondes couvrent une base
 * chargée. Pas plus : une redélivrance de Meta a la même apparence, et refuse à tort pendant ce temps.
 */
export const ENTRANT_EN_COURS_S = 5;

/**
 * Le refus de mettre `c` « En attente », ou nul : écrit UNE fois, lu avant de prendre le fil chez Meta
 * (`avantMiseEnAttente`) puis dans l'écriture (`mettreEnAttente`).
 *
 * `archivee` : archiver lève le statut, les deux ne vont donc jamais ensemble ; posé là, il serait hors de tout dossier.
 *
 * `client_a_ecrit` : `vu` (un paramètre, nul = aucune précondition) dit jusqu'où l'appelant a lu. L'écran a quelques
 * secondes de retard, et poser par-dessus un message que personne n'a vu le cacherait jusqu'au suivant.
 *
 * 🔴 LU SUR LES MESSAGES, PAS SUR `last_message_at` : une redélivraison de Meta et une réaction l'avancent sans rien à
 * lire, et notre réponse, partie sans avoir vu le message du contact, en efface le sens. L'e-mail sans réponse se lit à
 * part, sur sa colonne. À la MILLISECONDE : un instant passé par un `Date` a perdu ses microsecondes, et le message lu
 * paraîtrait plus récent. `created_at > vu` est redondant : il sert l'index partiel des entrants (0092).
 *
 * 🔴 `vu` PEUT ÊTRE L'INSTANT DE LA LISTE (la sélection en lot, `seen_until` de Claude), qui PRÉCÈDE de peu le message qu'il
 * annonce : `recordInbound` avance `last_message_at`, puis écrit le message. Ce message-là a été lu. On le reconnaît à
 * ce qu'il suit `vu` de moins d'une seconde sans qu'aucun autre ne soit entre les deux, `vu` compris : l'instant d'un
 * message affiché porte toujours ce message, donc la règle y reste stricte.
 *
 * 🔴 ET LE MESSAGE EN COURS D'ÉCRITURE : entre les deux requêtes de `recordInbound`, la conversation a avancé (et « En
 * attente » est déjà levé) mais le message n'existe pas. Une pose acceptée là le cacherait. On le reconnaît à une dernière
 * activité du contact, toute fraîche, qu'aucun message ne porte (`ENTRANT_EN_COURS_S`). Ces colonnes sont relues après
 * le verrou de ligne de l'écriture : une pose qui a attendu la première requête voit l'intervalle.
 */
const refusEnAttenteSql = (c: string, vu: string): string => `case
  when ${c}.archived_at is not null then 'archivee'
  when date_trunc('milliseconds', ${c}.email_a_traiter_le) > ${vu}::timestamptz
    or exists (select 1 from conversation_messages m
                where m.conversation_id = ${c}.id and ${ENTRANT_SQL}
                  and m.created_at > ${vu}::timestamptz and date_trunc('milliseconds', m.created_at) > ${vu}::timestamptz
                  and (m.created_at > ${vu}::timestamptz + interval '1 second'
                       or exists (select 1 from conversation_messages p
                                   where p.conversation_id = m.conversation_id and p.created_at < m.created_at
                                     and p.created_at >= date_trunc('milliseconds', ${vu}::timestamptz))))
    or (${c}.last_direction = 'in' and date_trunc('milliseconds', ${c}.last_message_at) > ${vu}::timestamptz
        and ${c}.last_message_at > now() - interval '${ENTRANT_EN_COURS_S} seconds'
        and not exists (select 1 from conversation_messages m where m.conversation_id = ${c}.id and m.created_at >= ${c}.last_message_at))
    then 'client_a_ecrit' end`;

/**
 * Les statuts d'une conversation, définis une fois : la liste de l'Inbox les affiche, et le bloc Condition d'un scénario
 * les teste (`statutsDeLaConversation`). `c` = alias de `conversations`. Les mêmes conditions que les dossiers et leurs
 * compteurs (`compterConversations`) : une étiquette qui dirait autre chose que son dossier serait un second avis.
 */
const STATUT_SQL: Record<StatutConversation, string> = {
  a_traiter: `(c.archived_at is null and ${A_TRAITER_SQL})`,
  en_attente: '(c.en_attente_le is not null)',
  traitee: '(c.traitee_le is not null)',
  urgente: '(c.urgente_le is not null)',
  signalee: '(c.signalee_le is not null or exists (select 1 from conversation_analysis a where a.conversation_id = c.id and a.abusive))',
  archivee: '(c.archived_at is not null)',
};

/**
 * Le dossier « Le client a répondu », défini une fois : le client a écrit AU MOINS UNE FOIS dans ce fil, qu'il réponde à
 * une campagne ou qu'il ait écrit le premier, et quel que soit qui a parlé en dernier (retour client du 2026-12-17 :
 * chez un espace qui envoie des campagnes en masse, « Tout » noie les réponses, et « À traiter » perd celles auxquelles
 * l'agent de Meta a déjà répondu). Une réaction compte : c'est un message du client, comme pour `derniere_reponse_le`.
 * Fragment partagé par la liste et le compteur. `c` = alias de `conversations`. ⚠️ À ne pas confondre avec le
 * `CLIENT_A_ECRIT_SQL` privé de l'analyse (`src/analysis/store.pg.ts`) : lui ne compte que depuis la dernière analyse et
 * sans les réactions, parce qu'il décide s'il y a une nouvelle demande à analyser ; ce dossier dit si le client a écrit.
 *
 * 🔴 SERVI PAR L'INDEX PARTIEL `conversation_messages_unread_idx` (0092, `(conversation_id, created_at) where direction =
 * 'in'`) : son prédicat est impliqué par `m.direction = 'in'`, donc une sonde par conversation. Réécrire ce test sur une
 * autre colonne, ou en `in (select ...)` (un hachage de tous les entrants de la base), sort de ce contrat sans erreur.
 */
export const CLIENT_A_REPONDU_SQL = `exists (select 1 from conversation_messages m where m.conversation_id = c.id and m.direction = 'in')`;

/**
 * Ce qu'on lit d'un message du fil, et sa traduction en `ConversationMessage`, écrits UNE fois pour
 * `getMessages` (la console) et `getDerniersMessages` (le serveur MCP) : ce `select` nomme des colonnes dont la
 * migration doit précéder le code, et deux copies dériveraient. `m` = `conversation_messages`, `u` = l'auteur.
 * sender_name : name, sinon la partie locale de l'email. curseur : cf. `ConversationMessage.curseur`. Les
 * colonnes de traduction et de transcription sont nommées ici : leur migration passe avant le code.
 */
const SELECT_MESSAGES_SQL = `select m.id, m.meta_message_id, m.direction, m.type, m.body, m.button_payload, m.created_at, m.channel,
              (m.media_id is not null) as a_media, m.transcription, m.transcription_langue,
              -- 🔴 media_nom (migration 0160) est NOMMEE ici : la migration passe donc AVANT le deploiement,
              -- sans quoi ce select rend 42703 et le fil entier tombe, toutes les 4 s.
              (m.media_id is not null and ${MEDIA_EXPIRE_SQL}) as media_expire, m.media_nom,
              m.traduction, m.traduction_langue, m.redaction_origine,
              -- Le contenu d'un message du SITE porte des adresses de fichiers : seul celui d'un modèle sort d'ici.
              case when m.type = 'template' then m.contenu end as modele, m.template_name,
              -- statut (migration 0225, déjà appliquée) : la carte HubSpot dit un modèle non délivré (sous-lot « relancer »).
              m.statut,
              to_char(m.created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as curseur,
              coalesce(nullif(u.name, ''), split_part(u.email, '@', 1)) as sender_name
       from conversation_messages m
       left join users u on u.id = m.sender_user_id`;

interface LigneMessage {
  id: string; meta_message_id: string | null; direction: 'in' | 'out'; type: string | null; body: string | null; button_payload: string | null; created_at: Date; curseur: string; sender_name: string | null; channel: string | null; a_media: boolean; media_expire: boolean; media_nom: string | null; transcription: string | null; transcription_langue: string | null; traduction: string | null; traduction_langue: string | null; redaction_origine: string | null; statut: string | null;
  modele: ContenuDuModele | null; template_name: string | null;
}

function messageDeLigne(r: LigneMessage): ConversationMessage {
  return {
    id: r.id,
    direction: r.direction,
    type: r.type,
    body: r.body,
    buttonPayload: r.button_payload,
    createdAt: r.created_at.toISOString(),
    curseur: r.curseur,
    metaMessageId: r.meta_message_id,
    senderName: r.sender_name,
    channel: canalLu(r.channel),
    aMedia: r.a_media === true,
    mediaExpire: r.media_expire === true,
    mediaNom: r.media_nom,
    transcription: r.transcription,
    transcriptionLangue: r.transcription_langue,
    traduction: r.traduction,
    traductionLangue: r.traduction_langue,
    redactionOrigine: r.redaction_origine,
    statut: r.statut,
    modele: r.modele ? { nom: r.template_name, ...r.modele } : null,
  };
}

/** Deux listes du même fil en une, du plus ancien au plus récent, par le tri de leurs requêtes : le curseur, puis l'identifiant. */
function melerParCurseur(a: ConversationMessage[], b: ConversationMessage[]): ConversationMessage[] {
  const cle = (m: ConversationMessage): string => `${m.curseur ?? ''}|${m.id}`;
  return [...a, ...b].sort((x, y) => (cle(x) < cle(y) ? -1 : 1));
}

/** Un message entrant et le fil qui le porte (`PgInboxStore.entrantsDepuis`). `curseur` : sa date à la microseconde. */
export interface EntrantDuFil {
  id: string; metaMessageId: string | null; type: string | null; body: string | null; buttonPayload: string | null;
  createdAt: string; curseur: string; channel: Canal;
  conversationId: string; waId: string; contactId: string | null; profileName: string | null; controlOwner: ControlOwner;
}
/** La ligne de l'horloge seule (aucun message) porte `maintenant` et des colonnes nulles. */
interface LigneEntrant {
  maintenant: string; id: string | null; meta_message_id: string | null; type: string | null; body: string | null;
  button_payload: string | null; created_at: Date | null; curseur: string | null; channel: string | null;
  conversation_id: string | null; wa_id: string | null; contact_id: string | null; control_owner: ControlOwner | null;
  profile_name: string | null;
}
/** De combien la borne des fils recule sur celle des messages, en secondes (`entrantsDepuis`). */
const MARGE_DU_FIL_S = 60;

/** Voir `PgInboxStore.empreinteDuFil`. */
export interface EmpreinteDuFil { detenteur: string | null; changeLe: string | null; dernierEnvoi: string | null }

/**
 * Le `wa_id` d'un contact qui peut avoir un fil (`$1` = l'espace, `$2` = le contact) : actif, non bloqué,
 * chiffres nus de son téléphone, sinon son bsuid, sinon son identifiant de visiteur (l'ordre de `waIdOf`). Un fragment
 * pour `ouvrirConversationDuContact` et `filDuContact`, qui doivent chercher le fil sous la même clé.
 */
const CIBLE_DU_CONTACT_SQL = `cible as (
         select coalesce(nullif(regexp_replace(coalesce(c.phone_e164, ''), '[^0-9]', '', 'g'), ''), c.bsuid, c.visiteur_id) as wa_id
           from contacts c
          where c.id = $2::uuid and c.tenant_id = $1 and c.deleted_at is null and c.blocked_at is null
       )`;

/**
 * Le fil d'un contact, cherché sans être créé (`PgInboxStore.filDuContact`). `injoignable` : fiche inconnue de
 * l'espace, supprimée, bloquée, ou sans adresse. `sans_fil` : joignable, mais aucun fil n'existe. `waId` : la
 * clé du fil (`CIBLE_DU_CONTACT_SQL`), que la filière application passe à la porte « écrire en premier » (plan 2026-10-23, tâche 4).
 */
export type FilDuContact =
  | { etat: 'fil'; conversationId: string; waId: string }
  | { etat: 'sans_fil'; waId: string }
  | { etat: 'injoignable' };

/**
 * Store Postgres de la boîte de réception (conversations + messages).
 *
 * ⚠️ LE VERROU DES ÉCRITURES QUI JOURNALISENT (migration 0192) : l'état d'avant se lit dans un sous-select
 * `for no key update`, jamais `for update` (relecture du 2026-09-29). C'est exactement le verrou que l'`update`
 * lui-même prend (aucune de ces écritures ne touche une clé de `conversations`) : il sérialise deux gestes sur la
 * même conversation, et c'est tout ce qu'on lui demande. `for update` en prend un plus fort, qui bloque aussi les
 * insertions FILLES (un message, un événement, une analyse : leur clé étrangère pose `for key share` sur la
 * conversation), qui n'avaient aucune raison d'attendre un geste de la console.
 */
/** La taille d'un lot de la purge des conversations : une instruction courte, que le balayage enchaîne (lot 14). */
export const PURGE_CONVERSATIONS_PAR_LOT = 500;
/**
 * Le budget de temps d'une passe de cette purge (lot 14) : deux minutes, loin de l'heure qui sépare deux passes. Au
 * pire une seconde par lot, c'est une soixantaine de milliers de conversations par heure.
 */
export const BUDGET_PURGE_CONVERSATIONS_MS = 2 * 60_000;

/**
 * La consommation de la remise à l'agent de Meta, jouée pour CHAQUE accusé de Meta (`consommerReleaseMba`). Exportée
 * pour que `tests/integration/index-remise-mba.integration.test.ts` planifie CETTE instruction, pas une copie : son
 * `where` doit rester servi par `conversations_release_mba_idx` (0242). Sans cet index, chaque accusé relisait toute
 * la table des conversations (banc du 2026-10-17 : 5 à 8 ms par accusé à 62 000 conversations, 0,013 ms avec).
 */
export const CONSOMMER_REMISE_MBA_SQL = `with accuse as (
         update conversation_messages set accuse_le = now()
          where meta_message_id = $1 and accuse_le is null
       )
       update conversations c set release_mba_apres_message = null
        where c.release_mba_apres_message = $1
       returning c.tenant_id, c.wa_id`;

/** Ce qui désigne une conversation par `conversation_id`, et passe dans celle de WhatsApp quand un visiteur du site y continue (`reunirLesFils`). */
export const SUIVENT_LE_FIL = ['conversation_messages', 'conversation_evenements', 'agent_actions', 'chat_site_suites', 'email_fils', 'conversation_emails'] as const;
/** Pourquoi l'agent de Meta perd un client que l'équipe suivait sur le site : la même phrase dans la frise, que le geste vienne de la réunion ou de sa liste. */
export const CAUSE_EQUIPE_DU_LIVE_CHAT = automatique('l’équipe suivait déjà ce contact sur le Live Chat');

export class PgInboxStore implements InboxStore {
  constructor(private readonly pool: Pool) {}

  async phoneNumberTenant(phoneNumberId: string): Promise<string | null> {
    const res = await this.pool.query<{ tenant_id: string }>(
      `select tenant_id from phone_numbers where id = $1`,
      [phoneNumberId],
    );
    return res.rows[0]?.tenant_id ?? null;
  }

  /**
   * Upsert la conversation par (tenant, wa_id), lie le contact si son identité correspond, avance
   * last_message_at et last_preview, rend l'id. Le wa_id est en chiffres nus ou un BSUID : on tente '+wa_id',
   * puis les seuls chiffres, puis le bsuid. Partagé par l'inbound et les envois sortants automatisés : même
   * conversation, jamais de doublon.
   */
  private async upsertConversationByWaId(
    tenantId: string,
    waId: string,
    preview: string,
    /**
     * Ce message rouvre-t-il la conversation ? Gouverné par le chemin appelant, jamais deviné ici : cet upsert
     * sert aussi les envois automatisés, et une campagne ne doit pas faire remonter chaque contact archivé.
     * Requis, pour qu'un nouvel appelant tranche. `archive` la sort d'Archivé (toute entrée du contact), `traite`
     * retire « Traité » (un vrai message, pas une réaction : « merci 👍 » est le cas que ce statut règle) et lève
     * « En attente » : ce que l'équipe attendait vient d'arriver.
     */
    rouvre: { archive: boolean; traite: boolean },
    /**
     * Qui vient de parler : `in` le contact, `out` nous, `reaction` le contact par un emoji. Une réaction ne
     * change pas qui a parlé en dernier (sauf sur une conversation neuve) : le sens n'est lu que par « À
     * traiter ». Obligatoire, sans défaut : un oubli rangerait le fil au mauvais endroit en silence.
     */
    sens: 'in' | 'out' | 'reaction',
  ): Promise<{ id: string; rouverte: boolean; attenteLevee: boolean }> {
    const conv = await this.pool.query<{ id: string; rouverte: boolean; attente_levee: boolean }>(
      // Un contact = une conversation, quel que soit le canal : c'est le message qui porte son canal. L'unique
      // (tenant_id, wa_id) arbitre ce ON CONFLICT, et la reprise de main vaut pour le contact entier.
      //
      // 🔴 CHEMIN DE CHAQUE MESSAGE REÇU, ET UNE SEULE INSTRUCTION. L'evenement « rouverte » (migration 0192)
      // s'ecrit dans la meme requete que l'upsert, et seulement si archived_at ou traitee_le etait pose AVANT
      // et ne l'est plus APRES : un message sur une conversation ni archivee ni traitee n'ecrit rien, et une
      // reaction sur une conversation seulement traitee non plus (elle ne retire pas ce statut). « attente_levee »
      // (0399) suit la meme regle, sous le meme drapeau que « Traite ».
      // « avant » est lu dans l'instantane de la requete (toutes les parties d'un WITH partagent le meme) : il
      // porte donc l'etat d'avant l'upsert. Ne le lit que le chemin qui peut rouvrir ($4 ou $6) : un envoi
      // sortant ne paie pas cette lecture. Fenetre residuelle, assumee : un rangement ecrit par une autre
      // transaction entre l'instantane et le verrou de ligne ; les entrants d'un meme contact sont serialises.
      // ⚠️ Aucun accent grave dans ce commentaire : il vit DANS un gabarit TypeScript.
      `with avant as (
         select id, archived_at, traitee_le, en_attente_le from conversations
          where tenant_id = $1 and wa_id = $2 and ($4::boolean or $6::boolean)
       ),
       maj as (
       insert into conversations (tenant_id, wa_id, contact_id, last_message_at, last_preview, last_direction)
       values ($1, $2, (select id from contacts where tenant_id = $1
         ${MATCH_BY_WAID_SQL}), now(), $3, $5)
       on conflict (tenant_id, wa_id) do update set
         last_message_at = now(),
         last_preview = excluded.last_preview,
         -- 🔴 LE SENS DU DERNIER MESSAGE, ecrit dans la MEME ecriture que l apercu. Deux ecritures
         -- laisseraient une fenetre ou l apercu montre la reponse de l operateur pendant que le dossier
         -- « A traiter » compte encore le fil comme du : l ecran se contredirait lui-meme.
         -- ⚠️ Aucun accent grave dans ce commentaire : il vit DANS un gabarit TypeScript, et un accent grave
         -- y fermerait la chaine. Deja paye une fois dans ce depot (sources.pg.ts).
         last_direction = case when $7::boolean then conversations.last_direction else excluded.last_direction end,
         contact_id = coalesce(conversations.contact_id, excluded.contact_id),
         -- Un nouveau message ROUVRE l'analyse : une conversation déjà analysée (done/failed), ou laissée hors de l'offre
         -- (hors_offre, lot 6), qui reçoit un message redevient 'pending' -> ré-analysée à la prochaine inactivité si
         -- l'offre l'analyse (sinon un contact qui revient n'est jamais réanalysé).
         analysis_status = case when conversations.analysis_status in ('done', 'failed', 'hors_offre') then 'pending' else conversations.analysis_status end,
         -- Un message du CONTACT sort la conversation d'Archive, dans la MEME ecriture que celle qui avance
         -- last_message_at. Deux ecritures laisseraient une fenetre ou la conversation a un message neuf et
         -- reste rangee dans Archive : precisement l'etat que personne ne regarde.
         archived_at = case when $4::boolean then null else conversations.archived_at end,
         -- Et il lui retire le statut « Traite » (migration 0160), pour la meme raison et dans la meme
         -- ecriture : c'est ce qui la fait revenir dans « A traiter », que le fragment de ce dossier exclut
         -- tant que la colonne est posee. Drapeau A PART ($6) : une reaction ne le retire pas.
         traitee_le = case when $6::boolean then null else conversations.traitee_le end,
         -- « En attente » (0398) se leve au meme message, sous le meme drapeau.
         en_attente_le = case when $6::boolean then null else conversations.en_attente_le end,
         -- 🔴 Et le delai de reprise repart de ce message : une attente dure des jours, le delai compte depuis la
         -- derniere reponse de l equipe est donc deja ecoule. La remise garde le fil a l equipe parce que cette
         -- ecriture lui dit que l attente est levee ; un job rejoue ne le sait plus, et rendrait le client a un robot.
         control_changed_at = case when $6::boolean and conversations.en_attente_le is not null then now()
                                   else conversations.control_changed_at end
       returning id, archived_at, traitee_le, en_attente_le
       ),
       evenement as (
         insert into conversation_evenements (tenant_id, conversation_id, type, cause)
         select $1, maj.id, e.type, $8::text
           from maj join avant on avant.id = maj.id
           cross join lateral (values
             (case when (avant.archived_at is not null and maj.archived_at is null)
                     or (avant.traitee_le is not null and maj.traitee_le is null) then 'rouverte' end),
             (case when avant.en_attente_le is not null and maj.en_attente_le is null then 'attente_levee' end)
           ) as e(type)
          where e.type is not null
         returning type
       )
       -- Rendu a l appelant : c est cette ecriture, et elle seule, qui sait que ce message a rouvert la
       -- conversation, ou leve une attente. La remise personne-ne-suit en tire une demande pour l equipe, sans
       -- relecture qui ferait une course.
       select maj.id, exists (select 1 from evenement where type = 'rouverte') as rouverte,
              exists (select 1 from evenement where type = 'attente_levee') as attente_levee from maj`,
      [tenantId, waId, preview, rouvre.archive, sens === 'out' ? 'out' : 'in', rouvre.traite, sens === 'reaction', CAUSE_MESSAGE_DU_CONTACT],
    );
    const r = conv.rows[0]!;
    return { id: r.id, rouverte: r.rouverte === true, attenteLevee: r.attente_levee === true };
  }

  /**
   * Affecte une conversation à un membre, par son numéro (l'appelant, le moteur de scénario, ne connaît que le
   * contact). Elle écrase une affectation existante : le bloc « passer à un humain » nomme explicitement qui
   * doit traiter le fil. `assigned_by` reste NULL : un routage automatique se distingue d'une distribution à la
   * main.
   *
   * 🔴 L'`exists` sur `users` est la garde : un membre d'un autre espace, ou un compte révoqué, ne reçoit rien.
   *
   * `cause` est REQUISE (« automatique : scénario Bienvenue ») : c'est ce que la frise du panneau Détail dit à la
   * place d'un auteur. L'événement ne s'écrit que si l'affectataire change : un scénario rejoué qui renomme la
   * même personne ne remplit pas la frise.
   */
  async setAssigneeByWaId(tenantId: string, waId: string, assignee: string, cause: string): Promise<boolean> {
    const res = await this.pool.query(
      // L'ancien affectataire est lu dans un sous-select VERROUILLÉ (`for no key update`, cf. la classe) : c'est la
      // valeur que l'update remplace, même sous une écriture concurrente, pas celle d'un instantané périmé.
      `with maj as (
         update conversations c set assigned_to = $3::uuid, assigned_group = null, assigned_at = now(), assigned_by = null
           from (select id as avant_id, assigned_to as ancien
                   from conversations where tenant_id = $1 and wa_id = $2 for no key update) avant
          where c.id = avant.avant_id
            and exists (select 1 from users u where u.id = $3::uuid and ${MEMBRE_QUI_RECOIT_SQL('u', '$1')})
         returning c.id, avant.ancien
       ),
       evenement as (
         insert into conversation_evenements (tenant_id, conversation_id, type, cible_id, cause)
         select $1, maj.id, 'assignee', $3::uuid, $4::text from maj where maj.ancien is distinct from $3::uuid
       )
       select id from maj`,
      [tenantId, waId, assignee, borner(cause)],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /**
   * Affecte une conversation qui n'est encore à personne, et rend `false` si elle l'est déjà. Contrairement à
   * `setAssigneeByWaId`, elle n'écrase pas : l'appelant est un roulement de campagne, qui n'a rien nommé.
   *
   * `assigned_to is null` est dans le `where`, pas dans une lecture préalable : deux réponses simultanées ne
   * peuvent pas écrire toutes les deux. 🔴 Même garde d'espace que sa jumelle. `assigned_by` reste NULL.
   * `cause` REQUISE (« automatique : campagne Rentrée ») ; une écriture qui a lieu est toujours un changement. La
   * personne qui reçoit (`MEMBRE_QUI_RECOIT_SQL`) est celle que la page du oui d'une campagne nomme (B10, livraison 9b).
   * `assigned_group is null` l'accompagne (lot 3 des groupes, 0334) : une conversation laissée à un groupe est déjà à
   * quelqu'un, et la contrainte d'exclusivité refuserait d'y poser une personne sans vider le groupe.
   */
  async assignerSiLibre(tenantId: string, waId: string, assignee: string, cause: string): Promise<boolean> {
    const res = await this.pool.query(
      `with maj as (
         update conversations set assigned_to = $3::uuid, assigned_at = now(), assigned_by = null
          where tenant_id = $1 and wa_id = $2 and assigned_to is null and assigned_group is null
            and exists (select 1 from users u where u.id = $3::uuid and ${MEMBRE_QUI_RECOIT_SQL('u', '$1')})
         returning id
       ),
       evenement as (
         insert into conversation_evenements (tenant_id, conversation_id, type, cible_id, cause)
         select $1, maj.id, 'assignee', $3::uuid, $4::text from maj
       )
       select id from maj`,
      [tenantId, waId, assignee, borner(cause)],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /**
   * Les membres qui peuvent recevoir une conversation, dans un ordre stable : le roulement lit
   * `membres[rang % membres.length]`, un ordre changeant reviendrait à tirer au sort (`id` départage les
   * `created_at` égaux). Ni révoqués ni jamais connectés : leur confier une conversation, c'est la ranger là
   * où personne ne la lira.
   */
  async membresAffectables(tenantId: string): Promise<string[]> {
    const res = await this.pool.query<{ id: string }>(
      // `last_login_at is not null` et surtout pas `password_hash is not null` : la connexion par Google ne pose
      // aucun mot de passe. Le critère juste est « cette personne s'est déjà connectée ».
      // Sans les gens de l'agence (0367) : le tour de rôle leur enverrait les clients du marchand. À la main, on le peut.
      `select id from users
        where tenant_id = $1 and disabled_at is null and last_login_at is not null and not membre_agence
        order by created_at asc, id asc`,
      [tenantId],
    );
    return res.rows.map((r) => r.id);
  }

  /**
   * Quelqu'un est-il encore derrière le panneau du site, à cette adresse de visiteur ? 🔴 Sa fiche le dit, pas sa conversation, qui
   * naît parfois après le premier message du scénario. Plus de fiche : il continue sur WhatsApp (`reunirLesFils`), ou il est effacé.
   */
  async visiteurEstLa(tenantId: string, visiteurId: string): Promise<boolean> {
    const res = await this.pool.query('select 1 from contacts where tenant_id = $1 and visiteur_id = $2', [tenantId, visiteurId]);
    return res.rows.length > 0;
  }

  /**
   * Qui tient un fil sans conversation : nous, une campagne pouvant viser un numéro qui n'a jamais écrit. 🔴 Mais personne, donc aucun
   * robot, derrière un panneau que son visiteur a quitté : un tour ou un réveil encore en vol y écrirait pour personne.
   */
  private async sansConversation(tenantId: string, waId: string): Promise<ControlOwner> {
    return estAdresseDeVisiteur(waId) && !(await this.visiteurEstLa(tenantId, waId)) ? 'app_human' : 'app_workflow';
  }

  /** Détenteur courant du fil ; sans conversation, `sansConversation`. */
  async getControlOwner(tenantId: string, waId: string): Promise<ControlOwner> {
    const res = await this.pool.query<{ control_owner: ControlOwner }>(
      `select control_owner from conversations where tenant_id = $1 and wa_id = $2`,
      [tenantId, waId],
    );
    return res.rows[0]?.control_owner ?? this.sansConversation(tenantId, waId);
  }

  /**
   * Un parcours tient-il le fil de ce contact ? La règle unique (`./parcours-tient-le-fil.ts`), pour les portes du
   * module du fil qui décident AVANT d'écrire (la remise à l'arrivée d'un message, qui confierait sinon le contact à
   * l'agent de Meta chez Meta, avant toute écriture chez nous).
   */
  async parcoursTientLeFil(tenantId: string, waId: string): Promise<boolean> {
    const res = await this.pool.query<{ tient: boolean }>(
      `select ${parcoursTientLeFilSql({ tenant: '$1::uuid', waId: '$2::text', delaiMs: String(DELAI_PARCOURS_TIENT_LE_FIL_MS) })} as tient`,
      [tenantId, waId],
    );
    return res.rows[0]?.tient === true;
  }

  /** La même règle sans les parcours d'événement : la réponse de l'application coexiste avec eux (décisions 34 et 35). */
  async parcoursOrdinaireTientLeFil(tenantId: string, waId: string): Promise<boolean> {
    const res = await this.pool.query<{ tient: boolean }>(
      `select ${parcoursTientLeFilSql({ tenant: '$1::uuid', waId: '$2::text', delaiMs: String(DELAI_PARCOURS_TIENT_LE_FIL_MS), ordinaires: true })} as tient`,
      [tenantId, waId],
    );
    return res.rows[0]?.tient === true;
  }

  /**
   * Les contacts dont notre colonne dit le fil tenu par l'agent de Meta, par `wa_id` croissant, strictement après
   * `apres` (`ControleDuFil.reprendreLesFilsDeMeta`, quand l'espace quitte le mode `mba`, RC6).
   */
  async filsDeLAgentDeMeta(tenantId: string, apres: string | null, limite: number): Promise<string[]> {
    const res = await this.pool.query<{ wa_id: string }>(
      `select wa_id from conversations
        where tenant_id = $1 and control_owner = 'mba' and ($2::text is null or wa_id > $2)
        order by wa_id limit $3`,
      [tenantId, apres, limite],
    );
    return res.rows.map((r) => r.wa_id);
  }

  /**
   * Le fil tel que la remise « personne ne suit » le lit (`ControleDuFil.remettreSiPersonneNeSuit`) : détenteur,
   * temps écoulé depuis `control_changed_at` (mesuré par la base, comme l'instant qu'elle a posé ; `null` = non daté)
   * escalade sans réponse et « En attente ». Sans conversation, `sansConversation`, comme `getControlOwner`.
   */
  async etatDuFil(tenantId: string, waId: string): Promise<{ owner: ControlOwner; depuisMs: number | null; escaladee: boolean; enAttente: boolean }> {
    const res = await this.pool.query<{ control_owner: ControlOwner; depuis_ms: number | null; escaladee: boolean; en_attente: boolean }>(
      `select control_owner,
              (extract(epoch from (now() - control_changed_at)) * 1000)::float8 as depuis_ms,
              escaladee_le is not null as escaladee, en_attente_le is not null as en_attente
         from conversations where tenant_id = $1 and wa_id = $2`,
      [tenantId, waId],
    );
    const r = res.rows[0];
    return r
      ? { owner: r.control_owner, depuisMs: r.depuis_ms, escaladee: r.escaladee, enAttente: r.en_attente }
      : { owner: await this.sansConversation(tenantId, waId), depuisMs: null, escaladee: false, enAttente: false };
  }

  /**
   * Ouvre une demande du Quantitatif > Performance sans bascule (l'événement `escaladee`, migration 0194) : un client
   * rouvre une conversation « Traité » ou archivée que l'équipe tient encore. Seulement si le fil est toujours à
   * l'équipe, dans la même requête. La lecture des demandes (`PgPerformanceStore`) la compte sans rien savoir de plus :
   * l'événement d'avant est le « Traité » ou l'archivage qui a clos la précédente.
   */
  /** Le délai de reprise d'un fil que l'équipe tient repart maintenant (voir `ControleDuFil.prendrePourLEquipe`). */
  async relancerLeDelai(tenantId: string, waId: string): Promise<void> {
    await this.pool.query(
      `update conversations set control_changed_at = now()
        where tenant_id = $1 and wa_id = $2 and control_owner = 'app_human'`,
      [tenantId, waId],
    );
  }

  /**
   * Ouvre une demande du Quantitatif > Performance sur un fil que l'équipe tient déjà (réouverture après « Traité »,
   * réponse à une campagne au devenir Inbox).
   *
   * 🔴 ELLE POSE L'ESCALADE, COMME TOUTE DEMANDE (décision de Julien du 2026-10-01). Le client attend un humain : tant
   * que personne de l'équipe n'a répondu, le délai de reprise ne rend pas la conversation à l'agent de Meta
   * (`repriseDue`). Sans elle, mesuré en essai réel le même jour, un client qui réécrivait après « Traité » voyait la
   * conversation repartir à l'agent au délai compté depuis le clic, son message sans réponse de personne. C'est déjà
   * ce que pose `setControlOwner` quand l'équipe prend le fil d'un robot avec une demande (`ouvreUneDemande`). La
   * première réponse de l'équipe ou son « Traité » l'efface. `coalesce` : une escalade déjà ouverte garde sa date.
   */
  async ouvrirUneDemande(tenantId: string, waId: string, cause: string): Promise<void> {
    const auteur = colonnesAuteur({ cause });
    await this.pool.query(
      `with maj as (
         update conversations c set escaladee_le = coalesce(c.escaladee_le, now())
          where c.tenant_id = $1 and c.wa_id = $2 and c.control_owner = 'app_human'
            -- L'attente d'une fin de parcours (app_human en attendant l'accusé de notre dernier envoi) n'est pas
            -- l'équipe : aucune demande ne s'y ouvre (relecture du 2026-09-30).
            and c.release_mba_apres_message is null
         returning c.id
       )
       insert into conversation_evenements (tenant_id, conversation_id, type, cause)
       select $1, maj.id, 'escaladee', $3::text from maj`,
      [tenantId, waId, auteur.cause],
    );
  }

  /**
   * Un agent IA vient de terminer par une règle d'arrêt (`WorkflowExecutor.sortirDuBlocAgent`) : la frise du panneau
   * Détail le dit (`sortie_agent`, migration 0209), avec la règle dans sa cause (« automatique : règle d'arrêt
   * rdv_pris »). Pour tout agent, celui d'un scénario comme le répondeur de l'espace. Aucun changement de colonne : un
   * événement seul, comme `ouvrirUneDemande`, dans sa propre requête. 🔴 Scopé espace (`tenant_id = $1`) : le numéro
   * d'un contact peut écrire à deux espaces. Aucune conversation (un parcours sans fil) : rien.
   */
  async noterSortieAgent(tenantId: string, waId: string, code: string): Promise<void> {
    const auteur = colonnesAuteur({ cause: automatique(`règle d’arrêt ${code}`) });
    await this.pool.query(
      `insert into conversation_evenements (tenant_id, conversation_id, type, cause)
       select $1, c.id, 'sortie_agent', $3::text
         from conversations c
        where c.tenant_id = $1 and c.wa_id = $2`,
      [tenantId, waId, auteur.cause],
    );
  }

  /**
   * Note dans la frise que le bloc « Envoyer au MBA » a trouvé l'agent de Meta éteint (`mba_indisponible`, migration
   * 0217, RC6) : la conversation va à l'équipe, et le panneau Détail dit pourquoi. `cause` : le scénario
   * (« automatique : scénario Bienvenue »). Un événement seul, comme `noterSortieAgent`. 🔴 Scopé espace.
   */
  async noterMbaIndisponible(tenantId: string, waId: string, cause: string): Promise<void> {
    const auteur = colonnesAuteur({ cause });
    await this.pool.query(
      `insert into conversation_evenements (tenant_id, conversation_id, type, cause)
       select $1, c.id, 'mba_indisponible', $3::text
         from conversations c
        where c.tenant_id = $1 and c.wa_id = $2`,
      [tenantId, waId, auteur.cause],
    );
  }

  /**
   * Note dans la frise qu'un agent IA a déclenché une action (`action_agent`, migration 0232) : `cause` la nomme
   * (« automatique : action « résiliation » »). Un événement seul, comme `noterSortieAgent`. 🔴 Scopé espace : une
   * conversation d'un autre espace n'écrit rien.
   */
  async noterActionAgent(tenantId: string, conversationId: string, cause: string): Promise<void> {
    const auteur = colonnesAuteur({ cause });
    await this.pool.query(
      `insert into conversation_evenements (tenant_id, conversation_id, type, cause)
       select $1, c.id, 'action_agent', $3::text
         from conversations c
        where c.tenant_id = $1 and c.id = $2`,
      [tenantId, conversationId, auteur.cause],
    );
  }

  /**
   * Pose le détenteur du fil. Rend true si la bascule a eu lieu, false si la garde l'a refusée ou si l'état
   * était déjà celui visé (jamais une erreur).
   *
   * `only` restreint la transition aux détenteurs courants listés : c'est ce qui empêche un envoi automatisé de
   * révoquer un opérateur engagé (une campagne qui repose `app_workflow` par-dessus l'humain). La garde est dans
   * le WHERE, donc atomique.
   *
   * Update seul, jamais de création : une ligne absente vaut déjà `app_workflow`, et créer une conversation vide
   * la ferait apparaître sans message dans l'inbox.
   */
  async setControlOwner(
    tenantId: string,
    waId: string,
    owner: ControlOwner,
    /**
     * Les options d'écriture (`EcritureDuFil`, `src/inbox/fil.ts`), dont `par`, REQUIS : qui demande la bascule
     * (un collaborateur, ou une cause automatique). `escalade` : cette prise de fil est une escalade (bloc
     * « passer à un humain », agent IA, agent de Meta) ; sans ce drapeau la conversation n'entrerait pas dans « À
     * traiter » et serait rendue à l'agent au bout de 2 h. N'écrit que si la bascule a lieu.
     */
    opts: EcritureDuFil,
  ): Promise<boolean> {
    const only = opts.only;
    const auteur = colonnesAuteur(opts.par);
    // `effacerEscalade` : l'appelant décide, et la règle vit dans `src/inbox/fil.ts` (un robot qui reprend le fil,
    // ou un opérateur qui le rend, efface l'escalade ; le fil qui va à l'équipe la garde). `saufEscalade` : un
    // `standby` traité après l'escalade est un retardataire, sauf s'il est plus récent qu'elle (`messageEnvoyeLe`,
    // preuve que l'agent a repris le fil) ; sans date, la garde reste stricte.
    //
    // 🔴 LE JOURNAL (migration 0192), DANS LA MÊME REQUÊTE : `prise_mba` quand le fil quitte l'agent de Meta,
    // `rendue_mba` quand il y va. Entre robots et équipe (0194, les demandes du Quantitatif > Performance) :
    // `escaladee` quand un geste qui OUVRE UNE DEMANDE (`ouvreUneDemande`, posé par `passerAUnHumain` et
    // `prendrePourLEquipe` seulement) fait passer un fil d'un robot (`app_workflow` ou `mba`) à l'équipe, drapeau
    // d'escalade ou non ; et `rendue_scenario` quand l'équipe le rend à un scénario. Un fil qui quitte l'agent de
    // Meta pour l'équipe écrit donc les DEUX : la prise, puis le passage. Un opérateur qui prend le fil en écrivant,
    // ou l'état d'attente d'une fin de parcours, n'ouvre rien : ce n'est pas une attente du client. Et l'escalade qui
    // sort la conversation d'Archivé ou de Traité le dit aussi (`desarchivee`, `non_traitee`), sans quoi la frise la
    // montrerait encore rangée. L'état d'avant est lu dans un sous-select VERROUILLÉ.
    // 🔴 « En attente » (0398) n'existe que sur un fil de l'équipe : toute bascule qui le lui retire lève le statut ici
    // (`attente_levee`, avec l'auteur ou la cause de la bascule), sinon la réponse du client partirait au robot.
    // ⚠️ `rendAgentDeMeta` passe AVANT la lecture des colonnes : « Rendre la main » sur un fil que notre colonne
    // croit déjà `mba`, quand l'agent est le répondeur, écrit `app_workflow` (on ne rouvre que notre côté), et la règle
    // des colonnes y lisait un fil qui QUITTE l'agent, donc `prise_mba` signée de l'opérateur, l'inverse de son geste
    // (relecture du 2026-09-29). En veille, le geste le lui reprend vraiment : pas de drapeau, `prise_mba` est juste.
    const res = await this.pool.query(
      `with maj as (
         update conversations c set control_owner = $3, control_changed_at = now(),
                escaladee_le = case when $6::boolean then null
                                    when $8::boolean and $3 = 'app_human' then now()
                                    else c.escaladee_le end,
                traitee_le = case when $8::boolean and $3 = 'app_human' then null else c.traitee_le end,
                archived_at = case when $8::boolean and $3 = 'app_human' then null else c.archived_at end,
                en_attente_le = case when $3 = 'app_human' then c.en_attente_le end
           from (select id as avant_id, control_owner as ancien_detenteur, traitee_le as ancienne_traitee,
                        archived_at as ancienne_archive, en_attente_le as ancienne_attente
                   from conversations where tenant_id = $1 and wa_id = $2 for no key update) avant
          where c.id = avant.avant_id
            and c.control_owner is distinct from $3
            and ($4::text[] is null or c.control_owner = any($4::text[]))
            and (not $5::boolean or c.escaladee_le is null
                 or ($7::timestamptz is not null and $7::timestamptz > c.escaladee_le))
            and not ($13::boolean and c.control_owner = 'app_workflow'
                     and ${parcoursTientLeFilSql({ tenant: 'c.tenant_id', waId: 'c.wa_id', delaiMs: String(DELAI_PARCOURS_TIENT_LE_FIL_MS) })})
            and not ($14::boolean and c.en_attente_le is not null)
         returning c.id, avant.ancien_detenteur, avant.ancienne_traitee, avant.ancienne_archive, avant.ancienne_attente,
                   c.traitee_le, c.archived_at, c.en_attente_le
       ),
       evenement as (
         insert into conversation_evenements (tenant_id, conversation_id, type, acteur_id, cause)
         select $1, maj.id, e.type, ${acteurSql('$9', '$1')}, $10::text
           from maj
           cross join lateral (values
             (case when $11::boolean then 'rendue_mba'
                   when maj.ancien_detenteur = 'mba' then 'prise_mba' when $3 = 'mba' then 'rendue_mba'
                   when $3 = 'app_workflow' and maj.ancien_detenteur = 'app_human' then 'rendue_scenario' end),
             (case when $12::boolean and $3 = 'app_human' and maj.ancien_detenteur in ('app_workflow', 'mba') then 'escaladee' end),
             (case when maj.ancienne_archive is not null and maj.archived_at is null then 'desarchivee' end),
             (case when maj.ancienne_traitee is not null and maj.traitee_le is null then 'non_traitee' end),
             (case when maj.ancienne_attente is not null and maj.en_attente_le is null then 'attente_levee' end)
           ) as e(type)
          where e.type is not null
       )
       select id from maj`,
      [tenantId, waId, owner, only ? [...only] : null, opts.saufEscalade === true, opts.effacerEscalade === true,
       opts.messageEnvoyeLe ?? null, opts.escalade === true, auteur.acteur, auteur.cause, opts.rendAgentDeMeta === true,
       opts.ouvreUneDemande === true, opts.saufParcours === true, opts.saufEnAttente === true],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /**
   * L'agent de Meta a passé la main à l'équipe (`control_passed`) : la conversation devient `app_human`, entre
   * dans « À traiter » (`escaladee_le`) et sort d'« Archivées » et de « Traité ». Upsert : la passation peut
   * être traitée avant l'écho de la phrase de l'agent, qui crée d'habitude la conversation.
   *
   * `cause` REQUISE. L'événement `passee_par_mba` ne s'écrit que si quelque chose change (fil qui n'était pas à
   * l'équipe, ou escalade pas encore posée) : un `control_passed` redélivré ne double pas la ligne.
   *
   * Rend `true` si CETTE passation a écrit l'événement (lot 7) : c'est elle, et elle seule, qui prévient l'équipe par
   * e-mail. Un `control_passed` redélivré rend `false`.
   *
   * 🔴 SAUF SUR UN FIL QU'UN SCÉNARIO TIENT (2026-11-18) : Meta envoie ce même `control_passed` quand nous retirons le
   * contact de la liste de son agent (2,6 s après la reprise, SANDBOX) et quand le contact répond à un template que le
   * routage nous adresse (au clic, 3 h 43 après la reprise, MUTAC). Le lire comme une escalade passait le fil à l'équipe
   * sous le nez du parcours, gelé à la réponse suivante ou au réveil de son Attente, sans une ligne au journal des
   * échecs. Sur un fil `app_workflow` qu'un parcours tient (la règle unique, `./parcours-tient-le-fil.ts`), rien n'est
   * écrit et la fonction rend `false` (pas d'e-mail). S'y ajoute, propre à CETTE porte, l'écho de notre propre reprise :
   * un robot qui vient de prendre le fil (`control_changed_at` de moins de `MARGE_DEMARRAGE_PARCOURS`) a retiré le
   * contact de la liste de l'agent, et Meta en envoie le signal avant que le scénario n'ait rien écrit (un premier bloc
   * « Appel API » lent, relecture du 2026-11-19). Cette marge n'entre pas dans la règle commune : la remise, déclenchée
   * par un message du contact, ne doit pas l'ignorer juste après « Rendre la main ». Hors de ces cas, une passation sur
   * un fil `app_workflow` reste une escalade : « Rendre la main » l'écrit quand l'agent est le répondeur et garde le fil
   * chez Meta.
   *
   * 🔴 NI SUR UNE CONVERSATION « EN ATTENTE » (0398) : poser ce statut retire le contact de la liste de l'agent, qui n'a
   * donc plus rien à passer ; ce qui arrive est l'écho de notre prise, deux secondes plus tard. Rien n'est écrit, et la
   * fonction rend `false` : ni statut levé, ni escalade, ni demande de Performance, ni e-mail à l'équipe. Une vraie demande
   * du client, elle, est un message, et c'est ce message qui lève l'attente.
   */
  async marquerEscalade(tenantId: string, waId: string, cause: string): Promise<boolean> {
    const res = await this.pool.query<{ passee: boolean }>(
      // Upsert : pas de sous-select verrouillé possible, l'état d'avant est lu dans l'instantané de la requête
      // (toutes les parties d'un WITH partagent le même), donc avant l'upsert. Une conversation neuve n'y est
      // pas : la passation s'écrit quand même, c'en est une.
      `with avant as (
         select id, control_owner, escaladee_le, traitee_le, archived_at
           from conversations where tenant_id = $1 and wa_id = $2
       ),
       maj as (
         insert into conversations (tenant_id, wa_id, contact_id, control_owner, control_changed_at, escaladee_le)
         values ($1, $2, (select id from contacts where tenant_id = $1 ${MATCH_BY_WAID_SQL}), 'app_human', now(), now())
         on conflict (tenant_id, wa_id) do update set
           control_owner = 'app_human', control_changed_at = now(), escaladee_le = now(),
           traitee_le = null, archived_at = null
         where not (conversations.control_owner = 'app_workflow'
                    and (${parcoursTientLeFilSql({ tenant: '$1', waId: '$2', delaiMs: String(DELAI_PARCOURS_TIENT_LE_FIL_MS) })}
                         or conversations.control_changed_at > now() - interval '${MARGE_DEMARRAGE_PARCOURS}'))
           and conversations.en_attente_le is null
         returning id
       ),
       evenement as (
         insert into conversation_evenements (tenant_id, conversation_id, type, cause)
         select $1, maj.id, e.type, $3::text
           from maj
           left join avant on avant.id = maj.id
           cross join lateral (values
             (case when avant.id is null or avant.control_owner is distinct from 'app_human'
                        or avant.escaladee_le is null then 'passee_par_mba' end),
             (case when avant.archived_at is not null then 'desarchivee' end),
             (case when avant.traitee_le is not null then 'non_traitee' end)
           ) as e(type)
          where e.type is not null
         returning type
       )
       select maj.id, exists (select 1 from evenement where type = 'passee_par_mba') as passee from maj`,
      [tenantId, waId, borner(cause)],
    );
    return res.rows[0]?.passee === true;
  }

  /**
   * Marque un fil « à rendre à l'agent de Meta dès que notre dernier envoi sera acquitté », et rend
   * l'identifiant de ce message, ou `null`.
   *
   * On ne relâche pas dans la foulée de l'envoi : envoyer un message prend le fil implicitement chez Meta, et un
   * release émis juste après serait repris par cet envoi. On attend la preuve que Meta a traité le dernier envoi
   * (le dernier, pas un : l'accusé du premier arrive souvent après le départ du dernier). Pas d'attente, donc
   * `null`, si ce dernier envoi :
   *  - est suivi d'un message entrant (le client l'a reçu ; on lit les messages, pas `last_direction`) ;
   *  - est déjà acquitté (`accuse_le`, posé par `consommerReleaseMba`) ;
   *  - date de plus de `ENVOI_EN_VOL` (Meta acquitte en une seconde, et d'anciens envois n'ont pas d'accusé
   *    écrit) ;
   *  - ou n'existe pas (parcours sans envoi) : l'appelant relâche tout de suite.
   * L'écho de l'agent de Meta (`type = 'mba'`) n'est pas notre envoi. Fenêtre résiduelle : un client qui écrit
   * dans la seconde de notre envoi ; le balayage reste le filet.
   */
  async demanderReleaseMba(tenantId: string, waId: string): Promise<string | null> {
    const res = await this.pool.query<{ release_mba_apres_message: string | null }>(
      `update conversations c
          set release_mba_apres_message = (
            select d.meta_message_id
              from (select m.meta_message_id, m.accuse_le, m.created_at
                      from conversation_messages m
                     where m.conversation_id = c.id and m.direction = 'out' and m.meta_message_id is not null
                       and m.type is distinct from 'mba'
                     order by m.created_at desc limit 1) d
             where d.accuse_le is null
               and d.created_at > now() - $3::interval
               and not exists (select 1 from conversation_messages i
                                where i.conversation_id = c.id and i.direction = 'in'
                                  and i.created_at > d.created_at))
        where c.tenant_id = $1 and c.wa_id = $2
       returning c.release_mba_apres_message`,
      [tenantId, waId, ENVOI_EN_VOL],
    );
    return res.rows[0]?.release_mba_apres_message ?? null;
  }

  /**
   * Consomme la demande de remise que ce message portait, et rend le fil concerné (`null` dans l'écrasante
   * majorité des statuts). Une seule requête : Meta envoie plusieurs statuts par message, et seul le premier
   * appelant obtient une ligne. Elle pose aussi l'accusé du message, que `demanderReleaseMba` lit.
   *
   * `tenant_id` n'est pas dans le `where`, et c'est juste ici : le webhook ne connaît que l'identifiant de
   * message, unique dans toute la base (`conversation_messages_wamid_uidx`), et c'est le `tenant_id` rendu qui
   * lui apprend l'espace.
   */
  async consommerReleaseMba(messageId: string): Promise<{ tenantId: string; waId: string } | null> {
    const res = await this.pool.query<{ tenant_id: string; wa_id: string }>(CONSOMMER_REMISE_MBA_SQL, [messageId]);
    const r = res.rows[0];
    return r ? { tenantId: r.tenant_id, waId: r.wa_id } : null;
  }

  /**
   * Les conversations dont le contrôle est détenu, les plus anciennes d'abord : alimente le garde-fou
   * d'inactivité (Meta n'a aucun release automatique). Pas de filtre d'âge en SQL pour les fils humains ou MBA
   * (délai réglable par client, décision en mémoire). `control_changed_at` null est éligible.
   */
  async listHeldControl(
    limit = 500,
    ageScenarioMs = 0,
  ): Promise<Array<{ tenantId: string; waId: string; owner: ControlOwner; changedAt: Date | null; lastMessageAt: Date | null; escaladee: boolean; enAttente: boolean }>> {
    /**
     * Les fils tenus par un scénario entrent aussi, puisqu'un parcours reprend le fil pour de vrai (le contact
     * quitte la liste de l'agent de Meta) : un parcours abandonné le garderait à jamais. Leur délai est fixe, donc filtré ici ; sans ce filtre, `app_workflow`
     * (l'état normal) saturerait le lot de 500 et les fils humains à rendre ne seraient jamais atteints.
     *
     * `control_changed_at is null` est éligible : envoyer un message prend le fil chez Meta, donc une
     * conversation née d'un envoi sortant porte `app_workflow` + `null` alors que nous tenons le fil. C'est la
     * fenêtre qui borne (activité dans les dernières 24 h), pas l'âge du contrôle : un `coalesce` sur
     * `last_message_at` rendrait la branche morte. Un dernier message vieux de plus de 24 h prouve une fenêtre
     * fermée ; l'inverse n'est pas vrai, et rien ne le rattrape aujourd'hui : `last_message_at` compte aussi un SORTANT
     * (le template d'une campagne), et `confier` prend un `release` refusé pour un succès (défaut à part, `todo.md`).
     *
     * Les escalades sortent du lot en SQL : elles s'accumulaient en tête du tri et pouvaient remplir les 500
     * places. Les « En attente » (0398) aussi, pour la même raison, plus forte : elles durent des jours par nature. La
     * garde de `runControlSweep` reste le contrat.
     *
     * 🔴 AGENT IA « SEULEMENT QUAND VOUS ÊTES FERMÉS » (0401, Julien, 2026-12-31) : CE QUE L'ÉQUIPE A DANS « À TRAITER »
     * N'EN SORT PAS TOUT SEUL. Ouvert, la remise passe le message à l'équipe SANS la marque d'escalade, pour que
     * l'agent reprenne le client qui réécrit une fois l'espace fermé, passé le délai (`voieDeLEspace`, `./fil.ts`). Sans
     * marque, le balayage rendait le fil aux robots au bout du délai, et la conversation quittait « À traiter » sans
     * que personne n'ait répondu. Dans un espace ainsi réglé, un fil de l'équipe qui attend une réponse sort donc du
     * lot : le prédicat même du dossier (`ATTEND_UN_MESSAGE_SQL`), pas une copie. La première réponse de l'équipe ou
     * son « Traité » l'y font revenir. La règle ne vit QUE dans cette requête : écartée en mémoire, la ligne resterait
     * dans le lot à chaque passe. La remise ne change pas : c'est elle qui rend le fil à l'agent, à l'arrivée d'un
     * message (`tests/integration/balayage-plage-agent.integration.test.ts`).
     *
     * 🔴 UN PARCOURS EN COURS GARDE SON FIL (défaut mesuré chez MUTAC le 2026-11-19). La date de prise ne dit pas qu'un
     * scénario est actif : un scénario qui démarre sur un fil déjà à lui ne la remet pas à jour, et une conversation née
     * d'un envoi n'en a pas. Le fil partait donc à l'agent de Meta quelques secondes après l'envoi du template, et le
     * clic sur son bouton allait à l'IA au lieu de la branche du scénario. Un parcours du contact qui attend ou dort, et
     * qui a bougé (`updated_at`, chaque écriture de son état) dans le délai, garde le fil : la soupape compte depuis la
     * dernière activité du PARCOURS, et un parcours abandonné rend le fil comme avant. C'est la règle unique
     * (`./parcours-tient-le-fil.ts`), la même que la remise à l'arrivée d'un message et que le signal de passation de
     * Meta ; le délai passé ici la borne, et `rendreApresInactivite` la rejoue au moment d'écrire.
     */
    const res = await this.pool.query<{ tenant_id: string; wa_id: string; control_owner: ControlOwner; control_changed_at: Date | null; last_message_at: Date | null; escaladee: boolean; en_attente: boolean }>(
      `select tenant_id, wa_id, control_owner, control_changed_at, last_message_at, escaladee_le is not null as escaladee,
              en_attente_le is not null as en_attente
       from conversations c
       where ((escaladee_le is null and en_attente_le is null) or control_owner <> 'app_human')
         and not (c.control_owner = 'app_human' and ${ATTEND_UN_MESSAGE_SQL}
                  and exists (select 1 from tenant_settings s
                               where s.tenant_id = c.tenant_id
                                 and s.repondeur_mode = 'agent' and s.repondeur_agent_plage = 'ferme'))
         and (control_owner <> 'app_workflow'
          or (
            $2::bigint > 0
            and last_message_at > now() - interval '24 hours'
            and (
              control_changed_at is null
              or control_changed_at < now() - make_interval(secs => $2::bigint / 1000.0)
            )
            and not ${parcoursTientLeFilSql({ tenant: 'c.tenant_id', waId: 'c.wa_id', delaiMs: '$2::bigint' })}
          ))
       order by control_changed_at nulls first
       limit $1`,
      [limit, Math.max(0, Math.floor(ageScenarioMs))],
    );
    return res.rows.map((r) => ({
      tenantId: r.tenant_id,
      waId: r.wa_id,
      owner: r.control_owner,
      changedAt: r.control_changed_at,
      lastMessageAt: r.last_message_at,
      escaladee: r.escaladee === true,
      enAttente: r.en_attente === true,
    }));
  }

  /**
   * Cette conversation est-elle un fil de test ? Absente -> `false`. Plus rien ne marque une conversation comme
   * test depuis le 2026-10-03 (le lien de test ne le fait plus) : seules celles marquées avant le restent, et
   * l'agent de Meta ne les reprend pas tout seul (règle 5 de `src/inbox/fil.ts`).
   */
  async estConversationDeTest(tenantId: string, waId: string): Promise<boolean> {
    const res = await this.pool.query<{ is_test: boolean }>(
      `select is_test from conversations where tenant_id = $1 and wa_id = $2`,
      [tenantId, waId],
    );
    return res.rows[0]?.is_test === true;
  }

  /**
   * `channel` : le fil est unique par contact, c'est la bulle qui porte le tuyau. Absent -> WhatsApp, et toujours `site` sur
   * le fil d'un visiteur (`canalDuFil`). Rend `rouverte` : ce message vient de sortir la conversation de « Traité » ou
   * d'Archivé (l'événement `rouverte`) ; et `attenteLevee` : il vient de lever « En attente » (`attente_levee`).
   */
  async recordInbound(tenantId: string, m: InboundMessage, channel: Canal = 'whatsapp'): Promise<{ rouverte: boolean; attenteLevee: boolean }> {
    const preview = m.body ?? m.buttonPayload ?? `[${m.type}]`;
    // Un message du contact rouvre la conversation (hors d'Archivé, plus « Traité » ni « En attente »).
    // Une réaction (👍) sort seulement d'Archivé, sans retirer « Traité » ni « En attente » ni changer qui a parlé en dernier ; un message supprimé non plus.
    const reaction = m.type === 'reaction' || m.type === 'revoke';
    const { id: conversationId, rouverte, attenteLevee } = await this.upsertConversationByWaId(
      tenantId, m.waId, preview, { archive: true, traite: !reaction }, reaction ? 'reaction' : 'in',
    );
    const ecrit = await this.pool.query(
      // `media_id`, `media_mime` et `media_nom` sont écrits ici et nulle part ailleurs : seul instant où le corps
      // du webhook est sous la main, un média non capté à l'insertion est perdu.
      `insert into conversation_messages (conversation_id, direction, type, body, button_payload, meta_message_id, channel, media_id, media_mime, media_nom)
       values ($1, 'in', $2, $3, $4, $5, $6, $7, $8, $9)
       on conflict (meta_message_id) where meta_message_id is not null do nothing`,
      [conversationId, m.type, m.body, m.buttonPayload, m.messageId, canalDuFil(m.waId, channel), m.media?.id ?? null, m.media?.mime ?? null, m.media?.nom ?? null],
    );
    // Un message redélivré par Meta (même identifiant) n'est pas une nouvelle activité.
    if ((ecrit.rowCount ?? 0) > 0) await this.noterActivite(tenantId, conversationId);
    return { rouverte, attenteLevee };
  }

  /**
   * LA CONVERSATION D'UN VISITEUR DU SITE CONTINUE À SON NUMÉRO, dans la transaction de l'appelant (`PgSuites.relier`). Sans conversation
   * WhatsApp, la sienne change d'adresse ; sinon ses messages y passent, à leur date, et la sienne disparaît.
   * 🔴 L'équipe garde ce qu'elle tenait, d'un côté ou de l'autre. Affectation, urgence et signalement du visiteur ne remplacent jamais ceux du
   * client. Ni l'aperçu ni le dernier message : celui qui arrive de WhatsApp les écrit. Ni « Traité » ni « En attente » : le visiteur vient
   * d'écrire, personne ne l'attend plus.
   */
  async reunirLesFils(q: Pick<PoolClient, 'query'>, tenantId: string, visiteurId: string, waId: string, contactId: string | null): Promise<void> {
    const lus = await q.query<{ id: string; wa_id: string; control_owner: ControlOwner }>(
      `select id, wa_id, control_owner from conversations where tenant_id = $1 and wa_id in ($2, $3) for update`, [tenantId, visiteurId, waId]);
    const site = lus.rows.find((r) => r.wa_id === visiteurId);
    const whatsapp = lus.rows.find((r) => r.wa_id === waId);
    if (!site) return;
    if (!whatsapp) {
      await q.query(
        `update conversations set wa_id = $3, contact_id = coalesce($4, contact_id), visiteur_vu_le = null, visiteur_page = null where tenant_id = $1 and id = $2`,
        [tenantId, site.id, waId, contactId]);
      return;
    }
    for (const table of SUIVENT_LE_FIL) await q.query(`update ${table} set conversation_id = $2 where conversation_id = $1`, [site.id, whatsapp.id]);
    const libre = 'c.assigned_to is null and c.assigned_group is null';
    await q.query(
      `with v as (delete from conversations where tenant_id = $1 and id = $2 returning *),
       maj as (
         update conversations c set
           contact_id = coalesce($4, c.contact_id),
           control_owner = case when v.control_owner = 'app_human' then 'app_human' else c.control_owner end,
           control_changed_at = case when v.control_owner = 'app_human' then greatest(c.control_changed_at, v.control_changed_at) else c.control_changed_at end,
           escaladee_le = coalesce(c.escaladee_le, v.escaladee_le),
           email_a_traiter_le = greatest(c.email_a_traiter_le, v.email_a_traiter_le),
           email_dernier_le = greatest(c.email_dernier_le, v.email_dernier_le),
           assigned_to = case when ${libre} then v.assigned_to else c.assigned_to end,
           assigned_group = case when ${libre} then v.assigned_group else c.assigned_group end,
           assigned_at = case when ${libre} then v.assigned_at else c.assigned_at end,
           assigned_by = case when ${libre} then v.assigned_by else c.assigned_by end,
           urgente_le = coalesce(c.urgente_le, v.urgente_le), urgente_par = case when c.urgente_le is null then v.urgente_par else c.urgente_par end,
           signalee_le = coalesce(c.signalee_le, v.signalee_le), signalee_par = case when c.signalee_le is null then v.signalee_par else c.signalee_par end
          from v where c.tenant_id = $1 and c.id = $3
         returning c.id
       )
       insert into conversation_evenements (tenant_id, conversation_id, type, cause)
       select $1, maj.id, 'prise_mba', $5::text from maj where $6::boolean`,
      [tenantId, site.id, whatsapp.id, contactId, CAUSE_EQUIPE_DU_LIVE_CHAT, site.control_owner === 'app_human' && whatsapp.control_owner === 'mba'],
    );
  }

  /**
   * La dernière activité de la fiche du fil (segments, spec du 2026-10-31) et sa dernière réponse (`derniere_reponse_le`,
   * 0312, le bouton « A écrit sans commander ») : tout message du contact compte, réaction comprise. Elles survivent à la
   * purge des conversations, que la conservation de l'espace efface. Ne reculent jamais (`greatest` ignore le nul).
   * 🔴 Au mieux : une instruction À PART, après le message, et sans lever. Une panne ici ne doit ni perdre le message ni
   * faire rejouer le webhook ; la fiche rattrape ses dates au message suivant.
   */
  private async noterActivite(tenantId: string, conversationId: string): Promise<void> {
    await this.pool.query(
      `update contacts c set derniere_activite_le = greatest(c.derniere_activite_le, now()),
                             derniere_reponse_le = greatest(c.derniere_reponse_le, now())
         from conversations v
        where v.id = $1 and v.tenant_id = $2 and c.id = v.contact_id and c.tenant_id = $2 and c.deleted_at is null
          and (c.derniere_activite_le is null or c.derniere_activite_le < now()
               or c.derniere_reponse_le is null or c.derniere_reponse_le < now())`,
      [conversationId, tenantId],
    ).catch((err: unknown) => {
      journaliser('warn', 'activite_non_notee', { tenantId, erreur: messageDe(err) });
    });
  }

  /**
   * Le marchand corrige, dans son application WhatsApp Business, un message déjà envoyé : la bulle change de texte, comme chez le client. En place,
   * sans ligne de plus : les statistiques comptent les messages envoyés. L'ancienne traduction part avec l'ancien texte ; l'aperçu suit s'il le
   * portait. Faux : message inconnu de cet espace. ponytail: deux corrections redélivrées à l'envers garderaient la plus ancienne ; dater si ça se voit.
   */
  async corrigerMessageEnvoye(tenantId: string, messageId: string, texte: string): Promise<boolean> {
    const res = await this.pool.query<{ n: number }>(
      `with avant as (
         select m.id, m.conversation_id, m.body from conversation_messages m join conversations c on c.id = m.conversation_id
          where c.tenant_id = $1 and m.meta_message_id = $2 and m.direction = 'out' and m.type is distinct from 'template'
       ), maj as (
         update conversation_messages m set body = $3, traduction = null, traduction_langue = null, redaction_origine = null
           from avant where m.id = avant.id returning m.id
       ), apercu as (
         update conversations c set last_preview = $3 from avant where c.id = avant.conversation_id and c.tenant_id = $1 and c.last_preview = avant.body
       )
       select count(*)::int as n from maj`,
      [tenantId, messageId, texte],
    );
    return (res.rows[0]?.n ?? 0) > 0;
  }

  /**
   * Journalise un envoi sortant automatisé (template de campagne ou de scénario) par wa_id : upsert la
   * conversation et insère le message 'out' avec `sender_user_id = null` (pas de pastille agent). Idempotent
   * sur `meta_message_id`. À appeler en best-effort : un échec de journal ne doit pas casser l'envoi Meta. 🔴 Sauf vers un
   * visiteur du site, où écrire EST envoyer (`src/chat-site/envois.ts`) : `contenu` porte alors ce que son panneau affiche.
   * D'un modèle WhatsApp, il porte ce que le contact a lu (`contenuDuModeleEnvoye`).
   */
  async recordOutboundByWaId(
    tenantId: string,
    waId: string,
    msg: { body: string; messageId: string | null; type?: string; templateCategory?: string | null; templateName?: string | null; channel?: Canal; origine: OrigineMessage; contenu?: ContenuDuSite | ContenuDuModele },
  ): Promise<void> {
    // Un envoi automatisé ne rouvre rien : une campagne ferait sinon remonter tous les contacts rangés ou traités.
    const { id: conversationId } = await this.upsertConversationByWaId(tenantId, waId, msg.body, { archive: false, traite: false }, 'out');
    await this.pool.query(
      // `origine` est obligatoire : c'est la seule chose qui distingue un envoi de scénario d'une réponse d'agent
      // IA, et le type l'exige pour que l'oubli ne compile pas.
      `insert into conversation_messages (conversation_id, direction, type, body, meta_message_id, template_category, template_name, sender_user_id, channel, origin, contenu)
       values ($1, 'out', $2, $3, $4, $5, $6, null, $7, $8, $9)
       on conflict (meta_message_id) where meta_message_id is not null do nothing`,
      [conversationId, msg.type ?? 'template', msg.body, msg.messageId, msg.templateCategory ?? null, msg.templateName ?? null, canalDuFil(waId, msg.channel), msg.origine,
       msg.contenu ? JSON.stringify(msg.contenu) : null],
    );
  }

  /**
   * Trouve ou crée la conversation d'un contact (« Ouvrir la conversation » du mini-CRM), et rend son
   * identifiant.
   *
   * Elle ne fait semblant de rien : contrairement à `upsertConversationByWaId`, aucun sens n'est écrit (rien n'a
   * été dit), donc le fil n'entre pas dans « À traiter ». Un fil neuf prend `last_message_at = now()` et
   * apparaît en tête ; un fil existant n'est pas remonté. L'unique `(tenant_id, wa_id)` empêche un doublon du
   * fil que l'inbound alimentera.
   *
   * `null` quand le contact est inconnu de l'espace, supprimé, bloqué (il n'apparaît nulle part dans l'inbox :
   * on refuse plutôt que d'ouvrir un cul-de-sac) ou sans identité WhatsApp.
   */
  async ouvrirConversationDuContact(tenantId: string, contactId: string): Promise<string | null> {
    const res = await this.pool.query<{ id: string }>(
      `with ${CIBLE_DU_CONTACT_SQL}
       insert into conversations (tenant_id, wa_id, contact_id)
       select $1, cible.wa_id, $2::uuid from cible where cible.wa_id is not null
       on conflict (tenant_id, wa_id) do update
         set contact_id = coalesce(conversations.contact_id, excluded.contact_id)
       returning id::text as id`,
      [tenantId, contactId],
    );
    return res.rows[0]?.id ?? null;
  }

  /**
   * Le fil d'un contact, cherché sans être créé (`POST /v1/messages/whatsapp`) : lecture seule, aucun refus ne
   * laisse de fil vide en tête de l'Inbox. Sans fil, la fenêtre de 24 h est fermée par construction. Un fil
   * existant sans `contact_id` n'est pas rattaché ici (le prochain entrant ou envoi le fera). Servi par la clé
   * primaire de `contacts` et l'unique `(tenant_id, wa_id)`.
   */
  async filDuContact(tenantId: string, contactId: string): Promise<FilDuContact> {
    const res = await this.pool.query<{ id: string | null; wa_id: string }>(
      `with ${CIBLE_DU_CONTACT_SQL}
       select conv.id::text as id, cible.wa_id
         from cible
         left join conversations conv on conv.tenant_id = $1 and conv.wa_id = cible.wa_id
        where cible.wa_id is not null`,
      [tenantId, contactId],
    );
    const ligne = res.rows[0];
    if (!ligne) return { etat: 'injoignable' };
    return ligne.id === null ? { etat: 'sans_fil', waId: ligne.wa_id } : { etat: 'fil', conversationId: ligne.id, waId: ligne.wa_id };
  }

  /**
   * Les fiches de ces conversations, sans doublon, dans l'espace (`tag_contacts` de l'assistant). 🔴 Le filtre
   * `tenant_id` est le seul contrôle : une conversation d'un autre espace ne rend rien, comme une inexistante. Les
   * identifiants arrivent déjà vérifiés (forme d'uuid) : un mal formé ferait lever le cast.
   */
  async contactIdsDesConversations(tenantId: string, conversationIds: string[]): Promise<string[]> {
    if (conversationIds.length === 0) return [];
    const res = await this.pool.query<{ contact_id: string }>(
      `select distinct contact_id from conversations
       where tenant_id = $1 and id = any($2::uuid[]) and contact_id is not null`,
      [tenantId, conversationIds],
    );
    return res.rows.map((r) => r.contact_id);
  }

  /**
   * Une page de conversations, de la plus récente à la plus ancienne. Filtrage et pagination en SQL : filtrer
   * en mémoire une page chargée ferait mentir « À traiter » au-delà. Pas de `hasMore` : une page pleine veut
   * dire qu'il peut y en avoir d'autres, et un drapeau coûterait un `count`.
   */
  async listConversations(tenantId: string, opts: ListConversationsOptions = {}): Promise<ConversationSummary[]> {
    // Borné des deux côtés : un `limit` de query string ne doit ni vider la page ni ramener la table entière.
    const limit = Math.min(Math.max(Math.trunc(opts.limit ?? 100), 1), 200);
    const params: unknown[] = [tenantId];
    const where: string[] = ['c.tenant_id = $1'];
    // Ce que voit l'acteur (lot 4), avant tout dossier : une conversation invisible n'existe pour lui dans aucun.
    if (opts.visibilite !== undefined) where.push(visibiliteSql(opts.visibilite, params));

    /**
     * Une conversation par son identifiant, avant tout filtre de dossier (`ListConversationsOptions.id`). Une
     * seule lecture de `opts.id` pour les deux conditions qui en dépendent (celle-ci et l'archivage), sinon
     * `{ id: '' }` désarmerait l'exclusion des archivées sans viser aucun fil.
     */
    const unSeulFil = typeof opts.id === 'string' && opts.id !== '';
    if (unSeulFil) {
      params.push(opts.id);
      where.push(`c.id = $${params.length}::uuid`);
    }

    if (opts.aTraiter === true) {
      where.push(A_TRAITER_SQL);
    }
    // Contact bloqué : sa conversation disparaît de l'inbox. Ses messages restent enregistrés, et l'écran des
    // contacts bloqués est la seule porte de sortie.
    where.push(`(ct.blocked_at is null)`);
    // Les dossiers ordinaires excluent les archivées, le dossier Archivé ne montre qu'elles ; « Traité » n'est
    // pas exclusif. Un fil demandé par son identifiant échappe à ce filtre : sans cela, le lien « Ouvrir la
    // conversation » vers un fil archivé mènerait à une Inbox vide.
    if (!unSeulFil) {
      where.push(opts.archivees === true ? 'c.archived_at is not null' : 'c.archived_at is null');
    }
    if (opts.signalees === true) {
      // Union des deux sources, le signalement manuel en premier : indexé (`conversations_signalees_main_idx`),
      // il se teste sans sous-requête et laisse court-circuiter le constat de l'analyse.
      where.push(STATUT_SQL.signalee);
    }
    if (opts.traitees === true) where.push('c.traitee_le is not null');
    if (opts.enAttente === true) where.push('c.en_attente_le is not null');
    if (opts.repondues === true) where.push(CLIENT_A_REPONDU_SQL);
    const recherche = (opts.recherche ?? '').trim().slice(0, RECHERCHE_CONVERSATIONS_MAX);
    if (recherche !== '') {
      params.push(motifLitteral(recherche));
      const texte = `$${params.length}`;
      // Le numéro, sur ses seuls chiffres dès que le texte en porte trois (« +33 6 12 » trouve 33612…), sinon tel quel.
      const chiffres = recherche.replace(/\D/g, '');
      let adresse = `c.wa_id ilike ${texte}`;
      if (chiffres.length >= 3) {
        params.push(`%${chiffres}%`);
        adresse = `c.wa_id like $${params.length}`;
      }
      // Un visiteur du site, par le nom que la liste lui donne : les chiffres au hasard de son identifiant ne sont pas un numéro.
      adresse = `(${adresse} and not ${estVisiteurSql('c.wa_id')})`;
      const debut = debutDAdresseCherche(recherche);
      if (debut !== null) {
        params.push(debut);
        adresse = `(${adresse} or starts_with(c.wa_id, $${params.length}))`;
      }
      where.push(`(ct.profile_name ilike ${texte} or ${adresse} or c.last_preview ilike ${texte})`);
    }
    if (opts.depuis !== undefined) {
      params.push(opts.depuis);
      where.push(`c.last_message_at >= $${params.length}::timestamptz`);
    }
    if (opts.jusqua !== undefined) {
      params.push(opts.jusqua);
      where.push(`c.last_message_at < $${params.length}::timestamptz`);
    }
    // Le prédicat de l'index partiel `conversations_urgentes_idx` (migration 0216), mot pour mot.
    if (opts.urgentes === true) where.push('c.urgente_le is not null');
    if (opts.affectee === 'aucune') {
      // « Non affectées » : ni à une personne, ni à un groupe (Julien, 2026-12-02).
      where.push('c.assigned_to is null and c.assigned_group is null');
    } else if (opts.affectee !== undefined) {
      params.push(opts.affectee);
      where.push(`c.assigned_to = $${params.length}::uuid`);
    }
    if (opts.groupe !== undefined) {
      params.push(opts.groupe);
      // Le prédicat de l'index partiel `conversations_assigned_group_idx` (0337) est impliqué par l'égalité.
      where.push(`c.assigned_group = $${params.length}::uuid`);
    }
    /**
     * 🔴 « À TRAITER » MET LES URGENTES EN TÊTE (migration 0216), et c'est le SEUL dossier qui le fait : les autres
     * gardent l'ordre et le curseur d'avant. Le tri et le curseur y portent le même premier terme, le rang d'urgence :
     * un curseur sans lui reprendrait, à la frontière entre urgentes et non urgentes, au milieu des mauvaises lignes
     * (des doublons d'un côté, un trou de l'autre).
     */
    const urgentesEnTete = opts.aTraiter === true;
    if (opts.before) {
      // Comparaison de tuple : `(a, b) < (x, y)` suit exactement l'ordre de tri, donc la page suivante reprend
      // pile où la précédente s'est arrêtée, même quand deux fils partagent le même horodatage. En tri descendant,
      // `false < true` : une page commencée chez les urgentes passe ensuite aux autres.
      if (urgentesEnTete) {
        params.push(opts.before.urgente === true, opts.before.at, opts.before.id);
        where.push(`((c.urgente_le is not null), c.last_message_at, c.id) < ($${params.length - 2}::boolean, $${params.length - 1}::timestamptz, $${params.length}::uuid)`);
      } else {
        params.push(opts.before.at, opts.before.id);
        where.push(`(c.last_message_at, c.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
      }
    }
    params.push(limit);

    const res = await this.pool.query<{
      id: string; wa_id: string; profile_name: string | null; last_preview: string | null; last_message_at: Date; curseur: string;
      contact_id: string | null; control_owner: ControlOwner; unread: boolean; assigned_to: string | null; assigned_name: string | null;
      assigned_group: string | null; assigned_group_name: string | null;
      signalee_main: boolean; traitee: boolean; en_attente: boolean; urgente: boolean; a_traiter: boolean; signalee: boolean; archivee: boolean;
    }>(
      // curseur : le même instant que last_message_at, en texte à la microseconde (`ConversationSummary.curseur`).
      `select c.id, c.wa_id, c.contact_id, ct.profile_name, c.last_preview, c.last_message_at, c.control_owner,
              to_char(c.last_message_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as curseur,
              ${UNREAD_SQL} as unread, c.assigned_to, c.assigned_group, g.nom as assigned_group_name,
              -- ⚠️ coalesce ET NON u.name SEUL : sans nom, l ecran affichait « suivi par … », c est-a-dire
              -- rien du tout, alors qu il a toujours l adresse sous la main. Le repli est le meme que partout
              -- ailleurs (charge par membre, selecteur d affectation) : un nom si on en a un, l adresse sinon.
              -- ⚠️ Aucun accent grave dans ce commentaire : il vit DANS un gabarit TypeScript.
              coalesce(u.name, u.email) as assigned_name,
              (c.signalee_le is not null) as signalee_main,
              ${STATUT_SQL.traitee} as traitee,
              ${STATUT_SQL.en_attente} as en_attente,
              -- 🔴 urgente_le (migration 0216) est NOMMEE ici et dans le tri : la migration passe donc AVANT le
              -- deploiement, sans quoi cette liste rend 42703 et l Inbox entiere tombe a chaque rafraichissement.
              ${STATUT_SQL.urgente} as urgente,
              ${STATUT_SQL.a_traiter} as a_traiter,
              ${STATUT_SQL.signalee} as signalee,
              ${STATUT_SQL.archivee} as archivee
       from conversations c
       left join contacts ct on ct.id = c.contact_id
       left join users u on u.id = c.assigned_to
       left join groupes g on g.id = c.assigned_group and g.tenant_id = c.tenant_id
       where ${where.join(' and ')}
       order by ${urgentesEnTete ? '(c.urgente_le is not null) desc, ' : ''}c.last_message_at desc, c.id desc
       limit $${params.length}`,
      params,
    );
    return res.rows.map((r) => ({
      id: r.id,
      waId: r.wa_id,
      profileName: r.profile_name,
      lastPreview: r.last_preview,
      lastMessageAt: r.last_message_at.toISOString(),
      curseur: r.curseur,
      contactId: r.contact_id,
      controlOwner: r.control_owner,
      unread: r.unread,
      assignedTo: r.assigned_to,
      assignedToName: r.assigned_name,
      assignedGroup: r.assigned_group,
      assignedGroupName: r.assigned_group_name,
      signaleeMain: r.signalee_main === true,
      traitee: r.traitee === true,
      enAttente: r.en_attente === true,
      urgente: r.urgente === true,
      aTraiter: r.a_traiter === true,
      signalee: r.signalee === true,
      archivee: r.archivee === true,
    }));
  }

  /**
   * Purge par rétention des conversations dont la dernière activité dépasse la durée de leur espace (sinon
   * `days`, le défaut de l'instance), tous espaces confondus.
   *
   * 🔴 Irréversible : les messages et l'analyse (texte libre produit à partir de ce que la personne a raconté)
   * partent avec, par les cascades, en une commande atomique. La fiche du contact reste (l'effacement d'une
   * personne passe par `purgeMany`).
   *
   * Le `coalesce` est dans les deux moitiés de la condition (filtre et âge), sinon on effacerait selon une
   * durée que personne n'a choisie. `left join` : un espace sans ligne de réglages doit être purgé au défaut.
   * Effacement borné par passage (verrou, WAL) : le balayage enchaîne les lots (`purgerJusquAEpuisement`).
   */
  async purgeConversationsOlderThan(days: number, maxParPassage = PURGE_CONVERSATIONS_PAR_LOT): Promise<number> {
    /**
     * 🔴 `days <= 0` arrête tout, y compris les espaces qui ont réglé leur propre durée : c'est le levier
     * d'urgence de la seule opération irréversible du dépôt (sans lui, `make_interval(days => 0)` viserait
     * tout). Le `0` par espace ne désactive que cet espace (`coalesce(...) > 0`).
     */
    if (days <= 0) return 0;
    /**
     * 🔴 LA DURÉE DE CHAQUE ESPACE, CALCULÉE UNE FOIS (lot 6, C) par `dureeConservationSql`, la règle de
     * `retentionEffective`, puis la MÊME colonne `jours` dans le filtre et dans l'âge. MATÉRIALISÉE (J6 de la relecture) :
     * aplatie dans la jointure, l'offre et la date d'entrée en Base se recalculaient pour chaque conversation.
     */
    const res = await this.pool.query(
      `with durees as materialized (
         select t.id as tenant_id, ${dureeConservationSql({ instance: '$1', grace: '$3', base: '$4', pro: '$5', business: '$6', solo: '$7' })} as jours
           from tenants t
           left join tenant_settings ts on ts.tenant_id = t.id
       )
       delete from conversations
        where id in (
          select cv.id
            from conversations cv
            join durees d on d.tenant_id = cv.tenant_id
           where d.jours > 0
             and cv.last_message_at < now() - make_interval(days => d.jours)
           limit $2
        )`,
      [Math.floor(days), Math.max(1, maxParPassage), GRACE_RETOUR_BASE_JOURS, DROITS.base.limites.conservationJours,
        DROITS.pro.limites.conservationJours, DROITS.business.limites.conservationJours, DROITS.solo.limites.conservationJours],
    );
    return res.rowCount ?? 0;
  }

  /**
   * La conservation des conversations de CET espace, en jours, par la même règle que la purge (`dureeConservationSql`,
   * mêmes paramètres) ; `0` = jamais purgées (le levier d'urgence de l'instance compris). La règle des contacts sans
   * message s'y borne (Paramètres, 2026-12-07) : au-delà, la conversation part avant la fiche.
   */
  async conservationJours(tenantId: string, instance: number): Promise<number> {
    if (instance <= 0) return 0;
    const r = await this.pool.query<{ jours: number | null }>(
      `select ${dureeConservationSql({ instance: '$2', grace: '$3', base: '$4', pro: '$5', business: '$6', solo: '$7' })} as jours
         from tenants t
         left join tenant_settings ts on ts.tenant_id = t.id
        where t.id = $1`,
      [tenantId, Math.floor(instance), GRACE_RETOUR_BASE_JOURS, DROITS.base.limites.conservationJours,
        DROITS.pro.limites.conservationJours, DROITS.business.limites.conservationJours, DROITS.solo.limites.conservationJours],
    );
    const jours = r.rows[0]?.jours ?? 0;
    return jours > 0 ? Math.floor(jours) : 0;
  }

  /**
   * 🔴 Nombre de conversations non lues qui CONCERNENT cet acteur (pastille de l'onglet Inbox), selon la règle de
   * `peutEcrire` (`ecritureSql`) : pour un agent, les siennes, le pot commun et les conversations de ses groupes, parmi
   * celles qu'il voit ; pour l'encadrement, tout ce qu'il voit. `portee` est obligatoire, sans défaut : un oubli rendrait
   * la pastille de l'espace à qui n'a pas le droit de la voir.
   *
   * 🔴 SEULEMENT CE QUI EST « À TRAITER » (`A_TRAITER_SQL`, décision de Julien du 2026-12-03) : une pastille de 29 face à
   * un dossier « À traiter » de 2 se lisait comme une panne. Un fil non ouvert auquel un scénario ou l'agent a déjà
   * répondu, ou marqué « Traité », n'attend personne : il ne l'allume plus.
   */
  async countUnread(tenantId: string, portee: PorteeActeur): Promise<number> {
    const params: unknown[] = [tenantId];
    const concerne = ecritureSql(portee, params);
    const res = await this.pool.query<{ n: string }>(
      // Les mêmes exclusions que la liste (archivées, bloquées) : une pastille qui compte ce que l'écran ne
      // montre pas ne peut plus être éteinte.
      `select count(*)::text as n
         from conversations c
         left join contacts ct on ct.id = c.contact_id
        where c.tenant_id = $1 and c.archived_at is null and ct.blocked_at is null
          and ${concerne} and ${A_TRAITER_SQL} and ${UNREAD_SQL}`,
      params,
    );
    return Number(res.rows[0]?.n ?? 0);
  }

  /**
   * Les compteurs du menu de dossiers, en une requête pour tous les dossiers et une seconde pour la charge :
   * des chiffres lus à des instants différents ne s'accorderaient pas à l'écran. Les contacts bloqués sont
   * exclus partout, comme dans la liste, et « Tout » exclut les archivées.
   *
   * 🔴 POUR UN ACTEUR (lot 4 des groupes, spec § 7.5) : chaque chiffre ne compte que ce qu'il voit (`visibiliteSql`), et
   * la charge ne rend que les lignes que sa visibilité lui ouvre (`lignesVisibles`) : un agent en « les siennes » n'y a
   * que son nom. `voitNonAffectees` dit à l'écran s'il montre la ligne du pot commun.
   */
  async compterConversations(tenantId: string, portee: PorteeActeur): Promise<CompteursInbox> {
    const params: unknown[] = [tenantId];
    const visible = visibiliteSql(portee, params);
    const lignes = lignesVisibles(portee);
    const res = await this.pool.query<{
      tout: string; a_traiter: string; a_traiter_non_lues: string; urgentes: string; repondues: string; signalees: string; archivees: string; traitees: string; en_attente: string; non_affectees: string;
    }>(
      `select
         count(*) filter (where c.archived_at is null)::text as tout,
         count(*) filter (where c.archived_at is null and ${A_TRAITER_SQL})::text as a_traiter,
         count(*) filter (where c.archived_at is null and ${A_TRAITER_SQL} and ${UNREAD_SQL})::text as a_traiter_non_lues,
         count(*) filter (where c.archived_at is null and c.urgente_le is not null)::text as urgentes,
         count(*) filter (where c.archived_at is null and ${CLIENT_A_REPONDU_SQL})::text as repondues,
         count(*) filter (where c.archived_at is null and ${STATUT_SQL.signalee})::text as signalees,
         count(*) filter (where c.archived_at is not null)::text as archivees,
         count(*) filter (where c.archived_at is null and c.traitee_le is not null)::text as traitees,
         count(*) filter (where c.archived_at is null and c.en_attente_le is not null)::text as en_attente,
         count(*) filter (where c.archived_at is null and c.assigned_to is null and c.assigned_group is null)::text as non_affectees
         from conversations c
         left join contacts ct on ct.id = c.contact_id
        where c.tenant_id = $1 and ct.blocked_at is null and ${visible}`,
      params,
    );
    /**
     * La charge par membre : tous les membres de l'espace, y compris à zéro (c'est l'information cherchée), parmi ceux
     * que l'acteur voit. Une ligne visible ne compte que des conversations qu'il voit (les siennes, celles de ses
     * collègues en « collègues », toutes en « entreprise »). Tri par nombre puis par nom, pour que deux membres à égalité
     * ne changent pas de place.
     */
    const paramsMembres: unknown[] = [tenantId];
    if (!lignes.tousLesMembres) paramsMembres.push([...lignes.membres]);
    const membres = await this.pool.query<{ user_id: string; nom: string | null; email: string; n: string; non_lues: string }>(
      `select u.id as user_id, u.name as nom, u.email,
              count(c.id) filter (where c.archived_at is null and ct.blocked_at is null)::text as n,
              count(c.id) filter (where c.archived_at is null and ct.blocked_at is null and ${UNREAD_SQL})::text as non_lues
         from users u
         left join conversations c on c.assigned_to = u.id and c.tenant_id = $1
         left join contacts ct on ct.id = c.contact_id
        where u.tenant_id = $1${lignes.tousLesMembres ? '' : ' and u.id = any($2::uuid[])'}
        group by u.id, u.name, u.email
        order by count(c.id) filter (where c.archived_at is null and ct.blocked_at is null) desc,
                 coalesce(u.name, u.email) asc`,
      paramsMembres,
    );
    /** La charge de chaque groupe que l'acteur voit : les conversations qu'il garde, y compris à zéro, par nom. */
    const paramsGroupes: unknown[] = [tenantId];
    if (!lignes.tousLesGroupes) paramsGroupes.push([...lignes.groupes]);
    const groupes = await this.pool.query<{ groupe_id: string; nom: string; n: string; non_lues: string }>(
      `select g.id as groupe_id, g.nom,
              count(c.id) filter (where c.archived_at is null and ct.blocked_at is null)::text as n,
              count(c.id) filter (where c.archived_at is null and ct.blocked_at is null and ${UNREAD_SQL})::text as non_lues
         from groupes g
         left join conversations c on c.assigned_group = g.id and c.tenant_id = $1
         left join contacts ct on ct.id = c.contact_id
        where g.tenant_id = $1${lignes.tousLesGroupes ? '' : ' and g.id = any($2::uuid[])'}
        group by g.id, g.nom
        order by lower(g.nom), g.id`,
      paramsGroupes,
    );
    const r = res.rows[0];
    return {
      tout: Number(r?.tout ?? 0),
      aTraiter: Number(r?.a_traiter ?? 0),
      aTraiterNonLues: Number(r?.a_traiter_non_lues ?? 0),
      urgentes: Number(r?.urgentes ?? 0),
      repondues: Number(r?.repondues ?? 0),
      signalees: Number(r?.signalees ?? 0),
      archivees: Number(r?.archivees ?? 0),
      traitees: Number(r?.traitees ?? 0),
      enAttente: Number(r?.en_attente ?? 0),
      nonAffectees: Number(r?.non_affectees ?? 0),
      voitNonAffectees: lignes.nonAffectees,
      // Le nom affichable, jamais vide : un membre sans nom se reconnaît à son e-mail.
      parMembre: membres.rows.map((m) => ({ userId: m.user_id, nom: m.nom ?? m.email, n: Number(m.n), nonLues: Number(m.non_lues) })),
      parGroupe: groupes.rows.map((g) => ({ groupeId: g.groupe_id, nom: g.nom, n: Number(g.n), nonLues: Number(g.non_lues) })),
    };
  }

  /**
   * Range une conversation dans Archivé, ou l'en sort. `false` si la conversation est inconnue dans cet espace
   * (404, jamais un succès silencieux). 🔴 Le `tenant_id` du `where` est le contrôle d'isolation : le pooler
   * est superuser, la RLS est contournée. Idempotent, et désarchiver ce qui ne l'est pas rend `true`.
   */
  async archiverConversation(tenantId: string, conversationId: string, archive: boolean, par: AuteurDuChangement): Promise<boolean> {
    return this.basculerRangement(tenantId, conversationId, 'archived_at', archive, par, ['archivee', 'desarchivee']);
  }

  /**
   * Marque une conversation « Traité », ou retire ce statut. Même contrat que `archiverConversation`. Retirer
   * le statut ne remet pas forcément « À traiter » : la conversation retourne là où son dernier message la
   * range, d'où « Ne plus marquer traité » à l'écran et non « Remettre à traiter ».
   */
  async marquerTraitee(tenantId: string, conversationId: string, traitee: boolean, par: AuteurDuChangement): Promise<boolean> {
    return this.basculerRangement(tenantId, conversationId, 'traitee_le', traitee, par, ['traitee', 'non_traitee']);
  }

  /**
   * Met une conversation « En attente » (0398 : l'équipe a répondu et attend le contact), ou l'en sort. Le geste complet,
   * qui prend d'abord le fil, est `poserEnAttente` (`./en-attente.ts`) : la console et Claude passent par lui.
   *
   * 🔴 L'INVARIANT EST DANS LE `where` : poser exige que l'équipe tienne le fil AU MOMENT D'ÉCRIRE (`pas_a_l_equipe`
   * sinon, et rien n'est écrit). Lu avant, un scénario qui prend le fil entre les deux laisserait la conversation « En
   * attente » chez un robot, hors d'« À traiter », et la réponse du client partirait à ce robot.
   *
   * Poser retire « Traité » (les deux s'excluent) et la remise due à l'accusé de notre dernier envoi
   * (`release_mba_apres_message`) : posée par la fin d'un scénario, elle rendrait le fil à l'agent de Meta dans la
   * seconde. L'urgence, l'escalade et l'e-mail sans réponse ne bougent pas : la conversation revient telle quelle quand
   * le contact écrit. Retirer relance le délai de reprise d'un fil resté des jours en attente. Reposer garde la date
   * d'origine ; un état déjà atteint n'écrit aucun événement.
   *
   * `vuJusqua` (facultatif, ISO avec fuseau) : jusqu'où l'appelant a lu. Un message du contact arrivé depuis refuse la pose
   * (`client_a_ecrit`, `refusEnAttenteSql`). Sans effet pour retirer.
   */
  async mettreEnAttente(
    tenantId: string, conversationId: string, enAttente: boolean, par: AuteurDuChangement, vuJusqua?: string,
  ): Promise<'fait' | 'inconnue' | 'pas_a_l_equipe' | RefusEnAttente> {
    const auteur = colonnesAuteur(par);
    const res = await this.pool.query<{ refus: RefusEnAttente | null; faite: boolean }>(
      // « avant » verrouille la ligne : les COLONNES jugées sont celles de la version qu'on écrit. Les messages, eux, se
      // lisent dans l'instantané de la requête : celui qui s'écrit pendant ce temps se voit aux colonnes (`refusEnAttenteSql`).
      `with avant as (
         select a.id as avant_id, a.en_attente_le as avant_attente, a.traitee_le as avant_traitee, ${refusEnAttenteSql('a', '$6')} as refus
           from conversations a where a.id = $1 and a.tenant_id = $2 for no key update
       ),
       maj as (
         update conversations c set
                en_attente_le = case when $3::boolean then coalesce(c.en_attente_le, now()) end,
                traitee_le = case when $3::boolean then null else c.traitee_le end,
                release_mba_apres_message = case when $3::boolean then null else c.release_mba_apres_message end,
                control_changed_at = case when not $3::boolean and avant.avant_attente is not null then now() else c.control_changed_at end
           from avant
          where c.id = avant.avant_id
            and (not $3::boolean or (c.control_owner = 'app_human' and ${refusEnAttenteSql('c', '$6')} is null))
         returning c.id, avant.avant_attente, avant.avant_traitee
       ),
       evenement as (
         insert into conversation_evenements (tenant_id, conversation_id, type, acteur_id, cause)
         select $2, maj.id, e.type, ${acteurSql('$4', '$2')}, $5::text
           from maj cross join lateral (values
             (case when $3::boolean and maj.avant_traitee is not null then 'non_traitee' end),
             (case when (maj.avant_attente is null) = $3::boolean then case when $3::boolean then 'mise_en_attente' else 'attente_levee' end end)
           ) e (type)
          where e.type is not null
       )
       select avant.refus, exists (select 1 from maj) as faite from avant`,
      [conversationId, tenantId, enAttente, auteur.acteur, auteur.cause, vuJusqua ?? null],
    );
    const r = res.rows[0];
    if (r === undefined) return 'inconnue';
    return r.faite ? 'fait' : r.refus ?? 'pas_a_l_equipe';
  }

  /**
   * Ce que `poserEnAttente` lit AVANT de prendre le fil chez Meta : l'adresse du contact, et le refus que l'écriture
   * opposerait déjà. On ne retire pas un client à l'agent de Meta pour refuser ensuite. `null` : inconnue dans cet espace.
   */
  async avantMiseEnAttente(tenantId: string, conversationId: string, vuJusqua?: string): Promise<{ waId: string; refus: RefusEnAttente | null } | null> {
    const res = await this.pool.query<{ wa_id: string; refus: RefusEnAttente | null }>(
      `select c.wa_id, ${refusEnAttenteSql('c', '$3')} as refus from conversations c where c.id = $1 and c.tenant_id = $2`,
      [conversationId, tenantId, vuJusqua ?? null],
    );
    const r = res.rows[0];
    return r ? { waId: r.wa_id, refus: r.refus } : null;
  }

  /**
   * Le rangement « Archivé » ou « Traité », posé ou retiré, et son événement dans la même requête. Les deux
   * gestes clôturent aussi une escalade quand ils se posent : « Traité », l'opérateur a jugé qu'il n'y avait rien
   * à répondre ; « Archivé », sinon le fil quitte la liste sans que rien ne le rende jamais à l'agent (le balayage
   * saute les escalades).
   *
   * 🔴 ET ILS LÈVENT L'URGENCE quand ils se posent (migration 0216, décision de Julien du 2026-10-06) : une conversation
   * traitée ou rangée n'attend plus rien, une urgence laissée là resterait en tête de « À traiter » le jour où le client
   * réécrit, pour une raison périmée. Dans la MÊME instruction, avec son événement `urgence_levee` (même acteur, même
   * cause que le geste) seulement si l'urgence était posée : les deux événements sortent d'un seul `insert`, celui du
   * geste écrit en dernier pour que la frise, du plus récent au plus ancien, le montre au-dessus.
   *
   * De même ils lèvent « En attente » (0398, `attente_levee`) : on n'attend plus rien d'une conversation traitée ou rangée.
   *
   * Idempotent pour l'appelant (rendre `true` sur une conversation déjà rangée), mais pas pour le journal :
   * l'événement ne s'écrit que si la colonne passe de nulle à posée, ou l'inverse. `colonne` ne vient jamais
   * d'une entrée : c'est l'un des deux littéraux du type.
   */
  private async basculerRangement(
    tenantId: string,
    conversationId: string,
    colonne: 'archived_at' | 'traitee_le',
    pose: boolean,
    par: AuteurDuChangement,
    types: readonly [TypeEvenement, TypeEvenement],
  ): Promise<boolean> {
    const auteur = colonnesAuteur(par);
    /**
     * 🔴 « Traité » RELANCE LE DÉLAI DE REPRISE d'un fil que l'équipe tient (décision de Julien du 2026-09-30) : le
     * balayage et la remise « personne ne suit » comptent depuis `control_changed_at`, donc depuis le plus tardif de la
     * dernière réponse de l'équipe (`recordOutbound`) et de ce clic. Retirer « Traité » ne change rien, et l'archivage
     * non plus. Un littéral du code, comme la colonne.
     */
    const relance = colonne === 'traitee_le'
      ? `, control_changed_at = case when $3::boolean and c.control_owner = 'app_human' then now() else c.control_changed_at end`
      : '';
    const res = await this.pool.query(
      // Le drapeau passe en paramètre, jamais concaténé ; la colonne est un littéral du code. L'état d'avant est
      // lu dans un sous-select VERROUILLÉ : c'est lui qui dit si le geste change quelque chose.
      `with maj as (
         update conversations c set ${colonne} = case when $3::boolean then now() else null end,
                urgente_le = case when $3::boolean then null else c.urgente_le end,
                urgente_par = case when $3::boolean then null else c.urgente_par end,
                email_a_traiter_le = case when $3::boolean then null else c.email_a_traiter_le end,
                en_attente_le = case when $3::boolean then null else c.en_attente_le end,
                escaladee_le = case when $3::boolean then null else c.escaladee_le end${relance}
           from (select id as avant_id, ${colonne} as avant_valeur, urgente_le as avant_urgente, en_attente_le as avant_attente
                   from conversations where id = $1 and tenant_id = $2 for no key update) avant
          where c.id = avant.avant_id
         returning c.id, avant.avant_valeur, avant.avant_urgente, avant.avant_attente
       ),
       evenement as (
         insert into conversation_evenements (tenant_id, conversation_id, type, acteur_id, cause)
         select $2, maj.id, e.type, ${acteurSql('$4', '$2')}, $5::text
           from maj cross join lateral (values
             (case when $3::boolean and maj.avant_urgente is not null then 'urgence_levee' end),
             (case when $3::boolean and maj.avant_attente is not null then 'attente_levee' end),
             (case when (maj.avant_valeur is null) = $3::boolean then case when $3::boolean then $6::text else $7::text end end)
           ) e (type)
          where e.type is not null
       )
       select id from maj`,
      [conversationId, tenantId, pose, auteur.acteur, auteur.cause, types[0], types[1]],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /**
   * Signale une conversation à la main, ou retire ce signalement. N'écrit jamais
   * `conversation_analysis.abusive`, constat du modèle recalculé à chaque analyse, qui effacerait un
   * signalement humain. L'auteur est effacé avec le signalement, sinon il laisserait croire à un signalement
   * actif. Événement `signalee` / `designalee` seulement si le signalement manuel change.
   */
  async signalerConversation(tenantId: string, conversationId: string, signale: boolean, par: AuteurDuChangement): Promise<boolean> {
    const auteur = colonnesAuteur(par);
    const res = await this.pool.query(
      // Le drapeau est un paramètre ; l'auteur suit le drapeau. `signalee_par` reçoit l'acteur NETTOYÉ
      // (`colonnesAuteur`) : un identifiant qui n'est pas un uuid faisait échouer le signalement entier.
      `with maj as (
         update conversations c
            set signalee_le = case when $3::boolean then now() else null end,
                signalee_par = case when $3::boolean then ${acteurSql('$4', '$2')} else null end
           from (select id as avant_id, signalee_le as avant_valeur
                   from conversations where id = $1 and tenant_id = $2 for no key update) avant
          where c.id = avant.avant_id
         returning c.id, avant.avant_valeur
       ),
       evenement as (
         insert into conversation_evenements (tenant_id, conversation_id, type, acteur_id, cause)
         select $2, maj.id, case when $3::boolean then 'signalee' else 'designalee' end, ${acteurSql('$4', '$2')}, $5::text
           from maj where (maj.avant_valeur is null) = $3::boolean
       )
       select id from maj`,
      [conversationId, tenantId, signale, auteur.acteur, auteur.cause],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /**
   * Marque une conversation urgente, ou retire l'urgence (migration 0216), depuis la console. Même contrat que
   * `signalerConversation` : `false` = inconnue dans cet espace (404), idempotent pour l'appelant, et un événement
   * `urgente` / `urgence_levee` seulement si l'état change.
   *
   * 🔴 UNE DÉCISION, PAS UN CONSTAT : n'écrit ni ne lit `conversation_analysis.urgence`, la note de l'analyse, que
   * chaque ré-analyse recalcule (même séparation que `signalee_le` et `abusive`).
   */
  async marquerUrgente(tenantId: string, conversationId: string, urgente: boolean, par: AuteurDuChangement): Promise<boolean> {
    return this.basculerUrgence(tenantId, 'id', conversationId, urgente, par);
  }

  /**
   * Marque urgente la conversation d'un numéro : l'outil `mba_marquer_urgent` d'un agent IA, qui ne connaît que le
   * contact de son tour (`ContexteAppel.waId`), et la conversation est unique par `(tenant_id, wa_id)`. `par` porte la
   * cause qui nomme l'agent : il n'est pas un collaborateur, donc `urgente_par` reste nul et c'est l'événement qui dit
   * « agent IA ». `false` = aucune conversation pour ce numéro dans cet espace.
   */
  async marquerUrgenteParWaId(tenantId: string, waId: string, par: AuteurDuChangement): Promise<boolean> {
    return this.basculerUrgence(tenantId, 'wa_id', waId, true, par);
  }

  /**
   * Pose ou retire l'urgence, et son événement, dans la même requête. `cle` ne vient jamais d'une entrée : c'est l'un
   * des deux littéraux du type. Poser une urgence déjà posée garde la PREMIÈRE (son heure et son auteur) : l'état n'a
   * pas changé, la frise n'en dit rien, et `urgente_par` ne doit pas nommer quelqu'un que la frise ne nomme pas.
   * L'auteur est effacé avec l'urgence, sinon il laisserait croire à une urgence active.
   */
  private async basculerUrgence(
    tenantId: string,
    cle: 'id' | 'wa_id',
    valeur: string,
    pose: boolean,
    par: AuteurDuChangement,
  ): Promise<boolean> {
    const auteur = colonnesAuteur(par);
    const res = await this.pool.query(
      // L'état d'avant est lu dans un sous-select VERROUILLÉ : c'est lui qui dit si le geste change quelque chose.
      `with maj as (
         update conversations c
            set urgente_le = case when $3::boolean then coalesce(c.urgente_le, now()) else null end,
                urgente_par = case when $3::boolean
                                   then (case when c.urgente_le is null then ${acteurSql('$4', '$2')} else c.urgente_par end)
                                   else null end
           from (select id as avant_id, urgente_le as avant_valeur
                   from conversations where ${cle} = $1 and tenant_id = $2 for no key update) avant
          where c.id = avant.avant_id
         returning c.id, avant.avant_valeur
       ),
       evenement as (
         insert into conversation_evenements (tenant_id, conversation_id, type, acteur_id, cause)
         select $2, maj.id, case when $3::boolean then 'urgente' else 'urgence_levee' end, ${acteurSql('$4', '$2')}, $5::text
           from maj where (maj.avant_valeur is null) = $3::boolean
       )
       select id from maj`,
      [valeur, tenantId, pose, auteur.acteur, auteur.cause],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /**
   * Affecte une conversation à un membre, ou la libère (`assignee` à null). 🔴 Scopée au tenant, et
   * l'affectataire est vérifié dans le même espace par la même requête : un utilisateur d'un autre client
   * rendrait la conversation inaccessible à tous. `false` si la conversation est inconnue ou l'affectataire
   * étranger (404).
   *
   * `par` : un collaborateur (la console), ou une cause (agent tiers par MCP). L'événement suit la VALEUR :
   * `assignee` quand l'affectataire change (la cible est le nouveau), `desassignee` quand une conversation
   * affectée est libérée (la cible est l'ancien) ; réassigner au même ou libérer une libre n'écrit rien.
   */
  async setAssignee(tenantId: string, conversationId: string, assignee: string | null, par: AuteurDuChangement): Promise<boolean> {
    const auteur = colonnesAuteur(par);
    if (assignee === null) {
      const res = await this.pool.query(
        `with maj as (
           update conversations c set assigned_to = null, assigned_group = null, assigned_at = null, assigned_by = null
             from (select id as avant_id, assigned_to as ancien, assigned_group as ancien_groupe
                     from conversations where id = $1 and tenant_id = $2 for no key update) avant
            where c.id = avant.avant_id
           returning c.id, avant.ancien, avant.ancien_groupe
         ),
         evenement as (
           insert into conversation_evenements (tenant_id, conversation_id, type, acteur_id, cible_id, groupe_id, cause)
           select $2, maj.id, 'desassignee', ${acteurSql('$3', '$2')}, maj.ancien, maj.ancien_groupe, $4::text
             from maj where maj.ancien is not null or maj.ancien_groupe is not null
         )
         select id from maj`,
        [conversationId, tenantId, auteur.acteur, auteur.cause],
      );
      return (res.rowCount ?? 0) > 0;
    }
    const res = await this.pool.query(
      // `assigned_by` reçoit l'acteur résolu dans l'espace : c'était l'identifiant brut de la session.
      `with maj as (
         update conversations c set assigned_to = $3::uuid, assigned_group = null, assigned_at = now(), assigned_by = ${acteurSql('$4', '$2')}
           from (select id as avant_id, assigned_to as ancien
                   from conversations where id = $1 and tenant_id = $2 for no key update) avant
          where c.id = avant.avant_id
            and exists (select 1 from users u where u.id = $3::uuid and u.tenant_id = $2 and u.disabled_at is null)
         returning c.id, avant.ancien
       ),
       evenement as (
         insert into conversation_evenements (tenant_id, conversation_id, type, acteur_id, cible_id, cause)
         select $2, maj.id, 'assignee', ${acteurSql('$4', '$2')}, $3::uuid, $5::text
           from maj where maj.ancien is distinct from $3::uuid
       )
       select id from maj`,
      [conversationId, tenantId, assignee, auteur.acteur, auteur.cause],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /**
   * Libère toutes les conversations d'un membre dont le compte va être supprimé, avec leur `desassignee`, dans la
   * transaction de l'appelant (`PgUserStore.deleteUser`) : une suppression refusée annule tout.
   *
   * 🔴 AVANT le `delete` : la clé étrangère viderait `assigned_to` sans rien écrire au journal, et l'intervalle
   * d'affectation resterait ouvert au nom d'un ancien collaborateur (Team performance, `src/stats/equipe.pg.ts`). Les
   * verrous se prennent dans l'ordre d'une affectation, la conversation puis le membre.
   */
  async libererDuCompteSupprime(q: Pick<PoolClient, 'query'>, tenantId: string, userId: string): Promise<void> {
    await q.query(
      `with maj as (
         update conversations set assigned_to = null, assigned_group = null, assigned_at = null, assigned_by = null
          where tenant_id = $1 and assigned_to = $2::uuid
         returning id
       )
       insert into conversation_evenements (tenant_id, conversation_id, type, cible_id, cause)
       select $1, maj.id, 'desassignee', $2::uuid, $3::text from maj`,
      [tenantId, userId, automatique('compte supprimé')],
    );
  }

  /**
   * Prend une conversation du pot commun : l'affecte à `userId` seulement si elle n'est à personne.
   * `assigned_to is null` est dans le `where` : deux agents qui cliquent ensemble ne peuvent pas se la prendre
   * l'un à l'autre. `assigned_by` vaut l'agent lui-même (prise), distinct d'une distribution ou d'un routage
   * (`null`). Même garde d'espace que `setAssignee`. `false` si inconnue ou déjà prise (l'appelant relit pour
   * dire 404 ou 409). Une prise qui a lieu est toujours un changement : son événement porte l'agent comme
   * acteur ET comme cible, que la lecture marque `prise` et que la frise dit « Prise en charge », par lui.
   */
  async prendreSiLibre(tenantId: string, conversationId: string, userId: string, groupesPermis: readonly string[] | null = []): Promise<boolean> {
    const res = await this.pool.query(
      // La condition sur le groupe est dans le `where` : une conversation passée entre-temps à un autre groupe n'est pas prise.
      `with maj as (
         update conversations set assigned_to = $3::uuid, assigned_group = null, assigned_at = now(), assigned_by = $3::uuid
          where id = $1 and tenant_id = $2 and assigned_to is null
            and (assigned_group is null or $4::uuid[] is null or assigned_group = any($4::uuid[]))
            and exists (select 1 from users u where u.id = $3::uuid and u.tenant_id = $2 and u.disabled_at is null)
         returning id
       ),
       evenement as (
         insert into conversation_evenements (tenant_id, conversation_id, type, acteur_id, cible_id)
         select $2, maj.id, 'assignee', $3::uuid, $3::uuid from maj
       )
       select id from maj`,
      [conversationId, tenantId, userId, groupesPermis === null ? null : [...groupesPermis]],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /**
   * Les membres à qui l'encadrement peut confier une conversation, pour le sélecteur de l'Inbox (`GET /users`
   * est réservé aux admins, un manager y trouvait une liste vide). Seulement le nom affichable. Même critère que
   * `setAssignee` (compte non révoqué) et non celui du tour de rôle : proposer moins que ce que l'écriture
   * accepte cacherait un geste permis.
   */
  async membresPourAffectation(tenantId: string): Promise<Array<{ id: string; nom: string }>> {
    const res = await this.pool.query<{ id: string; nom: string }>(
      `select id, coalesce(nullif(name, ''), email) as nom from users
        where tenant_id = $1 and disabled_at is null
        order by lower(coalesce(nullif(name, ''), email)) asc, id asc`,
      [tenantId],
    );
    return res.rows;
  }

  /** Les groupes de l'espace, par nom : les cibles « groupe » du menu d'affectation (filtrées ensuite par les règles). */
  async groupesPourAffectation(tenantId: string): Promise<Array<{ id: string; nom: string }>> {
    const res = await this.pool.query<{ id: string; nom: string }>(
      `select id, nom from groupes where tenant_id = $1 order by lower(nom), id`,
      [tenantId],
    );
    return res.rows;
  }

  /**
   * CE QUE LES RÈGLES SAVENT DE L'ACTEUR (`src/inbox/assignment.ts`) : les six règles de l'espace (0334), ses groupes et ses
   * collègues (les membres de ses groupes, lui compris). Une requête. Un admin effectif n'en a pas besoin. Une ligne de
   * réglages absente, ou une valeur inconnue, vaut le défaut : le comportement d'avant les groupes.
   */
  async porteeDe(tenantId: string, acteur: ActeurConversation): Promise<PorteeActeur> {
    if (acteur.role === 'admin') return porteeAdmin(acteur);
    const res = await this.pool.query<{
      agents_peuvent_reaffecter: boolean | null; managers_hors_groupes: boolean | null;
      visibilite_agents: string | null; visibilite_agents_non_affectees: boolean | null;
      visibilite_managers: string | null; visibilite_managers_non_affectees: boolean | null;
      groupes: string[] | null; collegues: string[] | null;
    }>(
      `select ts.agents_peuvent_reaffecter, ts.managers_hors_groupes, ts.visibilite_agents, ts.visibilite_agents_non_affectees,
              ts.visibilite_managers, ts.visibilite_managers_non_affectees,
              (select array_agg(m.groupe_id) from groupe_membres m where m.tenant_id = $1 and m.user_id = $2::uuid) as groupes,
              (select array_agg(distinct c.user_id) from groupe_membres m
                 join groupe_membres c on c.groupe_id = m.groupe_id and c.tenant_id = m.tenant_id
                where m.tenant_id = $1 and m.user_id = $2::uuid) as collegues
         from (select 1) x
         left join tenant_settings ts on ts.tenant_id = $1`,
      // Un identifiant qui n'est pas un uuid (clé d'API, identité d'observation de /ops) n'est membre de rien : passé à
      // `::uuid`, il ferait échouer la lecture entière.
      [tenantId, acteur.userId !== null && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(acteur.userId) ? acteur.userId : null],
    );
    const r = res.rows[0];
    const d = REGLES_PAR_DEFAUT;
    const va = r?.visibilite_agents;
    const vm = r?.visibilite_managers;
    return {
      acteur,
      mesGroupes: new Set(r?.groupes ?? []),
      mesCollegues: new Set(r?.collegues ?? []),
      regles: {
        agentsPeuventReaffecter: r?.agents_peuvent_reaffecter ?? d.agentsPeuventReaffecter,
        managersHorsGroupes: r?.managers_hors_groupes ?? d.managersHorsGroupes,
        visibiliteAgents: (VISIBILITES_AGENTS as readonly string[]).includes(va ?? '') ? va as VisibiliteAgents : d.visibiliteAgents,
        visibiliteAgentsNonAffectees: r?.visibilite_agents_non_affectees ?? d.visibiliteAgentsNonAffectees,
        visibiliteManagers: (VISIBILITES_MANAGERS as readonly string[]).includes(vm ?? '') ? vm as VisibiliteManagers : d.visibiliteManagers,
        visibiliteManagersNonAffectees: r?.visibilite_managers_non_affectees ?? d.visibiliteManagersNonAffectees,
      },
    };
  }

  /** À qui est la conversation : la personne et le groupe. `undefined` = inconnue dans cet espace. */
  async cibleDe(tenantId: string, conversationId: string): Promise<CibleConversation | undefined> {
    const res = await this.pool.query<{ assigned_to: string | null; assigned_group: string | null }>(
      `select assigned_to, assigned_group from conversations where id = $1 and tenant_id = $2`,
      [conversationId, tenantId],
    );
    const r = res.rows[0];
    return r ? { assignedTo: r.assigned_to, assignedGroup: r.assigned_group } : undefined;
  }

  /**
   * ENVOYER UNE CONVERSATION À UN GROUPE (spec § 7.3) : le scénario, la route d'affectation et l'outil MCP passent par ici.
   *
   * Une transaction sur UN client : la ligne du groupe est verrouillée (`for no key update`), ce qui sérialise les
   * distributions d'un même groupe : deux envois simultanés à un groupe « chacun son tour » de deux agents vont à deux
   * agents. 🔴 Pas `for update` (relecture du lot 3) : il bloquerait le `for key share` que la clé étrangère d'un événement
   * pose sur le groupe, et une désaffectation de la même conversation (conversation verrouillée, puis événement qui nomme
   * le groupe) prendrait les deux verrous dans l'ordre inverse : interblocage. La doctrine des verrous de la classe. Les
   * candidats sont les membres dont le rôle EFFECTIF est `agent`, actifs, déjà connectés une fois (le critère des
   * campagnes, `membresAffectables`) ; `choisirDestinataire` choisit. Un destinataire reçoit la conversation (`assigned_to`,
   * le groupe vidé) et sa date de réception avance ; personne (règle `aucune`, ou aucun candidat) : le groupe la garde
   * (`assigned_group`, la personne vidée). L'événement s'écrit dans la même transaction, seulement si la cible change.
   *
   * `'groupe_inconnu'` : le groupe n'est pas de l'espace (supprimé depuis) ; rien n'est écrit, l'appelant décide.
   * `null` : la conversation est inconnue dans l'espace.
   */
  async envoyerAuGroupe(
    tenantId: string,
    ref: { conversationId: string } | { waId: string },
    groupeId: string,
    par: AuteurDuChangement,
    aleatoire: () => number = Math.random,
  ): Promise<{ groupe: { id: string; nom: string }; personne: { id: string; nom: string } | null } | 'groupe_inconnu' | null> {
    const auteur = colonnesAuteur(par);
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      const g = (await client.query<{ id: string; nom: string; regle: RegleGroupe }>(
        `select id, nom, regle from groupes where id = $1 and tenant_id = $2 for no key update`,
        [groupeId, tenantId],
      )).rows[0];
      if (!g) { await client.query('rollback'); return 'groupe_inconnu'; }
      const parId = 'conversationId' in ref;
      const conv = (await client.query<{ id: string; ancien: string | null; ancien_groupe: string | null }>(
        `select id, assigned_to as ancien, assigned_group as ancien_groupe from conversations
          where tenant_id = $1 and ${parId ? 'id = $2::uuid' : 'wa_id = $2'} for no key update`,
        [tenantId, parId ? ref.conversationId : ref.waId],
      )).rows[0];
      if (!conv) { await client.query('rollback'); return null; }
      const candidats = (await client.query<{ user_id: string; poids: number; derniere_reception_le: Date | null; entre_le: Date }>(
        `select m.user_id, m.poids, m.derniere_reception_le, m.entre_le
           from groupe_membres m
           join users u on u.id = m.user_id and u.tenant_id = m.tenant_id
          where m.groupe_id = $1 and m.tenant_id = $2
            and u.role = 'agent' and not ${roleAdminEffectifSql('u')}
            and u.disabled_at is null and u.last_login_at is not null and not u.invitation_en_attente`,
        [g.id, tenantId],
      )).rows;
      const qui = choisirDestinataire(g.regle, candidats.map((c) => ({
        userId: c.user_id, poids: c.poids, derniereReceptionLe: c.derniere_reception_le, entreLe: c.entre_le,
      })), aleatoire);
      let personne: { id: string; nom: string } | null = null;
      if (qui !== null) {
        await client.query(
          `update conversations set assigned_to = $3::uuid, assigned_group = null, assigned_at = now(), assigned_by = ${acteurSql('$4', '$2')}
            where id = $1 and tenant_id = $2`,
          [conv.id, tenantId, qui, auteur.acteur],
        );
        await client.query(
          `update groupe_membres set derniere_reception_le = now() where groupe_id = $1 and user_id = $2::uuid and tenant_id = $3`,
          [g.id, qui, tenantId],
        );
        if (conv.ancien !== qui) {
          await client.query(
            `insert into conversation_evenements (tenant_id, conversation_id, type, acteur_id, cible_id, groupe_id, cause)
             values ($1, $2, 'assignee', ${acteurSql('$3', '$1')}, $4::uuid, $5, $6::text)`,
            [tenantId, conv.id, auteur.acteur, qui, g.id, auteur.cause],
          );
        }
        const nom = (await client.query<{ nom: string }>(
          `select coalesce(nullif(name, ''), email) as nom from users where id = $1::uuid and tenant_id = $2`, [qui, tenantId],
        )).rows[0]?.nom ?? '';
        personne = { id: qui, nom };
      } else {
        await client.query(
          `update conversations set assigned_to = null, assigned_group = $3::uuid, assigned_at = now(), assigned_by = ${acteurSql('$4', '$2')}
            where id = $1 and tenant_id = $2`,
          [conv.id, tenantId, g.id, auteur.acteur],
        );
        if (conv.ancien !== null || conv.ancien_groupe !== g.id) {
          await client.query(
            `insert into conversation_evenements (tenant_id, conversation_id, type, acteur_id, groupe_id, cause)
             values ($1, $2, 'affectee_groupe', ${acteurSql('$3', '$1')}, $4::uuid, $5::text)`,
            [tenantId, conv.id, auteur.acteur, g.id, auteur.cause],
          );
        }
      }
      await client.query('commit');
      return { groupe: { id: g.id, nom: g.nom }, personne };
    } catch (err) {
      await client.query('rollback').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * À qui cette conversation est-elle confiée ? 🔴 `undefined` = inconnue pour ce tenant, pas `null` (connue,
   * confiée à personne) : les confondre laisserait écrire dans la conversation d'un autre espace, « personne »
   * valant « ouverte à tous ».
   */
  async getAssignee(tenantId: string, conversationId: string): Promise<string | null | undefined> {
    const res = await this.pool.query<{ assigned_to: string | null }>(
      `select assigned_to from conversations where id = $1 and tenant_id = $2`,
      [conversationId, tenantId],
    );
    if (res.rows.length === 0) return undefined;
    return res.rows[0]!.assigned_to;
  }

  /**
   * Le panneau Détail d'une conversation : qui est la personne, où en est la conversation, ce qui lui est arrivé
   * (cadrage du 2026-09-28). `null` = inconnue dans cet espace, OU invisible de cet acteur, et les deux se disent
   * pareil (404) : un agent n'apprend pas qu'une conversation existe chez un collègue.
   *
   * 🔴 LA RÈGLE EST CELLE DE `peutEcrire` (`ecritureSql`, `src/inbox/assignment.ts`) : l'encadrement, tout ce qu'il voit ;
   * un agent, parmi ce qu'il voit, les siennes, le pot commun et les conversations de ses groupes, comme avant les groupes.
   * Un identifiant d'acteur qui n'est pas un uuid (clé d'API, identité d'observation de /ops) ne part jamais en `::uuid`.
   */
  async detailConversation(tenantId: string, conversationId: string, portee: PorteeActeur): Promise<DetailConversation | null> {
    const params: unknown[] = [conversationId, tenantId];
    const concerne = ecritureSql(portee, params);
    const res = await this.pool.query<{
      id: string; wa_id: string; contact_id: string | null; nom: string | null; prenom: string | null;
      telephone: string | null; email: string | null; tags: string[] | null; desabonne: boolean | null;
      bloque: boolean | null; assigned_to: string | null; assigne_nom: string | null; resume: string | null;
      assigned_group: string | null; groupe_nom: string | null;
    }>(
      // Le contact est relu DANS l'espace et vivant : une fiche supprimée ne prête plus son identité. `name`
      // et `phone` sont des colonnes, `prenom` et `email` des clés du jsonb (champs système, `src/crm/fields.ts`).
      `select c.id, c.wa_id, ct.id as contact_id, ct.profile_name as nom, ct.fields ->> 'prenom' as prenom,
              ct.phone_e164 as telephone, ct.fields ->> 'email' as email, ct.tags,
              (ct.opt_in_status = 'opted_out') as desabonne, (ct.blocked_at is not null) as bloque,
              c.assigned_to, coalesce(nullif(u.name, ''), u.email) as assigne_nom, a.summary as resume,
              c.assigned_group, gr.nom as groupe_nom
         from conversations c
         left join contacts ct on ct.id = c.contact_id and ct.tenant_id = c.tenant_id and ct.deleted_at is null
         left join users u on u.id = c.assigned_to and u.tenant_id = c.tenant_id
         left join groupes gr on gr.id = c.assigned_group and gr.tenant_id = c.tenant_id
         left join conversation_analysis a on a.conversation_id = c.id
        where c.id = $1 and c.tenant_id = $2 and ${concerne}`,
      params,
    );
    const r = res.rows[0];
    if (!r) return null;

    const ev = await this.pool.query<{
      id: string; type: TypeEvenement; at: Date; cause: string | null;
      acteur_id: string | null; acteur_trouve: boolean; acteur_nom: string | null;
      cible_id: string | null; cible_trouvee: boolean; cible_nom: string | null;
      reassignation: boolean; groupe_id: string | null; groupe_trouve: boolean; groupe_nom: string | null;
    }>(
      // La réassignation se lit sur l'événement d'assignation qui PRÉCÈDE celui-ci dans toute la vie de la
      // conversation, pas seulement dans les 50 rendus : servie par l'index (conversation_id, at desc, id desc).
      // L'identité départage deux événements de la même seconde dans leur ordre d'écriture.
      // 🔴 Les noms ne se lisent que DANS l'espace (`u.tenant_id = e.tenant_id`, relecture du 2026-09-29) : les
      // écritures le garantissent (`acteurSql`), mais l'amorçage de 0192 a recopié `assigned_by` et `signalee_par`
      // sans ce filtre. Un identifiant d'un autre espace n'y prête donc jamais son nom.
      `select e.id::text as id, e.type, e.at, e.cause,
              e.acteur_id, (ua.id is not null) as acteur_trouve, coalesce(nullif(ua.name, ''), ua.email) as acteur_nom,
              e.cible_id, (uc.id is not null) as cible_trouvee, coalesce(nullif(uc.name, ''), uc.email) as cible_nom,
              e.groupe_id, (ge.id is not null) as groupe_trouve, ge.nom as groupe_nom,
              (e.type = 'assignee' and coalesce((
                 select p.type = 'assignee'
                   from conversation_evenements p
                  where p.conversation_id = e.conversation_id and p.tenant_id = $2
                    and p.type in ('assignee', 'desassignee')
                    and (p.at, p.id) < (e.at, e.id)
                  order by p.at desc, p.id desc
                  limit 1), false)) as reassignation
         from conversation_evenements e
         left join users ua on ua.id = e.acteur_id and ua.tenant_id = e.tenant_id
         left join users uc on uc.id = e.cible_id and uc.tenant_id = e.tenant_id
         left join groupes ge on ge.id = e.groupe_id and ge.tenant_id = e.tenant_id
        where e.conversation_id = $1 and e.tenant_id = $2
        order by e.at desc, e.id desc
        limit $3`,
      [conversationId, tenantId, HISTORIQUE_MAX],
    );

    const historique: EvenementConversation[] = ev.rows.map((e) => {
      const assignation = e.type === 'assignee' || e.type === 'desassignee';
      /**
       * Un acteur nul SANS cause est un collaborateur supprimé depuis (`on delete set null`) : un changement
       * automatique porte toujours sa cause, et une identité qui n'est pas un collaborateur (clé d'API, session sans
       * compte) aussi, depuis le 2026-09-29 (`colonnesAuteur`). Un identifiant qu'on ne retrouve pas DANS l'espace ne
       * se nomme pas non plus. La cible n'a de sens que pour une assignation, où elle est toujours écrite : nulle ou
       * introuvable, c'est elle aussi un collaborateur parti.
       */
      const acteurVu: QuiEvenement = e.acteur_id !== null
        ? (e.acteur_trouve ? { nom: e.acteur_nom ?? '' } : { ancien: true })
        : e.cause === null ? { ancien: true } : null;
      // Une désassignation d'un GROUPE (0335) n'a pas de personne pour cible : le groupe la dit, pas « ancien collaborateur ».
      const cibleVue: QuiEvenement = !assignation ? null
        : e.cible_id === null && e.groupe_id !== null ? null
          : e.cible_id !== null && e.cible_trouvee ? { nom: e.cible_nom ?? '' } : { ancien: true };
      return {
        id: e.id, type: e.type, at: e.at.toISOString(), acteur: acteurVu, cible: cibleVue,
        cause: e.cause, reassignation: e.reassignation === true,
        // Le groupe : nommé s'il existe encore ; supprimé depuis (`on delete set null`) pour l'envoi à un groupe.
        groupe: e.groupe_id !== null
          ? (e.groupe_trouve ? { nom: e.groupe_nom ?? '' } : { supprime: true })
          : e.type === 'affectee_groupe' ? { supprime: true } : null,
        // Une assignation que le collaborateur se fait à lui-même : l'écran dit « Prise en charge ».
        prise: e.type === 'assignee' && e.acteur_id !== null && e.acteur_id === e.cible_id,
      };
    });

    return {
      conversationId: r.id,
      identite: {
        contactId: r.contact_id,
        waId: r.wa_id,
        nom: r.nom,
        prenom: r.prenom,
        telephone: r.telephone,
        email: r.email,
        tags: Array.isArray(r.tags) ? r.tags : [],
        desabonne: r.desabonne === true,
        bloque: r.bloque === true,
      },
      resume: r.resume,
      assignation: r.assigned_to !== null ? { userId: r.assigned_to, nom: r.assigne_nom ?? '' } : null,
      groupe: r.assigned_group !== null ? { id: r.assigned_group, nom: r.groupe_nom ?? '' } : null,
      historique,
    };
  }

  /**
   * Marque un fil comme lu (un opérateur vient de l'ouvrir). Scopé au tenant : un id de conversation d'un autre
   * espace ne marque rien. Idempotent.
   */
  async markConversationRead(tenantId: string, conversationId: string): Promise<void> {
    await this.pool.query(
      `update conversations set last_read_at = now() where id = $1 and tenant_id = $2`,
      [conversationId, tenantId],
    );
  }

  /**
   * Ce que l'e-mail « une conversation attend votre équipe » lit (lot 7, livraison B) : la conversation, le nom de profil
   * du contact, et son dernier message WhatsApp, ou écrit dans le chat du site. Scopé à l'espace, la fiche jointe dans le même espace. `null` si la
   * conversation n'existe pas dans cet espace.
   */
  async contexteDuPassage(tenantId: string, waId: string): Promise<{
    conversationId: string; nom: string | null; waId: string; dernierEntrantLe: Date | null;
  } | null> {
    const res = await this.pool.query<{ id: string; wa_id: string; profile_name: string | null; dernier_in: Date | null }>(
      `select c.id, c.wa_id, ct.profile_name,
              (select max(m.created_at) from conversation_messages m
                where m.conversation_id = c.id and m.direction = 'in' and m.channel in ('whatsapp', 'site')) as dernier_in
         from conversations c
         left join contacts ct on ct.id = c.contact_id and ct.tenant_id = c.tenant_id
        where c.tenant_id = $1 and c.wa_id = $2`,
      [tenantId, waId],
    );
    const r = res.rows[0];
    if (!r) return null;
    return { conversationId: r.id, nom: r.profile_name, waId: r.wa_id, dernierEntrantLe: r.dernier_in };
  }

  /**
   * Contexte pour répondre : wa_id et état de la fenêtre de service 24 h, ouverte si le dernier message entrant
   * WhatsApp a moins de 24 h (hors fenêtre, Meta refuse le texte libre en 131047). null si conversation absente
   * ou d'un autre tenant. `channel = 'whatsapp'` est indispensable : le fil mêle RCS et WhatsApp, et une
   * réponse RCS n'ouvre pas la fenêtre de Meta. Le chat du site n'en a pas : elle s'y lit toujours ouverte.
   */
  async getConversationContext(
    conversationId: string,
    tenantId: string,
  ): Promise<{ waId: string; lastInboundAt: string | null; windowOpen: boolean; langueContact?: string | null } | null> {
    const res = await this.pool.query<{ wa_id: string; last_in: Date | null; langue_detectee: string | null }>(
      // `contacts.langue_detectee` est nommée ici : sa migration doit passer avant le code, sinon ce `select`
      // rend `42703` et toutes les routes de l'inbox qui lisent un contexte tombent.
      `select c.wa_id, ct.langue_detectee,
              max(m.created_at) filter (where m.direction = 'in' and m.channel = 'whatsapp') as last_in
       from conversations c
       left join contacts ct on ct.id = c.contact_id
       left join conversation_messages m on m.conversation_id = c.id
       where c.id = $1 and c.tenant_id = $2
       group by c.wa_id, ct.langue_detectee`,
      [conversationId, tenantId],
    );
    const r = res.rows[0];
    if (!r) return null;
    const lastIn = r.last_in;
    const windowOpen = estAdresseDeVisiteur(r.wa_id) || (!!lastIn && Date.now() - lastIn.getTime() < FENETRE_SERVICE_MS);
    /**
     * `langueContact` : la langue apprise du contact, `null` tant qu'on n'a rien appris. `null` n'est pas
     * « français » : le bouton de traduction sortante nommerait sinon une mauvaise cible.
     */
    return { waId: r.wa_id, lastInboundAt: lastIn ? lastIn.toISOString() : null, windowOpen, langueContact: r.langue_detectee };
  }

  /**
   * Fenêtre de service 24 h pour un lot de wa_id (cible node de /v1/sends), même règle que
   * `getConversationContext`, en une requête. Un wa_id sans entrant est absent de la map : l'appelant le
   * traite comme fermé. Un visiteur du site y est toujours ouvert.
   */
  async getWindowOpenByWaIds(tenantId: string, waIds: string[]): Promise<Map<string, boolean>> {
    const out = new Map<string, boolean>(waIds.filter(estAdresseDeVisiteur).map((w) => [w, true]));
    if (out.size === waIds.length) return out;
    const res = await this.pool.query<{ wa_id: string; last_in: Date | null }>(
      `select c.wa_id, max(m.created_at) filter (where m.direction = 'in' and m.channel = 'whatsapp') as last_in
       from conversations c
       left join conversation_messages m on m.conversation_id = c.id
       where c.tenant_id = $1 and c.wa_id = any($2::text[])
       group by c.wa_id`,
      [tenantId, waIds],
    );
    for (const r of res.rows) {
      if (!r.last_in) continue; // aucun inbound -> fenêtre jamais ouverte, on laisse absent
      out.set(r.wa_id, Date.now() - r.last_in.getTime() < FENETRE_SERVICE_MS);
    }
    return out;
  }

  /**
   * Les messages d'un fil, ou seulement ceux d'après un point donné : le fil ouvert se rafraîchit toutes les
   * 4 s, et retélécharger 500 messages à chaque tour serait du gaspillage.
   *
   * Le point de reprise est le couple `(created_at, id)`, jamais l'identifiant seul : deux messages peuvent
   * porter le même horodatage. L'`order by` porte les deux colonnes pour que comparaison et tri parlent de la
   * même chose ; le tri doit être déterministe, l'ordre d'affichage de deux messages simultanés est indifférent.
   */
  async getMessages(conversationId: string, apres?: { at: string; id: string }): Promise<ConversationMessage[]> {
    const res = await this.pool.query<LigneMessage>(
      `${SELECT_MESSAGES_SQL}
       where m.conversation_id = $1
         and ($2::timestamptz is null or (m.created_at, m.id) > ($2::timestamptz, $3::uuid))
       order by m.created_at, m.id limit 500`,
      [conversationId, apres?.at ?? null, apres?.id ?? null],
    );
    const emails = await lireEmailsDuFil(this.pool, conversationId, 500, { apres });
    return melerParCurseur(res.rows.map(messageDeLigne), emails).slice(0, 500);
  }

  /**
   * Les `n` messages les plus RÉCENTS d'un fil, rendus dans l'ordre de `getMessages` : `(created_at, id)`
   * croissant. Lus à rebours en SQL, puis retournés : `getMessages` lit le DÉBUT du fil, et un fil long y perdait
   * sa fin (le serveur MCP résumait le passé en croyant lire le présent, 2026-10-03). Le tri à rebours porte les
   * deux mêmes colonnes, donc deux messages simultanés tombent du même côté de la coupe que dans `getMessages`.
   * ⚠️ Aucune garde d'espace ici, comme `getMessages` : l'appelant l'a posée avant (`getConversationContext`).
   * `avecRepris` : mêlés aux messages repris de WhatsApp et aux e-mails. Seule la lecture par l'équipe ou son Claude le demande : la carte
   * HubSpot ne les montre pas (décision du 2026-12-22).
   */
  async getDerniersMessages(
    conversationId: string, n: number, avant?: { at: string; id: string }, o?: { avecRepris: true },
  ): Promise<ConversationMessage[]> {
    if (o?.avecRepris) {
      const [ici, repris, emails] = await Promise.all([
        this.getDerniersMessages(conversationId, n, avant), this.getDerniersRepris(conversationId, n, avant), lireEmailsDuFil(this.pool, conversationId, n, { avant }),
      ]);
      return melerParCurseur(melerParCurseur(ici, repris), emails).slice(-n);
    }
    // `avant` (lot 13) : les `n` derniers messages ANTÉRIEURS à ce point, pour remonter un fil long page par page. La
    // comparaison de tuple suit exactement le tri, même à horodatage égal.
    const res = await this.pool.query<LigneMessage>(
      `${SELECT_MESSAGES_SQL}
       where m.conversation_id = $1
         ${avant ? 'and (m.created_at, m.id) < ($3::timestamptz, $4::uuid)' : ''}
       order by m.created_at desc, m.id desc limit $2`,
      avant ? [conversationId, n, avant.at, avant.id] : [conversationId, n],
    );
    return res.rows.reverse().map(messageDeLigne);
  }

  /**
   * LES MESSAGES ENTRANTS D'UN ESPACE ÉCRITS DEPUIS UN INSTANT, du plus ancien au plus récent, avec leur fil, et l'heure de la
   * base (`wait_for_messages`). Deux index déjà là : `conversations` par (espace, dernier message), puis les messages par
   * (conversation, date).
   * 🔴 `c.tenant_id = $1` est le contrôle d'isolation : `conversation_messages` ne porte pas d'espace, un fil d'un autre
   * espace ne sort jamais d'ici, même nommé par `conversationId`.
   * 🔴 La borne des CONVERSATIONS recule d'une minute sur celle des messages : chaque message reçu écrit d'abord son fil
   * (`upsertConversationByWaId`), puis sa ligne dans une seconde requête. Sans cette marge, un fil écrit juste avant la
   * borne et dont le message suit serait élagué, et le message perdu sans erreur.
   * Un contact bloqué n'y est pas, comme dans la liste. `aTraiter` : le prédicat de « À traiter », lu maintenant.
   * `dejaRendus` : les messages déjà rendus à l'appelant, relus malgré ces deux filtres (voir `garde`).
   * `apres` nul : à partir de maintenant, donc rien, sauf l'heure de la base, d'où part la première attente.
   */
  async entrantsDepuis(
    tenantId: string,
    o: { apres: string | null; limite: number; dejaRendus?: readonly string[]; conversationId?: string; aTraiter?: boolean },
  ): Promise<{ maintenant: string; messages: EntrantDuFil[] }> {
    const params: unknown[] = [tenantId, o.apres, Math.min(Math.max(Math.trunc(o.limite), 1), 500), [...(o.dejaRendus ?? [])]];
    const filtres: string[] = [];
    if (o.conversationId !== undefined) {
      params.push(o.conversationId);
      filtres.push(`c.id = $${params.length}::uuid`);
    }
    // 🔴 Un message DÉJÀ rendu ($4, le début de son identifiant) est relu même quand un filtre l'écarte désormais (son fil
    // n'est plus « à traiter » parce que l'IA y a répondu, son contact vient d'être bloqué) : l'appelant le garde dans son
    // repère, sinon il le rendrait une seconde fois dès que le filtre le reprend.
    const garde = `(left(replace(m.id::text, '-', ''), 12) = any($4::text[])
                   or (ct.blocked_at is null${o.aTraiter === true ? ` and ${A_TRAITER_SQL}` : ''}))`;
    const instant = (colonne: string): string => `to_char(${colonne} at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
    const res = await this.pool.query<LigneEntrant>(
      // Une ligne au moins, celle de l'horloge : une lecture vide rend quand même l'heure de la base.
      `with h as (select now() as t)
       select ${instant('h.t')} as maintenant, x.*
         from h left join lateral (
           select m.id, m.meta_message_id, m.type, m.body, m.button_payload, m.created_at, m.channel,
                  ${instant('m.created_at')} as curseur,
                  c.id as conversation_id, c.wa_id, c.contact_id, c.control_owner, ct.profile_name
             from conversations c
             join conversation_messages m on m.conversation_id = c.id
             left join contacts ct on ct.id = c.contact_id
            where c.tenant_id = $1
              and c.last_message_at >= coalesce($2::timestamptz, h.t) - interval '${MARGE_DU_FIL_S} seconds'
              and m.direction = 'in'
              and m.created_at >= coalesce($2::timestamptz, h.t)
              and ${garde}
              ${filtres.map((f) => `and ${f}`).join(' ')}
            order by m.created_at, m.id
            limit $3
         ) x on true
        order by x.created_at, x.id`,
      params,
    );
    return {
      maintenant: res.rows[0]!.maintenant,
      messages: res.rows.filter((r): r is LigneEntrant & { id: string } => r.id !== null).map((r) => ({
        id: r.id,
        metaMessageId: r.meta_message_id,
        type: r.type,
        body: r.body,
        buttonPayload: r.button_payload,
        createdAt: r.created_at!.toISOString(),
        curseur: r.curseur!,
        channel: canalLu(r.channel),
        conversationId: r.conversation_id!,
        waId: r.wa_id!,
        contactId: r.contact_id,
        profileName: r.profile_name,
        controlOwner: r.control_owner!,
      })),
    };
  }

  /** Les `n` derniers messages repris de WhatsApp dans ce fil, du plus ancien au plus récent (mêmes règles que `getDerniersMessages`). */
  async getDerniersRepris(conversationId: string, n: number, avant?: { at: string; id: string }): Promise<ConversationMessage[]> {
    const res = await this.pool.query<{ id: string; meta_message_id: string; direction: 'in' | 'out'; type: string; body: string; envoye_le: Date; curseur: string }>(
      `select r.id, r.meta_message_id, r.direction, r.type, r.body, r.envoye_le,
              to_char(r.envoye_le at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as curseur
         from messages_repris r
        where r.conversation_id = $1 and ($3::timestamptz is null or (r.envoye_le, r.id) < ($3::timestamptz, $4::uuid))
        order by r.envoye_le desc, r.id desc limit $2`,
      [conversationId, n, avant?.at ?? null, avant?.id ?? null],
    );
    return res.rows.reverse().map((r) => ({
      id: r.id, direction: r.direction, type: r.type, body: r.body, buttonPayload: null, createdAt: r.envoye_le.toISOString(),
      curseur: r.curseur, metaMessageId: r.meta_message_id, channel: 'whatsapp', repris: true,
    }));
  }

  /**
   * Le message à transcrire, relu dans son espace. 🔴 La jointure sur `conversations` est le contrôle
   * d'isolation : `conversation_messages` ne porte pas de `tenant_id`, et un identifiant deviné donnerait accès
   * au vocal d'un autre client (la RLS est contournée).
   */
  async lireMessagePourTranscription(tenantId: string, messageId: string, conversationId?: string): Promise<{ id: string; mediaId: string | null; mediaMime: string | null; mediaNom: string | null; mediaExpire: boolean; transcription: string | null; transcriptionLangue: string | null; traduction: string | null; traductionLangue: string | null } | null> {
    // `conversationId`, quand il est fourni, empêche l'URL de viser une autre conversation du même espace.
    const res = await this.pool.query<{ id: string; media_id: string | null; media_mime: string | null; media_nom: string | null; media_expire: boolean; transcription: string | null; transcription_langue: string | null; traduction: string | null; traduction_langue: string | null }>(
      // Les colonnes de langue et de traduction évitent de repayer (vocal déjà dans la langue du lecteur,
      // traduction déjà rangée). `media_expire` : le même fragment que l'écran, pour ne pas appeler Meta en vain.
      `select m.id, m.media_id, m.media_mime, m.media_nom, ${MEDIA_EXPIRE_SQL} as media_expire,
              m.transcription, m.transcription_langue,
              m.traduction, m.traduction_langue
         from conversation_messages m
         join conversations c on c.id = m.conversation_id
        where m.id = $1 and c.tenant_id = $2
          and ($3::uuid is null or m.conversation_id = $3::uuid)`,
      [messageId, tenantId, conversationId ?? null],
    );
    const r = res.rows[0];
    return r ? {
      id: r.id, mediaId: r.media_id, mediaMime: r.media_mime, mediaNom: r.media_nom, mediaExpire: r.media_expire === true,
      transcription: r.transcription,
      transcriptionLangue: r.transcription_langue, traduction: r.traduction, traductionLangue: r.traduction_langue,
    } : null;
  }

  /**
   * Écrit la transcription, son modèle et la langue détectée, sous la même garde d'espace que la lecture. La
   * langue évite de payer une traduction inutile et une détection de plus. `langue` en dernière position avec
   * un défaut : un câblage qui l'oublie compile quand même.
   */
  async ecrireTranscription(tenantId: string, messageId: string, texte: string, modele: string, langue: string | null = null): Promise<boolean> {
    // Seulement sur un message pas encore transcrit (J4 de la relecture de C) : deux opérateurs qui cliquent ensemble ne
    // s'écrasent pas, et seul celui dont l'écriture prend est débité. `true` : celle-ci a pris.
    const res = await this.pool.query(
      `update conversation_messages m
          set transcription = $3, transcription_modele = $4, transcription_langue = $5
         from conversations c
        where m.id = $1 and c.id = m.conversation_id and c.tenant_id = $2 and m.transcription is null`,
      [messageId, tenantId, texte, modele, langue],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /**
   * Le texte relevé sur une image reçue (`src/application/capture.ts`), rangé comme une transcription : la mémoire de
   * l'agent le lit à sa place. Par l'identifiant WhatsApp du message, seul connu à la réception ; mêmes gardes.
   */
  async ecrireLectureImage(tenantId: string, metaMessageId: string, texte: string, modele: string): Promise<boolean> {
    const res = await this.pool.query(
      `update conversation_messages m
          set transcription = $3, transcription_modele = $4
         from conversations c
        where m.meta_message_id = $1 and m.type = 'image' and c.id = m.conversation_id and c.tenant_id = $2 and m.transcription is null`,
      [metaMessageId, tenantId, texte, modele],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /**
   * Les messages échangés avec un contact depuis un instant donné, pour la mémoire d'un agent IA. Lue ici plutôt
   * que reçue : `recordInbound` tourne toujours avant `advance`, le fil est donc à jour, et passer le texte
   * changerait la signature du chemin le plus chaud.
   *
   * 🔴 `tenant_id` est dans le `where` : cette lecture part dans le contexte d'un modèle, un fil du mauvais
   * client serait recopié chez le fournisseur. Bornée dans le temps (le tour passe trente jours, `MEMOIRE_JOURS`) et
   * en nombre (le contexte se paie à chaque tour) ; les plus récents, rendus dans l'ordre chronologique. `at` : l'instant
   * du message, qui dit au tour ce qui précède l'ouverture de sa session (l'annonce d'IA ne compte que la session).
   * `type` et `templateName` (B10, livraison 9f) : un modèle envoyé n'a ici que son libellé d'aperçu, que la mémoire
   * de l'agent remplace (`entreeDeMemoire`, `src/agent/memoire.ts`).
   */
  async messagesDepuis(
    tenantId: string, waId: string, depuis: string, limite: number,
  ): Promise<Array<{
    direction: 'in' | 'out'; body: string; at: string; type: string | null; templateName: string | null; transcription: string | null;
    modele: ContenuDuModele | null; metaMessageId: string | null; buttonPayload: string | null;
  }>> {
    const res = await this.pool.query<{
      direction: 'in' | 'out'; body: string | null; created_at: Date; type: string | null; template_name: string | null;
      transcription: string | null; modele: ContenuDuModele | null; meta_message_id: string | null; button_payload: string | null;
    }>(
      // `transcription` : ce qu'un vocal a dit, que la mémoire de l'agent lit à la place de `[audio]` (`entreeDeMemoire`).
      // `meta_message_id` et `button_payload` : quel message une correction ou une suppression vise (`memoireDuFil`).
      `select direction, body, created_at, type, template_name, transcription, modele, meta_message_id, button_payload from (
         select m.direction, m.body, m.created_at, m.type, m.template_name, m.transcription, m.meta_message_id, m.button_payload,
                case when m.type = 'template' then m.contenu end as modele
           from conversation_messages m
           join conversations c on c.id = m.conversation_id
          where c.tenant_id = $1 and c.wa_id = $2 and m.created_at >= $3::timestamptz
            and m.body is not null and m.body <> ''
          order by m.created_at desc
          limit $4::int
       ) recents order by created_at`,
      [tenantId, waId, depuis, Math.max(1, Math.floor(limite))],
    );
    return res.rows.map((r) => ({
      direction: r.direction, body: r.body ?? '', at: r.created_at.toISOString(),
      type: r.type, templateName: r.template_name, transcription: r.transcription, modele: r.modele,
      metaMessageId: r.meta_message_id, buttonPayload: r.button_payload,
    }));
  }

  /**
   * Les vocaux REÇUS d'un contact, encore sans transcription, depuis `depuis` : les plus récents d'abord, `limite` au
   * plus. Ce que la passe d'avant un tour d'agent transcrit (`transcrireVocauxPourAgent`, `src/agent/vocaux.ts`).
   * 🔴 `tenant_id` dans le `where`, comme `messagesDepuis` : la transcription d'un autre client partirait chez le
   * fournisseur et dans le contexte de cet agent. Un vocal : un média audio (`media_mime`), ou le type `audio`.
 * 🔴 `transcription is null`, comme la garde de `ecrireTranscription` : une transcription VIDE (un vocal muet) est faite,
 * et la tenir pour « à refaire » la repayait à chaque tour (relecture du 2026-12-10).
   */
  async vocauxSansTranscription(tenantId: string, waId: string, depuis: string, limite: number): Promise<string[]> {
    const res = await this.pool.query<{ id: string }>(
      `select m.id
         from conversation_messages m
         join conversations c on c.id = m.conversation_id
        where c.tenant_id = $1 and c.wa_id = $2 and m.created_at >= $3::timestamptz
          and m.direction = 'in' and m.media_id is not null
          and m.transcription is null
          and (m.type = 'audio' or m.media_mime like 'audio/%')
        order by m.created_at desc
        limit $4::int`,
      [tenantId, waId, depuis, Math.max(1, Math.floor(limite))],
    );
    return res.rows.map((r) => r.id);
  }

  /**
   * Le nombre de messages d'une conversation et l'identifiant du plus récent, ou `null` si elle n'est pas de cet espace.
   * Lus par l'effacement au oui (B10, livraison 2b) : le récapitulatif dit combien partent, et le clic comme une reprise
   * refusent si l'un ou l'autre a changé depuis (le même nombre peut être fait d'autres messages). L'ordre est celui du
   * fil (`created_at`, puis `id`), servi par `conversation_messages_conv_idx`.
   */
  async etatDesMessages(tenantId: string, conversationId: string): Promise<{ nombre: number; dernier: string | null } | null> {
    const res = await this.pool.query<{ n: string; dernier: string | null }>(
      `select (select count(*) from conversation_messages m where m.conversation_id = c.id)
                + (select count(*) from messages_repris r where r.conversation_id = c.id)
                + (select count(*) from conversation_emails e where e.conversation_id = c.id) as n,
              (select m.id from conversation_messages m where m.conversation_id = c.id
                order by m.created_at desc, m.id desc limit 1) as dernier
         from conversations c
        where c.id = $1 and c.tenant_id = $2`,
      [conversationId, tenantId],
    );
    const ligne = res.rows[0];
    return ligne === undefined ? null : { nombre: Number(ligne.n), dernier: ligne.dernier };
  }

  /**
   * Efface le contenu d'une conversation : ses messages et l'aperçu. Rend le nombre de messages effacés, ou
   * `null` si la conversation n'est pas de cet espace.
   *
   * 🔴 Irréversible, et ferme la fenêtre de service : sans message entrant, plus personne ne peut répondre
   * librement à ce contact (l'écran le dit avant). La conversation est gardée (affectation, détenteur, analyse),
   * et `last_message_at` n'est pas remis à zéro, sinon elle disparaîtrait du classement.
   */
  async effacerMessages(tenantId: string, conversationId: string): Promise<number | null> {
    // L'appartenance est vérifiée dans la suppression, pas avant : un seul énoncé, pas de fenêtre de course.
    // Les messages repris de l'historique WhatsApp (0365) partent avec, dans la même instruction, et comptent. Ce qu'un visiteur du
    // site a joint aussi : marqué comme par la purge, illisible tout de suite, l'objet part au balayage (`PgDocumentsContact`).
    const res = await this.pool.query<{ n: number }>(
      `with cible as (select id from conversations where id = $1 and tenant_id = $2),
            recus as (delete from conversation_messages m using cible where m.conversation_id = cible.id returning m.media_id),
            pieces as (update documents_contact d set wa_id = null, nom = null, a_effacer_le = now() from recus
                        where d.tenant_id = $2 and recus.media_id = 'site:' || d.code),
            repris as (delete from messages_repris r using cible where r.conversation_id = cible.id returning 1),
            emails as (delete from conversation_emails e using cible where e.conversation_id = cible.id returning e.pieces),
            jointes as (update documents_contact d set wa_id = null, nom = null, a_effacer_le = now()
                         from emails cross join lateral jsonb_array_elements(emails.pieces) p
                        where d.tenant_id = $2 and p->>'media' = 'site:' || d.code)
       select ((select count(*) from recus) + (select count(*) from repris) + (select count(*) from emails))::int as n`,
      [conversationId, tenantId],
    );
    // Un compte à 0 ne dit pas si la conversation existe : une lecture scopée tranche, pour rendre 404.
    const existe = await this.pool.query<{ wa_id: string }>(
      'select wa_id from conversations where id = $1 and tenant_id = $2',
      [conversationId, tenantId],
    );
    if (existe.rowCount === 0) return null;
    // Un visiteur du site : la page où il était part aussi (0388, que rien ne nomme pour un numéro).
    await this.pool.query(
      `update conversations set last_preview = null, email_a_traiter_le = null${estAdresseDeVisiteur(existe.rows[0]!.wa_id) ? ', visiteur_page = null' : ''} where id = $1 and tenant_id = $2`,
      [conversationId, tenantId],
    );
    return res.rows[0]?.n ?? 0;
  }

  /**
   * Le texte d'un message entrant, par son identifiant Meta, dans cet espace. Lu par la réponse « à côté » :
   * c'est ce message qu'elle transmet, pas la dernière saisie du contact.
   */
  async corpsDuMessage(tenantId: string, messageId: string): Promise<string | null> {
    const res = await this.pool.query<{ body: string | null }>(
      `select m.body
         from conversation_messages m
         join conversations c on c.id = m.conversation_id
        where c.tenant_id = $1 and m.meta_message_id = $2 and m.direction = 'in'`,
      [tenantId, messageId],
    );
    return res.rows[0]?.body ?? null;
  }

  /**
   * L'identifiant du dernier message de l'agent de Meta dans cette conversation (son écho, `type = 'mba'`), ou
   * `null`. Lu par `attendreFinDuTour` : un identifiant qui change dit que l'agent a parlé, sans comparer
   * l'horloge de ce serveur à celle de la base.
   */
  async dernierMessageDeLAgent(tenantId: string, waId: string): Promise<string | null> {
    const res = await this.pool.query<{ id: string }>(
      `select m.id
         from conversation_messages m
         join conversations c on c.id = m.conversation_id
        where c.tenant_id = $1 and c.wa_id = $2 and m.direction = 'out' and m.type = 'mba'
        order by m.created_at desc, m.id desc
        limit 1`,
      [tenantId, waId],
    );
    return res.rows[0]?.id ?? null;
  }

  /**
   * L'empreinte du fil, relue avant et après l'attente de fin de tour d'un outil de l'agent de Meta : le
   * détenteur, la date de son dernier changement et notre dernier envoi (écho de l'agent exclu). Le détenteur
   * seul ne suffit pas : un parcours lancé pendant l'attente réécrit `app_workflow`, valeur identique, mais il
   * envoie. Servie par `conversation_messages_origin_idx`. `null` = aucune conversation.
   */
  async empreinteDuFil(tenantId: string, waId: string): Promise<EmpreinteDuFil | null> {
    const res = await this.pool.query<{ control_owner: string | null; control_changed_at: Date | null; dernier_envoi: string | null }>(
      `select c.control_owner, c.control_changed_at,
              (select m.id
                 from conversation_messages m
                where m.conversation_id = c.id and m.direction = 'out' and m.type is distinct from 'mba'
                order by m.created_at desc, m.id desc
                limit 1) as dernier_envoi
         from conversations c
        where c.tenant_id = $1 and c.wa_id = $2`,
      [tenantId, waId],
    );
    const r = res.rows[0];
    return r
      ? { detenteur: r.control_owner, changeLe: r.control_changed_at ? r.control_changed_at.toISOString() : null, dernierEnvoi: r.dernier_envoi }
      : null;
  }

  /**
   * L'identifiant du dernier message reçu du client, ou `null` : il entre dans la clé d'anti-rejeu des outils
   * de l'agent de Meta. Une réaction n'est pas une demande, ni un message modifié, supprimé ou un changement de numéro
   * (`estUneParole`) : arrivé pendant un tour d'agent, il le ferait parler une seconde fois. Servie par `conversation_messages_conv_idx`.
   */
  async dernierMessageDuClient(tenantId: string, waId: string): Promise<string | null> {
    return (await this.dernierRecuDuClient(tenantId, waId))?.id ?? null;
  }

  /**
   * Le même message, en entier : ce que le tour d'un agent IA compare à sa fin (`src/agent/relais.ts`). Avec son texte corrigé, et l'heure de
   * la dernière correction reçue depuis : le tour l'a lue, elle ne revient pas comme non traitée (`nonLusApresLaReponse`).
   */
  async dernierRecuDuClient(tenantId: string, waId: string): Promise<DernierRecu | null> {
    const res = await this.pool.query<{ id: string; meta_message_id: string | null; body: string | null; created_at: Date }>(
      `select d.id, d.meta_message_id,
              coalesce((select e.body from conversation_messages e where e.conversation_id = d.conversation_id and e.direction = 'in' and e.type = 'edit'
                          and e.button_payload = d.meta_message_id and e.created_at > d.created_at order by e.created_at desc limit 1), d.body) as body,
              greatest(d.created_at, (select max(e.created_at) from conversation_messages e where e.conversation_id = d.conversation_id
                          and e.direction = 'in' and e.type = 'edit' and e.created_at > d.created_at)) as created_at
         from (select m.id, m.conversation_id, m.meta_message_id, m.body, m.created_at
                 from conversation_messages m
                 join conversations c on c.id = m.conversation_id
                where c.tenant_id = $1 and c.wa_id = $2 and m.direction = 'in' and coalesce(m.type, '') not in ('reaction', 'edit', 'revoke', 'system')
                order by m.created_at desc, m.id desc
                limit 1) d`,
      [tenantId, waId],
    );
    const r = res.rows[0];
    return r ? { id: r.id, metaId: r.meta_message_id, texte: r.body, le: r.created_at.toISOString() } : null;
  }

  /**
   * La dernière saisie du contact : le dernier message qu'il a écrit, tous canaux confondus, pour transmettre au
   * système d'un client ce que la personne vient d'écrire sans le faire recopier par le modèle. Lue à la
   * demande plutôt que dénormalisée (pas d'écriture de plus sur le chemin chaud). Surtout pas `last_preview`,
   * écrit dans les deux sens : il porte parfois notre propre message. Corps non vide : un appui de bouton n'a
   * pas de texte.
   */
  async derniereSaisieDuContact(tenantId: string, waId: string): Promise<string | null> {
    const res = await this.pool.query<{ body: string }>(
      `select m.body
         from conversation_messages m
         join conversations c on c.id = m.conversation_id
        where c.tenant_id = $1 and c.wa_id = $2 and m.direction = 'in'
          and m.body is not null and m.body <> '' and m.type is distinct from 'revoke'
        order by m.created_at desc, m.id desc
        limit 1`,
      [tenantId, waId],
    );
    return res.rows[0]?.body ?? null;
  }

  /**
   * Le message du contact qui attend encore une réponse : le dernier message de la conversation s'il vient de lui
   * (texte non vide), sinon `null` (le dernier est le nôtre, celui d'un scénario, d'un opérateur ou de l'agent de
   * Meta, ou rien). Lu par le bloc « Envoyer au MBA » : un message auquel le scénario a déjà répondu ne se transmet
   * pas à l'agent (mesuré le 2026-11-12 sur MUTAC : Meta met alors l'événement en échec, et l'agent attend de toute
   * façon la question suivante, qui lui arrive directement). Une réaction n'est pas un message.
   */
  async saisieSansReponse(tenantId: string, waId: string): Promise<string | null> {
    const res = await this.pool.query<{ direction: string; body: string | null }>(
      // Un message supprimé n'attend pas de réponse : son libellé ne part pas à l'agent de Meta.
      `select m.direction, case when m.type is distinct from 'revoke' then m.body end as body
         from conversation_messages m
         join conversations c on c.id = m.conversation_id
        where c.tenant_id = $1 and c.wa_id = $2 and m.type is distinct from 'reaction'
        order by m.created_at desc, m.id desc
        limit 1`,
      [tenantId, waId],
    );
    const dernier = res.rows[0];
    return dernier && dernier.direction === 'in' && dernier.body ? dernier.body : null;
  }

  /**
   * La date du dernier message REÇU du contact, tous canaux, ou `null` s'il n'a jamais écrit : le champ système
   * « dernier message reçu » du bloc Condition (RC5), lu seulement quand un bloc le teste. Une réaction n'en est pas
   * un, comme pour `dernierMessageDuClient` : un pouce levé ne dit pas que le contact est revenu.
   */
  async dateDernierMessageRecu(tenantId: string, waId: string): Promise<Date | null> {
    const res = await this.pool.query<{ created_at: Date }>(
      `select m.created_at
         from conversation_messages m
         join conversations c on c.id = m.conversation_id
        where c.tenant_id = $1 and c.wa_id = $2 and m.direction = 'in' and m.type is distinct from 'reaction'
        order by m.created_at desc, m.id desc
        limit 1`,
      [tenantId, waId],
    );
    return res.rows[0]?.created_at ?? null;
  }

  /**
   * Les statuts que porte la conversation de ce contact, ceux que la liste de l'Inbox affiche (`STATUT_SQL`), ou `null`
   * s'il n'a aucune conversation : le champ système « Statut de la conversation » du bloc Condition, lu seulement quand
   * un bloc ou le filtre d'une automation le teste.
   */
  async statutsDeLaConversation(tenantId: string, waId: string): Promise<StatutConversation[] | null> {
    const res = await this.pool.query<Record<StatutConversation, boolean>>(
      `select ${STATUTS_CONVERSATION.map((s) => `${STATUT_SQL[s]} as ${s}`).join(', ')}
         from conversations c
        where c.tenant_id = $1 and c.wa_id = $2`,
      [tenantId, waId],
    );
    const ligne = res.rows[0];
    return ligne ? STATUTS_CONVERSATION.filter((s) => ligne[s] === true) : null;
  }

  /**
   * Journalise une réponse sortante (texte libre ou template). Pour un template, `templateCategory` et
   * `templateName` alimentent les stats. `senderUserId` = auteur, pastille dans l'inbox (null pour les réponses
   * auto). `channel` : c'est la bulle qui porte le tuyau, absent -> WhatsApp.
   */
  async recordOutbound(
    conversationId: string,
    body: string,
    messageId: string | null,
    /**
     * Obligatoire, et avant les paramètres à défaut pour que le compilateur trouve les appelants. Déduite de
     * `senderUserId`, elle marquait « scénario » chaque réponse d'un agent tiers MCP.
     */
    origine: OrigineMessage,
    type = 'text',
    templateCategory: string | null = null,
    templateName: string | null = null,
    senderUserId: string | null = null,
    channel: Canal = 'whatsapp',
    /**
     * Ce que l'opérateur a écrit avant de faire traduire. `body` porte ce qui est parti (le client l'a reçu, la
     * trace doit y correspondre) ; `last_preview` aussi, pour que la liste et le fil s'accordent.
     */
    redactionOrigine: string | null = null,
    /** Ce que le contact a lu d'un modèle (`contenuDuModeleEnvoye`) ; `null` : le fil n'en montre que le nom. */
    contenu: ContenuDuModele | null = null,
  ): Promise<void> {
    const resultat = await this.pool.query<{ recorded: boolean }>(
      // Une seule instruction : un INSERT refusé annule aussi l'UPDATE du fil. Sur un rejeu après commit incertain,
      // la contrainte unique du message empêche une seconde bulle et `inserted` vide empêche de remonter le fil.
      // `last_direction = 'out'` : on attend le client. Une réponse humaine repousse le dégel ; un automate non.
      `with inserted as (
         insert into conversation_messages (conversation_id, direction, type, body, meta_message_id, template_category, template_name, sender_user_id, channel, origin, redaction_origine, contenu)
         values ($1, 'out', $4, $2, $3, $5, $6, $7, $8, $9, $10, $12::jsonb)
         on conflict (meta_message_id) where meta_message_id is not null do nothing
         returning conversation_id
       ), updated as (
         update conversations set last_message_at = now(), last_preview = $2, last_direction = 'out',
           control_changed_at = case when $11::boolean and control_owner = 'app_human'
                                     then now() else control_changed_at end,
           -- La première réponse de l'équipe clôt l'escalade, et l'attente d'un e-mail ; un automate ne les clôt pas.
           escaladee_le = case when $11::boolean then null else escaladee_le end,
           email_a_traiter_le = case when $11::boolean then null else email_a_traiter_le end,
           analysis_status = case when analysis_status in ('done', 'failed', 'hors_offre') then 'pending' else analysis_status end
         where id = $1 and exists (select 1 from inserted)
         returning id
       )
       select exists (select 1 from inserted)
              or exists (select 1 from conversation_messages
                         where meta_message_id = $3 and conversation_id = $1 and direction = 'out') as recorded`,
      // Une réponse de Claude signée d'une personne compte comme celle de l'Inbox (`vautReponseDeLEquipe`).
      [conversationId, body, messageId, type, templateCategory, templateName, senderUserId, channel, origine, redactionOrigine,
       vautReponseDeLEquipe(origine, senderUserId, type), contenu ? JSON.stringify(contenu) : null],
    );
    // Un identifiant déjà porté par un AUTRE fil n'est pas un rejeu réussi.
    if (resultat.rows[0]?.recorded !== true) throw new Error('message sortant non journalisé dans cette conversation');
  }
}
