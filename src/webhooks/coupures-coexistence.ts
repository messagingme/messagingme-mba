import { asArray, asRecord, texteNonVide } from './json';
import { journaliser } from '../lib/journal';
import type { CoupureMarquee } from '../account/numero-delie.pg';

/**
 * QUAND META COUPE LA COEXISTENCE (tâche 6 du lot 2 du plan `docs/superpowers/plans/2026-10-24-coexistence.md`). Meta
 * coupe la liaison entre l'application WhatsApp Business et l'API, par exemple après environ 14 jours sans ouvrir
 * l'application, et l'annonce par le webhook `account_update` du compte WhatsApp, abonné depuis le lot 1 :
 *  - `PARTNER_REMOVED`, sa raison dans `disconnection_info.reason` (`PRIMARY_INACTIVITY`, `COMPANION_INACTIVITY`...) ;
 *  - `ACCOUNT_OFFBOARDED`, le compte quitte la plateforme ;
 *  - `ACCOUNT_RECONNECTED`, il revient : la coupure se lève.
 * Référence : https://developers.facebook.com/docs/whatsapp/cloud-api/webhooks/reference/account_update (payloads relevés
 * le 2026-10-25 dans `tests/webhooks-coexistence-abonnement.test.ts`). Le compte se lit dans `value.waba_info.waba_id`
 * (la forme relevée en production sur `PARTNER_ADDED`), sinon dans `entry.id`.
 *
 * Une coupure ne vaut que pour un numéro relié EN COEXISTENCE (`couperCoexistence` ne touche rien d'autre) : il est délié
 * et marqué coupé, ses campagnes WhatsApp passent en pause, et les administrateurs reçoivent la marche à suivre, une fois
 * par coupure : tout de suite sur `PARTNER_REMOVED` ; sur `ACCOUNT_OFFBOARDED`, seulement si la coupure tient encore trente
 * minutes après (`balayerCoupures`, `src/emails-produit/coupure-coexistence.ts`).
 *
 * `PARTNER_ADDED` annonce un compte qu'un client vient de nous partager. S'il n'est à aucun espace, il dit que ce client a fini
 * chez Meta (`src/account/fini-chez-meta.ts`) ; s'il est déjà à un espace, c'est une reconnexion, et rien ne se passe. Les autres
 * événements d'une connexion (`MM_LITE_TERMS_SIGNED`...) sont ignorés en silence, sauf un événement inconnu, journalisé en
 * entier pour qu'on apprenne sa forme.
 */

/** Les événements qui coupent une coexistence. */
export const EVENEMENTS_COUPURE: ReadonlySet<string> = new Set(['PARTNER_REMOVED', 'ACCOUNT_OFFBOARDED']);
/** Celui des deux dont l'e-mail attend : le compte parti revient souvent de lui-même en quelques minutes. */
const EVENEMENT_DEPART = 'ACCOUNT_OFFBOARDED';
/** L'événement qui la rétablit. */
export const EVENEMENT_RECONNEXION = 'ACCOUNT_RECONNECTED';
/** L'événement d'un compte qu'un client vient de nous partager. */
export const EVENEMENT_PARTAGE = 'PARTNER_ADDED';
/**
 * Les événements du compte RELEVÉS en production à chaque connexion d'un numéro (journal du 2026-11-06), jamais journalisés
 * comme inconnus. Tout autre événement (une restriction, une violation...) est journalisé en entier : on ne tait que ce qu'on a vu.
 */
const EVENEMENTS_CONNUS: ReadonlySet<string> = new Set([EVENEMENT_PARTAGE, 'PARTNER_APP_INSTALLED', 'MM_LITE_TERMS_SIGNED', 'WEBHOOK_CONFIG_UPDATED']);

/** Un `account_update` du payload : le compte qu'il nomme, son événement, et la raison d'une coupure. */
export interface EvenementDuCompte {
  /** Les identifiants candidats du compte WhatsApp, du plus sûr au moins sûr (`waba_info.waba_id`, puis `entry.id`). */
  comptes: string[];
  evenement: string;
  raison: string | null;
  /** La valeur entière, pour le journal d'un événement inconnu (elle ne porte aucune donnée de contact). */
  valeur: Record<string, unknown>;
}

/** Les `account_update` d'un payload, dans l'ordre. Fonction pure. */
export function lireLesEvenementsDuCompte(payload: unknown): EvenementDuCompte[] {
  const sortie: EvenementDuCompte[] = [];
  for (const entryRaw of asArray(asRecord(payload)['entry'])) {
    const entry = asRecord(entryRaw);
    for (const changeRaw of asArray(entry['changes'])) {
      const change = asRecord(changeRaw);
      if (texteNonVide(change['field']) !== 'account_update') continue;
      const valeur = asRecord(change['value']);
      const evenement = texteNonVide(valeur['event']);
      if (!evenement) continue;
      const comptes = [texteNonVide(asRecord(valeur['waba_info'])['waba_id']), texteNonVide(entry['id'])]
        .filter((c, i, t): c is string => c !== undefined && t.indexOf(c) === i);
      sortie.push({ comptes, evenement, raison: texteNonVide(asRecord(valeur['disconnection_info'])['reason']) ?? null, valeur });
    }
  }
  return sortie;
}

