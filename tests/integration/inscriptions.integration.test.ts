import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { sha256Hex } from '../../src/lib/signature';
import { PgUserStore } from '../../src/user/store.pg';
import { PgInscriptionsSansSuite } from '../../src/user/inscriptions-sans-suite.pg';
import type { DemandeInscription } from '../../src/user/inscriptions';

/**
 * 🔴 LES DEMANDES D'INSCRIPTION, EN BASE (lot identité B, migration 0279). Une adresse inconnue ne crée rien avant le
 * clic ; au clic, l'identité naît PROUVÉE avec le mot de passe choisi au clic, en une transaction qui efface toutes les
 * demandes de l'adresse, et une adresse née entre-temps ne se rattache jamais.
 *
 * ⚠️ Ne PAS le lancer en local : le `DATABASE_URL` du `.env` local pointe sur l'ancienne base de production.
 */
const url = process.env.DATABASE_URL ?? '';
const JOUR = 24 * 60 * 60 * 1000;

describe.skipIf(!url)('les demandes d’inscription, en base', () => {
  let pool: Pool;
  beforeAll(() => { pool = new Pool({ connectionString: url, ssl: pgSsl() }); });
  afterAll(async () => { await pool.end(); });

  const demande = (email: string, autre: Partial<DemandeInscription> = {}): DemandeInscription => ({
    email, langue: 'fr', offrePro: false, offreAgence: false, offreSolo: false, application: false, pubFbc: null, pubFbp: null, provenance: null, ...autre,
  });
  const nettoyer = async (email: string): Promise<void> => {
    await pool.query(
      `delete from tenants where id in (select tenant_id from users where lower(email) = lower($1))`,
      [email],
    );
    await pool.query('delete from identities where lower(email) = lower($1)', [email]);
    await pool.query('delete from inscriptions_attente where lower(email) = lower($1)', [email]);
  };
  const demandesDe = async (email: string): Promise<number> =>
    (await pool.query('select 1 from inscriptions_attente where lower(email) = lower($1)', [email])).rowCount ?? 0;

  it('🔴 rien avant le clic ; au clic, l’identité naît prouvée avec le mot de passe du clic, et le lien ne sert qu’une fois', async () => {
    const users = new PgUserStore(pool);
    const email = `insc.itest.${Date.now()}@exemple.fr`;
    try {
      const jeton = await users.demanderInscription(demande(email, { langue: 'en', offrePro: true, application: true, pubFbc: 'fb.1.1.abc', provenance: 'google.com | /tarifs/' }), JOUR);
      // La base ne garde que le sha256 du jeton, et rien n'est créé avant le clic.
      const ligne = await pool.query('select jeton_hash from inscriptions_attente where lower(email) = lower($1)', [email]);
      expect(ligne.rows[0]?.jeton_hash).toBe(sha256Hex(jeton));
      expect((await pool.query('select 1 from identities where lower(email) = lower($1)', [email])).rowCount).toBe(0);
      expect((await pool.query('select 1 from users where lower(email) = lower($1)', [email])).rowCount).toBe(0);

      expect(await users.inscriptionVivante(jeton)).toBe(true);
      const r = await users.confirmerInscription(jeton, { workspaceName: 'Espace du clic', name: 'Titulaire', passwordHash: 'scrypt$clic$1' });
      expect(r).toMatchObject({ statut: 'cree', email, langue: 'en', offrePro: true, application: true, pubFbc: 'fb.1.1.abc', pubFbp: null });
      if (r.statut !== 'cree') throw new Error('attendu : cree');
      const identite = await pool.query<{ password_hash: string; adresse_prouvee_le: Date | null; langue: string }>(
        'select password_hash, adresse_prouvee_le, langue from identities where lower(email) = lower($1)', [email],
      );
      expect(identite.rows[0]?.password_hash).toBe('scrypt$clic$1');
      expect(identite.rows[0]?.adresse_prouvee_le).toBeInstanceOf(Date);
      // 🔴 La langue de l'écran qui a demandé le lien (aide à la connexion, lot 2b) : celle de ses e-mails.
      expect(identite.rows[0]?.langue).toBe('en');
      const compte = await pool.query<{ role: string; name: string; tenant_name: string; provenance: string | null }>(
        `select u.role, u.name, t.name as tenant_name, t.provenance from users u join tenants t on t.id = u.tenant_id where u.id = $1`, [r.userId],
      );
      // La provenance de la demande suit jusqu'à l'espace (migration 0369).
      expect(compte.rows[0]).toEqual({ role: 'admin', name: 'Titulaire', tenant_name: 'Espace du clic', provenance: 'google.com | /tarifs/' });
      expect(await demandesDe(email)).toBe(0);
      expect(await users.inscriptionVivante(jeton)).toBe(false);
      // Le même lien, recliqué : il ne vaut plus, et aucun second espace ne naît.
      expect(await users.confirmerInscription(jeton, { workspaceName: 'Bis', name: null, passwordHash: 'scrypt$bis$2' })).toEqual({ statut: 'lien_invalide' });
      expect((await pool.query('select 1 from users where lower(email) = lower($1)', [email])).rowCount).toBe(1);
    } finally {
      await nettoyer(email);
    }
  });

  it('🔴 une adresse née entre la demande et le clic ne se rattache pas : rien n’est créé, la demande reste, l’identité est intacte', async () => {
    const users = new PgUserStore(pool);
    const email = `insc.nee.${Date.now()}@exemple.fr`;
    try {
      const jeton = await users.demanderInscription(demande(email), JOUR);
      // L'identité naît par une autre porte (Google : sans mot de passe) pendant que le lien attend.
      const google = await users.createTenantWithAdmin('Espace Google', { email, name: null, passwordHash: null });
      expect(google.identiteNeuve).toBe(true);
      const avant = await pool.query('select password_hash, sessions_depuis from identities where lower(email) = lower($1)', [email]);
      expect(await users.confirmerInscription(jeton, { workspaceName: 'Espace du clic', name: null, passwordHash: 'scrypt$tiers$1' }))
        .toEqual({ statut: 'adresse_connue' });
      const apres = await pool.query('select password_hash, sessions_depuis from identities where lower(email) = lower($1)', [email]);
      expect(apres.rows).toEqual(avant.rows);
      expect((await pool.query('select tenant_id from users where lower(email) = lower($1)', [email])).rows).toEqual([{ tenant_id: google.tenantId }]);
      // Rouge si la suppression des demandes sortait de la transaction : l'échec l'aurait déjà faite.
      expect(await demandesDe(email)).toBe(1);
    } finally {
      await nettoyer(email);
    }
  });

  it('🔴 la langue de l’écran (aide à la connexion, lot 2b) : posée à la naissance de l’identité, jamais sur une identité qui existe', async () => {
    const users = new PgUserStore(pool);
    const email = `insc.langue.${Date.now()}@exemple.fr`;
    const langue = async (): Promise<string | undefined> =>
      (await pool.query<{ langue: string }>('select langue from identities where lower(email) = lower($1)', [email])).rows[0]?.langue;
    try {
      // L'entrée par Google d'un écran anglais.
      await users.createTenantWithAdmin('Espace anglais', { email, name: null, passwordHash: null, langue: 'en' });
      expect(await langue()).toBe('en');
      // Un second espace de la même adresse, depuis un écran français : l'identité garde sa langue (seul le choix de la
      // personne la change, dans « Mon compte »).
      const bis = await users.createTenantWithAdmin('Espace bis', { email, name: null, passwordHash: null, langue: 'fr' });
      // Un espace de plus n'est pas une identité de plus : l'accord d'une bannière n'y vaut pas.
      expect(bis.identiteNeuve).toBe(false);
      expect(await langue()).toBe('en');
      // Une demande par e-mail garde la langue de l'écran, l'une des sept (0368).
      await users.demanderInscription(demande(email, { langue: 'pt' }), 60_000);
      expect((await pool.query<{ langue: string }>('select langue from inscriptions_attente where email = $1', [email])).rows).toEqual([{ langue: 'pt' }]);
    } finally {
      await nettoyer(email);
    }
  });

  it('plusieurs liens vivants pour une adresse : le premier confirmé efface les autres', async () => {
    const users = new PgUserStore(pool);
    const email = `insc.plusieurs.${Date.now()}@exemple.fr`;
    try {
      const premier = await users.demanderInscription(demande(email), JOUR);
      const second = await users.demanderInscription(demande(email), JOUR);
      expect(await demandesDe(email)).toBe(2);
      expect((await users.confirmerInscription(second, { workspaceName: 'Espace', name: null, passwordHash: 'scrypt$s$1' })).statut).toBe('cree');
      expect(await users.confirmerInscription(premier, { workspaceName: 'Espace', name: null, passwordHash: 'scrypt$p$1' })).toEqual({ statut: 'lien_invalide' });
      expect(await demandesDe(email)).toBe(0);
    } finally {
      await nettoyer(email);
    }
  });

  it('🔴 deux liens de la même adresse cliqués en même temps : un espace, un refus propre, jamais un interblocage', async () => {
    const users = new PgUserStore(pool);
    const email = `insc.croises.${Date.now()}@exemple.fr`;
    try {
      const a = await users.demanderInscription(demande(email), JOUR);
      const b = await users.demanderInscription(demande(email), JOUR);
      const simultanes = await Promise.all([
        users.confirmerInscription(a, { workspaceName: 'A', name: null, passwordHash: 'scrypt$a$1' }),
        users.confirmerInscription(b, { workspaceName: 'B', name: null, passwordHash: 'scrypt$b$1' }),
      ]);
      expect(simultanes.map((r) => r.statut).sort()).toEqual(['cree', 'lien_invalide']);
      expect((await pool.query('select 1 from users where lower(email) = lower($1)', [email])).rowCount).toBe(1);
    } finally {
      await nettoyer(email);
    }
  });

  it('un lien échu ne confirme rien, et l’adresse reste, pour la relance', async () => {
    const users = new PgUserStore(pool);
    const email = `insc.echu.${Date.now()}@exemple.fr`;
    try {
      const vivant = await users.demanderInscription(demande(email), JOUR);
      const echu = 'jeton-echu-' + Date.now();
      await pool.query(
        `insert into inscriptions_attente (jeton_hash, email, cree_le, expire_le)
         values ($1, $2, now() - interval '2 days', now() - interval '1 day')`,
        [sha256Hex(echu), email],
      );
      expect(await users.inscriptionVivante(echu)).toBe(false);
      expect(await users.confirmerInscription(echu, { workspaceName: 'Espace', name: null, passwordHash: 'scrypt$e$1' })).toEqual({ statut: 'lien_invalide' });
      await new PgInscriptionsSansSuite(pool).purger();
      expect(await demandesDe(email)).toBe(2);
      expect(await users.inscriptionVivante(vivant)).toBe(true);
    } finally {
      await nettoyer(email);
    }
  });

  it('un lien qui n’est pas parti s’oublie', async () => {
    const users = new PgUserStore(pool);
    const email = `insc.oubli.${Date.now()}@exemple.fr`;
    try {
      const jeton = await users.demanderInscription(demande(email), JOUR);
      await users.oublierDemande(jeton);
      expect(await demandesDe(email)).toBe(0);
    } finally {
      await nettoyer(email);
    }
  });

  describe('les adresses sans suite (0378)', () => {
    const SEMAINE = 7 * JOUR;
    let suite: PgInscriptionsSansSuite;
    beforeAll(() => { suite = new PgInscriptionsSansSuite(pool); });
    /** Vieillit les lignes d'une adresse : ses demandes, ou une de ses relances. */
    const vieillir = (email: string, duree: string, relance: number | null = null) => pool.query(
      `update inscriptions_attente set cree_le = now() - $2::interval, expire_le = now() - $2::interval + interval '1 day'
        where lower(email) = lower($1) and relance is not distinct from $3::smallint`, [email, duree, relance]);
    /** Ce qui est dû à cette adresse ; la passe, elle, sert toutes les adresses de la base. */
    const du = async (email: string, parJour = 1000) => {
      const ids = new Set((await pool.query<{ id: string }>('select id from inscriptions_attente where lower(email) = lower($1)', [email])).rows.map((l) => l.id));
      return (await suite.aRelancer(parJour)).filter((r) => ids.has(r.demandeId));
    };

    it('🔴 deux relances, trois heures puis trois jours après, jamais une troisième, même redemandée', async () => {
      const users = new PgUserStore(pool);
      const email = `insc.relance.${Date.now()}@exemple.fr`;
      try {
        await users.demanderInscription(demande(email, { langue: 'de', offrePro: true, application: true, pubFbc: 'fb.1.1.abc', provenance: 'google.com | /tarifs/' }), JOUR);
        await vieillir(email, '2 hours');
        expect(await du(email)).toEqual([]);
        await vieillir(email, '4 hours');
        const [premiere] = await du(email);
        expect(premiere?.relance).toBe(1);
        // Le plafond du jour, à zéro : rien.
        expect(await du(email, 0)).toEqual([]);

        const r = await suite.reserver(premiere!.demandeId, 1, SEMAINE);
        expect(r).toMatchObject({ email, langue: 'de' });
        const ligne = await pool.query('select jeton_hash, offre_pro, application, pub_fbc, provenance, relance from inscriptions_attente where id = $1', [r!.id]);
        // « Venue d'une application » ne se recopie pas : l'onglet qui attendait est fermé.
        expect(ligne.rows).toEqual([{ jeton_hash: sha256Hex(r!.jeton), offre_pro: true, application: false, pub_fbc: 'fb.1.1.abc', provenance: 'google.com | /tarifs/', relance: 1 }]);
        // Un second worker qui a lu la même relance due : la base refuse.
        expect(await suite.reserver(premiere!.demandeId, 1, SEMAINE)).toBeNull();
        expect(await du(email)).toEqual([]);

        // La première partie en retard : la seconde attend quand même deux jours après elle.
        await vieillir(email, '4 days');
        await vieillir(email, '1 day', 1);
        expect(await du(email)).toEqual([]);
        await vieillir(email, '3 days', 1);
        const [seconde] = await du(email);
        expect(seconde?.relance).toBe(2);
        await suite.reserver(seconde!.demandeId, 2, SEMAINE);
        await vieillir(email, '3 days', 2);
        expect(await du(email)).toEqual([]);
        await users.demanderInscription(demande(email), JOUR);
        await pool.query(`update inscriptions_attente set cree_le = now() - interval '5 hours' where lower(email) = lower($1) and relance is null and expire_le > now()`, [email]);
        expect(await du(email)).toEqual([]);
      } finally {
        await nettoyer(email);
      }
    });

    it('une demande de plus de dix jours ne se relance plus', async () => {
      const email = `insc.perimee.${Date.now()}@exemple.fr`;
      try {
        await new PgUserStore(pool).demanderInscription(demande(email), JOUR);
        await vieillir(email, '9 days');
        expect(await du(email)).toHaveLength(1);
        await vieillir(email, '11 days');
        expect(await du(email)).toEqual([]);
      } finally {
        await nettoyer(email);
      }
    });

    it('🔴 le lien d’une relance crée l’espace, le dit, et efface tout ; une réservation rendue repart', async () => {
      const users = new PgUserStore(pool);
      const email = `insc.revenu.${Date.now()}@exemple.fr`;
      try {
        await users.demanderInscription(demande(email), JOUR);
        await vieillir(email, '9 days');
        const [d] = await du(email);
        const rendue = await suite.reserver(d!.demandeId, 1, SEMAINE);
        await suite.liberer(rendue!.id);
        expect(await du(email)).toEqual([d]);
        const r = await suite.reserver(d!.demandeId, 1, SEMAINE);
        expect(await users.confirmerInscription(r!.jeton, { workspaceName: 'Revenu', name: null, passwordHash: 'scrypt$r$1' })).toMatchObject({ statut: 'cree', relance: 1 });
        expect(await demandesDe(email)).toBe(0);
      } finally {
        await nettoyer(email);
      }
    });

    it('🔴 l’envie de Solo (0393) se garde, se lit dans /ops, se recopie à la relance et revient au clic', async () => {
      const users = new PgUserStore(pool);
      const email = `insc.solo.${Date.now()}@exemple.fr`;
      const autre = `insc.sanssolo.${Date.now()}@exemple.fr`;
      const listee = async (adresse: string) => (await suite.lister()).adresses.find((a) => a.email === adresse);
      try {
        await users.demanderInscription(demande(email, { offreSolo: true, provenance: 'google.com | /demarrer/' }), JOUR);
        await users.demanderInscription(demande(autre, { offrePro: true }), JOUR);
        expect(await listee(email)).toMatchObject({ offreSolo: true, offrePro: false, offreAgence: false, provenance: 'google.com | /demarrer/' });
        // Une demande venue du Pro ne se lit pas « Solo » : chaque envie a sa colonne.
        expect(await listee(autre)).toMatchObject({ offreSolo: false, offrePro: true });

        await vieillir(email, '4 hours');
        const [due] = await du(email);
        const r = await suite.reserver(due!.demandeId, 1, SEMAINE);
        const ligne = await pool.query('select offre_solo, offre_pro, offre_agence, relance from inscriptions_attente where id = $1', [r!.id]);
        expect(ligne.rows).toEqual([{ offre_solo: true, offre_pro: false, offre_agence: false, relance: 1 }]);
        // La liste lit la DEMANDE de la personne, relancée ou non : l'envie y reste.
        expect(await listee(email)).toMatchObject({ offreSolo: true });
        expect((await listee(email))?.relances).toHaveLength(1);
        // Le lien de la relance, cliqué : l'espace naît, et la console apprend qu'il venait pour le Solo.
        expect(await users.confirmerInscription(r!.jeton, { workspaceName: 'Espace Solo', name: null, passwordHash: 'scrypt$solo$1' }))
          .toMatchObject({ statut: 'cree', offreSolo: true, offrePro: false, offreAgence: false, relance: 1 });
        expect(await listee(email)).toBeUndefined();
      } finally {
        await nettoyer(email);
        await nettoyer(autre);
      }
    });

    it('🔴 une adresse qui a un compte (Google) n’est ni relancée ni listée ; une invitation jamais acceptée n’en est pas un', async () => {
      const users = new PgUserStore(pool);
      const email = `insc.google.${Date.now()}@exemple.fr`;
      const listee = async (): Promise<boolean> => (await suite.lister()).adresses.some((a) => a.email === email);
      try {
        await users.demanderInscription(demande(email, { provenance: 'linkedin | /' }), JOUR);
        await vieillir(email, '9 days');
        const i = await pool.query<{ id: string }>('insert into identities (email) values ($1) returning id', [email]);
        expect(await du(email)).toHaveLength(1);
        expect((await suite.lister()).adresses.find((a) => a.email === email)).toMatchObject({ langue: 'fr', provenance: 'linkedin | /', relances: [] });
        await pool.query(`update identities set password_hash = 'scrypt$x$1' where id = $1`, [i.rows[0]!.id]);
        expect(await du(email)).toEqual([]);
        expect(await listee()).toBe(false);
        // La rétention l'efface alors, son lien étant échu.
        await suite.purger();
        expect(await demandesDe(email)).toBe(0);
        // Un lien encore valable reste : son clic dit « déjà un compte ».
        await users.demanderInscription(demande(email), JOUR);
        await suite.purger();
        expect(await demandesDe(email)).toBe(1);
      } finally {
        await nettoyer(email);
      }
    });

    it('🔴 l’arrêt et le rebond effacent toutes les lignes de l’adresse, et seulement elle', async () => {
      const users = new PgUserStore(pool);
      const email = `insc.arret.${Date.now()}@exemple.fr`;
      const autre = `insc.autre.${Date.now()}@exemple.fr`;
      try {
        for (const e of [email, autre]) await users.demanderInscription(demande(e), JOUR);
        await vieillir(email, '9 days');
        const [d] = await du(email);
        const r = await suite.reserver(d!.demandeId, 1, SEMAINE);
        await suite.oublierParDemande(r!.id);
        await suite.oublierParDemande(r!.id);
        expect(await demandesDe(email)).toBe(0);
        expect(await demandesDe(autre)).toBe(1);
        await suite.oublierAdresse(autre.toUpperCase());
        expect(await demandesDe(autre)).toBe(0);
      } finally {
        await nettoyer(email);
        await nettoyer(autre);
      }
    });

    it('la rétention : trois ans, et les identifiants publicitaires quatre-vingt-dix jours', async () => {
      const email = `insc.garde.${Date.now()}@exemple.fr`;
      try {
        await new PgUserStore(pool).demanderInscription(demande(email, { pubFbc: 'fb.1.1.abc' }), JOUR);
        const fbc = async () => (await pool.query('select pub_fbc from inscriptions_attente where lower(email) = lower($1)', [email])).rows;
        await vieillir(email, '80 days');
        await suite.purger();
        expect(await fbc()).toEqual([{ pub_fbc: 'fb.1.1.abc' }]);
        await vieillir(email, '35 months');
        await suite.purger();
        expect(await fbc()).toEqual([{ pub_fbc: null }]);
        await vieillir(email, '37 months');
        await suite.purger();
        expect(await fbc()).toEqual([]);
      } finally {
        await nettoyer(email);
      }
    });
  });
});
