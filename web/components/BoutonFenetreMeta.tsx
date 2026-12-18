'use client';

import { Bouton, type TailleBouton, type VarianteBouton } from '@/components/Bouton';
import { VALIDATION_BOUTON } from '@/components/ValidationConnexion';
import { etatDuBouton, type ConnexionNumero, type EtatDuBouton } from '@/lib/connexion-numero';
import { useT } from '@/lib/i18n';

type Texte = { readonly fr: string; readonly en: string };

const VARIANTE: Readonly<Record<EtatDuBouton, VarianteBouton>> = { a_faire: 'principal', ouverte: 'attente', validation: 'attente', a_reprendre: 'echec' };

export const FENETRE_OUVERTE: Texte = { fr: 'Fenêtre de Meta ouverte…', en: 'Meta window open…' };
export const ROUVRIR_FENETRE: Texte = { fr: 'Rouvrir la fenêtre de Meta', en: 'Reopen the Meta window' };

/**
 * LE BOUTON QUI OUVRE LA FENÊTRE DE META, partout où elle s'ouvre (lot 3 du tunnel, spec § 9.1) : son numéro, l'application
 * gardée, la ligne de crédit. Bleu à faire, orange ouverte puis validation, rouge à reprendre. Le libellé « à faire » est
 * celui de l'écran ; les trois autres sont communs.
 */
export function BoutonFenetreMeta({ connexion, aFaire, pret, onClick, testid, taille = 'normale' }: {
  connexion: Pick<ConnexionNumero, 'busy' | 'validation' | 'error' | 'erreurMeta' | 'contactPerdu'>;
  aFaire: Texte;
  /** La configuration est lue et la fenêtre peut s'ouvrir. */
  pret: boolean;
  onClick(): void;
  testid: string;
  taille?: TailleBouton;
}) {
  const t = useT();
  const etat = etatDuBouton(connexion);
  // Le contact perdu avec la fenêtre : l'encadré « Reprendre la connexion » (`ContactPerdu`) porte le geste et son mode
  // d'emploi, sous ce bouton ; un « Rouvrir » rouge ferait la même chose à côté (Julien, 2026-12-18 : « le plus logique
  // possible »). Les autres échecs (annulation, erreur de Meta) n'ont pas d'encadré : le bouton rouge y reste.
  if (etat === 'a_reprendre' && connexion.contactPerdu) return null;
  const libelle = etat === 'validation' ? VALIDATION_BOUTON : etat === 'ouverte' ? FENETRE_OUVERTE : etat === 'a_reprendre' ? ROUVRIR_FENETRE : aFaire;
  return (
    <Bouton type="button" variante={VARIANTE[etat]} taille={taille} enCours={connexion.busy} disabled={!pret || connexion.busy}
      onClick={onClick} data-testid={testid} data-etat={etat}>
      {t(libelle.fr, libelle.en)}
    </Bouton>
  );
}
