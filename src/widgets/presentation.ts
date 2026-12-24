import type { PhoneNumberRecord } from '../account/types';
import { APPARENCE_STANDARD, type PositionWidget } from '../../web/lib/partage/widgets';
import { journaliser } from '../lib/journal';
import { lienDuWidget } from './adresses';
import type { WidgetRow } from './store.pg';

/** Ce qu'un widget montre à un visiteur, décidé une fois pour sa bulle (`src/http/widget-public.ts`) et pour le panneau du chat. */
export interface PresentationDuWidget {
  /** Le lien WhatsApp ; `null` : aucun numéro qui réponde. */
  lien: string | null;
  /** Le QR code de ce lien, en SVG ; `null` : pas de lien, ou un QR qui n'a pas pu se dessiner. */
  svgQr: string | null;
  couleur: string;
  position: PositionWidget;
  libelle: string | null;
  avatarUrl: string | null;
  /** Le nom à écrire (« Propulsé par … ») ; `null` : aucun. */
  badge: string | null;
}

export interface DepsPresentation {
  /** Le numéro principal de l'espace (`PgPhoneStatusStore.getPhoneNumber`), `null` s'il n'en a aucun. */
  numero(tenantId: string): Promise<PhoneNumberRecord | null>;
  /** Le QR code d'un lien, en SVG (`src/widgets/qr.ts`). */
  qrSvg(lien: string): Promise<string>;
  /**
   * Ce que l'offre de l'espace impose au rendu. Le badge (lot 6, `droits.limites.badge`) : « Propulsé par … » n'est
   * affiché que si le widget le porte ET que l'offre donne un nom (le nôtre en Base ; chez le client d'une agence, le sien ou aucun). L'apparence (spec Business, la fonction
   * `widget_personnalise`) : sans elle, la bulle prend l'apparence standard, le réglage enregistré restant en base.
   * Requise : les fixtures disent leur hypothèse.
   */
  presentationDeLOffre(tenantId: string): Promise<{ badge: string | null; apparencePersonnalisee: boolean }>;
}

/** Lève quand le numéro ne se lit pas, déjà journalisé : l'appelant ne montre rien plutôt qu'une bulle fausse. */
export async function presenterWidget(deps: DepsPresentation, widget: WidgetRow): Promise<PresentationDuWidget> {
  const { code, tenantId } = widget;
  let numero: PhoneNumberRecord | null;
  try {
    numero = await deps.numero(tenantId);
  } catch (err) {
    journaliser('error', 'widget_numero_illisible', { err, code, tenantId });
    throw err;
  }

  // 🔴 GRISÉE SEULEMENT SANS NUMÉRO OU SUR UN NUMÉRO DÉLIÉ, JAMAIS SUR `health_status` À `BLOCKED` : la règle et
  // sa mesure sont dans `lienDuWidget`, que la console lit aussi pour annoncer une bulle grisée.
  const lien = lienDuWidget(numero, widget.phrase);

  /**
   * Une dépendance qui lève garde le badge et l'apparence standard : les afficher à tort coûte moins que les retirer à tort.
   * ⚠️ Une panne de la LECTURE de l'offre n'arrive plus jusqu'ici : le cache la rend ouverte (`OffresEnCache`), donc sans
   * badge et avec l'apparence de la ligne le temps de la panne.
   */
  let offre: { badge: string | null; apparencePersonnalisee: boolean } = { badge: 'Messaging Me', apparencePersonnalisee: false };
  try {
    offre = await deps.presentationDeLOffre(tenantId);
  } catch (err) {
    journaliser('error', 'widget_offre_illisible', { err, tenantId });
  }
  // Hors `widget_personnalise`, l'apparence standard (spec Business) ; la ligne garde son réglage.
  const { couleur, position, libelle, avatarUrl } = offre.apparencePersonnalisee ? widget : APPARENCE_STANDARD;

  let svgQr: string | null = null;
  if (lien !== null) {
    try {
      svgQr = await deps.qrSvg(lien);
    } catch (err) {
      // Le panneau garde le lien : une bulle sans QR vaut mieux qu'une bulle absente.
      journaliser('error', 'widget_qr_echoue', { err, code, tenantId });
    }
  }
  return { lien, svgQr, couleur, position, libelle, avatarUrl, badge: widget.badge ? offre.badge : null };
}