export interface DepsCoupuresCoexistence {
  /** L'espace d'un compte WhatsApp (`espaceDuCompteWhatsapp`), `null` s'il n'est à aucun espace. */
  espaceDuCompte(wabaId: string): Promise<string | null>;
  /** Délie et marque coupé le numéro en coexistence de l'espace (`PgNumeroDelieStore.couperCoexistence`), avec la raison de Meta. */
  couperCoexistence(tenantId: string, raison: string | null): Promise<CoupureMarquee | null>;
  /** Lève la coupure (`PgNumeroDelieStore.leverCoupure`). */
  leverCoupure(tenantId: string): Promise<boolean>;
  /** Prévient les administrateurs tout de suite, une fois par coupure (`direLaCoupure`, l'e-mail `coexistence_coupee`). */
  prevenir(tenantId: string, coupure: CoupureMarquee, raison: string | null): Promise<void>;
  /** Un compte partagé qui n'est à aucun espace : marque celui qui attend, s'il est seul (`marquerFiniChezMeta`). */
  finiChezMeta(comptes: readonly string[]): Promise<void>;
}

/**
 * Traite les événements du compte, un par un : l'échec de l'un est journalisé et n'emporte pas les suivants. Isolé par
 * l'appelant (`tenter`) : rien ici ne fait rejouer le job webhook partagé, et une coupure redélivrée est sans effet de plus.
 */
export async function traiterCoupuresCoexistence(evenements: readonly EvenementDuCompte[], deps: DepsCoupuresCoexistence): Promise<void> {
  for (const e of evenements) {
    const coupure = EVENEMENTS_COUPURE.has(e.evenement);
    if (e.evenement === EVENEMENT_PARTAGE) {
      try {
        if (await espaceDesComptes(e.comptes, deps) === null) await deps.finiChezMeta(e.comptes);
      } catch (err) {
        journaliser('error', 'account_update_echec', { comptes: e.comptes, evenement: e.evenement, err });
      }
      continue;
    }
    if (!coupure && e.evenement !== EVENEMENT_RECONNEXION) {
      if (!EVENEMENTS_CONNUS.has(e.evenement)) journaliser('info', 'account_update_inconnu', { comptes: e.comptes, evenement: e.evenement, valeur: e.valeur });
      continue;
    }
    try {
      const tenantId = await espaceDesComptes(e.comptes, deps);
      if (!tenantId) {
        journaliser('info', 'account_update_compte_inconnu', { comptes: e.comptes, evenement: e.evenement });
        continue;
      }
      if (!coupure) {
        if (await deps.leverCoupure(tenantId)) journaliser('info', 'coexistence_reconnectee', { tenantId, evenement: e.evenement });
        continue;
      }
      const marquee = await deps.couperCoexistence(tenantId, e.raison);
      // Hors coexistence (un partenaire retiré d'un numéro relié autrement) : rien n'est écrit, ni prévenu (plan, tâche 6).
      if (!marquee) {
        journaliser('info', 'account_update_hors_coexistence', { tenantId, evenement: e.evenement, raison: e.raison });
        continue;
      }
      journaliser('warn', 'coexistence_coupee', {
        tenantId, phoneNumberId: marquee.phoneNumberId, evenement: e.evenement, raison: e.raison,
        campagnesEnPause: marquee.campagnesEnPause, coupeeLe: marquee.coupeeLe.toISOString(),
      });
      if (e.evenement === EVENEMENT_DEPART) continue;
      try {
        await deps.prevenir(tenantId, marquee, e.raison);
      } catch (err) {
        // La coupure est écrite : l'écran et Claude la disent. Seul l'e-mail manque, journalisé ; le balayage le reprend.
        journaliser('error', 'coexistence_coupee_email_impossible', { tenantId, err });
      }
    } catch (err) {
      journaliser('error', 'account_update_echec', { comptes: e.comptes, evenement: e.evenement, err });
    }
  }
}

/** Le premier compte candidat rattaché à un espace. */
async function espaceDesComptes(comptes: readonly string[], deps: Pick<DepsCoupuresCoexistence, 'espaceDuCompte'>): Promise<string | null> {
  for (const c of comptes) {
    const t = await deps.espaceDuCompte(c);
    if (t) return t;
  }
  return null;
}
