'use client';

import { Component, type ReactNode } from 'react';
import { Bouton } from './Bouton';
import { useT } from '@/lib/i18n';
import type { Session } from '@/lib/session';

/**
 * LE FILET DE LA CONSOLE (2026-12-31). Un rendu qui lève démonte tout ce qui n'est pas sous une garde : sans elle, une donnée
 * inattendue dans un coin d'écran remplaçait la console entière par la page d'erreur anglaise de Next, menu compris. React
 * écrit l'erreur dans la console du navigateur ; ici, on rend seulement de quoi continuer.
 */
export class GardeDeRendu extends Component<{ repli: (reessayer: () => void) => ReactNode; children: ReactNode }, { tombe: boolean }> {
  state = { tombe: false };

  static getDerivedStateFromError(): { tombe: boolean } { return { tombe: true }; }

  render(): ReactNode {
    return this.state.tombe ? this.props.repli(() => this.setState({ tombe: false })) : this.props.children;
  }
}

/** L'écran à la place de celui qui est tombé. Recharger prend aussi la version en ligne, quand l'onglet datait d'avant elle. */
export function EcranTombe() {
  const t = useT();
  return (
    <div role="alert" data-testid="ecran-tombe" className="flex flex-col items-start gap-3 rounded-carte border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-800">
      <p>{t('Cet écran n’a pas pu s’afficher. Rechargez la page ; si cela revient, écrivez au Support.', 'This screen could not be displayed. Reload the page; if it happens again, contact Support.')}</p>
      <Bouton taille="petite" onClick={() => window.location.reload()} data-testid="ecran-tombe-recharger">{t('Recharger la page', 'Reload the page')}</Bouton>
    </div>
  );
}

/**
 * Le contenu d'une page sous sa garde : le menu reste, donc un autre écran aussi. 🔴 `rendre` s'appelle DANS un composant sous
 * la garde : appelé par la coquille, il lèverait au-dessus d'elle.
 */
export function ContenuGarde({ session, rendre }: { session: Session; rendre: (session: Session) => ReactNode }) {
  return <GardeDeRendu repli={() => <EcranTombe />}><Contenu session={session} rendre={rendre} /></GardeDeRendu>;
}
function Contenu({ session, rendre }: { session: Session; rendre: (session: Session) => ReactNode }): ReactNode {
  return rendre(session);
}
