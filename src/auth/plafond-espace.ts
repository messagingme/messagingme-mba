import type { FastifyReply } from 'fastify';
import { refuserTropDeRequetes } from './rate-limit';
import { restantDe, type CompteurDebit, type EtatFenetre, type VerdictDebit } from '../db/debit';
import { journaliser } from '../lib/journal';
import { FENETRE_GLOBALE_MS, MESSAGE_PLATEFORME_SATUREE, type PlafondGlobal } from './plafond-global';
import { DROITS, type Limites } from '../offres/offres';
import { compteDe } from '../comptes/compte';
import type { FamilleAppel } from './famille-appel';
import {
  GARDER_HEURE_MS, PLAFOND_JOUR_DES_LE, PREFIXE_APPELS, comptageDuJour, plafondDuJourEnVigueur, plancherDeLHeure, type EtatDuJour,
} from './plafond-jour';
import { comptageDuMois, plafondDuMoisEnVigueur } from './plafond-mois';
import { corpsRefusPlafondDeLHeure, corpsRefusPlafondDuJour, corpsRefusPlafondDuMois } from '../offres/refus';

/**
 * Le plafond de l'API publique par espace, commun à toutes les clés d'un espace, `/v1` et `/mcp` confondus,
 * sur deux fenêtres appliquées ensemble (minute et heure) : compté par clé, un espace à dix clés aurait dix
 * fois le débit. Il compte des appels, pas du travail (un lot de 50 fiches vaut un appel) : le travail se
 * mesure dans `src/api/usage-guard.ts`.
 *
 * Les messages de protocole de `/mcp` (`src/auth/famille-appel.ts`) ont leurs deux fenêtres à eux, sous leurs propres
 * clés : une IA qui rouvre sa session à chaque action ne dépense pas les appels de l'espace.
 *
 * La clé du relais du Meta Business Agent garde son propre compteur et n'entre jamais ici
 * (`makeRequireApiKey`) : un intégrateur qui charge l'API ne doit pas priver l'agent de Meta de ses outils.
 *
 * UNE TROISIÈME FENÊTRE, LE JOUR (`Limites.appelsJour`, `./plafond-jour.ts`) : 1 000 appels par jour civil de Paris en Free,
 * 5 000 en Solo, aucune au-delà. Elle se compte dans la MÊME instruction que la minute et l'heure, mais SANS plafond dans
 * le compteur : c'est `consommer` qui compare son compte au plafond. Un appel refusé par le jour reste donc compté dans la
 * minute et dans l'heure, et une boucle qui bute sur son jour retombe sous le plafond par minute. Elle a ses propres
 * en-têtes (`x-daily-*`), et son refus nomme la formule qui en ouvre plus (`src/offres/refus.ts`).
 *
 * LE MOIS (`Limites.appelsMois`, `./plafond-mois.ts`) : 10 000 appels en Free, 50 000 en Solo. 🔴 Compté APRÈS les autres, sur
 * les seuls appels qu'ils ont laissés passer, dans une seconde instruction : un appel refusé par le jour n'entame pas le mois.
 *
 * 🔴 PARTAGÉ PAR TOUTES LES COPIES DE L'API (lot B, 2026-09-28) : les deux fenêtres se comptent dans le compteur en
 * base (`src/db/debit.ts`), donc un espace a son plafond au TOTAL, quel que soit le nombre de copies. Fenêtres fixes
 * alignées sur l'heure de la base (la minute commence à la minute pleine, l'heure à l'heure pleine) : `retry-after`
 * et `x-ratelimit-reset` disent la fin de CETTE fenêtre-là.
 *
 * 🔴 SI LA BASE NE RÉPOND PAS, L'APPEL PASSE, sans en-têtes, et l'échec se journalise une fois par minute. Choisi :
 * refuser tous les intégrateurs sur une panne de quelques secondes déclencherait leurs rejeux au moment où la base
 * revient, et la route elle-même a besoin de la base (elle échouera si la panne est réelle). Le pire cas est un
 * plafond non tenu le temps de la panne, jamais un client coupé par elle.
 */

// Les plafonds par défaut vivent dans un fichier sans import, que la configuration lit sans charger celui-ci (`./plafond-defauts.ts`).
export { PLAFOND_API_DEFAUT } from './plafond-defauts';

export const FENETRE_MINUTE_MS = 60_000;
export const FENETRE_HEURE_MS = 3_600_000;

/**
 * Combien de messages de protocole de `/mcp` pour un appel permis, sur la même fenêtre. Trois : une session rouverte à
 * chaque action coûte `initialize`, sa notification `notifications/initialized` et parfois `tools/list`. C'est donc le
 * plafond d'appels qui mord en premier, jamais celui du protocole, pour une IA qui se tient bien.
 */
export const MESSAGES_DE_PROTOCOLE_PAR_APPEL = 3;

/**
 * Le plus grand plafond que le compteur sait lire (`int` de Postgres), et le plus grand réglage d'espace : multiplié, il
 * déborderait, et le compteur en erreur laisserait passer sans rien compter.
 */
const PLAFOND_COMPTABLE_MAX = 2_147_483_647;

/**
 * Combien de temps le réglage d'un espace reste en mémoire avant relecture. Court, et remplacé à l'écriture
 * par la route d'exploitation : il ne compte que pour une écriture faite ailleurs. Sans lui, chaque appel
 * paierait une requête de plus.
 */
