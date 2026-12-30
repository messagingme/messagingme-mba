import { asArray, asRecord, texteNonVide } from '../webhooks/json';
import { numeroBusinessDuChange, valeurEffective } from '../webhooks/change';
import { contentOf, estUneAnnonceDAlbum } from '../webhooks/inbound';
import { classifyWaId } from '../crm/identity';

/**
 * LA LECTURE DE L'HISTORIQUE WHATSAPP (spec `docs/superpowers/specs/2026-12-22-import-historique-whatsapp-design.md`) :
 * ce que Meta envoie des conversations d'avant la connexion d'un numéro en coexistence. Pur : ni base, ni réseau.
 */

/** Les deux champs de webhook de l'import : les conversations, et le carnet d'adresses du téléphone. */
export type ChampHistorique = 'history' | 'smb_app_state_sync';

const estChampHistorique = (v: unknown): v is ChampHistorique => v === 'history' || v === 'smb_app_state_sync';

export interface MorceauRecu {
  phoneNumberId: string;
  champ: ChampHistorique;
  valeur: unknown;
}

/**
 * Sort d'un payload tout ce qui vient de l'historique. 🔴 Les médias de l'historique arrivent dans `value.messages[]`,
 * comme un message neuf, et `extractInbound` ne regarde pas le champ : laissés dans la file, l'agent IA répondrait à une
 * photo de l'autre semaine. Un change d'historique sans numéro lisible est donc écarté lui aussi, jamais rendu à la file.
 * `reste` : `null` quand il ne reste rien à traiter ; le MÊME objet quand il n'y avait rien à sortir.
 */
export function separerHistorique(payload: unknown): { reste: unknown; morceaux: MorceauRecu[] } {
  const racine = asRecord(payload);
  const entrees = asArray(racine['entry']);
  const duChamp = (c: unknown): boolean => estChampHistorique(asRecord(c)['field']);
  if (!entrees.some((e) => asArray(asRecord(e)['changes']).some(duChamp))) return { reste: payload, morceaux: [] };

  const morceaux: MorceauRecu[] = [];
  const gardees: unknown[] = [];
  for (const entree of entrees) {
    const changes = asArray(asRecord(entree)['changes']);
    for (const brut of changes) {
      const change = asRecord(brut);
      const champ = change['field'];
      if (!estChampHistorique(champ)) continue;
      const phoneNumberId = numeroBusinessDuChange(valeurEffective(change['value']));
      if (phoneNumberId !== undefined) morceaux.push({ phoneNumberId, champ, valeur: change['value'] });
    }
    const autres = changes.filter((c) => !duChamp(c));
    if (autres.length > 0) gardees.push({ ...asRecord(entree), changes: autres });
  }
  return { reste: gardees.length > 0 ? { ...racine, entry: gardees } : null, morceaux };
}

export interface MessageLu {
  id: string;
  direction: 'in' | 'out';
  type: string;
  corps: string;
  envoyeLe: Date;
}

export interface FilLu {
  /** Le numéro de la personne, en chiffres : la clé `wa_id` de l'Inbox. */
  waId: string;
  messages: MessageLu[];
}

/** Le contenu d'un média, qui remplace le `media_placeholder` du même identifiant. */
export interface MediaLu {
  id: string;
  type: string;
  corps: string;
}

export interface MorceauLu {
  fils: FilLu[];
  medias: MediaLu[];
  /** L'avancement annoncé par Meta, 0 à 100 ; `null` : pas annoncé. 100 ne vaut que sur la dernière phase (`PRESQUE_FINI`). */
  progression: number | null;
  /** Le code d'erreur de Meta : `2593109` quand le client a refusé le partage sur son téléphone. */
  refus: number | null;
  /** Les personnes qui cachent leur numéro (nom d'utilisateur WhatsApp), par identifiant : comptées, pas reprises. */
  sansNumero: string[];
}

/** Les phases de Meta : 0 (le dernier jour), 1 (jusqu'à 90 jours), 2 (jusqu'à 180). */
const DERNIERE_PHASE = 2;
/**
 * 100 % annoncés sur une autre phase que la dernière. Meta ne dit pas si `progress` compte l'import entier ou la phase en
 * cours : clore dessus jetterait les conversations des phases suivantes, donc l'écriture attend plus longtemps.
 */
export const PRESQUE_FINI = 99;

/** Ce qui n'est pas un message à relire dans un fil. */
const NON_MESSAGES = new Set(['reaction', 'edit', 'revoke']);

const chiffres = (v: unknown): string => (typeof v === 'string' ? v.replace(/\D/g, '') : '');

function lireContenu(m: Record<string, unknown>): { type: string; corps: string } {
  const type = texteNonVide(m['type']) ?? 'inconnu';
  return { type, corps: type === 'media_placeholder' ? '[média]' : contentOf(m).body ?? `[${type}]` };
}

