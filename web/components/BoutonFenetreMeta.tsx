'use client';

import { Bouton, type TailleBouton, type VarianteBouton } from '@/components/Bouton';
import { VALIDATION_BOUTON } from '@/components/ValidationConnexion';
import { etatDuBouton, type ConnexionNumero, type EtatDuBouton } from '@/lib/connexion-numero';
import { useT } from '@/lib/i18n';

type Texte = { readonly fr: string; readonly en: string };

const VARIANTE: Readonly<Record<EtatDuBouton, VarianteBouton>> = { a_faire: 'principal', ouverte: 'attente', validation: 'attente', a_reprendre: 'echec' };

export const FENETRE_OUVERTE: Texte = { fr: 'Fenêtre de Meta ouverte…', en: 'Meta window open…' };
export const ROUVRIR_FENETRE: Texte = { fr: 'Rouvrir la fenêtre de Meta', en: 'Reopen the Meta window' };
export const REPRENDRE_CONNEXION: Texte = { fr: 'Reprendre la connexion', en: 'Resume the connection' };

/**
 * Le libellé que le bouton porte à cet instant, `aFaire` étant celui de l'écran. Le contact perdu : celui de l'encadré
 * `ContactPerdu`, qui porte alors le geste à la place de ce bouton.
 */
export function libelleDuBoutonMeta(connexion: Pick<ConnexionNumero, 'busy' | 'validation' | 'error' | 'erreurMeta' | 'contactPerdu'>, aFaire: Texte): Texte {
  const etat = etatDuBouton(connexion);
  if (etat === 'validation') return VALIDATION_BOUTON;
  if (etat === 'ouverte') return FENETRE_OUVERTE;
  if (etat === 'a_faire') return aFaire;
  return connexion.contactPerdu ? REPRENDRE_CONNEXION : ROUVRIR_FENETRE;
}

/**
 * LE BOUTON QUI OUVRE LA FENÊTRE DE META, partout où elle s'ouvre (lot 3 du tunnel, spec § 9.1) : son numéro, l'application
 * gardée, la ligne de crédit. Bleu à faire, orange ouverte puis validation, rouge à reprendre. Le libellé « à faire » est
 * celui de l'écran ; les trois autres sont communs. « Reprendre la connexion » est rouge partout, au retour de Meta aussi :
 * en bleu, il se fondait dans l'encart des étapes (Julien, 2026-12-29).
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
  const libelle = libelleDuBoutonMeta(connexion, aFaire);
  return (
    <Bouton type="button" variante={libelle === REPRENDRE_CONNEXION ? 'echec' : VARIANTE[etat]} taille={taille} enCours={connexion.busy} disabled={!pret || connexion.busy}
      onClick={onClick} data-testid={testid} data-etat={etat}>
      {t(libelle.fr, libelle.en)}
    </Bouton>
  );
}
