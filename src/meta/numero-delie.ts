import { cacheCourt } from '../lib/cache-court';
import type { CodeApi } from '../api/erreurs';

/**
 * Le numéro délié, vu du point de passage des envois. Délier ne touche à rien chez Meta, qui accepterait nos
 * envois : c'est donc nous qui refusons, dans `MetaClientFactory.clientForTenant`, que tous les envois traversent.
 * Refuser chemin par chemin laisserait passer le prochain chemin d'envoi.
 */

/**
 * Le motif, tel que l'opérateur le lit. Aucun identifiant dedans : il part tel quel dans une réponse HTTP (le
 * gestionnaire d'erreurs du serveur rend `err.message` sur un 4xx) et dans la trace d'un parcours.
 */
export const MESSAGE_NUMERO_DELIE =
  'Le numéro WhatsApp de cet espace est délié : aucun message WhatsApp ne part tant qu’un administrateur ne l’a pas relié depuis l’Accueil.';

/**
 * Le motif d'un numéro suspendu (lot 4) : l'abonnement de son numéro fourni est impayé depuis 7 jours, ou fini. Même
 * règle que le délié : aucun identifiant, il part tel quel dans une réponse HTTP et dans la trace d'un parcours.
 */
export const MESSAGE_NUMERO_SUSPENDU =
  'L’abonnement du numéro WhatsApp de cet espace est impayé ou terminé : aucun message WhatsApp ne part tant qu’il n’est pas renouvelé (dans la console ou depuis votre IA).';

/**
 * Le refus de « Relier » sur un numéro dont Meta a coupé la coexistence (`PgNumeroDelieStore.relier`). Face au client,
 * jamais le mot « coexistence » : « garder votre application WhatsApp Business ». Aucun identifiant dedans, comme les
 * deux motifs ci-dessus : il part tel quel dans une réponse HTTP et chez Claude.
 */
export const MESSAGE_COEXISTENCE_COUPEE =
  'Meta a coupé la liaison de ce numéro avec votre application WhatsApp Business : ouvrez '
  + 'l’application sur votre téléphone, puis gardez-la de nouveau depuis la page « Connecter WhatsApp », '
  + 'comme la première fois, ou demandez-le à votre IA.';

/**
 * Le motif d'un numéro gelé (comptes, spec du 2026-12-29) : c'est le numéro d'un espace ajouté que la formule de son
 * compte ne couvre plus. Même règle que les deux autres : aucun identifiant, il part tel quel dans une réponse HTTP et
 * dans la trace d'un parcours. Il ne nomme aucune formule : le refus d'offre de l'API et de l'IA le fait, avec son lien.
 */
export const MESSAGE_NUMERO_GELE =
  'Ce numéro n’est plus couvert par votre formule : rien ne part de ce numéro tant qu’elle ne le couvre pas.';

/** Pourquoi le point d'envoi refuse un numéro : les mêmes codes que les motifs de pause d'une campagne. */
export type MotifBlocage = 'numero_delie' | 'numero_suspendu' | 'numero_gele';

/**
 * Le code public de chaque motif (`STATUT_PAR_CODE`, 409 pour les trois), lu par les trois surfaces qui traduisent
 * elles-mêmes un `NumeroBloqueError` (`POST /v1/messages/whatsapp`, les routes HubSpot, le gestionnaire d'erreurs de
 * `/v1`). Tenu par le compilateur comme le texte : un motif de plus ne répond jamais avec le code d'un autre (un numéro
 * gelé a répondu `number_suspended` tant que chaque surface écrivait sa ternaire, lot 1 des comptes).
 */
export const CODE_DU_BLOCAGE: Record<MotifBlocage, CodeApi> = {
  numero_delie: 'number_unlinked', numero_suspendu: 'number_suspended', numero_gele: 'number_frozen',
};

/** Ce que l'opérateur lit, par motif : tenu par le compilateur, un motif de plus ne part jamais avec le texte d'un autre. */
const MESSAGE_DU_BLOCAGE: Record<MotifBlocage, string> = {
  numero_delie: MESSAGE_NUMERO_DELIE, numero_suspendu: MESSAGE_NUMERO_SUSPENDU, numero_gele: MESSAGE_NUMERO_GELE,
};

/**
 * Un envoi refusé à cause du numéro, délié, suspendu ou gelé. `statusCode = 409` : le gestionnaire d'erreurs de
 * `src/server.ts` rend `err.message` sous 500, donc une route qui laisse remonter l'erreur répond un 409 lisible
 * au lieu d'un 500 opaque. Trois surfaces la traduisent elles-mêmes, leur enveloppe n'étant pas `{ error }` :
 * `POST /v1/messages/whatsapp`, `POST /v1/sends` (refus avant création) et le serveur MCP (`RefusOutil`).
 * 🔴 On attrape CETTE classe, jamais une de ses filles : un chemin qui ne traiterait que le délié laisserait passer
 * la suspension (`tests/numero-suspendu.test.ts` en fait l'inventaire).
 */
export class NumeroBloqueError extends Error {
  readonly statusCode = 409;
  constructor(readonly phoneNumberId: string, readonly motif: MotifBlocage) {
    super(MESSAGE_DU_BLOCAGE[motif]);
    this.name = 'NumeroBloqueError';
  }
}

/** Le numéro est délié par un administrateur (« Relier » le rend). */
export class NumeroDelieError extends NumeroBloqueError {
  constructor(phoneNumberId: string) {
    super(phoneNumberId, 'numero_delie');
    this.name = 'NumeroDelieError';
  }
}

