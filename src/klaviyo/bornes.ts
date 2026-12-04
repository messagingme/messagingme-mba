/**
 * LES BORNES DE L'INTÉGRATION KLAVIYO (lot B, plan `docs/superpowers/plans/2026-12-04-klaviyo-lot-b-segments.md`), celles
 * des colonnes de la migration 0342. Le code qui écrit ces colonnes les respecte ; `tests/migration-0342.test.ts` tient
 * la migration égale à ces nombres.
 */

import { BORNES_SEGMENTS, MOTIF_ID_KLAVIYO as MOTIF_PARTAGE } from '../../web/lib/partage/segments';

/** Au plus autant de segments suivis par espace : la règle des segments Shopify, tenue par le module partagé. */
export const SEGMENTS_KLAVIYO_MAX = BORNES_SEGMENTS.segmentsKlaviyoMax;
/** Le nom d'un segment, coupé à cette longueur à l'écriture. */
export const NOM_SEGMENT_KLAVIYO_MAX = 255;
/** Un identifiant Klaviyo (segment ou profil) : des lettres et des chiffres, jamais un chemin ni une adresse. */
export const MOTIF_ID_KLAVIYO = MOTIF_PARTAGE;
/** Le curseur de la page suivante (`page[cursor]` de `links.next`). */
export const CURSEUR_KLAVIYO_MAX = 2000;
/** Le nom du compte Klaviyo, affiché sur la carte. */
export const COMPTE_KLAVIYO_MAX = 255;
/** Le texte de l'attestation, gardé tel que le marchand l'a vu. */
export const TEXTE_ATTESTATION_KLAVIYO_MAX = 1000;
/** Le message d'une synchronisation en échec, affiché sur la carte. */
export const MESSAGE_SYNCHRO_KLAVIYO_MAX = 500;
/** La clé privée une fois chiffrée (`ENCRYPTION_KEY`) : une clé `pk_` fait une quarantaine de caractères en clair. */
export const CLE_CHIFFREE_KLAVIYO_MAX = 2000;
/**
 * Les causes d'une suspension de la remontée des signaux (lot C, migration 0344, `tests/migration-0344.test.ts`) : `cle`, Klaviyo
 * a refusé la clé (401) ; `droits`, elle n'a pas le droit d'écrire des événements (403).
 */
export const CAUSES_REFUS_SIGNAUX_KLAVIYO = ['cle', 'droits'] as const;
export type CauseRefusSignauxKlaviyo = (typeof CAUSES_REFUS_SIGNAUX_KLAVIYO)[number];
