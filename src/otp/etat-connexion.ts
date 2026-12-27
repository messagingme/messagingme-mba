import { createHash } from 'node:crypto';
import type { DestinationNumeroFourni, PgNumerosFournisStore } from './store.pg';
import type { PgAbonnementsNumeroStore, StatutAbonnement } from '../stripe/abonnements.pg';
import type { ComptesApplication, StatutCompte } from '../application/comptes';
import type { PhoneNumberRecord } from '../account/types';
import type { Devise } from '../../web/lib/partage/devises';

/**
 * OÙ EN EST LA CONNEXION DU NUMÉRO D'UN ESPACE (lot 3c, livraison A). Une seule lecture, pour la page `/brancher`
 * (`GET /tenants/:tenantId/connexion-numero`) et pour l'outil d'attente de Claude Code (`watch_whatsapp_connection`) :
 * l'écran et le terminal ne peuvent pas dire deux choses différentes.
 */
/**
 * Le numéro de Meta relié à l'espace, tel que la connexion le lit (`numeroConnecteDe`). `coupee` : Meta a coupé sa
 * coexistence (`account_update`, `src/webhooks/coupures-coexistence.ts`) ; il reste relié chez nous, délié, et seule une
 * nouvelle coexistence le rend : la garde du lien, `start_whatsapp_connection` et la suite de l'attente le
 * traitent comme non connecté, l'attribution d'un numéro fourni comme connecté (un espace n'a qu'un numéro).
 */
export type NumeroConnecte = { chiffres: string; aActiver: boolean; paiementBloque?: boolean; coexistence?: true; coupee?: true; raisonCoupure?: string };

/**
 * Le numéro de l'espace est-il ACTIF pour la garde du lien de Claude (`makeRequireAdminOuLien`, qui meurt à la connexion) ?
 * Relié, activé, et pas coupé : une coexistence coupée par Meta doit pouvoir se refaire par ce lien.
 */
export function numeroActifPourLeLien(n: Pick<NumeroConnecte, 'aActiver' | 'coupee'> | null): boolean {
  return n !== null && !n.aActiver && n.coupee !== true;
}

