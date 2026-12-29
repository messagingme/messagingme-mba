import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgAuditStore } from '../../src/audit/store.pg';
import { CODES_NUMERO_DE_L_APPLICATION, FENETRE_SANS_RETOUR_DITE_MS } from '../../src/otp/etat-connexion';
import { ACTIONS_SANS_RETOUR } from '../../src/http/embedded-signup';
import { ETAPES_FENETRE } from '../../web/lib/partage/parcours-connexion';

/**
 * LA DERNIÈRE FENÊTRE DE META SANS RETOUR SUR UNE VRAIE BASE (lot 1 du plan
 * `docs/superpowers/plans/2026-12-15-parcours-connexion-disseque.md`) : ce que l'attente de Claude relit au journal de
 * l'espace (`PgAuditStore.derniere`), dans l'heure seulement, et celle de SON espace. Les lignes de journal partent à
 * l'archive avec leurs espaces (`delete from tenants`, migration 0354).
 *
 * ⚠️ CI SEULEMENT : le `DATABASE_URL` local est l'ancienne production.
 */
const url = process.env.DATABASE_URL ?? '';

describe.skipIf(!url)('la dernière fenêtre de Meta sans retour', () => {
  let pool: Pool;
  const crees: string[] = [];
  const espace = async (nom: string): Promise<string> => {
    const id = (await pool.query<{ id: string }>(`insert into tenants (name) values ($1) returning id`, [nom])).rows[0]!.id;
    crees.push(id);
    return id;
  };
  const ligne = async (t: string, minutes: number, action: string, detail: Record<string, unknown> = {}) => {
    await pool.query(
      `insert into audit_log (tenant_id, action, target_kind, target_id, canal, at, detail)
       values ($1, $2, 'tenant', $4, 'console', now() - make_interval(mins => $3), $5::jsonb)`,
      // L'identifiant deux fois : la même variable ne peut pas être à la fois un uuid et un texte (42P08 en CI).
      [t, action, minutes, t, JSON.stringify(detail)],
    );
  };

  beforeAll(() => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 3 });
  });

  afterAll(async () => {
    if (crees.length) await pool.query('delete from tenants where id = any($1::uuid[])', [crees]);
    await pool.end();
  });

  it('🔴 la dernière fenêtre sans retour, dans l’heure seulement, et celle de SON espace', async () => {
    const t = await espace('itest-parcours-sans-retour');
    const autre = await espace('itest-parcours-sans-retour-autre');
    const audit = new PgAuditStore(pool);
    expect(await audit.derniere(t, 'numero.contact_perdu', FENETRE_SANS_RETOUR_DITE_MS)).toBeNull();
    await ligne(t, 90, 'numero.contact_perdu');
    expect(await audit.derniere(t, 'numero.contact_perdu', FENETRE_SANS_RETOUR_DITE_MS)).toBeNull();
    await ligne(t, 20, 'numero.contact_perdu');
    await ligne(t, 10, 'numero.contact_perdu');
    await ligne(autre, 1, 'numero.contact_perdu');
    const le = await audit.derniere(t, 'numero.contact_perdu', FENETRE_SANS_RETOUR_DITE_MS);
    expect(le).not.toBeNull();
    expect(Date.now() - le!.getTime()).toBeGreaterThan(9 * 60_000);
    expect(Date.now() - le!.getTime()).toBeLessThan(11 * 60_000);
    // Une autre action de l'espace, plus récente, ne compte pas.
    await ligne(t, 2, 'numero.connecte');
    expect((await audit.derniere(t, 'numero.contact_perdu', FENETRE_SANS_RETOUR_DITE_MS))!.getTime()).toBe(le!.getTime());
  });

  it('🔴 la page quittée pendant la fenêtre compte comme une fenêtre sans retour (2026-12-17, warxg3)', async () => {
    const t = await espace('itest-parcours-page-quittee');
    const audit = new PgAuditStore(pool);
    await ligne(t, 20, 'numero.contact_perdu');
    await ligne(t, 5, 'numero.fenetre_quittee');
    await ligne(t, 3, 'numero.fenetre_ouverte');
    const le = await audit.derniere(t, ACTIONS_SANS_RETOUR, FENETRE_SANS_RETOUR_DITE_MS);
    expect(le).not.toBeNull();
    expect(Date.now() - le!.getTime()).toBeGreaterThan(4 * 60_000);
    expect(Date.now() - le!.getTime()).toBeLessThan(6 * 60_000);
  });

  it('🔴 la connexion abandonnée chez Meta aussi (essai du 2026-12-29 : l’IA disait « rien n’a encore bougé »)', async () => {
    const t = await espace('itest-parcours-abandonnee');
    const audit = new PgAuditStore(pool);
    await ligne(t, 12, 'numero.fenetre_ouverte', { redirection: true });
    await ligne(t, 10, 'numero.fenetre_annulee', { redirection: true, raison: 'user_denied' });
    const le = await audit.derniere(t, ACTIONS_SANS_RETOUR, FENETRE_SANS_RETOUR_DITE_MS);
    expect(le).not.toBeNull();
    expect(Date.now() - le!.getTime()).toBeLessThan(11 * 60_000);
  });

  it('🔴 la page retrouvée avant la fin aussi (2026-12-29) : l’attente de l’IA se réveille', async () => {
    const t = await espace('itest-parcours-retrouvee');
    const audit = new PgAuditStore(pool);
    await ligne(t, 6, 'numero.fenetre_ouverte', { redirection: true });
    expect(await audit.derniere(t, ACTIONS_SANS_RETOUR, FENETRE_SANS_RETOUR_DITE_MS)).toBeNull();
    await ligne(t, 3, 'numero.page_retrouvee');
    expect(await audit.derniere(t, ACTIONS_SANS_RETOUR, FENETRE_SANS_RETOUR_DITE_MS)).not.toBeNull();
    expect((await audit.derniereParmi(t, ETAPES_FENETRE, 3_600_000))?.action).toBe('numero.page_retrouvee');
  });

  it('🔴 la dernière étape de fenêtre, avec son action : la page ouverte n’en est pas une, l’autre espace non plus (2026-12-21)', async () => {
    const t = await espace('itest-parcours-sans-issue');
    const autre = await espace('itest-parcours-sans-issue-autre');
    const audit = new PgAuditStore(pool);
    const lire = (id: string) => audit.derniereParmi(id, ETAPES_FENETRE, 7 * 24 * 60 * 60_000);
    expect(await lire(t)).toBeNull();
    await ligne(t, 30, 'numero.contact_perdu');
    await ligne(t, 20, 'numero.fenetre_ouverte');
    // azw1y0 : la page revisitée après une fenêtre muette ne la rend pas close.
    await ligne(t, 5, 'numero.page_ouverte');
    await ligne(autre, 1, 'numero.connecte');
    const d = await lire(t);
    expect(d?.action).toBe('numero.fenetre_ouverte');
    expect(Date.now() - d!.at.getTime()).toBeGreaterThan(19 * 60_000);
    expect(Date.now() - d!.at.getTime()).toBeLessThan(21 * 60_000);
    await ligne(t, 2, 'numero.fenetre_annulee', { ecran: 'WHATSAPP_BUSINESS_APP_ONBOARDING_QR_CODE' });
    expect((await lire(t))?.action).toBe('numero.fenetre_annulee');
    // Hors de la fenêtre de temps : rien.
    expect(await audit.derniereParmi(t, ETAPES_FENETRE, 60_000)).toBeNull();
  });

  it('🔴 la dernière fenêtre fermée sur un numéro de l’application (#3441072), dans l’heure, de SON espace, par son code', async () => {
    const t = await espace('itest-parcours-numero-application');
    const autre = await espace('itest-parcours-numero-application-autre');
    const audit = new PgAuditStore(pool);
    const lire = (id: string) => audit.derniereErreurFenetre(id, CODES_NUMERO_DE_L_APPLICATION, FENETRE_SANS_RETOUR_DITE_MS);
    await ligne(t, 90, 'numero.fenetre_erreur', { code: '3441072' });
    await ligne(t, 5, 'numero.fenetre_erreur', { code: '2388386' });
    await ligne(autre, 1, 'numero.fenetre_erreur', { code: '3441072' });
    expect(await lire(t)).toBeNull();
    await ligne(t, 10, 'numero.fenetre_erreur', { code: '3441070' });
    const le = await lire(t);
    expect(le).not.toBeNull();
    expect(Date.now() - le!.getTime()).toBeGreaterThan(9 * 60_000);
    expect(Date.now() - le!.getTime()).toBeLessThan(11 * 60_000);
  });
});
