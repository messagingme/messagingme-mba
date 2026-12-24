import type { Comptage, CompteurDebit } from '../db/debit';
import { sha256Hex } from '../lib/signature';

/**
 * LES PLAFONDS DE LA PORTE DU CHAT, comptés au total des copies de l'API (`compteurs_debit`). La porte est publique : derrière un
 * message, il y a un agent IA que le client paie, et derrière un nouveau visiteur, une place parmi ses contacts.
 *
 * Un visiteur nouveau se compte par RÉSEAU et par ESPACE : beaucoup de téléphones sortent par une même adresse d'opérateur, et un
 * site très fréquenté ne doit pas fermer le chat d'un autre. 0 retire la fenêtre. Une base muette fait lever l'appel : la file où le
 * message irait est dans la même base.
 */
export interface PlafondsDuChat {
  messagesParMinute: number;
  messagesParJour: number;
  fichiersParJour: number;
  nouveauxParReseau: number;
  nouveauxParEspace: number;
}

const MINUTE_MS = 60_000;
const HEURE_MS = 60 * MINUTE_MS;

async function tient(compteur: Pick<CompteurDebit, 'compter'>, comptages: readonly (Comptage & { max: number })[]): Promise<boolean> {
  const actifs = comptages.filter((c) => c.max > 0);
  return actifs.length === 0 || (await compteur.compter(actifs)).accepte;
}

/** Ce visiteur peut-il envoyer un message de plus ? Oui : il est compté. */
export function unMessageDePlus(compteur: Pick<CompteurDebit, 'compter'>, p: PlafondsDuChat, visiteurId: string): Promise<boolean> {
  return tient(compteur, [
    { cle: `chat.minute|${visiteurId}`, dureeMs: MINUTE_MS, max: p.messagesParMinute },
    { cle: `chat.jour|${visiteurId}`, dureeMs: 24 * HEURE_MS, max: p.messagesParJour },
  ]);
}

/** Et un fichier de plus, en plus de compter comme un message ? */
export function unFichierDePlus(compteur: Pick<CompteurDebit, 'compter'>, p: PlafondsDuChat, visiteurId: string): Promise<boolean> {
  return tient(compteur, [{ cle: `chat.fichier.jour|${visiteurId}`, dureeMs: 24 * HEURE_MS, max: p.fichiersParJour }]);
}

/** Cet espace peut-il recevoir un visiteur de plus, depuis ce réseau (`reseauDuClient`) ? Oui : il est compté. */
export function unVisiteurDePlus(compteur: Pick<CompteurDebit, 'compter'>, p: PlafondsDuChat, tenantId: string, reseau: string): Promise<boolean> {
  return tient(compteur, [
    { cle: `chat.nouveau.reseau|${tenantId}|${sha256Hex(reseau)}`, dureeMs: HEURE_MS, max: p.nouveauxParReseau },
    { cle: `chat.nouveau.espace|${tenantId}`, dureeMs: HEURE_MS, max: p.nouveauxParEspace },
  ]);
}
