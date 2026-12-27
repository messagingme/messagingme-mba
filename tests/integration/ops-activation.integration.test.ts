import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { randomUUID } from 'node:crypto';
import { pgSsl } from '../../src/db/ssl';
import { PgActivationStore } from '../../src/ops/activation.pg';
import type { LigneActivation } from '../../web/lib/partage/activation';

/**
 * L'ACTIVATION DES ESPACES SUR UNE VRAIE BASE (lot 0 du CSM virtuel, onglet « Activation » de `/ops`) : chaque étape
 * posée une à une et lue à sa date, ce qui ne doit pas compter écarté (conversation d'essai, scénario système du
 * répondeur, agent en brouillon, automation éteinte, abonnement de test de Stripe), et la cohorte bornée par la date de
 * création. La base est partagée par toute la suite : chaque test ne lit que SES espaces.
 *
 * ⚠️ CI SEULEMENT : le `DATABASE_URL` local est la production.
 */
const url = process.env.DATABASE_URL ?? '';

describe.skipIf(!url)('l’activation des espaces (lot 0 du CSM virtuel)', () => {
  let pool: Pool;
  const crees: string[] = [];
  const espace = async (nom: string, ilYaJours = 0): Promise<string> => {
    const id = (await pool.query<{ id: string }>(
      `insert into tenants (name, created_at) values ($1, now() - make_interval(days => $2::int)) returning id`, [nom, ilYaJours],
    )).rows[0]!.id;
    crees.push(id);
    return id;
  };
  // La limite levée : la base est partagée par toute la suite, et les espaces des autres tests passent devant les nôtres.
  const lire = async (id: string, jours: 30 | 90 | 365 = 90): Promise<LigneActivation | undefined> =>
    (await new PgActivationStore(pool).lire(jours, { limite: 100_000 })).espaces.find((e) => e.id === id);
  const D = (jour: number, heure = 10): Date => new Date(Date.UTC(2026, 10, jour, heure));

  beforeAll(() => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 3 });
  });

  afterAll(async () => {
    if (crees.length) await pool.query('delete from tenants where id = any($1::uuid[])', [crees]);
    await pool.end();
  });

  it('🔴 chaque étape, posée une à une, se lit à sa date ; ce qui ne compte pas reste écarté', async () => {
    const t = await espace('itest-activation-etapes');
    const vide = { numero: null, chat: null, agent: null, scenario: null, automation: null, bulle: null, modele: null, conversation: null };
    expect((await lire(t))?.etapes).toEqual(vide);

    const waba = `itest-act-${randomUUID()}`;
    await pool.query(`insert into waba (id, tenant_id, name) values ($1, $2, 'itest')`, [waba, t]);
    await pool.query(
      `insert into phone_numbers (id, tenant_id, waba_id, display_phone_number, status, created_at)
       values ($1, $2, $3, '+33 6 12 34 56 78', 'CONNECTED', $4)`, [`pn-${randomUUID()}`, t, waba, D(2)],
    );

    // Un agent en brouillon ne compte pas ; actif, il prend la date de sa création (une borne basse).
    const agent = (await pool.query<{ id: string }>(
      `insert into agents (tenant_id, label, mention_ia, modele, created_at) values ($1, 'itest', 'Je suis une IA.', 'm', $2) returning id`,
      [t, D(3)],
    )).rows[0]!.id;
    expect((await lire(t))?.etapes.agent).toBeNull();
    await pool.query(`update agents set status = 'active' where id = $1`, [agent]);

    // Le scénario système du répondeur, même publié, ne compte pas ; un scénario publié, oui, à sa publication.
    await pool.query(`insert into workflows (tenant_id, name, systeme, published_at) values ($1, 'Répondeur', 'repondeur', $2)`, [t, D(1)]);
    const scenario = (await pool.query<{ id: string }>(`insert into workflows (tenant_id, name) values ($1, 'itest') returning id`, [t])).rows[0]!.id;
    expect((await lire(t))?.etapes.scenario).toBeNull();
    await pool.query(`update workflows set published_at = $2 where id = $1`, [scenario, D(5)]);

    // Une automation éteinte ne compte pas ; allumée, elle prend la date de sa création.
    await pool.query(
      `insert into automations (tenant_id, name, enabled, trigger_kind, trigger_config, workflow_id, created_at)
       values ($1, 'éteinte', false, 'webhook', '{"webhookId":"wh-itest"}'::jsonb, $2, $3)`, [t, scenario, D(4)],
    );
    expect((await lire(t))?.etapes.automation).toBeNull();
    await pool.query(
      `insert into automations (tenant_id, name, enabled, trigger_kind, trigger_config, workflow_id, created_at)
       values ($1, 'allumée', true, 'webhook', '{"webhookId":"wh-itest-2"}'::jsonb, $2, $3)`, [t, scenario, D(6)],
    );

    await pool.query(`insert into widgets (tenant_id, code, nom, phrase, created_at) values ($1, gen_random_uuid()::text, 'itest', gen_random_uuid()::text, $2)`, [t, D(7)]);

    // Le chat du site (2026-12-24) : une bulle éteinte, ou qui ouvre WhatsApp, ne compte pas ; ouverte, la date de sa création.
    const chat = (actif: boolean, ouvre: 'site' | 'whatsapp', le: Date) => pool.query(
      `insert into widgets (tenant_id, code, nom, phrase, actif, ouvre, created_at) values ($1, gen_random_uuid()::text, 'itest', gen_random_uuid()::text, $2, $3, $4)`,
      [t, actif, ouvre, le],
    );
    await chat(false, 'site', D(8));
    await chat(true, 'whatsapp', D(9));
    expect((await lire(t))?.etapes.chat).toBeNull();
    await chat(true, 'site', D(10));

    // Une conversation d'essai ne compte ni pour le modèle ni pour l'entrant ; un texte sortant n'est pas un modèle.
    const essai = (await pool.query<{ id: string }>(
      `insert into conversations (tenant_id, wa_id, last_message_at, is_test) values ($1, '33600000001', now(), true) returning id`, [t],
    )).rows[0]!.id;
    await pool.query(`insert into conversation_messages (conversation_id, direction, type, body, created_at) values ($1, 'out', 'template', 'x', $2)`, [essai, D(1)]);
    await pool.query(`insert into conversation_messages (conversation_id, direction, type, body, created_at) values ($1, 'in', 'text', 'x', $2)`, [essai, D(1, 11)]);
    const vraie = (await pool.query<{ id: string }>(
      `insert into conversations (tenant_id, wa_id, last_message_at) values ($1, '33600000002', now()) returning id`, [t],
    )).rows[0]!.id;
    await pool.query(`insert into conversation_messages (conversation_id, direction, type, body, created_at) values ($1, 'out', 'text', 'x', $2)`, [vraie, D(7, 12)]);
    expect((await lire(t))?.etapes).toMatchObject({ modele: null, conversation: null });
    await pool.query(`insert into conversation_messages (conversation_id, direction, type, body, created_at) values ($1, 'out', 'template', 'x', $2)`, [vraie, D(8)]);
    await pool.query(`insert into conversation_messages (conversation_id, direction, type, body, created_at) values ($1, 'in', 'text', 'x', $2)`, [vraie, D(9)]);

    const l = (await lire(t))!;
    expect(l.etapes).toEqual({
      numero: D(2).toISOString(), chat: D(10).toISOString(), agent: D(3).toISOString(), scenario: D(5).toISOString(), automation: D(6).toISOString(),
      bulle: D(7).toISOString(), modele: D(8).toISOString(), conversation: D(9).toISOString(),
    });
    expect(l.numeroStatut).toBe('CONNECTED');
    expect(l.provenance).toBeNull();
    await pool.query(`update tenants set provenance = 'google.com | /tarifs/' where id = $1`, [t]);
    expect((await lire(t))?.provenance).toBe('google.com | /tarifs/');
  });

  it('🔴 l’essai Pro : un abonnement de test de Stripe est ignoré, un vrai essai à venir est `en_cours`', async () => {
    const t = await espace('itest-activation-essai');
    await pool.query(
      `insert into abonnements_offre (stripe_subscription_id, tenant_id, periodicite, livemode, statut, essai_fin_le, fini_le, fin_raison)
       values ($1, $2, 'mois', false, 'resilie', now() - interval '20 days', now() - interval '20 days', 'resiliation')`,
      ['sub_' + randomUUID().replace(/-/g, ''), t],
    );
    expect((await lire(t))?.essai).toEqual({ etat: 'aucun', finLe: null, formule: null, payee: null });
    expect((await lire(t))?.offre).toBe('base');

    await pool.query(
      `insert into abonnements_offre (stripe_subscription_id, tenant_id, periodicite, livemode, statut, essai_fin_le)
       values ($1, $2, 'mois', true, 'actif', now() + interval '10 days')`,
      ['sub_' + randomUUID().replace(/-/g, ''), t],
    );
    const l = (await lire(t))!;
    expect(l.essai.etat).toBe('en_cours');
    expect(Date.parse(l.essai.finLe!)).toBeGreaterThan(Date.now() + 9 * 86_400_000);
    expect(l.offre).toBe('pro');
  });

  it('🔴 « a payé » se lit sur la période payée : un essai fini des jours après son terme sans rien payer est perdu', async () => {
    const paye = await espace('itest-activation-converti');
    await pool.query(
      `insert into abonnements_offre (stripe_subscription_id, tenant_id, periodicite, livemode, statut, essai_fin_le, periode_fin)
       values ($1, $2, 'mois', true, 'actif', now() - interval '5 days', now() + interval '25 days')`,
      ['sub_' + randomUUID().replace(/-/g, ''), paye],
    );
    expect((await lire(paye))?.essai.etat).toBe('converti');

    const impaye = await espace('itest-activation-impaye-final');
    await pool.query(
      `insert into abonnements_offre (stripe_subscription_id, tenant_id, periodicite, livemode, statut, essai_fin_le, periode_fin, fini_le, fin_raison)
       values ($1, $2, 'mois', true, 'resilie', now() - interval '20 days', now() - interval '20 days', now() - interval '11 days', 'impaye')`,
      ['sub_' + randomUUID().replace(/-/g, ''), impaye],
    );
    expect((await lire(impaye))?.essai.etat).toBe('perdu');
  });

  /**
   * 🔴 Depuis le 2026-12-17, l'essai est sans carte et vit sur l'espace (0363) : sans le lire, chaque essai ouvert depuis
   * restait `aucun`, et aucun essai Solo ne paraissait dans `/ops` (2026-12-27). Les quatre temps d'un essai Solo, sur la base.
   */
  it('🔴 l’essai sans carte : un Solo en attente de son canal, lancé, fini sans payer, puis payé', async () => {
    const t = await espace('itest-activation-solo');
    await pool.query(`update tenants set essai_formule = 'solo', essai_debut_le = now(), essai_fin_le = 'infinity' where id = $1`, [t]);
    expect(await lire(t)).toMatchObject({
      offre: 'solo', parAgence: false, essai: { etat: 'en_attente', finLe: null, formule: 'solo', payee: null },
    });

    await pool.query(`update tenants set essai_fin_le = now() + interval '5 days' where id = $1`, [t]);
    const lance = (await lire(t))!;
    expect(lance).toMatchObject({ offre: 'solo', essai: { etat: 'en_cours', formule: 'solo', payee: null } });
    expect(Date.parse(lance.essai.finLe!)).toBeGreaterThan(Date.now() + 4 * 86_400_000);

    // Fini sans payer : l'espace est revenu en Free de lui-même, et la ligne garde la formule qu'il a essayée.
    await pool.query(
      `update tenants set essai_debut_le = now() - interval '9 days', essai_fin_le = now() - interval '2 days' where id = $1`, [t],
    );
    expect(await lire(t)).toMatchObject({ offre: 'base', essai: { etat: 'perdu', formule: 'solo', payee: null } });

    // Il paie le Solo : converti, et l'offre redevient Solo par son abonnement.
    await pool.query(
      `insert into abonnements_offre (stripe_subscription_id, tenant_id, periodicite, livemode, statut, periode_fin, formule)
       values ($1, $2, 'mois', true, 'actif', now() + interval '30 days', 'solo')`,
      ['sub_' + randomUUID().replace(/-/g, ''), t],
    );
    expect(await lire(t)).toMatchObject({ offre: 'solo', essai: { etat: 'converti', formule: 'solo', payee: 'solo' } });
  });

  it('un essai Pro sans carte se lit aussi ; un Solo payé dès le départ est `paye_sans_essai`, payé en Solo', async () => {
    const pro = await espace('itest-activation-pro-sans-carte');
    await pool.query(
      `update tenants set essai_formule = 'pro', essai_debut_le = now(), essai_fin_le = now() + interval '14 days' where id = $1`, [pro],
    );
    expect(await lire(pro)).toMatchObject({ offre: 'pro', essai: { etat: 'en_cours', formule: 'pro', payee: null } });

    const solo = await espace('itest-activation-solo-paye');
    await pool.query(
      `insert into abonnements_offre (stripe_subscription_id, tenant_id, periodicite, livemode, statut, periode_fin, formule)
       values ($1, $2, 'mois', true, 'actif', now() + interval '30 days', 'solo')`,
      ['sub_' + randomUUID().replace(/-/g, ''), solo],
    );
    expect(await lire(solo)).toMatchObject({ offre: 'solo', essai: { etat: 'paye_sans_essai', finLe: null, formule: null, payee: 'solo' } });
  });

  it('nos espaces : un membre ACTIF à l’adresse @messagingme.fr, jamais un désactivé ni une invitation en attente', async () => {
    const t = await espace('itest-activation-membres');
    const ajouter = async (email: string) => (await pool.query<{ id: string }>(
      `insert into users (tenant_id, email, role, password_hash) values ($1, $2, 'admin', 'x') returning id`, [t, email],
    )).rows[0]!.id;
    await ajouter(`client-${randomUUID()}@example.test`);
    const parti = await ajouter(`parti-${randomUUID()}@messagingme.fr`);
    const invite = await ajouter(`invite-${randomUUID()}@messagingme.fr`);
    await pool.query(`update users set disabled_at = now() where id = $1`, [parti]);
    await pool.query(`update users set invitation_en_attente = true where id = $1`, [invite]);
    expect((await lire(t))!.notre).toBe(false);
    await ajouter(`Quelquun-${randomUUID()}@MessagingMe.fr`);
    expect((await lire(t))!.notre).toBe(true);
    // Les adresses ne quittent pas la base.
    expect(JSON.stringify(await lire(t))).not.toContain('@');
  });

  it('🔴 les espaces d’une boîte mail : son adresse et ses alias, un compte désactivé compris ; ni une invitation, ni un voisin', async () => {
    const marque = randomUUID().slice(0, 8);
    const ajouter = async (nom: string, email: string, o: { desactive?: boolean; invite?: boolean } = {}): Promise<string> => {
      const t = await espace(`itest-miens-${nom}`);
      await pool.query(
        `insert into users (tenant_id, email, role, password_hash, disabled_at, invitation_en_attente)
         values ($1, $2, 'admin', 'x', case when $3::boolean then now() end, $4::boolean)`,
        [t, email, o.desactive ?? false, o.invite ?? false],
      );
      return t;
    };
    const exact = await ajouter('exact', `Moi-${marque}@Exemple.test`);
    const alias = await ajouter('alias', `moi-${marque}+essai@exemple.test`);
    const parti = await ajouter('parti', `moi-${marque}@exemple.test`, { desactive: true });
    await ajouter('invite', `moi-${marque}@exemple.test`, { invite: true });
    await ajouter('voisin', `pas-moi-${marque}@exemple.test`);
    await ajouter('autre-domaine', `moi-${marque}@exemple.test.autre`);
    const lus = await new PgActivationStore(pool).espacesDe(`moi-${marque}@exemple.test`);
    expect(lus.sort()).toEqual([exact, alias, parti].sort());
  });

  it('la cohorte : un espace n’y entre que s’il a été créé dans la fenêtre', async () => {
    const recent = await espace('itest-activation-recent', 10);
    const ancien = await espace('itest-activation-ancien', 100);
    expect(await lire(recent, 30)).toBeDefined();
    expect(await lire(ancien, 30)).toBeUndefined();
    expect(await lire(ancien, 90)).toBeUndefined();
    expect(await lire(ancien, 365)).toBeDefined();
  });

  it('🔴 le fil : l’espace par son code, ses actions et ses e-mails à leur heure, sans l’adresse du membre', async () => {
    const t = await espace('itest-fil');
    const code = `it${randomUUID().slice(0, 4)}`;
    await pool.query(`update tenants set public_code = $2, created_at = $3 where id = $1`, [t, code, D(1)]);
    const identite = (await pool.query<{ id: string }>(
      `insert into identities (email) values ($1) returning id`, [`itest-fil-${randomUUID()}@exemple.test`],
    )).rows[0]!.id;
    try {
      await pool.query(
        `insert into audit_log (tenant_id, at, actor_email, action, target_kind, target_id, detail, canal)
         values ($1, $2, 'secret@exemple.test', 'numero.contact_perdu', 'tenant', $3, '{"via":"console"}'::jsonb, 'console')`,
        // `$3` à part : un même `$1` lu en uuid ET en texte rend 42P08 (« inconsistent types deduced »).
        [t, D(2), t],
      );
      await pool.query(
        `insert into emails_produit_envois (tenant_id, cle, identity_id, occasion, statut, cree_le, envoye_le, livre_le, ouvert_le, clique_le)
         values ($1, 'bienvenue', $2, 'bienvenue', 'envoye', $3, $3, $4, $5, $6)`,
        [t, identite, D(3), D(3, 11), D(4), D(4, 11)],
      );
      const vue = await new PgActivationStore(pool).fil(code.toUpperCase());
      expect(vue).toMatchObject({ code, nom: 'itest-fil', origine: 'console', tronque: false });
      expect(vue!.evenements.map((e) => [e.genre, e.quoi, e.le])).toEqual([
        ['email_clique', 'bienvenue', D(4, 11).toISOString()],
        ['email_ouvert', 'bienvenue', D(4).toISOString()],
        ['email', 'bienvenue', D(3).toISOString()],
        ['action', 'numero.contact_perdu', D(2).toISOString()],
        ['espace', 'espace.cree', D(1).toISOString()],
      ]);
      expect(vue!.evenements[3]).toMatchObject({ canal: 'console', detail: { via: 'console' } });
      expect(JSON.stringify(vue)).not.toContain('@exemple.test');
      // Par son identifiant aussi ; un code que personne ne porte : rien.
      expect((await new PgActivationStore(pool).fil(t))?.code).toBe(code);
      expect(await new PgActivationStore(pool).fil('zz9zz9')).toBeNull();
    } finally {
      await pool.query('delete from identities where id = $1', [identite]);
    }
  });
});
