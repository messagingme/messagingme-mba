/**
 * LES OPTIONS D'UNE AGENCE, au mois, sur son abonnement : `support`, ses demandes passent avant les autres ; `widget`, son nom sous le
 * widget WhatsApp de ses clients, qui n'en porte aucun sans elle. L'ordre est celui de l'écran, et des tableaux en base.
 */
export const OPTIONS_AGENCE = ['support', 'widget'] as const;
export type OptionAgence = (typeof OPTIONS_AGENCE)[number];