export const DUREE_CACHE_REGLAGE_MS = 30_000;

/**
 * Le réglage d'un espace : son plafond d'appels (`tenant_settings.api_plafond_minute` et `_heure`, 0181) et ses quotas
 * quotidiens (`api_quota_modeles_jour` et `api_quota_reponses_jour`, 0241 ; `api_quota_fiches_jour`, 0208 ;
 * `src/api/quotas.ts`). `null` = le défaut de l'offre, sinon de la configuration (`valeurEffective`). Une seule lecture
 * par espace sert les deux : le limiteur d'appels et le garde d'usage.
 */
export interface ReglagePlafondApi {
  readonly minute: number | null;
  readonly heure: number | null;
  readonly modelesJour: number | null;
  readonly reponsesJour: number | null;
  readonly fichesJour: number | null;
}

/** Les champs du réglage, dans l'ordre où `/ops` les montre et où l'audit les trace. */
export const CHAMPS_REGLAGE = ['minute', 'heure', 'modelesJour', 'reponsesJour', 'fichesJour'] as const satisfies ReadonlyArray<keyof ReglagePlafondApi>;

export const SANS_REGLAGE: ReglagePlafondApi = { minute: null, heure: null, modelesJour: null, reponsesJour: null, fichesJour: null };

/**
 * Le réglage d'un espace qu'on n'a PAS PU lire (première lecture en échec, aucun réglage connu avant) : les mêmes
 * valeurs que `SANS_REGLAGE`, mais une autre instance, que le garde d'usage reconnaît par identité. Le limiteur
 * d'appels y lit les défauts (une minute de trop au pire) ; le quota, lui, laisse passer (`estReglageInconnu`) : un
 * espace dont on a relevé le quota retomberait sinon au défaut, et son intégrateur, qui respecte `retry-after`,
 * s'arrêterait jusqu'à minuit pour une lecture ratée.
 */
export const REGLAGE_INCONNU: ReglagePlafondApi = { minute: null, heure: null, modelesJour: null, reponsesJour: null, fichesJour: null };

/** Le réglage rendu est-il un repli sur une lecture ratée ? */
export function estReglageInconnu(r: unknown): boolean {
  return r === REGLAGE_INCONNU;
}

/** Les plafonds d'appels de la configuration. `0` = pas de plafond sur cette fenêtre, la convention du dépôt. */
export interface PlafondsAppelsParDefaut {
  readonly minute: number;
  readonly heure: number;
  /**
   * Le levier d'urgence du plafond du JOUR (`API_PLAFOND_JOUR`) : `0` l'éteint pour tous les espaces, et rend à la Free
   * et au Solo l'heure d'avant (`plancherDeLHeure`). Toute autre valeur, ou son absence, laisse la grille des offres
   * décider (`Limites.appelsJour`, `appelsHeure`) : ce n'est jamais un plafond en soi.
   */
  readonly jour?: number;
}

/**
 * Les plafonds et les quotas quotidiens de la configuration. `0` = pas de quota. `envoisJour` (`API_QUOTA_ENVOIS_JOUR`)
 * est la configuration des DEUX familles d'envoi, modèles et réponses ; leurs valeurs par offre viennent de l'offre.
 */
export interface PlafondsParDefaut extends PlafondsAppelsParDefaut {
  readonly envoisJour: number;
  readonly fichesJour: number;
}

/** Ce que la route d'exploitation lit et écrit (`PgPlafondEspaceStore`). */
export interface PlafondApiStore {
  /** Le réglage de l'espace, ou `null` si l'espace n'existe pas. Un espace sans réglage rend `SANS_REGLAGE`. */
  lire(tenantId: string): Promise<ReglagePlafondApi | null>;
  /** Écrit les cinq colonnes d'un coup (plafond et quotas). `false` si l'espace n'existe pas. */
  ecrire(tenantId: string, reglage: ReglagePlafondApi): Promise<boolean>;
  /**
   * Laisse la trace DURABLE d'un changement, dans le journal d'audit de l'espace (`api.limites_modifiees`) : le
   * journal du conteneur, lui, part à chaque recréation. Ses administrateurs y lisent que l'exploitation a changé
   * leurs limites, et lesquelles. La note n'y entre pas : elle est écrite pour nous, pas pour le client.
   */
  tracer(tenantId: string, trace: { par: string; avant: ReglagePlafondApi; apres: ReglagePlafondApi }): Promise<void>;
}

/**
 * Le détail d'une ligne d'audit de changement de limites : à plat (la console l'affiche en « clé valeur »), et
 * seulement ce qui a bougé, avec sa valeur d'avant. « défaut » = la valeur de la configuration (réglage à `null`).
 */
export function detailDuChangement(avant: ReglagePlafondApi, apres: ReglagePlafondApi): Record<string, number | string> {
  const detail: Record<string, number | string> = { par: 'exploitation' };
  for (const champ of CHAMPS_REGLAGE) {
    if (avant[champ] === apres[champ]) continue;
    detail[champ] = apres[champ] ?? 'défaut';
    detail[`${champ}Avant`] = avant[champ] ?? 'défaut';
  }
  return detail;
}

export interface LecteurReglagePlafond {
  reglage(tenantId: string): Promise<ReglagePlafondApi>;
}

