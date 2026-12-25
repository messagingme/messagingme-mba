import { demandeOauthEchue } from '../auth/token';
import { journaliser } from '../lib/journal';
import { nomDuClient } from './autoriser';
import { nomAffichable } from './fiche-client';

/**
 * CE QUE LA PORTE OAUTH REFUSE LAISSE UNE TRACE : une inscription (`POST /oauth/register`) et une demande d'autorisation
 * que le consentement ne sait pas lire. Elles disent quelles applications frappent et pourquoi elles n'entrent pas.
 *
 * 🔴 CE SONT DES REQUÊTES ANONYMES, ET LEUR REFUS PRÉCÈDE LES PLAFONDS : une boucle de corps invalides écrirait une ligne
 * par requête. `TRACES_PAR_MINUTE` traces au plus par minute et par SORTE de trace, pour la copie entière (une seule
 * instance par serveur, `src/server.ts`), puis une ligne qui dit combien ont été tues. Par sorte, parce qu'une rafale
 * d'inscriptions refusées ne doit pas taire les demandes échues de la même minute : c'est quand quelqu'un frappe qu'on
 * veut lire les deux. Les sortes sont les messages écrits dans le code, jamais une valeur reçue.
 *
 * 🔴 ET RIEN DE CE QUI EST REÇU N'Y ENTRE TEL QUEL : ni corps, ni en-tête, ni adresse IP, ni adresse de retour entière (son
 * chemin peut porter un identifiant), ni jeton.
 */
export const TRACES_PAR_MINUTE = 60;
const FENETRE_MS = 60_000;

export interface TracesRefus {
  /** Écrit une trace, ou la compte comme tue. Ne lève jamais. `champs` n'est calculé que si la trace s'écrit. */
  noter(msg: string, champs: () => Record<string, unknown>): void;
}

export function creerTracesRefus(): TracesRefus {
  const ecrites = new Map<string, number>();
  let tues = 0;
  let finMs = Number.NEGATIVE_INFINITY;
  let minuterie: ReturnType<typeof setTimeout> | null = null;
  const direLesTues = (): void => {
    if (minuterie !== null) clearTimeout(minuterie);
    minuterie = null;
    if (tues === 0) return;
    const n = tues;
    tues = 0;
    journaliser('warn', 'oauth_traces_tues', { tues: n, parMinute: TRACES_PAR_MINUTE });
  };
  return {
    noter(msg, champs) {
      try {
        const t = Date.now();
        if (t >= finMs) {
          direLesTues();
          ecrites.clear();
          finMs = t + FENETRE_MS;
        }
        const deja = ecrites.get(msg) ?? 0;
        if (deja >= TRACES_PAR_MINUTE) {
          tues += 1;
          // La ligne part même si plus personne ne frappe à la minute suivante.
          if (minuterie === null) {
            minuterie = setTimeout(direLesTues, finMs - t);
            minuterie.unref?.();
          }
          return;
        }
        ecrites.set(msg, deja + 1);
        journaliser('warn', msg, champs());
      } catch {
        // Une trace perdue ne change rien à la réponse rendue.
      }
    },
  };
}

/** Combien d'adresses de retour une trace montre au plus : ce qu'une inscription valide peut en déclarer. */
const ADRESSES_MAX = 10;
/** Un schéma et un hôte se tronquent là : ils sont choisis par l'appelant, et une ligne de journal reste courte. */
const SCHEMA_MAX = 60;
const HOTE_MAX = 253;

/** Le schéma et l'hôte d'une adresse (`cursor://anysphere.cursor-mcp`), jamais son chemin, son port ni ses identifiants. */
export function schemaEtHote(adresse: string): string {
  try {
    const u = new URL(adresse);
    const schema = u.protocol.slice(0, SCHEMA_MAX);
    return u.hostname === '' ? schema : `${schema}//${u.hostname.slice(0, HOTE_MAX)}`;
  } catch {
    return 'illisible';
  }
}

/**
 * Ce qu'on garde d'une inscription refusée, lu sans confiance dans un corps que le schéma a pu refuser : le nom déclaré
 * nettoyé, le schéma et l'hôte de chaque adresse de retour, le code d'erreur rendu, et sa cause quand un même code en
 * a plusieurs.
 */
export function champsDInscription(corps: unknown, raison: string, cause?: string): Record<string, unknown> {
  const { client_name: nom, redirect_uris: retours } = (typeof corps === 'object' && corps !== null ? corps : {}) as {
    client_name?: unknown; redirect_uris?: unknown;
  };
  const adresses = Array.isArray(retours) && retours.every((a): a is string => typeof a === 'string') ? retours : [];
  return {
    nom: typeof nom === 'string' ? nomAffichable(nom) : null,
    retours: adresses.slice(0, ADRESSES_MAX).map(schemaEtHote),
    raison,
    ...(cause === undefined ? {} : { cause }),
  };
}

/**
 * Trace une demande d'autorisation illisible, sans que la réponse l'attende. « échue » : signée par nous, délai passé,
 * donc on peut dire quel client elle porte. « illisible » : tout le reste (forgée, tronquée, d'une adresse qui n'est
 * plus servie), dont rien ne sort. Elle ne rend rien : la route a déjà refusé.
 */
export async function tracerDemandeRatee(traces: TracesRefus, route: string | undefined, jeton: string, secret: string): Promise<void> {
  const echue = await demandeOauthEchue(jeton, secret).catch(() => null);
  traces.noter('oauth_demande_refusee', () => ({
    route: route ?? null,
    ...(echue
      ? { raison: 'échue', client: nomDuClient(echue), marque: echue.client?.marque ?? 'epingle' }
      : { raison: 'illisible' }),
  }));
}
