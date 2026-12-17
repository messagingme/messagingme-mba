import type { Emission } from '../emails-produit/emission';
import { journaliser } from '../lib/journal';
import type { EssaiATraiter } from './essai.pg';
import type { Offre } from './offres';

/**
 * LA FIN DE L'ESSAI SANS CARTE ET SON RAPPEL (2026-12-17, plan `docs/superpowers/plans/2026-12-17-essai-sans-carte.md`,
 * tâche A5). L'offre, elle, ne bascule pas ici : `offre_de_l_espace` lit la fin de l'essai, l'espace est en Free à la
 * seconde près. Ce balayage ne fait que les à-côtés, chacun réclamé en base par un seul `update` (rejoué, rien ne repart) :
 * - deux jours avant la fin, l'e-mail du rappel ;
 * - la fin passée, SI l'offre relue est Free (un espace qui vient de payer ne reçoit rien) : l'e-mail du retour en Free,
 *   l'alerte, et, s'il avait pris la ligne de crédit pendant un essai Pro, l'alerte de la résilier.
 *
 * 🔴 La ligne de crédit n'est PAS résiliée ici : sa fin de droit (`finDeDroitOption`) vit dans l'API, qui a Stripe, et le
 * worker ne l'a pas. Cas rare (un essai Pro qui l'a prise sans jamais payer la formule) : Julien la résilie à la main.
 */
export interface DepsFinEssai {
  reclamerUneFin(): Promise<EssaiATraiter | null>;
  reclamerUnRappel(): Promise<EssaiATraiter | null>;
  /** L'offre relue SANS cache : à la fin de l'essai, elle vient de changer. */
  offreDe(tenantId: string): Promise<Offre>;
  /** L'option de la ligne de crédit vivante de l'espace (`PgOptionsCreditStore.vivante`) ? */
  optionVivante(tenantId: string): Promise<boolean>;
  emettre(e: Emission): Promise<unknown>;
  alerter(texte: string, tenantId: string): Promise<void>;
  /** La page Offre de la console, où se paie la formule. */
  lienOffre: string;
}

const nom = (f: EssaiATraiter['formule']): string => (f === 'solo' ? 'Solo' : 'Pro');

/** Un passage : au plus `max` fins traitées, puis au plus `max` rappels. Rend ce qui a été fait, pour le journal. */
export async function balayerEssais(d: DepsFinEssai, max = 50): Promise<{ fins: number; rappels: number }> {
  let fins = 0;
  for (; fins < max; fins += 1) {
    const e = await d.reclamerUneFin();
    if (e === null) break;
    await traiterUneFin(d, e);
  }
  let rappels = 0;
  for (; rappels < max; rappels += 1) {
    const e = await d.reclamerUnRappel();
    if (e === null) break;
    await d.emettre({
      cle: 'essai_rappel', tenantId: e.tenantId, occasion: `essai-rappel:${e.finLe.toISOString()}`, a: 'admins',
      valeurs: { formule: nom(e.formule), date_fin_essai: e.finLe.toISOString(), lien_offre: d.lienOffre },
    });
  }
  return { fins, rappels };
}

async function traiterUneFin(d: DepsFinEssai, e: EssaiATraiter): Promise<void> {
  const offre = await d.offreDe(e.tenantId);
  // Il a payé (ou une offre posée à la main couvre l'espace) : l'essai a fini en formule payée, rien à dire.
  if (offre !== 'base') {
    journaliser('info', 'essai_fini_converti', { tenantId: e.tenantId, formule: e.formule, offre });
    return;
  }
  await d.emettre({
    cle: 'essai_fini', tenantId: e.tenantId, occasion: `essai-fini:${e.finLe.toISOString()}`, a: 'admins',
    valeurs: { formule: nom(e.formule), lien_offre: d.lienOffre },
  });
  const option = e.formule === 'pro' && (await d.optionVivante(e.tenantId));
  await d.alerter(`Essai ${nom(e.formule)} sans carte terminé sans paiement : espace ${e.tenantId}, revenu en Free.`
    // L'API la résilie dans les dix minutes (`finirLesOptionsDesEssais`), et alerte si Stripe ne confirme pas.
    + (option ? ' Il avait pris la ligne de crédit : l’API lui applique la fin de droit (résiliée chez Stripe, lignes arrêtées).' : ''), e.tenantId);
}