export interface EtatConnexion {
  /** Le numéro de la réserve attribué à l'espace, au format que le client tape dans la fenêtre de Meta (`+44...`). */
  fourni: string | null;
  /** Le dernier code capté pour ce numéro depuis son attribution, dans la fenêtre de `codeDeLEspace` (15 minutes). */
  code: { code: string; recuLe: string } | null;
  /**
   * Un code a été capté pour le numéro fourni depuis son attribution ET depuis que sa destination a été retenue, SANS
   * autre borne de temps (`codeCapteDepuisLAttribution`) : le numéro a été vérifié sur la voie choisie. Dit seulement
   * quand c'est vrai.
   */
  codeDejaCapte?: true;
  /**
   * L'application WhatsApp vient d'appeler le numéro fourni alors que l'espace ne l'a pas destiné à l'application
   * (`appelDeLApplicationRecent`, lot 1 du 2026-11-17) : le numéro a été tapé dans une application WhatsApp au lieu de la
   * fenêtre de Meta. Son code n'est jamais montré ; la page et Claude disent d'utiliser la fenêtre. Dit seulement quand c'est vrai.
   */
  appelApplication?: true;
  /**
   * Où va le numéro fourni (migration 0280) : la fenêtre de Meta (`api`) ou l'application WhatsApp Business
   * (`application`), retenue à la réponse sur la page (`POST /numero-fourni/destination`). Absente : inconnue.
   */
  destination?: DestinationNumeroFourni;
  /**
   * Le numéro WhatsApp relié à l'espace, en chiffres (`''` si son affichage est inconnu). `aActiver` : relié, mais Meta
   * ne l'a pas encore activé (`status` lu et différent de `CONNECTED`, la règle de l'Accueil) ; il n'est pas « connecté ».
   * `paiementBloque` : Meta bloque le compte pour son moyen de paiement (migration 0231, relevé du balayage des statuts).
   * `coexistence` : relié en coexistence, le numéro restant dans l'application WhatsApp Business (migration 0253).
   * `coupee` : Meta a coupé cette coexistence (`NumeroConnecte`).
   */
  connecte: NumeroConnecte | null;
  /** L'abonnement du numéro fourni (livraison B) : son statut et la fin de la période payée, `null` sans abonnement. */
  abonnement: { statut: StatutAbonnement; periodeFin: string | null } | null;
  /**
   * L'offre de l'espace inclut le numéro fourni (la grille : le Pro, le Business, l'Entreprise) : la page l'obtient sans
   * payer. Le nom reste celui du lot 6 (B2b), que la console et Claude lisent déjà.
   */
  inclusDansLePro: boolean;
  /**
   * Le Pro de l'espace est en essai (lot 2 du 2026-11-17) : le numéro n'y est pas inclus, il se paie 3,50 €, déduits de la
   * première facture du Pro. La page et Claude le disent à côté du paiement. Dit seulement quand c'est vrai.
   */
  essaiPro?: true;
  /** La devise où l'espace paie ce numéro (`tenants.devise`), pour en écrire le prix. Dite seulement hors de l'euro. */
  devise?: Devise;
  /**
   * Le compte de l'application WhatsApp Business de l'espace (filière application, 2026-10-22) ; absent sans compte, et
   * l'état est alors celui de la filière API. Relié, il vaut « connecté », sous son numéro.
   */
  application?: { statut: StatutCompte; numero: string };
  /**
   * LA FENÊTRE DE META EST REVENUE SANS RETOUR (2026-12-15) : l'heure de la dernière (`ACTIONS_SANS_RETOUR`, le contact
   * perdu ou la page quittée pendant la fenêtre, signalés par la page) depuis moins d'une heure, la durée d'un lien. Fermée par la croix, ou coupée de la page par un écran de Meta :
   * la page affiche « Reprendre la connexion », et Claude, qui attend dans le terminal, doit le dire aussi. Dite seulement
   * tant qu'aucun numéro de Meta n'est relié (ou que sa coexistence est coupée) : une connexion réussie la fait taire.
   */
  fenetreSansRetour?: string;
  /**
   * LA FENÊTRE OUVERTE SUR LE CHEMIN API POUR UN NUMÉRO DE L'APPLICATION (2026-12-17) : l'heure de la dernière fenêtre
   * fermée par Meta sur #3441072 ou #3441070 depuis moins d'une heure. Le numéro sert dans l'application WhatsApp
   * Business : il se relie en coexistence, et l'attente doit le dire. Dite tant qu'aucun numéro n'est relié.
   */
  numeroDeLApplication?: string;
  /**
   * TOUT EST FAIT CHEZ META, ET RIEN N'EST RELIÉ CHEZ NOUS : l'heure où Meta l'a annoncé (`src/account/fini-chez-meta.ts`). Il
   * reste à rouvrir la page et à reprendre la connexion. Dite tant qu'aucun numéro n'est relié.
   */
  finiChezMeta?: string;
}

/** Combien de temps un échec de la fenêtre de Meta reste dit : la durée d'un lien de connexion. */
export const FENETRE_SANS_RETOUR_DITE_MS = 60 * 60_000;

export interface DepsEtatConnexion {
  numeros: Pick<PgNumerosFournisStore, 'numeroDeLEspace' | 'codeDeLEspace' | 'codeCapteDepuisLAttribution' | 'destinationDeLEspace' | 'appelDeLApplicationRecent'>;
  /** Le numéro de Meta de l'espace (`numeroConnecteDe`). */
  numeroConnecte(tenantId: string): Promise<NumeroConnecte | null>;
  abonnements: Pick<PgAbonnementsNumeroStore, 'deLEspace'>;
  /**
   * L'offre de l'espace inclut-elle le numéro fourni (`limites.numeroInclus`, spec du 2026-10-27, sauf un Pro en essai) ?
   * Et son Pro est-il en essai (lot 2 du 2026-11-17) ?
   */
  offre: { numeroInclus(tenantId: string): Promise<boolean>; essaiPro(tenantId: string): Promise<boolean> };
  /** La devise de l'espace (`PgDevisesStore.lire`). */
  deviseDe(tenantId: string): Promise<Devise>;
  /** Le compte de la filière application. Requis : sans lui, un compte relié ne serait jamais dit connecté. */
  application: { comptes: Pick<ComptesApplication, 'parEspace'> };
  /**
   * La dernière fenêtre de Meta revenue sans retour depuis `FENETRE_SANS_RETOUR_DITE_MS`, `null` sans elle
   * (`PgAuditStore.derniere` sur `ACTIONS_SANS_RETOUR`). Requise : sans elle, Claude attendrait en silence.
   */
  fenetreSansRetour(tenantId: string): Promise<Date | null>;
  /**
   * La dernière fenêtre fermée sur #3441072 ou #3441070 depuis `FENETRE_SANS_RETOUR_DITE_MS`, `null` sans elle
   * (`PgAuditStore.derniereErreurFenetre`, codes `CODES_NUMERO_DE_L_APPLICATION`). Requise, comme la précédente.
   */
  erreurNumeroDeLApplication(tenantId: string): Promise<Date | null>;
  /** L'espace a fini chez Meta sans que rien ne soit relié (`PgFinisChezMeta.depuis`), `null` sinon. */
  finiChezMeta(tenantId: string): Promise<Date | null>;
}

