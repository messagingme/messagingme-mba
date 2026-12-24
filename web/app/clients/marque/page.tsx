'use client';

import { CoquilleAgence } from '@/components/CoquilleAgence';
import { MarqueAgence } from '@/components/MarqueAgence';
import { Squelette } from '@/components/Squelette';
import { TitrePage } from '@/components/TitrePage';
import { useCallback, useState } from 'react';
import { MbaNotice } from '@/components/MbaNotice';
import { lireClients } from '@/lib/api/clients';
import { useT } from '@/lib/i18n';
import type { Session } from '@/lib/session';
import { useChargement } from '@/lib/use-chargement';

/** « Ma marque » (0377) : ce que les clients de l'agence voient à la place de notre nom, et l'adresse par où ils entrent. */
export default function MarquePage() {
  return <CoquilleAgence onglet="marque">{(session) => <Marque session={session} />}</CoquilleAgence>;
}

function Marque({ session }: { session: Session }) {
  const t = useT();
  const [nom, setNom] = useState<string | null>(null);
  const { erreur } = useChargement(useCallback(async () => { setNom((await lireClients(session.tenantId)).agence.nom); }, [session.tenantId]));
  return (
    <div className="space-y-5">
      <TitrePage>{t('Ma marque', 'My brand')}</TitrePage>
      {erreur ? <MbaNotice kind="error" testid="marque-erreur">{erreur}</MbaNotice>
        : nom === null ? <Squelette forme="carte" /> : <MarqueAgence tenantId={session.tenantId} nomAgence={nom} />}
    </div>
  );
}
