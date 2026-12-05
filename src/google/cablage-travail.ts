import type { Pool } from 'pg';
import { z } from 'zod';
import { decryptSecret } from '../crypto/secretbox';
import { PgCompteurDebit } from '../db/debit.pg';
import { PgJournalAppels } from '../agent/catalog.pg';
import type { SourceOffres } from '../offres/offre.pg';
import { journaliser } from '../lib/journal';
import { PgConnexionsGoogle } from './connexions.pg';
import { fetchGoogle } from './http';
import { creerJetonsGoogle } from './oauth';
import { ecrireLigne, type DepsTravailSheets } from './travail-ecriture';
import { schemaTravailSheets, type TravailSheets } from './travail';
import { verrouDeSheet } from './verrou.pg';

/**
 * LE CÂBLAGE DU TRAVAIL D'ÉCRITURE dans le worker (intégration Google Sheets, tâche 6 du plan
 * `2026-12-04-integration-google-sheets.md`) : les jetons d'accès de CE processus, le verrou par Sheet, le compteur de
 * débit partagé, le journal des erreurs système. `src/worker.ts` n'en garde que deux lignes.
 */
export function cablerTravailSheets(o: {
  pool: Pool;
  offres: SourceOffres;
  config: { GOOGLE_CLIENT_ID: string; GOOGLE_CLIENT_SECRET: string; ENCRYPTION_KEY: string };
  reenfiler(travail: TravailSheets, quand: Date): Promise<void>;
}): DepsTravailSheets {
  const connexions = new PgConnexionsGoogle(o.pool);
  return {
    sousVerrouDeLaSheet: verrouDeSheet(o.pool),
    // Le magasin entier : ses méthodes lisent `this`.
    connexion: (t) => connexions.connexion(t),
    refuserConnexion: (t, jeton) => connexions.refuser(t, jeton),
    sheetChoisie: async (t, id) => (await connexions.sheet(t, id)) !== null,
    aLaConsole: async (t) => (await o.offres.offreDe(t)).droits.fonctions.has('console'),
    dechiffrer: (chiffre) => decryptSecret(chiffre, o.config.ENCRYPTION_KEY),
    jetons: creerJetonsGoogle({ clientId: o.config.GOOGLE_CLIENT_ID, clientSecret: o.config.GOOGLE_CLIENT_SECRET, http: fetchGoogle }),
    http: fetchGoogle,
    debit: new PgCompteurDebit(o.pool),
    reenfiler: (travail, quand) => o.reenfiler(travail, quand),
    journal: new PgJournalAppels(o.pool),
  };
}

/** Un travail de la file : relu par son schéma (jamais `as`), puis écrit. Un travail illisible se journalise et s'arrête. */
export async function traiterTravailSheets(deps: DepsTravailSheets, data: unknown): Promise<void> {
  const t = schemaTravailSheets.safeParse(data);
  if (!t.success) {
    const espace = z.object({ tenantId: z.string().max(100) }).safeParse(data);
    journaliser('error', 'google_sheets_travail_illisible', { tenantId: espace.success ? espace.data.tenantId : null });
    return;
  }
  await ecrireLigne(deps, t.data, new Date());
}
