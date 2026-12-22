import { journaliser } from '../lib/journal';
import { ErreurGraph, estJetonRefuse, estRefusDeMeta } from '../meta/graph';
import type { TypeSynchronisation } from '../meta/embedded-signup';
import type { PgHistoriqueWhatsAppStore } from './store.pg';

/**
 * LE PASSAGE DE L'IMPORT DE L'HISTORIQUE WHATSAPP, chaque minute : demander à Meta l'historique des numéros qui y ont droit,
 * puis écrire ce qui est arrivé. L'offre est relue à chaque passage, donc un client Free qui prend le Solo dans les 24
 * heures est servi, quel que soit le chemin qui l'y a mené.
 */
export interface DepsPasseHistorique {
  store: Pick<PgHistoriqueWhatsAppStore,
    'expirer' | 'abandonner' | 'reclamerUneDemande' | 'relacher' | 'clore' | 'reclamerUneEcriture' | 'finaliser'>;
  /** Le jeton Meta du compte (`MetaCredentialsResolver.resolveForWaba`). */
  jeton(wabaId: string): Promise<string>;
  demander(phoneNumberId: string, jeton: string, type: TypeSynchronisation): Promise<void>;
  /** L'exploitation : l'espace et des nombres, jamais le contenu d'une conversation. */
  alerter(cle: string, texte: string): void;
}

/** Note une demande d'import à la connexion d'un numéro, pour les seuls espaces de la liste d'essai (lot 1). */
export function noteurDHistorique(
  store: Pick<PgHistoriqueWhatsAppStore, 'noter'>, espaces: ReadonlySet<string>,
): (tenantId: string, phoneNumberId: string) => Promise<void> {
  return async (tenantId, phoneNumberId) => {
    if (espaces.has(tenantId)) await store.noter(tenantId, phoneNumberId);
  };
}

/**
 * Meta n'a pas regardé la demande : jeton refusé, ou débit dépassé (429, et les codes 4 et 80007 de Graph). Elle reste
 * donc entière, et repart au passage suivant. Rien d'autre n'entre ici : redemander après une demande ACCEPTÉE rendrait un
 * refus qui viderait l'import en cours.
 */
function demandeIntacte(err: unknown): boolean {
  return estJetonRefuse(err) || (err instanceof ErreurGraph && (err.status === 429 || err.code === 4 || err.code === 80007));
}

export async function passerHistoriques(d: DepsPasseHistorique): Promise<{ demandees: number; finies: number; closes: number }> {
  const r = { demandees: 0, finies: 0, closes: 0 };

  const expirees = await d.store.expirer();
  if (expirees > 0) journaliser('info', 'historique_whatsapp_expire', { demandes: expirees });
  for (const a of await d.store.abandonner()) {
    r.closes += 1;
    d.alerter(`historique-whatsapp:${a.phoneNumberId}`, a.etat === 'refusee'
      ? `Historique WhatsApp : partage refusé sur le téléphone (espace ${a.tenantId}).`
      : `Historique WhatsApp : import abandonné (espace ${a.tenantId}, code ${a.code ?? 'aucun'}).`);
  }

  const vues: string[] = [];
  for (let demande = await d.store.reclamerUneDemande(vues); demande !== null; demande = await d.store.reclamerUneDemande(vues)) {
    const { phoneNumberId, tenantId, wabaId } = demande;
    vues.push(phoneNumberId);
    let jeton: string;
    try {
      jeton = await d.jeton(wabaId);
    } catch (err) {
      // Rien n'a été demandé à Meta : la demande peut repartir au passage suivant, jusqu'à son heure limite.
      journaliser('error', 'historique_whatsapp_jeton', { tenantId, phoneNumberId, err });
      await d.store.relacher(phoneNumberId);
      continue;
    }
    try {
      await d.demander(phoneNumberId, jeton, 'smb_app_state_sync');
    } catch (err) {
      // Sans le carnet, il ne manquera que des noms.
      journaliser('warn', 'historique_whatsapp_contacts', { tenantId, phoneNumberId, err });
    }
    try {
      await d.demander(phoneNumberId, jeton, 'history');
    } catch (err) {
      journaliser('error', 'historique_whatsapp_demande', { tenantId, phoneNumberId, err });
      if (demandeIntacte(err)) {
        await d.store.relacher(phoneNumberId);
        continue;
      }
      if (estRefusDeMeta(err)) {
        const code = String(err.code ?? err.status);
        await d.store.clore(phoneNumberId, 'echouee', code);
        r.closes += 1;
        d.alerter(`historique-whatsapp:${phoneNumberId}`, `Historique WhatsApp : Meta refuse la demande (espace ${tenantId}, code ${code}).`);
        continue;
      }
      // 🔴 Issue inconnue (réseau, 5xx) : Meta n'accepte qu'une demande par connexion. L'arrivée des webhooks tranchera.
    }
    r.demandees += 1;
  }

  for (let e = await d.store.reclamerUneEcriture(); e !== null; e = await d.store.reclamerUneEcriture()) {
    try {
      const b = await d.store.finaliser(e.phoneNumberId);
      r.finies += 1;
      d.alerter(`historique-whatsapp:${e.phoneNumberId}`, `Historique WhatsApp : ${b.conversations} conversation(s) et ${b.messages} message(s) repris `
        + `(espace ${e.tenantId}). Laissées : ${b.horsPeriode} trop anciennes, ${b.horsPlace} faute de place, ${b.sansNumero} sans numéro.`);
    } catch (err) {
      // Le bail la rend au passage suivant une fois échu ; l'écriture est rejouable.
      journaliser('error', 'historique_whatsapp_ecriture', { tenantId: e.tenantId, phoneNumberId: e.phoneNumberId, err });
    }
  }
  return r;
}