function lireMessage(brut: unknown, numeroEntreprise: string): MessageLu | null {
  const m = asRecord(brut);
  const id = texteNonVide(m['id']);
  const secondes = Number(m['timestamp'] ?? '');
  if (id === undefined || !(secondes > 0) || NON_MESSAGES.has(String(m['type'])) || estUneAnnonceDAlbum(m)) return null;
  const envoyeLe = new Date(secondes * 1000);
  if (Number.isNaN(envoyeLe.getTime())) return null;
  const direction = numeroEntreprise !== '' && chiffres(m['from']) === numeroEntreprise ? 'out' : 'in';
  return { id, direction, ...lireContenu(m), envoyeLe };
}

/** Un webhook `history`, conversations ou média. Ne lève jamais : ce qui est illisible est laissé de côté. */
export function lireMorceau(valeur: unknown): MorceauLu {
  const v = asRecord(valeur);
  const numeroEntreprise = chiffres(asRecord(v['metadata'])['display_phone_number']);
  const lu: MorceauLu = { fils: [], medias: [], progression: null, refus: null, sansNumero: [] };

  for (const brut of asArray(v['history'])) {
    const h = asRecord(brut);
    for (const e of asArray(h['errors'])) {
      const code = Number(asRecord(e)['code']);
      if (Number.isInteger(code)) lu.refus = code;
    }
    const { progress, phase } = asRecord(h['metadata']);
    const p = Number(progress ?? NaN);
    if (p >= 0 && p <= 100) {
      const avancement = p === 100 && Number(phase ?? NaN) !== DERNIERE_PHASE ? PRESQUE_FINI : Math.floor(p);
      lu.progression = Math.max(lu.progression ?? 0, avancement);
    }

    for (const brutFil of asArray(h['threads'])) {
      const t = asRecord(brutFil);
      const messages = asArray(t['messages'])
        .map((m) => lireMessage(m, numeroEntreprise))
        .filter((m): m is MessageLu => m !== null);
      if (messages.length === 0) continue;
      const waId = [t['id'], asRecord(t['context'])['wa_id']].map(chiffres).find((n) => classifyWaId(n).phoneE164 !== undefined);
      if (waId === undefined) lu.sansNumero.push(texteNonVide(asRecord(t['context'])['user_id']) ?? '');
      else lu.fils.push({ waId, messages });
    }
  }
  for (const brut of asArray(v['messages'])) {
    const m = asRecord(brut);
    const id = texteNonVide(m['id']);
    if (id !== undefined) lu.medias.push({ id, ...lireContenu(m) });
  }
  return lu;
}

/** Les noms du carnet d'adresses (webhook `smb_app_state_sync`), par numéro en chiffres. */
export function lireNoms(valeur: unknown): Map<string, string> {
  const noms = new Map<string, string>();
  for (const brut of asArray(asRecord(valeur)['state_sync'])) {
    const s = asRecord(brut);
    const c = asRecord(s['contact']);
    const numero = chiffres(c['phone_number']);
    const nom = (texteNonVide(c['full_name']) ?? texteNonVide(c['first_name']) ?? '').trim();
    if (s['action'] === 'add' && numero !== '' && nom !== '') noms.set(numero, nom);
  }
  return noms;
}

/** Ce qu'il faut savoir d'un fil pour le choisir et l'écrire, sans garder ses messages en mémoire. */
export interface ResumeFil {
  waId: string;
  dernierLe: Date;
  apercu: string;
  /** Le dernier message REÇU de la personne : un STOP y désabonne sa fiche. */
  dernierRecu: string | null;
}

/**
 * La part de la limite de contacts que l'import peut remplir (décision de Julien) : le reste accueille les nouveaux clients.
 * 🔴 Au moins 80 % : l'import franchit ainsi le seuil de l'e-mail « vous approchez de votre limite » (`SEUILS_LIMITES`).
 */
const PART_DE_LA_LIMITE = 0.9;

/** Les fiches que l'import peut encore créer ; `null` : l'offre n'a pas de limite. */
export function placesPourImport(limite: number | null, comptees: number): number | null {
  return limite === null ? null : Math.max(0, Math.floor(limite * PART_DE_LA_LIMITE) - comptees);
}

/**
 * Les conversations à reprendre : plus récentes que la conservation de l'offre, les plus récentes d'abord, jusqu'au nombre
 * de places. Une personne qui a déjà sa fiche n'en prend pas.
 */
export function choisirFils(
  fils: readonly ResumeFil[],
  o: { depuis: Date | null; places: number | null; connus: ReadonlySet<string> },
): ResumeFil[] {
  let places = o.places ?? Infinity;
  return [...fils]
    .filter((f) => o.depuis === null || f.dernierLe >= o.depuis)
    .sort((a, b) => b.dernierLe.getTime() - a.dernierLe.getTime())
    .filter((f) => {
      if (o.connus.has(f.waId)) return true;
      if (places <= 0) return false;
      places -= 1;
      return true;
    });
}
