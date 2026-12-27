import { ACTIONS_JOURNAL } from '../../web/lib/partage/actions-journal';
import { numeroLisible } from '../crm/phone';
import { journaliser } from '../lib/journal';
import type { AgenceDeLEspace } from '../offres/offre.pg';
import type { AidesConnexion, SuiviAide } from './aide-connexion';
import type { ComptesApplication } from './comptes';
import type { ImageRecue } from './message';

/**
 * CE QUE L'ESPACE D'AIDE FAIT D'UNE RÉPONSE, avant que son agent la lise (Julien, 2026-12-23) :
 * - il répond à qui lui écrit, son numéro étant montré dans le panneau d'aide de la console, sur la page de connexion et dans
 *   l'e-mail d'aide (`numeroMontre`) ; il n'écrit jamais en premier (`src/application/aide-connexion.ts`) ;
 * - où en est la connexion de la personne se relit À CHAQUE MESSAGE et va sur sa fiche, que l'agent lit : sinon il
 *   raisonnerait sur l'écran d'il y a une heure, et demanderait à quelqu'un de relié où il bloque. 🔴 De qui écrit en premier,
 *   on ne sait rien, et on ne cherche pas : son numéro ne prouve pas quel espace est le sien ;
 * - la capture d'écran jointe est lue (`src/application/capture.ts`).
 */

/** Le champ de la fiche où l'agent lit l'état, en une phrase. */
export const CHAMP_ETAT = 'aide_connexion';

/** Qui écrit en premier : aucun espace ne se devine de son numéro, l'agent se présente et demande. */
export const PHRASE_INCONNU = 'Cette personne vous a écrit la première, depuis la console ou notre e-mail d’aide. Vous ne voyez rien de son compte : demandez-lui ce qu’elle cherche à faire.';

/** L'état en une phrase. `etape` porte la dernière étape de la fenêtre de Meta, avec les mots du journal. */
export function phraseDeConnexion(s: Omit<SuiviAide, 'tenantId'> & { relie: boolean; finiChezMeta: boolean }, maintenant: Date): string {
  if (s.relie) return 'Son numéro est relié : la connexion est finie.';
  if (s.finiChezMeta) {
    return 'Son numéro n’est pas encore relié, mais tout est fait du côté de Meta : il lui reste à rouvrir la page de connexion et à '
      + 'reprendre la connexion. Meta reprend en général ce qui est déjà rempli.';
  }
  if (s.etape === null) return 'Son numéro n’est pas relié. Aucune étape récente connue.';
  const minutes = s.at === null ? null : Math.max(0, Math.round((maintenant.getTime() - s.at.getTime()) / 60_000));
  const quand = minutes === null ? '' : minutes < 120 ? `, il y a ${minutes} min` : `, il y a ${Math.round(minutes / 60)} h`;
  const details = [s.ecran ? `écran ${s.ecran}` : null, s.code ? `code d’erreur ${s.code}` : null].filter((x) => x !== null).join(', ');
  return `Son numéro n’est pas encore relié. Dernière étape${quand} : ${ACTIONS_JOURNAL[s.etape]?.[0] ?? s.etape}${details ? ` (${details})` : ''}.`;
}

export interface AideEnReponse {
  espace: string;
  /** La personne à qui l'aide a écrit, et sa dernière étape ; `null` : elle écrit en premier. */
  suivi(waId: string): Promise<SuiviAide | null>;
  /** 🔴 Ne lève jamais : le message est déjà enregistré, l'agent doit répondre, avec ce qu'on aura pu lire. */
  preparer(suivi: SuiviAide | null, m: { waId: string; id: string; legende: string | null; image: ImageRecue | null }): Promise<void>;
}

export function creerAideEnReponse(d: {
  espace: string;
  aides: Pick<AidesConnexion, 'suivi'>;
  numeroRelie(tenantId: string): Promise<boolean>;
  /** L'espace a fini chez Meta sans que rien ne soit relié (`PgFinisChezMeta.depuis`), `null` sinon. */
  finiChezMeta(tenantId: string): Promise<Date | null>;
  ecrireChamps(tenantId: string, waId: string, champs: Record<string, string>): Promise<unknown>;
  /** Lire une capture ; `null` : aucun modèle qui lit les images, l'agent demande de recopier l'écran. */
  lireCapture: ((tenantId: string, m: { id: string; legende: string | null; image: ImageRecue }) => Promise<void>) | null;
  maintenant?: () => Date;
}): AideEnReponse {
  return {
    espace: d.espace,
    suivi: (waId) => d.aides.suivi(d.espace, waId),
    preparer: async (suivi, m) => {
      try {
        // Au-delà de trente jours, l'aide n'est plus reliée à son espace (la purge) : on ne sait plus rien de sa connexion.
        const etat = suivi === null ? PHRASE_INCONNU : suivi.tenantId === null ? 'Connexion trop ancienne pour être suivie : demandez-lui où elle en est.'
          : phraseDeConnexion({
            ...suivi, relie: await d.numeroRelie(suivi.tenantId), finiChezMeta: await d.finiChezMeta(suivi.tenantId) !== null,
          }, (d.maintenant ?? (() => new Date()))());
        await d.ecrireChamps(d.espace, m.waId, { [CHAMP_ETAT]: etat });
      } catch (err) {
        journaliser('error', 'aide_etat_non_ecrit', { tenantId: d.espace, err });
      }
      if (m.image !== null && d.lireCapture !== null) await d.lireCapture(d.espace, { id: m.id, legende: m.legende, image: m.image });
    },
  };
}

/**
 * Le numéro de l'assistant que le panneau d'aide, la page de connexion et l'e-mail d'aide montrent à cet espace, prêt à lire,
 * ou `null`. Lu sur le compte relié : un téléphone débranché ou une aide éteinte ne se montrent pas. Rien dans l'espace d'aide
 * lui-même, ni chez un marchand : son agence le suit, et l'assistant lui annoncerait nos prix.
 */
export async function numeroMontre(d: {
  espaceAide: string | null;
  agence(tenantId: string): Promise<AgenceDeLEspace>;
  comptes: Pick<ComptesApplication, 'parEspace'>;
}, tenantId: string): Promise<string | null> {
  if (d.espaceAide === null || tenantId === d.espaceAide) return null;
  if ((await d.agence(tenantId))?.role === 'marchand') return null;
  const compte = await d.comptes.parEspace(d.espaceAide);
  return compte?.statut === 'relie' ? numeroLisible(compte.numero) : null;
}