/** Les erreurs de la fenêtre de Meta qui disent « ce numéro sert dans l'application » (`NUMERO_DE_L_APPLICATION`). */
export const CODES_NUMERO_DE_L_APPLICATION = ['3441072', '3441070'] as const;

/**
 * Le numéro de Meta d'un espace tel que la page du lien, sa garde (qui meurt à la connexion) et Claude le lisent, depuis
 * sa ligne (`PgPhoneStatusStore.getPhoneNumber`) : ses chiffres, « à activer » (un statut lu et différent de
 * `CONNECTED`, la règle de l'Accueil), sa carte bloquée chez Meta (migration 0231) et la coexistence (migration 0253),
 * dite seulement quand elle est vraie. 🔴 Un numéro en coexistence n'est jamais « à activer » : rien ne doit pousser vers
 * un `/register`, que les gestes d'activation refusent d'ailleurs (`NUMERO_EN_COEXISTENCE`). `null` sans numéro.
 */
export function numeroConnecteDe(
  pn: Pick<PhoneNumberRecord, 'displayPhoneNumber' | 'status' | 'wabaPaiementBloque' | 'coexistence' | 'coexistenceCoupeeLe' | 'coexistenceCoupureRaison'> | null,
): NumeroConnecte & { paiementBloque: boolean } | null {
  if (!pn) return null;
  return {
    chiffres: (pn.displayPhoneNumber ?? '').replace(/[^0-9]/g, ''),
    aActiver: pn.coexistence !== true && pn.status != null && pn.status !== 'CONNECTED',
    paiementBloque: pn.wabaPaiementBloque === true,
    ...(pn.coexistence === true ? { coexistence: true as const } : {}),
    // La coupure n'a de sens qu'en coexistence : une date laissée sur un numéro relié autrement ne dit rien.
    ...(pn.coexistence === true && pn.coexistenceCoupeeLe ? { coupee: true as const, ...(pn.coexistenceCoupureRaison ? { raisonCoupure: pn.coexistenceCoupureRaison } : {}) } : {}),
  };
}

export async function lireEtatConnexion(deps: DepsEtatConnexion, tenantId: string): Promise<EtatConnexion> {
  const [n, connecteMeta, a, inclus, essaiPro, compte, retenue, sansRetour, deLApplication, devise, fini] = await Promise.all([
    deps.numeros.numeroDeLEspace(tenantId), deps.numeroConnecte(tenantId), deps.abonnements.deLEspace(tenantId),
    deps.offre.numeroInclus(tenantId), deps.offre.essaiPro(tenantId), deps.application.comptes.parEspace(tenantId),
    deps.numeros.destinationDeLEspace(tenantId), deps.fenetreSansRetour(tenantId), deps.erreurNumeroDeLApplication(tenantId),
    deps.deviseDe(tenantId), deps.finiChezMeta(tenantId),
  ]);
  const connecte = connecteMeta ?? (compte?.statut === 'relie' ? { chiffres: compte.numero, aActiver: false } : null);
  // Un numéro de Meta relié prime sur un vieux compte de l'application (`filiereDe`) : l'état est alors celui de l'API.
  const application = connecteMeta === null && compte ? { statut: compte.statut, numero: compte.numero } : null;
  // Les codes ne se lisent que pour un numéro attribué : les deux lectures les bornent à l'attribution. 🔴 Le code « déjà
  // capté » l'est AUSSI à la destination retenue (relecture du lot) : un code reçu par la fenêtre de Meta avant que la
  // personne ne choisisse l'application ne prouve aucun compte dans l'application.
  const [c, deja, appelApplication] = n
    ? await Promise.all([
      deps.numeros.codeDeLEspace(tenantId),
      deps.numeros.codeCapteDepuisLAttribution(tenantId, retenue?.depuis ?? null),
      deps.numeros.appelDeLApplicationRecent(tenantId),
    ])
    : [null, false, false];
  return {
    fourni: n ? `+${n.numero}` : null,
    code: c ? { code: c.code, recuLe: c.recuLe.toISOString() } : null,
    ...(deja ? { codeDejaCapte: true as const } : {}),
    ...(appelApplication ? { appelApplication: true as const } : {}),
    ...(retenue ? { destination: retenue.destination } : {}),
    connecte,
    abonnement: a ? { statut: a.statut, periodeFin: a.periodeFin ? a.periodeFin.toISOString() : null } : null,
    inclusDansLePro: inclus,
    ...(essaiPro && !inclus ? { essaiPro: true as const } : {}),
    ...(devise !== 'eur' ? { devise } : {}),
    ...(application ? { application } : {}),
    // Un numéro relié (et pas coupé), de Meta ou par l'application, clôt le parcours : l'échec d'avant ne dit plus rien
    // (relecture du lot 1 : un compte de l'application relié se disait connecté ET « pas encore relié »).
    ...(sansRetour && (connecte === null || connecte.coupee === true) ? { fenetreSansRetour: sansRetour.toISOString() } : {}),
    ...(deLApplication && connecte === null ? { numeroDeLApplication: deLApplication.toISOString() } : {}),
    ...(fini && connecte === null ? { finiChezMeta: fini.toISOString() } : {}),
  };
}

