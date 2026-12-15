import { waIdOfTarget } from '../crm/identity';
import { journaliser } from '../lib/journal';

/**
 * LA LECTURE DE LA FENÊTRE GRATUITE (plan docs/superpowers/plans/2026-12-15-budget-messages-meta.md, lot 2, et sa
 * relecture) : le dernier message entrant WhatsApp d'un contact, d'où la garde tire la gratuité d'un utilitaire
 * (`fenetreOuverte`, `./budget.ts`), dans les deux régimes.
 *
 * - Le contact se cherche sous le wa_id de sa conversation (`waIdOfTarget`, la règle de tout le dépôt) : « +4915… »
 *   devient « 4915… ». Sans elle, la gratuité s'éteindrait en silence.
 * - 🔴 Meta ouvre la fenêtre entre UN numéro d'entreprise et le client, et nos fils ne disent pas à quel numéro de
 *   l'espace il a écrit (une conversation par espace et par contact). Un espace à plusieurs numéros n'a donc jamais de
 *   fenêtre gratuite : un rappel parti du numéro B à un client qui a écrit au numéro A serait facturé par Meta.
 * - Une panne de lecture vaut « fenêtre fermée » : le message est compté à son prix, comme avant la fenêtre, et l'envoi
 *   ne tombe pas pour une lecture accessoire.
 */
export interface DepsDernierEntrant {
  numerosDeLEspace(tenantId: string): Promise<readonly unknown[]>;
  dernierEntrantWhatsapp(tenantId: string, waId: string): Promise<Date | null>;
}

export function creerDernierEntrant(d: DepsDernierEntrant): (tenantId: string, destinataire: string) => Promise<Date | null> {
  return async (tenantId, destinataire) => {
    try {
      if ((await d.numerosDeLEspace(tenantId)).length !== 1) return null;
      return await d.dernierEntrantWhatsapp(tenantId, waIdOfTarget(destinataire));
    } catch (err) {
      journaliser('warn', 'budget_meta_fenetre_illisible', { err, tenantId });
      return null;
    }
  };
}
