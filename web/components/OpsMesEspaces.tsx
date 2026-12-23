'use client';

import { useT } from '@/lib/i18n';
import { CHOIX_ESPACES, estAMoi, type ChoixEspaces, type MesEspaces } from '@/lib/ops-filtre';

/** Le choix « Tous / Les miens / Les autres » des onglets Clients, Activation et Connexions ; rien tant que la liste manque. */
export function ChoixDesEspaces({ miens, choix, onChoix }: { miens: MesEspaces; choix: ChoixEspaces; onChoix: (c: ChoixEspaces) => void }) {
  const t = useT();
  if (!miens) return null;
  const libelles: Record<ChoixEspaces, string> = {
    tous: t('Tous', 'All'),
    miens: t(`Les miens (${miens.adresse})`, `Mine (${miens.adresse})`),
    autres: t('Les autres', 'The others'),
  };
  return (
    <label className="flex items-center gap-2 text-sm text-ink-700">
      {t('Espaces', 'Workspaces')}
      <select
        className="rounded-controle border border-ink-200 bg-white px-2 py-1 text-sm"
        value={choix}
        onChange={(e) => onChoix(e.target.value as ChoixEspaces)}
        data-testid="ops-choix-espaces"
      >
        {CHOIX_ESPACES.map((c) => <option key={c} value={c}>{libelles[c]}</option>)}
      </select>
    </label>
  );
}

/** La marque d'un espace où l'exploitant connecté a un compte. */
export function MarqueAMoi({ miens, id }: { miens: MesEspaces; id: string }) {
  const t = useT();
  if (!estAMoi(miens, id)) return null;
  return (
    <span className="ml-1.5 rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700" data-testid={`a-moi-${id}`}>
      {t('à moi', 'mine')}
    </span>
  );
}
