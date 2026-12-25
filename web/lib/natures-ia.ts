import type { CoutIa } from './api/stats';

/** Les parts du crédit IA débité, dans l'ordre de l'écran (`src/agent/natures-credit.ts`) : la carte des coûts, et les coûts d'une agence. */
export const NATURES_AFFICHEES = [
  { cle: 'agent', fr: 'Agents IA', en: 'AI agents' },
  { cle: 'essai', fr: 'Essais du bac à sable', en: 'Sandbox tests' },
  { cle: 'connaissance', fr: 'Préparation de la connaissance', en: 'Knowledge preparation' },
  { cle: 'transcription', fr: 'Transcription des vocaux', en: 'Voice message transcription' },
  { cle: 'traduction', fr: 'Traduction des conversations', en: 'Conversation translation' },
  { cle: 'accompagnement', fr: 'Accompagnement dans la console', en: 'Onboarding assistant' },
  { cle: 'analyse', fr: 'Analyse des conversations', en: 'Conversation analysis' },
  { cle: 'autre', fr: 'Autres', en: 'Other' },
] as const satisfies ReadonlyArray<{ cle: keyof NonNullable<CoutIa['parNature']>; fr: string; en: string }>;
