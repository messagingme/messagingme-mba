'use client';

import { Icone } from '@/components/Icone';
import { useT } from '@/lib/i18n';
import type { OutilDocumente } from '@/lib/mcp-outils';
import { outilsAutorises } from '@/lib/outils-autorises';

/**
 * La liste dépliée de la page d'autorisation : une ligne par famille, qui s'ouvre sur les phrases de ses outils, la lecture à
 * part de l'action. Les phrases sont celles de la page Serveur MCP, en français et en anglais (l'anglais dans les autres
 * langues). Chargée au premier clic par `CapacitesConsentement`.
 */
export function OutilsAutorises({ droits, outilsMasques }: { droits: readonly string[]; outilsMasques: readonly string[] }) {
  const t = useT();
  return (
    <ul className="divide-y divide-ink-100">
      {outilsAutorises(droits, outilsMasques).map((f) => (
        <li key={f.titre.en}>
          <details className="group/famille">
            <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 font-medium [&::-webkit-details-marker]:hidden">
              <Icone nom="deplier" taille="petite" className="shrink-0 -rotate-90 text-ink-500 transition-transform duration-150 group-open/famille:rotate-0 motion-reduce:transition-none" />
              {t(f.titre.fr, f.titre.en)}
            </summary>
            <div className="space-y-3 px-3 pb-3 text-xs text-ink-700">
              <Phrases titre={t('En lecture', 'Reading')} outils={f.lire} />
              <Phrases titre={t('En action', 'Acting')} outils={f.agir} />
            </div>
          </details>
        </li>
      ))}
    </ul>
  );
}

function Phrases({ titre, outils }: { titre: string; outils: readonly OutilDocumente[] }) {
  const t = useT();
  if (outils.length === 0) return null;
  return (
    <div>
      <p className="font-semibold text-ink-900">{titre}</p>
      <ul className="mt-1 list-disc space-y-1 break-words pl-4">
        {outils.map((o) => <li key={o.nom}>{t(...o.quoi)}</li>)}
      </ul>
    </div>
  );
}
