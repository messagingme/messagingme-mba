import { asArray, asRecord, texteNonVide } from './json';
import { numeroBusinessDuChange, valeurEffective } from './change';
import { texteDeLEcho } from './echo-interactif';
import type { EspaceDuNumero } from './rattachement';
import type { EspacesPleins } from './espace-plein';
import { journaliser } from '../lib/journal';
import { auteurDeLEnvoi, type AuteurDuChangement } from '../inbox/evenements';
import type { OrigineMessage } from '../inbox/origine';
import type { ReponseTelephone } from '../evenements/reponse-telephone';

/**
 * CE QUE LE MARCHAND TAPE DANS SON APPLICATION WHATSAPP BUSINESS (coexistence, lot 2, tâche 5 du plan
 * `docs/superpowers/plans/2026-10-24-coexistence.md`). Meta l'envoie sous `field: 'smb_message_echoes'`, à plat :
 * `{from, to, id, timestamp, type, text: {body}}` (gabarit de la doc de Meta, `tests/webhooks-coexistence-abonnement.test.ts`).
 * Ce n'est PAS l'écho de l'agent de Meta (`standby.message_echoes`, lu par `./handover.ts`), ni un message du client.
 *
 * Chaque écho devient un message sortant `humain` de la conversation (Inbox et API), puis le fil passe à l'équipe :
 * l'agent IA et l'agent de Meta se retirent, comme quand un opérateur répond depuis la console. Une modification (`edit`) change
 * le texte du message déjà inscrit ; un retrait (`revoke`) ou une réaction sont journalisés, rien d'autre. Un inconnu devient une fiche qui compte dans la
 * limite de l'offre ; à la limite (la même porte que les entrants, `./espace-plein.ts`), rien n'est enregistré et les
 * administrateurs sont prévenus. Un média est enregistré sous sa légende ou son type entre crochets, sans téléchargement.
 *
 * Un message inscrit part enfin vers l'application du client qui s'y est abonnée (`message.sent_from_phone`, à partir du Solo) :
 * 🔴 en DERNIER, pour qu'un échec, que la boucle capture message par message, ne retienne ni l'écriture ni la remise du fil.
 */

/** Un écho du payload, avec l'espace de son numéro (`null` : numéro inconnu, ou aucun numéro lisible). */
export interface EchoCoexistence {
  tenantId: string | null;
  phoneNumberId: string | undefined;
  echo: Record<string, unknown>;
}

/** Les types qui ne sont pas un message à inscrire dans le fil. */
const NON_MESSAGES = new Set(['edit', 'revoke', 'reaction']);

export interface DepsEchosCoexistence {
  /** Ce message est-il déjà dans une conversation de l'espace ? (`creerDejaRecu`) Une redélivrance ne refait rien. */
  dejaRecu(tenantId: string, messageId: string): Promise<boolean>;
  /** 🔴 La porte d'un espace plein, la même que les entrants : un inconnu n'y entre pas, pas même par un écho. */
  espacesPleins: EspacesPleins;
  /** La fiche du destinataire, créée s'il est inconnu (`upsertFromInbound` : consentement inconnu, un STOP n'est pas levé). */
  ficheDuDestinataire(tenantId: string, waId: string): Promise<unknown>;
  inbox: {
    recordOutboundByWaId(tenantId: string, waId: string, msg: { body: string; messageId: string | null; type?: string; origine: OrigineMessage }): Promise<void>;
    /** Le texte corrigé d'un message déjà inscrit ; faux s'il n'y est pas. */
    corrigerMessageEnvoye(tenantId: string, messageId: string, texte: string): Promise<boolean>;
  };
  /** Le fil à l'équipe, le contact retiré de la liste de l'agent de Meta s'il y est (`ControleDuFil.reprendreLaMain`). */
  reprendreLaMain(tenantId: string, waId: string, par: AuteurDuChangement): Promise<'pris' | 'refuse'>;
  /** Le webhook `message.sent_from_phone` vers l'application du client (`creerEnvoiReponseTelephone`). */
  prevenirApplication(tenantId: string, m: ReponseTelephone): Promise<unknown>;
}

/** L'instant de l'écho (`timestamp`, en secondes) ; à défaut, celui du traitement. */
function instantDeLEcho(echo: Record<string, unknown>): string {
  const s = Number(echo['timestamp']);
  return new Date(Number.isInteger(s) && s > 0 && s < 1e11 ? s * 1000 : Date.now()).toISOString();
}