/** Les plafonds d'appels et les quotas que l'offre de l'espace donne par défaut (spec offres v2) ; `null` = la configuration. */
export type LimitesApiOffre = Readonly<Pick<Limites, 'appelsMinute' | 'appelsHeure' | 'appelsJour' | 'appelsMois' | 'modelesJour' | 'reponsesJour'>> & {
  /**
   * La création de l'espace, lue avec son offre (`OffreEspace.creeLe`) : un espace de moins de 24 heures garde 500 appels
   * par heure (`plancherDeLHeure`). Absente ou `null` : un espace ancien, sans cette marge. Pour un numéro ajouté à un
   * compte, celle de son PRINCIPAL : le compteur de l'heure est celui du compte, son plancher aussi.
   */
  readonly creeLe?: Date | null;
  /**
   * 🔴 LE COMPTE (lot 2 des comptes) : le principal du compte de l'espace, lu avec son offre. Les fenêtres d'appels, les
   * quotas du jour et le réglage de `/ops` sont ceux du COMPTE, que ses numéros partagent. Absent : l'espace lui-même
   * (une offre illisible garde la clé de son espace, et ne se mêle à aucun autre).
   */
  readonly compte?: string;
};

/**
 * Combien de refus de l'heure un espace peut se faire RENDRE en résultat d'outil par minute (`SuiviDuJour`). Un refus
 * rendu traverse la garde, donc la lecture de la clé : sans cette borne, une boucle sur une heure pleine, que rien ne
 * compte, frapperait la base sans frein. Au-delà, le 429 d'avant, servi sans la base.
 */
export const REFUS_RENDUS_PAR_MINUTE = 30;

export const SANS_LIMITE_D_OFFRE: LimitesApiOffre = {
  appelsMinute: null, appelsHeure: null, appelsJour: null, appelsMois: null, modelesJour: null, reponsesJour: null,
};

/**
 * Qui suit le plafond du JOUR d'un appel (`PlafondEspace.consommer`) : la garde de clé le passe pour un appel d'outil de
 * `/mcp`, dont la route redit l'état à l'assistant (`src/http/mcp.ts`).
 */
export interface SuiviDuJour {
  /**
   * Reçoit l'état du plafond du jour, que l'appel passe ou qu'il soit refusé par le jour ou le mois, ou par l'heure quand ce
   * refus se rend ailleurs. Jamais appelé pour une offre sans plafond du jour, pour un message de protocole, ni quand la minute
   * (ou une heure qui ne se vend pas) a refusé l'appel.
   */
  noter(etat: EtatDuJour): void;
  /**
   * `true` : au refus du mois, du jour, ou de l'heure d'une formule qui vend ses appels, `consommer` n'envoie RIEN et rend `true` ;
   * l'appelant rend le refus lui-même, là où il sera lu (un résultat d'outil, que l'assistant redit, plutôt qu'un 429 que
   * son client avale). 🔴 Qui le passe DOIT lire `etat.refuse` avant d'exécuter quoi que ce soit : un état ignoré ferait
   * passer l'appel au-delà du plafond.
   */
  readonly rendLeRefus: boolean;
}

/** Les limites d'API de l'offre d'un espace, lues dans la source d'offres en cache (`OffresEnCache`). */
export interface SourceLimitesApi {
  limitesApi(tenantId: string): Promise<LimitesApiOffre>;
}

type OffreLimitee = {
  readonly droits: { readonly limites: LimitesApiOffre }; readonly agence?: { readonly role: string } | null; readonly creeLe?: Date | null;
  readonly compte?: { readonly principalId: string; readonly ajoute: boolean };
};
/**
 * La source sur les offres du serveur : l'offre de l'espace et ses limites. Une agence, en Free, appelle pour TOUS ses clients
 * (`X-Client-Id`, et Claude) : son débit est celui d'une Business, à la minute, à l'heure, au jour et au mois.
 */
export function limitesApiDesOffres(offres: { offreDe(tenantId: string): Promise<OffreLimitee> }): SourceLimitesApi {
  const { appelsMinute, appelsHeure, appelsJour, appelsMois } = DROITS.business.limites;
  return {
    limitesApi: async (tenantId) => {
      const offre = await offres.offreDe(tenantId);
      const { droits, agence } = offre;
      const compte = compteDe(offre, tenantId);
      const limites = agence?.role === 'agence' ? { ...droits.limites, appelsMinute, appelsHeure, appelsJour, appelsMois } : droits.limites;
      // La création voyage avec les limites : le plafond par heure du premier jour la lit ici. Celle du PRINCIPAL pour un
      // numéro ajouté (une lecture de plus, en cache) : un compteur partagé ne peut pas avoir deux plafonds.
      const { creeLe } = compte === tenantId ? offre : await offres.offreDe(compte);
      return { ...limites, creeLe: creeLe ?? null, compte };
    },
  };
}

/**
 * Ce qui s'applique à une fenêtre ou à un quota : le réglage de l'espace (`/ops`), sinon la valeur de son offre, sinon la
 * configuration. 🔴 La configuration à 0 éteint AUSSI l'offre : c'est le levier d'urgence, il doit ouvrir tout le monde
 * d'un `--force-recreate`. Un réglage d'espace, posé à la main pour un espace, reste appliqué. `0` = aucun plafond.
 */
export function valeurEffective(reglage: number | null, offre: number | null, configuration: number): number {
  if (reglage !== null) return reglage;
  if (configuration <= 0) return 0;
  return offre ?? configuration;
}

