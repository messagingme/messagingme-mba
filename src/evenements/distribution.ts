import { schemaJobSignaux, type NomEvenement, type Signal, type SignalComplet } from '../signaux/types';
import { PRIORITE_SIGNAL } from '../signaux/emetteur';
import { TYPE_DU_SIGNAL, donneesDuSignal, enveloppe, idEvenement, type MessageRecu, type TypeAbonnable, type TypeEvenement } from './types';
import type { JobEnvoi } from './envoi';
import { EVENEMENT_MESSAGE_RECU, concerneAbonnement, corpsPourIa, type FiltreIa, type MessagePourIa } from './abonnements-ia';

/**
 * LA DISTRIBUTION DES WEBHOOKS SORTANTS (lot 12, livraison A) : le premier étage. Elle reçoit les signaux d'un espace
 * par le bus existant (`creerEmetteur`, une destination de plus), relit les adresses actives, complète et FIGE chaque
 * événement, écrit une ligne d'envoi par couple (événement, adresse) et enfile l'envoi de chacune.
 *
 * - Le contenu est figé ici : un réessai renvoie le même corps, octet pour octet, pas l'état de la fiche plus tard.
 * - Une ligne par (adresse, événement), unique en base : un message que Meta redélivre (même identifiant) ou une
 *   distribution rejouée n'envoie pas deux fois (`creerEnvois` ne rend que les lignes neuves).
 * - Au-delà de l'offre, les adresses les plus récentes sont gelées ici, sans rien écrire en base (retour en Base).
 * - Un type que personne ne veut n'est même pas complété : aucune lecture pour rien.
 * - Une IA abonnée (0395) reçoit le même message sous un AUTRE corps, celui du protocole MCP, dans la limite de son offre à
 *   elle : ni les adresses du client ni ses abonnements ne se gèlent l'un l'autre.
 */
export const FILE_EVENEMENTS_DISTRIBUTION = 'evenements-distribution';

export interface AdresseDestinataire {
  id: string;
  types: readonly string[];
  /**
   * Le filtre d'un abonnement d'IA et sa personne, `null` pour une adresse du client. Requis : une lecture qui l'oublierait
   * enverrait à l'IA le corps d'un webhook, et la compterait parmi les adresses.
   */
  ia: { filtre: FiltreIa; userId: string } | null;
  /**
   * Son rang parmi celles du même genre qui reçoivent dans le COMPTE de l'espace, la plus ancienne d'abord, à partir de 1
   * (`RANG_SQL`). C'est lui que la limite de l'offre compare : dans un compte à plusieurs numéros, la première adresse
   * d'un numéro peut être la troisième du compte.
   */
  rang: number;
}

export interface LigneEnvoi {
  tenantId: string;
  adresseId: string;
  evenementId: string;
  type: TypeEvenement;
  contactId: string | null;
  corps: string;
}

/** Un abonnement d'IA parmi les destinataires. */
type AbonneIa = AdresseDestinataire & { ia: { filtre: FiltreIa; userId: string } };

export interface DepsDistribution {
  /** 🔴 Filtré sur l'espace : les adresses ACTIVES, la plus ancienne d'abord (c'est l'ordre du gel par l'offre). */
  adresses(tenantId: string): Promise<AdresseDestinataire[]>;
  limiteAdresses(tenantId: string): Promise<number | null>;
  /** Le nombre d'abonnements d'IA servis par l'offre (`limites.abonnementsIa`), `null` = sans limite, 0 = fermé. */
  limiteAbonnementsIa(tenantId: string): Promise<number | null>;
  /**
   * La personne d'un abonnement dépasse-t-elle les places de l'offre (`GelMembres`) ? Elle n'a plus la console ni `/mcp` : son
   * IA ne reçoit plus rien non plus.
   */
  membreGele(tenantId: string, userId: string): Promise<boolean>;
  espaceVerrouille(tenantId: string): Promise<boolean>;
  completer(tenantId: string, s: Signal): Promise<SignalComplet | null>;
  /** Le message d'un contact, pour `message.received`. `null` = introuvable (purgé) : l'événement part sans le texte. */
  messageRecu(tenantId: string, messageId: string): Promise<MessageRecu | null>;
  /**
   * L'offre donne-t-elle la publicité d'un message (`referral`) à l'application ? À partir du Solo (décision de Julien du
   * 2026-12-29). Lue seulement quand le message en porte une.
   */
  pubOuverte(tenantId: string): Promise<boolean>;
  /** Le même, pour une IA abonnée. Lu seulement quand l'espace en a une. `null` = introuvable : rien ne part. */
  messagePourIa(tenantId: string, messageId: string): Promise<MessagePourIa | null>;
  /** Insère les lignes et rend celles qui sont NEUVES (les autres existaient déjà : rien à renvoyer). */
  creerEnvois(lignes: readonly LigneEnvoi[]): Promise<Array<{ id: string; type: string }>>;
  enfiler(job: JobEnvoi, priorite: number): Promise<void>;
}

