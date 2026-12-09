'use client';

import { AppShell } from '@/components/AppShell';
import { AuditJournal } from '@/components/AuditJournal';
import { VerifierEffacement } from '@/components/VerifierEffacement';

/**
 * LES AUDIT TRAILS, déménagés de Paramètres le 2026-09-13.
 *
 * ⚠️ LE COMPOSANT NE CHANGE PAS, SEULEMENT SA PLACE. Le recopier en ferait un second journal, qui se
 * contredirait avec le premier le jour où l'un filtre autrement que l'autre.
 */
export default function SecuriteAuditPage() {
  return <AppShell active="securite-audit">{(session) => (
    <div className="mx-auto w-full max-w-liste space-y-4">
      <AuditJournal tenantId={session.tenantId} />
      {/* Le certificat d'effacement (2026-12-09) : la preuve, pour une personne, que sa fiche a été effacée. */}
      <VerifierEffacement tenantId={session.tenantId} />
    </div>
  )}</AppShell>;
}