/**
 * Les plafonds d'appels qui s'appliquent à un espace à cet instant, pour la famille des appels : ce que l'onglet « Appels »
 * de `/ops` montre (`src/ops/appels.ts`). `null` = aucun plafond.
 *
 * 🔴 LA MÊME COMPOSITION QUE `PlafondEspace.consommer` (le plancher de l'heure, la valeur effective, le jour de l'offre
 * une fois en vigueur), écrite une seconde fois pour ne pas toucher au chemin de chaque appel. Elles ne se relisent pas
 * l'une contre l'autre : `tests/ops-appels.test.ts` compare ce que rend cette fonction à ce que `consommer` annonce dans
 * ses en-têtes, formule par formule. Qui change l'une sans l'autre rend ce test rouge.
 */
export function plafondsDAppelsEffectifs(
  reglage: Pick<ReglagePlafondApi, 'heure'>, offre: LimitesApiOffre, defauts: PlafondsAppelsParDefaut, instantMs: number,
): { heure: number | null; jour: number | null; mois: number | null } {
  const eteint = defauts.jour === 0;
  const heureOffre = offre.appelsHeure === null ? null : Math.max(offre.appelsHeure, plancherDeLHeure(instantMs, offre.creeLe, eteint));
  const heure = valeurEffective(reglage.heure, heureOffre, defauts.heure);
  const jour = eteint || offre.appelsJour === null || !plafondDuJourEnVigueur(instantMs) ? null : Math.min(offre.appelsJour, PLAFOND_COMPTABLE_MAX);
  const mois = eteint || offre.appelsMois === null || !plafondDuMoisEnVigueur(instantMs) ? null : Math.min(offre.appelsMois, PLAFOND_COMPTABLE_MAX);
  return { heure: heure > 0 ? Math.min(heure, PLAFOND_COMPTABLE_MAX) : null, jour, mois };
}

/**
 * Le réglage d'un espace, gardé `DUREE_CACHE_REGLAGE_MS` et remplacé par `poser` à l'écriture. Une lecture
 * en vol est partagée : une rafale d'un même espace ne fait qu'une requête.
 *
 * Une lecture qui échoue ne coupe pas l'API et ne l'ouvre pas : on garde le dernier réglage connu, sinon le
 * défaut de la configuration (un code déployé avant sa migration reste servi). L'échec se journalise au plus
 * une fois par minute. La table est bornée par les espaces qui ont une clé résolue, jamais par une valeur
 * choisie par l'appelant.
 */
export class ReglagesPlafondEnCache implements LecteurReglagePlafond {
  private readonly entrees = new Map<string, { valeur: Promise<ReglagePlafondApi>; expire: number }>();
  private dernierAvertissement = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly lire: (tenantId: string) => Promise<ReglagePlafondApi | null>,
    private readonly dureeMs = DUREE_CACHE_REGLAGE_MS,
    private readonly now: () => number = () => Date.now(),
  ) {}

  reglage(tenantId: string): Promise<ReglagePlafondApi> {
    const t = this.now();
    const entree = this.entrees.get(tenantId);
    if (entree && t < entree.expire) return entree.valeur;
    const precedent = entree?.valeur;
    const valeur = this.lire(tenantId).then(
      (r) => r ?? SANS_REGLAGE,
      (err: unknown) => {
        if (t - this.dernierAvertissement >= 60_000) {
          this.dernierAvertissement = t;
          journaliser('warn', 'plafond_api_reglage_illisible', { tenantId, err });
        }
        return precedent ?? REGLAGE_INCONNU;
      },
    );
    this.entrees.set(tenantId, { valeur, expire: t + this.dureeMs });
    return valeur;
  }

  /**
   * Pose le réglage qu'on vient d'écrire en base, pour une durée de cache neuve (appelé par la route
   * d'exploitation, après son écriture). Plutôt que supprimer l'entrée : une relecture en échec retomberait
   * sinon au défaut, perdant le réglage que l'opérateur vient de poser. Après l'écriture, jamais avant : une
   * lecture partie avant ne peut plus remettre l'ancien dans la table.
   */
  poser(tenantId: string, reglage: ReglagePlafondApi): void {
    this.entrees.set(tenantId, { valeur: Promise.resolve(reglage), expire: this.now() + this.dureeMs });
  }
}

/**
 * Les fenêtres de chaque famille : leurs clés, et leur plafond pour celui des appels (0, aucun plafond, reste 0). 🔴 Les
 * préfixes se trient AVANT `CLE_GLOBALE` (`plafond-global.ts`), la ligne que tous se disputent, verrouillée en dernier.
 */
export const FAMILLES: Readonly<Record<FamilleAppel, { prefixe: string; facteur: number }>> = {
  appel: { prefixe: PREFIXE_APPELS, facteur: 1 },
  protocole: { prefixe: 'api.protocole.', facteur: MESSAGES_DE_PROTOCOLE_PAR_APPEL },
  // Les clés des appels : un webhook entrant et l'API se partagent l'heure et le jour de l'espace.
  webhook: { prefixe: PREFIXE_APPELS, facteur: 1 },
};

/**
 * Les fenêtres d'un espace, pour chaque famille : la minute et l'heure, où un appel passe s'il reste de la place dans
 * chacune (refusé par l'une, il ne consomme rien : le compteur les compte toutes ou aucune), et le jour, pour les offres
 * qui en ont un, comparé ici après le compte.
 */