/** La priorité d'un envoi : celle du signal qui l'a fait naître (les accusés d'une campagne passent derrière les gestes). */
function prioriteDuType(type: string): number {
  const nom = (Object.keys(TYPE_DU_SIGNAL) as NomEvenement[]).find((n) => TYPE_DU_SIGNAL[n] === type);
  return nom === undefined ? 1 : PRIORITE_SIGNAL[nom];
}

/** Ce que la distribution d'un événement d'ESPACE lit et écrit : les mêmes adresses, le même gel, les mêmes lignes. */
export type DepsDistributionEspace = Pick<DepsDistribution, 'adresses' | 'limiteAdresses' | 'espaceVerrouille' | 'creerEnvois' | 'enfiler'>;

/** Les plus anciennes dans la limite, par leur rang dans le compte : le gel, le même à la distribution et à l'envoi. */
const dansLaLimite = <T extends { rang: number }>(lignes: readonly T[], limite: number | null): readonly T[] =>
  (limite === null ? lignes : lignes.filter((l) => l.rang <= limite));

/**
 * Les adresses qu'un espace sert : aucune s'il est verrouillé, les actives sinon, les plus anciennes dans la limite de
 * l'offre (le gel du retour en Base). Partagé par les signaux et les événements d'espace : un seul gel. Les abonnements d'IA
 * en sortent, à part et entiers : seule la distribution des messages les sert, avec leur limite.
 */
async function adressesServies(
  deps: DepsDistributionEspace, tenantId: string,
): Promise<{ adresses: readonly AdresseDestinataire[]; abonnements: readonly AbonneIa[] }> {
  const rien = { adresses: [], abonnements: [] };
  if (await deps.espaceVerrouille(tenantId)) return rien;
  const toutes = await deps.adresses(tenantId);
  if (toutes.length === 0) return rien;
  const siennes = toutes.filter((a) => a.ia === null);
  return {
    adresses: siennes.length === 0 ? [] : dansLaLimite(siennes, await deps.limiteAdresses(tenantId)),
    abonnements: toutes.filter((a): a is AbonneIa => a.ia !== null),
  };
}

/**
 * Un événement qui ne naît pas d'un signal (lot 13, domaine 3, livraison C : `template.status_changed`, sans contact ;
 * les actions de l'agent IA, `agent.action`, avec le sien) : figé, écrit une fois par adresse qui a coché son type, puis
 * enfilé. `ev.id` doit être stable pour un même fait : la ligne d'envoi est unique par (adresse, événement), donc un fait
 * redélivré ne part pas deux fois. Rend le nombre d'envois neufs.
 */
export async function distribuerEvenementEspace(
  deps: DepsDistributionEspace,
  tenantId: string,
  ev: { id: string; type: TypeAbonnable; le: string; data: Record<string, unknown>; contactId?: string | null },
): Promise<number> {
  const destinataires = (await adressesServies(deps, tenantId)).adresses.filter((a) => a.types.includes(ev.type));
  if (destinataires.length === 0) return 0;
  const corps = JSON.stringify(enveloppe({ id: ev.id, type: ev.type, le: ev.le, tenantId, data: ev.data }));
  const lignes = destinataires.map((a): LigneEnvoi => ({
    tenantId, adresseId: a.id, evenementId: ev.id, type: ev.type, contactId: ev.contactId ?? null, corps,
  }));
  const neufs = await deps.creerEnvois(lignes);
  for (const neuf of neufs) await deps.enfiler({ tenantId, envoiId: neuf.id, tentative: 0 }, prioriteDuType(neuf.type));
  return neufs.length;
}