/** Les échos de l'application dans un payload, rattachés à leur espace par la lecture unique du job. */
export async function lireLesEchosCoexistence(payload: unknown, espaceDe: EspaceDuNumero): Promise<EchoCoexistence[]> {
  const echos: EchoCoexistence[] = [];
  for (const entryRaw of asArray(asRecord(payload)['entry'])) {
    for (const changeRaw of asArray(asRecord(entryRaw)['changes'])) {
      const change = asRecord(changeRaw);
      if (texteNonVide(change['field']) !== 'smb_message_echoes') continue;
      const value = valeurEffective(change['value']);
      const liste = asArray(value['message_echoes']);
      if (liste.length === 0) continue;
      const phoneNumberId = numeroBusinessDuChange(value);
      let tenantId: string | null = null;
      if (phoneNumberId) {
        try {
          tenantId = await espaceDe(phoneNumberId);
        } catch (err) {
          journaliser('error', 'echo_application_espace_illisible', { err, phoneNumberId });
          continue;
        }
      }
      for (const echo of liste) echos.push({ tenantId, phoneNumberId, echo: asRecord(echo) });
    }
  }
  return echos;
}

/**
 * Traite les échos, un par un : l'échec de l'un est journalisé et n'emporte pas les suivants. Isolé par l'appelant
 * (`tenter`) : rien ici ne fait rejouer le job webhook partagé.
 */
export async function traiterEchosCoexistence(echos: readonly EchoCoexistence[], deps: DepsEchosCoexistence): Promise<void> {
  for (const e of echos) {
    try {
      await traiterUnEcho(e, deps);
    } catch (err) {
      journaliser('error', 'echo_application_echec', { tenantId: e.tenantId, phoneNumberId: e.phoneNumberId ?? null, messageId: texteNonVide(e.echo['id']) ?? null, err });
    }
  }
}

async function traiterUnEcho({ tenantId, phoneNumberId, echo }: EchoCoexistence, deps: DepsEchosCoexistence): Promise<void> {
  const messageId = texteNonVide(echo['id']) ?? null;
  const type = texteNonVide(echo['type']) ?? 'unknown';
  // Un client qui masque son numéro n'a pas de `to` : son identifiant WhatsApp (BSUID) le désigne, comme à la réception.
  const waId = texteNonVide(echo['to']) ?? texteNonVide(echo['to_user_id']);
  if (!tenantId || !waId || !messageId) {
    journaliser('info', 'echo_application_inattribuable', { phoneNumberId: phoneNumberId ?? null, tenantId, messageId, aUnDestinataire: waId !== undefined });
    return;
  }
  const correction = asRecord(echo['edit']);
  const vise = texteNonVide(correction['original_message_id']);
  const corrige = texteNonVide(asRecord(asRecord(correction['message'])['text'])['body']);
  if (type === 'edit' && vise && corrige && await deps.inbox.corrigerMessageEnvoye(tenantId, vise, corrige)) return;
  if (NON_MESSAGES.has(type)) {
    journaliser('info', 'echo_application_ignore', { tenantId, messageId, type });
    return;
  }
  if (await deps.dejaRecu(tenantId, messageId)) return;

  // Une lecture en échec laisse passer, comme pour les entrants : une limite commerciale ne coupe jamais la réception.
  const refus = await deps.espacesPleins.refuses(tenantId, [waId]).catch((err: unknown) => {
    journaliser('warn', 'espace_plein_illisible', { tenantId, err });
    return null;
  });
  if (refus?.waIds.has(waId)) {
    journaliser('info', 'echo_application_ecarte_espace_plein', { tenantId, messageId, cause: refus.cause });
    // Un espace gelé (comptes) n'est pas plein : personne n'est prévenu.
    if (refus.cause === 'plein') {
      await deps.espacesPleins.prevenir(tenantId, refus.limite).catch((err: unknown) => {
        journaliser('error', 'espace_plein_alerte_impossible', { tenantId, err });
      });
    }
    return;
  }

  await deps.ficheDuDestinataire(tenantId, waId);
  // Le texte simple, sinon la légende d'une image, un lieu, un message interactif ; sinon le type entre crochets.
  const texte = texteNonVide(asRecord(echo['text'])['body']);
  await deps.inbox.recordOutboundByWaId(tenantId, waId, { body: texte ?? texteDeLEcho(echo) ?? `[${type}]`, messageId, type, origine: 'humain' });
  // Après l'écriture : le message reste inscrit même si Meta refuse de retirer le contact de la liste de son agent.
  if ((await deps.reprendreLaMain(tenantId, waId, auteurDeLEnvoi('humain', null))) === 'refuse') {
    journaliser('warn', 'echo_application_reprise_refusee', { tenantId, messageId });
  }
  // Le texte ou la légende du média, jamais nos mentions entre crochets : l'application du client lit `message_type`.
  const texteEnvoye = texte ?? texteNonVide(asRecord(echo[type])['caption']) ?? null;
  await deps.prevenirApplication(tenantId, { waId, messageId, type, texte: texteEnvoye, le: instantDeLEcho(echo) });
}