export class PlafondEspace {
  private dernierAvertissement = Number.NEGATIVE_INFINITY;
  private dernierAvertissementOffre = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly defauts: PlafondsAppelsParDefaut,
    private readonly reglages: LecteurReglagePlafond,
    /** Le compteur partagé par les copies de l'API. Aucun plafond de clés : la clé est l'espace d'une clé résolue. */
    private readonly compteur: CompteurDebit,
    /** Le plafond de la plateforme (`plafond-global.ts`), compté dans la MÊME instruction que les deux fenêtres. */
    private readonly global: PlafondGlobal,
    /** Les plafonds de l'offre de l'espace (spec offres v2), entre son réglage et la configuration. */
    private readonly offres: SourceLimitesApi,
    /** L'horloge de la copie : elle dit le jour de Paris du plafond du jour, et s'il s'applique déjà. */
    private readonly maintenant: () => number = () => Date.now(),
  ) {}

  /** L'offre illisible ne coupe rien et ne relève rien : la configuration s'applique, l'incident se dit une fois par minute. */
  private async limitesDeLOffre(tenantId: string): Promise<LimitesApiOffre> {
    try {
      return await this.offres.limitesApi(tenantId);
    } catch (err) {
      const t = Date.now();
      if (t - this.dernierAvertissementOffre >= 60_000) {
        this.dernierAvertissementOffre = t;
        journaliser('warn', 'plafond_api_offre_illisible', { tenantId, err });
      }
      return SANS_LIMITE_D_OFFRE;
    }
  }

  /**
   * Ce refus de l'heure peut-il encore se rendre en résultat d'outil cette minute (`REFUS_RENDUS_PAR_MINUTE`) ? Une heure
   * pleine ne compte plus rien : c'est ce compteur à lui qui borne ce que la garde laisse passer jusqu'à la base. Un
   * compteur muet répond non : le 429 d'avant, qui ne coûte rien.
   */
  private async refusRendable(tenantId: string): Promise<boolean> {
    try {
      return (await this.compteur.compter([{ cle: `${PREFIXE_APPELS}refus-rendus|${tenantId}`, dureeMs: FENETRE_MINUTE_MS, max: REFUS_RENDUS_PAR_MINUTE }])).accepte;
    } catch {
      return false;
    }
  }

  /**
   * Compte l'appel dans le MOIS du compte (`./plafond-mois.ts`), une fois que les autres fenêtres l'ont laissé passer. `null` :
   * le compteur ne répond pas, et l'appel passe, comme pour les autres (la politique écrite en tête de fichier).
   * 🔴 Plein, le compteur refuse sans rien ajouter et rend un compte INCONNU : le refus se lit sur `accepte`, jamais sur le compte.
   */
  private async compterLeMois(tenantId: string, compte: string, instant: number, max: number): Promise<{ plein: boolean; compte: number; finMs: number; attenteS: number } | null> {
    try {
      const v = await this.compteur.compter([comptageDuMois(compte, instant, max)]);
      const f = v.fenetres[0]!;
      if (v.accepte && f.compte === null) return null;
      return { plein: !v.accepte, compte: v.accepte ? f.compte! : max, finMs: f.finMs, attenteS: Math.max(1, Math.ceil((f.finMs - v.maintenantMs) / 1000)) };
    } catch (err) {
      this.direLaPanne(tenantId, err);
      return null;
    }
  }

  /** La panne du compteur, dite une fois par minute. */
  private direLaPanne(tenantId: string, err: unknown): void {
    const t = Date.now();
    if (t - this.dernierAvertissement < 60_000) return;
    this.dernierAvertissement = t;
    journaliser('error', 'plafond_api_compteur_indisponible', { tenantId, err });
  }

  /**
   * Compte un appel de l'espace et pose les en-têtes `x-ratelimit-*` ; `false` = refusé, le 429 est déjà
   * parti. Les en-têtes décrivent la fenêtre de minute ou d'heure la plus proche de son plafond. Au refus, `retry-after`
   * vaut l'attente de la fenêtre pleine qui se libère le plus tard : réessayer à la fin de la minute quand l'heure
   * est pleine rendrait un second 429.
   *
   * Un message de protocole se compte dans les fenêtres de sa famille, sans rien prendre aux appels, et ne pose aucun
   * en-tête, accepté ou refusé : ces en-têtes décrivent les fenêtres des appels, et deux familles qui y alterneraient
   * tromperaient un client.
   *
   * L'HEURE d'une formule qui vend ses appels (la Free, le Solo, hors des 24 premières heures de l'espace) : son refus
   * garde le code `rate_limited` et `retry-after`, mais nomme la formule suivante et porte `upgradeUrl`
   * (`corpsRefusPlafondDeLHeure`). `suivi` le reçoit à la place quand il rend le refus lui-même.
   *
   * Le JOUR (`./plafond-jour.ts`) : un appel d'une offre qui a un plafond du jour porte aussi `x-daily-limit`,
   * `x-daily-remaining` et `x-daily-reset`, des noms à lui pour ne jamais se confondre avec la fenêtre la plus proche. Au
   * refus du jour, 429 `quota_exceeded` avec la formule qui en ouvre plus (`corpsRefusPlafondDuJour`), et `retry-after`
   * jusqu'à minuit de Paris ; `suivi` le reçoit à la place quand il rend le refus lui-même (`SuiviDuJour`).
   *
   * Le MOIS (`./plafond-mois.ts`) : les mêmes règles que le jour, avec `x-monthly-limit`, `x-monthly-remaining` et
   * `x-monthly-reset`, et `retry-after` jusqu'au 1er du mois suivant. Un message de protocole n'y entre pas.
   *
   * UN WEBHOOK ENTRANT (`webhook`) est un appel comme un autre, à trois différences près :
   *  - pas de fenêtre à la MINUTE : un CRM poste par rafales, et chaque webhook a déjà la sienne (`WEBHOOK_IN_RATE_LIMIT_*`) ;
   *  - 🔴 une formule sans heure à elle (l'Entreprise) n'a AUCUN plafond, là où l'API retombe sur la configuration ; ses
   *    webhooks ne se comptent donc pas dans l'heure, dont l'API vit : ils lui prendraient ses appels ;
   *  - pas le plafond de la plateforme, qui range la file de `/v1` et de `/mcp`.
   */
  async consommer(tenantId: string, reply: FastifyReply, famille: FamilleAppel, suivi?: SuiviDuJour): Promise<boolean> {
    const { prefixe, facteur } = FAMILLES[famille];
    const protocole = famille === 'protocole';
    const webhook = famille === 'webhook';
    const offre = await this.limitesDeLOffre(tenantId);
    // 🔴 LE COMPTE (lot 2 des comptes) : les fenêtres et le réglage de `/ops` sont ceux du principal, que les numéros du
    // compte partagent. L'offre se lit donc AVANT le réglage (les deux en cache). Un espace seul est son propre compte.
    // Un webhook entrant d'un numéro ajouté compte donc dans l'heure et le jour du compte, comme un appel.
    const compte = offre.compte ?? tenantId;
    const reglage = await this.reglages.reglage(compte);
    const instant = this.maintenant();
    // L'heure de l'offre, relevée à son plancher : les 500 appels d'avant la date d'application (transition), ceux des
    // 24 premières heures de l'espace, ou ceux que rend le levier d'urgence, qui éteint avec le jour l'heure de la Free
    // et du Solo. Un plancher ne relève que ce qui est plus bas : un Pro garde ses 1 000.
    const plancher = plancherDeLHeure(instant, offre.creeLe, this.defauts.jour === 0);
    const heureOffre = offre.appelsHeure === null ? null : Math.max(offre.appelsHeure, plancher);
    // LE SUIVI (`./plafond-jour.ts`) : l'heure et le jour de chaque espace se comptent sur chaque appel, plafonnés ou non, et
    // leurs lignes se gardent pour l'exploitation. Le levier d'urgence l'éteint avec le reste ; le protocole n'y entre pas.
    const suivre = !protocole && this.defauts.jour !== 0;
    const sansHeure = webhook && heureOffre === null;
    // `max: null` : une fenêtre comptée SANS plafond (l'heure d'un espace que rien ne plafonne). Elle ne refuse rien, ne
    // s'annonce dans aucun en-tête et n'entre pas dans le délai de réessai : seules les fenêtres plafonnées font `etats`.
    const fenetres: Array<{ nom: string; dureeMs: number; garderMs: number; max: number | null }> = [
      { nom: 'minute', dureeMs: FENETRE_MINUTE_MS, garderMs: 0, max: valeurEffective(reglage.minute, offre.appelsMinute, this.defauts.minute) },
      {
        nom: 'heure', dureeMs: FENETRE_HEURE_MS, garderMs: protocole ? 0 : GARDER_HEURE_MS,
        max: valeurEffective(reglage.heure, heureOffre, this.defauts.heure),
      },
    ].filter((f) => !(webhook && f.nom === 'minute') && !(sansHeure && f.nom === 'heure'))
      .filter((f) => f.max > 0 || (suivre && f.nom === 'heure'))
      .map((f) => ({ ...f, max: f.max > 0 ? Math.min(f.max * facteur, PLAFOND_COMPTABLE_MAX) : null }));
    // Le jour : celui de l'offre seule (`null` = aucun), que la configuration à 0 éteint pour tous (levier d'urgence), et
    // qui dort avant sa date d'application : ni compté, ni refusé.
    const maxJour = this.defauts.jour === 0 || offre.appelsJour === null ? null : Math.min(offre.appelsJour * facteur, PLAFOND_COMPTABLE_MAX);
    // L'heure que la ligne des outils dit avec le jour : celle de la formule, quand elle vend ses appels (la Free, le Solo).
    const heureDeLaFormule = offre.appelsJour === null ? null : offre.appelsHeure;
    // L'heure se refuse avec la formule suivante quand c'est bien celle de la grille qui s'applique : ni un réglage de
    // l'espace, ni un plancher, ni un message de protocole (`corpsRefusPlafondDeLHeure` rend `null` pour tout autre plafond).
    const heureVendue = !protocole && reglage.heure === null && heureOffre !== null && heureOffre === offre.appelsHeure;
    // Le jour se compte dès qu'il est plafonné et en vigueur, ou suivi ; son plafond (`max`) ne vaut que dans le premier cas.
    const jourEnVigueur = maxJour !== null && plafondDuJourEnVigueur(instant);
    const jour = jourEnVigueur || suivre ? { max: jourEnVigueur ? maxJour : null, ...comptageDuJour(prefixe, compte, instant) } : null;
    /** L'appel passe sans que le jour soit plafonné : avant sa date, `suivi` apprend qu'il arrive, et à partir de quand. */
    const passer = (): true => {
      if (!protocole && maxJour !== null && !jourEnVigueur) {
        suivi?.noter({ max: maxJour, consomme: null, desLe: PLAFOND_JOUR_DES_LE, maxHeure: heureDeLaFormule, consommeHeure: null, refuse: null, attenteS: null });
      }
      return true;
    };
    const plateforme = webhook ? null : await this.global.fenetre(tenantId);
    if (fenetres.length === 0 && jour === null && plateforme === null) return passer();
    // Une part Free arrondie à 0 refuse tout Free sans compter : le compteur refuse un plafond nul comme une faute d'appel.
    if (plateforme?.comptage.max === 0) {
      this.global.noterRefus(plateforme.sorte);
      await refuserTropDeRequetes(reply, FENETRE_GLOBALE_MS, MESSAGE_PLATEFORME_SATUREE, 'rate_limited');
      return false;
    }

    let verdict: VerdictDebit;
    try {
      // 🔴 L'ordre des comptages est celui où le verdict se relit : la minute et l'heure, le jour, la plateforme.
      verdict = await this.compteur.compter([
        ...fenetres.map((f) => ({ cle: `${prefixe}${f.nom}|${compte}`, dureeMs: f.dureeMs, max: f.max, ...(f.garderMs > 0 ? { garderMs: f.garderMs } : {}) })),
        ...(jour ? [jour.comptage] : []),
        ...(plateforme ? [plateforme.comptage] : []),
      ]);
    } catch (err) {
      // La politique écrite en tête de fichier : l'appel passe, sans en-têtes, et la panne se dit une fois par minute.
      this.direLaPanne(tenantId, err);
      return true;
    }
    // Les fenêtres PLAFONNÉES de la minute et de l'heure : elles seules refusent et s'annoncent.
    const etats: Array<{ nom: string; max: number; etat: EtatFenetre }> = fenetres.flatMap((f, i) => (
      f.max === null ? [] : [{ nom: f.nom, max: f.max, etat: verdict.fenetres[i]! }]
    ));
    const etatJour = jour ? verdict.fenetres[fenetres.length]! : null;

    if (!verdict.accepte) {
      const pleines = etats.filter((f) => f.etat.pleine);
      // Aucune fenêtre de l'espace pleine : c'est la plateforme qui refuse. Sa fenêtre suit celles de l'espace, le jour compris.
      if (pleines.length === 0 && plateforme) {
        this.global.noterRefus(plateforme.sorte);
        const fin = verdict.fenetres[fenetres.length + (jour ? 1 : 0)]!.finMs;
        await refuserTropDeRequetes(reply, fin - verdict.maintenantMs, MESSAGE_PLATEFORME_SATUREE, 'rate_limited');
        return false;
      }
      // Une fenêtre au moins est pleine (c'est la seule raison d'un refus) ; le repli sur toutes n'est qu'une ceinture, et
      // sans aucune fenêtre plafonnée rien n'a pu refuser : l'appel passe, comme devant un compteur muet.
      const candidates = pleines.length > 0 ? pleines : etats;
      if (candidates.length === 0) return true;
      const bloquante = candidates.reduce((a, b) => (b.etat.finMs > a.etat.finMs ? b : a));
      if (!protocole) annoncer(reply, bloquante.max, 0, bloquante.etat.finMs);
      // L'HEURE d'une formule qui vend ses appels : le refus nomme la formule suivante, son prix et l'adresse de l'offre,
      // sous le même code de débit. Sur `/mcp`, il se rend en résultat d'outil, comme celui du jour.
      const vendue = heureVendue && bloquante.nom === 'heure' ? corpsRefusPlafondDeLHeure(bloquante.max) : null;
      // 🔴 Qui rend le refus lui-même (`/mcp`) et a épuisé sa borne de refus rendus reçoit le 429 de DÉBIT d'avant, sans
      // formule : la garde ne sait pas si son client est de ceux à qui aucune offre ne se dit (`DireLePlafond`), et les
      // refus rendus juste avant ont déjà dit la formule à qui pouvait la lire.
      const rendu = suivi?.rendLeRefus === true && maxJour !== null;
      if (vendue !== null && (!rendu || await this.refusRendable(tenantId))) {
        const attenteMs = bloquante.etat.finMs - verdict.maintenantMs;
        if (rendu) {
          suivi?.noter({
            max: maxJour, consomme: null, desLe: null, maxHeure: bloquante.max, consommeHeure: null, refuse: 'heure',
            attenteS: Math.max(1, Math.ceil(attenteMs / 1000)),
          });
          return true;
        }
        reply.header('retry-after', String(Math.max(1, Math.ceil(attenteMs / 1000))));
        await reply.code(429).send(vendue);
        return false;
      }
      await refuserTropDeRequetes(
        reply,
        bloquante.etat.finMs - verdict.maintenantMs,
        protocole
          ? `trop de messages de protocole MCP, ${bloquante.max} par ${bloquante.nom} au plus : gardez la session ouverte entre deux appels d’outils`
          : `trop de requêtes : plafond de l’espace atteint, ${bloquante.max} appels par ${bloquante.nom}`,
        'rate_limited',
      );
      return false;
    }

    // Le jour se compare ICI : le compteur l'a compté sans plafond (`comptageDuJour`), la minute et l'heure sont donc
    // consommées même par l'appel qu'il refuse. Un compte inconnu laisse passer, comme un compteur muet.
    const compteJour = etatJour?.compte ?? null;
    // `plafondDuJour` nul : le jour n'est compté que pour le suivi (une formule sans plafond du jour, ou avant sa date).
    const plafondDuJour = jour?.max ?? null;
    const duJour = plafondDuJour !== null && etatJour && compteJour !== null
      ? { max: plafondDuJour, compte: compteJour, finMs: etatJour.finMs, attenteS: Math.max(1, Math.ceil((etatJour.finMs - verdict.maintenantMs) / 1000)) } : null;
    if (duJour !== null && duJour.compte > duJour.max) {
      if (protocole) {
        await refuserTropDeRequetes(
          reply, duJour.finMs - verdict.maintenantMs,
          `trop de messages de protocole MCP, ${duJour.max} par jour au plus : gardez la session ouverte entre deux appels d’outils`, 'rate_limited',
        );
        return false;
      }
      // Les `x-ratelimit-*` décrivent au refus la fenêtre qui refuse, comme pour la minute et l'heure.
      annoncer(reply, duJour.max, 0, duJour.finMs);
      annoncerSurSaFenetre(reply, 'daily', duJour.max, 0, duJour.finMs);
      if (suivi?.rendLeRefus === true) {
        suivi.noter({ max: duJour.max, consomme: duJour.compte, desLe: null, maxHeure: heureDeLaFormule, consommeHeure: null, refuse: 'jour', attenteS: duJour.attenteS });
        return true;
      }
      reply.header('retry-after', String(duJour.attenteS));
      await reply.code(429).send(corpsRefusPlafondDuJour(duJour.max));
      return false;
    }
    if (protocole) return true;
    if (duJour !== null) annoncerSurSaFenetre(reply, 'daily', duJour.max, duJour.max - duJour.compte, duJour.finMs);
    // 🔴 LE MOIS, une fois l'appel passé partout ailleurs : ni ce que le jour refuse ni ce qu'il refuse lui-même ne l'entame.
    // L'appel qu'il refuse reste compté dans la minute, l'heure et le jour, donc une boucle retombe sous le plafond par minute.
    const maxMois = this.defauts.jour === 0 || offre.appelsMois === null || !plafondDuMoisEnVigueur(instant) ? null : Math.min(offre.appelsMois, PLAFOND_COMPTABLE_MAX);
    const duMois = maxMois === null ? null : await this.compterLeMois(tenantId, compte, instant, maxMois);
    if (maxMois !== null && duMois !== null) {
      annoncerSurSaFenetre(reply, 'monthly', maxMois, maxMois - duMois.compte, duMois.finMs);
      if (duMois.plein) {
        annoncer(reply, maxMois, 0, duMois.finMs);
        if (suivi?.rendLeRefus === true) {
          suivi.noter({
            max: maxJour ?? maxMois, consomme: compteJour, desLe: null, maxHeure: heureDeLaFormule, consommeHeure: null,
            maxMois, consommeMois: duMois.compte, refuse: 'mois', attenteS: duMois.attenteS,
          });
          return true;
        }
        reply.header('retry-after', String(duMois.attenteS));
        await reply.code(429).send(corpsRefusPlafondDuMois(maxMois));
        return false;
      }
    }
    if (duJour !== null) {
      // Le compte de l'heure ne se compare à la limite de la formule que si c'est elle qui refusera (`heureVendue`).
      const consommeHeure = heureVendue ? etats.find((f) => f.nom === 'heure')?.etat.compte ?? null : null;
      suivi?.noter({
        max: duJour.max, consomme: duJour.compte, desLe: null, maxHeure: heureDeLaFormule, consommeHeure,
        ...(duMois === null ? {} : { maxMois, consommeMois: duMois.compte }), refuse: null, attenteS: duJour.attenteS,
      });
    }
    // Aucune fenêtre de minute ni d'heure active : aucun `x-ratelimit-*`. Annoncer une limite de 0 sur un appel accepté serait faux.
    if (etats.length > 0) {
      const annoncee = etats.reduce((a, b) => (restantDe(b.etat) < restantDe(a.etat) ? b : a));
      annoncer(reply, annoncee.max, restantDe(annoncee.etat), annoncee.etat.finMs);
    }
    return passer();
  }
}

function annoncer(reply: FastifyReply, limite: number, restant: number, resetAt: number): void {
  reply.header('x-ratelimit-limit', String(limite));
  reply.header('x-ratelimit-remaining', String(Math.max(0, restant)));
  reply.header('x-ratelimit-reset', String(Math.ceil(resetAt / 1000)));
}

/** Les en-têtes du plafond du JOUR ou du MOIS : sa limite, ce qu'il en reste, et sa remise à zéro (un minuit de Paris, en secondes d'époque). */
function annoncerSurSaFenetre(reply: FastifyReply, fenetre: 'daily' | 'monthly', limite: number, restant: number, resetAt: number): void {
  reply.header(`x-${fenetre}-limit`, String(limite));
  reply.header(`x-${fenetre}-remaining`, String(Math.max(0, restant)));
  reply.header(`x-${fenetre}-reset`, String(Math.ceil(resetAt / 1000)));
}
