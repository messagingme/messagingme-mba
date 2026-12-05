import {
  CHAMP_ID_EVENEMENT, MORCEAUX_RESUME, TEXTE_SIGNAL_MAX, borneTexte, morceauxDuResume,
  type ChampEvenement, type ContenuSignal, type NomEvenement, type SignalComplet,
} from './types';

/**
 * LES CHAMPS D'UN ÉVÉNEMENT, tels qu'ils partent chez l'outil, QUEL QU'IL SOIT : la documentation publique promet les mêmes
 * noms et les mêmes valeurs pour tous (`types.ts`, `CHAMPS_EVENEMENT`). Écrits une fois, ici, pour les adaptateurs (Batch,
 * Klaviyo) : recopiés dans chacun, ils divergeraient sur une borne ou un champ oublié. `tests/signaux-batch.test.ts` tient
 * leur liste égale à celle du dictionnaire, `tests/signaux-klaviyo.test.ts` les propriétés Klaviyo égales aux attributs Batch.
 */

export type ValeurSignal = string | number | boolean;
/** Des valeurs avant nettoyage : `null` et `undefined` disent « absent ». */
export type Brut = Record<string, ValeurSignal | null | undefined>;
/** Les champs d'un événement, nommés par le dictionnaire : un nom qui n'y figure pas ne compile pas (`satisfies`). */
type Champs<N extends NomEvenement> = Partial<Record<ChampEvenement<N>, ValeurSignal | null>>;

/**
 * 🔴 Une adresse ne se coupe pas : coupée, elle mène ailleurs ou nulle part. Au-delà de la borne des textes, le champ est
 * omis (`propre` écarte `null`).
 */
const adresseEntiere = (v: string | null): string | null => (v !== null && v.length <= TEXTE_SIGNAL_MAX ? v : null);

/**
 * Retire ce qui ne s'écrit pas chez l'outil et borne les textes (`TEXTE_SIGNAL_MAX`, la borne du dictionnaire). L'absence
 * (`null`) et le texte vide sont écartés tous les deux : un outil refuserait un texte vide (Batch, attribut par attribut,
 * en « succès partiel »), ou l'ignorerait (Klaviyo).
 */
export function propre(o: Brut): Record<string, ValeurSignal> {
  const out: Record<string, ValeurSignal> = {};
  for (const [k, v] of Object.entries(o)) {
    if (v === null || v === undefined) continue;
    if (typeof v === 'string') {
      if (v.trim() === '') continue;
      out[k] = borneTexte(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

/** Les champs propres à chaque événement, sous les noms du dictionnaire : un champ renommé ou inventé ne compile pas. */
function champsDEvenement(c: ContenuSignal): Brut {
  switch (c.nom) {
    case 'em_message_delivered':
      return { canal: c.canal, origine: c.origine, send_id: c.sendId } satisfies Champs<'em_message_delivered'>;
    case 'em_message_read':
      return { canal: c.canal, origine: c.origine, send_id: c.sendId } satisfies Champs<'em_message_read'>;
    case 'em_message_failed':
      return { canal: c.canal, origine: c.origine, send_id: c.sendId, motif: c.motif, code_meta: c.codeMeta } satisfies Champs<'em_message_failed'>;
    case 'em_replied':
      return { canal: c.canal, bouton: c.bouton } satisfies Champs<'em_replied'>;
    case 'em_link_clicked':
      return { lien: c.lien, template: c.template, destination: adresseEntiere(c.destination) } satisfies Champs<'em_link_clicked'>;
    case 'em_opted_out':
      return { canal: c.canal, source: c.source } satisfies Champs<'em_opted_out'>;
    case 'em_conversation_analyzed':
      return {
        intent: c.analyse.intent,
        sentiment: c.analyse.sentiment,
        satisfaction: c.analyse.satisfaction,
        urgence: c.analyse.urgence,
        resolved: c.analyse.resolved,
        topic: c.analyse.topic,
        action_suggestion: c.analyse.actionSuggestion,
        handled_by: c.analyse.handledBy,
        exchanges_count: c.analyse.exchangesCount,
      } satisfies Champs<'em_conversation_analyzed'>;
    case 'em_risk_changed':
      return {
        niveau: c.niveau,
        ancien_niveau: c.ancienNiveau,
        score: c.score,
        // Des codes courts, séparés par des virgules : trois au plus, donc loin des 300 caractères.
        raisons: c.raisons.join(','),
      } satisfies Champs<'em_risk_changed'>;
  }
}

/**
 * Les champs d'un événement, nettoyés, avec son identifiant stable (`em_event_id`).
 * 🔴 Le résumé contient des propos du client : il ne part que si l'espace l'a demandé (`resume`), en morceaux de 300
 * caractères au plus (`summary_1` à `summary_3`, à recoller sans séparateur), le résumé pouvant atteindre 800.
 */
export function champsDuSignal(s: SignalComplet, o: { resume: boolean }): Record<string, ValeurSignal> {
  const c = s.contenu;
  const brut: Brut = { [CHAMP_ID_EVENEMENT]: s.id, ...champsDEvenement(c) };
  if (c.nom === 'em_conversation_analyzed' && o.resume && c.analyse.summary) {
    morceauxDuResume(c.analyse.summary).forEach((m, i) => {
      const cle = MORCEAUX_RESUME[i];
      if (cle !== undefined) brut[cle] = m;
    });
  }
  return propre(brut);
}