/** Les abonnements d'IA qui reçoivent vraiment : dans la limite de l'offre, sans ceux d'un membre gelé par elle. */
async function abonnesServis(deps: DepsDistribution, tenantId: string, tous: readonly AbonneIa[]): Promise<readonly AbonneIa[]> {
  if (tous.length === 0) return [];
  const servis = dansLaLimite(tous, await deps.limiteAbonnementsIa(tenantId));
  const geles = await Promise.all(servis.map((a) => deps.membreGele(tenantId, a.ia.userId)));
  return servis.filter((_a, i) => !geles[i]);
}

/** Le message d'un contact, tel que l'application le reçoit : sans sa publicité quand l'offre ne la donne pas. */
async function messageDeLApplication(deps: DepsDistribution, tenantId: string, messageId: string): Promise<MessageRecu | null> {
  const m = await deps.messageRecu(tenantId, messageId);
  return m?.pub && !(await deps.pubOuverte(tenantId)) ? { ...m, pub: null } : m;
}

/**
 * Le message d'un contact, tel que l'IA le reçoit. Une conversation neuve peut naître avant sa fiche (le premier message RCS d'un
 * inconnu) : la fiche se retrouve alors par le numéro. 🔴 Sans elle, la ligne d'envoi garderait le texte et le numéro d'une
 * personne que l'effacement de sa fiche ne retrouverait pas.
 */
async function messageDeLIa(deps: DepsDistribution, tenantId: string, s: Signal, messageId: string): Promise<MessagePourIa | null> {
  const m = await deps.messagePourIa(tenantId, messageId);
  if (m === null || m.contactId !== null) return m;
  const fiche = (await deps.completer(tenantId, s))?.contact;
  return fiche === undefined ? m : { ...m, contactId: fiche.contactId, contact: fiche.nom ?? m.contact };
}

export function creerTravailDistribution(deps: DepsDistribution): (data: unknown) => Promise<void> {
  return async (data) => {
    const lu = schemaJobSignaux.safeParse(data);
    if (!lu.success) {
      const i = lu.error.issues[0];
      throw new Error(`evenements-distribution : payload invalide (${i ? `${i.path.join('.')} ${i.message}` : 'forme'})`);
    }
    const { tenantId, signaux } = lu.data;
    const { adresses, abonnements: tous } = await adressesServies(deps, tenantId);
    const abonnements = await abonnesServis(deps, tenantId, tous);
    if (adresses.length === 0 && abonnements.length === 0) return;

    const lignes: LigneEnvoi[] = [];
    for (const s of signaux) {
      const type = TYPE_DU_SIGNAL[s.nom];
      if (type === EVENEMENT_MESSAGE_RECU && s.nom === 'em_replied' && s.messageId !== undefined && abonnements.length > 0) {
        const m = await messageDeLIa(deps, tenantId, s, s.messageId);
        const concernes = m === null ? [] : abonnements.filter((a) => concerneAbonnement(a.ia.filtre, m));
        if (m !== null && concernes.length > 0) {
          const id = idEvenement(s.id);
          const corps = corpsPourIa({ eventId: id, le: s.le, message: m });
          for (const a of concernes) lignes.push({ tenantId, adresseId: a.id, evenementId: id, type, contactId: m.contactId, corps });
        }
      }
      const destinataires = adresses.filter((a) => a.types.includes(type));
      if (destinataires.length === 0) continue;
      const complet = await deps.completer(tenantId, s);
      if (complet === null) continue;
      const message = s.nom === 'em_replied' && s.messageId !== undefined ? await messageDeLApplication(deps, tenantId, s.messageId) : null;
      const id = idEvenement(s.id);
      const corps = JSON.stringify(enveloppe({ id, type, le: s.le, tenantId, data: donneesDuSignal(s, complet, message) }));
      for (const a of destinataires) {
        lignes.push({ tenantId, adresseId: a.id, evenementId: id, type, contactId: complet.contact.contactId, corps });
      }
    }
    if (lignes.length === 0) return;

    for (const neuf of await deps.creerEnvois(lignes)) {
      await deps.enfiler({ tenantId, envoiId: neuf.id, tentative: 0 }, prioriteDuType(neuf.type));
    }
  };
}