/** L'abonnement du numéro fourni est suspendu (le paiement le rend, lot 4). */
export class NumeroSuspenduError extends NumeroBloqueError {
  constructor(phoneNumberId: string) {
    super(phoneNumberId, 'numero_suspendu');
    this.name = 'NumeroSuspenduError';
  }
}

/** La formule du compte ne couvre plus ce numéro (elle le rend en revenant ; rien n'est écrit, `src/comptes/gel.ts`). */
export class NumeroGeleError extends NumeroBloqueError {
  constructor(phoneNumberId: string) {
    super(phoneNumberId, 'numero_gele');
    this.name = 'NumeroGeleError';
  }
}

/**
 * Durée de vie de la réponse « délié ou non ». Décision mise en cache, fenêtre assumée : sans cache, la garde
 * coûterait une requête par envoi (le runtime de scénario construit un client par message).
 *
 * Les deux réponses sont gardées. La copie de l'API qui sert la route vide son cache au geste (`invaliderTout`) ;
 * dans les autres copies de l'API et dans le worker, l'ancienne réponse peut survivre jusqu'à cinq secondes (aucune
 * invalidation ne traverse les processus, et c'est accepté : la fenêtre est bornée par cette durée) :
 * - après « Délier », un envoi peut encore partir ; une campagne s'arrête quand son run relit son statut ;
 * - après « Relier », un envoi peut être refusé à tort ; une campagne n'écrit pas de pause pour autant
 *   (`numerosDelies.pauserCampagne` relit la base sans ce cache) et le destinataire est rendu à la file.
 * Un parcours qui démarre est vérifié avant ses effets (`verifierNumeroWhatsApp`, qui lit ce même cache).
 */
export const NUMERO_DELIE_TTL_MS = 5_000;

export interface GardeNumeroDelie {
  /** Le numéro est-il délié ? `false` pour un numéro inconnu (aucune ligne). */
  estDelie(phoneNumberId: string): Promise<boolean>;
  /** Oublie toutes les réponses : à appeler après « Délier » ou « Relier », dans le process qui l'a fait. */
  invaliderTout(): void;
}

/** Une instance par process : deux instances auraient deux caches, donc deux fois les lectures. */
export function creerGardeNumeroDelie(
  lire: (phoneNumberId: string) => Promise<boolean>,
  ttlMs: number = NUMERO_DELIE_TTL_MS,
  maintenant: () => number = Date.now,
): GardeNumeroDelie {
  const cache = cacheCourt<boolean>(ttlMs, maintenant);
  return {
    estDelie: (phoneNumberId) => cache.lire(phoneNumberId, () => lire(phoneNumberId)),
    invaliderTout: () => cache.invaliderPrefixe(''),
  };
}

export interface GardeNumeroSuspendu {
  /** Le numéro est-il suspendu ? `false` pour un numéro inconnu, ou que le client a apporté. */
  estSuspendu(phoneNumberId: string): Promise<boolean>;
  /** Oublie toutes les réponses (un paiement reçu dans ce process). */
  invaliderTout(): void;
}

/**
 * La garde du numéro suspendu (lot 4), en cache court comme celle du délié et pour les mêmes raisons : la fenêtre de
 * 5 s est assumée (un envoi peut partir dans les 5 s qui suivent la suspension, ou être refusé dans les 5 s qui
 * suivent un paiement ; une campagne mise en pause à tort est reprise par le balayage). La lecture :
 * `creerLectureSuspension` (`src/numero/suspension.ts`).
 */
export function creerGardeNumeroSuspendu(
  lire: (phoneNumberId: string) => Promise<boolean>,
  ttlMs: number = NUMERO_DELIE_TTL_MS,
  maintenant: () => number = Date.now,
): GardeNumeroSuspendu {
  const cache = cacheCourt<boolean>(ttlMs, maintenant);
  return {
    estSuspendu: (phoneNumberId) => cache.lire(phoneNumberId, () => lire(phoneNumberId)),
    invaliderTout: () => cache.invaliderPrefixe(''),
  };
}

export interface GardeNumeroGele {
  /** Le numéro est-il gelé ? `false` pour un numéro inconnu, ou celui d'un espace que sa formule couvre. */
  estGele(phoneNumberId: string): Promise<boolean>;
  /** Oublie toutes les réponses. */
  invaliderTout(): void;
}

/**
 * La garde du numéro gelé (comptes, spec du 2026-12-29), en cache court comme les deux autres et pour les mêmes raisons :
 * la fabrique la lit avant chaque envoi. Le gel ne s'écrit nulle part, il se calcule de l'offre du compte, elle-même en
 * cache trente secondes : après un changement de formule, un envoi peut partir ou être refusé à tort le temps de ces deux
 * fenêtres, et une campagne mise en pause à tort est reprise par le balayage. La lecture : `creerLectureGel`
 * (`src/comptes/gel.ts`).
 */
export function creerGardeNumeroGele(
  lire: (phoneNumberId: string) => Promise<boolean>,
  ttlMs: number = NUMERO_DELIE_TTL_MS,
  maintenant: () => number = Date.now,
): GardeNumeroGele {
  const cache = cacheCourt<boolean>(ttlMs, maintenant);
  return {
    estGele: (phoneNumberId) => cache.lire(phoneNumberId, () => lire(phoneNumberId)),
    invaliderTout: () => cache.invaliderPrefixe(''),
  };
}
