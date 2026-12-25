import type { AlertesAgence } from '../emails-produit/alertes';
import { SEUIL_CREDIT_BAS_MICRO_EUR } from '../emails-produit/alertes';
import { journaliser } from '../lib/journal';
import { compteDeLAgence, gestesDuMois, type EtatDuCompte } from './prix';
import type { PgComptesAgenceStore } from './mois.pg';

export interface DepsPasseAgences {
  comptes: Pick<PgComptesAgenceStore, 'tous' | 'compte' | 'regler'>;
  alertes: AlertesAgence;
}

const JOUR_MS = 86_400_000;

/**
 * Prévient une agence de ce que son crédit ne paie plus : sept jours avant la première échéance qu'il ne couvre pas, la veille, puis
 * quand un client est passé en Free. Un mois débité peut aussi vider le crédit qui paie l'IA de tous : le débit d'un tour le dit déjà, pas
 * celui d'un mois. Tout se lit sur le compte, donc un arrêt du worker n'en perd aucune ; un e-mail déjà parti ne repart
 * qu'après une recharge (`creerAlertesAgence`).
 */
export async function prevenirLAgence(alertes: AlertesAgence, e: EtatDuCompte, maintenant: Date): Promise<void> {
  if (e.suspendue) return;
  const perdus = e.clients.filter((c) => c.sansCredit);
  if (perdus.length > 0) await alertes.clientsEnFree(e.tenantId, perdus);
  if (e.iaOuverte && e.soldeMicroEur < SEUIL_CREDIT_BAS_MICRO_EUR) await alertes.iaBientotArretee(e.tenantId, e.soldeMicroEur);
  const { manque } = compteDeLAgence(e);
  if (manque === null) return;
  const reste = manque.le.getTime() - maintenant.getTime();
  if (reste <= 7 * JOUR_MS) await alertes.creditBientot(e.tenantId, manque, reste <= JOUR_MS ? 1 : 7);
}

/**
 * LA PASSE DES AGENCES (0389), chaque minute : débiter les mois commencés, finir ceux qui ne se renouvellent pas. Un numéro qui vient de se
 * relier et une recharge qui vient d'arriver n'ont pas d'autre déclencheur : le client retrouve sa formule dans la minute. Seule une agence
 * où il y a quelque chose à faire prend ses verrous. L'échec de l'une n'arrête pas les autres. `prevenir` : dire aussi ce qui approche.
 */
export async function passerLesAgences(d: DepsPasseAgences, prevenir: boolean, maintenant = new Date()): Promise<number> {
  let faits = 0;
  for (const e of await d.comptes.tous()) {
    try {
      const aFaire = gestesDuMois(e, maintenant).length > 0;
      if (aFaire) faits += (await d.comptes.regler(e.tenantId)).length;
      if (!aFaire && !prevenir) continue;
      const apres = aFaire ? await d.comptes.compte(e.tenantId) : e;
      if (apres !== null) await prevenirLAgence(d.alertes, apres, maintenant);
    } catch (err) {
      journaliser('error', 'agence_mois_impossible', { tenantId: e.tenantId, err });
    }
  }
  return faits;
}