/** Le mode que le serveur signe dans le lien (`lienDuServeur`, `src/mcp/connexion-numero.ts`) pour reprendre un numéro fourni pas encore relié. */
export type ModeDeReprise = 'fourni' | 'fourni_application' | 'coexistence';

/**
 * COMMENT REPRENDRE UN NUMÉRO FOURNI (plan 2026-11-06, vécu par Johan) : la seule étape qui reste, calculée ici pour que ni
 * Claude ni le client n'aient à la deviner. Mis dans l'application et déjà vérifié (un code capté depuis l'attribution) :
 * son compte de l'application existe, il reste à le GARDER par la fenêtre de Meta (`coexistence`). Mis dans
 * l'application sans code : créer ce compte (`fourni_application`). Par la fenêtre de Meta : `fourni`. `null` : rien à
 * reprendre (pas de numéro fourni, ou un numéro déjà relié), ou une destination inconnue.
 */
export function modeDeReprise(e: Pick<EtatConnexion, 'fourni' | 'connecte' | 'codeDejaCapte' | 'destination'>): ModeDeReprise | null {
  if (e.fourni === null || e.connecte !== null) return null;
  if (e.destination === 'application') return e.codeDejaCapte ? 'coexistence' : 'fourni_application';
  if (e.destination === 'api') return 'fourni';
  return null;
}

/**
 * L'empreinte d'un état : elle change à chaque étape (numéro attribué, code reçu, un second code, numéro connecté), et
 * reste la même pour le même état. Claude la rend à l'appel suivant pour attendre le prochain changement. Opaque : elle
 * ne laisse pas lire le code.
 */
export function empreinteEtat(e: EtatConnexion): string {
  const forme = JSON.stringify([
    e.fourni, e.code?.recuLe ?? null, e.code?.code ?? null, e.connecte?.chiffres ?? null, e.connecte?.aActiver ?? null,
    e.abonnement?.statut ?? null, e.application?.statut ?? null,
    // L'appel de l'application hors de sa voie (lot 1 du 2026-11-17) : Claude, qui attend, doit le voir arriver.
    ...(e.appelApplication === true ? ['appel_application'] : []),
    // La coexistence (migration 0253), ajoutée seulement quand elle est vraie : l'empreinte de tout autre état ne bouge pas.
    ...(e.connecte?.coexistence === true ? ['coexistence'] : []),
    // Sa coupure par Meta, de même : Claude, qui attend la nouvelle coexistence, doit la voir se lever.
    ...(e.connecte?.coupee === true ? ['coupee'] : []),
    // La fenêtre de Meta revenue sans retour (2026-12-15), par son heure : l'attente se réveille une fois par échec.
    ...(e.fenetreSansRetour !== undefined ? ['sans_retour', e.fenetreSansRetour] : []),
    // Le numéro de l'application refusé sur le chemin API (2026-12-17), par son heure, de même.
    ...(e.numeroDeLApplication !== undefined ? ['de_l_application', e.numeroDeLApplication] : []),
    // Fini chez Meta sans retour, par l'heure de l'annonce, de même.
    ...(e.finiChezMeta !== undefined ? ['fini_chez_meta', e.finiChezMeta] : []),
  ]);
  return createHash('sha256').update(forme).digest('hex').slice(0, 16);
}
