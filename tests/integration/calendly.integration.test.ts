import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgCalendlyStore } from '../../src/calendly/store.pg';
import { PgContactStore } from '../../src/crm/contact-store.pg';

const url = process.env.DATABASE_URL ?? '';

/**
 * LE MAGASIN DE CALENDLY CONTRE UNE VRAIE BASE (tâches 3 et 4 du plan `2026-12-04-integration-calendly.md`) : un compte
 * par cible, les branchements par espace, la fiche cherchée parmi les SEULS espaces branchés, le rangement sous le verrou
 * d'une fiche, l'écriture des champs, et la purge RGPD qui efface les RDV d'une fiche.
 */
describe.skipIf(!url)('le magasin Calendly', () => {
  let pool: Pool;
  let magasin: PgCalendlyStore;
  let t1: string;
  let t2: string;
  let fiche: string;
  const cible = (n: string) => `https://api.calendly.com/itest-calendly/${n}`;
  const inv = (n: string) => `https://api.calendly.com/scheduled_events/E/invitees/itest-${n}`;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    magasin = new PgCalendlyStore(pool);
    t1 = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-calendly-1') returning id`)).rows[0]!.id;
    t2 = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-calendly-2') returning id`)).rows[0]!.id;
    fiche = (await pool.query<{ id: string }>(
      `insert into contacts (tenant_id, phone_e164, fields) values ($1, '+33600000777', '{"prenom":"Lea"}') returning id`, [t1],
    )).rows[0]!.id;
  });

  afterAll(async () => {
    await pool.query(`delete from calendly_comptes where cible_uri like 'https://api.calendly.com/itest-calendly/%'`);
    await pool.query('delete from tenants where id = any($1::uuid[])', [[t1, t2]]);
    await pool.end();
  });

  it('🔴 un compte par cible : un second jeton de la même organisation retrouve le même compte', async () => {
    const a = await magasin.trouverOuCreerCompte({ portee: 'organization', cibleUri: cible('org'), organisationUri: cible('org'), nom: 'A' });
    const b = await magasin.trouverOuCreerCompte({ portee: 'organization', cibleUri: cible('org'), organisationUri: cible('org'), nom: 'B' });
    expect(b.id).toBe(a.id);
    expect(b.nom).toBe('B');
    expect(b.abonnementEtat).toBe('aucun');
  });

  it('🔴 brancher, lire, débrancher : les espaces restants se comptent, le jeton refusé ne sert plus', async () => {
    const c = await magasin.trouverOuCreerCompte({ portee: 'user', cibleUri: cible('u1'), organisationUri: cible('org'), nom: 'U' });
    await magasin.brancher(t1, c.id, 'v1.jeton-1', null);
    await magasin.brancher(t2, c.id, 'v1.jeton-2', null);
    expect((await magasin.espacesDuCompte(c.id)).sort()).toEqual([t1, t2].sort());
    expect((await magasin.branchementsDeLEspace(t1)).map((b) => b.compteId)).toContain(c.id);
    expect(await magasin.compteDuWebhook(c.id)).toEqual({ cleSignatureChiffree: null, branchements: 2 });
    expect(await magasin.marquerJetonRefuse(t1, c.id)).toBe(true);
    expect((await magasin.jetonDuCompte(c.id))?.tenantId).toBe(t2);
    expect(await magasin.debrancher(t1, c.id)).toEqual({ jetonChiffre: 'v1.jeton-1', restants: 1 });
    expect(await magasin.debrancher(t1, c.id)).toBeNull();
  });

  it('🔴 la fiche ne se cherche que parmi les espaces donnés, et jamais supprimée', async () => {
    expect(await magasin.ficheParmi([t1], fiche)).toEqual({ tenantId: t1, contactId: fiche });
    expect(await magasin.ficheParmi([t2], fiche)).toBeNull();
    expect(await magasin.ficheParmi([], fiche)).toBeNull();
    expect(await magasin.ficheParmi([t1], 'pas-un-uuid')).toBeNull();
    const supprimee = (await pool.query<{ id: string }>(
      `insert into contacts (tenant_id, phone_e164, deleted_at) values ($1, '+33600000780', now()) returning id`, [t1],
    )).rows[0]!.id;
    expect(await magasin.ficheParmi([t1], supprimee)).toBeNull();
  });

  it('🔴 sous le verrou de la fiche : ranger, remplacer, écrire et retirer des champs ; rejouer ne double rien', async () => {
    const c = await magasin.trouverOuCreerCompte({ portee: 'organization', cibleUri: cible('org-rdv'), organisationUri: cible('org-rdv'), nom: 'R' });
    const ecrire = (n: string, actif: boolean, remplace: string | null = null) => magasin.avecFiche(t1, fiche, async (f) => {
      await f.ranger({ inviteUri: inv(n), inviteId: n, compteId: c.id, debut: new Date('2026-12-10T09:00:00Z'), conseiller: 'Jean', typeRdv: null, actif, remplaceParUri: remplace });
    });
    await ecrire('A', true);
    await ecrire('A', true);
    await magasin.avecFiche(t1, fiche, async (f) => {
      await f.marquerRemplace(inv('A'), inv('B'));
      await f.ecrireChamps({ calendly_rdv_pris: 'Oui', calendly_invite: 'B' }, ['prenom_absent']);
    });
    const rdv = await magasin.avecFiche(t1, fiche, (f) => f.rdv());
    expect(rdv?.map((r) => [r.inviteId, r.actif, r.remplaceParUri])).toEqual([['A', false, inv('B')]]);
    const champs = (await pool.query<{ fields: Record<string, string> }>('select fields from contacts where id = $1', [fiche])).rows[0]!.fields;
    expect(champs).toMatchObject({ prenom: 'Lea', calendly_rdv_pris: 'Oui', calendly_invite: 'B' });
    await magasin.avecFiche(t1, fiche, (f) => f.ecrireChamps({ calendly_rdv_pris: 'Non' }, ['calendly_invite']));
    const apres = (await pool.query<{ fields: Record<string, string> }>('select fields from contacts where id = $1', [fiche])).rows[0]!.fields;
    expect(apres.calendly_invite).toBeUndefined();
    expect(apres.calendly_rdv_pris).toBe('Non');
  });

  it('🔴 la demande de rattrapage se lit sans se retirer ; elle ne se solde ou n’avance que si personne ne l’a changée', async () => {
    const c = await magasin.trouverOuCreerCompte({ portee: 'user', cibleUri: cible('u-ratt'), organisationUri: cible('org'), nom: 'X' });
    await magasin.demanderRattrapage(c.id, new Date('2026-11-20T00:00:00Z'));
    await magasin.demanderRattrapage(c.id, new Date('2026-11-01T00:00:00Z'));
    await magasin.demanderRattrapage(c.id, new Date('2026-11-25T00:00:00Z'));
    const lue = await magasin.lireRattrapage(c.id);
    expect(lue).toEqual(new Date('2026-11-01T00:00:00Z'));
    expect(await magasin.lireRattrapage(c.id)).toEqual(lue);
    // Une demande plus ancienne arrivée pendant le rattrapage survit à son solde.
    await magasin.demanderRattrapage(c.id, new Date('2026-10-01T00:00:00Z'));
    await magasin.solderRattrapage(c.id, lue!);
    expect(await magasin.lireRattrapage(c.id)).toEqual(new Date('2026-10-01T00:00:00Z'));
    await magasin.avancerRattrapage(c.id, new Date('2026-10-01T00:00:00Z'), new Date('2026-11-15T00:00:00Z'));
    expect(await magasin.lireRattrapage(c.id)).toEqual(new Date('2026-11-15T00:00:00Z'));
    await magasin.avancerRattrapage(c.id, new Date('2026-10-01T00:00:00Z'), new Date('2026-12-01T00:00:00Z'));
    expect(await magasin.lireRattrapage(c.id)).toEqual(new Date('2026-11-15T00:00:00Z'));
    await magasin.solderRattrapage(c.id, new Date('2026-11-15T00:00:00Z'));
    expect(await magasin.lireRattrapage(c.id)).toBeNull();
  });

  it('🔴 une fiche supprimée entre sa recherche et son verrou : avecFiche n’écrit rien et rend null', async () => {
    const morte = (await pool.query<{ id: string }>(
      `insert into contacts (tenant_id, phone_e164, deleted_at) values ($1, '+33600000779', now()) returning id`, [t1],
    )).rows[0]!.id;
    let appele = false;
    expect(await magasin.avecFiche(t1, morte, async () => { appele = true; return 'ecrit'; })).toBeNull();
    expect(appele).toBe(false);
  });

  it('🔴 la fiche d’un invité déjà rangé (l’ancien invité d’un report), parmi les espaces donnés seulement', async () => {
    const c = await magasin.trouverOuCreerCompte({ portee: 'organization', cibleUri: cible('org-report'), organisationUri: cible('org-report'), nom: 'R2' });
    await magasin.avecFiche(t1, fiche, (f) => f.ranger({
      inviteUri: inv('L'), inviteId: 'L', compteId: c.id, debut: new Date('2026-12-10T09:00:00Z'), conseiller: null, typeRdv: null, actif: true, remplaceParUri: null,
    }));
    expect(await magasin.ficheDeLInvite([t1], inv('L'))).toEqual({ tenantId: t1, contactId: fiche });
    expect(await magasin.ficheDeLInvite([t2], inv('L'))).toBeNull();
    expect(await magasin.ficheDeLInvite([t1], inv('inconnu'))).toBeNull();
  });

  it('🔴 sous le verrou, le numéro de la fiche se lit par la transaction, et la transaction se prête à la file', async () => {
    const lu = await magasin.avecFiche(t1, fiche, async (f) => ({
      waId: await f.waId(),
      dansLaTransaction: (await f.transaction.executeSql('select count(*)::int as n from calendly_rdv where contact_id = $1', [fiche])).rows,
    }));
    expect(lu?.waId).toBe('33600000777');
    expect(lu?.dansLaTransaction).toEqual([{ n: expect.any(Number) }]);
  });

  it('🔴 la carte : les ignorés du compte, et des RDV comptés sur leur PREMIER rangement, qu’une relivraison ne rajeunit pas', async () => {
    const c = await magasin.trouverOuCreerCompte({ portee: 'organization', cibleUri: cible('org-carte'), organisationUri: cible('org-carte'), nom: 'C' });
    await magasin.brancher(t1, c.id, 'v1.jeton-carte', null);
    await magasin.noterIgnore(c.id);
    await magasin.noterIgnore(c.id);
    const ranger = () => magasin.avecFiche(t1, fiche, (f) => f.ranger({
      inviteUri: inv('CARTE'), inviteId: 'CARTE', compteId: c.id, debut: new Date('2026-12-10T09:00:00Z'), conseiller: null, typeRdv: null, actif: true, remplaceParUri: null,
    }));
    await ranger();
    await pool.query(`update calendly_rdv set recu_le = now() - interval '10 days' where invite_uri = $1`, [inv('CARTE')]);
    await ranger();
    const vue = (await magasin.branchementsDeLEspace(t1)).find((b) => b.compteId === c.id);
    expect(vue).toMatchObject({ ignores: 2, rdvSeptJours: 0 });
    expect(vue?.dernierIgnoreLe).not.toBeNull();
  });

  it('🔴 la purge RGPD d’une fiche efface ses RDV Calendly', async () => {
    const c = await magasin.trouverOuCreerCompte({ portee: 'organization', cibleUri: cible('org-purge'), organisationUri: cible('org-purge'), nom: 'P' });
    const autre = (await pool.query<{ id: string }>(
      `insert into contacts (tenant_id, phone_e164) values ($1, '+33600000778') returning id`, [t1],
    )).rows[0]!.id;
    await magasin.avecFiche(t1, autre, (f) => f.ranger({
      inviteUri: inv('P'), inviteId: 'P', compteId: c.id, debut: new Date('2026-12-10T09:00:00Z'), conseiller: null, typeRdv: null, actif: true, remplaceParUri: null,
    }));
    expect((await pool.query('select 1 from calendly_rdv where contact_id = $1', [autre])).rowCount).toBe(1);
    await new PgContactStore(pool).purgeMany(t1, [autre]);
    expect((await pool.query('select 1 from calendly_rdv where contact_id = $1', [autre])).rowCount).toBe(0);
  });

  it('🔴 un invité annulé ne redevient jamais actif : une réservation relivrée après l’annulation (Calendly réessaie 24 h) le laisse annulé', async () => {
    const c = await magasin.trouverOuCreerCompte({ portee: 'organization', cibleUri: cible('org-annule'), organisationUri: cible('org-annule'), nom: 'N' });
    const autre = (await pool.query<{ id: string }>(
      `insert into contacts (tenant_id, phone_e164) values ($1, '+33600000791') returning id`, [t1],
    )).rows[0]!.id;
    const ranger = (n: string, actif: boolean) => magasin.avecFiche(t1, autre, (f) => f.ranger({
      inviteUri: inv(n), inviteId: n, compteId: c.id, debut: new Date('2026-12-11T09:00:00Z'), conseiller: null, typeRdv: null, actif, remplaceParUri: null,
    }));
    await ranger('ANNULE', true);
    await ranger('ANNULE', false);
    await ranger('ANNULE', true);
    // L'annulation arrivée la première (la réservation ratée, puis réessayée) : pas davantage.
    await ranger('ANNULE-AVANT', false);
    await ranger('ANNULE-AVANT', true);
    // Un invité actif relivré reste actif : la règle ne fige que l'annulation.
    await ranger('ACTIF', true);
    await ranger('ACTIF', true);
    const rdv = await magasin.avecFiche(t1, autre, (f) => f.rdv());
    expect(Object.fromEntries((rdv ?? []).map((r) => [r.inviteId, r.actif]))).toEqual({ ANNULE: false, 'ANNULE-AVANT': false, ACTIF: true });
  });
});
